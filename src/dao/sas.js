import { DataTypes, Transaction } from 'sequelize';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { openDatabase } from './db.js';
import { openCatalog } from './index.js';

export const defaultDirectoryTitle = 'Catalogues';
export const accountCategoryOrder = [['position', 'ASC NULLS LAST'], ['nameKey', 'ASC'], ['id', 'ASC']];
export const directoryAccountOrder = [['position', 'ASC NULLS LAST'], ['name', 'ASC'], ['slug', 'ASC']];

export async function openSas(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const database = openDatabase(path.join(directory, 'accounts.sqlite'));
  const description = { type: DataTypes.TEXT, allowNull: false, defaultValue: '' };
  const position = { type: DataTypes.INTEGER, allowNull: true };
  const divider = { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true };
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
    title: { type: DataTypes.STRING(80), allowNull: false, defaultValue: defaultDirectoryTitle }
  }, { tableName: 'directory_settings', timestamps: false });
  Account.belongsTo(AccountCategory, { as: 'category', foreignKey: 'categoryId' });
  await database.sync();
  await database.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
    const schema = database.getQueryInterface();
    const additions = {
      accounts: { categoryId: categoryColumn, description, position },
      account_categories: { description, position, divider }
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
  const tenantDirectory = tenant => path.join(directory, 'catalogs', tenant.id);
  const imagesFor = tenant => ({
    directory: path.join(tenantDirectory(tenant), 'uploads'),
    urlPrefix: `/${tenant.slug}/images/uploads/`
  });

  function catalogFor(tenant) {
    if (!catalogs.has(tenant.id)) {
      const folder = tenantDirectory(tenant);
      const opening = mkdir(folder, { recursive: true, mode: 0o700 })
        .then(() => openCatalog(path.join(folder, 'catalog.sqlite')))
        .then(models => ({ ...models, images: imagesFor(tenant) }))
        .catch(error => {
          catalogs.delete(tenant.id);
          throw error;
        });
      catalogs.set(tenant.id, opening);
    }
    return catalogs.get(tenant.id);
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

  return {
    Account, AccountCategory, SuperAdmin, DirectorySettings, catalogFor, imagesFor, tenantDirectory,
    moveCategory: (id, direction) => moveEntry(AccountCategory, { id }, accountCategoryOrder, direction),
    moveAccount: (slug, direction) => moveEntry(Account, { slug }, directoryAccountOrder, direction)
  };
}
