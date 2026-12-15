'use strict';
// Twinkly lights: local REST API on port 80 (/xled/v1), UDP discovery on port 5555.

const crypto = require('crypto');
const net = require('../core/net');
const { hexToRgb, rgbToHex, clamp } = require('../core/color');

const tokens = new Map(); // device id -> { token, expires }

function base(dev) { return 'http://' + dev.ip + (dev.port && dev.port !== 80 ? ':' + dev.port : '') + '/xled/v1'; }

async function login(dev) {
  const challenge = crypto.randomBytes(32).toString('base64');
  const r = await net.getJson(base(dev) + '/login', { method: 'POST', body: { challenge } });
  if (!r.authentication_token) throw new Error('Twinkly login failed');
  await net.getJson(base(dev) + '/verify', {
    method: 'POST', body: { 'challenge-response': r['challenge-response'] },
    headers: { 'X-Auth-Token': r.authentication_token },
  });
  const ttl = (r.authentication_token_expires_in || 14400) * 1000;
  const t = { token: r.authentication_token, expires: Date.now() + ttl - 60000 };
  tokens.set(dev.id, t);
  return t.token;
}

async function api(dev, method, path, body) {
  let t = tokens.get(dev.id);
  let token = t && t.expires > Date.now() ? t.token : await login(dev);
  try {
    return await net.getJson(base(dev) + path, { method, body, headers: { 'X-Auth-Token': token } });
  } catch (e) {
    if (e.status !== 401) throw e;
    token = await login(dev); // token expired early (e.g. the Twinkly app logged in)
    return net.getJson(base(dev) + path, { method, body, headers: { 'X-Auth-Token': token } });
  }
}

// Reads for the tree sync: JSON, or the raw bytes of the current movie.
async function read(dev, path) { return api(dev, 'GET', path); }
async function readRaw(dev, path) {
  const get = (token) => net.request('GET', base(dev) + path, { raw: true, timeout: 20000, headers: { 'X-Auth-Token': token } });
  const t = tokens.get(dev.id);
  let r = await get(t && t.expires > Date.now() ? t.token : await login(dev));
  if (r.status === 401) r = await get(await login(dev));
  if (r.status !== 200) throw new Error('HTTP ' + r.status);
  return r.body;
}

function ok(r) { return r && (r.code === undefined || r.code === 1000); }

async function fromGestalt(ip, port) {
  const g = await net.getJson('http://' + ip + (port && port !== 80 ? ':' + port : '') + '/xled/v1/gestalt', { timeout: 1500 });
  if (!g || !g.mac || !('number_of_led' in g || 'product_name' in g)) return null;
  return {
    id: 'twinkly-' + g.mac.toLowerCase().replace(/:/g, ''),
    adapter: 'twinkly', kind: 'light', ip, port,
    name: g.device_name || 'Twinkly',
    caps: ['onoff', 'brightness', 'color', 'effects'],
    info: { model: g.product_code || g.product_name, leds: g.number_of_led, firmware: g.fw_family, mac: g.mac },
  };
}

const store = require('../core/store');

const TREE_ID = 'twinkly-tree';
// Strings that are not part of the Christmas tree. Never added to the hub (talking to them is what glitched shows);
// kept here only so Settings can offer "Add to the tree" for a string that doesn't have "tree" in its name.
const others = new Map();

function isTree(g) {
  const extra = store.load().settings.treeStrings || [];
  return /tree/i.test(g.name || '') || extra.includes(g.id);
}

// Every string of the tree is addressed through a small stand-in device that carries its own id and address.
function strings(dev) { return ((dev.info && dev.info.strings) || []).map((x) => ({ id: x.id, ip: x.ip, port: x.port, config: {}, state: {} })); }

async function fanOut(dev, fn) {
  const list = strings(dev);
  if (!list.length) throw new Error('No tree strings found yet');
  const res = await Promise.allSettled(list.map(fn));
  const ok = res.filter((r) => r.status === 'fulfilled');
  if (!ok.length) throw res[0].reason;
  return ok[0].value;
}

