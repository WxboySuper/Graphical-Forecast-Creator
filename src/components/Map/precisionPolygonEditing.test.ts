/**
 * Precision polygon editing tests. Verify vertex and geometry edits preserve the map editor's precision rules and actions.
 */
import {
  getMapToolbarHelpText,
  matchesPrecisionEditTier,
  PAN_MODE_VERTEX_EDIT_HELP,
} from './precisionPolygonEditing';

describe('precisionPolygonEditing', () => {
  it('mentions vertex removal shortcut and polygon details once in pan-mode help', () => {
    expect(PAN_MODE_VERTEX_EDIT_HELP).toContain('Click a polygon for details');
    expect(PAN_MODE_VERTEX_EDIT_HELP).toContain('Alt or Shift+click');
    expect(PAN_MODE_VERTEX_EDIT_HELP.split('Pan mode:').length - 1).toBe(1);
    expect(PAN_MODE_VERTEX_EDIT_HELP.length).toBeLessThan(120);
  });

  it('returns single pan help string without duplicating the prefix', () => {
    const helpText = getMapToolbarHelpText({
      interactionMode: 'pan',
      editBehavior: 'step',
      stepDirection: 'up',
      activeProbability: '2%',
      paintBucketFeedback: null,
    });

    expect(helpText).toBe(PAN_MODE_VERTEX_EDIT_HELP);
    expect(helpText.match(/Pan mode:/g)).toHaveLength(1);
  });

  it('matches both outlook type and probability for editing', () => {
    const feature = { get: (key: string) => ({ outlookType: 'tornado', probability: '5%' }[key]) };

    expect(matchesPrecisionEditTier(feature, 'tornado', '5%')).toBe(true);
    expect(matchesPrecisionEditTier(feature, 'wind', '5%')).toBe(false);
    expect(matchesPrecisionEditTier(feature, 'tornado', '15%')).toBe(false);
  });
});