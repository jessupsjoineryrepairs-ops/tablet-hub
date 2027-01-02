'use strict';
// What the Effect Lab shows (core/lab.js): every light its own effects, each with a picture that moves and something to make your own version of.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-lab-')); // before anything that reads the settings
const E = require('../public/effects.js'), D = require('../core/designs'), M = require('../core/myfx'), L = require('../core/lab'), T = require('../adapters/tapo-effects'), F = require('../core/film'), S = require('../core/store');
const rings = require('../simulator/panels'), row = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y }));
const MOODS = ['Calm', 'Nature', 'Lively', 'Party', 'Christmas', 'New Year'];

const nano = (list) => ({ id: 'n', adapter: 'nanoleaf', kind: 'light', _panels: { list, turn: 0 }, _layout: D.layout(list, 0) });
const strip = { id: 's', adapter: 'tapo', kind: 'light', info: { strip: true }, config: { along: 'a' } };

test('the panels: every effect has a mood, something to start your own from, and no name twice', () => {
  const mine = M.save({ for: 'panels', name: 'My own', move: 'breathe', colors: ['#ff0000'], speed: 5 });
  for (const list of [rings, row]) {
    const dev = nano(list), kind = D.layout(list, 0), effects = D.offered(list, 0).map((d) => ({ id: d.id, name: d.name, by: 'hub', about: d.about, colors: d.colours })).concat([{ id: 'Forest', name: 'Forest', colors: ['#00ff00', '#003300'], move: 'flow' }, { id: mine.id, name: mine.name, by: 'me' }, { id: 'fx:ocean', name: 'Ocean' }]);
    const lab = L.of(dev, { effects }, {}), n = D.places(list, 0).length;
    assert.deepStrictEqual([lab.kind, lab.layout, lab.places.length, lab.list.length], ['panels', kind, n, effects.length - 1], 'the simple ones are for other lights');
    assert.strictEqual(new Set(lab.list.map((x) => x.name.toLowerCase())).size, lab.list.length, 'no name twice');
    for (const x of lab.list) {
      const m = x.like && E.moveOf(x.like); assert.ok(m && (!m.on || m.on === kind), kind + ', ' + x.name + ': ' + JSON.stringify(x.like));
      if (x.by === 'hub') assert.ok(MOODS.includes(x.mood) && x.about, x.name);
      if (x.film) assert.ok(F.of(dev, { effect: x.id }, {}).films.length === n, x.name + ' has a film');
      else if (x.by !== 'own') assert.ok(E.frames(x.like, D.places(list, 0)).length === n, x.name);
    }
    for (const mood of MOODS) assert.ok(lab.list.filter((x) => x.mood === mood).length >= 5, kind + ' has enough for ' + mood);
    assert.strictEqual(lab.list.find((x) => x.id === mine.id).like.move, 'breathe');
  }
  M.remove(mine.id);
});

test('a strip: colours next to each other that move; one that shows a single colour: how that goes up and down', () => {
  const effects = T.LIST.concat([{ id: 'fx:ocean', name: 'Ocean', by: 'fx' }, { id: '7', name: 'Snowfall' }, { id: '8', name: 'Built-in effect 8' }]), names = effects.map((x) => x.name.toLowerCase());
  assert.strictEqual(new Set(T.LIST.filter((x) => x.by === 'hub').map((x) => x.name.toLowerCase())).size, Object.keys(T.EFFECTS).length, 'no name twice: ' + names);
  const lab = L.of(strip, { effects, along: 'a' }, {}); assert.deepStrictEqual([lab.kind, lab.one, lab.list.length], ['strip', false, effects.length]);
  for (const x of lab.list) {
    if (x.by !== 'simple') assert.ok(E.moveOf(x.like), x.name + ': ' + JSON.stringify(x.like));
    if (x.by === 'hub') assert.ok(MOODS.includes(x.mood) && x.about, x.name);
    if (x.by === 'hub') assert.ok(x.run || E.along(x.like), x.name + ' runs along it');
  }
  for (const mood of MOODS) assert.ok(lab.list.filter((x) => x.mood === mood).length >= 5, 'the strips have enough for ' + mood);
  const plain = L.of({ id: 'b', adapter: 'tapo', kind: 'light', info: {} }, { effects }, {}); assert.strictEqual(plain.one, true);
  for (const x of plain.list) assert.ok(x.like && !x.run || x.one, x.name + ': ' + JSON.stringify(x));
  assert.deepStrictEqual(['Snowfall', 'Built-in effect 8'].map((n) => plain.list.find((x) => x.name === n).like.colors[0]), ['#ffffff', '#ff0000'], 'one that doesn\'t say its colours: by its name');
});

