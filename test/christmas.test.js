'use strict';
// The Christmas wreaths on the Nanoleaf Shapes, and the living room's Christmas scene made once.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const W = require('../core/wreaths'), P = require('../core/panels'), D = require('../core/designs'), panels = require('../simulator/panels');

test('every panel gets its part: four wreaths of six, a candle in each, six links, no controller', () => {
  const r = P.roles(panels), n = (role) => r.filter((p) => p.role === role).length;
  assert.deepStrictEqual([r.length, n('leaf'), n('candle'), n('link')], [34, 24, 4, 6]);
  for (let ring = 0; ring < 4; ring++) {
    assert.deepStrictEqual(r.filter((p) => p.ring === ring && p.role === 'leaf').map((p) => p.k).sort(), [0, 1, 2, 3, 4, 5]);
    assert.strictEqual(r.filter((p) => p.ring === ring && p.role === 'candle').length, 1);
  }
});

test('the right way up, however they were hung', () => {
  const key = (list) => list.map((p) => [p.id, p.ring, p.k, p.role].join()).sort().join(' ');
  const want = key(P.roles(panels));
  for (const deg of [30, 90, 200, 330]) {
    const r = deg * Math.PI / 180, t = panels.map((p) => ({ ...p, x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) }));
    assert.strictEqual(key(P.roles(t)), want, deg + '°');
  }
});

test('every design is written the way the Nanoleaf reads it, for these panels and any others', () => {
  const ids = new Set(panels.filter((p) => p.panelId).map((p) => p.panelId));
  assert.strictEqual(new Set(D.LIST.map((d) => d.name.toLowerCase())).size, D.LIST.length);
  for (const d of D.LIST) {
    const list = D.writes(d.id, panels, 0), last = list[list.length - 1];
    assert.ok(last.animType === 'plugin' && last.pluginUuid && last.palette.every((c) => c.hue >= 0 && c.hue < 360 && c.saturation <= 100 && c.brightness <= 100), d.name);
    assert.match(D.picture(d.id, panels, 0), /^<svg.*<\/svg>$/);
    if (list.length === 2) {
      const n = list[0].animData.split(' ').map(Number), seen = new Set(), totals = new Set();
      let i = 1;
      for (let p = 0; p < n[0]; p++) {
        seen.add(n[i++]); let sum = 0; const f = n[i++];
        assert.ok(f <= 24, d.name + ': not too many frames');
        for (let k = 0; k < f; k++, i += 5) { assert.ok(n.slice(i, i + 3).every((c) => Number.isInteger(c) && c >= 0 && c <= 255) && n[i + 4] >= 1, d.name); sum += n[i + 4]; }
        totals.add(sum);
      }
      assert.strictEqual(i, n.length, d.name); assert.deepStrictEqual(seen, ids, d.name);
      if (d.key !== 'campfire') assert.strictEqual(totals.size, 1, d.name + ': every panel goes round in the same time');
    }
    for (const other of [panels.filter((p) => p.shapeType !== 7), panels.slice(0, 7), panels.slice(0, 1)]) assert.ok(D.writes(d.id, other, 90).length && D.picture(d.id, other, 90), d.name);
    assert.deepStrictEqual(D.writes(d.id, [], 0), []);
  }
  for (const p of P.roles(panels)) { let was = null; for (const [c, t] of W.frames(p)) { if (was && String(c) !== String(was)) assert.ok(t >= 40, 'Christmas: no quick change'); was = c; } }
});

test('the scene: three strips at 100%, the Shapes at 50%, 18:00 to 23:00, made once', async () => {
  process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-xmas-'));
  const store = require('../core/store'), { Automation } = require('../core/automation'), X = require('../core/christmas');
  const L = (id, name, room, adapter, info) => ({ id, name, room, adapter, kind: 'light', caps: ['onoff', 'brightness', 'color', 'effects'], info: info || {}, state: {} });
  const s = { strip: true };
  const devs = [L('bn', 'Triangles', 'Master bedroom', 'nanoleaf'), L('fl', 'Front lounge strip', 'Front lounge', 'tapo', s), L('k', 'Kitchen strip', 'Kitchen', 'tapo', s), L('nl', 'Shapes', 'Living room', 'nanoleaf'),
    L('big', 'Lounge big', 'Living room', 'tapo', s), L('sm', 'Couch small', 'Living room', 'tapo')];
  const registry = { list: () => devs, get: (id) => devs.find((d) => d.id === id), action: async () => ({}) }, automation = new Automation(registry);
  assert.strictEqual(X.setUp(store, registry, automation), null, 'no photo of the room yet: tried again later');
  store.load().settings.roomViews = { 'Living room': { marks: [
    { match: 'kitchen.*(strip|light)|(strip|light).*kitchen' }, { match: 'shapes|nanoleaf', not: 'strip|kitchen|couch|small' },
    { match: '(?=.*(big|large|long))(?=.*(strip|couch|lounge|sofa|living))', or: '(couch|sofa|lounge|living).*strip', not: 'small|little|mini|kitchen|shapes|nanoleaf|\\btv\\b' },
    { match: '(?=.*(small|little|mini|short))(?=.*(strip|couch|lounge|sofa|living))', not: 'kitchen|shapes|nanoleaf|\\btv\\b' }, { match: 'tree|twinkly', bulbs: true }] } };
  assert.deepStrictEqual(X.setUp(store, registry, automation).map((d) => d.id), ['k', 'nl', 'big', 'sm']);
  const { scenes, schedules } = automation.list(), of = (id) => scenes[0].actions.filter((a) => a.deviceId === id).map((a) => a.value);
  assert.deepStrictEqual(of('nl'), [true, 50, W.NAME]);
  assert.deepStrictEqual(of('k'), [true, 100, 'tapo:noel']);
  assert.deepStrictEqual(of('sm'), [true, 100, 'fx:noel'], 'a light without effects of its own: the hub plays it');
  assert.deepStrictEqual(schedules.map((x) => [x.time, x.days.length, x.enabled]), [['18:00', 7, true], ['23:00', 7, true]]);
  assert.ok(scenes[1].actions.every((a) => a.action === 'power' && a.value === false) && scenes[1].actions.length === 4);
  assert.deepStrictEqual(scenes.map((s) => s.home), [false, false], 'no buttons on the home page');
  automation.sceneOnHome(scenes[1].id, true); delete scenes[0].home; X.setUp(store, registry, automation);
  assert.deepStrictEqual(scenes.map((s) => s.home), [false, true], 'the ones made before lose theirs; a ticked one keeps it');
  automation.saveScene({ id: scenes[0].id, name: 'Christmas glow', actions: scenes[0].actions }); assert.strictEqual(scenes[0].home, false, 'changing it leaves that alone');
  automation.deleteScene(scenes[0].id);
  assert.strictEqual(X.setUp(store, registry, automation), null, 'deleted stays deleted');
});
