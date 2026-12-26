'use strict';
// A light schedule made on one page: every light its own look, with a name and times.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-'));
process.env.HUB_SCENE_AGAIN_MS = '10';
const { Automation } = require('../core/automation'), P = require('../core/lightplan');

const light = (id, state) => ({ id, name: id, kind: 'light', caps: ['onoff', 'brightness', 'color', 'effects'], state });
const devs = { strip: light('strip', { on: true, brightness: 60, color: '#0000ff' }), nano: light('nano', { on: true, brightness: 30, effect: 'Forest' }), lamp: Object.assign(light('lamp', { on: false }), { caps: ['onoff'] }), pump: { id: 'pump', name: 'pump', kind: 'climate', caps: ['climate'], state: { on: false } } };
const did = [];
const registry = { get: (id) => devs[id], list: () => Object.values(devs), action: async (id, action, value) => {
  did.push([id, action, value].join(' ')); const s = devs[id].state;
  if (action === 'power') s.on = value; if (action === 'brightness') s.brightness = value; if (action === 'color') { s.color = value; delete s.effect; } if (action === 'effect') { s.effect = value; delete s.color; } return { ok: true };
} };
const A = new Automation(registry), times = () => A.list().schedules.filter((x) => x.enabled).map((x) => x.name + ' ' + x.time + ' ' + x.days.join('')).sort();
const soon = () => new Promise((r) => setTimeout(r, 30)), morning = new Date(2026, 11, 24, 9, 0); // a Thursday
const lights = [{ id: 'strip', bright: 45, effect: 'tapo:fire' }, { id: 'nano', bright: 80, color: '#FF0000' }, { id: 'lamp' }, { id: 'pump' }, { id: 'nobody' }];

test('saved as one: each light its own look, on and off, no button on the home page', async () => {
  const r = await P.save(registry, A, { name: ' Evening ', lights, on: '18:15', off: '22:30', days: [1, 2, 3, 4, 5] }, morning);
  assert.deepStrictEqual(r.scene.actions.map((x) => [x.deviceId, x.action, x.value].join(' ')), ['strip power true', 'strip brightness 45', 'strip effect tapo:fire', 'nano power true', 'nano brightness 80', 'nano color #ff0000', 'lamp power true']);
  assert.deepStrictEqual([r.scene.name, r.scene.home, r.live, times()], ['Evening', false, false, ['Evening off 22:30 12345', 'Evening on 18:15 12345']]);
  assert.strictEqual(did.length, 0, 'the lights are left alone in the morning');
});

test('what doesn\'t work is said, and nothing is changed', async () => {
  const was = JSON.stringify(A.list()), no = (b, m) => assert.rejects(P.save(registry, A, b, morning), m);
  await no({ name: '', lights }, /name/); await no({ name: 'X', lights: [{ id: 'pump' }] }, /one light/); await no({ name: 'evening', lights }, /already one called/);
  await no({ name: 'X', lights, on: '25:00' }, /07:30/); await no({ name: 'X', lights: [{ id: 'lamp', off: true }], off: '22:00' }, /stay off/); await no({ id: 'gone', name: 'X', lights }, /deleted/);
  assert.strictEqual(JSON.stringify(A.list()), was);
});

test('changed: other devices stay, the one that switches it off follows, and it can be renamed', async () => {
  const s = A.saveScene({ name: 'Glow', actions: [{ deviceId: 'pump', action: 'power', value: true }, { deviceId: 'strip', action: 'power', value: true }, { deviceId: 'strip', action: 'effect', value: 'a' }, { deviceId: 'nano', action: 'power', value: true }] });
  A.saveScene({ name: 'Glow off', actions: ['pump', 'strip', 'nano'].map((deviceId) => ({ deviceId, action: 'power', value: false })) });
  await P.save(registry, A, { id: s.id, name: 'Christmas', lights: [{ id: 'strip', color: '#00ff00' }, { id: 'lamp' }], on: '18:00', off: '23:00', days: [0, 1, 2, 3, 4, 5, 6] }, morning);
  assert.deepStrictEqual(s.actions.map((x) => x.deviceId + ' ' + x.action), ['pump power', 'strip power', 'strip color', 'lamp power']);
  const off = A.scene('Christmas off'); assert.deepStrictEqual(off.actions.map((x) => x.deviceId + ' ' + x.value), ['pump false', 'strip false', 'lamp false']);
  assert.ok(s.home === undefined && times().includes('Christmas on 18:00 0123456') && times().includes('Christmas off 23:00 0123456'));
  await P.save(registry, A, { id: s.id, name: 'Christmas', lights: [{ id: 'strip', color: '#00ff00' }], on: '', off: '', days: [] }, morning);
  assert.ok(!times().some((x) => /Christmas/.test(x)), 'only when it\'s tapped');
});

