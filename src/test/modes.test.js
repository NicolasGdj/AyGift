import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import speakeasy from 'speakeasy';
import { openDatabase } from '../dao/db.js';
import { resolveSuperAdminOtpSecret } from '../otpSecretFile.js';

const source = fileURLToPath(new URL('../', import.meta.url));
const initialPassword = 'catalogue-initial';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0EsAAAAASUVORK5CYII=';

async function startServer(t, config) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: source,
    env: { ...process.env, APP_MODE: '', NODE_ENV: 'development', PORT: '0', ...config },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stderr.on('data', chunk => { output += chunk; });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await exited;
  });
  const port = await Promise.race([
    new Promise(resolve => {
      child.stdout.on('data', chunk => {
        const match = /listening on port (\d+)/.exec(chunk.toString());
        if (match) resolve(match[1]);
      });
    }),
    exited.then(() => { throw new Error(output || 'AyGift stopped before startup'); })
  ]);
  return async (url, { method = 'GET', body, token, guest, ip } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (guest) headers['X-AyGift-Guest'] = guest;
    if (body) headers['Content-Type'] = 'application/json';
    if (ip) headers['X-Forwarded-For'] = ip;
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method, headers, body: body && JSON.stringify(body)
    });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  };
}

const otp = (secret, time = Math.floor(Date.now() / 1000)) =>
  speakeasy.totp({ secret, encoding: 'base32', time });

test('SAS uses the existing 2FA file when the SuperAdmin secret is unset', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-otp-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, '.2fa-secret.json');
  const fileSecret = speakeasy.generateSecret({ length: 32 });
  const dedicatedSecret = speakeasy.generateSecret({ length: 32 }).base32;
  assert.equal(resolveSuperAdminOtpSecret(undefined, file), null);
  await writeFile(file, JSON.stringify(fileSecret));
  assert.equal(resolveSuperAdminOtpSecret(undefined, file), fileSecret.base32);
  assert.equal(resolveSuperAdminOtpSecret('  ', file), fileSecret.base32);
  assert.equal(resolveSuperAdminOtpSecret(dedicatedSecret, file), dedicatedSecret);
  assert.equal(resolveSuperAdminOtpSecret('invalid', file), null);
});

test('SAS starts without secrets and accepts the setup code on direct local connections', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-local-test-'));
  const config = {
    APP_MODE: 'sas', NODE_ENV: 'production', SAS_DATA_DIR: folder,
    SAS_JWT_SECRET: '', SAS_ADMIN_TOTP_SECRET: '', SAS_TRUST_PROXY: ''
  };
  const request = await startServer(t, config);
  const login = { method: 'POST', body: { code: '000000' } };
  assert.equal((await request('/admin')).status, 200);
  assert.equal((await request('/api/sas/login', { ...login, ip: '192.0.2.2' })).status, 401);
  assert.equal((await request('/api/sas/login', { method: 'POST', body: { code: '123456' } })).status, 401);
  const session = await request('/api/sas/login', login);
  assert.equal(session.status, 200);
  const { token } = session.data;
  assert.equal((await request('/api/sas/accounts', {
    method: 'POST', token, body: { slug: 'kevin', name: 'Kevin', password: initialPassword }
  })).status, 201);

  const catalogLogin = await request('/kevin/api/auth/login', {
    method: 'POST', body: { method: 'otp', password: '000000' }
  });
  assert.equal(catalogLogin.status, 200);
  assert.equal((await request('/kevin/api/auth/verify', { token: catalogLogin.data.token })).status, 200);

  const nextProcess = await startServer(t, config);
  t.after(() => rm(folder, { recursive: true, force: true }));
  assert.equal((await nextProcess('/api/sas/accounts', { token })).status, 401);
  assert.equal((await nextProcess('/kevin/api/config')).data.owner, 'Kevin');
});

