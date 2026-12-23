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

test('Samsung TV: an app asked for while it is off switches it on first, and is asked for again if it does not come up', async () => {
  process.env.HUB_TV_STEP_MS = '10'; delete require.cache[require.resolve('../adapters/samsungtv')];
  const net = require('../core/net'), sam = require('../adapters/samsungtv'), was = { g: net.getJson, r: net.request, w: net.sendWakeOnLan, t: net.tcpOpen };
  const { WebSocketServer } = require('ws'), wss = new WebSocketServer({ port: 8001, host: '127.0.0.77' }), sent = [];
  wss.on('connection', (ws) => { ws.send(JSON.stringify({ event: 'ms.channel.connect', data: {} })); ws.on('message', (m) => sent.push(JSON.parse(String(m)).params.data.appId)); });
  let on = false, woken = 0, asks = 0; const posted = [];
  net.tcpOpen = async () => false;
  net.sendWakeOnLan = async () => { woken++; };
  net.getJson = async () => { if (woken && ++asks > 2) on = true; if (!on) throw new Error('timeout'); return { device: { PowerState: 'on' } }; };
  net.request = async (m, u) => { const id = u.split('/').pop(); if (m === 'POST') { posted.push(id); return { status: 200, body: '{}' }; } return id === '11101200001' ? { status: 404, body: '' } : { status: 200, body: '{"visible":false}' }; };
  try {
    const dev = { ip: '127.0.0.77', config: { mac: 'aabbccddeeff' }, state: { on: false } };
    await sam.action(dev, 'app', 'netflix', {}); await dev._making;
    assert.strictEqual(woken, 1); assert.deepStrictEqual(sent, ['11101200001', '3201907018807']); assert.deepStrictEqual(posted, ['3201907018807']); assert.strictEqual(dev.state.on, true);
    on = false; net.getJson = async () => { throw new Error('timeout'); };
    await assert.rejects(sam.action(dev, 'app', 'netflix', {}), /Power On with Mobile/);
  } finally { net.getJson = was.g; net.request = was.r; net.sendWakeOnLan = was.w; net.tcpOpen = was.t; wss.close(); for (const c of wss.clients) c.terminate(); }
});
