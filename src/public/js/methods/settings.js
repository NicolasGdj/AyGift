import { apiFetch } from '../catalog-api.js';
import { defaultSettings, maxFeaturedIds, publicSiteSettings } from '../settings.js';
import { themeStyles } from '../themes.js';

export function orderedCategories(categories, order) {
  const positions = new Map(order.map((id, index) => [id, index]));
  return [...categories].sort((a, b) =>
    (positions.get(a.id) ?? order.length) - (positions.get(b.id) ?? order.length) || a.id - b.id
  );
}

function move(values, index, step) {
  const result = [...values];
  const next = index + step;
  if (index >= 0 && next >= 0 && next < result.length) {
    [result[index], result[next]] = [result[next], result[index]];
  }
  return result;
}

export const settingsMethods = {
  themeStyles,
  applySettings(settings) {
    this.settings = {
      ...defaultSettings, ...settings,
      colors: { ...defaultSettings.colors, ...settings.colors },
      appearance: { ...defaultSettings.appearance, ...settings.appearance }
    };
    document.title = `${this.settings.welcome.siteName} - ${this.owner}`;
    this.draft = JSON.parse(JSON.stringify(this.settings));
    this.profilePicker = null;
    for (const [name, value] of Object.entries(themeStyles(this.settings.colors, this.settings.appearance))) {
      document.documentElement.style.setProperty(name, value);
    }
  },
  async loadSettings(token) {
    const response = await apiFetch(token ? '/api/config/admin' : '/api/config', {
      cache: 'no-store',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!response.ok) throw new Error('Réglages indisponibles');
    const { owner, settings } = await response.json();
    this.defaultOwner = owner;
    this.applySettings(settings);
    if (token) this.adminSettingsReady = true;
  },
  async saveSettings() {
    if (this.savingSettings || !this.adminSettingsReady) return;
    this.savingSettings = true;
    const submitted = JSON.stringify(this.draft);
    try {
      const response = await apiFetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
        body: submitted
      });
      if (!response.ok) throw new Error('Réglages invalides ou session expirée');
      const { settings } = await response.json();
      const newerDraft = JSON.stringify(this.draft) !== submitted ? this.draft : null;
      this.applySettings(this.isAdmin ? settings : publicSiteSettings(settings));
      if (newerDraft && this.isAdmin) this.draft = newerDraft;
      this.showNotification('Réglages enregistrés.');
      if (this.publicView) await this.loadGuestHighlights();
    } catch {
      this.showNotification('Impossible d’enregistrer les réglages. Vérifiez les valeurs et votre session.', 'error');
    } finally {
      this.savingSettings = false;
    }
  },
  selectPalette(palette) { this.draft.colors = { ...palette.colors }; },
  resetAppearance() {
    this.draft.colors = { ...defaultSettings.colors };
    for (const key of Object.keys(this.styleOptions)) this.draft.appearance[key] = defaultSettings.appearance[key];
    this.draft.catalogLayout = defaultSettings.catalogLayout;
  },
  moveCategory(index, step) {
    this.draft.categoryOrder = move(this.draftCategories.map(category => category.id), index, step);
  },
  moveFeatured(index, step) {
    this.draft.featuredIds = move(this.draft.featuredIds, index, step);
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
      const params = new URLSearchParams({ ids: ids.join(','), limit: ids.length });
      const response = await apiFetch(`/api/items?${params}`);
      if (!response.ok) throw new Error('Sélection indisponible');
      const items = await response.json();
      for (const id of ids) delete this.featuredChoices[id];
      for (const item of items) this.featuredChoices[item.id] = item;
    } catch {
      this.showNotification('Impossible de charger les articles sélectionnés.', 'error');
    }
  },
  changeAdminView(view) {
    if (this.adminView === view) return;
    this.resetRoulette();
    this.adminView = view;
    this.profilePicker = null;
    this.guestView = 'home';
    this.filtersOpen = false;
    if (!this.activeFilters) this.queueCatalog(0);
    this.searchQuery = '';
    this.selectedCategory = null;
    this.priceMin = '';
    this.priceMax = '';
    if (view === 'preview') this.loadGuestHighlights();
    if (view === 'featured') this.loadFeaturedChoices();
    if (view === 'profile') this.loadProfileItems(this.draft.profileCategories);
  },
  moveProfileEntry(entries, index, step) {
    entries.splice(0, entries.length, ...move(entries, index, step));
  },
  addAvoidGroup() {
    if (this.draft.avoidGroups.length < this.preferenceLimit) {
      this.draft.avoidGroups.push({ title: '', description: '', examples: '' });
    }
  },
  moveAvoidGroup(index, step) {
    this.draft.avoidGroups = move(this.draft.avoidGroups, index, step);
  },
  avoidExamples(value) {
    return value.split(/\r?\n/).map(row => row.trim()).filter(Boolean);
  }
};
