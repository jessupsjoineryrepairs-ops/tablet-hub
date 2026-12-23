'use strict';
// Smart Life / Tuya Wi-Fi lights (light bars, strips, bulbs), through Tuya's official cloud API.
// Needs a free "cloud project" at iot.tuya.com: its Access ID and Access Secret, and the Smart Life
// app linked to it (Devices → Link App Account). Every light in that app then shows up here.
// Only devices with "bar" in their name are added (light bars). New lights are put in the Bedroom; move them in the light's settings.

const crypto = require('crypto');
const net = require('../core/net');
const store = require('../core/store');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

const ACCOUNT_ID = 'tuya-account';
const DEFAULT_ROOM = 'Master bedroom';
// Tuya data centres. We try each until one accepts the project, so nobody has to know which they picked.
const HOSTS = (process.env.HUB_TUYA_HOSTS ? process.env.HUB_TUYA_HOSTS.split(',') : [
  'https://openapi.tuyaus.com', 'https://openapi.tuyaeu.com', 'https://openapi-sg.iotbing.com',
  'https://openapi.tuyain.com', 'https://openapi.tuyacn.com', 'https://openapi-ueaz.tuyaus.com', 'https://openapi-weaz.tuyaeu.com',
]);

const sha256hex = (s) => crypto.createHash('sha256').update(s || '').digest('hex');
function safeJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }

function tuyaData() {
  const db = store.load();
  db.tuya = db.tuya || { id: null, secret: null, host: null };
  return db.tuya;
}

// Tuya's request signature (HMAC-SHA256 over id + token + time + nonce + the request).
function sign(id, secret, token, t, nonce, method, path, body) {
  const str = [method, sha256hex(body), '', path].join('\n');
  return crypto.createHmac('sha256', secret).update(id + (token || '') + t + nonce + str).digest('hex').toUpperCase();
}

const tokens = new Map(); // host+id -> { token, expires }

async function rawCall(host, creds, method, path, bodyObj, token) {
  const t = String(Date.now());
  const nonce = crypto.randomBytes(8).toString('hex');
  const body = bodyObj ? JSON.stringify(bodyObj) : '';
  const headers = {
    client_id: creds.id, t, nonce, sign_method: 'HMAC-SHA256', 'Content-Type': 'application/json',
    sign: sign(creds.id, creds.secret, token, t, nonce, method, path, body),
  };
  if (token) headers.access_token = token;
  const r = await net.request(method, host + path, { body: body || undefined, headers, timeout: 15000 });
  return safeJson(r.body) || { success: false, msg: 'HTTP ' + r.status };
}

async function getToken(host, creds, force) {
  const key = host + creds.id;
  const c = tokens.get(key);
  if (c && !force && c.expires > Date.now()) return c.token;
  const j = await rawCall(host, creds, 'GET', '/v1.0/token?grant_type=1', null, null);
  if (!j.success) { const e = new Error(j.msg || 'Tuya refused the project'); e.code = j.code; throw e; }
  tokens.set(key, { token: j.result.access_token, expires: Date.now() + Math.max(60, (j.result.expire_time || 7200) - 120) * 1000 });
  return j.result.access_token;
}

async function call(method, path, bodyObj, credsOverride) {
  const d = credsOverride || tuyaData();
  if (!d.id || !d.secret) { const e = new Error('Connect Tuya in Settings'); e.loggedOut = true; throw e; }
  const host = d.host;
  if (!host) throw new Error('Tuya is not set up yet');
  let token = await getToken(host, d);
  let j = await rawCall(host, d, method, path, bodyObj, token);
  if (!j.success && (j.code === 1010 || j.code === 1011)) { // token expired
    token = await getToken(host, d, true);
    j = await rawCall(host, d, method, path, bodyObj, token);
  }
  if (!j.success) {
    const e = new Error('Tuya said: ' + (j.msg || j.code));
    if (j.code === 1004 || j.code === 1001 || j.code === 1106) e.loggedOut = true;
    throw e;
  }
  return j.result;
}

