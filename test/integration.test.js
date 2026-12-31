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

async function j(method, url, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Hub-Unlock'] = token;
  const r = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const out = await r.json();
  if (out && typeof out === 'object' && !Array.isArray(out)) Object.defineProperty(out, 'status', { value: r.status });
  return out;
}
const act = (id, action, value) => j('POST', '/api/devices/' + id + '/action', { action, value });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('hub finds and controls simulated devices', { skip: !canRun && 'needs root on Linux' }, async (t) => {
  const sim = require('../simulator/run').start();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'));
  const hub = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { HUB_PORT: PORT, HUB_DATA_DIR: dataDir, HUB_DISCOVERY_TARGET: '127.0.0.1', HUB_NANO_SETTLE_MS: '20', HUB_NANO_STAY_MS: '0', HUB_SEASON: 'christmas', HUB_LOCAL_IP: '127.0.0.1', HUB_POLL_MS: 60000, HUB_GLANCE_MS: 0, HUB_OFF_BRANDS: '', HUB_OFF_KINDS: '', HUB_AUTO_UPDATE_MS: 0, HUB_EERO_API: 'http://127.0.0.40:8081', HUB_ARLO_AUTH: 'http://127.0.0.41:8081', HUB_ARLO_WEB: 'http://127.0.0.41:8081', HUB_ARLO_RETRY_MS: 200, HUB_ARLO_API: 'http://127.0.0.42:8081',
      HUB_SENSIBO_API: 'http://127.0.0.43:8081', HUB_ANTHROPIC_URL: 'http://127.0.0.44:8081', HUB_WU_API: 'http://127.0.0.45:8081', HUB_ARLO_MQTT: 'ws://127.0.0.42:8082/mqtt', HUB_LIVE_IDLE_MS: 3000, HUB_PHOTOS_ANY_HOST: '1',
      HUB_GOOGLE_ACCOUNTS: 'http://127.0.0.47:8081', HUB_GOOGLE_OAUTH: 'http://127.0.0.47:8081', HUB_GOOGLE_API: 'http://127.0.0.47:8081', HUB_SHOPPING_POLL_MS: 1000, HUB_MAIL_POLL_MS: 1000, HUB_PIN_TOKEN_MS: 4000, HUB_PIN_WAIT_MS: 1500 }),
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
    await act('twinkly-tree', 'power', false);
    assert.strictEqual(tw.mode, 'off');
    await act('twinkly-tree', 'power', true);
    assert.strictEqual(tw.mode, 'movie');
    await act('twinkly-tree', 'color', '#0000ff');
    assert.deepStrictEqual(tw.color, [0, 0, 255]);
    assert.strictEqual(tw.mode, 'color');
    await act('twinkly-tree', 'effect', 'effect:3');
    assert.strictEqual(tw.effect, 3);
    tw.token = 'expired'; // the hub must log in again by itself
    const r = await act('twinkly-tree', 'brightness', 20);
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
    assert.strictEqual(d.state.effects.length, 3 + 132 + 41, 'its own 3, the 132 designs and the hub\'s 41 effects');
    await act(id, 'effect', 'fx:christmas');
    assert.strictEqual((await j('GET', '/api/state')).devices.find((x) => x.id === id).state.effect, 'fx:christmas');
    await act(id, 'color', '#00ff00');
    assert.notStrictEqual((await j('GET', '/api/state')).devices.find((x) => x.id === id).state.effect, 'fx:christmas', 'a colour stops the effect');
    assert.strictEqual(d.name, 'Nanoleaf Shapes', 'named from its model (NL42) once paired');
  });

  await t.test('Effects built here: the panels and the strips each have their own', async () => {
    const strip = 'tapo-aabbcc000041', st = sim.devices['127.0.0.58'], nl = sim.devices['127.0.0.29'], view = async (id) => (await j('GET', '/api/state')).devices.find((d) => d.id === id);
    const nano = (await j('GET', '/api/state')).devices.find((d) => d.adapter === 'nanoleaf').id, mine = async (id) => (await view(id)).state.effects.filter((e) => e.by === 'me').map((e) => e.name);
    await act(strip, 'power', true); await act(strip, 'color', '#0000ff'); await act(nano, 'color', '#00ff00');
    const forStrip = { for: 'strip', name: 'Two reds', move: 'jump', colors: ['#ff0000', '#ff3000'], bright: [100, 40], speed: 10 }, forPanels = { for: 'panels', name: 'Round and round', move: 'spin', colors: ['#ff0000', '#00ff00'], speed: 6 };
    // While it's being built it shows on the lights it is for, and on no others.
    let r = await j('POST', '/api/effects/try', { effect: forStrip, deviceIds: [strip, nano] });
    assert.deepStrictEqual([r.ok, r.failed, (await view(strip)).state.effect, (await view(nano)).state.color], [true, [], 'my:try', '#00ff00']);
    await sleep(700); assert.ok(st.info.hue < 20, 'red on the strip: ' + st.info.hue);
    await j('POST', '/api/effects/try', { effect: Object.assign({}, forStrip, { colors: ['#00ff00', '#00ff10'] }), deviceIds: [strip] });
    await sleep(900); assert.ok(st.info.hue > 100 && st.info.hue < 140, 'changed while it plays: ' + st.info.hue);
    await j('POST', '/api/effects/try', {}); // closed without saving
    assert.deepStrictEqual([(await view(strip)).state.color, (await view(strip)).state.effect || null, st.info.hue], ['#0000ff', null, 240], 'back to how it was');
    // Saved: it plays on, and is in the list of its own kind of light only.
    await j('POST', '/api/effects/try', { effect: forStrip, deviceIds: [strip] });
    const a = (await j('POST', '/api/effects', forStrip)).effect;
    await j('POST', '/api/effects/try', { effect: forPanels, deviceIds: [nano, strip] });
    const b = (await j('POST', '/api/effects', forPanels)).effect;
    assert.deepStrictEqual([await mine(strip), await mine(nano)], [['Two reds'], ['Round and round']]);
    assert.deepStrictEqual([(await view(strip)).state.effect, (await view(nano)).state.effect, nl.on], [a.id, b.id, true]);
    const pic = await fetch(base + '/api/devices/' + nano + '/effect.svg?id=' + encodeURIComponent(b.id)); assert.match(await pic.text(), /^<svg/);
    const g = await j('GET', '/api/effects'); assert.ok(g.places.length === (g.svg.match(/<polygon/g) || []).length && g.places.length > 9 && g.effects.length === 2);
    // What the Effect Lab shows of a light, the ones we love first, and the picture of one that is painted panel by panel.
    const lab = await j('GET', '/api/effects/lab?device=' + encodeURIComponent(nano)), of = (n) => lab.list.find((x) => x.name === n);
    assert.deepStrictEqual([lab.kind, lab.layout, lab.places.length > 9, of('Round and round').by, of('Round and round').like.move, of('Cosmic Atoms').like.move, of('Cosmic Atoms').mood], ['panels', 'rings', true, 'me', 'spin', 'atom', 'Lively']);
    assert.deepStrictEqual([(await j('POST', '/api/effects/love', { id: b.id, on: true })).loved, (await j('GET', '/api/effects/lab?device=' + encodeURIComponent(strip))).loved], [[b.id], [b.id]]);
    const film = await j('GET', '/api/effects/film?device=' + encodeURIComponent(nano) + '&id=' + encodeURIComponent(lab.list.find((x) => x.film).id)); assert.ok(film.ok && film.films.length >= lab.places.length);
    assert.strictEqual((await j('GET', '/api/effects/lab?device=nobody')).status, 404);
    // Changed, it stays the same one; the same name twice for one kind of light is refused.
    assert.strictEqual((await j('POST', '/api/effects', Object.assign({ id: a.id }, forStrip, { name: 'Reds', for: 'panels' }))).effect.for, 'strip');
    assert.strictEqual((await j('POST', '/api/effects', Object.assign({}, forStrip, { name: 'reds' }))).status, 400);
    // Deleted while it plays: the first colour stays on, and a scene that had it shows that colour.
    const sc = (await j('POST', '/api/scenes', { name: 'With mine', actions: [{ deviceId: strip, action: 'effect', value: a.id }] }));
    assert.ok((await j('POST', '/api/effects/delete', { id: a.id })).ok);
    const s2 = await j('GET', '/api/state'), left = s2.automation.scenes.find((x) => x.name === 'With mine');
    assert.deepStrictEqual([left.actions[0].action, left.actions[0].value, s2.devices.find((d) => d.id === strip).state.color], ['color', '#ff0000', '#ff0000'], JSON.stringify(sc));
    await j('POST', '/api/scenes/' + left.id + '/delete'); await j('POST', '/api/effects/delete', { id: b.id });
    assert.deepStrictEqual([await mine(strip), await mine(nano)], [[], []]);
    assert.deepStrictEqual((await j('GET', '/api/effects/lab?device=' + encodeURIComponent(strip))).loved, [], 'one that is gone is no favourite any more');
  });

  await t.test('Different colours along a Tapo strip, the way it was seen to take them', async () => {
    const strip = 'tapo-aabbcc000041', st = sim.devices['127.0.0.58'], view = async () => (await j('GET', '/api/state')).devices.find((d) => d.id === strip).state;
    const e = { for: 'strip', name: 'Along', move: 'blocks', colors: ['#ff0000', '#0000ff'], speed: 6 };
    await act(strip, 'color', '#00ff00'); await act(strip, 'brightness', 70);
    // Not looked at yet: one colour after the other, from the hub.
    await j('POST', '/api/effects/try', { effect: e, deviceIds: [strip] }); await sleep(200);
    assert.strictEqual(st.info.lighting_effect.enable, 0);
    for (const [way, custom] of [['a', 0], ['b', 1]]) {
      await act(strip, 'along', way);
      assert.deepStrictEqual((await j('POST', '/api/effects/try', { effect: e, deviceIds: [strip] })).failed, []);
      const le = st.info.lighting_effect;
      assert.deepStrictEqual([le.enable, le.custom, le.type, le.brightness, le.sequence[0], le.sequence[3]], [1, custom, 'sequence', 70, [240, 100, 100], [0, 100, 100]], way + ': it moves away from the start, so the first colour comes last');
      assert.strictEqual((await view()).effect, 'my:try', way);
    }
    await act(strip, 'along', 'c'); await j('POST', '/api/effects/try', { effect: e, deviceIds: [strip] }); await sleep(300);
    const seen = new Set(); for (let i = 0; i < 8; i++) { seen.add(String(st.info.lighting_effect.sequence)); await sleep(250); }
    assert.ok(st.info.lighting_effect.type === 'static' && st.info.lighting_effect.sequence.length === 16 && seen.size > 1, 'painted, and it moves: ' + seen.size);
    assert.deepStrictEqual([(await view()).effect, (await view()).brightness], ['my:try', 70]);
    // Saved, one of the hub's own along it, and a plain colour over it again.
    await act(strip, 'along', 'b');
    const id = (await j('POST', '/api/effects', e)).effect.id;
    assert.deepStrictEqual([(await view()).effect, st.info.lighting_effect.type, st.info.lighting_effect.enable], [id, 'sequence', 1]);
    await act(strip, 'effect', 'tapo:mermaid'); assert.deepStrictEqual([(await view()).effect, st.info.lighting_effect.enable, st.info.lighting_effect.sequence.length], ['tapo:mermaid', 1, 10], 'five colours, and a strong one between each two');
    await act(strip, 'effect', 'tapo:fire'); assert.deepStrictEqual([(await view()).effect, st.info.lighting_effect.enable, st.info.lighting_effect.sequence.length], ['tapo:fire', 1, 8], 'flames along it too');
    st.deaf = 2; await act(strip, 'effect', 'tapo:tide'); // (deaf to the new colours, and to the effect that comes after them)
    assert.strictEqual(st.info.lighting_effect.sequence.length, 8, 'it said yes and carried on'); await sleep(2900);
    assert.deepStrictEqual([st.info.lighting_effect.sequence.length, (await view()).effect], [5, 'tapo:tide'], 'looked at, and told again');
    st.refuse = true; await act(strip, 'effect', id); assert.strictEqual((await view()).effect, id, 'the hub plays it when the strip won\'t'); st.refuse = false;
    await act(strip, 'color', '#00ff00'); assert.deepStrictEqual([st.info.lighting_effect.enable, st.info.hue, (await view()).effect || null], [0, 120, null]);
    await act(strip, 'along', 'none'); assert.strictEqual((await view()).along, 'none');
    await act(strip, 'effect', id); assert.strictEqual(st.info.lighting_effect.enable, 0);
    await act(strip, 'along', ''); await j('POST', '/api/effects/delete', { id });
  });

  await t.test('Nine triangles in a zigzag: their own designs and movements', async () => {
    const nl = sim.devices['127.0.0.29'], id = (await j('GET', '/api/state')).devices.find((d) => d.adapter === 'nanoleaf').id, view = async () => (await j('GET', '/api/state')).devices.find((d) => d.id === id).state;
    const row = [[75, 217, 1], [150, 173], [225, 217, 1], [300, 173], [300, 87, 1], [375, 43], [450, 87, 1], [525, 43], [600, 87, 1]].map((p, i) => ({ panelId: 10 + i, x: p[0], y: p[1] }));
    Object.assign(nl, { model: 'NL22', panels: row });
    await act(id, 'brightness', 55); for (let i = 0; i < 30 && !(await view()).effects.some((e) => e.name === 'Zigzag'); i++) await sleep(200);
    const names = (await view()).effects.map((e) => e.name);
    assert.ok(names.includes('Zigzag') && names.includes('Campfire') && !names.includes('Christmas wreaths') && !names.includes('Spinning Planets'));
    const g = await j('GET', '/api/effects?device=' + id); assert.deepStrictEqual([g.layout, g.places.length], ['row', 9]);
    assert.ok((await act(id, 'effect', 'Hub Zigzag')).ok); assert.strictEqual((await view()).effect, 'Hub Zigzag');
    const rings = (await j('POST', '/api/effects', { for: 'panels', name: 'For rings', move: 'orbit', colors: ['#ff0000'] })).effect, zig = (await j('POST', '/api/effects', { for: 'panels', name: 'For the zigzag', move: 'meet', colors: ['#ff0000'] })).effect;
    assert.deepStrictEqual((await view()).effects.filter((e) => e.by === 'me').map((e) => e.name), ['For the zigzag']);
    Object.assign(nl, { model: null, panels: null });
    await act(id, 'brightness', 70); for (let i = 0; i < 30 && !(await view()).effects.some((e) => /wreaths/.test(e.name)); i++) await sleep(200);
    assert.deepStrictEqual((await view()).effects.filter((e) => e.by === 'me').map((e) => e.name), ['For rings']);
    for (const e of [rings, zig]) await j('POST', '/api/effects/delete', { id: e.id });
  });

  await t.test('Every effect on a Tapo strip and a Nanoleaf really starts when picked', async () => {
    const strip = 'tapo-aabbcc000041', st = sim.devices['127.0.0.58'], view = async (id) => (await j('GET', '/api/state')).devices.find((d) => d.id === id);
    const fxOf = async (id, own) => (await view(id)).state.effects.map((e) => e.id).filter((e) => /^fx:/.test(e) !== own);
    await act(strip, 'power', true); // read once after logging in
    const all = await fxOf(strip, true), own = all.filter((e) => /^strip:/.test(e)), mine = all.filter((e) => /^tapo:/.test(e)), hub = await fxOf(strip, false);
    assert.ok(own.length === 15 && mine.length === 100 && hub.length === 41, [own.length, mine.length, hub.length].join());
    for (const e of own) {
      const [r] = await Promise.all([act(strip, 'effect', e), act(strip, 'effect', e)]); // tapped twice in a hurry
      assert.ok(r.ok, e + ': ' + r.error);
      assert.deepStrictEqual([st.info.device_on, st.info.lighting_effect.enable, st.info.lighting_effect.id], [true, 1, require('../adapters/tapo-official').OFFICIAL[e.slice(6)].id]);
      assert.strictEqual((await view(strip)).state.effect, e);
    }
    await act(strip, 'brightness', 35);
    assert.deepStrictEqual([st.info.lighting_effect.brightness, st.info.lighting_effect.enable], [35, 1], 'dimmed, and the effect plays on');
    for (const e of hub.concat(mine)) {
      await act(strip, 'effect', own[0]);
      st.info.hue = -1;
      const r = await act(strip, 'effect', e);
      assert.ok(r.ok, e + ': ' + r.error);
      assert.strictEqual(st.info.lighting_effect.enable, 0, e + ': the strip\'s own effect must make way');
      if (e !== 'fx:tree') assert.notStrictEqual(st.info.hue, -1, e + ' sent a colour');
      assert.strictEqual((await view(strip)).state.effect, e);
    }
    // One that goes up and down: a part of how bright the strip is set, which the slider keeps showing, and gets back afterwards.
    await act(strip, 'color', '#ff0000'); await act(strip, 'brightness', 50); await act(strip, 'effect', 'tapo:heartbeat');
    const levels = new Set(); for (let i = 0; i < 16; i++) { levels.add(st.info.brightness); await new Promise((r) => setTimeout(r, 100)); }
    assert.deepStrictEqual(Array.from(levels).sort((a, b) => a - b), [5, 50]);
    assert.strictEqual((await view(strip)).state.brightness, 50);
    await act(strip, 'brightness', 80); await new Promise((r) => setTimeout(r, 1500));
    assert.ok([8, 80].includes(st.info.brightness), 'dimmed while it plays: ' + st.info.brightness); assert.strictEqual((await view(strip)).state.brightness, 80);
    await act(strip, 'power', false); assert.strictEqual(st.info.device_on, false);
    await act(strip, 'power', true); assert.strictEqual((await view(strip)).state.effect, 'tapo:heartbeat');
    await act(strip, 'color', '#00ff00'); assert.deepStrictEqual([st.info.hue, st.info.brightness], [120, 80], 'a plain colour is as bright as the strip was set');
    st.refuse = true;
    const r = await act(strip, 'effect', 'strip:rainbow');
    assert.ok(r.ok && r.note, JSON.stringify(r));
    assert.strictEqual((await view(strip)).state.effect, 'fx:rainbow', 'the hub plays it when the strip won\'t');
    st.refuse = false;
    await act(strip, 'power', false);

    const id = (await j('GET', '/api/state')).devices.find((d) => d.adapter === 'nanoleaf').id, nl = sim.devices['127.0.0.29'];
    for (const e of await fxOf(id, true)) {
      await act(id, 'effect', 'fx:party'); // a hub effect must not come back over it
      nl.on = false;
      const r = await act(id, 'effect', e); assert.ok(r.ok, e + ': ' + r.error);
      if (!/^Hub (?!Lava)/.test(e)) await new Promise((ok) => setTimeout(ok, 1700));
      assert.deepStrictEqual([nl.on, nl.mode, nl.effect], [true, 'effect', e]);
    }
    const W = require('../core/wreaths').NAME;
    assert.ok((await act(id, 'effect', W)).ok);
    assert.deepStrictEqual([nl.effect, nl.added.animName, nl.added.animType], [W, W, 'custom'], 'the wreaths are put on it and play');
    await act(id, 'effect', 'Forest'); nl.slowMs = 60;
    assert.ok((await act(id, 'effect', W)).ok);
    assert.deepStrictEqual([(await view(id)).state.effect, nl.added.animType], [W, 'custom'], 'one that is slow to change is waited for, not given up on');
    nl.slowMs = 0;
    nl.full = true; // 50 saved: every new one gets a bare 400
    await act(id, 'effect', 'Forest');
    assert.ok((await act(id, 'effect', W)).ok);
    assert.deepStrictEqual([nl.effect, nl.shown.animType, (await view(id)).state.effect], ['*Dynamic*', 'custom', W], 'shown without saving it');
    await act(id, 'power', false); nl.shown = null; await act(id, 'power', true);
    assert.deepStrictEqual([nl.shown && nl.shown.animName, (await view(id)).state.effect], [W, W], 'and again when it is switched on');
    nl.refuseCustom = true;
    const lv = await act(id, 'effect', W);
    assert.ok(lv.ok && !lv.note, JSON.stringify(lv));
    await new Promise((ok) => setTimeout(ok, 150));
    assert.deepStrictEqual([nl.effect, (await view(id)).state.effect, nl.painted.length], ['*ExtControl*', W, 34], 'painted live by the hub');
    assert.ok(nl.painted.some((c) => c[0] > 200 && c[1] < 60) && nl.painted.some((c) => c[1] > 100 && c[0] < 60), 'red and green panels at once');
    await act(id, 'color', '#0000ff'); nl.painted = null; await new Promise((ok) => setTimeout(ok, 1200));
    assert.strictEqual(nl.painted, null, 'not over a plain colour');
    nl.refuseLive = true; nl.full = false;
    assert.ok((await act(id, 'effect', 'Hub Lava Lamp')).ok);
    assert.deepStrictEqual([nl.effect, nl.added.animType], ['Hub Lava Lamp', 'plugin'], 'its own movement when it won\'t be painted at all');
    nl.refuseCustom = nl.refuseLive = false;
    const fx = (await view(id)).state.effects, nor = fx.find((e) => e.id === 'Northern Lights');
    assert.deepStrictEqual([nor.move, nor.by, nor.colors.length, fx[0].by], ['Wheel', undefined, 2, 'hub'], 'told apart, with colours');
    assert.match(await (await fetch('http://127.0.0.1:' + PORT + '/api/devices/' + id + '/effect.svg?id=' + encodeURIComponent('Hub Lava Lamp'))).text(), /^<svg/);
    nl.refuse = true;
    assert.ok((await act(id, 'effect', W)).ok);
    assert.strictEqual((await view(id)).state.effect, 'fx:noel', 'the hub plays the colours when it won\'t take the design');
    nl.refuse = false;
    assert.match((await act(id, 'effect', 'Deleted one')).error, /isn't on the Nanoleaf/);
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
    // The eero app's own Profiles are left out until asked for: the hub's groups start from scratch.
    assert.ok(!s.devices.find((d) => d.id === 'eeroprofile-55'), 'eero profile hidden at first');
    assert.ok(bridge.state.profiles.length, 'their names are listed in Wi-Fi groups');
    assert.ok((await act('eero-account', 'showProfiles', true)).ok);
    s = await j('GET', '/api/state');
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
    // Moving a device between groups, and a group that still lists a device eero has forgotten.
    const eeroState = async () => (await j('GET', '/api/state')).devices.find((d) => d.id === 'eero-account').state;
    const macOf = 'aa:00:00:00:00:02', samId = (await eeroState()).groups.find((x) => x.name === 'Sam').id;
    assert.ok((await act('eero-account', 'moveClient', { mac: macOf, newName: 'Mia' })).ok);
    assert.deepStrictEqual((await eeroState()).groups.map((x) => [x.name, x.macs.includes(macOf)]), [['Sam', false], ['Mia', true]]);
    assert.ok((await act('eero-account', 'setClientType', { mac: macOf, type: 'game_console' })).ok);
    assert.strictEqual((await eeroState()).clients.find((c) => c.mac === macOf).type, 'game_console');
    assert.ok((await act('eero-account', 'moveClient', { mac: macOf, groupId: samId })).ok);
    const miaId = (await eeroState()).groups.find((x) => x.name === 'Mia').id;
    await act('eero-account', 'saveGroup', { id: miaId, name: 'Mia', macs: ['ff:ff:ff:ff:ff:01', 'aa:00:00:00:00:03'] });
    assert.ok((await act('eerogroup-' + miaId, 'power', false)).ok, 'the forgotten device is skipped');
    assert.strictEqual(sim.devices['127.0.0.40'].clients[2].paused, true);
    await act('eerogroup-' + miaId, 'power', true);
    await act('eero-account', 'deleteGroup', miaId);
    await act('eeroprofile-55', 'power', false);
    assert.strictEqual(sim.devices['127.0.0.40'].profiles[0].paused, true);
    // Hiding them again takes their tiles away; the hub's own group stays.
    assert.ok((await act('eero-account', 'showProfiles', false)).ok);
    s = await j('GET', '/api/state');
    assert.ok(!s.devices.find((d) => d.id === 'eeroprofile-55'), 'profile tile gone');
    assert.ok(s.devices.find((d) => d.id === tile.id), 'group kept');

    // One set of groups, here and in the eero app.
    const cloud = sim.devices['127.0.0.40'], mac = (n) => 'aa:00:00:00:00:0' + n;
    // A monitor eero only knows as "Samsung": the hub's own name for it is there too, on or off.
    const tv = (await j('GET', '/api/state')).devices.find((d) => d.adapter === 'samsungtv');
    cloud.clients.push({ url: '/2.2/networks/777/devices/g8', mac: tv.info.mac.toUpperCase(), hostname: 'Samsung', manufacturer: 'Samsung', connected: false, paused: false });
    await act('eero-account', 'sync');
    const g8 = (await eeroState()).clients.find((c) => c.mac === tv.info.mac.toLowerCase());
    assert.deepStrictEqual([g8.name, g8.inEero], [tv.name.replace('[TV] ', ''), 'Samsung']); cloud.clients.pop();
    const inEero = () => cloud.profiles.map((p) => [p.name, p.devices.map((d) => d.mac.slice(-1)).join('')]);
    cloud.profiles[0].paused = false;
    assert.ok((await act('eero-account', 'syncGroups', true)).ok);
    assert.deepStrictEqual(inEero(), [['Kids', ''], ['Sam', '12']], 'the hub group is in eero, eero\'s own is kept');
    assert.deepStrictEqual((await eeroState()).groups.map((x) => x.name), ['Kids', 'Sam']);
    const kids = (await eeroState()).groups.find((x) => x.name === 'Kids');
    assert.ok((await act('eero-account', 'moveClient', { mac: mac(2), groupId: kids.id })).ok);
    assert.deepStrictEqual(inEero(), [['Kids', '2'], ['Sam', '1']]);
    assert.ok((await act(tile.id, 'power', false)).ok);
    assert.strictEqual(cloud.profiles[1].paused, true, 'blocking uses eero\'s own switch for the group');
    assert.deepStrictEqual(cloud.clients.map((c) => c.paused), [true, false, false], 'and each device in it, nobody else');
    cloud.clients[0].paused = false; await act('eero-account', 'sync');
    assert.strictEqual(cloud.clients[0].paused, true, 'one that slips through is caught at the next look');
    // The phone turns up under a new private address, and the old one goes quiet.
    cloud.clients[0].connected = false;
    const phone = (n, name) => ({ url: '/2.2/networks/777/devices/aa:00:00:00:00:' + n, mac: 'aa:00:00:00:00:' + n, nickname: name, manufacturer: 'Apple', ip: '192.168.4.5' + n[1], connected: true, paused: false });
    cloud.clients.push(phone('07', "Sam's iPhone"), phone('08', 'iPhone')); await act('eero-account', 'sync');
    assert.deepStrictEqual(cloud.clients.slice(3).map((c) => c.paused), [true, false], 'the same name is the same phone; a plain "iPhone" could be anyone\'s');
    cloud.clients[3].connected = false; await act('eero-account', 'sync'); assert.strictEqual(cloud.clients[3].paused, true, 'also while it is away');
    assert.ok((await act(tile.id, 'power', true)).ok);
    assert.deepStrictEqual(cloud.clients.map((c) => c.paused), [false, false, false, false, false], 'unblocked: everyone is let go');
    cloud.clients.splice(3); cloud.clients[0].connected = true;
    cloud.ignorePause = true; const slow = await act(tile.id, 'power', false); cloud.ignorePause = false;
    assert.ok(slow.ok && /hasn't confirmed it for Sam's iPhone/.test(slow.note), JSON.stringify(slow));
    await act('eero-account', 'sync'); assert.strictEqual(cloud.clients[0].paused, true, 'the hub kept trying');
    const one = await act('eero-account', 'pauseClient', { mac: mac(1), paused: false });
    assert.match(one.error, /whole group Sam is blocked/);
    // Changed in the eero app: name, blocking and members all show here.
    Object.assign(cloud.profiles[1], { name: 'Samuel', paused: false, devices: [] }); cloud.clients[0].nickname = 'New phone';
    assert.ok((await act('eero-account', 'sync')).ok);
    s = await j('GET', '/api/state');
    assert.deepStrictEqual([s.devices.find((d) => d.id === tile.id).name, s.devices.find((d) => d.id === tile.id).state.on], ['Samuel', true]);
    assert.ok((await eeroState()).clients.some((c) => c.name === 'New phone'));
    assert.strictEqual(cloud.clients[0].paused, false, 'unblocked in the eero app: let go here too');
    // Blocked or unblocked on either side, one device or a group: both sides agree.
    const inHub = async (n) => { const c = (await eeroState()).clients.find((x) => x.mac === mac(n)); return !!(c.paused || c.blockedOther); };
    const groupOn = async () => (await j('GET', '/api/state')).devices.find((d) => d.id === tile.id).state.on;
    for (const on of [true, false]) {
      assert.ok((await act('eero-account', 'pauseClient', { mac: mac(3), paused: on })).ok);
      assert.deepStrictEqual([cloud.clients[2].paused, await inHub(3)], [on, on], 'hub to eero');
    }
    for (const on of [true, false]) {
      cloud.clients[2].paused = on; await act('eero-account', 'sync');
      assert.strictEqual(await inHub(3), on, 'eero to hub');
    }
    assert.ok((await act('eero-account', 'moveClient', { mac: mac(1), groupId: tile.id.replace('eerogroup-', '') })).ok);
    for (const on of [false, true]) {
      assert.ok((await act(tile.id, 'power', on)).ok);
      assert.deepStrictEqual([cloud.profiles[1].paused, await groupOn(), await inHub(1)], [!on, on, !on], 'group, hub to eero');
    }
    for (const on of [false, true]) {
      cloud.profiles[1].paused = !on; await act('eero-account', 'sync');
      assert.deepStrictEqual([await groupOn(), await inHub(1)], [on, !on], 'group, eero to hub');
    }
    cloud.ignorePause = true;
    assert.match((await act('eero-account', 'pauseClient', { mac: mac(3), paused: true })).error, /did not block/);
    cloud.ignorePause = false;
    assert.ok((await act('eero-account', 'moveClient', { mac: mac(1) })).ok);
    // eero says yes but doesn't do it: the hub says so.
    cloud.ignoreMoves = true;
    assert.strictEqual((await act('eero-account', 'moveClient', { mac: mac(2), groupId: tile.id.replace('eerogroup-', '') })).ok, false);
    cloud.ignoreMoves = false;
    // Names: the newest one wins, wherever it was typed, even after eero turned down the hub's.
    const named = async () => { await act('eero-account', 'sync'); return (await j('GET', '/api/state')).devices.find((d) => d.id === 'eero-account').state.clients.find((c) => c.mac === mac(1)).name; };
    cloud.ignoreNames = true; await act('eero-account', 'renameClient', { mac: mac(1), name: 'Hub name' });
    assert.strictEqual(await named(), 'Hub name');
    cloud.ignoreNames = false; cloud.clients[0].nickname = 'Eero name'; assert.strictEqual(await named(), 'Eero name');
    await act('eero-account', 'renameClient', { mac: mac(1), name: 'Hub again' });
    assert.deepStrictEqual([await named(), cloud.clients[0].nickname], ['Hub again', 'Hub again']);
    cloud.clients[0].nickname = 'Eero again'; assert.strictEqual(await named(), 'Eero again');
    // eero's real block: thrown off the Wi-Fi, and gone from eero's own lists. The hub still knows them and lets every one back into its group.
    cloud.noBlock = false; const gid = tile.id.replace('eerogroup-', ''), last = (list) => list.map((c) => c.mac.slice(-1)).sort().join('');
    for (const n of [1, 2]) assert.ok((await act('eero-account', 'moveClient', { mac: mac(n), groupId: gid })).ok);
    const off = await act(tile.id, 'power', false);
    assert.deepStrictEqual([off.ok, off.note, last(cloud.black), last(cloud.clients)], [true, undefined, '12', '3']);
    await act('eero-account', 'sync');
    let g1 = (await eeroState()).groups.find((x) => x.id === gid);
    assert.deepStrictEqual([g1.macs.slice().sort(), await groupOn(), await inHub(1), await inHub(2), await inHub(3)], [[mac(1), mac(2)], false, true, true, false], 'still in the group, and shown as blocked');
    assert.ok((await eeroState()).clients.some((c) => c.name === 'Sams-MacBook-Air'), 'with its name');
    cloud.keepOut = true; assert.match((await act(tile.id, 'power', true)).error, /did not let everyone/); cloud.keepOut = false;
    assert.ok((await act(tile.id, 'power', true)).ok); await act('eero-account', 'sync');
    assert.deepStrictEqual([cloud.black.length, last(cloud.clients), cloud.clients.some((c) => c.paused), last(cloud.profiles.find((p) => p.name === 'Samuel').devices)], [0, '123', false, '12'], 'all back, online, in the same group');
    // One eero won't block is paused instead, and that is said.
    cloud.cantBlock = mac(1); const half = await act(tile.id, 'power', false);
    assert.match(half.note, /wouldn't take .* off the Wi-Fi/); assert.deepStrictEqual([last(cloud.black), cloud.clients.find((c) => c.mac === mac(1)).paused], ['2', true]);
    cloud.cantBlock = null; cloud.profiles.find((p) => p.name === 'Samuel').paused = false; await act('eero-account', 'sync'); await act('eero-account', 'sync');
    assert.deepStrictEqual([cloud.black.length, cloud.clients.some((c) => c.paused)], [0, false], 'unblocked in the eero app: everyone is let back');
    // One device; one that was blocked in the eero app can be let back from here too.
    assert.ok((await act('eero-account', 'pauseClient', { mac: mac(3), paused: true })).ok);
    assert.deepStrictEqual([last(cloud.black), await inHub(3)], ['3', true]);
    assert.ok((await act('eero-account', 'pauseClient', { mac: mac(3), paused: false })).ok); assert.strictEqual(cloud.black.length, 0);
    cloud.black = cloud.clients.splice(cloud.clients.findIndex((c) => c.mac === mac(3)), 1); await act('eero-account', 'sync'); assert.strictEqual(await inHub(3), true);
    assert.ok((await act('eero-account', 'pauseClient', { mac: mac(3), paused: false })).ok); assert.strictEqual(cloud.black.length, 0);
    cloud.noBlock = true; cloud.clients.sort((a, b) => (a.mac < b.mac ? -1 : 1)); await act('eero-account', 'sync');
    for (const n of [1, 2]) assert.ok((await act('eero-account', 'moveClient', { mac: mac(n) })).ok);
    // Back to how the tests after this one expect it.
    await act('eero-account', 'deleteGroup', kids.id);
    assert.deepStrictEqual(inEero(), [['Samuel', '']], 'deleted in eero too');
    assert.ok((await act('eero-account', 'syncGroups', false)).ok);
    await act('eero-account', 'saveGroup', { id: tile.id.replace('eerogroup-', ''), name: 'Sam', macs: [mac(1), mac(2)] });
    cloud.clients[0].nickname = "Sam's iPhone"; cloud.clients[1].device_type = undefined; await act('eero-account', 'sync');
    assert.deepStrictEqual(cloud.clients.map((c) => c.paused), [false, false, false]);
  });

  await t.test('Arlo: log in with emailed code, cameras with pictures, arm and disarm', async () => {
    const wrongPw = await j('POST', '/api/accounts/arlo/login', { fields: { email: 'me@example.com', password: 'x' } });
    assert.strictEqual(wrongPw.ok, false);
    assert.match(JSON.stringify(wrongPw), /Wrong email or password/);
    // Arlo's bot check refuses twice in a row: it says the password wasn't checked.
    const fake = sim.devices['127.0.0.41'];
    fake.blockNext = 2;
    const blocked = await j('POST', '/api/accounts/arlo/login', { fields: { email: 'me@example.com', password: 'arlo-pass' } });
    assert.strictEqual(blocked.ok, false);
    assert.match(JSON.stringify(blocked), /before your password was checked/);
    // Refused once, then let through: the automatic retry logs in.
    fake.blockNext = 1;
    const step1 = await j('POST', '/api/accounts/arlo/login', { fields: { email: 'me@example.com', password: 'arlo-pass' } });
    assert.strictEqual(step1.step, 'code', JSON.stringify(step1));
    assert.strictEqual(fake.blockNext, 0, 'the block was used up by the first try');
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

  await t.test('tablet volume: reads and sets it, or says what to do', async () => {
    const r = await fetch(base + '/api/tablet/volume');
    assert.strictEqual(r.status, 501);
    assert.match((await r.json()).error, /Home app/);
  });

  await t.test('Arlo doorbell: ring event, live view, stream stops when nobody watches', async () => {
    const arlo = sim.devices['127.0.0.42'];
    await arlo.ready;
    assert.ok(!arlo.mqttError, arlo.mqttError);
    let s = await j('GET', '/api/state');
    const bell = s.devices.find((d) => d.id === 'arlo-db1');
    assert.ok(bell && bell.caps.includes('doorbell') && bell.caps.includes('live'), 'doorbell tile');
    // The hub connects to Arlo's event service and subscribes.
    for (let i = 0; i < 40 && !arlo.mqtt.includes('u/U1/in/#'); i++) await sleep(250);
    assert.ok(arlo.mqtt.includes('u/U1/in/#'), 'subscribed: ' + arlo.mqtt);
    assert.ok(arlo.mqtt.includes('d/XC-DB1/out/doorbells/DB1/#'));
    assert.strictEqual(arlo.origin, 'https://my.arlo.com');

    // Listen to the dashboard's event stream, then press the doorbell.
    const ctl = new AbortController();
    const events = [];
    const sse = await fetch(base + '/api/events', { signal: ctl.signal });
    (async () => {
      const dec = new TextDecoder();
      try { for await (const chunk of sse.body) events.push(dec.decode(chunk)); } catch (e) {}
    })();
    await sleep(300);
    await arlo.publish('d/XC-DB1/out/doorbells/DB1/state', { resource: 'doorbells/DB1', action: 'is', properties: { buttonPressed: true } });
    await arlo.publish('d/XC-DB1/out/doorbells/DB1/state', { resource: 'doorbells/DB1', action: 'is', properties: { buttonPressed: true } }); // a repeat is ignored
    await arlo.publish('d/XC-BASE1/out/cameras/CAM1/state', { resource: 'cameras/CAM1', action: 'is', properties: { motionDetected: true } });
    for (let i = 0; i < 40 && !events.join('').includes('event: motion'); i++) await sleep(250);
    const all = events.join('');
    assert.strictEqual((all.match(/event: doorbell/g) || []).length, 1, all.slice(-500));
    assert.match(all, /"id":"arlo-db1","name":"Front doorbell"/);
    assert.ok(arlo.pings.includes('DB1 subscriptions/U1_web') && arlo.pings.includes('BASE1 subscriptions/U1_web') && !arlo.pings.some((x) => /CAM1/.test(x)), 'keeps listening, without waking the cameras');
    assert.match(all, /event: motion\ndata: \{"id":"arlo-cam1"/);

    // The ring started the doorbell's stream straight away.
    for (let i = 0; i < 40 && !arlo.streams.length; i++) await sleep(250);
    assert.deepStrictEqual(arlo.streams[0], { to: 'DB1', camera: 'DB1', xcloud: 'XC-DB1' });
    const pl = await fetch(base + '/live/arlo-db1/main/index.m3u8');
    assert.strictEqual(pl.status, 200);
    const text = await pl.text();
    assert.match(text, /#EXTM3U/);
    const seg = /^(seg\d+\.ts)$/m.exec(text)[1];
    const ts = await fetch(base + '/live/arlo-db1/main/' + seg);
    assert.strictEqual(ts.headers.get('content-type'), 'video/mp2t');
    assert.ok((await ts.arrayBuffer()).byteLength > 1000);
    assert.strictEqual((await fetch(base + '/live/arlo-db1/main/..%2f..%2fstore.json')).status, 404);
    s = await j('GET', '/api/state');
    assert.strictEqual(s.live['arlo-db1'].main.state, 'live');
    assert.strictEqual(s.live['arlo-db1'].main.codec, 'h264');

    // Plain cameras without a stream say so.
    assert.strictEqual((await fetch(base + '/live/kasa-50c7bf000013/sub/index.m3u8')).status, 503);

    // Nobody watching for a while: the stream is stopped.
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      s = await j('GET', '/api/state');
      if (!s.live['arlo-db1']) break;
    }
    assert.ok(!s.live['arlo-db1'], 'stream stopped');
    // Somebody walks up to it: its camera is woken before they press. Not for one that plays only when tapped.
    const walk = () => arlo.publish('d/XC-DB1/out/doorbells/DB1/state', { resource: 'doorbells/DB1', action: 'is', properties: { motionDetected: true } }), n0 = arlo.streams.length;
    await j('POST', '/api/settings', { tapLive: ['arlo-db1'] }); await walk(); await sleep(600); assert.strictEqual(arlo.streams.length, n0);
    await j('POST', '/api/settings', { tapLive: [] }); await sleep(4600); await walk();
    for (let i = 0; i < 40 && arlo.streams.length === n0; i++) await sleep(100);
    assert.strictEqual(arlo.streams.length, n0 + 1);

    // Test ring button in Settings.
    await j('POST', '/api/doorbell/test', {});
    await sleep(300);
    ctl.abort();
    assert.match(events.join(''), /"test":true/);
    const st = await j('GET', '/api/doorbell/status');
    assert.strictEqual(st.last.name, 'Front doorbell', 'the last real ring is remembered, not the test one');
    // Each kind of sound has its own volume.
    await j('POST', '/api/volumes', { bell: 0.3, timer: 0, message: 7, nova: 0.5, other: 1 });
    s = await j('GET', '/api/state');
    assert.deepStrictEqual([s.settings.chimeVolume, s.settings.volumes, s.voice.volume], [0.3, { timer: 0, message: 1 }, 0.5]);
    await j('POST', '/api/volumes', { bell: 0.8, timer: 1, nova: 1 });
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
    await act('twinkly-tree', 'color', '#ff0000');
    await act('sensibo-P1', 'climate', { on: true, mode: 'heat', targetTemperature: 23 });
    const r = await j('POST', '/api/scenes', { name: 'Evening', deviceIds: ['twinkly-tree', 'sensibo-P1'] });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(r.scene.actions.map((x) => x.action), ['power', 'brightness', 'color', 'climate']);
    await act('twinkly-tree', 'power', false);
    await act('sensibo-P1', 'power', false);
    const run = await j('POST', '/api/scenes/' + r.scene.id + '/run');
    assert.ok(run.ok, JSON.stringify(run));
    assert.deepStrictEqual(sim.devices['127.0.0.10'].color, [255, 0, 0]);
    const pod = sim.devices['127.0.0.43'].pod;
    assert.deepStrictEqual([pod.acState.on, pod.acState.mode, pod.acState.targetTemperature], [true, 'heat', 23]);
    const sch = await j('POST', '/api/schedules', { name: 'Evening lights', time: '18:00', days: [0, 6], sceneId: r.scene.id });
    assert.ok(sch.ok, sch.error);
    const ms = await j('POST', '/api/schedules', { name: 'Tree glow', time: '17:30', days: [1], steps: [
      { deviceId: 'twinkly-tree', action: 'power', value: true }, { deviceId: 'twinkly-tree', action: 'brightness', value: 40 }] });
    assert.ok(ms.ok && ms.schedule.steps.length === 2, 'a light schedule can switch on and dim');
    await j('POST', '/api/schedules/' + ms.schedule.id + '/delete');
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
    await act('twinkly-tree', 'power', false);

    r = await j('POST', '/api/assistant/chat', { conv: 't1', text: 'Put the heat pump to 22 and the tree on' });
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.reply, 'Done.');
    assert.strictEqual(r.done.length, 2);
    const pod = sim.devices['127.0.0.43'].pod;
    assert.deepStrictEqual([pod.acState.on, pod.acState.mode, pod.acState.targetTemperature], [true, 'heat', 22]);
    assert.notStrictEqual(sim.devices['127.0.0.10'].mode, 'off');
    // What was sent to Claude
    const req1 = claude.requests[0];
    assert.strictEqual(req1.body.model, 'claude-sonnet-5-5');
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

  await t.test('weather from the Weather Underground station', async () => {
    let r = await j('POST', '/api/weather/settings', { stationId: 'IHOLMAN12', apiKey: 'wrong', units: 'm' });
    assert.match(r.error, /didn't accept/);
    r = await j('POST', '/api/weather/settings', { stationId: 'IHOLMAN12', apiKey: 'wu-key', units: 'm' });
    assert.ok(r.ok);
    const s = await j('GET', '/api/state');
    assert.strictEqual(s.weather.data.temp, 21.4);
    assert.strictEqual(s.weather.data.rainToday, 2.8);
    assert.strictEqual(s.weather.data.forecast.high, 23);
    assert.strictEqual(s.weather.data.forecast.days.length, 5);
    assert.strictEqual(s.weatherSettings.stationId, 'IHOLMAN12');
    const days = (await j('GET', '/api/weather/days')).days, y = new Date(); y.setDate(y.getDate() - 1);
    assert.strictEqual(days.length, 6);
    assert.strictEqual(days[0].day.slice(6), String(y.getDate()).padStart(2, '0'), 'yesterday first');
    assert.strictEqual(days[0].top.gust.v, 40 + y.getDate());
    const at = new Date(days[0].top.gust.t); assert.deepStrictEqual([at.getDate(), at.getHours(), at.getMinutes()], [y.getDate(), 15, 40]);
    assert.strictEqual((await j('GET', '/api/weather/history/' + days[0].day)).points.length, 288);
    assert.ok(!JSON.stringify(s).includes('wu-key'), 'API key not sent to the dashboard');
  });

  await t.test('a question that is not about the home goes to Gemini, never "did you mean" some device', async () => {
    const names = (await j('GET', '/api/state')).automation.scenes.concat((await j('GET', '/api/state')).devices).map((x) => x.name).slice(0, 8);
    for (const q of ['who sings that song about the star', 'tell me something about kitchens'].concat(names.map((n) => 'what do you think of ' + n + 'ish things'))) {
      const r = await j('POST', '/api/voice/command', { text: q, source: 'wall', onlyKnown: true });
      assert.ok(r.unhandled || !/did you mean/i.test(r.reply), q + ' -> ' + r.reply);
      const f = await j('POST', '/api/voice/command', { text: q, source: 'wall', noGuess: true });
      assert.ok(!/did you mean/i.test(f.reply), q + ' -> ' + f.reply);
    }
  });

  await t.test('photos from a shared album', async () => {
    let r = await j('POST', '/api/photos/add', { url: 'http://127.0.0.46:8081/album/holiday' });
    assert.ok(r.ok, r.error);
    let s;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      s = await j('GET', '/api/state');
      if (s.photos.photos.length === 4) break;
    }
    assert.strictEqual(s.photos.photos.length, 4);
    assert.strictEqual(s.photos.albums[0].title, 'Summer at the bach');
    assert.ok(sim.devices['127.0.0.46'].fetched.every((u) => u.endsWith('=w1920-h1200-no')));
    const img = await fetch(base + s.photos.photos[0]);
    assert.strictEqual(img.headers.get('content-type'), 'image/jpeg');
    assert.ok((await img.arrayBuffer()).byteLength > 5000);
    assert.strictEqual((await fetch(base + '/photos/../store.json')).status, 404);
    // A photo taken out of the album goes from the slideshow at the next check.
    sim.devices['127.0.0.46'].count = 3;
    r = await j('POST', '/api/photos/sync', {});
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      s = await j('GET', '/api/state');
      if (s.photos.photos.length === 3) break;
    }
    assert.strictEqual(s.photos.photos.length, 3);
    r = await j('POST', '/api/photos/add', { url: 'https://example.com/x' });
    assert.ok(r.ok, 'any host allowed in tests');
    await j('POST', '/api/photos/remove', { id: r.albums.find((a) => a.url.includes('example')).id });
  });

  await t.test('Google sign-in, calendar and shopping list', async () => {
    const g = sim.devices['127.0.0.47'];
    let r = await j('POST', '/api/google/settings', { clientId: g.clientId, clientSecret: g.clientSecret });
    assert.ok(r.ok, r.error);
    r = await j('POST', '/api/google/signin', {});
    assert.ok(r.ok, r.error);
    assert.match(r.url, /code_challenge_method=S256/);
    assert.match(r.url, /access_type=offline/);
    // The fake consent page approves at once and says where the browser would go next.
    const consent = await (await fetch(r.url)).json();
    assert.ok(consent.redirect.startsWith('http://127.0.0.1:' + PORT + '/oauth/google?code='));
    const page = await (await fetch(consent.redirect)).text();
    assert.match(page, /Signed in/);
    let s = await j('GET', '/api/state');
    assert.ok(s.google.signedIn);
    assert.strictEqual(s.google.account, 'me@example.com');
    assert.deepStrictEqual(s.google.events.map((e) => e.title), ['Kitchen install – Hutt', 'Swimming lessons', 'Quote: deck repair', 'Mum & Dad for dinner', 'Wellington Anniversary']);
    assert.strictEqual(s.google.events[4].allDay, true);
    assert.ok(!JSON.stringify(s).includes(g.clientSecret) && !JSON.stringify(s).includes(g.refresh), 'secrets not sent to the dashboard');

    // A second use of the same sign-in link is refused.
    assert.match(await (await fetch(consent.redirect)).text(), /expired/);

    // Add and delete an event.
    const d = new Date(Date.now() + 86400000);
    const date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    r = await j('POST', '/api/google/event', { title: 'Pick up timber', date, start: '07:30', calendarId: 'family#cal' });
    assert.ok(r.ok, r.error);
    const made = g.events['family#cal'].find((e) => e.summary === 'Pick up timber');
    assert.strictEqual(made.start.dateTime, date + 'T07:30:00');
    assert.strictEqual(made.end.dateTime, date + 'T08:30:00');
    r = await j('POST', '/api/google/event', { title: 'Nope', date, calendarId: 'holidays#cal' });
    assert.ok(!r.ok);
    r = await j('POST', '/api/google/event-delete', { calendarId: 'family#cal', id: made.id });
    assert.ok(r.ok, r.error);
    assert.ok(!g.events['family#cal'].some((e) => e.summary === 'Pick up timber'));

    // Shopping list: the hub makes a "Shopping" list in Google Tasks and uses it.
    r = await j('POST', '/api/google/shop-add', { items: ['Milk', 'Bread', 'milk'] });
    assert.ok(r.ok, r.error);
    const list = g.lists.find((l) => l.title === 'Shopping');
    assert.deepStrictEqual(g.tasks[list.id].map((x) => x.title), ['Milk', 'Bread']);
    s = await j('GET', '/api/state');
    const milk = s.google.shopping.items.find((x) => x.title === 'Milk');
    r = await j('POST', '/api/google/shop-done', { id: milk.id, done: true });
    assert.strictEqual(g.tasks[list.id][0].status, 'completed');
    // Added on someone's phone: shows up on the hub at the next check.
    g.tasks[list.id].push({ id: 'Tphone', title: 'Nappies', status: 'needsAction', position: '00000001' });
    for (let i = 0; i < 20; i++) {
      await sleep(250);
      s = await j('GET', '/api/state');
      if (s.google.shopping.items.some((x) => x.title === 'Nappies')) break;
    }
    assert.deepStrictEqual(s.google.shopping.items.map((x) => x.title + (x.done ? ' ✓' : '')), ['Nappies', 'Bread', 'Milk ✓']);
    r = await j('POST', '/api/google/shop-clear', {});
    s = await j('GET', '/api/state');
    assert.deepStrictEqual(s.google.shopping.items.map((x) => x.title), ['Nappies', 'Bread']);

    // The assistant can add to the list and the calendar.
    r = await j('POST', '/api/assistant/chat', { conv: 'g1', text: 'add eggs and butter to the shopping list' });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(r.done, ['Added to the shopping list: Eggs, Butter']);
    r = await j('POST', '/api/assistant/chat', { conv: 'g1', text: 'put the dentist in on thursday at 3' });
    assert.ok(r.ok, r.error);
    assert.ok(g.events['me@example.com'].some((e) => e.summary === 'Dentist' && /T15:00:00$/.test(e.start.dateTime)));
    const claude = sim.devices['127.0.0.44'];
    assert.match(claude.requests[claude.requests.length - 1].body.messages[0].content[0].text, /Shopping list:\n.*Nappies/);

  });

  await t.test('Gmail: inbox, new mail and reading a message', async () => {
    const g = sim.devices['127.0.0.47'];
    g.mail = [
      { id: 'm1', from: '"Pat Smith" <pat@example.com>', subject: 'Quote for deck', body: 'Hi, can you quote a deck?\nThanks, Pat', at: Date.now() - 7200000, unread: true },
      { id: 'm2', from: 'Bank <bank@example.com>', subject: 'Statement', body: 'Your statement is ready', at: Date.now() - 86400000, unread: false },
    ];
    let r = await j('POST', '/api/google/refresh', {});
    let s = await j('GET', '/api/state');
    assert.ok(s.google.mail.granted);
    assert.deepStrictEqual(s.google.mail.items.map((x) => x.id), ['m1', 'm2']);
    assert.strictEqual(s.google.mail.items[0].from, 'Pat Smith');
    assert.strictEqual(s.google.mail.unread, 1);
    // A new email arrives; the hub picks it up by itself.
    g.mail.push({ id: 'm3', from: 'Sam <sam@example.com>', subject: 'Work order', body: 'Fix the gate', at: Date.now(), unread: true });
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      s = await j('GET', '/api/state');
      if (s.google.mail.items.length === 3) break;
    }
    assert.strictEqual(s.google.mail.items[0].id, 'm3');
    assert.strictEqual(s.google.mail.unread, 2);
    r = await j('GET', '/api/google/mail?id=m1');
    assert.ok(r.ok, r.error);
    assert.match(r.message.body, /quote a deck/);
    assert.deepStrictEqual(r.message.attachments, ['quote.pdf']);
    s = await j('GET', '/api/state');
    assert.strictEqual(s.google.mail.unread, 1, 'opening marks it read on the hub');
    // Deleting mail in Gmail drops it from the hub and the count follows.
    g.mail = g.mail.filter((x) => x.id === 'm2');
    r = await j('POST', '/api/google/mail-refresh', {});
    s = await j('GET', '/api/state');
    assert.deepStrictEqual(s.google.mail.items.map((x) => x.id), ['m2']);
    assert.strictEqual(s.google.mail.unread, 0);
    r = await j('GET', '/api/google/mail?id=../x');
    assert.ok(!r.ok);
  });

  await t.test('built-in voice assistant: no AI service, understands the home\'s own names', async () => {
    const g = sim.devices['127.0.0.47'];
    const tw = sim.devices['127.0.0.10'];
    const pod = sim.devices['127.0.0.43'].pod;
    const say = (text, source) => j('POST', '/api/voice/command', { text, source: source || 'wall' });
    const claudeCalls = sim.devices['127.0.0.44'].requests.length;

    let r = await j('POST', '/api/voice/settings', { name: 'Bruno' });
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.name, 'Bruno');
    const bad = await j('POST', '/api/voice/settings', { name: '!!' });
    assert.strictEqual(bad.ok, false);
    const vocab = await j('GET', '/api/voice/vocab');
    assert.strictEqual(vocab.name, 'Bruno');
    for (const w of ['bruno', 'twinkly', 'snowfall', 'evening', 'heat', 'nappies']) assert.ok(vocab.words.includes(w), 'vocab has ' + w);

    await act('twinkly-tree', 'power', true);
    r = await say('turn off the twinkly tree');
    assert.ok(r.ok, r.reply);
    assert.strictEqual(tw.mode, 'off');
    r = await say('twinkly snowfall');
    assert.ok(r.ok, r.reply);
    assert.strictEqual(tw.mode, 'movie', 'effect turns it back on');
    assert.strictEqual(tw.movie, 1);
    r = await say('make the twinkly tree blue');
    assert.deepStrictEqual(tw.color, [0, 80, 255]);
    assert.match(r.reply, /blue/);

    r = await say('heat pump to twenty two');
    assert.ok(r.ok, r.reply);
    assert.deepStrictEqual([pod.acState.on, pod.acState.targetTemperature], [true, 22]);
    assert.match(r.reply, /22 degrees/);
    r = await say('make it warmer');
    assert.strictEqual(pod.acState.targetTemperature, 23);
    r = await say('turn the heat pump off in an hour');
    assert.ok(r.ok, r.reply);
    assert.strictEqual(pod.timer.acState.on, false);
    assert.match(r.reply, /in an hour/);

    r = await say('run evening');
    assert.ok(r.ok, r.reply);
    assert.deepStrictEqual(tw.color, [255, 0, 0]);

    // Cutting someone's internet asks first; "yes" from the same screen answers it.
    const sam = (await j('GET', '/api/state')).devices.find((d) => d.kind === 'internet' && d.name === 'Sam');
    await act(sam.id, 'power', true);
    r = await say('pause the internet for sam');
    assert.ok(r.confirm, JSON.stringify(r));
    const ec = sim.devices['127.0.0.40'].clients;
    assert.strictEqual(ec[0].paused, false, 'not before yes');
    r = await say('yes', 'phone');
    assert.ok(!r.confirm && ec[0].paused === false, 'another screen can\'t answer');
    r = await say('yes');
    assert.ok(r.ok, r.reply);
    assert.strictEqual(ec[0].paused, true);
    r = await say('resume the internet for sam');
    assert.strictEqual(ec[0].paused, false);

    // Shopping list and calendar (Google)
    r = await say('add cheese and apples to the shopping list');
    assert.ok(r.ok, r.reply);
    const list = g.lists.find((l) => l.title === 'Shopping');
    assert.ok(['Cheese', 'Apples'].every((x) => g.tasks[list.id].some((t) => t.title === x)));
    r = await say('tick off cheese');
    assert.ok(r.ok, r.reply);
    assert.strictEqual(g.tasks[list.id].find((t) => t.title === 'Cheese').status, 'completed');
    r = await say("what's on the shopping list");
    assert.match(r.reply, /apples/);
    assert.doesNotMatch(r.reply, /cheese/);
    r = await say('add haircut on friday at four');
    assert.ok(r.ok, r.reply);
    assert.ok(g.events['me@example.com'].some((e) => e.summary === 'Haircut' && /T16:00:00$/.test(e.start.dateTime)));
    r = await say('whats on this week');
    assert.ok(r.ok, r.reply);

    r = await say('whats the temperature outside');
    assert.match(r.reply, /21.4 degrees outside/);
    r = await say('turn on the spaceship');
    assert.strictEqual(r.ok, false);
    assert.match(r.reply, /couldn't|didn't/);
    assert.strictEqual(sim.devices['127.0.0.44'].requests.length, claudeCalls, 'no AI service used');

    r = await j('POST', '/api/google/signout', {});
    const s = await j('GET', '/api/state');
    assert.ok(!s.google.signedIn && s.google.events.length === 0);
    r = await say('add milk');
    assert.match(r.reply, /Google isn't connected/);
  });

  await t.test('bedroom screen: a light page, a small state and only the events it shows', async () => {
    const page = await fetch(base + '/bedroom');
    assert.strictEqual(page.status, 200);
    assert.match(await page.text(), /bedroom\.js/);
    const l = await j('GET', '/api/lite'), full = await j('GET', '/api/state');
    assert.ok(l.devices.length && l.devices.every((d) => ['light', 'plug', 'climate', 'fan', 'tv', 'speaker'].includes(d.kind)), 'no cameras or internet');
    assert.ok(l.devices.every((d) => !d.state.effects && !d.ip && !d.info));
    assert.ok(!l.google && !l.photos && !l.accounts);
    assert.ok(JSON.stringify(l).length < JSON.stringify(full).length / 3, 'much smaller than the full state');
    const ac = new AbortController();
    const es = await fetch(base + '/api/events?lite=1', { signal: ac.signal });
    let got = '';
    const reading = (async () => { const dec = new TextDecoder(); for await (const c of es.body) got += dec.decode(c); })().catch(() => {});
    await act('wiz-a8bb50aa0011', 'brightness', 44);
    await j('POST', '/api/doorbell/test', {});
    await sleep(1500);
    ac.abort(); await reading;
    assert.match(got, /event: hello/);
    assert.match(got, /event: device\ndata: .*wiz-a8bb50aa0011.*"brightness":44/);
    assert.ok(!/event: (doorbell|live|photos|google|scan)/.test(got));
  });

  await t.test('rename and room survive a restart (saved to disk)', async () => {
    await act('kasa-50c7bf000013', 'rename', 'Kettle plug');
    await act('kasa-50c7bf000013', 'room', 'Kitchen');
    await sleep(500);
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8'));
    assert.strictEqual(saved.devices['kasa-50c7bf000013'].name, 'Kettle plug');
    assert.strictEqual(saved.devices['kasa-50c7bf000013'].room, 'Kitchen');
  });

  await t.test('Settings PIN: settings need it, everyday use does not, and it can be reset', async () => {
    const plug = 'kasa-50c7bf000013';
    assert.strictEqual((await j('GET', '/api/state')).security.pin, false);
    const r0 = await j('POST', '/api/backups/download', { name: 'store-2026-01-01.json' });
    assert.match(r0.error, /Set a PIN first/, 'no settings download until a PIN is set');
    // Too short a PIN
    assert.strictEqual((await j('POST', '/api/pin/set', { pin: '12' })).ok, false);
    let r = await j('POST', '/api/pin/set', { pin: '2468' });
    assert.ok(r.ok, r.error);
    assert.ok(r.token);
    const state = await j('GET', '/api/state');
    assert.deepStrictEqual(state.security, { pin: true, digits: 4 });
    assert.ok(!JSON.stringify(state).includes('pinHash'), 'the hash never reaches the dashboard');

    // Settings in general are open to everyone; only the kids' internet and the PIN itself are locked
    assert.ok((await j('POST', '/api/settings', { dimLevel: 0.5 })).ok);
    {
    // the colour theme: kept, and the style sheets come in it
    { const s = (await j('GET', '/api/state')).settings; assert.ok(s.look && s.lookDay, 'a new hub has picked one for today'); }
    await j('POST', '/api/settings', { look: 'purple' });
    const sheet = () => fetch(base + '/style.css').then(async (r) => [r.headers.get('etag'), await r.text()]), plain = await sheet();
    assert.ok(plain[1].includes('#6d5ef0') && plain[1].includes('--look: purple'));
    await j('POST', '/api/settings', { look: 'forest' }); await j('POST', '/api/settings', { look: 'nonsense' });
    const green = await sheet(); assert.ok(!green[1].includes('#6d5ef0') && green[1].includes('--look: forest')); assert.notStrictEqual(green[0], plain[0]);
    await j('POST', '/api/settings', { look: 'purple' }); assert.deepStrictEqual(await sheet(), plain);
    await j('POST', '/api/settings', { lookDaily: false }); assert.strictEqual((await j('GET', '/api/state')).settings.lookDaily, false);
    }
    assert.ok((await j('POST', '/api/settings', { widgets: [{ id: 'a', name: 'A', pos: { x: 40.5, y: 300 } }, { id: 'b', name: 'B', pos: { x: 'left' } }] })).ok);
    assert.deepStrictEqual((await j('GET', '/api/state')).settings.widgets.map((w) => w.pos), [{ x: 40.5, y: 100 }, undefined], 'where a widget was dropped is kept');
    // A drawn icon and shape are kept; anything unknown falls back.
    await j('POST', '/api/settings', { widgets: [{ id: 'a', name: 'A', icon: 'i:heatpump', size: 't', style: { round: 'hex' } }, { id: 'b', name: 'B', size: 'zz', style: { round: 'zz' } }, { id: 'c', name: 'Heat pump', size: 's', tap: 'heat', devices: ['x'] }] });
    const ws = (await j('GET', '/api/state')).settings.widgets;
    assert.deepStrictEqual(ws.map((w) => [w.icon, w.size, w.style.round]), [['i:heatpump', 't', 'hex'], ['💡', 'm', 'md'], ['💡', 's', 'md']]); assert.strictEqual(ws[2].tap, 'heat');
    const lamp = (await j('GET', '/api/state')).devices.find((d) => d.kind === 'light').id, iconOf = async () => (await j('GET', '/api/state')).devices.find((d) => d.id === lamp).icon;
    await act(lamp, 'icon', 'strip'); assert.strictEqual(await iconOf(), 'strip');
    await act(lamp, 'icon', '<b>'); assert.strictEqual(await iconOf(), '');
    await j('POST', '/api/settings', { widgets: [] });
    assert.ok((await act(plug, 'rename', 'Kettle plug')).ok);
    assert.ok((await j('POST', '/api/voice/settings', { name: 'Zed' })).status !== 403);
    assert.strictEqual((await j('POST', '/api/pin/set', { pin: '' })).status, 403, 'removing the PIN needs it');
    assert.strictEqual((await act('eero-account', 'saveGroup', { name: 'Kids2', macs: [] })).status, 403, 'editing groups needs the PIN');

    // Open to everyone: switching, scenes, voice
    assert.ok((await act(plug, 'power', true)).ok);
    assert.ok((await act(plug, 'power', false)).ok);
    const scenes = (await j('GET', '/api/state')).automation.scenes;
    if (scenes.length) assert.ok((await j('POST', '/api/scenes/' + scenes[0].id + '/run')).ok);
    assert.ok((await j('POST', '/api/voice/command', { text: 'what time is it', source: 'wall' })).ok);

    // Internet groups: the kids can't switch them on or off, from a tile or by voice turning them back on
    const sam = (await j('GET', '/api/state')).devices.find((d) => d.kind === 'internet' && d.name === 'Sam');
    const ec = sim.devices['127.0.0.40'].clients;
    assert.ok((await act(sam.id, 'power', false)).ok, 'anyone can block Sam');
    const before = ec.map((c) => c.paused);
    assert.strictEqual(before[0], true);
    r = await act(sam.id, 'toggle');
    assert.strictEqual(r.status, 403);
    assert.strictEqual(r.why, 'internet');
    assert.strictEqual((await act(sam.id, 'power', true)).status, 403);
    assert.strictEqual((await act('eero-account', 'pauseClient', { mac: ec[0].mac, paused: false })).status, 403);
    assert.deepStrictEqual(ec.map((c) => c.paused), before, 'nothing changed');
    r = await j('POST', '/api/voice/command', { text: 'resume the internet for sam', source: 'wall' });
    // By voice: the PIN pad comes up. Nothing happens without the PIN, with a made-up one, or twice.
    assert.match(r.reply, /Put in your PIN/);
    assert.match(r.pin.what, /internet back on for Sam/);
    assert.deepStrictEqual(ec.map((c) => c.paused), before, 'voice did not turn it on');
    assert.strictEqual((await j('POST', '/api/voice/pin', { id: r.pin.id })).status, 403);
    assert.strictEqual((await j('POST', '/api/voice/pin', { id: r.pin.id }, 'made-up')).status, 403);
    assert.deepStrictEqual(ec.map((c) => c.paused), before, 'still blocked');
    const vt = (await j('POST', '/api/pin/unlock', { pin: '2468' })).token;
    let done = await j('POST', '/api/voice/pin', { id: r.pin.id }, vt);
    assert.match(done.reply, /back on for Sam/);
    assert.strictEqual(ec[0].paused, false, 'on once the PIN was right');
    done = await j('POST', '/api/voice/pin', { id: r.pin.id }, vt);
    assert.strictEqual(done.ok, false, 'works once');
    await act(sam.id, 'power', false);
    assert.deepStrictEqual(ec.map((c) => c.paused), before);
    // Nor through an automation, directly or by way of a test run; one about a light stays open to everyone
    const sneaky = { name: 'x', when: { type: 'doorbell' }, do: [{ type: 'on', id: sam.id }] };
    assert.strictEqual((await j('POST', '/api/rules', sneaky)).status, 403);
    r = await j('POST', '/api/rules', { name: 'Porch', when: { type: 'doorbell' }, do: [{ type: 'on', id: 'wiz-a8bb50aa0011' }] });
    assert.ok(r.ok, r.error);
    assert.ok((await j('POST', '/api/rules/remove', { id: r.rule.id })).ok);
    assert.strictEqual((await j('POST', '/api/backups/download', { name: 'store-2026-01-01.json' })).status, 403, 'a settings copy needs the PIN');
    // Other ways round it: odd ways of saying "on", removing eero, and a scene or schedule that is swapped, changed or deleted
    for (const v of ['on', 'false', 2, {}]) assert.strictEqual((await act(sam.id, 'power', v)).status, 403, 'power ' + JSON.stringify(v));
    for (const x of [sam.id, 'eero-account']) assert.strictEqual((await act(x, 'forget')).status, 403);
    assert.strictEqual((await j('POST', '/api/settings', { offBrands: ['eero'] })).status, 403);
    const tn = (await j('POST', '/api/pin/unlock', { pin: '2468' })).token;
    const lightStep = { deviceId: plug, action: 'power', value: false };
    const night = (await j('POST', '/api/scenes', { name: 'Kids night', actions: [{ deviceId: sam.id, action: 'power', value: false }] }, tn)).scene;
    const bed = (await j('POST', '/api/schedules', { name: 'Bedtime', time: '20:00', days: [1], step: { deviceId: sam.id, action: 'power', value: false } }, tn)).schedule;
    assert.ok(night && bed);
    assert.strictEqual((await j('POST', '/api/scenes', { name: 'New', actions: [{ deviceId: sam.id, action: 'power', value: true }] })).status, 403);
    assert.strictEqual((await j('POST', '/api/scenes', { id: night.id, name: 'Kids night', actions: [lightStep] })).status, 403);
    assert.strictEqual((await j('POST', '/api/scenes', { name: 'kids NIGHT', actions: [lightStep] })).status, 403);
    assert.strictEqual((await j('POST', '/api/scenes/' + night.id + '/delete')).status, 403);
    assert.strictEqual((await j('POST', '/api/scenes/' + night.id + '/times', { on: '23:59', days: [1] })).status, 403, 'nor its time');
    assert.strictEqual((await j('POST', '/api/schedules', { id: bed.id, name: 'Bedtime', time: '20:00', days: [1], step: lightStep })).status, 403);
    assert.strictEqual((await j('POST', '/api/schedules/' + bed.id + '/enabled', { enabled: false })).status, 403);
    assert.strictEqual((await j('POST', '/api/schedules', { name: 'Sneaky', time: '20:01', steps: [{ deviceId: sam.id, action: 'power', value: true }] })).status, 403, 'a list of steps is checked too');
    assert.strictEqual((await j('POST', '/api/schedules/' + bed.id + '/delete')).status, 403);
    const plain = await j('POST', '/api/scenes', { name: 'Plain', actions: [lightStep] });
    assert.ok(plain.ok && (await j('POST', '/api/scenes/' + plain.scene.id + '/delete')).ok, 'other scenes stay open to everyone');
    // A block planned with "in an hour" can't be cancelled, by tap or by voice, and other timers still can
    const ask = await j('POST', '/api/voice/command', { text: 'turn off sam in 60 minutes', source: 'wall' }); assert.ok(ask.ok, JSON.stringify(ask));
    await j('POST', '/api/voice/command', { text: 'set a timer for 50 minutes', source: 'wall' });
    const planned = (await j('GET', '/api/state')).timers.find((x) => x.action);
    assert.ok(planned, 'the block is planned');
    {
      assert.strictEqual((await j('POST', '/api/timers/cancel', { id: planned.id })).status, 403);
      await j('POST', '/api/voice/command', { text: 'cancel all timers', source: 'wall' });
      assert.deepStrictEqual((await j('GET', '/api/state')).timers.map((x) => x.id), [planned.id]);
      assert.ok((await j('POST', '/api/timers/cancel', { id: planned.id }, tn)).ok);
    }
    assert.ok((await j('POST', '/api/schedules/' + bed.id + '/delete', null, tn)).ok);
    assert.ok((await j('POST', '/api/scenes/' + night.id + '/delete', null, tn)).ok);
    // A device never seen before (or a phone with a new private address) is blocked until it's allowed with the PIN; the hub's own tablet never is
    const wasThere = ec.length, look = () => act('eero-account', 'sync');
    await look();
    const newOne = (n, ip) => Object.assign({}, ec[0], { url: '/2.2/networks/1/devices/n' + n, mac: 'da:00:00:00:00:0' + n, nickname: null, hostname: 'New-' + n, paused: false, connected: true, ip });
    ec.push(newOne(1, '10.9.9.1'), newOne(2, '127.0.0.1'));
    await look();
    assert.deepStrictEqual(ec.slice(wasThere).map((c) => c.paused), [true, false]);
    const held = () => j('GET', '/api/state').then((x) => x.devices.find((d) => d.id === 'eero-account').state.clients.filter((c) => c.isNew).map((c) => c.name));
    assert.deepStrictEqual(await held(), ['New-1']);
    assert.strictEqual((await act('eero-account', 'pauseClient', { mac: 'da:00:00:00:00:01', paused: false })).status, 403);
    assert.strictEqual((await act('eero-account', 'guardNew', false)).status, 403, 'switching it off needs the PIN');
    // "Dismiss" needs no PIN: it stays blocked, and isn't asked about again
    assert.ok((await act('eero-account', 'dismissNew', { macs: ['da:00:00:00:00:01'] })).ok);
    const quiet = () => j('GET', '/api/state').then((x) => x.devices.find((d) => d.id === 'eero-account').state.clients.filter((c) => c.quiet).map((c) => c.name + c.isNew));
    assert.deepStrictEqual(await quiet(), ['New-1true']); await look(); assert.deepStrictEqual(await quiet(), ['New-1true']); assert.strictEqual(ec[wasThere].paused, true);
    const tk = (await j('POST', '/api/pin/unlock', { pin: '2468' })).token;
    r = await j('POST', '/api/devices/eero-account/action', { action: 'pauseClient', value: { mac: 'da:00:00:00:00:01', paused: false } }, tk);
    assert.ok(r.ok, r.error);
    await look();
    assert.deepStrictEqual([ec[wasThere].paused, await held()], [false, []], 'allowed, and it stays allowed');
    ec.splice(wasThere);
    // A phone set to always stay online (needs the PIN) can't be blocked by anyone, leaves its group, and a block from elsewhere is lifted
    {
      const mac = ec[0].mac.toLowerCase(), keep = (on, token) => j('POST', '/api/devices/eero-account/action', { action: 'keepOnline', value: { mac, on } }, token);
      const groupMacs = () => j('GET', '/api/state').then((x) => x.devices.find((d) => d.id === 'eero-account').state.groups.find((g) => 'eerogroup-' + g.id === sam.id));
      const before = await groupMacs(); assert.ok(before.macs.includes(mac));
      assert.strictEqual((await act('eero-account', 'keepOnline', { mac, on: true })).status, 403);
      r = await keep(true, tk); assert.ok(r.ok, r.error);
      assert.strictEqual(ec[0].paused, false);
      assert.ok(!(await groupMacs()).macs.includes(mac));
      assert.ok((await act('eero-account', 'pauseClient', { mac, paused: true })).error);
      assert.ok((await act(sam.id, 'power', false)).ok);
      assert.strictEqual(ec[0].paused, false, 'the group is blocked without it');
      ec[0].paused = true; await look();
      assert.strictEqual(ec[0].paused, false, 'blocked in the eero app: put back');
      assert.ok((await j('POST', '/api/devices/eero-account/action', { action: 'saveGroup', value: { id: before.id, name: before.name, macs: before.macs } }, tk)).error);
      assert.strictEqual((await act('eero-account', 'keepOnline', { mac, on: false })).status, 403, 'nor switched off without the PIN');
      assert.ok((await keep(false, tk)).ok);
      assert.ok((await j('POST', '/api/devices/eero-account/action', { action: 'saveGroup', value: { id: before.id, name: before.name, macs: before.macs } }, tk)).ok);
      assert.ok((await act(sam.id, 'power', false)).ok);
    }
    // With the PIN it works (and schedules still run on their own)
    assert.ok((await j('POST', '/api/devices/' + sam.id + '/action', { action: 'power', value: true }, (await j('POST', '/api/pin/unlock', { pin: '2468' })).token)).ok);
    assert.strictEqual(ec[0].paused, false);
    // On eero's own block list (blocked in the eero app long ago, or caught by the hub before): decided already, so never asked about as new.
    {
      const cl = sim.devices['127.0.0.40'], gone = newOne(4, '10.9.9.4');
      ec.push(newOne(2, '127.0.0.1'), gone); await look(); assert.deepStrictEqual([await held(), gone.paused], [['New-4'], true]);
      ec.splice(wasThere + 1); cl.black = [gone, newOne(5, '10.9.9.5')]; cl.noBlock = false; await look();
      assert.deepStrictEqual(await held(), []);
      assert.strictEqual(cl.black.filter((c) => /^da:/.test(c.mac)).length, 2, 'and still blocked');
      const seen = (await j('GET', '/api/state')).devices.find((d) => d.id === 'eero-account').state.clients.filter((c) => /^da:.*[45]$/.test(c.mac));
      assert.deepStrictEqual(seen.map((c) => c.blockedOther), ['eero', 'eero']);
      cl.black = []; cl.noBlock = true; ec.splice(wasThere); cl.clients = ec; await look();
    }
    await j('POST', '/api/pin/lock', null, tn);

    // Wrong PIN, then the right one
    const unblock = (tok) => j('POST', '/api/devices/' + sam.id + '/action', { action: 'power', value: true }, tok);
    await act(sam.id, 'power', false);
    r = await j('POST', '/api/pin/unlock', { pin: '1111' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 403);
    r = await j('POST', '/api/pin/unlock', { pin: '2468' });
    assert.ok(r.ok);
    const token = r.token;
    assert.ok((await j('POST', '/api/devices/' + sam.id + '/action', { action: 'saveGroup', value: { id: 'x', name: 'Sam', macs: [] } }, token)).status !== 403);
    assert.strictEqual((await unblock('made-up-token')).status, 403);
    assert.ok((await unblock(token)).ok);
    await act(sam.id, 'power', false);

    // Locking again ends the token
    await j('POST', '/api/pin/lock', null, token);
    assert.strictEqual((await unblock(token)).status, 403);

    // Tokens expire (4 s in this test)
    const t2 = (await j('POST', '/api/pin/unlock', { pin: '2468' })).token;
    await sleep(4300);
    assert.strictEqual((await unblock(t2)).status, 403);

    // Guessing: 5 wrong tries, then a wait (1.5 s in this test) even for the right PIN
    for (let i = 0; i < 4; i++) assert.strictEqual((await j('POST', '/api/pin/unlock', { pin: '0000' })).status, 403);
    r = await j('POST', '/api/pin/unlock', { pin: '0000' });
    assert.strictEqual(r.status, 429);
    assert.strictEqual((await j('POST', '/api/pin/unlock', { pin: '2468' })).status, 429);
    assert.strictEqual((await j('GET', '/api/state')).security.digits, 4, 'how long it is, so the pad can go by itself at the last digit');
    await sleep(1600);
    const t3 = (await j('POST', '/api/pin/unlock', { pin: '2468' })).token;
    assert.ok(t3);

    // Changing the PIN with a token
    r = await j('POST', '/api/pin/set', { pin: '135790' }, t3);
    assert.ok(r.ok, r.error);
    assert.strictEqual((await j('POST', '/api/pin/unlock', { pin: '2468' })).ok, false);

    // Forgot it: tools/reset-pin.js while the hub is running
    const { execFileSync } = require('child_process');
    execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'reset-pin.js')], { env: Object.assign({}, process.env, { HUB_DATA_DIR: dataDir }) });
    assert.strictEqual((await j('GET', '/api/state')).security.pin, false);
    assert.ok((await unblock()).ok, 'with no PIN anyone can unblock');
    assert.ok((await j('POST', '/api/settings', { dimLevel: 0.75 })).ok);
    await sleep(500);
    assert.ok(!JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8')).security);
  });

  await t.test('a brand can be switched off: the hub leaves Twinkly alone, even after a scan', async () => {
    const tw = sim.devices['127.0.0.10'];
    assert.ok((await j('GET', '/api/state')).devices.some((d) => d.adapter === 'twinkly'));
    assert.ok((await j('POST', '/api/settings', { offBrands: ['twinkly', 'nonsense'] })).ok);
    let s = await j('GET', '/api/state');
    assert.deepStrictEqual(s.settings.offBrands, ['twinkly']);
    assert.ok(!s.devices.some((d) => d.adapter === 'twinkly'), 'Twinkly devices gone');
    // A new scan doesn't bring it back or log in to it (which would cut off the Twinkly app).
    const token = tw.token;
    await j('POST', '/api/scan', {});
    for (let i = 0; i < 120; i++) { await sleep(500); s = await j('GET', '/api/state'); if (!s.scan.running) break; }
    assert.ok(!s.devices.some((d) => d.adapter === 'twinkly'), 'still gone after a scan');
    assert.strictEqual(tw.token, token, 'the hub did not log in to the Twinkly');
    // Switched back on, it comes back with the next scan.
    assert.ok((await j('POST', '/api/settings', { offBrands: [] })).ok);
  });

  await t.test('smart plugs can be left off the hub', async () => {
    assert.ok((await j('GET', '/api/state')).devices.some((d) => d.kind === 'plug'));
    assert.ok((await j('POST', '/api/settings', { offKinds: ['plug'] })).ok);
    let s = await j('GET', '/api/state');
    assert.ok(!s.devices.some((d) => d.kind === 'plug'), 'plugs gone');
    assert.ok(s.devices.some((d) => d.kind === 'light'), 'lights stay');
    for (let i = 0; i < 120; i++) { await sleep(500); s = await j('GET', '/api/state'); if (!s.scan.running && s.scan.lastScan) break; }
    await sleep(1500);
    s = await j('GET', '/api/state');
    assert.ok(!s.devices.some((d) => d.kind === 'plug'), 'still gone after a scan');
  });
});
