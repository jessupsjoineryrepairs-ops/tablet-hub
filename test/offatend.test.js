'use strict';
// "These should have turned off with my schedule, right? I did change the effect before it ended" (2 January 2027). The lights of a schedule go off at its end, whatever they show by then, and stay off.
// (Playlists with hours: test/lightlists.test.js. The panels themselves: test/nanoreal.test.js.)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-end-')); process.env.HUB_SCENE_AGAIN_MS = '10'; process.env.HUB_SCENE_SOON_MS = '60'; process.env.HUB_OWN_LOOK_MS = '400';
const store = require('../core/store'), { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), { Automation } = require('../core/automation'), Plan = require('../core/lightplan'), { by } = require('../core/bywhom');
const ALL = [0, 1, 2, 3, 4, 5, 6], EFF = ['One', 'Two', 'Three'].map((n) => ({ id: n, name: n })), at = (h, m, d) => new Date(2027, 0, d || 2, h, m || 0), wait = (ms) => new Promise((ok) => setTimeout(ok, ms || 30));
function home(ids) {
  const real = {}, sent = [], slow = {}, adapter = { name: 'nanoleaf', paints: true, tellsLook: 'its own app', async refresh(d) { d.state = Object.assign({}, d.state, { brightness: 50 }, real[d.id], { effects: EFF }); },
    async action(d, a, v) { const r = real[d.id]; if (a === 'paint') { a = 'color'; v = v.color; } sent.push(d.id + ' ' + a + ' ' + v); if (slow[a]) await wait(slow[a]); if (a === 'power') r.on = v; if (a === 'effect') { r.on = true; r.effect = v; r.color = null; } if (a === 'color') { r.on = true; r.effect = null; r.color = v; } if (a === 'brightness') { r.on = true; r.brightness = v; } } };
  Object.assign(store.load(), { devices: {}, automation: { scenes: [], schedules: [] } }); const r = new Registry({ nanoleaf: adapter }); r.fx = new Fx(r, null);
  for (const id of ids || ['a', 'b']) { real[id] = { on: false }; r.upsert({ id, adapter: 'nanoleaf', kind: 'light', name: 'Light ' + id, ip: '127.0.0.1', caps: ['onoff', 'brightness', 'color', 'effects'], config: { token: 't' } }); Object.assign(r.get(id), { online: true, state: { on: false, brightness: 50, effects: EFF } }); }
  const A = new Automation(r), go = async (t) => { A.tick(t); await wait(); }, hand = (id, a, v) => by('the hub tablet', () => r.action(id, a, v)), lit = () => Object.keys(real).filter((id) => real[id].on).join('');
  const plan = async (name, l, on, off, days, now, id) => { const had = A.list().schedules.slice(), p = await Plan.save(r, A, { id, name, lights: l, on, off, days }, now || at(9)); A.list().schedules.forEach((x) => { if (id || !had.includes(x)) x.armedAt = (now || at(9)).getTime(); }); return p.scene; };
  return { r, A, real, sent, slow, go, hand, lit, plan };
}
const both = [{ id: 'a', effect: 'One', bright: 50 }, { id: 'b', effect: 'One', bright: 50 }];

