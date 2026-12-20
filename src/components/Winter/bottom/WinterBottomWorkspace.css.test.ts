import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('WinterBottomWorkspace.css', () => {
  it('keeps hidden dock and map regions hidden despite author display rules', () => {
    const css = readFileSync(path.join(__dirname, 'WinterBottomWorkspace.css'), 'utf8');
    expect(css).toMatch(/\.winter-bottom\s+\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});
