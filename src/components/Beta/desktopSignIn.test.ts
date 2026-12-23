/**
 * Desktop sign-in helpers: they validate the loopback request the desktop app opens in the browser, read the
 * one-time ticket from the completion fragment, and build the loopback callback URL. Nothing here logs the ticket.
 */
import { desktopCallbackUrl, parseDesktopSignInRequest, parseTicketFragment } from './desktopSignIn';

const STATE = 'a'.repeat(64);
const TICKET = 'ticket_desktop_0123456789abcdef';

describe('parseDesktopSignInRequest', () => {
  it('accepts a loopback port and a hex state', () => {
    expect(parseDesktopSignInRequest(`?port=52000&state=${STATE}`)).toEqual({ port: 52000, state: STATE });
  });

  it('accepts the port bounds and 32 to 128 hex characters of state', () => {
    expect(parseDesktopSignInRequest(`?port=1024&state=${'b'.repeat(32)}`)).toEqual({ port: 1024, state: 'b'.repeat(32) });
    expect(parseDesktopSignInRequest(`?port=65535&state=${'c'.repeat(128)}`)).toEqual({ port: 65535, state: 'c'.repeat(128) });
  });

  it('rejects a missing, non-integer or out-of-range port', () => {
    for (const port of ['', '80', '1023', '65536', '52000.5', 'abc', '52000x']) {
      expect(parseDesktopSignInRequest(`?port=${port}&state=${STATE}`)).toBeNull();
    }
    expect(parseDesktopSignInRequest(`?state=${STATE}`)).toBeNull();
  });

  it('rejects a state that is too short, too long or not hex', () => {
    expect(parseDesktopSignInRequest(`?port=52000&state=${'a'.repeat(31)}`)).toBeNull();
    expect(parseDesktopSignInRequest(`?port=52000&state=${'a'.repeat(129)}`)).toBeNull();
    expect(parseDesktopSignInRequest(`?port=52000&state=${'g'.repeat(64)}`)).toBeNull();
    expect(parseDesktopSignInRequest('?port=52000')).toBeNull();
  });
});

describe('parseTicketFragment', () => {
  it('reads the ticket from the fragment', () => {
    expect(parseTicketFragment(`#ticket=${TICKET}`)).toBe(TICKET);
  });

  it('returns null when the fragment has no usable ticket', () => {
    expect(parseTicketFragment('')).toBeNull();
    expect(parseTicketFragment('#')).toBeNull();
    expect(parseTicketFragment('#ticket=')).toBeNull();
    expect(parseTicketFragment('#other=1')).toBeNull();
    expect(parseTicketFragment('#ticket=short')).toBeNull();
    expect(parseTicketFragment('#ticket=has%20space_and_more_text')).toBeNull();
  });
});

describe('desktopCallbackUrl', () => {
  it('builds the loopback callback with the ticket and state encoded', () => {
    expect(desktopCallbackUrl({ port: 52000, state: STATE, ticket: TICKET }))
      .toBe(`http://127.0.0.1:52000/callback?ticket=${TICKET}&state=${STATE}`);
  });
});
