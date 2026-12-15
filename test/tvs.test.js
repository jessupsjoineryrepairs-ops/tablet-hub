'use strict';
// LG webOS (fake TV socket) and Fire TV (fake adb) adapters.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { WebSocketServer } = require('ws');

test('LG TV: pairs, opens Netflix, sets volume, presses a button', async () => {
  const seen = [];
  const buttons = [];
  const pointer = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  pointer.on('connection', (ws) => ws.on('message', (m) => buttons.push(String(m))));
  await new Promise((ok) => pointer.on('listening', ok));
  const tv = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((ok) => tv.on('listening', ok));
  tv.on('connection', (ws) => {
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.type === 'register') {
        seen.push(['register', m.payload['client-key'] || null]);
        ws.send(JSON.stringify({ type: 'response', id: m.id, payload: { pairingType: 'PROMPT', returnValue: true } }));
        return ws.send(JSON.stringify({ type: 'registered', id: m.id, payload: { 'client-key': 'KEY123' } }));
      }
      seen.push([m.uri, m.payload]);
      const reply = (payload) => ws.send(JSON.stringify({ type: 'response', id: m.id, payload: Object.assign({ returnValue: true }, payload) }));
      if (m.uri.endsWith('getPointerInputSocket')) return reply({ socketPath: 'ws://127.0.0.1:' + pointer.address().port });
      reply({});
    });
  });
  process.env.HUB_LG_WS_PORT = String(tv.address().port);
  process.env.HUB_LG_WSS_PORT = '1'; // nothing there: falls back to the plain socket like an older TV
  const lg = require('../adapters/lgtv');
  const dev = { ip: '127.0.0.1', config: {}, state: { on: true } };
  await lg.action(dev, 'app', 'netflix');
  assert.strictEqual(dev.config.key, 'KEY123');
  assert.deepStrictEqual(seen.find((s) => s[0] === 'ssap://system.launcher/launch'), ['ssap://system.launcher/launch', { id: 'netflix' }]);
  await lg.action(dev, 'volume', 25);
  assert.deepStrictEqual(seen.find((s) => s[0] === 'ssap://audio/setVolume')[1], { volume: 25 });
  await lg.action(dev, 'key', 'Up');
  assert.deepStrictEqual(buttons, ['type:button\nname:UP\n\n']);
  assert.strictEqual(seen.filter((s) => s[0] === 'register')[1][1], 'KEY123'); // reuses the saved key
  await lg.action(dev, 'power', false);
  assert.ok(seen.some((s) => s[0] === 'ssap://system/turnOff'));
  tv.close(); pointer.close();
});

test('Fire TV: wakes, launches Netflix, presses keys through adb', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-adb-'));
  const log = path.join(dir, 'log');
  fs.writeFileSync(path.join(dir, 'adb'), '#!/bin/sh\necho "$@" >> ' + log + '\ncase "$*" in\n  connect*) echo "connected to $2";;\n  *mWakefulness*) echo "  mWakefulness=Asleep";;\n  *monkey*) echo "Events injected: 1";;\nesac\n', { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = dir + ':' + old;
  try {
    const ft = require('../adapters/firetv');
    const dev = { ip: '10.0.0.9', port: 5555, state: {} };
    await ft.refresh(dev);
    assert.strictEqual(dev.state.on, false);
    await ft.action(dev, 'app', 'netflix');
    await ft.action(dev, 'key', 'Select');
    const lines = fs.readFileSync(log, 'utf8');
    assert.match(lines, /connect 10\.0\.0\.9:5555/);
    assert.match(lines, /input keyevent KEYCODE_WAKEUP/);
    assert.match(lines, /monkey -p com\.netflix\.ninja -c android\.intent\.category\.LAUNCHER 1/);
    assert.match(lines, /input keyevent KEYCODE_DPAD_CENTER/);
    const svc = ft.fromMdns({ ip: '10.0.0.9', name: 'Living Room Fire TV', txt: {} });
    assert.strictEqual(svc.adapter, 'firetv');
    assert.ok(svc.caps.includes('apps'));
  } finally { process.env.PATH = old; }
}, { timeout: 15000 });
