import { createBlankDoc, createExampleDoc } from './winterModel';
import {
  WINTER_UNOFFICIAL_NOTICE,
  buildJsonExport,
  downloadJsonExport,
} from './winterExport';

describe('winter exports', () => {
  it('carries the unofficial forecast notice in JSON metadata', () => {
    const payload = buildJsonExport(createExampleDoc());
    expect(payload.unofficialNotice).toBe(WINTER_UNOFFICIAL_NOTICE);
    expect(JSON.stringify(payload)).toContain('UNOFFICIAL FORECAST — NOT FOR SAFETY DECISIONS');
    expect(payload.format).toBe('gfc-winter-forecast');
    expect(payload.version).toBe(1);
    expect(typeof payload.exportedAt).toBe('string');
  });

  it('still puts the notice on an empty forecast export', () => {
    const payload = buildJsonExport(createBlankDoc());
    expect(payload.unofficialNotice).toBe(WINTER_UNOFFICIAL_NOTICE);
    expect(payload.layers).toEqual([]);
    expect(payload.areas).toEqual([]);
  });

  it('uses the forecast unit and keeps user-defined categories in JSON metadata', () => {
    const doc = createExampleDoc();
    doc.amountUnit = 'centimeters';
    doc.layers[0].categories[0] = { ...doc.layers[0].categories[0], label: 'My coating', min: 2, max: 5 };
    const payload = buildJsonExport(doc);
    expect(payload.amountUnit).toBe('centimeters');
    expect(JSON.stringify(payload.layers)).toContain('My coating');
  });

  it('downloads the JSON payload as winter-forecast.json', () => {
    const createObjectURL = jest.fn(() => 'blob:mock');
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    try {
      downloadJsonExport(createExampleDoc());
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
    } finally {
      click.mockRestore();
    }
  });
});
