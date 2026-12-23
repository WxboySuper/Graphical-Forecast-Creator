/**
 * GradeHeadline tests. Verify the summary counts only the reports that were
 * evaluated by products that have forecast geometry.
 */
import { render, screen } from '@testing-library/react';
import { FORECAST_GRADE_FORMULA_VERSION, type PackageGrade, type ProductGrade } from '../../utils/verificationV2';
import GradeHeadline from './GradeHeadline';

const product = (overrides: Partial<ProductGrade> & Pick<ProductGrade, 'product' | 'label'>): ProductGrade => ({
  grade: null,
  letter: null,
  applicable: false,
  reportCount: 0,
  components: [],
  ...overrides,
});

const windOnlyPackage = (): PackageGrade => ({
  formulaVersion: FORECAST_GRADE_FORMULA_VERSION,
  grade: 80,
  letter: 'B',
  dataQuality: 'Good',
  dataQualityReason: 'No reports',
  hasReports: true,
  generatedAt: '2026-03-11T12:00:00Z',
  products: [
    product({ product: 'tornado', label: 'Tornado', reportCount: 2 }),
    product({ product: 'wind', label: 'Wind', applicable: true, grade: 80, letter: 'B', reportCount: 2 }),
    product({ product: 'hail', label: 'Hail', reportCount: 1 }),
  ],
});

describe('GradeHeadline summary', () => {
  it('counts only reports evaluated by applicable products', () => {
    render(<GradeHeadline pkg={windOnlyPackage()} activeProduct="wind" onSelectProduct={jest.fn()} />);

    expect(screen.queryByText(/Reports used/)).not.toBeInTheDocument();
    expect(screen.getByText(/Reports evaluated/)).toHaveTextContent(/^Reports evaluated\s*2$/);
  });
});

describe('GradeHeadline without a package grade', () => {
  it.each([
    ['Good', 'No package grade'],
    ['Limited', 'Package grade withheld'],
    ['Blocked', 'Package grade withheld'],
  ] as const)('with %s data says "%s"', (dataQuality, text) => {
    const pkg = { ...windOnlyPackage(), grade: null, letter: null, dataQuality };
    render(<GradeHeadline pkg={pkg} activeProduct="wind" onSelectProduct={jest.fn()} />);

    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
