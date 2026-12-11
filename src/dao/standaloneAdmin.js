import { DataTypes } from 'sequelize';

export async function openStandaloneAdmin(sequelize) {
  const StandaloneAdmin = sequelize.define('StandaloneAdmin', {
    id: { type: DataTypes.STRING(64), primaryKey: true },
    lastOtpStep: { type: DataTypes.INTEGER, allowNull: false, defaultValue: -1 }
  }, { tableName: 'standalone_admin', timestamps: false });
  await StandaloneAdmin.sync();
  return StandaloneAdmin;
}
