'use strict';
const test = require('node:test');
const assert = require('node:assert');

const kasa = require('../adapters/kasa')._test;
const lifx = require('../adapters/lifx')._test;
const { assemble } = require('../discovery/mdns')._test;
const color = require('../core/color');

test('Kasa XOR encryption round-trips and matches the known first byte', () => {
  const msg = '{"system":{"get_sysinfo":{}}}';
  const enc = kasa.encrypt(msg);
  assert.strictEqual(enc[0], 0xd0); // '{' (0x7b) ^ 171
  assert.strictEqual(kasa.decrypt(enc), msg);
});

test('Kasa power strip becomes one tile per socket', () => {
  const devs = kasa.sysinfoToDevices('10.0.0.5', {
    alias: 'Strip', mac: '50:C7:BF:01:02:03', deviceId: 'ABC', model: 'HS300',
    children: [{ id: 'ABC00', alias: 'A', state: 1 }, { id: '01', alias: 'B', state: 0 }],
  });
  assert.strictEqual(devs.length, 2);
  assert.deepStrictEqual(devs.map((d) => d.state.on), [true, false]);
  assert.strictEqual(devs[1].config.childId, 'ABC01'); // short child ids get the device id in front
});

test('Kasa bulb reports brightness and colour', () => {
  const [d] = kasa.sysinfoToDevices('10.0.0.6', {
    alias: 'Bulb', mac: 'aa:bb:cc:dd:ee:ff', mic_type: 'IOT.SMARTBULB', is_dimmable: 1, is_color: 1,
    light_state: { on_off: 1, brightness: 40, hue: 0, saturation: 100, color_temp: 0 },
  });
  assert.strictEqual(d.kind, 'light');
  assert.deepStrictEqual(d.caps, ['onoff', 'brightness', 'color']);
  assert.strictEqual(d.state.color, '#ff0000');
});

test('LIFX header is laid out as the protocol requires', () => {
  const p = lifx.packet(2, null, null, true);
  assert.strictEqual(p.length, 36);
  assert.strictEqual(p.readUInt16LE(0), 36);
  assert.strictEqual(p.readUInt16LE(2) & 0xfff, 1024);
  assert.ok(p.readUInt16LE(2) & 0x2000, 'tagged for broadcast');
  assert.strictEqual(p.readUInt16LE(32), 2);
  const state = Buffer.alloc(52);
  state.writeUInt16LE(65535, 4); state.writeUInt16LE(65535, 10); state.write('Desk', 12);
  const s = lifx.parseState(state);
  assert.strictEqual(s.label, 'Desk');
  assert.strictEqual(s.st.on, true);
  assert.strictEqual(s.st.brightness, 100);
});

test('mDNS records are joined into services', () => {
  const out = assemble([
    { type: 'PTR', name: '_googlecast._tcp.local', data: 'Kitchen-abc._googlecast._tcp.local' },
    { type: 'SRV', name: 'Kitchen-abc._googlecast._tcp.local', data: { target: 'abc.local', port: 8009 } },
    { type: 'TXT', name: 'Kitchen-abc._googlecast._tcp.local', data: [Buffer.from('fn=Kitchen speaker'), Buffer.from('md=Google Nest Mini')] },
    { type: 'A', name: 'abc.local', data: '192.168.1.40' },
  ], ['_googlecast._tcp.local']);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].ip, '192.168.1.40');
  assert.strictEqual(out[0].txt.fn, 'Kitchen speaker');
  const d = require('../adapters/chromecast').fromMdns(out[0]);
  assert.strictEqual(d.kind, 'speaker');
  assert.strictEqual(d.name, 'Kitchen speaker');
});

test('colour helpers', () => {
  assert.deepStrictEqual(color.hexToRgb('#ff8000'), { r: 255, g: 128, b: 0 });
  assert.strictEqual(color.rgbToHex(255, 128, 0), '#ff8000');
  const hsv = color.rgbToHsv(0, 0, 255);
  assert.strictEqual(Math.round(hsv.h), 240);
  assert.throws(() => color.hexToRgb('red'));
});

test('schedules run at their time once, on the right days, and one-offs switch off', async () => {
  process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'hub-unit-'));
  const { Automation } = require('../core/automation');
  const calls = [];
  const devs = { lamp: { id: 'lamp', name: 'Lamp', kind: 'light', caps: ['onoff'], state: { on: false } } };
  const registry = { get: (id) => devs[id], action: async (id, a, v) => { calls.push([id, a, v]); } };
  const auto = new Automation(registry);
  const wd = auto.saveSchedule({ name: 'Weekdays', time: '06:30', days: [1, 2, 3, 4, 5], step: { deviceId: 'lamp', action: 'power', value: true } });
  wd.armedAt = 0;
  const once = auto.saveSchedule({ name: 'Once', time: '22:00', days: [], step: { deviceId: 'lamp', action: 'power', value: false } });
  once.armedAt = new Date(2026, 11, 14, 12, 0).getTime();
  const flush = () => new Promise((r) => setImmediate(r));
  auto.tick(new Date(2026, 11, 14, 6, 30, 5)); await flush(); // Monday 06:30
  auto.tick(new Date(2026, 11, 14, 6, 31, 0)); await flush(); // still inside the look-back: must not repeat
  assert.deepStrictEqual(calls, [['lamp', 'power', true]]);
  auto.tick(new Date(2026, 11, 13, 6, 30, 5)); await flush(); // Sunday: not a weekday
  assert.strictEqual(calls.length, 1);
  auto.tick(new Date(2026, 11, 14, 22, 1, 0)); await flush(); // missed by a minute: still runs
  assert.deepStrictEqual(calls[1], ['lamp', 'power', false]);
  assert.strictEqual(once.enabled, false);
  auto.tick(new Date(2026, 11, 15, 22, 0, 0)); await flush();
  assert.strictEqual(calls.length, 2, 'one-off does not run again');
  assert.throws(() => auto.saveSchedule({ name: 'x', time: '7pm', step: { deviceId: 'lamp', action: 'power', value: true } }), /07:30/);
  assert.throws(() => auto.saveScene({ name: 'x', actions: [{ deviceId: 'nope', action: 'power', value: true }] }), /No device/);
});

test('Sensibo settings are checked against what the heat pump supports', () => {
  const { buildState } = require('../adapters/sensibo')._test;
  const dev = { state: { on: true, mode: 'heat', targetTemperature: 20, fanLevel: 'auto', swing: 'stopped' }, info: { modes: {
    heat: { temps: [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], fanLevels: ['low', 'auto'], swing: ['stopped'] },
    fan: { temps: [], fanLevels: ['low', 'high'], swing: [] },
  } } };
  assert.deepStrictEqual(buildState(dev, { targetTemperature: 40 }).targetTemperature, 30);
  assert.deepStrictEqual(buildState(dev, { targetTemperature: 21.6 }).targetTemperature, 22);
  const fan = buildState(dev, { mode: 'FAN' });
  assert.strictEqual(fan.mode, 'fan');
  assert.strictEqual(fan.targetTemperature, undefined);
  assert.strictEqual(fan.fanLevel, 'low', 'fan level moved to one the new mode has');
  assert.throws(() => buildState(dev, { mode: 'turbo' }), /heat, fan/);
  assert.throws(() => buildState(dev, { fanLevel: 'turbo' }), /low, auto/);
  assert.strictEqual(buildState(dev, { on: false }).on, false);
});

