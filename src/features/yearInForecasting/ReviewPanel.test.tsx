/** Review drawer focus stays inside the modal and returns to its opener on close. */
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { deriveYear } from './model';
import { getScenes } from './scenes';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { ReviewPanel } from './ReviewPanel';

const data = YEAR_IN_FORECASTING_FIXTURES.dense;
const derived = deriveYear(data);
const scenes = getScenes(data);

const ReviewHarness: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open review
      </button>
      {open ? (
        <ReviewPanel
          voice="playful"
          onChangeVoice={jest.fn()}
          dataSet="dense"
          onChangeDataSet={jest.fn()}
          reducedMotion={false}
          motionForced={false}
          onChangeMotionForced={jest.fn()}
          scenes={scenes}
          currentScene="cover"
          derived={derived}
          onJump={jest.fn()}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
};

describe('ReviewPanel', () => {
  test('traps focus inside the drawer and restores focus to the opener when closed', () => {
    render(<ReviewHarness />);
    const opener = screen.getByRole('button', { name: 'Open review' });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole('dialog', { name: 'Review controls' });
    const close = screen.getByRole('button', { name: 'Close review' });
    expect(close).toHaveFocus();

    const dialogButtons = within(dialog).getAllByRole('button');
    const lastDialogButton = dialogButtons[dialogButtons.length - 1];
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(lastDialogButton).toHaveFocus();
    expect(close).not.toHaveFocus();

    fireEvent.keyDown(window, { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Review controls' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  test('marks only the active SceneJumpList button with aria-current="step" and omits aria-pressed', () => {
    const onJump = jest.fn();
    render(
      <ReviewPanel
        voice="playful"
        onChangeVoice={jest.fn()}
        dataSet="dense"
        onChangeDataSet={jest.fn()}
        reducedMotion={false}
        motionForced={false}
        onChangeMotionForced={jest.fn()}
        scenes={scenes}
        currentScene={scenes[1]}
        derived={derived}
        onJump={onJump}
        onClose={jest.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Review controls' });
    const sceneButtons = within(dialog)
      .getAllByRole('button')
      .filter((button) => /^\d{2}/.test(button.textContent ?? ''));

    expect(sceneButtons.length).toBe(scenes.length);
    sceneButtons.forEach((button, index) => {
      expect(button).not.toHaveAttribute('aria-pressed');
      if (index === 1) {
        expect(button).toHaveAttribute('aria-current', 'step');
      } else {
        expect(button).not.toHaveAttribute('aria-current');
      }
    });
  });
});
