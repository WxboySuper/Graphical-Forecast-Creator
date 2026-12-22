/**
 * Semantic hover contrast tests. Renders the shared Button and Badge class
 * strings so hover fills resolve through Tailwind tokens with solid, readable
 * backgrounds in both light and dark themes.
 */
import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import { buttonVariants } from './button';
import { Badge } from './badge';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const WCAG_AA_NORMAL_TEXT = 4.5;

interface TailwindColor {
  DEFAULT?: string;
  foreground?: string;
  hover?: string;
  [key: string]: string | undefined;
}

interface TailwindCompatConfig {
  theme: {
    extend: {
      colors: Record<string, string | TailwindColor>;
    };
  };
}

type TokenMap = Record<string, string>;

interface CssTokenQuery {
  css: string;
  selector: ':root' | '.dark-mode';
}

interface ColorPair {
  fgHex: string;
  bgHex: string;
}

interface TokenResolutionQuery {
  value: string;
  tokenMap: TokenMap;
  depth?: number;
}

interface ColorGroupEntry {
  name: string;
  value: string | TailwindColor;
}

interface UtilityColorQuery {
  tokens: string[];
  prefix: string;
  map: TokenMap;
}

interface HoverTextQuery {
  classes: string;
  map: TokenMap;
}

interface HoverContrastTarget {
  component: string;
  variant: string;
  classes: string;
  tokens: TokenMap;
}

interface HoverBgResult {
  bgName?: string;
  error?: string;
}

function parseCssCustomProperties({ css, selector }: CssTokenQuery): TokenMap {
  const tokens: TokenMap = {};
  const escapedSelector = selector.replace('.', '\\.');
  const blockPattern = new RegExp(`(?:^|\\n)\\s*${escapedSelector}\\s*\\{([^}]*)\\}`, 'g');
  const combinedBodies = Array.from(css.matchAll(blockPattern), (match) => match[1]).join('\n');

  for (const match of combinedBodies.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    tokens[match[1].trim()] = match[2].trim();
  }

  return tokens;
}

function normalizeHex(color: string): string {
  const trimmed = color.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  if (/^#[0-9a-f]{6}$/.test(trimmed)) {
    return trimmed;
  }
  throw new Error(`Unsupported color format for contrast calculation: "${color}"`);
}

function relativeLuminance(hex: string): number {
  const normalized = normalizeHex(hex).slice(1);
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio({ fgHex, bgHex }: ColorPair): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function resolveColorToken({ value, tokenMap, depth = 0 }: TokenResolutionQuery): string {
  if (depth > 5) {
    throw new Error(`Exceeded var() resolution depth for "${value}"`);
  }
  const trimmed = value.trim();
  const varMatch = /^var\(\s*(--[a-z0-9-]+)(?:\s*,\s*([^)]+))?\s*\)$/i.exec(trimmed);
  if (!varMatch) {
    return normalizeHex(trimmed);
  }
  const tokenName = varMatch[1];
  const resolved = tokenMap[tokenName] ?? varMatch[2]?.trim();
  if (!resolved) {
    throw new Error(`Missing CSS custom property "${tokenName}"`);
  }
  return resolveColorToken({ value: resolved, tokenMap, depth: depth + 1 });
}

function addGroupColors(map: TokenMap, { name, value }: ColorGroupEntry): void {
  if (typeof value === 'string') {
    map[name] = value;
    return;
  }
  const stringEntries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string'
  );
  for (const [subKey, subValue] of stringEntries) {
    map[subKey === 'DEFAULT' ? name : `${name}-${subKey}`] = subValue;
  }
}

function buildColorMap(config: TailwindCompatConfig): TokenMap {
  const map: TokenMap = { white: '#ffffff', black: '#000000' };
  for (const [name, value] of Object.entries(config.theme.extend.colors)) {
    addGroupColors(map, { name, value });
  }
  return map;
}

function findUtilityColor({ tokens, prefix, map }: UtilityColorQuery): string | undefined {
  const match = tokens.find(
    (token) => token.startsWith(prefix) && map[token.slice(prefix.length)] !== undefined
  );
  return match ? map[match.slice(prefix.length)] : undefined;
}

