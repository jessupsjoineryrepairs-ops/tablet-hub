'use strict';
// "The Shapes are playing one half red and then flicking to the next half blue, and the Tapo strips are doing something completely different. Can you make sure that the strips are
// really matching the Shapes?" (31 December 2026): core/mirror.js.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-mirror-')); // before anything that reads the settings
const mirror = require('../core/mirror'), M = require('../core/match'), D = require('../core/designs'), my = require('../core/myfx'), E = require('../public/effects.js'), nano = require('../adapters/nanoleaf'), tempo = require('../core/tempo');
const { colour } = require('../core/nanostream'), store = require('../core/store'), { Registry } = require('../core/registry'), { Fx, find } = require('../core/fx'), { LightLists } = require('../core/lightlists'), rings = require('../simulator/panels');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function home(way) {
  const sent = [], leaf = Object.assign({}, nano, { async refresh() {}, async action(d, a, v) { if (a === 'effect') { d._film = { name: v, t0: Date.now() }; d.state = Object.assign({}, d.state, { on: true, effect: v }); } } });
  const tapo = Object.assign({}, require('../adapters/tapo'), { async refresh() {}, async action(d, a, v) { if (home.deaf) throw new Error('no answer'); await wait(20); sent.push([Date.now(), a, v]); d.state = Object.assign({}, d.state, { on: true }, a === 'effect' ? { effect: v } : {}); } });
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [] }); const r = new Registry({ nanoleaf: leaf, tapo }); r.fx = new Fx(r, null);
  r.upsert({ id: 'shapes', adapter: 'nanoleaf', kind: 'light', name: 'Shapes', ip: '127.0.0.1', caps: ['onoff', 'color', 'effects'], config: { token: 't' } }); r.upsert({ id: 'strip', adapter: 'tapo', kind: 'light', name: 'Strip', ip: '127.0.0.2', caps: ['onoff', 'brightness', 'color', 'effects'], info: { strip: true }, config: { along: way } });
  const s = r.get('shapes'); Object.assign(s, { online: true, _panels: { list: rings, turn: 0 }, _layout: D.layout(rings, 0), state: { on: true, effects: D.offered(rings, 0).map((d) => ({ id: d.id, name: d.name, by: 'hub', colors: d.colours })).concat({ id: 'Forest', name: 'Forest', colors: ['#00ff00'] }) } });
  Object.assign(r.get('strip'), { online: true, info: { strip: true }, state: { on: true, brightness: 60, effects: require('../adapters/tapo-effects').LIST } }); return { r, sent, s, strip: r.get('strip') };
}
const dim = (c, k) => c[k] > 70 && c[2 - k] < 40; // (it may be less bright: the wall flickers there)
const red = (c) => c[0] > 150 && c[2] < 80, blue = (c) => c[2] > 150 && c[0] < 80;

