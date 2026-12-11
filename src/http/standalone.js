import path from 'node:path';
import apiRouter from '../api.js';
import { openCatalog } from '../dao/index.js';
import { openStandaloneAdmin } from '../dao/standaloneAdmin.js';
import { demoOwner, seedDemoCatalog } from '../demo/catalog.js';
import { initializeAgent } from '../routes/agent.js';
import { assertPrivatePath, demoDir, noStore, publicDir, sendView, serveUploads } from './resources.js';

export async function configureStandalone(app, { demo }) {
  const dbPath = demo ? path.join(demoDir, 'catalog.sqlite') : process.env.DATABASE_PATH || './database.sqlite';
  await assertPrivatePath(path.resolve(dbPath));
  await assertPrivatePath(path.resolve(path.dirname(dbPath), 'agent-usage.sqlite'));
  const catalog = await openCatalog(dbPath);
  catalog.StandaloneAdmin = await openStandaloneAdmin(catalog.sequelize);
  await initializeAgent(path.resolve(path.dirname(dbPath), 'agent-usage.sqlite'));
  catalog.owner = process.env.OWNER || (demo ? demoOwner : 'Owner');
  catalog.images = {
    directory: demo ? path.join(demoDir, 'uploads') : path.join(publicDir, 'images', 'uploads'),
    urlPrefix: '/images/uploads/'
  };
  if (demo) await seedDemoCatalog(catalog);
  app.get(['/', '/index.html'], sendView('catalog.html'));
  app.get('/images/uploads/:name', serveUploads(() => catalog.images));
  app.use('/api', noStore, (req, _res, next) => {
    req.catalog = catalog;
    next();
  }, apiRouter);
  app.use('/api', (_req, res) => res.sendStatus(404));
}

