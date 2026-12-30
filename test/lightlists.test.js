'use strict';
// Playlists of effects for the lights (core/lightlists.js).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-lists-')); process.env.HUB_OWN_LOOK_MS = '20';
const store = require('../core/store'), { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), { LightLists } = require('../core/lightlists'), S = require('../core/season'), { by } = require('../core/bywhom');
const EFF = ['One', 'Two', 'Three', 'My Christmas'].map((n) => ({ id: n, name: n }));
function home() {
  const real = { a: { on: false }, b: { on: false } }, adapter = { name: 'nanoleaf', async refresh(d) { d.state = Object.assign({}, d.state, real[d.id], { effects: d.id === 'b' ? EFF.slice(0, 2) : EFF }); },
    async action(d, a, v) { const r = real[d.id]; if (a === 'power') r.on = v; if (a === 'effect') { r.on = true; r.effect = v; } if (a === 'color') { r.on = true; r.effect = null; r.color = v; } } };
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [] }); const r = new Registry({ nanoleaf: adapter }); r.fx = new Fx(r, null); r.season = S;
  for (const id of ['a', 'b']) { r.upsert({ id, adapter: 'nanoleaf', kind: 'light', name: 'Light ' + id, ip: '127.0.0.1', caps: ['onoff', 'color', 'effects'], config: { token: 't' } }); Object.assign(r.get(id), { online: true, state: { on: false, effects: id === 'b' ? EFF.slice(0, 2) : EFF } }); }
  return { r, real, l: new LightLists(store, r) };
}
const of = (...n) => n.map((x) => ({ id: x, name: x })), due = (l, id) => { l.run(id).next = Date.now() - 1; return l.tick(); };

