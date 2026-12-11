import './load-env.js';
import express from 'express';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import apiRouter from './api.js';
import { openCatalog } from './dao/index.js';
import { openSas } from './dao/sas.js';
import { JWT_SECRET, SAS_JWT_SECRET, SAS_LOCAL_SETUP } from './middleware/auth.js';
import { createSasRoutes } from './routes/sas.js';
import { resolveSuperAdminOtpSecret } from './otpSecretFile.js';
import { demoOwner, seedDemoCatalog, seedSasDemo } from './demo/catalog.js';
import { agentEnabled, attachAgentSocket, initializeAgent } from './routes/agent.js';

const directory = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(directory, 'public');
const viewsDir = path.join(directory, 'views');
const mode = (process.env.APP_MODE || 'standalone').toLowerCase();
const demo = process.env.NODE_ENV === 'development' && (
  (mode === 'standalone' && !process.env.DATABASE_PATH) ||
  (mode === 'sas' && !process.env.SAS_DATA_DIR && SAS_LOCAL_SETUP)
);
const demoDir = path.resolve('./data/demo');
const app = express();
const port = process.env.PORT || 3000;
function assertPrivatePath(target) {
  const relative = path.relative(publicDir, target);
  if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error('AyGift databases must be outside the public directory.');
  }
}
const noStore = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};
const sasNotFound = (_req, res) => {
  res.set('Cache-Control', 'no-store').status(404).sendFile(path.join(viewsDir, 'sas-not-found.html'));
};
const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => value.replace(/[&<>"']/g, character => htmlEntities[character]);

function renderCatalogDirectory(accounts) {
  if (!accounts.length) return '<p class="empty-state">Aucun catalogue pour le moment.</p>';
  const groups = Map.groupBy(accounts, account => account.categoryId);
  const unassigned = groups.get(null);
  groups.delete(null);
  if (unassigned) groups.set(null, unassigned);
  return Array.from(groups.values(), group => {
    const title = group[0].category.displayName;
    const heading = title ? `<h2>${escapeHtml(title)}</h2>` : '';
    const cards = group.map(({ name, slug }) => `
      <li><a class="sas-catalog-card" href="/${encodeURIComponent(slug)}">
        <strong>${escapeHtml(name)}</strong>
        <span>/${escapeHtml(slug)}</span>
      </a></li>`).join('');
    return `<div class="sas-catalog-group">${heading}<ul class="sas-catalog-grid">${cards}</ul></div>`;
  }).join('');
}

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; connect-src 'self' https: http:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
  });
  next();
});
app.get('/vendor/vue.js', (_req, res) => {
  res.sendFile(fileURLToPath(import.meta.resolve('vue/dist/vue.global.prod.js')));
});

async function configureStandalone() {
  if (demo) await mkdir(demoDir, { recursive: true });
  const dbPath = demo ? path.join(demoDir, 'catalog.sqlite') : process.env.DATABASE_PATH || './database.sqlite';
  assertPrivatePath(path.resolve(dbPath));
  assertPrivatePath(path.resolve(path.dirname(dbPath), 'agent-usage.sqlite'));
  const catalog = await openCatalog(dbPath);
  await initializeAgent(path.resolve(path.dirname(dbPath), 'agent-usage.sqlite'));
  catalog.owner = process.env.OWNER || (demo ? demoOwner : 'Owner');
  catalog.images = {
    directory: demo ? path.join(demoDir, 'uploads') : path.join(publicDir, 'images', 'uploads'),
    urlPrefix: '/images/uploads/'
  };
  if (demo) {
    await seedDemoCatalog(catalog);
    app.use(catalog.images.urlPrefix, express.static(catalog.images.directory, { fallthrough: false, index: false }));
  }
  app.use(express.urlencoded({ extended: true }));
  app.use('/api', (req, _res, next) => {
    req.catalog = catalog;
    next();
  }, apiRouter);
  app.use(express.static(publicDir));
}

