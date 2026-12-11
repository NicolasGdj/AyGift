import Ajv from 'ajv';
import createItem from './actions/create-item.js';
import editItem from './actions/edit-item.js';
import moveItem from './actions/move-item.js';
import deleteItem from './actions/delete-item.js';
import createCategory from './actions/create-category.js';
import deleteCategory from './actions/delete-category.js';
import setColor from './actions/set-color.js';
import setPage from './actions/set-page.js';
import setTopPicks from './actions/set-top-picks.js';
import renewInterest from './actions/renew-interest.js';
import renameCategory from './actions/rename-category.js';
import moveCategory from './actions/move-category.js';
import { invalidDraft, strictObject } from './actions/schema.js';

const definitions = new Map();
for (const definition of [
  createItem, editItem, moveItem, deleteItem, renewInterest, createCategory, deleteCategory, renameCategory, moveCategory,
  setTopPicks, setColor, setPage
]) {
  if (definitions.has(definition.type)) throw new Error(`Duplicate Agent action: ${definition.type}`);
  definitions.set(definition.type, definition);
}

export const actionSchema = {
  type: 'array',
  maxItems: 20,
  items: {
    anyOf: [...definitions.values()].map(({ type, properties }) =>
      strictObject({ type: { type: 'string', enum: [type] }, ...properties }))
  }
};

const validate = new Ajv({ strict: false }).compile(actionSchema);

export function resolveActions(actions) {
  if (!validate(actions)) throw invalidDraft('Le brouillon contient une action ou une valeur invalide.');
  return actions.map(action => ({ action, definition: definitions.get(action.type) }));
}