module.exports = {
  name: 'twinkly',
  label: 'Twinkly',
  others: () => Array.from(others.values()),

  async discover(ctx) {
    const replies = await net.udpCollect({
      targets: net.broadcastTargets(ctx.localIp), port: 5555,
      payload: Buffer.concat([Buffer.from([0x01]), Buffer.from('discover')]),
      wait: 2000,
      filter: (m) => m.length > 6 && m.toString('latin1', 4, 6) === 'OK',
    });
    const all = new Map();
    for (const r of replies) {
      // First 4 bytes are the device's IP, reversed.
      const ip = [r.msg[3], r.msg[2], r.msg[1], r.msg[0]].join('.');
      try { const d = await fromGestalt(ip === '0.0.0.0' ? r.address : ip); if (d) all.set(d.id, d); } catch (e) {}
    }
    const tree = [];
    others.clear();
    for (const d of all.values()) {
      if (isTree(d)) tree.push({ id: d.id, ip: d.ip, port: d.port, name: d.name, leds: d.info.leds });
      else others.set(d.id, { id: d.id, name: d.name, ip: d.ip });
    }
    if (!tree.length) return [];
    tree.sort((a, b) => a.id.localeCompare(b.id));
    return [{
      id: TREE_ID, adapter: 'twinkly', kind: 'light', ip: tree[0].ip, port: tree[0].port, name: 'Christmas tree',
      caps: ['onoff', 'brightness', 'color', 'effects'],
      info: { strings: tree, leds: tree.reduce((a, x) => a + (x.leds || 0), 0), model: 'Twinkly tree' },
    }];
  },

  // No subnet sweep: other Twinkly lights on the network must not be touched at all.
  async probe() { return null; },
  read, readRaw,
  minRefreshMs: 30000,

  async refresh(dev) {
    // State comes from the first string; the others are kept the same by the actions.
    const lead = strings(dev).find(Boolean);
    if (!lead) throw new Error('No tree strings found yet');
    const mode = await api(lead, 'GET', '/led/mode');
    const bri = await api(lead, 'GET', '/led/out/brightness').catch(() => null);
    const st = { on: mode.mode !== 'off', mode: mode.mode };
    if (bri) st.brightness = bri.mode === 'disabled' ? 100 : bri.value;
    if (mode.mode !== 'off') dev.config.lastMode = mode.mode;
    st.color = null;
    if (mode.mode === 'color') {
      const c = await api(lead, 'GET', '/led/color').catch(() => null);
      if (c && 'red' in c) st.color = rgbToHex(c.red, c.green, c.blue);
    }
    // Effects list: saved movies (with names) plus the built-in effects.
    if (!dev.state.effects || !dev.config.effectsLoadedAt || Date.now() - dev.config.effectsLoadedAt > 600000) {
      const effects = [];
      const movies = await api(lead, 'GET', '/movies').catch(() => null);
      if (movies && Array.isArray(movies.movies)) {
        for (const m of movies.movies) effects.push({ id: 'movie:' + m.id, name: m.name || 'Saved effect ' + m.id });
      }
      const fx = await api(lead, 'GET', '/led/effects').catch(() => null);
      const n = fx && fx.effects_number ? fx.effects_number : 0;
      for (let i = 0; i < n; i++) effects.push({ id: 'effect:' + i, name: 'Built-in effect ' + (i + 1) });
      st.effects = effects;
      dev.config.effectsLoadedAt = Date.now();
    }
    if (mode.mode === 'movie') {
      const cur = await api(lead, 'GET', '/movies/current').catch(() => null);
      if (cur && cur.id !== undefined) st.effect = 'movie:' + cur.id;
    } else if (mode.mode === 'effect') {
      const cur = await api(lead, 'GET', '/led/effects/current').catch(() => null);
      if (cur && cur.effect_id !== undefined) st.effect = 'effect:' + cur.effect_id;
    } else if (mode.mode !== 'off') {
      st.effect = null;
    }
    dev.state = Object.assign({}, dev.state, st);
  },

  async action(dev, action, value) {
    if (action === 'power' || action === 'toggle') {
      const on = action === 'toggle' ? !dev.state.on : !!value;
      return fanOut(dev, async (d) => {
        if (!on) { await api(d, 'POST', '/led/mode', { mode: 'off' }); return; }
        const preferred = dev.config.lastMode && dev.config.lastMode !== 'off' ? dev.config.lastMode : 'movie';
        for (const mode of [preferred, 'movie', 'playlist', 'effect']) {
          const r = await api(d, 'POST', '/led/mode', { mode }).catch(() => null);
          if (ok(r)) return;
        }
        throw new Error('The tree would not switch on');
      });
    }
    if (action === 'brightness') {
      return fanOut(dev, (d) => api(d, 'POST', '/led/out/brightness', { mode: 'enabled', type: 'A', value: clamp(value, 1, 100) | 0 }));
    }
    if (action === 'color') {
      const { r, g, b } = hexToRgb(value);
      return fanOut(dev, async (d) => {
        const res = await api(d, 'POST', '/led/color', { red: r, green: g, blue: b });
        if (!ok(res)) throw new Error('This Twinkly needs newer firmware for solid colours');
        await api(d, 'POST', '/led/mode', { mode: 'color' });
      });
    }
    if (action === 'effect') {
      const [type, id] = String(value).split(':');
      return fanOut(dev, async (d) => {
        if (type === 'movie') {
          await api(d, 'POST', '/movies/current', { id: Number(id) });
          await api(d, 'POST', '/led/mode', { mode: 'movie' });
        } else {
          await api(d, 'POST', '/led/effects/current', { effect_id: Number(id) });
          await api(d, 'POST', '/led/mode', { mode: 'effect' });
        }
      });
    }
    throw new Error('Unknown action ' + action);
  },
};
