import { orderedCategories } from '../../public/js/settings.js';
import { categoryReference, id, invalidDraft } from './schema.js';

export default {
  type: 'move_category',
  properties: { category: categoryReference, position: id },

  preview(action, draft) {
    const category = draft.findCategory(action.category);
    const before = orderedCategories([...draft.categories.values()], draft.settings.categoryOrder)
      .map(({ id, name }) => ({ id, name }));
    if (action.position > before.length) throw invalidDraft(`Choisissez une position entre 1 et ${before.length}.`);
    const originalPosition = before.findIndex(item => item.id === category.id);
    const after = before.filter(item => item.id !== category.id);
    after.splice(action.position - 1, 0, before[originalPosition]);
    draft.settings.categoryOrder = after.map(item => item.id);
    return { before, after, categoryName: category.name, from: originalPosition + 1, to: action.position };
  },

  async apply(_action, { after }, { editSettings, resolveCategoryId }) {
    const settings = await editSettings();
    settings.categoryOrder = after.map(item => resolveCategoryId(item.id));
  }
};
