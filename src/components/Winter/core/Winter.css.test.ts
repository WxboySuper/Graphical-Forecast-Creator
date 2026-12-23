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

  it('keeps the phone empty-state card inside the map and scrolls it as one unit', () => {
    const css = readFileSync(path.join(__dirname, 'Winter.css'), 'utf8');
    const narrowBlockStart = css.indexOf('@media (max-width: 900px) {');
    const narrowBlock = css.slice(narrowBlockStart, css.indexOf('@media (max-width: 640px)'));
    const cardRule = /\.winter-stage \.winter-empty-card,\s*\.winter-bottom__map \.winter-empty-card\s*\{([^}]*)\}/.exec(
      narrowBlock,
    )?.[1] ?? '';

    expect(narrowBlockStart).toBeGreaterThan(-1);
    expect(cardRule).toContain('max-height: 100%;');
    expect(cardRule).toContain('overflow-y: auto;');
  });

  it('lets the whole legend show in a map-image export instead of scrolling', () => {
    const css = readFileSync(path.join(__dirname, 'Winter.css'), 'utf8');
    const rule = /\.winter-legend--export \.winter-legend__panel\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';

    expect(rule).toContain('max-height: none');
    expect(rule).toContain('overflow: visible');
    expect(readFileSync(path.join(__dirname, 'WinterLegend.tsx'), 'utf8')).toContain('winter-legend--export');
  });
});
