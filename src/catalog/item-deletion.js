import { Transaction } from 'sequelize';
import { removeUnusedImage } from '../routes/itemImages.js';

export async function deleteCatalogItems({ sequelize, Item, ItemBook, images }, ids) {
  const deleted = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
    const where = { id: ids };
    const items = await Item.findAll({ attributes: ['id', 'image'], where, transaction });
    if (items.length !== ids.length) return null;
    await ItemBook.destroy({ where: { item_id: ids }, transaction });
    await Item.destroy({ where, transaction });
    return items;
  });
  if (!deleted) return false;
  const urls = new Set(deleted.map(item => item.image));
  await Promise.all([...urls].map(url => removeUnusedImage(images, Item, url)));
  return true;
}
