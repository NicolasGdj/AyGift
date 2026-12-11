import { id } from './schema.js';

export default {
  type: 'delete_category',
  properties: { id },

  preview(action, draft) {
    const key = String(action.id);
    const before = draft.findCategory(key);
    const affected = [...draft.items.values()].filter(item => String(item.category_id) === key);
    for (const item of affected) draft.items.delete(item.id);
    draft.categories.delete(key);
    return { before, affected };
  },

  async apply(action, _preview, { catalog, options, obsoleteImages }) {
    const where = { category_id: action.id };
    const affected = await catalog.Item.findAll({ ...options, where });
    await catalog.ItemBook.destroy({ ...options, where: { item_id: affected.map(item => item.id) } });
    for (const item of affected) obsoleteImages.add(item.image);
    await catalog.Item.destroy({ ...options, where });
    await catalog.Category.destroy({ ...options, where: { id: action.id } });
  }
};
