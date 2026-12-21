import fs from 'fs';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '../..');
const WCAG_AA_NORMAL_TEXT = 4.5;
const WCAG_AAA_ENHANCED_TEXT = 7.0;

interface ContrastPair {
  name: string;
  fg: string;
  bg: string;
  minRatio?: number;
}

interface TailwindCompatConfig {
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: string; foreground: string; hover: string };
        destructive: { DEFAULT: string; foreground: string };
        success: { DEFAULT: string; foreground: string };
        warning: { DEFAULT: string; foreground: string };
        btn: Record<string, string>;
      };
      textColor: {
        destructive: { DEFAULT: string; foreground: string };
        success: { DEFAULT: string; foreground: string };
        warning: { DEFAULT: string; foreground: string };
      };
    };
  };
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
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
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

describe('Accessible semantic color tokens (WCAG 2.2 SC 1.4.3)', () => {
  const darkModeCss = fs.readFileSync(path.join(REPO_ROOT, 'src/darkMode.css'), 'utf8');
  const toastCss = fs.readFileSync(path.join(REPO_ROOT, 'src/components/Toast/Toast.css'), 'utf8');
  const appCss = fs.readFileSync(path.join(REPO_ROOT, 'src/App.css'), 'utf8');
  const verificationPanelCss = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/Verification/VerificationPanel.css'),
    'utf8'
  );
  const tailwindGeneratedCss = fs.readFileSync(
    path.join(REPO_ROOT, 'src/tailwind.generated.css'),
    'utf8'
  );
  const tailwindConfig = require(path.join(REPO_ROOT, 'tailwind.compat.config.js')) as TailwindCompatConfig;

  const lightTokens = parseCssCustomProperties(darkModeCss, ':root');
  const darkTokens: Record<string, string> = {
    ...lightTokens,
    ...parseCssCustomProperties(darkModeCss, '.dark-mode'),
  };

  const themes: Array<{ label: string; tokens: Record<string, string> }> = [
    { label: 'light (:root)', tokens: lightTokens },
    { label: 'dark (.dark-mode)', tokens: darkTokens },
  ];

  test.each(themes)(
    'enforces >= 4.5:1 contrast for all semantic CSS custom property pairs in $label',
    ({ label, tokens }) => {
      const pairs: ContrastPair[] = [
        // Primary buttons
        { name: 'primary button default', fg: 'var(--button-fg)', bg: 'var(--button-bg)' },
        { name: 'primary button hover', fg: 'var(--button-fg)', bg: 'var(--button-hover)' },

        // Text hierarchy across primary, secondary, and tertiary surfaces
        { name: 'primary text on bg-primary (G17 AAA)', fg: 'var(--text-primary)', bg: 'var(--bg-primary)', minRatio: WCAG_AAA_ENHANCED_TEXT },
        { name: 'primary text on bg-secondary', fg: 'var(--text-primary)', bg: 'var(--bg-secondary)' },
        { name: 'primary text on bg-tertiary', fg: 'var(--text-primary)', bg: 'var(--bg-tertiary)' },
        { name: 'secondary text on bg-primary', fg: 'var(--text-secondary)', bg: 'var(--bg-primary)' },
        { name: 'secondary text on bg-secondary', fg: 'var(--text-secondary)', bg: 'var(--bg-secondary)' },
        { name: 'secondary text on bg-tertiary', fg: 'var(--text-secondary)', bg: 'var(--bg-tertiary)' },
        { name: 'tertiary text on bg-primary', fg: 'var(--text-tertiary)', bg: 'var(--bg-primary)' },
        { name: 'tertiary text on bg-secondary', fg: 'var(--text-tertiary)', bg: 'var(--bg-secondary)' },
        { name: 'tertiary text on bg-tertiary', fg: 'var(--text-tertiary)', bg: 'var(--bg-tertiary)' },

        // Links
        { name: 'link on bg-primary', fg: 'var(--link-color)', bg: 'var(--bg-primary)' },
        { name: 'link on bg-secondary', fg: 'var(--link-color)', bg: 'var(--bg-secondary)' },
        { name: 'link hover on bg-primary (G17 AAA)', fg: 'var(--link-hover)', bg: 'var(--bg-primary)', minRatio: WCAG_AAA_ENHANCED_TEXT },

        // Semantic fills
        { name: 'semantic success default', fg: 'var(--semantic-success-fg)', bg: 'var(--semantic-success-bg)' },
        { name: 'semantic success hover', fg: 'var(--semantic-success-fg)', bg: 'var(--semantic-success-hover)' },
        { name: 'semantic warning default', fg: 'var(--semantic-warning-fg)', bg: 'var(--semantic-warning-bg)' },
        { name: 'semantic warning hover', fg: 'var(--semantic-warning-fg)', bg: 'var(--semantic-warning-hover)' },
        { name: 'semantic error default', fg: 'var(--semantic-error-fg)', bg: 'var(--semantic-error-bg)' },
        { name: 'semantic error hover', fg: 'var(--semantic-error-fg)', bg: 'var(--semantic-error-hover)' },
        { name: 'load button default', fg: 'var(--btn-load-fg)', bg: 'var(--btn-load-bg)' },
        { name: 'load button hover', fg: 'var(--btn-load-fg)', bg: 'var(--btn-load-hover)' },
        { name: 'cycle button default', fg: 'var(--btn-cycle-fg)', bg: 'var(--btn-cycle-bg)' },
        { name: 'cycle button hover', fg: 'var(--btn-cycle-fg)', bg: 'var(--btn-cycle-hover)' },
        { name: 'copy button default', fg: 'var(--btn-copy-fg)', bg: 'var(--btn-copy-bg)' },
        { name: 'copy button hover', fg: 'var(--btn-copy-fg)', bg: 'var(--btn-copy-hover)' },

        // Toast variants
        { name: 'toast info', fg: 'var(--toast-fg)', bg: 'var(--toast-info-bg)' },
        { name: 'toast success', fg: 'var(--toast-fg)', bg: 'var(--toast-success-bg)' },
        { name: 'toast warning', fg: 'var(--toast-fg)', bg: 'var(--toast-warning-bg)' },
        { name: 'toast error', fg: 'var(--toast-fg)', bg: 'var(--toast-error-bg)' },

        // Header toggle gradient endpoints (WCAG Failure F83 guard)
        { name: 'mode-toggle gradient start', fg: 'var(--header-toggle-fg)', bg: 'var(--mode-toggle-gradient-start)' },
        { name: 'mode-toggle gradient end', fg: 'var(--header-toggle-fg)', bg: 'var(--mode-toggle-gradient-end)' },
        { name: 'mode-toggle hover start', fg: 'var(--header-toggle-fg)', bg: 'var(--mode-toggle-hover-start)' },
        { name: 'mode-toggle hover end', fg: 'var(--header-toggle-fg)', bg: 'var(--mode-toggle-hover-end)' },
        { name: 'dark-mode-toggle gradient start', fg: 'var(--header-toggle-fg)', bg: 'var(--dark-mode-toggle-gradient-start)' },
        { name: 'dark-mode-toggle gradient end', fg: 'var(--header-toggle-fg)', bg: 'var(--dark-mode-toggle-gradient-end)' },
        { name: 'dark-mode-toggle hover start', fg: 'var(--header-toggle-fg)', bg: 'var(--dark-mode-toggle-hover-start)' },
        { name: 'dark-mode-toggle hover end', fg: 'var(--header-toggle-fg)', bg: 'var(--dark-mode-toggle-hover-end)' },
      ];

      const failures: string[] = [];
      for (const pair of pairs) {
        const fgHex = resolveColorToken(pair.fg, tokens);
        const bgHex = resolveColorToken(pair.bg, tokens);
        const ratio = contrastRatio(fgHex, bgHex);
        const threshold = pair.minRatio ?? WCAG_AA_NORMAL_TEXT;
        if (ratio < threshold) {
          failures.push(
            `[${label}] ${pair.name}: ${fgHex} on ${bgHex} is ${ratio.toFixed(2)}:1 (expected >= ${threshold.toFixed(1)}:1)`
          );
        }
      }

      expect(failures).toEqual([]);
    }
  );

  test.each(themes)(
    'enforces >= 4.5:1 contrast for all Tailwind semantic button, badge, and text tokens in $label',
    ({ label, tokens }) => {
      const { colors, textColor } = tailwindConfig.theme.extend;
      const surfaceBgs = ['var(--bg-primary)', 'var(--bg-secondary)', 'var(--bg-tertiary)'];
      const tailwindPairs: ContrastPair[] = [
        { name: 'tailwind primary', fg: colors.primary.foreground, bg: colors.primary.DEFAULT },
        { name: 'tailwind primary hover', fg: colors.primary.foreground, bg: colors.primary.hover },
        { name: 'tailwind destructive fill', fg: colors.destructive.foreground, bg: colors.destructive.DEFAULT },
        { name: 'tailwind success fill', fg: colors.success.foreground, bg: colors.success.DEFAULT },
        { name: 'tailwind warning fill', fg: colors.warning.foreground, bg: colors.warning.DEFAULT },
        ...Object.entries(colors.btn).map(([variant, bg]) => ({
          name: `tailwind btn.${variant}`,
          fg: '#ffffff',
          bg,
        })),
        ...surfaceBgs.flatMap((bg) => [
          { name: `tailwind text-destructive on ${bg}`, fg: textColor.destructive.DEFAULT, bg },
          { name: `tailwind text-success on ${bg}`, fg: textColor.success.DEFAULT, bg },
          { name: `tailwind text-warning on ${bg}`, fg: textColor.warning.DEFAULT, bg },
        ]),
      ];

      const failures: string[] = [];
      for (const pair of tailwindPairs) {
        const fgHex = resolveColorToken(pair.fg, tokens);
        const bgHex = resolveColorToken(pair.bg, tokens);
        const ratio = contrastRatio(fgHex, bgHex);
        if (ratio < WCAG_AA_NORMAL_TEXT) {
          failures.push(
            `[${label}] ${pair.name}: ${fgHex} on ${bgHex} is ${ratio.toFixed(2)}:1 (expected >= ${WCAG_AA_NORMAL_TEXT.toFixed(1)}:1)`
          );
        }
      }

      expect(failures).toEqual([]);
    }
  );

  test('preserves #ffffff warning.foreground for dark-mode DiscussionPage banner readability', () => {
    expect(tailwindConfig.theme.extend.colors.warning.foreground).toBe('#ffffff');
    expect(tailwindConfig.theme.extend.textColor.warning.foreground).toBe('#ffffff');
  });

  test('wires Toast.css, App.css, darkMode.css, and tailwind.generated.css to shared tokens without conflicting overrides', () => {
    expect(tailwindGeneratedCss).toMatch(/\.text-destructive\s*\{\s*color:\s*var\(--error-text\);/);
    expect(tailwindGeneratedCss).toMatch(/\.text-success\s*\{\s*color:\s*var\(--success-text\);/);
    expect(tailwindGeneratedCss).toMatch(/\.text-warning\s*\{\s*color:\s*var\(--warning-text\);/);
    expect(tailwindGeneratedCss).toMatch(/\.bg-destructive\s*\{\s*background-color:\s*var\(--semantic-error-bg\);/);
    expect(tailwindGeneratedCss).toMatch(/\.bg-success\s*\{\s*background-color:\s*var\(--semantic-success-bg\);/);
    expect(tailwindGeneratedCss).toMatch(/\.bg-warning\s*\{\s*background-color:\s*var\(--semantic-warning-bg\);/);
    expect(toastCss).toContain('var(--toast-info-bg');
    expect(toastCss).toContain('var(--toast-success-bg');
    expect(toastCss).toContain('var(--toast-warning-bg');
    expect(toastCss).toContain('var(--toast-error-bg');
    expect(toastCss).toContain('var(--toast-fg');

    expect(appCss).toContain('var(--mode-toggle-gradient-start');
    expect(appCss).toContain('var(--mode-toggle-gradient-end');
    expect(appCss).toContain('var(--dark-mode-toggle-gradient-start');
    expect(appCss).toContain('var(--dark-mode-toggle-gradient-end');
    expect(appCss).toContain('var(--header-toggle-fg');

    expect(darkModeCss).toMatch(/\.dark-mode\s+\.App-footer\s+a\s*\{[^}]*var\(--link-color\)/);
    expect(darkModeCss).not.toMatch(/\.dark-mode\s+\.toast\b/);
    expect(darkModeCss).not.toMatch(/\.dark-mode\s+\.(save|load|cycle-history|copy-previous|discussion|export)-button[^{]*\{[^}]*!important/);

    const genericDarkButtonSelectors = darkModeCss.match(/\.dark-mode\s+button:not\([^\n{]+/g) ?? [];
    expect(genericDarkButtonSelectors.length).toBeGreaterThanOrEqual(2);
    for (const selector of genericDarkButtonSelectors) {
      expect(selector).toContain(':not(.save-button)');
      expect(selector).toContain(':not(.load-button)');
      expect(selector).toContain(':not(.clear-button)');
    }

    expect(verificationPanelCss).not.toMatch(/\.dark-mode\s+\.(load|clear)-button\b/);
  });
});