test('camera small and full-size stream addresses', () => {
  const { streamUrls } = require('../adapters/camera')._test;
  assert.deepStrictEqual(streamUrls('rtsp://u:p@10.0.0.5:554/stream2'), { sub: 'rtsp://u:p@10.0.0.5:554/stream2', main: 'rtsp://u:p@10.0.0.5:554/stream1' });
  assert.deepStrictEqual(streamUrls('rtsp://10.0.0.6:554/Streaming/Channels/101'), { sub: 'rtsp://10.0.0.6:554/Streaming/Channels/102', main: 'rtsp://10.0.0.6:554/Streaming/Channels/101' });
  assert.deepStrictEqual(streamUrls('rtsp://10.0.0.7:554/live0'), { sub: 'rtsp://10.0.0.7:554/live0', main: 'rtsp://10.0.0.7:554/live0' });
});

test('Arlo events: doorbell press and motion, repeats ignored', () => {
  const arlo = require('../adapters/arlo');
  const got = [];
  const onBell = (id) => got.push('bell ' + id);
  const onMotion = (id) => got.push('motion ' + id);
  arlo.events.on('doorbell', onBell);
  arlo.events.on('motion', onMotion);
  const { handleMessage } = arlo._test;
  handleMessage({ resource: 'doorbells/XYZ9', action: 'is', properties: { buttonPressed: true } });
  handleMessage({ resource: 'doorbells/XYZ9', action: 'is', properties: { buttonPressed: true } });
  handleMessage({ resource: 'doorbells/XYZ9', action: 'is', properties: { buttonPressed: false } });
  handleMessage({ resource: 'devices', devices: { CAM7: { motionDetected: true } } });
  handleMessage({ resource: 'subscriptions/U1_web', action: 'is' });
  handleMessage(null);
  arlo.events.off('doorbell', onBell);
  arlo.events.off('motion', onMotion);
  assert.deepStrictEqual(got, ['bell arlo-xyz9', 'motion arlo-cam7']);
});

test('leftover unpaired copies are removed after a scan, set-up devices are kept', () => {
  const os = require('os'), fs = require('fs'), path = require('path');
  process.env.HUB_DATA_DIR = process.env.HUB_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'hub-prune-'));
  const { Registry } = require('../core/registry');
  const reg = new Registry({ nanoleaf: { name: 'nanoleaf', label: 'Nanoleaf' } });
  const nl = (id, ip) => ({ id, adapter: 'nanoleaf', kind: 'light', ip, name: 'Nanoleaf' });
  reg.upsert(nl('nanoleaf-aaa', '192.168.1.20'));
  reg.upsert(nl('nanoleaf-bbb', '192.168.1.21'));
  reg.upsert(nl('nanoleaf-old', '192.168.1.20')); // same light, old id
  reg.upsert(nl('nanoleaf-kept', '192.168.1.21'));
  for (const d of reg.list()) d.needs = 'pair';
  reg.get('nanoleaf-kept').room = 'Lounge';
  const removed = reg.pruneStale(new Set(['nanoleaf-aaa', 'nanoleaf-bbb']));
  assert.deepStrictEqual(removed, ['nanoleaf-old']);
  assert.ok(reg.get('nanoleaf-kept'));
  for (const id of ['nanoleaf-aaa', 'nanoleaf-bbb', 'nanoleaf-kept']) reg._drop(id);
});

test('tree sync: main colour of each movie frame', () => {
  const { buildSteps } = require('../core/tree');
  // 2 frames, 4 LEDs, 3 bytes each: frame 1 mostly red, frame 2 mostly green
  const f1 = [255, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0, 255], f2 = [0, 255, 0, 0, 255, 0, 0, 255, 0, 255, 0, 0];
  const steps = buildSteps(Buffer.from(f1.concat(f2)), 4, 1000);
  assert.strictEqual(steps.length, 2);
  assert.strictEqual(steps[0].c, '#ff0000');
  assert.strictEqual(steps[1].c, '#00ff00');
});

test('a Tapo strip\'s own effects go to it exactly as TP-Link sends them', () => {
  const O = require('../adapters/tapo-official'), fx = require('../adapters/tapo-effects'), keys = Object.keys(O.OFFICIAL);
  assert.strictEqual(keys.length, 15);
  for (const k of keys) {
    const p = O.payload(k, 40);
    assert.ok(/^TapoStrip_\w{22}$/.test(p.id) && p.enable === 1 && p.custom === 0 && p.brightness === 40 && ['sequence', 'random'].includes(p.type), k);
    assert.ok(p.segments.length && p.display_colors.length && p.duration >= 0 && p.expansion_strategy, k);
    if (p.type === 'random') assert.ok(p.hue_range && p.saturation_range && p.brightness_range && p.init_states, k);
    else assert.ok(p.spread && p.direction && p.repeat_times === 0 && p.sequence.every((c) => c.length === 3 && c[0] <= 360 && c[1] <= 100 && c[2] <= 100), k);
    assert.ok(fx.LIST.find((e) => e.id === 'strip:' + k && e.by !== 'hub' && e.colors.length), k);
    assert.strictEqual(O.of('strip:' + k), k); assert.strictEqual(O.seen(p), k);
    assert.ok(require('../core/fx').find(fx.hubEffect('strip:' + k)), k + ': something to play when the strip refuses it');
  }
  assert.strictEqual(O.of('strip:constructor'), null); assert.strictEqual(O.seen({ id: 'mine', name: 'Aurora', custom: 1 }), null);
});

test('internet schedules: tried again when eero fails, caught up on after the tablet was off, and a person\'s own switch wins', async () => {
  process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'hub-unit-'));
  const { Automation } = require('../core/automation');
  let calls = [], fail = false;
  const devs = { kids: { id: 'kids', name: 'Kids', kind: 'internet', state: {} }, lamp: { id: 'lamp', name: 'Lamp', kind: 'light', state: {} } };
  const registry = { get: (id) => devs[id], switchedAt: {}, action: async (id, a, v) => { calls.push([id, v]); if (fail) throw new Error('eero is not answering'); } };
  const auto = new Automation(registry);
  const all = [0, 1, 2, 3, 4, 5, 6], at = (d, h, m) => new Date(2026, 11, d, h, m, 5), flush = () => new Promise((r) => setTimeout(r, 5));
  const add = (name, time, id, value) => { const s = auto.saveSchedule({ name, time, days: all, step: { deviceId: id, action: 'power', value } }); s.armedAt = 0; return s; };
  const off = add('Off', '20:00', 'kids', false), on = add('On', '07:00', 'kids', true), lamp = add('Lamp', '20:00', 'lamp', true);
  const tick = async (t) => { calls = []; auto.tick(t); await flush(); return calls; };
  assert.deepStrictEqual(await tick(at(14, 20, 0)), [['kids', false], ['lamp', true]]);
  assert.deepStrictEqual(await tick(at(14, 20, 30)), []);
  // Off for the night: at 6 there is nothing to do, at 7:20 only the morning one is, and the lamp never comes on late.
  assert.deepStrictEqual(await tick(at(15, 7, 20)), [['kids', true]]);
  assert.deepStrictEqual(await tick(at(15, 7, 21)), []);
  assert.deepStrictEqual(await tick(at(15, 22, 40)), [['kids', false]], 'bedtime missed: done as soon as the tablet is back');
  assert.deepStrictEqual(await tick(at(16, 3, 0)), []);
  // Both missed: only the newest counts.
  assert.deepStrictEqual(await tick(at(17, 7, 30)), [['kids', true]]);
  // eero fails: again until it works.
  fail = true;
  await tick(at(17, 20, 0));
  assert.match(off.lastResult, /not answering/);
  off.retry.until = at(17, 20, 30).getTime();
  assert.deepStrictEqual(await tick(at(17, 20, 5)), [['kids', false]]);
  fail = false;
  assert.deepStrictEqual(await tick(at(17, 20, 6)), [['kids', false]]);
  assert.strictEqual(off.lastResult, 'ok');
  assert.deepStrictEqual(await tick(at(17, 20, 7)), []);
  // eero fails, then someone switches it by hand: left as they want it.
  fail = true; await tick(at(18, 7, 0)); fail = false;
  on.retry.until = at(18, 7, 30).getTime(); registry.switchedAt.kids = Date.now() + 1000;
  assert.deepStrictEqual(await tick(at(18, 7, 5)), []);
  assert.ok(!on.retry && !lamp.retry);
});