test('default Standalone reads and writes an existing database', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-standalone-test-'));
  const database = path.join(folder, 'existing.sqlite');
  const legacy = openDatabase(database);
  const legacySchema = [
    'CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(255) NOT NULL, description TEXT, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL)',
    'CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, category_id INTEGER NOT NULL REFERENCES categories (id), name VARCHAR(255) NOT NULL, description TEXT, last_interest_date DATETIME, price DECIMAL(10,2), link VARCHAR(255), image VARCHAR(255), owned TINYINT(1) DEFAULT 0, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL)',
    'CREATE TABLE item_books (item_id INTEGER NOT NULL REFERENCES items (id), user VARCHAR(255) NOT NULL, date DATETIME NOT NULL, PRIMARY KEY (item_id, user, date))',
    'CREATE TABLE site_settings (id INTEGER PRIMARY KEY, settings JSON NOT NULL)',
    "INSERT INTO categories (id, name, createdAt, updatedAt) VALUES (9, 'Livres', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
    "INSERT INTO items (id, category_id, name, image, createdAt, updatedAt) VALUES (15, 9, 'Article existant', '/images/uploads/photo.png', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
    "INSERT INTO item_books VALUES (15, 'Alex', CURRENT_TIMESTAMP)",
    `INSERT INTO site_settings VALUES (1, '{"welcome":{"siteName":"AyGift historique"},"sizes":[{"label":"Chaussures","value":"42 EU"}],"favoriteColors":[{"label":"Bleu nuit","hex":"#101f40"}]}')`
  ];
  for (const sql of legacySchema) await legacy.query(sql);
  await legacy.close();

  const request = await startServer(t, { DATABASE_PATH: database, OWNER: 'Propriétaire historique' });
  t.after(() => rm(folder, { recursive: true, force: true }));
  assert.equal((await request('/')).status, 200);
  const config = await request('/api/config');
  assert.equal(config.data.owner, 'Propriétaire historique');
  assert.equal(config.data.settings.welcome.siteName, 'AyGift historique');
  assert.equal(config.data.settings.appearance.typography, 'modern');
  assert.equal(config.data.settings.recentEnabled, true);
  assert.deepEqual(config.data.settings.profileCategories, [
    { title: 'Mes tailles', intro: '', blocks: [
      { type: 'table', headers: ['Vêtement ou accessoire', 'Taille'], rows: [{ label: 'Chaussures', value: '42 EU' }] }
    ] },
    { title: 'Couleurs préférées', intro: '', blocks: [{ type: 'colors', colors: [{ label: 'Bleu nuit', hex: '#101f40' }] }] }
  ]);
  const item = await request('/api/items/15');
  assert.equal(item.data.name, 'Article existant');
  assert.equal(item.data.image, '/images/uploads/photo.png');
  assert.equal(item.data.booking_count, 1);
  const { data: { token } } = await request('/api/auth/login', { method: 'POST', body: { password: '000000' } });
  assert.equal((await request('/api/auth/verify', { token })).data.user.user, 'Propriétaire historique');
  assert.equal((await request('/api/items/15', { method: 'PUT', token, body: { name: 'Toujours modifiable' } })).status, 200);
  assert.equal((await request('/api/items/15')).data.name, 'Toujours modifiable');
  assert.equal((await request('/api/sas/accounts', { token })).status, 404);

  const { data: { settings } } = await request('/api/config/admin', { token });
  settings.guestTabTitles = { profile: 'Mon profil' };
  settings.guestTabIntros = { profile: ' Mes préférences en quelques mots. ' };
  settings.adminTabTitles = { profile: 'Éditer mon profil' };
  settings.appearance = {
    ...settings.appearance, typography: 'serif', navigation: 'underline', photos: 'portrait',
    monogram: ' AL ', footer: ' Merci de penser à moi ! ', showGreeting: false
  };
  settings.recentEnabled = false;
  settings.recentTitle = 'À nouveau sur ma liste';
  settings.profileCategories = [{
    title: 'Ma routine de soins',
    intro: 'Ces produits me sont toujours utiles.',
    blocks: [{ type: 'carousel', title: 'Mes favoris', itemIds: [15] }]
  }];
  const save = { method: 'PUT', token, body: settings };
  assert.equal((await request('/api/config', save)).status, 200);
  const published = (await request('/api/config')).data.settings;
  assert.deepEqual(published.profileCategories, settings.profileCategories);
  assert.deepEqual(published.guestTabTitles, settings.guestTabTitles);
  assert.deepEqual(published.guestTabIntros, { profile: 'Mes préférences en quelques mots.' });
  assert.deepEqual(published.appearance, { ...settings.appearance, monogram: 'AL', footer: 'Merci de penser à moi !' });
  assert.equal(published.recentEnabled, false);
  assert.equal(published.recentTitle, settings.recentTitle);
  assert.equal(published.adminTabTitles, undefined);
  assert.deepEqual((await request('/api/config/admin', { token })).data.settings.adminTabTitles, settings.adminTabTitles);
  assert.equal((await request('/api/config', { ...save, body: {
    ...settings, appearance: { navigation: 'invalid' }
  } })).status, 400);
  assert.equal((await request('/api/config', { ...save, body: {
    ...settings, profileCategories: [{ title: 'Invalide', intro: '', blocks: [{ type: 'carousel', title: '', itemIds: ['15'] }] }]
  } })).status, 400);

  assert.equal((await request('/api/items/15', {
    method: 'PUT', token, body: { owned: true, last_interest_date: '2025-01-01T12:00:00Z' }
  })).status, 200);
  const favorites = await request('/api/items?ids=15');
  assert.equal(favorites.data[0].owned, true);
  assert.equal(favorites.data[0].booking_count, 1);
  const reactivate = { method: 'POST', token };
  assert.equal((await request('/api/items/15/reactivate', { method: 'POST' })).status, 401);
  assert.equal((await request('/api/items/15/reactivate', reactivate)).status, 204);
  const { data: reactivated } = await request('/api/items/15');
  assert.equal(reactivated.owned, false);
  assert.equal(reactivated.booking_count, 0);
  assert.equal(reactivated.last_interest_date, null);
  const { data: { token: guest } } = await request('/api/bookings/session', { method: 'POST', body: { name: 'Camille' } });
  assert.equal((await request('/api/bookings', { method: 'POST', guest, body: { item_id: 15, interested: true } })).status, 200);
  assert.equal((await request('/api/items/15/reactivate', reactivate)).status, 204);
  assert.equal((await request('/api/items/15')).data.booking_count, 1);
});

