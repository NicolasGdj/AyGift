import { Op } from 'sequelize';
import { catalogFilters } from '../dao/catalogFilters.js';
import { readSiteSettings } from '../dao/siteSettings.js';
import { orderedCategories } from '../public/js/settings.js';
import { id, invalidDraft, nullable, text } from './actions/schema.js';

const attributes = ['id', 'name', 'category_id', 'description', 'price', 'image', 'link', 'owned'];
const price = { type: 'number', minimum: 0 };
const pageSize = 12;

export const searchCatalog = {
  name: 'search_catalog',
  description: 'Find existing articles in this catalog by name, description or category name. Use null to skip an optional filter. Returns item details and the next offset when there are more results.',
  properties: {
    query: nullable(text(100)),
    category_id: nullable(id),
    price_min: nullable(price),
    price_max: nullable(price),
    owned: nullable({ type: 'boolean' }),
    sort: { type: 'string', enum: ['recent', 'price_asc', 'price_desc'] },
    offset: { type: 'integer', minimum: 0, maximum: 10000 }
  },
  async run({ catalog, progress }, { query, category_id, price_min, price_max, owned, sort, offset }) {
    if (price_min != null && price_max != null && price_min > price_max) {
      throw invalidDraft('The minimum price must be less than or equal to the maximum price.');
    }
    progress('Recherche dans le catalogue…');
    const where = await catalogFilters(catalog.Category, { category_id, search: query, priceMin: price_min, priceMax: price_max });
    if (owned != null) where.owned = owned;
    const order = sort === 'recent' ? [['id', 'DESC']]
      : [['price', sort === 'price_asc' ? 'ASC NULLS LAST' : 'DESC NULLS LAST'], ['id', 'DESC']];
    const items = await catalog.Item.findAll({ attributes, where, order, offset, limit: pageSize + 1, raw: true });
    return { items: items.slice(0, pageSize), nextOffset: items.length > pageSize && offset + pageSize <= 10000 ? offset + pageSize : null };
  }
};

export const getCatalogItems = {
  name: 'get_catalog_items',
  description: 'Read exact articles by known item IDs from this catalog. Read the stored fields before proposing an edit.',
  properties: { ids: { type: 'array', minItems: 1, maxItems: 12, items: id } },
  async run({ catalog, progress }, { ids }) {
    progress('Lecture des articles sélectionnés…');
    const items = await catalog.Item.findAll({ attributes, where: { id: { [Op.in]: ids } }, order: [['id', 'ASC']], raw: true });
    return { items };
  }
};

export const readCatalogOrder = {
  name: 'read_catalog_order',
  description: 'Read the current Top 3 in rank order, or the current category order with positions. Use before changing an existing ranking.',
  properties: { section: { type: 'string', enum: ['featured', 'categories'] } },
  async run({ catalog, progress }, { section }) {
    progress('Vérification de l’ordre du catalogue…');
    const settings = await readSiteSettings(catalog.SiteSettings);
    if (section === 'categories') {
      const categories = await catalog.Category.findAll({ attributes: ['id', 'name'], raw: true });
      return { categories: orderedCategories(categories, settings.categoryOrder)
        .map(({ id, name }, index) => ({ id: String(id), name, position: index + 1 })) };
    }
    const items = await catalog.Item.findAll({
      attributes: ['id', 'name'], where: { id: { [Op.in]: settings.featuredIds }, owned: false }, raw: true
    });
    const byId = new Map(items.map(item => [item.id, item]));
    return {
      items: settings.featuredIds.map(itemId => byId.get(itemId)).filter(Boolean).slice(0, 3),
      enabled: settings.featuredEnabled,
      displayLimit: settings.featuredLimit
    };
  }
};
