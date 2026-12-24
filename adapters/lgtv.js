'use strict';
// LG TVs running webOS (2014 and newer): the same "SSAP" connection LG's phone remote uses, over the Wi-Fi.
// First time, the TV asks "Allow Wall Tablet Hub?": choose Allow with the TV remote. The hub keeps the key it is
// given, so it never asks again. Pairing manifest from the MIT-licensed lgtv2 project (pairing.json).

const WebSocket = require('ws');
const net = require('../core/net');
const { APPS, appName } = require('../core/apps');
const PAIRING = require('./lgtv-pairing.json');

const KEYS = ['Power', 'VolumeUp', 'VolumeDown', 'Mute', 'Home', 'Back', 'Up', 'Down', 'Left', 'Right', 'Select', 'Play', 'Pause'];
const BUTTON = { Up: 'UP', Down: 'DOWN', Left: 'LEFT', Right: 'RIGHT', Select: 'ENTER', Back: 'BACK', Home: 'HOME' };

// Ports are overridable so tests can use a fake TV.
const WSS_PORT = () => Number(process.env.HUB_LG_WSS_PORT || 3001);
const WS_PORT = () => Number(process.env.HUB_LG_WS_PORT || 3000);

const plain = (m) => { const e = new Error(m); e.plain = true; return e; };

function pairing(key, unsigned) {
  const p = JSON.parse(JSON.stringify(PAIRING));
  if (unsigned) { delete p.manifest.signed; delete p.manifest.signatures; p.manifest.appVersion = '1.0'; }
  if (key) p['client-key'] = key;
  return p;
}

// Opens the TV's socket (wss 3001 on newer sets, ws 3000 on older ones), signs in, and hands `fn` a call(uri, payload) function.
function session(dev, fn, opts = {}) {
  const tryOpen = (secure) => new Promise((resolve, reject) => {
    const ws = new WebSocket((secure ? 'wss://' : 'ws://') + dev.ip + ':' + (secure ? WSS_PORT() : WS_PORT()), { rejectUnauthorized: false, handshakeTimeout: 3000 });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
  return (async () => {
    let ws;
    try { ws = await tryOpen(true); } catch (e) { ws = await tryOpen(false); }
    return new Promise((resolve, reject) => {
      let n = 0, done = false, signedTried = false;
      const waits = new Map();
      const finish = (err, v) => {
        if (done) return;
        done = true; clearTimeout(timer);
        try { ws.close(); } catch (e) {}
        if (err) reject(err); else resolve(v);
      };
      // Leave time for someone to press Allow on the TV the first time.
      const timer = setTimeout(() => finish(plain('The TV did not answer. If it shows "Allow Wall Tablet Hub?", choose Allow with the TV remote and try again.')), dev.config.key ? 8000 : 40000);
      const call = (uri, payload) => new Promise((ok, bad) => {
        const id = 'c' + (++n);
        waits.set(id, { ok, bad });
        ws.send(JSON.stringify({ type: 'request', id, uri, payload: payload || {} }));
      });
      ws.on('error', (e) => finish(e));
      ws.on('close', () => finish(plain('The TV closed the connection.')));
      const register = (unsigned) => ws.send(JSON.stringify({ type: 'register', id: 'register_0', payload: pairing(dev.config.key, unsigned) }));
      ws.on('message', async (raw) => {
        let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
        if (m.id === 'register_0') {
          if (m.type === 'error') {
            if (!signedTried && /blacklisted certificate/i.test(m.error || '')) { signedTried = true; return register(true); }
            return finish(plain(/cancel|denied|403/i.test(m.error || '') ? 'The TV said no. Choose Allow on the TV and try again.' : 'The TV refused: ' + m.error));
          }
          if (m.type === 'response') return; // "prompt shown on the TV"
          if (m.type === 'registered') {
            const key = m.payload && m.payload['client-key'];
            if (key) dev.config.key = key;
            try { finish(null, await fn(call, ws)); } catch (e) { finish(e); }
          }
          return;
        }
        const w = waits.get(m.id);
        if (!w) return;
        waits.delete(m.id);
        if (m.type === 'error' || (m.payload && m.payload.returnValue === false)) w.bad(new Error((m.error || (m.payload && m.payload.errorText) || 'The TV refused that').replace(/^\d+\s*/, '')));
        else w.ok(m.payload || {});
      });
      register(false);
    });
  })();
}

// What the TV is showing, in words: the app, the HDMI input or live TV. Null on the home screen.
function showing(appId, inputs) {
  const id = String(appId || '').toLowerCase();
  if (!id || /\.(home|launcher)$|screensaver|homelauncher/.test(id)) return null;
  const app = Object.keys(APPS).find((k) => APPS[k].lg && APPS[k].lg.toLowerCase() === id);
  if (app) return APPS[app].name;
  if (/livetv/.test(id)) return 'Live TV';
  const hdmi = /hdmi_?(\d)/.exec(id);
  if (hdmi) { const i = (inputs || []).find((x) => String(x.id).toUpperCase() === 'HDMI_' + hdmi[1]); return (i && i.label) || 'HDMI ' + hdmi[1]; }
  const known = [[/youtube/, 'YouTube'], [/netflix/, 'Netflix'], [/amazon|prime/, 'Prime Video'], [/disney/, 'Disney+'], [/spotify/, 'Spotify'], [/browser/, 'Web browser'], [/airplay/, 'AirPlay'], [/miracast|screenshare/, 'Screen share']].find((k) => k[0].test(id));
  return known ? known[1] : appName(id);
}

// LG's remote buttons (arrows, OK, back, home) go through a second little socket.
async function button(call, name) {
  const r = await call('ssap://com.webos.service.networkinput/getPointerInputSocket');
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(r.socketPath, { rejectUnauthorized: false, handshakeTimeout: 3000 });
    ws.once('error', reject);
    ws.once('open', () => { ws.send('type:button\nname:' + name + '\n\n'); setTimeout(() => { ws.close(); resolve(); }, 150); });
  });
}

