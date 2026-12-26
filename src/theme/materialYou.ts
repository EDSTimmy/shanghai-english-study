import {
  Blend,
  Hct,
  MaterialDynamicColors,
  SchemeExpressive,
  SchemeTonalSpot,
  SchemeVibrant,
  argbFromHex,
  blueFromArgb,
  greenFromArgb,
  hexFromArgb,
  redFromArgb,
} from '@material/material-color-utilities';

export type ThemeSeedId = 'cobalt' | 'indigo' | 'teal' | 'emerald' | 'violet' | 'amber' | 'rose';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ThemeStyleVariant = 'tonal_spot' | 'expressive' | 'vibrant';
export type TabAnimationMode = 'slide' | 'fade';

export interface ThemePreference {
  seedId: ThemeSeedId;
  mode: ThemeMode;
  style?: ThemeStyleVariant;
  tabAnimation?: TabAnimationMode;
  /** 历史兼容字段，已忽略 */
  floatingNav?: boolean;
}

export interface ThemeSeedMeta {
  id: ThemeSeedId;
  name: string;
  previewHex: string;
}

export interface ThemeStyleOption {
  value: ThemeStyleVariant;
  label: string;
}

export interface SemanticTokenSet {
  bg: string;
  fg: string;
  border: string;
}

export type SemanticColorName = 'sage' | 'amber' | 'rose' | 'violet' | 'sky';

export interface M3ColorTokens {
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondary: string;
  onSecondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  tertiary: string;
  onTertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;
  surface: string;
  surfaceDim: string;
  surfaceBright: string;
  surfaceContainerLowest: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;
  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  outlineVariant: string;
  error: string;
  onError: string;
  errorContainer: string;
  onErrorContainer: string;
  inverseSurface: string;
  inverseOnSurface: string;
  inversePrimary: string;
  surfaceHex: string;
  semantic: Record<SemanticColorName, SemanticTokenSet>;
}

export const THEME_SEEDS: ThemeSeedMeta[] = [
  { id: 'cobalt', name: '电光钴蓝', previewHex: '#3B82F6' },
  { id: 'indigo', name: '暮靛蓝', previewHex: '#4F46E5' },
  { id: 'teal', name: '青黛绿', previewHex: '#0D9488' },
  { id: 'emerald', name: '翠林绿', previewHex: '#10B981' },
  { id: 'violet', name: '紫晶韵', previewHex: '#7C3AED' },
  { id: 'amber', name: '琥珀暖', previewHex: '#D97706' },
  { id: 'rose', name: '绯樱红', previewHex: '#E11D48' },
];

export const THEME_STYLE_OPTIONS: ThemeStyleOption[] = [
  { value: 'tonal_spot', label: '均衡' },
  { value: 'expressive', label: '灵动' },
  { value: 'vibrant', label: '鲜明' },
];

const VALID_SEED_IDS = new Set<ThemeSeedId>(THEME_SEEDS.map((s) => s.id));
const VALID_STYLE_VARIANTS = new Set<ThemeStyleVariant>(['tonal_spot', 'expressive', 'vibrant']);

const SEMANTIC_BASE_HEX: Record<SemanticColorName, string> = {
  sage: '#2E7D32',
  amber: '#D97706',
  rose: '#DC2626',
  violet: '#7C3AED',
  sky: '#0284C7',
};

const M3_ROLE_CSS_VAR_MAP: ReadonlyArray<[Exclude<keyof M3ColorTokens, 'surfaceHex' | 'semantic'>, string]> = [
  ['primary', '--md-primary'],
  ['onPrimary', '--md-on-primary'],
  ['primaryContainer', '--md-primary-container'],
  ['onPrimaryContainer', '--md-on-primary-container'],
  ['secondary', '--md-secondary'],
  ['onSecondary', '--md-on-secondary'],
  ['secondaryContainer', '--md-secondary-container'],
  ['onSecondaryContainer', '--md-on-secondary-container'],
  ['tertiary', '--md-tertiary'],
  ['onTertiary', '--md-on-tertiary'],
  ['tertiaryContainer', '--md-tertiary-container'],
  ['onTertiaryContainer', '--md-on-tertiary-container'],
  ['surface', '--md-surface'],
  ['surfaceDim', '--md-surface-dim'],
  ['surfaceBright', '--md-surface-bright'],
  ['surfaceContainerLowest', '--md-surface-container-lowest'],
  ['surfaceContainerLow', '--md-surface-container-low'],
  ['surfaceContainer', '--md-surface-container'],
  ['surfaceContainerHigh', '--md-surface-container-high'],
  ['surfaceContainerHighest', '--md-surface-container-highest'],
  ['onSurface', '--md-on-surface'],
  ['onSurfaceVariant', '--md-on-surface-variant'],
  ['outline', '--md-outline'],
  ['outlineVariant', '--md-outline-variant'],
  ['error', '--md-error'],
  ['onError', '--md-on-error'],
  ['errorContainer', '--md-error-container'],
  ['onErrorContainer', '--md-on-error-container'],
  ['inverseSurface', '--md-inverse-surface'],
  ['inverseOnSurface', '--md-inverse-on-surface'],
  ['inversePrimary', '--md-inverse-primary'],
];

