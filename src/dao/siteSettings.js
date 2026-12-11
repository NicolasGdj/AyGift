import { DataTypes } from 'sequelize';
import { defaultSettings, legacyProfileCategories } from '../public/js/settings.js';
import { legacyDefaultColors } from '../public/js/themes.js';

export function defineSiteSettings(sequelize) {
  const SiteSettings = sequelize.define('SiteSettings', {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    settings: { type: DataTypes.JSON, allowNull: false }
  }, { tableName: 'site_settings', timestamps: false });
  return SiteSettings;
}

export async function readSiteSettings(SiteSettings, { migrateProfile = true, transaction } = {}) {
  const row = await SiteSettings.findByPk(1, { transaction });
  const saved = row?.settings;
  const settings = {
    ...structuredClone(defaultSettings),
    categoryLayout: saved ? 'bar' : defaultSettings.categoryLayout,
    ...saved,
    colors: { ...(saved ? legacyDefaultColors : defaultSettings.colors), ...saved?.colors },
    appearance: { ...defaultSettings.appearance, navigation: saved ? 'pills' : defaultSettings.appearance.navigation, ...saved?.appearance },
    roulette: { ...defaultSettings.roulette, ...saved?.roulette },
    welcome: { ...defaultSettings.welcome, ...saved?.welcome }
  };
  settings.profileCategories = saved?.profileCategories ?? (migrateProfile ? legacyProfileCategories(settings) : null);
  return settings;
}
