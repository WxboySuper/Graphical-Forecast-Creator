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

function parseCssCustomProperties(css: string, selector: ':root' | '.dark-mode'): Record<string, string> {
  const tokens: Record<string, string> = {};
  const escapedSelector = selector.replace('.', '\\.');
  const blockPattern = new RegExp(`(?:^|\\n)\\s*${escapedSelector}\\s*\\{([^}]*)\\}`, 'g');
  let blockMatch: RegExpExecArray | null = blockPattern.exec(css);

  while (blockMatch !== null) {
    const body = blockMatch[1];
    const propPattern = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
    let propMatch: RegExpExecArray | null = propPattern.exec(body);
    while (propMatch !== null) {
      tokens[propMatch[1].trim()] = propMatch[2].trim();
      propMatch = propPattern.exec(body);
    }
    blockMatch = blockPattern.exec(css);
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

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function resolveColorToken(value: string, tokenMap: Record<string, string>, depth = 0): string {
  if (depth > 5) {
    throw new Error(`Exceeded var() resolution depth for "${value}"`);
  }
  const trimmed = value.trim();
  const varMatch = /^var\(\s*(--[a-z0-9-]+)(?:\s*,\s*([^)]+))?\s*\)$/i.exec(trimmed);
  if (!varMatch) {
    return normalizeHex(trimmed);
  }
  const tokenName = varMatch[1];
  const fallback = varMatch[2]?.trim();
  const resolved = tokenMap[tokenName] ?? fallback;
  if (!resolved) {
    throw new Error(`Missing CSS custom property "${tokenName}"`);
  }
  return resolveColorToken(resolved, tokenMap, depth + 1);
}

function buildColorMap(config: TailwindCompatConfig): Record<string, string> {
  const map: Record<string, string> = { white: '#ffffff', black: '#000000' };
  for (const [name, value] of Object.entries(config.theme.extend.colors)) {
    if (typeof value === 'string') {
      map[name] = value;
      continue;
    }
    if (typeof value.DEFAULT === 'string') {
      map[name] = value.DEFAULT;
    }
    for (const [subKey, subValue] of Object.entries(value)) {
      if (typeof subValue !== 'string' || subKey === 'DEFAULT') {
        continue;
      }
      map[name === 'btn' ? `btn-${subKey}` : `${name}-${subKey}`] = subValue;
    }
  }
  return map;
}

function findHoverTextColor(classes: string, colorMap: Record<string, string>): string {
  const tokens = classes.split(/\s+/);
  const hoverText = tokens.find(
    (token) => token.startsWith('hover:text-') && colorMap[token.slice('hover:text-'.length)] !== undefined
  );
  if (hoverText) {
    return colorMap[hoverText.slice('hover:text-'.length)];
  }
  const text = tokens.find(
    (token) => token.startsWith('text-') && colorMap[token.slice('text-'.length)] !== undefined
  );
  return text ? colorMap[text.slice('text-'.length)] : colorMap.foreground;
}

const darkModeCss = fs.readFileSync(path.join(REPO_ROOT, 'src/darkMode.css'), 'utf8');
const tailwindConfig = require(path.join(REPO_ROOT, 'tailwind.compat.config.js')) as TailwindCompatConfig;
const colorMap = buildColorMap(tailwindConfig);
const lightTokens = parseCssCustomProperties(darkModeCss, ':root');
const darkTokens: Record<string, string> = {
  ...lightTokens,
  ...parseCssCustomProperties(darkModeCss, '.dark-mode'),
};

const themes: Array<{ label: string; tokens: Record<string, string> }> = [
  { label: 'light (:root)', tokens: lightTokens },
  { label: 'dark (.dark-mode)', tokens: darkTokens },
];

function checkHoverContrast(
  component: string,
  variant: string,
  classes: string,
  tokens: Record<string, string>
): string[] {
  const hoverUtility = classes
    .split(/\s+/)
    .find((token) => token.startsWith('hover:bg-'));
  if (!hoverUtility) {
    return [`[${component} ${variant}] missing hover background utility`];
  }

  const hoverBgName = hoverUtility.slice('hover:bg-'.length);
  if (/\/(\d+)$/.test(hoverBgName)) {
    return [`[${component} ${variant}] hover fill uses alpha modifier: ${hoverUtility}`];
  }
  if (colorMap[hoverBgName] === undefined) {
    return [`[${component} ${variant}] hover fill has no Tailwind color token: ${hoverUtility}`];
  }

  const fgHex = resolveColorToken(findHoverTextColor(classes, colorMap), tokens);
  const bgHex = resolveColorToken(colorMap[hoverBgName], tokens);
  const ratio = contrastRatio(fgHex, bgHex);
  if (ratio < WCAG_AA_NORMAL_TEXT) {
    return [
      `[${component} ${variant}] hover ${fgHex} on ${bgHex} is ${ratio.toFixed(2)}:1 (expected >= ${WCAG_AA_NORMAL_TEXT.toFixed(1)}:1)`,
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
      failures.push(...checkHoverContrast('Button', variant, classes, tokens));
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
        failures.push(...checkHoverContrast('Badge', variant, classes, tokens));
      }
    }
    expect(failures).toEqual([]);
  });
});
