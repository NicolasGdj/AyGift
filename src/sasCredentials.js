import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Op } from 'sequelize';
import speakeasy from 'speakeasy';

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return `${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password, hash) {
  if (!hash) return false;
  const [salt, expected] = hash.split(':');
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return timingSafeEqual(key, Buffer.from(expected, 'hex'));
}

export function newOtp(label) {
  const secret = speakeasy.generateSecret({ length: 32 }).base32;
  const uri = speakeasy.otpauthURL({ secret, encoding: 'base32', label, issuer: 'AyGift' });
  return { secret, uri };
}

// Claim the matched time step in SQLite so concurrent requests and restarts cannot reuse it.
export async function consumeOtp(model, where, secret, code) {
  if (!secret || !/^[0-9]{6}$/.test(code)) return false;
  const time = Math.floor(Date.now() / 1000);
  const match = speakeasy.totp.verifyDelta({ secret, encoding: 'base32', token: code, window: 1, time });
  if (!match) return false;
  const step = Math.floor(time / 30) + match.delta;
  const [updated] = await model.update({ lastOtpStep: step }, {
    where: { ...where, lastOtpStep: { [Op.lt]: step } }
  });
  return updated === 1;
}

export function createLoginLimiter() {
  const windowMs = 5 * 60 * 1000;
  const attempts = new Map();
  const cleanup = setInterval(() => {
    for (const [key, entry] of attempts) {
      if (entry.expires <= Date.now()) attempts.delete(key);
    }
  }, windowMs);
  cleanup.unref();

  function takeAttempt(limits) {
    const now = Date.now();
    const entries = limits.map(([key, max]) => {
      const current = attempts.get(key);
      return { key, max, entry: current?.expires > now ? current : { count: 0, expires: now + windowMs } };
    });
    const blocked = entries.find(({ entry, max }) => entry.count >= max);
    if (blocked) return Math.ceil((blocked.entry.expires - now) / 1000);
    for (const { key, entry } of entries) {
      entry.count++;
      attempts.set(key, entry);
    }
    return 0;
  }

  return {
    limitLogin(req, res, next) {
      const target = req.tenant ? `tenant:${req.tenant.id}` : 'superadmin';
      const retryAfter = takeAttempt([[`ip:${req.ip}`, 10], [target, 30]]);
      if (retryAfter) {
        return res.set('Retry-After', String(retryAfter)).status(429)
          .json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      }
      next();
    },
    limitAdminOtp: () => takeAttempt([['superadmin:otp', 30]])
  };
}
