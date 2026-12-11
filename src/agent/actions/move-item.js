import { movedItemValues } from './item-fields.js';
import { categoryReference, id } from './schema.js';

export default {
  type: 'move_item',
  properties: { id, category: categoryReference },

  preview(action, draft) {
    const before = draft.snapshotItem(action.id);
    const category = draft.findCategory(action.category);
    const after = movedItemValues(before, category.id);
    draft.items.set(action.id, { ...draft.items.get(action.id), ...after });
    return { before, categoryName: category.name, after };
  },

  async apply(action, { after }, { catalog, options, resolveCategoryId }) {
    await catalog.Item.update({ category_id: resolveCategoryId(after.category_id) }, { ...options, where: { id: action.id } });
  }
};
