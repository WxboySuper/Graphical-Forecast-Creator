/* eslint-disable testing-library/no-node-access -- the dashboard cards have no ARIA roles; their element ids are the contract under test. */
/**
 * Runs the owner-only usage dashboard (cloudflare/telemetry/admin-page.mjs) in jsdom. The page ships from the
 * Telemetry Worker, but Jest only roots at src/, so this suite lives here. It executes the page's own inline
 * script against stubbed /admin JSON responses.
 */
import { waitFor } from '@testing-library/react';
import { renderUsagePage } from '../../../cloudflare/telemetry/admin-page.mjs';

const NONCE = 'abcdefghijklmnop';
const today = new Date().toISOString().slice(0, 10);

type Reply = { status: number; body: unknown };
type Routes = Record<string, () => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>;

const reply = ({ status, body }: Reply) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const emptyPage = (): Routes => ({
  '/admin/overview': () => reply({ status: 200, body: { dailyVisitors: [], dau: [], roughMau: 0, roughMauWindowDays: 30, totalAccounts: null, overlapCaveat: '' } }),
  '/admin/pages': () => reply({ status: 200, body: { data: [] } }),
  '/admin/locations': () => reply({ status: 200, body: { data: [] } }),
});

const eventRow = (overrides: Record<string, unknown>) => ({
  event: 'page_view', detail: '', version: '2.0.0', platform: '', day: today, count: 1, ...overrides,
});

/** Mounts the rendered dashboard markup and runs its own script against the given routes. */
const mountDashboard = (routes: Routes) => {
  const html = renderUsagePage(NONCE);
  // Parsed rather than matched with regular expressions, so tag case and attributes do not matter.
  const page = new DOMParser().parseFromString(html, 'text/html');
  const script = page.querySelector('script[nonce]')?.textContent ?? '';
  page.querySelectorAll('script').forEach((element) => element.remove());
  document.body.innerHTML = page.body.innerHTML;
  global.fetch = jest.fn((url: string) => {
    const path = String(url).split('?')[0];
    const route = routes[path];
    if (!route) throw new Error(`unexpected request ${path}`);
    return route();
  }) as unknown as typeof fetch;
  // The page script is the code under test. It reads the DOM above and fetches the routes stubbed here.
  window.eval(script);
};

const platformsText = () => document.getElementById('platforms')?.textContent ?? '';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('usage dashboard desktop card', () => {
  it('keeps the web totals and adds a note when a period has no desktop events', async () => {
    mountDashboard({
      ...emptyPage(),
      '/admin/events': () => reply({ status: 200, body: { days: 30, data: [eventRow({ event: 'page_view', detail: '/forecast', count: 5 })] } }),
    });

    await waitFor(() => expect(platformsText()).toContain('No desktop app events in this period.'));
    expect(platformsText()).toContain('Web');
    expect(platformsText()).toContain('5');
  });

  it('reports a failed events request in the Desktop card instead of leaving it loading', async () => {
    mountDashboard({
      ...emptyPage(),
      '/admin/events': () => reply({ status: 500, body: { error: 'Analytics query failed' } }),
    });

    await waitFor(() => expect(platformsText()).toContain('Analytics query failed'));
    expect(platformsText()).not.toContain('Loading');
  });

  it('drops the previous desktop counts when a refresh fails', async () => {
    let calls = 0;
    mountDashboard({
      ...emptyPage(),
      '/admin/events': () => {
        calls += 1;
        return calls === 1
          ? reply({ status: 200, body: { days: 30, data: [eventRow({ event: 'desktop_launch', platform: 'desktop-windows', count: 3 })] } })
          : reply({ status: 500, body: { error: 'Analytics query failed' } });
      },
    });

    await waitFor(() => expect(platformsText()).toContain('Desktop (Windows)'));
    (document.getElementById('refresh') as HTMLButtonElement).click();

    await waitFor(() => expect(platformsText()).toContain('Analytics query failed'));
    expect(platformsText()).not.toContain('Desktop (Windows)');
  });
});
