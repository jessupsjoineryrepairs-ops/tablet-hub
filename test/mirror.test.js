'use strict';
// "The Shapes are playing one half red and then flicking to the next half blue, and the Tapo strips are doing something completely different. Can you make sure that the strips are
// really matching the Shapes?" (31 December 2026): core/mirror.js.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-mirror-')); // before anything that reads the settings
const mirror = require('../core/mirror'), M = require('../core/match'), D = require('../core/designs'), my = require('../core/myfx'), E = require('../public/effects.js'), nano = require('../adapters/nanoleaf'), tempo = require('../core/tempo');
const store = require('../core/store'), { Registry } = require('../core/registry'), { Fx, find } = require('../core/fx'), { LightLists } = require('../core/lightlists'), rings = require('../simulator/panels');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function home(way) {
  const sent = [], leaf = Object.assign({}, nano, { async refresh() {}, async action(d, a, v) { if (a === 'effect') { d._film = { name: v, t0: Date.now() }; d.state = Object.assign({}, d.state, { on: true, effect: v }); } } });
  const tapo = Object.assign({}, require('../adapters/tapo'), { async refresh() {}, async action(d, a, v) { if (home.deaf) throw new Error('no answer'); await wait(20); sent.push([Date.now(), a, v]); d.state = Object.assign({}, d.state, { on: true }, a === 'effect' ? { effect: v } : {}); } });
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [] }); const r = new Registry({ nanoleaf: leaf, tapo }); r.fx = new Fx(r, null);
  r.upsert({ id: 'shapes', adapter: 'nanoleaf', kind: 'light', name: 'Shapes', ip: '127.0.0.1', caps: ['onoff', 'color', 'effects'], config: { token: 't' } }); r.upsert({ id: 'strip', adapter: 'tapo', kind: 'light', name: 'Strip', ip: '127.0.0.2', caps: ['onoff', 'brightness', 'color', 'effects'], info: { strip: true }, config: { along: way } });
  const s = r.get('shapes'); Object.assign(s, { online: true, _panels: { list: rings, turn: 0 }, _layout: D.layout(rings, 0), state: { on: true, effects: D.offered(rings, 0).map((d) => ({ id: d.id, name: d.name, by: 'hub', colors: d.colours })).concat({ id: 'Forest', name: 'Forest', colors: ['#00ff00'] }) } });
  Object.assign(r.get('strip'), { online: true, info: { strip: true }, state: { on: true, brightness: 60, effects: require('../adapters/tapo-effects').LIST } }); return { r, sent, s, strip: r.get('strip') };
}
const red = (c) => c[0] > 150 && c[2] < 80, blue = (c) => c[2] > 150 && c[0] < 80;

