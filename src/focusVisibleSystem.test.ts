/**
 * Regression tests for the unified focus-visible token and ring system.
 * Verifies WCAG 2.2 SC 1.4.11 (>= 3:1) contrast for light and dark focus tokens,
 * Tailwind ring token wiring, forced-colors support, and absence of unreplaced
 * outline: none / outline: 0 suppressions on interactive CSS selectors.
 */
import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length !== 6) {
    throw new Error(`Expected 6-digit hex color, got: ${hex}`);
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexColor(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssVariables(block: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const regex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function isSourceCssFile(entry: fs.Dirent): boolean {
  if (!entry.isFile()) {
    return false;
  }
  if (!entry.name.endsWith('.css')) {
    return false;
  }
  return entry.name !== 'tailwind.generated.css';
}

function collectCssFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectCssFiles(fullPath));
    } else if (isSourceCssFile(entry)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Unified focus-visible token and ring system', () => {
  const darkModeCss = fs.readFileSync(path.join(SRC_DIR, 'darkMode.css'), 'utf8');
  const appCss = fs.readFileSync(path.join(SRC_DIR, 'App.css'), 'utf8');
  const tailwindConfig = fs.readFileSync(path.join(ROOT_DIR, 'tailwind.compat.config.js'), 'utf8');
  const tailwindGenerated = fs.readFileSync(path.join(SRC_DIR, 'tailwind.generated.css'), 'utf8');

  test('defines focus tokens with >= 3:1 contrast against all theme surfaces in light and dark modes', () => {
    const rootBlockMatch = darkModeCss.match(/:root\s*\{([^}]+)\}/);
    const darkBlockMatch = darkModeCss.match(/\.dark-mode\s*\{([^}]+)\}/);

    expect(rootBlockMatch).not.toBeNull();
    expect(darkBlockMatch).not.toBeNull();

    const lightVars = extractCssVariables(rootBlockMatch![1]);
    const darkVars = extractCssVariables(darkBlockMatch![1]);

    for (const token of ['--focus-ring-color', '--focus-ring-offset-color', '--focus-ring-halo']) {
      expect(lightVars[token]).toBeDefined();
      expect(darkVars[token]).toBeDefined();
    }

    const surfaces = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--input-bg', '--panel-bg'];

    for (const surface of surfaces) {
      expect(contrastRatio(lightVars['--focus-ring-color'], lightVars[surface])).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(darkVars['--focus-ring-color'], darkVars[surface])).toBeGreaterThanOrEqual(3);
    }
  });

  test('wires Tailwind ring and ring-offset colors to focus tokens and regenerates tailwind.generated.css', () => {
    expect(tailwindConfig).toMatch(/ring:\s*'var\(--focus-ring-color\)'/);
    expect(tailwindGenerated).toContain('--tw-ring-color: var(--focus-ring-color)');
    expect(tailwindGenerated).toContain('--tw-ring-offset-color: var(--focus-ring-offset-color');
    expect(tailwindGenerated).toContain('.focus-visible\\:ring-inset:focus-visible');
  });

  test('includes forced-colors fallback and preserves programmatic .main-content:focus rule in App.css', () => {
    expect(appCss).toMatch(/@media\s*\(forced-colors:\s*active\)/);
    expect(appCss).toMatch(/\.main-content:focus\s*\{[^}]*outline:\s*none/s);
    expect(appCss).toMatch(/:focus-visible\s*\{[^}]*var\(--focus-ring-color/s);
  });

  test('contains no interactive CSS rules stripping focus outlines without compliant replacement', () => {
    const cssFiles = collectCssFiles(SRC_DIR);
    const violations: string[] = [];

    for (const filePath of cssFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const relative = path.relative(ROOT_DIR, filePath);
      const lines = content.split('\n');

      lines.forEach((line, index) => {
        if (/outline\s*:\s*(none|0)\b/i.test(line)) {
          const isAllowedAppRule =
            relative === path.join('src', 'App.css') &&
            (lines.slice(Math.max(0, index - 2), index + 1).some((l) => l.includes(':focus:not(:focus-visible)')) ||
              lines.slice(Math.max(0, index - 2), index + 1).some((l) => l.includes('.main-content:focus')));

          if (!isAllowedAppRule) {
            violations.push(`${relative}:${index + 1}: ${line.trim()}`);
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
