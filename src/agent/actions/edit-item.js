import { editableItemValues, itemProperties } from './item-fields.js';
import { id } from './schema.js';

export default {
  type: 'edit_item',
  properties: { id, ...itemProperties },

  preview(action, draft) {
    const before = draft.snapshotItem(action.id);
    const category = draft.findCategory(action.category);
    const after = editableItemValues(action, category.id, before, draft.images);
    draft.items.set(action.id, { ...draft.items.get(action.id), ...after });
    return { before, categoryName: category.name, after };
  },

  async apply(action, preview, { catalog, options, resolveCategoryId, obsoleteImages, resolveImage }) {
    const image = await resolveImage(preview.after.image);
    const values = { ...preview.after, image, category_id: resolveCategoryId(preview.after.category_id) };
    await catalog.Item.update(values, { ...options, where: { id: action.id } });
    if (preview.before.image !== values.image) obsoleteImages.add(preview.before.image);
  }
};
