import { copyFields, getCopy, pageNames, setCopy } from '../page-content.js';
import { invalidDraft, text } from './schema.js';

export default {
  type: 'set_page_copy',
  properties: {
    field: { type: 'string', enum: [...copyFields.keys()] },
    value: text(500)
  },

  preview({ field, value }, { settings }) {
    const definition = copyFields.get(field);
    const before = getCopy(settings, definition);
    const trimmed = value.trim();
    if (trimmed.length > definition.limit || (definition.required && !trimmed)) {
      throw invalidDraft(`Vérifiez le champ « ${definition.label} » (${definition.limit} caractères maximum).`);
    }
    const after = trimmed || definition.fallback || '';
    setCopy(settings, definition, after);
    return { label: definition.label, pageName: pageNames[definition.page], limit: definition.limit,
      required: Boolean(definition.required), before, after };
  },

  async apply({ field }, { after }, { editSettings }) {
    setCopy(await editSettings(), copyFields.get(field), after);
  }
};
