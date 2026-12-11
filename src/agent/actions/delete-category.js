import { id } from './schema.js';

export default {
  type: 'delete_category',
  properties: { id },
  requiresReservations: true,

  preview(action, draft) {
    const key = String(action.id);
    const before = draft.findCategory(key);
    const affected = [...draft.items.values()].filter(item => String(item.category_id) === key);
    let reservations = 0;
    for (const item of affected) {
      reservations += draft.reservations.get(item.id) || 0;
      draft.items.delete(item.id);
    }
    draft.categories.delete(key);
    return { before, affected, reservations };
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
