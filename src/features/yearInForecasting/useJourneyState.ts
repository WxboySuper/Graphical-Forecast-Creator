/** Journey playback state and the rhythm scene's map spotlight. */
import { useCallback, useEffect, useState } from 'react';
import type { SceneId } from './scenes';

export interface JourneyState {
  journeyKey: number;
  journeyStep: number;
  journeyDone: boolean;
  rhythmHighlight: number[] | null;
  setRhythmHighlight: (months: number[] | null) => void;
  replayJourney: () => void;
  handleJourneyMonth: (stopIndex: number) => void;
  handleJourneyDone: () => void;
}

/** Owns journey playback state and the rhythm scene map spotlight. */
export const useJourneyState = ({ sceneId, dataSet }: { sceneId: SceneId; dataSet: string }): JourneyState => {
  const [journeyKey, setJourneyKey] = useState(0);
  const [journeyStep, setJourneyStep] = useState(0);
  const [journeyDone, setJourneyDone] = useState(false);
  const [rhythmHighlight, setRhythmHighlight] = useState<number[] | null>(null);

  // Every entry into the journey restarts the camera loop; any scene or data change clears the map spotlight.
  useEffect(() => {
    if (sceneId === 'journey') {
      setJourneyKey((key) => key + 1);
      setJourneyStep(0);
      setJourneyDone(false);
    }
    setRhythmHighlight(null);
  }, [sceneId, dataSet]);

  const replayJourney = useCallback(() => {
    setJourneyKey((key) => key + 1);
    setJourneyStep(0);
    setJourneyDone(false);
  }, []);
  const handleJourneyMonth = useCallback((stopIndex: number) => setJourneyStep(stopIndex), []);
  const handleJourneyDone = useCallback(() => setJourneyDone(true), []);

  return {
    journeyKey,
    journeyStep,
    journeyDone,
    rhythmHighlight,
    setRhythmHighlight,
    replayJourney,
    handleJourneyMonth,
    handleJourneyDone,
  };
};
