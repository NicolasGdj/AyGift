import { invalidDraft, name, nullable, text } from './schema.js';

export default {
  type: 'create_category',
  properties: {
    name,
    description: nullable(text(1000)),
    ref: { type: 'string', pattern: '^new:[a-z0-9-]{1,32}$' }
  },

  preview(action, draft) {
    if (draft.categories.has(action.ref)) throw invalidDraft('Deux catégories utilisent la même référence.');
    const after = { name: action.name.trim(), description: action.description, id: action.ref };
    draft.categories.set(action.ref, after);
    return { after };
  },

  async apply(action, preview, { catalog, options, createdCategories }) {
    const { name, description } = preview.after;
    const created = await catalog.Category.create({ name, description }, options);
    createdCategories.set(action.ref, created.id);
  }
};
