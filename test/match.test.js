'use strict';
// "Same for all" on a light schedule (core/match.js): a light that doesn't have the effect plays the nearest one it has.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-match-')); // before anything that reads the settings
const M = require('../core/match'), D = require('../core/designs'), my = require('../core/myfx'), T = require('../adapters/tapo-effects'), short = require('../adapters/tapo-short'), F = require('../core/fx'), C = require('../core/choices'), E = require('../public/effects.js'), season = require('../core/season');
const rings = require('../simulator/panels'), row = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y }));
const light = (id, adapter, fx, o) => Object.assign({ id, name: id, adapter, kind: 'light', caps: ['color', 'brightness'], info: {}, config: {}, fx }, o);
const nano = (id, list) => light(id, 'nanoleaf', D.offered(list, 0).map((d) => ({ id: d.id, name: d.name, by: 'hub', about: d.about, colors: d.colours })).concat([{ id: 'Christmas Glow', name: 'Christmas Glow', colors: ['#ff0000', '#00ff00'] }, { id: 'Forest', name: 'Forest', colors: ['#00ff00'], move: 'flow' }]), { _panels: { list, turn: 0 }, _layout: D.layout(list, 0) });
const devs = { shapes: nano('shapes', rings), triangles: nano('triangles', row), strip: light('strip', 'tapo', T.LIST, { info: { strip: true }, config: { along: 'a' } }), lamp: light('lamp', 'wiz', []), tree: light('tree', 'twinkly', [{ id: 'movie:1', name: 'Snow' }]), white: light('white', 'wiz', [], { caps: ['brightness'] }) };
const adapters = { nanoleaf: { panels: () => true }, tapo: {}, wiz: {}, twinkly: {} }, news = [];
const registry = { adapters, get: (id) => devs[id], emit: (what, d) => news.push(d.id), publicView: (d) => { const l = my.LIST(adapters[d.adapter], d).concat(d.fx, F.LIST); return { state: { along: d.id === 'strip' ? 'a' : undefined, effects: d.id === 'strip' ? short.mark(l, 'a') : l } }; } };
const same = (from, effect, to) => M.same(registry, { from, effect, to: to || Object.keys(devs) }).lights, has = (id, fx) => registry.publicView(devs[id]).state.effects.some((x) => x.id === fx);
const winter = season.off; test.after(() => { season.off = winter; });

test('every movement is known, so a new one can\'t be forgotten here', () => {
  for (const k of ['panels', 'strip']) for (const m of E.MOVES[k]) assert.ok(M.LIKE[k][m.id], k + ': ' + m.id);
});

test('whatever is picked on whichever light, every other light with colours plays something it has, and never the Christmas glow on a Nanoleaf', () => {
  for (const off of [true, false]) {
    season.off = () => off;
    for (const from of ['shapes', 'triangles', 'strip', 'lamp', 'tree']) for (const x of registry.publicView(devs[from]).state.effects.filter((y) => !/^my:/.test(y.id))) {
      const r = same(from, x.id); assert.deepStrictEqual(Object.keys(r).sort(), ['lamp', 'shapes', 'strip', 'tree', 'triangles'].filter((k) => k !== from), 'not the one without colours');
      for (const k of Object.keys(r)) {
        assert.ok(r[k] && has(k, r[k].id), from + ' ' + x.name + ' -> ' + k + ': ' + JSON.stringify(r[k]));
        const p = my.pick(r[k].id), base = p ? p.of : r[k].id; assert.ok(has(k, base), base + ' is one of ' + k);
        if (/shapes|triangles/.test(k)) assert.ok(!/christmas ?glow|^fx:noel$/i.test(base + ' ' + r[k].name), x.name + ' -> ' + r[k].name);
        if (off && !r[k].same) assert.ok(!season.isXmas(r[k].id, { name: r[k].name }), 'not one for Christmas: ' + x.name + ' -> ' + r[k].name);
      }
    }
  }
  season.off = winter;
});

test('the nearest: by its name, the same theme, or how it moves, in the same colours', () => {
  season.off = () => true;
  const say = (from, id, to) => { const x = same(from, id, [to])[to]; return [(my.pick(x.id) || {}).of || x.id, x.same]; };
  assert.deepStrictEqual(say('strip', 'tapo:stillwater', 'shapes'), ['Hub Still Water', false]); assert.deepStrictEqual(say('shapes', 'Hub Soft Sunset', 'triangles'), ['Hub Savannah Sunset', false]);
  assert.deepStrictEqual(say('strip', 'tapo:coals', 'shapes'), ['Hub Campfire', false]); assert.deepStrictEqual(say('strip', 'tapo:meteors', 'triangles'), ['Hub Wish upon a Star', false]);
  assert.deepStrictEqual(say('strip', 'fx:velvet', 'lamp'), ['fx:velvet', true], 'one they both have stays the same');
  const x = same('strip', 'tapo:meteors', ['shapes']).shapes; assert.deepStrictEqual(x.colors, ['#3d8eff', '#644fff'], 'in the colours of the strip, without the dark ends of the tails');
  season.off = winter;
});

test('the colours and the speed that were chosen go along', () => {
  const set = ['#ff0000', '#00ff88'], id = C.value(devs.strip, 'tapo:comets', { colors: set, scheme: 'Lime', speed: 80 }), r = same('strip', id, ['shapes', 'triangles', 'lamp']);
  for (const k of ['shapes', 'triangles']) { const p = my.pick(r[k].id); assert.deepStrictEqual([p.chosen, p.tempo, / · Lime$/.test(p.name), r[k].same], [set, 80, true, false], k); assert.ok(news.includes(k), 'its list says so'); }
  assert.deepStrictEqual([r.lamp.id, r.lamp.same], [id, true]);
  devs.strip.config.tempo = { 'tapo:swell': 20 }; const s = same('strip', 'tapo:swell', ['shapes']).shapes; assert.strictEqual(my.pick(s.id).tempo, 20); assert.deepStrictEqual(devs.shapes.config, {}, 'what it plays now goes on as fast as it did'); delete devs.strip.config.tempo;
  const film = C.value(devs.shapes, 'Hub Clockwork', { colors: set, scheme: 'Lime', speed: 50 }), t = same('shapes', film, ['triangles']).triangles; assert.ok(!t.same && has('triangles', my.pick(t.id).of), 'one painted for the Shapes isn\'t put on the Triangles');
});

test('one that is gone, or nothing picked', () => {
  assert.deepStrictEqual(same('strip', 'Long gone', ['shapes', 'white', 'nobody']), { shapes: null }); assert.throws(() => M.same(registry, { from: 'strip', to: ['shapes'] }), /Pick an effect/);
});
