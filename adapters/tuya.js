'use strict';
// Smart Life / Tuya Wi-Fi lights (light bars, strips, bulbs), through Tuya's official cloud API.
// Needs a free "cloud project" at iot.tuya.com: its Access ID and Access Secret, and the Smart Life
// app linked to it (Devices → Link App Account). Every light in that app then shows up here.
// Only devices with "bar" in their name are added (light bars). New lights are put in the Bedroom; move them in the light's settings.

const crypto = require('crypto');
const net = require('../core/net');
const store = require('../core/store'), tempo = require('../core/tempo');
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

let skew = 0; // how far Tuya's clock is ahead of ours, in ms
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
  const j = safeJson(r.body) || { success: false, msg: 'HTTP ' + r.status };
  if (j.t > 1e12) skew = j.t - Date.now();
  return j;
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
    const e = new Error('Tuya said: ' + (j.msg || j.code)); e.code = j.code;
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
// But only then. Switched on here and off again by its own remote before we looked, Tuya says "off" as before, and the hub went on saying
// "on" for good (27 December 2026). So when the two differ: what the light said after our command counts (Tuya knows when, _times below),
// and a light that has been seen to report what we sent is believed after two minutes.
const GRACE_MS = 15000, TALKS_MS = 120000;
const times = new Map(); // light id -> { code: when it last reported that }
const talks = (id) => { const d = tuyaData(); return d.talks || (d.talks = {}); };
const same = (a, b) => JSON.stringify(typeof a === 'string' ? safeJson(a) || a : a) === JSON.stringify(typeof b === 'string' ? safeJson(b) || b : b);
let anyOn = false;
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
    const age = Date.now() - h.at;
    if (same(x.value, h.want)) { if (JSON.stringify(x.value) !== h.was && !talks()[id]) { talks()[id] = 1; store.save(); } if (JSON.stringify(x.value) !== h.was) delete all[x.code]; return x; }
    if (age > GRACE_MS && (JSON.stringify(x.value) !== h.was || ((times.get(id) || {})[x.code] || 0) > h.at + 2000 || (talks()[id] && age > TALKS_MS))) { delete all[x.code]; return x; }
    return { code: x.code, value: h.want };
  });
}

// When the light itself last reported each thing. One more call, so only asked while the hub and Tuya disagree.
async function readTimes(id, status) {
  const all = sent.get(id);
  const differs = (status || []).filter((x) => /^(switch|work_mode)/.test(x.code) && all && all[x.code] && Date.now() - all[x.code].at > GRACE_MS && !same(x.value, all[x.code].want) && !(all[x.code].asked >= 5));
  if (!differs.length) return;
  differs.forEach((x) => { all[x.code].asked = (all[x.code].asked || 0) + 1; });
  try {
    const r = await call('GET', '/v2.0/cloud/thing/' + id + '/shadow/properties'), m = {};
    for (const p of (r && r.properties) || []) if (p.time > 1e12) m[p.code] = p.time - skew;
    times.set(id, m);
  } catch (e) { /* not in this project: withSent does without */ }
}

