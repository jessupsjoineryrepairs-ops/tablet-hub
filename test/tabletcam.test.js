'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { TabletCam } = require('../core/tabletcam');
const jpg = Buffer.from([0xff, 0xd8, 1, 2, 3]);
const make = (o) => { const said = []; const c = new TabletCam((m) => said.push(m), o); return { c, said }; };

test('tablet camera: starts, passes pictures on, and turns off when the viewer leaves', async () => {
  const { c, said } = make();
  const p = c.start();
  assert.strictEqual(said[0].on, true);
  assert.strictEqual(c.push('wrong', jpg), false);
  assert.strictEqual(c.push(said[0].key, Buffer.from('not a picture')), true);
  assert.strictEqual(c.now.frame, null);
  assert.strictEqual(c.push(said[0].key, jpg), true);
  const v = await p;
  assert.strictEqual((await c.next(v, 0)).seq, 1);
  assert.strictEqual(await c.next('someone else', 0), null);
  assert.strictEqual(await c.next(said[0].key, 0), null, 'the tablet\'s key, which every screen hears, does not show pictures');
  const waiting = c.next(v, 1);
  c.push(said[0].key, jpg);
  assert.strictEqual((await waiting).seq, 2);
  c.leave(v);
  assert.deepStrictEqual(said[1], { on: false });
  assert.strictEqual(c.push(said[0].key, jpg), false);
  assert.strictEqual(await c.next(v, 0), null);
});

test('tablet camera: talking goes both ways, only between the phone that asked and the tablet', async () => {
  const { c, said } = make({ waitMs: 200 });
  const p = c.start(), key = said[0].key; c.push(key, jpg); const v = await p, w = await c.start();
  const a = Buffer.from([1, 0]), b = Buffer.from([2, 0]);
  assert.strictEqual(c.sound(key, a), false, 'the microphone does nothing until Talk is on');
  assert.strictEqual(c.talk(v, true), null);
  assert.deepStrictEqual(said[1], { on: true, key, talk: true });
  assert.match(c.talk(w, true), /already talking/);
  assert.strictEqual(c.sound(w, a), false); assert.strictEqual(await c.hear(w, 0), null);
  const hearing = c.hear(key, 0); c.sound(v, a);
  assert.deepStrictEqual((await hearing).pcm, a);
  c.sound(key, b); c.sound(key, b);
  assert.deepStrictEqual((await c.hear(v, 1)).pcm, b);
  assert.strictEqual((await c.hear(v, 2)).pcm.length, 0);
  for (let i = 0; i < 40; i++) c.sound(v, Buffer.alloc(6400));
  assert.ok((await c.hear(key, 0)).pcm.length <= 64000);
  const waiting = c.hear(key, 99); c.leave(v);
  assert.strictEqual(await waiting, null); assert.strictEqual(said[said.length - 1].talk, false); assert.ok(c.now);
  c.leave(w); assert.strictEqual(c.now, null);
});

