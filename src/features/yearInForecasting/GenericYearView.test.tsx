import { render, screen } from '@testing-library/react';
import { GENERIC_SCENE_TITLES, GENERIC_SCENES } from './genericData';
import { GenericYearView } from './GenericYearView';
import { isGenericYearPreviewEnabled } from './reviewTools';

describe('generic year preview', () => {
  test('keeps the six generic scenes in the requested order', () => {
    expect(GENERIC_SCENES.map((scene) => GENERIC_SCENE_TITLES[scene])).toEqual([
      '2026 in weather',
      'Tornado reports so far',
      'Biggest days by tornado reports',
      'Also reported',
      'The GFC community so far',
      'Your year starts here',
    ]);
    render(<GenericYearView />);
    expect(screen.getByRole('heading', { name: '2026 in weather' })).toBeInTheDocument();
  });

  test('requires the generic query and development mode', () => {
    globalThis.__GFC_DEV_MODE__ = true;
    expect(isGenericYearPreviewEnabled('?view=generic')).toBe(true);
    expect(isGenericYearPreviewEnabled('?view=other')).toBe(false);
    globalThis.__GFC_DEV_MODE__ = false;
    expect(isGenericYearPreviewEnabled('?view=generic')).toBe(false);
  });
});
