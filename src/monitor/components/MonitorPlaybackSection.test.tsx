/**
 * Monitor playback tests. Verify the Playback button only claims Pause while an animated layer is on.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import MonitorPlaybackSection from './MonitorPlaybackSection';
import { DEFAULT_MONITOR_SETTINGS, type MonitorSettings } from '../types';

const playingSettings: MonitorSettings = {
  ...DEFAULT_MONITOR_SETTINGS,
  animationEnabled: true,
  radarMode: 'mrms-conus',
  satelliteProduct: 'none',
  alertsEnabled: false,
};

const renderPlayback = (settings: MonitorSettings) => render(
  <MonitorPlaybackSection
    settings={settings}
    syncLabel="Local settings"
    onAnimationEnabledChange={jest.fn()}
    onAnimationSpeedChange={jest.fn()}
  />,
);

describe('MonitorPlaybackSection', () => {
  it('stops claiming Pause after the radar is switched off mid-playback', () => {
    const { rerender } = renderPlayback(playingSettings);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle playback controls' }));
    expect(screen.getByRole('button', { name: /Pause/ })).toBeEnabled();

    rerender(
      <MonitorPlaybackSection
        settings={{ ...playingSettings, radarMode: 'none' }}
        syncLabel="Local settings"
        onAnimationEnabledChange={jest.fn()}
        onAnimationSpeedChange={jest.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Pause/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Play/ })).toBeDisabled();
  });

  it('keeps Pause while an animated layer is on', () => {
    renderPlayback(playingSettings);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle playback controls' }));

    expect(screen.getByRole('button', { name: /Pause/ })).toBeEnabled();
  });
});
