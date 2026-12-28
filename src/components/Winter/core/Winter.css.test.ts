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

  it('lets the whole legend show in a map-image export instead of scrolling', () => {
    const css = readFileSync(path.join(__dirname, 'Winter.css'), 'utf8');
    const rule = /\.winter-legend--export \.winter-legend__panel\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';

    expect(rule).toContain('max-height: none');
    expect(rule).toContain('overflow: visible');
    expect(readFileSync(path.join(__dirname, 'WinterLegend.tsx'), 'utf8')).toContain('winter-legend--export');
  });

  it('moves the layout feedback prompt to the bottom on phones so it cannot cover the map toolbar', () => {
    const css = readFileSync(path.join(__dirname, 'Winter.css'), 'utf8');
    // The map toolbar sits top-left on phones, under the layout switch. Keep the prompt off that corner.
    const phoneRule = /@media \(max-width: 640px\)\s*\{\s*\.winter-layout-feedback\s*\{([^}]*)\}\s*\}/.exec(css)?.[1] ?? '';
    expect(phoneRule).toMatch(/position:\s*fixed/);
    expect(phoneRule).toMatch(/bottom:\s*12px/);
    expect(phoneRule).toMatch(/left:\s*12px/);
    expect(phoneRule).toMatch(/right:\s*12px/);
    expect(css).toMatch(/\.winter-layout-feedback\s*\{[^}]*width:\s*min\(20rem,\s*calc\(100vw - 1\.5rem\)\)/);
  });
});
