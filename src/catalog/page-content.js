import { maxPreferenceRows } from '../public/js/settings.js';

export const welcomeLimits = {
  siteName: 60, ownerName: 80, title: 120, description: 500,
  guestButton: 60, adminButton: 60, loginTitle: 120, loginDescription: 500
};
export const requiredWelcomeFields = ['siteName', 'guestButton', 'adminButton', 'loginTitle'];
export const validIds = ids => Array.isArray(ids) && ids.every(id => Number.isSafeInteger(id) && id > 0);
export const validText = (value, limit) => typeof value === 'string' && value.length <= limit;
export const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const validTitle = (value, limit) => validText(value, limit) && value.trim().length > 0;
export const validList = (value, validate) => Array.isArray(value) && value.length <= maxPreferenceRows && value.every(validate);
export const validRow = row => row && validTitle(row.label, 60) && validTitle(row.value, 60);
export const validColorRow = row => row && validText(row.label, 60) && validColor(row.hex);
export const cleanRow = ({ label, value }) => ({ label: label.trim(), value: value.trim() });
export const cleanColorRow = ({ label, hex }) => ({ label: label.trim(), hex: hex.toLowerCase() });

export function validProfileBlock(block) {
  switch (block?.type) {
    case 'text': return validTitle(block.text, 1500);
    case 'table':
      return Array.isArray(block.headers) && block.headers.length === 2 &&
        block.headers.every(header => validTitle(header, 60)) && validList(block.rows, validRow);
    case 'carousel': return validText(block.title, 80) && validIds(block.itemIds) && block.itemIds.length <= maxPreferenceRows;
    case 'colors': return validList(block.colors, validColorRow);
    default: return false;
  }
}

export function cleanProfileBlock(block) {
  const { type } = block;
  switch (type) {
    case 'text': return { type, text: block.text.trim() };
    case 'table': return { type, headers: block.headers.map(header => header.trim()), rows: block.rows.map(cleanRow) };
    case 'carousel': return { type, title: block.title.trim(), itemIds: [...new Set(block.itemIds)] };
    case 'colors': return { type, colors: block.colors.map(cleanColorRow) };
  }
}