test('sign-in code in an email: not a colour, a style or a link', () => {
  const { findCode } = require('../core/emailcode');
  assert.strictEqual(findCode('<style>p{color:#333333;width:600000px}</style><td bgcolor="#000000">Hi 2026</td><p style="color:#111111">Your code is</p><h1>482913</h1> Ref 998877'), '482913');
  assert.strictEqual(findCode('Order 123456. 654321 is your verification code'), '654321');
  assert.strictEqual(findCode('Enter 555666 to sign in. https://x.y/222333'), '555666');
  assert.strictEqual(findCode('<p style="color:#333333">No number here &#160160;</p> #444444'), null);
});

test('Dyson fan: names and commands for both fan families', () => {
  const { parseName, buildCommand, parseState } = require('../adapters/dyson')._test;
  assert.deepEqual(parseName('438_AB1-AU-ABC1234D._dyson_mqtt._tcp.local'), { type: '438', serial: 'AB1-AU-ABC1234D' });
  assert.deepEqual(parseName('DYSON-AB1-AU-ABC1234D-475'), { type: '475', serial: 'AB1-AU-ABC1234D' });
  const tower = { info: { link: false } }, link = { info: { link: true } };
  assert.deepEqual(buildCommand(tower, 'power', true), { fpwr: 'ON' });
  assert.deepEqual(buildCommand(link, 'power', false), { fmod: 'OFF' });
  assert.deepEqual(buildCommand(tower, 'fan', { speed: 4, oscillate: true }), { fnsp: '0004', fpwr: 'ON', auto: 'OFF', oson: 'ON' });
  assert.deepEqual(buildCommand(link, 'fan', { auto: true, night: true }), { fmod: 'AUTO', nmod: 'ON' });
  assert.throws(() => buildCommand(tower, 'fan', { speed: 11 }));
  const st = parseState({ 'product-state': { fpwr: 'ON', auto: 'OFF', fnsp: '0007', oson: ['OFF', 'ON'], nmod: 'OFF' } }, false);
  assert.deepEqual(st, { on: true, auto: false, speed: 7, oscillating: true, nightMode: false });
});

test('Dyson fan: account sign-in fetches the local key, then controls the fan over MQTT', async () => {
  const crypto = require('crypto'), http = require('http');
  const { Aedes } = await import('aedes');
  const serial = 'AB1-AU-ABC1234D';
  const enc = crypto.createCipheriv('aes-256-cbc', Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)), Buffer.alloc(16));
  const cred = Buffer.concat([enc.update(JSON.stringify({ serial, apPasswordHash: 'local-pass' })), enc.final()]).toString('base64');
  const calls = [], seenAgents = [];
  let accept = 'local-pass';
  const cloud = http.createServer((req, res) => {
    seenAgents.push(req.headers['user-agent']);
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      calls.push(req.method + ' ' + req.url.split('?')[0]);
      const out = (o, code) => { res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url.startsWith('/v3/userregistration/email/auth')) return out({ challengeId: 'c1' });
      if (req.url.startsWith('/v3/userregistration/email/verify')) {
        const j = JSON.parse(b);
        return j.otpCode === '123456' && j.challengeId === 'c1' ? out({ token: 'tok', account: 'a' }) : out({ message: 'bad' }, 401);
      }
      if (req.url === '/v3/manifest' && req.headers.authorization === 'Bearer tok') return out([{ serialNumber: serial, name: 'Vala fan', productType: '438', connectedConfiguration: { mqtt: { localBrokerCredentials: cred } } }]);
      out({}, 404);
    });
  });
  await new Promise((r) => cloud.listen(0, '127.0.0.1', r));
  const broker = await Aedes.createBroker({ authenticate: (c, u, p, cb) => cb(null, u === serial && String(p) === accept) });
  const sets = [];
  broker.on('publish', (pkt) => {
    if (pkt.topic === '438/' + serial + '/command') {
      const m = JSON.parse(pkt.payload.toString());
      if (m.msg === 'STATE-SET') sets.push(m.data);
      else broker.publish({ topic: '438/' + serial + '/status/current', payload: Buffer.from(JSON.stringify({ msg: 'CURRENT-STATE', 'product-state': { fpwr: 'ON', auto: 'OFF', fnsp: '0003', oson: 'OFF', nmod: 'OFF' } })), qos: 0, retain: false }, () => {});
    }
  });
  const mq = require('net').createServer(broker.handle);
  await new Promise((r) => mq.listen(0, '127.0.0.1', r));
  process.env.HUB_DYSON_API = 'http://127.0.0.1:' + cloud.address().port;
  delete require.cache[require.resolve('../adapters/dyson')];
  const d = require('../adapters/dyson');
  const dev = { ip: '127.0.0.1', port: mq.address().port, kind: 'fan', config: { type: '438', serial }, info: { link: false }, state: {}, needs: 'account', defaultName: 'Dyson fan' };
  await d.refresh(dev);
  assert.equal(dev.needs, 'account'); // not signed in yet
  await assert.rejects(d.action(dev, 'power', true), /Sign in/);
  assert.equal((await d.login({ email: 'a@b.c', password: 'pw' })).step, 'code');
  await assert.rejects(d.verify('000000'), /Dyson said/);
  const bridge = await d.verify('123456');
  assert.equal(bridge.kind, 'bridge');
  assert.ok(d.isConnected());
  await d.refresh(dev);
  assert.equal(dev.needs, null);
  assert.equal(dev.state.speed, 3);
  await d.refresh(dev);
  const link = d._test.links.get(serial);
  assert.ok(link, 'one connection stays open');
  await d.action(dev, 'fan', { speed: 8 });
  assert.deepEqual(sets[0], { fnsp: '0008', fpwr: 'ON', auto: 'OFF' });
  await d.refresh(dev);
  assert.equal(d._test.links.get(serial), link, 'and is used again');
  assert.equal(broker.connectedClients, 1);
  link.client.stream.destroy(); // the fan is unplugged and plugged in again
  await new Promise((r) => setTimeout(r, 50));
  await d.action(dev, 'power', false);
  assert.deepEqual(sets[1], { fpwr: 'OFF' });
  assert.ok(seenAgents.every((a) => a && !/android/i.test(a)) && calls[0].includes('/provisioningservice/'));
  // The sticker instead of the account
  d.disconnect();
  await d.refresh(dev);
  assert.equal(dev.needs, 'account');
  await assert.rejects(d.login({ stickerName: 'My home wifi', stickerPass: 'x' }), /isn't the name on the sticker/);
  const st = await d.login({ stickerName: 'dyson-ab1-au-abc1234d-438', stickerPass: 'stickerpw' });
  assert.equal(st.step, 'done');
  accept = crypto.createHash('sha512').update('stickerpw').digest('base64');
  dev.config.typeFound = false;
  await d.refresh(dev);
  assert.equal(dev.needs, null);
  assert.equal((await d.probe('127.0.0.1', mq.address().port)).id, 'dyson-' + serial.toLowerCase(), 'found by its key when it does not announce itself');
  d.disconnect();
  cloud.close(); mq.close(); broker.close();
});

