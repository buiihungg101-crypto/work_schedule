export const DEFAULT_THEME = 'ocean-tech';

export const THEMES = [
  {
    id: 'ocean-tech',
    name: 'Ocean Tech',
    scheme: 'dark',
    colors: {
      background: '#0B1120',
      surface: '#1E293B',
      text: '#E2E8F0',
      primary: '#22D3EE',
      secondary: '#34D399',
      tertiary: null,
    },
    primaryContrast: '#0B1120',
  },
  {
    id: 'soft-minimal',
    name: 'Soft Minimal',
    scheme: 'light',
    colors: {
      background: '#FAFAF9',
      surface: '#F5F5F4',
      text: '#1C1917',
      primary: '#EA580C',
      secondary: '#0A0A0A',
      tertiary: null,
    },
    primaryContrast: '#1C1917',
  },
  {
    id: 'sunset-coral',
    name: 'Sunset Coral',
    scheme: 'light',
    colors: {
      background: '#FFF7ED',
      surface: '#FFEDD5',
      text: '#431407',
      primary: '#F97316',
      secondary: '#FB7185',
      tertiary: null,
    },
    primaryContrast: '#431407',
  },
  {
    id: 'forest-calm',
    name: 'Forest Calm',
    scheme: 'light',
    colors: {
      background: '#F0FDF4',
      surface: '#DCFCE7',
      text: '#14532D',
      primary: '#16A34A',
      secondary: '#FACC15',
      tertiary: null,
    },
    primaryContrast: '#000000',
  },
  {
    id: 'purple-gradient',
    name: 'Purple Gradient',
    scheme: 'dark',
    colors: {
      background: '#1E1B4B',
      surface: '#312E81',
      text: '#F8FAFC',
      primary: '#A78BFA',
      secondary: '#E879F9',
      tertiary: null,
    },
    primaryContrast: '#1E1B4B',
  },
  {
    id: 'neutral-blue',
    name: 'Neutral + Blue',
    scheme: 'light',
    colors: {
      background: '#FFFFFF',
      surface: '#F8FAFC',
      text: '#0F172A',
      primary: '#2563EB',
      secondary: '#60A5FA',
      tertiary: null,
    },
    primaryContrast: '#FFFFFF',
  },
  {
    id: 'vintage-sepia',
    name: 'Vintage Sepia',
    scheme: 'light',
    colors: {
      background: '#F5EDE0',
      surface: '#D4C4A8',
      text: '#2C1810',
      primary: '#A67C52',
      secondary: '#5C4033',
      tertiary: null,
    },
    primaryContrast: '#2C1810',
  },
  {
    id: 'retro-70s',
    name: 'Retro 70s',
    scheme: 'light',
    colors: {
      background: '#F5F5DC',
      surface: '#3E2723',
      text: '#3E2723',
      primary: '#E8B923',
      secondary: '#D35400',
      tertiary: '#6B8E23',
    },
    primaryContrast: '#3E2723',
  },
  {
    id: 'dusty-rose-vintage',
    name: 'Dusty Rose Vintage',
    scheme: 'light',
    colors: {
      background: '#F5E6CA',
      surface: '#B76E79',
      text: '#4A3F35',
      primary: '#B76E79',
      secondary: '#8A9A5B',
      tertiary: '#6B5B95',
    },
    primaryContrast: '#000000',
  },
];

export function getTheme(themeId) {
  const theme = THEMES.find((candidate) => candidate.id === themeId);
  if (!theme) throw new Error(`Không tìm thấy giao diện "${themeId}".`);
  return theme;
}

export function getCurrentTheme() {
  return getTheme(document.documentElement.dataset.theme || DEFAULT_THEME);
}

export function applyTheme(themeId) {
  const theme = getTheme(themeId);
  const root = document.documentElement;
  const { background, surface: sourceSurface, text, primary, secondary } = theme.colors;
  const tertiary = theme.colors.tertiary ?? secondary;
  // Derived tints keep surfaces and status text readable without changing source palette swatches.
  // Black is a derived neutral CTA ink for Forest Calm and Dusty Rose Vintage.
  // These two supplied surfaces have insufficient contrast with their supplied text colors.
  const surface = theme.id === 'retro-70s'
    ? `color-mix(in srgb, ${background} 92%, ${sourceSurface} 8%)`
    : theme.id === 'dusty-rose-vintage'
      ? `color-mix(in srgb, ${background} 90%, ${sourceSurface} 10%)`
      : sourceSurface;
  const tokens = {
    '--bg': background,
    '--surface': surface,
    '--surface-source': sourceSurface,
    '--text': text,
    '--fg': text,
    '--muted': `color-mix(in srgb, ${text} 82%, ${surface})`,
    '--line': `color-mix(in srgb, ${text} 18%, ${surface})`,
    '--panel': `color-mix(in srgb, ${surface} 72%, ${background})`,
    '--secondary': secondary,
    '--tertiary': tertiary,
    '--primary': primary,
    '--accent': `color-mix(in srgb, ${primary} 25%, ${text} 75%)`,
    '--accent-soft': `color-mix(in srgb, ${primary} 16%, ${surface})`,
    '--primary-contrast': theme.primaryContrast,
    '--good': `color-mix(in srgb, ${secondary} 25%, ${text} 75%)`,
    '--warn': `color-mix(in srgb, ${theme.colors.tertiary ?? primary} 25%, ${text} 75%)`,
    '--bad': `color-mix(in srgb, ${primary} 30%, ${text} 70%)`,
    '--focus': `color-mix(in srgb, ${primary} 25%, transparent)`,
    '--study': `color-mix(in srgb, ${primary} 25%, ${text} 75%)`,
    '--work': `color-mix(in srgb, ${secondary} 25%, ${text} 75%)`,
    '--family': `color-mix(in srgb, ${tertiary} 25%, ${text} 75%)`,
    '--roadmap': `color-mix(in srgb, ${secondary} 25%, ${text} 75%)`,
    '--shadow': theme.scheme === 'dark'
      ? '0 14px 40px rgba(0, 0, 0, 0.4)'
      : '0 14px 40px rgba(0, 0, 0, 0.16)',
  };
  for (const [name, value] of Object.entries(tokens)) {
    root.style.setProperty(name, value);
  }
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.scheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
  return theme;
}
