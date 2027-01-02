'use strict';
// The Speed slider: how fast an effect goes on a light (core/tempo.js), on every kind of light; and a wave of light that leaves nothing behind.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-tempo-')); process.env.HUB_NANO_SETTLE_MS = '10';
const store = require('../core/store'), T = require('../core/tempo'), D = require('../core/designs'), E = require('../public/effects.js'), F = require('../core/film'), S = require('../core/nanostream');
const { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), along = require('../adapters/tapo-along'), official = require('../adapters/tapo-official'), nano = require('../adapters/nanoleaf');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), long = (f) => f.reduce((n, x) => n + x[1], 0);
const ROW = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y, shapeType: 0 }));

test('kept for each effect on each light, and the middle is as it was made', () => {
  const dev = { config: {} }; assert.strictEqual(T.of(dev, 'a'), 1);
  T.put(dev, 'a', 100); T.put(dev, 'b', 1); assert.ok(Math.abs(T.of(dev, 'a') - 3) < 0.01 && T.of(dev, 'b') < 0.35 && T.of(dev, 'c') === 1);
  T.put(dev, 'a', 52); assert.strictEqual(T.of(dev, 'a'), 1); assert.deepStrictEqual(dev.config.tempo, { b: 1 }); assert.throws(() => T.put(dev, 'a', 'x'));
  for (let i = 0; i < 60; i++) T.put(dev, 'e' + i, 80); assert.ok(Object.keys(dev.config.tempo).length <= 40 && T.at(dev, 'e59') === 80);
});

test('Nanoleaf designs: quicker and slower, and the panels stay in step', () => {
  for (const d of D.offered(ROW, 0)) for (const k of [1 / 3, 1.7, 3]) {
    const was = D.live(d.id, ROW, 0), now = D.live(d.id, ROW, 0, k), total = new Set(was.map((p) => long(p.frames))), after = now.map((p) => long(p.frames));
    now.forEach((p, i) => { assert.ok(p.frames.every(([, t]) => Number.isInteger(t) && t >= 1), d.id); assert.ok(Math.abs(after[i] - long(was[i].frames) / k) <= 1, d.id + ' ' + k); });
    if (total.size === 1) assert.strictEqual(new Set(after).size, 1, d.id + ' ' + k + ': all come round together');
    assert.ok(D.writes(d.id, ROW, 0, 7, k).length >= 2);
  }
});

test('strips: what the strip runs itself, and what the hub paints', () => {
  const run = along.runOf('tapo:ripples'), q = along.payload('b', along.quicker(run, 3), 70), n = along.payload('b', run, 70), s = along.payload('b', along.quicker(run, 1 / 3), 70);
  assert.ok(q.transition < n.transition && s.transition > n.transition * 2.5 && q.transition >= 100 && String(q.sequence) === String(n.sequence));
  for (const k of Object.keys(official.OFFICIAL)) { const a = official.payload(k, 50), b = official.payload(k, 50, 2); assert.deepStrictEqual(official.payload(k, 50, 1), a); assert.notDeepStrictEqual(b, a, k); assert.deepStrictEqual(b.sequence, a.sequence); assert.strictEqual(b.id, a.id); }
  const dev = { info: { strip: true }, config: { along: 'b' } }; const step = F.of(dev, { effect: 'tapo:ripples' }).run.step; T.put(dev, 'tapo:ripples', 1); assert.ok(F.of(dev, { effect: 'tapo:ripples' }).run.step > step * 2.5, 'its picture goes along');
});

test('an effect the hub plays: its clock runs faster or slower, without a jump', async () => {
  const seen = [], ad = { name: 'x', async action(d, a, v) { if (a === 'color' || a === 'paint') seen.push(v); }, async refresh() {} };
  store.load().devices = {}; const r = new Registry({ x: ad }); r.fx = new Fx(r, null);
  r.upsert({ id: 'l', adapter: 'x', kind: 'light', name: 'Lamp', ip: '127.0.0.1', caps: ['onoff', 'color', 'brightness'], config: {} }); const d = r.get('l'); d.state = { on: true };
  assert.strictEqual(r.publicView(d).state.tempo, undefined, 'nothing plays'); await assert.rejects(r.action('l', 'tempo', 80), /Nothing with a speed/);
  await r.action('l', 'effect', 'fx:rainbow'); assert.strictEqual(r.publicView(d).state.tempo, 50); const x = r.fx.running.get('l'); assert.ok(x.only, 'by the clock');
  await sleep(350); const a = x.t; assert.ok(a > 0.2 && a < 0.6); await r.action('l', 'tempo', 100); assert.strictEqual(r.fx.running.get('l'), x, 'not begun again'); assert.ok(x.next - Date.now() <= 500); await sleep(400); assert.ok(x.t - a > 0.8 && x.t - a < 2, 'three times as fast: ' + (x.t - a));
  assert.strictEqual(r.publicView(d).state.tempo, 100); assert.strictEqual(r.publicView(d).state.effect, 'fx:rainbow');
  await r.action('l', 'effect', 'fx:party'); assert.strictEqual(r.publicView(d).state.tempo, 50); const y = r.fx.running.get('l'); assert.ok(!y.only); await r.action('l', 'tempo', 1); assert.ok(r.fx._gap(y, d) > 4000, 'colour by colour: longer on each');
  await r.fx.stop('l');
});

