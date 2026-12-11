import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyActions, prepareDraft } from '../agent/draft.js';
import { openCatalog } from '../dao/index.js';
import { readSiteSettings } from '../dao/siteSettings.js';

test('registered actions preview and apply an ordered draft in one transaction', async t => {
  const catalog = await openCatalog(':memory:');
  t.after(() => catalog.sequelize.close());
  catalog.images = { urlPrefix: '/uploads/' };
  const { Category, Item, ItemBook, SiteSettings } = catalog;
  const oldCategory = await Category.create({ name: 'Old category' });
  const moved = await Item.create({ name: 'Move me', category_id: oldCategory.id });
  const deleted = await Item.create({ name: 'Delete me', category_id: oldCategory.id });
  const affected = await Item.create({ name: 'Delete with category', category_id: oldCategory.id });
  await ItemBook.create({ item_id: deleted.id, user: 'Guest' });
  await ItemBook.create({ item_id: affected.id, user: 'Guest' });

  const category = 'new:books';
  const fields = { category, description: null, price: 18, image: null, link: null, owned: false };
  const actions = [
    { type: 'create_category', name: 'Books', description: null, ref: category },
    { type: 'create_item', name: 'New book', ...fields },
    { type: 'move_item', id: moved.id, category },
    { type: 'edit_item', id: moved.id, name: 'Edited book', ...fields },
    { type: 'delete_item', id: deleted.id },
    { type: 'delete_category', id: oldCategory.id },
    { type: 'set_color', key: 'accent', color: '#AABBCC' },
    { type: 'set_page', key: 'rouletteEnabled', enabled: true }
  ];

  await assert.rejects(prepareDraft(catalog, [{ type: 'delete_item', id: deleted.id, force: true }]), { status: 400 });
  await assert.rejects(prepareDraft(catalog, [{ type: 'set_page', key: 'welcome', enabled: true }]), { status: 400 });
  const proposed = [actions[1], actions[2], actions[0], ...actions.slice(3)];
  const { actions: ordered, previews } = await prepareDraft(catalog, proposed);
  assert.deepEqual(ordered, actions);
  assert.deepEqual(previews.map(preview => preview.type), actions.map(action => action.type));
  assert.equal(previews[3].before.categoryName, 'Books');
  assert.equal(previews[4].reservations, 1);
  assert.equal(previews[5].reservations, 1);
  assert.deepEqual(previews[5].affected.map(item => item.id), [affected.id]);
  assert.equal(await Category.count(), 1);
  assert.equal(await Item.count(), 3);
  assert.equal(await SiteSettings.count(), 0);

  SiteSettings.addHook('beforeUpsert', 'failApproval', () => { throw new Error('Settings write failed'); });
  await assert.rejects(applyActions(catalog, actions, previews), /Settings write failed/);
  SiteSettings.removeHook('beforeUpsert', 'failApproval');
  assert.equal(await Category.count(), 1);
  assert.equal(await Item.count(), 3);
  assert.equal(await ItemBook.count(), 2);

  await applyActions(catalog, actions, previews);
  const books = await Category.findOne();
  assert.equal(books.name, 'Books');
  assert.equal(await Category.count(), 1);
  const items = await Item.findAll({ order: [['id', 'ASC']] });
  assert.deepEqual(items.map(item => [item.name, item.category_id]), [
    ['Edited book', books.id],
    ['New book', books.id]
  ]);
  assert.equal(await ItemBook.count(), 0);
  const settings = await readSiteSettings(SiteSettings);
  assert.equal(settings.colors.accent, '#aabbcc');
  assert.equal(settings.rouletteEnabled, true);
});

test('Agent updates the Top 3, renews a wish and reorders categories with approval', async t => {
  const catalog = await openCatalog(':memory:');
  t.after(() => catalog.sequelize.close());
  const { Category, Item, ItemBook, SiteSettings } = catalog;
  const books = await Category.create({ name: 'Books', description: 'Reading' });
  const games = await Category.create({ name: 'Games' });
  const home = await Category.create({ name: 'Home' });
  const [book, cards, lamp, puzzle, owned] = await Item.bulkCreate([
    { name: 'Book', category_id: books.id }, { name: 'Cards', category_id: games.id },
    { name: 'Lamp', category_id: home.id }, { name: 'Puzzle', category_id: games.id },
    { name: 'Trophy', category_id: games.id, owned: true }
  ]);
  await ItemBook.create({ item_id: book.id, user: 'Guest' });
  const settings = await readSiteSettings(SiteSettings);
  settings.categoryOrder = [games.id, books.id];
  settings.featuredIds = [book.id, cards.id, lamp.id, puzzle.id];
  settings.featuredEnabled = true;
  settings.featuredLimit = 5;
  await SiteSettings.create({ id: 1, settings });

  await assert.rejects(prepareDraft(catalog, [{ type: 'set_top_picks', item_ids: [owned.id] }]), { status: 400 });
  await assert.rejects(prepareDraft(catalog, [{ type: 'set_top_picks', item_ids: [book.id, book.id] }]), { status: 400 });
  await assert.rejects(prepareDraft(catalog, [{ type: 'renew_interest', id: owned.id }]), { status: 400 });
  await assert.rejects(prepareDraft(catalog, [{ type: 'move_category', category: String(home.id), position: 4 }]), { status: 400 });
  const { actions, previews } = await prepareDraft(catalog, [
    { type: 'set_top_picks', item_ids: [lamp.id, book.id, cards.id] },
    { type: 'renew_interest', id: book.id },
    { type: 'rename_category', category: String(home.id), name: 'Home & Kitchen' },
    { type: 'move_category', category: String(home.id), position: 1 }
  ]);
  assert.deepEqual(previews[0].before.map(item => item.name), ['Book', 'Cards', 'Lamp']);
  assert.deepEqual(previews[0].after.map(item => item.name), ['Lamp', 'Book', 'Cards']);
  assert.deepEqual(previews[3].after.map(category => category.name), ['Home & Kitchen', 'Games', 'Books']);
  assert.equal((await Category.findByPk(home.id)).name, 'Home');
  assert.equal((await Item.findByPk(book.id)).last_interest_date, null);
  await applyActions(catalog, actions, previews);

  const published = await readSiteSettings(SiteSettings);
  assert.deepEqual(published.featuredIds, [lamp.id, book.id, cards.id, puzzle.id]);
  assert.equal(published.featuredLimit, 5);
  assert.deepEqual(published.categoryOrder, [home.id, games.id, books.id]);
  assert.equal((await Category.findByPk(home.id)).name, 'Home & Kitchen');
  assert.equal((await Category.findByPk(books.id)).description, 'Reading');
  assert((await Item.findByPk(book.id)).last_interest_date instanceof Date);
  assert.equal(await ItemBook.count({ where: { item_id: book.id } }), 1);
});
