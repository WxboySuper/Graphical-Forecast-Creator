'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
  DESKTOP_COMMANDS,
  DESKTOP_IPC,
  TITLE_BAR_HEIGHT,
  buildAppMenuTemplate,
  buildMoreMenuTemplate,
  isDesktopCommand,
  isMainFrameLoadFailure,
  isPageProcessFailure,
  isTrustedAppFrame,
  nameSaveDialog,
  normalizeTitleBarTheme,
  pageRecoveryChoice,
  pageRecoveryDialog,
  shouldOfferPageRecovery,
  titleBarOverlayFor,
} = require('../src/desktop-shell.cjs');

const APP_ORIGIN = 'https://app.gfcweather.com';

test('a failed main-frame load gets the recovery dialog, but an aborted load and a sub-frame failure do not', () => {
  assert.equal(isMainFrameLoadFailure(-102, true), true, 'ERR_CONNECTION_REFUSED on the main frame');
  assert.equal(isMainFrameLoadFailure(-3, true), false, 'ERR_ABORTED is a normal navigation');
  assert.equal(isMainFrameLoadFailure(-102, false), false, 'a failed iframe is not the page');
});

test('a page process that exits unexpectedly gets the dialog, but a clean exit does not', () => {
  assert.equal(isPageProcessFailure('crashed'), true);
  assert.equal(isPageProcessFailure('killed'), true);
  assert.equal(isPageProcessFailure('clean-exit'), false);
});

test('the recovery dialog offers Reload as the default and Quit as cancel', () => {
  const dialog = pageRecoveryDialog('gone');
  assert.deepEqual(dialog.buttons, ['Reload', 'Quit']);
  assert.equal(dialog.defaultId, 0);
  assert.equal(dialog.cancelId, 1);
  assert.equal(dialog.type, 'error');
  assert.equal(pageRecoveryChoice(0), 'reload');
  assert.equal(pageRecoveryChoice(1), 'quit');
});

test('no recovery dialog while the app is quitting, while one is open, or without a window', () => {
  assert.equal(shouldOfferPageRecovery({ quitting: false, dialogOpen: false, hasWindow: true }), true);
  assert.equal(shouldOfferPageRecovery({ quitting: true, dialogOpen: false, hasWindow: true }), false, 'quit or quitAndInstall in progress');
  assert.equal(shouldOfferPageRecovery({ quitting: false, dialogOpen: true, hasWindow: true }), false);
  assert.equal(shouldOfferPageRecovery({ quitting: false, dialogOpen: false, hasWindow: false }), false);
});

test('title bar themes map to the navbar colours in light and dark mode', () => {
  assert.deepEqual(titleBarOverlayFor('light'), { color: '#ffffff', symbolColor: '#0f172a', height: TITLE_BAR_HEIGHT });
  assert.deepEqual(titleBarOverlayFor('dark'), { color: '#0f172a', symbolColor: '#e2e8f0', height: TITLE_BAR_HEIGHT });
});

test('unknown title bar themes fall back to light', () => {
  assert.equal(normalizeTitleBarTheme('dark'), 'dark');
  assert.equal(normalizeTitleBarTheme('light'), 'light');
  assert.equal(normalizeTitleBarTheme('purple'), 'light');
  assert.equal(normalizeTitleBarTheme(undefined), 'light');
});

test('only the known commands pass the renderer allowlist', () => {
  for (const command of DESKTOP_COMMANDS) assert.equal(isDesktopCommand(command), true);
  assert.equal(isDesktopCommand('quit'), false);
  assert.equal(isDesktopCommand('__proto__'), false);
  assert.equal(isDesktopCommand(42), false);
});

