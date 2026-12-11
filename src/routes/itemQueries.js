import express from 'express';
import { col, fn, literal, Op } from 'sequelize';
import { catalogFilters } from '../dao/catalogFilters.js';
import { readSiteSettings } from '../dao/siteSettings.js';
import { maxFeaturedIds } from '../public/js/settings.js';
import { httpUrl, positiveId, respondToCatalogError } from '../catalog/input.js';
import { authenticateToken } from '../middleware/auth.js';
import { ownsBooking, readGuest } from '../middleware/guest.js';

const router = express.Router();

const bookingInclude = model => ({ model, as: 'bookings', attributes: ['user'] });

function withBookingMetadata(item, guest) {
  const { bookings, createdAt, updatedAt, ...data } = item.toJSON();
  // Historical links may contain values that current write validation rejects.
  if ('link' in data) data.link = httpUrl(data.link);
  data.booking_count = bookings.length;
  data.user_interested = bookings.some(booking => ownsBooking(guest, booking.user));
  return data;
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

router.get('/', async (req, res, next) => {
  const { Item, ItemBook, Category } = req.catalog;
  try {
    const { offset = 0, limit = 20, owned, ids, recent, priceSort, sort } = req.query;
    const pageSize = positiveId(limit);
    const start = offset === 0 || offset === '0' ? 0 : positiveId(offset);
    if (!pageSize || pageSize > maxFeaturedIds || start === null) return res.sendStatus(400);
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
      limit: pageSize,
      offset: start,
      order
    });
    
    const guest = readGuest(req);
    res.set('Cache-Control', 'no-store').json(items.map(item => withBookingMetadata(item, guest)));
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  const { Item, ItemBook } = req.catalog;
  try {
    const guest = readGuest(req);
    const id = positiveId(req.params.id);
    if (!id) return res.sendStatus(404);
    const item = await Item.findByPk(id, {
      include: [bookingInclude(ItemBook)]
    });
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    res.set('Cache-Control', 'no-store').json(withBookingMetadata(item, guest));
  } catch (error) {
    next(error);
  }
});

router.use((error, _req, res, next) => respondToCatalogError(error, res, next));

export default router;
