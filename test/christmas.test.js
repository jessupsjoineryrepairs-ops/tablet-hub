'use strict';
// The Christmas wreaths on the Nanoleaf Shapes, and the living room's Christmas scene made once.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const W = require('../core/wreaths'), panels = require('../simulator/panels');

test('every panel gets its part: four wreaths of six, a candle in each, six links, no controller', () => {
  const r = W.roles(panels), n = (role) => r.filter((p) => p.role === role).length;
  assert.deepStrictEqual([r.length, n('leaf'), n('candle'), n('link')], [34, 24, 4, 6]);
  for (let ring = 0; ring < 4; ring++) {
    assert.deepStrictEqual(r.filter((p) => p.ring === ring && p.role === 'leaf').map((p) => p.k).sort(), [0, 1, 2, 3, 4, 5]);
    assert.strictEqual(r.filter((p) => p.ring === ring && p.role === 'candle').length, 1);
  }
});

test('slow, in step for hours, and written the way the Nanoleaf reads it', () => {
  const a = W.animation(panels), n = a.animData.split(' ').map(Number);
  let i = 1; const ids = new Set(), totals = new Set();
  for (let p = 0; p < n[0]; p++) {
    ids.add(n[i++]); let sum = 0;
    for (let f = n[i++]; f > 0; f--, i += 5) {
      assert.ok(n.slice(i, i + 3).every((c) => c >= 0 && c <= 255) && n[i + 3] === 0 && n[i + 4] >= 1);
      sum += n[i + 4];
    }
    totals.add(sum);
  }
  assert.strictEqual(i, n.length);
  assert.deepStrictEqual(ids, new Set(panels.filter((p) => p.panelId).map((p) => p.panelId)));
  assert.deepStrictEqual([...totals], [560], 'every panel goes round in the same 56 seconds');
  for (const p of W.roles(panels)) { let was = null; for (const [c, t] of W.frames(p)) { if (was && String(c) !== String(was)) assert.ok(t >= 40, 'no quick change'); was = c; } }
  assert.ok(W.animation(panels.filter((p) => p.shapeType !== 7)), 'panels without rings get it too');
  assert.strictEqual(W.animation([]), null);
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
  automation.deleteScene(scenes[0].id);
  assert.strictEqual(X.setUp(store, registry, automation), null, 'deleted stays deleted');
});
