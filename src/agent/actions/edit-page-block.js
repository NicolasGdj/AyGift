import { maxPreferenceRows } from '../../public/js/settings.js';
import { blockSchema, carouselItems, checkedBlock, pageNames, position, resolveSection, sectionKeys, sectionPage, sectionRef } from '../page-content.js';
import { invalidDraft, nullable } from './schema.js';

function removedTableRows(before, after) {
  if (before?.type !== 'table' || !Array.isArray(before.rows)) return [];
  const remaining = new Map();
  for (const { label } of after.type === 'table' ? after.rows : []) {
    remaining.set(label, (remaining.get(label) ?? 0) + 1);
  }
  return before.rows.filter(row => {
    if (typeof row?.label !== 'string') return false;
    const { label } = row;
    const count = remaining.get(label) ?? 0;
    if (count > 0) remaining.set(label, count - 1);
    return count === 0;
  });
}

export default {
  type: 'edit_page_block',
  properties: {
    page: sectionPage,
    section: sectionRef,
    position: nullable(position),
    block: blockSchema
  },

  preview(action, draft) {
    const { page, section, position } = action;
    const current = resolveSection(draft, page, section);
    const blocks = current.blocks ??= [];
    const index = position === null ? blocks.length : position - 1;
    const before = position === null ? null : blocks[index];
    if (position !== null && !before) throw invalidDraft('Le bloc indiqué est introuvable.');
    if (position === null && blocks.length >= maxPreferenceRows) throw invalidDraft('La section a atteint sa limite de blocs.');
    const after = checkedBlock(action.block, draft);
    blocks[index] = after;
    return { page, pageName: pageNames[page], sectionTitle: current.title, before, after,
      removedRows: removedTableRows(before, after), items: carouselItems([before, after], draft) };
  },

  async apply({ page, section, position }, { after }, { editSettings }) {
    const settings = await editSettings();
    const blocks = settings[sectionKeys[page]][section.position - 1].blocks ??= [];
    if (position === null) blocks.push(after);
    else blocks[position - 1] = after;
  }
};
