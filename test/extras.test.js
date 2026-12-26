'use strict';
// What the effect maker can add to a movement (public/effects.js): something on top of it, hard edges, a mirror, the rings in turns, and several painted
// pictures one after the other.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-extras-')); // before anything that reads the settings
const E = require('../public/effects.js'), D = require('../core/designs'), M = require('../core/myfx'), A = require('../adapters/tapo-along'), panels = require('../simulator/panels');
const ROW = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: [5, 3, 9, 1, 7, 2, 8, 4, 6][i], x, y }));
const RGB = ['#ff0000', '#00ff00', '#0000ff'], WALLS = [[D.places(panels, 0), 'rings'], [D.places(ROW, 0), 'row']];
const long = (l) => l.reduce((n, x) => n + x[1], 0), white = (c) => Math.min(...c) > 200;

test('something on top: on every movement that can have it, and all panels still begin again together', () => {
  for (const [places, layout] of WALLS) for (const m of E.movesFor('panels', layout)) for (const speed of [1, 5, 10]) {
    const base = { for: 'panels', move: m.id, colors: RGB, speed, panels: Object.fromEntries(places.map((p, i) => [p.id, RGB[i % 3]])) }, tops = E.topsFor(base), without = long(E.frames(base, places)[0]);
    assert.ok(tops.length >= 5, m.id);
    for (const t of tops) for (const topMuch of speed === 5 ? [1, 5] : [3]) {
      const f = E.frames(Object.assign({ top: t.id, topMuch }, base), places), what = [layout, m.id, t.id, speed, topMuch].join(' ');
      assert.strictEqual(new Set(f.map(long)).size, 1, what);
      assert.ok(f.every((l) => l.every(([c, d]) => Number.isInteger(d) && d >= 1 && c.every((v) => v >= 0 && v <= 255))), what);
      if (t.plain) continue;
      assert.strictEqual(long(f[0]) % without, 0, what + ': the movement goes on just as fast');
      assert.ok(f.some((l) => l.some(([c]) => white(c))), what + ': it can be seen');
      if (t.id !== 'storm') assert.ok(f.some((l) => l.some(([c]) => !white(c) && Math.max(...c) > 90)) || m.dark, what + ': and so can the movement');
    }
  }
});

test('more of it is more of it', () => {
  for (const [places] of WALLS) for (const top of ['sparkle', 'star', 'wave', 'snow', 'storm']) {
    const share = (topMuch) => { const f = E.frames({ for: 'panels', move: 'fade', colors: ['#0000ff', '#ff0000'], speed: 5, top, topMuch }, places); let on = 0, all = 0; for (const l of f) for (const [c, d] of l) { all += d; if (white(c)) on += d; } return on / all; };
    assert.ok(share(5) > share(1) * 1.5, top + ': ' + share(1) + ' < ' + share(5));
  }
  const lowest = (topMuch) => Math.min(...E.frames({ for: 'panels', move: 'paint', panels: Object.fromEntries(WALLS[0][0].map((p) => [p.id, '#ff0000'])), colors: ['#ff0000'], speed: 5, top: 'breathe', topMuch }, WALLS[0][0])[0].map(([c]) => c[0]));
  assert.ok(lowest(1) > 180 && lowest(5) < 60);
});

test('what the panels are sent is what the picture shows', () => {
  for (const [places, layout] of WALLS) for (const move of layout === 'rings' ? ['orbit', 'rise', 'sea', 'wash', 'fill'] : ['bounce', 'rise', 'sea', 'zip', 'worm']) for (const more of [{}, { top: 'sparkle' }, { top: 'star' }, { top: 'snow' }, { top: 'breathe' }, { mirror: true, turns: true }]) for (const speed of [3, 6]) {
    const e = Object.assign({ for: 'panels', move, colors: RGB, speed }, more), P = E.plan(e, places), f = E.frames(e, places), lead = P.hard ? 0 : Math.round(P.dt * (P.k || 1) * 10), what = JSON.stringify(e);
    if (P.hard) continue;
    places.forEach((p, i) => { const all = long(f[i]); for (let n = 0; n < 40; n++) { const t = Math.floor(n * all / 40), a = D.colourAt(f[i], (t + lead) % all), b = E.colour(P, p, t / 10); assert.ok(a.every((v, k) => Math.abs(v - b[k]) <= 26), what + ' panel ' + p.id + ' at ' + t + ': ' + a + ' / ' + b); } });
  }
});

test('hard edges: only the colours that were chosen, and it still moves', () => {
  for (const [places, layout] of WALLS) for (const m of E.movesFor('panels', layout).filter((x) => x.melts && !['kaleido', 'wash', 'pass', 'glitter'].includes(x.id))) for (const speed of [2, 5, 9]) { // (those four have darker ones too)
    const f = E.frames({ for: 'panels', move: m.id, colors: RGB, speed, crisp: true }, places), seen = new Set([].concat(...f.map((l) => l.map((x) => E.hex(x[0])))));
    assert.ok([...seen].every((c) => RGB.includes(c)) && seen.size > 1, layout + ' ' + m.id + ': ' + [...seen].slice(0, 5));
    assert.strictEqual(new Set(f.map(long)).size, 1, m.id);
    assert.ok(m.still || f.some((l) => new Set(l.map((x) => String(x[0]))).size > 1), m.id + ' moves');
  }
});