test('an old light timer becomes one of these', async () => {
  const old = A.saveSchedule({ name: 'Lamp on', time: '19:00', days: [6], steps: [{ deviceId: 'lamp', action: 'power', value: true }] });
  await P.save(registry, A, { schedule: old.id, name: 'Lamp', lights: [{ id: 'lamp' }], on: '19:00', off: '', days: [6] }, morning);
  assert.ok(!A.list().schedules.some((x) => x.id === old.id) && times().includes('Lamp on 19:00 6'));
});

test('saved between its times it comes on at once', async () => {
  const at = (h, m, d) => new Date(2026, 11, d || 24, h, m);
  assert.deepStrictEqual([P.inside('18:00', '23:00', [4], at(18, 0)), P.inside('18:00', '23:00', [4], at(23, 0)), P.inside('18:00', '23:00', [5], at(20, 0)), P.inside('18:00', '01:00', [4], at(0, 30, 25)), P.inside('18:00', '01:00', [5], at(0, 30, 25)), P.inside('18:00', '', [4], at(20, 0)), P.inside('18:00', '23:00', [], at(20, 0))], [true, false, false, true, false, false, false]);
  did.length = 0; const r = await P.save(registry, A, { name: 'Now', lights: [{ id: 'nano', color: '#112233' }], on: '18:00', off: '23:00', days: [4] }, at(20, 0)); await soon();
  assert.ok(r.live && did.includes('nano color #112233'));
});

test('tried on the real lights: only what changed is sent, and all of it is put back', async () => {
  Object.assign(devs.strip, { state: { on: true, brightness: 60, color: '#0000ff' } }); devs.nano.state = { on: true, brightness: 30, effect: 'Forest' }; devs.lamp.state = { on: false }; did.length = 0;
  await P.tryOn(registry, A, [{ id: 'strip', bright: 45, effect: 'tapo:fire' }, { id: 'lamp' }]);
  assert.deepStrictEqual(did.splice(0).sort(), ['lamp power true', 'strip brightness 45', 'strip effect tapo:fire', 'strip power true']);
  await P.tryOn(registry, A, [{ id: 'strip', bright: 20, effect: 'tapo:fire' }, { id: 'nano', color: '#ff0000' }]);
  assert.deepStrictEqual(did.splice(0).sort(), ['lamp power false', 'nano color #ff0000', 'nano power true', 'strip brightness 20']);
  await P.end(registry);
  assert.deepStrictEqual([devs.strip.state, devs.nano.state, devs.lamp.state], [{ on: true, brightness: 60, color: '#0000ff' }, { on: true, brightness: 30, effect: 'Forest' }, { on: false }]);
  did.length = 0; await P.end(registry); assert.strictEqual(did.length, 0, 'once');
  // Tried, and then saved in the morning: back to how it was, and not left on.
  await P.tryOn(registry, A, [{ id: 'lamp' }]); assert.ok(devs.lamp.state.on);
  await P.save(registry, A, { name: 'Later', lights: [{ id: 'lamp' }], on: '18:00', off: '23:00', days: [4] }, morning); await soon(); assert.ok(!devs.lamp.state.on);
});

