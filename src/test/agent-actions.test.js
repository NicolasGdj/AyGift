import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyActions, prepareDraft } from '../agent/draft.js';
import { executeTool } from '../agent/tools.js';
import { openCatalog } from '../dao/index.js';
import { readSiteSettings } from '../dao/siteSettings.js';
import { publicSiteSettings } from '../public/js/settings.js';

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
  const { actions: ordered, previews } = await prepareDraft({ Category, Item, SiteSettings }, proposed);
  assert.deepEqual(ordered, actions);
  assert.deepEqual(previews.map(preview => preview.type), actions.map(action => action.type));
  assert.equal(previews[3].before.categoryName, 'Books');
  assert.equal(Object.hasOwn(previews[4], 'reservations'), false);
  assert.equal(Object.hasOwn(previews[5], 'reservations'), false);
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

test('Agent reads hidden pages, reviews typed content and publishes only the approved changes', async t => {
  const catalog = await openCatalog(':memory:');
  const otherCatalog = await openCatalog(':memory:');
  t.after(() => Promise.all([catalog.sequelize.close(), otherCatalog.sequelize.close()]));
  const { Category, Item, SiteSettings } = catalog;
  const category = await Category.create({ name: 'Books' });
  const book = await Item.create({ name: 'Novel', category_id: category.id, owned: true });
  const originalTable = { type: 'table', headers: ['Article', 'Taille'], rows: [{ label: 'Chaussures', value: '42' }] };
  const settings = await readSiteSettings(SiteSettings);
  settings.sizes = originalTable.rows;
  delete settings.profileCategories;
  settings.avoidGroups = [{ title: 'Objets lourds', description: 'Petits formats', examples: 'Mobilier' }];
  settings.avoidEnabled = false;
  await SiteSettings.create({ id: 1, settings });

  const steps = [];
  const read = async (target, page, section = null, block = null) => {
    const result = await executeTool({ name: 'read_page', arguments: JSON.stringify({ page, section, block }) },
      { catalog: target, progress: status => steps.push(status) }, value => value);
    return result.output;
  };
  const profile = await read(catalog, 'profile', 1, 1);
  assert.deepEqual(profile.block.rows, originalTable.rows);
  assert.match(steps.at(-1), /En savoir plus sur moi.*Mes tailles.*tableau/);
  assert.equal((await read(catalog, 'profile')).visible, true);
  const avoid = await read(catalog, 'avoid', 1);
  assert.equal(avoid.examples, 'Mobilier');
  assert.equal((await read(catalog, 'avoid')).visible, false);
  assert.deepEqual((await read(otherCatalog, 'avoid')).sections, []);
  await prepareDraft(otherCatalog, [
    { type: 'edit_page_section', page: 'avoid', section: null, title: 'Brouillon', intro: null, examples: null, blocks: null },
    { type: 'set_page_copy', field: 'profile_intro', value: 'Brouillon' }
  ]);
  assert.deepEqual((await read(otherCatalog, 'avoid')).sections, []);
  assert.equal((await read(otherCatalog, 'profile')).copy.profile_intro, '');

  const rows = [{ label: 'Pull', value: ' M ' }];
  const replace = await prepareDraft(catalog, [{
    type: 'edit_page_block', page: 'profile', section: profile.section, position: 1, block: { ...profile.block, rows }
  }]);
  assert.deepEqual(replace.previews[0].removedRows, originalTable.rows);
  const actions = [
    { type: 'append_table_rows', page: 'profile', section: profile.section, position: 1, rows },
    { type: 'edit_page_section', page: 'avoid', section: avoid.section, title: 'Objets encombrants', intro: null, examples: null, blocks: null },
    { type: 'edit_page_block', page: 'avoid', section: avoid.section, position: null, block: originalTable },
    { type: 'edit_page_section', page: 'profile', section: null, title: 'Mes favoris', intro: null, examples: null,
      blocks: [{ type: 'text', text: 'Romans policiers' }, { type: 'colors', colors: [{ label: 'Bleu', hex: '#FFFFFF' }] },
        { type: 'carousel', title: 'Lectures', itemIds: [book.id] }] },
    { type: 'set_page_copy', field: 'roulette_button', value: ' Tirer un cadeau ' }
  ];
  await assert.rejects(prepareDraft(catalog, [{ ...actions[4], field: 'adminTabTitles' }]), { status: 400 });
  await assert.rejects(prepareDraft(catalog, [{
    type: 'edit_page_block', page: 'profile', section: profile.section, position: 1,
    block: { type: 'carousel', title: '', itemIds: [999] }
  }]), { status: 400 });
  await assert.rejects(prepareDraft(catalog, [{ ...actions[0], rows: [] }]), { status: 400 });
  await assert.rejects(prepareDraft(catalog, [{ ...actions[0], rows: Array(30).fill(rows[0]) }]), { status: 400 });
  const proposed = await prepareDraft(catalog, actions);
  assert.deepEqual(proposed.previews[0].before.rows, originalTable.rows);
  assert.equal(proposed.previews[0].after.rows[1].value, 'M');
  assert.equal(proposed.previews[2].sectionTitle, 'Objets encombrants');
  assert.deepEqual(proposed.previews[3].items, [{ id: book.id, name: 'Novel' }]);
  assert.equal((await read(catalog, 'profile', 1, 1)).block.rows.length, 1);
  assert.equal((await read(catalog, 'avoid')).sections[0].title, 'Objets lourds');

  const record = await SiteSettings.findByPk(1);
  await record.update({ settings: { ...settings, roulette: { ...settings.roulette, speed: 'quick' } } });
  await applyActions(catalog, proposed.actions, proposed.previews);
  const saved = await readSiteSettings(SiteSettings);
  assert.equal(saved.roulette.speed, 'quick');
  assert.equal(saved.roulette.buttonLabel, 'Tirer un cadeau');
  assert.equal(saved.avoidEnabled, false);
  assert.equal(saved.profileCategories[0].blocks[0].rows[1].value, 'M');
  assert.deepEqual(saved.profileCategories[0].blocks[0].rows.slice(0, 1), originalTable.rows);
  assert.deepEqual(saved.profileCategories[0].blocks[0].headers, profile.block.headers);
  assert.equal(saved.profileCategories[1].blocks[1].colors[0].hex, '#ffffff');
  assert.deepEqual(saved.avoidGroups[0], {
    title: 'Objets encombrants', description: 'Petits formats', examples: 'Mobilier', blocks: [originalTable]
  });
  assert.deepEqual((await read(otherCatalog, 'profile')).sections, []);
  await assert.rejects(applyActions(catalog, proposed.actions, proposed.previews), { status: 409 });
  await assert.rejects(prepareDraft(catalog, [actions[0]]), { status: 400 });

  const visibility = await prepareDraft(catalog, [
    { type: 'set_page', key: 'profileEnabled', enabled: false },
    { type: 'set_page', key: 'avoidEnabled', enabled: true }
  ]);
  assert.equal(visibility.previews[0].before, true);
  assert.equal((await read(catalog, 'profile')).visible, true);
  await applyActions(catalog, visibility.actions, visibility.previews);
  const hidden = await readSiteSettings(SiteSettings);
  assert.equal(publicSiteSettings(hidden).profileCategories, undefined);
  assert.deepEqual(publicSiteSettings(hidden).avoidGroups, saved.avoidGroups);
  assert.deepEqual((await read(catalog, 'profile', 1, 1)).block.rows, saved.profileCategories[0].blocks[0].rows);
  assert.equal((await read(otherCatalog, 'profile')).visible, true);

  const restore = await prepareDraft(catalog, [{ type: 'set_page', key: 'profileEnabled', enabled: true }]);
  await applyActions(catalog, restore.actions, restore.previews);
  assert.deepEqual(publicSiteSettings(await readSiteSettings(SiteSettings)).profileCategories, saved.profileCategories);
});
