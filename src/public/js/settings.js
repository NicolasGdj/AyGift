import { palettes } from './themes.js';

export const guestTabLabels = {
  home: 'Idées cadeaux',
  owned: 'Déjà possédés',
  profile: 'En savoir plus sur moi',
  avoid: 'Pas pour moi',
  roulette: 'Roulette'
};

export const adminTabLabels = {
  articles: 'Articles',
  owned: 'Déjà possédés',
  categories: 'Catégories',
  featured: 'Mise en avant',
  profile: 'En savoir plus sur moi',
  avoid: 'Pas pour moi',
  welcome: 'Page de connexion',
  appearance: 'Apparence',
  preview: 'Aperçu invité'
};

export const defaultSettings = {
  colors: palettes[0].colors,
  appearance: {
    typography: 'modern', corners: 'soft', density: 'balanced', width: 'standard',
    navigation: 'pills', header: 'plain', cards: 'outline', photos: 'landscape',
    monogram: '', footer: '', showGreeting: true
  },
  categoryOrder: [],
  categoryLayout: 'bar',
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
  profileCategories: [],
  guestTabTitles: {},
  guestTabIntros: {},
  adminTabTitles: {},
  avoidEnabled: false,
  avoidIntro: '',
  avoidGroups: [],
  rouletteEnabled: false,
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
  const { adminTabTitles, avoidIntro, avoidGroups, ...published } = settings;
  if (settings.avoidEnabled) return { ...published, avoidIntro, avoidGroups };
  return published;
}
