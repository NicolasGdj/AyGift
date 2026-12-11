import { authMethods } from './methods/auth.js';
import { dataMethods, emptyPage } from './methods/data.js';
import { formatPrice, itemMethods } from './methods/items.js';
import { uiMethods } from './methods/ui.js';
import { bulkExample, bulkMethods } from './methods/bulk.js';
import { settingsMethods } from './methods/settings.js';
import { adminTabLabels, defaultSettings, guestTabLabels, maxFeaturedIds, maxFeaturedLimit, maxFeaturedTitleLength, maxPreferenceRows, maxRouletteButtonLength, maxTabIntroLength, maxTabTitleLength, orderedCategories, rouletteSpeeds, rouletteStyles } from './settings.js';
import { colorLabels, hasLowContrast, palettes, styleOptions } from './themes.js';
import { profileMethods } from './methods/profile.js';
import { cropGeometry, imageMethods } from './methods/images.js';
import { rouletteDisplay, rouletteMethods } from './methods/roulette.js';
import { isSasCatalog } from './catalog-api.js';
import { pageMethods, pageTemplates, pageViews, profileBlockTypes } from './methods/pages.js';
import { reorderList } from './reorder-list.js';
import { articlePicker } from './article-picker.js';
import { menuDirective, quickNavigation, uiIcon } from './navigation.js';
import { priceRange } from './price-range.js';
import { agentChat } from './agent-chat.js';
import { agentProposal } from './agent-proposal.js';
import { agentTopEditor } from './agent-top-editor.js';

const partials = ['welcome', 'main', 'admin', 'pages-admin', 'page-dialogs', 'modals', 'bulk', 'notifications', 'agent', 'agent-proposal', 'gift-shelf', 'item-card'];
const templates = await Promise.all(partials.map(async (name) => {
  const response = await fetch(`/composants/${name}.html`);
  if (!response.ok) throw new Error(`Impossible de charger ${name}`);
  return response.text();
}));
const app = document.getElementById('app');
const pagesTemplate = templates[partials.indexOf('pages-admin')];
app.innerHTML = templates.slice(0, -2).filter((_, index) => !['pages-admin', 'agent', 'agent-proposal'].includes(partials[index]))
  .join('').replace('<!-- admin-pages -->', () => pagesTemplate);

