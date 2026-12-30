import type { WorkflowMetadata } from '../../types/workflow';
import { useEffect, useState } from 'react';
import { fetchBetaApi, isBetaClerkD1Mode } from '../../auth/clerkAuthBackend';
import { trackEvent } from '../../lib/telemetry';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import { flag } from '../../config/flags';
import type { DayType, ForecastCycle } from '../../types/outlooks';
import type { SharedProduct } from './shareApi';
import { shareSnapshot } from './shareSnapshot';

interface LinkInfo { id: string; days: number[]; cycleDate: string; expiresAt: string }
interface LinkList { links: LinkInfo[]; limit: number }

type Product = Pick<SharedProduct, 'areas' | 'discussion'>;
type Props = { uid?: string } & (
  | { template?: WorkflowMetadata; cycle: ForecastCycle; workspace: string; product?: never }
  | { workspace: 'mesoscale'; product: Product; cycle?: never; template?: never }
);

function publicProduct({ areas, discussion }: Product): SharedProduct {
  return { schemaVersion: 1, workspaceId: 'mesoscale', discussion,
    areas: areas.map(({ title, hazard, confidence, validStart, validEnd, geometry }) =>
      ({ title, hazard, confidence, validStart, validEnd, geometry })) };
}
const endpoint = '/api/share-links';

const urlFor = (link: LinkInfo) => window.location.origin + '/share/' + link.id;

/** Read only the current session's active links. */
async function listLinks(): Promise<LinkList> {
  const response = await fetchBetaApi(endpoint);
  if (!response.ok) throw new Error();
  return response.json();
}

