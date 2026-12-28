/**
 * jsdom applies no stylesheet, so this guards the colour contract for filled
 * primary buttons: every custom property the Cloud Library and Account
 * stylesheets read must be defined by the theme. An undefined property makes
 * the declaration invalid, so the text silently inherits the body colour (dark
 * text on the blue gradient in light mode).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const read = (relative: string) => readFileSync(path.join(__dirname, relative), 'utf8');

const definedTokens = (css: string): Set<string> =>
  new Set(Array.from(css.matchAll(/(--[\w-]+)\s*:/g), (match) => match[1]));

const usedTokens = (css: string): string[] =>
  Array.from(css.matchAll(/var\((--[\w-]+)/g), (match) => match[1]);

describe('primary button colour tokens', () => {
  const themeCss = read('../darkMode.css');
  // Tokens defined for either theme. Used only to find reads of undefined tokens.
  const theme = definedTokens(themeCss);
  // Tokens defined by the light `:root` block alone. Light mode cannot rely on `.dark-mode` definitions.
  const lightTheme = definedTokens(
    Array.from(themeCss.matchAll(/:root\s*\{([^}]*)\}/g), (match) => match[1]).join('\n'),
  );

  it.each(['CloudLibraryPage.css', 'AccountPage.css'])('%s reads only tokens the theme defines', (file) => {
    const undefinedTokens = [...new Set(usedTokens(read(file)))].filter((token) => !theme.has(token));
    expect(undefinedTokens).toEqual([]);
  });

  it('gives the light-mode Load button a text colour the light :root theme defines', () => {
    const rule = read('CloudLibraryPage.css').match(/\.cloud-cycle-button--load\s*\{([^}]*)\}/);
    const color = rule?.[1].match(/(?:^|[;\s])color:\s*([^;]+);/)?.[1] ?? '';
    expect(color).toMatch(/^var\(--/);
    expect(lightTheme.has(color.match(/var\((--[\w-]+)/)?.[1] ?? '')).toBe(true);
  });
});
