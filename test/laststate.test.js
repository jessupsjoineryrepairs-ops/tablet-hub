'use strict';
// Lights come back on as bright as they were, one missed answer isn't "not responding", and the tree is asked again when it's busy.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-last-'));
process.env.HUB_TREE_AGAIN_MS = '60';
const { Registry } = require('../core/registry'), store = require('../core/store'), twinkly = require('../adapters/twinkly');
const z = (ms) => new Promise((r) => setTimeout(r, ms));

test('a lamp that comes on at another level is put back to its last one', async () => {
  const lamp = { on: true, b: 100, dead: false, asked: 0 };
  const x = { name: 'x', label: 'X', async refresh(d) { lamp.asked++; if (lamp.dead) throw new Error('timeout'); d.state = Object.assign({}, d.state, { on: lamp.on, brightness: lamp.b }); },
    async action(d, a, v) { if (a === 'power') { lamp.on = v; if (v) lamp.b = 60; } if (a === 'brightness') { lamp.on = true; lamp.b = v; } } };
  const reg = new Registry({ x });
  reg.upsert({ id: 'l', adapter: 'x', kind: 'light', ip: '1.1.1.1', name: 'Lamp', caps: ['onoff', 'brightness'] });
  const d = reg.get('l');
  await reg.refresh(d, true); await reg.refresh(d, true);
  assert.strictEqual(d.config.lastBright, 100);
  await reg.action('l', 'power', false);
  await reg.action('l', 'power', true);
  assert.strictEqual(d.state.brightness, 100, 'shown straight away');
  await z(2900);
  assert.deepStrictEqual([lamp.on, lamp.b, d.state.brightness], [true, 100, 100]);
  assert.strictEqual(store.load().devices.l.config.lastBright, 100, 'kept through a restart');
  // on, then dimmed at once (a scene): the scene's level stays
  await reg.action('l', 'power', false); await reg.action('l', 'power', true); await reg.action('l', 'brightness', 30);
  await z(2900);
  assert.strictEqual(lamp.b, 30);
  // on and off again: nothing brings it back on
  await reg.action('l', 'power', false); await reg.action('l', 'power', true); await reg.action('l', 'power', false);
  await z(2900);
  assert.strictEqual(lamp.on, false);
  // one missed answer isn't "not responding", two are
  lamp.dead = true; await reg.refresh(d, true);
  assert.strictEqual(d.online, true);
  await z(2700);
  assert.strictEqual(d.online, false); assert.match(d.error, /Not responding/);
  lamp.dead = false; await reg.refresh(d, true); assert.strictEqual(d.online, true); assert.strictEqual(d.error, null);
});

test('a tree that is busy is asked again until it comes on', async () => {
  let busy = true, mode = 'off';
  const srv = http.createServer((q, r) => { if (busy) return q.socket.destroy(); let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
    const p = q.url.replace('/xled/v1', ''), o = p === '/login' ? { authentication_token: 't', 'challenge-response': 'c', code: 1000 } : { code: 1000, mode };
    if (p === '/led/mode' && q.method === 'POST') mode = JSON.parse(b).mode;
    r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  store.load().settings.teinklyUrl = '';
  const dev = { id: 'twinkly-tree', config: {}, state: { on: false }, info: { strings: [{ id: 's1', ip: '127.0.0.1', port: srv.address().port }] } };
  await assert.rejects(twinkly.action(dev, 'power', true), /keeps trying/);
  busy = false; await z(300);
  assert.strictEqual(mode, 'movie');
  // switched off meanwhile: it isn't switched on later
  busy = true; await assert.rejects(twinkly.action(dev, 'power', true)); busy = false;
  await twinkly.action(dev, 'power', false); await z(300);
  assert.strictEqual(mode, 'off');
  srv.close();
});