test('an effect that runs along a strip is remembered as that effect, not as one colour', () => {
  devs.strip.state = { on: true, brightness: 60, color: '#ff0000', effect: 'tapo:fire' };
  assert.deepStrictEqual(A.capture(['strip']).map((x) => x.action + ' ' + x.value), ['power true', 'brightness 60', 'effect tapo:fire']);
});

test('two schedules want the same strip at the same time: the one saved last has it, also when the other one goes off', async () => {
  for (const x of A.list().scenes.slice()) A.deleteScene(x.id);
  const all = [0, 1, 2, 3, 4, 5, 6], at = (h, m) => new Date(2026, 11, 26, h, m || 0, 5), run = async (d) => { did.length = 0; A.tick(d); await soon(); return did.slice(); }, old = Date.now;
  const save = async (after, b) => { Date.now = () => +new Date(2026, 11, 20) + after; try { return await P.save(registry, A, b, morning); } finally { Date.now = old; } };
  const tide = await save(5000, { name: 'Sea', lights: [{ id: 'strip', bright: 50, effect: 'tapo:tide' }], on: '18:00', off: '23:00', days: all });
  const xmas = await save(9000, { name: 'Xmas', lights: [{ id: 'strip', bright: 90, effect: 'tapo:candycane' }, { id: 'nano', bright: 90, color: '#ff0000' }], on: '18:00', off: '22:00', days: all });
  assert.deepStrictEqual([tide.over, xmas.over], [[], ['Sea']]);
  const again = await save(20000, { id: tide.scene.id, name: 'Sea', lights: [{ id: 'strip', bright: 50, effect: 'tapo:tide' }], on: '18:00', off: '23:00', days: all }); assert.deepStrictEqual(again.over, ['Xmas']);
  Date.now = () => +at(18); try {
    const l = await run(at(18)); assert.ok(l.includes('strip effect tapo:tide') && !l.includes('strip effect tapo:candycane') && l.includes('nano color #ff0000'), l.join());
    assert.deepStrictEqual([tide.scene.on, xmas.scene.on], [true, true]);
    assert.deepStrictEqual(await run(at(22)), ['nano power false']); assert.deepStrictEqual(await run(at(23)), ['strip power false']);
  } finally { Date.now = old; }
});

test('a light that plays something else than its schedule says is told again; whoever changes it later goes first', async () => {
  const at0 = Date.now(), effects = () => did.filter((x) => /strip effect/.test(x)).length, keep = async (secs) => { await A._keep(at0 + secs * 1000); await soon(); };
  const was = registry.action, looked = async (id, a, v, o) => { if (a !== 'brightness') (registry.lookAt = registry.lookAt || {})[id] = Date.now(); if (a === 'brightness' && registry.dim) throw new Error('no'); if (registry.dead) throw new Error('not answering'); return was(id, a, v, o); };
  let hub = null; registry.fx = { current: (id) => (id === 'strip' ? hub : null), isFx: () => true }; registry.action = looked;
  try {
    const r = await P.save(registry, A, { name: 'Bay', lights: [{ id: 'strip', bright: 50, effect: 'tapo:tide' }], on: '18:00', off: '23:00', days: [1] }, morning);
    did.length = 0; registry.dim = true; await A.runScene(r.scene.id); registry.dim = false; assert.strictEqual(effects(), 1, 'not dimmed, but it has its effect');
    await keep(20); assert.strictEqual(effects(), 2, 'and it is dimmed after all'); await keep(40); assert.strictEqual(effects(), 2);
    hub = 'tapo:tide'; await keep(60); assert.strictEqual(effects(), 2, 'as it should be'); hub = 'fx:candy'; await keep(80); assert.strictEqual(effects(), 3, 'the candy canes give way');
    await new Promise((ok) => setTimeout(ok, 5)); await looked('strip', 'effect', 'fx:candy'); await keep(120); assert.strictEqual(effects(), 4, 'picked by hand: it stays'); assert.strictEqual(A.watched.size, 0);
    did.length = 0; registry.dead = true; await A.runScene(r.scene.id); registry.dead = false; hub = null; assert.strictEqual(effects(), 0); await keep(30); assert.strictEqual(effects(), 1, 'it answers again');
  } finally { registry.action = was; delete registry.fx; delete registry.lookAt; }
});

