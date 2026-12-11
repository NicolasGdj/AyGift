import { col, fn, Op, where as sqlWhere } from 'sequelize';
import { CatalogInputError, positiveId } from '../catalog/input.js';

const accentedLetters = ['aàâäÀÂÄ', 'cçÇ', 'eéèêëÉÈÊË', 'iîïÎÏ', 'oôöÔÖ', 'uùûüÙÛÜ', 'yÿŸ', 'œŒ', 'æÆ'];

function searchPattern(term) {
  const characters = Array.from(term.normalize('NFC').toLowerCase(), character => {
    const variants = accentedLetters.find(group => group.includes(character));
    if (variants) return `[${variants}]`;
    return '[*?'.includes(character) ? `[${character}]` : character;
  });
  return `*${characters.join('')}*`;
}

export async function catalogFilters(Category, { category_id, search, priceMin, priceMax }) {
  const where = {};
  if (category_id != null && category_id !== '') {
    where.category_id = positiveId(category_id);
    if (!where.category_id) throw new CatalogInputError('Catégorie invalide.');
  }
  const hasMin = priceMin !== '' && priceMin != null;
  const hasMax = priceMax !== '' && priceMax != null;
  if (hasMin || hasMax) {
    where.price = {};
    for (const [value, operator] of [[priceMin, Op.gte], [priceMax, Op.lte]]) {
      if (value === '' || value == null) continue;
      if ((typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) ||
          !Number.isFinite(Number(value)) || Number(value) < 0) {
        throw new CatalogInputError('Prix invalide.');
      }
      where.price[operator] = Number(value);
    }
  }
  if (typeof search === 'string' && search.trim()) {
    const pattern = searchPattern(search.trim().slice(0, 255));
    const contains = column => sqlWhere(fn('glob', pattern, fn('lower', col(column))), 1);
    const categories = await Category.findAll({ attributes: ['id'], where: contains('name') });
    where[Op.or] = [
      contains('Item.name'),
      contains('Item.description'),
      { category_id: categories.map(category => category.id) }
    ];
  }
  return where;
}
