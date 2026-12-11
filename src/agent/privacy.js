import { isIP } from 'node:net';
import { readOtpSecretFile } from '../otpSecretFile.js';

const hidden = '[masqué]';
const credentialParam = /^(?:api[_-]?key|key|token|access[_-]?token|auth|authorization|signature|secret|password|x-amz-.+)$/i;
const privateHost = /\.(?:localhost|local|internal|test|invalid|lan|home\.arpa)\.?$/i;
const credentialPatterns = [
  /\bsk-[a-zA-Z0-9_-]{16,}/g,
  /\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g,
  /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?-----END [^-\r\n]*PRIVATE KEY-----/g,
  /([?&](?:api[_-]?key|key|token|access[_-]?token|auth|authorization|signature|secret|password|x-amz-[^=&#]+)=)[^\s&#"']+/gi
];

export function agentRedactor(...extra) {
  const otp = readOtpSecretFile();
  const secrets = [process.env.OPEN_AI, process.env.OPENAI_API_KEY, process.env.JWT_SECRET, process.env.SAS_JWT_SECRET,
    process.env.SAS_ADMIN_TOTP_SECRET, otp?.base32, otp?.ascii, otp?.hex, ...extra]
    .filter(value => typeof value === 'string' && value.trim().length >= 8).map(value => value.trim());
  return value => {
    if (typeof value !== 'string') return value;
    for (const secret of secrets) value = value.replaceAll(secret, hidden);
    for (const pattern of credentialPatterns) value = value.replace(pattern, (_match, prefix) => typeof prefix === 'string' ? prefix + hidden : hidden);
    return value;
  };
}

export function publicProductUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      isIP(url.hostname.replace(/^\[|\]$/g, '')) || !url.hostname.replace(/\.$/, '').includes('.') ||
      privateHost.test(url.hostname) || [...url.searchParams.keys()].some(key => credentialParam.test(key))) return null;
  return url.href;
}
