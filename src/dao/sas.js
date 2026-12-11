import { DataTypes, Transaction } from 'sequelize';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { openDatabase } from './db.js';
import { openCatalog } from './index.js';

export async function openSas(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const database = openDatabase(path.join(directory, 'accounts.sqlite'));
  const AccountCategory = database.define('AccountCategory', {
    name: { type: DataTypes.STRING(60), allowNull: false },
    nameKey: { type: DataTypes.STRING, allowNull: false, unique: true },
    displayName: { type: DataTypes.STRING(60), allowNull: false, defaultValue: '' }
  }, { tableName: 'account_categories' });
  const categoryColumn = {
    type: DataTypes.INTEGER, allowNull: true, references: { model: 'account_categories', key: 'id' }
  };
  const Account = database.define('Account', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    slug: { type: DataTypes.STRING(48), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(80), allowNull: false },
    categoryId: categoryColumn,
    passwordHash: DataTypes.STRING,
    otpSecret: DataTypes.STRING,
    credentialsVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    lastOtpStep: { type: DataTypes.INTEGER, allowNull: false, defaultValue: -1 }
  }, { tableName: 'accounts' });
  const SuperAdmin = database.define('SuperAdmin', {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    lastOtpStep: { type: DataTypes.INTEGER, allowNull: false, defaultValue: -1 }
  }, { tableName: 'super_admin', timestamps: false });
  Account.belongsTo(AccountCategory, { as: 'category', foreignKey: 'categoryId' });
  await database.sync();
  await database.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
    const schema = database.getQueryInterface();
    const columns = await schema.describeTable('accounts', { transaction });
    if (!columns.categoryId) await schema.addColumn('accounts', 'categoryId', categoryColumn, { transaction });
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

  return { Account, AccountCategory, SuperAdmin, catalogFor, imagesFor, tenantDirectory };
}
