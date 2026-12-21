/**
 * Forecast-grade results pane tests. Verify the pre-result empty state and the
 * result, progress, and failure presentations used by the verification workflow.
 */
import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FORECAST_GRADE_FORMULA_VERSION, type PackageGrade, type ProductKind } from '../../utils/verificationV2';
import ForecastGradeResultsPane from './ForecastGradeResultsPane';

const sampleResult: PackageGrade = {
  formulaVersion: FORECAST_GRADE_FORMULA_VERSION,
  grade: 82.4,
  letter: 'B',
  dataQuality: 'Good',
  dataQualityReason: 'Sufficient reports and geometry.',
  hasReports: true,
  generatedAt: '2026-03-11T12:00:00Z',
  products: [
    {
      product: 'tornado',
      label: 'Tornado',
      grade: 84.0,
      letter: 'B',
      applicable: true,
      reportCount: 3,
      components: [
        { key: 'eventCapture', label: 'Event capture', weight: 35, applicable: true, score: 0.85, detail: '3/3 captured' },
      ],
    },
    {
      product: 'wind',
      label: 'Wind',
      grade: 80.8,
      letter: 'B',
      applicable: true,
      reportCount: 5,
      components: [
        { key: 'eventCapture', label: 'Event capture', weight: 35, applicable: true, score: 0.8, detail: '4/5 captured' },
      ],
    },
    {
      product: 'hail',
      label: 'Hail',
      grade: null,
      letter: null,
      applicable: false,
      reportCount: 0,
      components: [],
    },
  ],
};

/** Controlled harness so Radix Tabs state updates flow through activeProduct. */
const ControlledResultsPane: React.FC = () => {
  const [activeProduct, setActiveProduct] = useState<ProductKind>('tornado');
  const activeProductGrade = sampleResult.products.find((product) => product.product === activeProduct);
  const grade = {
    phase: 'done',
    progress: null,
    tier: 'signed-out',
    activeProduct,
    reports: [],
    datEvidence: null,
    datError: null,
    cards: [],
  } as unknown as React.ComponentProps<typeof ForecastGradeResultsPane>['grade'];

  return (
    <ForecastGradeResultsPane
      grade={grade}
      activeProductGrade={activeProductGrade}
      activeComponent={null}
      onSelectComponent={() => undefined}
      selectedReportId={null}
      onSelectReport={() => undefined}
      onSelectProduct={setActiveProduct}
      onSelectHistoryCard={() => undefined}
      result={sampleResult}
    />
  );
};

describe('ForecastGradeResultsPane', () => {
  it('renders a clear empty state before verification has a result', () => {
    const grade = {
      phase: 'idle',
      progress: null,
      tier: 'signed-out',
    } as unknown as React.ComponentProps<typeof ForecastGradeResultsPane>['grade'];

    render(
      <ForecastGradeResultsPane
        grade={grade}
        activeComponent={null}
        onSelectComponent={() => undefined}
        selectedReportId={null}
        onSelectReport={() => undefined}
        onSelectProduct={() => undefined}
        onSelectHistoryCard={() => undefined}
        result={null}
      />,
    );

    expect(screen.getByRole('region', { name: /verification result summary/i })).toBeInTheDocument();
    expect(screen.getByText(/run verification to calculate a grade/i)).toBeInTheDocument();
  });

  it('supports keyboard tab navigation and links each product tab to its tabpanel', async () => {
    const user = userEvent.setup();
    render(<ControlledResultsPane />);

    const tablist = screen.getByRole('tablist', { name: /product grades/i });
    expect(tablist).toBeInTheDocument();

    const tornadoTab = screen.getByRole('tab', { name: /tornado/i });
    const windTab = screen.getByRole('tab', { name: /wind/i });
    const hailTab = screen.getByRole('tab', { name: /hail/i });

    expect(tornadoTab).toHaveAttribute('aria-selected', 'true');
    expect(windTab).toHaveAttribute('aria-selected', 'false');

    const initialPanel = screen.getByRole('tabpanel');
    expect(initialPanel).toHaveAttribute('aria-labelledby', tornadoTab.id);
    expect(tornadoTab).toHaveAttribute('aria-controls', initialPanel.id);

    await user.click(tornadoTab);
    expect(tornadoTab).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(windTab).toHaveFocus();
    expect(windTab).toHaveAttribute('aria-selected', 'true');
    expect(tornadoTab).toHaveAttribute('aria-selected', 'false');

    const windPanel = screen.getByRole('tabpanel');
    expect(windPanel).toHaveAttribute('aria-labelledby', windTab.id);
    expect(windTab).toHaveAttribute('aria-controls', windPanel.id);

    await user.keyboard('{End}');
    expect(hailTab).toHaveFocus();
    expect(hailTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Home}');
    expect(tornadoTab).toHaveFocus();
    expect(tornadoTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(hailTab).toHaveFocus();
    expect(hailTab).toHaveAttribute('aria-selected', 'true');
  });
});