// ---------- Lights ----------
const statusMap = (list) => { const m = {}; for (const s of list || []) m[s.code] = s.value; return m; };
const has = (m, k) => Object.prototype.hasOwnProperty.call(m, k);
function powerCode(m) { return ['switch_led', 'switch_1', 'switch'].find((k) => has(m, k)) || null; }
// Ranges differ per light: its own specification says which (read once per light). Without one: v2 lights and strips ("dd") use up to
// 1000, older ones up to 255. A colour sent on the wrong scale comes out nearly white.
const specs = new Map(); // light id -> { category, values: { code: range }, at }
const specOf = (sp, code) => (sp && sp.values && sp.values[code]) || null;
const big = (sp) => !!(sp && sp.category === 'dd');
function brightSpec(m, sp) {
  const code = ['bright_value_v2', 'bright_value'].find((k) => has(m, k) || specOf(sp, k));
  if (!code) return null;
  const v = specOf(sp, code);
  if (v && v.max > 0) return { code, min: v.min || 0, max: v.max };
  return code === 'bright_value_v2' || big(sp) || m[code] > 255 ? { code, min: 10, max: 1000 } : { code, min: 25, max: 255 };
}
function colourSpec(m, sp) {
  const code = ['colour_data_v2', 'colour_data'].find((k) => has(m, k) || specOf(sp, k));
  if (!code) return null;
  const v = specOf(sp, code);
  if (v && v.s && v.s.max > 0 && v.v && v.v.max > 0) return { code, sMax: v.s.max, vMax: v.v.max };
  const now = (typeof m[code] === 'string' ? safeJson(m[code]) : m[code]) || {};
  const max = code === 'colour_data_v2' || big(sp) || now.s > 255 || now.v > 255 ? 1000 : 255;
  return { code, sMax: max, vMax: max };
}
async function loadSpec(l) {
  const had = specs.get(l.id);
  if (had && (had.ok || Date.now() - had.at < 3600000)) return;
  const sp = { category: l.category, values: {}, at: Date.now(), ok: false };
  for (const p of ['/v1.0/iot-03/devices/' + l.id + '/specification', '/v1.0/devices/' + l.id + '/specifications']) {
    try {
      const r = await call('GET', p);
      for (const x of ((r && r.status) || []).concat((r && r.functions) || [])) { const v = safeJson(x.values); if (v) sp.values[x.code] = v; }
      if (Object.keys(sp.values).length) { sp.ok = true; break; }
    } catch (e) { /* not in this project: the usual ranges are used */ }
  }
  specs.set(l.id, sp);
}

function isLight(dev) {
  const m = statusMap(dev.status);
  return !!powerCode(m) && (!!brightSpec(m) || !!colourSpec(m) || has(m, 'work_mode')) || /^(dj|dd|xdd|fwd|dc|fsd|tgq|tgkg)$/.test(dev.category || '');
}

// Light bars only: "bar" in the name set in the app, or in the product name.
function isBar(dev) { return /\bbars?\b|lightbar/i.test((dev.name || '') + ' ' + (dev.product_name || '')); }

// Some lights report back to Tuya late, or never, so its cloud keeps saying "off" after we switched them on. What we sent counts
// until the light reports something different from what it said before (and always for the first seconds).
const GRACE_MS = 15000;
const last = new Map(); // light id -> what Tuya last said about it
const sent = new Map(); // light id -> { code: { want, was, at } }
function remember(id, status, commands) {
  const m = statusMap(status), all = sent.get(id) || {};
  for (const c of commands) all[c.code] = { want: c.value, was: JSON.stringify(m[c.code]), at: Date.now() };
  sent.set(id, all);
}
function withSent(id, status) {
  const all = sent.get(id);
  if (!all || !Array.isArray(status)) return status;
  return status.map((x) => {
    const h = all[x.code];
    if (!h) return x;
    if (Date.now() - h.at > GRACE_MS && JSON.stringify(x.value) !== h.was) { delete all[x.code]; return x; }
    return { code: x.code, value: h.want };
  });
}

