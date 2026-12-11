import { editableItemValues, itemProperties } from './item-fields.js';

export default {
  type: 'create_item',
  properties: itemProperties,

  preview(action, draft, index) {
    const category = draft.findCategory(action.category);
    const after = editableItemValues(action, category.id, null, draft.images);
    const id = `draft-${index}`;
    draft.items.set(id, { ...after, id });
    return { categoryName: category.name, after };
  },

  async apply(_action, { after }, { catalog, options, resolveCategoryId, resolveImage }) {
    const image = await resolveImage(after.image);
    await catalog.Item.create({ ...after, image, category_id: resolveCategoryId(after.category_id) }, options);
  }
};
