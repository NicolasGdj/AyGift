import { DataTypes, Transaction } from 'sequelize';
import { lstat, mkdir, realpath, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { openDatabase } from './db.js';
import { openCatalog } from './index.js';

export const defaultDirectoryTitle = 'Catalogues';
export const accountCategoryOrder = [['position', 'ASC NULLS LAST'], ['nameKey', 'ASC'], ['id', 'ASC']];
export const directoryAccountOrder = [['position', 'ASC NULLS LAST'], ['name', 'ASC'], ['slug', 'ASC']];
const catalogId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export async function openSas(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const database = openDatabase(path.join(directory, 'accounts.sqlite'));
  const description = { type: DataTypes.TEXT, allowNull: false, defaultValue: '' };
  const position = { type: DataTypes.INTEGER, allowNull: true };
  const divider = { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true };
  const demoInitialized = { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false };
  const AccountCategory = database.define('AccountCategory', {
    name: { type: DataTypes.STRING(60), allowNull: false },
    nameKey: { type: DataTypes.STRING, allowNull: false, unique: true },
    displayName: { type: DataTypes.STRING(60), allowNull: false, defaultValue: '' },
    description, position, divider
  }, { tableName: 'account_categories' });
  const categoryColumn = {
    type: DataTypes.INTEGER, allowNull: true, references: { model: 'account_categories', key: 'id' }
  };
  const Account = database.define('Account', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    slug: { type: DataTypes.STRING(48), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(80), allowNull: false },
    categoryId: categoryColumn,
    description, position,
    passwordHash: DataTypes.STRING,
    otpSecret: DataTypes.STRING,
    credentialsVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    lastOtpStep: { type: DataTypes.INTEGER, allowNull: false, defaultValue: -1 }
  }, { tableName: 'accounts' });
  const SuperAdmin = database.define('SuperAdmin', {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    lastOtpStep: { type: DataTypes.INTEGER, allowNull: false, defaultValue: -1 }
  }, { tableName: 'super_admin', timestamps: false });
  const DirectorySettings = database.define('DirectorySettings', {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    title: { type: DataTypes.STRING(80), allowNull: false, defaultValue: defaultDirectoryTitle },
    demoInitialized
  }, { tableName: 'directory_settings', timestamps: false });
  const DeletedCatalog = database.define('DeletedCatalog', {
    id: { type: DataTypes.UUID, primaryKey: true }
  }, { tableName: 'deleted_catalogs', timestamps: false });
  Account.belongsTo(AccountCategory, { as: 'category', foreignKey: 'categoryId' });
  await database.sync();
  await database.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
    const schema = database.getQueryInterface();
    const additions = {
      accounts: { categoryId: categoryColumn, description, position },
      account_categories: { description, position, divider },
      directory_settings: { demoInitialized }
    };
    for (const [table, fields] of Object.entries(additions)) {
      const columns = await schema.describeTable(table, { transaction });
      for (const [field, definition] of Object.entries(fields)) {
        if (!columns[field]) await schema.addColumn(table, field, definition, { transaction });
      }
    }
  });
  await SuperAdmin.findOrCreate({ where: { id: 1 } });

  const catalogs = new Map();
  const deleting = new Set();
  const activeRequests = new Map();
  const tenantDirectory = tenant => path.join(directory, 'catalogs', tenant.id);
  const imagesFor = tenant => ({
    directory: path.join(tenantDirectory(tenant), 'uploads'),
    urlPrefix: `/${tenant.slug}/images/uploads/`
  });

  function catalogFor(tenant) {
    if (!catalogs.has(tenant.id)) {
      const folder = tenantDirectory(tenant);
      const opening = Account.count({ where: { id: tenant.id } })
        .then(async exists => {
          if (!exists) throw Object.assign(new Error('Catalog unavailable'), { status: 404 });
          await mkdir(folder, { recursive: true, mode: 0o700 });
          return openCatalog(path.join(folder, 'catalog.sqlite'));
        })
        .then(models => ({ ...models, images: imagesFor(tenant) }))
        .catch(error => {
          catalogs.delete(tenant.id);
          throw error;
        });
      catalogs.set(tenant.id, opening);
    }
    return catalogs.get(tenant.id);
  }

  function trackCatalogRequest(id, response) {
    if (deleting.has(id) || response.destroyed) return false;
    if (!activeRequests.has(id)) activeRequests.set(id, { count: 0, ...Promise.withResolvers() });
    const active = activeRequests.get(id);
    active.count++;
    function release() {
      response.off('finish', release);
      response.off('close', release);
      if (--active.count === 0) {
        activeRequests.delete(id);
        active.resolve();
      }
    }
    response.once('finish', release);
    response.once('close', release);
    return true;
  }

  async function deleteAccount({ id, name }) {
    if (!catalogId.test(id)) throw new Error('Invalid catalog directory name');
    if (deleting.has(id)) return false;
    deleting.add(id);
    let removed = false;
    try {
      removed = await database.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
        if (!await Account.destroy({ where: { id, name }, transaction })) return false;
        await DeletedCatalog.create({ id }, { transaction });
        return true;
      });
      return removed;
    } finally {
      if (!removed) deleting.delete(id);
    }
  }

  async function removeCatalogFiles(id) {
    if (!catalogId.test(id)) throw new Error('Invalid catalog directory name');
    const parent = path.join(await realpath(directory), 'catalogs');
    const folder = path.join(parent, id);
    try {
      if (path.relative(parent, await realpath(parent))) throw new Error('Invalid catalog directory');
      const entry = await lstat(folder);
      if (entry.isSymbolicLink()) {
        await unlink(folder);
      } else {
        if (path.relative(folder, await realpath(folder))) throw new Error('Invalid catalog directory');
        await rm(folder, { recursive: true, force: true, maxRetries: 3 });
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async function purgeDeletedCatalog(id) {
    try {
      await activeRequests.get(id)?.promise;
      const catalog = await catalogs.get(id)?.catch(() => null);
      if (catalog) await catalog.sequelize.close();
      catalogs.delete(id);
      await removeCatalogFiles(id);
      await DeletedCatalog.destroy({ where: { id } });
      return true;
    } catch (error) {
      console.error('Unable to remove deleted SAS catalog files:', error.code || error.name);
      return false;
    } finally {
      deleting.delete(id);
    }
  }

  async function moveEntry(Model, identifier, order, direction) {
    return database.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      const entry = await Model.findOne({ where: identifier, transaction });
      if (!entry) return false;
      const where = Model === Account ? { categoryId: entry.categoryId } : undefined;
      const entries = await Model.findAll({ where, order, transaction });
      const index = entries.findIndex(({ id }) => id === entry.id);
      const next = index + direction;
      if (next < 0 || next >= entries.length) return true;
      [entries[index], entries[next]] = [entries[next], entries[index]];
      for (const [position, row] of entries.entries()) {
        if (row.position !== position) await row.update({ position }, { transaction });
      }
      return true;
    });
  }

  for (const { id } of await DeletedCatalog.findAll()) await purgeDeletedCatalog(id);

  return {
    Account, AccountCategory, SuperAdmin, DirectorySettings, catalogFor, imagesFor, tenantDirectory,
    trackCatalogRequest, deleteAccount, purgeDeletedCatalog,
    moveCategory: (id, direction) => moveEntry(AccountCategory, { id }, accountCategoryOrder, direction),
    moveAccount: (slug, direction) => moveEntry(Account, { slug }, directoryAccountOrder, direction)
  };
}
