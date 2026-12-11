import express from 'express';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { Op, UniqueConstraintError } from 'sequelize';
import { authenticateToken, ownerSessionLifetime, sasAdminAudience, SAS_JWT_SECRET, SAS_LOCAL_SETUP, signTenantToken } from '../middleware/auth.js';
import { consumeOtp, createLoginLimiter, hashPassword, matchOtpStep, newOtp, tenantCredentialStatus, verifyPassword } from '../sasCredentials.js';
import { isDirectLocalRequest } from '../middleware/localRequest.js';
import { expireAgentSession, expireCatalogAgentSessions } from './agent.js';
import { browserSession, clearDelegatedSessions, clearSession, sendSession, sessionCredential } from '../middleware/sessionCookies.js';
import { archiveLimit, importStandalone, StandaloneImportError } from '../catalog/standalone-import.js';
import { accountCategoryOrder, defaultDirectoryTitle, directoryAccountOrder } from '../dao/sas.js';
import { disconnectBookingCatalog } from '../http/booking-socket.js';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reservedSlugs = new Set(['admin', 'api', 'composants', 'images', 'js', 'vendor']);
const validSlug = slug => typeof slug === 'string' && slug.length <= 48 && slugPattern.test(slug) && !reservedSlugs.has(slug);
const accountSummary = account => ({
  slug: account.slug, name: account.name, categoryId: account.categoryId, ...tenantCredentialStatus(account)
});
const categorySummary = ({ id, name, displayName, description, divider }) => ({ id, name, displayName, description, divider });
const normalizeLabel = value => typeof value === 'string' ? value.trim().normalize('NFC') : null;
const validDescription = value => value !== null && value.length <= 500;
const minimumPasswordLength = 8;
const validPassword = password => typeof password === 'string' && password.length >= minimumPasswordLength && password.length <= 256;
const normalizeOtp = code => typeof code === 'string' ? code.replace(/\s/g, '') : '';

function requireSuperAdmin(req, res, next) {
  const token = sessionCredential(req, 'superadmin');
  try {
    req.superAdmin = jwt.verify(token, SAS_JWT_SECRET, { algorithms: ['HS256'], audience: sasAdminAudience, subject: 'superadmin' });
  } catch {
    return res.status(401).json({ error: 'Session SuperAdmin requise.' });
  }
  next();
}

