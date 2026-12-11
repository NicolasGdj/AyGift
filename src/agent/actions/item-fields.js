import { publicProductUrl } from '../privacy.js';
import { categoryReference, invalidDraft, name, nullable, text } from './schema.js';

export const itemProperties = {
  name,
  category: categoryReference,
  description: nullable(text(4000)),
  price: nullable({ type: 'number', minimum: 0, maximum: 99999999 }),
  image: nullable(text(2048)),
  link: nullable(text(2048)),
  owned: { type: 'boolean' }
};

function publicUrl(value, original) {
  if (!value) return null;
  if (value === original) return value;
  const url = publicProductUrl(value);
  if (!url) {
    throw invalidDraft('Utilisez une URL HTTPS publique pour le lien et la photo.');
  }
  return url;
}

export function editableItemValues(action, categoryId, original, draftImages) {
  return {
    name: action.name.trim(),
    category_id: categoryId,
    description: action.description,
    price: action.price,
    image: draftImages?.has(action.image) ? action.image : publicUrl(action.image, original?.image),
    link: publicUrl(action.link, original?.link),
    owned: action.owned
  };
}

export function movedItemValues(item, categoryId) {
  const { name, description, price, image, link, owned } = item;
  return { name, category_id: categoryId, description, price, image, link, owned };
}
