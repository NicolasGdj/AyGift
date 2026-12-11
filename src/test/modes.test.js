import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import speakeasy from 'speakeasy';
import { openDatabase } from '../dao/db.js';
import { resolveSuperAdminOtpSecret } from '../otpSecretFile.js';
import { hashPassword } from '../sasCredentials.js';

const source = fileURLToPath(new URL('../', import.meta.url));
const initialPassword = 'catalogue-initial';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0EsAAAAASUVORK5CYII=';

async function startServer(t, config, cwd = source) {
  const child = spawn(process.execPath, [path.join(source, 'server.js')], {
    cwd,
    env: { ...process.env, APP_MODE: '', NODE_ENV: 'development', PORT: '0', OPEN_AI: '', ...config },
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
  return async (url, { method = 'GET', body, token, guest, ip, headers = {} } = {}) => {
    headers = { ...headers };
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

test('both deployment modes ask search engines to skip all catalogs and assets', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-robots-'));
  const [standalone, sas] = await Promise.all([
    startServer(t, { DATABASE_PATH: '' }, folder),
    startServer(t, { APP_MODE: 'sas', SAS_DATA_DIR: '', SAS_JWT_SECRET: '' }, folder)
  ]);
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const [request, pages] of [
    [standalone, ['/', '/api/config']],
    [sas, ['/', '/admin', '/demo', '/demo/api/config']]
  ]) {
    const robots = await request('/robots.txt');
    assert.equal(robots.status, 200);
    assert.match(robots.headers.get('content-type'), /^text\/plain\b/);
    assert.equal(robots.data.trim().replace(/\r\n/g, '\n'), 'User-agent: *\nDisallow: /');
    for (const url of [...pages, '/images/item-placeholder.png']) {
      const response = await request(url);
      assert.equal(response.status, 200, url);
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow, noimageindex', url);
    }
  }
});

test('browser sessions are private and scoped to the current catalog and role', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-browser-auth-'));
  const [request, standalone] = await Promise.all([
    startServer(t, { APP_MODE: 'sas', SAS_DATA_DIR: folder, SAS_JWT_SECRET: '', TRUST_PROXY: '127.0.0.1' }),
    startServer(t, { APP_MODE: 'standalone', DATABASE_PATH: '' }, folder)
  ]);
  t.after(() => rm(folder, { recursive: true, force: true }));
  const week = 604800;
  const browser = (kind, cookie) => ({ 'X-AyGift-Browser': kind, ...(cookie && { Cookie: cookie }) });
  const cookie = (response, lifetime) => {
    assert.equal(response.data.token, undefined);
    const header = response.headers.get('set-cookie');
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const cookiePair = header.split(';')[0];
    const { exp, iat } = jwt.decode(cookiePair.split('=')[1]);
    assert.equal(Number(header.match(/; Max-Age=(\d+)/)?.[1]), exp - iat);
    if (lifetime !== undefined) assert.equal(exp - iat, lifetime);
    return cookiePair;
  };
  const standaloneLogin = await standalone('/api/auth/login', {
    method: 'POST', body: { password: '000000' }, headers: browser('owner')
  });
  assert.equal(standaloneLogin.status, 200);
  const standaloneHeaders = browser('owner', cookie(standaloneLogin, week));
  assert.equal((await standalone('/api/auth/verify', { headers: standaloneHeaders })).status, 200);
  const standaloneLogout = await standalone('/api/auth/logout', { method: 'POST', headers: standaloneHeaders });
  assert.equal(standaloneLogout.status, 204);
  assert.match(standaloneLogout.headers.get('set-cookie'), /^aygift-owner=;.*Expires=Thu, 01 Jan 1970/);

  const root = await request('/api/sas/login', {
    method: 'POST', body: { code: '000000' }, headers: browser('superadmin')
  });
  assert.equal(root.status, 200);
  const rootHeaders = browser('superadmin', cookie(root, 3600));
  for (const slug of ['alice', 'bob']) {
    assert.equal((await request('/api/sas/accounts', { method: 'POST', headers: rootHeaders,
      body: { slug, name: slug, password: initialPassword } })).status, 201);
  }
  const ownerLogin = await request('/alice/api/auth/login', {
    method: 'POST', headers: { ...browser('owner'), 'X-Forwarded-Proto': 'https' },
    body: { method: 'password', password: initialPassword }
  });
  assert.equal(ownerLogin.status, 200);
  assert.match(ownerLogin.headers.get('set-cookie'), /; Secure/);
  assert.match(ownerLogin.headers.get('strict-transport-security'), /max-age=31536000/);
  const ownerHeaders = browser('owner', cookie(ownerLogin, week));
  assert.equal((await request('/alice/api/config/admin', { headers: ownerHeaders })).status, 200);
  assert.equal((await request('/alice/api/config/admin')).status, 401);
  assert.equal((await request('/bob/api/config/admin', { headers: ownerHeaders })).status, 401);
  assert.equal((await request('/api/sas/accounts', { headers: { ...ownerHeaders, 'X-AyGift-Browser': 'superadmin' } })).status, 401);
  assert.equal((await request('/alice/api/config/admin', { headers: { ...ownerHeaders, 'Sec-Fetch-Site': 'same-site' } })).status, 401);
  assert.equal((await request('/alice/api/config/admin', { headers: { Cookie: ownerHeaders.Cookie } })).status, 401);
  const delegated = await request('/api/sas/accounts/bob/session', { method: 'POST', headers: rootHeaders });
  assert.equal(delegated.status, 200);
  const delegatedHeaders = browser('delegated', cookie(delegated));
  assert.equal((await request('/bob/api/config/admin', { headers: delegatedHeaders })).status, 200);
  assert.equal((await request('/alice/api/config/admin', { headers: delegatedHeaders })).status, 401);
  assert.equal((await request('/bob/api/auth/credentials', { method: 'PUT', headers: delegatedHeaders, body: {} })).status, 403);
  const verified = await request('/alice/api/auth/verify', { headers: ownerHeaders });
  assert.deepEqual(verified.data.user, { role: 'admin', user: 'alice' });

  const imported = await request('/alice/api/items/bulk', { method: 'POST', headers: ownerHeaders, body: [
    { name: 'Valid item', category_name: 'Valid category' },
    { name: 'Invalid item', category_name: 'Unused category', price: -1 }
  ] });
  assert.equal(imported.status, 207);
  assert.equal(imported.data.created.length, 1);
  assert.equal(imported.data.errors.length, 1);
  assert.deepEqual((await request('/alice/api/categories')).data.map(category => category.name), ['Valid category']);

  const [original] = imported.data.created;
  const itemBatch = (operation, method, body, slug = 'alice') => request(`/${slug}/api/items/${operation}`, {
    method, headers: ownerHeaders, body
  });
  const guest = (await request('/alice/api/bookings/session', { method: 'POST', body: { name: 'Private guest' } })).data.token;
  await request('/alice/api/bookings', { method: 'POST', guest, body: { item_id: original.id, interested: true } });
  assert.equal((await itemBatch('export', 'POST', { ids: [original.id] }, 'bob')).status, 401);
  const exported = await itemBatch('export', 'POST', { ids: [original.id] });
  assert.deepEqual(exported.data, [{ id: original.id, name: 'Valid item', categoryName: 'Valid category', categoryDescription: null,
    description: null, price: null, link: null, image: null, owned: false, last_interest_date: null }]);
  const roundTrip = await itemBatch('bulk', 'POST', [
    { ...exported.data[0], price: 18.5, categoryName: 'Imported category', category_id: 9999 },
    { id: 9999, categoryName: 'Unused category' },
    { name: 'Second item', categoryName: 'Imported category' }
  ]);
  assert.equal(roundTrip.status, 207);
  assert.equal(roundTrip.data.updated[0].id, original.id);
  assert.equal(roundTrip.data.updated[0].price, 18.5);
  assert.equal(roundTrip.data.errors[0].index, 1);
  const ids = [original.id, roundTrip.data.created[0].id];
  assert.equal((await itemBatch('bulk', 'PATCH', { ids, category_id: original.category_id })).status, 204);
  assert.equal((await request(`/alice/api/items/${original.id}`)).data.booking_count, 1);
  assert.equal((await itemBatch('bulk', 'DELETE', { ids: [...ids, 9999] })).status, 404);
  assert.equal((await request('/alice/api/items')).data.length, 2);
  assert.equal((await itemBatch('bulk', 'DELETE', { ids })).status, 204);
  assert.deepEqual((await request('/alice/api/items')).data, []);

  const updated = await request('/alice/api/auth/credentials', {
    method: 'PUT', headers: ownerHeaders, body: { currentPassword: initialPassword, password: 'updated-catalog-password' }
  });
  assert.equal(updated.status, 200);
  const updatedHeaders = browser('owner', cookie(updated, week));
  assert.equal((await request('/alice/api/auth/verify', { headers: updatedHeaders })).status, 200);
  assert.equal((await request('/alice/api/auth/verify', { headers: ownerHeaders })).status, 401);
  const logout = await request('/alice/api/auth/logout', { method: 'POST', headers: updatedHeaders });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie'), /^aygift-owner-[\da-f-]+=;.*Expires=Thu, 01 Jan 1970/);
  const catalog = await request('/alice');
  assert.match(catalog.headers.get('content-security-policy'), /script-src 'self';/);
  assert.equal((await request('/composants/welcome.html')).status, 404);
  assert.equal((await request('/render/catalog.js')).status, 200);
  assert.equal((await request('/alice/api/items?limit=201')).status, 400);
});

test('Agent proposals require approval and each request starts a new conversation', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-agent-test-'));
  const fixture = path.join(folder, 'provider.mjs');
  const prompt = await readFile(new URL('../agent/prompt.txt', import.meta.url), 'utf8');
  await writeFile(fixture, `
    const fetchImpl = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (url === 'https://example.com/agent-test-image.png') {
        return new Response(Buffer.from('${png}', 'base64'), { headers: { 'Content-Type': 'image/png' } });
      }
      if (url !== 'https://api.openai.com/v1/responses') return fetchImpl(url, opts);
      const { input, store, instructions, model } = JSON.parse(opts.body);
      const message = input.find(entry => entry.role === 'user')?.content;
      if (store !== false || input.filter(entry => entry.role === 'user').length !== 1) return new Response(null, { status: 400 });
      if (instructions !== ${JSON.stringify(prompt)}) return new Response(null, { status: 400 });
      if (model !== 'gpt-6-luna') return new Response(null, { status: 400 });
      if (message.startsWith('Prépare un cadeau') && input.length === 2) {
        return Response.json({status: 'completed', output: [
          { type: 'web_search_call', status: 'completed', results: [
            { type: 'image_result', source_website_url: 'https://example.com/image-source', caption: 'Image' },
            { type: 'text_result', snippet: 'large result '.repeat(20000) }
          ] },
          { type: 'web_search_call', status: 'failed', results: null },
          {
          type: 'function_call', name: 'propose_actions', call_id: 'call_draft',
          arguments: JSON.stringify({ actions: [
            { type: 'create_category', name: 'Livres', description: null, ref: 'new:books' },
            { type: 'create_item', name: 'Roman', category: 'new:books', description: 'Un livre sur le café', price: 12, image: null, link: 'https://example.com/roman', owned: false },
            ...(message === 'Prépare un cadeau différent' ? [
              { type: 'create_item', name: 'Carnet', category: 'new:books', description: null, price: 8, image: 'https://example.com/carnet.png', link: null, owned: false }
            ] : [])
          ] })
        }]});
      }
      if (message.startsWith('Prépare un cadeau')) return new Response(null, { status: 503 });
      if (message === 'Et maintenant') {
        if (input.length === 2) return Response.json({ status: 'completed', output: [{
          type: 'function_call', name: 'search_catalog', call_id: 'call_search',
          arguments: JSON.stringify({ query: 'cafe', category_id: null, price_min: 0, price_max: 20, owned: false, sort: 'price_asc', offset: 0 })
        }] });
        const { items } = JSON.parse(input.find(entry => entry.type === 'function_call_output' && entry.call_id === 'call_search').output);
        if (items.length !== 1 || items[0].name !== 'Roman' || items[0].price !== 15) return new Response(null, { status: 400 });
        if (!input.some(entry => entry.type === 'function_call_output' && entry.call_id === 'call_item')) {
          return Response.json({ status: 'completed', output: [
            { type: 'function_call', name: 'get_catalog_items', call_id: 'call_item', arguments: JSON.stringify({ ids: [items[0].id] }) },
            { type: 'function_call', name: 'read_page', call_id: 'call_page', arguments: JSON.stringify({ page: 'profile', section: null, block: null }) }
          ] });
        }
      }
      return Response.json({status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'À vous de vérifier.' }] }]});
    };
  `);
  const environment = { DATABASE_PATH: path.join(folder, 'catalog.sqlite'), OWNER: 'Test catalogue', OPEN_AI: '', OPEN_AI_MODEL: '',
    NODE_OPTIONS: [process.env.NODE_OPTIONS, '--import=' + pathToFileURL(fixture).href].filter(Boolean).join(' ') };
  const disabled = await startServer(t, environment);
  assert.equal((await disabled('/api/agent/session', { method: 'POST' })).status, 404);
  const request = await startServer(t, { ...environment, OPEN_AI: 'test-key' });
  t.after(() => rm(folder, { recursive: true, force: true }));
  assert.equal((await request('/api/agent/session', { method: 'POST' })).status, 401);
  const { data: { token } } = await request('/api/auth/login', { method: 'POST', body: { password: '000000' } });
  const { data: { id } } = await request('/api/agent/session', { method: 'POST', token });
  const endpoint = '/api/agent/' + id;
  const turn = message => request(endpoint + '/turn', { method: 'POST', token, body: { message } });
  assert.equal((await turn('Ne pas envoyer test-key')).status, 400);
  const read = async () => {
    for (let attempt = 0; attempt < 120; attempt++) {
      const { data } = await request(endpoint, { token });
      if (data.phase === 'idle') return data;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw new Error('Agent request did not complete');
  };
  assert.equal((await turn('Prépare un cadeau')).status, 202);
  const proposal = await read();
  assert.equal(proposal.reply.text, null);
  assert(proposal.reply.sources.some(([url]) => url === 'https://example.com/roman'));
  assert.equal((await turn('Demande concurrente')).status, 409);
  assert.equal(proposal.actions.length, 2);
  assert.equal(proposal.previews[1].after.price, 12);
  assert.equal(proposal.previews[1].after.link, 'https://example.com/roman');
  assert.deepEqual((await request('/api/categories')).data, []);
  const withPhoto = await request(endpoint + '/draft', { method: 'PATCH', token, body: {
    revision: proposal.revision, actions: proposal.actions, imageIndex: 1, imageData: png
  } });
  assert.equal(withPhoto.status, 200);
  const photo = endpoint + '/images/' + encodeURIComponent(withPhoto.data.actions[1].image);
  assert.equal((await request(photo)).status, 401);
  assert.equal((await request(photo, { token })).headers.get('content-type'), 'image/png');
  const rejected = await request(endpoint + '/reject', { method: 'POST', token, body: { revision: withPhoto.data.revision } });
  assert.equal((await request(photo, { token })).status, 404);
  assert.deepEqual(rejected.data.actions, []);
  assert.equal(rejected.data.message, '');
  assert.equal(rejected.data.reply, null);
  assert.deepEqual((await request('/api/items')).data, []);
  assert.equal((await request(endpoint + '/draft', { method: 'PATCH', token, body: {
    revision: rejected.data.revision, actions: proposal.actions
  } })).status, 409);
  await new Promise(resolve => setTimeout(resolve, 2000));
  const { data: { token: otherToken } } = await request('/api/auth/login', { method: 'POST', body: { password: '000000' } });
  assert.notEqual(otherToken, token);
  assert.equal((await request(endpoint, { token: otherToken })).status, 404);
  assert.equal((await turn('Prépare un cadeau différent')).status, 202);
  const secondProposal = await read();
  assert.equal(secondProposal.previews[2].after.name, 'Carnet');
  const partial = await request(endpoint + '/draft', { method: 'PATCH', token, body: {
    revision: secondProposal.revision, actions: secondProposal.actions.filter((_, index) => index !== 2)
  } });
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.data.actions, secondProposal.actions.slice(0, 2));
  assert.deepEqual((await request('/api/items')).data, []);
  const edited = await request(endpoint + '/draft', { method: 'PATCH', token, body: {
    revision: partial.data.revision, actions: [partial.data.actions[0], { ...partial.data.actions[1], price: 15 }]
  } });
  assert.equal(edited.status, 200);
  const approve = revision => request(endpoint + '/approve', { method: 'POST', token, body: { revision } });
  assert.equal((await approve(proposal.revision)).status, 409);
  const approved = await approve(edited.data.revision);
  assert.equal(approved.status, 200);
  assert.equal(approved.data.message, '');
  assert.equal(approved.data.reply, null);
  assert.deepEqual((await request('/api/items')).data.map(({ name, price }) => ({ name, price })), [{ name: 'Roman', price: 15 }]);
  assert.equal((await approve(edited.data.revision)).status, 409);
  await new Promise(resolve => setTimeout(resolve, 2000));
  assert.equal((await turn('Et maintenant')).status, 202);
  const answer = await read();
  assert.equal(answer.reply.text, 'À vous de vérifier.');
  assert.equal(answer.actions.length, 0);
  assert.deepEqual(answer.catalog, { name: 'Test catalogue', path: '/' });
  assert(answer.steps.includes('Résultats de la recherche · « Roman »'));
  assert(answer.steps.includes('Lecture des articles · « Roman »'));
  assert(answer.steps.includes('Lecture de la page « En savoir plus sur moi »'));
  const dismissed = await request(endpoint + '/reject', { method: 'POST', token, body: { revision: answer.revision } });
  assert.equal(dismissed.data.message, '');
  assert.equal(dismissed.data.reply, null);
  assert.deepEqual(dismissed.data.steps, []);
  const image = 'https://example.com/agent-test-image.png';
  const [bookCategory] = (await request('/api/categories')).data;
  const remotePhoto = await request('/api/items', { method: 'POST', token, body: {
    name: 'Image distante', category_id: bookCategory.id, image
  } });
  assert.equal(remotePhoto.status, 201);
  assert.equal(remotePhoto.data.image, image);
});

