import express from 'express';
import { Transaction } from 'sequelize';
import { categoryFields, positiveId, respondToCatalogError } from '../catalog/input.js';
import { authenticateToken } from '../middleware/auth.js';
import { removeUnusedImage } from './itemImages.js';

const router = express.Router();
const publicFields = ['id', 'name', 'description'];

router.get('/', async (req, res, next) => {
  try {
    res.json(await req.catalog.Category.findAll({ attributes: publicFields }));
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const category = await req.catalog.Category.findByPk(positiveId(req.params.id), { attributes: publicFields });
    if (!category) return res.sendStatus(404);
    res.json(category);
  } catch (error) {
    next(error);
  }
});

router.post('/', authenticateToken, async (req, res, next) => {
  try {
    const category = await req.catalog.Category.create(categoryFields(req.body));
    res.status(201).json(category);
  } catch (error) {
    respondToCatalogError(error, res, next);
  }
});

router.put('/:id', authenticateToken, async (req, res, next) => {
  try {
    const category = await req.catalog.Category.findByPk(positiveId(req.params.id));
    if (!category) return res.sendStatus(404);
    res.json(await category.update(categoryFields(req.body, true)));
  } catch (error) {
    respondToCatalogError(error, res, next);
  }
});

router.delete('/:id', authenticateToken, async (req, res, next) => {
  const { sequelize, Category, Item, ItemBook, images } = req.catalog;
  try {
    const id = positiveId(req.params.id);
    if (!id) return res.sendStatus(404);
    const items = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      const category = await Category.findByPk(id, { transaction });
      if (!category) return null;
      const items = await Item.findAll({ attributes: ['id', 'image'], where: { category_id: id }, transaction });
      if (items.length) {
        await ItemBook.destroy({ where: { item_id: items.map(item => item.id) }, transaction });
        await Item.destroy({ where: { category_id: id }, transaction });
      }
      await category.destroy({ transaction });
      return items;
    });
    if (!items) return res.sendStatus(404);
    await Promise.all(items.map(item => removeUnusedImage(images, Item, item.image)));
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

export default router;
