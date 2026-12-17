/** Props shared by every scene view. */
import type { YearCopy, Voice } from './copy';
import type { YearInForecastingData } from './fixtures';
import type { DerivedYear } from './model';

export interface SceneProps {
  data: YearInForecastingData;
  derived: DerivedYear;
  copy: YearCopy;
  voice: Voice;
  reducedMotion: boolean;
  active: boolean;
}