test('another effect, a colour or another brightness, hours before or a minute before: they go off at the end and stay off', async () => {
  for (const when of [at(21), at(22, 59)]) for (const [what, v] of [['effect', 'Two'], ['color', '#ffc58f'], ['brightness', 20]]) {
    const h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.go(at(18)); assert.strictEqual(h.lit(), 'ab');
    await h.go(when); await h.hand('a', what, v); await h.go(at(22, 59)); assert.strictEqual(h.lit(), 'ab'); await h.go(at(23)); assert.strictEqual(h.lit(), '', what); for (const m of [1, 2, 5, 20]) await h.go(at(23, m)); assert.strictEqual(h.lit(), '');
    await h.hand('a', 'effect', 'Three'); await h.go(at(23, 30)); assert.strictEqual(h.lit(), 'a', 'switched on after that: it stays on');
  }
});
test('an effect, or a dimming, that was still on its way at the end doesn\'t bring it back', async () => {
  let h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.go(at(18)); h.slow.power = 25; const p = h.hand('a', 'effect', 'fx:lava'); await wait(5); const q = by('the schedule', () => h.r.action('a', 'power', false)); await p; await q; await wait(60); assert.strictEqual(h.r.fx.current('a'), null, 'the hub sends it no more colours'); assert.strictEqual(h.r.get('a').state.on, false);
  h = home(); await h.hand('a', 'effect', 'One'); h.slow.brightness = 40; const d = h.hand('a', 'brightness', 20); await wait(5); await h.hand('a', 'power', false); await d; assert.strictEqual(h.r.get('a').state.on, false); assert.strictEqual(h.r.get('a')._want, null, 'and nobody checks the dimming');
});
test('one that is on again by itself just after the end is switched off again, and not taken for somebody\'s choice', async () => {
  const h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.go(at(18)); await h.hand('a', 'effect', 'Two'); await h.go(at(23)); assert.strictEqual(h.lit(), ''); h.real.a.on = true; await h.r.refresh(h.r.get('a')); await wait(150); assert.strictEqual(h.lit(), '');
  await h.hand('a', 'power', true); await wait(150); await h.go(at(23, 2)); assert.strictEqual(h.lit(), 'a', 'switched on by somebody: that stays');
});
test('the hub started again between the change and the end, or was starting at the end', async () => {
  for (const back of [at(22, 50), at(23, 2), at(23, 20)]) {
    const h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.go(at(18)); await h.hand('a', 'effect', 'Two'); await h.hand('b', 'color', '#00ff00');
    h.r.lookAt = {}; h.r.lookSeen = {}; h.r.removeAllListeners(); const B = new Automation(h.r); for (const t of [back, at(23, 21)]) { B.tick(t); await wait(); } assert.strictEqual(h.lit(), '');
  }
});
test('two schedules: one that is still going keeps its lights, one that keeps them off doesn\'t leave them on', async () => {
  let h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.plan('Late', [{ id: 'a', effect: 'Three' }], '22:00', '01:00', ALL, at(9, 5)); await h.go(at(18)); await h.go(at(22)); await h.hand('a', 'effect', 'Two'); await h.hand('b', 'effect', 'Two'); await h.go(at(23)); assert.deepStrictEqual([h.lit(), h.real.a.effect], ['a', 'Two']); await h.go(at(1, 0, 3)); assert.strictEqual(h.lit(), '');
  // "Night" keeps a off and has b on, and was saved later. Somebody gave a another effect after it had begun: at eleven it goes off.
  h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.plan('Night', [{ id: 'a', off: true }, { id: 'b', effect: 'Three' }], '22:00', '06:00', ALL, at(9, 5)); await h.go(at(18)); await h.go(at(22)); assert.strictEqual(h.lit(), 'b'); await h.hand('a', 'effect', 'Two'); await h.go(at(23)); assert.strictEqual(h.lit(), 'b'); await h.go(at(6, 0, 3)); assert.strictEqual(h.lit(), '');
});
test('just for once, and changed while it is on: it still ends, and doesn\'t come on the next day', async () => {
  const h = home(), s = await h.plan('Once', both, '18:00', '23:00', []); await h.go(at(18)); assert.strictEqual(h.lit(), 'ab'); await h.plan('Once', [{ id: 'a', effect: 'Two' }, both[1]], '18:00', '23:00', [], at(21), s.id); await wait(); assert.strictEqual(h.real.a.effect, 'Two');
  await h.go(at(23)); assert.strictEqual(h.lit(), ''); for (const t of [at(18, 0, 3), at(23, 0, 3)]) await h.go(t); assert.strictEqual(h.lit(), '');
});
// "The nanoleaf triangles came back on" (3 January 2027): the hub had just started again for an update, as it does after every change.
test('off before the hub starts again is off after it, however it was switched off; nothing is sent to a light that hasn\'t said it is on', async () => {
  const { LightLists } = require('../core/lightlists'), { full } = require('../core/fx');
  // what server.js does at a start; the light answers after a while
  const boot = async (h, late) => { const a = h.r.adapters, gone = h.r.fx; gone.running.clear(); clearInterval(gone.timer); store.load().devices = Object.fromEntries(h.r.list().map((d) => [d.id, { adapter: d.adapter, kind: 'light', ip: d.ip, name: d.name, caps: d.caps, config: d.config }])); const R = h.r2 = new Registry(a); R.fx = new Fx(R, null); h.sent.length = 0;
    const B = new Automation(R), l = new LightLists(store, R); B.held = (s, i) => l.held(s, i); l.release = (m) => B.release(m); l.handBack = (i, n) => B.handBack(i, n); l.going = (i, n) => B.going(i, n); l.dark = (i, n) => B.dark(i, n); l.born = Date.now() - 60000;
    for (const t of [late, new Date(late.getTime() + 20000)]) { B.tick(t); await l.tick(t.getTime()); R.fx.restore(); await wait(250); } assert.deepStrictEqual(h.sent.filter((x) => !/power false/.test(x)), [], 'before they have answered');
    for (const d of R.list()) await R.refresh(d); for (const m of [1, 5, 12]) { const t = new Date(late.getTime() + m * 60000); B.tick(t); await l.tick(t.getTime()); await wait(120); } for (const d of R.list()) await R.fx.stop(d.id); };
  const ons = (h) => h.sent.filter((x) => !/power false/.test(x));
  for (const fx of ['Two', 'fx:lava']) {
    // by a schedule at its end, with the effect changed before it
    let h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.go(at(18)); await h.hand('a', 'effect', fx); await h.go(at(23)); assert.strictEqual(h.lit(), ''); await boot(h, at(23, 16)); assert.deepStrictEqual([h.lit(), ons(h)], ['', []], 'schedule, ' + fx);
    // by hand, during the hours of the schedule
    h = home(); await h.plan('Evening', both, '18:00', '23:00', ALL); await h.go(at(18)); await h.hand('a', 'effect', fx); await h.hand('a', 'power', false); await h.hand('b', 'power', false); await boot(h, at(21)); assert.deepStrictEqual([h.lit(), ons(h)], ['', []], 'by hand, ' + fx);
    // at the light itself, where the hub only sees it; its effect is still written down as one that plays
    h = home(); await h.hand('a', 'effect', fx); store.load().settings.fxRunning = /^fx/.test(fx) ? { a: fx.slice(3) } : {}; h.r.fx.running.clear(); h.real.a.on = false; await boot(h, at(21)); assert.deepStrictEqual([h.lit(), ons(h)], ['', []], 'its own button, ' + full(fx)); store.load().settings.fxRunning = {};
    // in the middle of a playlist, and one that was over
    h = home(); let l = new LightLists(store, h.r); store.load().lightLists = []; store.load().lightListsOn = []; store.load().lightListsEnds = []; const p = l.save({ name: 'P', items: EFF.map((e) => ({ id: e.id, name: e.id })), devices: ['a', 'b'], at: { on: '18:00', off: '22:00', days: ALL } }); await l.tick(at(18).getTime());
    await h.hand('a', 'effect', fx); await h.hand('a', 'power', false); h.real.b.on = false; l.run(p.id).next = 1; h.r.removeAllListeners(); await boot(h, at(21)); assert.deepStrictEqual([h.lit(), ons(h)], ['', []], 'playlist, ' + fx); store.load().lightListsOn = []; store.load().lightListsEnds = [];
  }
});
