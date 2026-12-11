import { isDirectLocalRequest } from './localRequest.js';

const browserHeader = 'X-AyGift-Browser';
const cookiePrefix = 'aygift-';
const cookieName = (kind, tenant) => cookiePrefix + kind + (tenant ? '-' + tenant.id : '');

export function browserSession(req) {
  const kind = req.get(browserHeader);
  if (!['owner', 'delegated', 'superadmin'].includes(kind)) return null;
  const site = req.get('Sec-Fetch-Site');
  return !site || site === 'same-origin' ? kind : null;
}

export function browserCredential(header, kind, tenant) {
  const prefix = cookieName(kind, tenant) + '=';
  return header?.split(/;\s*/).find(value => value.startsWith(prefix))?.slice(prefix.length);
}

export function sessionCredential(req, context = 'catalog') {
  const authorization = req.get('Authorization');
  if (authorization) return authorization.match(/^Bearer (\S+)$/i)?.[1];
  const kind = browserSession(req);
  // Cookie names separate roles in the browser. The JWT still determines every permission.
  if (context === 'superadmin' ? kind !== 'superadmin' : !kind || kind === 'superadmin') return undefined;
  return browserCredential(req.get('Cookie'), kind, req.tenant);
}

function options(req) {
  return { httpOnly: true, secure: req.secure || !isDirectLocalRequest(req), sameSite: 'strict', path: '/' };
}

export function sendSession(req, res, token, kind, lifespan, body = {}, tenant = req.tenant) {
  if (!browserSession(req)) return res.json({ ...body, token });
  res.cookie(cookieName(kind, tenant), token, { ...options(req), maxAge: lifespan * 1000 });
  return res.json(body);
}

export function clearSession(req, res, kind) {
  res.clearCookie(cookieName(kind, req.tenant), options(req));
}

export function clearDelegatedSessions(req, res) {
  const tokens = [];
  for (const header of (req.get('Cookie') || '').split(/;\s*/)) {
    const [name, token] = header.split('=');
    if (/^aygift-delegated-[\da-f-]{36}$/.test(name)) {
      res.clearCookie(name, options(req));
      tokens.push(token);
    }
  }
  return tokens;
}
