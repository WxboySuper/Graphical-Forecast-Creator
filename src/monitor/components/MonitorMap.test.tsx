/**
 * Monitor map stale-chunk test: a deploy that replaces the hashed legend assets reloads the page once.
 */
import { render, screen, waitFor } from '@testing-library/react';
import MonitorMap from './MonitorMap';
import type { MesoscaleCatalogParameter } from '../../mesoscale';

jest.mock('./useMonitorOlMap', () => ({ useMonitorOlMap: jest.fn() }));

jest.mock('./MonitorMesoscaleLegend', () => {
  throw new Error('Unable to preload CSS for https://gfc.example.test/assets/MonitorMesoscaleLegend-abc.css');
});

describe('MonitorMap', () => {
  it('renders an accessible focusable map viewport without duplicate outer aria-label', () => {
    render(
      <MonitorMap
        mapView={{ center: [35, -97], zoom: 5 }}
        radarLayer={null}
        radarOpacity={1}
        satelliteLayer={null}
        satelliteOpacity={1}
        outlookType="categorical"
        stormReports={[]}
        alertsCollection={{ type: 'FeatureCollection', features: [] }}
        alertsOpacity={1}
        mesoscaleDiscussions={{ type: 'FeatureCollection', features: [] }}
        referenceAttributions={[]}
      />,
    );

    const labeledElements = screen.getAllByLabelText('Monitor map');
    expect(labeledElements).toHaveLength(1);

    const viewport = screen.getByRole('region', { name: 'Monitor map' });
    expect(viewport).toBe(labeledElements[0]);
    expect(viewport).toHaveClass('monitor-map__viewport');
    expect(viewport).toHaveAttribute('tabindex', '0');
    expect(viewport).toHaveAttribute('aria-roledescription', 'interactive map');
    expect(viewport).toHaveAccessibleDescription(/arrow keys/i);
  });

  it('reloads once instead of failing when the legend assets are gone', async () => {
    render(
      <MonitorMap
        mapView={{ center: [35, -97], zoom: 5 }}
        radarLayer={null}
        radarOpacity={1}
        satelliteLayer={null}
        satelliteOpacity={1}
        outlookType="categorical"
        stormReports={[]}
        alertsCollection={{ type: 'FeatureCollection', features: [] }}
        alertsOpacity={1}
        mesoscaleDiscussions={{ type: 'FeatureCollection', features: [] }}
        referenceAttributions={[]}
        mesoscaleLegend={[{} as MesoscaleCatalogParameter]}
      />
    );

    await waitFor(() => expect(sessionStorage.getItem('gfc-chunk-reload:monitor-mesoscale-legend')).toBe('1'));
  });
});
