import { apiFetch } from '../catalog-api.js';

export function bulkExample(categoryId) {
  return JSON.stringify([
    {
      name: 'Tasse en grès',
      category_name: 'Maison',
      category_description: 'Des idées pour la maison',
      description: 'Une tasse en céramique, couleur sauge.',
      price: 18.5,
      link: 'https://example.com/tasse',
      image: null,
      owned: false,
      last_interest_date: '2025-12-01T10:00:00Z'
    },
    {
      name: 'Carnet de voyage',
      ...(categoryId ? { category_id: categoryId } : { category_name: 'Maison' }),
      owned: true
    }
  ], null, 2);
}

export const bulkMethods = {
  openBulkImport() {
    this.showBulkImport = true;
    this.bulkImportResult = null;
    this.bulkCopyStatus = '';
    this.bulkJson = '';
  },
  closeBulkImport() { this.showBulkImport = false; },
  async submitBulkJson() {
    if (!this.bulkJson.trim()) return;
    let parsed;
    try { parsed = JSON.parse(this.bulkJson); } catch (e) { this.showNotification('JSON invalide', 'error'); return; }
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (this.adminSession) headers['X-AyGift-Browser'] = this.adminSession;
      const response = await apiFetch('/api/items/bulk', { method: 'POST', headers, body: JSON.stringify(parsed) });
      const data = await response.json();
      if (response.ok || response.status === 207) {
        this.bulkImportResult = data;
        await this.loadInitialData();
        this.showNotification(`Créés: ${data.created.length} / Erreurs: ${data.errors.length}`);
      } else { this.showNotification(data.error || 'Erreur import', 'error'); }
    } catch (error) { this.showNotification('Erreur réseau import', 'error'); }
  },
  async copyBulkExample() {
    const example = this.$refs.bulkExample;
    try {
      await navigator.clipboard.writeText(this.bulkExampleJson);
      if (this.$refs.bulkExample === example) this.bulkCopyStatus = 'Modèle copié.';
    } catch {
      if (this.$refs.bulkExample !== example) return;
      example.focus();
      const range = document.createRange();
      range.selectNodeContents(example);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      this.bulkCopyStatus = 'Modèle sélectionné. Copiez-le depuis votre appareil.';
    }
  },
  fillBulkExample() {
    if (this.bulkJson.trim()) return;
    this.bulkJson = this.bulkExampleJson;
    this.$nextTick(() => this.$refs.bulkInput?.focus());
  }
};
