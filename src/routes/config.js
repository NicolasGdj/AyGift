import express from 'express';
import { readSiteSettings } from '../dao/siteSettings.js';
import { authenticateToken } from '../middleware/auth.js';
import {
  adminTabLabels, defaultSettings, guestTabLabels, legacyProfileCategories, maxFeaturedIds,
  maxFeaturedLimit, maxFeaturedTitleLength, maxPreferenceRows, maxRouletteButtonLength, maxTabIntroLength, maxTabTitleLength, publicSiteSettings,
  rouletteSpeeds, rouletteStyles
} from '../public/js/settings.js';
import { styleOptions } from '../public/js/themes.js';
import { agentEnabled } from './agent.js';

const router = express.Router();
const validIds = (ids) => Array.isArray(ids) && ids.every(id => Number.isSafeInteger(id) && id > 0);
const colorKeys = Object.keys(defaultSettings.colors);
const welcomeLimits = { siteName: 60, ownerName: 80, title: 120, description: 500, guestButton: 60, adminButton: 60, loginTitle: 120, loginDescription: 500 };
const validText = (value, limit) => typeof value === 'string' && value.length <= limit;
const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const validTitle = (value, limit) => validText(value, limit) && value.trim().length > 0;
const validList = (value, validate) => Array.isArray(value) && value.length <= maxPreferenceRows && value.every(validate);
const validRow = row => row && validTitle(row.label, 60) && validTitle(row.value, 60);
const validColorRow = row => row && validText(row.label, 60) && validColor(row.hex);

function cleanTabText(titles, labels, limit) {
  if (!titles || typeof titles !== 'object' || Array.isArray(titles)) return null;
  const entries = Object.entries(titles);
  if (!entries.every(([key, title]) => Object.hasOwn(labels, key) && validText(title, limit))) return null;
  return Object.fromEntries(entries.map(([key, title]) => [key, title.trim()]).filter(([, title]) => title));
}

function cleanAppearance(submitted, current) {
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) return null;
  if (!Object.keys(submitted).every(key => Object.hasOwn(defaultSettings.appearance, key))) return null;
  const { monogram, footer, showGreeting, ...styles } = { ...current, ...submitted };
  if (!validText(monogram, 8) || !validText(footer, 240) || typeof showGreeting !== 'boolean') return null;
  if (!Object.entries(styleOptions).every(([key, option]) => typeof styles[key] === 'string' && Object.hasOwn(option.values, styles[key]))) return null;
  return { ...styles, monogram: monogram.trim(), footer: footer.trim(), showGreeting };
}

function cleanRoulette(submitted, current) {
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) return null;
  if (!Object.keys(submitted).every(key => Object.hasOwn(defaultSettings.roulette, key))) return null;
  const { style, speed, buttonLabel, unreservedOnly } = { ...current, ...submitted };
  if (typeof style !== 'string' || !Object.hasOwn(rouletteStyles, style) ||
      typeof speed !== 'string' || !Object.hasOwn(rouletteSpeeds, speed) ||
      !validText(buttonLabel, maxRouletteButtonLength) || typeof unreservedOnly !== 'boolean') return null;
  return { style, speed, buttonLabel: buttonLabel.trim(), unreservedOnly };
}

function validProfileBlock(block) {
  switch (block?.type) {
    case 'text': return validTitle(block.text, 1500);
    case 'table':
      return Array.isArray(block.headers) && block.headers.length === 2 &&
        block.headers.every(header => validTitle(header, 60)) && validList(block.rows, validRow);
    case 'carousel': return validText(block.title, 80) && validIds(block.itemIds) && block.itemIds.length <= maxPreferenceRows;
    case 'colors': return validList(block.colors, validColorRow);
    default: return false;
  }
}

function cleanProfileBlock(block) {
  const { type } = block;
  switch (type) {
    case 'text': return { type, text: block.text.trim() };
    case 'table': return { type, headers: block.headers.map(header => header.trim()), rows: block.rows.map(cleanRow) };
    case 'carousel': return { type, title: block.title.trim(), itemIds: [...new Set(block.itemIds)] };
    case 'colors': return { type, colors: block.colors.map(cleanColorRow) };
  }
}

const validBlocks = blocks => validList(blocks, validProfileBlock);

const cleanRow = ({ label, value }) => ({ label: label.trim(), value: value.trim() });
const cleanColorRow = ({ label, hex }) => ({ label: label.trim(), hex: hex.toLowerCase() });

router.get('/', async (req, res, next) => {
  try {
    const settings = publicSiteSettings(await readSiteSettings(req.catalog.SiteSettings));
    res.set('Cache-Control', 'no-store').json({ owner: req.catalog.owner, settings });
  } catch (error) {
    next(error);
  }
});

router.get('/admin', authenticateToken, async (req, res, next) => {
  if (req.user.role !== 'admin') return res.sendStatus(403);
  try {
    res.set('Cache-Control', 'no-store').json({ owner: req.catalog.owner, agentEnabled, settings: await readSiteSettings(req.catalog.SiteSettings) });
  } catch (error) {
    next(error);
  }
});

