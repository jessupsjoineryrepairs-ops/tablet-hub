'use strict';
// A light that hangs up a line that was left open, just as the next thing is sent over it: that is sent again, instead of nothing happening.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), net = require('../core/net');
test('a line that was closed at the other end is opened again, and what was asked still happens, once', async () => {
  const got = []; let lines = 0, dead = false; const web = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { q.socket.n = (q.socket.n || 0) + 1; if (dead || q.socket.n > 1) return q.socket.destroy(); got.push(q.method + ' ' + b); r.end('ok'); }); });
  web.on('connection', () => lines++); await new Promise((r) => web.listen(0, '127.0.0.1', r)); const u = 'http://127.0.0.1:' + web.address().port + '/x';
  try {
    for (let n = 0; n < 4; n++) assert.strictEqual((await net.request('PUT', u, { body: { n } })).body, 'ok');
    assert.deepStrictEqual(got, [0, 1, 2, 3].map((n) => 'PUT {"n":' + n + '}')); assert.strictEqual(lines, 4);
    dead = true; await assert.rejects(net.request('PUT', u, { body: 'x' })); assert.ok(lines <= 6, 'it doesn\'t go on and on: ' + lines); await assert.rejects(net.request('PUT', u, { body: 'x', fresh: true }));
  } finally { web.closeAllConnections(); web.close(); }
});