test('Samsung screens: on or off, for ones that say so, ones that don\'t, and ones taught by hand', () => {
  const { isOn } = require('../adapters/samsungtv')._test, sig = (ps, ...ports) => ({ ps, ports });
  assert.strictEqual(isOn({}, sig('on')), true);
  assert.strictEqual(isOn({}, sig('standby', 9197)), false);
  const c = {};
  assert.strictEqual(isOn(c, sig('')), true, 'nothing to go on yet');
  assert.strictEqual(isOn(c, sig('', 9197)), true);
  assert.strictEqual(isOn(c, sig('')), false, 'the media port has closed');
  // A computer screen can say "on" with a dark picture, and a TV that never says "standby" isn't believed either.
  const o = {}; assert.strictEqual(isOn(o, sig('on', 9197, 8002), true), true); assert.strictEqual(isOn(o, sig('on', 8002), true), false);
  assert.strictEqual(isOn({ media: true, standby: true }, sig('on')), true, 'one that does say standby is'); assert.strictEqual(isOn({ media: true }, sig('on')), false);
  // The same answers on and off: what was said counts, until it answers differently.
  const h = { held: Object.assign({ on: false }, sig('on', 8002)) }; assert.strictEqual(isOn(h, sig('on', 8002), true), false); assert.strictEqual(isOn(h, sig('standby', 8002), true), false); assert.strictEqual(isOn(h, sig('on', 8002), true), true);
  const taught = { offSig: sig('on', 8002) };
  assert.strictEqual(isOn(taught, sig('on', 8002)), false, 'says on, but this is how it answers when off');
  assert.strictEqual(isOn(taught, sig('on', 8002, 9110)), true);
  assert.strictEqual(isOn({ offSig: sig('on', 8002), onSig: sig('on', 8002, 9110, 7678) }, sig('on', 8002, 7678, 9110)), true);
});

test('Google speakers: what is playing', () => {
  const { track } = require('../adapters/chromecast')._test;
  const media = { metadata: { title: 'Song', artist: 'Band', images: [{ url: 'https://x/y.jpg' }] } };
  assert.deepStrictEqual(track({ playerState: 'PLAYING', media }), { playing: true, paused: false, skip: false, title: 'Song', artist: 'Band', art: 'https://x/y.jpg' });
  assert.strictEqual(track({ playerState: 'PAUSED', media }).paused, true);
  assert.deepStrictEqual(track({ playerState: 'IDLE', media }), { playing: false, paused: false, skip: false, title: null, artist: null, art: null });
  assert.strictEqual(track(null).playing, false);
});

test('a new phone is matched to the one that dropped off at the same time', () => {
  const who = require('../adapters/eero')._test.whoseIsIt, at = Date.now(), min = (n) => new Date(at + n * 60000).toISOString();
  const c = (name, seen, o) => Object.assign({ name, type: 'phone', connected: false, lastSeen: min(seen) }, o);
  assert.deepStrictEqual(who([c('Sam', -1), c('Mia', -300), c('Dad', 0, { connected: true }), c('TV', -1, { type: 'tv' }), c('New', 0, { isNew: true })], at), ['Sam']);
  assert.deepStrictEqual(who([c('Mia', -3), c('Sam', -1)], at), ['Sam', 'Mia'], 'closest first'); assert.deepStrictEqual(who([c('Mia', -8), c('Sam', -1)], at), ['Sam'], 'gone for a while by then');
  assert.strictEqual(who([c('Mia', -300)], at), null);
  assert.strictEqual(who([1, 2, 3, 4].map((n) => c('P' + n, -1)), at), null, 'too many to say');
});

test('Wi-Fi devices go under the right heading', () => {
  const t = require('../adapters/eero')._test.clientType, k = (o, own, hub) => t(o, own, hub || {});
  const names = { "Sam's iPhone": 'phone', 'Galaxy-S23': 'phone', iPad: 'tablet', 'Galaxy Tab A8': 'tablet', 'MacBook Pro': 'computer', 'Chromebook-4412': 'computer', 'DESKTOP-9AB': 'computer',
    'PS5-123': 'game_console', 'Xbox One': 'game_console', 'Nintendo Switch': 'game_console', 'Living Room TV': 'tv', 'Apple TV': 'streaming_device', 'Fire TV Stick': 'streaming_device', Chromecast: 'streaming_device',
    'Sonos One': 'speaker', 'EPSON ET-2850': 'printer', 'Tapo_C200': 'camera', 'Front doorbell': 'camera', 'Tapo_L530': 'smart_home', 'ESP_12AB': 'smart_home', 'Apple Watch': 'wearable', 'Mystery thing': 'generic' };
  for (const n of Object.keys(names)) assert.strictEqual(k({ hostname: n, device_type: 'generic' }), names[n], n);
  assert.strictEqual(k({ hostname: 'iPad', device_type: 'phone' }), 'phone', 'what eero says counts');
  assert.strictEqual(k({ hostname: 'iPad', device_type: 'phone' }, 'tv'), 'tv', 'what you picked counts most');
  assert.strictEqual(k({ hostname: 'iPad' }, 'generic'), 'generic');
  assert.strictEqual(k({ hostname: 'x', device_type: 'desktop_computer' }), 'computer');
  assert.strictEqual(k({ hostname: 'x', device_type: 'digital_assistant' }), 'speaker');
  assert.strictEqual(k({ hostname: 'x', device_type: 'media_streamer' }), 'streaming_device');
  assert.strictEqual(k({ hostname: 'x', ip: '10.0.0.5' }, '', { '10.0.0.5': 'light' }), 'smart_home', 'a light the hub controls');
});

test('renaming a room moves everything kept under its name', () => {
  const { renameRoom } = require('../core/store');
  const db = { rooms: ['Kitchen', 'Bedroom'], devices: { a: { room: 'Bedroom' }, b: { room: 'Kitchen' } }, eero: { rooms: { m1: 'Bedroom' } },
    settings: { roomViews: { Bedroom: { photo: 'x' } }, roomPhotos: { Bedroom: 'y' } }, voice: { aliases: [{ name: 'our room', target: 'room:Bedroom' }] } };
  renameRoom(db, 'Bedroom', 'Master bedroom');
  assert.deepStrictEqual(db.rooms, ['Kitchen', 'Master bedroom']);
  assert.strictEqual(db.devices.a.room, 'Master bedroom');
  assert.ok(!/"Bedroom"|room:Bedroom/.test(JSON.stringify(db)));
  assert.strictEqual(db.settings.roomViews['Master bedroom'].photo, 'x');
});

