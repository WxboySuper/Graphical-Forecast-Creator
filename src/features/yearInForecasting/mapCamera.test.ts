/** Camera settling for the continuous map world. */
import { getFocusStops } from './derive';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { buildViewport, cameraHasSettled, resolveMapFrame, type JourneyClock, type MapCamera } from './mapCamera';

const denseStops = getFocusStops(YEAR_IN_FORECASTING_FIXTURES.dense);
const view = buildViewport({ width: 1440, height: 900 });
const points = denseStops.map((stop) => ({ x: stop.lon * 5, y: stop.lat * 5 }));
const clock = (): JourneyClock => ({ startTime: null, progress: 0, lastMonth: 0, doneNotified: false, totalMs: 0 });

describe('camera settling', () => {
  test('reports settled only when position and zoom are within the repaint threshold', () => {
    const target: MapCamera = { x: 500, y: 250, zoom: 1.1 };
    expect(cameraHasSettled({ camera: { ...target }, target })).toBe(true);
    expect(cameraHasSettled({ camera: { ...target, x: 500.01, y: 250.01, zoom: 1.1001 }, target })).toBe(true);
    expect(cameraHasSettled({ camera: { ...target, x: 500.2 }, target })).toBe(false);
    expect(cameraHasSettled({ camera: { ...target, zoom: 1.102 }, target })).toBe(false);
  });

  test('cover framing no longer drifts forever, so the render loop can stop when settled', () => {
    const scene = {
      mode: 'cover' as const,
      stops: denseStops,
      reducedMotion: false,
      active: true,
      frame: { lon: -95.2, lat: 38.4, zoom: 1.12 },
    };
    const first = resolveMapFrame({ scene, view, clock: clock(), points, now: 0 });
    const later = resolveMapFrame({ scene, view, clock: clock(), points, now: 60_000 });
    expect(first.target).toEqual(later.target);
  });
});
