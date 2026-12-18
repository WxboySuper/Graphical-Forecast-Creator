/** Review control stays in the chrome only when the dev switch allows it. */
import { render, screen } from '@testing-library/react';
import { ChromeBar } from './ChromeBar';
import { buildCopy } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { deriveYear } from './model';

const data = YEAR_IN_FORECASTING_FIXTURES.dense;
const copy = buildCopy({ voice: 'playful', data, derived: deriveYear(data) });

const renderBar = ({ showReview }: { showReview: boolean }) =>
  render(
    <ChromeBar
      copy={copy}
      voice="playful"
      reviewOpen={false}
      showReview={showReview}
      onChangeVoice={jest.fn()}
      onOpenReview={jest.fn()}
      onSkipToCard={jest.fn()}
    />,
  );

describe('ChromeBar', () => {
  test('shows the Review trigger in development mode', () => {
    renderBar({ showReview: true });
    expect(screen.getByRole('button', { name: 'Review' })).toBeInTheDocument();
  });

  test('hides the Review trigger when the dev switch is off', () => {
    renderBar({ showReview: false });
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument();
  });
});
