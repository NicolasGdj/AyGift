import { Op } from 'sequelize';
import { catalogFilters } from '../dao/catalogFilters.js';
import { cleanProfileBlock, validProfileBlock } from '../catalog/page-content.js';
import { readSiteSettings } from '../dao/siteSettings.js';
import { guestPageVisibility, orderedCategories } from '../public/js/settings.js';
import { id, invalidDraft, nullable, text } from './actions/schema.js';
import { copyFields, getCopy, pageNames, position, sectionKeys, sectionText, sectionVersion } from './page-content.js';

const attributes = ['id', 'name', 'category_id', 'description', 'price', 'image', 'link', 'owned'];
const price = { type: 'number', minimum: 0 };
const pageSize = 12;
const quote = value => `« ${String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)} »`;

function itemNames(items) {
  const names = items.slice(0, 3).map(item => quote(item.name)).join(', ');
  const extra = items.length - 3;
  return extra > 0 ? `${names} (+${extra})` : names;
}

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
    const category = category_id && await catalog.Category.findByPk(category_id, { attributes: ['name'] });
    const criteria = [
      query?.trim() && quote(query),
      category_id && (category ? `catégorie ${quote(category.name)}` : `catégorie n° ${category_id}`),
      price_min != null && `à partir de ${price_min} €`,
      price_max != null && `jusqu’à ${price_max} €`,
      owned != null && (owned ? 'déjà possédés' : 'idées cadeaux')
    ].filter(Boolean);
    progress(criteria.length ? `Recherche d’articles · ${criteria.join(' · ')}` : 'Recherche d’articles dans le catalogue…');
    const where = await catalogFilters(catalog.Category, { category_id, search: query, priceMin: price_min, priceMax: price_max });
    if (owned != null) where.owned = owned;
    const order = sort === 'recent' ? [['id', 'DESC']]
      : [['price', sort === 'price_asc' ? 'ASC NULLS LAST' : 'DESC NULLS LAST'], ['id', 'DESC']];
    const items = await catalog.Item.findAll({ attributes, where, order, offset, limit: pageSize + 1, raw: true });
    const matches = items.slice(0, pageSize);
    progress(matches.length ? `Résultats de la recherche · ${itemNames(matches)}` : 'Aucun article trouvé.');
    return { items: matches, nextOffset: items.length > pageSize && offset + pageSize <= 10000 ? offset + pageSize : null };
  }
};

export const getCatalogItems = {
  name: 'get_catalog_items',
  description: 'Read exact articles by known item IDs from this catalog. Read the stored fields before proposing an edit.',
  properties: { ids: { type: 'array', minItems: 1, maxItems: 12, items: id } },
  async run({ catalog, progress }, { ids }) {
    const items = await catalog.Item.findAll({ attributes, where: { id: { [Op.in]: ids } }, order: [['id', 'ASC']], raw: true });
    progress(items.length ? `Lecture des articles · ${itemNames(items)}` : 'Aucun des articles demandés n’a été trouvé.');
    return { items };
  }
};

export const readCatalogOrder = {
  name: 'read_catalog_order',
  description: 'Read the current Top 3 in rank order, or the current category order with positions. Use before changing an existing ranking.',
  properties: { section: { type: 'string', enum: ['featured', 'categories'] } },
  async run({ catalog, progress }, { section }) {
    progress(section === 'categories' ? 'Lecture de l’ordre des catégories…' : 'Lecture du Top 3 des idées cadeaux…');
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

export const readPage = {
  name: 'read_page',
  description: 'Read saved page copy and list existing sections in profile or avoid, even when hidden. With section set, return its text and block positions and types. With section and block set, return the block contents. Positions are 1-based. Use null to skip either selector. Use the section version when proposing edits.',
  properties: {
    page: { type: 'string', enum: Object.keys(pageNames) },
    section: nullable(position),
    block: nullable(position)
  },
  async run({ catalog, progress }, { page, section, block }) {
    const settings = await readSiteSettings(catalog.SiteSettings);
    const label = quote(settings.guestTabTitles?.[page] || pageNames[page]);
    const sections = Object.hasOwn(sectionKeys, page) ? settings[sectionKeys[page]] : [];
    if (section === null) {
      progress(`Lecture de la page ${label}`);
      if (block !== null) throw invalidDraft('Sélectionnez aussi la section du bloc.');
      return {
        page,
        copy: Object.fromEntries([...copyFields].filter(([, field]) => field.page === page)
          .map(([key, field]) => [key, getCopy(settings, field)])),
        ...(Object.hasOwn(guestPageVisibility, page) && { visible: settings[guestPageVisibility[page]] }),
        ...(page === 'featured' && { topVisible: settings.featuredEnabled, recentVisible: settings.recentEnabled }),
        sections: sections.map((entry, index) => ({ position: index + 1, title: entry.title, version: sectionVersion(entry) }))
      };
    }

    const entry = sections[section - 1];
    if (!entry) {
      progress(`Section n° ${section} introuvable sur la page ${label}`);
      throw invalidDraft('Section introuvable.');
    }
    const sectionLabel = `${label} · section ${quote(entry.title)}`;
    const version = sectionVersion(entry);
    const blocks = entry.blocks ?? [];
    if (block !== null) {
      const selected = blocks[block - 1];
      const blockLabel = selected?.type === 'table' && Array.isArray(selected.headers)
        ? `tableau ${quote(selected.headers.join(' / '))}` : `bloc n° ${block}`;
      progress(`Lecture de la page ${sectionLabel} · ${blockLabel}`);
      if (!validProfileBlock(selected)) throw invalidDraft('Bloc introuvable ou invalide.');
      return { section: { position: section, version }, position: block, block: cleanProfileBlock(selected) };
    }
    progress(`Lecture de la page ${sectionLabel}`);
    return {
      section: { position: section, version },
      ...sectionText(page, entry),
      blocks: blocks.map(({ type, title, headers }, index) => ({ position: index + 1, type, title, headers }))
    };
  }
};
