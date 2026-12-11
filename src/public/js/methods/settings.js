import { apiFetch } from '../catalog-api.js';
import { defaultSettings, maxFeaturedIds, publicSiteSettings } from '../settings.js';
import { themeStyles } from '../themes.js';
import { moveEntry } from '../reorder-list.js';

export const settingsMethods = {
  themeStyles,
  applySettings(settings) {
    this.settings = {
      ...defaultSettings, ...settings,
      colors: { ...defaultSettings.colors, ...settings.colors },
      appearance: { ...defaultSettings.appearance, ...settings.appearance },
      roulette: { ...defaultSettings.roulette, ...settings.roulette }
    };
    document.title = `${this.settings.welcome.siteName} - ${this.owner}`;
    this.draft = JSON.parse(JSON.stringify(this.settings));
    this.profilePicker = null;
    for (const [name, value] of Object.entries(themeStyles(this.settings.colors, this.settings.appearance))) {
      document.documentElement.style.setProperty(name, value);
    }
  },
  async loadSettings(session) {
    const response = await apiFetch(session ? '/api/config/admin' : '/api/config', {
      cache: 'no-store',
      headers: session ? { 'X-AyGift-Browser': session } : {}
    });
    if (!response.ok) throw new Error('Réglages indisponibles');
    const { owner, settings, agentEnabled } = await response.json();
    this.defaultOwner = owner;
    this.agentEnabled = Boolean(session && agentEnabled);
    this.applySettings(settings);
    if (session) this.adminSettingsReady = true;
  },
  async saveSettings() {
    if (this.savingSettings || !this.adminSettingsReady) return;
    this.savingSettings = true;
    const submittedDraft = this.draft;
    const submitted = JSON.stringify(submittedDraft);
    try {
      const response = await apiFetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-AyGift-Browser': this.adminSession },
        body: submitted
      });
      if (!response.ok) throw new Error('Réglages invalides ou session expirée');
      const { settings } = await response.json();
      const baseline = this.draft === submittedDraft ? JSON.parse(submitted) : this.settings;
      const pending = Object.entries(this.draft).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(baseline[field]));
      const sectionField = { profile: 'profileCategories', avoid: 'avoidGroups' }[this.adminView];
      const sectionIndex = sectionField ? this.draft[sectionField].indexOf(this.activePageSection) : -1;
      this.applySettings(this.isAdmin ? settings : publicSiteSettings(settings));
      if (this.isAdmin) Object.assign(this.draft, Object.fromEntries(pending));
      this.activePageSection = sectionIndex >= 0 ? this.draft[sectionField][sectionIndex] : null;
      this.showNotification(this.adminGroup === 'pages' ? 'Modifications publiées.' : 'Réglages enregistrés.');
      if (this.publicView) await this.loadGuestHighlights();
    } catch {
      this.showNotification('Impossible d’enregistrer les réglages. Vérifiez les valeurs et votre session.', 'error');
    } finally {
      this.savingSettings = false;
    }
  },
  discardSettingsChanges() {
    this.draft = JSON.parse(JSON.stringify(this.settings));
    this.activePageSection = null;
  },
  selectPalette(palette) { this.draft.colors = { ...palette.colors }; },
  resetAppearance() {
    this.draft.colors = { ...defaultSettings.colors };
    for (const key of Object.keys(this.styleOptions)) this.draft.appearance[key] = defaultSettings.appearance[key];
    this.draft.catalogLayout = defaultSettings.catalogLayout;
  },
  reorderCategories(from, to) {
    const ids = this.draftCategories.map(category => category.id);
    moveEntry(ids, from, to);
    this.draft.categoryOrder = ids;
  },
  toggleFeatured(item) {
    if (this.draft.featuredIds.includes(item.id)) {
      this.draft.featuredIds = this.draft.featuredIds.filter(id => id !== item.id);
    } else if (this.draft.featuredIds.length < maxFeaturedIds) {
      this.featuredChoices[item.id] = item;
      this.draft.featuredIds = [...this.draft.featuredIds, item.id];
    } else {
      this.showNotification(`Limite de ${maxFeaturedIds} articles sélectionnés.`, 'error');
    }
  },
  async loadFeaturedChoices() {
    const ids = [...this.draft.featuredIds];
    if (!ids.length) return;
    try {
      const items = await this.fetchItemsByIds(ids);
      for (const id of ids) delete this.featuredChoices[id];
      for (const item of items) this.featuredChoices[item.id] = item;
    } catch {
      this.showNotification('Impossible de charger les articles sélectionnés.', 'error');
    }
  },
  changeAdminView(view, { keepDraft = false } = {}) {
    if (view === 'agent' && !this.agentEnabled) return;
    if (this.adminView === view) return;
    if (!keepDraft && this.settingsDirty) this.discardSettingsChanges();
    this.resetRoulette();
    this.adminView = view;
    this.profilePicker = null;
    this.featuredPicker = false;
    this.activePageSection = null;
    if (view !== 'preview') this.previewReturn = null;
    this.guestView = 'home';
    this.filtersOpen = false;
    if (!this.activeFilters) this.queueCatalog(0);
    this.clearFilters();
    window.scrollTo(0, 0);
    this.$nextTick(() => this.$refs.adminHeading?.focus({ preventScroll: true }));
    if (view === 'preview') {
      this.featuredItems = [];
      this.recentItems = [];
      this.loadGuestHighlights();
    }
    if (view === 'featured') this.loadFeaturedChoices();
    if (['profile', 'avoid'].includes(view)) this.loadProfileItems(this.editablePageSections);
    if (view === 'roulette') this.showRouletteDemo();
  },
  async refreshAfterAgent() {
    const { settings, draft } = this;
    try {
      await this.loadSettings(this.adminSession);
      for (const [field, value] of Object.entries(draft)) {
        if (field === 'colors') {
          for (const [color, previous] of Object.entries(value)) {
            if (previous !== settings.colors[color]) this.draft.colors[color] = previous;
          }
        } else if (JSON.stringify(value) !== JSON.stringify(settings[field])) this.draft[field] = value;
      }
    } catch {
      this.showNotification('Réglages indisponibles. Actualisez le site pour relire les changements.', 'error');
    }
    await this.loadInitialData();
  },
  avoidExamples(value) {
    return value.split(/\r?\n/).map(row => row.trim()).filter(Boolean);
  }
};