Vue.createApp({
  data() {
    return {
      showWelcome: true,
      welcomeStep: 'choice',
      loginPending: false,
      loginError: '',
      isSasCatalog,
      loginMethod: isSasCatalog ? 'password' : 'otp',
      otpFieldType: CSS.supports('-webkit-text-security', 'disc') ? 'text' : 'password',
      guestName: '',
      guestPending: false,
      guestError: '',
      userName: '',
      defaultOwner: 'Owner',
      isAdmin: false,
      agentEnabled: false,
      token: null,
      credentialStatus: null,
      credentialsPending: false,
      credentialsError: '',
      credentialsNotice: '',
      credentialsQrCode: '',
      adminView: 'articles',
      adminTabLabels,
      guestTabLabels,
      maxTabTitleLength,
      maxTabIntroLength,
      palettes,
      colorLabels,
      styleOptions,
      themePreviewDevice: 'desktop',
      guestView: 'home',
      guestToken: '',
      filtersOpen: false,
      settings: structuredClone(defaultSettings),
      draft: structuredClone(defaultSettings),
      savingSettings: false,
      adminSettingsReady: false,
      featuredLimitMax: maxFeaturedLimit,
      featuredSelectionMax: maxFeaturedIds,
      maxFeaturedTitleLength,
      preferenceLimit: maxPreferenceRows,
      featuredItems: [],
      recentItems: [],
      featuredRequest: 0,
      featuredChoices: {},
      featuredPicker: false,
      profileItems: {},
      profilePicker: null,
      profileRequest: 0,
      profileLoading: false,
      profileError: false,
      pageViews,
      pageTemplates: Vue.markRaw(pageTemplates),
      profileBlockTypes: Vue.markRaw(profileBlockTypes),
      showPageTemplates: false,
      activePageSection: null,
      profileEditor: null,
      previewReturn: null,
      categories: [],
      pages: { articles: emptyPage(), wishlist: emptyPage(), owned: emptyPage() },
      catalogVersion: 0,
      catalogTimer: null,
      selectedCategory: null,
      selectedItem: null,
      agentArticle: null,
      itemReservations: [],
      reservationLoading: false,
      reservationError: false,
      reservationRequest: 0,
      pendingInterests: {},
      pendingReactivations: {},
      searchQuery: '',
      priceMin: '',
      priceMax: '',
      priceSort: '',
      rouletteItems: [],
      rouletteStyles,
      rouletteSpeeds,
      maxRouletteButtonLength,
      rouletteTiles: [],
      roulettePosition: 0,
      rouletteVersion: 0,
      rouletteAnimation: null,
      rouletteResult: null,
      rouletteLoading: false,
      rouletteError: false,
      rouletteSpinning: false,
      rouletteOpening: false,
      showCategoryForm: false,
      categorySaving: false,
      categorySaveError: '',
      showItemForm: false,
      editingCategory: null,
      editingItem: null,
      categoryForm: { name: '', description: '' },
      itemForm: { name: '', description: '', image: '', category_id: null, price: '', link: '', owned: false },
      itemSaving: false,
      itemSaveError: '',
      itemSavedNotice: '',
      imageSource: null,
      imageLoading: false,
      imageError: '',
      imageDragging: false,
      imageZoom: 1,
      imageX: 50,
      imageY: 50,
      imageRotate: 0,
      imageRatio: 'original',
      imageCropActive: false,
      imageCropFrame: 0,
      imagePointers: Vue.markRaw(new Map()),
      imageRequest: 0,
      notifications: [],
      showBulkImport: false,
      bulkJson: '',
      bulkCopyStatus: '',
      bulkImportResult: null
    };
  },
  computed: {
    isRouletteDemo() { return this.isAdmin && this.adminView === 'roulette'; },
    rouletteConfig() { return this.isRouletteDemo ? this.draft.roulette : this.guestSettings.roulette; },
    rouletteButtonLabel() {
      if (this.rouletteSpinning) return 'Tirage en cours…';
      return this.rouletteConfig.buttonLabel || (this.rouletteResult ? 'Relancer la roulette' : 'Lancer la roulette');
    },
    bulkExampleJson() { return bulkExample(this.categoryList[0]?.id); },
    imageFrameRatio() { return this.imageSource ? cropGeometry(this.imageSource, this, this.imageZoom).ratio : 1; },
    isDraftPreview() { return this.isAdmin && this.adminView === 'preview'; },
    publicView() { return !this.isAdmin || this.isDraftPreview; },
    guestSettings() { return this.isDraftPreview ? this.draft : this.settings; },
    previewTheme() { return this.isDraftPreview ? this.themeStyles(this.draft.colors, this.draft.appearance) : null; },
    editablePageSections() { return this.adminView === 'avoid' ? this.draft.avoidGroups : this.draft.profileCategories; },
    adminViews() {
      const views = { ...this.adminTabLabels, ...this.settings.adminTabTitles };
      if (this.agentEnabled) views.agent = 'Agent';
      if (this.credentialStatus) views.security = 'Sécurité';
      return views;
    },
    adminGroup() {
      if (['articles', 'owned', 'categories'].includes(this.adminView)) return 'catalog';
      if (this.adminView === 'pages' || this.pageViews.some(page => page.view === this.adminView)) return 'pages';
      if (['security', 'preview', 'agent'].includes(this.adminView)) return this.adminView;
      return 'customize';
    },
    guestViews() {
      const links = [
        { view: 'home', hash: '#cadeaux' },
        { view: 'owned', hash: '#possede' },
        { view: 'profile', hash: '#en-savoir-plus' }
      ];
      if (this.guestSettings.avoidEnabled || (this.isDraftPreview && this.guestView === 'avoid')) links.push({ view: 'avoid', hash: '#pas-pour-moi' });
      if (this.guestSettings.rouletteEnabled || (this.isDraftPreview && this.guestView === 'roulette')) {
        links.push({ view: 'roulette', hash: '#roulette' });
      }
      const shortLabels = { home: 'Cadeaux', owned: 'Possédés' };
      return links.map(entry => ({
        ...entry,
        label: this.guestSettings.guestTabTitles[entry.view] || this.guestTabLabels[entry.view],
        shortLabel: this.guestSettings.guestTabTitles[entry.view] || shortLabels[entry.view],
        secondary: ['profile', 'avoid'].includes(entry.view)
      }));
    },
    guestHeading() {
      if (this.guestView === 'home' && !this.guestSettings.guestTabTitles.home) {
        return `La liste de ${this.guestSettings.welcome.ownerName || this.defaultOwner}`;
      }
      return this.guestViews.find(entry => entry.view === this.guestView)?.label;
    },
    activePalette() {
      return this.palettes.find(palette => Object.keys(this.colorLabels).every(key => palette.colors[key] === this.draft.colors[key]));
    },
    lowPaletteContrast() { return hasLowContrast(this.draft.colors); },
    activeFilterCount() {
      return [this.selectedCategory !== null, this.priceMin !== '', this.priceMax !== '', this.priceSort !== ''].filter(Boolean).length;
    },
    owner() { return this.settings.welcome.ownerName || this.defaultOwner; },
    categoryList() { return orderedCategories(this.categories, this.guestSettings.categoryOrder); },
    categoryNames() { return Object.fromEntries(this.categories.map(category => [category.id, category.name])); },
    draftCategories() { return orderedCategories(this.categories, this.draft.categoryOrder); },
    activeFilters() {
      return !!this.searchQuery.trim() || this.activeFilterCount > 0;
    },
    featuredTitle() {
      return (this.guestSettings.featuredTitle || defaultSettings.featuredTitle).replaceAll('#', this.featuredItems.length);
    },
    recentTitle() { return this.guestSettings.recentTitle || defaultSettings.recentTitle; },
    filterKey() { return JSON.stringify([this.searchQuery.trim(), this.selectedCategory, this.priceMin, this.priceMax, this.priceSort]); },
    priceRangeQuery() {
      const params = this.catalogScopeParams();
      params.set('owned', String(this.guestView === 'owned'));
      if (this.guestView === 'roulette') {
        params.set('roulette', 'true');
        this.setRoulettePreviewParams(params);
      }
      return params.toString();
    },
    priceRangeHeaders() { return this.guestView === 'roulette' ? this.rouletteHeaders() : {}; },
    homeShelves() { return this.guestView === 'home' && !this.activeFilters; },
    guestShelfKeys() { return this.categoryList.map(category => `category-${category.id}`); },
    guestShelfCategories() { return this.categoryList.filter(category => this.pages[`category-${category.id}`]?.items.length); },
    quickLinks() {
      const links = [];
      if (this.featuredItems.length) links.push({ id: 'featured-title', label: this.featuredTitle });
      if (this.guestSettings.recentEnabled && this.recentItems.length) links.push({ id: 'recent-title', label: this.recentTitle });
      return links.concat(this.guestShelfCategories.map(category => ({ id: 'shelf-' + category.id, label: category.name })));
    },
    guestPageSections() { return (this.guestView === 'avoid' ? this.guestSettings.avoidGroups : this.guestSettings.profileCategories) || []; },
    guestPageLinks() { return this.guestPageSections.map((entry, index) => ({ id: `guest-section-${index}`, label: entry.title })); },
    guestResultKey() { return this.guestView === 'owned' ? 'owned' : 'wishlist'; },
    settingsDirty() { return JSON.stringify(this.settings) !== JSON.stringify(this.draft); }
  },
  watch: {
    filterKey() { if (!this.showWelcome) this.queueCatalog(); },
    'rouletteConfig.unreservedOnly'() { if (this.isRouletteDemo) this.showRouletteDemo(); }
  },
  methods: { ...authMethods, ...dataMethods, ...itemMethods, ...uiMethods, ...bulkMethods, ...settingsMethods, ...imageMethods, ...rouletteMethods, ...profileMethods, ...pageMethods },
  async mounted() {
    try {
      await this.loadSettings();
    } catch (error) {
      this.showNotification('Les réglages du site sont indisponibles.', 'error');
    }
    await this.restoreSession();
    window.addEventListener('hashchange', this.syncGuestHash);
    document.getElementById('loading').hidden = true;
  }
})
.component('quick-navigation', quickNavigation)
.component('ui-icon', uiIcon)
.component('price-range', priceRange)
.component('agent-chat', { ...agentChat, template: templates[partials.indexOf('agent')] })
.component('agent-proposal', { ...agentProposal, template: templates[partials.indexOf('agent-proposal')] })
.component('agent-top-editor', agentTopEditor)
.component('reorder-list', reorderList)
.component('article-picker', articlePicker)
.component('roulette-display', rouletteDisplay)
.component('gift-shelf', {
  props: {
    items: Array, categories: Object, preview: Boolean, pending: Object, layout: String, ranked: Boolean,
    carousel: Boolean, podium: Boolean, label: String, page: Object, examplesOnly: Boolean, rankOffset: { type: Number, default: 0 }
  },
  emits: ['details', 'interest', 'more'],
  data() {
    return { canScrollBack: false, canScrollForward: false, drag: null, dragging: false, suppressClick: false };
  },
  mounted() {
    this.resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = requestAnimationFrame(this.updateScrollControls);
    });
    this.resizeObserver.observe(this.$refs.track);
  },
  updated() { this.updateScrollControls(); },
  beforeUnmount() {
    this.resizeObserver?.disconnect();
    cancelAnimationFrame(this.resizeFrame);
  },
  methods: {
    updateScrollControls() {
      const track = this.$refs.track;
      this.canScrollBack = this.carousel && track.scrollLeft > 1;
      this.canScrollForward = this.carousel && track.scrollLeft + track.clientWidth < track.scrollWidth - 1;
    },
    scroll(direction) {
      const track = this.$refs.track;
      track.scrollBy({ left: direction * track.clientWidth * .8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    },
    startDrag(event) {
      this.suppressClick = false;
      const track = event.currentTarget;
      if (!this.carousel || event.pointerType !== 'mouse' || event.button !== 0 ||
          track.scrollWidth <= track.clientWidth || event.target.closest('.interest-button, .shelf-page, [data-shelf-action]')) return;
      this.drag = { pointer: event.pointerId, x: event.clientX, scroll: track.scrollLeft };
    },
    moveDrag(event) {
      if (this.drag?.pointer !== event.pointerId) return;
      const movement = event.clientX - this.drag.x;
      if (!this.dragging && Math.abs(movement) < 6) return;
      const track = event.currentTarget;
      if (!this.dragging) {
        this.dragging = true;
        track.setPointerCapture(event.pointerId);
      }
      track.scrollLeft = this.drag.scroll - movement;
    },
    endDrag(event) {
      if (this.drag?.pointer !== event.pointerId) return;
      this.suppressClick = this.dragging;
      this.drag = null;
      this.dragging = false;
    },
    leaveTrack() {
      if (!this.dragging) this.drag = null;
    },
    preventNativeDrag(event) {
      if (this.carousel) event.preventDefault();
    },
    preventDragClick(event) {
      if (!this.suppressClick || event.detail === 0) return;
      this.suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }
  },
  template: templates.at(-2)
})
.component('product-photo', {
  props: { src: String, eager: Boolean },
  emits: ['unavailable'],
  data() { return { failedSource: null }; },
  computed: {
    placeholder() { return !this.src || this.src === this.failedSource; }
  },
  watch: {
    src() { this.failedSource = null; }
  },
  methods: {
    showPlaceholder() {
      if (this.placeholder) return;
      this.failedSource = this.src;
      this.$emit('unavailable');
    }
  },
  template: `<span v-if="placeholder" class="product-photo photo-placeholder" aria-hidden="true">
    <svg class="mystery-illustration" viewBox="0 0 128 96" fill="none" focusable="false">
      <ellipse cx="64" cy="82" rx="33" ry="5" fill="currentColor" opacity=".12"/>
      <path d="M37 40h54v32a6 6 0 0 1-6 6H43a6 6 0 0 1-6-6V40Z" class="mystery-box"/>
      <path d="M32 44h64L84 26H44L32 44Z" class="mystery-lid"/>
      <path d="M37 44h54v7H37z" fill="currentColor" opacity=".11"/>
      <path d="M58 57a6 6 0 1 1 9 5c-1.6 1-3 2-3 4m0 5h.01" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      <path d="M24 28v12m-6-6h12m75 14v10m-5-5h10M61 13v8m-4-4h8" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".65"/>
    </svg>
    </span>
    <img v-else :key="src" :src="src" class="product-photo" alt="" decoding="async"
    :loading="eager ? 'eager' : 'lazy'" @error="showPlaceholder">`
})
.component('item-card', {
  props: ['item', 'category', 'preview', 'interested', 'count', 'pending', 'priority', 'podium', 'examplesOnly', 'readOnly'],
  emits: ['details', 'interest'],
  methods: { formatPrice },
  template: templates.at(-1)
})
.component('reservation-badge', {
  props: { count: Number, interested: Boolean },
  template: `<span v-if="interested || count > 0" class="reservation-badge">
    {{ interested ? 'Réservé par vous' : 'Déjà réservé' }}<span v-if="count > 1"> · {{ count }}</span>
  </span>`
})
.directive('modal', { mounted: dialog => dialog.showModal(), beforeUnmount: dialog => dialog.close() })
.directive('menu', menuDirective)
.mount(app);