// ---------- Effects ----------
// A colour every second or two through the cloud lands as a hop, and eats the free calls of a whole month in a day. So the light gets the colours
// once, as one of its own scenes in "gradient": it fades from one to the next by itself. Durations 0-100 are speeds: a higher number is quicker.
function sceneSpec(m, sp) {
  const code = ['scene_data_v2', 'scene_data'].find((k) => has(m, k) || specOf(sp, k));
  if (!code) return null;
  const v = specOf(sp, code), u = v && v.scene_units;
  if (v ? !u : code !== 'scene_data_v2' && !big(sp)) return null; // the first generation: one colour, no fading
  const top = (k, d) => (u && u[k] && u[k].max > 0 ? u[k].max : d);
  return { code, num: Math.min(8, (v && v.scene_num && v.scene_num.max) || 8), s: top('s', 1000), v: top('v', 1000), white: !u || !!u.bright, temp: !u || !!u.temperature, quick: top('unit_gradient_duration', 100) };
}
const SINKS = /^(tide|breathe|dusk|cloudy|beacon|heart|lull|night|moon|candle|flicker|sparkle)$/, PACE = { Calm: 30, Nature: 38, Christmas: 38, Lively: 46, Party: 52, 'New Year': 46 };
// The colours of an effect and how quickly they pass. Never a hop, whatever the effect does on other lights.
function lookOf(value) {
  const fx = require('../core/fx'), myfx = require('../core/myfx');
  if (value === 'fx:tree' || !fx.find(value)) return null; // (the tree's colours change all the time)
  const colors = require('../core/palette').of({ adapter: 'tuya' }, { effect: value });
  if (!colors || !colors.length) return null;
  const def = fx.of(value) || {}, e = myfx.is(value) ? myfx.get(value) : def.mine || {};
  const mood = def.mood || (/^tapo:/.test(value) ? require('./tapo-effects').moodOf(value.slice(5)) : '');
  return { colors: colors.slice(0, 8), sinks: colors.length < 2 || SINKS.test(e.move || ''), pace: myfx.is(value) ? clamp(28 + 3 * (Number(e.speed) || 0), 16, 55) : PACE[mood] || 40 };
}
function sceneFor(look, bright, sc) {
  const list = [], pct = clamp(Number(bright) || 100, 1, 100) / 100;
  for (const c of look.colors) {
    const rgb = hexToRgb(c), h = rgbToHsv(rgb.r, rgb.g, rgb.b);
    for (const part of look.sinks && look.colors.length <= 4 ? [1, 0.25] : [1]) list.push([Math.round(h.h) % 360, Math.round(h.s * sc.s), Math.max(Math.round(sc.v * 0.01), Math.round(h.v * part * pct * sc.v))]);
  }
  const pace = Math.max(1, Math.round(look.pace / 100 * sc.quick));
  return { scene_num: sc.num, scene_units: list.map((x) => Object.assign({ unit_change_mode: 'gradient', unit_switch_duration: pace, unit_gradient_duration: pace, h: x[0], s: x[1], v: x[2] }, sc.white ? { bright: 0 } : {}, sc.temp ? { temperature: 0 } : {})) };
}
// The same for its tile on the screen: [[colour, seconds], …]. Nothing says how long a speed takes; about a tenth of a second for each step below 105 is what these lights are known to do.
function fades(value) {
  const look = lookOf(value); if (!look) return null;
  return sceneFor(look, 100, { num: 8, s: 1000, v: 1000, quick: 100 }).scene_units.map((u) => { const c = hsvToRgb(u.h, u.s / 1000, u.v / 1000); return [[c.r, c.g, c.b], (105 - u.unit_gradient_duration) / 10]; });
}
const scenes = () => { const d = tuyaData(); return d.scenes || (d.scenes = {}); }; // light id -> { value, bright }: the effect it was given last
const refusals = () => { const d = tuyaData(); return d.noScenes || (d.noScenes = {}); };
const inScene = (id, m) => (scenes()[id] && (!has(m, 'work_mode') || m.work_mode === 'scene') ? scenes()[id] : null);

