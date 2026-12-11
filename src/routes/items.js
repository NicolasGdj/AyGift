import express from 'express';
import { Transaction } from 'sequelize';
import { authenticateToken } from '../middleware/auth.js';
import { CatalogInputError, catalogErrorMessage, categoryFields, itemFields, positiveId, respondToCatalogError } from '../catalog/input.js';
import itemQueries from './itemQueries.js';
import { removeUnusedImage, storeCroppedImage } from './itemImages.js';

const router = express.Router();
const parseItem = express.json({ limit: '4mb' });
router.use(itemQueries);

function saveItem(creating) {
  return async (req, res, next) => {
    const { sequelize, Item, images } = req.catalog;
    let uploaded;
    let previousImage;
    try {
      const item = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
        const current = creating ? null : await Item.findByPk(positiveId(req.params.id), { transaction });
        if (!creating && !current) return null;
        const fields = itemFields(req.body, { current });
        if (req.body.imageData !== undefined) {
          uploaded = await storeCroppedImage(images, req.body.imageData);
          fields.image = uploaded;
        }
        previousImage = current?.image;
        return current ? current.update(fields, { transaction }) : Item.create(fields, { transaction });
      });
      if (!item) return res.status(404).json({ error: 'Article introuvable.' });
      if (previousImage !== item.image) await removeUnusedImage(images, Item, previousImage);
      res.status(creating ? 201 : 200).json(item);
    } catch (error) {
      await removeUnusedImage(images, Item, uploaded);
      respondToCatalogError(error, res, next);
    }
  };
}

router.post('/', authenticateToken, parseItem, saveItem(true));
router.put('/:id', authenticateToken, parseItem, saveItem(false));

router.post('/bulk', authenticateToken, express.json(), async (req, res, next) => {
  const { sequelize, Item, Category } = req.catalog;
  const entries = Array.isArray(req.body) ? req.body : [req.body];
  const created = [];
  const errors = [];

  try {
    const categories = await Category.findAll();
    const categoryIds = new Map(categories.map(category => [category.name.toLowerCase(), category.id]));

    for (const [index, raw] of entries.entries()) {
      try {
        const fields = itemFields(raw, { importing: true });
        if (raw.imageData !== undefined) throw new CatalogInputError('Utilisez une URL pour la photo importée.');
        let newCategory;
        // Commit each imported item and its new category together.
        const item = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
          if (!fields.category_id) {
            const category = categoryFields({ name: raw.category_name, description: raw.category_description });
            fields.category_id = categoryIds.get(category.name.toLowerCase());
            if (!fields.category_id) {
              newCategory = await Category.create(category, { transaction });
              fields.category_id = newCategory.id;
            }
          }
          return Item.create(fields, { transaction });
        });
        if (newCategory) categoryIds.set(newCategory.name.toLowerCase(), newCategory.id);
        created.push(item);
      } catch (error) {
        const message = catalogErrorMessage(error);
        if (!message) console.error('Unable to import catalog entry:', error.name);
        errors.push({ index, name: typeof raw?.name === 'string' ? raw.name : undefined,
          error: message || 'Impossible d’importer cet article.' });
      }
    }

    res.status(errors.length ? 207 : 201).json({ created, errors });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/reactivate', authenticateToken, async (req, res, next) => {
  const { sequelize, Item, ItemBook } = req.catalog;
  try {
    const id = positiveId(req.params.id);
    if (!id) return res.sendStatus(404);
    const found = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      const item = await Item.findByPk(id, { transaction });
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

router.delete('/:id', authenticateToken, async (req, res, next) => {
  const { sequelize, Item, ItemBook, images } = req.catalog;
  try {
    const id = positiveId(req.params.id);
    if (!id) return res.sendStatus(404);
    const item = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      const current = await Item.findByPk(id, { transaction });
      if (!current) return null;
      await ItemBook.destroy({ where: { item_id: id }, transaction });
      await current.destroy({ transaction });
      return current;
    });
    if (!item) return res.status(404).json({ error: 'Article introuvable.' });
    await removeUnusedImage(images, Item, item.image);
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

export default router;
