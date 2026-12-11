import { createApp } from '/vendor/vue.js';
import { render } from '/render/sas-admin.js';

createApp({
  render,
  data() {
    return {
      adminSession: null, accounts: [], accountsLoaded: false, name: '', slug: '', importing: false,
      password: '', enableOtp: false, busy: false, error: '', notice: '', setup: null, resetAccount: null,
      categories: [], accountCategory: '', editingCategory: null, categoryName: '', categoryDisplayName: '',
      categoryDescription: '', categoryDivider: true, description: '', editingAccount: null,
      accountDescription: '', directoryTitle: '', accountToDelete: null, deleteName: '', deleteConfirmed: false
    };
  },
  computed: {
    accountGroups() {
      const groups = new Map(this.categories.map(({ id, name }) => [id, { id, name, accounts: [] }]));
      groups.set(null, { id: null, name: 'Sans catégorie', accounts: [] });
      for (const account of this.accounts) groups.get(account.categoryId)?.accounts.push(account);
      return [...groups.values()].filter(group => group.accounts.length);
    },
    canDeleteAccount() {
      return this.deleteConfirmed && this.accountToDelete &&
        this.deleteName.trim().normalize('NFC') === this.accountToDelete.name.trim().normalize('NFC');
    }
  },
  mounted() {
    sessionStorage.removeItem('aygift:superadmin');
    this.run(async () => {
      const response = await fetch('/api/sas/session', { headers: { 'X-AyGift-Browser': 'superadmin' } });
      if (response.status === 401) return;
      if (!response.ok) throw new Error('Session indisponible.');
      this.adminSession = true;
      await this.loadAdmin();
    });
  },
  methods: {
    async run(action) {
      if (this.busy) return;
      this.busy = true;
      this.error = '';
      this.notice = '';
      try {
        await action();
      } catch (error) {
        this.error = error.message || 'Service indisponible.';
      } finally {
        this.busy = false;
      }
    },
    async request(path, { method = 'GET', body } = {}) {
      const headers = { 'X-AyGift-Browser': 'superadmin' };
      const multipart = body instanceof FormData;
      if (body && !multipart) headers['Content-Type'] = 'application/json';
      const response = await fetch('/api/sas' + path, { method, headers, body: multipart ? body : body && JSON.stringify(body) });
      if (response.status === 401 && this.adminSession) {
        this.clearAccountState();
        throw new Error('Session expirée. Reconnectez-vous.');
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Service indisponible.');
      return result;
    },
    login(event) {
      const form = event.currentTarget;
      const code = new FormData(form).get('code');
      form.reset();
      return this.run(async () => {
        await this.request('/login', { method: 'POST', body: { code } });
        this.adminSession = true;
        await this.loadAdmin();
      });
    },
    async loadAdmin() {
      const [{ title }] = await Promise.all([this.request('/directory'), this.loadAccounts()]);
      this.directoryTitle = title;
    },
    async loadAccounts() {
      const [accounts, categories] = await Promise.all([this.request('/accounts'), this.request('/categories')]);
      this.accounts = accounts;
      this.categories = categories;
      this.accountsLoaded = true;
    },
    logout() {
      return this.run(async () => {
        await this.request('/logout', { method: 'POST' });
        this.clearAccountState();
      });
    },
    clearAccountState() {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('aygift:delegate:')) sessionStorage.removeItem(key);
      }
      this.adminSession = null;
      this.accounts = [];
      this.categories = [];
      this.accountsLoaded = false;
      this.notice = '';
      this.resetAccount = null;
      this.accountToDelete = null;
      this.deleteName = '';
      this.deleteConfirmed = false;
      this.editingAccount = null;
      this.accountDescription = '';
      this.directoryTitle = '';
      this.selectCategory(null);
      this.resetForm();
    },
    resetForm() {
      this.importing = false;
      this.name = '';
      this.slug = '';
      this.description = '';
      this.accountCategory = '';
      this.password = '';
      this.enableOtp = false;
      this.error = '';
      this.setup = null;
    },
    openImport() {
      this.selectPasswordReset(null);
      this.importing = true;
      this.$nextTick(() => {
        this.$refs.accountOptions.open = true;
        this.$refs.archive.focus();
      });
    },
    cancelImport() {
      this.$refs.accountOptions.open = false;
      this.resetForm();
      this.$refs.openImport.focus();
    },
    save() {
      return this.run(async () => {
        const fields = {
          name: this.name, slug: this.slug, description: this.description, password: this.password || undefined, enableOtp: this.enableOtp,
          categoryId: this.accountCategory ? Number(this.accountCategory) : null
        };
        const importing = this.importing;
        let body = fields;
        if (importing) {
          const archive = this.$refs.archive.files[0];
          if (archive.size > 64 * 1024 * 1024) throw new Error('Le fichier ZIP dépasse 64 Mio.');
          body = new FormData();
          body.set('account', JSON.stringify(fields));
          body.set('archive', archive);
        }
        const { account, qrCode, missingPhotos } = await this.request(importing ? '/accounts/import' : '/accounts', { method: 'POST', body });
        if (importing) this.$refs.accountOptions.open = false;
        this.resetForm();
        this.notice = importing ? `Catalogue ${account.name} importé. Adresse /${account.slug}.` : `Compte ${account.name} créé.`;
        if (missingPhotos === 1) this.notice += ' Une photo est à remettre en ligne.';
        if (missingPhotos > 1) this.notice += ` ${missingPhotos} photos sont à remettre en ligne.`;
        if (qrCode) this.setup = { name: account.name, slug: account.slug, image: qrCode };
        await this.loadAccounts();
      });
    },
    selectCategory(category) {
      this.editingCategory = category;
      this.categoryName = category?.name || '';
      this.categoryDisplayName = category?.displayName || '';
      this.categoryDescription = category?.description || '';
      this.categoryDivider = category?.divider ?? true;
      if (category) this.$nextTick(() => this.$refs.categoryName?.focus());
    },
    saveCategory() {
      return this.run(async () => {
        const editing = this.editingCategory;
        const path = editing ? `/categories/${editing.id}` : '/categories';
        const category = await this.request(path, {
          method: editing ? 'PUT' : 'POST',
          body: { name: this.categoryName, displayName: this.categoryDisplayName,
            description: this.categoryDescription, divider: this.categoryDivider }
        });
        this.selectCategory(null);
        this.categories = await this.request('/categories');
        this.notice = `Catégorie « ${category.name} » enregistrée.`;
      });
    },
    async assignCategory(account, event) {
      const select = event.target;
      const categoryId = select.value ? Number(select.value) : null;
      await this.run(async () => {
        const result = await this.request(`/accounts/${account.slug}/category`, { method: 'PUT', body: { categoryId } });
        account.categoryId = result.categoryId;
        await this.loadAccounts();
        this.notice = `Catégorie de ${account.name} mise à jour.`;
      });
      select.value = String(account.categoryId ?? '');
    },
    moveEntry(path, direction) {
      return this.run(async () => {
        await this.request(`${path}/order`, { method: 'PUT', body: { direction } });
        await this.loadAccounts();
        this.notice = 'Ordre mis à jour.';
      });
    },
    selectDescription(account) {
      this.editingAccount = account;
      this.accountDescription = account?.description || '';
      if (account) this.$nextTick(() => this.$el.querySelector('#edit-account-description')?.focus());
    },
    saveDescription() {
      return this.run(async () => {
        const account = this.editingAccount;
        const { description } = await this.request(`/accounts/${account.slug}/description`, {
          method: 'PUT', body: { description: this.accountDescription }
        });
        this.accounts = this.accounts.map(entry => entry.slug === account.slug ? { ...entry, description } : entry);
        this.selectDescription(null);
        this.notice = `Description de ${account.name} enregistrée.`;
      });
    },
    saveDirectory() {
      return this.run(async () => {
        const { title } = await this.request('/directory', { method: 'PUT', body: { title: this.directoryTitle } });
        this.directoryTitle = title;
        this.notice = 'Titre de la page d’accueil enregistré.';
      });
    },
    selectPasswordReset(account) {
      this.resetAccount = account;
      this.error = '';
      this.notice = '';
      this.setup = null;
      if (account) this.$nextTick(() => this.$refs.resetPassword?.focus());
    },
    resetPassword(event) {
      const fields = new FormData(event.currentTarget);
      const { slug } = this.resetAccount;
      return this.run(async () => {
        const password = fields.get('password');
        if (password !== fields.get('confirmation')) throw new Error('Les mots de passe doivent correspondre.');
        const { account } = await this.request(`/accounts/${slug}/credentials`, {
          method: 'PUT', body: { password, code: fields.get('code') }
        });
        this.accounts = this.accounts.map(entry => entry.slug === slug ? { ...entry, ...account } : entry);
        sessionStorage.removeItem('aygift:delegate:/' + slug);
        this.resetAccount = null;
        this.notice = `Le mot de passe de ${account.name} a été réinitialisé. Ses autres sessions d’administration ont été révoquées.`;
      });
    },
    openAccountDeletion(account) {
      this.accountToDelete = account;
      this.deleteName = '';
      this.deleteConfirmed = false;
      this.error = '';
      this.notice = '';
      this.$nextTick(() => this.$refs.deleteAccountDialog?.showModal());
    },
    closeAccountDeletion() {
      const { slug } = this.accountToDelete;
      this.$refs.deleteAccountDialog?.close();
      this.accountToDelete = null;
      this.deleteName = '';
      this.deleteConfirmed = false;
      this.error = '';
      this.$nextTick(() => {
        const trigger = this.$el.querySelector(`[data-account-actions="${slug}"]`);
        (trigger || this.$refs.accountsHeading)?.focus();
      });
    },
    confirmAccountDeletion() {
      this.deleteConfirmed = true;
      this.$nextTick(() => this.$refs.deleteAccountName?.focus());
    },
    removeAccount() {
      if (!this.canDeleteAccount) return;
      return this.run(async () => {
        const { id, slug, name } = this.accountToDelete;
        const { cleanupPending } = await this.request(`/accounts/${slug}`, {
          method: 'DELETE', body: { id, name: this.deleteName, confirmed: this.deleteConfirmed }
        });
        this.accounts = this.accounts.filter(account => account.id !== id);
        if (this.resetAccount?.id === id) this.selectPasswordReset(null);
        if (this.editingAccount?.id === id) this.selectDescription(null);
        if (this.setup?.slug === slug) this.setup = null;
        sessionStorage.removeItem('aygift:delegate:/' + slug);
        this.closeAccountDeletion();
        this.notice = `Compte « ${name} » supprimé. Son adresse est disponible pour un nouvel import.`;
        if (cleanupPending) this.notice += ' Le nettoyage des fichiers sera relancé au redémarrage du SAS.';
      });
    },
    openCatalog(account) {
      return this.run(async () => {
        await this.request(`/accounts/${account.slug}/session`, { method: 'POST' });
        const path = '/' + account.slug;
        sessionStorage.setItem('aygift:delegate:' + path, '1');
        location.assign(path);
      });
    }
  }
}).mount('#sas-admin');
