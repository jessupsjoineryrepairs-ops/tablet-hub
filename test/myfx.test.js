'use strict';
// Effects people build themselves: how they look (public/effects.js), and where they are kept (core/myfx.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-myfx-')); // before anything that reads the settings
const E = require('../public/effects.js'), D = require('../core/designs'), M = require('../core/myfx'), panels = require('../simulator/panels');
// Nine triangles in a zigzag, as the first Nanoleafs say it: no shape, and no order.
const ROW = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: [5, 3, 9, 1, 7, 2, 8, 4, 6][i], x, y }));
const RGB = ['#ff0000', '#00ff00', '#0000ff'], EIGHT = RGB.concat(['#ffff00', '#ff00ff', '#00ffff', '#ff8800', '#8800ff']);

test('panels: every movement gives each panel a round that is just as long, in real colours', () => {
  for (const [places, size] of [[D.places(panels, 0), 34], [D.places(ROW, 0), 9]]) for (const m of E.movesFor('panels', size === 9 ? 'row' : 'rings')) for (const colors of [['#ff0000'], RGB, EIGHT]) for (const speed of [1, 5, 10]) for (const back of [false, true]) {
    assert.strictEqual(places.length, size);
    const f = E.frames({ for: 'panels', move: m.id, colors, speed, back, panels: { 1: '#ff0000' } }, places), what = [m.id, colors.length, speed, back].join(' ');
    assert.strictEqual(new Set(f.map((x) => x.reduce((a, y) => a + y[1], 0))).size, 1, what);
    assert.ok(f.every((x) => x.length && x.every(([c, t]) => t >= 1 && c.every((v) => v >= 0 && v <= 255))), what);
  }
});

test('panels: moving means that they differ, and the other way round is another film', () => {
  for (const [places, layout] of [[D.places(panels, 0), 'rings'], [D.places(ROW, 0), 'row']]) for (const m of E.movesFor('panels', layout).filter((x) => !x.still && !['breathe', 'fade', 'heart', 'paint'].includes(x.id))) {
    const P = E.plan({ for: 'panels', move: m.id, colors: RGB, speed: 5 }, places), secs = P.dt * (P.len ? P.len(places[0]) : P.n || places[0].n * P.each), at = (t) => places.map((p) => E.hex(E.colour(P, p, t))).join();
    assert.ok([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].some((i) => new Set(at(secs * i / 10).split(',')).size > 1), m.id + ': not one colour all over');
    assert.ok(new Set([0, 1, 2, 3, 4, 5, 6].map((i) => at(secs * i / 7))).size > 2, m.id + ': stands still');
    if (m.way) assert.notDeepStrictEqual(E.frames({ move: m.id, colors: RGB, speed: 5 }, places), E.frames({ move: m.id, colors: RGB, speed: 5, back: true }, places), m.id);
  }
  const places = D.places(panels, 0), P = E.plan({ for: 'panels', move: 'paint', colors: RGB, panels: { [places[4].id]: '#00ff00' } });
  assert.deepStrictEqual(places.filter((p) => E.hex(E.colour(P, p, 3)) === '#00ff00').map((p) => p.id), [places[4].id]);
});