function stateFrom(dev) {
  const sp = specs.get(dev.id) || dev;
  const m = statusMap(dev.status);
  const st = { on: !!m[powerCode(m)] && dev.online !== false, effect: null }; // (without power it can't be on, whatever it said last)
  const playing = inScene(dev.id, m);
  if (playing) return Object.assign(st, { effect: playing.value, brightness: playing.bright, color: null });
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
    name: dev.name || 'Smart Life light', caps, config: { deviceId: dev.id, fades: !!sceneSpec(m, sp) && !refusals()[dev.id] },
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
  // Tuya's free plan is about 26,000 calls a month: a look every 5 minutes, and every 2 while one is on (it may be switched off elsewhere), is under half of it.
  get minRefreshMs() { return anyOn ? 120000 : 300000; },
  lookMs: 45000, // the lights are on screen: then not older than this
  // Effects it fades through by itself. fxEvery: for a light that can't, the hub goes from colour to colour in small steps, this often.
  speeds: (dev, value) => !!(dev.config && dev.config.fades) && !!lookOf(value),
  runs: (dev, value) => !!(dev.config && dev.config.fades) && !!lookOf(value), takesOver: true, fxEvery: 6000, hubEffect: (v) => v,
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

  disconnect() { const d = tuyaData(); d.id = d.secret = d.host = null; d.scenes = d.noScenes = d.talks = null; tokens.clear(); sent.clear(); times.clear(); specs.clear(); last.clear(); store.save(); },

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
    await Promise.all(lights.map((l) => { if (l.online === false) sent.delete(l.id); return readTimes(l.id, l.status); }));
    lights.forEach((l) => last.set(l.id, l.status));
    const out = lights.map((l) => toDevice(dev, Object.assign({}, l, { status: withSent(l.id, l.status) })));
    anyOn = out.some((x) => x.state.on);
    return out;
  },

  async action(dev, action, value) {
    if (!dev.parentId) throw new Error('Choose a light');
    if (action === 'tempo') { action = 'effect'; value = value.effect; } // the same scene, with its new speed
    const id = dev.config.deviceId;
    const r = last.get(id) || await call('GET', '/v1.0/devices/' + id + '/status');
    const now = statusMap(withSent(id, r)), sc = sceneSpec(now, specs.get(id)), playing = inScene(id, now), was = scenes()[id];
    let commands;
    if (action === 'effect' || (action === 'brightness' && playing && sc)) { // (dimmed: the same scene, less bright)
      const v = action === 'effect' ? value : playing.value, look = sc && lookOf(v), bright = action === 'effect' ? (dev.state || {}).brightness || 100 : clamp(Math.round(Number(value)), 1, 100);
      if (!look) { const e = new Error('This light can\'t play that effect'); e.refused = true; throw e; }
      look.pace = clamp(Math.round(look.pace * tempo.of(dev, v)), 3, 100);
      scenes()[id] = { value: v, bright };
      commands = [{ code: 'work_mode', value: 'scene' }, { code: sc.code, value: JSON.stringify(sceneFor(look, bright, sc)) }];
    } else { if (action === 'color') delete scenes()[id]; commands = commandsFor(withSent(id, r), action, value, specs.get(id)); }
    const p = powerCode(statusMap(r));
    if (action !== 'power' && p && !dev.state.on) commands.unshift({ code: p, value: true }); // dimming or colouring a light that is off switches it on
    let res;
    try { res = await call('POST', '/v1.0/devices/' + id + '/commands', { commands }); } catch (e) {
      if (action === 'effect') { if (was) scenes()[id] = was; else delete scenes()[id]; }
      if (action === 'effect' && (e.code === 2008 || e.code === 1109 || /not support|param/i.test(e.message))) { e.refused = true; refusals()[id] = 1; dev.config.fades = false; store.save(); } // from now on the hub plays them
      throw e;
    }
    if (action === 'effect' || action === 'brightness') store.save();
    if (action === 'power' ? value : true) anyOn = true;
    if (res === false) throw new Error('Tuya could not send that to the light. Is it powered on and online?');
    remember(id, r, commands);
    last.set(id, r);
    dev.state = Object.assign({}, dev.state, stateFrom({ id, status: withSent(id, r) }));
    return { skipRefresh: true }; // no need to ask again: saves calls
  },

  fades,
  _test: { isBar, sign, commandsFor, stateFrom, isLight, toDevice, remember, withSent, specs, loadSpec, times, sceneFor, sceneSpec, lookOf },
};
