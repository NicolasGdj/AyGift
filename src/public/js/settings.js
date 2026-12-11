import { palettes } from './themes.js';

export const guestTabLabels = {
  home: 'Idées cadeaux',
  owned: 'Déjà possédés',
  profile: 'En savoir plus sur moi',
  avoid: 'Pas pour moi',
  roulette: 'Roulette'
};
export const guestPageVisibility = { profile: 'profileEnabled', avoid: 'avoidEnabled', roulette: 'rouletteEnabled' };

export const adminTabLabels = {
  pages: 'Pages',
  articles: 'Articles',
  owned: 'Déjà possédés',
  categories: 'Catégories',
  featured: 'Mise en avant',
  profile: 'En savoir plus sur moi',
  avoid: 'Pas pour moi',
  welcome: 'Page de connexion',
  appearance: 'Personnalisation',
  roulette: 'Roulette',
  preview: 'Aperçu invité'
};

export const rouletteStyles = { classic: 'Carrousel', spotlight: 'Sous les projecteurs' };
export const rouletteSpeeds = {
  quick: { label: 'Rapide', duration: 2200, tiles: 20 },
  normal: { label: 'Équilibrée', duration: 3800, tiles: 32 },
  slow: { label: 'Suspense', duration: 5200, tiles: 44 }
};
export const maxRouletteButtonLength = 48;

export const defaultSettings = {
  colors: palettes[0].colors,
  appearance: {
    typography: 'modern', corners: 'soft', density: 'balanced', width: 'standard',
    navigation: 'underline', header: 'plain', cards: 'outline', photos: 'landscape', sectionAlignment: 'center',
    monogram: '', footer: '', showGreeting: true
  },
  categoryOrder: [],
  categoryLayout: 'sidebar',
  categoryItemsLayout: 'carousel',
  catalogLayout: 'grid',
  featuredEnabled: false,
  featuredTitle: 'Top # des envies',
  featuredLayout: 'podium',
  featuredLimit: 3,
  featuredIds: [],
  recentLimit: 6,
  recentEnabled: true,
  recentTitle: 'Envies récemment renouvelées',
  sizes: [],
  favoriteColors: [],
  profileEnabled: true,
  profileCategories: [],
  guestTabTitles: {},
  guestTabIntros: {},
  adminTabTitles: {},
  avoidEnabled: false,
  avoidIntro: '',
  avoidGroups: [],
  rouletteEnabled: false,
  roulette: { style: 'classic', speed: 'normal', buttonLabel: '', unreservedOnly: false },
  welcome: {
    siteName: 'AyGift',
    ownerName: '',
    title: '',
    description: 'Des idées cadeaux à retrouver pour la prochaine occasion.',
    guestButton: 'Voir la liste de cadeaux',
    adminButton: 'Accès administrateur',
    loginTitle: 'Connexion admin',
    loginDescription: ''
  }
};

export const maxFeaturedLimit = 30;
export const maxFeaturedTitleLength = 120;
export const maxFeaturedIds = 200;

export function orderedCategories(categories, order) {
  const positions = new Map(order.map((id, index) => [id, index]));
  return [...categories].sort((a, b) =>
    (positions.get(a.id) ?? order.length) - (positions.get(b.id) ?? order.length) || a.id - b.id
  );
}
export const maxPreferenceRows = 30;
export const maxTabTitleLength = 80;
export const maxTabIntroLength = 400;

export function legacyProfileCategories({ sizes, favoriteColors }) {
  const categories = [];
  if (sizes.length) categories.push({
    title: 'Mes tailles', intro: '', blocks: [
      { type: 'table', headers: ['Vêtement ou accessoire', 'Taille'], rows: sizes }
    ]
  });
  if (favoriteColors.length) categories.push({
    title: 'Couleurs préférées', intro: '', blocks: [{ type: 'colors', colors: favoriteColors }]
  });
  return categories;
}

export function publicSiteSettings(settings) {
  const { adminTabTitles, profileCategories, avoidIntro, avoidGroups, sizes, favoriteColors, featuredIds, ...guestDefaults } = defaultSettings;
  const published = Object.fromEntries(Object.keys(guestDefaults).filter(key => Object.hasOwn(settings, key))
    .map(key => [key, settings[key]]));
  if (settings.profileEnabled !== false) published.profileCategories = settings.profileCategories;
  if (settings.avoidEnabled) {
    published.avoidIntro = settings.avoidIntro;
    published.avoidGroups = settings.avoidGroups;
  }
  for (const key of ['guestTabTitles', 'guestTabIntros']) {
    published[key] = Object.fromEntries(Object.entries(settings[key] || {}).filter(([page]) =>
      !Object.hasOwn(guestPageVisibility, page) || settings[guestPageVisibility[page]] !== false));
  }
  return published;
}