test('the strip shows the half that is lit on the Shapes, at the same moment and on the same side', () => {
  const { r, s } = home('b'); s.state.effect = 'Hub Blue Lights'; s._film = { name: 'Hub Blue Lights', t0: 1000 };
  const look = mirror.follow(r, 'strip', 'with:shapes'); let on = null, right = 0, wrong = 0, n = 0, sides = new Set(), late = 0;
  for (let t = 5000; t < 15000; t += 100) {
    const p = look(t); if (p) { on = p.along; n++; assert.strictEqual(on.length, 16); assert.ok(p.fade <= 600); }
    const now = mirror.wall(nano.film(s), t - 1000, 16), left = red(now[2]), other = blue(now[13]); if (left === other) continue; sides.add(left);
    const same = left ? red(on[2]) : blue(on[13]); if (same) { right++; late = 0; } else { wrong++; late++; assert.ok(late <= 2, 'never more than a moment behind'); }
  }
  assert.strictEqual(sides.size, 2); assert.ok(right > 12 * wrong, right + ' right, ' + wrong + ' wrong'); assert.ok(n <= 30, 'not more than three a second: ' + n);
});
test('a strip of one colour goes red and blue along with it, and one that is nowhere near a jump melts', () => {
  const { r, s } = home('a'); s.state.effect = 'Hub Blue Lights'; s._film = { name: 'Hub Blue Lights', t0: 1000 }; let look = mirror.follow(r, 'strip', 'with:shapes'); const seen = [];
  for (let t = 5000; t < 11000; t += 100) { const p = look(t); if (p) { assert.ok(p.level >= 1 && p.level <= 100 && !p.along); seen.push(red(E.rgb(p.color)) ? 'r' : blue(E.rgb(p.color)) ? 'b' : '?'); } }
  assert.ok(/^(b+r+){2,}b*$/.test(seen.join('')), seen.join(''));
  const y = home('b'); y.s.state.effect = 'Hub Yoga'; look = mirror.follow(y.r, 'strip', 'with:shapes'); look(5000); let soft = 0; for (let t = 5100; t < 9000; t += 100) { const p = look(t); if (p) { assert.strictEqual(p.fade, 600); soft++; } } assert.ok(soft >= 2);
  y.s.state.on = false; assert.strictEqual(look(20000), null, 'the Shapes are off'); y.s.state = { on: true, effect: 'Forest' }; assert.strictEqual(look(21000), null, 'one only the Nanoleaf knows');
});
test('two colours next to each other stay two: no pale one in between', () => {
  const { s } = home('b'), { colourAt } = D; for (const id of ['Hub Tug of War', 'Hub Blue Lights', 'Hub Peppermint']) { const f = nano.film(s, id); for (let t = 0; t < 8000; t += 330) {
    const on = f.film.map((p) => colourAt(p.frames, (t / 100) % p.frames.reduce((n, x) => n + x[1], 0))); for (const c of mirror.wall(f, t, 16)) assert.ok(on.some((d) => Math.hypot(...d.map((v, k) => v - c[k])) < 90), id + ' ' + c + ': no panel has that');
  } }
});
test('which ones: what a strip can\'t do in step by itself. The others it runs itself, in the very colours of the Shapes', () => {
  const { r, s, strip } = home('b'), fits = (id) => mirror.fits(r, s, id, strip);
  assert.ok(fits('Hub Blue Lights') && fits('Hub Tug of War') && fits('Hub Yoga')); assert.ok(!fits('Hub Pacific') && !fits('Forest'));
  strip.config.along = 'a'; assert.ok(fits('Hub Blue Lights') && !fits('Hub Tug of War')); strip.config.along = 'c'; assert.ok(fits('Hub Pacific'), 'painted by the hub anyway');
  for (const way of ['a', 'b']) { strip.config.along = way; const seen = {}, hue = (l) => l.map(E.rgb).filter((c) => Math.max(...c) >= 45 && Math.min(...c) < 0.6 * Math.max(...c)).map((c) => c.map((v) => v * 255 / Math.max(...c)));
    for (const x of s.state.effects.filter((e) => e.by === 'hub' && !fits(e.id))) { const to = M.closest(r, s, x.id, strip, seen, true), a = hue(x.colors), b = hue(to.colors); for (const c of b) if (a.length > 1) assert.ok(a.some((d) => Math.hypot(...d.map((v, k) => v - c[k])) < 110), x.name + ' -> ' + to.name + ' ' + to.colors); } }
});
test('in a playlist: from effect to effect, with a name, no speed of its own, and it goes on after a restart', async () => {
  const { r, sent, s, strip } = home('b'), l = new LightLists(store, r), p = l.save({ name: 'P', items: [{ id: 'Hub Blue Lights', name: 'x' }, { id: 'Hub Tug of War', name: 'y' }], devices: ['shapes'], follow: ['strip'], seconds: 30 });
  await l.play(p.id); assert.strictEqual(r.fx.current('strip'), 'with:shapes'); assert.deepStrictEqual(Object.keys(l.run(p.id).told).sort(), ['shapes', 'strip']); await wait(700);
  assert.ok(sent.filter((x) => x[1] === 'paint' && x[2].along && x[2].of === 'with:shapes').length >= 1); const v = r.publicView(strip).state; assert.strictEqual(v.effectName, 'Same as Shapes'); assert.ok((v.palette || []).includes('#ff0000'), 'its tile: ' + v.palette); assert.strictEqual(v.tempo, undefined); assert.ok(!tempo.can(strip, 'with:shapes', {}, r.fx));
  l.run(p.id).next = 1; await l.tick(); assert.strictEqual(s.state.effect, 'Hub Tug of War'); assert.strictEqual(r.fx.current('strip'), 'with:shapes'); assert.deepStrictEqual(Object.keys(l.run(p.id).told).sort(), ['shapes', 'strip']);
  home.deaf = true; await wait(900); const n = sent.length; home.deaf = false; await wait(1500); assert.ok(sent.length > n, 'one that was out of reach for a moment gets it again');
  const again = new Fx(r, null); await r.fx.stop('strip'); assert.ok(find('with:shapes')); store.load().settings.fxRunning = { strip: 'with:shapes' }; r.fx = again; again.restore(); assert.strictEqual(again.current('strip'), 'with:shapes'); await wait(150); await again.stop('strip');
  await r.action('strip', 'power', false); assert.strictEqual(again.current('strip'), null);
});
