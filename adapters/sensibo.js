'use strict';
// Sensibo (heat pump / air conditioner controller), through Sensibo's official online API.
// Log in with an API key from your Sensibo account (home.sensibo.com → Account → API).
// Each Sensibo becomes a "climate" tile: on/off, mode, temperature, fan, swing, plus
// "turn off in…" timers and the room temperature and humidity it measures.

const net = require('../core/net');
const store = require('../core/store');

const API = process.env.HUB_SENSIBO_API || 'https://home.sensibo.com';
const ACCOUNT_ID = 'sensibo-account';
const MODE_NAMES = { heat: 'Heat', cool: 'Cool', auto: 'Auto', dry: 'Dry', fan: 'Fan only' };
const STATE_KEYS = ['on', 'mode', 'targetTemperature', 'temperatureUnit', 'fanLevel', 'swing', 'horizontalSwing', 'light'];

function sensiboData() {
  const db = store.load();
  db.sensibo = db.sensibo || { apiKey: null };
  return db.sensibo;
}

// Sensibo rate-limits per API key. These timestamps are saved, so a hub restart
// (Android often kills Termux) doesn't set off a fresh burst of requests.
const MIN_FETCH_GAP_MS = 30000;   // never list pods more often than this, even when forced
const BACKOFF_START_MS = 60000;
const BACKOFF_MAX_MS = 15 * 60000;
function limitedMessage(wait) {
  return 'Sensibo is busy, so the hub is pausing for ' + Math.max(1, Math.ceil(wait / 60000)) + ' min. Try again soon.';
}
function backoffLeft() { return Math.max(0, (sensiboData().backoffUntil || 0) - Date.now()); }
function noteLimited() {
  const d = sensiboData();
  d.backoffStep = Math.min((d.backoffStep || 0) + 1, 6);
  d.backoffUntil = Date.now() + Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * Math.pow(2, d.backoffStep - 1));
  store.save();
}
function noteOk() {
  const d = sensiboData();
  if (d.backoffStep || d.backoffUntil) { d.backoffStep = 0; d.backoffUntil = 0; store.save(); }
}
function safeJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }

async function call(method, path, body, keyOverride) {
  const key = keyOverride || sensiboData().apiKey;
  if (!key) { const e = new Error('Connect Sensibo in Settings'); e.loggedOut = true; throw e; }
  const url = API + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'apiKey=' + encodeURIComponent(key);
  const r = await net.request(method, url, { body, timeout: 15000, headers: { Accept: 'application/json', 'Accept-Encoding': 'gzip' } });
  const j = safeJson(r.body);
  if (r.status === 429 || /limit/i.test((j && (j.reason || j.message)) || '')) {
    noteLimited();
    const e = new Error(limitedMessage(backoffLeft()));
    e.rateLimited = true;
    throw e;
  }
  if (r.status === 401 || r.status === 403) {
    const e = new Error('Sensibo didn\'t accept the API key. Check it in Settings.');
    e.loggedOut = true;
    throw e;
  }
  if (r.status !== 200 || !j) throw new Error('Sensibo said: ' + ((j && (j.reason || j.message)) || r.status));
  if (j.status && j.status !== 'success') throw new Error('Sensibo said: ' + (j.reason || j.status));
  return j.result !== undefined ? j.result : j;
}

// What this heat pump's remote can do, per mode: temperatures, fan speeds, swing.
function capabilities(pod) {
  const unit = pod.temperatureUnit || (pod.acState && pod.acState.temperatureUnit) || 'C';
  const modes = ((pod.remoteCapabilities || {}).modes) || {};
  const out = {};
  for (const m of Object.keys(modes)) {
    const c = modes[m] || {};
    const temps = c.temperatures && (c.temperatures[unit] || c.temperatures.C || c.temperatures.F);
    out[m] = {
      name: MODE_NAMES[m] || m,
      temps: (temps && temps.values) || [],
      fanLevels: c.fanLevels || [],
      swing: c.swing || [],
    };
  }
  return { unit, modes: out };
}