function stateFrom(dev) {
  const sp = specs.get(dev.id) || dev;
  const m = statusMap(dev.status);
  const st = { on: !!m[powerCode(m)] };
  const b = brightSpec(m, sp);
  if (b && m[b.code] != null) st.brightness = clamp(Math.round(((m[b.code] - b.min) / (b.max - b.min)) * 99) + 1, 1, 100);
  const c = colourSpec(m, sp);
  if (c && (m.work_mode === 'colour' || !b) && m[c.code]) { // light bars with no white: their brightness is always the colour's
    const v = typeof m[c.code] === 'string' ? safeJson(m[c.code]) : m[c.code];
    if (v && v.h != null) { const rgb = hsvToRgb(v.h, v.s / c.sMax, 1); st.color = rgbToHex(rgb.r, rgb.g, rgb.b); }
    if (v && v.v != null) st.brightness = clamp(Math.round((v.v / c.vMax) * 100), 1, 100); // a colour has its own brightness
  } else st.color = null;
  return st;
}

function toDevice(bridge, dev) {
  const sp = specs.get(dev.id) || dev;
  const m = statusMap(dev.status);
  const caps = ['onoff'];
  if (brightSpec(m, sp) || colourSpec(m, sp)) caps.push('brightness');
  if (colourSpec(m, sp)) caps.push('color');
  return {
    id: 'tuya-' + dev.id, adapter: 'tuya', kind: 'light', parentId: bridge.id, room: DEFAULT_ROOM,
    name: dev.name || 'Smart Life light', caps, config: { deviceId: dev.id },
    info: { model: dev.product_name || dev.category, manufacturer: 'Smart Life', codes: [dev.category].concat((dev.status || []).map((x) => x.code + '=' + JSON.stringify(x.value).slice(0, 60))).join(', ') + ' | ' + JSON.stringify(specOf(sp, 'colour_data_v2') || specOf(sp, 'colour_data') || 'no colour range').slice(0, 200) },
    state: stateFrom(dev), online: dev.online !== false,
  };
}

// The commands to send for one action (kept separate so it can be tested).
function commandsFor(status, action, value, sp) {
  const m = statusMap(status);
  if (action === 'power') {
    const p = powerCode(m) || 'switch_led';
    return [{ code: p, value: !!value }];
  }
  if (action === 'brightness') {
    const b = brightSpec(m, sp);
    if (!b && !colourSpec(m, sp)) throw new Error('This light has no dimmer');
    const pct = clamp(Math.round(Number(value)), 1, 100);
    const out = [];
    if ((m.work_mode === 'colour' || !b) && colourSpec(m, sp)) { // in colour mode brightness is the colour's "value"
      const c = colourSpec(m, sp);
      const cur = (typeof m[c.code] === 'string' ? safeJson(m[c.code]) : m[c.code]) || { h: 0, s: c.sMax };
      return (m.work_mode && m.work_mode !== 'colour' ? [{ code: 'work_mode', value: 'colour' }] : []).concat([{ code: c.code, value: JSON.stringify({ h: cur.h, s: cur.s, v: Math.max(Math.round(c.vMax * 0.01), Math.round((pct / 100) * c.vMax)) }) }]);
    }
    out.push({ code: b.code, value: Math.round(b.min + ((pct - 1) / 99) * (b.max - b.min)) });
    return out;
  }
  if (action === 'color') {
    const c = colourSpec(m, sp);
    if (!c) throw new Error('This light has no colours');
    const rgb = hexToRgb(value);
    const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    const b = brightSpec(m, sp);
    let v = 1;
    if (b && m[b.code] != null && m.work_mode !== 'colour') v = clamp((m[b.code] - b.min) / (b.max - b.min), 0.05, 1);
    else if (m.work_mode === 'colour' && m[c.code]) { const cur = typeof m[c.code] === 'string' ? safeJson(m[c.code]) : m[c.code]; if (cur && cur.v) v = clamp(cur.v / c.vMax, 0.05, 1); }
    return [
      { code: 'work_mode', value: 'colour' },
      { code: c.code, value: JSON.stringify({ h: Math.round(hsv.h) % 360, s: Math.round(hsv.s * c.sMax), v: Math.round(v * c.vMax) }) },
    ];
  }
  throw new Error('Unknown action ' + action);
}