function findHoverTextColor({ classes, map }: HoverTextQuery): string {
  const tokens = classes.split(/\s+/);
  return (
    findUtilityColor({ tokens, prefix: 'hover:text-', map }) ??
    findUtilityColor({ tokens, prefix: 'text-', map }) ??
    map.foreground
  );
}

const darkModeCss = fs.readFileSync(path.join(REPO_ROOT, 'src/darkMode.css'), 'utf8');
const tailwindConfig = require(path.join(REPO_ROOT, 'tailwind.compat.config.js')) as TailwindCompatConfig;
const colorMap = buildColorMap(tailwindConfig);
const lightTokens = parseCssCustomProperties({ css: darkModeCss, selector: ':root' });
const darkTokens: TokenMap = {
  ...lightTokens,
  ...parseCssCustomProperties({ css: darkModeCss, selector: '.dark-mode' }),
};

const themes: Array<{ label: string; tokens: TokenMap }> = [
  { label: 'light (:root)', tokens: lightTokens },
  { label: 'dark (.dark-mode)', tokens: darkTokens },
];

function resolveHoverBgName({ component, variant, classes }: HoverContrastTarget): HoverBgResult {
  const hoverUtility = classes.split(/\s+/).find((token) => token.startsWith('hover:bg-'));
  if (!hoverUtility) {
    return { error: `[${component} ${variant}] missing hover background utility` };
  }

  const bgName = hoverUtility.slice('hover:bg-'.length);
  if (/\/(\d+)$/.test(bgName)) {
    return { error: `[${component} ${variant}] hover fill uses alpha modifier: ${hoverUtility}` };
  }
  if (colorMap[bgName] === undefined) {
    return { error: `[${component} ${variant}] hover fill has no Tailwind color token: ${hoverUtility}` };
  }

  return { bgName };
}

function checkHoverContrast(target: HoverContrastTarget): string[] {
  const { bgName, error } = resolveHoverBgName(target);
  if (error || !bgName) {
    return [error ?? `[${target.component} ${target.variant}] unresolved hover background`];
  }

  const fgToken = findHoverTextColor({ classes: target.classes, map: colorMap });
  const fgHex = resolveColorToken({ value: fgToken, tokenMap: target.tokens });
  const bgHex = resolveColorToken({ value: colorMap[bgName], tokenMap: target.tokens });
  const ratio = contrastRatio({ fgHex, bgHex });

  if (ratio < WCAG_AA_NORMAL_TEXT) {
    return [
      `[${target.component} ${target.variant}] hover ${fgHex} on ${bgHex} is ${ratio.toFixed(2)}:1 (expected >= ${WCAG_AA_NORMAL_TEXT.toFixed(1)}:1)`,
    ];
  }
  return [];
}

describe('Semantic Button and Badge hover contrast', () => {
  const buttonVariantsList = [
    'default',
    'destructive',
    'success',
    'warning',
    'outline',
    'secondary',
    'ghost',
    'link',
    'save',
    'load',
    'cycle',
    'copy',
    'discussion',
    'export',
    'reset',
  ] as const;

  const badgeVariantsList = ['default', 'secondary', 'destructive', 'success', 'warning', 'outline'] as const;

  test.each(themes)('Button hover fills are solid AA tokens in $label', ({ tokens }) => {
    const failures: string[] = [];
    for (const variant of buttonVariantsList) {
      const classes = buttonVariants({ variant });
      if (!/\bhover:bg-/.test(classes)) {
        continue;
      }
      failures.push(...checkHoverContrast({ component: 'Button', variant, classes, tokens }));
    }
    expect(failures).toEqual([]);
  });

  test.each(themes)('Badge hover fills are solid AA tokens in $label', ({ tokens }) => {
    const failures: string[] = [];
    render(
      <>
        {badgeVariantsList.map((variant) => (
          <Badge key={variant} variant={variant} data-testid={`badge-${variant}`}>
            Badge
          </Badge>
        ))}
      </>
    );
    for (const variant of badgeVariantsList) {
      const classes = screen.getByTestId(`badge-${variant}`).className;
      if (/\bhover:bg-/.test(classes)) {
        failures.push(...checkHoverContrast({ component: 'Badge', variant, classes, tokens }));
      }
    }
    expect(failures).toEqual([]);
  });
});
