import express from 'express';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import apiRouter from '../api.js';
import { accountCategoryOrder, defaultDirectoryTitle, directoryAccountOrder, openSas } from '../dao/sas.js';
import { JWT_SECRET, SAS_JWT_SECRET, SAS_LOCAL_SETUP } from '../middleware/auth.js';
import { createSasRoutes } from '../routes/sas.js';
import { resolveSuperAdminOtpSecret } from '../otpSecretFile.js';
import { seedSasDemo } from '../demo/catalog.js';
import { initializeAgent } from '../routes/agent.js';
import { renderCatalogDirectory } from '../views/catalog-directory.js';
import { assertPrivatePath, demoDir, noStore, sendView, serveUploads, viewsDir } from './resources.js';

const sasNotFound = sendView('sas-not-found.html', 404);

export async function configureSas(app, { demo }) {
  const adminSecret = resolveSuperAdminOtpSecret(process.env.SAS_ADMIN_TOTP_SECRET);
  if (!SAS_LOCAL_SETUP && (SAS_JWT_SECRET === JWT_SECRET || Buffer.byteLength(SAS_JWT_SECRET) < 32 || !adminSecret)) {
    throw new Error('SAS requires its own SAS_JWT_SECRET (32 bytes or more) and a Base32 SuperAdmin secret in SAS_ADMIN_TOTP_SECRET or .2fa-secret.json.');
  }
  const dataDir = demo ? path.join(demoDir, 'sas') : path.resolve(process.env.SAS_DATA_DIR || './data/sas');
  await assertPrivatePath(dataDir);
  const sas = await openSas(dataDir);
  await initializeAgent(path.join(dataDir, 'agent-usage.sqlite'), id => sas.Account.findByPk(id));
  if (demo) await seedSasDemo(sas);
  const routes = createSasRoutes(sas, adminSecret);
  const homeTemplate = await readFile(path.join(viewsDir, 'sas-home.html'), 'utf8');

  app.get('/', noStore, async (_req, res, next) => {
    try {
      const [settings, accounts] = await Promise.all([
        sas.DirectorySettings.findByPk(1),
        sas.Account.findAll({
          attributes: ['name', 'slug', 'categoryId', 'description'],
          include: { association: 'category', attributes: ['displayName', 'description', 'divider'] },
          order: [...accountCategoryOrder.map(order => ['category', ...order]), ...directoryAccountOrder],
          raw: true, nest: true
        })
      ]);
      res.type('html').send(renderCatalogDirectory(homeTemplate, settings?.title ?? defaultDirectoryTitle, accounts));
    } catch (error) {
      next(error);
    }
  });
  app.get('/admin', sendView('sas-admin.html'));
  app.use('/api/sas', noStore, routes.admin, (_req, res) => res.sendStatus(404));
  app.use('/api', (_req, res) => res.sendStatus(404));
  const tenant = express.Router();
  tenant.get('/', sendView('catalog.html'));
  tenant.get('/images/uploads/:name', serveUploads(req => sas.imagesFor(req.tenant), { tenant: true }));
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
      if (!req.tenant || !sas.trackCatalogRequest(req.tenant.id, res)) {
        return req.path === '/' ? sasNotFound(req, res) : res.sendStatus(404);
      }
      next();
    } catch (error) {
      next(error);
    }
  }, tenant);
  app.use(sasNotFound);
  return routes.lookupAccount;
}
