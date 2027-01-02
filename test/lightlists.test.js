'use strict';
// Playlists of effects for the lights (core/lightlists.js).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-lists-')); process.env.HUB_OWN_LOOK_MS = '20'; process.env.HUB_SCENE_AGAIN_MS = '20';
const store = require('../core/store'), { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), { LightLists } = require('../core/lightlists'), S = require('../core/season'), { by } = require('../core/bywhom');
const EFF = ['One', 'Two', 'Three', 'My Christmas'].map((n) => ({ id: n, name: n }));
function home() {
  const real = { a: { on: false }, b: { on: false } }, adapter = { name: 'nanoleaf', async refresh(d) { d.state = Object.assign({}, d.state, real[d.id], { effects: d.id === 'b' ? EFF.slice(0, 2) : EFF }); },
    async action(d, a, v) { const r = real[d.id]; if (a === 'power') r.on = v; if (a === 'effect') { r.on = true; r.effect = v; } if (a === 'color') { r.on = true; r.effect = null; r.color = v; } } };
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [], lightListsEnds: [] }); const r = new Registry({ nanoleaf: adapter }); r.fx = new Fx(r, null); r.season = S;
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
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [], lightListsEnds: [] }); const r = new Registry({ nanoleaf: Object.assign(adapter('nanoleaf'), { panels: () => true }), tapo: Object.assign(adapter('tapo'), { runs: () => true }) }); r.fx = new Fx(r, null); r.season = S;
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
test('its own times: it starts and stops by itself', async () => {
  const { inside } = require('../core/lightlists'), ALL = [0, 1, 2, 3, 4, 5, 6], at = (h, m, d) => new Date(2027, 0, d || 5, h, m || 0), T = (h, m, d) => at(h, m, d).getTime(), eve = { on: '18:00', off: '22:00', days: ALL };
  assert.deepStrictEqual([at(17, 59), at(18), at(21, 59), at(22)].map((t) => !!inside(eve, t)), [false, true, true, false]);
  const late = { on: '22:00', off: '01:00', days: [2] }; assert.deepStrictEqual([at(23), at(0, 30, 6), at(0, 30), at(1, 0, 6), at(23, 0, 6)].map((t) => !!inside(late, t)), [true, true, false, false, false], 'Tuesday evening until one'); assert.strictEqual(inside(late, at(23)).key, inside(late, at(0, 30, 6)).key);
  assert.deepStrictEqual([at(18), at(18, 2), at(18, 4)].map((t) => !!inside({ on: '18:00', off: '', days: ALL }, t)), [true, true, false]);
  const { l, r, real } = home(), base = { name: 'P', items: of('One', 'Two'), devices: ['a', 'b'] }; for (const [a, why] of [[{ on: '', days: ALL }, /start/], [{ on: '18:00', off: '18:00', days: ALL }, /same time/], [{ on: '18:00', off: '', days: [] }, /day/]]) assert.throws(() => l.save(Object.assign({}, base, { at: a })), why);
  const p = l.save(Object.assign({}, base, { at: eve })); await l.tick(T(17)); assert.strictEqual(l.on().length, 0); await l.tick(T(18)); assert.strictEqual(real.a.effect, 'One'); assert.strictEqual(l.run(p.id).until, T(22));
  await by('Nova', () => r.action('b', 'effect', 'Two')); await l.tick(T(22)); assert.deepStrictEqual([real.a.on, real.b.on, l.on().length], [false, false, 0], 'over: off, also the one that shows something else');
  await l.tick(T(18, 0, 6)); assert.strictEqual(l.on().length, 1, 'the next day again'); await l.stop(p.id); await l.tick(T(19, 0, 6)); assert.strictEqual(l.on().length, 0, 'stopped by hand: not again that evening');
  // played by hand before its time: from then on it keeps to its hours
  await l.play(p.id, at(17, 0, 7)); assert.strictEqual(l.run(p.id).until, 0); await l.tick(T(18, 0, 7)); assert.strictEqual(l.run(p.id).until, T(22, 0, 7)); l.handBack = async (ids) => ids.filter((x) => x === 'a'); await l.tick(T(22, 0, 7)); assert.deepStrictEqual([real.a.on, real.b.on], [true, false], 'a schedule has the first one now');
});
test('at the end of its hours the schedule that is going has the lights, also one that began before it', async () => {
  const { Automation } = require('../core/automation'), h = home(); store.load().automation = { scenes: [], schedules: [] }; const A = new Automation(h.r), s = A.saveScene({ name: 'Evening', actions: [{ deviceId: 'a', action: 'power', value: true }, { deviceId: 'a', action: 'color', value: '#ff0000' }] });
  A.saveSceneTimes(s.id, { on: '17:00', off: '23:00', days: [0, 1, 2, 3, 4, 5, 6] }); await h.l.play(h.l.save({ name: 'P', items: of('One', 'Two'), devices: ['a', 'b'] }).id);
  assert.deepStrictEqual(await A.handBack(['a', 'b'], new Date(2027, 0, 5, 22)), ['a']); assert.strictEqual(h.real.a.color, '#ff0000'); assert.deepStrictEqual(await A.handBack(['a', 'b'], new Date(2027, 0, 5, 23, 30)), []);
  // one that came by while it played, and has no time to go off
  const p = h.l.all()[0]; p.at = { on: '18:00', off: '22:00', days: [0, 1, 2, 3, 4, 5, 6] }; A.saveSceneTimes(s.id, { on: '21:00', off: '', days: [0, 1, 2, 3, 4, 5, 6] }); A.list().schedules.forEach((x) => { x.armedAt = 1; }); A.held = (x, ids) => h.l.held(x, ids); h.l.release = (m) => A.release(m); h.l.handBack = (ids, now) => A.handBack(ids, now);
  await h.l.play(p.id, new Date(2027, 0, 5, 19)); A.tick(new Date(2027, 0, 5, 21)); await new Promise((ok) => setTimeout(ok, 30)); assert.strictEqual(h.real.a.effect, 'One'); await h.l.tick(new Date(2027, 0, 5, 22).getTime()); assert.deepStrictEqual([h.real.a.color, h.real.a.effect, h.real.b.on], ['#ff0000', null, false]);
});
test('a turn that takes long is not done twice', async () => {
  const { l, r, real } = home(), p = l.save({ name: 'P', items: of('One', 'Two', 'Three'), devices: ['a'] }); await l.play(p.id); const was = r.refresh; r.refresh = async function (...a) { await new Promise((ok) => setTimeout(ok, 30)); return was.apply(this, a); };
  l.run(p.id).next = Date.now() - 1; await Promise.all([l.tick(), l.tick(), l.tick()]); assert.strictEqual(real.a.effect, 'Two');
});
test('five minutes for each effect: the playlists that were there already too, once', async () => {
  const { l } = home(), p = l.save({ name: 'P', items: of('One', 'Two'), devices: ['a'], seconds: 60 }), q = l.save({ name: 'Q', items: of('One', 'Two'), devices: ['b'] }); assert.strictEqual(q.seconds, 300);
  await l.play(p.id); const next = l.run(p.id).next; delete store.load().settings.listsFive; l.five(); assert.strictEqual(l.get(p.id).seconds, 300); assert.strictEqual(l.run(p.id).next, next + 240000, 'also the one that is on now');
  l.save(Object.assign({}, p, { seconds: 30 })); l.five(); assert.strictEqual(l.get(p.id).seconds, 30, 'as it was set after that');
});
// "I don't think the playlist is playing all the effects. I think it's glitched out on a couple. Can you make sure it actually is playing all the effects that I tapped on?" (31 December 2026)
test('one that a light misses is asked again until it plays, and has its whole time then; one that it won\'t start is passed over and named', async () => {
  const { l, r, real } = home(), a = r.adapters.nanoleaf, act = a.action, see = a.refresh; let deaf = false, wont = null, slow = null; a.tellsLook = 'its own app';
  a.refresh = async (d) => { if (deaf && d.id === 'a') throw new Error('timeout'); return see(d); }; a.action = async (d, x, v) => { if (deaf && d.id === 'a') throw new Error('timeout'); if (v === wont) throw new Error('The Nanoleaf didn\'t start "' + v + '"'); if (v === slow) { slow = null; setTimeout(() => act(d, x, v), 60); throw new Error('The Nanoleaf didn\'t start "' + v + '"'); } return act(d, x, v); };
  const p = l.save({ name: 'P', items: of('One', 'Two', 'Three'), devices: ['a'], seconds: 300 }), run = () => l.run(p.id), soon = () => { if (run().owed) run().owed.at = Date.now() - 1; return l.tick(); }; await l.play(p.id); assert.ok(!run().owed);
  // It doesn't answer when the next one is due: that one isn't skipped.
  deaf = true; await due(l, p.id); for (let n = 0; n < 5; n++) await soon(); await due(l, p.id); assert.strictEqual(real.a.effect, 'One'); assert.ok(run(), 'still in the playlist'); deaf = false; await soon(); assert.strictEqual(real.a.effect, 'Two'); assert.strictEqual(l.view()[0].on.item, 1);
  // It answers when it's asked how it is, but not to the effect: again, and its time counts from then.
  a.action = ((was) => async (d, x, v) => { if (v === 'Three' && !real.a.tried) { real.a.tried = true; throw new Error('timeout'); } return was(d, x, v); })(a.action);
  await due(l, p.id); assert.strictEqual(real.a.effect, 'Two'); assert.ok(run().owed); run().next -= 200000; await soon(); assert.strictEqual(real.a.effect, 'Three'); assert.ok(!run().owed && run().next - Date.now() > 295000);
  // One it says it didn't start, and plays a moment later all the same: that isn't somebody else's doing.
  slow = 'One'; await due(l, p.id); await new Promise((ok) => setTimeout(ok, 120)); await r.refresh(r.get('a'), true); await soon(); assert.strictEqual(real.a.effect, 'One'); assert.ok(run() && !run().owed, 'it goes on');
  wont = 'Two'; await due(l, p.id); for (let n = 0; n < 3 && l.run(p.id).owed; n++) await soon(); assert.deepStrictEqual(l.view()[0].on.wont, ['Two']); await l.tick(); assert.strictEqual(real.a.effect, 'Three', 'on to the next'); wont = null;
  await due(l, p.id); await due(l, p.id); assert.strictEqual(real.a.effect, 'Two'); assert.deepStrictEqual(l.view()[0].on.wont, [], 'and it plays now');
  real.a.effect = 'My Christmas'; await new Promise((ok) => setTimeout(ok, 40)); await r.refresh(r.get('a'), true); assert.strictEqual(l.view()[0].on, null, 'picked in its own app: it stays that way');
});
// "These should have turned off with my schedule, right? I did change the effect before it ended" (2 January 2027)
test('at the end of its hours its lights go off, whatever they were given since', async () => {
  const ALL = [0, 1, 2, 3, 4, 5, 6], T = (h, m, d) => new Date(2027, 0, d || 5, h, m || 0).getTime(), hand = (r, id, a, v) => by('the hub tablet', () => r.action(id, a, v));
  const mk = async (o) => { const h = home(), p = h.l.save(Object.assign({ name: 'P', items: of('One', 'Two', 'Three'), devices: ['a', 'b'], at: { on: '18:00', off: '22:00', days: ALL } }, o)); await h.l.tick(T(18)); assert.ok(h.real.a.on && h.real.b.on); return Object.assign(h, { p, lit: () => [h.real.a.on, h.real.b.on] }); };
  // another effect, a colour, another brightness; both of them, so that nothing of the playlist is left
  for (const [what, v] of [['effect', 'Two'], ['color', '#ffc58f']]) { const h = await mk(); await hand(h.r, 'a', what, v); await hand(h.r, 'b', what, v); assert.strictEqual(h.l.view()[0].on, null, 'it has stopped changing'); await h.l.tick(T(21, 59)); assert.deepStrictEqual(h.lit(), [true, true]); await h.l.tick(T(22)); assert.deepStrictEqual(h.lit(), [false, false], what); assert.strictEqual(h.l.ends().length, 0);
    await hand(h.r, 'a', 'effect', 'One'); await h.l.tick(T(22, 1)); await h.l.tick(T(23)); assert.deepStrictEqual(h.lit(), [true, false], 'switched on after that: it stays on'); await h.l.tick(T(18, 0, 6)); assert.ok(h.l.view()[0].on, 'and the next evening it plays again'); await h.l.tick(T(22, 0, 6)); assert.deepStrictEqual(h.lit(), [false, false]); }
  // picked in its own app, where the hub only sees it
  let h = await mk(); h.r.adapters.nanoleaf.tellsLook = 'its own app'; await h.r.refresh(h.r.get('a')); h.real.a.effect = 'Three'; await new Promise((ok) => setTimeout(ok, 40)); await h.r.refresh(h.r.get('a')); assert.deepStrictEqual(h.l.view()[0].on.devices, ['b']); await h.l.tick(T(22)); assert.deepStrictEqual(h.lit(), [false, false]);
  // stopped by hand: what plays stays, until the end of its hours
  h = await mk(); await h.l.stop(h.p.id); await hand(h.r, 'a', 'effect', 'Three'); await h.l.tick(T(21)); assert.deepStrictEqual(h.lit(), [true, true]); await h.l.tick(T(22)); assert.deepStrictEqual(h.lit(), [false, false]);
  // other hours while it's on: those count
  h = await mk(); await hand(h.r, 'a', 'effect', 'Two'); const now = new Date(), two = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), until = new Date(now.getTime() + 3 * 3600000); h.l.save(Object.assign({}, h.p, { at: { on: two(new Date(now - 3600000)), off: two(until), days: ALL } })); assert.ok(Math.abs(h.l.ends()[0].until - until) < 61000); assert.deepStrictEqual(h.l.ends()[0].lights.slice().sort(), ['a', 'b']);
  // played by hand, without hours: nothing goes off by itself
  h = home(); const q = h.l.save({ name: 'Q', items: of('One', 'Two'), devices: ['a'] }); await h.l.play(q.id, new Date(T(18))); await hand(h.r, 'a', 'effect', 'Two'); await h.l.tick(T(23)); assert.ok(h.real.a.on); assert.strictEqual(h.l.ends().length, 0);
});
test('but not one that was switched off and on again, nor one that a schedule or another playlist has by then', async () => {
  const { Automation } = require('../core/automation'), ALL = [0, 1, 2, 3, 4, 5, 6], at = (h, m) => new Date(2027, 0, 5, h, m || 0), T = (h, m) => at(h, m).getTime(), hand = (r, id, a, v) => by('the hub tablet', () => r.action(id, a, v)), wait = () => new Promise((ok) => setTimeout(ok, 30));
  const mk = async (on, off, more) => { const h = home(); store.load().automation = { scenes: [], schedules: [] }; const A = h.A = new Automation(h.r); A.held = (x, ids) => h.l.held(x, ids); h.l.release = (m) => A.release(m); h.l.handBack = (i, n) => A.handBack(i, n); h.l.going = (i, n) => A.going(i, n); h.l.dark = (i, n) => A.dark(i, n);
    if (on) { const s = h.s = A.saveScene({ name: 'Red', actions: [{ deviceId: 'a', action: 'power', value: true }, { deviceId: 'a', action: 'color', value: '#ff0000' }] }); A.saveSceneTimes(s.id, { on, off, days: ALL }); A.list().schedules.forEach((x) => { x.armedAt = 1; }); }
    h.p = h.l.save({ name: 'P', items: of('One', 'Two', 'Three'), devices: ['a', 'b'], at: { on: '18:00', off: '22:00', days: ALL } }); await h.l.tick(T(18)); return h; };
  let h = await mk(); await hand(h.r, 'a', 'power', false); await hand(h.r, 'a', 'power', true); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [true, false], 'off and on again by hand');
  h = await mk(); await hand(h.r, 'a', 'effect', 'Two'); h.r.lookAt.a -= 60000; h.real.a.on = false; await h.r.refresh(h.r.get('a')); h.real.a.on = true; await h.r.refresh(h.r.get('a')); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [true, false], 'off and on again at the light itself');
  // a schedule that goes on until one: the light stays as it was picked, and goes off with that one
  h = await mk('17:00', '23:00'); await hand(h.r, 'a', 'effect', 'Two'); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.a.effect, h.real.b.on], [true, 'Two', false]); h.A.tick(at(23)); await wait(); assert.strictEqual(h.real.a.on, false);
  // one that came by after the effect was changed has it from then on, also without an end of its own
  h = await mk('21:00', ''); await hand(h.r, 'a', 'effect', 'Two'); h.A.tick(at(21)); await wait(); assert.strictEqual(h.real.a.color, '#ff0000'); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [true, false]);
  // another playlist, played by hand
  h = await mk(); const q = h.l.save({ name: 'Q', items: of('Two', 'One'), devices: ['a'] }); await h.l.play(q.id, at(20)); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [true, false]); assert.ok(h.l.run(q.id));
  // deleted: nothing of it is left
  h = await mk(); await hand(h.r, 'a', 'effect', 'Two'); await h.l.remove(h.p.id); assert.strictEqual(h.l.ends().length, 0); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [true, true]);
});
test('the hub started again between the change and the end, or just at the end, and a light that doesn\'t answer then', async () => {
  const { Automation } = require('../core/automation'), ALL = [0, 1, 2, 3, 4, 5, 6], at = (h, m) => new Date(2027, 0, 5, h, m || 0), T = (h, m) => at(h, m).getTime(), hand = (r, id, a, v) => by('the hub tablet', () => r.action(id, a, v));
  const again = (h) => { store.load().lightListsEnds = JSON.parse(JSON.stringify(h.l.ends())); store.load().lightListsOn = JSON.parse(JSON.stringify(h.l.on())); h.r.removeAllListeners('change'); h.r.removeAllListeners('lightOff'); h.r.lookAt = {}; h.r.lookSeen = {}; h.l = new LightLists(store, h.r); };
  const mk = async () => { const h = home(); h.p = h.l.save({ name: 'P', items: of('One', 'Two', 'Three'), devices: ['a', 'b'], at: { on: '18:00', off: '22:00', days: ALL } }); await h.l.tick(T(18)); return h; };
  let h = await mk(); await hand(h.r, 'a', 'effect', 'Two'); again(h); await h.l.tick(T(21, 59)); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on, h.l.ends().length], [false, false, 0], 'changed, started again, over');
  h = await mk(); again(h); await hand(h.r, 'a', 'effect', 'Two'); assert.deepStrictEqual(h.l.view()[0].on.devices, ['b'], 'changed just after it: no longer the playlist\'s'); await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [false, false]);
  h = await mk(); await hand(h.r, 'a', 'color', '#00ff00'); again(h); await h.l.tick(T(22, 3)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [false, false], 'its time went by while the hub was starting');
  h = await mk(); await hand(h.r, 'a', 'effect', 'Two'); again(h); await h.l.tick(T(24, 30)); assert.deepStrictEqual([h.real.a.on, h.real.b.on, h.l.ends().length, h.l.on().length], [true, true, 0, 0], 'hours later: too late to do anything about it');
  // No answer at the end: told again until it does.
  h = await mk(); store.load().automation = { scenes: [], schedules: [] }; const A = new Automation(h.r), a = h.r.adapters.nanoleaf, act = a.action; h.l.dark = (i, n) => A.dark(i, n); await hand(h.r, 'a', 'effect', 'Two'); let deaf = true; a.action = async (d, x, v) => { if (deaf && d.id === 'a') throw new Error('timeout'); return act(d, x, v); };
  await h.l.tick(T(22)); assert.deepStrictEqual([h.real.a.on, h.real.b.on], [true, false]); deaf = false; await A._keep(Date.now() + 16000); assert.strictEqual(h.real.a.on, false);
});