test('strips: full colours with their own brightness, never faster than a strip takes them', () => {
  for (const m of E.MOVES.strip) for (const colors of [['#ff0000'], RGB, EIGHT]) for (const speed of [1, 5, 10]) {
    const s = E.single({ for: 'strip', move: m.id, colors, speed }), seen = new Set(), what = [m.id, colors.length, speed].join(' ');
    assert.ok(s.every >= 600 && s.every <= 6000, what);
    for (let i = 0; i < 400; i++) { const x = s.at(i * s.every / 1000, i); assert.match(x.color, /^#[0-9a-f]{6}$/); assert.ok(x.level >= 1 && x.level <= 100, what); assert.ok(Math.max(...E.rgb(x.color)) === 255, what + ': as full as it goes'); seen.add(x.color + x.level); }
    assert.ok(seen.size > 1, what + ': stands still');
    if (colors.length === 3 && !['sparkle', 'storm', 'comet', 'dawn'].includes(m.id)) for (const c of colors) assert.ok(Array.from(seen).some((x) => x.startsWith(c)), what + ' shows ' + c);
  }
  const dim = E.single({ for: 'strip', move: 'jump', colors: RGB, bright: [100, 40, 100], speed: 5 });
  assert.deepStrictEqual([0, 1, 2].map((i) => dim.at(i, i).level), [100, 40, 100]);
  // Red into green: no pale cream on the way.
  const melt = E.single({ for: 'strip', move: 'fade', colors: ['#ff0000', '#00ff00'], speed: 1 });
  for (let t = 0; t < 24; t += 0.1) assert.ok(['#ff0000', '#00ff00'].includes(melt.at(t).color));
});

test('kept per kind of light, and nothing strange gets in', () => {
  const a = M.save({ for: 'strip', name: ' Movie night ', move: 'storm', colors: ['#112233', '#FFFFFF'], bright: [400, -3], speed: 99 });
  assert.match(a.id, /^my:[0-9a-f]{8}$/);
  assert.deepStrictEqual([a.name, a.speed, a.bright, a.panels], ['Movie night', 10, [100, 5], undefined]);
  const b = M.save({ for: 'panels', name: 'Movie night', move: 'paint', colors: ['#ff0000'], panels: { 12: '#00ff00', x: 'nonsense' } }); // the same name is fine for the other kind
  assert.deepStrictEqual([M.LIST({}, {}).map((e) => e.id), M.LIST({ panels: () => true }, {}).map((e) => e.id)], [[a.id], [b.id]]);
  assert.deepStrictEqual(b.panels, { 12: '#00ff00' });
  assert.throws(() => M.save({ for: 'strip', name: 'movie NIGHT', move: 'fade', colors: ['#ff0000'] }));
  assert.throws(() => M.save({ for: 'strip', name: 'X', move: 'spin', colors: ['#ff0000'] }), /moves/, 'spin is for panels');
  assert.throws(() => M.save({ for: 'panels', name: 'X', move: 'comet', colors: ['#ff0000'] }), /moves/, 'a comet is for strips');
  assert.throws(() => M.save({ for: 'strip', name: 'X', move: 'fade', colors: [] }));
  assert.throws(() => M.remove('my:00000000'));
  // On the panels as the Nanoleaf reads it; a strip's effect isn't a design at all.
  const w = D.writes(M.save({ for: 'panels', name: 'Chase', move: 'chase', colors: RGB, speed: 6 }).id, panels, 0);
  assert.ok(w.length && w.every(([way]) => !/^saved/.test(way)));
  assert.strictEqual(D.byId(a.id), null);
  M.remove(b.id); assert.strictEqual(M.get(b.id), null);
});

test('how wide, how much glows in the dark, and what a painted one does then: only where the movement has it', () => {
  const save = (o) => M.clean(Object.assign({ name: 'X', colors: RGB, speed: 5 }, o), true);
  const w = save({ for: 'panels', move: 'aurora', size: 5, glow: 200, then: 'turn', bright: [100, 40, 100] }); assert.deepStrictEqual([w.size, w.glow, w.then, w.bright], [5, 60, undefined, [100, 40, 100]]);
  const plain = save({ for: 'panels', move: 'swap', size: 5, glow: 30, bright: [100, 100, 100] }); assert.deepStrictEqual([plain.size, plain.glow, plain.bright], [undefined, undefined, undefined]);
  assert.strictEqual(save({ for: 'panels', move: 'aurora', size: 3 }).size, undefined, 'the middle is how it is anyway');
  assert.deepStrictEqual([['panels', 'turn'], ['strip', 'turn'], ['strip', 'run']].map(([kind, then]) => save({ for: kind, move: 'paint', then, panels: { 1: '#ff0000' } }).then), ['turn', undefined, 'run']);
  for (const [places, layout] of [[D.places(panels, 0), 'rings'], [D.places(ROW, 0), 'row']]) for (const m of E.movesFor('panels', layout)) {
    const make = (o) => JSON.stringify(E.frames(Object.assign({ for: 'panels', move: m.id, colors: RGB, speed: 5 }, o), places));
    if (m.dial) assert.strictEqual(new Set([1, 2, 3, 4, 5].slice((m.from || 1) - 1).map((size) => make({ size }))).size, 6 - (m.from || 1), layout + ', ' + m.id + ': every notch of the slider is another picture');
    if (m.dark) { // nothing goes darker than the glow
      const low = Math.min(...JSON.parse(make({ glow: 40 })).map((p) => Math.min(...p.map(([c]) => Math.max(...c))))); assert.ok(low > 80, m.id + ' glows in the dark: ' + low);
    }
  }
  for (const m of E.MOVES.strip.filter((x) => x.along)) {
    const run = (o) => JSON.stringify(E.along(Object.assign({ for: 'strip', move: m.id, colors: RGB, speed: 5, panels: { 0: RGB[0], 7: RGB[1] } }, o)));
    if (m.dial) assert.strictEqual(new Set([1, 2, 3, 4, 5].slice((m.from || 1) - 1).map((size) => run({ size }))).size, 6 - (m.from || 1), m.id + ': every notch of the slider is another picture');
    if (m.dark) assert.ok(JSON.parse(run({ glow: 40 })).list.every((c) => Math.max(...c) > 80), m.id + ' glows in the dark');
  }
});

const MOODS = ['Calm', 'Nature', 'Lively', 'Party', 'Christmas', 'New Year'];
test('a zigzag is followed from end to end, and gets designs of its own', () => {
  const pl = D.places(ROW, 0);
  assert.deepStrictEqual(pl.slice().sort((a, b) => a.at[0] - b.at[0]).map((p) => p.id), [5, 3, 9, 1, 7, 2, 8, 4, 6]);
  assert.ok(pl.every((p) => p.at.length === 1 && p.n === 9 && !p.rings && p.type === 0));
  assert.deepStrictEqual([D.layout(ROW, 0), D.layout(panels, 0)], ['row', 'rings']);
  const mine = D.offered(ROW, 0), all = D.TRIANGLES.concat(D.LIST, D.SHAPES).map((d) => d.name.toLowerCase());
  assert.strictEqual(new Set(all).size, all.length, 'no name twice');
  assert.ok(mine.length > 30 && !mine.some((d) => /wreath|planet/i.test(d.name)) && D.offered(panels, 0).length === D.LIST.length + D.SHAPES.length);
  for (const [l, pn, way] of [[D.TRIANGLES, ROW, 'row'], [D.SHAPES, panels, 'rings']]) for (const d of l) { assert.ok(D.byId(d.id) === d && E.movesFor('panels', way).some((m) => m.id === d.mine.move) && MOODS.includes(D.moodOf(d)), d.name); assert.ok(D.writes(d.id, pn, 0)[0][1].animData.split(' ').every((n) => /^\d+$/.test(n)), d.name); assert.match(D.picture(d.id, pn, 0), /^<svg.*<\/svg>$/); }
  const p = require('../core/nanostream').packet1([[7, [1, 2, 3]], [9, [4, 5, 6]]], 8);
  assert.deepStrictEqual(Array.from(p), [2, 7, 1, 1, 2, 3, 0, 8, 9, 1, 4, 5, 6, 0, 8]);
});

test('along a strip: different colours next to each other, moving the way that was asked', () => {
  const A = require('../adapters/tapo-along');
  for (const m of E.MOVES.strip) {
    const run = E.along({ for: 'strip', move: m.id, colors: RGB, speed: 5, panels: { 0: RGB[0], 7: RGB[1], 12: RGB[2] } });
    assert.strictEqual(!!run, !!m.along, m.id); if (!run) continue;
    const at = (t, r) => E.strand(r || run, 30, t).map(E.hex).join(); assert.ok(new Set(at(0).split(',')).size > 2, m.id);
    assert.strictEqual(at(0) === at(run.step * 1.02 / 1000), !!m.still, m.id);
    for (const way of ['a', 'b']) { const p = A.payload(way, run, 64); assert.ok(p.brightness === 64 && p.enable === 1 && p.sequence.length <= 24 && p.display_colors.length && p.sequence.every((c) => c[0] < 360 && c[1] <= 100 && c[2] <= 100), m.id); }
  }
  const run = E.along({ move: 'comet', colors: ['#ff0000'], speed: 5 }), head = (r, k) => E.strand(r, 30, r.step * k / 1000).findIndex((c) => c[0] === 255), back = Object.assign({}, run, { back: true });
  assert.ok(head(run, 2) > head(run, 1) && head(back, 2) !== head(run, 2));
});

test('every design writes something for the panels it is offered on', () => {
  for (const pn of [panels, ROW]) for (const d of D.offered(pn, 0)) { const w = D.writes(d.id, pn, 0); assert.ok(w.length && w.every((x) => x[1]), d.name); }
});

test('all the effects made for the strips run along one that can show it', () => {
  const T = require('../adapters/tapo-effects'), A = require('../adapters/tapo-along'), dev = (way) => ({ info: { strip: true }, config: { along: way } });
  for (const k of Object.keys(T.EFFECTS)) {
    const id = 'tapo:' + k, run = A.runOf(id), at = (t) => E.strand(run, 30, t).map(E.hex).join();
    assert.ok(A.runs(dev('a'), id) && A.runs(dev('b'), id) && !A.runs(dev('c'), id) && A.paints(dev('c'), id) && !A.runs(dev(null), id) && !A.paints(dev('none'), id), k);
    assert.ok(new Set(at(0).split(',')).size > 1, k + ': different colours next to each other');
    assert.notStrictEqual(at(0), at(run.step * 1.02 / 1000), k + ': it moves');
    for (const way of ['a', 'b']) { const p = A.payload(way, run, 50); assert.ok(p.sequence.length <= 16 && p.display_colors.length && p.transition >= 150 && p.sequence.every((c) => c.every((n) => Number.isInteger(n))), k); }
  }
});

test('the bedroom triangles come out as they hang, whichever way the Nanoleaf thinks it was put up', () => {
  const P = require('../core/panels'), rot = (list, deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), n = Math.sin(r); return list.map((p) => ({ ...p, x: Math.round(p.x * c - p.y * n), y: Math.round(p.x * n + p.y * c) })); };
  const right = ROW.map((p) => p.panelId);
  for (const [turned, says] of [[0, 0], [60, 60], [60, 0], [240, 240], [120, 0], [180, 90], [300, 300], [33, 0]]) {
    const all = D.places(rot(ROW, turned), says);
    assert.deepStrictEqual(all.slice().sort((a, b) => a.at[0] - b.at[0]).map((p) => p.id), right, turned + '/' + says + ': the way along the zigzag');
    const by = (id) => all.find((p) => p.id === id); assert.ok(by(right[0]).x < -0.9 && by(right[8]).x > 0.9 && by(right[2]).py > by(right[6]).py + 100, turned + '/' + says);
  }
  // Another shape follows what was set in the Nanoleaf app, which counts anticlockwise: turned back by it.
  const few = ROW.slice(0, 5), back = P.upright(rot(few, 60), 60), at = P.upright(few, 0);
  back.forEach((p, i) => assert.ok(Math.hypot(p.x - at[i].x, p.y - at[i].y) < 2, i + ': ' + JSON.stringify(p)));
});

test('painted live: every step of a quick effect is met, and a change does not start it over', async () => {
  const dgram = require('dgram'), S = require('../core/nanostream'), sock = dgram.createSocket('udp4'), got = [];
  await new Promise((r) => sock.bind(S.PORT, '127.0.0.88', r)); sock.on('message', (b) => got.push([Date.now(), b.readUInt16BE(0), b[4], b.readUInt16BE(8)]));
  const film = (v) => [{ id: 1, frames: [[[v, 0, 0], 2], [[0, 0, 0], 3], [[0, 0, 0], 3]] }], dev = { id: 'x', ip: '127.0.0.88' };
  try {
    S.start(dev, 'my:try', film(250)); await new Promise((r) => setTimeout(r, 1700));
    assert.ok(got.length >= 12 && got.slice(1).every((g) => g[1] === 1 && g[3] === 1), 'ten a second, each fade just until the next one');
    assert.ok(got.filter((g) => g[2] === 250).length >= 1, 'at its brightest'); const off = got.slice(1).map((g) => (g[0] - S._t0(dev)) % 100).map((ms) => Math.min(ms, 100 - ms)).sort((a, b) => a - b); assert.ok(off[off.length >> 1] < 25, 'at the whole tenths of its film: ' + off);
    const t0 = S._t0(dev); S.start(dev, 'my:try', film(200)); assert.strictEqual(S._t0(dev), t0); S.start(dev, 'my:other', film(200)); assert.strictEqual(S._t0(dev), t0, 'saved under a name: it just goes on'); S.start(dev, 'my:more', film(100)); assert.ok(S._t0(dev) > t0);
    // Twice as slow: from the same step of it, so nothing jumps.
    const at = (long) => ((Date.now() - S._t0(dev)) % long) / long, slow = film(100).map((p) => ({ id: p.id, frames: p.frames.map(([c, n]) => [c, n * 2]) })); await new Promise((r) => setTimeout(r, 330));
    const was = at(800); S.start(dev, 'my:more', slow); assert.ok(Math.abs(at(1600) - was) < 0.05, was + ' and then ' + at(1600));
  } finally { S.stop(dev); sock.close(); }
});
