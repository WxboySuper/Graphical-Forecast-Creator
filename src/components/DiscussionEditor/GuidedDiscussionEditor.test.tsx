/**
 * Guided discussion editor tests. Verify structured section editing and submission
 * behavior for the guided meteorological discussion workflow.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import GuidedDiscussionEditor from './GuidedDiscussionEditor';
import type { GuidedDiscussionData } from '../../types/outlooks';

const content: GuidedDiscussionData = {
  synopsis: 'Initial synopsis',
  meteorologicalSetup: '',
  severeWeatherExpectations: '',
  timing: '',
  regionalBreakdown: '',
  additionalConsiderations: '',
};

describe('GuidedDiscussionEditor', () => {
  test('renders all guided sections and updates the targeted field', () => {
    const onChange = jest.fn();
    render(<GuidedDiscussionEditor content={content} onChange={onChange} />);

    expect(screen.getByText('SUMMARY')).toBeInTheDocument();
    expect(screen.getByText('METEOROLOGICAL SETUP')).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(6);

    fireEvent.change(screen.getByDisplayValue('Initial synopsis'), {
      target: { value: 'Updated synopsis' },
    });

    expect(onChange).toHaveBeenCalledWith({
      ...content,
      synopsis: 'Updated synopsis',
    });
  });

  test('associates every section header and prompt with its textarea', () => {
    render(<GuidedDiscussionEditor content={content} onChange={jest.fn()} />);

    const expectedSections = [
      {
        header: 'SUMMARY',
        prompt:
          'What is the overall severe weather threat for this outlook period? Describe the areas at risk and primary hazards expected.',
      },
      {
        header: 'METEOROLOGICAL SETUP',
        prompt:
          'What synoptic and mesoscale features are driving this event? Describe patterns, boundaries, moisture sources, and forcing mechanisms.',
      },
      {
        header: 'SEVERE WEATHER EXPECTATIONS',
        prompt:
          'What severe hazards are expected and why? Discuss instability, shear profiles, storm modes, and specific threat magnitudes.',
      },
      {
        header: 'TIMING',
        prompt:
          'When will severe weather occur? Describe initiation, peak activity, and evolution throughout the period.',
      },
      {
        header: 'REGIONAL BREAKDOWN',
        prompt:
          'Are there meaningful regional differences? Describe variations in timing, threat levels, or hazard types across your outlook area.',
      },
      {
        header: 'ADDITIONAL CONSIDERATIONS',
        prompt:
          'What uncertainties or conditional factors exist? Mention model disagreements, potential upgrades/downgrades, or alternative scenarios.',
      },
    ];

    for (const { header, prompt } of expectedSections) {
      const textarea = screen.getByLabelText(header);
      expect(textarea.tagName).toBe('TEXTAREA');
      expect(textarea).toHaveAccessibleDescription(prompt);
    }
  });

  test('generates distinct ids across multiple mounted instances and preserves onChange handling', () => {
    const firstOnChange = jest.fn();
    const secondOnChange = jest.fn();

    render(
      <>
        <GuidedDiscussionEditor content={content} onChange={firstOnChange} />
        <GuidedDiscussionEditor content={content} onChange={secondOnChange} />
      </>
    );

    const textareas = screen.getAllByRole('textbox');
    expect(textareas).toHaveLength(12);

    const ids = textareas.map((textarea) => textarea.getAttribute('id'));
    expect(ids.every((id) => Boolean(id))).toBe(true);
    expect(new Set(ids).size).toBe(12);

    const describedByIds = textareas.map((textarea) => textarea.getAttribute('aria-describedby'));
    expect(describedByIds.every((id) => Boolean(id))).toBe(true);
    expect(new Set(describedByIds).size).toBe(12);

    const [firstSummary, secondSummary] = screen.getAllByLabelText('SUMMARY');
    fireEvent.change(firstSummary, { target: { value: 'First editor update' } });
    fireEvent.change(secondSummary, { target: { value: 'Second editor update' } });

    expect(firstOnChange).toHaveBeenCalledWith({
      ...content,
      synopsis: 'First editor update',
    });
    expect(secondOnChange).toHaveBeenCalledWith({
      ...content,
      synopsis: 'Second editor update',
    });
  });
});