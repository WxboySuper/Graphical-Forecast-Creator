/**
 * jsdom applies no stylesheet, so this guards the dark-mode CSS contract for the
 * Discussion Live Preview text block: it must sit on the dark panel instead of a
 * lighter card surface.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('DiscussionPage.css live preview', () => {
  it('lets the preview card take the dark panel background instead of a lighter surface', () => {
    const css = readFileSync(path.join(__dirname, 'DiscussionPage.css'), 'utf8');
    expect(css).toMatch(/\.dark-mode\s+\.discussion-preview-text\s*\{[^}]*background:\s*transparent;/);
  });
});