test('Smart Life (Tuya) lights: state, commands and signing', () => {
  const tuya = require('../adapters/tuya')._test;
  const status = [{ code: 'switch_led', value: true }, { code: 'work_mode', value: 'white' }, { code: 'bright_value_v2', value: 505 }, { code: 'colour_data_v2', value: '{"h":0,"s":1000,"v":1000}' }];
  assert.ok(tuya.isLight({ category: 'dj', status }));
  assert.ok(tuya.isBar({ name: 'Bedroom Light Bar' }) && !tuya.isBar({ name: 'Hallway bulb' }));
  assert.ok(!tuya.isLight({ category: 'cz', status: [{ code: 'switch_1', value: true }] }));
  const dev = tuya.toDevice({ id: 'tuya-account' }, { id: 'abc', name: 'Light bar', status });
  assert.strictEqual(dev.room, 'Master bedroom');
  assert.deepStrictEqual(dev.caps, ['onoff', 'brightness', 'color']);
  assert.strictEqual(dev.state.on, true);
  assert.strictEqual(dev.state.brightness, 51);
  assert.deepStrictEqual(tuya.commandsFor(status, 'power', false), [{ code: 'switch_led', value: false }]);
  assert.deepStrictEqual(tuya.commandsFor(status, 'brightness', 100), [{ code: 'bright_value_v2', value: 1000 }]);
  const c = tuya.commandsFor(status, 'color', '#00ff00');
  assert.strictEqual(c[0].value, 'colour');
  assert.strictEqual(JSON.parse(c[1].value).h, 120);
  assert.strictEqual(tuya.sign('id', 'secret', '', '1', 'n', 'GET', '/v1.0/token?grant_type=1', '').length, 64);
});

test('Twinkly: the hub refuses to talk to any string that is not part of the tree', async () => {
  const tw = require('../adapters/twinkly');
  await assert.rejects(() => tw.read({ id: 'twinkly-aabbcc', ip: '10.9.9.9', port: 80 }, '/led/mode'), /Not part of the Christmas tree/);
  await assert.rejects(() => tw.action({ id: 'twinkly-tree', ip: '10.9.9.9', info: { strings: [] }, state: {}, config: {} }, 'power', true), /No tree strings/);
});

test('Twinkly: switching the tree on/off also tells the show app', async () => {
  const http = require('http'), store = require('../core/store');
  const calls = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { calls.push(req.method + ' ' + req.url + ' ' + b); res.end('{}'); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  store.load().settings.teinklyUrl = 'http://127.0.0.1:' + srv.address().port;
  const tw = require('../adapters/twinkly');
  assert.ok(await tw.notifyApp(false));
  assert.ok(await tw.notifyApp(true));
  delete store.load().settings.teinklyUrl;
  srv.close();
  assert.deepStrictEqual(calls, ['POST /api/live/stop {"zone":"tree"}', 'POST /api/live/start {"zone":"tree"}']);
});

test('Sensibo backs off after hitting the rate limit', () => {
  const { noteLimited, backoffLeft } = require('../adapters/sensibo')._test;
  assert.strictEqual(backoffLeft(), 0);
  noteLimited();
  const first = backoffLeft();
  assert.ok(first > 30000 && first <= 60000);
  noteLimited();
  assert.ok(backoffLeft() > first, 'each hit waits longer');
  const db = require('../core/store').load();
  db.sensibo.backoffUntil = 0; db.sensibo.backoffStep = 0;
});

test('Sensibo "sync" corrects the state without a signal', async () => {
  const sensibo = require('../adapters/sensibo');
  const store = require('../core/store');
  const net = require('../core/net');
  const orig = net.request; const calls = [];
  net.request = async (m, u, o) => { calls.push([m, u.split('?')[0], o.body]); return { status: 200, body: '{"status":"success","result":[]}' }; };
  store.load().sensibo = { apiKey: 'k' };
  const dev = { parentId: 'x', config: { podId: 'P1' }, state: { on: false } };
  const r = await sensibo.action(dev, 'sync', { on: true });
  net.request = orig; delete store.load().sensibo;
  assert.strictEqual(dev.state.on, true);
  assert.ok(r.skipRefresh);
  assert.strictEqual(calls[0][0], 'PATCH');
  assert.ok(/acStates\/on$/.test(calls[0][1]));
  assert.deepStrictEqual(calls[0][2], { newValue: true, reason: 'StateCorrectionByUser' });
});

test('more live cameras on a tablet with more memory', () => {
  const { maxStreams } = require('../core/live');
  assert.strictEqual(maxStreams(1900), 3);
  assert.strictEqual(maxStreams(5600), 8);
});

test('internet page: a phone that has only just left the Wi-Fi is asleep or out, not "offline"', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const code = src.slice(src.indexOf('  // A phone or tablet nobody is using often drops off'), src.indexOf('  function netClientHtml(c)'));
  const { netOn, offSays } = new Function('isBlocked', 'ICONS', 'esc', code + 'return { netOn: netOn, offSays: offSays };')((c) => !!c.paused, { internet: 'M0 0' }, String);
  const ago = (m) => new Date(Date.now() - m * 60000).toISOString(), sign = (c) => /class="non (\w+)"/.exec(netOn(c))[1];
  for (const type of ['phone', 'tablet']) {
    const c = { type, connected: false, lastSeen: ago(22) };
    assert.strictEqual(sign(c), 'zz'); assert.match(offSays(c), /^Asleep or out since \d+:\d\d/); assert.strictEqual(sign({ ...c, connected: true }), 'on'); assert.strictEqual(sign({ ...c, paused: true }), 'no', 'blocked is what counts');
    const long = { ...c, lastSeen: ago(200) }; assert.strictEqual(sign(long), 'off'); assert.match(offSays(long), /^Offline · last seen /);
  }
  for (const c of [{ type: 'tv', lastSeen: ago(5) }, { type: 'computer', lastSeen: ago(5) }, { type: 'phone', lastSeen: ago(5), away: true }, { type: 'phone' }]) { assert.strictEqual(sign(c), 'off'); assert.match(offSays(c), /^Offline/); }
});

test('slideshow: all albums mixed, every photo once before any repeats, also after a restart', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const code = src.slice(src.indexOf('  function albumOf(u)'), src.indexOf('  // A still photo behind every page except Home'));
  const mem = {}, localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } };
  const boot = () => new Function('localStorage', code + 'pickPhoto.failed = notShown; return pickPhoto;')(localStorage);
  const big = Array.from({ length: 300 }, (_, i) => '/photos/big/' + i + '.jpg'), small = Array.from({ length: 60 }, (_, i) => '/photos/small/' + i + '.jpg'), all = big.concat(small);
  let pick = boot();
  const shown = [];
  for (let i = 0; i < 360; i++) {
    if (i % 50 === 0) pick = boot(); // the page reloads
    shown.push(pick(i === 100 ? all.filter((u) => u !== shown[5]) : all)); // one photo missing for a moment
  }
  assert.strictEqual(new Set(shown).size, 360, 'every photo of both albums once');
  const early = shown.slice(0, 180).filter((u) => u.includes('/small/')).length;
  assert.ok(early > 12 && early < 48, 'mixed through each other: ' + early);
  const next = Array.from({ length: 360 }, () => pick(all));
  assert.notStrictEqual(next[0], shown[359]);
  assert.strictEqual(new Set(next).size, 360, 'and the next round the same');
  assert.ok(Array.from({ length: 100 }, () => pick(small)).every((u) => small.includes(u)), 'one album still works');
  assert.ok(!mem.photoSeen.includes('/big/'), 'a removed album is forgotten');
  // The hub restarts: pictures that didn't load still get their turn; one that never loads doesn't hold up the round.
  delete mem.photoSeen; pick = boot(); const ok = new Set();
  for (let i = 0, gone = []; i < 10; i++) { const u = pick(small.filter((x) => !gone.includes(x))); gone.push(u); pick.failed(u); } // ten different ones: the same one four times is given up on
  for (let i = 0; i < 63; i++) { const u = pick(small); if (u === small[7]) pick.failed(u); else ok.add(u); }
  assert.strictEqual(ok.size, 59, 'all the good ones');
});

