const adminSessionKey = 'aygift:superadmin';

Vue.createApp({
  data() {
    return {
      token: null, accounts: [], accountsLoaded: false, editing: null, name: '', slug: '',
      password: '', enableOtp: false, busy: false, error: '', notice: '', setup: null
    };
  },
  mounted() {
    this.token = sessionStorage.getItem(adminSessionKey);
    if (this.token) this.run(this.loadAccounts);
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
      const headers = {};
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      if (body) headers['Content-Type'] = 'application/json';
      const response = await fetch('/api/sas' + path, { method, headers, body: body && JSON.stringify(body) });
      if (response.status === 401 && this.token) {
        this.logout();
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
        const { token } = await this.request('/login', { method: 'POST', body: { code } });
        this.token = token;
        sessionStorage.setItem(adminSessionKey, token);
        await this.loadAccounts();
      });
    },
    async loadAccounts() {
      this.accounts = await this.request('/accounts');
      this.accountsLoaded = true;
    },
    logout() {
      sessionStorage.removeItem(adminSessionKey);
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('aygift:delegate:')) sessionStorage.removeItem(key);
      }
      this.token = null;
      this.accounts = [];
      this.accountsLoaded = false;
      this.notice = '';
      this.edit(null);
    },
    edit(account) {
      this.editing = account;
      this.name = '';
      this.slug = '';
      this.password = '';
      this.enableOtp = false;
      this.error = '';
      this.setup = null;
    },
    save() {
      return this.run(async () => {
        const editing = this.editing;
        const body = { password: this.password || undefined, enableOtp: this.enableOtp };
        if (!editing) Object.assign(body, { name: this.name, slug: this.slug });
        const path = editing ? `/accounts/${editing.slug}/credentials` : '/accounts';
        const { account, qrCode } = await this.request(path, { method: editing ? 'PUT' : 'POST', body });
        this.edit(null);
        this.notice = editing ? `Identifiants de ${account.name} mis à jour.` : `Compte ${account.name} créé.`;
        if (qrCode) this.setup = { name: account.name, slug: account.slug, image: qrCode };
        await this.loadAccounts();
      });
    },
    openCatalog(account) {
      return this.run(async () => {
        const { token } = await this.request(`/accounts/${account.slug}/session`, { method: 'POST' });
        const path = '/' + account.slug;
        sessionStorage.setItem('aygift:delegate:' + path, token);
        location.assign(path);
      });
    }
  }
}).mount('#sas-admin');
