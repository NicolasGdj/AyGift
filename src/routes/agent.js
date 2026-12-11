import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { Server } from 'socket.io';
import { authenticateToken, verifyToken } from '../middleware/auth.js';
import { isDirectLocalRequest } from '../middleware/localRequest.js';
import { applyActions, prepareDraft } from '../agent/draft.js';
import { stageDraftImage, usedDraftImages } from '../agent/draft-images.js';
import { runAgent } from '../agent/openai.js';
import { limits, openAgentBudget } from '../agent/limits.js';
import { agentRedactor } from '../agent/privacy.js';
import { agentErrorMessage } from '../agent/errors.js';
import { browserCredential } from '../middleware/sessionCookies.js';

const key = process.env.OPEN_AI?.trim();
const model = process.env.OPEN_AI_MODEL?.trim() || 'gpt-6-luna';
export const agentEnabled = Boolean(key);
const sessions = new Map();
const running = new Set();
const idleLifetime = 30 * 60_000;
const maxActivityEntries = 16;
let io;
let budget;
let findTenant;
const fingerprint = credential => createHash('sha256').update(credential).digest('hex');

export async function initializeAgent(storage, tenantLookup) {
  if (!agentEnabled) return;
  budget = await openAgentBudget(storage);
  findTenant = tenantLookup;
}

async function remainsAuthorized(session, token) {
  try {
    const tenant = session.tenantId ? await findTenant(session.tenantId) : null;
    if (session.tenantId && !tenant) return false;
    verifyToken(token, tenant);
    return sessions.has(session.id);
  } catch {
    return false;
  }
}

function expire(id) {
  sessions.get(id)?.controller?.abort();
  sessions.delete(id);
  io?.in(id).disconnectSockets(true);
}

export function expireCatalogAgentSessions(tenantId) {
  for (const [id, session] of sessions) {
    if (session.tenantId === tenantId) expire(id);
  }
}

export function expireAgentSession(token) {
  if (!token) return;
  const hash = fingerprint(token);
  for (const [id, session] of sessions) {
    if (session.tokenHash === hash) expire(id);
  }
}

function sweep() {
  for (const [id, session] of sessions) {
    if (Date.now() >= Math.min(session.expires, session.activity + idleLifetime)) expire(id);
  }
}

export function attachAgentSocket(server) {
  if (!agentEnabled) return;
  io = new Server(server, {
    maxHttpBufferSize: 4096,
    allowRequest: (req, done) => {
      const site = req.headers['sec-fetch-site'];
      done(null, !site || site === 'same-origin');
    }
  });
  io.use(async (socket, next) => {
    sweep();
    const id = socket.handshake.auth?.session;
    const session = typeof id === 'string' && sessions.get(id);
    const kind = socket.handshake.auth?.kind;
    const tenant = session?.tenantId ? { id: session.tenantId } : null;
    const token = kind === 'owner' || kind === 'delegated'
      ? browserCredential(socket.request.headers.cookie, kind, tenant)
      : socket.handshake.auth?.token;
    if (!session || typeof token !== 'string' || token.length > 3000 ||
        session.tokenHash !== fingerprint(token) || !await remainsAuthorized(session, token)) {
      return next(new Error('Session Agent indisponible.'));
    }
    socket.data.session = id;
    next();
  });
  io.on('connection', socket => {
    const id = socket.data.session;
    const session = sessions.get(id);
    if (!session) return socket.disconnect(true);
    socket.join(id);
    socket.emit('agent:state', view(session));
  });
  const timer = setInterval(sweep, 60_000);
  timer.unref();
  server.once('close', () => {
    clearInterval(timer);
    budget?.close().catch(() => console.error('[AyGift Agent] Unable to close quota database.'));
  });
}

function view(session) {
  const { sequence, revision, actions, previews, phase, message, reply, status, error, catalog, steps } = session;
  return JSON.parse(JSON.stringify({ sequence, revision, actions, previews, phase, message, reply, status, error, catalog, steps },
    (_key, value) => session.redact(value)));
}

function update(session, state) {
  Object.assign(session, state);
  session.sequence++;
  io?.to(session.id).emit('agent:state', view(session));
}

function finishRequest(session, status) {
  update(session, { message: '', reply: null, error: '', actions: [], previews: [], images: new Map(),
    phase: 'idle', revision: session.revision + 1, status, steps: [] });
}

function principal(req) {
  const tokenHash = fingerprint(req.sessionToken);
  return `${req.tenant?.id || 'standalone'}:${tokenHash}`;
}

const router = express.Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!agentEnabled) return res.sendStatus(404);
  next();
}, authenticateToken);

router.post('/session', (req, res) => {
  sweep();
  const owner = principal(req);
  const existing = [...sessions.values()].find(session => session.owner === owner);
  if (existing) {
    existing.activity = Date.now();
    return res.json({ id: existing.id, state: view(existing) });
  }
  if (sessions.size >= 100) return res.status(503).json({ error: 'L’Agent est occupé. Réessayez dans un instant.' });
  const id = randomBytes(32).toString('hex');
  const session = {
    id, owner, expires: req.user.exp * 1000, activity: Date.now(),
    tenantId: req.tenant?.id,
    catalog: { name: req.catalog.owner, path: req.tenant ? '/' + req.tenant.slug : '/' },
    redact: agentRedactor(req.tenant?.otpSecret),
    tokenHash: fingerprint(req.sessionToken),
    sequence: 0, revision: 0, actions: [], previews: [], images: new Map(), phase: 'idle',
    message: '', reply: null, status: '', error: '', steps: []
  };
  sessions.set(id, session);
  res.status(201).json({ id, state: view(session) });
});

