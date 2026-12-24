'use strict';
// Scenes in Settings: On and Off, and the times they go on and off by themselves.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-scenes-'));
const { Automation } = require('../core/automation');
const devs = [['l1', 'light'], ['l2', 'light'], ['net', 'internet'], ['tv', 'tv']].map(([id, kind]) => ({ id, name: id, kind, state: {} })), did = [];
const A = new Automation({ get: (id) => devs.find((d) => d.id === id), list: () => devs, action: async (id, a, v) => { did.push([id, a, v].join(' ')); return {}; } });
const on = (deviceId) => ({ deviceId, action: 'power', value: true }), off = (deviceId) => ({ deviceId, action: 'power', value: false });
const times = () => A.list().schedules.map((x) => [x.name, x.time, x.days.join(''), x.enabled].join(' '));

test('On and Off: a scene of its own, or its lights', async () => {
  const movie = A.saveScene({ name: 'Movie', actions: [on('l1'), off('l2'), on('net'), on('tv')] }), glow = A.saveScene({ name: 'Glow', actions: [on('l1')] }), dark = A.saveScene({ name: 'Glow off', actions: [off('l1'), off('l2')] });
  await A.runScene(movie.id); assert.ok(movie.on);
  did.length = 0; await A.sceneOff(movie.id);
  assert.deepStrictEqual([did, movie.on], [['l1 power false'], undefined], 'only what it switched on, never the internet or the TV');
  await A.runScene(movie.id); await A.runScene(glow.id);
  assert.deepStrictEqual([movie.on, glow.on], [undefined, true], 'another scene has the light now');
  did.length = 0; await A.sceneOff(glow.id);
  assert.deepStrictEqual([did, glow.on, dark.on], [['l1 power false', 'l2 power false'], undefined, undefined]);
  await A.runScene(glow.id); await A.runScene(dark.id); assert.strictEqual(glow.on, undefined, 'its own "off" by schedule counts too');
  await assert.rejects(A.sceneOff(dark.id), /nothing in this scene/);
});

test('its times: made, changed, taken away; past midnight; renamed', async () => {
  const [movie, glow] = A.list().scenes;
  A.saveSceneTimes(glow.id, { on: '18:00', off: '23:00', days: [0, 1, 2, 3, 4, 5, 6] });
  assert.deepStrictEqual(times(), ['Glow on 18:00 0123456 true', 'Glow off 23:00 0123456 true']);
  A.saveSceneTimes(glow.id, { name: 'Lights', on: '17:30', off: '01:00', days: [5, 6] });
  assert.deepStrictEqual(times(), ['Lights on 17:30 56 true', 'Lights off 01:00 06 true'], 'the same two; off belongs to the evening before');
  assert.strictEqual(A.sceneSchedules(glow).off.sceneId, A.scene('Lights off').id);
  A.saveSceneTimes(glow.id, { on: '17:30', off: '', days: [5, 6] });
  assert.deepStrictEqual(times().map((x) => x.split(' ').pop()), ['true', 'false']);
  assert.throws(() => A.saveSceneTimes(glow.id, { name: 'movie', on: '', off: '', days: [] }), /already a scene/);
  assert.throws(() => A.saveSceneTimes(glow.id, { on: '25:00', days: [] }), /Time/);
  A.saveSceneTimes(movie.id, { off: '22:15', days: [1] });
  const s = A.sceneSchedules(movie).off; did.length = 0;
  A.saveScene({ id: movie.id, name: 'Movie', actions: [on('l2')] });
  A.tick(new Date(2026, 11, 28, 22, 15)); // armed only from now on
  s.armedAt = 0; A.tick(new Date(2026, 11, 28, 22, 15)); await new Promise((r) => setTimeout(r, 30));
  assert.deepStrictEqual([did, s.lastResult], [['l2 power false'], 'ok'], 'what the scene is by then');
  A.deleteScene(movie.id); assert.ok(!A.list().schedules.includes(s));
});