test('development initializes a complete demo and preserves edits when restarted', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-demo-test-'));
  const config = { DATABASE_PATH: '', OWNER: '' };
  const request = await startServer(t, config, folder);
  const { data: { owner, settings } } = await request('/api/config');
  assert.equal(owner, 'Nicolas');
  assert.equal(settings.rouletteEnabled, true);
  assert.deepEqual(settings.roulette, { style: 'classic', speed: 'normal', buttonLabel: '', unreservedOnly: false });
  assert.equal(settings.avoidEnabled, true);
  assert.equal(settings.recentEnabled, true);
  assert.equal(settings.featuredLayout, 'podium');
  assert.deepEqual(settings.profileCategories.flatMap(({ blocks }) => blocks.map(({ type }) => type)), ['text', 'carousel', 'colors', 'table']);
  const { data: featured } = await request('/api/items/featured');
  assert.equal(featured.length, 3);
  assert(featured.every(item => item.image));
  assert.equal((await request(featured[0].image)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await request('/api/items?owned=true')).data.length, 3);
  assert.equal((await request('/api/items?recent=true')).data.length, 7);
  const { data: { token: guest } } = await request('/api/bookings/session', { method: 'POST', body: { name: 'Camille Martin' } });
  assert.equal((await request(`/api/items/${featured[1].id}`, { guest })).data.user_interested, true);
  const { data: { token } } = await request('/api/auth/login', { method: 'POST', body: { password: '000000' } });
  assert.equal((await request('/api/categories', { method: 'POST', token, body: { name: 'Créée en démo' } })).status, 201);

  const { data: { settings: current } } = await request('/api/config/admin', { token });
  const save = body => request('/api/config', { method: 'PUT', token, body });
  assert.equal((await save({ ...current, roulette: { speed: 'invalid' } })).status, 400);
  assert.equal((await save({ ...current, roulette: { unreservedOnly: 'true' } })).status, 400);
  const roulette = { style: 'spotlight', speed: 'quick', buttonLabel: 'Tirer une idée', unreservedOnly: true };
  assert.equal((await save({ ...current, roulette })).status, 200);
  const draw = await request('/api/items/roulette');
  assert.equal(draw.status, 200);
  assert(draw.data.length > 0 && draw.data.every(item => item.booking_count === 0));
  assert(!draw.data.some(item => item.id === featured[0].id));
  const ranges = await request('/api/items/price-range?roulette=true');
  assert.equal(ranges.status, 200);
  assert(!ranges.data.some(entry => entry.price === 89));
  assert((await request('/api/items/price-range')).data.some(entry => entry.price === 89));

  const restarted = await startServer(t, config, folder);
  assert.equal((await restarted('/api/categories')).data.length, 4);
  assert.equal((await restarted('/api/items/featured')).data.length, 3);
  assert.deepEqual((await restarted('/api/config')).data.settings.roulette, roulette);

  const production = await startServer(t, { ...config, NODE_ENV: 'production' }, folder);
  assert.deepEqual((await production('/api/categories')).data, []);
  assert.notEqual((await production('/api/auth/login', { method: 'POST', body: { password: '000000' } })).status, 200);
  t.after(() => rm(folder, { recursive: true, force: true }));
});

