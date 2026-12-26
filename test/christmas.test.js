'use strict';
// The Christmas wreaths on the Nanoleaf Shapes, and the living room's Christmas scene made once.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_SCENE_AGAIN_MS = '20'; process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-xmas-')); // before anything that reads the settings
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
    const list = D.writes(d.id, panels, 0), last = list[list.length - 1][1];
    assert.ok(last.animType === 'plugin' && last.pluginUuid && last.palette.every((c) => c.hue >= 0 && c.hue < 360 && c.saturation <= 100 && c.brightness <= 100), d.name);
    assert.match(D.picture(d.id, panels, 0), /^<svg.*<\/svg>$/);
    list.forEach(([way, w], i) => { assert.strictEqual(w.command, /^saved/.test(way) ? 'add' : 'display'); assert.ok(way === 'live' || Array.isArray(w.palette), way); if (/(design|movement)$/.test(way)) assert.deepStrictEqual([w.version, w.hasOverlay], ['2.0', false], way); });
    if (list.length === 9) {
      const n = list[0][1].animData.split(' ').map(Number), seen = new Set(), totals = new Set();
      let i = 1;
      for (let p = 0; p < n[0]; p++) {
        seen.add(n[i++]); let sum = 0; const f = n[i++];
        assert.ok(f <= (d.mine ? 60 : 24), d.name + ': not too many frames');
        for (let k = 0; k < f; k++, i += 5) { assert.ok(n.slice(i, i + 3).every((c) => Number.isInteger(c) && c >= 0 && c <= 255) && n[i + 4] >= 1, d.name); sum += n[i + 4]; }
        totals.add(sum);
      }
      assert.strictEqual(i, n.length, d.name); assert.deepStrictEqual(seen, ids, d.name);
      if (d.key !== 'campfire') assert.strictEqual(totals.size, 1, d.name + ': every panel goes round in the same time');
    }
    for (const other of [panels.filter((p) => p.shapeType !== 7), panels.slice(0, 7), panels.slice(0, 1)]) assert.ok(D.writes(d.id, other, 90).length && D.picture(d.id, other, 90), d.name);
    assert.deepStrictEqual(D.writes(d.id, [], 0), []);
  }
  for (const p of P.roles(panels)) { let was = null; for (const [c, t] of W.frames(p)) { if (was && String(c) !== String(was)) assert.ok(t >= 12, 'Christmas: no flashing'); was = c; } }
});

test('red and green on the wall at every moment, never one colour all over', () => {
  const all = P.roles(panels).filter((p) => p.role === 'leaf'), f = all.map((p) => W.frames(p));
  assert.ok(f.every((x) => x.reduce((n, y) => n + y[1], 0) === 160), 'round in 16 s');
  for (let t = 0; t < 160; t += 2) {
    const c = f.map((x) => D.colourAt(x, t)), red = c.filter((x) => x[0] > 150 && x[1] < 90).length, green = c.filter((x) => x[1] > x[0] * 1.5).length;
    assert.ok(red >= 2 && green >= 2 && red + green >= 7, t / 10 + ' s: ' + red + ' red, ' + green + ' green of ' + c.length);
  }
});

test('painted live: what goes over the air, and it follows the design', async () => {
  const S = require('../core/nanostream'), b = S.packet([[1001, [255, 0, 7]], [2, [0, 170, 35]]], 10);
  assert.strictEqual(b.toString('hex'), '0002' + '03e9ff000700000a' + '000200aa2300000a');
  assert.ok(D.live('Hub Silk', panels, 0).every((x) => x.frames.length > 1), 'every one of ours is painted');
  assert.strictEqual(D.live(W.NAME, panels, 0).length, 34);
});

test('the strips drift, and nothing in the glow is pale enough to look white', () => {
  const e = require('../adapters/tapo-effects').EFFECTS.noel, fx = require('../core/fx').EFFECTS.noel.make(1);
  assert.ok(e.sequence.every((c) => c[1] === 100));
  let kinds = '';
  for (let t = 0; t < 12; t += 0.5) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(fx(t).slice(i, i + 2), 16));
    assert.ok(b < 60, fx(t)); assert.ok(new Set([fx(t), fx(t + 1.5), fx(t + 3)]).size > 1, 'never standing still');
    kinds += r > 200 && g < 70 ? 'r' : g > 200 && r < 70 ? 'g' : '-';
  }
  assert.ok(/rrrr/.test(kinds) && /gggg/.test(kinds) && (kinds.match(/-/g) || []).length <= 8, kinds);
});

