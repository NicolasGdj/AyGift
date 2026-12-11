import { createApp, defineAsyncComponent, markRaw } from '/vendor/vue.js';
import { render as catalogRender } from '/render/catalog.js';
import { reservationBadge } from './components/reservation-badge.js';
import { itemActions } from './components/item-actions.js';
import { itemCard } from './components/item-card.js';
import { productPhoto } from './components/product-photo.js';
import { giftShelf } from './components/gift-shelf.js';
import { pageBlockFields } from './components/page-block-fields.js';
import { authMethods } from './methods/auth.js';
import { dataMethods, emptyPage } from './methods/data.js';
import { formatPrice, itemMethods } from './methods/items.js';
import { uiMethods } from './methods/ui.js';
import { bulkMethods, itemDataModel } from './methods/bulk.js';
import { settingsMethods } from './methods/settings.js';
import { adminTabLabels, defaultSettings, guestPageVisibility, guestTabLabels, maxFeaturedIds, maxFeaturedLimit, maxFeaturedTitleLength, maxPreferenceRows, maxRouletteButtonLength, maxTabIntroLength, maxTabTitleLength, orderedCategories, rouletteSpeeds, rouletteStyles } from './settings.js';
import { colorLabels, hasLowContrast, palettes, styleOptions } from './themes.js';
import { profileMethods } from './methods/profile.js';
import { cropGeometry, imageMethods } from './methods/images.js';
import { rouletteDisplay, rouletteMethods } from './methods/roulette.js';
import { isSasCatalog } from './catalog-api.js';
import { bookingLiveMethods } from './methods/booking-live.js';
import { pageMethods, pageTemplates, pageViews, profileBlockTypes } from './methods/pages.js';
import { reorderList } from './reorder-list.js';
import { articlePicker } from './article-picker.js';
import { menuDirective, quickNavigation, uiIcon } from './navigation.js';
import { priceRange } from './price-range.js';

createApp({
  render: catalogRender,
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
      adminSession: null,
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
      pageTemplates: markRaw(pageTemplates),
      profileBlockTypes: markRaw(profileBlockTypes),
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
      bookingSocket: null,
      bookingUpdates: markRaw(new Set()),
      bookingRefreshing: false,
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
      imageEditor: null,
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
      imagePointers: markRaw(new Map()),
      imageRequest: 0,
      notifications: [],
      showBulkImport: false,
      bulkJson: '',
      bulkImportResult: null,
      bulkImportPending: false,
      bulkImportError: '',
      bulkExport: null,
      selectedArticleIds: new Set(),
      allArticlesLoading: false,
      bulkActionPending: false,
      bulkEditError: '',
      showBulkEdit: false,
      bulkCategory: null,
      showDataModel: false,
      itemDataModel,
      dataModelPreview: false,
      dataModelHtml: '',
      dataModelCopyStatus: ''
    };
  },
  computed: {
    isRouletteDemo() { return this.isAdmin && this.adminView === 'roulette'; },
    rouletteConfig() { return this.isRouletteDemo ? this.draft.roulette : this.guestSettings.roulette; },
    rouletteButtonLabel() {
      if (this.rouletteSpinning) return 'Tirage en cours…';
      return this.rouletteConfig.buttonLabel || (this.rouletteResult ? 'Relancer la roulette' : 'Lancer la roulette');
    },
    itemActionHandlers() {
      return {
        duplicate: item => this.editItem(item, true),
        renew: this.renewInterest,
        'mark-owned': this.markOwned,
        reactivate: this.reactivateItem,
        'clear-reservations': this.resetAllBookings,
        delete: this.deleteItem
      };
    },
    imageFrameRatio() { return this.imageSource ? cropGeometry(this.imageSource, this, this.imageZoom).ratio : 1; },
    isDraftPreview() { return this.isAdmin && this.adminView === 'preview'; },
    publicView() { return !this.isAdmin || this.isDraftPreview; },
    liveGuestToken() { return this.isAdmin ? '' : this.guestToken; },
    guestSettings() { return this.isDraftPreview ? this.draft : this.settings; },
    previewTheme() { return this.isDraftPreview ? this.themeStyles(this.draft.colors, this.draft.appearance) : null; },
    editablePageSections() { return this.adminView === 'avoid' ? this.draft.avoidGroups : this.draft.profileCategories; },
    adminViews() {
      const views = { ...this.adminTabLabels, ...this.settings.adminTabTitles };
      if (this.agentEnabled) views.agent = 'Agent';
      if (this.isSasCatalog) views.security = 'Sécurité';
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
        { view: 'owned', hash: '#possede' }
      ];
      for (const [view, hash] of [['profile', '#en-savoir-plus'], ['avoid', '#pas-pour-moi'], ['roulette', '#roulette']]) {
        if (this.guestSettings[guestPageVisibility[view]] || (this.isDraftPreview && this.guestView === view)) {
          links.push({ view, hash });
        }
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
    liveGuestToken(token) { this.connectBookingSocket(token); },
    filterKey() { if (!this.showWelcome) this.queueCatalog(); },
    'rouletteConfig.unreservedOnly'() { if (this.isRouletteDemo) this.showRouletteDemo(); }
  },
  methods: { ...authMethods, ...dataMethods, ...itemMethods, ...bookingLiveMethods, ...uiMethods, ...bulkMethods, ...settingsMethods, ...imageMethods, ...rouletteMethods, ...profileMethods, ...pageMethods },
  beforeUnmount() { this.disconnectBookingSocket(); },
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
.component('agent-chat', defineAsyncComponent(() => import('./agent-chat.js')))
.component('reorder-list', reorderList)
.component('article-picker', articlePicker)
.component('roulette-display', rouletteDisplay)
.component('gift-shelf', giftShelf)
.component('page-block-fields', pageBlockFields)
.component('product-photo', productPhoto)
.component('item-card', itemCard)
.component('item-actions', itemActions)
.component('reservation-badge', reservationBadge)
.directive('modal', { mounted: dialog => dialog.showModal(), beforeUnmount: dialog => dialog.close() })
.directive('menu', menuDirective)
.mount('#app');
