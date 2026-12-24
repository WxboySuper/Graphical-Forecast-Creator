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
  const send = (method, params = {}) => new Promise((resolve) => {
    const requestId = (id += 1);
    const listen = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== requestId) return;
      socket.removeEventListener('message', listen);
      resolve(message.result);
    };
    socket.addEventListener('message', listen);
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  const { result } = await send('Runtime.evaluate', { expression: 'JSON.stringify([location.href, document.body.innerText])', returnByValue: true });
  const [url, text] = JSON.parse(result.value);
  const { data } = await send('Page.captureScreenshot');
  fs.writeFileSync(shot, Buffer.from(data, 'base64'));
  socket.close();
  console.log(`Page ${url}\n${text.slice(0, 1500)}`);
  if (text.trim().length < 40) throw new Error('The page is blank.');
  if (app.exitCode !== null) throw new Error(`The app exited with code ${app.exitCode}.`);
} finally {
  const log = path.join(os.homedir(), 'Library', 'Application Support', 'Graphical Forecast Creator', 'desktop.log');
  if (fs.existsSync(log)) console.log(`--- desktop.log\n${fs.readFileSync(log, 'utf8')}`);
  console.log(execFileSync('lipo', ['-archs', binary]).toString());
  app.kill();
}
