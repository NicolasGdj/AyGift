import { col, fn, Op, where as sqlWhere } from 'sequelize';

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
  if (category_id) where.category_id = category_id;
  const hasMin = priceMin !== '' && priceMin != null;
  const hasMax = priceMax !== '' && priceMax != null;
  if (hasMin || hasMax) {
    where.price = {};
    if (hasMin) where.price[Op.gte] = parseFloat(priceMin);
    if (hasMax) where.price[Op.lte] = parseFloat(priceMax);
  }
  if (typeof search === 'string' && search.trim()) {
    const pattern = searchPattern(search.trim());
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