const dynamicColors = new MaterialDynamicColors();

function rgbFromArgb(argb: number): string {
  return `${redFromArgb(argb)} ${greenFromArgb(argb)} ${blueFromArgb(argb)}`;
}

function buildSemanticTokenSet(baseHex: string, seedArgb: number, isDark: boolean): SemanticTokenSet {
  const harmonized = Hct.fromInt(Blend.harmonize(argbFromHex(baseHex), seedArgb));
  const hue = harmonized.hue;
  if (isDark) {
    return {
      bg: rgbFromArgb(Hct.from(hue, Math.min(harmonized.chroma, 36), 26).toInt()),
      fg: rgbFromArgb(Hct.from(hue, Math.min(harmonized.chroma, 48), 85).toInt()),
      border: rgbFromArgb(Hct.from(hue, Math.min(harmonized.chroma, 40), 42).toInt()),
    };
  }
  return {
    bg: rgbFromArgb(Hct.from(hue, Math.min(harmonized.chroma, 32), 90).toInt()),
    fg: rgbFromArgb(Hct.from(hue, Math.min(harmonized.chroma, 52), 28).toInt()),
    border: rgbFromArgb(Hct.from(hue, Math.min(harmonized.chroma, 40), 72).toInt()),
  };
}

export function normalizeThemePreference(
  pref?: Omit<Partial<ThemePreference>, 'seedId' | 'mode' | 'style'> & {
    seedId?: string;
    mode?: string;
    style?: string;
  },
): ThemePreference {
  const rawSeed = pref?.seedId === 'sky' ? 'cobalt' : pref?.seedId;
  const seedId: ThemeSeedId =
    rawSeed && VALID_SEED_IDS.has(rawSeed as ThemeSeedId) ? (rawSeed as ThemeSeedId) : 'cobalt';

  const rawMode = pref?.mode === 'amoled' ? 'dark' : pref?.mode;
  const mode: ThemeMode =
    rawMode === 'system' || rawMode === 'light' || rawMode === 'dark' ? rawMode : 'dark';

  const style: ThemeStyleVariant =
    pref?.style && VALID_STYLE_VARIANTS.has(pref.style as ThemeStyleVariant)
      ? (pref.style as ThemeStyleVariant)
      : 'tonal_spot';

  const tabAnimation: TabAnimationMode = pref?.tabAnimation === 'fade' ? 'fade' : 'slide';

  return {
    seedId,
    mode,
    style,
    tabAnimation,
  };
}

