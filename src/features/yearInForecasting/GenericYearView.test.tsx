import { fireEvent, render as baseRender, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { loadExperienceFonts } from './fonts';
import { GENERIC_SCENE_TITLES, GENERIC_SCENES } from './genericData';
import { GenericYearView } from './GenericYearView';
import { isGenericYearPreviewEnabled } from './reviewTools';

jest.mock('./fonts', () => ({ loadExperienceFonts: jest.fn(() => Promise.resolve()) }));

const render = (ui: ReactElement) => baseRender(<MemoryRouter>{ui}</MemoryRouter>);

describe('generic year preview', () => {
  test('loads the recap fonts on mount', () => {
    render(<GenericYearView />);
    expect(loadExperienceFonts).toHaveBeenCalled();
  });

  test('moves between scenes with the keyboard', () => {
    render(<GenericYearView />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Tornado reports so far' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByRole('heading', { name: '2026 in weather' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'End' });
    expect(screen.getByText('06 / 06')).toBeInTheDocument();
  });

  test('honours forced reduced motion', () => {
    render(<GenericYearView motionForced />);
    expect(screen.getByTestId('yif-generic')).toHaveAttribute('data-motion', 'reduce');
  });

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

  test('asks a signed-out visitor to sign in on the last scene', () => {
    render(<GenericYearView />);
    fireEvent.click(screen.getByRole('button', { name: /^Go to scene 6:/ }));

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/account');
    expect(screen.getByRole('link', { name: 'Make a forecast' })).toHaveAttribute('href', '/forecast');
  });

  test('never asks a signed-in user to sign in on the last scene', () => {
    render(<GenericYearView signedIn />);
    fireEvent.click(screen.getByRole('button', { name: /^Go to scene 6:/ }));

    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Make a forecast' })).toHaveAttribute('href', '/forecast');
    expect(screen.getByText("Once you have saved a forecast this year, your own recap opens here.")).toBeInTheDocument();
  });

  test('requires the generic query and development mode', () => {
    globalThis.__GFC_DEV_MODE__ = true;
    expect(isGenericYearPreviewEnabled('?view=generic')).toBe(true);
    expect(isGenericYearPreviewEnabled('?view=other')).toBe(false);
    globalThis.__GFC_DEV_MODE__ = false;
    expect(isGenericYearPreviewEnabled('?view=generic')).toBe(false);
  });
});
