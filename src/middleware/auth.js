import { randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { sessionCredential } from './sessionCookies.js';

const configuredSecret = process.env.JWT_SECRET;
export const JWT_SECRET = configuredSecret && configuredSecret !== 'aygift-secret-key-change-in-production'
  && Buffer.byteLength(configuredSecret) >= 32 ? configuredSecret : randomBytes(32);
export const SAS_LOCAL_SETUP = !process.env.SAS_JWT_SECRET;
export const SAS_JWT_SECRET = process.env.SAS_JWT_SECRET || randomBytes(32);
export const sasAdminAudience = 'aygift-sas-superadmin';
export const ownerSessionLifetime = 7 * 24 * 60 * 60;

export function signTenantToken(tenant, { expiresIn, owner = false }) {
  return jwt.sign({ role: 'admin', version: tenant.credentialsVersion, owner }, SAS_JWT_SECRET,
    { algorithm: 'HS256', audience: 'aygift-sas-catalog', subject: tenant.id, expiresIn, jwtid: randomUUID() });
}

export function verifyToken(token, tenant) {
  if (tenant) {
    const user = jwt.verify(token, SAS_JWT_SECRET, {
      algorithms: ['HS256'], audience: 'aygift-sas-catalog', subject: tenant.id
    });
    if (user.role !== 'admin' || user.version !== tenant.credentialsVersion) throw new Error('Invalid catalog session');
    return user;
  }
  const user = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  if (user.role !== 'admin' || user.aud) throw new Error('Invalid standalone session');
  if (user.developmentOnly && process.env.NODE_ENV !== 'development') {
    throw new Error('Development session');
  }
  return user;
}

export function authenticateToken(req, res, next) {
  const token = sessionCredential(req);

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    req.user = verifyToken(token, req.tenant);
    req.sessionToken = token;
  } catch {
    return res.status(403).json({ error: 'Invalid or expired token' });
  }
  next();
}
