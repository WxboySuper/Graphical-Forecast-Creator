import React from 'react';
import { Button } from '../../components/ui/button';
import type { GuidedDiscussionData, OutlookType } from '../../types/outlooks';
import type { SharedForecastDay } from './shareApi';

const GUIDED_HEADINGS: ReadonlyArray<readonly [keyof GuidedDiscussionData, string]> = [
  ['synopsis', 'Synopsis'], ['meteorologicalSetup', 'Meteorological setup'],
  ['severeWeatherExpectations', 'Severe weather expectations'], ['timing', 'Timing'],
  ['regionalBreakdown', 'Regional breakdown'], ['additionalConsiderations', 'Additional considerations'],
];

const freeDiscussionText = (discussion: SharedForecastDay['discussion']): string =>
  discussion?.mode === 'diy' ? discussion.diyContent?.trim() ?? '' : '';

const guidedSections = (discussion: SharedForecastDay['discussion']) => {
  const guided = discussion?.mode === 'guided' ? discussion.guidedContent : undefined;
  return GUIDED_HEADINGS.flatMap(([field, heading]) =>
    guided?.[field]?.trim() ? [{ heading, body: guided[field] }] : [],
  );
};

export const Discussion: React.FC<{ discussion: SharedForecastDay['discussion'] }> = ({ discussion }) => {
  const freeText = freeDiscussionText(discussion);
  const sections = guidedSections(discussion);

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

export const Choices = <T extends string | number>({ label, options, selected, onSelect }: {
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

export const OutlookNotice: React.FC<{ day: SharedForecastDay; outlookType: OutlookType | undefined }> = ({ day, outlookType }) => {
  if (!outlookType) return <p role="status">No outlook areas were shared for this day.</p>;
  if (day.outlooks[outlookType]?.length) return null;
  return <p role="status">The forecaster marked this hazard as below the lowest outlook threshold.</p>;
};

export const SharedForecastState: React.FC<{ status: 'loading' | 'unavailable' | 'error'; retry: () => void }> = ({ status, retry }) => {
  if (status === 'loading') return <p role="status">Loading shared forecast…</p>;
  if (status === 'unavailable') return <>
    <h1>This shared forecast is no longer available</h1>
    <p>Share links last seven days, and their author can revoke them sooner.</p>
  </>;
  return <>
    <p role="alert">The shared forecast could not be loaded. Please wait a moment.</p>
    <Button type="button" onClick={retry}>Try again</Button>
  </>;
};
