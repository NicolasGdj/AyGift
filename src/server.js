import './load-env.js';
import express from 'express';
import { Server } from 'socket.io';
import { SAS_LOCAL_SETUP } from './middleware/auth.js';
import { attachBookingSocket } from './http/booking-socket.js';
import { configureStandalone } from './http/standalone.js';
import { configureSas } from './http/sas.js';
import { errorResponse, mountAssets, securityHeaders } from './http/resources.js';
import { agentEnabled, attachAgentSocket } from './routes/agent.js';

const mode = (process.env.APP_MODE || 'standalone').toLowerCase();
const demo = process.env.NODE_ENV === 'development' && (
  (mode === 'standalone' && !process.env.DATABASE_PATH) ||
  (mode === 'sas' && !process.env.SAS_DATA_DIR && SAS_LOCAL_SETUP)
);
const app = express();
const port = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('query parser', 'simple');
const trustProxy = process.env.TRUST_PROXY || (mode === 'sas' && process.env.SAS_TRUST_PROXY);
if (trustProxy) app.set('trust proxy', trustProxy);
app.use(securityHeaders);

try {
  await mountAssets(app);
  let lookupTenant;
  if (mode === 'standalone') {
    await configureStandalone(app, { demo });
  } else if (mode === 'sas') {
    lookupTenant = await configureSas(app, { demo });
  } else {
    throw new Error('APP_MODE must be standalone or sas.');
  }
  app.use(errorResponse);
  const local = demo || (mode === 'sas' && SAS_LOCAL_SETUP);
  const server = app.listen(port, local ? '127.0.0.1' : undefined, () => {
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
  const io = new Server(server, {
    maxHttpBufferSize: 4096,
    allowRequest: (req, done) => {
      const site = req.headers['sec-fetch-site'];
      done(null, !site || site === 'same-origin');
    }
  });
  attachBookingSocket(io, lookupTenant);
  attachAgentSocket(io, server);
} catch (error) {
  console.error('Unable to start AyGift:', error.message);
  process.exitCode = 1;
}