test('in a mirror both halves of a zigzag are the same, and rings can take turns', () => {
  const [rings, row] = WALLS.map((w) => w[0]), line = row.slice().sort((a, b) => a.at[0] - b.at[0]);
  for (const move of ['rise', 'chase', 'slide', 'sparkle']) {
    const e = { for: 'panels', move, colors: RGB, speed: 5, mirror: true }, f = E.frames(e, row), of = (p) => JSON.stringify(f[row.indexOf(p)]);
    line.forEach((p, i) => assert.strictEqual(of(p), of(line[line.length - 1 - i]), move + ' ' + i));
    assert.notStrictEqual(JSON.stringify(f), JSON.stringify(E.frames(Object.assign({}, e, { mirror: false }), row)), move);
    assert.deepStrictEqual(E.frames(Object.assign({}, e, { mirror: true }), rings), E.frames(Object.assign({}, e, { mirror: false }), rings), 'rings have no halves');
  }
  const f = E.frames({ for: 'panels', move: 'fade', colors: RGB, speed: 5, turns: true }, rings), first = rings.map((p, i) => [p.ring, String(f[i][0][0])]).filter((x) => x[0] !== undefined);
  assert.ok(new Set(first.map((x) => x[1])).size > 1, 'not all rings have the same colour at a time');
  for (const k of new Set(first.map((x) => x[0]))) assert.strictEqual(new Set(first.filter((x) => x[0] === k).map((x) => x[1])).size, 1, 'one ring has one');
});

test('painted pictures, one after the other', () => {
  for (const [places] of WALLS) {
    const [a, b] = places, one = { [a.id]: '#ff0000' }, two = { [b.id]: '#00ff00' }, e = { for: 'panels', move: 'paint', colors: RGB, speed: 5, panels: one, shots: [two, {}] };
    const P = E.plan(e, places), round = E.steps(P, a) * P.dt, at = (p, t) => E.hex(E.colour(P, p, t)), dark = '#06060c';
    assert.deepStrictEqual([0.05, 0.4, 0.75].map((x) => [at(a, round * x), at(b, round * x)]), [['#ff0000', dark], [dark, '#00ff00'], [dark, dark]]);
    assert.ok(E.steps(E.plan(Object.assign({}, e, { crisp: true }), places), a) && E.plan(Object.assign({}, e, { crisp: true }), places).hard, 'or it hops from one to the next');
    assert.ok(E.frames(Object.assign({ top: 'snow' }, e), places).some((l) => l.some(([c]) => white(c))), 'with something on top');
  }
  // Along a strip the hub paints them, whatever the strip can do by itself.
  const id = M.save({ for: 'strip', name: 'Flags', move: 'paint', then: 'run', colors: RGB, speed: 5, panels: { 0: RGB[0] }, shots: [{ 15: RGB[1] }] }).id, dev = (way) => ({ info: { strip: true }, config: { along: way } });
  assert.strictEqual(M.get(id).then, undefined, 'pictures one after the other don\'t run along as well');
  for (const way of ['a', 'b', 'c']) {
    assert.ok(!A.runs(dev(way), id)); const show = A.paints(dev(way), id), step = A.runOf(id).step / 1000, at = (t) => show(t).map(E.hex);
    assert.ok(step >= 0.6 && show.every <= 200); assert.strictEqual(show(0).length, 16);
    assert.deepStrictEqual([at(0.01)[0], at(0.01)[15], at(step + 0.01)[0], at(step + 0.01)[15], at(step * 2 + 0.01)[0]], ['#ff0000', '#000000', '#000000', '#00ff00', '#ff0000']);
  }
  assert.ok(!A.paints(dev('none'), id));
  M.remove(id);
});

