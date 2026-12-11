import { createApp } from '/vendor/vue.js';
import { render } from '/render/sas-admin.js';

createApp({
  render,
  data() {
    return {
      adminSession: null, accounts: [], accountsLoaded: false, name: '', slug: '', importing: false,
      password: '', enableOtp: false, busy: false, error: '', notice: '', setup: null, resetAccount: null,
      categories: [], accountCategory: '', editingCategory: null, categoryName: '', categoryDisplayName: ''
    };
  },
  mounted() {
    sessionStorage.removeItem('aygift:superadmin');
    this.run(async () => {
      const response = await fetch('/api/sas/session', { headers: { 'X-AyGift-Browser': 'superadmin' } });
      if (response.status === 401) return;
      if (!response.ok) throw new Error('Session indisponible.');
      this.adminSession = true;
      await this.loadAccounts();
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
        await this.loadAccounts();
      });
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
      this.selectCategory(null);
      this.resetForm();
    },
    resetForm() {
      this.importing = false;
      this.name = '';
      this.slug = '';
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
          name: this.name, slug: this.slug, password: this.password || undefined, enableOtp: this.enableOtp,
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
      if (category) this.$nextTick(() => this.$refs.categoryName?.focus());
    },
    saveCategory() {
      return this.run(async () => {
        const editing = this.editingCategory;
        const path = editing ? `/categories/${editing.id}` : '/categories';
        const category = await this.request(path, {
          method: editing ? 'PUT' : 'POST',
          body: { name: this.categoryName, displayName: this.categoryDisplayName }
        });
        this.categories = [...this.categories.filter(entry => entry.id !== category.id), category]
          .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        this.selectCategory(null);
        this.notice = `Catégorie « ${category.name} » enregistrée.`;
      });
    },
    async assignCategory(account, event) {
      const select = event.target;
      const categoryId = select.value ? Number(select.value) : null;
      await this.run(async () => {
        const result = await this.request(`/accounts/${account.slug}/category`, { method: 'PUT', body: { categoryId } });
        account.categoryId = result.categoryId;
        this.notice = `Catégorie de ${account.name} mise à jour.`;
      });
      select.value = String(account.categoryId ?? '');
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
        this.accounts = this.accounts.map(entry => entry.slug === slug ? account : entry);
        sessionStorage.removeItem('aygift:delegate:/' + slug);
        this.resetAccount = null;
        this.notice = `Le mot de passe de ${account.name} a été réinitialisé. Ses autres sessions d’administration ont été révoquées.`;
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
