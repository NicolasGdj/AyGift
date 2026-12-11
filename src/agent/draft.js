import { col, fn, Transaction } from 'sequelize';
import { readSiteSettings } from '../dao/siteSettings.js';
import { removeUnusedImage, storeItemImage } from '../routes/itemImages.js';
import { resolveActions } from './action-registry.js';
import { invalidDraft } from './actions/schema.js';
import { sectionKeys, sectionVersion } from './page-content.js';

async function loadDraftState(catalog, entries, { transaction, images }) {
  const options = { transaction, raw: true };
  const ordered = { ...options, order: [['id', 'ASC']] };
  const needsReservations = entries.some(({ definition }) => definition.requiresReservations);
  const [categories, items, settings, counts] = await Promise.all([
    catalog.Category.findAll(ordered),
    catalog.Item.findAll(ordered),
    readSiteSettings(catalog.SiteSettings, { transaction }),
    needsReservations
      ? catalog.ItemBook.findAll({
        ...options,
        attributes: ['item_id', [fn('COUNT', col('item_id')), 'count']],
        group: ['item_id']
      })
      : []
  ]);
  const categoryById = new Map(categories.map(category => [String(category.id), category]));
  const itemById = new Map(items.map(item => [item.id, item]));
  return {
    categories: categoryById,
    items: itemById,
    settings,
    approving: Boolean(transaction),
    pageSectionVersions: entries.some(({ action }) => action.section?.version)
      ? Object.fromEntries(Object.entries(sectionKeys).map(([page, key]) => [page, settings[key].map(sectionVersion)]))
      : {},
    images,
    reservations: new Map(counts.map(row => [row.item_id, Number(row.count)])),
    findCategory(id) {
      const category = categoryById.get(id);
      if (!category) throw invalidDraft(`Catégorie introuvable (${id}).`);
      return category;
    },
    snapshotItem(id) {
      const item = itemById.get(id);
      if (!item) throw invalidDraft(`Article introuvable (${id}).`);
      return { ...item, categoryName: categoryById.get(String(item.category_id))?.name };
    }
  };
}

async function previewDraft(catalog, entries, options) {
  const draft = await loadDraftState(catalog, entries, options);
  return entries.map(({ action, definition }, index) => ({
    type: definition.type,
    ...definition.preview(action, draft, index)
  }));
}

export async function prepareDraft(catalog, actions, images) {
  const entries = resolveActions(actions);
  const ordered = new Set();
  for (const entry of entries) {
    const ref = entry.action.category;
    if (ref?.startsWith('new:')) {
      const category = entries.find(({ action }) => action.type === 'create_category' && action.ref === ref);
      if (category) ordered.add(category);
    }
    ordered.add(entry);
  }
  const orderedEntries = [...ordered];
  return {
    actions: orderedEntries.map(({ action }) => action),
    previews: await previewDraft(catalog, orderedEntries, { images })
  };
}

export async function applyActions(catalog, actions, expected, images) {
  const entries = resolveActions(actions);
  const obsoleteImages = new Set();
  const savedImages = new Map();
  const cleanup = urls => Promise.all([...urls].map(url => removeUnusedImage(catalog.images, catalog.Item, url)));
  const commitDraft = async transaction => {
    const previews = await previewDraft(catalog, entries, { transaction, images });
    if (JSON.stringify(previews) !== JSON.stringify(expected)) {
      throw Object.assign(new Error('Le catalogue a changé. Actualisez le brouillon avant de le valider.'), { status: 409 });
    }

    const createdCategories = new Map();
    const options = { transaction };
    let settings;
    const context = {
      catalog,
      options,
      createdCategories,
      obsoleteImages,
      renewedAt: new Date(),
      resolveCategoryId: id => createdCategories.get(id) ?? id,
      async resolveImage(ref) {
        const image = images?.get(ref);
        if (!image) return ref;
        if (!savedImages.has(ref)) savedImages.set(ref, await storeItemImage(catalog.images, image));
        return savedImages.get(ref);
      },
      async editSettings() {
        settings ??= await readSiteSettings(catalog.SiteSettings, options);
        return settings;
      }
    };

    for (const [index, { action, definition }] of entries.entries()) {
      await definition.apply(action, previews[index], context);
    }
    if (settings) await catalog.SiteSettings.upsert({ id: 1, settings }, options);
  };
  try {
    await catalog.sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, commitDraft);
  } catch (error) {
    await cleanup(savedImages.values());
    throw error;
  }
  await cleanup(new Set([...obsoleteImages, ...savedImages.values()]));
}
