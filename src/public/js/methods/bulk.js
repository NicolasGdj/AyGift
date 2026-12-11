import { apiFetch } from '../catalog-api.js';
import { maxFeaturedIds } from '../settings.js';

export const itemDataModel = `# Modèle de données des articles AyGift

L’import accepte un objet JSON ou un tableau d’objets. Pour modifier un export, garde l’\`id\` des articles à mettre à jour. Les champs absents d’une mise à jour gardent leur valeur actuelle.

| Champ | Fonctionnement |
| --- | --- |
| \`id\` | Identifiant numérique d’un article de ce catalogue. Garde-le pour modifier l’article. Omet-le pour créer un article. Un identifiant introuvable produit une erreur. |
| \`name\` | Nom de l’article, obligatoire lors de la création. |
| \`categoryName\` | Champ recommandé pour renseigner la catégorie. AyGift réutilise une catégorie du même nom ou la crée. Ce champ est prioritaire sur les anciens champs \`category_name\` et \`category_id\`. Une catégorie est obligatoire à la création. |
| \`categoryDescription\` | Description utilisée si l’import crée la catégorie. |
| \`description\` | Description de l’article. \`null\` efface la description. |
| \`price\` | Prix numérique en euros, ou \`null\`. |
| \`link\` | URL HTTP ou HTTPS du produit, ou \`null\`. |
| \`image\` | URL HTTP ou HTTPS de la photo, chemin d’une photo locale déjà utilisée dans le catalogue, ou \`null\`. L’export contient la référence de la photo. |
| \`owned\` | \`true\` si l’article est déjà possédé. Par défaut, \`false\` pour un nouvel article. |
| \`last_interest_date\` | Date de renouvellement de l’envie au format ISO 8601, ou \`null\`. |

## Exemples

\`\`\`json
[
  {
    "id": 42,
    "price": 19.9,
    "categoryName": "Maison"
  },
  {
    "name": "Tasse en grès",
    "categoryName": "Maison",
    "description": "Une tasse en céramique, couleur sauge.",
    "price": 18.5,
    "image": null,
    "owned": false
  }
]
\`\`\`
`;

const importBatchSize = 100;

