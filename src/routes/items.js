import express from 'express';
import { Transaction } from 'sequelize';
import { authenticateToken } from '../middleware/auth.js';
import { itemFields, positiveId, respondToCatalogError } from '../catalog/input.js';
import { deleteCatalogItems } from '../catalog/item-deletion.js';
import itemBatch from './itemBatch.js';
import itemQueries from './itemQueries.js';
import { removeUnusedImage, storeCroppedImage } from './itemImages.js';

const router = express.Router();
const parseItem = express.json({ limit: '4mb' });
router.use(itemQueries);
router.use(itemBatch);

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
  try {
    const id = positiveId(req.params.id);
    if (!id) return res.sendStatus(404);
    if (!await deleteCatalogItems(req.catalog, [id])) return res.status(404).json({ error: 'Article introuvable.' });
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

export default router;
