import express from 'express';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { UniqueConstraintError } from 'sequelize';
import { SAS_JWT_SECRET, SAS_LOCAL_SETUP, signTenantToken } from '../middleware/auth.js';
import { consumeOtp, createLoginLimiter, hashPassword, newOtp, verifyPassword } from '../sasCredentials.js';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reservedSlugs = new Set(['admin', 'api', 'composants', 'images', 'js', 'vendor']);
const adminAudience = 'aygift-sas-superadmin';
const validSlug = slug => typeof slug === 'string' && slug.length <= 48 && slugPattern.test(slug) && !reservedSlugs.has(slug);
const accountSummary = ({ slug, name, passwordHash, otpSecret }) => ({
  slug, name, hasPassword: Boolean(passwordHash), hasOtp: Boolean(otpSecret)
});

function isLocalSetupRequest(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.get('Host') || '') &&
    !req.get('Forwarded') && !req.get('X-Forwarded-For') && !req.get('X-Forwarded-Host');
}

function requireSuperAdmin(req, res, next) {
  const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  try {
    req.superAdmin = jwt.verify(token, SAS_JWT_SECRET, { algorithms: ['HS256'], audience: adminAudience, subject: 'superadmin' });
  } catch {
    return res.status(401).json({ error: 'Session SuperAdmin requise.' });
  }
  next();
}

function validCredentials({ password, enableOtp }) {
  return (enableOtp === undefined || typeof enableOtp === 'boolean') &&
    (password === undefined || (typeof password === 'string' && password.length >= 12 && password.length <= 256)) &&
    (password !== undefined || enableOtp === true);
}

async function prepareCredentials({ password, enableOtp }, slug) {
  const otp = enableOtp ? newOtp(`AyGift:${slug}`) : null;
  const credentials = {};
  if (password !== undefined) credentials.passwordHash = await hashPassword(password);
  if (otp) Object.assign(credentials, { otpSecret: otp.secret, lastOtpStep: -1 });
  const qrCode = otp ? await QRCode.toDataURL(otp.uri, { width: 256 }) : undefined;
  return { credentials, qrCode };
}

export function createSasRoutes({ Account, SuperAdmin }, adminSecret) {
  const admin = express.Router();
  const tenantLogin = express.Router();
  const { limitLogin, limitAdminOtp } = createLoginLimiter();
  const parseLogin = express.json({ limit: '4kb' });
  const verifyAdminOtp = async (req, code) => {
    if (!/^[0-9]{6}$/.test(code)) return { verified: false };
    const retryAfter = limitAdminOtp();
    if (retryAfter) return { verified: false, retryAfter };
    if (SAS_LOCAL_SETUP && code === '000000' && isLocalSetupRequest(req)) return { verified: true };
    return { verified: await consumeOtp(SuperAdmin, { id: 1 }, adminSecret, code) };
  };

  admin.post('/login', limitLogin, parseLogin, async (req, res, next) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\s/g, '') : '';
      const { verified, retryAfter } = await verifyAdminOtp(req, code);
      if (retryAfter) return res.set('Retry-After', String(retryAfter)).status(429)
        .json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      if (!verified) return res.status(401).json({ error: 'Code invalide, expiré ou déjà utilisé.' });
      const token = jwt.sign({}, SAS_JWT_SECRET, {
        algorithm: 'HS256', audience: adminAudience, subject: 'superadmin', expiresIn: '1h'
      });
      res.json({ token });
    } catch (error) {
      next(error);
    }
  });

  admin.use(requireSuperAdmin);

  admin.get('/accounts', async (_req, res, next) => {
    try {
      const accounts = await Account.findAll({ order: [['slug', 'ASC']] });
      res.json(accounts.map(accountSummary));
    } catch (error) {
      next(error);
    }
  });

  admin.post('/accounts', parseLogin, async (req, res, next) => {
    const body = req.body || {};
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!validSlug(slug) || !name || name.length > 80 || !validCredentials(body)) {
      return res.status(400).json({ error: 'Vérifiez le nom, l’adresse et les identifiants du compte.' });
    }
    try {
      const { credentials, qrCode } = await prepareCredentials(body, slug);
      const account = await Account.create({ slug, name, ...credentials });
      res.status(201).json({ account: accountSummary(account), qrCode });
    } catch (error) {
      if (error instanceof UniqueConstraintError) return res.status(409).json({ error: 'Cette adresse est déjà utilisée.' });
      next(error);
    }
  });

  function lookupAccount(slug) {
    return validSlug(slug) ? Account.findOne({ where: { slug } }) : null;
  }

  async function findAccount(req, res, next) {
    try {
      const account = await lookupAccount(req.params.slug);
      if (!account) return res.sendStatus(404);
      req.account = account;
      next();
    } catch (error) {
      next(error);
    }
  }

  admin.put('/accounts/:slug/credentials', findAccount, parseLogin, async (req, res, next) => {
    const body = req.body || {};
    if (!validCredentials(body)) return res.status(400).json({ error: 'Choisissez un nouveau mot de passe ou générez un code OTP.' });
    const { id, slug, credentialsVersion } = req.account;
    try {
      const { credentials, qrCode } = await prepareCredentials(body, slug);
      const [updated] = await Account.update({ ...credentials, credentialsVersion: credentialsVersion + 1 }, {
        where: { id, credentialsVersion }
      });
      if (!updated) return res.status(409).json({ error: 'Les identifiants ont changé. Réessayez.' });
      await req.account.reload();
      res.json({ account: accountSummary(req.account), qrCode });
    } catch (error) {
      next(error);
    }
  });

  admin.post('/accounts/:slug/session', findAccount, (req, res) => {
    const expiresIn = req.superAdmin.exp - Math.floor(Date.now() / 1000);
    if (expiresIn < 1) return res.sendStatus(401);
    res.json({ token: signTenantToken(req.account, expiresIn) });
  });

  tenantLogin.post('/login', limitLogin, parseLogin, async (req, res, next) => {
    try {
      const { method, password } = req.body || {};
      if (typeof password !== 'string' || password.length > 256) return res.sendStatus(401);
      const tenant = req.tenant;
      let verified = false;
      if (method === 'password') {
        verified = await verifyPassword(password, tenant.passwordHash);
      } else if (method === 'otp') {
        const code = password.replace(/\s/g, '');
        const where = { id: tenant.id, credentialsVersion: tenant.credentialsVersion };
        verified = await consumeOtp(Account, where, tenant.otpSecret, code) || (await verifyAdminOtp(req, code)).verified;
      }
      if (!verified) return res.status(401).json({ error: 'Identifiants invalides.' });
      res.json({ success: true, token: signTenantToken(tenant) });
    } catch (error) {
      next(error);
    }
  });

  return { admin, tenantLogin, lookupAccount };
}