test('switched off: it stays off, also when it was still being switched on, and one that missed it is told again', async () => {
  const at0 = Date.now(), was = registry.action, keep = async (secs) => { await A._keep(at0 + secs * 1000); await soon(); }; let deaf = false, slow = 0;
  registry.action = async (id, a, v, o) => { if (a !== 'brightness') (registry.lookAt = registry.lookAt || {})[id] = Math.max(Date.now(), (registry.lookAt[id] || 0) + 1); if (id === 'strip' && a === 'power' && v && slow) await new Promise((r) => setTimeout(r, slow)); if (deaf && id === 'strip') throw new Error('no answer'); return was(id, a, v, o); };
  try {
    const { scene } = await P.save(registry, A, { name: 'Cove', lights: [{ id: 'strip', bright: 50, effect: 'tapo:tide' }, { id: 'nano', bright: 50, color: '#0000ff' }], on: '18:00', off: '23:00', days: [1] }, morning);
    slow = 60; did.length = 0; const on = A.runScene(scene.id); await new Promise((r) => setTimeout(r, 15)); slow = 0; const off = A.sceneOff(scene.id); await on; await off;
    assert.ok(!did.some((x) => /strip (effect|brightness)/.test(x)), did.join()); assert.strictEqual(devs.nano.state.on, false);
    devs.strip.state.on = true; await keep(20); assert.strictEqual(devs.strip.state.on, false, 'still on: told again'); await keep(40); assert.strictEqual(A.watched.size, 0);
    devs.strip.state.on = true; await keep(60); assert.strictEqual(devs.strip.state.on, true, 'switched on after that: it stays on');
    deaf = true; const r = await A.sceneOff(scene.id); assert.deepStrictEqual([r.ok, r.failed.map((x) => x.device), scene.said], [false, ['strip'], 'strip: no answer']);
    await keep(20); await keep(40); await keep(60); await keep(80); deaf = false; assert.strictEqual(devs.strip.state.on, true); await keep(100); assert.deepStrictEqual([devs.strip.state.on, scene.said], [false, undefined]);
    // One that is called "... off", made before the strip was in it.
    A.saveScene({ name: 'Cove off', actions: [{ deviceId: 'nano', action: 'power', value: false }] }); devs.strip.state.on = devs.nano.state.on = true;
    await A.sceneOff(scene.id); assert.deepStrictEqual([devs.strip.state.on, devs.nano.state.on], [false, false]);
  } finally { registry.action = was; delete registry.lookAt; }
});

test('deleted while it is on: its lights go off and don\'t begin with its effect again; others stay', async () => {
  for (const id of ['strip', 'nano', 'lamp']) devs[id].config = {};
  const s = A.saveScene({ name: 'Glow two', actions: [{ deviceId: 'strip', action: 'power', value: true }, { deviceId: 'strip', action: 'effect', value: 'fx:noel' }, { deviceId: 'pump', action: 'power', value: true }] });
  A.saveScene({ name: 'Glow two off', actions: [{ deviceId: 'strip', action: 'power', value: false }] }); A.saveSceneTimes(s.id, { on: '18:00', off: '23:00', days: [0, 1, 2, 3, 4, 5, 6] });
  await A.runScene(s.id); devs.strip.config.lastFx = 'fx:noel'; devs.nano.state.on = true; did.length = 0;
  A.deleteScene(s.id); await A.gone;
  assert.deepStrictEqual([did, devs.strip.state.on, devs.nano.state.on, devs.strip.config.lastFx], [['strip power false'], false, true, null]);
  assert.ok(!A.scene('Glow two') && !A.scene('Glow two off') && !times().some((x) => /Glow two/.test(x)), 'its times and the one that switches it off are gone too');
  // Not on: the lights are nobody's business.
  const t = A.saveScene({ name: 'Three', actions: [{ deviceId: 'nano', action: 'power', value: true }, { deviceId: 'nano', action: 'effect', value: 'Forest' }] }); devs.nano.state.effect = 'Ocean'; did.length = 0;
  A.deleteScene(t.id); await A.gone; assert.deepStrictEqual(did, []);
});

