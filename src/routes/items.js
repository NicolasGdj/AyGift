import express from 'express';
import { col, fn, literal, Op, Transaction, where as sqlWhere } from 'sequelize';
import { readSiteSettings } from '../dao/siteSettings.js';
import { maxFeaturedIds } from '../public/js/settings.js';
import path from 'path';
import { promises as fs } from 'fs';
import { randomUUID } from 'crypto';
import { authenticateToken } from '../middleware/auth.js';
import { ownsBooking, readGuest } from '../middleware/guest.js';
import { removeUnusedImage, storeCroppedImage } from './itemImages.js';

function httpUrl(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
}

function validateTenantLinks(body, images) {
  if (body.link && !httpUrl(body.link)) throw new Error('Le lien du produit doit utiliser HTTP ou HTTPS.');
  if (body.image && !httpUrl(body.image) &&
      !(typeof body.image === 'string' && body.image.startsWith(images.urlPrefix) &&
        /^[\da-f-]{36}\.(?:jpg|png|webp)$/.test(body.image.slice(images.urlPrefix.length)))) {
    throw new Error('L’image doit utiliser une URL HTTP ou HTTPS.');
  }
}

async function downloadImage(req, imageUrl) {
  if (typeof imageUrl !== 'string' || !/^https?:\/\//i.test(imageUrl)) return null;
  // Tenant-controlled URLs are loaded by the browser, outside the server network.
  if (req.tenant) return httpUrl(imageUrl);
  const { directory, urlPrefix } = req.catalog.images;
  try {
    await fs.mkdir(directory, { recursive: true });
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) return null;
    const arrayBuf = await res.arrayBuffer();
    let extGuess = contentType.split('/')[1] || 'jpg';
    // Try to get extension from URL if present
    try {
      const urlObj = new URL(imageUrl);
      const pathname = urlObj.pathname;
      const match = pathname.match(/\.([a-zA-Z0-9]+)$/);
      if (match) extGuess = match[1];
    } catch (_) {}
    const fileName = `${randomUUID()}.${extGuess}`;
    const filePath = path.join(directory, fileName);
    await fs.writeFile(filePath, Buffer.from(arrayBuf));
    return urlPrefix + fileName;
  } catch (e) {
    console.error('Image download failed:', e.message);
    return null;
  }
}

const router = express.Router();

const bookingInclude = model => ({ model, as: 'bookings', attributes: ['user'] });

function withBookingMetadata(item, guest) {
  const data = item.toJSON();
  data.booking_count = data.bookings.length;
  data.user_interested = data.bookings.some(booking => ownsBooking(guest, booking.user));
  delete data.bookings;
  return data;
}

const accentedLetters = ['aàâäÀÂÄ', 'cçÇ', 'eéèêëÉÈÊË', 'iîïÎÏ', 'oôöÔÖ', 'uùûüÙÛÜ', 'yÿŸ', 'œŒ', 'æÆ'];

function searchPattern(term) {
  const characters = Array.from(term.normalize('NFC').toLowerCase(), character => {
    const variants = accentedLetters.find(group => group.includes(character));
    if (variants) return `[${variants}]`;
    return '[*?'.includes(character) ? `[${character}]` : character;
  });
  return `*${characters.join('')}*`;
}

