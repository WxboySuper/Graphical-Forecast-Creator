/**
 * Helpers for the desktop app's browser sign-in. The desktop app opens /desktop-sign-in with a loopback port and a
 * random state. After the user confirms, the page sends the one-minute ticket back to that loopback address.
 */

export interface DesktopSignInRequest {
  port: number;
  state: string;
}

const STATE_PATTERN = /^[0-9a-fA-F]{32,128}$/;
const PORT_PATTERN = /^\d+$/;
const TICKET_PATTERN = /^[A-Za-z0-9._~-]{16,2048}$/;

const parsePort = (raw: string): number | null => {
  if (!PORT_PATTERN.test(raw)) return null;
  const port = Number(raw);
  const isUserPort = port >= 1024 && port <= 65535;
  return isUserPort ? port : null;
};

/** Reads the loopback port and state from the query string. Anything else returns null. */
export const parseDesktopSignInRequest = (search: string): DesktopSignInRequest | null => {
  const params = new URLSearchParams(search);
  const rawPort = params.get('port') ?? '';
  const state = params.get('state') ?? '';
  const port = parsePort(rawPort);
  if (port === null || !STATE_PATTERN.test(state)) return null;
  return { port, state };
};

/** True for a ticket-shaped value from the Backend API. Clerk makes the final check when it is redeemed. */
export const isDesktopTicket = (value: string): boolean => TICKET_PATTERN.test(value);

/** Reads the one-time ticket from the completion URL fragment. */
export const parseTicketFragment = (hash: string): string | null => {
  const ticket = new URLSearchParams(hash.replace(/^#/, '')).get('ticket') ?? '';
  return isDesktopTicket(ticket) ? ticket : null;
};

/** Sends the browser to the desktop app's loopback callback. Kept separate so tests can replace the navigation. */
export const openDesktopCallback = (url: string): void => {
  window.location.href = url;
};

/** The loopback address is fixed. The desktop app never gives the page a host to send the ticket to. */
export const desktopCallbackUrl = ({ port, state, ticket }: DesktopSignInRequest & { ticket: string }): string => {
  const params = new URLSearchParams({ ticket, state });
  return `http://127.0.0.1:${port}/callback?${params.toString()}`;
};