test('only the main frame of the app origin is trusted to call the bridge', () => {
  const mainFrame = { url: `${APP_ORIGIN}/forecast/severe` };
  assert.equal(isTrustedAppFrame(mainFrame, mainFrame, APP_ORIGIN), true);
  // A sign-in popup or iframe is a different frame object, even on the same origin.
  assert.equal(isTrustedAppFrame({ url: `${APP_ORIGIN}/x` }, mainFrame, APP_ORIGIN), false);
  assert.equal(isTrustedAppFrame({ url: 'https://accounts.google.com/o/oauth2' }, { url: 'https://accounts.google.com/' }, APP_ORIGIN), false);
  assert.equal(isTrustedAppFrame({ url: 'https://evil.example' }, { url: 'https://evil.example' }, APP_ORIGIN), false);
  assert.equal(isTrustedAppFrame({ url: 'not a url' }, { url: 'not a url' }, APP_ORIGIN), false);
  assert.equal(isTrustedAppFrame(null, mainFrame, APP_ORIGIN), false);
});

test('the app menu keeps Ctrl+O as the import accelerator and sends it as a command', () => {
  const sent = [];
  const template = buildAppMenuTemplate({ onCommand: (command) => sent.push(command) });
  const file = template.find((item) => item.label === 'File');
  const open = file.submenu.find((item) => item.accelerator === 'CmdOrCtrl+O');
  assert.ok(open, 'Ctrl+O is registered');
  open.click();
  assert.deepEqual(sent, ['import']);
});

test('the app menu does not add a second Ctrl+1..4 navigation set that the web app already owns', () => {
  const template = buildAppMenuTemplate({ onCommand: () => {} });
  const accelerators = JSON.stringify(template);
  assert.equal(accelerators.includes('CmdOrCtrl+1'), false);
  assert.equal(accelerators.includes('CmdOrCtrl+2'), false);
  assert.equal(accelerators.includes('CmdOrCtrl+3'), false);
  assert.equal(accelerators.includes('CmdOrCtrl+4'), false);
});

test('the more menu lists the native items and routes web-only actions back to the page', () => {
  const calls = [];
  const template = buildMoreMenuTemplate({
    version: '3.0.0-beta.62',
    channel: 'beta',
    channels: { stable: 'Stable', beta: 'Beta' },
    onCommand: (command) => calls.push(`command:${command}`),
    onCheckUpdates: () => calls.push('check'),
    onSetChannel: (id) => calls.push(`channel:${id}`),
    onReportProblem: () => calls.push('report'),
    onOpenLogs: () => calls.push('logs'),
  });
  const labels = template.map((item) => item.label).filter(Boolean);
  assert.equal(labels[0], 'Version 3.0.0-beta.62 (beta)');
  assert.equal(template[0].enabled, false);
  for (const label of ['Check for updates', 'Documentation', 'Send feedback', 'Terms of Service', 'Privacy Policy', 'Report a problem', 'Open log folder']) {
    assert.ok(labels.includes(label), `${label} is listed`);
  }
  template.find((item) => item.label === 'Documentation').click();
  template.find((item) => item.label === 'Send feedback').click();
  template.find((item) => item.label === 'Check for updates').click();
  template.find((item) => item.label === 'Report a problem').click();
  template.find((item) => item.label === 'Open log folder').click();
  assert.deepEqual(calls, ['command:documentation', 'command:feedback', 'check', 'report', 'logs']);
});

test('the more menu offers Reset sign-in only when the build supports it', () => {
  const calls = [];
  const options = { version: '3.0.0', channel: 'beta', channels: { beta: 'Beta' } };
  const reset = (template) => template.find((item) => item.label === 'Reset sign-in…');
  assert.equal(reset(buildMoreMenuTemplate(options)), undefined);
  reset(buildMoreMenuTemplate({ ...options, onResetSignIn: () => calls.push('reset') })).click();
  assert.deepEqual(calls, ['reset']);
});

