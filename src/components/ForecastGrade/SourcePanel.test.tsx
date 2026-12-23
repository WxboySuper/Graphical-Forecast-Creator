/**
 * SourcePanel tests. Verify the package strip reports the same formula version
 * as the rest of the Forecast Grade page instead of a hard-coded engine label.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { FORECAST_GRADE_FORMULA_VERSION } from '../../utils/verificationV2';
import SourcePanel from './SourcePanel';

describe('SourcePanel', () => {
  it('shows the engine label from the shared formula version constant', () => {
    render(
      <SourcePanel
        tier="premium"
        availableSources={[]}
        hasForecast
        sourceLabel="demo.json"
        useToday
        reportDate=""
        canRun
        isRunning={false}
        error={null}
        onFile={jest.fn()}
        onUseTodayChange={jest.fn()}
        onReportDateChange={jest.fn()}
        onRun={jest.fn()}
        onReset={jest.fn()}
      />
    );

    const strip = screen.getByLabelText('Verification package status');
    expect(strip).toHaveTextContent(`ENGINE ${FORECAST_GRADE_FORMULA_VERSION}`);
    expect(strip).not.toHaveTextContent('GFC-VER-1');
  });
});
