'use strict';
// Arlo cameras and doorbells, through your Arlo account (Arlo has no local connection).
// Shows each camera's latest picture, battery and last motion, and arms/disarms each location.
// For live video, the dashboard opens the Arlo app.
// Arlo has no official API; this follows the calls the Arlo website makes (as pyaarlo does).
// Arlo can change these at any time, so this part may need updating now and then.

const crypto = require('crypto');
const net = require('../core/net');
const store = require('../core/store');

const AUTH = process.env.HUB_ARLO_AUTH || 'https://ocapi-app.arlo.com';
const API = process.env.HUB_ARLO_API || 'https://myapi.arlo.com';
const ACCOUNT_ID = 'arlo-account';
const UA = 'Mozilla/5.0 (Linux; Android 11; SM-T500) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MODES = { standby: 'Disarmed', armHome: 'Armed (home)', armAway: 'Armed (away)' };

const images = new Map(); // camera id -> { url, at, jpeg }

function arloData() {
  const db = store.load();
  db.arlo = db.arlo || {};
  if (!db.arlo.deviceId) db.arlo.deviceId = crypto.randomUUID();
  return db.arlo;
}
const b64 = (s) => Buffer.from(String(s)).toString('base64');
function safeJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }

// Cookies the Arlo servers hand out (Cloudflare etc.), kept for this login.
const jar = {};
function cookieHeader() { return Object.keys(jar).map((k) => k + '=' + jar[k]).join('; '); }
function keepCookies(headers) {
  for (const c of [].concat(headers['set-cookie'] || [])) {
    const [kv] = c.split(';');
    const i = kv.indexOf('=');
    if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
}

function authHeaders() {
  const a = arloData();
  const h = {
    Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-GB,en;q=0.9', 'Cache-Control': 'no-cache',
    'Content-Type': 'application/json', Origin: 'https://my.arlo.com', Referer: 'https://my.arlo.com/', 'User-Agent': UA,
    'X-Service-Version': '3', 'X-User-Device-Automation-Name': 'QlJPV1NFUg==', 'X-User-Device-Id': a.deviceId, 'X-User-Device-Type': 'BROWSER',
  };
  if (a.pendingToken || a.token) h.Authorization = b64(a.pendingToken || a.token);
  const c = cookieHeader();
  if (c) h.Cookie = c;
  return h;
}

async function auth(method, path, body) {
  const r = await net.request(method, AUTH + path, { body, headers: authHeaders(), timeout: 15000 });
  keepCookies(r.headers);
  const j = safeJson(r.body);
  if (!j) {
    throw new Error(r.status === 403 || /cloudflare|challenge/i.test(r.body || '')
      ? 'Arlo blocked the login from this tablet (their bot protection). Try again in a few minutes.'
      : 'Arlo login failed (' + r.status + ')');
  }
  if (j.meta && j.meta.code !== 200) {
    const err = new Error(j.meta.message || ('Arlo said: ' + j.meta.code));
    err.code = j.meta.code;
    throw err;
  }
  return j.data !== undefined ? j.data : j;
}

async function api(method, path, body, extra) {
  const a = arloData();
  if (!a.token) { const e = new Error('Connect Arlo in Settings'); e.loggedOut = true; throw e; }
  const headers = Object.assign({
    Accept: 'application/json', 'Auth-Version': '2', Authorization: a.token, 'Content-Type': 'application/json; charset=utf-8;',
    Origin: 'https://my.arlo.com', Referer: 'https://my.arlo.com/', SchemaVersion: '1', 'User-Agent': UA,
  }, extra || {});
  const c = cookieHeader();
  if (c) headers.Cookie = c;
  const r = await net.request(method, API + path, { body, headers, timeout: 15000 });
  keepCookies(r.headers);
  const j = safeJson(r.body);
  if (r.status === 401 || (j && j.meta && (j.meta.code === 401 || j.meta.error === 9204))) {
    a.token = null; store.save();
    const e = new Error('Arlo login has expired. Connect Arlo again in Settings.'); e.loggedOut = true; throw e;
  }
  if (!j || r.status !== 200) throw new Error('Arlo request failed (' + r.status + ')');
  if (j.meta) { if (j.meta.code !== 200) throw new Error('Arlo said: ' + (j.meta.message || j.meta.code)); return j.data; }
  if (j.success === false) throw new Error('Arlo said: ' + ((j.data && j.data.message) || 'error'));
  return j.data !== undefined ? j.data : j;
}

function saveToken(data) {
  const t = data.accessToken || data;
  const a = arloData();
  a.token = t.token;
  a.userId = t.userId;
  a.pendingToken = null;
  if (t.browserAuthCode) a.browserAuthCode = t.browserAuthCode;
  store.save();
}

async function finishLogin() {
  const a = arloData();
  // Trust this tablet so the next login doesn't need a code (best effort).
  if (a.browserAuthCode) {
    await auth('POST', '/api/startPairingFactor', { factorAuthCode: a.browserAuthCode, factorData: '', factorType: 'BROWSER' }).catch(() => null);
  }
  await auth('GET', '/api/validateAccessToken?data=' + Math.floor(Date.now() / 1000)).catch(() => null);
  await api('GET', '/hmsweb/users/session/v3').catch(() => null);
  return { id: ACCOUNT_ID, adapter: 'arlo', kind: 'bridge', name: 'Arlo', caps: [], info: { model: 'Arlo account' }, needs: null };
}

function ymd(d) { return d.toISOString().slice(0, 10).replace(/-/g, ''); }

module.exports = {
  name: 'arlo',
  label: 'Arlo',
  account: true,
  minRefreshMs: 60000,
  appPackage: 'com.arlo.app',
  loginFields: [
    { key: 'email', label: 'Arlo account email', type: 'email' },
    { key: 'password', label: 'Arlo password', type: 'password' },
  ],
  help: 'Shows the latest picture from each camera (taken when it last saw motion), its battery, and lets you arm or disarm. For live video, tap "Open Arlo app".',

  isConnected() { return !!arloData().token; },

  async login(fields) {
    const f = fields || {};
    if (!f.email || !f.password) throw new Error('Enter your Arlo email and password');
    const a = arloData();
    a.token = null; a.pendingToken = null;
    const data = await auth('POST', '/api/auth', { email: String(f.email).trim(), password: b64(f.password), language: 'en', EnvSource: 'prod' });
    const t = data.accessToken || data;
    const mfaOff = /DISABLED|NONE/i.test(String(t.MFA_State || data.MFA_State || '')) || t.mfa === false;
    if (t.authCompleted || data.authCompleted || mfaOff) { saveToken(data); return Object.assign({ step: 'done' }, { device: await finishLogin() }); }

    a.pendingToken = t.token; a.userId = t.userId; store.save();
    // Is this tablet already trusted? Then no code is needed.
    let factorId = null;
    let trusted = false;
    try {
      const r = await auth('POST', '/api/getFactorId', { factorType: 'BROWSER', factorData: '', userId: a.userId });
      if (r && r.factorId) { factorId = r.factorId; trusted = true; }
    } catch (e) { /* not trusted yet */ }
    if (!factorId) {
      const factors = await auth('GET', '/api/getFactors?data=' + Math.floor(Date.now() / 1000));
      const items = (factors && factors.items) || [];
      const pick = items.find((x) => /EMAIL/i.test(x.factorType)) || items.find((x) => /SMS/i.test(x.factorType)) || items[0];
      if (!pick) throw new Error('Arlo asked for a security code but offered no way to send one');
      factorId = pick.factorId;
      a.factorLabel = (pick.factorType || '').toLowerCase() === 'sms' ? 'your phone' : 'your email';
    }
    const start = await auth('POST', '/api/startAuth', { factorId, factorType: trusted ? '' : 'BROWSER', userId: a.userId });
    if (trusted && start && start.accessToken) { saveToken(start); return { step: 'done', device: await finishLogin() }; }
    a.factorAuthCode = start.factorAuthCode;
    store.save();
    return { step: 'code', message: 'Arlo has sent a security code to ' + (a.factorLabel || 'you') + '. Enter it here.' };
  },

  async verify(code) {
    const a = arloData();
    if (!a.factorAuthCode) throw new Error('Start again: enter your Arlo email and password first');
    const data = await auth('POST', '/api/finishAuth', { factorAuthCode: a.factorAuthCode, otp: String(code || '').trim(), isBrowserTrusted: true });
    a.factorAuthCode = null;
    saveToken(data);
    return finishLogin();
  },

  disconnect() {
    const a = arloData();
    a.token = null; a.pendingToken = null; a.factorAuthCode = null;
    for (const k of Object.keys(jar)) delete jar[k];
    store.save();
  },

  async refresh(dev) {
    if (dev.parentId) return;
    if (!arloData().token) { dev.needs = 'account'; return; }
    const a = arloData();
    let devices;
    try {
      devices = await api('GET', '/hmsweb/v2/users/devices?t=' + Date.now());
    } catch (e) { if (e.loggedOut) dev.needs = 'account'; throw e; }
    dev.needs = null;
    const children = [];
    // When each camera last recorded (motion), from the last two days of the library.
    const lastMotion = {};
    const now = new Date();
    const lib = await api('POST', '/hmsweb/users/library', { dateFrom: ymd(new Date(now - 2 * 864e5)), dateTo: ymd(now) }).catch(() => []);
    for (const rec of lib || []) {
      const t = Number(rec.utcCreatedDate || rec.localCreatedDate || 0);
      if (rec.deviceId && t > (lastMotion[rec.deviceId] || 0)) lastMotion[rec.deviceId] = t;
    }
    for (const d of devices || []) {
      const type = String(d.deviceType || '').toLowerCase();
      if (!/camera|doorbell|arloq|arloqs/.test(type)) continue;
      const props = d.properties || {};
      const id = 'arlo-' + String(d.deviceId).toLowerCase();
      if (d.presignedLastImageUrl) images.set(id, Object.assign(images.get(id) || {}, { url: d.presignedLastImageUrl }));
      children.push({
        id, adapter: 'arlo', kind: 'camera', parentId: dev.id, name: d.deviceName || 'Arlo camera',
        caps: ['snapshot', 'app'], info: { model: d.modelId, cloud: true },
        state: {
          hasPicture: !!d.presignedLastImageUrl, battery: props.batteryLevel !== undefined ? props.batteryLevel : null,
          lastMotion: lastMotion[d.deviceId] || null, online: d.state !== 'offline' && props.connectionState !== 'unavailable',
        },
      });
    }
    // Arm / disarm: one tile per Arlo location.
    if (a.userId) {
      const locs = await api('GET', '/hmsdevicemanagement/users/' + a.userId + '/locations').catch(() => null);
      const list = locs ? [].concat(locs.userLocations || [], locs.sharedLocations || []) : [];
      const hdr = { 'x-forwarded-user': a.userId, 'x-user-device-id': a.userId };
      for (const l of list) {
        const m = await api('GET', '/hmsweb/automation/v3/activeMode?locationId=' + l.locationId, null, hdr).catch(() => null);
        const mode = m && m.properties ? m.properties.mode : null;
        children.push({
          id: 'arlomode-' + String(l.locationId).toLowerCase(), adapter: 'arlo', kind: 'security', parentId: dev.id,
          name: (l.locationName || 'Home') + ' security', caps: ['mode'],
          config: { locationId: l.locationId, revision: m ? m.revision : 1 },
          info: { model: 'Arlo', modes: MODES }, state: { mode, modeName: MODES[mode] || (mode ? 'Custom mode' : 'Unknown'), on: !!mode && mode !== 'standby' },
        });
      }
    }
    dev.state = { cameras: children.filter((c) => c.kind === 'camera').length };
    return children;
  },

  async action(dev, action, value, ctx) {
    const a = arloData();
    if (action === 'mode' || (action === 'power' && dev.kind === 'security')) {
      const mode = action === 'power' ? (value ? 'armAway' : 'standby') : String(value);
      if (!MODES[mode]) throw new Error('Unknown mode');
      const hdr = { 'x-forwarded-user': a.userId, 'x-user-device-id': a.userId };
      const r = await api('PUT', '/hmsweb/automation/v3/activeMode?locationId=' + dev.config.locationId + '&revision=' + (dev.config.revision || 1), { mode }, hdr);
      if (r && r.revision) dev.config.revision = r.revision;
      return;
    }
    throw new Error('Arlo cameras can only be viewed here. Use "Open Arlo app" for live video.');
  },

  // Latest picture from Arlo's cloud (cached until Arlo gives a new link).
  async snapshot(dev) {
    const img = images.get(dev.id);
    if (!img || !img.url) throw new Error('No picture from this camera yet');
    if (img.jpeg && img.fetchedUrl === img.url) return img.jpeg;
    const r = await net.request('GET', img.url, { raw: true, timeout: 15000, followRedirect: true });
    if (r.status !== 200) throw new Error('Could not load the Arlo picture');
    img.jpeg = r.body;
    img.fetchedUrl = img.url;
    return img.jpeg;
  },
};
