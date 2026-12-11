const pagePath = location.pathname.replace(/\/$/, '');
export const isSasCatalog = Boolean(pagePath && pagePath.toLowerCase() !== '/index.html');
const catalogPath = isSasCatalog ? pagePath : '';
export const catalogSlug = isSasCatalog ? catalogPath.slice(1) : null;

export function apiFetch(url, options) {
  return fetch(catalogPath + url, options);
}

export const delegatedSessionKey = `aygift:delegate:${catalogPath}`;
export const legacySessionKey = isSasCatalog ? `aygift:catalog:${catalogPath}` : 'token';
