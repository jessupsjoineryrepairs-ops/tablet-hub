'use strict';
// What a light is playing, told to the screen so its tile can play it too (core/film.js), and a strip painted part by part.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'film-'));
const F = require('../core/film'), M = require('../core/myfx'), D = require('../core/designs'), E = require('../public/effects.js'), A = require('../adapters/tapo-along'), T = require('../adapters/tapo-effects'), O = require('../adapters/tapo-official'), fx = require('../core/fx');
const list = require('../simulator/panels');
const nano = (anim) => ({ id: 'n', adapter: 'nanoleaf', info: {}, config: {}, _panels: { list, turn: 0 }, _anim: anim }), strip = (way) => ({ id: 's', adapter: 'tapo', info: { strip: true }, config: { along: way } }), bulb = { id: 'b', adapter: 'wiz', info: {}, config: {} };
const good = (c) => c.length === 3 && c.every((v) => v >= 0 && v <= 255 && !isNaN(v));

test('a Nanoleaf: every panel plays its own colours', () => {
  const all = D.places(list, 0).length;
  for (const d of D.LIST) {
    const f = F.of(nano(), { effect: d.id }); assert.ok(f && f.films.length === all && f.panels.at.length === all && (f.panels.svg.match(/<polygon/g) || []).length === all, d.name);
    assert.ok(f.films.every((l) => l.length && l.every((x) => good(x[0]) && x[1] > 0)), d.name);
    assert.ok(new Set(f.films.map((l) => JSON.stringify(l))).size > 1 || new Set(f.films[0].map((x) => String(x[0]))).size > 1, d.name + ' does something');
  }
  const id = D.places(list, 0)[3].id, own = F.of(nano({ of: 'Mine', data: '1 ' + id + ' 2 255 0 0 0 20 0 0 255 0 5' }), { effect: 'Mine', palette: ['#ff0000'] });
  assert.deepStrictEqual([own.films[3], own.films[0]], [[[[255, 0, 0], 2], [[0, 0, 255], 0.5]], [[[0, 0, 0], 1]]], 'as the Nanoleaf has it, panel by panel');
  assert.ok(F.of(nano({ of: 'Other' }), { effect: 'Forest', palette: ['#00ff00', '#8000ff'] }).films.length === all, 'only its colours are known');
  assert.strictEqual(F.of(nano(), { effect: 'Unknown' }), null); assert.strictEqual(F.of(nano(), { color: '#ff0000' }), null);
});

test('a strip: along it when it can, all of it at once when it can\'t', () => {
  for (const k of Object.keys(T.EFFECTS)) {
    assert.ok(F.of(strip('b'), { effect: 'tapo:' + k }).run.list.length > 1, k); assert.ok(F.of(strip('c'), { effect: 'tapo:' + k }).run, k);
    const one = F.of(strip('none'), { effect: 'tapo:' + k }).one; assert.ok(one.length > 3 && one.every((x) => good(x[0]) && x[1] >= 0.3), k);
  }
  for (const k of Object.keys(O.OFFICIAL)) { const r = F.of(strip(null), { effect: 'strip:' + k }).run; assert.ok(r.list.length && r.list.every(good) && r.step >= 150 && r.wide >= 1, k); }
  assert.ok(F.of(strip(null), { effect: 'tapo:other', palette: ['#ff0000', '#00ff00'] }).run.list.length === 2);
});

test('any other light: one colour after the other', () => {
  for (const x of fx.LIST.filter((y) => y.id !== 'fx:tree')) assert.ok(F.of(bulb, { effect: x.id }).one.every((y) => good(y[0])), x.id);
  assert.deepStrictEqual(F.of(bulb, { effect: 'fx:tree' }, { steps: [{ c: '#ff0000', ms: 900 }] }), { one: [[[255, 0, 0], 0.9]] });
  assert.strictEqual(F.of(bulb, { effect: 'its own' }), null); assert.strictEqual(F.of(bulb, {}), null);
});

test('a strip painted part by part', () => {
  const e = M.save({ for: 'strip', name: 'Mine', move: 'paint', colors: ['#ff0000', '#00ff00'], panels: { 0: '#ff0000', 5: '#00FF00', 15: '#0000ff', 16: '#ffffff', x: '#ffffff' } });
  assert.deepStrictEqual(e.panels, { 0: '#ff0000', 5: '#00ff00', 15: '#0000ff' }, 'sixteen parts');
  for (const way of ['a', 'b', 'c']) {
    assert.ok(A.runs(strip(way), e.id), 'it stands still, so the strip keeps it by itself');
    const p = A.payload(way, A.runOf(e.id), 70); assert.ok(p.sequence.length === 16 && p.segments.length === 16 && p.type === 'static' && p.brightness === 70);
    assert.deepStrictEqual([0, 1, 5, 15].map((i) => p.sequence[i].join()), ['0,100,100', '0,0,0', '120,100,100', '240,100,100']);
  }
  assert.ok(F.of(strip('b'), { effect: e.id }).run.still); assert.ok(fx.find(e.id).make(0)(0, 0).color, 'a light of one colour shows its colours in turn');
  assert.throws(() => M.save({ for: 'strip', name: 'Empty', move: 'paint', colors: ['#ff0000'], panels: {} }), /Tap the strip/);
  const l = M.LIST({}, strip('b')).find((x) => x.id === e.id); assert.deepStrictEqual([l.colors, l.along], [['#ff0000', '#00ff00', '#0000ff'], true]);
});

test('an effect for strips is made once, and is in the list of every strip', () => {
  const e = M.save({ for: 'strip', name: 'Everywhere', move: 'run', colors: ['#ff0000', '#00ff00'] });
  for (const d of [strip('b'), strip('none'), strip(null), Object.assign(strip('a'), { id: 'other', room: 'Kitchen' })]) assert.ok(M.LIST({}, d).some((x) => x.id === e.id && x.by === 'me'));
  assert.ok(!M.LIST({ panels: () => true }, nano()).some((x) => x.id === e.id), 'a Nanoleaf has its own');
});