test('one after the other, round and round, and a light without an effect keeps what it plays', async () => {
  const { l, real } = home(), p = l.save({ name: 'Evening', items: of('One', 'Two', 'Three'), devices: ['a', 'b', 'gone'], seconds: 300 }); assert.deepStrictEqual(p.devices, ['a', 'b']);
  await l.play(p.id); const at = () => real.a.effect + ',' + real.b.effect; assert.strictEqual(at(), 'One,One'); assert.ok(Math.abs(l.run(p.id).next - Date.now() - 300000) < 2000);
  await l.tick(); assert.strictEqual(at(), 'One,One', 'not yet'); await due(l, p.id); assert.strictEqual(at(), 'Two,Two'); await due(l, p.id); assert.strictEqual(at(), 'Three,Two'); await due(l, p.id); assert.strictEqual(at(), 'One,One');
  await l.next(p.id); assert.strictEqual(at(), 'Two,Two'); assert.strictEqual(l.view()[0].on.item, 1); l.stop(p.id); assert.strictEqual(l.view()[0].on, null); await l.tick(); assert.strictEqual(at(), 'Two,Two', 'stopped: it stays as it is');
});
test('off is off, and what somebody picks stays', async () => {
  const { l, r, real } = home(), p = l.save({ name: 'Evening', items: of('One', 'Two'), devices: ['a', 'b'] });
  await l.play(p.id); await by('the hub tablet', () => r.action('a', 'power', false)); await due(l, p.id); assert.strictEqual(real.a.on, false); assert.strictEqual(real.b.effect, 'Two'); 
  await by('the schedule “Red”', () => r.action('b', 'color', '#ff0000')); assert.strictEqual(l.view()[0].on, null, 'no light left: it has stopped'); await l.tick(); assert.strictEqual(real.b.color, '#ff0000');
  // switched off where the hub doesn't see it, just before the next one
  await l.play(p.id); Object.values(l.run(p.id).told).forEach((t) => { t.at -= 60000; }); real.a.on = real.b.on = false; await due(l, p.id); assert.ok(!real.a.on && !real.b.on); assert.strictEqual(l.on().length, 0);
});
test('a light is in one playlist at a time', async () => {
  const { l, real } = home(), p = l.save({ name: 'P', items: of('One', 'Two'), devices: ['a', 'b'] }), q = l.save({ name: 'Q', items: of('Two', 'One'), devices: ['a'] });
  await l.play(p.id); await l.play(q.id); assert.deepStrictEqual(l.view().map((x) => x.on.devices.join()), ['b', 'a']); await due(l, p.id); assert.strictEqual(real.a.effect, 'Two'); await due(l, q.id); assert.strictEqual(real.a.effect, 'One');
  await l.play(p.id); assert.deepStrictEqual(l.on().map((x) => x.id), [p.id]);
});
test('after a restart it goes on, unless the light shows something else by then', async () => {
  const { l, r, real } = home(), p = l.save({ name: 'P', items: of('One', 'Two'), devices: ['a', 'b'] }); await l.play(p.id);
  r.removeAllListeners('change'); r.lookAt = {}; const again = new LightLists(store, r); real.b.effect = 'Two'; real.b.on = true; real.b.x = 1; await due(again, p.id); assert.strictEqual(real.a.effect, 'Two'); assert.deepStrictEqual(again.view()[0].on.devices, ['a']); await due(again, p.id); assert.strictEqual(real.a.effect, 'One');
});
test('mixed up: each once before any comes again', async () => {
  const { l, real } = home(), p = l.save({ name: 'P', items: of('One', 'Two', 'Three'), devices: ['a'], mixed: true }); await l.play(p.id);
  let was = null; for (let n = 0; n < 8; n++) { const seen = []; for (let i = 0; i < 3; i++) { assert.notStrictEqual(real.a.effect, was, 'never the same twice in a row'); was = real.a.effect; seen.push(was); await due(l, p.id); } assert.strictEqual(new Set(seen).size, 3); }
});
test('a Christmas look that was put in it by hand plays at any time of the year', async () => {
  const off = S.off; S.off = () => true; try { const { l, real } = home(), p = l.save({ name: 'P', items: of('One', 'My Christmas'), devices: ['a'] }); await l.play(p.id); await due(l, p.id); assert.strictEqual(real.a.effect, 'My Christmas'); } finally { S.off = off; }
});
test('what a playlist needs, changing one, deleting one, themes', async () => {
  const { l, real } = home(), ok = { name: 'P', items: of('One', 'Two'), devices: ['a'] };
  for (const [o, why] of [[{ name: ' ' }, /name/], [{ items: of('One') }, /two effects/], [{ devices: ['x'] }, /one light/]]) assert.throws(() => l.save(Object.assign({}, ok, o)), why);
  const p = l.save(ok); assert.throws(() => l.save(Object.assign({}, ok, { name: 'p' })), /already/); l.save(Object.assign({}, ok, { id: p.id, name: 'New', seconds: 30 })); assert.deepStrictEqual(l.all().map((x) => x.name + x.seconds), ['New30']);
  await l.play(p.id); l.remove(p.id); assert.strictEqual(l.all().length + l.on().length, 0); assert.strictEqual(real.a.effect, 'One');
  assert.strictEqual(l._of({ id: 'all:ocean' }, { id: 'c', kind: 'light', adapter: 'tapo', caps: ['color'], info: { strip: true }, state: {}, config: {} }), 'tapo:lagoon');
});
test('the strips go along: something of their own in the same colours, changing at the same moment', async () => {
  const D = require('../core/designs'), T = require('../adapters/tapo-effects'), my = require('../core/myfx'), rings = require('../simulator/panels'), did = [], adapter = (name) => ({ name, async refresh() {}, async action(d, a, v) { d.state = Object.assign({}, d.state, a === 'effect' ? { on: true, effect: v } : { on: !!v }); if (a === 'effect') did.push(d.id + ' ' + v); } });
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [] }); const r = new Registry({ nanoleaf: Object.assign(adapter('nanoleaf'), { panels: () => true }), tapo: Object.assign(adapter('tapo'), { runs: () => true }) }); r.fx = new Fx(r, null); r.season = S;
  r.upsert({ id: 'shapes', adapter: 'nanoleaf', kind: 'light', name: 'Shapes', ip: '127.0.0.1', caps: ['onoff', 'color', 'effects'], config: { token: 't' } }); r.upsert({ id: 'strip', adapter: 'tapo', kind: 'light', name: 'Strip', ip: '127.0.0.2', caps: ['onoff', 'color', 'effects'], info: { strip: true }, config: { along: 'a' } });
  const list = D.offered(rings, 0).map((d) => ({ id: d.id, name: d.name, by: 'hub', about: d.about, colors: d.colours })); Object.assign(r.get('shapes'), { online: true, _panels: { list: rings, turn: 0 }, _layout: D.layout(rings, 0), state: { on: true, effects: list } }); Object.assign(r.get('strip'), { online: true, state: { on: true, along: 'a', effects: T.LIST } });
  const l = new LightLists(store, r), p = l.save({ name: 'Living room', items: of('Hub Pacific', 'Hub Volcano'), devices: ['shapes'], follow: ['strip', 'shapes', 'gone'], seconds: 30 }); assert.deepStrictEqual([p.devices, p.follow, p.seconds], [['shapes'], ['strip'], 30]);
  await l.play(p.id); await due(l, p.id); const strip = did.filter((x) => /^strip/.test(x)).map((x) => x.slice(6)); assert.strictEqual(did.length, 4, did.join()); assert.notStrictEqual(strip[0], strip[1]);
  const blue = (id) => { const e = my.get(id) || T.LIST.concat(require('../core/fx').LIST).find((x) => x.id === id), col = ((e || {}).chosen || (e || {}).colors || []); return col.filter((h) => parseInt(h.slice(5), 16) > parseInt(h.slice(1, 3), 16)).length / col.length; }; assert.ok(blue(strip[0]) > 0.6, 'the sea is blue: ' + strip); assert.ok(blue(strip[1]) < 0.4, 'the volcano is not: ' + strip[1]);
  assert.strictEqual(r.get('strip').config.lookLog.length, 1, 'one line in its history, not one for each');
  await by('Nova', () => r.action('strip', 'power', false)); await due(l, p.id); assert.strictEqual(r.get('strip').state.on, false); assert.strictEqual(r.get('shapes').state.effect, 'Hub Pacific', 'the Shapes go on without it');
});
test('it goes before the schedules, and they have the lights back when it is stopped', async () => {
  const { Automation } = require('../core/automation'), DAYS = [0, 1, 2, 3, 4, 5, 6], wait = () => new Promise((ok) => setTimeout(ok, 30)), at = (h, m) => new Date(2027, 0, 5, h, m || 0);
  const mk = () => { const h = home(); store.load().automation = { scenes: [], schedules: [] }; const A = new Automation(h.r), s = A.saveScene({ name: 'Red', actions: [].concat(...['a', 'b'].map((d) => [{ deviceId: d, action: 'power', value: true }, { deviceId: d, action: 'color', value: '#ff0000' }])) });
    A.saveSceneTimes(s.id, { on: '22:00', off: '23:00', days: DAYS }); A.list().schedules.forEach((x) => { x.armedAt = 1; }); A.held = (x, ids) => h.l.held(x, ids); h.l.release = (m) => { for (const k of Object.keys(m)) m[k].at = at(22).getTime(); return A.release(m, h.now); }; return Object.assign(h, { A }); };
  let h = mk(), p = h.l.save({ name: 'P', items: of('One', 'Two'), devices: ['a'] }); await h.l.play(p.id); await by('the hub tablet', () => h.r.action('b', 'effect', 'One'));
  h.A.tick(at(22)); await wait(); assert.strictEqual(h.real.b.color, '#ff0000', 'the other light: as always'); assert.strictEqual(h.real.a.effect, 'One'); await due(h.l, p.id); assert.strictEqual(h.real.a.effect, 'Two', 'it goes on');
  h.now = at(22, 30); await h.l.stop(p.id); assert.deepStrictEqual([h.real.a.color, h.real.a.effect], ['#ff0000', null], 'stopped within its hours: red now');
  // off time while it plays: it plays on, and the lights go off when it is stopped
  h = mk(); p = h.l.save({ name: 'P', items: of('One', 'Two'), devices: ['a'] }); await h.l.play(p.id); h.A.tick(at(22)); await wait(); h.A.tick(at(23)); await wait(); assert.ok(h.real.a.on && !h.real.b.on); await due(h.l, p.id); assert.ok(h.real.a.on);
  h.now = at(23, 30); await h.l.stop(p.id); assert.strictEqual(h.real.a.on, false);
  // somebody picks something else: that stays, whatever a schedule wanted before
  h = mk(); p = h.l.save({ name: 'P', items: of('One', 'Two'), devices: ['a'] }); await h.l.play(p.id); h.A.tick(at(22)); await wait(); await by('Nova', () => h.r.action('a', 'effect', 'Three')); assert.strictEqual(h.l.on().length, 0); assert.strictEqual(h.real.a.effect, 'Three');
});