function podToDevice(bridge, pod) {
  const caps = capabilities(pod);
  const ac = pod.acState || {};
  const m = pod.measurements || {};
  const st = {};
  for (const k of STATE_KEYS) if (ac[k] !== undefined) st[k] = ac[k];
  Object.assign(st, {
    temperatureUnit: caps.unit,
    roomTemperature: m.temperature != null ? m.temperature : null,
    humidity: m.humidity != null ? m.humidity : null,
    feelsLike: m.feelsLike != null ? m.feelsLike : null,
    modeName: ac.mode ? (MODE_NAMES[ac.mode] || ac.mode) : null,
    timer: pod.timer && pod.timer.isEnabled !== false && pod.timer.targetTime ? { at: pod.timer.targetTime, on: !!(pod.timer.acState && pod.timer.acState.on) } : null,
  });
  return {
    id: 'sensibo-' + pod.id, adapter: 'sensibo', kind: 'climate', parentId: bridge.id,
    name: (pod.room && pod.room.name) || 'Heat pump', caps: ['onoff', 'climate'],
    config: { podId: pod.id },
    info: { model: 'Sensibo ' + (pod.productModel || ''), firmware: pod.firmwareVersion, mac: pod.macAddress, modes: caps.modes, unit: caps.unit },
    state: st,
    online: !pod.connectionStatus || pod.connectionStatus.isAlive !== false,
  };
}

// Snap a temperature to the nearest one the remote supports.
function nearest(list, v) {
  if (!list || !list.length) return v;
  return list.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), list[0]);
}

function matchOption(list, v) {
  if (!list || !list.length || v == null) return v;
  const want = String(v).toLowerCase();
  return list.find((x) => String(x).toLowerCase() === want) || null;
}

// Build a full acState from the current one plus the changes asked for, checked
// against what this heat pump supports.
function buildState(dev, change) {
  const cur = dev.state || {};
  const modes = (dev.info && dev.info.modes) || {};
  const next = {};
  for (const k of STATE_KEYS) if (cur[k] !== undefined && cur[k] !== null) next[k] = cur[k];
  const c = change || {};
  if (c.mode != null) {
    const mode = matchOption(Object.keys(modes), c.mode);
    if (!mode) throw new Error('This heat pump has no "' + c.mode + '" mode. It has: ' + Object.keys(modes).join(', '));
    next.mode = mode;
    if (c.on === undefined) next.on = true; // choosing a mode means "run in that mode"
  }
  if (c.on !== undefined) next.on = !!c.on;
  const caps = modes[next.mode] || {};
  if (c.targetTemperature != null) {
    const t = Number(c.targetTemperature);
    if (!isFinite(t)) throw new Error('Temperature must be a number');
    next.targetTemperature = nearest(caps.temps, Math.round(t));
    if (c.on === undefined && c.mode == null) next.on = true;
  } else if (caps.temps && caps.temps.length && next.targetTemperature != null && caps.temps.indexOf(next.targetTemperature) < 0) {
    next.targetTemperature = nearest(caps.temps, next.targetTemperature);
  }
  if (!caps.temps || !caps.temps.length) delete next.targetTemperature; // e.g. fan mode
  for (const [key, list] of [['fanLevel', caps.fanLevels], ['swing', caps.swing]]) {
    if (c[key] != null) {
      const v = matchOption(list, c[key]);
      if (!v) throw new Error('Options for ' + (key === 'fanLevel' ? 'fan' : 'swing') + ' in this mode: ' + (list || []).join(', '));
      next[key] = v;
    } else if (list && list.length && next[key] != null && !matchOption(list, next[key])) {
      next[key] = list[0];
    }
  }
  return next;
}