test('tablet camera: Stop on the tablet, no answer, nobody watching and the time limit all turn it off', async () => {
  const a = make(); const p = a.c.start(); a.c.refuse(a.said[0].key, 'No camera'); await assert.rejects(p, /No camera/);
  const b = make({ firstMs: 30 }); await assert.rejects(b.c.start(), /didn't answer/); assert.deepStrictEqual(b.said[1], { on: false });
  const d = make({ idleMs: 0 }); const q = d.c.start(); d.c.push(d.said[0].key, jpg); await q; await new Promise((r) => setTimeout(r, 5)); d.c._check(); assert.strictEqual(d.c.now, null);
  const e = make({ maxMs: 0 }); const r = e.c.start(); e.c.push(e.said[0].key, jpg); await r; await new Promise((x) => setTimeout(x, 5)); e.c._check(); assert.match(e.c.why, /five minutes/);
});

test('tablet camera: the first picture comes along with the yes, only with the PIN; and its widget is put on once', { timeout: 30000 }, async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-tcam-'));
  const port = 25500 + Math.floor(Math.random() * 1000), base = 'http://127.0.0.1:' + port, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = (p, body, h) => fetch(base + p, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: Buffer.isBuffer(body) ? body : JSON.stringify(body || {}) });
  const up = async () => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { stdio: 'ignore', env: Object.assign({}, process.env, { HUB_PORT: String(port), HUB_HOST: '127.0.0.1', HUB_DATA_DIR: dir, HUB_DISCOVERY_TARGET: '127.0.0.1', HUB_LOCAL_IP: '127.0.0.1', HUB_AUTO_UPDATE_MS: '999999' }) });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (e) { await sleep(100); } }
    return { child, down: () => new Promise((ok) => { child.on('exit', ok); child.kill('SIGTERM'); }) };
  };
  const widgets = async () => (await (await fetch(base + '/api/state')).json()).settings.widgets || [];
  let hub = await up(); const quit = new AbortController();
  try {
    assert.strictEqual((await post('/api/tabletcam/start')).status, 400, 'no PIN set yet');
    const { token } = await (await post('/api/pin/set', { pin: '1234' })).json(), key = token || (await (await post('/api/pin/unlock', { pin: '1234' })).json()).token;
    assert.strictEqual((await post('/api/tabletcam/start')).status, 403, 'locked');
    const es = (await fetch('http://localhost:' + port + '/api/events', { signal: quit.signal })).body.getReader(); let heard = '';
    const asked = post('/api/tabletcam/start', {}, { 'X-Hub-Unlock': key });
    while (!/event: tabletCam\ndata: (.*)\n/.test(heard)) heard += Buffer.from((await es.read()).value).toString();
    const m = JSON.parse(/event: tabletCam\ndata: (.*)\n/.exec(heard)[1]); assert.strictEqual(m.on, true);
    await post('/api/tabletcam/frame', jpg, { 'Content-Type': 'image/jpeg', 'X-Cam-Key': m.key });
    const got = await (await asked).json(); assert.strictEqual(got.jpg, jpg.toString('base64')); assert.strictEqual(got.seq, 1); assert.ok(got.id);
    await post('/api/tabletcam/leave', { id: got.id });
    const l = await widgets(); assert.strictEqual(l[0].tap, 'tabletcam'); assert.strictEqual(l.filter((w) => w.tap === 'tabletcam').length, 1);
    await post('/api/settings', { widgets: l }); assert.strictEqual((await widgets())[0].tap, 'tabletcam', 'it stays what it is when the widgets are saved');
    await post('/api/settings', { widgets: l.slice(1) }); await sleep(700); quit.abort(); await hub.down(); hub = await up();
    assert.ok(!(await widgets()).some((w) => w.tap === 'tabletcam'), 'deleted, it stays away');
  } finally { quit.abort(); await hub.down(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tablet camera: its widget is drawn on a phone and never on the tablet, wherever the widgets sit', () => {
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8'), from = app.indexOf('  function renderWidgets() {'), part = app.slice(from, app.indexOf('  // Big screens let widgets sit anywhere', from));
  const drawn = (phone, free) => {
    const seen = [], el = () => ({ style: {}, children: [], clientWidth: 0, clientHeight: 0, getBoundingClientRect: () => ({ top: 0 }) }), els = { homeWidgets: el(), placedWidgets: el(), homeNotes: el() };
    const list = [{ id: 'a', tap: 'tabletcam', pos: free && { x: 1, y: 1 } }, { id: 'b', tap: 'scene', pos: free && { x: 5, y: 5 } }];
    new Function('$', 'state', 'document', 'widgetHtml', 'put', 'wFree', 'wDrag', 'wPress', 'mapOver', part + ';renderWidgets();')((id) => els[id], { settings: { widgets: list } }, { body: { classList: { contains: () => phone } } }, (w) => { seen.push(w.id); return ''; }, () => false, () => free, null, false, () => false);
    return seen.join('');
  };
  assert.strictEqual(drawn(true, false), 'ab'); assert.strictEqual(drawn(false, false), 'b'); assert.strictEqual(drawn(false, true), 'b');
});
