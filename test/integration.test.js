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
    env: Object.assign({}, process.env, { HUB_PORT: PORT, HUB_DATA_DIR: dataDir, HUB_DISCOVERY_TARGET: '127.0.0.1', HUB_LOCAL_IP: '127.0.0.1', HUB_POLL_MS: 60000 }),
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

  await t.test('rename and room survive a restart (saved to disk)', async () => {
    await act('kasa-50c7bf000013', 'rename', 'Kettle plug');
    await act('kasa-50c7bf000013', 'room', 'Kitchen');
    await sleep(500);
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8'));
    assert.strictEqual(saved.devices['kasa-50c7bf000013'].name, 'Kettle plug');
    assert.strictEqual(saved.devices['kasa-50c7bf000013'].room, 'Kitchen');
  });
});
