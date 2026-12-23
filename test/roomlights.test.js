'use strict';
// "Turn the living room lights off" switches off the living room's lights: no more, no less.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const WebSocket = require('ws');
const { parse, wrongRoom } = require('../core/intents');

const light = (id, name, room, brand) => ({ id, name, room, brand, kind: 'light', caps: ['onoff', 'brightness', 'color'], state: { on: true }, online: true, info: {} });
const devices = [light('liv', 'Living', 'Living room', 'Tapo'), light('big', 'Lounge big', 'Living room', 'Tapo'), light('nl', 'Shapes', 'Living room', 'Nanoleaf'),
  light('fl', 'Front lounge strip', 'Front lounge', 'Tapo'), light('bn', 'Triangles', 'Master bedroom', 'Nanoleaf'), light('bar', 'Bedroom bar', 'Master bedroom', 'Smart Life')];
const home = (scenes) => ({ devices, rooms: ['Living room', 'Front lounge', 'Master bedroom'], scenes: (scenes || []).map((n) => ({ id: n, name: n })), aliases: [], now: new Date(2026, 11, 23, 21, 0) });
const LIVING = ['liv', 'big', 'nl'];

test('the lights of the room that was said, all of them and only them', () => {
  for (const q of ['turn lounge living room lights off', 'turn the living room lights off', 'turn off the lounge lights', 'living room lights off', 'turn off the lounge and living room lights']) {
    const r = parse(q, home());
    assert.strictEqual(r.intent, 'power', q); assert.strictEqual(r.on, false, q); assert.deepStrictEqual(r.targets, LIVING, q);
  }
  assert.deepStrictEqual(parse('turn off the front lounge lights', home()).targets, ['fl']);
  assert.deepStrictEqual(parse('turn off the bedroom lights', home()).targets, ['bn', 'bar']);
  assert.deepStrictEqual(parse('turn off lounge big', home()).targets, ['big'], 'one light by its name still works');
  assert.deepStrictEqual(parse('turn off the living room tapo lights', home()).targets, ['liv', 'big']);
  assert.strictEqual(parse('turn all the lights off', home()).targets.length, devices.length);
});

test('a scene only runs when it is what was said', () => {
  const h = home(['All lights off', 'Lounge lights off']);
  assert.strictEqual(parse('all lights off', h).sceneId, 'All lights off');
  assert.strictEqual(parse('lounge lights off', h).sceneId, 'Lounge lights off');
  assert.strictEqual(parse('lounge lights on', h).on, true);
  assert.strictEqual(parse('dim the lounge lights to 20', h).intent, 'brightness');
  assert.deepStrictEqual(parse('turn off the bedroom lights', h).targets, ['bn', 'bar']);
  assert.deepStrictEqual(parse('turn off the front lounge lights', h).targets, ['fl']);
});

test('the check on what the AI picks', () => {
  const ok = (q) => devices.filter((d) => !wrongRoom(q, home(), d.id)).map((d) => d.id);
  assert.deepStrictEqual(ok('turn lounge living room lights off'), LIVING);
  assert.deepStrictEqual(ok('turn all the living room lights off'), LIVING);
  assert.deepStrictEqual(ok('living room lights off and the triangles'), LIVING.concat('bn'));
  for (const q of ['turn all the lights off', 'all the lights off except the bedroom', 'turn the lights off', 'make it cosy']) assert.strictEqual(ok(q).length, devices.length, q);
});

test('Nova\'s AI cannot switch a bedroom light, or run a scene that does, when only the living room was said', async () => {
  process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/rl-');
  const store = require('../core/store');
  store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-room-live' };
  const { Assistant } = require('../core/assistant');
  const did = [];
  const reg = { adapters: {}, get: (id) => devices.find((d) => d.id === id), list: () => devices, execute: async (id, a, v) => { did.push(id); }, on() {} };
  const auto = { scene: () => null, list: () => ({ scenes: [{ id: 's1', name: 'All lights off', actions: devices.map((d) => ({ deviceId: d.id, action: 'power', value: false })) }], schedules: [] }), runScene: async () => { did.push('scene'); return { ok: true, scene: 'x' }; }, describeSchedule: () => '' };
  const a = new Assistant(reg, auto, null, null, null);
  a.home = () => home(['All lights off']);
  a._runTool = async (name, input) => { did.push(input.device_id || 'scene'); return { done: 'ok' }; }; // only the check matters here
  const g = new WebSocket.Server({ port: 0 }), answers = [];
  let asked = false;
  const all = new Promise((resolve) => g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
    if (m.realtimeInput && !asked) {
      asked = true;
      s.send(JSON.stringify({ toolCall: { functionCalls: [{ id: '1', name: 'control_device', args: { device_id: 'liv', action: 'power', value: false } }, { id: '2', name: 'control_device', args: { device_id: 'bn', action: 'power', value: false } }, { id: '3', name: 'run_scene', args: { scene_id: 's1' } }] } }));
      setTimeout(() => s.send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Hey Nova, turn lounge living room lights off' } } })), 60); // the words come a moment after
    }
    if (m.toolResponse) { answers.push(...m.toolResponse.functionResponses); if (answers.length >= 3) resolve(); }
  })));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer();
  require('../core/novalive').attach(srv, a, null);
  await new Promise((r) => srv.listen(0, r));
  const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
  c.on('open', () => c.send(Buffer.alloc(640)));
  await Promise.race([all, new Promise((r, no) => setTimeout(() => no(new Error('only ' + JSON.stringify(answers))), 4000).unref())]);
  c.close(); g.close(); srv.close();
  assert.deepStrictEqual(did, ['liv']);
  const by = Object.fromEntries(answers.map((x) => [x.id, x.response]));
  assert.match(by[2].error, /only said Living room/); assert.match(by[3].error, /only said Living room/);
});
