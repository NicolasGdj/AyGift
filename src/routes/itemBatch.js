import express from 'express';
import { Transaction } from 'sequelize';
import { authenticateToken } from '../middleware/auth.js';
import { CatalogInputError, catalogErrorMessage, categoryFields, httpUrl, itemFields, positiveId, respondToCatalogError } from '../catalog/input.js';
import { deleteCatalogItems } from '../catalog/item-deletion.js';
import { removeUnusedImage } from './itemImages.js';

const router = express.Router();
const parseSelection = express.json({ limit: '1mb' });
const missingSelection = { error: 'Au moins un article a disparu de la sélection. Actualisez la liste.' };

function selectionIds(body) {
  if (!Array.isArray(body?.ids) || !body.ids.length) throw new CatalogInputError('Sélectionnez des articles.');
  const ids = body.ids.map(positiveId);
  if (ids.includes(null)) throw new CatalogInputError('La sélection contient un identifiant invalide.');
  return [...new Set(ids)];
}

router.post('/export', authenticateToken, parseSelection, async (req, res, next) => {
  try {
    const ids = selectionIds(req.body);
    const rows = await req.catalog.Item.findAll({
      where: { id: ids },
      attributes: ['id', 'name', 'description', 'price', 'link', 'image', 'owned', 'last_interest_date'],
      include: { association: 'category', attributes: ['name', 'description'] }
    });
    if (rows.length !== ids.length) return res.status(404).json(missingSelection);
    const byId = new Map(rows.map(row => [row.id, row]));
    const entries = ids.map(id => {
      const { name, category, description, price, link, image, owned, last_interest_date } = byId.get(id);
      return {
        id, name, categoryName: category?.name ?? null, categoryDescription: category?.description ?? null,
        description, price: price == null ? null : Number(price), link: httpUrl(link), image, owned: Boolean(owned), last_interest_date
      };
    });
    res.attachment('aygift-articles.json').json(entries);
  } catch (error) {
    respondToCatalogError(error, res, next);
  }
});

async function importItem({ sequelize, Item, Category, images }, raw) {
  if (raw?.imageData !== undefined) throw new CatalogInputError('Utilisez une URL pour la photo importée.');
  const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
    const options = { transaction };
    let current;
    if (raw && Object.hasOwn(raw, 'id')) {
      const id = positiveId(raw.id);
      if (!id) throw new CatalogInputError('L’identifiant de l’article est invalide.');
      current = await Item.findByPk(id, options);
      if (!current) throw new CatalogInputError('Cet identifiant ne correspond à aucun article du catalogue.');
    }
    const categoryByName = raw && Object.hasOwn(raw, 'categoryName');
    const legacyCategory = raw && !Object.hasOwn(raw, 'category_id') && Object.hasOwn(raw, 'category_name');
    const image = raw?.image;
    const localImage = typeof image === 'string' && image !== current?.image && image.startsWith(images.urlPrefix);
    const knownImage = localImage && await Item.count({ where: { image }, transaction }) ? image : null;
    const fields = itemFields(raw, { current, importing: true, categoryByName, knownImage });
    if (categoryByName || legacyCategory || (!current && !fields.category_id)) {
      const category = categoryFields({
        name: categoryByName ? raw.categoryName : raw.category_name,
        description: Object.hasOwn(raw, 'categoryDescription') ? raw.categoryDescription : raw.category_description
      });
      const categories = await Category.findAll({ attributes: ['id', 'name'], transaction });
      const matched = categories.find(entry => entry.name === category.name) ??
        categories.find(entry => entry.name.toLowerCase() === category.name.toLowerCase());
      fields.category_id = (matched || await Category.create(category, options)).id;
    }
    const previousImage = current?.image;
    const item = current ? await current.update(fields, options) : await Item.create(fields, options);
    return { item, updated: Boolean(current), previousImage };
  });
  if (result.previousImage !== result.item.image) await removeUnusedImage(images, Item, result.previousImage);
  return result;
}

router.post('/bulk', authenticateToken, express.json({ limit: '8mb' }), async (req, res) => {
  const entries = Array.isArray(req.body) ? req.body : [req.body];
  const created = [];
  const updated = [];
  const errors = [];
  for (const [index, raw] of entries.entries()) {
    try {
      const result = await importItem(req.catalog, raw);
      (result.updated ? updated : created).push(result.item);
    } catch (error) {
      const message = catalogErrorMessage(error);
      if (!message) console.error('Unable to import catalog entry:', error.name);
      errors.push({ index, name: typeof raw?.name === 'string' ? raw.name : undefined,
        error: message || 'Impossible d’importer cet article.' });
    }
  }
  res.status(errors.length ? 207 : created.length ? 201 : 200).json({ created, updated, errors });
});

router.patch('/bulk', authenticateToken, parseSelection, async (req, res, next) => {
  const { sequelize, Item, Category } = req.catalog;
  try {
    const ids = selectionIds(req.body);
    const categoryId = positiveId(req.body.category_id);
    const changed = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      if (!categoryId || !await Category.findByPk(categoryId, { transaction })) {
        throw new CatalogInputError('Choisissez une catégorie existante.');
      }
      const where = { id: ids };
      if (await Item.count({ where, transaction }) !== ids.length) return false;
      await Item.update({ category_id: categoryId }, { where, transaction });
      return true;
    });
    if (!changed) return res.status(404).json(missingSelection);
    res.sendStatus(204);
  } catch (error) {
    respondToCatalogError(error, res, next);
  }
});

router.delete('/bulk', authenticateToken, parseSelection, async (req, res, next) => {
  try {
    if (!await deleteCatalogItems(req.catalog, selectionIds(req.body))) return res.status(404).json(missingSelection);
    res.sendStatus(204);
  } catch (error) {
    respondToCatalogError(error, res, next);
  }
});

export default router;