test('local SAS development includes a demo catalog and owner sign-in', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-demo-test-'));
  const config = {
    APP_MODE: 'sas', SAS_DATA_DIR: '', SAS_JWT_SECRET: '', SAS_ADMIN_TOTP_SECRET: '', SAS_TRUST_PROXY: ''
  };
  const request = await startServer(t, config, folder);
  assert.match((await request('/')).data, /href="\/demo"/);
  const admin = await request('/api/sas/login', { method: 'POST', body: { code: '000000' } });
  assert.equal(admin.status, 200);
  const login = (api, password) => api('/demo/api/auth/login', {
    method: 'POST', body: { method: 'password', password }
  });
  assert.equal((await login(request, '000000')).status, 401);
  const { status, data: { token, credentials } } = await login(request, '00000000');
  assert.equal(status, 200);
  assert.equal(credentials.hasPassword, true);
  const { data: [item] } = await request('/demo/api/items/featured');
  assert.equal((await request(item.image)).status, 200);
  assert.equal((await request(`/demo/api/items/${item.id}`, {
    method: 'PUT', token, body: { image: item.image, name: 'Appareil photo instantané modifié' }
  })).status, 200);
  const reset = password => request('/api/sas/accounts/demo/credentials', {
    method: 'PUT', token: admin.data.token, body: { password, code: '000000' }
  });
  assert.equal((await reset('Sept123')).status, 400);
  assert.equal((await reset('Reset123')).status, 200);
  assert.equal((await login(request, 'Reset123')).status, 200);

  const database = openDatabase(path.join(folder, 'data', 'demo', 'sas', 'accounts.sqlite'));
  try {
    await database.query("UPDATE accounts SET passwordHash = ? WHERE slug = 'demo'", {
      replacements: [await hashPassword('000000')]
    });
  } finally {
    await database.close();
  }
  const restarted = await startServer(t, config, folder);
  assert.equal((await login(restarted, '00000000')).status, 200);
  assert.equal((await restarted(`/demo/api/items/${item.id}`)).data.name, 'Appareil photo instantané modifié');
  t.after(() => rm(folder, { recursive: true, force: true }));
});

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
    `INSERT INTO site_settings VALUES (1, '{"welcome":{"siteName":"AyGift historique"},"sizes":[{"label":"Chaussures","value":"42 EU"}],"favoriteColors":[{"label":"Bleu nuit","hex":"#101f40"}],"avoidEnabled":true,"avoidGroups":[{"title":"Parfums","description":"Préférer les produits sans parfum.","examples":"Bougies"}]}')`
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
  assert.equal(config.data.settings.roulette.speed, 'normal');
  assert.equal(config.data.settings.appearance.sectionAlignment, 'center');
  assert.equal(config.data.settings.appearance.navigation, 'pills');
  assert.equal(config.data.settings.categoryLayout, 'bar');
  assert.equal(config.data.settings.colors.accent, '#713c58');
  assert.equal(config.data.settings.recentEnabled, true);
  const legacyAvoidGroup = { title: 'Parfums', description: 'Préférer les produits sans parfum.', examples: 'Bougies' };
  assert.deepEqual(config.data.settings.avoidGroups, [legacyAvoidGroup]);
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
  assert.equal((await request('/api/items/roulette')).status, 404);
  assert.equal((await request('/api/items/roulette?preview=true')).status, 401);
  assert.equal((await request('/api/items/price-range?roulette=true&preview=true')).status, 401);
  const previewDraw = await request('/api/items/roulette?preview=true', { token });
  assert.equal(previewDraw.status, 200);
  assert.deepEqual(previewDraw.data.map(entry => entry.id), [15]);
  assert.deepEqual((await request('/api/items/roulette?preview=true&unreservedOnly=true', { token })).data, []);

  const { data: { settings } } = await request('/api/config/admin', { token });
  settings.guestTabTitles = { profile: 'Mon profil' };
  settings.guestTabIntros = { profile: ' Mes préférences en quelques mots. ' };
  settings.adminTabTitles = { profile: 'Éditer mon profil' };
  settings.appearance = {
    ...settings.appearance, typography: 'serif', navigation: 'underline', photos: 'portrait', sectionAlignment: 'left',
    monogram: ' AL ', footer: ' Merci de penser à moi ! ', showGreeting: false
  };
  settings.recentEnabled = false;
  settings.recentTitle = 'À nouveau sur ma liste';
  settings.profileCategories = [{
    title: 'Ma routine de soins',
    intro: 'Ces produits me sont toujours utiles.',
    blocks: [{ type: 'carousel', title: 'Mes favoris', itemIds: [15] }]
  }];
  settings.avoidGroups.push({
    title: 'Autres préférences', description: '', examples: '', blocks: [
      { type: 'text', text: 'Des exemples de cadeaux à éviter.' },
      { type: 'colors', colors: [{ label: 'Orange', hex: '#e47938' }] },
      { type: 'carousel', title: 'Quelques exemples', itemIds: [15] },
      { type: 'table', headers: ['Article', 'Préférence'], rows: [{ label: 'Café', value: 'Décaféiné' }] }
    ]
  });
  const save = { method: 'PUT', token, body: settings };
  assert.equal((await request('/api/config', save)).status, 200);
  const published = (await request('/api/config')).data.settings;
  assert.deepEqual(published.profileCategories, settings.profileCategories);
  assert.deepEqual(published.avoidGroups, [legacyAvoidGroup, settings.avoidGroups[1]]);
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
  assert.equal((await request('/api/config', { ...save, body: {
    ...settings, avoidGroups: [{ ...legacyAvoidGroup, blocks: [{ type: 'colors', colors: [{ label: 'Orange', hex: 'orange' }] }] }]
  } })).status, 400);
  assert.equal((await request('/api/config', { ...save, body: { ...settings, profileEnabled: 'false' } })).status, 400);
  assert.equal((await request('/api/config', { ...save, body: { ...settings, profileEnabled: false, avoidEnabled: false } })).status, 200);
  const hidden = (await request('/api/config')).data.settings;
  assert.equal(hidden.profileEnabled, false);
  assert.equal(hidden.profileCategories, undefined);
  assert.equal(hidden.guestTabTitles.profile, undefined);
  assert.equal(hidden.avoidGroups, undefined);
  const hiddenAdmin = (await request('/api/config/admin', { token })).data.settings;
  assert.deepEqual(hiddenAdmin.profileCategories, settings.profileCategories);
  assert.deepEqual(hiddenAdmin.avoidGroups, settings.avoidGroups);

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

  for (const [name, price] of [['Cadeau [Été]', 0], ['Cadeau moyen', 12.5], ['Cadeau grand', 30]]) {
    assert.equal((await request('/api/items', { method: 'POST', token, body: { name, price, category_id: 9 } })).status, 201);
  }
  const ascending = await request('/api/items?owned=false&category_id=9&priceSort=asc&limit=2&offset=1');
  assert.equal(ascending.status, 200);
  assert.deepEqual(ascending.data.map(result => result.name), ['Cadeau moyen', 'Cadeau grand']);
  const descending = await request('/api/items?category_id=9&priceSort=desc');
  assert.equal(descending.status, 200);
  assert.deepEqual(descending.data.map(result => result.name), ['Cadeau grand', 'Cadeau moyen', 'Cadeau [Été]', 'Toujours modifiable']);
  const search = await request('/api/items?search=' + encodeURIComponent('[ete]'));
  assert.equal(search.status, 200);
  assert.deepEqual(search.data.map(result => result.name), ['Cadeau [Été]']);
  const prices = await request('/api/items/price-range?category_id=9&search=cadeau&priceMin=20');
  assert.equal(prices.status, 200);
  assert.deepEqual(prices.data, [{ price: 0, count: 1 }, { price: 12.5, count: 1 }, { price: 30, count: 1 }]);
  assert.equal((await request('/api/items', { method: 'POST', token, body: {
    name: 'Cadeau à la maison', price: 12.5, category_id: 9
  } })).status, 201);
  const repeatedPrice = await request('/api/items/price-range?category_id=9&owned=false');
  assert.deepEqual(repeatedPrice.data, [{ price: 0, count: 1 }, { price: 12.5, count: 2 }, { price: 30, count: 1 }]);
  assert.deepEqual((await request('/api/items/price-range?category_id=9&owned=true')).data, []);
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
  const [[credentials]] = await lookup.query("SELECT id, passwordHash, otpSecret FROM accounts WHERE slug = 'kevin'");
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
  const bookingDetails = `/kevin/api/bookings/${item.data.id}`;
  assert.equal((await request(bookingDetails, { guest })).data.reservations[0].name, 'Alex');
  const { data: { token: catalogDelegate } } = await request('/api/sas/accounts/kevin/session', { method: 'POST', token });
  for (const Cookie of [`aygift-owner-${credentials.id}=${kevinToken}`, `aygift-delegated-${credentials.id}=${catalogDelegate}`,
    `aygift-superadmin=${token}`]) {
    assert.equal((await request(bookingDetails, { guest, headers: { Cookie } })).status, 401);
    assert.equal((await request('/kevin/api/bookings/session', { method: 'POST', headers: { Cookie }, body: { name: 'Alex' } })).status, 403);
  }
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

