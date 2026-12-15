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