router.use('/:id', (req, res, next) => {
  sweep();
  const session = sessions.get(req.params.id);
  if (!session || session.owner !== principal(req)) return res.sendStatus(404);
  session.activity = Date.now();
  req.agent = session;
  next();
});

router.get('/:id', (req, res) => res.json(view(req.agent)));

router.get('/:id/images/:ref', (req, res) => {
  const image = req.agent.images.get(req.params.ref);
  if (!image) return res.sendStatus(404);
  res.set('X-Content-Type-Options', 'nosniff').type(image.extension).send(image.bytes);
});

router.post('/:id/turn', express.json({ limit: '24kb' }), async (req, res) => {
  const session = req.agent;
  const scope = session.tenantId || 'standalone';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 4000) return res.status(400).json({ error: 'Saisissez un message de 4 000 caractères maximum.' });
  if (session.redact(message) !== message) {
    return res.status(400).json({ error: 'Retirez les clés, jetons ou autres identifiants de votre demande.' });
  }
  if (session.phase !== 'idle' || running.has(scope) || running.size >= limits.concurrent) {
    return res.status(409).json({ error: 'Un traitement est déjà en cours. Réessayez dans un instant.' });
  }
  if (session.message) return res.status(409).json({ error: 'Terminez la demande en cours avant d’en envoyer une autre.' });
  if (session.lastTurn && Date.now() - session.lastTurn < 2000) return res.status(429).json({ error: 'Patientez quelques secondes.' });
  running.add(scope);
  let allowed;
  try {
    allowed = await budget.reserve(scope);
  } catch {
    running.delete(scope);
    return res.status(503).json({ error: 'Le quota de l’Agent est temporairement indisponible.' });
  }
  if (!allowed) {
    running.delete(scope);
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    return res.set('Retry-After', String(Math.ceil((tomorrow - Date.now()) / 1000)))
      .status(429).json({ error: 'Quota quotidien de l’Agent atteint. Réessayez après minuit UTC.' });
  }
  const token = req.sessionToken;
  if (!await remainsAuthorized(session, token)) {
    running.delete(scope);
    expire(session.id);
    return res.sendStatus(403);
  }
  session.lastTurn = Date.now();
  const controller = new AbortController();
  session.controller = controller;
  const timeout = setTimeout(() => controller.abort(), limits.timeoutMs);
  update(session, { phase: 'thinking', message, reply: null, error: '', status: 'Analyse de votre demande…', steps: [] });
  res.status(202).json(view(session));
  const progress = status => {
    if (!controller.signal.aborted && status !== session.status) {
      update(session, { status, steps: [...session.steps.slice(1 - maxActivityEntries), status] });
    }
  };
  runAgent({ key, model, message, catalog: req.catalog, signal: controller.signal, progress,
    redact: session.redact, allowTrace: isDirectLocalRequest(req) })
    .then(async ({ actions, previews, ...reply }) => {
      controller.signal.throwIfAborted();
      if (!await remainsAuthorized(session, token)) return expire(session.id);
      controller.signal.throwIfAborted();
      update(session, { actions, previews, reply, phase: 'idle', status: '', revision: session.revision + 1 });
    })
    .catch(error => {
      if (sessions.has(session.id)) {
        update(session, { phase: 'idle', status: '', revision: session.revision + 1,
          error: agentErrorMessage(error, controller.signal.aborted) });
      }
    }).finally(() => {
      clearTimeout(timeout);
      session.controller = null;
      running.delete(scope);
    });
});

function revisionMatches(req, res, next) {
  if (!req.agent.message || req.agent.phase !== 'idle' || req.body?.revision !== req.agent.revision) {
    return res.status(409).json({ error: 'Le brouillon a changé. Vérifiez la dernière version.' });
  }
  next();
}

router.patch('/:id/draft', express.json({ limit: '4mb' }), revisionMatches, async (req, res, next) => {
  const session = req.agent;
  if (!session.actions.length) return res.status(409).json({ error: 'Aucun brouillon à modifier.' });
  session.phase = 'busy';
  try {
    const { actions, imageData, imageIndex } = req.body;
    if (JSON.stringify(actions) !== JSON.stringify(actions, (_key, value) => session.redact(value))) {
      session.phase = 'idle';
      return res.status(400).json({ error: 'Retirez les identifiants du brouillon.' });
    }
    const pending = imageData === undefined ? { actions, images: session.images }
      : stageDraftImage(actions, session.images, imageIndex, imageData);
    const draft = await prepareDraft(req.catalog, pending.actions, pending.images);
    update(session, { ...draft, images: usedDraftImages(draft.actions, pending.images),
      revision: session.revision + 1, phase: 'idle', error: '', status: 'Brouillon mis à jour.' });
    res.json(view(session));
  } catch (error) {
    session.phase = 'idle';
    if (error.status === 400) return res.status(400).json({ error: error.message });
    next(error);
  }
});

router.post('/:id/reject', express.json(), revisionMatches, (req, res) => {
  const session = req.agent;
  finishRequest(session, session.actions.length ? 'Brouillon refusé.' : '');
  res.json(view(session));
});

router.post('/:id/approve', express.json(), revisionMatches, async (req, res, next) => {
  const session = req.agent;
  if (!session.actions.length) return res.sendStatus(400);
  session.phase = 'busy';
  try {
    await applyActions(req.catalog, session.actions, session.previews, session.images);
    finishRequest(session, 'Modifications appliquées.');
    res.json(view(session));
  } catch (error) {
    session.phase = 'idle';
    if (error.status === 400 || error.status === 409) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

export default router;
