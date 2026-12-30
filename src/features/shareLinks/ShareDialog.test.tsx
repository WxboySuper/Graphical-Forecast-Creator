import { getWorkflowTemplateById } from '../../components/ForecastWorkflow/workflowTemplates';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fetchBetaApi, isBetaClerkD1Mode } from '../../auth/clerkAuthBackend';
import { flag } from '../../config/flags';
import { trackEvent } from '../../lib/telemetry';
import type { ForecastCycle } from '../../types/outlooks';
import { ShareDialog } from './ShareDialog';

jest.mock('../../auth/clerkAuthBackend', () => ({ fetchBetaApi: jest.fn(), isBetaClerkD1Mode: jest.fn(() => true) }));
jest.mock('../../config/flags', () => ({ flag: jest.fn(() => true) }));
jest.mock('../../lib/telemetry', () => ({ trackEvent: jest.fn() }));

const day = { metadata: { validDate: 'today', issueDate: 'today', issuanceTime: '0600' }, data: { wind: new Map() } };
const cycle = { cycleDate: '2026-05-01', currentDay: 1, days: {
  1: { ...day, day: 1 },
  2: { ...day, day: 2, discussion: {
    mode: 'diy', diyContent: 'Wind', forecasterName: 'private', lastModified: 'private',
    validStart: '2026-05-02T12:00:00Z', validEnd: '2026-05-03T12:00:00Z',
   } },
} } as unknown as ForecastCycle;
const link = { id: 'example', days: [2], cycleDate: cycle.cycleDate, expiresAt: '2026-05-08' };
const reply = (body: unknown, status = 200) =>
  (fetchBetaApi as jest.Mock).mockResolvedValueOnce({ ok: status < 400, status, json: async () => body });

async function open() {
  render(<ShareDialog cycle={cycle} workspace="severe" uid="owner" />);
  fireEvent.click(screen.getByText('Share'));
  const create = await screen.findByText('Create link');
  await waitFor(() => expect(create).toBeEnabled());
  return create;
}

beforeEach(() => {
  jest.clearAllMocks();
  (isBetaClerkD1Mode as jest.Mock).mockReturnValue(true);
});

it('hides sharing when disabled, signed out or outside Severe', () => {
  (flag as jest.Mock).mockReturnValueOnce(false);
  const { rerender } = render(<ShareDialog cycle={cycle} workspace="severe" uid="owner" />);
  expect(flag).toHaveBeenCalledWith('shareLinks');
  expect(screen.queryByText('Share')).toBeNull();
  rerender(<ShareDialog cycle={cycle} workspace="severe" />);
  expect(screen.queryByText('Share')).toBeNull();
  rerender(<ShareDialog cycle={cycle} workspace="custom" uid="owner" />);
  expect(screen.queryByText('Share')).toBeNull();
  expect(fetchBetaApi).not.toHaveBeenCalled();
});

it('hides owner sharing when the Clerk and D1 API is unavailable', () => {
  (isBetaClerkD1Mode as jest.Mock).mockReturnValue(false);
  render(<ShareDialog cycle={cycle} workspace="severe" uid="firebase-owner" />);
  expect(screen.queryByText('Share')).toBeNull();
  expect(fetchBetaApi).not.toHaveBeenCalled();
});

it('creates only selected days, copies the public URL and revokes', async () => {
  const writeText = jest.fn();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  reply({ limit: 3, links: [] });
  reply({ link }, 201);
  reply({ revoked: true });
  const create = await open();
  fireEvent.click(screen.getByLabelText('Day 1'));
  expect(create).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Day 2'));
  fireEvent.click(create);
  fireEvent.click(await screen.findByText('Copy link'));
  expect(writeText).toHaveBeenCalledWith(location.origin + '/share/example');
  const [path, init] = (fetchBetaApi as jest.Mock).mock.calls[1];
  expect(path).toBe('/api/share-links');
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body).snapshot.days).toMatchObject([{ day: 2, discussion: { diyContent: 'Wind', validStart: '2026-05-02T12:00:00Z', validEnd: '2026-05-03T12:00:00Z' } }]);
  expect(init.body).not.toContain('private');
  fireEvent.click(screen.getByText('Revoke'));
  await waitFor(() => expect(screen.queryByText('Copy link')).toBeNull());
  expect(fetchBetaApi).toHaveBeenCalledWith('/api/share-links/example', { method: 'DELETE' });
  expect((trackEvent as jest.Mock).mock.calls).toEqual([['share_link_created'], ['share_link_revoked']]);
});