test('SAS preserves legacy accounts and publishes the saved directory presentation and order', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-categories-test-'));
  const db = openDatabase(path.join(folder, 'accounts.sqlite'));
  await db.query(`CREATE TABLE accounts (
    id UUID PRIMARY KEY, slug VARCHAR(48) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL,
    passwordHash VARCHAR(255), otpSecret VARCHAR(255), credentialsVersion INTEGER NOT NULL DEFAULT 1,
    lastOtpStep INTEGER NOT NULL DEFAULT -1, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL
  )`);
  await db.query(`INSERT INTO accounts (id, slug, name, createdAt, updatedAt) VALUES
    ('10000000-0000-4000-8000-000000000001', 'existant', 'Catalogue existant', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`);
  await db.query(`CREATE TABLE account_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(60) NOT NULL, nameKey VARCHAR(255) NOT NULL UNIQUE,
    displayName VARCHAR(60) NOT NULL DEFAULT '', createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL
  )`);
  await db.query(`INSERT INTO account_categories (name, nameKey, createdAt, updatedAt)
    VALUES ('Zéro', 'zéro', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`);
  await db.close();
  const request = await startServer(t, {
    APP_MODE: 'sas', SAS_DATA_DIR: folder, SAS_JWT_SECRET: '', SAS_ADMIN_TOTP_SECRET: '', SAS_TRUST_PROXY: ''
  });
  t.after(() => rm(folder, { recursive: true, force: true }));
  const admin = await request('/api/sas/login', { method: 'POST', body: { code: '000000' } });
  assert.equal(admin.status, 200);
  const { token } = admin.data;
  const [existing] = (await request('/api/sas/accounts', { token })).data;
  assert.equal(existing.categoryId, null);
  assert.equal(existing.description, '');
  const [legacyCategory] = (await request('/api/sas/categories', { token })).data;
  assert.equal(legacyCategory.name, 'Zéro');
  assert.equal(legacyCategory.divider, true);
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

  const publicGroups = html => html.split(/(?=<div class="sas-catalog-group"(?: data-divider)?>)/).slice(1);
  const home = (await request('/')).data;
  assert.match(home, /<h1>Catalogues<\/h1>/);
  const groups = publicGroups(home);
  assert.equal(groups.length, 2);
  assert.match(groups[0], /href="\/paul"/);
  assert.doesNotMatch(groups[0], /<h2>|Amis/);
  assert.match(groups[1], /<h2>Famille &amp; proches<\/h2>/);
  assert.match(groups[1], /href="\/existant"/);
  assert.match(groups[1], /href="\/lucie"/);
  assert.match(groups[1], / data-divider>/);

  const update = (path, body, session = token) => request('/api/sas' + path, { method: 'PUT', token: session, body });
  assert.equal((await update('/directory', { title: 'Nos cadeaux <2026>' }, owner.data.token)).status, 401);
  assert.equal((await update('/directory', { title: 'Nos cadeaux <2026>' })).status, 200);
  assert.equal((await update(`/categories/${family.data.id}/order`, { direction: -1 })).status, 204);
  assert.equal((await update('/accounts/lucie/order', { direction: -1 })).status, 204);
  assert.equal((await update('/accounts/lucie/description', { description: 'Des idées & des surprises' })).status, 200);
  assert.equal((await update(`/categories/${friends.data.id}`, {
    name: 'Amis', displayName: 'Entre amis', description: 'À partager <ensemble>', divider: false
  })).status, 200);
  const configured = (await request('/')).data;
  assert.match(configured, /<h1>Nos cadeaux &lt;2026&gt;<\/h1>/);
  assert.match(configured, /<title>Nos cadeaux &lt;2026&gt; · AyGift<\/title>/);
  const [first, second] = publicGroups(configured);
  assert.match(first, /href="\/lucie"[\s\S]*href="\/existant"/);
  assert.match(first, /Des idées &amp; des surprises/);
  assert.doesNotMatch(first, />\s*\/lucie\s*</);
  assert.match(second, /<h2>Entre amis<\/h2>/);
  assert.match(second, /À partager &lt;ensemble&gt;/);
  assert.doesNotMatch(second, / data-divider>/);

  assert.equal((await assign('lucie', null)).status, 200);
  assert.equal((await request('/lucie/api/auth/verify', { token: owner.data.token })).status, 200);
  assert.match(publicGroups((await request('/')).data).at(-1), /href="\/lucie"/);
  assert.equal((await request(`/api/sas/categories/${family.data.id}`, {
    method: 'PUT', token, body: { name: 'Famille', displayName: '   ' }
  })).status, 200);
  assert.doesNotMatch(publicGroups((await request('/')).data)[0], /<h2>/);
});

