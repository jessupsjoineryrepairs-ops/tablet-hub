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
