'use strict';

const { app, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const { channelForBuild, feedUrlForChannel } = require('./shared.cjs');
const { updateErrorMessage } = require('./update-errors.cjs');

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

let log = () => {};
let timer = null;
let firstCheckTimer = null;
let manualCheck = false;
let currentChannel = 'stable';
let getWindow = () => null;

/** Points the updater at the channel's feed. Every channel publishes a plain latest.yml. */
const configure = (channel) => {
  // A prerelease build never reads the stable feed, whatever channel the caller asks for.
  currentChannel = channelForBuild(app.getVersion(), channel);
  autoUpdater.setFeedURL({ provider: 'generic', url: feedUrlForChannel(currentChannel) });
  // Without this a beta version number makes electron-updater look for beta.yml.
  autoUpdater.channel = 'latest';
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = true;
};

const showMessage = (options) => {
  const win = getWindow();
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
};

const checkForUpdates = async ({ manual = false, allowDowngrade = false } = {}) => {
  if (!app.isPackaged) {
    if (manual) await showMessage({ type: 'info', message: 'Updates only run in installed builds.' });
    return;
  }
  manualCheck = manual;
  // A beta install that chose stable keeps allowing the downgrade until it lands on a stable build.
  const onBetaBuild = app.getVersion().includes('-');
  autoUpdater.allowDowngrade = allowDowngrade || (currentChannel === 'stable' && onBetaBuild);
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    log(`update check failed: ${error && error.stack ? error.stack : error}`);
    // The updater also emits 'error' and clears manualCheck there, so this avoids a second dialog.
    if (manualCheck) await showMessage({ type: 'error', message: 'Could not check for updates.', detail: updateErrorMessage(error) });
    manualCheck = false;
  }
};

/** Starts background checks and wires the update dialogs. */
const initUpdater = ({ channel, logger, windowGetter }) => {
  log = logger;
  getWindow = windowGetter;
  configure(channel);

  autoUpdater.on('update-not-available', () => {
    if (manualCheck) void showMessage({ type: 'info', message: 'You are on the latest version.', detail: `Update channel: ${currentChannel}` });
    manualCheck = false;
  });
  autoUpdater.on('update-available', (info) => {
    log(`update available: ${info.version}`);
    if (manualCheck) void showMessage({ type: 'info', message: `Downloading version ${info.version}.`, detail: 'You will be asked to restart when it is ready.' });
  });
  autoUpdater.on('error', (error) => {
    log(`updater error: ${error && error.stack ? error.stack : error}`);
    if (manualCheck) void showMessage({ type: 'error', message: 'Update failed.', detail: updateErrorMessage(error) });
    manualCheck = false;
  });
  autoUpdater.on('update-downloaded', async (info) => {
    log(`update downloaded: ${info.version}`);
    const { response } = await showMessage({
      type: 'info',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      message: `Version ${info.version} is ready to install.`,
      detail: 'GFC restarts to finish the update. If you choose Later, it installs when you quit.',
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });

  if (!app.isPackaged) return;
  firstCheckTimer = setTimeout(() => void checkForUpdates(), 10_000);
  timer = setInterval(() => void checkForUpdates(), CHECK_INTERVAL_MS);
};

/** Switches channel and checks right away. Downgrades are allowed so beta users can return to stable. */
const switchChannel = (channel) => {
  configure(channel);
  return checkForUpdates({ manual: true, allowDowngrade: true });
};

const stopUpdater = () => {
  if (firstCheckTimer) clearTimeout(firstCheckTimer);
  if (timer) clearInterval(timer);
};

module.exports = { checkForUpdates, initUpdater, stopUpdater, switchChannel };
