import { CANVAS_HEIGHT, createBlankDoc, createExampleDoc } from './winterModel';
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

  it('includes probabilistic thresholds and coordinate references in the exported image', () => {
    const doc = createExampleDoc();
    doc.layers[2].visible = true;
    const lines = buildLegendLines(doc);
    expect(lines.some((line) => line.text?.includes('Snow ≥ 6 in') && line.text?.includes('≥ 6 in'))).toBe(true);
    const svg = buildWinterExportSvg(doc);
    expect(svg).toContain('°W');
    expect(svg).toContain('Map extent');
  });

  it('uses the forecast unit in JSON metadata and SVG legend ranges', () => {
    const doc = createExampleDoc();
    doc.amountUnit = 'centimeters';
    doc.layers[0].categories[0] = { ...doc.layers[0].categories[0], min: 2, max: 5 };
    expect(buildJsonExport(doc).amountUnit).toBe('centimeters');
    expect(buildLegendLines(doc).some((line) => line.range === '2-5 cm')).toBe(true);
    expect(buildWinterExportSvg(doc)).toContain('2-5 cm');
  });

  it('keeps the export legend above the notice bar', () => {
    const svg = buildWinterExportSvg(createExampleDoc());
    const noticeY = Number((svg.match(/<rect x="0" y="(\d+)" width="1000" height="50" fill="#0f172a"/) || [])[1]);
    const legendY = Number((svg.match(/<rect x="22" y="([\d.]+)" width="\d+" height="([\d.]+)" rx="12" fill="#ffffff"/) || [])[1]);
    const legendHeight = Number((svg.match(/<rect x="22" y="([\d.]+)" width="\d+" height="([\d.]+)" rx="12" fill="#ffffff"/) || [])[2]);
    expect(noticeY).toBe(670);
    expect(legendY + legendHeight).toBeLessThanOrEqual(CANVAS_HEIGHT - 22);
  });
});