module.exports = {
  name: 'sensibo',
  label: 'Sensibo',
  account: true,
  minRefreshMs: 120000,
  help: 'Get an API key at home.sensibo.com: log in, open the menu, choose "Account" then "API", and create a key.',
  loginFields: [{ key: 'apiKey', label: 'Sensibo API key (from home.sensibo.com → Account → API)', type: 'password' }],

  isConnected() { return !!sensiboData().apiKey; },

  async login(fields) {
    const key = String((fields && fields.apiKey) || '').trim();
    if (!key) throw new Error('Paste your Sensibo API key');
    await call('GET', '/api/v2/users/me/pods?fields=id', null, key); // checks the key works
    sensiboData().apiKey = key;
    store.save();
    return { step: 'done', device: { id: ACCOUNT_ID, adapter: 'sensibo', kind: 'bridge', name: 'Sensibo', caps: [], info: { model: 'Sensibo account' }, needs: null } };
  },

  disconnect() { sensiboData().apiKey = null; store.save(); },

  async refresh(dev) {
    if (dev.parentId) return; // heat pumps are refreshed by the account
    if (!sensiboData().apiKey) { dev.needs = 'account'; return; }
    const d = sensiboData();
    // Backing off, or fetched very recently (including before a restart): keep what we have.
    if (backoffLeft() > 0) { if (dev.state && dev.state.count != null) return; throw new Error(limitedMessage(backoffLeft())); }
    if (Date.now() - (d.lastFetchAt || 0) < MIN_FETCH_GAP_MS) return;
    d.lastFetchAt = Date.now(); store.save();
    let pods;
    try { pods = await call('GET', '/api/v2/users/me/pods?fields=*'); } catch (e) { if (e.loggedOut) dev.needs = 'account'; throw e; }
    noteOk();
    dev.needs = null;
    dev.state = { count: pods.length };
    return pods.map((p) => podToDevice(dev, p));
  },

  async action(dev, action, value, ctx) {
    if (!dev.parentId) throw new Error('Choose a heat pump');
    if (backoffLeft() > 0) throw new Error(limitedMessage(backoffLeft()));
    const pod = dev.config.podId;
    if (action === 'power') value = { on: !!value };
    if (action === 'mode') value = { mode: value };
    if (action === 'temperature') value = { targetTemperature: value };
    if (action === 'power' || action === 'mode' || action === 'temperature' || action === 'climate') {
      const acState = buildState(dev, value);
      await call('POST', '/api/v2/pods/' + pod + '/acStates', { acState });
      Object.assign(dev.state, acState, { modeName: MODE_NAMES[acState.mode] || acState.mode });
      return { skipRefresh: true }; // we already know the new state; don't spend another API call
    }
    if (action === 'sync') {
      // The heat pump was changed with its own remote, which the Sensibo can't see. Correct what Sensibo
      // thinks without sending any signal to the heat pump (same as "fix state" in the Sensibo app).
      const on = !!(value && typeof value === 'object' ? value.on : value);
      await call('PATCH', '/api/v2/pods/' + pod + '/acStates/on', { newValue: on, reason: 'StateCorrectionByUser' });
      dev.state.on = on;
      return { skipRefresh: true };
    }
    if (action === 'timer') {
      // value: { minutes, on } — e.g. { minutes: 60, on: false } = "turn off in an hour"
      const v = value || {};
      if (v.cancel) { await call('DELETE', '/api/v1/pods/' + pod + '/timer/'); return; }
      const minutes = Math.round(Number(v.minutes));
      if (!(minutes >= 1 && minutes <= 1440)) throw new Error('Timer must be between 1 minute and 24 hours');
      const acState = buildState(dev, { on: v.on === undefined ? false : !!v.on });
      await call('PUT', '/api/v1/pods/' + pod + '/timer/', { minutesFromNow: minutes, acState });
      return;
    }
    throw new Error('Unknown action ' + action);
  },

  _test: { buildState, capabilities, noteLimited, backoffLeft },
};
