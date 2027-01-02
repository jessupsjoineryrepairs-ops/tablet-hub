'use strict';
// "Can you just make sure on all the lights that they're all playing smoothly what the effect actually shows on the hub, and there's no glitching or lagging?" (2 January 2027)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-real-'));
const F = require('../core/film'), S = require('../core/nanostream'), D = require('../core/designs'), { Fx } = require('../core/fx'), nano = require('../adapters/nanoleaf'), tapo = require('../adapters/tapo-along'), tuya = require('../adapters/tuya');
const row = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y })), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function home(devs) {
  const all = new Map(devs.map((d) => [d.id, d])), tints = [];
  const r = { adapters: { nanoleaf: nano, tapo: { paints: true, paintsAlong: tapo.paints, runs: tapo.runs }, tuya }, get: (id) => all.get(id), list: () => devs, emit: (w, t) => { if (w === 'tint') tints.push(t); }, send: async (id, how, c) => { all.get(id).got = c; } };
  r.fx = new Fx(r, null); return { r, tints };
}
test('a light of one colour: its tile has the very colours it is sent', async () => {
  const lamp = { id: 'lamp', adapter: 'tapo', info: {}, config: {}, state: { on: true } }, { r, tints } = home([lamp]);
  try {
    for (const e of ['fx:fireplace', 'fx:rainbow', 'tapo:ripples']) {
      tints.length = 0; await r.fx.start('lamp', e, true); await sleep(20);
      const f = F.now(lamp, { on: true, effect: e }, r), c = lamp.got, v = c.level == null ? 1 : c.level / 100, h = (c.color || c).slice(1).match(/../g).map((x) => Math.round(parseInt(x, 16) * v));
      assert.ok(f.follow, e); assert.deepStrictEqual(f.c, h, e); assert.deepStrictEqual(tints[tints.length - 1].c, h); assert.ok(f.ms >= 150 && f.ms <= 2500); await r.fx.stop('lamp');
    }
  } finally { clearInterval(r.fx.timer); }
});
test('a strip beside a Nanoleaf: its tile goes with the panels, from the same moment', () => {
  const leaf = { id: 'tri', adapter: 'nanoleaf', config: {}, state: { on: true, effect: 'Hub Pacific' }, _panels: { list: row, turn: 0 }, _film: { name: 'Hub Pacific', t0: 5000 } }, s = { id: 's', adapter: 'tapo', info: { strip: true }, config: { along: 'a' }, state: { on: true } }, { r } = home([leaf, s]);
  r.fx.current = () => 'with:tri'; r.fx.shows = () => null; const f = F.now(s, { on: true, effect: 'with:tri' }, r); assert.strictEqual(f.films.length, 16); assert.strictEqual(f.since, 5000);
  const round = (l) => Math.round(l.reduce((n, x) => n + x[1], 0) * 10); assert.ok(f.films.every((l) => round(l) === D.live('Hub Pacific', row, 0)[0].frames.reduce((n, x) => n + x[1], 0)));
});
test('a strip the hub paints never stands still between two pictures, and its tile keeps its time', async () => {
  const s = { id: 's', adapter: 'tapo', info: { strip: true }, config: { along: 'c' }, state: { on: true } }, { r } = home([s]);
  try { await r.fx.start('s', 'tapo:ripples', true); await sleep(750); const f = F.now(s, { on: true, effect: 'tapo:ripples' }, r), p = tapo.paints(s, 'tapo:ripples'); assert.ok(f.run && s.got.fade > p.every); const E = require('../public/effects.js'), x = r.fx.running.get('s'); assert.ok(Math.abs((x.rowAt - f.since) / 1000 - x.steps * p.step / 1000) < 0.01 && E); } finally { clearInterval(r.fx.timer); await r.fx.stop('s'); }
});
test('a light bar that fades by itself: its own colours, as long as it takes', () => {
  const l = F.of({ adapter: 'tuya', config: { fades: true }, info: {} }, { effect: 'fx:ocean' }).one, scene = tuya._test.sceneFor(tuya._test.lookOf('fx:ocean'), 100, { num: 8, s: 1000, v: 1000, quick: 100 }).scene_units;
  assert.strictEqual(l.length, scene.length); assert.ok(l.every((x) => x[1] >= 4 && x[1] <= 10));
});
test('painted panels: when the hub was late it says where they should be by now, and every fade outlasts the next message', async () => {
  const dgram = require('dgram'), sock = dgram.createSocket('udp4'), got = [], dev = { id: 'late', ip: '127.0.0.110' }; await new Promise((ok) => sock.bind(S.PORT, dev.ip, ok)); sock.on('message', (b) => got.push([Date.now(), b[4], b.readUInt16BE(8)]));
  const film = [{ id: 1, frames: [[[0, 0, 0], 50], [[250, 0, 0], 50]] }], at = (t) => S.colour({ film, t0: S._t0(dev) }, 0, t)[0];
  try {
    S.start(dev, 'x', film); await sleep(900); await new Promise((ok) => sock.once('message', ok)); // (held up from right after a message: one that was still on its way was written down 0.7 seconds late, by this test)
    for (const end = Date.now() + 700; Date.now() < end;); await sleep(700);
    for (const [t, v, fade] of got.slice(2)) assert.ok(Math.abs(at(t + fade * 100) - v) <= 9, 'at most a tenth of a second off: ' + [at(t + fade * 100), v]);
    const gaps = got.slice(3).map((g, i) => g[0] - got[i + 2][0]).sort((a, b) => a - b); assert.ok(got.slice(2).every((g) => g[2] * 100 > gaps[gaps.length >> 1] + 90));
  } finally { S.stop(dev); sock.close(); }
});
