'use strict';
// A tiny always-on front door for the hub. It owns the public port (8080) and passes everything to the hub on an
// inside port. While the hub restarts (an update) it waits for it to come back instead of refusing the connection:
// API calls are held for up to 25 seconds, pages show a friendly "Updating…" screen that reloads itself.
// Keep this file small and dependency-free: it must almost never need to change or restart.
const http = require('http');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');

const FRONT_PORT = Number(process.env.HUB_FRONT_PORT || 8080);
const HUB_PORT = Number(process.env.HUB_PORT || 8081);
const HUB_HOST = '127.0.0.1';
const HOLD_API_MS = Number(process.env.HUB_FRONT_HOLD_MS || 25000);
const HOLD_PAGE_MS = Number(process.env.HUB_FRONT_PAGE_HOLD_MS || 5000);
const HOLD_WS_MS = 8000;
const MAX_BUFFER = 1024 * 1024; // bodies bigger than this are streamed straight through (no retry)

const WAIT_PAGE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Updating…</title><body style="margin:0;background:#0b0d12;color:#fff;font:600 24px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center">' +
  '<div>Updating…<div style="font:400 16px system-ui;opacity:.7;margin-top:10px">Back in a few seconds</div></div>' +
  '<script>setInterval(function(){fetch("/health",{cache:"no-store"}).then(function(r){if(r.ok)location.reload()}).catch(function(){})},1500)</script>';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One upstream request at a time per client request; `current` is the attempt in progress, so the 'close' listener is added once.
function once(req, body, res, state) {
  return new Promise((resolve, reject) => {
    const headers = Object.assign({}, req.headers);
    const up = http.request({ host: HUB_HOST, port: HUB_PORT, method: req.method, path: req.url, headers }, (ur) => {
      state.ur = ur;
      res.writeHead(ur.statusCode, ur.headers);
      ur.pipe(res);
      ur.on('end', resolve);
      ur.on('error', () => { res.destroy(); resolve(); });
    });
    state.up = up;
    up.on('error', reject);
    if (body === null) req.pipe(up); else up.end(body);
  });
}


