import express from 'express';
import jwt from 'jsonwebtoken';
import speakeasy from 'speakeasy';
import { JWT_SECRET, verifyToken } from '../middleware/auth.js';
import { readOtpSecretFile } from '../otpSecretFile.js';
import { tenantCredentialStatus } from '../sasCredentials.js';
import { isDirectLocalRequest } from '../middleware/localRequest.js';

const router = express.Router();

// Rate limiting: 10 attempts per 5 minutes, then block for 5 minutes
const rateLimit = new Map();
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const BLOCK_MS = 5 * 60 * 1000; // 5 minutes

function isRateLimited(ip) {
  const now = Date.now();
  if (!rateLimit.has(ip)) {
    rateLimit.set(ip, { attempts: 0, firstAttempt: now, blockedUntil: 0 });
  }
  const data = rateLimit.get(ip);
  
  if (now < data.blockedUntil) {
    return true; // Still blocked
  }
  
  if (now - data.firstAttempt > WINDOW_MS) {
    // Reset window
    data.attempts = 0;
    data.firstAttempt = now;
  }
  
  if (data.attempts >= MAX_ATTEMPTS) {
    data.blockedUntil = now + BLOCK_MS;
    return true;
  }
  
  return false;
}

function recordAttempt(ip) {
  const now = Date.now();
  if (!rateLimit.has(ip)) {
    rateLimit.set(ip, { attempts: 0, firstAttempt: now, blockedUntil: 0 });
  }
  const data = rateLimit.get(ip);
  data.attempts++;
}

router.post('/login', async (req, res) => {
  if (req.tenant) return res.sendStatus(404);
  try {
    const ip = req.ip || req.connection.remoteAddress;
    if (isRateLimited(ip)) {
      return res.status(429).json({ error: 'Too many attempts. Try again later.' });
    }
    
    const { password } = req.body || {};
    const code = typeof password === 'string' ? password.replace(/\s/g, '') : '';
    if (!/^[0-9]{6}$/.test(code)) {
      recordAttempt(ip);
      return res.status(401).json({ error: 'Invalid code' });
    }

    const developmentOnly = process.env.NODE_ENV === 'development' && code === '000000' && isDirectLocalRequest(req);
    if (!developmentOnly) {
      const secret = readOtpSecretFile();
      if (!secret) {
        recordAttempt(ip);
        return res.status(500).json({ error: 'Password not configured' });
      }

      const verified = speakeasy.totp.verify({
        secret: secret.ascii,
        encoding: 'ascii',
        token: code,
        window: 2 // Allow some time drift
      });
      if (!verified) {
        recordAttempt(ip);
        return res.status(401).json({ error: 'Invalid password' });
      }
    }
    
    const token = jwt.sign(
      { user: process.env.OWNER || 'owner', role: 'admin', ...(developmentOnly && { developmentOnly }) },
      JWT_SECRET,
      { expiresIn: '1d' }
    );
    
    res.json({ success: true, token });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/verify', async (req, res) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const decoded = verifyToken(token, req.tenant);
    const credentials = req.tenant && decoded.owner === true ? tenantCredentialStatus(req.tenant) : undefined;
    res.json({ valid: true, user: decoded, credentials });
  } catch (error) {
    res.status(401).json({ valid: false, error: 'Invalid token' });
  }
});

export default router;
