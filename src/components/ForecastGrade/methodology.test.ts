import fs from 'fs';
import path from 'path';
import { FORECAST_GRADE_FORMULA_VERSION } from '../../utils/verificationV2/formulaVersion';
import {
  COMPONENT_LABELS,
  COMPONENT_ORDER,
  COMPONENT_WEIGHTS,
} from '../../utils/verificationV2/gradeContract';
import { METHODOLOGY_DOC_PATH } from './methodology';

/** Vite copies `public/` verbatim into the build output, so this is the file the link serves. */
const PUBLIC_DIR = path.resolve(__dirname, '../../../public');
const DOC_FILE = path.join(PUBLIC_DIR, METHODOLOGY_DOC_PATH);

const readDoc = (): string => fs.readFileSync(DOC_FILE, 'utf8');

describe('Forecast Grade methodology link target', () => {
  it('resolves to a real static document, not the SPA index.html fallback', () => {
    expect(fs.existsSync(DOC_FILE)).toBe(true);
    const html = readDoc();
    expect(html).toContain('<title>Forecast Grade Methodology');
    expect(html).not.toContain('id="root"');
  });

  it('states the formula version the grading code actually emits', () => {
    const html = readDoc();
    expect(html).toContain(`<title>Forecast Grade Methodology — ${FORECAST_GRADE_FORMULA_VERSION}</title>`);
    expect(html).toContain(`<strong>${FORECAST_GRADE_FORMULA_VERSION}</strong>`);
    expect(html).not.toContain('gfc-ver-1');
  });

  it('lists every headline component with the weight from COMPONENT_WEIGHTS', () => {
    const html = readDoc();
    for (const key of COMPONENT_ORDER) {
      expect(html).toContain(
        `<td>${COMPONENT_LABELS[key]}</td><td>${COMPONENT_WEIGHTS[key]}%</td>`
      );
    }
  });
});