async function configureSas() {
  const adminSecret = resolveSuperAdminOtpSecret(process.env.SAS_ADMIN_TOTP_SECRET);
  if (!SAS_LOCAL_SETUP && (SAS_JWT_SECRET === JWT_SECRET || Buffer.byteLength(SAS_JWT_SECRET) < 32 || !adminSecret)) {
    throw new Error('SAS requires its own SAS_JWT_SECRET (32 bytes or more) and a Base32 SuperAdmin secret in SAS_ADMIN_TOTP_SECRET or .2fa-secret.json.');
  }
  const dataDir = demo ? path.join(demoDir, 'sas') : path.resolve(process.env.SAS_DATA_DIR || './data/sas');
  assertPrivatePath(dataDir);
  const sas = await openSas(dataDir);
  await initializeAgent(path.join(dataDir, 'agent-usage.sqlite'), id => sas.Account.findByPk(id));
  if (demo) await seedSasDemo(sas);
  const routes = createSasRoutes(sas, adminSecret);
  const homeTemplate = await readFile(path.join(viewsDir, 'sas-home.html'), 'utf8');
  if (process.env.SAS_TRUST_PROXY) app.set('trust proxy', process.env.SAS_TRUST_PROXY);

  app.get('/', noStore, async (_req, res, next) => {
    try {
      const accounts = await sas.Account.findAll({
        attributes: ['name', 'slug', 'categoryId'],
        include: { association: 'category', attributes: ['displayName'] },
        order: [['category', 'nameKey', 'ASC'], ['name', 'ASC'], ['slug', 'ASC']],
        raw: true, nest: true
      });
      res.type('html').send(homeTemplate.replace('<!-- catalogs -->', () => renderCatalogDirectory(accounts)));
    } catch (error) {
      next(error);
    }
  });
  app.get('/admin', noStore, (_req, res) => res.sendFile(path.join(viewsDir, 'sas-admin.html')));
  app.use('/api/sas', noStore, routes.admin, (_req, res) => res.sendStatus(404));
  app.use('/api', (_req, res) => res.sendStatus(404));
  app.get('/style.css', (_req, res) => res.sendFile(path.join(publicDir, 'style.css')));
  app.get('/images/item-placeholder.png', (_req, res) => res.sendFile(path.join(publicDir, 'images', 'item-placeholder.png')));
  for (const asset of ['js', 'composants']) {
    app.use(`/${asset}`, express.static(path.join(publicDir, asset), { index: false, redirect: false }));
  }

  const tenant = express.Router();
  tenant.get('/', noStore, (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));
  tenant.get('/images/uploads/:name', (req, res) => {
    const { name } = req.params;
    if (!/^[\da-f-]{36}\.(?:jpg|png|webp)$/.test(name)) return res.sendStatus(404);
    res.sendFile(name, { root: sas.imagesFor(req.tenant).directory }, error => {
      if (error && !res.headersSent) res.sendStatus(404);
    });
  });
  tenant.use('/api', noStore);
  tenant.use('/api/auth', routes.tenantLogin);
  tenant.use('/api', async (req, _res, next) => {
    try {
      req.catalog = { ...await sas.catalogFor(req.tenant), owner: req.tenant.name };
      next();
    } catch (error) {
      next(error);
    }
  }, apiRouter, (_req, res) => res.sendStatus(404));
  app.use('/:slug', async (req, res, next) => {
    try {
      req.tenant = await routes.lookupAccount(req.params.slug);
      if (!req.tenant) return req.path === '/' ? sasNotFound(req, res) : res.sendStatus(404);
      next();
    } catch (error) {
      next(error);
    }
  }, tenant);
  app.use(sasNotFound);
}

try {
  if (mode === 'standalone') {
    await configureStandalone();
  } else if (mode === 'sas') {
    await configureSas();
  } else {
    throw new Error('APP_MODE must be standalone or sas.');
  }
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Service indisponible.' : 'Requête invalide.' });
  });
  const server = app.listen(port, demo ? '127.0.0.1' : undefined, () => {
    const address = server.address();
    console.log(`AyGift (${mode}) listening on port ${typeof address === 'string' ? address : address.port}`);
    console.log(agentEnabled ? 'Agent IA activé.' : 'Agent IA désactivé (OPEN_AI non renseignée).');
    if (agentEnabled && process.env.NODE_ENV === 'development') {
      console.log('[AyGift Agent] Les échanges OpenAI des demandes locales seront affichés dans ce terminal.');
    }
    if (demo && typeof address !== 'string') {
      console.log(`Démo locale http://127.0.0.1:${address.port}${mode === 'sas' ? '/demo' : '/'}`);
    }
  });
  attachAgentSocket(server);
} catch (error) {
  console.error('Unable to start AyGift:', error.message);
  process.exitCode = 1;
}
