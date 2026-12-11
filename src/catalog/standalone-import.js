import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import sqlite3 from 'sqlite3';
import yauzl from 'yauzl';
import { openCatalog } from '../dao/index.js';
import { imageExtension, storeItemImage } from '../routes/itemImages.js';

const mib = 1024 * 1024;
export const archiveLimit = 64 * mib;
const localImagePath = /^\/?images\/uploads\/([^/?#]+)$/;

export class StandaloneImportError extends Error {}

async function openArchive(archive) {
  try {
    const zip = await yauzl.fromBufferPromise(archive, { strictFileNames: true });
    const photos = new Map();
    const walFiles = new Set();
    let database;
    let expanded = 0;
    if (zip.entryCount > 10000) throw new StandaloneImportError('Le ZIP contient trop de fichiers.');
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      expanded += entry.uncompressedSize;
      if (expanded > 256 * mib) throw new StandaloneImportError('Le contenu décompressé dépasse 256 Mio.');
      if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
      if (/\.(?:sqlite|sqlite3|db)$/i.test(name)) {
        if (database) throw new StandaloneImportError('Le ZIP doit contenir une seule base SQLite.');
        database = entry;
      }
      if (name.endsWith('-wal') && entry.uncompressedSize) walFiles.add(name);
      const photo = path.posix.basename(name);
      if (/(?:^|\/)uploads\/[^/]+$/.test(name) || /\.(?:jpe?g|png|webp)$/i.test(photo)) {
        if (photos.has(photo)) throw new StandaloneImportError('Plusieurs photos portent le même nom dans le ZIP.');
        photos.set(photo, entry);
      }
    }
    if (!database) throw new StandaloneImportError('Ajoutez la base SQLite Standalone au ZIP.');
    if (walFiles.has(`${database.fileName}-wal`)) {
      throw new StandaloneImportError('Créez une sauvegarde SQLite en un seul fichier, puis recréez le ZIP.');
    }
    return { zip, database, photos };
  } catch (error) {
    if (error instanceof StandaloneImportError) throw error;
    throw new StandaloneImportError('Impossible de lire ce fichier ZIP.');
  }
}

async function restoreImages(items, { zip, photos }, images) {
  const restored = new Map();
  for (const item of items) {
    const match = typeof item.image === 'string' && localImagePath.exec(item.image);
    if (!match) continue;
    const url = item.image;
    if (!restored.has(url)) {
      const originalName = match[1];
      let filename = originalName;
      try {
        filename = decodeURIComponent(originalName);
      } catch {
        // Older databases may store a literal percent sign in a filename.
      }
      const photo = photos.get(filename) || photos.get(originalName);
      let stored = null;
      if (photo && photo.uncompressedSize <= 16 * mib) {
        let bytes;
        try {
          bytes = await buffer(await zip.openReadStreamPromise(photo));
        } catch {
          throw new StandaloneImportError('Une photo du ZIP est illisible.');
        }
        const extension = imageExtension(bytes);
        if (extension) stored = await storeItemImage(images, { bytes, extension });
      }
      restored.set(url, stored);
    }
    item.image = restored.get(url);
  }
  return [...restored.values()].filter(url => url === null).length;
}

async function readCatalog(filename, models) {
  const source = await new Promise((resolve, reject) => {
    const db = new sqlite3.Database(filename, sqlite3.OPEN_READONLY, error => error ? reject(error) : resolve(db));
  });
  try {
    const all = promisify(source.all.bind(source));
    await all('PRAGMA trusted_schema = OFF');
    const tables = await all('PRAGMA main.table_list');
    const rows = [];
    for (const model of models) {
      const table = model.tableName;
      const entry = tables.find(candidate => candidate.name === table);
      if (!entry && ['item_books', 'site_settings'].includes(table)) {
        rows.push([]);
        continue;
      }
      if (entry?.type !== 'table') throw new StandaloneImportError('La base SQLite ne contient pas un catalogue Standalone compatible.');
      const columns = new Set((await all(`PRAGMA main.table_info("${table}")`)).map(column => column.name));
      const attributes = model.rawAttributes;
      const missingRequired = Object.entries(attributes).some(([field, attribute]) =>
        (attribute.primaryKey || attribute.allowNull === false) && !columns.has(field));
      if (missingRequired) {
        throw new StandaloneImportError('Des colonnes requises manquent dans la base SQLite.');
      }
      const fields = Object.keys(attributes).filter(field => columns.has(field));
      rows.push(await all(`SELECT ${fields.map(field => `"${field}"`).join(', ')} FROM main."${table}"`));
    }
    for (const row of rows[3]) {
      row.settings = JSON.parse(row.settings);
      if (!row.settings || typeof row.settings !== 'object' || Array.isArray(row.settings)) {
        throw new StandaloneImportError('Les réglages du catalogue sont illisibles.');
      }
    }
    return rows;
  } catch (error) {
    if (error instanceof StandaloneImportError) throw error;
    throw new StandaloneImportError('Impossible de lire la base de données Standalone.');
  } finally {
    await promisify(source.close.bind(source))();
  }
}

export async function importStandalone(archive, account, target) {
  const bundle = await openArchive(archive);
  const parent = path.dirname(target);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(path.join(parent, '.import-'));
  const input = path.join(staging, 'standalone.sqlite');
  const catalogDirectory = path.join(staging, 'catalog');
  let installed = false;
  try {
    try {
      await pipeline(await bundle.zip.openReadStreamPromise(bundle.database), createWriteStream(input, { mode: 0o600 }));
    } catch (error) {
      if (error.syscall) throw error;
      throw new StandaloneImportError('La base SQLite du ZIP est illisible.');
    }
    await mkdir(catalogDirectory, { mode: 0o700 });
    const catalog = await openCatalog(path.join(catalogDirectory, 'catalog.sqlite'));
    let missingPhotos;
    try {
      const models = [catalog.Category, catalog.Item, catalog.ItemBook, catalog.SiteSettings];
      const rows = await readCatalog(input, models);
      missingPhotos = await restoreImages(rows[1], bundle, {
        directory: path.join(catalogDirectory, 'uploads'), urlPrefix: `/${account.slug}/images/uploads/`
      });
      await catalog.sequelize.transaction(async transaction => {
        for (const [index, model] of models.entries()) {
          for (let offset = 0; offset < rows[index].length; offset += 250) {
            await model.bulkCreate(rows[index].slice(offset, offset + 250), { transaction, validate: true });
          }
        }
      });
    } catch (error) {
      if (['SequelizeAggregateError', 'AggregateError', 'SequelizeUniqueConstraintError', 'SequelizeForeignKeyConstraintError'].includes(error.name)) {
        throw new StandaloneImportError('La base contient des données de catalogue incompatibles.');
      }
      throw error;
    } finally {
      await catalog.sequelize.close();
    }
    await rename(catalogDirectory, target);
    installed = true;
    await account.save();
    return missingPhotos;
  } catch (error) {
    if (installed) await rm(target, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