export function generateM3ColorTokens(
  seedHex: string,
  isDark: boolean,
  style: ThemeStyleVariant = 'tonal_spot',
): M3ColorTokens {
  const seedArgb = argbFromHex(seedHex);
  const sourceHct = Hct.fromInt(seedArgb);
  const contrastLevel = 0.0;

  const scheme =
    style === 'expressive'
      ? new SchemeExpressive(sourceHct, isDark, contrastLevel)
      : style === 'vibrant'
        ? new SchemeVibrant(sourceHct, isDark, contrastLevel)
        : new SchemeTonalSpot(sourceHct, isDark, contrastLevel);

  const surfaceArgb = dynamicColors.surface().getArgb(scheme);
  let surface = rgbFromArgb(surfaceArgb);
  let surfaceHex = hexFromArgb(surfaceArgb);

  // 显式兜底：浅色绝非纯白，深色绝非纯黑
  if (!isDark && surface === '255 255 255') {
    surface = '249 249 255';
    surfaceHex = '#f9f9ff';
  } else if (isDark && surface === '0 0 0') {
    surface = '17 19 24';
    surfaceHex = '#111318';
  }

  return {
    primary: rgbFromArgb(dynamicColors.primary().getArgb(scheme)),
    onPrimary: rgbFromArgb(dynamicColors.onPrimary().getArgb(scheme)),
    primaryContainer: rgbFromArgb(dynamicColors.primaryContainer().getArgb(scheme)),
    onPrimaryContainer: rgbFromArgb(dynamicColors.onPrimaryContainer().getArgb(scheme)),
    secondary: rgbFromArgb(dynamicColors.secondary().getArgb(scheme)),
    onSecondary: rgbFromArgb(dynamicColors.onSecondary().getArgb(scheme)),
    secondaryContainer: rgbFromArgb(dynamicColors.secondaryContainer().getArgb(scheme)),
    onSecondaryContainer: rgbFromArgb(dynamicColors.onSecondaryContainer().getArgb(scheme)),
    tertiary: rgbFromArgb(dynamicColors.tertiary().getArgb(scheme)),
    onTertiary: rgbFromArgb(dynamicColors.onTertiary().getArgb(scheme)),
    tertiaryContainer: rgbFromArgb(dynamicColors.tertiaryContainer().getArgb(scheme)),
    onTertiaryContainer: rgbFromArgb(dynamicColors.onTertiaryContainer().getArgb(scheme)),
    surface,
    surfaceDim: rgbFromArgb(dynamicColors.surfaceDim().getArgb(scheme)),
    surfaceBright: rgbFromArgb(dynamicColors.surfaceBright().getArgb(scheme)),
    surfaceContainerLowest: rgbFromArgb(dynamicColors.surfaceContainerLowest().getArgb(scheme)),
    surfaceContainerLow: rgbFromArgb(dynamicColors.surfaceContainerLow().getArgb(scheme)),
    surfaceContainer: rgbFromArgb(dynamicColors.surfaceContainer().getArgb(scheme)),
    surfaceContainerHigh: rgbFromArgb(dynamicColors.surfaceContainerHigh().getArgb(scheme)),
    surfaceContainerHighest: rgbFromArgb(dynamicColors.surfaceContainerHighest().getArgb(scheme)),
    onSurface: rgbFromArgb(dynamicColors.onSurface().getArgb(scheme)),
    onSurfaceVariant: rgbFromArgb(dynamicColors.onSurfaceVariant().getArgb(scheme)),
    outline: rgbFromArgb(dynamicColors.outline().getArgb(scheme)),
    outlineVariant: rgbFromArgb(dynamicColors.outlineVariant().getArgb(scheme)),
    error: rgbFromArgb(dynamicColors.error().getArgb(scheme)),
    onError: rgbFromArgb(dynamicColors.onError().getArgb(scheme)),
    errorContainer: rgbFromArgb(dynamicColors.errorContainer().getArgb(scheme)),
    onErrorContainer: rgbFromArgb(dynamicColors.onErrorContainer().getArgb(scheme)),
    inverseSurface: rgbFromArgb(dynamicColors.inverseSurface().getArgb(scheme)),
    inverseOnSurface: rgbFromArgb(dynamicColors.inverseOnSurface().getArgb(scheme)),
    inversePrimary: rgbFromArgb(dynamicColors.inversePrimary().getArgb(scheme)),
    surfaceHex,
    semantic: {
      sage: buildSemanticTokenSet(SEMANTIC_BASE_HEX.sage, seedArgb, isDark),
      amber: buildSemanticTokenSet(SEMANTIC_BASE_HEX.amber, seedArgb, isDark),
      rose: buildSemanticTokenSet(SEMANTIC_BASE_HEX.rose, seedArgb, isDark),
      violet: buildSemanticTokenSet(SEMANTIC_BASE_HEX.violet, seedArgb, isDark),
      sky: buildSemanticTokenSet(SEMANTIC_BASE_HEX.sky, seedArgb, isDark),
    },
  };
}

export function applyMaterialYouTheme(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const norm = normalizeThemePreference(pref);
  const seed = THEME_SEEDS.find((s) => s.id === norm.seedId) ?? THEME_SEEDS[0];

  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = norm.mode === 'system' ? prefersDark : norm.mode === 'dark';

  const tokens = generateM3ColorTokens(seed.previewHex, isDark, norm.style);

  for (const [key, cssVar] of M3_ROLE_CSS_VAR_MAP) {
    root.style.setProperty(cssVar, tokens[key]);
  }

  // 过渡兼容旧表面变量，全部映射到 M3 阶梯表面
  root.style.setProperty('--fl-page-bg', tokens.surface);
  root.style.setProperty('--fl-card-bg', tokens.surfaceContainerLow);
  root.style.setProperty('--fl-block-bg', tokens.surfaceContainer);
  root.style.setProperty('--fl-inset-bg', tokens.surfaceContainerHigh);
  root.style.setProperty(
    '--fl-glass-bg',
    `rgb(${tokens.surfaceContainer} / 0.92)`,
  );
  root.style.setProperty(
    '--fl-glass-border',
    `rgb(${tokens.outlineVariant} / 0.25)`,
  );
  root.style.setProperty(
    '--fl-shadow-e1',
    isDark ? '0 1px 2px rgba(0, 0, 0, 0.24)' : '0 1px 2px rgba(0, 0, 0, 0.06)',
  );
  root.style.setProperty(
    '--fl-shadow-e2',
    isDark ? '0 4px 12px -2px rgba(0, 0, 0, 0.34)' : '0 4px 12px -2px rgba(0, 0, 0, 0.10)',
  );

  for (const name of Object.keys(tokens.semantic) as SemanticColorName[]) {
    const group = tokens.semantic[name];
    root.style.setProperty(`--sem-${name}-bg`, group.bg);
    root.style.setProperty(`--sem-${name}-fg`, group.fg);
    root.style.setProperty(`--sem-${name}-border`, group.border);
  }

  root.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';

  if (typeof window !== 'undefined') {
    (
      window as unknown as {
        EngStudySystemBars?: { setSystemBars: (isLight: boolean, bgHex: string) => void };
      }
    ).EngStudySystemBars?.setSystemBars(!isDark, tokens.surfaceHex);
  }
}
