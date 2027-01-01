'use strict';
// A camera that gives an address but sends nothing (still busy with an earlier viewing) is told to let go, and then shows its picture.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-'));
process.env.HUB_DATA_DIR = dir; process.env.HUB_LIVE_NOTHING_MS = '400'; process.env.HUB_LIVE_ASK_MS = '300'; process.env.HUB_LIVE_MAX = '2'; process.env.HUB_LIVE_QUIET_MS = '700'; process.env.HUB_LIVE_DONE_MS = '900'; process.env.HUB_FFMPEG = path.join(dir, 'ffmpeg');
// Stands in for ffmpeg: writes a playlist only for an address that ends in "ok".
fs.writeFileSync(process.env.HUB_FFMPEG, '#!/bin/sh\nfor a; do last="$a"; case "$a" in *://*ok) good=1;; esac; done\ncase "$*" in *://*nopic*) echo "Stream #0:0: Video: h264, 1 reference frame, none; [mp4 @ 0x1] dimensions not set; Could not write header: Invalid argument" >&2; exit 234;; esac\n[ "$good" = 1 ] && printf "#EXTM3U\\n" > "$last"\nexec sleep 20\n', { mode: 0o755 });

test('a stuck camera is let go of and tried again; one that is fine is left alone', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'), calls = []; let stuck = true;
  const dev = { id: 'c', name: 'C', adapter: 'x', caps: ['live'], info: { cloud: true } };
  const l = new Live({ get: () => dev, adapters: { x: { liveSource: async () => { calls.push('ask'); return { url: 'rtsps://10.0.0.1/' + (stuck ? 'no' : 'ok') }; }, liveReset: async () => { calls.push('reset'); stuck = false; } } } });
  try {
    const seen = []; l.on('change', (v) => { const s = v.c && v.c.sub; if (s) seen.push(s.state + '/' + (s.step || '') + '/' + (s.last ? 'why' : '')); });
    await l.ensure('c', 'sub');
    assert.deepStrictEqual(calls, ['ask', 'reset', 'ask']);
    assert.deepStrictEqual(seen, ['starting/asking/', 'starting/waiting/', 'error//why', 'starting/asking/why', 'starting/waiting/why', 'live//']);
    l.stop(); calls.length = 0; await l.ensure('c', 'sub'); assert.deepStrictEqual(calls, ['ask']);
  } finally { l.close(); }
});
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('a service that never answers is given up on, and cameras that are being waited for don\'t push each other out', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'); let hang = true;
  const devs = {}; for (const id of ['a', 'b', 'c']) devs[id] = { id, name: id, adapter: 'x', caps: ['live'], info: { cloud: true } };
  const l = new Live({ get: (id) => devs[id], adapters: { x: { liveWhy: () => 'Signing in', liveSource: () => (hang ? new Promise(() => {}) : Promise.resolve({ url: 'rtsps://10.0.0.1/ok' })) } } });
  try {
    const a = l.ensure('a', 'sub'), b = l.ensure('b', 'sub');
    assert.deepStrictEqual([l.status('a', 'sub').step, l.status('zz', 'sub').state], ['asking', 'none']);
    await new Promise((r) => setTimeout(r, 450));
    assert.strictEqual(l.status('a', 'sub').last, 'Signing in');
    for (const s of l.streams.values()) s.seen -= 9000; // waited for, longer than an idle one is kept
    await assert.rejects(l.ensure('c', 'sub'), /Too many cameras/);
    hang = false; await Promise.all([a, b]);
    assert.strictEqual(l.status('a', 'sub').state, 'live');
  } finally { l.close(); }
});

test('an answer cut off halfway is an error, not a wait for ever', { timeout: 8000 }, async () => {
  const net = require('../core/net'), http = require('http');
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Length': 100 }); r.write('half'); if (q.url === '/cut') setTimeout(() => q.socket.destroy(), 50); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const u = 'http://127.0.0.1:' + srv.address().port;
  await assert.rejects(net.request('GET', u + '/cut')); await assert.rejects(net.request('GET', u + '/slow', { timeout: 300 }));
  srv.closeAllConnections(); srv.close();
});