test('Nanoleaf: a design changes speed from the step it is at, and one of its own is shown with other times', async () => {
  const st = { select: 'Lake', writes: [] }, lake = { animName: 'Lake', animType: 'custom', animData: '2 1 2 0 0 255 0 10 255 0 0 0 20 2 1 0 255 0 0 5', palette: [], loop: true }, reef = { animName: 'Reef', animType: 'plugin', pluginType: 'color', pluginUuid: 'u', pluginOptions: [{ name: 'transTime', value: 30 }, { name: 'delayTime', value: 12 }, { name: 'loop', value: true }], palette: [] }, beat = Object.assign({}, reef, { animName: 'Beat', pluginType: 'rhythm' });
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { const j = b ? JSON.parse(b) : null; let o = {};
    if (q.method === 'GET') o = { name: 'S', model: 'NL42', state: { on: { value: true }, brightness: { value: 50 }, colorMode: 'effect' }, effects: { select: st.select, effectsList: ['Lake', 'Reef', 'Beat'] }, panelLayout: { globalOrientation: { value: 0 }, layout: { positionData: ROW } } };
    else if (j.select) st.select = j.select; else if (j.write && j.write.command === 'request') o = { Lake: lake, Reef: reef, Beat: beat }[j.write.animName]; else if (j.write && j.write.command === 'display') { st.writes.push(j.write); st.select = j.write.animType === 'extControl' ? '*ExtControl*' : '*Dynamic*'; }
    s.end(JSON.stringify(o || {})); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const reg = new Registry({ nanoleaf: nano }); reg.fx = new Fx(reg, null); reg.upsert({ id: 'n', adapter: 'nanoleaf', kind: 'light', name: 'Shapes', ip: '127.0.0.1', port: srv.address().port, caps: ['onoff', 'color', 'effects'], config: { token: 't' } });
  const d = reg.get('n'); d._noRun = Infinity; // (painted by the hub)
  d.ip = '127.0.0.1'; d.port = srv.address().port; const tempo = () => reg.publicView(d).state.tempo;
  try {
    await reg.refresh(d, true); assert.strictEqual(tempo(), 50);
    await reg.action('n', 'tempo', 100); assert.strictEqual(st.writes.pop().animData, '2 1 2 0 0 255 0 3 255 0 0 0 7 2 1 0 255 0 0 5'); await reg.refresh(d, true); assert.strictEqual(d.state.effect, 'Lake', 'still the same effect'); assert.strictEqual(tempo(), 100);
    await reg.action('n', 'tempo', 50); assert.strictEqual(st.select, 'Lake', 'normal: the one saved on it');
    st.select = 'Reef'; await reg.refresh(d, true); await reg.action('n', 'tempo', 1); assert.deepStrictEqual(st.writes.pop().pluginOptions, [{ name: 'transTime', value: 88 }, { name: 'delayTime', value: 35 }, { name: 'loop', value: true }]);
    await reg.action('n', 'effect', 'Lake'); st.writes = []; await reg.action('n', 'effect', 'Reef'); assert.strictEqual(st.writes.length, 1, 'picked again: at the speed it had');
    st.select = 'Beat'; await reg.refresh(d, true); assert.strictEqual(tempo(), undefined, 'goes by the music');
    const name = D.offered(ROW, 0)[0].id; await reg.action('n', 'effect', name); await reg.refresh(d, true); assert.strictEqual(tempo(), 50);
    const at = () => S.at(d) * 100 % S.round(d) / S.round(d), r0 = S.round(d); if (r0 < 1e9) { await sleep(300); const was = at(); await reg.action('n', 'tempo', 1); assert.ok(S.round(d) > r0 * 2.5); assert.ok(Math.abs(at() - was) < 0.06, was + ' and then ' + at()); }
    assert.strictEqual(S.playing(d), name);
  } finally { S.stop(d); clearTimeout(d._keepT); clearTimeout(d._look); clearTimeout(d._readT); srv.close(); srv.closeAllConnections(); }
});

test('what lies on top of a movement goes away as fast as it came ("it takes ages to go away")', () => {
  const at = (f, t) => { let was = f[f.length - 1][0]; for (const [c, n] of f) { if (t < n) return was[0] + (c[0] - was[0]) * t / n; t -= n; was = c; } return was[0]; }, all = D.places(ROW, 0);
  for (const speed of [-4, -1, 1, 3, 6]) for (const top of ['wave', 'star', 'snow', 'sparkle']) {
    const Z = E.speedOf(speed) < 1 ? 6 : 1, films = E.frames({ for: 'panels', move: 'flow', colors: ['#0032ff', '#0032ff'], speed, top, topMuch: 1 }, all); let most = 0;
    for (const f of films) { let n = 0; for (let t = 0; t < long(f); t++) { if (at(f, t) > 12) most = Math.max(most, ++n); else n = 0; } }
    assert.ok(most <= 35 * Z, top + ' at ' + speed + ': on one panel for ' + most / 10 + ' s');
  }
  const peaks = E.frames({ for: 'panels', move: 'flow', colors: ['#0032ff', '#0032ff'], speed: 1, top: 'wave', topMuch: 3 }, all).map((f) => Math.max(...f.map((x) => x[0][0]))); assert.ok(Math.min(...peaks) > 240, 'as bright on every panel');
});