test('album photos keep their file when Google gives them a new address', () => {
  const { parseAlbum } = require('../core/photos');
  const at = (x) => '["AF1QipPhotoNumberOne1",["https://lh3.googleusercontent.com/pw/' + x.repeat(30) + '",4000,3000,null]]';
  const [a, b] = [at('A'), at('B')].map((h) => parseAlbum(h).photos[0]);
  assert.ok(a.id && a.id === b.id && a.url !== b.url);
});

test('photos left behind on another tablet are not in the slideshow, and are counted', () => {
  const store = require('../core/store'), { Photos } = require('../core/photos');
  const db = store.load(), was = db.photos, save = store.save;
  store.save = () => {};
  try {
    db.photos = { seconds: 30, albums: [{ id: 'aaaaaaaaaaaaaaaa', title: 'From my devices', local: true, files: ['1.jpg', '2.jpg'] }] };
    const p = new Photos();
    p.dropMissing();
    assert.deepStrictEqual(p.list(), []);
    assert.match(p.view().albums[0].error, /^2 photos are missing/);
  } finally { store.save = save; db.photos = was; }
});

test('night mode: switched on once for hubs that had it forced off, then left as chosen', () => {
  const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
  const level = (settings) => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'nm-'));
    fs.writeFileSync(path.join(dir, 'store.json'), JSON.stringify({ settings }));
    return Number(execFileSync(process.execPath, ['-e', 'process.stdout.write(String(require("./core/store").load().settings.dimLevel))'], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { HUB_DATA_DIR: dir }) }));
  };
  assert.strictEqual(level({}), 0.75);
  assert.strictEqual(level({ dimLevel: 0, dimV: 1 }), 0.75);
  assert.strictEqual(level({ dimLevel: 0.5, dimV: 1 }), 0.5);
  assert.strictEqual(level({ dimLevel: 0, dimV: 2 }), 0, 'off stays off');
});

test('a TV with cast built in is shown once', () => {
  const { Registry } = require('../core/registry');
  const reg = new Registry({}), put = (id, o) => reg.devices.set(id, Object.assign({ id, name: id, room: '', caps: [], state: {}, config: {}, info: {} }, o));
  put('lg', { adapter: 'lgtv', kind: 'tv', ip: '1.1.1.1', name: 'Living room TV', room: 'Living room' });
  put('c1', { adapter: 'chromecast', kind: 'speaker', ip: '1.1.1.1', name: 'OLED' });
  put('c2', { adapter: 'chromecast', kind: 'speaker', ip: '1.1.1.2', name: 'Living Room TV', room: 'Living room' });
  put('c3', { adapter: 'chromecast', kind: 'speaker', ip: '1.1.1.3', name: 'Kitchen speaker', room: 'Living room' });
  const hid = (id) => reg.publicView(reg.get(id)).hidden;
  assert.deepStrictEqual(['lg', 'c1', 'c2', 'c3'].map((x) => !!hid(x)), [false, true, true, false]);
  reg.get('lg').state = { on: true, nowPlaying: 'Netflix' };
  assert.strictEqual(reg.publicView(reg.get('lg')).state.nowPlaying, 'Netflix');
  reg.get('c2').state = { playing: true, nowPlaying: 'YouTube – Carols' };
  assert.strictEqual(reg.publicView(reg.get('lg')).state.nowPlaying, 'YouTube – Carols', 'the title comes from the cast copy');
  reg.get('lg').needs = 'pair';
  assert.ok(!hid('c1'), 'the TV itself is not set up: keep the one that works');
});

test('what a TV is showing', () => {
  const lg = require('../adapters/lgtv').showing, fire = require('../adapters/firetv').showing;
  assert.strictEqual(lg('netflix'), 'Netflix');
  assert.strictEqual(lg('com.webos.app.hdmi1', [{ id: 'HDMI_1', label: 'PlayStation' }]), 'PlayStation');
  assert.strictEqual(lg('com.webos.app.livetv'), 'Live TV');
  assert.strictEqual(lg('com.webos.app.home'), null);
  const out = 'mWakefulness=Awake\n  mCurrentFocus=Window{1a u0 com.netflix.ninja/com.netflix.ninja.MainActivity}\n';
  assert.strictEqual(fire(out), 'Netflix');
  assert.strictEqual(fire(out + '  package=com.netflix.ninja\n  state=PlaybackState {state=3, position=1}\n  metadata: size=5, description=The Crown, null, null'), 'Netflix – The Crown');
  assert.strictEqual(fire(out + '  package=com.netflix.ninja\n  state=PlaybackState {state=2, position=1}\n  metadata: size=5, description=The Crown, null, null'), 'Netflix', 'paused: the app only');
});

test('Smart Life: a light that reports back late keeps showing what was sent', () => {
  const { remember, withSent, stateFrom, commandsFor } = require('../adapters/tuya')._test;
  const real = Date.now; let now = real(); Date.now = () => now;
  try {
    const off = [{ code: 'switch_led', value: false }, { code: 'work_mode', value: 'white' }, { code: 'bright_value_v2', value: 500 }, { code: 'colour_data_v2', value: '{"h":0,"s":0,"v":1000}' }];
    const on = (st) => stateFrom({ status: withSent('bar1', st) }).on;
    remember('bar1', off, commandsFor(off, 'power', true));
    now += 60000;
    assert.strictEqual(on(off), true, 'the cloud still says off, but it was switched on');
    remember('bar1', off, commandsFor(off, 'color', '#ff0000'));
    now += 60000;
    assert.strictEqual(commandsFor(withSent('bar1', off), 'brightness', 50)[0].code, 'colour_data_v2', 'dimming keeps the colour');
    remember('bar1', off, commandsFor(off, 'power', false));
    assert.strictEqual(on(off), false, 'and off again');
    remember('bar1', off, commandsFor(off, 'power', true));
    now += 60000;
    assert.strictEqual(on(off.map((x) => (x.code === 'switch_led' ? { code: x.code, value: true } : x))), true, 'the report arrives');
    assert.strictEqual(on(off), false, 'then switched off in the app');
  } finally { Date.now = real; }
});

test('Smart Life: a strip gets its colour on its own scale', async () => {
  const { stateFrom, commandsFor, specs, loadSpec } = require('../adapters/tuya')._test, store = require('../core/store'), net = require('../core/net');
  const status = [{ code: 'switch_led', value: true }, { code: 'work_mode', value: 'white' }, { code: 'bright_value', value: 1000 }, { code: 'colour_data', value: '' }];
  const red = (sp) => JSON.parse(commandsFor(status, 'color', '#ff0000', sp)[1].value);
  assert.deepStrictEqual(red({ category: 'dd' }), { h: 0, s: 1000, v: 1000 });
  assert.strictEqual(red({ category: 'dj' }).s, 255, 'an older bulb');
  assert.strictEqual(commandsFor(status, 'brightness', 100, { category: 'dd' })[0].value, 1000);
  const orig = net.request, was = store.load().tuya;
  store.load().tuya = { id: 'a', secret: 'b', host: 'http://tuya.test' };
  net.request = async (m, u) => ({ status: 200, body: JSON.stringify(/token/.test(u) ? { success: true, result: { access_token: 't', expire_time: 7200 } }
    : { success: true, result: { category: 'dj', functions: [{ code: 'colour_data', values: '{"h":{"min":0,"max":360},"s":{"min":0,"max":500},"v":{"min":0,"max":500}}' }] } }) });
  try { await loadSpec({ id: 'bar9', category: 'dj' }); } finally { net.request = orig; store.load().tuya = was; }
  assert.strictEqual(red(specs.get('bar9')).s, 500, 'the light\'s own range wins');
  assert.strictEqual(stateFrom({ id: 'bar9', status: status.map((x) => (x.code === 'work_mode' ? { code: x.code, value: 'colour' } : x.code === 'colour_data' ? { code: x.code, value: '{"h":0,"s":500,"v":500}' } : x)) }).color, '#ff0000');
});