router.put('/', authenticateToken, express.json({ limit: '256kb' }), async (req, res, next) => {
  if (req.user.role !== 'admin') return res.sendStatus(403);
  const { colors: submittedColors, categoryOrder, categoryLayout, catalogLayout, featuredEnabled, featuredLimit, featuredIds } = req.body || {};
  const { SiteSettings } = req.catalog;
  const current = await readSiteSettings(SiteSettings, { migrateProfile: false }).catch(next);
  if (!current) return;
  const colors = { reservation: current.colors.reservation, ...submittedColors };
  const {
    recentLimit = current.recentLimit, recentEnabled = current.recentEnabled, recentTitle = current.recentTitle,
    welcome = current.welcome, sizes = current.sizes,
    categoryItemsLayout = current.categoryItemsLayout, featuredLayout = current.featuredLayout,
    featuredTitle = current.featuredTitle,
    favoriteColors = current.favoriteColors, avoidEnabled = current.avoidEnabled, avoidIntro = current.avoidIntro,
    avoidGroups = current.avoidGroups, rouletteEnabled = current.rouletteEnabled,
    roulette: submittedRoulette = current.roulette,
    guestTabTitles = current.guestTabTitles, adminTabTitles = current.adminTabTitles, guestTabIntros = current.guestTabIntros,
    appearance: submittedAppearance = current.appearance,
    profileCategories = current.profileCategories ?? undefined
  } = req.body || {};
  const guestTitles = cleanTabText(guestTabTitles, guestTabLabels, maxTabTitleLength);
  const adminTitles = cleanTabText(adminTabTitles, adminTabLabels, maxTabTitleLength);
  const guestIntros = cleanTabText(guestTabIntros, guestTabLabels, maxTabIntroLength);
  const appearance = cleanAppearance(submittedAppearance, current.appearance);
  const roulette = cleanRoulette(submittedRoulette, current.roulette);
  if (!appearance || !roulette || !guestIntros || !colorKeys.every(key => validColor(colors[key])) ||
      !validIds(categoryOrder) || !['bar', 'sidebar'].includes(categoryLayout) ||
      !['carousel', 'grid', 'list'].includes(categoryItemsLayout) || !['podium', 'classic'].includes(featuredLayout) ||
      !['grid', 'list'].includes(catalogLayout) || typeof featuredEnabled !== 'boolean' ||
      !validText(featuredTitle, maxFeaturedTitleLength) ||
      !Number.isInteger(featuredLimit) || featuredLimit < 1 || featuredLimit > maxFeaturedLimit ||
      !validIds(featuredIds) || featuredIds.length > maxFeaturedIds ||
      !Number.isInteger(recentLimit) || recentLimit < 1 || recentLimit > maxFeaturedLimit ||
      typeof recentEnabled !== 'boolean' || !validText(recentTitle, maxFeaturedTitleLength) ||
      !welcome || !Object.entries(welcomeLimits).every(([key, max]) => validText(welcome[key], max)) ||
      !welcome.siteName.trim() || !welcome.guestButton.trim() || !welcome.adminButton.trim() || !welcome.loginTitle.trim() ||
      !validList(sizes, validRow) || !validList(favoriteColors, validColorRow) || !guestTitles || !adminTitles ||
      (profileCategories !== undefined && !validList(profileCategories, category => category && validTitle(category.title, 80) &&
        validText(category.intro, 1500) && validBlocks(category.blocks))) ||
      typeof avoidEnabled !== 'boolean' || !validText(avoidIntro, 500) ||
      !Array.isArray(avoidGroups) || avoidGroups.length > maxPreferenceRows ||
      !avoidGroups.every(group => group && validText(group.title, 80) && group.title.trim() &&
        validText(group.description, 500) && validText(group.examples, 800) &&
        (group.blocks === undefined || validBlocks(group.blocks))) ||
      typeof rouletteEnabled !== 'boolean') {
    return res.status(400).json({ error: 'Réglages invalides.' });
  }

  const settings = {
    colors: Object.fromEntries(colorKeys.map(key => [key, colors[key].toLowerCase()])),
    appearance,
    categoryOrder: [...new Set(categoryOrder)],
    categoryLayout,
    categoryItemsLayout,
    catalogLayout,
    featuredEnabled,
    featuredTitle: featuredTitle.trim() || defaultSettings.featuredTitle,
    featuredLayout,
    featuredLimit,
    featuredIds: [...new Set(featuredIds)],
    recentLimit,
    recentEnabled,
    recentTitle: recentTitle.trim() || defaultSettings.recentTitle,
    sizes: sizes.map(cleanRow),
    favoriteColors: favoriteColors.map(cleanColorRow),
    guestTabTitles: guestTitles,
    guestTabIntros: guestIntros,
    adminTabTitles: adminTitles,
    avoidEnabled,
    avoidIntro: avoidIntro.trim(),
    avoidGroups: avoidGroups.map(({ title, description, examples, blocks }) => ({
      title: title.trim(), description: description.trim(), examples: examples.trim(),
      ...(blocks?.length ? { blocks: blocks.map(cleanProfileBlock) } : {})
    })),
    rouletteEnabled,
    roulette,
    welcome: Object.fromEntries(Object.keys(welcomeLimits).map(key => [key, welcome[key].trim()]))
  };
  settings.profileCategories = profileCategories?.map(({ title, intro, blocks }) => ({
    title: title.trim(), intro: intro.trim(), blocks: blocks.map(cleanProfileBlock)
  })) ?? legacyProfileCategories(settings);
  try {
    await SiteSettings.upsert({ id: 1, settings });
    res.json({ settings });
  } catch (error) {
    next(error);
  }
});

export default router;