test('SAS isolates catalogs, images, guest sessions and administrator sessions', { timeout: 30000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-test-'));
  const adminSecret = speakeasy.generateSecret({ length: 32 }).base32;
  const sasDir = path.join(folder, 'sas');
  const request = await startServer(t, {
    APP_MODE: 'sas', SAS_DATA_DIR: sasDir, SAS_ADMIN_TOTP_SECRET: adminSecret,
    SAS_JWT_SECRET: randomBytes(32).toString('hex'), SAS_TRUST_PROXY: 'loopback',
    DATABASE_PATH: path.join(folder, 'missing-standalone', 'database.sqlite')
  });
  t.after(() => rm(folder, { recursive: true, force: true }));
  const root = await request('/');
  assert.equal(root.status, 200);
  assert.match(root.data, /href="\/admin"/);
  assert.match(root.data, /Aucun catalogue pour le moment/);
  assert.equal((await request('/unknown')).status, 404);
  assert.equal((await request('/api/items')).status, 404);
  assert.equal((await request('/api/sas/accounts')).status, 401);

  const time = Math.floor(Date.now() / 30000) * 30;
  const code = otp(adminSecret, time);
  const superLogin = await request('/api/sas/login', { method: 'POST', body: { code } });
  assert.equal(superLogin.status, 200);
  const token = superLogin.data.token;
  assert.equal((await request('/api/sas/login', { method: 'POST', body: { code } })).status, 401);
  assert.equal((await request('/api/sas/accounts', { token })).headers.get('cache-control'), 'no-store');

  const create = (slug, body) => request('/api/sas/accounts', { method: 'POST', token, body: { slug, name: slug, ...body } });
  assert.equal((await create('admin', { password: initialPassword })).status, 400);
  const kevin = await create('kevin', { password: initialPassword, enableOtp: true });
  assert.equal(kevin.status, 201);
  assert.match(kevin.data.qrCode, /^data:image\/png;base64,/);
  assert.deepEqual(kevin.data.account, { slug: 'kevin', name: 'kevin', categoryId: null, hasPassword: true, hasOtp: true });
  assert.equal((await create('kevin', { password: initialPassword })).status, 409);
  assert.equal((await create('david', { enableOtp: true })).status, 201);
  assert.equal((await create('escaped', { name: '<img src=x>', enableOtp: true })).status, 201);
  const directory = await request('/');
  assert.match(directory.data, /class="sas-catalog-card" href="\/kevin"/);
  assert.match(directory.data, /class="sas-catalog-card" href="\/david"/);
  assert.match(directory.data, /&lt;img src=x&gt;/);
  assert.doesNotMatch(directory.data, /<img src=x>|passwordHash|otpSecret/);
  assert.equal(directory.headers.get('cache-control'), 'no-store');
  assert.equal((await request('/kevin/')).status, 200);
  assert.equal((await request('/david/api/config')).data.owner, 'david');

  const lookup = openDatabase(path.join(sasDir, 'accounts.sqlite'));
  const [[credentials]] = await lookup.query("SELECT passwordHash, otpSecret FROM accounts WHERE slug = 'kevin'");
  await lookup.close();
  assert.notEqual(credentials.passwordHash, initialPassword);
  const tenantLogin = (slug, method, password) =>
    request(`/${slug}/api/auth/login`, { method: 'POST', body: { method, password } });
  const passwordLogin = await tenantLogin('kevin', 'password', initialPassword);
  const kevinToken = passwordLogin.data.token;
  assert.equal(passwordLogin.status, 200);
  assert.equal((await tenantLogin('david', 'password', initialPassword)).status, 401);
  const userCode = otp(credentials.otpSecret);
  assert.equal((await tenantLogin('kevin', 'otp', userCode)).status, 200);
  assert.equal((await tenantLogin('kevin', 'otp', userCode)).status, 401);
  assert.equal((await request('/api/sas/accounts', { token: kevinToken })).status, 401);
  assert.equal((await request('/david/api/auth/verify', { token: kevinToken })).status, 401);
  assert.equal((await request('/kevin/api/auth/verify', { token })).status, 401);

  const delegated = await request('/api/sas/accounts/david/session', { method: 'POST', token });
  const davidToken = delegated.data.token;
  const createCategory = (slug, token) =>
    request(`/${slug}/api/categories`, { method: 'POST', token, body: { name: slug } });
  assert.equal((await createCategory('david', kevinToken)).status, 403);
  const kevinCategory = await createCategory('kevin', kevinToken);
  const davidCategory = await createCategory('david', davidToken);
  assert.equal(kevinCategory.data.id, davidCategory.data.id);
  const item = await request('/kevin/api/items', {
    method: 'POST', token: kevinToken, body: { name: 'Pour Kevin', category_id: kevinCategory.data.id, imageData: png }
  });
  assert.equal(item.status, 201);
  assert.deepEqual((await request('/david/api/items')).data, []);
  assert.equal((await request('/david/api/items/' + item.data.id, { method: 'DELETE', token: kevinToken })).status, 403);
  assert.equal((await request(item.data.image)).status, 200);
  assert.equal((await request(item.data.image.replace('/kevin/', '/david/'))).status, 404);
  assert.equal((await request(item.data.image.replace('/kevin/', '/'))).status, 404);

  const bookSession = await request('/kevin/api/bookings/session', { method: 'POST', body: { name: 'Alex' } });
  const guest = bookSession.data.token;
  const book = { method: 'POST', guest, body: { item_id: item.data.id, interested: true } };
  assert.equal((await request('/david/api/bookings', book)).status, 401);
  assert.equal((await request('/kevin/api/bookings', book)).data.booking_count, 1);
  const settings = await request('/kevin/api/config/admin', { token: kevinToken });
  settings.data.settings.welcome.siteName = 'Le site de Kevin';
  assert.equal((await request('/kevin/api/config', { method: 'PUT', token: kevinToken, body: settings.data.settings })).status, 200);
  assert.equal((await request('/kevin/api/config')).data.settings.welcome.siteName, 'Le site de Kevin');
  assert.notEqual((await request('/david/api/config')).data.settings.welcome.siteName, 'Le site de Kevin');

  const reset = await request('/kevin/api/auth/credentials', {
    method: 'PUT', token: kevinToken, body: { currentPassword: initialPassword, password: 'catalogue-nouveau' }
  });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.credentials.hasOtp, true);
  assert.equal((await request('/kevin/api/auth/verify', { token: reset.data.token })).status, 200);
  assert.equal((await request('/kevin/api/auth/verify', { token: kevinToken })).status, 401);
  assert.equal((await tenantLogin('kevin', 'password', initialPassword)).status, 401);
  assert.equal((await tenantLogin('kevin', 'password', 'catalogue-nouveau')).status, 200);

  const adminReset = (session, body) => request('/api/sas/accounts/kevin/credentials', {
    method: 'PUT', token: session, body
  });
  const newPassword = 'catalogue-reinitialise';
  assert.equal((await adminReset(reset.data.token, { password: newPassword })).status, 401);
  assert.equal((await adminReset(token, { password: newPassword })).status, 422);
  assert.equal((await adminReset(token, { password: newPassword, code })).status, 422);
  const freshCode = otp(adminSecret, time + 30);
  const resetByAdmin = await adminReset(token, { password: newPassword, code: freshCode });
  assert.equal(resetByAdmin.status, 200);
  assert.deepEqual(resetByAdmin.data, { account: { slug: 'kevin', name: 'kevin', categoryId: null, hasPassword: true, hasOtp: true } });
  assert.equal((await adminReset(token, { password: newPassword, code: freshCode })).status, 422);
  assert.equal((await request('/kevin/api/auth/verify', { token: reset.data.token })).status, 401);
  assert.equal((await tenantLogin('kevin', 'password', 'catalogue-nouveau')).status, 401);
  assert.equal((await tenantLogin('kevin', 'password', newPassword)).status, 200);

  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal((await request('/david/api/auth/login', {
      method: 'POST', ip: '192.0.2.2', body: { method: 'otp', password: 'invalid' }
    })).status, 401);
  }
  assert.equal((await request('/david/api/auth/login', {
    method: 'POST', ip: '192.0.2.2', body: { method: 'otp', password: 'invalid' }
  })).status, 429);
});

