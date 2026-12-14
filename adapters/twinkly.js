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

module.exports = {
  name: 'twinkly',
  label: 'Twinkly',

  async discover(ctx) {
    const replies = await net.udpCollect({
      targets: net.broadcastTargets(ctx.localIp), port: 5555,
      payload: Buffer.concat([Buffer.from([0x01]), Buffer.from('discover')]),
      wait: 2000,
      filter: (m) => m.length > 6 && m.toString('latin1', 4, 6) === 'OK',
    });
    const found = [];
    for (const r of replies) {
      // First 4 bytes are the device's IP, reversed.
      const ip = [r.msg[3], r.msg[2], r.msg[1], r.msg[0]].join('.');
      try { const d = await fromGestalt(ip === '0.0.0.0' ? r.address : ip); if (d) found.push(d); } catch (e) {}
    }
    return found;
  },

  // Subnet sweep fallback: anything answering /xled/v1/gestalt is a Twinkly.
  probePorts: [80],
  async probe(ip, port) { return fromGestalt(ip, port); },

  read, readRaw,
  // The tree is polled gently: every extra login or request can interrupt a light show.
  minRefreshMs: 30000,

  async refresh(dev) {
    // Only the Christmas tree strings are controlled. Anything else (the outside lights) is just looked at
    // without logging in, because logging in to a Twinkly cuts off whatever else is driving it (its app or a show).
    if (dev.config.tree === undefined) {
      const tree = /tree/i.test(dev.defaultName || dev.name || '');
      dev.config.tree = tree;
      if (!tree) dev.hidden = true;
    }
    if (!dev.config.tree) { dev.state = {}; return; }
    const mode = await api(dev, 'GET', '/led/mode');
    const bri = await api(dev, 'GET', '/led/out/brightness').catch(() => null);
    const st = { on: mode.mode !== 'off', mode: mode.mode };
    if (bri) st.brightness = bri.mode === 'disabled' ? 100 : bri.value;
    if (mode.mode !== 'off') dev.config.lastMode = mode.mode;
    st.color = null;
    if (mode.mode === 'color') {
      const c = await api(dev, 'GET', '/led/color').catch(() => null);
      if (c && 'red' in c) st.color = rgbToHex(c.red, c.green, c.blue);
    }
    // Effects list: saved movies (with names) plus the built-in effects.
    if (!dev.state.effects || !dev.config.effectsLoadedAt || Date.now() - dev.config.effectsLoadedAt > 600000) {
      const effects = [];
      const movies = await api(dev, 'GET', '/movies').catch(() => null);
      if (movies && Array.isArray(movies.movies)) {
        for (const m of movies.movies) effects.push({ id: 'movie:' + m.id, name: m.name || 'Saved effect ' + m.id });
      }
      const fx = await api(dev, 'GET', '/led/effects').catch(() => null);
      const n = fx && fx.effects_number ? fx.effects_number : 0;
      for (let i = 0; i < n; i++) effects.push({ id: 'effect:' + i, name: 'Built-in effect ' + (i + 1) });
      st.effects = effects;
      dev.config.effectsLoadedAt = Date.now();
    }
    if (mode.mode === 'movie') {
      const cur = await api(dev, 'GET', '/movies/current').catch(() => null);
      if (cur && cur.id !== undefined) st.effect = 'movie:' + cur.id;
    } else if (mode.mode === 'effect') {
      const cur = await api(dev, 'GET', '/led/effects/current').catch(() => null);
      if (cur && cur.effect_id !== undefined) st.effect = 'effect:' + cur.effect_id;
    } else if (mode.mode !== 'off') {
      st.effect = null;
    }
    dev.state = Object.assign({}, dev.state, st);
  },

  async action(dev, action, value) {
    if (action === 'power' || action === 'toggle') {
      const on = action === 'toggle' ? !dev.state.on : !!value;
      if (!on) { await api(dev, 'POST', '/led/mode', { mode: 'off' }); return; }
      const preferred = dev.config.lastMode && dev.config.lastMode !== 'off' ? dev.config.lastMode : 'movie';
      for (const mode of [preferred, 'movie', 'playlist', 'effect']) {
        const r = await api(dev, 'POST', '/led/mode', { mode }).catch(() => null);
        if (ok(r)) return;
      }
      throw new Error('Twinkly would not switch on');
    }
    if (action === 'brightness') {
      await api(dev, 'POST', '/led/out/brightness', { mode: 'enabled', type: 'A', value: clamp(value, 1, 100) | 0 });
      return;
    }
    if (action === 'color') {
      const { r, g, b } = hexToRgb(value);
      const res = await api(dev, 'POST', '/led/color', { red: r, green: g, blue: b });
      if (!ok(res)) throw new Error('This Twinkly needs newer firmware for solid colours');
      await api(dev, 'POST', '/led/mode', { mode: 'color' });
      return;
    }
    if (action === 'effect') {
      const [type, id] = String(value).split(':');
      if (type === 'movie') {
        await api(dev, 'POST', '/movies/current', { id: Number(id) });
        await api(dev, 'POST', '/led/mode', { mode: 'movie' });
      } else {
        await api(dev, 'POST', '/led/effects/current', { effect_id: Number(id) });
        await api(dev, 'POST', '/led/mode', { mode: 'effect' });
      }
      return;
    }
    throw new Error('Unknown action ' + action);
  },
};
