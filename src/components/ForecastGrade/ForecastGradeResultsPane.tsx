/**
 * Forecast-grade results pane. Composes the headline, quality, evidence, trend,
 * progress, and product-grade sections for a completed or active verification.
 */
/**
 * Forecast Grade results pane. It renders grade cards, evidence summaries, and
 * detail interactions from the verification result supplied by its parent.
 */
import React, { useState } from 'react';
import type { StormReport } from '../../types/stormReports';
import type { GradeCard } from '../../types/forecastGrade';
import type { ComponentKey, PackageGrade, ProductGrade, ProductKind } from '../../utils/verificationV2';
import { TabsContent } from '../ui/tabs';
import GradeHeadline from './GradeHeadline';
import ScoreBreakdown from './ScoreBreakdown';
import DataQualityPanel from './DataQualityPanel';
import ReportTable from './ReportTable';
import DatEvidencePanel from './DatEvidencePanel';
import GradeTrendChart from './GradeTrendChart';
import RunProgress from './RunProgress';
import type { useForecastGrade } from './useForecastGrade';

type GradeState = ReturnType<typeof useForecastGrade>;

interface ForecastGradeResultsPaneProps {
  grade: GradeState;
  activeProductGrade?: ProductGrade;
  activeComponent: ComponentKey | null;
  onSelectComponent: (key: ComponentKey | null) => void;
  selectedReportId: string | null;
  onSelectReport: (report: StormReport | null) => void;
  onSelectProduct: (product: ProductKind) => void;
  onSelectHistoryCard: (card: GradeCard) => void;
  result?: PackageGrade | null;
}

/** Presents empty, in-progress, and completed verification results. */
const ForecastGradeResultsPane: React.FC<ForecastGradeResultsPaneProps> = ({
  grade,
  activeProductGrade,
  activeComponent,
  onSelectComponent,
  selectedReportId,
  onSelectReport,
  onSelectProduct,
  onSelectHistoryCard,
  result,
}) => {
  const [openSection, setOpenSection] = useState<'breakdown' | 'quality' | 'reports' | 'dat' | null>(null);
  /** Keeps only one results disclosure open at a time. */
  const toggleSection = (section: 'breakdown' | 'quality' | 'reports' | 'dat') =>
    setOpenSection((current) => (current === section ? null : section));

  const isRunning = grade.phase === 'running';

  return (
  <div className="fg-results-pane">
    {!result && !isRunning && (
      <section className="fg-empty-results" aria-label="Verification result summary">
        <div className="fg-grade-eyebrow">Overall Grade</div>
        <div className="fg-empty-grade">— <span>/ 100</span></div>
        <div className="fg-empty-status">Run verification to calculate a grade</div>
        <div className="fg-empty-divider" />
        <p>Hazard scores and the verification summary will appear here after the package and SPC report date are ready.</p>
      </section>
    )}
    {isRunning && (
      <section className="fg-grading-state" aria-label="Verification in progress" aria-live="polite">
        <div className="fg-grading-state__eyebrow">Verification in progress</div>
        <div className="fg-grading-state__heading">
          <div>
            <h3>Building your grade</h3>
            <p>Comparing the forecast with SPC evidence. This panel will update when the score is ready.</p>
          </div>
          <span className="fg-grading-state__spinner" aria-hidden="true" />
        </div>
        <RunProgress progress={grade.progress} />
      </section>
    )}

    {result && (
      <GradeHeadline
        pkg={result}
        activeProduct={grade.activeProduct}
        onSelectProduct={onSelectProduct}
        className="mt-3"
      >
        {result.products.map((product) => (
          <TabsContent
            key={product.product}
            value={product.product}
            className="fg-product-tabpanel mt-0"
          >
            {product.product === grade.activeProduct && (
              <>
                {activeProductGrade && (
                  <ScoreBreakdown
                    product={activeProductGrade}
                    activeComponent={activeComponent}
                    onSelectComponent={onSelectComponent}
                    open={openSection === 'breakdown'}
                    onToggle={() => toggleSection('breakdown')}
                  />
                )}
                <DataQualityPanel
                  pkg={result}
                  open={openSection === 'quality'}
                  onToggle={() => toggleSection('quality')}
                />
                <ReportTable
                  reports={grade.reports}
                  product={grade.activeProduct}
                  selectedId={selectedReportId}
                  onSelect={onSelectReport}
                  open={openSection === 'reports'}
                  onToggle={() => toggleSection('reports')}
                />
                <DatEvidencePanel
                  evidence={grade.datEvidence}
                  error={grade.datError}
                  open={openSection === 'dat'}
                  onToggle={() => toggleSection('dat')}
                />
              </>
            )}
          </TabsContent>
        ))}
      </GradeHeadline>
    )}

    {grade.tier !== 'signed-out' && (
      <div className="mt-3">
        <GradeTrendChart cards={grade.cards} onSelectCard={onSelectHistoryCard} />
      </div>
    )}
  </div>
  );
};

export default ForecastGradeResultsPane;