it('refreshes after a concurrent cap refusal and offers revocation', async () => {
  reply({ limit: 3, links: [] });
  reply({ code: 'cap_reached' }, 409);
  reply({ limit: 3, links: [1, 2, 3].map(id => ({ ...link, id: String(id) })) });
  fireEvent.click(await open());
  expect(await screen.findByText(/Revoke one/)).toBeInTheDocument();
  expect(screen.getAllByText('Revoke')).toHaveLength(3);
  expect(trackEvent).toHaveBeenCalledWith('share_link_cap_reached');
});

it('uses the limit from the owner API', async () => {
  reply({ limit: 2, links: [link, { ...link, id: 'another' }] });
  render(<ShareDialog cycle={cycle} workspace="severe" uid="owner" />);
  fireEvent.click(screen.getByText('Share'));
  await screen.findByText('Active links (2/2)');
  expect(screen.queryByText('Create link')).toBeNull();
});

it('explains invalid display names before submitting', async () => {
  reply({ limit: 3, links: [] });
  const create = await open();
  const name = screen.getByLabelText(/Public display name/);
  fireEvent.change(name, { target: { value: '@handle' } });
  expect(create).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(/@/);
  fireEvent.change(name, { target: { value: 'Forecaster' } });
  expect(create).toBeEnabled();
});

it('includes the workflow discussion on Day 5 without sharing Day 4 maps', async () => {
  const grouped = { ...cycle, currentDay: 5, days: {
    4: { ...day, data: { 'day4-8': new Map() }, day: 4, discussion: cycle.days[2]?.discussion },
    5: { ...day, data: { 'day4-8': new Map() }, day: 5 },
  } } as ForecastCycle;
  reply({ limit: 3, links: [] });
  reply({ link }, 201);
  const props = { template: getWorkflowTemplateById('severe-day4-8') };
  render(<ShareDialog cycle={grouped} workspace="severe" uid="owner" {...props} />);
  fireEvent.click(screen.getByText('Share'));
  const create = await screen.findByText('Create link');
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  await screen.findByText('Copy link');
  const body = JSON.parse((fetchBetaApi as jest.Mock).mock.calls[1][1].body);
  expect(body.snapshot.days).toMatchObject([{ day: 5, discussion: { diyContent: 'Wind', validStart: '2026-05-02T12:00:00Z', validEnd: '2026-05-03T12:00:00Z' } }]);
});

it('filters low probability outlooks that are not valid for the selected day', async () => {
  const day4Cycle = { ...cycle, currentDay: 4, days: {
    4: { ...day, day: 4, metadata: { ...day.metadata, lowProbabilityOutlooks: ['tornado'] }, data: { 'day4-8': new Map() } },
  } } as unknown as ForecastCycle;
  reply({ limit: 3, links: [] });
  reply({ link }, 201);
  render(<ShareDialog cycle={day4Cycle} workspace="severe" uid="owner" />);
  fireEvent.click(screen.getByText('Share'));
  const create = await screen.findByText('Create link');
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  await waitFor(() => expect(fetchBetaApi).toHaveBeenCalledTimes(2));
  const body = JSON.parse((fetchBetaApi as jest.Mock).mock.calls[1][1].body);
  expect(body.snapshot.days[0].lowProbabilityOutlooks).toEqual([]);
});

it('publishes the whole Mesoscale discussion without model context or days', async () => {
  reply({ limit: 3, links: [] });
  reply({ link: { ...link, days: [] } }, 201);
  const product = { areas: [], discussion: 'Gusts', modelContext: { modelId: 'private' } };
  render(<ShareDialog workspace="mesoscale" product={product} uid="owner" />);
  fireEvent.click(screen.getByText('Share'));
  expect(screen.queryByText('Forecast days')).toBeNull();
  const button = await screen.findByText('Create link');
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await screen.findByText('Copy link');
  expect(JSON.parse((fetchBetaApi as jest.Mock).mock.calls[1][1].body).snapshot).toEqual({
    workspaceId: 'mesoscale', schemaVersion: 1, areas: [], discussion: 'Gusts',
  });
});
