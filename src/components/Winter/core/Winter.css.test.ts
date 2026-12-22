import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('Winter.css', () => {
  it('has balanced braces and no leftover merge markers', () => {
    const css = readFileSync(path.join(__dirname, 'Winter.css'), 'utf8');
    expect(css.split('{').length).toBe(css.split('}').length);
    expect(css).not.toMatch(/^(<{7}|={7}|>{7})/m);
  });

  it('keeps the sidebar narrow so the map stays the focus', () => {
    const css = readFileSync(path.join(__dirname, 'Winter.css'), 'utf8');
    expect(css).toMatch(/\.winter-rail\s*\{[^}]*width:\s*288px/);
  });

  it('keeps the exported legend panel background html2canvas-safe', () => {
    const css = readFileSync(path.join(__dirname, 'Winter.css'), 'utf8');
    const panelRule = css.match(/\.winter-legend__panel\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(panelRule).toContain('background: var(--bg-primary);');
    expect(panelRule).not.toContain('color-mix');
  });
});
