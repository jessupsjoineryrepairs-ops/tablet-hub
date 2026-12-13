'use strict';
// End-to-end: fake devices (simulator) + the real hub server. Needs root (port 80 on 127.0.0.x),
// so it is skipped elsewhere.

const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const canRun = process.getuid && process.getuid() === 0 && os.platform() === 'linux';
const PORT = 18080;
const base = 'http://127.0.0.1:' + PORT;

async function j(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
const act = (id, action, value) => j('POST', '/api/devices/' + id + '/action', { action, value });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('hub finds and controls simulated devices', { skip: !canRun && 'needs root on Linux' }, async (t) => {
  const sim = require('../simulator/run').start();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'));
  const hub = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { HUB_PORT: PORT, HUB_DATA_DIR: dataDir, HUB_DISCOVERY_TARGET: '127.0.0.1', HUB_LOCAL_IP: '127.0.0.1', HUB_POLL_MS: 60000, HUB_EERO_API: 'http://127.0.0.40:8081', HUB_ARLO_AUTH: 'http://127.0.0.41:8081', HUB_ARLO_API: 'http://127.0.0.42:8081',
      HUB_SENSIBO_API: 'http://127.0.0.43:8081', HUB_ANTHROPIC_URL: 'http://127.0.0.44:8081' }),
    stdio: 'ignore',
  });
  t.after(() => { hub.kill(); sim.close(); });

  // Wait for the first scan to finish.
  let state;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try { state = await j('GET', '/api/state'); } catch (e) { continue; }
    if (state.scan.lastScan) break;
  }
  const byId = {};
  state.devices.forEach((d) => { byId[d.id] = d; });

  await t.test('discovery found every brand', () => {
    const adapters = new Set(state.devices.map((d) => d.adapter));
    for (const a of ['twinkly', 'wiz', 'kasa', 'shelly', 'hue', 'sonos', 'wled', 'tasmota', 'roku', 'samsungtv', 'camera', 'unknown']) {
      assert.ok(adapters.has(a), 'missing ' + a);
    }
    assert.strictEqual(byId['kasa-50c7bf000014-1'].name, 'Xbox');
    assert.match(byId['unknown-127.0.0.23'].info.note, /Tuya/);
  });

  await t.test('Twinkly on/off, colour, effects', async () => {
    const tw = sim.devices['127.0.0.10'];
    await act('twinkly-98f4ab123456', 'power', false);
    assert.strictEqual(tw.mode, 'off');
    await act('twinkly-98f4ab123456', 'power', true);
    assert.strictEqual(tw.mode, 'movie');
    await act('twinkly-98f4ab123456', 'color', '#0000ff');
    assert.deepStrictEqual(tw.color, [0, 0, 255]);
    assert.strictEqual(tw.mode, 'color');
    await act('twinkly-98f4ab123456', 'effect', 'effect:3');
    assert.strictEqual(tw.effect, 3);
    tw.token = 'expired'; // the hub must log in again by itself
    const r = await act('twinkly-98f4ab123456', 'brightness', 20);
    assert.ok(r.ok);
    assert.strictEqual(tw.brightness, 20);
  });

  await t.test('plugs and lights of other brands', async () => {
    await act('kasa-50c7bf000014-2', 'power', true);
    assert.strictEqual(sim.devices['127.0.0.14'].sysinfo.children[1].state, 1);
    await act('wiz-a8bb50aa0011', 'brightness', 30);
    assert.strictEqual(sim.devices['127.0.0.11'].dimming, 30);
    await act('shelly-c8f09e000015', 'toggle');
    assert.strictEqual(sim.devices['127.0.0.15'].output, true);
    await act('tasmota-84f3eb112233', 'power', true);
    assert.strictEqual(sim.devices['127.0.0.20'].power, 'ON');
    await act('wled-a4cf12aabbcc', 'color', '#00ff00');
    assert.deepStrictEqual(sim.devices['127.0.0.19'].col, [0, 255, 0]);
  });

  await t.test('Hue: pairing needs the button, then lights appear with rooms', async () => {
    const r1 = await act('huebridge-001788fffe0aabb0', 'pair');
    assert.strictEqual(r1.ok, false);
    sim.devices['127.0.0.17'].buttonPressed = true;
    const r2 = await act('huebridge-001788fffe0aabb0', 'pair');
    assert.ok(r2.ok, r2.error);
    const s = await j('GET', '/api/state');
    const lamp = s.devices.find((d) => d.name === 'Sofa lamp');
    assert.ok(lamp);
    assert.strictEqual(lamp.room, 'Living room');
    await act(lamp.id, 'power', false);
    assert.strictEqual(sim.devices['127.0.0.17'].lights[1].state.on, false);
  });

  await t.test('speakers and TVs', async () => {
    await act('sonos-rincon_sim1801400', 'volume', 33);
    assert.strictEqual(sim.devices['127.0.0.18'].volume, 33);
    await act('roku-x00sim', 'power', false);
    assert.deepStrictEqual(sim.devices['127.0.0.21'].keys.slice(-1), ['PowerOff']);
    await act('samsungtv-aabbccddee01', 'key', 'KEY_MUTE');
    assert.deepStrictEqual(sim.devices['127.0.0.24'].keys.slice(-1), ['KEY_MUTE']);
  });

  await t.test('camera: wrong password, then right one, then a picture', async () => {
    const bad = await act('camera-127-0-0-25', 'credentials', { username: 'admin', password: 'nope' });
    assert.strictEqual(bad.ok, false);
    const good = await act('camera-127-0-0-25', 'credentials', { username: 'admin', password: 'secret' });
    assert.ok(good.ok, good.error);
    const r = await fetch(base + '/api/devices/camera-127-0-0-25/snapshot');
    assert.strictEqual(r.headers.get('content-type'), 'image/jpeg');
  });

  await t.test('Tapo: asks for the app login once, then controls plug and bulb', async () => {
    const s0 = await j('GET', '/api/state');
    const plug = s0.devices.find((d) => d.id === 'tapo-aabbcc000026');
    assert.ok(plug, 'Tapo plug found');
    assert.strictEqual(plug.needs, 'credentials');
    const cam = s0.devices.find((d) => d.id === 'camera-127-0-0-28');
    assert.ok(cam && /Tapo camera/.test(cam.name), 'Tapo camera found by discovery');
    const wrong = await act('tapo-aabbcc000026', 'credentials', { username: 'test@example.com', password: 'nope' });
    assert.strictEqual(wrong.ok, false);
    const right = await act('tapo-aabbcc000026', 'credentials', { username: 'test@example.com', password: 'tapo-pass' });
    assert.ok(right.ok, right.error);
    await act('tapo-aabbcc000026', 'power', true);
    assert.strictEqual(sim.devices['127.0.0.26'].info.device_on, true);
    // The bulb uses the saved login without asking again.
    const r = await act('tapo-aabbcc000027', 'color', '#00ff00');
    assert.ok(r.ok, r.error);
    assert.strictEqual(sim.devices['127.0.0.27'].info.hue, 120);
    const s1 = await j('GET', '/api/state');
    const bulb = s1.devices.find((d) => d.id === 'tapo-aabbcc000027');
    assert.strictEqual(bulb.name, 'Bedside lamp');
    assert.strictEqual(bulb.kind, 'light');
    assert.strictEqual(bulb.state.color, '#00ff00');
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8'));
    assert.ok(!JSON.stringify(saved).includes('tapo-pass'), 'password is not stored');
  });

  await t.test('Nanoleaf: pairing, then effects and colour', async () => {
    const id = (await j('GET', '/api/state')).devices.find((d) => d.adapter === 'nanoleaf').id;
    assert.strictEqual((await act(id, 'pair')).ok, false);
    sim.devices['127.0.0.29'].pairing = true;
    assert.ok((await act(id, 'pair')).ok);
    await act(id, 'effect', 'Forest');
    assert.strictEqual(sim.devices['127.0.0.29'].effect, 'Forest');
    await act(id, 'color', '#0000ff');
    assert.strictEqual(sim.devices['127.0.0.29'].hue, 240);
    const d = (await j('GET', '/api/state')).devices.find((x) => x.id === id);
    assert.strictEqual(d.needs, null);
    assert.strictEqual(d.state.effects.length, 3);
  });

  await t.test('eero: log in with a code, group a phone and a Mac, switch their internet off and on', async () => {
    const bad = await j('POST', '/api/accounts/eero/login', { fields: { login: '' } });
    assert.strictEqual(bad.ok, false);
    const step1 = await j('POST', '/api/accounts/eero/login', { fields: { login: 'me@example.com' } });
    assert.strictEqual(step1.step, 'code');
    const wrong = await j('POST', '/api/accounts/eero/verify', { code: '000000' });
    assert.strictEqual(wrong.ok, false);
    const step2 = await j('POST', '/api/accounts/eero/verify', { code: '123456' });
    assert.ok(step2.ok, step2.error);
    let s = await j('GET', '/api/state');
    assert.ok(s.accounts.find((a) => a.name === 'eero').connected);
    const bridge = s.devices.find((d) => d.id === 'eero-account');
    assert.strictEqual(bridge.state.clients.length, 3);
    assert.ok(s.devices.find((d) => d.id === 'eeroprofile-55'), 'eero profile shown');
    const g = await act('eero-account', 'saveGroup', { name: 'Sam', macs: ['aa:00:00:00:00:01', 'aa:00:00:00:00:02'] });
    assert.ok(g.ok, g.error);
    s = await j('GET', '/api/state');
    const tile = s.devices.find((d) => d.kind === 'internet' && d.name === 'Sam');
    assert.ok(tile, 'group tile');
    assert.strictEqual(tile.state.on, true);
    await act(tile.id, 'power', false);
    const ec = sim.devices['127.0.0.40'].clients;
    assert.deepStrictEqual(ec.map((c) => c.paused), [true, true, false]);
    s = await j('GET', '/api/state');
    assert.strictEqual(s.devices.find((d) => d.id === tile.id).state.on, false);
    await act(tile.id, 'toggle');
    assert.deepStrictEqual(ec.map((c) => c.paused), [false, false, false]);
    await act('eeroprofile-55', 'power', false);
    assert.strictEqual(sim.devices['127.0.0.40'].profiles[0].paused, true);
  });

  await t.test('Arlo: log in with emailed code, cameras with pictures, arm and disarm', async () => {
    const wrongPw = await j('POST', '/api/accounts/arlo/login', { fields: { email: 'me@example.com', password: 'x' } });
    assert.strictEqual(wrongPw.ok, false);
    const step1 = await j('POST', '/api/accounts/arlo/login', { fields: { email: 'me@example.com', password: 'arlo-pass' } });
    assert.strictEqual(step1.step, 'code', JSON.stringify(step1));
    const step2 = await j('POST', '/api/accounts/arlo/verify', { code: '654321' });
    assert.ok(step2.ok, step2.error);
    const s = await j('GET', '/api/state');
    const cam = s.devices.find((d) => d.id === 'arlo-cam1');
    assert.ok(cam, 'Arlo camera tile');
    assert.strictEqual(cam.state.battery, 81);
    assert.ok(cam.state.lastMotion);
    assert.ok(!s.devices.find((d) => d.id === 'arlo-base1'), 'base station is not a camera');
    const pic = await fetch(base + '/api/devices/arlo-cam1/snapshot');
    assert.strictEqual(pic.status, 200);
    const mode = s.devices.find((d) => d.kind === 'security');
    assert.strictEqual(mode.state.modeName, 'Disarmed');
    await act(mode.id, 'mode', 'armAway');
    assert.strictEqual(sim.devices['127.0.0.42'].mode, 'armAway');
    const after = (await j('GET', '/api/state')).devices.find((d) => d.id === mode.id);
    assert.strictEqual(after.state.modeName, 'Armed (away)');
    const saved = fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8');
    assert.ok(!saved.includes('arlo-pass'), 'Arlo password not stored');
  });

  await t.test('Sensibo heat pump: API key, on/off, mode, temperature, fan, timer', async () => {
    const bad = await j('POST', '/api/accounts/sensibo/login', { fields: { apiKey: 'wrong' } });
    assert.strictEqual(bad.ok, false);
    const ok = await j('POST', '/api/accounts/sensibo/login', { fields: { apiKey: 'sensibo-key' } });
    assert.ok(ok.ok, ok.error);
    let s = await j('GET', '/api/state');
    let hp = s.devices.find((d) => d.id === 'sensibo-P1');
    assert.ok(hp, 'heat pump tile');
    assert.strictEqual(hp.kind, 'climate');
    assert.strictEqual(hp.name, 'Lounge heat pump');
    assert.strictEqual(hp.state.roomTemperature, 18.4);
    assert.deepStrictEqual(Object.keys(hp.info.modes), ['heat', 'cool', 'dry', 'fan']);
    const pod = sim.devices['127.0.0.43'].pod;
    await act('sensibo-P1', 'toggle');
    assert.strictEqual(pod.acState.on, true);
    await act('sensibo-P1', 'climate', { mode: 'cool', targetTemperature: 35, fanLevel: 'HIGH' });
    assert.deepStrictEqual([pod.acState.mode, pod.acState.targetTemperature, pod.acState.fanLevel], ['cool', 30, 'high']);
    const wrong = await act('sensibo-P1', 'climate', { mode: 'turbo' });
    assert.strictEqual(wrong.ok, false);
    assert.match(wrong.error, /heat, cool, dry, fan/);
    await act('sensibo-P1', 'climate', { mode: 'fan' });
    assert.strictEqual(pod.acState.targetTemperature, undefined, 'fan mode has no temperature');
    await act('sensibo-P1', 'timer', { minutes: 60, on: false });
    assert.strictEqual(pod.timer.acState.on, false);
    await act('sensibo-P1', 'power', false);
    assert.strictEqual(pod.acState.on, false);
    assert.ok(!JSON.stringify(s).includes('sensibo-key'), 'key not sent to the dashboard');
  });

  await t.test('scenes: save how devices are now, run it later; schedules are saved', async () => {
    await act('twinkly-98f4ab123456', 'color', '#ff0000');
    await act('sensibo-P1', 'climate', { on: true, mode: 'heat', targetTemperature: 23 });
    const r = await j('POST', '/api/scenes', { name: 'Evening', deviceIds: ['twinkly-98f4ab123456', 'sensibo-P1'] });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(r.scene.actions.map((x) => x.action), ['power', 'brightness', 'color', 'climate']);
    await act('twinkly-98f4ab123456', 'power', false);
    await act('sensibo-P1', 'power', false);
    const run = await j('POST', '/api/scenes/' + r.scene.id + '/run');
    assert.ok(run.ok, JSON.stringify(run));
    assert.deepStrictEqual(sim.devices['127.0.0.10'].color, [255, 0, 0]);
    const pod = sim.devices['127.0.0.43'].pod;
    assert.deepStrictEqual([pod.acState.on, pod.acState.mode, pod.acState.targetTemperature], [true, 'heat', 23]);
    const sch = await j('POST', '/api/schedules', { name: 'Evening lights', time: '18:00', days: [0, 6], sceneId: r.scene.id });
    assert.ok(sch.ok, sch.error);
    const bad = await j('POST', '/api/schedules', { name: 'x', time: '25:00', sceneId: r.scene.id });
    assert.strictEqual(bad.ok, false);
    await j('POST', '/api/schedules/' + sch.schedule.id + '/enabled', { enabled: false });
    const s = await j('GET', '/api/state');
    assert.strictEqual(s.automation.schedules[0].enabled, false);
    assert.strictEqual(s.automation.scenes[0].name, 'Evening');
  });

  await t.test('assistant: talks to Claude, controls devices, makes scenes and schedules, asks before cutting internet', async () => {
    const claude = sim.devices['127.0.0.44'];
    let r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'heat pump to 22' });
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /API key/);
    r = await j('POST', '/api/assistant/settings', { apiKey: 'test-anthropic-key', speak: false });
    assert.ok(r.configured);
    await act('sensibo-P1', 'power', false);
    await act('twinkly-98f4ab123456', 'power', false);

    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'Put the heat pump to 22 and the tree on' });
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.reply, 'Done.');
    assert.strictEqual(r.done.length, 2);
    const pod = sim.devices['127.0.0.43'].pod;
    assert.deepStrictEqual([pod.acState.on, pod.acState.mode, pod.acState.targetTemperature], [true, 'heat', 22]);
    assert.notStrictEqual(sim.devices['127.0.0.10'].mode, 'off');
    // What was sent to Claude
    const req1 = claude.requests[0];
    assert.strictEqual(req1.body.model, 'claude-opus-5-5');
    assert.strictEqual(req1.body.fallbacks, 'default');
    assert.match(req1.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
    assert.deepStrictEqual(req1.body.output_config, { effort: 'medium' });
    assert.ok(req1.body.tools.some((x) => x.name === 'save_schedule'));
    assert.match(req1.body.messages[0].content[0].text, /"id":"sensibo-P1"/);
    const req2 = claude.requests[1];
    assert.strictEqual(req2.body.messages.length, 3, 'tool results sent back in one message');
    assert.strictEqual(req2.body.messages[2].content.length, 2);

    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'turn it off in an hour' });
    assert.ok(r.ok, r.error);
    assert.strictEqual(pod.timer.acState.on, false);

    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'Save the heat pump and tree as Cosy' });
    assert.ok(r.ok, r.error);
    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'every weekday at 6:30 heat pump on heat 21' });
    assert.ok(r.ok, r.error);
    let s = await j('GET', '/api/state');
    assert.ok(s.automation.scenes.find((x) => x.name === 'Cosy'));
    const ws = s.automation.schedules.find((x) => x.name === 'Warm up before work');
    assert.deepStrictEqual([ws.time, ws.days, ws.step.action], ['06:30', [1, 2, 3, 4, 5], 'climate']);

    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'nonsense mode please' });
    assert.ok(r.ok);
    assert.match(r.reply, /didn't work/);

    // Turning off a group's internet waits for a yes.
    const eero = sim.devices['127.0.0.40'].clients;
    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'turn the internet off for Sam' });
    assert.ok(r.ok, r.error);
    assert.match(r.confirm.question, /turn off the internet for Sam/);
    assert.deepStrictEqual(eero.map((c) => c.paused), [false, false, false]);
    r = await j('POST', '/api/assistant/confirm', { conv: 't1', yes: false });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(eero.map((c) => c.paused), [false, false, false]);
    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'turn the internet off for Sam' });
    r = await j('POST', '/api/assistant/confirm', { conv: 't1', yes: true });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(eero.map((c) => c.paused), [true, true, false]);

    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'do something bad' });
    assert.ok(r.ok);
    assert.match(r.reply, /can't help/);

    s = await j('GET', '/api/state');
    assert.ok(!JSON.stringify(s).includes('test-anthropic-key'), 'API key not sent to the dashboard');
  });

  await t.test('rename and room survive a restart (saved to disk)', async () => {
    await act('kasa-50c7bf000013', 'rename', 'Kettle plug');
    await act('kasa-50c7bf000013', 'room', 'Kitchen');
    await sleep(500);
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8'));
    assert.strictEqual(saved.devices['kasa-50c7bf000013'].name, 'Kettle plug');
    assert.strictEqual(saved.devices['kasa-50c7bf000013'].room, 'Kitchen');
  });
});
