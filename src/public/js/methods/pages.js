import { moveEntry } from '../reorder-list.js';

const editorKeys = new WeakMap();
let nextEditorKey = 0;
const countLabel = (count, label) => count ? `${count} ${label}${count > 1 ? 's' : ''}` : 'À compléter';

export const profileBlockTypes = {
  text: { label: 'Texte', icon: 'text', value: { type: 'text', text: '' } },
  table: { label: 'Tableau', icon: 'table', value: { type: 'table', headers: ['Intitulé', 'Valeur'], rows: [] } },
  colors: { label: 'Palette de couleurs', icon: 'palette', value: { type: 'colors', colors: [] } },
  carousel: { label: 'Carrousel d’articles', icon: 'gift', value: { type: 'carousel', title: '', itemIds: [] } }
};

const emptySection = { title: 'Nouvelle section', intro: '', blocks: [] };
const emptyGroup = { title: 'Nouvelle catégorie', description: '', examples: '' };

export const pageTemplates = {
  profile: [
    { title: 'Me présenter', description: 'Un message court pour accueillir les invités.', icon: 'text',
      value: { ...emptySection, title: 'À propos de moi', blocks: [{ type: 'text', text: 'Voici quelques repères pour choisir un cadeau qui me fera plaisir.' }] } },
    { title: 'Mes tailles', description: 'Un tableau pour les vêtements et les pointures.', icon: 'table',
      value: { ...emptySection, title: 'Mes tailles', blocks: [{ type: 'table', headers: ['Vêtement ou accessoire', 'Taille'], rows: [] }] } },
    { title: 'Mes couleurs', description: 'Une palette de teintes préférées.', icon: 'palette',
      value: { ...emptySection, title: 'Mes couleurs préférées', blocks: [{ type: 'colors', colors: [] }] } },
    { title: 'Mes favoris', description: 'Une sélection d’articles du catalogue.', icon: 'gift',
      value: { ...emptySection, title: 'Mes favoris', blocks: [{ type: 'carousel', title: 'Mes valeurs sûres', itemIds: [] }] } },
    { title: 'Présentation complète', description: 'Une introduction, des tailles, une palette et des favoris.', icon: 'text',
      value: {
        ...emptySection, title: 'Mes préférences',
        blocks: [
          { type: 'text', text: 'Voici quelques repères pour choisir un cadeau qui me fera plaisir.' },
          { type: 'table', headers: ['Vêtement ou accessoire', 'Taille'], rows: [] },
          { type: 'colors', colors: [] },
          { type: 'carousel', title: 'Mes favoris', itemIds: [] }
        ]
      } },
    { title: 'Section vide', description: 'Une section à composer librement.', icon: 'plus', value: emptySection }
  ],
  avoid: [
    { title: 'Parfums prononcés', description: 'Pour indiquer une préférence pour les senteurs douces.', icon: 'text',
      value: { title: 'Parfums prononcés', description: 'Je préfère les versions sans parfum ou légèrement parfumées.', examples: 'Bougies très parfumées\nParfums d’intérieur' } },
    { title: 'Objets encombrants', description: 'Pour les cadeaux qui demandent de la place.', icon: 'gift',
      value: { title: 'Objets encombrants', description: 'Je privilégie les petits objets faciles à ranger.', examples: 'Décoration grand format\nAppareils volumineux' } },
    { title: 'Couleurs à éviter', description: 'Une palette pour montrer les teintes à écarter.', icon: 'palette',
      value: { ...emptyGroup, title: 'Couleurs à éviter', blocks: [{ type: 'colors', colors: [] }] } },
    { title: 'Articles à éviter', description: 'Des exemples choisis dans le catalogue.', icon: 'gift',
      value: { ...emptyGroup, title: 'Articles à éviter', blocks: [{ type: 'carousel', title: 'Quelques exemples', itemIds: [] }] } },
    { title: 'Catégorie vide', description: 'Une catégorie à compléter librement.', icon: 'plus', value: emptyGroup }
  ]
};

export const pageViews = [
  { view: 'welcome', icon: 'home', detail: 'Accueil, texte et boutons de connexion.' },
  { view: 'profile', icon: 'text', detail: 'Présentation, tailles, couleurs et articles favoris.' },
  { view: 'avoid', icon: 'minus', detail: 'Cadeaux à éviter.' },
  { view: 'featured', icon: 'gift', detail: 'Top et envies récentes.' },
  { view: 'roulette', icon: 'shuffle', detail: 'Tirage d’une idée cadeau et réglages de la page.' }
];

export function editorKey(entry) {
  if (!editorKeys.has(entry)) editorKeys.set(entry, ++nextEditorKey);
  return editorKeys.get(entry);
}

export const pageMethods = {
  moveEntry,
  editorKey,
  togglePageSection(section) {
    this.activePageSection = this.activePageSection === section ? null : section;
  },
  addPageSection(template) {
    const entries = this.editablePageSections;
    if (entries.length >= this.preferenceLimit) return;
    entries.push(structuredClone(template.value));
    const section = entries.at(-1);
    this.activePageSection = section;
    this.showPageTemplates = false;
    this.$nextTick(() => document.getElementById('page-section-' + this.editorKey(section))
      ?.scrollIntoView({ block: 'nearest' }));
  },
  removePageSection(entries, index) {
    if (entries[index] === this.activePageSection) this.activePageSection = null;
    entries.splice(index, 1);
  },
  blockLabel(block) {
    return (block.type === 'carousel' && block.title) || profileBlockTypes[block.type].label;
  },
  blockSummary(block) {
    switch (block.type) {
      case 'text': return block.text;
      case 'table': return countLabel(block.rows.length, 'ligne');
      case 'colors': return countLabel(block.colors.length, 'couleur');
      case 'carousel': return countLabel(block.itemIds.length, 'article');
    }
  },
  openProfileEditor(section, original = null) {
    this.profileEditor = { section, original, block: original && JSON.parse(JSON.stringify(original)) };
  },
  chooseBlockType(type) {
    this.profileEditor.block = structuredClone(profileBlockTypes[type].value);
    this.$nextTick(() => document.querySelector('.page-editor-dialog .editor-fields :is(input, textarea, button)')?.focus());
  },
  closeProfileEditor() {
    this.profileEditor = null;
    if (this.profilePicker) {
      this.profilePicker = null;
      this.clearFilters();
      this.resetCatalog();
    }
  },
  applyProfileBlock() {
    const { section, original, block } = this.profileEditor;
    if (original) section.blocks.splice(section.blocks.indexOf(original), 1, block);
    else if ((section.blocks?.length ?? 0) < this.preferenceLimit) (section.blocks ||= []).push(block);
    this.closeProfileEditor();
  },
  toggleFeaturedPicker() {
    this.featuredPicker = !this.featuredPicker;
    this.clearFilters();
    this.queueCatalog(0);
  },
  previewDraftPage(view) {
    if (this.isDraftPreview) return;
    this.previewReturn = { view: this.adminView, section: this.activePageSection, scrollTop: window.scrollY };
    this.changeAdminView('preview', { keepDraft: true });
    this.changeGuestView(view);
  },
  returnFromPreview() {
    if (!this.previewReturn) return;
    const { view, section, scrollTop } = this.previewReturn;
    this.changeAdminView(view, { keepDraft: true });
    this.activePageSection = section;
    this.$nextTick(() => window.scrollTo(0, scrollTop));
  }
};