test('the strip shows the half that is lit on the Shapes, at the same moment and on the same side', () => {
  const { r, s } = home('b'); s.state.effect = 'Hub Blue Lights'; s._film = { name: 'Hub Blue Lights', t0: 1000 };
  const look = mirror.follow(r, 'strip', 'with:shapes'); let on = null, right = 0, wrong = 0, n = 0, sides = new Set(), late = 0, next = null, free = 0;
  for (let t = 5000; t < 15000; t += 25) { // (a picture is on the strip a tenth of a second after it was sent)
    if (next && t >= next[0]) { on = next[1]; next = null; } if (t >= free) { const p = look(t); if (p) { look.took(130); free = t + 130; next = [t + 120, p.along]; n++; assert.strictEqual(p.along.length, 16); assert.ok(p.fade <= 1200); } } if (t % 100 || !on) continue;
    const now = mirror.wall(nano.film(s), t - 1000, 16), left = red(now[2]), other = blue(now[13]); if (left === other) continue; sides.add(left);
    const same = left ? dim(on[2], 0) : dim(on[13], 2); if (same) { right++; late = 0; } else { wrong++; late++; assert.ok(late <= 1, 'never more than a moment behind'); }
  }
  assert.strictEqual(sides.size, 2); assert.ok(right > 9 * wrong, right + ' right, ' + wrong + ' wrong'); assert.ok(n <= 20, 'no more than it needs: ' + n);
});
test('a strip of one colour goes red and blue along with it, and what drifts melts from picture to picture', () => {
  const { r, s } = home('none'); s.state.effect = 'Hub Blue Lights'; s._film = { name: 'Hub Blue Lights', t0: 1000 }; let look = mirror.follow(r, 'strip', 'with:shapes'); const seen = [];
  for (let t = 5000; t < 11000; t += 100) { const p = look(t); if (p) { assert.ok(p.level >= 1 && p.level <= 100 && !p.along); seen.push(red(E.rgb(p.color)) ? 'r' : blue(E.rgb(p.color)) ? 'b' : '?'); look.took(100); } }
  assert.ok(/^(b+r+){2,}b*$/.test(seen.join('')), seen.join(''));
  const y = home('b'); y.s.state.effect = 'Hub Yoga'; look = mirror.follow(y.r, 'strip', 'with:shapes'); look(5000); let soft = 0; for (let t = 5100; t < 12000; t += 25) { const p = look(t); if (p) { assert.ok(p.fade > 500 && p.fade < 1200, 'a little longer than until the next: ' + p.fade); soft++; } } assert.ok(soft >= 3 && soft < 9, 'calm: ' + soft);
  y.s.state.on = false; assert.strictEqual(look(20000), null, 'the Shapes are off'); y.s.state = { on: true, effect: 'Forest' }; assert.strictEqual(look(21000), null, 'one only the Nanoleaf knows');
});
test('only colours that the wall really has: no mix of two, and no cream or peach', () => {
  const { r, s } = home('b'), chroma = (c) => { const v = Math.max(...c); return c.map((x) => x / v); }; for (const id of ['Hub Tug of War', 'Hub Blue Lights', 'Hub Peppermint', 'Hub Disco Floor', 'Hub Casino Night', 'Hub Molten']) {
    s.state.effect = id; s._film = { name: id, t0: 0 }; const f = nano.film(s), look = mirror.follow(r, 'strip', 'with:shapes'), at = mirror.spots(f.film); assert.ok(new Set(at).size >= 12, 'most parts have a panel of their own'); let n = 0;
    for (let t = 5000; t < 15000; t += 25) { const p = look(t); if (!p) continue; look.took(100); p.along.forEach((c, i) => { if (Math.max(...c) < 40) return; n++; let ok = false; for (let d = -300; d < 1800 && !ok; d += 100) { const w = colour(f, at[i], t + d); if (Math.max(...w) > 20) ok = Math.max(...chroma(mirror.tone(w)).map((v, k) => Math.abs(v - chroma(c)[k]))) < 0.35; } assert.ok(ok, id + ' ' + c + ': its panel doesn\'t show that'); }); } assert.ok(n > 50);
  }
  assert.deepStrictEqual(mirror.tone([255, 0, 0]), [255, 0, 0]); const w = mirror.tone([255, 250, 245]), g = mirror.tone([255, 220, 170]); assert.ok(w[2] >= w[0], 'white with a little blue: ' + w); assert.ok(g[2] < 130 && g[0] === 255, 'cream turns to gold: ' + g);
});
// "The Shapes were orange, blue and something else, and the strips were just a plain blue. Recalibrate all the strips to be the same colour and moving at the same time" (31 December 2026)
test('all of them, also what only drifts, on every kind of strip; what the Nanoleaf alone knows is matched as well as it goes', () => {
  const { r, s, strip } = home('b'); for (const way of ['a', 'b', 'c', 'none', undefined]) { strip.config.along = way; for (const x of s.state.effects) assert.strictEqual(mirror.fits(r, s, x.id, strip), x.id !== 'Forest', way + ' ' + x.id); }
  const row = (o) => mirror.rowed({ info: Object.assign({ strip: true }, o.info), config: { along: o.along } }); assert.ok(row({ along: 'a' }) && row({ along: 'c' }) && row({ info: { model: 'L930' } })); assert.ok(!row({ along: 'none', info: { model: 'L930' } }) && !row({ info: { model: 'L900' } }) && !row({}));
  // On a strip of one colour what drifts goes through the colours of the wall, not just the one that is seen most.
  strip.config.along = 'none'; for (const id of ['Hub Golden Bay', 'Hub Aurora Borealis', 'Hub Pacific', 'Hub Molten', 'Hub Moon River']) {
    s.state.effect = id; s._film = { name: id, t0: 0 }; const look = mirror.follow(r, 'strip', 'with:shapes'), seen = [];
    for (let t = 5000; t < 65000; t += 50) { const p = look(t); if (!p) continue; look.took(100); assert.ok(p.level >= 25, 'never nearly dark while the wall is lit'); const c = E.rgb(p.color).map((v) => v * p.level / 100); if (!seen.some((d) => Math.hypot(...d.map((v, k) => v - c[k])) < 60)) seen.push(c); }
    assert.ok(seen.length >= 2, id + ' only ' + JSON.stringify(seen));
  }
});
test('from one effect into the next: the strip and the wall come out of the one before together, without a jump', () => {
  for (const way of ['b', 'none']) {
    const { r, s } = home(way); s.state.effect = 'Hub Pacific'; s._film = { name: 'Hub Pacific', t0: 1000 }; const look = mirror.follow(r, 'strip', 'with:shapes'); let on = null, most = 0, end = null;
    for (let t = 5000; t < 12000; t += 25) { if (t === 8000) { s.state.effect = 'Hub Molten'; s._film = { name: 'Hub Molten', t0: 8000 }; } const p = look(t); if (!p) continue; look.took(100); const c = p.along || [E.rgb(p.color).map((v) => v * p.level / 100)]; if (on && t >= 8000) most = Math.max(most, ...c.map((x, i) => Math.hypot(...x.map((v, k) => v - on[i][k])))); on = c; end = t; }
    assert.ok(most < 190 && end > 9000, way + ' jumps by ' + most); const f = nano.film(s); if (way === 'b') assert.ok(mirror.wall(f, end + 900 - 8000, 16).every((c, i) => Math.hypot(...c.map((v, k) => v - on[i][k])) < 60), 'and it is there');
  }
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
// "When the Nanoleafs are flashing different colours, the strips are still fading to the same colour. They need to be flickering at the same time" and then "the strips are way too flashy
// for what the Shapes are doing" (31 December 2026): so never more restless than the wall, with any effect, and what the wall does at one blow they do at that very moment.
const shows = (r, s, id, way, ANSWER, each) => { // what the strip shows every tenth of a second, from the pictures it is sent, each of which takes its time to get there and to melt in
  s.state.effect = id; s._film = { name: id, t0: 1000 }; const look = mirror.follow(r, 'strip', 'with:shapes'); let free = 0, next = null, a = null, b = null, t0 = 0, ms = 1, sent = 0; const out = [], at = (t) => b.map((c, i) => c.map((v, k) => a[i][k] + (v - a[i][k]) * Math.min(1, (t - t0) / ms)));
  for (let t = 5000; t < 21000; t += 25) {
    if (next && t >= next[0]) { a = b ? at(t) : next[1]; b = next[1]; t0 = t; ms = next[2]; next = null; } if (t >= free) { const p = look(t); if (p) { look.took(ANSWER); sent++; free = t + ANSWER; next = [t + ANSWER * 0.8, p.along || [E.rgb(p.color).map((v) => v * p.level / 100)], p.fade || 250]; if (each) each(p, t); } }
    if (b && t % 100 === 0) out.push([t, at(t)]);
  }
  return { out, sent: sent / 16 };
};
const restless = (list) => list.slice(1).reduce((n, x, i) => n + x.reduce((m, c, j) => m + Math.hypot(...c.map((v, k) => v - list[i][j][k])), 0) / x.length, 0) / 255 / (list.length / 10);
test('never more restless than the wall, with any effect, and no more pictures than it needs', () => {
  const { r, s } = home('b'), ids = D.offered(rings, 0).map((d) => d.id); assert.ok(ids.length > 100);
  ids.forEach((id, n) => { if (n % 3) return; const { out, sent } = shows(r, s, id, 'b', 130), f = nano.film(s), wall = out.map(([t]) => f.film.map((p, i) => colour(f, i, t))); const a = restless(out.map((x) => x[1])), b = restless(wall); assert.ok(a <= b * 1.15 + 0.03, id + ': the strip ' + a.toFixed(2) + ', the wall ' + b.toFixed(2)); assert.ok(sent <= 2.6, id + ' ' + sent + ' a second'); });
});
test('on time: what the strip shows is what its own panels show at that very moment, also when it is slow to answer or found to be late', () => {
  for (const [ANSWER, late] of [[80, 0], [300, 0], [130, 200]]) for (const id of ['Hub Pacific', 'Hub Molten', 'Hub Aurora Borealis', 'Hub Blue Lights', 'Hub Tug of War', 'Hub Rainbow Relay', 'Hub Christmas Bulbs']) {
    const { r, s, strip } = home('b'); strip.config.late = late; const { out } = shows(r, s, id, 'b', ANSWER), f = nano.film(s), at = mirror.spots(f.film); let best = null;
    for (let d = -500; d <= 800; d += 100) { const off = out.reduce((n, [t, l]) => n + l.reduce((m, c, i) => m + Math.hypot(...colour(f, at[i], t + late - d).map((v, k) => v - c[k])), 0), 0); if (!best || off < best[1]) best = [d, off]; }
    assert.ok(Math.abs(best[0]) <= 200, id + ' answers in ' + ANSWER + ': ' + best[0] + ' ms late');
  }
});
test('what changes at one blow on the wall changes at one blow on the strips; what drifts never does', () => {
  const { r, s } = home('b'), snaps = (id) => { let n = 0; shows(r, s, id, 'b', 130, (p) => { if (p.fade === mirror.SNAP) n++; }); return n / 16; };
  for (const id of ['Hub Blue Lights', 'Hub Rainbow Relay', 'Hub Christmas Bulbs']) assert.ok(snaps(id) >= 0.25, id + ' ' + snaps(id)); for (const id of ['Hub Pacific', 'Hub Molten', 'Hub Moon River', 'Hub Yoga', 'Hub Galaxy']) assert.strictEqual(snaps(id), 0, id);
});
test('a strip that answers slowly or not at all gets fewer pictures, and two strips show the same colour', () => {
  const { r, s } = home('none'); s.state.effect = 'Hub Casino Night'; s._film = { name: 'Hub Casino Night', t0: 1000 };
  const count = (ms, lost) => { const look = mirror.follow(r, 'strip', 'with:shapes'); let free = 0, n = 0; for (let t = 5000; t < 15000; t += 25) if (t >= free && look(t)) { n++; free = t + ms; if (lost) look.lost(); else look.took(ms); } return n; };
  assert.ok(count(80) >= count(400) && count(400) <= 17 && count(100, true) <= 25 && count(80) >= 4, [count(80), count(400), count(100, true)].join());
  const a = mirror.follow(r, 'strip', 'with:shapes'), b = mirror.follow(r, 'strip', 'with:shapes'); a(5000); for (let t = 5400; t < 9000; t += 300) { const p = a(t), q = b(t); if (p && q) assert.strictEqual(p.color, q.color); }
});
test('calmer or livelier, sooner or later: by the eye of whoever stands there, and kept with the strip', async () => {
  const { r, s, strip } = home('b'); s.state.effect = 'Hub Pacific'; s._film = { name: 'Hub Pacific', t0: 1000 }; const count = () => shows(r, s, 'Hub Pacific', 'b', 130).sent, normal = count();
  assert.deepStrictEqual(mirror.stepOf(strip), { move: 'normal', late: 0 }); await r.action('strip', 'step', { move: 'calm' }); assert.ok(count() < normal * 0.7); await r.action('strip', 'step', { move: 'lively' }); assert.ok(count() > normal * 1.2);
  await r.action('strip', 'step', { late: 1 }); assert.deepStrictEqual((await r.action('strip', 'step', { late: 1 })).step, { move: 'lively', late: 200 }); await r.action('strip', 'step', { late: -1 }); assert.strictEqual(strip.config.late, 100); for (let n = 0; n < 20; n++) await r.action('strip', 'step', { late: 9 }); assert.strictEqual(strip.config.late, 900);
  await r.action('strip', 'step', { late: 0, move: 'nonsense' }); assert.deepStrictEqual(mirror.stepOf(strip), { move: 'lively', late: 0 }); assert.strictEqual(r.fx.current('strip'), null, 'nothing starts or stops by it');
  await r.action('strip', 'effect', 'with:shapes'); assert.deepStrictEqual(r.publicView(strip).state.step, { move: 'lively', late: 0 }); await r.action('strip', 'step', { move: 'normal' }); assert.strictEqual(r.fx.current('strip'), 'with:shapes'); await r.fx.stop('strip');
});
