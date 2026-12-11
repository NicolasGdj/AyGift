import { createHash } from 'node:crypto';
import { cleanProfileBlock, requiredWelcomeFields, validProfileBlock, welcomeLimits } from '../catalog/page-content.js';
import { defaultSettings, guestTabLabels, maxFeaturedTitleLength, maxPreferenceRows, maxRouletteButtonLength,
  maxTabIntroLength, maxTabTitleLength } from '../public/js/settings.js';
import { id, invalidDraft, strictObject, text } from './actions/schema.js';

export const sectionKeys = { profile: 'profileCategories', avoid: 'avoidGroups' };
export const pageNames = {
  ...guestTabLabels, welcome: 'Page de connexion', featured: 'Mise en avant'
};
export const sectionPage = { type: 'string', enum: Object.keys(sectionKeys) };
export const position = { ...id, maximum: maxPreferenceRows };
export const sectionRef = strictObject({
  position,
  version: { type: 'string', pattern: '^[a-f0-9]{64}$' }
});
export const list = (items, maxItems = maxPreferenceRows) => ({ type: 'array', maxItems, items });
export const tableRowSchema = strictObject({ label: text(60), value: text(60) });
export const blockSchema = {
  anyOf: Object.entries({
    text: { text: text(1500) },
    table: {
      headers: { ...list(text(60), 2), minItems: 2 },
      rows: list(tableRowSchema)
    },
    colors: { colors: list(strictObject({ label: text(60), hex: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' } })) },
    carousel: { title: text(80), itemIds: list(id) }
  }).map(([type, properties]) => strictObject({ type: { type: 'string', enum: [type] }, ...properties }))
};

const welcomeLabels = {
  siteName: 'Nom du site', ownerName: 'Nom du propriétaire', title: 'Titre d’accueil', description: 'Texte d’accueil',
  guestButton: 'Bouton invité', adminButton: 'Bouton administrateur', loginTitle: 'Titre de connexion', loginDescription: 'Texte de connexion'
};

export const copyFields = new Map([
  ...Object.keys(guestTabLabels).flatMap(page => [
    [`${page}_title`, { page, label: 'Titre de la page', limit: maxTabTitleLength, path: ['guestTabTitles', page], optionalKey: true }],
    [`${page}_intro`, { page, label: 'Introduction', limit: maxTabIntroLength, path: ['guestTabIntros', page], optionalKey: true }]
  ]),
  ...Object.entries(welcomeLimits).map(([field, limit]) => [
    `welcome_${field}`, { page: 'welcome', label: welcomeLabels[field], limit, path: ['welcome', field],
      required: requiredWelcomeFields.includes(field) }
  ]),
  ['avoid_categories_intro', { page: 'avoid', label: 'Texte avant les catégories', limit: 500, path: ['avoidIntro'] }],
  ['roulette_button', { page: 'roulette', label: 'Texte du bouton', limit: maxRouletteButtonLength, path: ['roulette', 'buttonLabel'] }],
  ...['featuredTitle', 'recentTitle'].map((key, index) => [
    index === 0 ? 'featured_title' : 'recent_title', {
      page: 'featured', label: index === 0 ? 'Titre du Top' : 'Titre des envies récentes',
      limit: maxFeaturedTitleLength, path: [key], fallback: defaultSettings[key]
    }
  ])
]);

export function getCopy(settings, { path: [group, key] }) {
  return (key ? settings[group]?.[key] : settings[group]) ?? '';
}

export function setCopy(settings, { path: [group, key], optionalKey }, value) {
  if (!key) settings[group] = value;
  else if (optionalKey && !value) delete settings[group][key];
  else settings[group][key] = value;
}

export function sectionVersion(section) {
  return createHash('sha256').update(JSON.stringify(section)).digest('hex');
}

export function resolveSection(draft, page, reference) {
  const index = reference.position - 1;
  if (draft.pageSectionVersions[page]?.[index] !== reference.version) {
    const error = invalidDraft('La section a changé. Relisez la page avant de proposer cette modification.');
    if (draft.approving) error.status = 409;
    throw error;
  }
  return draft.settings[sectionKeys[page]][index];
}

export function sectionText(page, section) {
  return {
    title: section.title,
    intro: (page === 'avoid' ? section.description : section.intro) ?? '',
    examples: page === 'avoid' ? section.examples ?? '' : null
  };
}

export function checkedBlock(block, draft) {
  if (!validProfileBlock(block)) throw invalidDraft('Vérifiez le contenu du bloc et les champs obligatoires.');
  if (block.type === 'carousel' && block.itemIds.some(itemId => !draft.items.has(itemId))) {
    throw invalidDraft('Le carrousel doit utiliser des articles existants du catalogue.');
  }
  return cleanProfileBlock(block);
}

export function carouselItems(blocks, draft) {
  const ids = new Set(blocks.flatMap(block => block?.type === 'carousel' ? block.itemIds : []));
  return [...ids].map(id => draft.items.get(id)).filter(Boolean).map(({ id, name }) => ({ id, name }));
}