/** Keep cap decisions on the server when another tab changes the list. */
async function createLink(body: string, list: LinkList) {
  const response = await fetchBetaApi(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const result = await response.json();
  if (response.status === 409 && result.code === 'cap_reached') {
    trackEvent('share_link_cap_reached');
    return listLinks();
  }
  if (!response.ok) throw new Error(result.error);
  trackEvent('share_link_created');
  return { ...list, links: [result.link, ...list.links] };
}

/** A link that expired in another tab can also disappear from this list. */
async function revokeLink(link: LinkInfo, list: LinkList) {
  const response = await fetchBetaApi(endpoint + '/' + encodeURIComponent(link.id), { method: 'DELETE' });
  if (response.ok) trackEvent('share_link_revoked');
  else if (response.status !== 404) throw new Error();
  return { ...list, links: list.links.filter(item => item.id !== link.id) };
}

/** Fetch on each opening, discarding stale list responses on close. */
function useLinks() {
  const [list, setLinks] = useState<LinkList>();
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    listLinks().then(items => {
      if (active) setLinks(items);
    }).catch(() => {
      if (active) setMessage('Could not load links. Close and reopen to retry.');
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, []);

  async function update(action: () => Promise<LinkList>) {
    setBusy(true);
    setMessage('');
    try {
      setLinks(await action());
    } catch (error) {
      setMessage((error instanceof Error && error.message) || 'Could not update links. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return { list, busy, message, update };
}

/** Keep the URL selectable when clipboard permission is unavailable. */
function LinkRow({ link, busy, revoke }: { link: LinkInfo; busy: boolean; revoke: () => void }) {
  const [feedback, setFeedback] = useState('');
  const url = urlFor(link);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback('Copied');
    } catch {
      setFeedback('Select the link above to copy it manually.');
    }
  }
  return <div className="grid gap-2 rounded-md border p-3 text-sm">
    <strong>{link.cycleDate} &middot; {link.days.length ? (link.days.length === 1 ? 'Day' : 'Days') : 'Mesoscale'} {link.days.join(', ')}</strong>
    <span>Expires {new Date(link.expiresAt).toLocaleString()}</span>
    <input aria-label="Share URL" className="w-full min-w-0 bg-background text-xs" readOnly value={url} onFocus={e => e.target.select()} />
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={copy}>Copy link</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={revoke}>Revoke</Button>
    </div>
    {feedback && <span role="status">{feedback}</span>}
  </div>;
}

/** Show the available forecast days in cycle order. */
function DayPicker({ cycle, selected, setSelected }: {
  cycle: ForecastCycle;
  selected: DayType[];
  setSelected: (days: DayType[]) => void;
}) {
  return <fieldset className="flex flex-wrap gap-2 text-sm">
      <legend className="mb-2 font-medium">Forecast days</legend>
      {Object.values(cycle.days).map(({ day }) => <label key={day} className="flex items-center gap-2 rounded-md border p-2">
        <input type="checkbox" checked={selected.includes(day)}
          onChange={e => setSelected(e.target.checked ? [...selected, day] : selected.filter(d => d !== day))} />
        Day {day}
      </label>)}
    </fieldset>;
}

/** Include links from earlier cycles so the owner can free a slot. */
function ActiveLinks({ list, busy, update }: ReturnType<typeof useLinks>) {
  if (!list) return null;
  const { links, limit } = list;
  return <>
    <h3 className="font-semibold">Active links ({links.length}/{limit})</h3>
    {links.map(link => <LinkRow key={link.id} link={link} busy={busy} revoke={() => update(() => revokeLink(link, list))} />)}
  </>;
}

/** Keep creation unavailable until the owner list has loaded. */
function canCreate(owner: ReturnType<typeof useLinks>, ready: boolean, invalid: boolean) {
  if (!owner.list || owner.busy) return false;
  return ready && !invalid;
}

function useSelection({ product, cycle, template }: Props) {
  const [selected, setSelected] = useState<DayType[]>(cycle ? [cycle.currentDay] : []);
  if (product) return {
    ready: Boolean(product.areas.length || product.discussion.trim()),
    snapshot: () => publicProduct(product),
    label: 'Mesoscale',
    picker: <p>Shares all areas and the discussion. The map uses default hazard colors and omits model layers.</p>,
  };
  return {
    ready: selected.length > 0,
    snapshot: () => shareSnapshot(cycle, selected, template),
    label: 'Severe',
    picker: <DayPicker cycle={cycle} selected={selected} setSelected={setSelected} />,
  };
}

/** The current day starts checked. Other days require explicit selection. */
function ShareForm(props: Props) {
  const { ready, snapshot, label, picker } = useSelection(props);
  const [displayName, setName] = useState('');
  const owner = useLinks();
  const { list, message, update } = owner;
  const invalid = /[@\p{Cc}]/u.test(displayName);
  const full = list && list.links.length >= list.limit;
  const create = () => list && update(() => createLink(JSON.stringify({ displayName, snapshot: snapshot() }), list));
  return <>
    <DialogHeader>
      <DialogTitle>Share {label} forecast</DialogTitle>
      <DialogDescription>Anyone with the link can view these maps and discussions for 7 days. Later edits stay private.</DialogDescription>
    </DialogHeader>
    {picker}
    <label className="grid gap-2 text-sm">Public display name (optional)
      <input className="rounded-md border bg-background p-2" maxLength={80} placeholder="A GFC forecaster"
        value={displayName} onChange={e => setName(e.target.value)} />
    </label>
    {invalid && <p role="alert">Remove @ and control characters from the display name.</p>}
    {full ? <p role="status">You have {list.limit} active links. Revoke one to create another.</p> :
      <Button disabled={!canCreate(owner, ready, invalid)} onClick={create}>Create link</Button>}
    {message && <p role="alert">{message}</p>}
    <ActiveLinks {...owner} />
  </>;
}

/** Free for signed-in forecasters. Reset the dialog on account changes. */
export function ShareDialog(props: Props) {
  const { workspace, uid, product } = props;
  if (!flag('shareLinks')) return null;
  if (!isBetaClerkD1Mode()) return null;
  if (product ? !flag('mesoscaleWorkspace') : workspace !== 'severe') return null;
  if (!uid) return null;
  return <Dialog key={uid}>
    <DialogTrigger asChild><Button size="sm" variant="outline">Share</Button></DialogTrigger>
    <DialogContent><ShareForm {...props} /></DialogContent>
  </Dialog>;
}
