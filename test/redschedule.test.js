'use strict';
// A light schedule that turns everything red: every light gets it, also when the hub was away at the time, and no light turns red outside of it.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-red-'));
const { Automation } = require('../core/automation'), season = require('../core/season'), { by } = require('../core/bywhom'), P = require('../core/palette');
const RED = '#ff0000', DAYS = [0, 1, 2, 3, 4, 5, 6], wait = () => new Promise((r) => setTimeout(r, 20));
let did = [], deaf = null, drops = null;
const mk = (id, adapter) => ({ id, name: id, kind: 'light', adapter, online: true, caps: ['color', 'brightness'], state: { on: true, color: '#0000ff' }, config: {} });
const devs = [mk('bed', 'tapo'), mk('wall', 'nanoleaf'), mk('desk', 'tapo')], reg = { lookAt: {}, get: (id) => devs.find((d) => d.id === id), list: () => devs, action: async (id, a, v) => {
  if (deaf === id) throw new Error('No answer'); did.push(id + ' ' + a + ' ' + v); reg.lookAt[id] = Date.now(); const d = reg.get(id); if (a === 'color' && drops !== id) d.state = { on: true, color: v }; return {}; } };
const setUp = () => { const A = new Automation(reg); A.list().scenes.length = 0; A.list().schedules.length = 0; const s = A.saveScene({ name: 'Red', actions: [].concat(...devs.map((d) => [{ deviceId: d.id, action: 'power', value: true }, { deviceId: d.id, action: 'color', value: RED }])) });
  A.saveSceneTimes(s.id, { on: '21:30', off: '23:00', days: DAYS }); A.list().schedules.forEach((x) => { x.armedAt = 1; }); did = []; devs.forEach((d) => { d.state = { on: true, color: '#0000ff' }; }); return { A, s }; };
const reds = () => did.filter((x) => / color #ff0000/.test(x)).map((x) => x.split(' ')[0]).sort();

test('the hub was restarting at half past nine: everything turns red as soon as it is back, once', async () => {
  const { A } = setUp(); A.tick(new Date(2026, 11, 29, 21, 41)); await wait();
  assert.deepStrictEqual(reds(), ['bed', 'desk', 'wall']);
  did = []; A.tick(new Date(2026, 11, 29, 21, 42)); await wait(); assert.deepStrictEqual(did, []);
});
test('not when its hours are over, when it was switched off, or was only just made', async () => {
  let { A } = setUp(); A.tick(new Date(2026, 11, 29, 20, 0)); A.tick(new Date(2026, 11, 30, 9, 0)); await wait(); assert.deepStrictEqual(did, []);
  ({ A } = setUp()); A.setScheduleEnabled(A.list().schedules[0].id, false); A.tick(new Date(2026, 11, 29, 21, 41)); await wait(); assert.deepStrictEqual(did, []);
  ({ A } = setUp()); A.list().schedules[0].armedAt = new Date(2026, 11, 29, 21, 35).getTime(); A.tick(new Date(2026, 11, 29, 21, 41)); await wait(); assert.deepStrictEqual(did, []);
});
test('the time to go off is caught up on too', async () => {
  const { A } = setUp(); A.list().schedules[0].lastKey = '2026-12-29 21:30'; A.tick(new Date(2026, 11, 29, 23, 20)); await wait();
  assert.deepStrictEqual(did.sort(), ['bed power false', 'desk power false', 'wall power false']);
});
test('a light that says yes and stays blue is told again; one that never answers, all evening', async () => {
  const { A, s } = setUp(); drops = 'desk'; await A.runScene(s.id); did = []; drops = null; await A._keep(Date.now() + 16000); assert.deepStrictEqual(reds(), ['desk']);
  did = []; await A._keep(Date.now() + 40000); assert.deepStrictEqual(did, [], 'red now');
  process.env.HUB_SCENE_AGAIN_MS = '1'; deaf = 'bed'; const w = A.watched; w.set('bed', { scene: s, steps: s.actions.filter((x) => x.deviceId === 'bed'), failed: true, at: Date.now(), tries: 30, until: 0 }); deaf = null; did = [];
  A._going = () => true; await A._keep(Date.now() + 61000); assert.deepStrictEqual(reds(), ['bed']);
  w.set('bed', { scene: s, steps: [], failed: true, at: Date.now(), tries: 30, until: 0 }); A._going = () => false; await A._keep(Date.now() + 61000); assert.ok(!w.has('bed'), 'its hours are over');
});
test('snow and starlight are not Christmas, and the red of a schedule is not what a light goes back to', () => {
  for (const id of ['fx:snow', 'fx:starlight']) assert.strictEqual(season.isXmas(id), false, id);
  for (const id of ['fx:noel', 'fx:christmas', 'fx:planets', 'fx:candy', 'fx:santa', 'Hub Christmas Planets', 'Hub Candy Canes']) assert.strictEqual(season.isXmas(id), true, id);
  const r = { publicView: (d) => d }, d = mk('x', 'tapo'); season.seen(r, d, ['colour', 'A colour'], '#00ff00');
  by('the schedule “Red on”', () => season.seen(r, d, ['colour', 'A colour'], RED)); by('“Red”, trying again', () => season.seen(r, d, ['colour', 'A colour'], RED));
  assert.deepStrictEqual(season.instead(r, d), ['color', '#00ff00']);
});
test('a Tapo light that changes by itself: what, and by whom', () => {
  const t = require('../adapters/tapo'), d = { info: { own: [{ at: '21:30', on: true }] } };
  assert.match(t.outside(d, new Date(2026, 11, 29, 21, 32)), /its own schedule in the Tapo app \(21:30\)/); assert.match(t.outside(d, new Date(2026, 11, 29, 20, 0)), /not the hub/);
  assert.deepStrictEqual(['#ff0000', '#ff0020', '#00ff00', '#0000ff', '#ffffff'].map(P.colourName), ['Red', 'Red', 'Green', 'Blue', '']);
});
test('what a Tapo light shows by itself is written down, what the hub told it is not taken for that', async () => {
  const { Registry } = require('../core/registry'); let shows = { on: true, color: '#0000ff', effect: null };
  const r = new Registry({ tapo: { name: 'tapo', label: 'Tapo', outside: () => 'its own schedule', refresh: async (d) => { d.state = Object.assign({}, d.state, shows); }, action: async (d, a, v) => { if (a === 'color') shows = { on: true, color: v, effect: null }; } } });
  r.upsert({ id: 't', adapter: 'tapo', kind: 'light', name: 'Strip', caps: ['onoff', 'color'], state: {}, info: {}, config: {} }); const d = r.get('t'), log = () => (d.config.lookLog || []).map((x) => x.what + ': ' + x.by);
  await r.refresh(d, true); await r.refresh(d, true); assert.deepStrictEqual(log(), []);
  shows = { on: true, color: '#ff0000', effect: null }; await r.refresh(d, true); await r.refresh(d, true); assert.deepStrictEqual(log(), ['Red: its own schedule']);
  const n = log().length; await r.action('t', 'color', '#00ff00'); await r.refresh(d, true); assert.ok(!log().slice(n).some((x) => /its own/.test(x)), log().join());
});