async function catalogFilters(Category, { category_id, search, priceMin, priceMax }) {
  const where = {};
  if (category_id) where.category_id = category_id;
  if (priceMin || priceMax) {
    where.price = {};
    if (priceMin) where.price[Op.gte] = parseFloat(priceMin);
    if (priceMax) where.price[Op.lte] = parseFloat(priceMax);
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

function applyRouletteEligibility(where, { unreservedOnly }) {
  where.owned = false;
  if (unreservedOnly) {
    where[Op.and] = literal('NOT EXISTS (SELECT 1 FROM "item_books" WHERE "item_books"."item_id" = "Item"."id")');
  }
}

function authorizeRoulettePreview(req, res, next) {
  if (req.query.preview === 'true') return authenticateToken(req, res, next);
  next();
}

function rouletteSettings(req) {
  if (req.query.preview === 'true') {
    return { rouletteEnabled: true, roulette: { unreservedOnly: req.query.unreservedOnly === 'true' } };
  }
  return readSiteSettings(req.catalog.SiteSettings);
}

router.get('/price-range', authorizeRoulettePreview, async (req, res, next) => {
  const { Item, Category } = req.catalog;
  const { category_id, search, owned, roulette } = req.query;
  try {
    const where = await catalogFilters(Category, { category_id, search });
    where.owned = owned === 'true';
    if (roulette === 'true') {
      const settings = await rouletteSettings(req);
      if (!settings.rouletteEnabled) return res.sendStatus(404);
      applyRouletteEligibility(where, settings.roulette);
    }
    where.price = { [Op.gte]: 0 };
    const rows = await Item.findAll({
      attributes: ['price', [fn('COUNT', col('Item.id')), 'count']],
      where, group: ['price'], order: [['price', 'ASC']], raw: true
    });
    const prices = rows.map(row => ({ price: Number(row.price), count: Number(row.count) }))
      .filter(row => Number.isFinite(row.price));
    res.set('Cache-Control', 'no-store').json(prices);
  } catch (error) {
    next(error);
  }
});

router.get('/roulette', authorizeRoulettePreview, async (req, res, next) => {
  const { Item, ItemBook, Category } = req.catalog;
  try {
    const { rouletteEnabled, roulette } = await rouletteSettings(req);
    res.set('Cache-Control', 'no-store');
    if (!rouletteEnabled) return res.sendStatus(404);
    const where = await catalogFilters(Category, req.query);
    applyRouletteEligibility(where, roulette);
    const items = await Item.findAll({ attributes: ['id', 'name', 'image'], include: [bookingInclude(ItemBook)], where });
    const guest = readGuest(req);
    res.json(items.map(item => withBookingMetadata(item, guest)));
  } catch (error) {
    next(error);
  }
});

router.get('/featured', async (req, res, next) => {
  const { Item, ItemBook, SiteSettings } = req.catalog;
  try {
    const { featuredEnabled, featuredLimit, featuredIds } = await readSiteSettings(SiteSettings);
    if (!featuredEnabled || !featuredIds.length) return res.json([]);
    const items = await Item.findAll({
      where: { id: featuredIds, owned: false },
      include: [bookingInclude(ItemBook)]
    });
    const byId = new Map(items.map(item => [item.id, item]));
    const featured = featuredIds.map(id => byId.get(id)).filter(Boolean).slice(0, featuredLimit);
    const guest = readGuest(req);
    res.set('Cache-Control', 'no-store').json(featured.map(item => withBookingMetadata(item, guest)));
  } catch (error) {
    next(error);
  }
});

// GET all items with pagination and filters
router.get('/', async (req, res) => {
  const { Item, ItemBook, Category } = req.catalog;
  try {
    const { offset = 0, limit = 20, owned, ids, recent, priceSort, sort } = req.query;
    const where = await catalogFilters(Category, req.query);
    const order = [['id', 'DESC']];
    if (sort !== 'added' || recent === 'true') order.unshift(['last_interest_date', 'DESC']);
    if (priceSort === 'asc' || priceSort === 'desc') {
      order.unshift([col('Item.price'), priceSort === 'asc' ? 'ASC NULLS LAST' : 'DESC NULLS LAST']);
    }
    
    if (ids !== undefined) {
      if (typeof ids !== 'string' || !/^\d+(,\d+)*$/.test(ids)) return res.sendStatus(400);
      const itemIds = ids.split(',').map(Number);
      if (itemIds.length > maxFeaturedIds || !itemIds.every(Number.isSafeInteger)) return res.sendStatus(400);
      where.id = itemIds;
    }

    if (owned !== undefined) {
      where.owned = owned === 'true';
    }
    if (recent === 'true') {
      where.owned = false;
      where.last_interest_date = { [Op.not]: null };
    }
    
    const items = await Item.findAll({
      where,
      include: [bookingInclude(ItemBook)],
      limit: parseInt(limit),
      offset: parseInt(offset),
      order
    });
    
    // Add computed fields
    const guest = readGuest(req);
    res.set('Cache-Control', 'no-store').json(items.map(item => withBookingMetadata(item, guest)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET single item
router.get('/:id', async (req, res) => {
  const { Item, ItemBook } = req.catalog;
  try {
    const guest = readGuest(req);
    const item = await Item.findByPk(req.params.id, {
      include: [bookingInclude(ItemBook)]
    });
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    res.set('Cache-Control', 'no-store').json(withBookingMetadata(item, guest));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST new item
router.post('/', authenticateToken, express.json({ limit: '4mb' }), async (req, res) => {
  const { Item, images } = req.catalog;
  let uploaded;
  try {
    const { imageData, ...body } = req.body;
    if (imageData !== undefined) {
      uploaded = await storeCroppedImage(images, imageData);
      body.image = uploaded;
    } else if (body.image) {
      const localPath = await downloadImage(req, body.image);
      if (localPath) body.image = uploaded = localPath;
    }
    if (req.tenant) validateTenantLinks(body, images);
    const item = await Item.create(body);
    res.status(201).json(item);
  } catch (error) {
    await removeUnusedImage(images, Item, uploaded);
    res.status(400).json({ error: error.message });
  }
});

// BULK create items (accepts single object or array)
router.post('/bulk', authenticateToken, express.json(), async (req, res) => {
  const { Item, Category, images } = req.catalog;
  try {
    const payload = req.body;
    const itemsInput = Array.isArray(payload) ? payload : [payload];
    const created = [];
    const errors = [];

    const allCategories = await Category.findAll();
    const categoryByName = new Map(allCategories.map(c => [c.name.toLowerCase(), c]));

    for (let i = 0; i < itemsInput.length; i++) {
      const raw = itemsInput[i];
      try {
        if (!raw.name) throw new Error('Missing name');

        let categoryId = raw.category_id;
        if (!categoryId) {
          if (raw.category_name) {
            const key = raw.category_name.toLowerCase();
            let cat = categoryByName.get(key);
            if (!cat) {
              cat = await Category.create({ name: raw.category_name, description: raw.category_description || null });
              categoryByName.set(key, cat);
            }
            categoryId = cat.id;
          } else {
            throw new Error('Missing category_id or category_name');
          }
        }

        let imagePath = null;
        if (raw.image) {
          imagePath = await downloadImage(req, raw.image);
        }

        const toCreate = {
          category_id: categoryId,
          name: raw.name,
          description: raw.description || null,
          price: raw.price ?? null,
          link: raw.link || null,
          image: imagePath || null,
          owned: !!raw.owned,
          last_interest_date: raw.last_interest_date || null
        };

        if (req.tenant) validateTenantLinks(toCreate, images);
        const item = await Item.create(toCreate);
        created.push(item);
      } catch (e) {
        errors.push({ index: i, name: raw.name, error: e.message });
      }
    }

    res.status(errors.length ? 207 : 201).json({ created, errors });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/:id/reactivate', authenticateToken, async (req, res, next) => {
  const { sequelize, Item, ItemBook } = req.catalog;
  try {
    const found = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      const item = await Item.findByPk(req.params.id, { transaction });
      if (!item) return false;
      if (item.owned) {
        await ItemBook.destroy({ where: { item_id: item.id }, transaction });
        await item.update({ owned: false, last_interest_date: null }, { transaction });
      }
      return true;
    });
    if (!found) return res.status(404).json({ error: 'Article introuvable.' });
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

// PUT update item
router.put('/:id', authenticateToken, express.json({ limit: '4mb' }), async (req, res) => {
  const { Item, images } = req.catalog;
  let uploaded;
  try {
    const item = await Item.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    const previousImage = item.image;
    const { imageData, ...body } = req.body;
    if (imageData !== undefined) {
      uploaded = await storeCroppedImage(images, imageData);
      body.image = uploaded;
    }
    if (req.tenant) validateTenantLinks(body, images);
    await item.update(body);
    if (previousImage !== item.image) await removeUnusedImage(images, Item, previousImage);
    res.json(item);
  } catch (error) {
    await removeUnusedImage(images, Item, uploaded);
    res.status(400).json({ error: error.message });
  }
});

// DELETE item
router.delete('/:id', authenticateToken, async (req, res) => {
  const { Item, ItemBook, images } = req.catalog;
  try {
    const item = await Item.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    // Delete bookings referencing this item first to satisfy FK constraints
    await ItemBook.destroy({ where: { item_id: item.id } });
    await item.destroy();
    await removeUnusedImage(images, Item, item.image);
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
