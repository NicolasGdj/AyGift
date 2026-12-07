const pagePath = location.pathname.replace(/\/$/, '');
export const isSasCatalog = Boolean(pagePath && pagePath.toLowerCase() !== '/index.html');
const catalogPath = isSasCatalog ? pagePath : '';

export function apiFetch(url, options) {
  return fetch(catalogPath + url, options);
}

export const sessionKey = isSasCatalog ? `aygift:catalog:${catalogPath}` : 'token';
export const delegatedSessionKey = `aygift:delegate:${catalogPath}`;