test('Smart Life: the slider shows and sets the brightness of a colour', () => {
  const { stateFrom, commandsFor } = require('../adapters/tuya')._test;
  const status = [{ code: 'switch_led', value: true }, { code: 'work_mode', value: 'colour' }, { code: 'bright_value', value: 1000 }, { code: 'colour_data', value: '{"h":0,"s":1000,"v":255}' }];
  const st = stateFrom({ category: 'dd', status });
  assert.strictEqual(st.brightness, 26); assert.strictEqual(st.color, '#ff0000');
  assert.deepStrictEqual(JSON.parse(commandsFor(status, 'brightness', 100, { category: 'dd' })[0].value), { h: 0, s: 1000, v: 1000 });
});

test('Smart Life: a change is one call, and dimming a light that is off switches it on', async () => {
  const tuya = require('../adapters/tuya'), store = require('../core/store'), net = require('../core/net');
  const orig = net.request, was = store.load().tuya, calls = [];
  const status = [{ code: 'switch_led', value: false }, { code: 'work_mode', value: 'white' }, { code: 'bright_value_v2', value: 10 }];
  store.load().tuya = { id: 'c', secret: 'd', host: 'http://tuya2.test' };
  net.request = async (m, u, o) => { const p = u.replace('http://tuya2.test', ''); calls.push(m + ' ' + p); if (m === 'POST') calls.push(o.body); return { status: 200, body: JSON.stringify({ success: true, result: /token/.test(p) ? { access_token: 't', expire_time: 7200 } : m === 'POST' ? true : status }) }; };
  const dev = { parentId: 'x', config: { deviceId: 'bar5' }, state: { on: false } };
  try {
    await tuya.action(dev, 'power', false); calls.length = 0;
    await tuya.action(dev, 'brightness', 100);
    assert.deepStrictEqual(calls, ['POST /v1.0/devices/bar5/commands', '{"commands":[{"code":"switch_led","value":true},{"code":"bright_value_v2","value":1000}]}']);
    assert.ok(dev.state.on && dev.state.brightness === 100);
  } finally { net.request = orig; store.load().tuya = was; }
});

test('the doorbell gets a video slot even when the tablet is full, and reuses one it has', () => {
  const { Live } = require('../core/live');
  const dev = (id) => ({ id, adapter: 'x', caps: ['live'] });
  const l = new Live({ get: dev, adapters: { x: { liveSource: async () => { throw new Error('test'); } } } });
  l._start = () => {}; // no real video
  try {
    for (let i = 0; i < 12; i++) l.streams.set('c' + i, { key: 'c' + i, devId: 'c' + i, quality: 'sub', dir: '/nonexistent-hub', state: 'live', seen: Date.now() });
    assert.strictEqual(l.bell('door'), 'sub', 'the one every screen begins with');
    assert.ok([...l.streams.values()].some((s) => s.devId === 'door'));
    l.stop(); l.streams.set('d', { key: 'd', devId: 'door', quality: 'sub', dir: '/nonexistent-hub', state: 'live', seen: 0 });
    assert.strictEqual(l.bell('door'), 'sub', 'the one already playing');
  } finally { l.close(); }
  assert.ok(require('../core/chimes').wav('d', 0).length > 50000, 'the chime the hub plays itself');
});

test('a timer whose countdown fires a moment early still ends on its second', async () => {
  const { Timers } = require('../core/timers'), t = new Timers(), real = global.setTimeout;
  t.start(); await new Promise((r) => real(r, 300));
  try {
    global.setTimeout = (f, ms) => real(f, ms > 20 ? ms - 5 : ms);
    const x = t.add(1, ''), late = await new Promise((r) => t.once('done', () => r(Date.now() - x.endsAt)));
    assert.ok(late >= 0 && late < 250, 'late by ' + late + ' ms');
  } finally { global.setTimeout = real; clearInterval(t.tick); clearTimeout(t.next); }
});

test('a timer ends on its second, not at the next look', async () => {
  const { Timers } = require('../core/timers'), t = new Timers();
  t.start(); await new Promise((r) => setTimeout(r, 550));
  const x = t.add(1, ''), late = await new Promise((r) => t.once('done', () => r(Date.now() - x.endsAt)));
  clearInterval(t.tick); clearTimeout(t.next);
  assert.ok(late >= 0 && late < 250, 'late by ' + late + ' ms');
});

test('an effect the hub plays starts again when the light is switched back on, unless something else was picked', async () => {
  const { Registry } = require('../core/registry'), { Fx } = require('../core/fx');
  const sent = [];
  const reg = new Registry({ lamp: { name: 'lamp', label: 'Lamp', refresh: async () => {}, action: async (d, a, v) => { sent.push([a, v]); if (a === 'power') d.state = { ...d.state, on: v }; if (a === 'effect') d.state = { ...d.state, effect: v }; } } });
  reg.fx = new Fx(reg, null);
  reg.upsert({ id: 'lamp-fx', adapter: 'lamp', kind: 'light', ip: '10.0.0.77', name: 'Lamp', caps: ['onoff', 'color', 'effects'] });
  const go = (a, v) => reg.action('lamp-fx', a, v), playing = () => reg.fx.current('lamp-fx');
  try {
    await go('effect', 'fx:ocean');
    assert.strictEqual(playing(), 'fx:ocean');
    await go('power', false); assert.strictEqual(playing(), null);
    await go('power', false); // off twice is still off
    await go('power', true); assert.strictEqual(playing(), 'fx:ocean', 'back on: the same effect');
    await go('toggle'); await go('toggle'); assert.strictEqual(playing(), 'fx:ocean', 'the switch does the same');
    await go('color', '#ff0000'); await go('power', false); await go('power', true);
    assert.strictEqual(playing(), null, 'a plain colour picked since stays');
    await go('effect', 'fx:party'); await go('effect', 'own'); await go('power', false); await go('power', true);
    assert.strictEqual(playing(), null, 'so does one of its own effects');
  } finally { await reg.fx.stop('lamp-fx'); reg._drop('lamp-fx'); }
});

