import { categoryReference, name } from './schema.js';

export default {
  type: 'rename_category',
  properties: { category: categoryReference, name },

  preview(action, draft) {
    const before = draft.findCategory(action.category);
    const after = { ...before, name: action.name.trim() };
    draft.categories.set(action.category, after);
    return { before, after };
  },

  async apply(_action, { after }, { catalog, options, resolveCategoryId }) {
    await catalog.Category.update({ name: after.name }, { ...options, where: { id: resolveCategoryId(after.id) } });
  }
};