test('SAS groups catalogs by category with optional public headings and migrates existing accounts', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-categories-test-'));
  const db = openDatabase(path.join(folder, 'accounts.sqlite'));
  await db.query(`CREATE TABLE accounts (
    id UUID PRIMARY KEY, slug VARCHAR(48) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL,
    passwordHash VARCHAR(255), otpSecret VARCHAR(255), credentialsVersion INTEGER NOT NULL DEFAULT 1,
    lastOtpStep INTEGER NOT NULL DEFAULT -1, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL
  )`);
  await db.query(`INSERT INTO accounts (id, slug, name, createdAt, updatedAt) VALUES
    ('10000000-0000-4000-8000-000000000001', 'existant', 'Catalogue existant', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`);
  await db.close();
  const request = await startServer(t, {
    APP_MODE: 'sas', SAS_DATA_DIR: folder, SAS_JWT_SECRET: '', SAS_ADMIN_TOTP_SECRET: '', SAS_TRUST_PROXY: ''
  });
  t.after(() => rm(folder, { recursive: true, force: true }));
  const admin = await request('/api/sas/login', { method: 'POST', body: { code: '000000' } });
  assert.equal(admin.status, 200);
  const { token } = admin.data;
  assert.equal((await request('/api/sas/accounts', { token })).data[0].categoryId, null);
  const createCategory = (name, displayName) => request('/api/sas/categories', {
    method: 'POST', token, body: { name, displayName }
  });
  const family = await createCategory('Famille', 'Famille & proches');
  const friends = await createCategory('Amis', '');
  assert.equal(family.status, 201);
  assert.equal(friends.status, 201);
  assert.equal((await createCategory('famille')).status, 409);

  const create = (slug, categoryId) => request('/api/sas/accounts', {
    method: 'POST', token, body: { slug, name: slug, password: initialPassword, categoryId }
  });
  assert.equal((await create('lucie', family.data.id)).status, 201);
  assert.equal((await create('paul', friends.data.id)).status, 201);
  const assign = (slug, categoryId, session = token) => request(`/api/sas/accounts/${slug}/category`, {
    method: 'PUT', token: session, body: { categoryId }
  });
  assert.equal((await assign('existant', 9999)).status, 400);
  const owner = await request('/lucie/api/auth/login', { method: 'POST', body: { method: 'password', password: initialPassword } });
  assert.equal((await assign('lucie', friends.data.id, owner.data.token)).status, 401);
  assert.equal((await assign('existant', family.data.id)).status, 200);

  const home = (await request('/')).data;
  const groups = home.split('<div class="sas-catalog-group">').slice(1);
  assert.equal(groups.length, 2);
  assert.match(groups[0], /href="\/paul"/);
  assert.doesNotMatch(groups[0], /<h2>|Amis/);
  assert.match(groups[1], /<h2>Famille &amp; proches<\/h2>/);
  assert.match(groups[1], /href="\/existant"/);
  assert.match(groups[1], /href="\/lucie"/);
  assert.equal((await assign('lucie', null)).status, 200);
  assert.equal((await request('/lucie/api/auth/verify', { token: owner.data.token })).status, 200);
  assert.match((await request('/')).data.split('<div class="sas-catalog-group">').at(-1), /href="\/lucie"/);
  assert.equal((await request(`/api/sas/categories/${family.data.id}`, {
    method: 'PUT', token, body: { name: 'Famille', displayName: '   ' }
  })).status, 200);
  assert.doesNotMatch((await request('/')).data, /<h2>/);
});

