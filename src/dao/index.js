import { openDatabase } from './db.js';
import { defineCategory } from './category.js';
import { defineItem } from './item.js';
import { defineItemBook } from './itemBook.js';
import { defineSiteSettings } from './siteSettings.js';

export async function openCatalog(storage) {
  const sequelize = openDatabase(storage);
  try {
    const Category = defineCategory(sequelize);
    const Item = defineItem(sequelize, Category);
    const ItemBook = defineItemBook(sequelize, Item);
    const SiteSettings = defineSiteSettings(sequelize);
    await sequelize.sync({ alter: false });
    return { sequelize, Category, Item, ItemBook, SiteSettings };
  } catch (error) {
    await sequelize.close();
    throw error;
  }
}
