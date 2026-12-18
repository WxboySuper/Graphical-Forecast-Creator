/** Reads and writes the `?voice`, `?data`, and `?motion` review switches in the address bar. */
import { resolveVoice, type Voice } from './copyTypes';
import { resolveDataSetId, type DataSetId } from './fixtures';
import { isFixtureDataEnabled } from './reviewTools';

export interface InitialParams {
  voice: Voice;
  dataSet: DataSetId;
  motionForced: boolean;
}

export interface UrlSettings {
  voice: Voice;
  dataSet: DataSetId;
  motion: boolean;
}

/** Reads voice, data set, and forced motion from the query string. */
export const readInitialParams = (): InitialParams => {
  if (typeof window === 'undefined') {
    return { voice: 'playful', dataSet: 'dense', motionForced: false };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    voice: resolveVoice(params.get('voice')),
    dataSet: isFixtureDataEnabled() ? resolveDataSetId(params.get('data')) : 'dense',
    motionForced: params.get('motion') === 'reduce',
  };
};

/** Writes or removes the voice query parameter. */
const applyVoiceParam = ({ params, voice }: { params: URLSearchParams; voice: Voice }): void => {
  if (voice === 'playful') params.delete('voice');
  else params.set('voice', voice);
};

/** Writes or removes the dev-only data query parameter. */
const applyDataParam = ({ params, dataSet }: { params: URLSearchParams; dataSet: DataSetId }): void => {
  if (isFixtureDataEnabled() && dataSet === 'sparse') params.set('data', 'sparse');
  else params.delete('data');
};

/** Writes or removes the motion query parameter. */
const applyMotionParam = ({ params, motion }: { params: URLSearchParams; motion: boolean }): void => {
  if (motion) params.set('motion', 'reduce');
  else params.delete('motion');
};

/** Updates the query string in place without adding history entries. */
export const syncUrl = (next: UrlSettings): void => {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  applyVoiceParam({ params, voice: next.voice });
  applyDataParam({ params, dataSet: next.dataSet });
  applyMotionParam({ params, motion: next.motion });
  const query = params.toString();
  const suffix = query ? `?${query}` : '';
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${suffix}${window.location.hash}`);
};
