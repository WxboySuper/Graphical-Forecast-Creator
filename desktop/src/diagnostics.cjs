'use strict';

const MAX_LENGTH = 300;

/** Makes a page or network message safe for desktop.log: no query, fragment, token or email, one bounded line. */
const redact = (message) =>
  String(message)
    .replace(/\s+/g, ' ')
    .replace(/(https?:\/\/[^\s?#'"]*)[?#][^\s'"]*/g, '$1')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\b[\w-]{40,}\b/g, '[token]')
    .slice(0, MAX_LENGTH);

/** True for the requests account sign-in depends on: Clerk's hosts and the app's own API. */
const isSignInTraffic = (url) => url.hostname.startsWith('clerk.') || url.pathname.startsWith('/api/');

module.exports = { isSignInTraffic, redact };
