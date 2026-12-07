import { DataTypes } from 'sequelize';
import { defaultSettings, legacyProfileCategories } from '../public/js/settings.js';

export function defineSiteSettings(sequelize) {
  const SiteSettings = sequelize.define('SiteSettings', {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    settings: { type: DataTypes.JSON, allowNull: false }
  }, { tableName: 'site_settings', timestamps: false });
  return SiteSettings;
}

export async function readSiteSettings(SiteSettings, { migrateProfile = true } = {}) {
  const row = await SiteSettings.findByPk(1);
  const saved = row?.settings;
  const settings = {
    ...defaultSettings,
    ...saved,
    colors: { ...defaultSettings.colors, ...saved?.colors },
    appearance: { ...defaultSettings.appearance, ...saved?.appearance },
    welcome: { ...defaultSettings.welcome, ...saved?.welcome }
  };
  settings.profileCategories = saved?.profileCategories ?? (migrateProfile ? legacyProfileCategories(settings) : null);
  return settings;
}
