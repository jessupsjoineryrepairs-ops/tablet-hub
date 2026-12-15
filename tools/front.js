'use strict';
// A tiny always-on front door for the hub. It owns the public port (8080) and passes everything to the hub on an
// inside port. While the hub restarts (an update) it waits for it to come back instead of refusing the connection:
// API calls are held for up to 25 seconds, pages show a friendly "Updating…" screen that reloads itself.
// Keep this file small and dependency-free: it must almost never need to change or restart.
const http = require('http');

const FRONT_PORT = Number(process.env.HUB_FRONT_PORT || 8080);
const HUB_PORT = Number(process.env.HUB_PORT || 8081);
const HUB_HOST = '127.0.0.1';
const HOLD_API_MS = Number(process.env.HUB_FRONT_HOLD_MS || 25000);
const HOLD_PAGE_MS = Number(process.env.HUB_FRONT_PAGE_HOLD_MS || 5000);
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

const server = http.createServer(async (req, res) => {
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
server.keepAliveTimeout = 65000;
server.on('error', (e) => { console.error('[front] cannot listen on ' + FRONT_PORT + ': ' + e.message); process.exit(1); });
process.on('uncaughtException', (e) => console.error('[front]', e && e.message));
server.listen(FRONT_PORT, '0.0.0.0', () => console.log('[front] listening on ' + FRONT_PORT + ', hub on ' + HUB_PORT));