test('the scene: three strips at 100%, the Shapes at 50%, 18:00 to 23:00, made once', async () => {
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
  assert.deepStrictEqual(of('k'), [true, 100, 'fx:noel'], 'the hub plays it on the strips');
  assert.deepStrictEqual(of('sm'), [true, 100, 'fx:noel'], 'a light without effects of its own: the hub plays it');
  assert.deepStrictEqual(schedules.map((x) => [x.time, x.days.length, x.enabled]), [['18:00', 7, true], ['23:00', 7, true]]);
  assert.ok(scenes[1].actions.every((a) => a.action === 'power' && a.value === false) && scenes[1].actions.length === 4);
  assert.deepStrictEqual(scenes.map((s) => s.home), [false, false], 'no buttons on the home page');
  const step = scenes[0].actions.find((a) => a.deviceId === 'sm' && a.action === 'effect'); step.value = 'tapo:noel'; delete store.load().settings.christmasV2;
  X.setUp(store, registry, automation); assert.strictEqual(step.value, 'fx:noel', 'one made before is changed');
  step.value = 'tapo:noel'; X.setUp(store, registry, automation); assert.strictEqual(step.value, 'tapo:noel', 'once: picked by hand later, it stays'); step.value = 'fx:noel';
  automation.sceneOnHome(scenes[1].id, true); delete scenes[0].home; X.setUp(store, registry, automation);
  assert.deepStrictEqual(scenes.map((s) => s.home), [false, true], 'the ones made before lose theirs; a ticked one keeps it');
  automation.saveScene({ id: scenes[0].id, name: 'Christmas glow', actions: scenes[0].actions }); assert.strictEqual(scenes[0].home, false, 'changing it leaves that alone');
  // Christmas morning: once at six, that day only.
  assert.strictEqual(X.morning(store, automation, new Date(2026, 11, 23, 12)), null, 'not yet');
  const early = X.morning(store, automation, new Date(2026, 11, 25, 2)); assert.deepStrictEqual([early.time, early.days, early.sceneId, early.enabled], ['06:00', [], scenes[0].id, true]);
  assert.strictEqual(X.morning(store, automation, new Date(2026, 11, 25, 3)), null, 'once');
  early.armedAt = +new Date(2026, 11, 25, 2); const ran = [], run = automation.runScene; automation.runScene = async (id) => { ran.push(id); return { ok: true, failed: [] }; };
  for (const x of [new Date(2026, 11, 25, 5, 59), new Date(2026, 11, 25, 6, 0, 10), new Date(2026, 11, 25, 6, 0, 30), new Date(2026, 11, 26, 6, 0, 10)]) automation.tick(x);
  assert.deepStrictEqual([ran, early.enabled], [[scenes[0].id], false]); automation.runScene = run; automation.deleteSchedule(early.id);
  automation.deleteScene(scenes[0].id);
  assert.strictEqual(X.setUp(store, registry, automation), null, 'deleted stays deleted');
  // A light that misses one step gets a second go; what the others said is kept with the scene.
  let n = 0; const real = registry.action;
  registry.action = async (id, a) => { if (id === 'k' && !n++) throw new Error('no answer'); return id === 'nl' && a === 'effect' ? { note: 'Simpler.', why: 'said 400' } : {}; };
  const sc = automation.saveScene({ name: 'Two', actions: [{ deviceId: 'k', action: 'power', value: true }, { deviceId: 'nl', action: 'effect', value: 'x' }] });
  assert.deepStrictEqual([(await automation.runScene(sc.id)).ok, n, sc.said], [true, 2, 'Shapes: Simpler. said 400']);
  registry.action = real; await automation.runScene(sc.id); assert.strictEqual(sc.said, undefined);
});

