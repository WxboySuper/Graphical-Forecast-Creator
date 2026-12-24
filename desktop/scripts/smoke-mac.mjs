// Usage: node scripts/smoke-mac.mjs <path to .app> <screenshot.png>
// Starts the packaged app, waits for the page to draw, saves a screenshot and fails on a blank page or a crash.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [appPath, shot] = process.argv.slice(2);
const PORT = 9333;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const executables = path.join(appPath, 'Contents', 'MacOS');
const binary = path.join(executables, fs.readdirSync(executables)[0]);

const app = spawn(binary, [`--remote-debugging-port=${PORT}`], { stdio: 'inherit' });
try {
  let page;
  for (let i = 0; i < 60 && !page; i += 1) {
    await sleep(1000);
    const targets = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => []);
    page = targets.find((target) => target.type === 'page' && target.url.startsWith('https://'));
  }
  if (!page) throw new Error('The app page never opened.');
  await sleep(20_000);

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  // A crash closes the socket and a hung page never answers. Both must fail the run instead of stalling it.
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = (id += 1);
    const fail = (reason) => reject(new Error(`${method}: ${reason}`));
    const timer = setTimeout(() => fail('no answer'), 30_000);
    socket.addEventListener('close', () => fail('the app closed the connection'), { once: true });
    const listen = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== requestId) return;
      clearTimeout(timer);
      socket.removeEventListener('message', listen);
      if (message.error) fail(message.error.message);
      else resolve(message.result);
    };
    socket.addEventListener('message', listen);
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

  // Accept the agreements a fresh install shows, so the check reaches the workspace behind them.
  let ready = false;
  for (let i = 0; i < 6 && !ready; i += 1) {
    await evaluate(`document.querySelectorAll('input[type=checkbox]:not(:checked)').forEach((box) => box.click())`);
    await sleep(1000);
    await evaluate(`[...document.querySelectorAll('button:not(:disabled)')].find((b) => /accept|agree/i.test(b.textContent))?.click()`);
    await sleep(5000);
    ready = await evaluate(`Boolean(document.querySelector('.app-navbar--desktop'))`);
  }
  await sleep(10_000);
  const [url, text] = JSON.parse(await evaluate('JSON.stringify([location.href, document.body.innerText])'));
  const { data } = await send('Page.captureScreenshot');
  fs.writeFileSync(shot, Buffer.from(data, 'base64'));
  socket.close();
  console.log(`Page ${url}\n${text.slice(0, 1500)}`);
  if (!ready) throw new Error('The app navbar never appeared.');
  if (app.exitCode !== null) throw new Error(`The app exited with code ${app.exitCode}.`);
} finally {
  const log = path.join(os.homedir(), 'Library', 'Application Support', 'Graphical Forecast Creator', 'desktop.log');
  if (fs.existsSync(log)) console.log(`--- desktop.log\n${fs.readFileSync(log, 'utf8')}`);
  // Not a polite quit: unsaved page state could keep the app open and stall the run.
  app.kill('SIGKILL');
  try {
    console.log(execFileSync('lipo', ['-archs', binary]).toString());
  } catch (error) {
    console.log(`lipo failed: ${error.message}`);
  }
}
