import { COUNT, DATASET, DAY, queryAnalytics } from './admin.mjs';
import { DAY_MS, utcDay } from './daily-counts.mjs';
import { rejectsForumFields, withPing } from '../discord-ping.mjs';

export const DIGEST_CRON = '0 13 * * *';
export const PURGE_CRON = '0 0 * * *';
// Matches the custom-domain route in wrangler.telemetry.jsonc; override with TELEMETRY_DASHBOARD_URL.
export const DEFAULT_DASHBOARD_URL = 'https://telemetry.gfcweather.com/admin/';

/** A digest failure whose message holds only safe detail such as an HTTP status. */
export class DigestError extends Error {}
// Live kinds drive the headline numbers and records. Beta kinds get a short section at the end.
const KINDS = [['visit', 'Visitors'], ['active', 'Active users']];
const BETA_KINDS = [['beta_visit', 'Beta visitors'], ['beta_active', 'Beta active users']];
// The query returns a 0/1 beta flag per app version, not the version itself, so the group count stays
// at the live level. Beta builds are the versions with "-beta" (for example 3.0.0-beta.84).
const isBetaRow = (row) => Number(row.beta) > 0;
const fmt = (value) => Math.round(value).toLocaleString('en-US');
const words = (name) => name.replaceAll('_', ' ');

/** Signed percent change, or null when there is no baseline to compare against. */
export function percentChange(current, baseline) {
  if (!baseline) return null;
  const change = Math.round(((current - baseline) / baseline) * 100);
  return `${change >= 0 ? '+' : ''}${change}%`;
}

const dayBefore = (day, offset) => utcDay(Date.parse(`${day}T00:00:00Z`) - offset * DAY_MS);

function sumRange(series, endDay, length) {
  let total = 0;
  for (let offset = 0; offset < length; offset += 1) total += series.get(dayBefore(endDay, offset)) ?? 0;
  return total;
}

/** Yesterday, the trailing 7-day comparison, records and week-over-week numbers for one D1 count kind. */
export function summarizeKind(rows, kind, yesterday, best) {
  const series = new Map(rows.filter((row) => row.kind === kind && row.day <= yesterday).map((row) => [row.day, row.count]));
  const count = series.get(yesterday) ?? 0;
  const previousBest = best?.best ?? 0;
  // Daily counts never change after their UTC day ends, so beating every earlier day is announced exactly once.
  const record = count > 0 && (best?.days ?? 0) > 0 && count > previousBest;
  return {
    count,
    priorAverage: sumRange(series, dayBefore(yesterday, 1), 7) / 7,
    lastWeek: sumRange(series, yesterday, 7),
    previousWeek: sumRange(series, dayBefore(yesterday, 7), 7),
    record,
    previousBest,
  };
}

// Every whole-day window Analytics Engine retains; anything else never reaches the SQL text.
const DIGEST_WINDOWS = new Set(Array.from({ length: 90 }, (_, index) => index + 1));

export function buildEventsDigestQuery(days) {
  if (!DIGEST_WINDOWS.has(days)) throw new RangeError('days must be an integer from 1 to 90');
  return `SELECT blob1 AS event, blob2 AS detail, if(position('-beta' IN blob3) > 0, 1, 0) AS beta, ${DAY}, ${COUNT} FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY GROUP BY event, detail, beta, day LIMIT 10000`;
}

function totals(rows, keyOf) {
  const map = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (key) map.set(key, (map.get(key) ?? 0) + Number(row.count ?? 0));
  }
  return map;
}

const top = (map, limit = 5) => [...map].sort((a, b) => b[1] - a[1]).slice(0, limit);
const featureKey = (row) => (row.event === 'page_view' ? null : row.event);
const pageKey = (row) => (row.event === 'page_view' ? row.detail || '/' : null);

/**
 * Top features and pages yesterday, plus the biggest week-over-week feature movers.
 * Features, pages and movers count live builds only; beta builds get their own top features for yesterday.
 */
export function summarizeEvents(allRows, yesterday) {
  const data = allRows.filter((row) => !isBetaRow(row));
  const betaDayRows = allRows.filter((row) => row.day === yesterday && isBetaRow(row));
  const lastWeekStart = dayBefore(yesterday, 6);
  const previousWeekStart = dayBefore(yesterday, 13);
  const dayRows = data.filter((row) => row.day === yesterday);
  const lastWeek = totals(data.filter((row) => row.day >= lastWeekStart && row.day <= yesterday), featureKey);
  const previousWeek = totals(data.filter((row) => row.day >= previousWeekStart && row.day < lastWeekStart), featureKey);
  const movers = [...new Set([...lastWeek.keys(), ...previousWeek.keys()])]
    .map((name) => ({ name, current: lastWeek.get(name) ?? 0, previous: previousWeek.get(name) ?? 0 }))
    .map((item) => ({ ...item, delta: item.current - item.previous }))
    .filter((item) => item.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3);
  return {
    features: top(totals(dayRows, featureKey)),
    pages: top(totals(dayRows, pageKey)),
    movers,
    betaFeatures: top(totals(betaDayRows, featureKey)),
  };
}

async function loadEvents(env, days) {
  if (!env.CF_ACCOUNT_ID || !env.CF_ANALYTICS_API_TOKEN) return null;
  try { return await queryAnalytics(env, buildEventsDigestQuery(days)); }
  catch (error) {
    // queryAnalytics already logs the API status and error text; record that the digest fell back.
    console.error('Telemetry digest events unavailable', error?.name ?? 'Error');
    return null;
  }
}

