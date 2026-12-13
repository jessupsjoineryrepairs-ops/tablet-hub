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
