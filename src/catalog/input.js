import { ForeignKeyConstraintError, ValidationError } from 'sequelize';

export class CatalogInputError extends Error {}

function invalid(message) {
  throw new CatalogInputError(message);
}

function record(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Saisissez un objet valide.');
}

function text(value, maximum, field, required = false) {
  if (!required && value == null) return null;
  if (typeof value !== 'string' || value.length > maximum || (required && !value.trim())) {
    invalid(`Valeur invalide pour ${field}.`);
  }
  return value.trim();
}

export function httpUrl(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
}

function url(value, field) {
  if (value == null || value === '') return null;
  const normalized = value.length <= 2048 && httpUrl(value);
  if (!normalized) invalid(`${field} doit utiliser une URL HTTP ou HTTPS.`);
  return normalized;
}

export function positiveId(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function categoryFields(input, partial = false) {
  record(input);
  const fields = {};
  if (!partial || Object.hasOwn(input, 'name')) fields.name = text(input.name, 255, 'le nom', true);
  if (Object.hasOwn(input, 'description')) fields.description = text(input.description, 4000, 'la description');
  return fields;
}

export function itemFields(input, { current, importing = false, categoryByName = false, knownImage = null } = {}) {
  record(input);
  const fields = {};
  if (!current || Object.hasOwn(input, 'name')) fields.name = text(input.name, 255, 'le nom', true);
  if (!categoryByName && ((!current && !importing) || Object.hasOwn(input, 'category_id'))) {
    fields.category_id = positiveId(input.category_id);
    if (!fields.category_id) invalid('Choisissez une catégorie existante.');
  }
  if (Object.hasOwn(input, 'description')) fields.description = text(input.description, 4000, 'la description');
  if (Object.hasOwn(input, 'price')) {
    if (input.price !== null && (!Number.isFinite(input.price) || input.price < 0 || input.price > 99999999)) {
      invalid('Saisissez un prix valide.');
    }
    fields.price = input.price;
  }
  if (Object.hasOwn(input, 'owned')) {
    if (typeof input.owned !== 'boolean') invalid('Le statut de possession doit être un booléen.');
    fields.owned = input.owned;
  }
  if (Object.hasOwn(input, 'last_interest_date')) {
    const date = input.last_interest_date;
    if (date != null && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(date) || !Number.isFinite(Date.parse(date)))) {
      invalid('Saisissez une date ISO 8601 valide.');
    }
    fields.last_interest_date = date;
  }
  if (Object.hasOwn(input, 'link') && input.link !== current?.link) fields.link = url(input.link, 'Le lien');
  if (Object.hasOwn(input, 'image') && input.image !== current?.image && input.imageData === undefined) {
    fields.image = input.image === knownImage ? knownImage : url(input.image, 'L’image');
  }
  return fields;
}

export function catalogErrorMessage(error) {
  if (error instanceof CatalogInputError) return error.message;
  if (error instanceof ForeignKeyConstraintError) return 'Choisissez une catégorie existante.';
  if (error instanceof ValidationError) return 'Les données du catalogue sont invalides.';
  return null;
}

export function respondToCatalogError(error, res, next) {
  const message = catalogErrorMessage(error);
  if (message) return res.status(400).json({ error: message });
  next(error);
}
