export const colorLabels = {
  accent: 'Accent', background: 'Fond de page', surface: 'Surface des cartes',
  text: 'Texte', reservation: 'Badge de réservation'
};

const palette = (name, accent, background, surface, text, reservation) => ({
  name, colors: { accent, background, surface, text, reservation }
});

export const legacyDefaultColors = palette('Prune', '#713c58', '#f7f5fa', '#ffffff', '#241c2b', '#21665a').colors;

export const palettes = [
  palette('Azur', '#174fc4', '#eaf2fe', '#ffffff', '#172744', '#234b83'),
  palette('Sauge', '#3d654c', '#edf3ee', '#ffffff', '#21352a', '#365747'),
  palette('Argile', '#98462e', '#fbf0e9', '#fffcf8', '#3b2720', '#833e28'),
  palette('Lagon', '#17636d', '#e9f4f4', '#ffffff', '#16373e', '#235760'),
  palette('Lavande', '#65449b', '#f3effa', '#fffcff', '#2e2444', '#604687'),
  palette('Pétale', '#9b4262', '#fbeef2', '#fffbfc', '#3b2530', '#7e3652'),
  palette('Sable', '#795127', '#f7f0e5', '#fffdf8', '#362c24', '#694925'),
  palette('Ardoise', '#41546c', '#f0f3f7', '#ffffff', '#233043', '#3b5068'),
  palette('Miel', '#795410', '#faf3dd', '#fffdf7', '#392d19', '#6c4a0d'),
  palette('Menthe', '#23694f', '#eaf7f0', '#fbfffc', '#1a382d', '#2a5b47'),
  palette('Pêche', '#9b482c', '#fff1e9', '#fffdfb', '#41291f', '#823c26'),
  palette('Glycine', '#82476f', '#f7edf5', '#fffcfe', '#3c2638', '#703b60')
];

export const styleOptions = {
  typography: { label: 'Titres', values: { modern: 'Moderne', serif: 'Éditoriale', rounded: 'Arrondie', mono: 'Monospace' } },
  sectionAlignment: { label: 'Alignement des titres de section', values: { center: 'Centrés', left: 'À gauche' } },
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
    '--section-align': appearance.sectionAlignment === 'left' ? 'start' : 'center',
    '--section-marker-margin': appearance.sectionAlignment === 'left' ? '0' : 'auto',
    '--card-border': appearance.cards === 'outline' ? 'var(--line)' : 'transparent',
    '--card-shadow': appearance.cards === 'shadow' ? 'var(--shadow)' : 'none',
    ...headingStyles[appearance.typography]
  };
}