test('along a strip: it flies nose first, and what lies on top runs along with it', () => {
  for (const back of [false, true]) for (const move of ['comet', 'trail', 'meteors']) {
    const run = E.along({ for: 'strip', move, colors: ['#ff0000'], speed: 5, back }), L = 60, w = run.wide, at = (k) => E.strand(run, L, (k + 0.01) * run.step / 1000).map((c) => c[0]), now = at(12), on = back ? -1 : 1;
    const nose = now.findIndex((v, i) => v > 240 && i > 2 * w && i < L - 2 * w && now[i + on * w] < 20); assert.ok(nose > 0, move + ' ' + back + ': ' + now); assert.ok(now[nose - on * w] > 20, move + ': its tail comes after it');
    assert.ok(at(13)[nose + on * w] > 240, move + ': that is the way it goes'); assert.ok(w > 1 && run.step / w < 220, move + ': it melts from light to light, and soon enough');
    // The strip is told the same: it shows its list light by light and moves it along.
    const p = A.payload('b', run, 100), list = p.sequence.map((c) => c[2]), k = list.indexOf(100); assert.ok(list[(k + (back ? 1 : list.length - 1)) % list.length] > 5, move + ' ' + back + ' for the strip: ' + list);
  }
  const map = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [i, '#' + (i * 16 + 8).toString(16).padStart(2, '0') + '0000']));
  for (const back of [false, true]) assert.deepStrictEqual(E.strand(E.along({ for: 'strip', move: 'paint', then: 'run', panels: map, colors: RGB, speed: 5, back }), 16, 0).map(E.hex), Object.values(map), 'a painted one begins as it was painted');
  for (const m of E.MOVES.strip.filter((x) => x.along && x.id !== 'paint')) for (const t of E.topsFor({ for: 'strip', move: m.id })) for (const colors of [['#ff0000'], RGB]) for (const speed of [1, 5, 10]) {
    const e = { for: 'strip', move: m.id, colors, speed }, a = E.along(e), b = E.along(Object.assign({ top: t.id }, e)), what = [m.id, t.id, colors.length, speed].join(' ');
    assert.ok(b.list.length <= 24 && b.step >= 100 && b.wide >= 1 && b.list.some((c) => Math.min(...c) > 60), what);
    if (b.step > 100) assert.ok(Math.abs((b.wide / b.step) / (a.wide / a.step) - 1) < 0.02, what + ': just as fast along the strip');
  }
});

test('one colour at a time: now and then a flash of it, never two after each other', () => {
  for (const m of E.MOVES.strip.filter((x) => !x.along)) for (const top of E.topsFor({ for: 'strip', move: m.id }).map((t) => t.id)) {
    const s = E.single({ for: 'strip', move: m.id, colors: RGB, speed: 5, top, topMuch: 5, topColor: '#ffff01' }); let on = 0, was = false;
    for (let i = 0; i < 600; i++) { const x = s.at(i * s.every / 1000, i), now = x.color === '#ffff01'; assert.ok(x.level >= 1 && x.level <= 100); assert.ok(!(now && was), m.id + ' ' + top); was = now; if (now) on++; }
    assert.ok(top === 'breathe' ? !on : on > 20 && on < 300, m.id + ' ' + top + ': ' + on);
  }
});

test('kept: only what a movement can have, and nothing strange', () => {
  const save = (o) => M.clean(Object.assign({ name: 'X', colors: RGB, speed: 5 }, o), true);
  let e = save({ for: 'panels', move: 'rise', top: 'star', topMuch: 9, topColor: '#ABCDEF', crisp: 1, mirror: 'yes', turns: true }); assert.deepStrictEqual([e.top, e.topMuch, e.topColor, e.crisp, e.mirror, e.turns], ['star', 5, '#abcdef', true, true, true]);
  e = save({ for: 'panels', move: 'orbit', top: 'nonsense', crisp: true, topColor: 'red' }); assert.deepStrictEqual([e.top, e.topMuch, e.topColor, e.crisp, e.mirror, e.turns], [undefined, undefined, undefined, undefined, undefined, undefined]);
  e = save({ for: 'panels', move: 'rise', top: 'beat', topColor: '#ff0000' }); assert.deepStrictEqual([e.top, e.topMuch, e.topColor], ['beat', 3, undefined], 'that only makes it brighter and darker');
  assert.deepStrictEqual([save({ for: 'panels', move: 'fill', top: 'beat' }).top, save({ for: 'strip', move: 'run', top: 'storm' }).top, save({ for: 'strip', move: 'run', top: 'star', turns: true }).turns, save({ for: 'strip', move: 'fade', top: 'storm' }).top], [undefined, undefined, undefined, 'storm']);
  e = save({ for: 'panels', move: 'paint', then: 'turn', crisp: true, panels: {}, shots: [{ 5: '#FF0000', x: '#00ff00', 6: 'red' }].concat(Array(20).fill({ 7: '#0000ff' })) });
  assert.deepStrictEqual([e.shots.length, e.shots[0], e.then, e.crisp], [E.SHOTS - 1, { 5: '#ff0000' }, undefined, true]); assert.deepStrictEqual(M.colours(e), ['#ff0000', '#0000ff']);
  assert.throws(() => save({ for: 'panels', move: 'paint', panels: {}, shots: [{}] }), /colour them first/); assert.strictEqual(save({ for: 'panels', move: 'rise', shots: [{ 5: '#ff0000' }] }).shots, undefined);
  const dev = { _panels: { list: ROW }, _layout: 'row' }; assert.ok(M.fits(e, { panels: () => true }, dev) && !M.fits(e, { panels: () => true }, { _panels: { list: [{ panelId: 99 }, { panelId: 98 }] }, _layout: 'row' }), 'for the Nanoleaf that has those panels');
});