// ---- Things the front door does even when the hub is down (it is a separate, tiny process that usually outlives the hub) ----
const KEEPER = { state: 'idle', message: '' };
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
// Starts the hub's start script if it isn't running (the Android job script does exactly that, inside the Termux app).
function kick(why) {
  console.log('[front] ' + why + ': making sure the hub is running');
  try { spawn('bash', [path.join(__dirname, 'job-kick.sh')], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { console.error('[front] could not start the job script: ' + e.message); }
}
function installKeeper() {
  if (KEEPER.state === 'working') return;
  Object.assign(KEEPER, { state: 'working', message: 'Downloading Hub Keeper…' });
  const apk = path.join(os.homedir(), 'keeper.apk');
  execFile('curl', ['-L', '-f', '-s', '-o', apk, 'https://github.com/jessupsjoineryrepairs-ops/tablet-hub/releases/download/phone-app/keeper.apk'], { timeout: 180000 }, (err) => {
    if (err) return Object.assign(KEEPER, { state: 'failed', message: 'The download failed: ' + String(err.message).slice(0, 100) });
    execFile('termux-open', ['--view', '--content-type', 'application/vnd.android.package-archive', apk], { timeout: 30000 }, (e2) => {
      if (e2) return Object.assign(KEEPER, { state: 'failed', message: 'Could not open the installer: ' + String(e2.message).slice(0, 100) + ' (needs the Termux:API app and package)' });
      Object.assign(KEEPER, { state: 'done', message: 'Tap Install on the Android screen that opened. If nothing opened, Android blocked it: allow installs from Termux in the tablet settings (Apps, Termux, Install unknown apps).' });
    });
  });
}
// If the hub has not answered for about two minutes (Android killed the start script), start it again: no app needed.
if (process.env.HUB_FRONT_WATCHDOG !== '0') {
  let fails = 0, lastKick = 0;
  setInterval(() => {
    const r = http.get({ host: HUB_HOST, port: HUB_PORT, path: '/health', timeout: 4000 }, (ur) => { ur.resume(); if (ur.statusCode === 200) fails = 0; else fails++; });
    r.on('timeout', () => r.destroy());
    r.on('error', () => { fails++; if (fails >= 4 && Date.now() - lastKick > 300000) { lastKick = Date.now(); kick('hub not answering for ' + fails * 30 + ' s'); } });
  }, 30000).unref();
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/front/restart' && req.method === 'POST') { execFile('pkill', ['-f', 'node server.js'], () => kick('restart asked')); return json(res, 200, { ok: true }); }
  if (req.url === '/front/keeper-install') { if (req.method === 'POST') installKeeper(); return json(res, 200, KEEPER); }
  if (req.url === '/front-health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  const wantsPage = req.method === 'GET' && String(req.headers.accept || '').includes('text/html');
  const isApi = req.url.startsWith('/api/') || req.url === '/health';
  const len = Number(req.headers['content-length'] || 0);
  let body = null; // null: stream it through
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (len > MAX_BUFFER || req.headers['transfer-encoding']) body = null;
    else body = await new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); req.on('error', () => r(Buffer.alloc(0))); });
  } else body = Buffer.alloc(0);
  const state = { up: null, ur: null };
  res.on('close', () => { if (state.up) state.up.destroy(); if (state.ur) state.ur.destroy(); });
  const hold = wantsPage ? HOLD_PAGE_MS : (isApi ? HOLD_API_MS : 12000);
  const until = Date.now() + hold;
  for (;;) {
    try { return await once(req, body, res, state); }
    catch (e) {
      if (res.headersSent) return res.destroy();
      if (body === null || Date.now() >= until || req.aborted) break; // can't replay a streamed body
      await sleep(400);
    }
  }
  if (res.headersSent) return;
  if (wantsPage) { res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '3', 'Cache-Control': 'no-store' }); return res.end(WAIT_PAGE); }
  res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '3', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: 'The hub is restarting, back in a few seconds.' }));
});
// Nova's live voice is one open connection (a WebSocket), carried through both ways as it is. While the hub restarts it is tried again for a moment.
server.on('upgrade', (req, socket, head) => {
  const until = Date.now() + HOLD_WS_MS;
  let up = null, over = false;
  const stop = () => { over = true; if (up) up.destroy(); socket.destroy(); };
  socket.on('error', stop); socket.on('close', stop);
  socket.setNoDelay(true);
  const again = () => { up = null; if (over) return; if (Date.now() >= until) return stop(); setTimeout(attempt, 400); };
  const attempt = () => {
    if (over) return;
    const r = up = http.request({ host: HUB_HOST, port: HUB_PORT, method: req.method, path: req.url, headers: req.headers });
    r.on('upgrade', (ur, us, first) => {
      if (over) return us.destroy();
      up = us; us.setNoDelay(true); us.on('error', stop); us.on('close', stop);
      let text = 'HTTP/1.1 101 Switching Protocols\r\n';
      for (let i = 0; i < ur.rawHeaders.length; i += 2) text += ur.rawHeaders[i] + ': ' + ur.rawHeaders[i + 1] + '\r\n';
      socket.write(text + '\r\n');
      if (first.length) socket.write(first);
      if (head.length) us.write(head);
      us.pipe(socket); socket.pipe(us);
    });
    r.on('response', (ur) => { ur.resume(); if (!over) socket.end('HTTP/1.1 ' + ur.statusCode + ' ' + ur.statusMessage + '\r\nConnection: close\r\n\r\n'); });
    r.on('error', () => { if (up === r) again(); });
    r.end();
  };
  attempt();
});
server.keepAliveTimeout = 65000;
server.on('error', (e) => { console.error('[front] cannot listen on ' + FRONT_PORT + ': ' + e.message); process.exit(1); });
process.on('uncaughtException', (e) => console.error('[front]', e && e.message));
server.listen(FRONT_PORT, '0.0.0.0', () => console.log('[front] listening on ' + FRONT_PORT + ', hub on ' + HUB_PORT));