function validCredentials({ password, enableOtp }) {
  return (enableOtp === undefined || typeof enableOtp === 'boolean') &&
    (password === undefined || validPassword(password)) &&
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

export function createSasRoutes({ Account, AccountCategory, SuperAdmin, DirectorySettings, tenantDirectory, moveCategory, moveAccount,
  deleteAccount, purgeDeletedCatalog }, adminSecret) {
  const admin = express.Router();
  const tenantLogin = express.Router();
  const { limitLogin, limitCredentialUpdates, limitAdminOtp } = createLoginLimiter();
  const parseLogin = express.json({ limit: '4kb' });
  const verifyAdminOtp = async (req, code) => {
    if (!/^[0-9]{6}$/.test(code)) return { verified: false };
    const retryAfter = limitAdminOtp();
    if (retryAfter) return { verified: false, retryAfter };
    if (SAS_LOCAL_SETUP && code === '000000' && isDirectLocalRequest(req)) return { verified: true };
    return { verified: await consumeOtp(SuperAdmin, { id: 1 }, adminSecret, code) };
  };

  admin.post('/login', limitLogin, parseLogin, async (req, res, next) => {
    try {
      const code = normalizeOtp(req.body?.code);
      const { verified, retryAfter } = await verifyAdminOtp(req, code);
      if (retryAfter) return res.set('Retry-After', String(retryAfter)).status(429)
        .json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      if (!verified) return res.status(401).json({ error: 'Code invalide, expiré ou déjà utilisé.' });
      const token = jwt.sign({}, SAS_JWT_SECRET, {
        algorithm: 'HS256', audience: sasAdminAudience, subject: 'superadmin', expiresIn: '1h'
      });
      sendSession(req, res, token, 'superadmin', 3600);
    } catch (error) {
      next(error);
    }
  });

  admin.post('/logout', (req, res) => {
    if (browserSession(req) === 'superadmin') {
      clearSession(req, res, 'superadmin');
      clearDelegatedSessions(req, res).forEach(expireAgentSession);
    }
    res.sendStatus(204);
  });

  admin.use(requireSuperAdmin);

  admin.get('/session', (_req, res) => res.sendStatus(204));

  admin.get('/directory', async (_req, res, next) => {
    try {
      const settings = await DirectorySettings.findByPk(1);
      res.json({ title: settings?.title ?? defaultDirectoryTitle });
    } catch (error) {
      next(error);
    }
  });

  admin.put('/directory', parseLogin, async (req, res, next) => {
    const title = normalizeLabel(req.body?.title);
    if (!title || title.length > 80) return res.status(400).json({ error: 'Le titre doit contenir entre 1 et 80 caractères.' });
    try {
      await DirectorySettings.upsert({ id: 1, title });
      res.json({ title });
    } catch (error) {
      next(error);
    }
  });

  admin.get('/categories', async (_req, res, next) => {
    try {
      const categories = await AccountCategory.findAll({ order: accountCategoryOrder });
      res.json(categories.map(categorySummary));
    } catch (error) {
      next(error);
    }
  });

  async function saveCategory(req, res, next) {
    const name = normalizeLabel(req.body?.name);
    const displayName = normalizeLabel(req.body?.displayName ?? '');
    if (!name || name.length > 60 || displayName === null || displayName.length > 60) {
      return res.status(400).json({ error: 'Le nom interne est obligatoire. Les noms sont limités à 60 caractères.' });
    }
    const fields = { name, nameKey: name.toLocaleLowerCase('fr'), displayName };
    if (req.body.description !== undefined) {
      fields.description = normalizeLabel(req.body.description);
      if (!validDescription(fields.description)) return res.status(400).json({ error: 'La description est limitée à 500 caractères.' });
    }
    if (req.body.divider !== undefined) {
      if (typeof req.body.divider !== 'boolean') return res.status(400).json({ error: 'Choisissez si le séparateur doit être affiché.' });
      fields.divider = req.body.divider;
    }
    try {
      if (req.params.id === undefined) {
        const category = await AccountCategory.create(fields);
        return res.status(201).json(categorySummary(category));
      }
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(404);
      const category = await AccountCategory.findByPk(id);
      if (!category) return res.sendStatus(404);
      await category.update(fields);
      res.json(categorySummary(category));
    } catch (error) {
      if (error instanceof UniqueConstraintError) return res.status(409).json({ error: 'Une catégorie porte déjà ce nom.' });
      next(error);
    }
  }

  admin.post('/categories', parseLogin, saveCategory);
  admin.put('/categories/:id', parseLogin, saveCategory);

  function reorder(move, key) {
    return async (req, res, next) => {
      const direction = req.body?.direction;
      if (direction !== -1 && direction !== 1) return res.status(400).json({ error: 'Choisissez un sens de déplacement.' });
      try {
        const found = await move(req.params[key], direction);
        res.sendStatus(found ? 204 : 404);
      } catch (error) {
        next(error);
      }
    };
  }

  admin.put('/categories/:id/order', parseLogin, reorder(moveCategory, 'id'));
  admin.put('/accounts/:slug/order', parseLogin, reorder(moveAccount, 'slug'));

  async function validCategoryId(id) {
    return id === null || (Number.isSafeInteger(id) && id > 0 && Boolean(await AccountCategory.findByPk(id)));
  }

  admin.get('/accounts', async (_req, res, next) => {
    try {
      const accounts = await Account.findAll({ order: directoryAccountOrder });
      res.json(accounts.map(account => ({ ...accountSummary(account), id: account.id, description: account.description })));
    } catch (error) {
      next(error);
    }
  });

  async function saveAccount(body, archive, res, next) {
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const categoryId = body.categoryId ?? null;
    const description = normalizeLabel(body.description === undefined ? '' : body.description);
    if (!validSlug(slug) || !name || name.length > 80 || !validCredentials(body)) {
      return res.status(400).json({ error: 'Vérifiez le nom, l’adresse et les identifiants du compte.' });
    }
    if (!validDescription(description)) return res.status(400).json({ error: 'La description est limitée à 500 caractères.' });
    try {
      if (!await validCategoryId(categoryId)) return res.status(400).json({ error: 'Choisissez une catégorie existante.' });
      const { credentials, qrCode } = await prepareCredentials(body, slug);
      const account = Account.build({ slug, name, categoryId, description, ...credentials });
      let missingPhotos;
      if (archive) {
        if (await lookupAccount(slug)) return res.status(409).json({ error: 'Cette adresse est déjà utilisée.' });
        missingPhotos = await importStandalone(Buffer.from(await archive.arrayBuffer()), account, tenantDirectory(account));
      } else {
        await account.save();
      }
      res.status(201).json({ account: accountSummary(account), qrCode, missingPhotos });
    } catch (error) {
      if (error instanceof UniqueConstraintError) return res.status(409).json({ error: 'Cette adresse est déjà utilisée.' });
      if (error instanceof StandaloneImportError) return res.status(422).json({ error: error.message });
      next(error);
    }
  }

  admin.post('/accounts', parseLogin, (req, res, next) => saveAccount(req.body || {}, null, res, next));

  const parseArchive = express.raw({ type: 'multipart/form-data', limit: archiveLimit + 16384, inflate: false });
  admin.post('/accounts/import', parseArchive, async (req, res, next) => {
    let fields;
    let archive;
    try {
      const form = await new Response(req.body, { headers: { 'Content-Type': req.get('content-type') || '' } }).formData();
      fields = JSON.parse(form.get('account'));
      archive = form.get('archive');
    } catch {
      return res.status(400).json({ error: 'Sélectionnez un fichier ZIP et renseignez le compte.' });
    }
    if (!fields || typeof fields !== 'object' || !(archive instanceof File) || !archive.size) {
      return res.status(400).json({ error: 'Sélectionnez un fichier ZIP et renseignez le compte.' });
    }
    if (archive.size > archiveLimit) return res.status(413).json({ error: 'Le fichier ZIP dépasse 64 Mio.' });
    return saveAccount(fields, archive, res, next);
  }, (error, _req, res, next) => {
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Le fichier ZIP dépasse 64 Mio.' });
    next(error);
  });

  function lookupAccount(slug) {
    return validSlug(slug) ? Account.findOne({ where: { slug } }) : null;
  }

  admin.put('/accounts/:slug/category', findAccount, parseLogin, async (req, res, next) => {
    const categoryId = req.body?.categoryId;
    try {
      if (!await validCategoryId(categoryId)) return res.status(400).json({ error: 'Choisissez une catégorie existante.' });
      if (req.account.categoryId !== categoryId) await req.account.update({ categoryId, position: null });
      res.json({ categoryId });
    } catch (error) {
      next(error);
    }
  });

  admin.put('/accounts/:slug/description', findAccount, parseLogin, async (req, res, next) => {
    const description = normalizeLabel(req.body?.description);
    if (!validDescription(description)) return res.status(400).json({ error: 'La description est limitée à 500 caractères.' });
    try {
      await req.account.update({ description });
      res.json({ description });
    } catch (error) {
      next(error);
    }
  });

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

  admin.delete('/accounts/:slug', findAccount, parseLogin, async (req, res, next) => {
    const account = req.account;
    const { id, name, confirmed } = req.body || {};
    if (id !== account.id) return res.status(409).json({ error: 'Le compte a changé. Actualisez la liste des comptes.' });
    if (confirmed !== true || normalizeLabel(name) !== normalizeLabel(account.name)) {
      return res.status(400).json({ error: 'Confirmez la suppression et saisissez le nom exact du compte.' });
    }
    try {
      if (!await deleteAccount(account)) return res.status(409).json({ error: 'Ce compte est déjà en cours de suppression.' });
      expireCatalogAgentSessions(id);
      disconnectBookingCatalog(account);
      if (!await purgeDeletedCatalog(id)) return res.status(202).json({ cleanupPending: true });
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  });

  admin.put('/accounts/:slug/credentials', limitCredentialUpdates, findAccount, parseLogin, async (req, res, next) => {
    const { password, code } = req.body || {};
    if (!validPassword(password)) {
      return res.status(400).json({ error: `Le nouveau mot de passe doit comporter de ${minimumPasswordLength} à 256 caractères.` });
    }

    try {
      const { verified, retryAfter } = await verifyAdminOtp(req, normalizeOtp(code));
      if (retryAfter) return res.set('Retry-After', String(retryAfter)).status(429)
        .json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      if (!verified) return res.status(422).json({ error: 'Code SuperAdmin invalide, expiré ou déjà utilisé.' });

      const account = req.account;
      const { id, credentialsVersion } = account;
      const passwordHash = await hashPassword(password);
      const [updated] = await Account.update({ passwordHash, credentialsVersion: credentialsVersion + 1 }, {
        where: { id, credentialsVersion }
      });
      if (!updated) return res.status(409).json({ error: 'Les identifiants ont changé. Réessayez avec un nouveau code SuperAdmin.' });
      expireCatalogAgentSessions(id);
      res.json({ account: accountSummary({ ...account.get(), passwordHash }) });
    } catch (error) {
      next(error);
    }
  });

  admin.post('/accounts/:slug/session', findAccount, (req, res) => {
    const expiresIn = req.superAdmin.exp - Math.floor(Date.now() / 1000);
    if (expiresIn < 1) return res.sendStatus(401);
    sendSession(req, res, signTenantToken(req.account, { expiresIn }), 'delegated', expiresIn, {}, req.account);
  });

  tenantLogin.post('/login', limitLogin, parseLogin, async (req, res, next) => {
    try {
      const { method, password } = req.body || {};
      if (typeof password !== 'string' || password.length > 256) return res.sendStatus(401);
      const tenant = req.tenant;
      let owner = false;
      let delegated = false;
      if (method === 'password') {
        owner = validPassword(password) && await verifyPassword(password, tenant.passwordHash);
      } else if (method === 'otp') {
        const code = password.replace(/\s/g, '');
        const where = { id: tenant.id, credentialsVersion: tenant.credentialsVersion };
        owner = await consumeOtp(Account, where, tenant.otpSecret, code);
        if (!owner) {
          const result = await verifyAdminOtp(req, code);
          if (result.retryAfter) return res.set('Retry-After', String(result.retryAfter)).status(429)
            .json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
          delegated = result.verified;
        }
      }
      if (!owner && !delegated) return res.status(401).json({ error: 'Identifiants invalides.' });
      const credentials = owner ? tenantCredentialStatus(tenant) : undefined;
      const expiresIn = owner ? ownerSessionLifetime : 3600;
      sendSession(req, res, signTenantToken(tenant, { owner, expiresIn }), owner ? 'owner' : 'delegated',
        expiresIn, { success: true, credentials, delegated: !owner });
    } catch (error) {
      next(error);
    }
  });

  function requireOwner(req, res, next) {
    if (req.user.owner !== true) return res.status(403).json({ error: 'Une session propriétaire est requise.' });
    next();
  }

  tenantLogin.put('/credentials', authenticateToken, requireOwner, limitCredentialUpdates, parseLogin, async (req, res, next) => {
    const body = req.body || {};
    if (!validCredentials(body)) {
      return res.status(400).json({ error: `Saisissez un nouveau mot de passe de ${minimumPasswordLength} à 256 caractères ou générez un QR code OTP.` });
    }

    const tenant = req.tenant;
    const { id, slug, credentialsVersion, passwordHash, otpSecret } = tenant;
    const { currentPassword, currentOtp } = body;
    const where = { id, credentialsVersion };
    const invalidProof = () => res.status(422).json({
      error: passwordHash ? 'Mot de passe actuel incorrect.' : 'Code OTP actuel invalide, expiré ou déjà utilisé.'
    });

    try {
      let otpStep;
      if (passwordHash) {
        if (typeof currentPassword !== 'string' || !currentPassword.length || currentPassword.length > 256 ||
          !await verifyPassword(currentPassword, passwordHash)) return invalidProof();
      } else {
        otpStep = typeof currentOtp === 'string' ? matchOtpStep(otpSecret, currentOtp) : null;
        if (otpStep === null || otpStep <= tenant.lastOtpStep) return invalidProof();
        where.lastOtpStep = { [Op.lt]: otpStep };
      }

      const { credentials, qrCode } = await prepareCredentials(body, slug);
      if (otpStep !== undefined && !body.enableOtp) credentials.lastOtpStep = otpStep;
      credentials.credentialsVersion = credentialsVersion + 1;
      // Check the version and claim any OTP in the same write as the credential change.
      const [updated] = await Account.update(credentials, { where });
      if (!updated) return res.status(409).json({ error: 'Les identifiants ont changé ou le code OTP a déjà été utilisé.' });
      expireCatalogAgentSessions(id);

      const account = { ...tenant.get(), ...credentials };
      sendSession(req, res, signTenantToken(account, { owner: true, expiresIn: ownerSessionLifetime }), 'owner', ownerSessionLifetime, {
        credentials: tenantCredentialStatus(account),
        qrCode
      });
    } catch (error) {
      next(error);
    }
  });

  return { admin, tenantLogin, lookupAccount };
}
