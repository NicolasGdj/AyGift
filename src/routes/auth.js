import express from 'express';
import jwt from 'jsonwebtoken';
import { createHash, randomUUID } from 'node:crypto';
import { JWT_SECRET, ownerSessionLifetime, verifyToken } from '../middleware/auth.js';
import { readOtpSecretFile } from '../otpSecretFile.js';
import { claimOtpStep, createLoginLimiter, matchOtpStep, tenantCredentialStatus } from '../sasCredentials.js';
import { isDirectLocalRequest } from '../middleware/localRequest.js';
import { browserSession, clearSession, sendSession, sessionCredential } from '../middleware/sessionCookies.js';
import { expireAgentSession } from './agent.js';

const router = express.Router();
const { limitLogin } = createLoginLimiter();

router.post('/login', limitLogin, express.json({ limit: '4kb' }), async (req, res, next) => {
  if (req.tenant) return res.sendStatus(404);
  try {
    const { password } = req.body || {};
    const code = typeof password === 'string' ? password.replace(/\s/g, '') : '';
    if (!/^[0-9]{6}$/.test(code)) return res.status(401).json({ error: 'Code invalide.' });

    const developmentOnly = process.env.NODE_ENV === 'development' && code === '000000' && isDirectLocalRequest(req);
    if (!developmentOnly) {
      const secret = readOtpSecretFile()?.ascii;
      if (typeof secret !== 'string' || !secret) return res.status(503).json({ error: 'Connexion indisponible.' });
      const step = matchOtpStep(secret, code, { encoding: 'ascii', window: 2 });
      if (step === null) return res.status(401).json({ error: 'Code invalide, expiré ou déjà utilisé.' });
      const { StandaloneAdmin } = req.catalog;
      // Use a separate replay counter after the authenticator secret rotates.
      const id = createHash('sha256').update(secret).digest('hex');
      await StandaloneAdmin.bulkCreate([{ id }], { ignoreDuplicates: true });
      if (!await claimOtpStep(StandaloneAdmin, { id }, step)) {
        return res.status(401).json({ error: 'Code invalide, expiré ou déjà utilisé.' });
      }
    }

    const token = jwt.sign(
      { role: 'admin', ...(developmentOnly && { developmentOnly }) },
      JWT_SECRET,
      { algorithm: 'HS256', expiresIn: ownerSessionLifetime, jwtid: randomUUID() }
    );
    sendSession(req, res, token, 'owner', ownerSessionLifetime, { success: true });
  } catch (error) {
    next(error);
  }
});

router.get('/verify', (req, res) => {
  try {
    const decoded = verifyToken(sessionCredential(req), req.tenant);
    const credentials = req.tenant && decoded.owner === true ? tenantCredentialStatus(req.tenant) : undefined;
    res.json({ valid: true, user: { role: 'admin', user: req.catalog.owner }, credentials });
  } catch {
    res.status(401).json({ valid: false, error: 'Session invalide ou expirée.' });
  }
});

router.post('/logout', (req, res) => {
  const kind = browserSession(req);
  if (kind === 'owner' || kind === 'delegated') {
    expireAgentSession(sessionCredential(req));
    clearSession(req, res, kind);
  }
  res.sendStatus(204);
});

export default router;
