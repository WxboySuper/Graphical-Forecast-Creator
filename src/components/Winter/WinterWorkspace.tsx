/**
 * Winter forecast workspace shell: the placeholder frame for Forecast > Winter.
 * It renders no data tools yet. Later Winter steps add the map, products, and
 * persistence behind this shell.
 */
import { useEffect, type FC } from 'react';
import { getForecastWorkspace } from '../../config/forecastWorkspaces';
import { trackEvent } from '../../lib/telemetry/events';

/** Renders the empty Winter shell and records one workspace-open usage event. */
export const WinterWorkspace: FC = () => {
  const workspace = getForecastWorkspace('winter');

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
  }, []);

  return (
    <main className="p-6">
      <h1 className="text-2xl font-semibold">Winter workspace</h1>
      <p className="mt-2">{workspace?.description}</p>
      <p className="mt-2 text-muted-foreground">Winter workspace foundations are under construction.</p>
    </main>
  );
};

export default WinterWorkspace;