test('the channel submenu marks the current channel and switches on click', () => {
  const calls = [];
  const template = buildMoreMenuTemplate({
    version: '3.0.0',
    channel: 'stable',
    channels: { stable: 'Stable', beta: 'Beta' },
    onCommand: () => {},
    onCheckUpdates: () => {},
    onSetChannel: (id) => calls.push(id),
    onReportProblem: () => {},
    onOpenLogs: () => {},
  });
  const channel = template.find((item) => item.label === 'Update channel').submenu;
  assert.equal(channel.find((item) => item.label === 'Stable').checked, true);
  assert.equal(channel.find((item) => item.label === 'Beta').checked, false);
  channel.find((item) => item.label === 'Beta').click();
  assert.deepEqual(calls, ['beta']);
});

test('IPC channel names are fixed strings', () => {
  assert.deepEqual(DESKTOP_IPC, {
    showMenu: 'gfc:show-app-menu',
    setTitleBarTheme: 'gfc:set-titlebar-theme',
    command: 'gfc:command',
  });
});

test('preload contains every IPC channel and renderer command', () => {
  const preload = fs.readFileSync(path.join(__dirname, '../src/preload.cjs'), 'utf8');
  for (const value of Object.values(DESKTOP_IPC)) assert.ok(preload.includes(`'${value}'`), `${value} is in preload`);
  for (const command of DESKTOP_COMMANDS) assert.ok(preload.includes(`'${command}'`), `${command} is in preload`);
});

test('title bar height matches the web navbar', () => {
  const constants = fs.readFileSync(path.join(__dirname, '../../src/lib/uiConstants.ts'), 'utf8');
  assert.equal(TITLE_BAR_HEIGHT, Number(constants.match(/DESKTOP_NAVBAR_HEIGHT_PX = (\d+)/)[1]));
});

test('macOS gets an app menu first, and the File menu closes the window instead of quitting', () => {
  const template = buildAppMenuTemplate({ onCommand: () => {}, platform: 'darwin' });
  assert.equal(template[0].role, 'appMenu');
  const file = template.find((item) => item.label === 'File');
  assert.ok(file.submenu.some((item) => item.role === 'close'));
  assert.equal(file.submenu.some((item) => item.role === 'quit'), false);
  assert.equal(buildAppMenuTemplate({ onCommand: () => {}, platform: 'win32' })[0].label, 'File');
});

test('a prerelease build checks for updates but does not offer the stable channel', () => {
  const template = buildMoreMenuTemplate({
    version: '3.0.0-beta.83',
    channel: 'beta',
    channels: { stable: 'Stable', beta: 'Beta' },
    onCommand: () => {},
    onCheckUpdates: () => {},
    onSetChannel: () => {},
    onReportProblem: () => {},
    onOpenLogs: () => {},
  });
  const labels = template.map((item) => item.label);
  assert.equal(labels.includes('Check for updates'), true);
  assert.equal(labels.includes('Update channel'), false);
});

test('a build that cannot update itself has no update items', () => {
  const template = buildMoreMenuTemplate({ version: '3.0.0', channel: 'beta', onCommand: () => {}, onReportProblem: () => {}, onOpenLogs: () => {} });
  const labels = template.map((item) => item.label);
  assert.equal(labels.includes('Check for updates'), false);
  assert.equal(labels.includes('Update channel'), false);
  assert.equal(labels[0], 'Version 3.0.0 (beta)');
});

test('Save dialogs get a title, so Electron does not show the download URL, and keep the suggested name', () => {
  const calls = [];
  nameSaveDialog({ setSaveDialogOptions: (options) => calls.push(options) });
  // No defaultPath: Electron then keeps the file name the page suggested.
  assert.deepEqual(calls, [{ title: 'Save As' }]);
});

test('download handling registers on the session and names each Save dialog', () => {
  const { registerDownloadHandling } = require('../src/desktop-shell.cjs');
  let listener;
  const session = { on: (event, callback) => { assert.equal(event, 'will-download'); listener = callback; } };
  registerDownloadHandling(session);
  const calls = [];
  listener({}, { setSaveDialogOptions: (options) => calls.push(options) });
  assert.deepEqual(calls, [{ title: 'Save As' }]);
});