async function fetchLights() {
  // Every device of every app account linked to the project.
  const out = [];
  let last = '';
  for (let page = 0; page < 10; page++) {
    const r = await call('GET', '/v1.0/iot-01/associated-users/devices?size=100' + (last ? '&last_row_key=' + encodeURIComponent(last) : ''));
    out.push(...((r && r.devices) || []));
    if (!r || !r.has_more || !r.last_row_key) break;
    last = r.last_row_key;
  }
  return out;
}

module.exports = {
  name: 'tuya',
  label: 'Smart Life',
  account: true,
  minRefreshMs: 300000, // Tuya's free plan is about 26,000 calls a month: a look every 5 minutes is a third of it, the rest is for switching
  help: 'Create a free project at iot.tuya.com (Cloud → Development → Create, "Smart Home"), copy its Access ID and Access Secret, then under Devices → Link App Account scan the QR code with the Smart Life app.',
  loginFields: [
    { key: 'id', label: 'Tuya Access ID / Client ID', type: 'text' },
    { key: 'secret', label: 'Tuya Access Secret / Client Secret', type: 'password' },
  ],

  isConnected() { const d = tuyaData(); return !!(d.id && d.secret && d.host); },

  async login(fields) {
    const id = String((fields && fields.id) || '').trim();
    const secret = String((fields && fields.secret) || '').trim();
    if (!id || !secret) throw new Error('Paste the Access ID and Access Secret from your Tuya project');
    let host = null, lastErr = null;
    for (const h of HOSTS) {
      try { await getToken(h, { id, secret }, true); host = h; break; } catch (e) { lastErr = e; }
    }
    if (!host) throw new Error('Tuya didn\'t accept that Access ID and Secret' + (lastErr ? ' (' + lastErr.message + ')' : '') + '. Check them in your project\'s Overview.');
    const d = tuyaData();
    d.id = id; d.secret = secret; d.host = host;
    store.save();
    return { step: 'done', device: { id: ACCOUNT_ID, adapter: 'tuya', kind: 'bridge', name: 'Smart Life', caps: [], info: { model: 'Smart Life account' }, needs: null } };
  },

  disconnect() { const d = tuyaData(); d.id = d.secret = d.host = null; tokens.clear(); sent.clear(); specs.clear(); last.clear(); store.save(); },

  async refresh(dev) {
    if (dev.parentId) return;
    if (!this.isConnected()) { dev.needs = 'account'; return; }
    let list;
    try { list = await fetchLights(); } catch (e) { if (e.loggedOut) dev.needs = 'account'; throw e; }
    dev.needs = null;
    // Only light bars: the hub already has the other lights, so nothing is doubled up.
    const all = list.filter(isLight);
    const lights = all.filter(isBar);
    dev.state = { count: lights.length };
    if (all.length && !lights.length) throw new Error('Found Smart Life lights (' + all.map((l) => l.name).join(', ') + ') but none with "bar" in the name. Rename the light bars in the Smart Life app to include "bar".');
    if (!lights.length) throw new Error('No Smart Life lights yet. In your Tuya project open Devices → Link App Account and scan the QR code with the Smart Life app.');
    await Promise.all(lights.map(loadSpec));
    lights.forEach((l) => last.set(l.id, l.status));
    return lights.map((l) => toDevice(dev, Object.assign({}, l, { status: withSent(l.id, l.status) })));
  },

  async action(dev, action, value) {
    if (!dev.parentId) throw new Error('Choose a light');
    const id = dev.config.deviceId;
    const r = last.get(id) || await call('GET', '/v1.0/devices/' + id + '/status');
    const commands = commandsFor(withSent(id, r), action, value, specs.get(id));
    const p = powerCode(statusMap(r));
    if (action !== 'power' && p && !dev.state.on) commands.unshift({ code: p, value: true }); // dimming or colouring a light that is off switches it on
    const res = await call('POST', '/v1.0/devices/' + id + '/commands', { commands });
    if (res === false) throw new Error('Tuya could not send that to the light. Is it powered on and online?');
    remember(id, r, commands);
    last.set(id, r);
    dev.state = Object.assign({}, dev.state, stateFrom({ id, status: withSent(id, r) }));
    return { skipRefresh: true }; // no need to ask again: saves calls
  },

  _test: { isBar, sign, commandsFor, stateFrom, isLight, toDevice, remember, withSent, specs, loadSpec },
};
