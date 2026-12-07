export const colorLabels = {
  accent: 'Accent', background: 'Fond de page', surface: 'Surface des cartes',
  text: 'Texte', reservation: 'Badge de réservation'
};

const palette = (name, accent, background, surface, text, reservation) => ({
  name, colors: { accent, background, surface, text, reservation }
});

export const palettes = [
  palette('Prune', '#713c58', '#f7f5fa', '#ffffff', '#241c2b', '#21665a'),
  palette('Sauge', '#3f654b', '#edf3ee', '#fffefa', '#1d3025', '#335e57'),
  palette('Terracotta', '#9c4937', '#faf0e8', '#fffaf5', '#3b2720', '#52694a'),
  palette('Océan', '#236384', '#eaf3f8', '#fafdff', '#173243', '#1a6a64'),
  palette('Lavande', '#655089', '#f3eef9', '#fffcff', '#2c2340', '#54548b'),
  palette('Pétale', '#963e61', '#fbeef2', '#fffbfc', '#3c2030', '#566849'),
  palette('Sable', '#815025', '#f5eee2', '#fffdf8', '#35291e', '#536342'),
  palette('Encre', '#384553', '#f0f3f5', '#ffffff', '#212b33', '#34665e'),
  palette('Minuit', '#9db9fb', '#141b2a', '#202a3d', '#eff3fa', '#8ad4c4'),
  palette('Forêt nocturne', '#a8d58f', '#17221c', '#24332a', '#edf5e9', '#e6bb83')
];

export const styleOptions = {
  typography: { label: 'Titres', values: { modern: 'Moderne', serif: 'Éditoriale', rounded: 'Arrondie', mono: 'Monospace' } },
  corners: { label: 'Angles', values: { subtle: 'Discrets', soft: 'Arrondis', round: 'Très arrondis' } },
  density: { label: 'Espacement', values: { compact: 'Compact', balanced: 'Équilibré', airy: 'Aéré' } },
  width: { label: 'Largeur de page', values: { narrow: 'Resserrée', standard: 'Standard', wide: 'Large' } },
  navigation: { label: 'Onglets invités', values: { pills: 'Pastilles', underline: 'Soulignés' } },
  header: { label: 'En-tête', values: { plain: 'Sur fond uni', tinted: 'Teinté' } },
  cards: { label: 'Cartes d’article', values: { outline: 'Avec contour', shadow: 'Avec ombre', flat: 'Épurées' } },
  photos: { label: 'Format des photos', values: { landscape: 'Paysage', square: 'Carré', portrait: 'Portrait' } }
};

const headingStyles = {
  modern: { '--heading-font': '"Segoe UI", system-ui, sans-serif', '--heading-tracking': '-.05em' },
  serif: { '--heading-font': 'Georgia, Cambria, serif', '--heading-tracking': '-.035em' },
  rounded: { '--heading-font': '"Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif', '--heading-tracking': '-.035em' },
  mono: { '--heading-font': 'ui-monospace, Consolas, monospace', '--heading-tracking': '-.055em' }
};
const cornerSizes = { subtle: '.4rem', soft: '1rem', round: '1.6rem' };
const densitySizes = { compact: '.7rem', balanced: '1rem', airy: '1.35rem' };
const pageWidths = { narrow: '58rem', standard: '76rem', wide: '92rem' };
const photoRatios = { landscape: '4 / 3', square: '1', portrait: '4 / 5' };

function luminance(color) {
  const [r, g, b] = color.slice(1).match(/../g).map(channel => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastingText(color) {
  return luminance(color) > 0.179 ? '#000000' : '#ffffff';
}

export function hasLowContrast(colors) {
  const text = luminance(colors.text);
  return [colors.background, colors.surface].some(color => {
    const background = luminance(color);
    return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05) < 4.5;
  });
}

export function themeStyles(colors, appearance) {
  return {
    'color-scheme': luminance(colors.surface) < 0.179 ? 'dark' : 'light',
    '--accent': colors.accent,
    '--background': colors.background,
    '--surface': colors.surface,
    '--text': colors.text,
    '--on-accent': contrastingText(colors.accent),
    '--reservation': colors.reservation,
    '--on-reservation': contrastingText(colors.reservation),
    '--radius': cornerSizes[appearance.corners],
    '--space': densitySizes[appearance.density],
    '--page-width': pageWidths[appearance.width],
    '--photo-ratio': photoRatios[appearance.photos],
    '--card-border': appearance.cards === 'outline' ? 'var(--line)' : 'transparent',
    '--card-shadow': appearance.cards === 'shadow' ? 'var(--shadow)' : 'none',
    ...headingStyles[appearance.typography]
  };
}