export const bulkMethods = {
  openBulkImport() {
    this.showBulkImport = true;
    this.bulkImportResult = null;
    this.bulkImportError = '';
    this.bulkJson = '';
  },
  closeBulkImport() { this.showBulkImport = false; },
  async readBulkFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const contents = await file.text();
      if (this.showBulkImport && event.target.files[0] === file) this.bulkJson = contents.replace(/^\uFEFF/, '');
    } catch {
      this.bulkImportError = 'Impossible de lire ce fichier JSON.';
    }
  },
  async submitBulkJson() {
    if (this.bulkImportPending || !this.bulkJson.trim()) return;
    this.bulkImportError = '';
    let parsed;
    try {
      parsed = JSON.parse(this.bulkJson);
    } catch {
      this.bulkImportError = 'JSON invalide.';
      return;
    }
    const entries = Array.isArray(parsed) ? parsed : [parsed];
    const summary = { created: 0, updated: 0, errors: [] };
    this.bulkImportPending = true;
    this.bulkImportResult = null;
    try {
      for (let offset = 0; offset < entries.length; offset += importBatchSize) {
        const response = await this.requestItemBatch('/bulk', 'POST', entries.slice(offset, offset + importBatchSize));
        const { created, updated, errors } = await response.json();
        summary.created += created.length;
        summary.updated += updated.length;
        summary.errors.push(...errors.map(error => ({ ...error, index: error.index + offset })));
      }
    } catch (error) {
      this.bulkImportError = error.message || 'Impossible de terminer l’import.';
    } finally {
      this.bulkImportResult = summary;
      this.bulkImportPending = false;
      if (summary.created || summary.updated) await this.loadInitialData();
    }
  },
  openDataModel() {
    this.showDataModel = true;
    this.dataModelPreview = false;
    this.dataModelCopyStatus = '';
  },
  async toggleDataModelPreview() {
    if (this.dataModelPreview) {
      this.dataModelPreview = false;
      return;
    }
    try {
      if (!this.dataModelHtml) {
        const { default: MarkdownIt } = await import('/vendor/markdown-it.js');
        this.dataModelHtml = new MarkdownIt({ html: false }).render(itemDataModel);
      }
      if (this.showDataModel) this.dataModelPreview = true;
    } catch {
      this.showNotification('Aperçu Markdown indisponible.', 'error');
    }
  },
  async copyDataModel() {
    try {
      await navigator.clipboard.writeText(itemDataModel);
      this.dataModelCopyStatus = 'Modèle copié.';
    } catch {
      this.dataModelPreview = false;
      await this.$nextTick();
      const source = this.$refs.dataModelSource;
      if (!source) return;
      source.focus();
      source.select();
      this.dataModelCopyStatus = 'Modèle sélectionné. Copiez-le depuis votre appareil.';
    }
  },
  async loadAllArticles() {
    const page = this.pages.articles;
    if (page.pending || this.allArticlesLoading) return false;
    this.allArticlesLoading = true;
    try {
      while (page.hasMore && page === this.pages.articles) {
        await this.loadPage('articles', maxFeaturedIds - 1);
        if (page.error) return false;
      }
      return page === this.pages.articles;
    } finally {
      this.allArticlesLoading = false;
    }
  },
  async selectAllArticles() {
    if (await this.loadAllArticles()) {
      this.selectedArticleIds = new Set(this.pages.articles.items.map(item => item.id));
    }
  },
  async requestItemBatch(path, method, body) {
    const response = await apiFetch('/api/items' + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-AyGift-Browser': this.adminSession },
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      throw new Error(error || 'Action groupée indisponible.');
    }
    return response;
  },
  async runItemBatch(action) {
    if (this.bulkActionPending || !this.selectedArticleIds.size) return;
    const ids = [...this.selectedArticleIds];
    this.bulkActionPending = true;
    try {
      await action(ids);
    } catch (error) {
      const message = error.message || 'Action groupée indisponible.';
      if (this.showBulkEdit) this.bulkEditError = message;
      else this.showNotification(message, 'error');
    } finally {
      this.bulkActionPending = false;
    }
  },
  exportSelectedArticles() {
    return this.runItemBatch(async ids => {
      this.bulkExport = { json: '', error: '', notice: '', showSource: false };
      const dialog = this.bulkExport;
      try {
        const response = await this.requestItemBatch('/export', 'POST', { ids });
        const json = await response.json();
        if (this.bulkExport === dialog) dialog.json = JSON.stringify(json, null, 2);
      } catch (error) {
        if (this.bulkExport === dialog) dialog.error = error.message || 'Impossible de préparer l’export JSON.';
      }
    });
  },
  downloadBulkExport() {
    if (!this.bulkExport?.json) return;
    const url = URL.createObjectURL(new Blob([this.bulkExport.json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'aygift-articles.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  async copyBulkExport() {
    const dialog = this.bulkExport;
    if (!dialog?.json) return;
    try {
      await navigator.clipboard.writeText(dialog.json);
      if (this.bulkExport === dialog) dialog.notice = 'JSON copié.';
    } catch {
      if (this.bulkExport !== dialog) return;
      dialog.showSource = true;
      dialog.notice = 'JSON sélectionné. Copiez-le depuis votre appareil.';
      await this.$nextTick();
      if (this.bulkExport !== dialog) return;
      const source = this.$refs.bulkExportSource;
      source?.focus();
      source?.select();
    }
  },
  openBulkEdit() {
    this.bulkCategory = null;
    this.bulkEditError = '';
    this.showBulkEdit = true;
  },
  moveSelectedArticles() {
    if (this.bulkCategory == null) return;
    this.bulkEditError = '';
    return this.runItemBatch(async ids => {
      await this.requestItemBatch('/bulk', 'PATCH', { ids, category_id: this.bulkCategory });
      this.showBulkEdit = false;
      await this.loadCatalog();
      this.showNotification('Catégorie de la sélection modifiée.');
    });
  },
  deleteSelectedArticles() {
    if (!this.selectedArticleIds.size || !confirm('Supprimer définitivement les articles sélectionnés ?')) return;
    return this.runItemBatch(async ids => {
      await this.requestItemBatch('/bulk', 'DELETE', { ids });
      await this.loadCatalog();
      this.showNotification('Articles sélectionnés supprimés.');
    });
  }
};
