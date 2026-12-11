import { publicSiteSettings } from '../settings.js';
import { apiFetch, delegatedSessionKey, sessionKey } from '../catalog-api.js';

export const authMethods = {
  selectGuest() {
    this.guestError = '';
    this.welcomeStep = 'guest';
    this.$nextTick(() => document.getElementById('guest-name')?.focus());
  },
  selectOwner() {
    this.loginError = '';
    this.welcomeStep = 'owner';
    this.$nextTick(() => document.getElementById('one-time-code')?.focus());
  },
  async restoreSession() {
    try {
      const stores = this.isSasCatalog ? [[sessionStorage, delegatedSessionKey], [localStorage, sessionKey]] : [[localStorage, sessionKey]];
      for (const [storage, key] of stores) {
        const token = storage.getItem(key);
        if (!token) continue;
        const response = await apiFetch('/api/auth/verify', { headers: { Authorization: `Bearer ${token}` } });
        if (response.status === 401 || response.status === 403) {
          storage.removeItem(key);
          continue;
        }
        if (!response.ok) throw new Error('Session indisponible');
        const { user, credentials } = await response.json();
        if (user?.role === 'admin') {
          await this.enterAdmin(token, credentials);
          return;
        }
      }
    } catch {
      this.showNotification('Impossible de vérifier la session administrateur.', 'error');
    }
  },
  async enterAdmin(token, credentials) {
    this.token = token;
    this.isAdmin = true;
    this.credentialStatus = credentials || null;
    this.adminView = 'articles';
    try {
      await this.loadSettings(token);
    } catch {
      this.showNotification('Impossible de charger les réglages administrateur.', 'error');
    }
    this.userName = this.owner;
    this.showWelcome = false;
    await this.loadInitialData();
  },
  async login(event) {
    if (this.loginPending) return;
    const password = new FormData(event.currentTarget).get('one-time-code');
    this.loginPending = true;
    this.loginError = '';
    try {
      const response = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, method: this.loginMethod })
      });
      const data = await response.json();
      if (response.ok && data.success) {
        localStorage.setItem(sessionKey, data.token);
        await this.enterAdmin(data.token, data.credentials);
      } else if (response.status === 429) {
        this.loginError = 'Trop de tentatives. Réessayez dans quelques minutes.';
      } else if (response.status === 401) {
        if (this.loginMethod === 'password') this.loginError = 'Mot de passe invalide.';
        else this.loginError = this.isSasCatalog ? 'Code invalide, expiré ou déjà utilisé.' : 'Code invalide ou expiré.';
      } else {
        this.loginError = 'Connexion indisponible.';
      }
    } catch {
      this.loginError = 'Connexion indisponible.';
    } finally {
      this.loginPending = false;
    }
  },
  async updateCredentials(event) {
    if (this.credentialsPending || !this.credentialStatus) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = fields.get('password');
    const enableOtp = fields.has('enableOtp');
    this.credentialsError = '';
    this.credentialsNotice = '';
    if (!password && !enableOtp) {
      this.credentialsError = 'Saisissez un nouveau mot de passe ou cochez la génération d’un QR code OTP.';
      return;
    }
    if (password !== fields.get('passwordConfirmation')) {
      this.credentialsError = 'Les deux nouveaux mots de passe doivent correspondre.';
      return;
    }

    const token = this.token;
    this.credentialsPending = true;
    try {
      const response = await apiFetch('/api/auth/credentials', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: password || undefined, enableOtp,
          currentPassword: fields.get('currentPassword') ?? undefined,
          currentOtp: fields.get('currentOtp') ?? undefined
        })
      });
      const result = await response.json();
      if (this.token !== token) return;
      if (!response.ok) {
        this.credentialsError = response.status === 401 || response.status === 403
          ? 'Reconnectez-vous en tant que propriétaire pour modifier vos identifiants.'
          : result.error || 'Impossible de modifier les identifiants.';
        return;
      }

      form.reset();
      this.credentialStatus = result.credentials;
      this.credentialsQrCode = result.qrCode || '';
      this.credentialsNotice = 'Identifiants mis à jour. Les autres sessions de ce catalogue ont été déconnectées.';
      this.credentialsPending = false;
      this.token = result.token;
      localStorage.setItem(sessionKey, result.token);
    } catch {
      if (this.token === token) this.credentialsError = 'Impossible de modifier les identifiants.';
    } finally {
      if (this.token === token) this.credentialsPending = false;
    }
  },
  async setGuestName() {
    if (this.guestPending || !this.guestName.trim()) return;
    this.guestPending = true;
    this.guestError = '';
    try {
      const response = await apiFetch('/api/bookings/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: this.guestName })
      });
      if (response.status === 400) {
        this.guestError = 'Saisissez un prénom ou un nom valide.';
        return;
      }
      if (!response.ok) throw new Error('Session indisponible');
      const { token, name } = await response.json();
      this.guestToken = token;
      this.userName = name;
      this.guestView = this.guestViewFromHash();
      this.showWelcome = false;
      await this.loadInitialData();
    } catch {
      this.guestError = 'Impossible d’ouvrir la liste de cadeaux pour le moment.';
    } finally {
      this.guestPending = false;
    }
  },
  logout() {
    localStorage.removeItem(sessionKey);
    if (this.isSasCatalog) sessionStorage.removeItem(delegatedSessionKey);
    this.token = null;
    this.credentialStatus = null;
    this.credentialsPending = false;
    this.credentialsError = '';
    this.credentialsNotice = '';
    this.credentialsQrCode = '';
    this.isAdmin = false;
    this.agentEnabled = false;
    this.userName = '';
    this.guestToken = '';
    this.adminSettingsReady = false;
    this.showWelcome = true;
    this.welcomeStep = 'choice';
    this.selectedItem = null;
    this.searchQuery = '';
    this.selectedCategory = null;
    this.priceMin = '';
    this.priceMax = '';
    this.notifications = [];
    this.featuredItems = [];
    this.recentItems = [];
    this.profileItems = {};
    this.profilePicker = null;
    this.previewReturn = null;
    this.activePageSection = null;
    this.profileRequest++;
    this.resetRoulette();
    this.closeItemForm();
    this.closeCategoryForm();
    this.closeBulkImport();
    this.applySettings(publicSiteSettings(this.settings));
    this.resetCatalog();
    this.featuredRequest++;
  }
};
