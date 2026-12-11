import { cleanRow, validRow } from '../../catalog/page-content.js';
import { maxPreferenceRows } from '../../public/js/settings.js';
import { list, pageNames, position, resolveSection, sectionKeys, sectionPage, sectionRef, tableRowSchema } from '../page-content.js';
import { invalidDraft } from './schema.js';

export default {
  type: 'append_table_rows',
  properties: {
    page: sectionPage,
    section: sectionRef,
    position,
    rows: { ...list(tableRowSchema), minItems: 1 }
  },

  preview({ page, section, position, rows }, draft) {
    const current = resolveSection(draft, page, section);
    const before = current.blocks?.[position - 1];
    if (before?.type !== 'table' || !Array.isArray(before.rows)) throw invalidDraft('Le tableau indiqué est introuvable ou invalide.');
    if (!rows.every(validRow)) throw invalidDraft('Chaque nouvelle ligne doit avoir un intitulé et une valeur.');
    const available = maxPreferenceRows - before.rows.length;
    if (rows.length > available) throw invalidDraft('Le tableau a atteint sa limite de lignes.');
    const after = { ...before, rows: [...before.rows, ...rows.map(cleanRow)] };
    current.blocks[position - 1] = after;
    return { pageName: pageNames[page], sectionTitle: current.title, before, after, available };
  },

  async apply({ page, section, position }, { after }, { editSettings }) {
    const settings = await editSettings();
    settings[sectionKeys[page]][section.position - 1].blocks[position - 1] = after;
  }
};
