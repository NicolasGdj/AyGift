import { maxPreferenceRows } from '../../public/js/settings.js';
import { blockSchema, carouselItems, checkedBlock, list, pageNames, resolveSection, sectionKeys, sectionPage, sectionRef, sectionText } from '../page-content.js';
import { invalidDraft, nullable, text } from './schema.js';

export default {
  type: 'edit_page_section',
  properties: {
    page: sectionPage,
    section: nullable(sectionRef),
    title: nullable(text(80)),
    intro: nullable(text(1500)),
    examples: nullable(text(800)),
    blocks: nullable(list(blockSchema))
  },

  preview(action, draft) {
    const { page, section, blocks } = action;
    const entries = draft.settings[sectionKeys[page]];
    const current = section ? resolveSection(draft, page, section) : null;
    if (!current && entries.length >= maxPreferenceRows) throw invalidDraft('La page a atteint sa limite de sections.');
    if (current && blocks !== null) throw invalidDraft('Utilisez une action de bloc pour modifier les blocs d’une section existante.');
    if (page === 'profile' && action.examples !== null) throw invalidDraft('Les exemples sont réservés à la page Pas pour moi.');
    const before = current ? sectionText(page, current) : null;
    const title = action.title?.trim() ?? before?.title;
    const intro = action.intro?.trim() ?? before?.intro ?? '';
    const examples = action.examples?.trim() ?? before?.examples ?? (page === 'avoid' ? '' : null);
    if (!title) throw invalidDraft('Indiquez le titre de la section.');
    if (page === 'avoid' && intro.length > 500) throw invalidDraft('La description doit comporter 500 caractères au maximum.');

    const after = { title, intro, examples };
    if (current) Object.assign(current, storedFields(page, after));
    else {
      after.blocks = (blocks ?? []).map(block => checkedBlock(block, draft));
      entries.push({ ...storedFields(page, after), blocks: after.blocks.slice() });
    }
    return { page, pageName: pageNames[page], before, after, items: carouselItems(after.blocks ?? [], draft) };
  },

  async apply({ page, section }, { after }, { editSettings }) {
    const settings = await editSettings();
    const fields = storedFields(page, after);
    if (section) Object.assign(settings[sectionKeys[page]][section.position - 1], fields);
    else settings[sectionKeys[page]].push({ ...fields, blocks: after.blocks });
  }
};

function storedFields(page, { title, intro, examples }) {
  return page === 'avoid' ? { title, description: intro, examples } : { title, intro };
}
