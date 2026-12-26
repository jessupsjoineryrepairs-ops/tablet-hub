'use strict';
// "All lights" in the Effect Lab (core/themes.js): every theme has something of its own for each kind of light.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-themes-')); // before anything that reads the settings
const T = require('../core/themes'), D = require('../core/designs'), S = require('../adapters/tapo-effects'), fx = require('../core/fx'), E = require('../public/effects.js');
const rings = require('../simulator/panels'), row = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y }));
const light = (id, o) => Object.assign({ id, kind: 'light', adapter: 'tapo', caps: ['color'], state: {} }, o);

test('every theme plays something each light really has', () => {
  const has = { rings: D.offered(rings, 0).map((d) => d.id), row: D.offered(row, 0).map((d) => d.id), strip: S.LIST.map((x) => x.id), lamp: fx.LIST.map((x) => x.id) };
  for (const t of T.LIST) { for (const k of Object.keys(has)) assert.ok(has[k].includes(t.plays[k]), t.name + ', ' + k + ': ' + t.plays[k]); assert.ok(t.about && t.mood, t.name); }
  for (const k of ['id', 'name']) assert.strictEqual(new Set(T.LIST.map((t) => t[k])).size, T.LIST.length);
});

test('which lights take part, and a picture of each', () => {
  const all = [light('a', { adapter: 'nanoleaf', _panels: { list: rings, turn: 0 } }), light('b', { adapter: 'nanoleaf', _panels: { list: row, turn: 0 } }), light('c', { info: { strip: true } }), light('d'), light('tree', { adapter: 'twinkly' }), light('white', { caps: ['brightness'] }), light('tv', { kind: 'tv' }), light('gone', { hidden: true })];
  const r = T.of({ list: () => all, publicView: (d) => d, tree: null });
  assert.deepStrictEqual(r.lights.map((l) => l.id + ':' + l.kind), ['a:rings', 'b:row', 'c:strip', 'd:lamp']);
  for (const x of r.list) for (const k of ['rings', 'row', 'strip', 'lamp']) { const p = x.parts[k]; assert.ok(p.run || p.one || (p.like && E.moveOf(p.like)), x.name + ', ' + k); }
  assert.deepStrictEqual(Object.keys(T.of({ list: () => all.slice(2, 4), publicView: (d) => d }).list[0].parts), ['strip', 'lamp'], 'only what there is here');
});
