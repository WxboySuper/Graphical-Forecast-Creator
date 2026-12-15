import { createBlankDoc, createExampleDoc } from './winterModel';
import {
  WINTER_UNOFFICIAL_NOTICE,
  buildJsonExport,
  buildLegendLines,
  buildWinterExportSvg,
} from './winterExport';

describe('winter exports', () => {
  it('carries the unofficial forecast notice in JSON metadata', () => {
    const payload = buildJsonExport(createExampleDoc());
    expect(payload.unofficialNotice).toBe(WINTER_UNOFFICIAL_NOTICE);
    expect(JSON.stringify(payload)).toContain('UNOFFICIAL FORECAST — NOT FOR SAFETY DECISIONS');
    expect(payload.format).toBe('gfc-winter-forecast');
  });

  it('carries the unofficial forecast notice and a legend in the SVG map export', () => {
    const svg = buildWinterExportSvg(createExampleDoc());
    expect(svg).toContain(WINTER_UNOFFICIAL_NOTICE);
    expect(svg).toContain('UNOFFICIAL FORECAST — NOT FOR SAFETY DECISIONS');
    expect(svg).toContain('LEGEND');
    expect(svg).toContain('Snowfall total');
    expect(svg).toContain('Heavy');
    expect(svg).toContain('GFC Winter');
  });

  it('still puts the notice on an empty forecast export', () => {
    const svg = buildWinterExportSvg(createBlankDoc());
    expect(svg).toContain(WINTER_UNOFFICIAL_NOTICE);
    expect(svg).toContain('No visible categories yet');
    expect(buildLegendLines(createBlankDoc())).toEqual([{ type: 'note', text: 'No visible categories yet' }]);
  });
});