test('the glow takes turns: wreaths, bulbs, snow; what was changed by hand is left alone; off is off', async () => {
  const store = require('../core/store'), { Automation } = require('../core/automation'), X = require('../core/christmas'), S = store.load().settings, MIN = 60000;
  delete S.christmasV1; delete S.christmasV3; store.load().automation = { scenes: [], schedules: [] }; S.fxRunning = {};
  const L = (id, name, adapter) => ({ id, name, room: 'Living room', adapter, kind: 'light', caps: ['onoff', 'brightness', 'color', 'effects'], online: true, state: { on: false } });
  const devs = [L('k', 'Kitchen strip', 'tapo'), L('nl', 'Shapes', 'nanoleaf'), L('big', 'Lounge big', 'tapo')], log = [];
  const registry = { list: () => devs, get: (id) => devs.find((d) => d.id === id), action: async (id, a, v) => { log.push(id + ' ' + a + ' ' + v); const s = registry.get(id).state; if (a === 'power') s.on = v; if (a === 'effect') { s.on = true; s.effect = v; } return {}; } };
  const automation = new Automation(registry), fx = () => devs.map((d) => d.state.effect), go = async (ms) => { await automation.show.tick(at += ms); };
  X.setUp(store, registry, automation);
  const glow = automation.scene('Christmas glow'); let at = Date.now();
  await automation.runScene(glow.id);
  assert.deepStrictEqual(fx(), ['fx:noel', W.NAME, 'fx:noel']);
  await go(7 * MIN); assert.deepStrictEqual(fx(), ['fx:noel', W.NAME, 'fx:noel']);
  await go(1.1 * MIN); assert.deepStrictEqual(fx(), ['fx:planets', 'Hub Christmas Planets', 'fx:planets']);
  // A scene from before, with the bulbs that hop: changed once, and a later choice by hand stays.
  const mid = glow.show.parts[1]; mid.effects.nl = 'Hub Christmas Bulbs'; mid.name = 'Christmas Bulbs'; delete S.christmasV4; X.setUp(store, registry, automation);
  assert.deepStrictEqual([mid.effects.nl, mid.effects.k, mid.name], ['Hub Christmas Planets', 'fx:planets', 'Christmas Planets']);
  mid.effects.k = 'fx:bulbs'; glow.show.parts.pop(); delete S.christmasV5; X.setUp(store, registry, automation); X.setUp(store, registry, automation);
  assert.deepStrictEqual([mid.effects.k, glow.show.parts.map((p) => p.name).join(), glow.show.parts[3].effects], ['fx:planets', 'Wreaths,Christmas Planets,Snowfall,Candy Canes', { k: 'fx:candy', nl: 'Hub Candy Canes', big: 'fx:candy' }]);
  mid.effects.nl = 'Hub Christmas Bulbs'; X.setUp(store, registry, automation); assert.strictEqual(mid.effects.nl, 'Hub Christmas Bulbs'); mid.effects.nl = 'Hub Christmas Planets';
  await go(4.1 * MIN); assert.deepStrictEqual(fx(), ['fx:snow', 'Hub Snowfall', 'fx:snow']);
  for (const p of glow.show.parts.slice(1)) assert.ok(D.byId(p.effects.nl) && require('../core/fx').EFFECTS[p.effects.k.slice(3)], p.name);
  devs[0].state.on = false; devs[2].state.effect = 'fx:ocean'; // one switched off, one given something else
  await go(8.1 * MIN); assert.deepStrictEqual([fx(), devs[0].state.on], [['fx:snow', 'Hub Candy Canes', 'fx:ocean'], false], 'neither is touched');
  await go(6.1 * MIN); assert.deepStrictEqual(fx(), ['fx:snow', W.NAME, 'fx:ocean'], 'and round again');
  devs[0].state.on = true; await go(20000); assert.strictEqual(devs[0].state.effect, 'fx:noel', 'switched on again: joins in');
  const act = registry.action; registry.action = async () => { throw new Error('no answer'); }; const warn = console.warn; console.warn = () => {};
  await go(8 * MIN); registry.action = act; console.warn = warn; await go(20000); assert.deepStrictEqual(fx(), ['fx:planets', 'Hub Christmas Planets', 'fx:ocean'], 'one that didn\'t answer is tried again');
  automation.saveSceneTimes(glow.id, { on: '18:00', off: '23:00', days: [4], show: true }); assert.ok(glow.showing, 'saving the times doesn\'t stop it');
  await automation.sceneOff(glow.id); assert.strictEqual(glow.showing, undefined);
  log.length = 0; await go(60 * MIN); assert.deepStrictEqual(log, [], 'off: nothing comes on again');
  automation.saveSceneTimes(glow.id, { show: false }); await automation.runScene(glow.id); assert.strictEqual(glow.showing, undefined, 'taking turns can be switched off');
  automation.saveSceneTimes(glow.id, { show: true }); await automation.runScene(glow.id); assert.ok(glow.showing);
  automation.saveScene({ id: glow.id, name: glow.name, actions: [{ deviceId: 'k', action: 'effect', value: 'fx:ocean' }] }); assert.deepStrictEqual([glow.show.off, glow.showing], [true, undefined], 'saved with another look: that one stays');
  // It still went round the Christmas looks after the one that was picked: put right once, and the box can be ticked again.
  automation.saveSceneTimes(glow.id, { show: true }); delete S.turnsV1; glow.showing = { part: 1 }; X.setUp(store, registry, automation); assert.deepStrictEqual([glow.show.off, glow.showing], [true, undefined]);
  automation.saveSceneTimes(glow.id, { show: true }); X.setUp(store, registry, automation); assert.strictEqual(glow.show.off, undefined);
});
