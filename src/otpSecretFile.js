import { readFileSync } from 'node:fs';

export const otpSecretFile = new URL('./.2fa-secret.json', import.meta.url);

export function readOtpSecretFile(file = otpSecretFile) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function resolveSuperAdminOtpSecret(configured, file) {
  const secret = configured?.trim() || readOtpSecretFile(file)?.base32;
  if (typeof secret !== 'string') return null;
  const normalized = secret.trim().toUpperCase();
  return /^[A-Z2-7]{32,}={0,6}$/.test(normalized) ? normalized : null;
}