test('the ones we love: the newest first, kept, and gone with the effect', () => {
  L.love('tapo:lagoon', true); assert.deepStrictEqual(L.love('Hub Velvet', true), ['Hub Velvet', 'tapo:lagoon']);
  assert.deepStrictEqual(L.love('Hub Velvet', true), ['Hub Velvet', 'tapo:lagoon'], 'not twice'); assert.deepStrictEqual(L.love('tapo:lagoon', false), ['Hub Velvet']);
  const e = M.save({ for: 'strip', name: 'Loved', move: 'run', colors: ['#ff0000', '#0000ff'], speed: 5 }); L.love(e.id, true); assert.strictEqual(S.load().settings.fxLoved[0], e.id); M.remove(e.id); assert.deepStrictEqual(L.loved(), ['Hub Velvet']);
});

// "I pressed on Candy Swirl, and it looks nothing like what is actually playing" (26 December 2026): two had the same key, so the other one was played.
test('what moves along a strip moves smoothly: every colour melts into the next, about five lights a second or more (a calm one three, each colour over so many lights that no step shows), and never by a pale cream', () => {
  const T = require('../adapters/tapo-effects'), A = require('../adapters/tapo-along'), E = require('../public/effects.js'), pale = (c) => 1 - Math.min(...c) / (Math.max(...c) || 1); let n = 0;
  for (const k of Object.keys(T.EFFECTS)) {
    const r = A.runOf('tapo:' + k), name = T.EFFECTS[k].name; if (r.still || r.shots) continue; n++;
    const per = r.step / r.wide; assert.ok(r.wide >= 2 && per <= (r.wide >= 6 ? 365 : 260) && r.list.length <= 16, name + ': ' + [r.step, r.wide, r.list.length]);
    r.list.forEach((a, i) => { const b = r.list[(i + 1) % r.list.length], m = E.mix(a, b, 0.5); assert.ok(Math.max(...m) < 100 || pale(m) > 0.4 || pale(m) > Math.min(pale(a), pale(b)) - 0.25, name + ' ' + [a, b, m].join(' ')); });
  }
  assert.ok(n > 70);
  // Painted by the hub: from one picture to the next nothing goes further than one light.
  const dev = { info: { strip: true }, config: { along: 'c' } }, p = A.paints(dev, 'tapo:ripples'); assert.ok(p.fade > p.every && p.fade < 2 * p.every && A.runFor(dev, 'tapo:ripples').step / A.runFor(dev, 'tapo:ripples').wide >= p.every);
  const step = E.along({ for: 'strip', move: 'comet', colors: ['#ff0000'], speed: 6 }).step; assert.ok(E.along({ for: 'strip', move: 'comet', colors: ['#ff0000'], speed: 9 }).step < step, 'faster is still faster');
});

