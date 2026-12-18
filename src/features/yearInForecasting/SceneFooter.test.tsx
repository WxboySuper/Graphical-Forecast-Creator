/** Scene footer accessible names come from copy and stay aligned with tooltips. */
import { render, screen } from '@testing-library/react';
import { buildCopy } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { deriveYear } from './model';
import { SceneFooter } from './SceneFooter';
import { nextButtonLabel } from './sceneView';
import type { SceneId } from './scenes';

const data = YEAR_IN_FORECASTING_FIXTURES.dense;
const copy = buildCopy({ voice: 'discussion', data, derived: deriveYear(data) });
const scenes: SceneId[] = ['cover', 'volume', 'rhythm'];
const nextLabel = nextButtonLabel({ copy, index: 1, total: scenes.length });

const renderFooter = () =>
  render(
    <SceneFooter
      copy={copy}
      scenes={scenes}
      sceneIndex={1}
      total={scenes.length}
      onPrev={jest.fn()}
      onNext={jest.fn()}
      onGoTo={jest.fn()}
    />,
  );

describe('SceneFooter', () => {
  test('uses copy for navigation labels and keeps the next name and tooltip in sync', () => {
    renderFooter();

    expect(screen.getByRole('button', { name: copy.chrome.prev })).toHaveAttribute('title', copy.chrome.prev);
    expect(screen.getByRole('group', { name: copy.chrome.scenesLabel })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `${copy.chrome.goToScene} 1: ${copy.sceneTitles.cover}` }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: nextLabel })).toHaveAttribute('title', nextLabel);
  });
});
