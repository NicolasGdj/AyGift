import { apiFetch } from '../catalog-api.js';
const pageSize = 12;

export function emptyPage() {
  return { items: [], hasMore: false, pending: false, error: false };
}

export const dataMethods = {
  async loadInitialData() {
    await this.loadCategories();
    const requests = [this.loadCatalog()];
    if (this.publicView) requests.push(this.loadGuestHighlights());
    if (this.isAdmin && this.adminView === 'featured') requests.push(this.loadFeaturedChoices());
    await Promise.all(requests);
  },
  async loadCategories() {
    try {
      const response = await apiFetch('/api/categories');
      if (!response.ok) throw new Error('Catégories indisponibles');
      this.categories = await response.json();
    } catch {
      this.showNotification('Impossible de charger les catégories.', 'error');
    }
  },
  guestHeaders() {
    return !this.isAdmin && this.guestToken ? { 'X-AyGift-Guest': this.guestToken } : {};
  },
  guestViewFromHash() {
    const hash = location.hash === '#mes-tailles' ? '#en-savoir-plus' : location.hash;
    return this.guestViews.find(entry => entry.hash === hash)?.view || 'home';
  },
  syncGuestHash() {
    if (!this.isAdmin && !this.showWelcome) this.changeGuestView(this.guestViewFromHash());
  },
  changeGuestView(view) {
    if (this.guestView === view) return;
    this.resetRoulette();
    this.guestView = view;
    this.filtersOpen = false;
    if (!this.activeFilters) this.queueCatalog(0);
    this.clearFilters();
    window.scrollTo(0, 0);
  },
  async fetchItemsByIds(ids) {
    if (!ids.length) return [];
    const params = new URLSearchParams({ ids: ids.join(','), limit: ids.length });
    const response = await apiFetch(`/api/items?${params}`, { headers: this.guestHeaders(), cache: 'no-store' });
    if (!response.ok) throw new Error('Articles indisponibles');
    return response.json();
  },
  async fetchGuestHighlights(url) {
    const response = await apiFetch(url, { headers: this.guestHeaders(), cache: 'no-store' });
    if (!response.ok) throw new Error('Sélection indisponible');
    return response.json();
  },
  async fetchFeaturedPreview({ featuredEnabled, featuredIds, featuredLimit }) {
    if (!featuredEnabled) return [];
    const items = await this.fetchItemsByIds(featuredIds);
    const byId = new Map(items.filter(item => !item.owned).map(item => [item.id, item]));
    return featuredIds.map(id => byId.get(id)).filter(Boolean).slice(0, featuredLimit);
  },
  async loadGuestHighlights() {
    const request = ++this.featuredRequest;
    const settings = this.guestSettings;
    const loads = {
      featuredItems: this.isDraftPreview ? this.fetchFeaturedPreview(settings) : this.fetchGuestHighlights('/api/items/featured'),
      recentItems: settings.recentEnabled ? this.fetchGuestHighlights(`/api/items?recent=true&limit=${settings.recentLimit}`) : []
    };
    await Promise.all(Object.entries(loads).map(async ([field, load]) => {
      try {
        const items = await load;
        if (request === this.featuredRequest) this[field] = items;
      } catch {
        if (request === this.featuredRequest) this[field] = [];
      }
    }));
  },
  resetCatalog() {
    clearTimeout(this.catalogTimer);
    this.catalogVersion++;
    this.selectedArticleIds.clear();
    this.pages = { articles: emptyPage(), wishlist: emptyPage(), owned: emptyPage() };
    for (const key of this.guestShelfKeys) this.pages[key] = emptyPage();
  },
  queueCatalog(delay = 220) {
    this.resetCatalog();
    if (this.publicView && this.guestView === 'roulette') {
      this.resetRoulette();
      this.rouletteLoading = true;
    }
    for (const key of this.catalogKeys()) this.pages[key].pending = true;
    this.catalogTimer = setTimeout(() => this.loadCatalog(), delay);
  },
  catalogKeys() {
    if (this.publicView) {
      if (['profile', 'avoid', 'roulette'].includes(this.guestView)) return [];
      return this.homeShelves ? this.guestShelfKeys : [this.guestResultKey];
    }
    return ['articles', 'owned'].includes(this.adminView) || this.featuredPicker || this.profilePicker ? ['articles'] : [];
  },
  async loadCatalog() {
    this.resetCatalog();
    if (this.publicView && this.guestView === 'roulette') return this.loadRoulette();
    if (this.publicView && ['profile', 'avoid'].includes(this.guestView)) return this.loadProfileItems(this.guestPageSections);
    await Promise.all(this.catalogKeys().map(key => this.loadPage(key)));
  },
  catalogScopeParams(categoryId = this.selectedCategory) {
    const params = new URLSearchParams();
    if (categoryId !== null) params.set('category_id', categoryId);
    if (this.searchQuery.trim()) params.set('search', this.searchQuery.trim());
    return params;
  },
  catalogParams(categoryId) {
    const params = this.catalogScopeParams(categoryId);
    if (this.priceMin !== '') params.set('priceMin', this.priceMin);
    if (this.priceMax !== '') params.set('priceMax', this.priceMax);
    if (this.priceSort) params.set('priceSort', this.priceSort);
    return params;
  },
  async loadPage(key, size = pageSize) {
    const page = this.pages[key];
    if (page.pending) return;
    const version = this.catalogVersion;
    page.pending = true;
    page.error = false;
    const categoryId = key.startsWith('category-') ? key.slice('category-'.length) : this.selectedCategory;
    const params = this.catalogParams(categoryId);
    if (!this.publicView && ['articles', 'owned'].includes(this.adminView)) params.set('sort', 'added');
    params.set('offset', page.items.length);
    params.set('limit', size + 1);
    if (this.publicView || !this.profilePicker) {
      params.set('owned', String(key === 'owned' || (!this.publicView && this.adminView === 'owned')));
    }
    try {
      const response = await apiFetch(`/api/items?${params}`, { headers: this.guestHeaders() });
      if (!response.ok) throw new Error('Catalogue indisponible');
      const items = await response.json();
      if (version !== this.catalogVersion) return;
      page.items.push(...items.slice(0, size));
      page.hasMore = items.length > size;
    } catch {
      if (version === this.catalogVersion) page.error = true;
    } finally {
      page.pending = false;
    }
  },
  clearFilters() {
    this.searchQuery = '';
    this.selectedCategory = null;
    this.priceMin = '';
    this.priceMax = '';
    this.priceSort = '';
  },
  editCategory(category) {
    this.editingCategory = category;
    this.categoryForm = { name: category.name, description: category.description || '' };
    this.showCategoryForm = true;
  },
  addItemInCategory(category) {
    this.addNewItem();
    this.itemForm.category_id = category.id;
  },
  addNewItem() {
    this.closeItemForm();
    this.itemForm.category_id = this.selectedCategory ?? (this.categoryList.length === 1 ? this.categoryList[0].id : null);
    this.itemForm.owned = this.adminView === 'owned';
    this.showItemForm = true;
  },
  async deleteCategory(category) {
    if (!confirm(`Supprimer la catégorie « ${category.name} » et tous ses articles ?`)) return;
    try {
      const response = await apiFetch(`/api/categories/${category.id}`, { method: 'DELETE', headers: { 'X-AyGift-Browser': this.adminSession } });
      if (!response.ok) throw new Error('Suppression impossible');
      if (this.selectedCategory === category.id) this.selectedCategory = null;
      await this.loadInitialData();
      this.showNotification('Catégorie supprimée.');
    } catch {
      this.showNotification('Impossible de supprimer la catégorie.', 'error');
    }
  },
  async saveCategory() {
    if (this.categorySaving) return;
    const editing = this.editingCategory;
    this.categorySaving = true;
    this.categorySaveError = '';
    try {
      const response = await apiFetch(editing ? `/api/categories/${editing.id}` : '/api/categories', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AyGift-Browser': this.adminSession },
        body: JSON.stringify(this.categoryForm)
      });
      if (!response.ok) throw new Error('Enregistrement impossible');
      const category = await response.json();
      this.categories = editing ? this.categories.map(current => current.id === category.id ? category : current) : [...this.categories, category];
      if (this.showItemForm && !editing) {
        this.itemForm.category_id = category.id;
      }
      this.closeCategoryForm();
      this.showNotification(editing ? 'Catégorie modifiée.' : 'Catégorie ajoutée.');
    } catch {
      this.categorySaveError = 'Impossible d’enregistrer la catégorie.';
    } finally {
      this.categorySaving = false;
    }
  },
  closeCategoryForm() {
    this.showCategoryForm = false;
    this.editingCategory = null;
    this.categorySaveError = '';
    this.categoryForm = { name: '', description: '' };
  }
};
