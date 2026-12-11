import { id } from './schema.js';

export default {
  type: 'delete_item',
  properties: { id },
  requiresReservations: true,

  preview(action, draft) {
    const before = draft.snapshotItem(action.id);
    draft.items.delete(action.id);
    return { before, reservations: draft.reservations.get(action.id) || 0 };
  },

  async apply(action, preview, { catalog, options, obsoleteImages }) {
    await catalog.ItemBook.destroy({ ...options, where: { item_id: action.id } });
    await catalog.Item.destroy({ ...options, where: { id: action.id } });
    obsoleteImages.add(preview.before.image);
  }
};
