import { render } from '@testing-library/react';
import { buildCopy } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { deriveYear } from './model';
import { SceneStage, type SceneStageProps } from './SceneStage';

const sparse = YEAR_IN_FORECASTING_FIXTURES.sparse;
const derived = deriveYear(sparse);

const renderStage = (sceneId: 'graded' | 'hazards') => {
  const props: SceneStageProps = {
    sceneId,
    dataSet: 'sparse',
    data: sparse,
    derived,
    copy: buildCopy({ voice: 'playful', data: sparse, derived }),
    voice: 'playful',
    reducedMotion: false,
    map: null,
    fontsReady: true,
    fontsFailed: false,
    mapFailed: false,
    journeyStep: 0,
    journeyDone: false,
    onReplayJourney: jest.fn(),
    onReplayAll: jest.fn(),
    onHighlight: jest.fn(),
  };
  return render(<SceneStage {...props} />);
};

describe('SceneStage', () => {
  test.each(['graded', 'hazards'] as const)('omits the %s stage when its data is missing', (sceneId) => {
    const { container } = renderStage(sceneId);
    // The regression is an empty section with no accessible role or name to query.
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
    expect(container.querySelector('.yif-scene')).not.toBeInTheDocument();
  });
});
