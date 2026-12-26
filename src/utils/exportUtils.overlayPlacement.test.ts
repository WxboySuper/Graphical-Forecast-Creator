/** Where the export places the warning badge and attribution footer around the map legend. */
import { addOverlays } from './exportUtils';

jest.mock('../store', () => ({ store: { getState: () => ({ theme: { darkMode: false } }) } }));

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;

/** Lays out a root, a tall bottom-left legend, and centered badge / right-aligned footer. */
const placeOverlays = (rootWidth: number, badge: [number, number], footer: [number, number]) => {
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('root')) return box(0, 100, rootWidth, 620);
    if (this.classList.contains('map-legend')) return box(20, 365, 175, 334);
    if (this.classList.contains('gfc-export-attribution')) return box(footer[0], 600, footer[1], 30);
    if (this.parentElement?.classList.contains('gfc-export-unofficial-overlay')) return box(badge[0], 690, badge[1], 22);
    return box(0, 0, 0, 0);
  });
  const root = document.createElement('div');
  root.className = 'root';
  root.innerHTML = '<div class="map-legend"></div>';
  addOverlays(root, { unofficialText: 'Unofficial Forecast' });
  return {
    badge: root.querySelector<HTMLElement>('.gfc-export-unofficial-overlay')?.style.bottom,
    footer: root.querySelector<HTMLElement>('.gfc-export-attribution')?.style.bottom,
  };
};

afterEach(() => jest.restoreAllMocks());

test('keeps both overlays at the bottom when a tall legend is off to the side', () => {
  expect(placeOverlays(1438, [545, 350], [920, 498])).toEqual({ badge: '8px', footer: '42px' });
});

test('lifts both overlays above a legend they would cover', () => {
  // Legend top is 355px above the root bottom; 12px gap on top.
  expect(placeOverlays(360, [8, 344], [20, 320])).toEqual({ badge: '367px', footer: '401px' });
});

test('lifts only the footer when the legend reaches under it but not the badge', () => {
  expect(placeOverlays(700, [220, 260], [120, 560])).toEqual({ badge: '8px', footer: '367px' });
});
