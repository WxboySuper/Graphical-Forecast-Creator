/** Public read-only view of a shared forecast (#2038). Viewers need no account and nothing here can edit. */
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Button } from '../../components/ui/button';
import { trackEvent } from '../../lib/telemetry';
import type { GuidedDiscussionData, OutlookType } from '../../types/outlooks';
import SharedForecastMap from './SharedForecastMap';
import { fetchSharedForecast, type SharedForecast, type SharedForecastDay, type SharedForecastResult } from './shareApi';
import './SharedForecastPage.css';

const OUTLOOK_LABELS: ReadonlyArray<readonly [OutlookType, string]> = [
  ['categorical', 'Categorical'], ['tornado', 'Tornado'], ['wind', 'Wind'], ['hail', 'Hail'],
  ['totalSevere', 'Total severe'], ['day4-8', 'Day 4–8'],
];

const GUIDED_HEADINGS: ReadonlyArray<readonly [keyof GuidedDiscussionData, string]> = [
  ['synopsis', 'Synopsis'], ['meteorologicalSetup', 'Meteorological setup'],
  ['severeWeatherExpectations', 'Severe weather expectations'], ['timing', 'Timing'],
  ['regionalBreakdown', 'Regional breakdown'], ['additionalConsiderations', 'Additional considerations'],
];

/** Keeps search engines off shared pages for as long as one is shown. */
const useNoIndex = () => {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
};

/** Loads the link and reports the two outcomes the product measures. Temporary failures are not counted. */
const useSharedForecast = (id: string) => {
  const [result, setResult] = useState<SharedForecastResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    void fetchSharedForecast(id, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setResult(next);
      if (next.status === 'ready') trackEvent('share_link_opened');
      if (next.status === 'unavailable') trackEvent('share_link_unavailable');
    });
    return () => controller.abort();
  }, [id, attempt]);

  return { result, retry: useCallback(() => setAttempt((value) => value + 1), []) };
};

/** Returns the text to show: the free-form body, or the guided sections that were filled in. */
const discussionText = (discussion: SharedForecastDay['discussion']) => {
  if (discussion?.mode === 'diy') return { freeText: discussion.diyContent?.trim() ?? '', sections: [] };
  const guided = discussion?.guidedContent;
  return {
    freeText: '',
    sections: GUIDED_HEADINGS.flatMap(([field, heading]) => (guided?.[field]?.trim() ? [{ heading, body: guided[field] }] : [])),
  };
};

const Discussion: React.FC<{ discussion: SharedForecastDay['discussion'] }> = ({ discussion }) => {
  const { freeText, sections } = discussionText(discussion);

  return (
    <section className="shared-forecast__discussion" aria-labelledby="shared-discussion">
      <h2 id="shared-discussion">Discussion</h2>
      {freeText ? <p>{freeText}</p> : null}
      {sections.map(({ heading, body }) => (
        <div key={heading}>
          <h3>{heading}</h3>
          <p>{body}</p>
        </div>
      ))}
      {freeText || sections.length ? null : <p>No discussion was shared for this day.</p>}
    </section>
  );
};

const Choices = <T extends string | number>({ label, options, selected, onSelect }: {
  label: string;
  options: ReadonlyArray<readonly [T, string]>;
  selected: T | undefined;
  onSelect: (value: T) => void;
}) => (
  <div className="shared-forecast__choices" role="group" aria-label={label}>
    {options.map(([value, text]) => (
      <Button key={value} type="button" size="sm" variant={value === selected ? 'default' : 'outline'} aria-pressed={value === selected} onClick={() => onSelect(value)}>
        {text}
      </Button>
    ))}
  </div>
);

/** Explains a selection that has nothing to draw. */
const OutlookNotice: React.FC<{ day: SharedForecastDay; outlookType: OutlookType | undefined }> = ({ day, outlookType }) => {
  if (!outlookType) return <p role="status">No outlook areas were shared for this day.</p>;
  if (day.outlooks[outlookType]?.length) return null;
  return <p role="status">The forecaster marked this hazard as below the lowest outlook threshold.</p>;
};

const ForecastView: React.FC<{ share: SharedForecast }> = ({ share }) => {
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
    </>
  );
};

const SharedForecastPage: React.FC = () => {
  const { shareId = '' } = useParams();
  const { result, retry } = useSharedForecast(shareId);
  useNoIndex();

  return (
    <div className="shared-forecast">
      {result === null ? <p role="status">Loading shared forecast…</p> : null}
      {result?.status === 'unavailable' ? (
        <>
          <h1>This shared forecast is no longer available</h1>
          <p>Share links last seven days, and their author can revoke them sooner.</p>
        </>
      ) : null}
      {result?.status === 'error' ? (
        <>
          <p role="alert">The shared forecast could not be loaded. Please wait a moment.</p>
          <Button type="button" onClick={retry}>Try again</Button>
        </>
      ) : null}
      {result?.status === 'ready' ? <ForecastView key={shareId} share={result.share} /> : null}
    </div>
  );
};

export default SharedForecastPage;