test('only SuperAdmin can confirm account deletion and free its address for a new catalog', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aygift-sas-delete-'));
  const request = await startServer(t, { APP_MODE: 'sas', SAS_DATA_DIR: folder, SAS_JWT_SECRET: '' });
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { data: { token } } = await request('/api/sas/login', { method: 'POST', body: { code: '000000' } });
  const create = (slug, name) => request('/api/sas/accounts', { method: 'POST', token, body: { slug, name, password: initialPassword } });
  const name = 'Catalogue à réimporter';
  assert.equal((await create('original', name)).status, 201);
  assert.equal((await create('voisin', 'Voisin')).status, 201);
  const { data: { token: owner } } = await request('/original/api/auth/login', {
    method: 'POST', body: { method: 'password', password: initialPassword }
  });
  const { data: { id: category } } = await request('/original/api/categories', {
    method: 'POST', token: owner, body: { name: 'Cadeaux' }
  });
  const { data: item } = await request('/original/api/items', {
    method: 'POST', token: owner, body: { name: 'Ancien cadeau', category_id: category, imageData: png }
  });
  assert.equal((await request(item.image)).status, 200);
  const { data: accounts } = await request('/api/sas/accounts', { token });
  const { id } = accounts.find(account => account.slug === 'original');
  const confirmation = { id, name, confirmed: true };
  const remove = (session, body = confirmation) => request('/api/sas/accounts/original', { method: 'DELETE', token: session, body });
  assert.equal((await remove()).status, 401);
  assert.equal((await remove(owner)).status, 401);
  assert.equal((await remove(token, { ...confirmation, confirmed: false })).status, 400);
  assert.equal((await remove(token, { ...confirmation, name: 'Autre nom' })).status, 400);
  assert.equal((await request('/original')).status, 200);
  assert.equal((await remove(token)).status, 204);
  assert.equal((await request('/original')).status, 404);
  assert.equal((await request(item.image)).status, 404);
  await assert.rejects(readFile(path.join(folder, 'catalogs', id, 'catalog.sqlite')), { code: 'ENOENT' });
  assert.doesNotMatch((await request('/')).data, /href="\/original"/);
  assert.equal((await request('/voisin')).status, 200);
  assert.equal((await create('original', name)).status, 201);
  assert.equal((await remove(token)).status, 409);
  assert.deepEqual((await request('/original/api/items')).data, []);
  assert.equal((await request('/original/api/auth/verify', { token: owner })).status, 401);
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
  const replacement = 'Nouveau8';
  assert.equal((await create('too-short', { password: 'Sept123' })).status, 400);
  assert.equal((await create('eight-char', { password: 'Compte08' })).status, 201);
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
  assert.equal((await change('owner', ownerToken, { password: 'Sept123', currentPassword: initialPassword })).status, 400);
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
