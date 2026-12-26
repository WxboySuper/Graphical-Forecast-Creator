import { json } from './beta-worker-utils.mjs';

export const LINK_ID = /^[A-Za-z0-9_-]{22}$/;
export const NO_INDEX = { 'X-Robots-Tag': 'noindex, nofollow' };

// Expired, revoked, unknown and malformed links answer identically.
export const unavailable = () => json({ error: 'This shared forecast is no longer available.' }, 404, NO_INDEX);