test('the Christmas glow that was deleted earlier: what it left on goes off, once', async () => {
  const store = require('../core/store'), X = require('../core/christmas'), db = store.load(); db.settings.christmasV1 = true;
  devs.strip.state = { on: true, effect: 'fx:noel' }; devs.nano.state = { on: true, effect: 'Forest' }; devs.lamp.config = { lastFx: 'fx:snow' }; did.length = 0;
  await X.leftOver(store, registry, A); assert.deepStrictEqual([did, devs.nano.state.on, devs.lamp.config.lastFx], [['strip power false'], true, null]);
  devs.strip.state = { on: true, effect: 'fx:noel' }; did.length = 0; await X.leftOver(store, registry, A); assert.deepStrictEqual(did, [], 'picked by hand afterwards: it stays');
});

// The evening it went wrong: one that ends earlier shares two of the three lights of the one that goes on until eleven.
const evening = async (chill, other, first, fn) => {
  for (const x of A.list().scenes.slice()) if (A.scene(x.id)) A.deleteScene(x.id); for (const x of A.list().schedules.slice()) A.deleteSchedule(x.id); await soon();
  const all = [0, 1, 2, 3, 4, 5, 6], at = (h, m) => new Date(2026, 11, 26, h, m || 0, 5), old = Date.now, save = async (after, b) => { Date.now = () => +new Date(2026, 11, 20) + after; try { return (await P.save(registry, A, Object.assign({ days: all }, b), morning)).scene; } finally { Date.now = old; } };
  devs.strip.state = { on: false }; devs.nano.state = { on: false }; devs.lamp.state = { on: false };
  const mk = { chill: () => save(first === 'chill' ? 1000 : 9000, Object.assign({ name: 'Chill', lights: [{ id: 'strip', bright: 40, effect: 'tapo:tide' }, { id: 'nano', bright: 30, color: '#0000ff' }, { id: 'lamp' }], on: '18:00', off: '23:00' }, chill)), other: () => save(first === 'chill' ? 9000 : 1000, Object.assign({ name: 'Early', lights: [{ id: 'strip', bright: 90, effect: 'tapo:fire' }, { id: 'nano', bright: 90, color: '#ff0000' }], on: '18:00', off: '21:45' }, other)) };
  const out = {}; for (const k of first === 'chill' ? ['chill', 'other'] : ['other', 'chill']) out[k] = await mk[k]();
  const run = async (h, m) => { did.length = 0; Date.now = () => +at(h, m); try { A.tick(at(h, m)); await soon(); } finally { Date.now = old; } return did.slice(); };
  await fn(run, out);
};
const shows = () => [devs.strip.state.on && devs.strip.state.effect, devs.nano.state.on && devs.nano.state.color, devs.lamp.state.on];
test('one that ends earlier gives the lights back to the one that is still going, whichever was saved last', async () => {
  for (const first of ['chill', 'other']) for (const starts of ['17:00', '18:00', '19:00']) await evening({}, { on: starts }, first, async (run) => {
    await run(17); await run(18); await run(19); await run(21, 45); assert.deepStrictEqual(shows(), ['tapo:tide', '#0000ff', true], first + ' saved first, the other at ' + starts);
    await run(23); assert.deepStrictEqual(shows(), [false, false, false]);
  });
});
test('also one that is just for tonight, and one with a plain timer that switches lights off', async () => {
  for (const first of ['chill', 'other']) await evening({ days: [] }, {}, first, async (run) => { await run(18); await run(21, 45); assert.deepStrictEqual(shows(), ['tapo:tide', '#0000ff', true], first); await run(23); assert.deepStrictEqual(shows(), [false, false, false]); });
  await evening({}, { on: '', off: '' }, 'other', async (run) => { const old = A.saveSchedule({ name: 'Out', time: '21:00', days: [6], steps: [{ deviceId: 'strip', action: 'power', value: false }] }); old.armedAt = 5; await run(18); await run(21); assert.deepStrictEqual(shows(), ['tapo:tide', '#0000ff', true]); });
});
test('what somebody switched off stays off when the other one ends', async () => {
  await evening({}, {}, 'chill', async (run) => { await run(18); devs.strip.state = { on: false }; await run(21, 45); assert.deepStrictEqual(shows(), [false, '#0000ff', true]); });
  await evening({}, {}, 'chill', async (run, s) => { await run(18); const old = Date.now; Date.now = () => +new Date(2026, 11, 26, 20); try { await A.sceneOff(s.chill.id, 'dashboard'); await A.runScene(s.other.id, 'dashboard'); } finally { Date.now = old; } await run(21, 45); assert.deepStrictEqual(shows(), [false, false, false], 'the whole of it was switched off by hand'); });
});
test('a try that is over leaves a light alone that a schedule has switched on meanwhile', async () => {
  const was = registry.action; registry.lookAt = {}; let n = 1; registry.action = (id, a, v) => { if (a !== 'brightness') registry.lookAt[id] = ++n; return was(id, a, v); };
  try {
    devs.strip.state = { on: false }; devs.nano.state = { on: false };
    await P.tryOn(registry, A, [{ id: 'strip', color: '#00ff00' }, { id: 'nano', color: '#00ff00' }]); await registry.action('strip', 'effect', 'tapo:tide'); await P.end(registry);
    assert.deepStrictEqual([devs.strip.state.on, devs.strip.state.effect, devs.nano.state.on], [true, 'tapo:tide', false]);
  } finally { registry.action = was; delete registry.lookAt; }
});
test('a light that goes off early: the schedule says when, and what did it', async () => {
  await evening({}, { on: '', off: '' }, 'other', async (run, s) => {
    await run(18); A.wentOff('strip', 'a phone with the hub open', new Date(2026, 11, 26, 21, 40)); A.wentOff('nano', '', new Date(2026, 11, 26, 21, 41));
    assert.deepStrictEqual(s.chill.early.map((x) => [x.name, x.by]), [['strip', 'a phone with the hub open'], ['nano', '']]);
    await run(23); A.wentOff('lamp', '', new Date(2026, 11, 26, 23, 1)); assert.strictEqual(s.chill.early.length, 2, 'at its own time isn\'t early');
  });
});
test('one ends at ten and the next begins at ten, with the same lights: they go over to the next one, whatever the order and however slow a light is', async () => {
  const was = registry.action, bad = []; registry.lookAt = {}; let n = 1, slow = {};
  registry.action = async (id, a, v, o) => { if (a !== 'brightness') registry.lookAt[id] = ++n; await new Promise((r) => setTimeout(r, slow[id + ' ' + a + ' ' + v] || 1)); return was(id, a, v, o); };
  try {
    for (const first of ['chill', 'other']) for (const turned of [false, true]) for (const k of [{}, { 'strip power false': 8, 'nano power false': 8 }, { 'strip power true': 8, 'nano power true': 8 }]) {
      slow = k;
      await evening({ on: '22:00' }, { off: '22:00' }, first, async (run) => {
        const l = require('../core/store').load().automation.schedules; if (turned) l.reverse();
        await run(18); await soon(); await run(22); await soon(); await soon();
        const now = JSON.stringify(shows()), offs = did.filter((x) => /power false/.test(x)).length; if (now !== JSON.stringify(['tapo:tide', '#0000ff', true]) || offs) bad.push([first + ' first', turned ? 'list turned' : 'list as made', Object.keys(k)[0] || 'quick', now, offs + ' offs'].join(', '));
        await run(23); await soon(); if (JSON.stringify(shows()) !== '[false,false,false]') bad.push('at eleven ' + shows());
      });
    }
    assert.strictEqual(bad.join('\n'), '');
  } finally { registry.action = was; delete registry.lookAt; }
});
