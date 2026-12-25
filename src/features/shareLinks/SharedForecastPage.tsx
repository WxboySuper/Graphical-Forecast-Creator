/** Public read-only view of a shared forecast (#2038). Viewers need no account and nothing here can edit. */
import React, { useState } from 'react';
import { useParams } from 'react-router';
import type { OutlookType } from '../../types/outlooks';
import SharedForecastMap from './SharedForecastMap';
import type { SharedForecast } from './shareApi';
import { Choices, Discussion, OutlookNotice, SharedForecastState } from './SharedForecastViews';
import { useNoIndex, useSharedForecast } from './useSharedForecast';
import './SharedForecastPage.css';

const OUTLOOK_LABELS: ReadonlyArray<readonly [OutlookType, string]> = [
  ['categorical', 'Categorical'], ['tornado', 'Tornado'], ['wind', 'Wind'], ['hail', 'Hail'],
  ['totalSevere', 'Total severe'], ['day4-8', 'Day 4–8'],
];

function ReportLink({ shareId }: { shareId: string }) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  async function report() {
    setStatus('sending');
    try {
      const response = await fetch(`/api/shares/${encodeURIComponent(shareId)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Inappropriate or abusive shared forecast' }),
      });
      setStatus(response.ok ? 'sent' : 'failed');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <section aria-label="Report this link">
      {status === 'sent' ? <p role="status">Report received. Thank you.</p> : (
        <button type="button" disabled={status === 'sending'} onClick={report}>Report link</button>
      )}
      {status === 'failed' && <p role="alert">Could not send the report. Please try again.</p>}
    </section>
  );
}

const ForecastView: React.FC<{ share: SharedForecast; shareId: string }> = ({ share, shareId }) => {
  const { days, cycleDate } = share.snapshot;
  const [dayNumber, setDayNumber] = useState(days[0].day);
  const [chosenType, setChosenType] = useState<OutlookType>();
  const day = days.find((item) => item.day === dayNumber) ?? days[0];
  const types = OUTLOOK_LABELS.filter(([type]) => day.outlooks[type]?.length || day.lowProbabilityOutlooks?.includes(type));
  const outlookType = types.some(([type]) => type === chosenType) ? chosenType : types[0]?.[0];
  return (
    <>
      <header className="shared-forecast__header">
        <h1>Shared forecast for {cycleDate}</h1>
        <p><strong>Forecast by {share.displayName}.</strong> A user forecast, not an official outlook.</p>
        <p className="shared-forecast__meta">This link expires {new Date(share.expiresAt).toLocaleDateString()}.</p>
      </header>
      <Choices label="Forecast day" options={days.map((item) => [item.day, `Day ${item.day}`] as const)} selected={day.day} onSelect={setDayNumber} />
      <Choices label="Outlook" options={types} selected={outlookType} onSelect={setChosenType} />
      <OutlookNotice day={day} outlookType={outlookType} />
      <SharedForecastMap day={day} outlookType={outlookType} />
      <Discussion discussion={day.discussion} />
      <ReportLink key={shareId} shareId={shareId} />
    </>
  );
};

const SharedForecastPage: React.FC = () => {
  const { shareId = '' } = useParams();
  const { result, retry } = useSharedForecast(shareId);
  useNoIndex();

  return (
    <div className="shared-forecast">
      {result === null ? <SharedForecastState status="loading" retry={retry} /> : null}
      {result?.status === 'unavailable' ? <SharedForecastState status="unavailable" retry={retry} /> : null}
      {result?.status === 'error' ? <SharedForecastState status="error" retry={retry} /> : null}
      {result?.status === 'ready' ? <ForecastView key={shareId} share={result.share} shareId={shareId} /> : null}
    </div>
  );
};

export default SharedForecastPage;
