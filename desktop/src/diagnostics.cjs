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

/** True for the requests account sign-in depends on: Clerk, the auth hosts and the app's own server paths. */
const isSignInTraffic = (url, appOrigin, authHosts = []) =>
  url.hostname.startsWith('clerk.')
  || authHosts.includes(url.hostname)
  || (url.origin === appOrigin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/')));

module.exports = { isSignInTraffic, redact };