function countLine(label, stats) {
  const change = percentChange(stats.count, stats.priorAverage);
  return `**${label}:** ${fmt(stats.count)}${change ? ` (${change} vs 7-day avg ${fmt(stats.priorAverage)})` : ''}`;
}

const listLine = (label, items) => `**${label}:** ${items.length ? items.map(([name, count]) => `${words(name)} ${fmt(count)}`).join(' · ') : 'none'}`;

function trendLines(kinds, events) {
  const lines = ['', '**Week over week** (summed daily counts, last 7 days vs the 7 before)'];
  for (const [label, stats] of kinds) {
    const change = percentChange(stats.lastWeek, stats.previousWeek);
    lines.push(`${label}: ${fmt(stats.lastWeek)} vs ${fmt(stats.previousWeek)}${change ? ` (${change})` : ''}`);
  }
  if (events?.movers.length) lines.push(`Biggest movers: ${events.movers.map((item) => `${words(item.name)} ${item.delta > 0 ? '+' : ''}${fmt(item.delta)}`).join(' · ')}`);
  return lines;
}

/** Builds the Discord payload for one daily digest; Mondays add the week-over-week trend section. */
export function buildDigest({ rows, bests = [], events, yesterday, monday, dashboardUrl }) {
  const kinds = KINDS.map(([kind, label]) => [label, summarizeKind(rows, kind, yesterday, bests.find((row) => row.kind === kind))]);
  const lines = kinds.map(([label, stats]) => countLine(label, stats));
  lines.push(`**Last 7 days (summed daily counts):** ${kinds.map(([label, stats]) => `${fmt(stats.lastWeek)} ${label.toLowerCase()}`).join(' · ')}`);
  if (events) lines.push('', listLine('Top features', events.features), listLine('Top pages', events.pages));
  else lines.push('', '_Feature and page breakdown unavailable._');
  if (monday) lines.push(...trendLines(kinds, events));
  const betaKinds = BETA_KINDS.map(([kind, label]) => [label, summarizeKind(rows, kind, yesterday, bests.find((row) => row.kind === kind))]);
  lines.push('', '**Beta** (beta.gfcweather.com, counted apart from the live numbers above)');
  for (const [label, stats] of betaKinds) lines.push(countLine(label, stats));
  if (events) lines.push(listLine('Beta top features', events.betaFeatures));
  const records = kinds.filter(([, stats]) => stats.record)
    .map(([label, stats]) => `🏆 New record: ${fmt(stats.count)} ${label.toLowerCase()} (previous best ${fmt(stats.previousBest)})`);
  return {
    content: records.length ? records.join('\n') : '',
    embeds: [{ title: `GFC daily usage · ${yesterday} (UTC)`, description: Array.from(lines.join('\n')).slice(0, 4096).join(''), url: dashboardUrl?.trim() || DEFAULT_DASHBOARD_URL }],
    allowed_mentions: { parse: [] },
  };
}

// Only the last 14 days feed the averages and weekly totals; the all-time best before yesterday comes from one aggregate.
async function loadDigestInputs(env, yesterday, monday) {
  const [result, bests, data] = await Promise.all([
    env.TELEMETRY_DB.prepare('SELECT kind, day, count FROM telemetry_daily_counts WHERE day >= ? AND day <= ? ORDER BY day ASC').bind(dayBefore(yesterday, 13), yesterday).all(),
    env.TELEMETRY_DB.prepare('SELECT kind, MAX(count) AS best, COUNT(*) AS days FROM telemetry_daily_counts WHERE day < ? GROUP BY kind').bind(yesterday).all(),
    loadEvents(env, monday ? 15 : 2),
  ]);
  return {
    rows: result?.results ?? [],
    bests: bests?.results ?? [],
    events: data ? summarizeEvents(data, yesterday) : null,
  };
}

// A forum webhook needs a thread name; a text-channel webhook rejects one with a 400, so retry once without it.
async function postDigest(env, payload, yesterday) {
  const send = (body) => (env.FETCH ?? fetch)(env.TELEMETRY_DISCORD_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let response = await send({ ...payload, thread_name: `Daily usage ${yesterday}` });
  // Only a forum-field 400 is retried; auth, missing-webhook, rate-limit and other validation errors fail fast.
  if (await rejectsForumFields(response)) response = await send(payload);
  if (!response.ok) throw new DigestError(`Discord webhook returned ${response.status}`);
}

/** Posts yesterday's usage digest to TELEMETRY_DISCORD_WEBHOOK_URL; a no-op when it is unset. */
export async function sendDailyDigest(env, now) {
  if (!env.TELEMETRY_DISCORD_WEBHOOK_URL) return 'disabled';
  if (!env.TELEMETRY_DB) throw new DigestError('TELEMETRY_DB binding is not configured');
  const yesterday = utcDay(now - DAY_MS);
  const monday = new Date(now).getUTCDay() === 1;
  const inputs = await loadDigestInputs(env, yesterday, monday);
  // The digest, and any record line in it, pings DISCORD_PING_USER_ID when set.
  const payload = withPing(env, buildDigest({ ...inputs, yesterday, monday, dashboardUrl: env.TELEMETRY_DASHBOARD_URL }));
  await postDigest(env, payload, yesterday);
  return 'sent';
}