test('asked without waiting: "not yet" at once while a camera starts, and playing as soon as it is', { timeout: 8000 }, async () => {
  const { Live } = require('../core/live'); let go; const slow = new Promise((r) => { go = r; }), dev = { id: 'p', name: 'P', adapter: 'x', caps: ['live'], info: { cloud: true } };
  const l = new Live({ get: (id) => (id === 'p' ? dev : id === 'none' ? { id, adapter: 'x', caps: [] } : null), adapters: { x: { liveSource: () => slow } } });
  try {
    const t = Date.now(); assert.strictEqual(await l.peek('p', 'sub'), null); assert.strictEqual(await l.peek('p', 'sub'), null); assert.ok(Date.now() - t < 100, 'at once'); assert.strictEqual(l.streams.size, 1);
    await assert.rejects(l.peek('none', 'sub'), /can't show live video/);
    go({ url: 'rtsps://10.0.0.1/ok' }); let s = null; for (let i = 0; i < 50 && !s; i++) { await new Promise((r) => setTimeout(r, 50)); s = await l.peek('p', 'sub'); }
    assert.strictEqual(s.state, 'live'); assert.match(l.playlist('p', 'sub'), /#EXTM3U/);
  } finally { l.close(); }
});

test('a camera that goes quiet without hanging up is started again, and one at home soon', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'); let asked = 0; const dev = { id: 'q', name: 'Q', adapter: 'x', caps: ['live'], info: {} };
  const l = new Live({ get: () => dev, adapters: { x: { liveSource: async () => { asked++; return { url: 'rtsp://10.0.0.1/ok' }; } } } });
  try {
    const s = await l.ensure('q', 'sub'); l._reap(); await new Promise((r) => setTimeout(r, 100)); assert.strictEqual(asked, 1, 'it only just played');
    await new Promise((r) => setTimeout(r, 800)); l._reap(); await new Promise((r) => setTimeout(r, 700)); assert.ok(asked === 2 && s.wasLive && l.streams.size === 1);
    const t = Date.now(); l._failed(s, 'gone'); s.tries = 6; s.state = 'error'; clearTimeout(s.retry); const was = global.setTimeout; let wait = 0; global.setTimeout = (f, ms) => { wait = ms; return was(() => {}, 0); }; try { l._failed(s, 'gone'); } finally { global.setTimeout = was; } assert.ok(wait <= 4000 && Date.now() - t < 1000, 'never half a minute: ' + wait);
  } finally { l.close(); }
});

test('the small picture is let go of once the sharp one plays, but not while another screen watches it', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'), dev = { id: 'd', name: 'D', adapter: 'x', caps: ['live'], info: {} }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const l = new Live({ get: () => dev, adapters: { x: { liveSource: async () => ({ url: 'rtsp://10.0.0.1/ok' }) } } }), has = () => [...l.streams.keys()].sort().join();
  try {
    await l.ensure('d', 'sub'); await l.ensure('d', 'main'); l.done('d', 'sub'); await wait(700); l.touch('d', 'sub'); await wait(400);
    assert.strictEqual(has(), 'd/main,d/sub', 'somebody asked for it again');
    l.done('d', 'sub'); await wait(1100); assert.strictEqual(has(), 'd/main'); l.done('d', 'sub'); // (there is none any more)
  } finally { l.close(); }
});

test('an Arlo that went quiet, or keeps being late, is told to let go before it is asked again', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'), calls = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), dev = { id: 'w', name: 'W', adapter: 'x', caps: ['live'], info: { cloud: true } };
  const l = new Live({ get: () => dev, adapters: { x: { liveSource: async () => { calls.push('ask'); return { url: 'rtsps://10.0.0.1/ok' }; }, liveReset: async () => { calls.push('reset'); } } } });
  try {
    const s = await l.ensure('w', 'sub'); await wait(800); l._reap(); await wait(700); assert.deepStrictEqual(calls, ['ask', 'reset', 'ask']); assert.strictEqual(s.state, 'live');
    s.at = Date.now() - 70000; s.feed.late = 6; s.feed.lateFrom = Date.now() - 11000; fs.utimesSync(path.join(s.dir, 'index.m3u8'), new Date(), new Date()); l._reap(); await wait(700); assert.strictEqual(calls.join(), 'ask,reset,ask,reset,ask');
    // Late again: an Arlo is asked again after a quarter of a minute, then only after twice as long.
    const late = (age) => { s.at = Date.now() - age; s.feed.late = 13; s.feed.lateFrom = Date.now() - 5000; fs.utimesSync(path.join(s.dir, 'index.m3u8'), new Date(), new Date()); l._reap(); return s.feed.lateFrom === 0; };
    s.heldAt = s.holdOn = 0; assert.ok(!late(12000)); assert.ok(late(16000)); await wait(700); assert.ok(!late(16000)); assert.ok(late(31000)); await wait(700); assert.ok(!late(50000)); s.heldAt -= 301000; assert.ok(late(16000), 'it went well for five minutes');
  } finally { l.close(); }
});

test('a camera on a battery rests soon after the last one stopped watching', async () => {
  const { Live } = require('../core/live'), l = new Live({ get: (id) => ({ id, info: id === 'b' ? { battery: true, cloud: true } : {} }), adapters: {} });
  try { assert.ok(l._idle('b') <= 20000 && l._idle('b') <= l._idle('m')); assert.strictEqual(l.busy(), false); l.streams.set('b', { devId: 'b', seen: Date.now(), feed: null, dir: '/nowhere' }); assert.strictEqual(l.busy(), true); l.streams.get('b').seen -= 7000; assert.strictEqual(l.busy(), false); l.streams.clear(); } finally { l.close(); }
});

test('an address without a single picture: the camera lets go first, and is not left on the slow way round', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'), calls = [], dev = { id: 'e', name: 'E', adapter: 'x', caps: ['live'], info: { cloud: true } };
  const l = new Live({ get: () => dev, adapters: { x: { liveSource: async () => { calls.push('ask'); return { url: 'rtsps://10.0.0.1/' + (calls.length < 4 ? 'nopic' : 'ok') }; }, liveReset: async () => { calls.push('reset'); } } } });
  const why = []; l.on('change', (v) => { const s = v.e && v.e.sub; if (s && s.last) why.push(s.last); });
  try { const s = await l.ensure('e', 'sub'); assert.strictEqual(calls.join(), 'ask,reset,ask,reset,ask'); assert.ok(!s.noThrough); assert.strictEqual(why[0], 'The camera is connected but sent no picture'); } finally { l.close(); }
});
