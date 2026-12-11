import { render } from '/render/agent-proposal.js';
import { agentItemSelection } from './agent-item-selection.js';
import { agentPageContent, agentPageEditor } from './agent-page.js';
import { formatPrice } from './methods/items.js';
import { guestPageVisibility, guestTabLabels } from './settings.js';

const itemTypes = ['create_item', 'edit_item', 'move_item', 'delete_item', 'renew_interest'];
const labels = {
  create_item: 'Nouvel article', edit_item: 'Article modifié', move_item: 'Article déplacé',
  delete_item: 'Article à supprimer', create_category: 'Nouvelle catégorie', delete_category: 'Catégorie à supprimer',
  rename_category: 'Catégorie renommée', move_category: 'Ordre des catégories',
  renew_interest: 'Envie renouvelée', set_top_picks: 'Top 3',
  set_color: 'Couleur du site', set_page: 'Visibilité',
  edit_page_section: 'Section de page', edit_page_block: 'Bloc de page', append_table_rows: 'Lignes ajoutées au tableau',
  set_page_copy: 'Texte de page'
};
const colors = { accent: 'Accent', background: 'Fond de page', surface: 'Surface des cartes', text: 'Texte', reservation: 'Réservations' };
const pages = {
  ...Object.fromEntries(Object.entries(guestPageVisibility).map(([view, key]) => [key, guestTabLabels[view]])),
  featuredEnabled: 'Mise en avant', recentEnabled: 'Envies récentes'
};
const settingLabels = { ...colors, ...pages };

export const agentProposal = {
  render,
  components: { AgentItemSelection: agentItemSelection, AgentPageContent: agentPageContent, AgentPageEditor: agentPageEditor },
  props: { state: Object, categories: Array, working: Boolean, error: String, photos: Map },
  emits: ['change', 'approve', 'reject', 'editing', 'article'],
  data() {
    return { labels, colors, pages, edit: null, editIndex: null };
  },
  computed: {
    editableFields() { return this.edit && !['delete_item', 'delete_category'].includes(this.edit.type); },
    groups() {
      const groups = [];
      for (const [index, preview] of this.state.previews.entries()) {
        const catalogCards = ['create_item', 'edit_item'].includes(preview.type);
        const card = { preview, index, id: index };
        const previous = groups.at(-1);
        if (catalogCards && previous?.catalogCards) previous.cards.push(card);
        else groups.push({ start: index, catalogCards, cards: [card] });
      }
      return groups;
    },
    categoryOptions() {
      return [
        ...this.categories.map(({ id, name }) => ({ id: String(id), name })),
        ...this.state.actions.filter(action => action.type === 'create_category').map(action => ({ id: action.ref, name: action.name }))
      ];
    },
    categoryNames() { return Object.fromEntries(this.categoryOptions.map(({ id, name }) => [id, name])); }
  },
  watch: {
    'state.revision'() { this.closeEditor(); }
  },
  methods: {
    formatPrice,
    isItem(preview) { return itemTypes.includes(preview.type); },
    isPageChange({ type }) { return ['edit_page_section', 'edit_page_block', 'append_table_rows', 'set_page_copy'].includes(type); },
    actionIcon(type) {
      return { set_color: 'palette', set_page: 'eye', set_top_picks: 'gift', move_category: 'grip', append_table_rows: 'table' }[type] || 'folder';
    },
    titleOf(preview) {
      if (this.isPageChange(preview)) {
        return preview.pageName + ' · ' + (preview.sectionTitle || preview.after?.title || preview.label);
      }
      return preview.after?.name || preview.before?.name || preview.categoryName || settingLabels[preview.key] || labels[preview.type];
    },
    itemSummary(preview) {
      const { price } = preview.after || preview.before;
      return [preview.categoryName || preview.before?.categoryName, price == null ? null : formatPrice(price)]
        .filter(Boolean).join(' · ');
    },
    isProductLink(value) { return typeof value === 'string' && value.startsWith('https://'); },
    article(preview) { return this.withDraftPhoto(preview.after); },
    withDraftPhoto(item) {
      const { image } = item;
      return { ...item, image: image?.startsWith('draft-image:') ? this.photos.get(image) || '' : image };
    },
    openArticle(preview, index, details) {
      this.$emit('article', { item: this.article(preview), index, preview: details, before: preview.before, categories: this.categoryOptions });
    },
    openEditor(index) {
      this.editIndex = index;
      this.edit = JSON.parse(JSON.stringify(this.state.actions[index]));
      this.$emit('editing', true);
      this.$nextTick(() => {
        const editor = this.$el.querySelector('.agent-edit');
        editor?.scrollIntoView({ block: 'nearest' });
        editor?.querySelector('input, select, textarea, button')?.focus({ preventScroll: true });
      });
    },
    closeEditor() {
      if (this.editIndex === null) return;
      const index = this.editIndex;
      this.editIndex = null;
      this.edit = null;
      this.$emit('editing', false);
      this.$nextTick(() => this.$el.querySelector(`[data-agent-edit="${index}"]`)?.focus({ preventScroll: true }));
    },
    saveEditor() {
      const actions = this.state.actions.slice();
      actions[this.editIndex] = { ...this.edit };
      this.$emit('change', actions);
    },
    removeAction(target) {
      this.$emit('change', this.state.actions.filter((_, index) => index !== target));
    }
  }
};
