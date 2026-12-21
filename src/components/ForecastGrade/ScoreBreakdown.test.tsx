/**
 * ScoreBreakdown tests. Verify accessible table names, column header scope,
 * data-selected row styling, and keyboard/pointer toggle button behavior.
 */
import React, { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentKey, ProductGrade } from '../../utils/verificationV2';
import ScoreBreakdown from './ScoreBreakdown';

const sampleProduct: ProductGrade = {
  product: 'tornado',
  label: 'Tornado',
  grade: 84.0,
  letter: 'B',
  applicable: true,
  reportCount: 3,
  components: [
    {
      key: 'eventCapture',
      label: 'Event capture',
      weight: 35,
      applicable: true,
      score: 0.85,
      detail: '3/3 reports inside outlook',
    },
    {
      key: 'tierPlacement',
      label: 'Tier-aware placement',
      weight: 30,
      applicable: true,
      score: 0.82,
      detail: 'Peak tier matched peak report',
    },
  ],
  diagnostics: [
    {
      key: 'probabilitySkill',
      label: 'Probability skill',
      weight: 0,
      applicable: true,
      score: 0.74,
      detail: 'Brier skill vs climatology',
    },
  ],
};

const ControlledScoreBreakdown: React.FC<{ onSelectSpy?: jest.Mock }> = ({ onSelectSpy }) => {
  const [activeComponent, setActiveComponent] = useState<ComponentKey | null>(null);
  return (
    <ScoreBreakdown
      product={sampleProduct}
      activeComponent={activeComponent}
      open
      onSelectComponent={(key) => {
        onSelectSpy?.(key);
        setActiveComponent(key);
      }}
    />
  );
};

describe('ScoreBreakdown', () => {
  it('exposes accessible names and scoped column headers for both breakdown and diagnostics tables', () => {
    render(<ControlledScoreBreakdown />);

    const breakdownTable = screen.getByRole('table', { name: /tornado score breakdown/i });
    const diagnosticsTable = screen.getByRole('table', { name: /tornado technical diagnostics/i });

    const breakdownHeaders = within(breakdownTable).getAllByRole('columnheader');
    expect(breakdownHeaders).toHaveLength(4);
    breakdownHeaders.forEach((header) => {
      expect(header).toHaveAttribute('scope', 'col');
    });

    const diagnosticHeaders = within(diagnosticsTable).getAllByRole('columnheader');
    expect(diagnosticHeaders).toHaveLength(3);
    diagnosticHeaders.forEach((header) => {
      expect(header).toHaveAttribute('scope', 'col');
    });

    const allRows = [
      ...within(breakdownTable).getAllByRole('row').slice(1),
      ...within(diagnosticsTable).getAllByRole('row').slice(1),
    ];
    allRows.forEach((row) => {
      expect(row).not.toHaveAttribute('aria-selected');
      expect(row).not.toHaveAttribute('tabindex');
      expect(row).toHaveAttribute('data-selected', 'false');
    });
  });

  it('toggles component and diagnostic selection with Enter, Space, and pointer clicks', async () => {
    const user = userEvent.setup();
    const onSelectSpy = jest.fn();
    render(<ControlledScoreBreakdown onSelectSpy={onSelectSpy} />);

    const breakdownTable = screen.getByRole('table', { name: /tornado score breakdown/i });
    const captureButton = screen.getByRole('button', { name: /event capture/i });
    const captureRow = within(breakdownTable).getAllByRole('row')[1];

    expect(captureButton).toHaveAttribute('aria-pressed', 'false');
    expect(captureRow).toHaveAttribute('data-selected', 'false');

    captureButton.focus();
    await user.keyboard('{Enter}');
    expect(captureButton).toHaveAttribute('aria-pressed', 'true');
    expect(captureRow).toHaveAttribute('data-selected', 'true');
    expect(onSelectSpy).toHaveBeenCalledTimes(1);
    expect(onSelectSpy).toHaveBeenLastCalledWith('eventCapture');

    await user.keyboard(' ');
    expect(captureButton).toHaveAttribute('aria-pressed', 'false');
    expect(captureRow).toHaveAttribute('data-selected', 'false');
    expect(onSelectSpy).toHaveBeenCalledTimes(2);
    expect(onSelectSpy).toHaveBeenLastCalledWith(null);

    const diagnosticButton = screen.getByRole('button', { name: /probability skill/i });
    await user.click(diagnosticButton);
    expect(diagnosticButton).toHaveAttribute('aria-pressed', 'true');
    expect(onSelectSpy).toHaveBeenCalledTimes(3);
    expect(onSelectSpy).toHaveBeenLastCalledWith('probabilitySkill');
  });
});
