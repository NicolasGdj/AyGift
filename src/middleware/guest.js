import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, SAS_JWT_SECRET, sasAdminAudience, verifyToken } from './auth.js';
import { browserCredential } from './sessionCookies.js';

const sessionKey = createHmac('sha256', JWT_SECRET).update('aygift:guest-session').digest();
const audience = 'aygift-guest';

export function normalizeGuestName(value) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ') : '';
}

export function isAnonymousBooking(user) {
  return /^guest:[a-f0-9]{64}$/.test(user);
}

function guestSessionKey(tenant) {
  if (!tenant) return sessionKey;
  return createHmac('sha256', SAS_JWT_SECRET).update(`aygift:guest-session:${tenant.id}`).digest();
}

export function createGuestToken(name, tenant) {
  return jwt.sign({ name }, guestSessionKey(tenant), { audience, expiresIn: '7d' });
}

export function verifyGuestToken(token, tenant) {
  if (typeof token !== 'string' || !token || token.length > 3000) return null;
  try {
    const { name, exp } = jwt.verify(token, guestSessionKey(tenant), { audience, algorithms: ['HS256'] });
    return name ? { name, key: normalizeGuestName(name).toLowerCase(), expires: exp * 1000 } : null;
  } catch {
    return null;
  }
}

export function hasBookingAdminSession(cookie, tenant) {
  return ['owner', 'delegated', 'superadmin'].some(kind => {
    const token = browserCredential(cookie, kind, kind === 'superadmin' ? null : tenant);
    if (!token) return false;
    try {
      if (kind === 'superadmin') {
        jwt.verify(token, SAS_JWT_SECRET, { algorithms: ['HS256'], audience: sasAdminAudience, subject: 'superadmin' });
      } else {
        verifyToken(token, tenant);
      }
      return true;
    } catch {
      return false;
    }
  });
}

export function readGuest(req) {
  const token = req.get('X-AyGift-Guest');
  if (!token || req.get('Authorization') || req.get('X-AyGift-Browser') || hasBookingAdminSession(req.get('Cookie'), req.tenant)) return null;
  return verifyGuestToken(token, req.tenant);
}

export function ownsBooking(guest, user) {
  return Boolean(guest && !isAnonymousBooking(user) && normalizeGuestName(user).toLowerCase() === guest.key);
}