test('SAS requires the owner and their own current credential for every credential change', { timeout: 30000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-credentials-test-'));
  const secret = speakeasy.generateSecret({ length: 32 }).base32;
  const request = await startServer(t, {
    APP_MODE: 'sas', SAS_DATA_DIR: folder, SAS_ADMIN_TOTP_SECRET: secret,
    SAS_JWT_SECRET: randomBytes(32).toString('hex'), SAS_TRUST_PROXY: 'loopback'
  });
  t.after(() => rm(folder, { recursive: true, force: true }));
  const time = Math.floor(Date.now() / 30000) * 30;
  const admin = await request('/api/sas/login', { method: 'POST', body: { code: otp(secret, time) } });
  assert.equal(admin.status, 200);
  const create = (slug, credentials) => request('/api/sas/accounts', {
    method: 'POST', token: admin.data.token, body: { slug, name: slug, ...credentials }
  });
  const otherPassword = 'catalogue-voisin';
  const replacement = 'catalogue-nouveau';
  assert.equal((await create('owner', { password: initialPassword })).status, 201);
  assert.equal((await create('other', { password: otherPassword })).status, 201);
  assert.equal((await create('otp-only', { enableOtp: true })).status, 201);
  const login = (slug, method, password) =>
    request(`/${slug}/api/auth/login`, {
      method: 'POST', body: { method, password }, ip: slug === 'otp-only' ? '192.0.2.3' : undefined
    });
  const change = (slug, token, body, ip) =>
    request(`/${slug}/api/auth/credentials`, { method: 'PUT', token, body, ip });
  const owner = await login('owner', 'password', initialPassword);
  const other = await login('other', 'password', otherPassword);
  const delegated = await request('/api/sas/accounts/owner/session', { method: 'POST', token: admin.data.token });
  const fallback = await login('owner', 'otp', otp(secret, time + 30));
  assert.equal(fallback.status, 200);
  const ownerToken = owner.data.token;
  const proposed = { password: replacement, enableOtp: true };
  assert.equal((await change('owner', undefined, proposed)).status, 401);
  assert.equal((await change('owner', other.data.token, { ...proposed, currentPassword: initialPassword })).status, 403);
  assert.equal((await change('owner', delegated.data.token, { ...proposed, currentPassword: initialPassword })).status, 403);
  assert.equal((await change('owner', fallback.data.token, { ...proposed, currentPassword: initialPassword })).status, 403);
  assert.equal((await change('owner', ownerToken, proposed)).status, 422);
  assert.equal((await change('owner', ownerToken, { ...proposed, currentPassword: otherPassword })).status, 422);
  assert.equal((await change('owner', ownerToken, { enableOtp: true })).status, 422);
  assert.equal((await login('owner', 'password', replacement)).status, 401);

  const results = await Promise.all([
    change('owner', ownerToken, { ...proposed, currentPassword: initialPassword }),
    change('owner', ownerToken, { ...proposed, currentPassword: initialPassword })
  ]);
  assert.equal(results.filter(result => result.status === 200).length, 1);
  assert.ok(results.some(result => [403, 409].includes(result.status)));
  const updated = results.find(result => result.status === 200);
  assert.match(updated.data.qrCode, /^data:image\/png;base64,/);
  assert.equal(updated.headers.get('cache-control'), 'no-store');
  assert.equal((await login('owner', 'password', initialPassword)).status, 401);
  assert.equal((await login('owner', 'password', replacement)).status, 200);
  assert.equal((await login('other', 'password', otherPassword)).status, 200);

  const db = openDatabase(path.join(folder, 'accounts.sqlite'));
  const [accounts] = await db.query("SELECT slug, otpSecret FROM accounts WHERE slug IN ('owner', 'otp-only')");
  await db.close();
  const otpOnlySecret = accounts.find(account => account.slug === 'otp-only').otpSecret;
  const ownerSecret = accounts.find(account => account.slug === 'owner').otpSecret;
  const now = Math.floor(Date.now() / 30000) * 30;
  const ownerOtp = await login('owner', 'otp', otp(ownerSecret, now));
  assert.equal(ownerOtp.status, 200);
  assert.equal((await change('owner', ownerOtp.data.token, {
    ...proposed, currentOtp: otp(ownerSecret, now + 30)
  })).status, 422);

  const usedCode = otp(otpOnlySecret, now);
  const otpOwner = await login('otp-only', 'otp', usedCode);
  assert.equal(otpOwner.status, 200);
  assert.equal((await change('otp-only', otpOwner.data.token, {
    ...proposed, currentOtp: usedCode
  })).status, 422);
  const enrolled = await change('otp-only', otpOwner.data.token, {
    password: replacement, currentOtp: otp(otpOnlySecret, now + 30)
  });
  assert.equal(enrolled.status, 200);
  assert.equal((await login('otp-only', 'otp', otp(otpOnlySecret, now + 30))).status, 401);
  assert.equal((await login('otp-only', 'password', replacement)).status, 200);

  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal((await change('owner', updated.data.token, { enableOtp: true }, '192.0.2.2')).status, 422);
  }
  assert.equal((await change('owner', updated.data.token, { enableOtp: true }, '192.0.2.2')).status, 429);
});
