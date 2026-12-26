/** Public read-only view of a shared forecast (#2038). Viewers need no account and nothing here can edit. */
import React, { useState } from 'react';
import { useParams } from 'react-router';
import type { OutlookType } from '../../types/outlooks';
import SharedForecastMap from './SharedForecastMap';
import type { SharedForecast, ShareSnapshot, SharedProduct } from './shareApi';
import { Choices, Discussion, OutlookNotice, SharedForecastState } from './SharedForecastViews';
import { useNoIndex, useSharedForecast } from './useSharedForecast';
import './SharedForecastPage.css';

const OUTLOOK_LABELS: ReadonlyArray<readonly [OutlookType, string]> = [
  ['categorical', 'Categorical'], ['tornado', 'Tornado'], ['wind', 'Wind'], ['hail', 'Hail'],
  ['totalSevere', 'Total severe'], ['day4-8', 'Day 4–8'],
];

function SevereView({ days }: ShareSnapshot) {
  const [dayNumber, setDayNumber] = useState(days[0].day);
  const [chosenType, setChosenType] = useState<OutlookType>();
  const day = days.find((item) => item.day === dayNumber) ?? days[0];
  const types = OUTLOOK_LABELS.filter(([type]) => day.outlooks[type]?.length || day.lowProbabilityOutlooks?.includes(type));
  const outlookType = types.some(([type]) => type === chosenType) ? chosenType : types[0]?.[0];

  return (
    <>
      <Choices label="Forecast day" options={days.map((item) => [item.day, `Day ${item.day}`] as const)} selected={day.day} onSelect={setDayNumber} />
      <Choices label="Outlook" options={types} selected={outlookType} onSelect={setChosenType} />
      <OutlookNotice day={day} outlookType={outlookType} />
      <SharedForecastMap day={day} outlookType={outlookType} />
      <Discussion discussion={day.discussion} />
    </>
  );
};

function ProductView({ areas, discussion }: SharedProduct) {
  return <>
    {areas.length > 0 && <SharedForecastMap areas={areas} />}
    {areas.map((area, index) => <section key={index}>
      <h2>{area.title}</h2>
      <p>{area.hazard}{area.confidence !== undefined && ' ? ' + area.confidence + '% confidence'}</p>
      <p>{area.validStart} to {area.validEnd}</p>
    </section>)}
    <section className="shared-forecast__discussion"><h2>Discussion</h2><p>{discussion}</p></section>
  </>;
}

function ForecastView({ share }: { share: SharedForecast }) {
  const { snapshot } = share;
  return <>
      <header className="shared-forecast__header">
        <h1>{snapshot.workspaceId === 'severe' ? 'Shared forecast for ' + snapshot.cycleDate : 'Mesoscale forecast'}</h1>
        <p><strong>Forecast by {share.displayName}.</strong> A user forecast, not an official outlook.</p>
        <p className="shared-forecast__meta">This link expires {new Date(share.expiresAt).toLocaleDateString()}.</p>
      </header>
    {snapshot.workspaceId === 'severe' ? <SevereView {...snapshot} /> : <ProductView {...snapshot} />}
  </>;
}

const SharedForecastPage: React.FC = () => {
  const { shareId = '' } = useParams();
  const { result, retry } = useSharedForecast(shareId);
  useNoIndex();

  return (
    <div className="shared-forecast">
      {result === null ? <SharedForecastState status="loading" retry={retry} /> : null}
      {result?.status === 'unavailable' ? <SharedForecastState status="unavailable" retry={retry} /> : null}
      {result?.status === 'error' ? <SharedForecastState status="error" retry={retry} /> : null}
      {result?.status === 'ready' ? <ForecastView key={shareId} share={result.share} /> : null}
    </div>
  );
};

export default SharedForecastPage;
