import { Sequelize } from 'sequelize';

export function openDatabase(storage) {
  return new Sequelize({ dialect: 'sqlite', storage, logging: false });
}
