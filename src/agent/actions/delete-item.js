import { id } from './schema.js';

export default {
  type: 'delete_item',
  properties: { id },

  preview(action, draft) {
    const before = draft.snapshotItem(action.id);
    draft.items.delete(action.id);
    return { before };
  },

  async apply(action, preview, { catalog, options, obsoleteImages }) {
    await catalog.ItemBook.destroy({ ...options, where: { item_id: action.id } });
    await catalog.Item.destroy({ ...options, where: { id: action.id } });
    obsoleteImages.add(preview.before.image);
  }
};