// Seen in the living room: after an update the strips went off and on. Told to stop an effect they weren't playing, they go dark for a moment.
test('after a restart a strip carries on with its colours without being told to stop an effect first, unless it says it plays one', async () => {
  const { Fx } = require('../core/fx'), store = require('../core/store'), had = store.load().settings.fxRunning, seen = {};
  const on = { online: true, state: { on: true } }, devs = { a: Object.assign({ id: 'a' }, on), b: Object.assign({ id: 'b', _plain: false }, on), c: { id: 'c', state: {} }, d: { id: 'd', online: true, state: { on: false } } };
  const fx = new Fx({ get: (id) => devs[id], send: async (id) => { seen[id] = devs[id]._plain; } }, null);
  store.load().settings.fxRunning = { a: 'ocean', b: 'ocean', c: 'ocean', d: 'ocean', gone: 'ocean' };
  try {
    fx.restore(); await new Promise((r) => setTimeout(r, 20)); assert.deepStrictEqual(seen, { a: true, b: false });
    // One that hasn't said yet whether it's on, and one that is off, get nothing: a colour would switch them on ("the Triangles came back on", 3 January 2027). Once it says it's on it carries on.
    await new Promise((r) => setTimeout(r, 250)); assert.deepStrictEqual(Object.keys(seen), ['a', 'b']); Object.assign(devs.c, on); await new Promise((r) => setTimeout(r, 250)); assert.deepStrictEqual(Object.keys(seen), ['a', 'b', 'c']);
  } finally { for (const id of ['a', 'b', 'c', 'd']) await fx.stop(id); store.load().settings.fxRunning = had; }
});

test('the effects made for the strips: played by the hub, never standing still, never through a pale in-between colour', () => {
  const fx = require('../adapters/tapo-effects'), F = require('../core/fx'), keys = Object.keys(fx.EFFECTS), mine = fx.LIST.filter((e) => e.by === 'hub');
  assert.strictEqual(new Set(mine.map((e) => e.name)).size, keys.length);
  for (const e of mine) {
    const k = e.id.slice(5), p = fx.player(k), def = F.find(e.id), play = def.make(0), seen = [];
    assert.ok(e.about && e.colors.length && e.colors.every((c) => /^#[0-9a-f]{6}$/.test(c)), k);
    assert.match(fx.picture(e.id), /^<svg.*<\/svg>$/, k);
    assert.ok(p.every >= 500 && p.every <= 1500, k + ': quick enough to see, not too quick for the strip');
    const pale = fx.EFFECTS[k].type === 'random' ? fx.EFFECTS[k].saturation_range[0] : Math.min(...fx.EFFECTS[k].sequence.filter((c) => c[2]).map((c) => c[1]));
    for (let n = 0; n < 40; n++) { const [h, s, v] = p.at(n * p.every / 1000, n); assert.ok(h >= 0 && h <= 360 && s >= pale - 2 && s <= 100 && v >= 5 && v <= 100, k + ': ' + [h, s, v]); const c = play(n * p.every / 1000, n); assert.match(c.color, /^#[0-9a-f]{6}$/); seen.push(c.color + c.level); }
    let still = 0, most = 0; seen.forEach((c, i) => { still = i && c === seen[i - 1] ? still + 1 : 0; most = Math.max(most, still); });
    assert.ok(most * p.every <= (fx.moodOf(k) === 'Calm' ? 6000 : 1500), k + ' stands still for ' + most * p.every + ' ms');
  }
  assert.strictEqual(F.find('tapo:toString'), null); assert.strictEqual(F.find('fx:nothing'), null); assert.strictEqual(F.full('ocean'), 'fx:ocean'); assert.strictEqual(F.full('tapo:ocean'), 'tapo:ocean');
});

test('an effect with a brightness of its own: part of how bright the light is set, waiting while the light is off elsewhere, and on again after a restart', async () => {
  const { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), store = require('../core/store'), sent = [];
  const make = (paints) => ({ name: 'lamp', label: 'Lamp', paints, refresh: async () => {}, action: async (d, a, v) => { sent.push([a, v]); if (a === 'power') d.state = { ...d.state, on: v }; } });
  for (const paints of [true, false]) {
    const reg = new Registry({ lamp: make(paints) }), id = 'strip-' + paints; reg.fx = new Fx(reg, null); sent.length = 0;
    reg.upsert({ id, adapter: 'lamp', kind: 'light', ip: '10.0.0.79', name: 'Strip', caps: ['onoff', 'brightness', 'color', 'effects'] });
    try {
      await reg.action(id, 'effect', 'tapo:heartbeat');
      assert.strictEqual(reg.fx.current(id), 'tapo:heartbeat'); assert.strictEqual(reg.publicView(reg.get(id)).state.effect, 'tapo:heartbeat');
      assert.strictEqual(store.load().settings.fxRunning[id], 'tapo:heartbeat', 'kept for after a restart');
      await new Promise((r) => setTimeout(r, 1500));
      const got = sent.filter((x) => x[0] !== 'power');
      if (paints) assert.deepStrictEqual(got.slice(0, 3).map((x) => [x[0], x[1].level]), [['paint', 100], ['paint', 10], ['paint', 100]]);
      else assert.ok(got.length && got.every((x) => x[0] === 'color' && /^#/.test(x[1])), 'a light that only takes colours gets those, and nothing for a dark moment');
      reg.get(id).state = { ...reg.get(id).state, on: false }; const n = sent.length;
      await new Promise((r) => setTimeout(r, 900)); assert.strictEqual(sent.length, n, 'off in its own app: not switched on again');
      const again = new Fx(reg, null); reg.get(id).state = { on: true }; again.restore(); assert.strictEqual(again.current(id), 'tapo:heartbeat'); clearInterval(again.timer);
    } finally { await reg.fx.stop(id); reg._drop(id); }
  }
});

test('a phone asked for its name by mDNS: its name, nothing at all, or an answer without one', async () => {
  const dgram = require('node:dgram'), packet = require('dns-packet'), { whoAt } = require('../discovery/mdns'), had = process.env.HUB_MDNS_PORT, s = dgram.createSocket('udp4'); let says = 'Annas-iPhone.local', asked = [], own = null;
  s.on('message', (msg, from) => { const q = packet.decode(msg).questions[0]; asked.push(q.type + ' ' + q.name); if (q.type === 'AAAA') { if (own) s.send(packet.encode({ type: 'response', id: 0, questions: [q], answers: own.map((data) => ({ type: 'AAAA', name: q.name, data })) }), from.port, from.address); return; } if (says !== null) s.send(packet.encode({ type: 'response', id: 0, questions: [q], answers: says ? [{ type: 'PTR', name: q.name, data: says }] : [] }), from.port, from.address); });
  await new Promise((r) => s.bind(0, '127.0.0.1', r)); process.env.HUB_MDNS_PORT = String(s.address().port);
  try {
    assert.strictEqual(await whoAt('127.0.0.1', 600), 'Annas-iPhone'); assert.deepStrictEqual(asked, ['PTR 1.0.0.127.in-addr.arpa']);
    says = ''; assert.strictEqual(await whoAt('127.0.0.1', 600), ''); says = null; asked = []; const t = Date.now(); assert.strictEqual(await whoAt('127.0.0.1', 600), null); assert.ok(Date.now() - t < 1500 && asked.length === 2, 'asleep: asked twice, and then no more');
    // The address it made up for itself: only one that says something, and only its own (fe80).
    const { ownAt } = require('../discovery/mdns'); own = ['fe80::1c2b:3a4d:5e6f:7a8b', 'fe80::1', '2404:4400:1:2:3:4:5:6']; asked = [];
    assert.deepStrictEqual(await ownAt('127.0.0.1', 'Annas-iPhone', 600), ['fe80::1c2b:3a4d:5e6f:7a8b']); assert.deepStrictEqual(asked, ['AAAA Annas-iPhone.local']);
    own = []; assert.deepStrictEqual(await ownAt('127.0.0.1', 'Annas-iPhone', 600), []); own = null; assert.strictEqual(await ownAt('127.0.0.1', 'Annas-iPhone', 300), null, 'nobody answers');
  } finally { s.close(); if (had === undefined) delete process.env.HUB_MDNS_PORT; else process.env.HUB_MDNS_PORT = had; }
});
