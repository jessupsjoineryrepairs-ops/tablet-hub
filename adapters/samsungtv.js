'use strict';
// Samsung smart TVs (2016 and newer, Tizen): info on http://tv:8001/api/v2/,
// remote-control keys over a WebSocket. The first time, the TV asks "Allow?" on screen.

const WebSocket = require('ws');
const net = require('../core/net');
const { APPS } = require('../core/apps');

const APP_NAME = Buffer.from('Wall Tablet Hub').toString('base64');
const KEYS = ['KEY_POWER', 'KEY_VOLUP', 'KEY_VOLDOWN', 'KEY_MUTE', 'KEY_CHUP', 'KEY_CHDOWN', 'KEY_HOME', 'KEY_RETURN',
  'KEY_UP', 'KEY_DOWN', 'KEY_LEFT', 'KEY_RIGHT', 'KEY_ENTER', 'KEY_PLAY', 'KEY_PAUSE', 'KEY_SOURCE'];

// keys: remote key names, or ready-made messages ({ method, params }) for things like starting an app.
function sendKeys(dev, keys) {
  return new Promise((resolve, reject) => {
    const secure = dev.config.tokenAuth;
    let url = (secure ? 'wss://' : 'ws://') + dev.ip + ':' + (secure ? 8002 : 8001)
      + '/api/v2/channels/samsung.remote.control?name=' + APP_NAME;
    if (dev.config.token) url += '&token=' + dev.config.token;
    const ws = new WebSocket(url, { rejectUnauthorized: false, handshakeTimeout: 4000 });
    // Leave time for someone to press "Allow" on the TV the first time.
    const timer = setTimeout(() => { ws.terminate(); reject(new Error('The TV did not answer. If it shows an "Allow" message, choose Allow and try again.')); }, dev.config.token ? 6000 : 30000);
    ws.on('message', async (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch (e) { return; }
      if (m.event === 'ms.channel.unauthorized') { clearTimeout(timer); ws.close(); reject(new Error('The TV refused the connection. Choose Allow on the TV.')); return; }
      if (m.event !== 'ms.channel.connect') return;
      if (m.data && m.data.token) dev.config.token = m.data.token;
      for (const key of keys) {
        ws.send(JSON.stringify(typeof key === 'object' ? key : { method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: key, Option: 'false', TypeOfRemote: 'SendRemoteKey' } }));
        await new Promise((r) => setTimeout(r, 250));
      }
      clearTimeout(timer);
      ws.close();
      resolve();
    });
    ws.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

// Is the picture on? Many Samsung screens keep answering while they are off. Newer ones say so (PowerState "standby"). Others say nothing,
// or always "on", and a computer screen (Odyssey) can say "on" with a dark picture, for one when the Wi-Fi comes back. For those the media port
// (9197), which closes in standby on most of them, tells, once it has been seen open. If that isn't enough either, "It's actually off" in the
// screen's menu remembers how it answers right then (reportPower), and that is compared from then on. When it answers the same on and off, what
// was said counts until it answers differently (held).
const PORTS = [9197, 9110, 9119, 7678, 8002, 8080];
async function signals(ip, d) {
  const open = await Promise.all(PORTS.map((p) => net.tcpOpen(ip, p, 700)));
  return { ps: String(d.PowerState || ''), ports: PORTS.filter((p, i) => open[i]) };
}
const apart = (a, b) => (a.ps === b.ps ? 0 : 3) + PORTS.filter((p) => a.ports.includes(p) !== b.ports.includes(p)).length;
const trusted = (config, screen) => !!config.standby && !screen; // it has said "standby" before, so its "on" means something
function isOn(config, sig, screen) {
  if (sig.ps && sig.ps !== 'on') { config.standby = true; delete config.held; return false; }
  if (config.held) { if (!apart(sig, config.held)) return !!config.held.on; delete config.held; }
  if (config.offSig) return config.onSig ? apart(sig, config.onSig) <= apart(sig, config.offSig) : apart(sig, config.offSig) > 0;
  if (sig.ps && trusted(config, screen)) return true;
  if (sig.ports.includes(9197)) { config.media = true; return true; }
  return !config.media;
}
const isScreen = (dev) => /odyssey|monitor|smart ?screen/i.test([dev.name, dev.defaultName, (dev.info || {}).model].join(' '));
async function readPower(dev, ctx, now) {
  const r = await net.getJson('http://' + dev.ip + ':8001/api/v2/', { timeout: 2000 }), d = r.device || {}, c = dev.config, known = () => [c.media, c.standby, !!c.held].join(), had = known(), screen = isScreen(dev);
  const simple = d.PowerState && (d.PowerState !== 'on' || (trusted(c, screen) && !c.offSig && !c.held)); // it says so itself: no need to try the ports
  const on = isOn(c, simple ? { ps: d.PowerState, ports: [] } : await signals(dev.ip, d), screen), was = dev.state && dev.state.on;
  if (known() !== had && ctx && ctx.save) ctx.save();
  // A port that didn't answer in time says nothing yet: it has to say so twice in a row.
  if (!now && !simple && typeof was === 'boolean' && on !== was && dev._turned !== on) { dev._turned = on; return was; }
  dev._turned = null;
  return on;
}

// Which streaming app is on the screen: asked one by one, as the TV has no list. Ids it doesn't have aren't asked again. Null for anything else.
async function appOn(dev) {
  const none = dev._noApp || (dev._noApp = new Set()), was = dev.state && dev.state.nowPlaying;
  const keys = Object.keys(APPS).filter((k) => APPS[k].samsung).sort((a, b) => (APPS[b].name === was) - (APPS[a].name === was)); // still the same one, most likely
  for (const k of keys) for (const id of APPS[k].samsung) {
    if (none.has(id)) continue;
    try {
      const r = await net.request('GET', 'http://' + dev.ip + ':8001/api/v2/applications/' + id, { timeout: 1500 });
      if (r.status === 404) { none.add(id); continue; }
      const j = JSON.parse(r.body); if (j && j.visible === true) return APPS[k].name;
    } catch (e) { return null; } // not answering: older TVs don't say
  }
  return null;
}

// An app was asked for and the TV may be off: switch it on and wait for it to answer. Needs "Power On with Mobile" on the TV.
const STEP = Number(process.env.HUB_TV_STEP_MS || 2000);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function wake(dev, ctx) {
  const on = () => readPower(dev, ctx, true).catch(() => false);
  if (!(dev._offUntil > Date.now()) && await on()) return;
  dev._offUntil = 0;
  for (let i = 0; i < 15; i++) {
    if (i % 3 === 0) await net.sendWakeOnLan(dev.config.mac);
    await pause(STEP);
    if (await on()) { await pause(STEP * 2); return; } // it answers a little before it can start anything
  }
  throw new Error('The TV didn\'t switch on. On the TV, turn on Settings → General → Network → Expert Settings → Power On with Mobile.');
}
// Some models take no notice of the remote's way of starting an app but do of being asked directly. Only when it plainly isn't on the screen.
async function make(dev, ids) {
  const ask = (m, id) => net.request(m, 'http://' + dev.ip + ':8001/api/v2/applications/' + id, { timeout: 2000 });
  await pause(STEP * 1.5);
  const has = [];
  for (const id of ids) {
    try { const r = await ask('GET', id); if (r.status === 404) continue; const j = JSON.parse(r.body); if (j.visible === true) return; if (j.visible === false) has.push(id); } catch (e) { return; }
  }
  for (const id of has) await ask('POST', id).catch(() => {});
}

module.exports = {
  name: 'samsungtv',
  label: 'Samsung TV',
  probePorts: [8001],
  help: 'The first time you use it, the TV asks whether to allow "Wall Tablet Hub". To switch the TV on from here, turn on Settings → General → Network → Expert Settings → Power On with Mobile.',

  async probe(ip, port) {
    const r = await net.getJson('http://' + ip + ':' + (port || 8001) + '/api/v2/', { timeout: 2000 });
    if (!r || !r.device || !/TV/i.test(r.device.type || r.type || '')) return null;
    const d = r.device;
    return {
      id: 'samsungtv-' + String(d.wifiMac || d.id || ip).toLowerCase().replace(/[^0-9a-z]/g, ''),
      adapter: 'samsungtv', kind: 'tv', ip, name: d.name || r.name || 'Samsung TV',
      caps: ['onoff', 'remote', 'apps'], info: { model: d.modelName, mac: d.wifiMac, keys: KEYS, apps: Object.keys(APPS).filter((k) => APPS[k].samsung) },
      config: { tokenAuth: d.TokenAuthSupport === 'true', mac: d.wifiMac },
      state: { on: d.PowerState ? d.PowerState === 'on' : true }, guess: true, // refresh() knows better
    };
  },

  async refresh(dev, ctx) {
    try {
      const on = await readPower(dev, ctx);
      const really = on && !(dev._offUntil > Date.now()); // just switched off here: it takes a while to say so
      dev.state = Object.assign({}, dev.state, { on: really, nowPlaying: really ? await appOn(dev) : null });
    } catch (e) {
      dev.state = Object.assign({}, dev.state, { on: false, nowPlaying: null }); // a TV in standby stops answering
    }
  },

  async action(dev, action, value, ctx) {
    if (action === 'reportPower') { // value: is it really on right now?
      let sig;
      try { const r = await net.getJson('http://' + dev.ip + ':8001/api/v2/', { timeout: 2000 }); sig = await signals(dev.ip, r.device || {}); } catch (e) { throw new Error('The screen isn\'t answering right now. Try again in a minute.'); }
      const other = value ? dev.config.offSig : dev.config.onSig;
      delete dev.config.held;
      if (other && !apart(sig, other)) { delete dev.config.offSig; delete dev.config.onSig; dev.config.held = Object.assign({ on: !!value }, sig); }
      else dev.config[value ? 'onSig' : 'offSig'] = sig;
      dev._offUntil = 0;
      dev.state = Object.assign({}, dev.state, { on: !!value }, value ? {} : { nowPlaying: null });
      return;
    }
    if (action === 'power') {
      dev._offUntil = 0; delete dev.config.held;
      if (!value && dev.state && dev.state.on === false) return { skipRefresh: true }; // the power key is a toggle: it would switch it on
      if (value) {
        await net.sendWakeOnLan(dev.config.mac);
        if (dev.state.on === false) return { skipRefresh: true };
        return;
      }
      await sendKeys(dev, ['KEY_POWER']);
      dev._offUntil = Date.now() + 30000;
      await new Promise((r) => setTimeout(r, 1500));
      return;
    }
    if (action === 'app') {
      // Samsung's newer and older ids for the same app: ask for both, the TV ignores the one it doesn't have.
      const a = APPS[value];
      if (!a || !a.samsung) throw new Error('That app isn\'t available on this TV');
      await wake(dev, ctx);
      await sendKeys(dev, a.samsung.map((id) => ({ method: 'ms.channel.emit', params: { event: 'ed.apps.launch', to: 'host', data: { action_type: 'DEEP_LINK', appId: id } } })));
      dev._making = make(dev, a.samsung).catch(() => {}); // nobody has to wait for this
      dev.state = Object.assign({}, dev.state, { on: true });
      return { skipRefresh: true };
    }
    if (action === 'key') {
      if (!KEYS.includes(value)) throw new Error('Unknown button');
      await sendKeys(dev, [value]);
      return { skipRefresh: value !== 'KEY_POWER' };
    }
    throw new Error('Unknown action ' + action);
  },
};
module.exports._test = { isOn, apart, appOn };