test('what a Nanoleaf is sent is what the screen shows, for every single effect', () => {
  global.window = { HubEffects: E }; require('vm').runInThisContext(fs.readFileSync(path.join(__dirname, '../public/glow.js'), 'utf8')); const G = global.window.HubGlow; delete global.window;
  const off = (a, b) => a.reduce((n, c, i) => n + Math.max(...c.map((v, k) => Math.abs(v - b[i][k]))), 0) / a.length;
  for (const list of [rings, row]) {
    const all = D.places(list, 0), kind = D.layout(list, 0), wrong = [];
    for (const d of D.offered(list, 0)) {
      const f = D.framesOf(d, all), x = L.look(d.id, kind), sent = D.writes(d.id, list, 0)[0][1], n = sent.animData.split(' ').map(Number), long = f.map((l) => l.reduce((a, c) => a + c[1], 0)); let i = 1, same = n[0] === all.length, sum = 0; // in fewer steps, but nobody could see it
      f.forEach((l, k) => { same = same && n[i++] === all[k].id; const many = n[i++], s = []; for (let m = 0; m < many; m++, i += 5) s.push([n.slice(i, i + 3), n[i + 4]]); same = same && many <= l.length && s.reduce((a, c) => a + c[1], 0) === long[k]; for (let t = 0; same && t < long[k]; t += 3) same = Math.max(...D.colourAt(l, t).map((v, j) => Math.abs(v - D.colourAt(s, t)[j]))) <= 5; });
      if (x.film) x.films = f.map((l) => l.map((c) => [c[0], c[1] / 10])); const p = G.player(x, { places: all.map(D.placed) }), at = (t) => f.map((l, k) => D.colourAt(l, (t * 10) % long[k]));
      for (let k = 1; k <= 30; k++) { const seen = p.at(k * 0.731).map((c) => c.slice()), t = k * 0.731 + (p.lead || 0); sum += Math.min(...[0, 0.05, 0.1].map((late) => off(at(t + late), seen))); } // (a tenth of a second is as fine as it goes)
      const pic = D.picture(d.id, list, 0).match(/fill="#[0-9a-f]{6}/gi).map((s) => E.rgb(s.slice(6))); let best = 99; for (let k = 0; k < 480; k++) best = Math.min(best, off(f.map((l, m) => D.colourAt(l, k / 480 * long[m])), pic));
      if (!same || sum / 30 > 4 || best > 4) wrong.push(d.name + ': ' + [same, (sum / 30).toFixed(1), best.toFixed(1)].join(' '));
    }
    assert.deepStrictEqual(wrong, [], kind);
  }
  const names = D.LIST.concat(D.SHAPES, D.TRIANGLES).filter((d) => !d.mine).map((d) => d.key); assert.strictEqual(new Set(names).size, names.length, 'a key each');
});

// "The ones that are already in there that are calm, can you calm them down more" (27 December 2026)
test('what is called calm is calm: no panel changes quickly, and a slow speed is kept', () => {
  for (const list of [rings, row]) {
    const all = D.places(list, 0), calm = D.offered(list, 0).filter((d) => D.moodOf(d) === 'Calm'), busy = []; assert.ok(calm.length > 28, 'plenty of them: ' + calm.length);
    for (const d of calm) {
      const f = D.framesOf(d, all), way = f.map((l) => l.reduce((n, [c], i) => n + Math.max(...c.map((v, k) => Math.abs(v - l[(i || l.length) - 1][0][k]))), 0) / 255 / l.reduce((n, x) => n + x[1] / 10, 0)); // how much of its light changes in a second
      const mean = way.reduce((a, b) => a + b, 0) / way.length; if (mean > 0.2) busy.push(d.name + ' ' + mean.toFixed(2));
    }
    assert.deepStrictEqual(busy, []);
  }
  const mine = (speed) => M.clean({ for: 'panels', name: 'Slow', move: 'silk', colors: ['#0000ff', '#ff0000'], speed }, true).speed;
  assert.deepStrictEqual([-4, -9, 0, 1, 10, 99, undefined, ''].map(mine), [-4, -4, 0, 1, 10, 10, 5, 5]);
  // What lies on top goes by that much slower as well.
  const breaths = (speed) => { const l = E.frames({ for: 'panels', move: 'bands', colors: ['#ff0000', '#0000ff'], speed, top: 'breathe' }, D.places(row, 0))[0]; return l.reduce((n, x) => n + x[1], 0) / 10; };
  assert.ok(breaths(-4) > 2.5 * breaths(1), breaths(-4) + ' ' + breaths(1));
});

// "I don't want the previews to be sped up. I want them to be actually as they are on the lights" (30 December 2026)
const glow = () => { global.window = { HubEffects: E }; require('vm').runInThisContext(fs.readFileSync(path.join(__dirname, '../public/glow.js'), 'utf8')); const G = global.window.HubGlow; delete global.window; return G; };
test('a small picture goes as fast as the light does, every one moves, and one that was given a speed goes that much quicker or slower', () => {
  const G = glow(); assert.ok(!G.pace && !/\.pace\(/.test(fs.readFileSync(path.join(__dirname, '../public/lights.js'), 'utf8')), 'nothing is sped up');
  for (const list of [rings, row]) {
    const all = D.places(list, 0), kind = D.layout(list, 0), still = [];
    for (const d of D.offered(list, 0)) { const x = L.look(d.id, kind); if (x.film) x.films = D.framesOf(d, all).map((l) => l.map((c) => [c[0], c[1] / 10])); if (G.player(x, { places: all.map(D.placed) }).still) still.push(d.name); }
    assert.deepStrictEqual(still, kind === 'row' ? ['Still Rainbow'] : []);
  }
  const p = G.player({ like: { for: 'strip', move: 'run', colors: ['#ff0000', '#00ff00', '#0000ff'], speed: 3 } }, {}), q = G.quick(p, 3), a = p.at(6).map((c) => c.slice()); assert.deepStrictEqual(q.at(2).map((c) => c.slice()), a);
});

// "There's a lot of effects in there, but they're pretty much all the same in just different colours" (30 December 2026)
test('the short list of a Tapo strip: one of each movement, everything else still there to be played, and its colours offered with the one that stands for it', () => {
  const short = require('../adapters/tapo-short'), fx = require('../core/fx'), all = T.LIST.concat(fx.LIST.filter((x) => x.id !== 'fx:tree')), ids = all.map((x) => x.id), said = Object.keys(short.FOLD).concat(Object.keys(short.SHELF));
  assert.deepStrictEqual(said.slice().sort(), ids.slice().sort(), 'every effect is in it once, or folded under one'); assert.strictEqual(new Set(said).size, said.length); assert.strictEqual(Object.keys(short.SHELF).length, 30);
  const state = { along: 'a', effects: short.mark(all, 'a') }, lab = L.of(strip, state, {}), seen = lab.list.filter((x) => !x.fold); assert.strictEqual(lab.list.length, all.length); assert.strictEqual(seen.length, 30);
  assert.strictEqual(new Set(seen.map((x) => x.like.move)).size >= 28, true, 'they move differently'); for (const x of seen) assert.ok(x.shelf && (x.tint || x.from), x.name);
  assert.ok(seen.find((x) => x.id === 'tapo:swell').own.some((c) => c[0] === 'Blue Lagoon'));
  assert.ok(!short.mark(all, 'none').find((x) => x.id === 'strip:rainbow').fold, 'one that shows one colour at a time keeps what only it can do itself');
});

test('an effect in other colours and at another speed: an effect of its own, the one it was made from stays as it was', () => {
  const C = require('../core/choices'), tempo = require('../core/tempo'), season = require('../core/season'), A = require('../adapters/tapo-along'), dev = { id: 's', adapter: 'tapo', kind: 'light', info: { strip: true }, config: { along: 'a' } }, was = JSON.stringify(A.runOf('tapo:comets'));
  assert.strictEqual(C.value(dev, 'tapo:comets', { speed: 50 }), 'tapo:comets', 'nothing chosen: itself');
  const id = C.value(dev, 'tapo:comets', { colors: ['#ff0000', '#00ff00'], scheme: 'Christmas', speed: 80 }), e = M.get(id);
  assert.deepStrictEqual([e.name, e.move, e.colors, tempo.at(dev, id), M.all().some((x) => x.id === id)], ['Comets · Christmas', 'comet', ['#ff0000', '#00ff00'], 80, false]);
  assert.strictEqual(JSON.stringify(A.runOf('tapo:comets')), was); assert.strictEqual(tempo.at(dev, 'tapo:comets'), 50); assert.ok(A.runs(dev, id));
  assert.strictEqual(C.value(dev, id, { colors: ['#ff0000', '#00ff00'], scheme: 'Christmas', speed: 80 }), id, 'the same again is the same one');
  tempo.put(dev, id, 50); assert.strictEqual(tempo.at(dev, id), 50, 'back to the middle on this light'); C.value(dev, id, { colors: ['#ff0000', '#00ff00'], scheme: 'Christmas', speed: 80 }); assert.strictEqual(tempo.at(dev, id), 80);
  const quick = C.value(dev, 'fx:heart', { speed: 90 }); assert.notStrictEqual(quick, 'fx:heart'); assert.strictEqual(M.get(quick).name, 'Heartbeat');
  // A Christmas look at another speed is still one, in other colours it isn't.
  assert.ok(season.isXmas(C.value(dev, 'tapo:toytrain', { speed: 90 })) === season.isXmas('tapo:toytrain') && season.isXmas(C.value(dev, 'fx:santa', { speed: 90 })) && !season.isXmas(C.value(dev, 'fx:santa', { colors: ['#0000ff'], speed: 50 })));
  // Panels: made with a recipe, or painted.
  const n = nano(rings), all = D.places(rings, 0); n.config = {};
  for (const d of D.offered(rings, 0)) { const v = C.value(n, d.id, { colors: ['#00ff00', '#00c800'], scheme: 'Green', speed: 50 }), f = D.framesOf(D.byId(v), all); assert.strictEqual(f.length, all.length); if (!d.mine) assert.ok(f.every((l, i) => l.length === D.framesOf(d, all)[i].length && l.every(([c]) => c[0] <= 2 && c[2] <= 2)), d.name + ' is green all over'); }
  assert.ok(require('../core/store').load().settings.fxPicks.length <= 80, 'the oldest go when nothing uses them'); assert.strictEqual(L.of(n, { effects: M.LIST({ panels: () => true }, n) }, {}).list.filter((x) => x.pick && !x.like).length, 0);
  // What is dark stays dark.
  assert.deepStrictEqual(E.tint({ for: 'strip', move: 'blocks', colors: ['#ffffff', '#050508'], speed: 4 }, ['#ff0000', '#00ff00']).colors, ['#ff0000', '#050508', '#00ff00']);
});

test('colour schemes: seventy or more, no two the same, each only its colours', () => {
  global.window = {}; require('vm').runInThisContext(fs.readFileSync(path.join(__dirname, '../public/schemes.js'), 'utf8')); const H = global.window.HubSchemes; delete global.window;
  assert.ok(H.LIST.length >= 70); assert.strictEqual(new Set(H.LIST.map((s) => s[0].toLowerCase())).size, H.LIST.length); assert.strictEqual(new Set(H.LIST.map((s) => s[1].join())).size, H.LIST.length);
  for (const s of H.LIST) { assert.ok(s[1].length > 1 && s[1].length <= E.MAX && s[1].every((c) => /^#[0-9a-f]{6}$/.test(c)), s[0]); assert.strictEqual(s.length, 3, s[0] + ': only its colours, no sign'); }
});