module.exports = {
  showing,
  name: 'lgtv',
  label: 'LG TV',
  probePorts: [3001, 3000],
  help: 'The first time you press a button, the TV asks "Allow Wall Tablet Hub?" on screen. Choose Allow with the TV remote. To switch the TV on from here: TV Settings → General → Devices → External Devices → TV On With Mobile → turn on "Turn on via Wi-Fi". Give the TV a fixed address in your router if it ever stops being found.',

  async probe(ip, port, hint) {
    const h = hint || {};
    const text = [h.name, h.model, h.manufacturer].join(' ');
    // Port 3000/3001 answering as a webOS socket is what counts; an LG name in SSDP just confirms it.
    const ok = await new Promise((resolve) => {
      const ws = new WebSocket((port === 3001 ? 'wss://' : 'ws://') + ip + ':' + port, { rejectUnauthorized: false, handshakeTimeout: 2000 });
      ws.once('open', () => { ws.close(); resolve(true); });
      ws.once('error', () => resolve(false));
    });
    if (!ok) return null;
    const name = String(h.name || '').replace(/^\[LG\]\s*/i, '').trim();
    return {
      id: 'lgtv-' + ip.replace(/\./g, '-'), adapter: 'lgtv', kind: 'tv', ip, name: name || 'LG TV',
      caps: ['onoff', 'volume', 'remote', 'apps'], info: { model: h.model || null, keys: KEYS, apps: Object.keys(APPS).filter((k) => APPS[k].lg), lg: /LG|webos/i.test(text) },
      config: {}, state: { on: true }, guess: true,
    };
  },

  async refresh(dev) {
    // Not paired yet: only check that the TV is reachable. Pairing waits until someone presses a button here.
    if (!dev.config.key) {
      const up = await net.tcpOpen(dev.ip, WSS_PORT(), 800) || await net.tcpOpen(dev.ip, WS_PORT(), 800);
      dev.state = Object.assign({}, dev.state, { on: !!up });
      return;
    }
    try {
      const st = await session(dev, async (call) => {
        const out = {};
        const vol = await call('ssap://audio/getVolume').catch(() => null);
        if (vol) { out.volume = vol.volumeStatus ? vol.volumeStatus.volume : vol.volume; out.muted = vol.volumeStatus ? vol.volumeStatus.muteStatus : vol.muted; }
        const inputs = await call('ssap://tv/getExternalInputList').catch(() => null);
        if (inputs && Array.isArray(inputs.devices)) out.inputs = inputs.devices.map((d) => ({ id: d.id, label: d.label || d.id, connected: !!d.connected }));
        const fg = await call('ssap://com.webos.applicationManager/getForegroundAppInfo').catch(() => null);
        out.nowPlaying = fg ? showing(fg.appId, out.inputs || (dev.state && dev.state.inputs)) : null;
        out.input = /hdmi/i.test((fg && fg.appId) || ''); // something plugged in is on the screen
        const md = await call('ssap://com.webos.media/getForegroundAppInfo').catch(() => null); // newer TVs only
        const ps = ((md && md.foregroundAppInfo) || []).map((x) => String(x.playState || '')).filter(Boolean)[0] || '';
        out.playing = /play|loading|buffer/i.test(ps); out.paused = /pause/i.test(ps);
        if (!dev.config.mac) {
          const ci = await call('ssap://com.webos.service.connectionmanager/getinfo').catch(() => null);
          const mac = ci && ((ci.wiredInfo && ci.wiredInfo.macAddress) || (ci.wifiInfo && ci.wifiInfo.macAddress));
          if (mac) dev.config.mac = mac;
        }
        return out;
      });
      dev.state = Object.assign({}, dev.state, st, { on: true });
    } catch (e) {
      dev.state = Object.assign({}, dev.state, { on: false, nowPlaying: null, playing: false, paused: false }); // a TV in standby stops answering
    }
  },

  async action(dev, action, value) {
    if (action === 'power') {
      if (value) {
        if (!dev.config.mac) throw plain('To switch the TV on from here it has to be on once while the hub can see it. Turn it on with the remote, wait a minute, then try again.');
        await net.sendWakeOnLan(dev.config.mac);
        return { skipRefresh: true };
      }
      await session(dev, (call) => call('ssap://system/turnOff'));
      return;
    }
    if (action === 'volume') {
      await session(dev, (call) => call('ssap://audio/setVolume', { volume: Math.max(0, Math.min(100, Math.round(Number(value)))) }));
      return;
    }
    if (action === 'app') {
      const a = APPS[value];
      if (!a || !a.lg) throw plain('That app isn\'t available on this TV');
      await session(dev, (call) => call('ssap://system.launcher/launch', { id: a.lg }));
      return;
    }
    if (action === 'input') {
      await session(dev, (call) => call('ssap://tv/switchInput', { inputId: String(value) }));
      return;
    }
    if (action === 'play' || action === 'pause') {
      await session(dev, (call) => call('ssap://media.controls/' + action));
      return;
    }
    if (action === 'key') {
      if (KEYS.indexOf(value) < 0) throw plain('Unknown button');
      if (value === 'Power') return module.exports.action(dev, 'power', dev.state.on === false);
      await session(dev, async (call) => {
        if (value === 'VolumeUp') return call('ssap://audio/volumeUp');
        if (value === 'VolumeDown') return call('ssap://audio/volumeDown');
        if (value === 'Mute') return call('ssap://audio/setMute', { mute: !dev.state.muted });
        if (value === 'Play' || value === 'Pause') return call('ssap://media.controls/' + value.toLowerCase());
        return button(call, BUTTON[value]);
      });
      return;
    }
    throw new Error('Unknown action ' + action);
  },
};
