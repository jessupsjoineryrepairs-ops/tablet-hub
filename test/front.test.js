'use strict';
// The front door must wait for a restarting hub instead of refusing, and pass requests (with bodies) through.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');

test('front door holds requests while the hub is down, then passes them through', async () => {
  const front = 22000 + Math.floor(Math.random() * 2000), hub = front + 2000;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'tools', 'front.js')], { stdio: 'ignore',
    env: Object.assign({}, process.env, { HUB_FRONT_PORT: String(front), HUB_PORT: String(hub), HUB_FRONT_HOLD_MS: '4000', HUB_FRONT_PAGE_HOLD_MS: '500' }) });
  let fake = null;
  try {
    await new Promise((r) => setTimeout(r, 600));
    // hub down: a page request gets the friendly page, not a refusal
    const page = await fetch('http://127.0.0.1:' + front + '/', { headers: { Accept: 'text/html' } });
    assert.strictEqual(page.status, 503);
    assert.match(await page.text(), /Updating/);
    // hub comes back while an API call is waiting
    setTimeout(() => { fake = http.createServer((q, s) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => s.end('got ' + b)); }).listen(hub); }, 1000);
    const r = await fetch('http://127.0.0.1:' + front + '/api/x', { method: 'POST', body: 'hello' });
    assert.strictEqual(await r.text(), 'got hello');
  } finally { child.kill('SIGKILL'); if (fake) fake.close(); }
});

test('front door carries an open connection (Nova\'s live voice) both ways, also when the hub is only just coming back', { timeout: 15000 }, async () => {
  const WebSocket = require('ws'), front = 24500 + Math.floor(Math.random() * 1000), hub = front + 1500;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'tools', 'front.js')], { stdio: 'ignore', env: Object.assign({}, process.env, { HUB_FRONT_PORT: String(front), HUB_PORT: String(hub) }) });
  let srv = null, c = null;
  try {
    await new Promise((r) => setTimeout(r, 600));
    c = new WebSocket('ws://127.0.0.1:' + front + '/api/nova/live?x=1');
    setTimeout(() => {
      srv = http.createServer();
      new WebSocket.Server({ server: srv }).on('connection', (w, q) => { w.send('hello ' + q.url); w.on('message', (d) => w.send('got ' + d.length)); });
      srv.listen(hub);
    }, 700);
    const got = [];
    await new Promise((ok, no) => {
      c.on('error', no); c.on('open', () => c.send(Buffer.alloc(70000)));
      c.on('message', (d) => { got.push(String(d)); if (got.length === 2) ok(); });
    });
    assert.deepStrictEqual(got, ['hello /api/nova/live?x=1', 'got 70000']);
    const closed = new Promise((ok) => c.on('close', ok)); srv.closeAllConnections(); for (const s of [child]) assert.strictEqual(s.exitCode, null); srv.close();
    await new Promise((ok) => setTimeout(ok, 50)); c.terminate(); await closed;
    assert.strictEqual(child.exitCode, null, 'and it is still there afterwards');
  } finally { if (c) c.terminate(); child.kill('SIGKILL'); if (srv) srv.close(); }
});
