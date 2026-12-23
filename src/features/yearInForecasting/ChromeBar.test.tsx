/** Review control stays dev-only while the voice switch keeps accessible names on small screens. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ChromeBar } from './ChromeBar';
import { buildCopy, type Voice } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { deriveYear } from './model';

const data = YEAR_IN_FORECASTING_FIXTURES.dense;
const copy = buildCopy({ voice: 'playful', data, derived: deriveYear(data) });

const renderBar = ({
  showReview,
  voice = 'playful',
  onChangeVoice = jest.fn(),
}: {
  showReview: boolean;
  voice?: Voice;
  onChangeVoice?: (voice: Voice) => void;
}) =>
  render(
    <ChromeBar
      copy={copy}
      voice={voice}
      reviewOpen={false}
      showReview={showReview}
      onChangeVoice={onChangeVoice}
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

  test('keeps both voice options named and usable on phones', () => {
    const onChangeVoice = jest.fn();
    renderBar({ showReview: false, onChangeVoice });

    const group = screen.getByRole('group', { name: 'Voice' });
    const playful = within(group).getByRole('button', { name: 'Playful' });
    const discussion = within(group).getByRole('button', { name: 'Discussion' });
    expect(playful).not.toHaveAttribute('aria-hidden');
    expect(playful).toHaveAttribute('aria-pressed', 'true');
    expect(discussion).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(discussion);
    expect(onChangeVoice).toHaveBeenCalledWith('discussion');
  });
});
