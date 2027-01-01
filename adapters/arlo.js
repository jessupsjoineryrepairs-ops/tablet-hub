'use strict';
// Arlo cameras and doorbells, through your Arlo account (Arlo has no local connection).
// Shows each camera's latest picture, battery and last motion, and arms/disarms each location.
// Live video: on request Arlo's cloud starts a stream (battery cameras can't stream all day), which
// core/live.js shows. Doorbell presses and motion arrive as events over Arlo's MQTT service.
// Arlo has no official API; this follows the calls the Arlo website makes (as pyaarlo does).
// Arlo can change these at any time, so this part may need updating now and then.

const crypto = require('crypto');
const EventEmitter = require('events');
const net = require('../core/net');
const store = require('../core/store');
const tlsfetch = require('../core/tlsfetch');

const AUTH = process.env.HUB_ARLO_AUTH || 'https://ocapi-app.arlo.com';
const API = process.env.HUB_ARLO_API || 'https://myapi.arlo.com';
const WEB = process.env.HUB_ARLO_WEB || 'https://my.arlo.com';
const RETRY_MS = Number(process.env.HUB_ARLO_RETRY_MS || 5000);
// Arlo's session answer names the event server (seen: wss://mqtt-cluster-v2-z1-1.arloxcld.com:8084). The old mqtt-cluster.arloxcld.com no longer exists.
const MQTT_URL = process.env.HUB_ARLO_MQTT || 'wss://mqtt-cluster-v2-z1-1.arloxcld.com:8084';
const ACCOUNT_ID = 'arlo-account';
const UA = 'Mozilla/5.0 (Linux; Android 11; SM-T500) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// Headers Chrome on Android sends with the Arlo website's own requests.
const BROWSER = {
  'sec-ch-ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"', 'sec-ch-ua-mobile': '?1', 'sec-ch-ua-platform': '"Android"',
};
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DESKTOP = { 'sec-ch-ua': BROWSER['sec-ch-ua'], 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"macOS"' };
let lastVia = 'node';
let agent = net.browserAgent();
function freshAgent() { try { agent.destroy(); } catch (e) { /* already closed */ } agent = net.browserAgent(); }
// The last lines the Arlo adapter logged, for /api/arlo/debug (no tokens or passwords are ever logged).
const recent = [];
function log(line) { recent.push(new Date().toISOString().slice(11, 19) + ' ' + line); if (recent.length > 60) recent.shift(); console.log(line); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WRONG_PASSWORD = 'Wrong email or password. Check them (use the ones that work in the Arlo app) and try again.';
const BLOCKED = 'Arlo\'s bot protection stopped the login before your password was checked, so your password may be fine. Wait 15 minutes, then try once with the email and password that work in the Arlo app.';
const MODES = { standby: 'Disarmed', armHome: 'Armed (home)', armAway: 'Armed (away)' };

let authFails = 0, coolUntil = 0, coolStep = 0; // after a refused sign-in, wait (1, 2, 4 … 30 minutes) instead of asking Arlo again every few seconds
const images = new Map(); // camera id -> { url, at, jpeg }

// Doorbell presses and motion. The server listens: events.on('doorbell' | 'motion', hubDeviceId)
const events = new EventEmitter();
const mq = { client: null, topics: [], token: null, deviceIds: new Map(), status: 'off', error: null, seen: 0, count: 0 };
const lastEvent = new Map(); // `${kind}:${id}` -> time, to ignore repeats

function hubId(arloId) { return 'arlo-' + String(arloId).toLowerCase(); }

// What the cameras recorded in the last two days. events.on('recordings', [{ id, cam, at, url, kind, len }]): the lookout goes through it (core/lookout.js), and the night's are kept (core/nights.js).
const SAW = { person: 'person', vehicle: 'vehicle', animal: 'animal' }; // (what Arlo itself says it was, when its plan does that)
let weekDone = false, askingWeek = false, asking = null, again = false, askedAt = 0, gotAt = 0, quickUntil = 0, listTimer = null, listRetry = null, noList = null;
const item = (r) => { const at = Number(r.utcCreatedDate || r.localCreatedDate || 0); return { id: r.deviceId + ':' + at, cam: mq.deviceIds.get(String(r.deviceId)) || hubId(r.deviceId), at, url: r.presignedContentUrl, thumb: r.presignedThumbnailUrl || null, kind: SAW[String(r.objCategory || '').toLowerCase()] || null, len: Number(r.mediaDurationSecond) || 0 }; };
// (each of those who listen by itself: trouble with one never keeps the recordings from the others)
function hand(list) { const l = list.filter((r) => r.deviceId && r.presignedContentUrl).map(item); for (const f of events.listeners('recordings')) try { f(l); } catch (e) { log('[arlo] recordings: ' + e.message); } }
const listOf = async (from, to, ms) => { const l = await api('POST', '/hmsweb/users/library', { dateFrom: ymd(new Date(Date.now() - from * 864e5)), dateTo: ymd(new Date(Date.now() - to * 864e5)) }, null, ms); return Array.isArray(l) ? l : []; };
// "None of these are in the hub yet" (2 January 2027). The list was only asked for together with everything else about the account, after a restart a whole week of it in one go, and when that failed nobody knew.
// Now it's asked for by itself, the last two days first; when there is no answer, again a few seconds later; and the page with the recordings says so when it goes on (listNote).
function library() {
  if (asking) { again = true; return asking; } clearTimeout(listRetry); askedAt = Date.now(); let lib;
  asking = (async () => {
    try { lib = await listOf(2, 0, 25000); } catch (e) { noList = { n: noList ? noList.n + 1 : 1, since: noList ? noList.since : Date.now(), why: e.message, out: !!e.loggedOut }; if (noList.n === 1 || noList.n % 20 === 0) log('[arlo] no list of recordings (' + noList.n + '): ' + e.message); if (!e.loggedOut) soon(Math.min(60, 5 * noList.n) * 1000); throw e; }
    if (noList) log('[arlo] the list of recordings is back after ' + Math.round((Date.now() - noList.since) / 1000) + ' seconds'); noList = null; gotAt = Date.now(); hand(lib); if (!weekDone && mq.deviceIds.size) week(lib); return lib;
  })().finally(() => { asking = null; if (again && !noList) soon(1000); again = false; });
  return asking;
}
function soon(ms) { clearTimeout(listRetry); listRetry = setTimeout(() => library().catch(() => {}), ms); if (listRetry.unref) listRetry.unref(); }
// The days before those, once after the hub has started: it can be a long list, and nothing waits for it.
async function week(lib) {
  if (askingWeek) return; askingWeek = true;
  try { const l = await listOf(7, 2, 60000), have = new Set(lib.map((r) => r.deviceId + ':' + r.utcCreatedDate)); weekDone = true; hand(lib.concat(l.filter((r) => !have.has(r.deviceId + ':' + r.utcCreatedDate)))); } catch (e) { log('[arlo] the list of the whole week: ' + e.message); /* with the next round */ } finally { askingWeek = false; }
}
// Once a minute, whatever else goes on with the account; for a while after something moved, every twenty seconds.
function keepAsking() { if (listTimer) return; listTimer = setInterval(() => { if (arloData().token && !asking && !noList && events.listenerCount('recordings') && Date.now() - askedAt > (quickUntil > Date.now() ? 20000 : 55000)) library().catch(() => {}); }, 5000); if (listTimer.unref) listTimer.unref(); }
let fetchSoon = null;
function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  // A new recording is there: fetched now, rather than with the next round.
  if (events.listenerCount('recordings') && /mediaUpload|library/i.test(String(msg.resource || ''))) { clearTimeout(fetchSoon); fetchSoon = setTimeout(() => library().catch(() => {}), 400); if (fetchSoon.unref) fetchSoon.unref(); }
  if (msg.action === 'logout') log('[arlo] Arlo says this sign-in was logged out (signed in elsewhere?)');
  const found = [];
  const res = String(msg.resource || '');
  const m = /^(cameras|doorbells|devices)\/(.+)$/.exec(res);
  if (m && msg.properties) found.push([m[2], msg.properties]);
  if (res === 'devices' && msg.devices) for (const id of Object.keys(msg.devices)) found.push([id, msg.devices[id]]);
  // Some doorbell notices come as "basestation" (or another resource) with the device named in from/deviceId.
  if (!found.length && msg.properties && (msg.from || msg.deviceId)) {
    const who = String(msg.deviceId || msg.from).split('_').pop();
    if (mq.deviceIds.has(who)) found.push([who, msg.properties]);
  }
  if (mq.seen < 40) { mq.seen++; log('[arlo] event ' + res + (msg.properties ? ' {' + Object.keys(msg.properties).join(',') + '}' : '')); }
  mq.count++;
  for (const [arloId, props] of found) {
    const id = mq.deviceIds.get(String(arloId)) || hubId(arloId);
    const fire = (kind) => {
      const k = kind + ':' + id;
      if (Date.now() - (lastEvent.get(k) || 0) < 5000) return;
      lastEvent.set(k, Date.now());
      events.emit(kind, id);
    };
    // Arlo only says "buttonPressed" (there is no "released"), so its presence is the press.
    if ('buttonPressed' in props && props.buttonPressed !== false) fire('doorbell');
    if (props.motionDetected === true) { quickUntil = Date.now() + 180000; fire('motion'); }
  }
}

// Connect (or reconnect, when the login or device list changes) to Arlo's event service.
function connectEvents(rawDevices) {
  const a = arloData();
  if (!a.token || !a.userId) return;
  const topics = ['u/' + a.userId + '/in/#'];
  for (const d of rawDevices || []) for (const t of d.allowedMqttTopics || []) if (topics.indexOf(t) < 0) topics.push(t);
  if (mq.client && mq.token === a.token) {
    const more = topics.filter((t) => mq.topics.indexOf(t) < 0);
    if (more.length) { mq.client.subscribe(more); mq.topics = mq.topics.concat(more); }
    return;
  }
  stopEvents();
  let mqtt;
  try { mqtt = require('mqtt'); } catch (e) { mq.error = 'mqtt module missing (run npm install)'; return; }
  const clientId = 'user_' + a.userId + '_' + Array.from({ length: 10 }, () => crypto.randomInt(10)).join('');
  mq.token = a.token;
  mq.topics = topics;
  mq.status = 'connecting';
  // A saved address from an earlier version can be malformed (e.g. wss://ssl://host): use it only if it parses properly.
  let url = MQTT_URL;
  try { const fixed = normMqtt(String(a.mqttUrl || '').replace(/^wss:\/\/(ssl|tls|tcp|mqtt):\/\//i, '$1://')); if (fixed) { const h = new URL(fixed).hostname; if (/\./.test(h)) url = fixed; } } catch (e) { /* use the default */ }
  const client = mqtt.connect(url, {
    clientId, username: String(a.userId), password: a.token, protocolVersion: 4, keepalive: 30, reconnectPeriod: 4000, connectTimeout: 20000,
    wsOptions: { headers: { Origin: 'https://my.arlo.com', 'User-Agent': UA }, lookup: net.lookupWithFallback },
  });
  mq.client = client;
  client.on('connect', () => { mq.status = 'connected'; mq.error = null; client.subscribe(mq.topics); });
  client.on('message', (topic, payload) => {
    let msg;
    try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { return; }
    handleMessage(msg);
  });
  client.on('error', (e) => { mq.error = e.message; });
  client.on('close', () => { if (mq.client === client) mq.status = 'reconnecting'; });
}
// Base stations and the first wired doorbell only pass their events on while someone says "still listening", once a minute.
// Never to the others: it would drain their batteries.
let pings = [], pingTimer = null;
function needsPing(d) { return /^(basestation|arlobridge)$/i.test(String(d.deviceType || '')) || /^AVD1001/i.test(String(d.modelId || '')); }
function pingAll() {
  const a = arloData();
  if (!a.token || !a.userId || !mq.client) return;
  for (const d of pings) {
    api('POST', '/hmsweb/users/devices/notify/' + d.deviceId, {
      action: 'set', resource: 'subscriptions/' + a.userId + '_web', publishResponse: false, properties: { devices: [d.deviceId] },
      to: d.deviceId, from: a.userId + '_web', transId: 'web!' + crypto.randomBytes(4).toString('hex') + '!' + Date.now(),
    }, { xcloudId: d.xCloudId || '' }).catch((e) => { if (!d.said) { d.said = true; log('[arlo] listening message refused: ' + e.message); } });
  }
}
function keepListening(rawDevices) {
  pings = (rawDevices || []).filter(needsPing);
  if (pingTimer) return;
  pingAll();
  pingTimer = setInterval(pingAll, 60000); pingTimer.unref();
}
function stopEvents() {
  clearInterval(pingTimer); pingTimer = null;
  if (mq.client) { try { mq.client.end(true); } catch (e) {} }
  mq.client = null; mq.token = null; mq.topics = []; mq.status = 'off';
}

function arloData() {
  const db = store.load();
  db.arlo = db.arlo || {};
  if (!db.arlo.deviceId) db.arlo.deviceId = crypto.randomUUID();
  return db.arlo;
}
const b64 = (s) => Buffer.from(String(s)).toString('base64');
function safeJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }

// Cookies the Arlo servers hand out (Cloudflare etc.), kept for this login.
// Kept across restarts, as a browser does: they are part of how Arlo knows this tablet, so it doesn't ask for a code again.
function jar() { const a = arloData(); if (!a.cookies) a.cookies = {}; return a.cookies; }
// The cookie by which Arlo knows this tablet. Each time it is remembered anew there may be another one; an older, run-out one sent along
// makes Arlo "know" the tablet and email a code all the same. So only the newest is kept.
const TRUST = /^browser_trust/i;
const trustCookies = () => Object.keys(jar()).filter((k) => TRUST.test(k));
function dropTrust(keep) { const j = jar(); let n = 0; for (const k of trustCookies()) if (k !== keep) { delete j[k]; n++; } if (n) store.save(); return n; }
function cookieHeader() { const j = jar(); return Object.keys(j).filter((k) => !j[k].until || j[k].until > Date.now()).map((k) => k + '=' + j[k].v).join('; '); }
function keepCookies(headers) {
  for (const c of [].concat(headers['set-cookie'] || [])) {
    const [kv, ...more] = c.split(';');
    const i = kv.indexOf('=');
    if (i <= 0) continue;
    const at = (k) => { const m = more.map((x) => x.trim()).find((x) => x.toLowerCase().startsWith(k + '=')); return m ? m.slice(k.length + 1) : null; };
    const age = at('max-age'), exp = at('expires'), until = age != null && !isNaN(age) ? Date.now() + Number(age) * 1000 : exp && Date.parse(exp) ? Date.parse(exp) : 0;
    const name = kv.slice(0, i).trim(), j = jar();
    if (until && until <= Date.now()) { if (j[name]) { delete j[name]; store.save(); } continue; }
    const was = j[name]; j[name] = { v: kv.slice(i + 1).trim(), until };
    if (!was || was.v !== j[name].v) store.save();
  }
}

function authHeaders() {
  const a = arloData();
  const h = Object.assign({}, BROWSER, {
    Accept: 'application/json, text/plain, */*', 'Accept-Encoding': 'gzip, deflate, br', 'Accept-Language': 'en-GB,en;q=0.9', 'Cache-Control': 'no-cache',
    'Content-Type': 'application/json', Origin: 'https://my.arlo.com', Referer: 'https://my.arlo.com/', 'User-Agent': UA,
    'Auth-Version': '2', Source: 'arloCamWeb', 'X-Service-Version': '3',
    'X-User-Device-Automation-Name': 'QlJPV1NFUg==', 'X-User-Device-Id': a.deviceId, 'X-User-Device-Type': 'BROWSER',
    'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty',
  });
  const tok = a.pendingToken || (starting ? null : a.token); // a new sign-in doesn't show the old, run-out one
  if (tok) h.Authorization = b64(tok);
  const c = cookieHeader();
  if (c) h.Cookie = c;
  return h;
}

// Visit the Arlo website first, as a browser would, so its bot check hands out its cookie.
async function warmUp() {
  try {
    const r = await authRequest('GET', WEB + '/', {
      timeout: 10000,
      headers: Object.assign({}, BROWSER, {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'en-GB,en;q=0.9', 'Upgrade-Insecure-Requests': '1', 'User-Agent': UA,
        'Sec-Fetch-Site': 'none', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-User': '?1', 'Sec-Fetch-Dest': 'document',
      }),
    });
    keepCookies(r.headers);
  } catch (e) { /* the login itself will say if Arlo can't be reached */ }
}

function isBlocked(r) { return r.status === 403 || r.status === 429 || /cloudflare|challenge|cf-ray|just a moment/i.test(String(r.body || '').slice(0, 4000)); }

// What Arlo sent back when it refused, for hub.log (never the password or a token).
let lastBlock = '';
function logBlock(r, path) {
  const title = (/<title>([^<]{0,120})<\/title>/i.exec(String(r.body || '')) || [])[1] || '';
  lastBlock = 'via ' + lastVia + ', HTTP ' + r.status + (r.headers['cf-mitigated'] ? ', ' + r.headers['cf-mitigated'] : '');
  log('[arlo] login refused at ' + path + ': HTTP ' + r.status + ', server ' + (r.headers.server || '?') +
    ', cf-ray ' + (r.headers['cf-ray'] || '-') + (title ? ', page "' + title.trim() + '"' : ''));
}

// Login calls go through the Chrome-like helper when this device has it (Cloudflare refuses Node's connection), else plain Node.
async function authRequest(method, url, opts) {
  if (tlsfetch.available()) {
    try {
      // The helper's handshake is desktop Chrome's, so say the same in the headers.
      const h = Object.assign({}, opts.headers, DESKTOP, { 'User-Agent': DESKTOP_UA });
      lastVia = 'helper';
      return await tlsfetch.request(method, url, Object.assign({}, opts, { headers: h }));
    } catch (e) { lastVia = 'node (helper failed: ' + e.message + ')'; log('[arlo] tls helper failed: ' + e.message); }
  } else lastVia = 'node (no helper for ' + process.arch + ')';
  return net.request(method, url, Object.assign({ agent }, opts));
}

async function auth(method, path, body, retried) {
  const r = await authRequest(method, AUTH + path, { body, headers: authHeaders(), timeout: 15000 });
  keepCookies(r.headers);
  const j = safeJson(r.body);
  if (!j) {
    if (isBlocked(r)) {
      logBlock(r, path);
      if (!retried) {
        // Once more on a fresh connection, after a pause and a fresh visit to the website.
        freshAgent();
        await sleep(RETRY_MS);
        await warmUp();
        return auth(method, path, body, true);
      }
      const e = new Error(BLOCKED + (lastBlock ? ' [' + lastBlock + ']' : '')); e.blocked = true; throw e;
    }
    throw new Error('Arlo login failed (' + r.status + ')');
  }
  if (j.meta && j.meta.code !== 200) {
    const err = new Error(j.meta.message || ('Arlo said: ' + j.meta.code));
    err.code = j.meta.code;
    throw err;
  }
  return j.data !== undefined ? j.data : j;
}

async function api(method, path, body, extra, ms) {
  const a = arloData();
  if (!a.token) { const e = new Error('Connect Arlo in Settings'); e.loggedOut = true; throw e; }
  if (Date.now() < coolUntil) throw new Error('Arlo refused the sign-in a moment ago; waiting a little before asking again.');
  const headers = Object.assign({
    Accept: 'application/json', 'Auth-Version': '2', Authorization: a.token, 'Content-Type': 'application/json; charset=utf-8;',
    Origin: 'https://my.arlo.com', Referer: 'https://my.arlo.com/', SchemaVersion: '1', 'User-Agent': UA,
  }, extra || {});
  const c = cookieHeader();
  if (c) headers.Cookie = c;
  const r = await net.request(method, API + path, { body, headers, timeout: ms || 15000, agent });
  keepCookies(r.headers);
  const j = safeJson(r.body);
  if (r.status === 401 || (j && j.meta && (j.meta.code === 401 || j.meta.error === 9204))) {
    // One refused call (an optional one, or a blip) must not throw the sign-in away: only several in a row do.
    authFails++;
    coolUntil = Date.now() + Math.min(30, Math.pow(2, coolStep++)) * 60000;
    log('[arlo] ' + path.split('?')[0] + ' refused the saved sign-in (' + authFails + ' in a row)');
    if (authFails >= 4) { a.token = null; store.save(); authFails = 0; }
    const e = new Error('Arlo login has expired. Connect Arlo again in Settings.'); e.loggedOut = true; throw e;
  }
  authFails = 0; coolStep = 0; coolUntil = 0;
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
  a.tokenAt = Date.now();
  const end = Number(t.expiresIn || data.expiresIn) || 0; // a moment (seconds since 1970); a plain number of seconds would do too
  a.tokenEnd = end > 1e9 ? end * 1000 : end > 0 ? Date.now() + end * 1000 : tokenExpiry(t.token) || 0;
  coolUntil = 0; coolStep = 0; authFails = 0; a.codeBad = 0;
  if (a.pendingCred) { a.cred = a.pendingCred; a.pendingCred = null; }
  if (t.browserAuthCode || data.browserAuthCode) a.browserAuthCode = t.browserAuthCode || data.browserAuthCode;
  store.save();
}

// When the borrowed web sign-in runs out, if the token says (JWT 'exp'). Logged so we can see how long Arlo gives us.
function tokenExpiry(t) {
  try { const p = JSON.parse(Buffer.from(String(t).split('.')[1], 'base64').toString()); return p.exp ? p.exp * 1000 : 0; } catch (e) { return 0; }
}
let lastKeepalive = 0;
// Best effort: ask Arlo to treat the session as active (what its website does while open). Never throws.
async function keepalive() {
  const a = arloData();
  if (!a.token || Date.now() - lastKeepalive < 20 * 60 * 1000) return;
  lastKeepalive = Date.now();
  const exp = tokenExpiry(a.token);
  if (exp && !a.tokenExp) { a.tokenExp = exp; store.save(); }
  log('[arlo] keepalive; sign-in ends ' + (exp ? new Date(exp).toISOString() : 'at an unknown time'));
  const r = await auth('GET', '/api/validateAccessToken?data=' + Math.floor(Date.now() / 1000)).catch(e => ({ err: e.message }));
  if (r && r.err) log('[arlo] keepalive: ' + r.err);
  else if (r && r.token && r.token !== a.token) { a.token = r.token; store.save(); log('[arlo] sign-in renewed'); }
}

async function finishLogin() {
  const a = arloData();
  await auth('GET', '/api/validateAccessToken?data=' + Math.floor(Date.now() / 1000)).catch(() => null); // first, as Arlo's own website does
  // Trust this tablet so the next login doesn't need a code (best effort).
  if (a.browserAuthCode) {
    const had = {}; for (const k of trustCookies()) had[k] = jar()[k].v;
    await auth('POST', '/api/startPairingFactor', { factorAuthCode: a.browserAuthCode, factorData: '', factorType: 'BROWSER' })
      .then(() => { a.trusted = true; a.trustDud = false; a.browserAuthCode = null; const fresh = trustCookies().filter((k) => jar()[k].v !== had[k]); if (fresh.length) dropTrust(fresh[fresh.length - 1]); log('[arlo] Arlo now knows this tablet: no code next time (' + fresh.length + ' new, ' + Object.keys(had).length + ' before)'); }, (e) => { a.trusted = false; log('[arlo] Arlo would not remember this tablet: ' + e.message); });
    store.save();
  }
  const sess = await api('GET', '/hmsweb/users/session/v3').catch(() => null);
  if (sess && sess.mqttUrl) { arloData().mqttUrl = normMqtt(sess.mqttUrl); store.save(); }
  return { id: ACCOUNT_ID, adapter: 'arlo', kind: 'bridge', name: 'Arlo', caps: [], info: { model: 'Arlo account' }, needs: null };
}

// The event server address as Arlo gives it in the session answer: normally a full wss:// address, but accept a bare host too.
function normMqtt(u) {
  u = String(u || '').trim();
  if (/^(wss?|mqtts?):\/\//i.test(u)) return u;
  // The session answer can give a plain TLS address (ssl://host:port): that is mqtts:// to the MQTT library.
  if (/^(ssl|tls|tcps):\/\//i.test(u)) return u.replace(/^\w+:\/\//, 'mqtts://');
  if (/^(tcp|mqtt):\/\//i.test(u)) return u.replace(/^\w+:\/\//, 'mqtt://');
  return u ? 'wss://' + u.replace(/^\/+/, '') : '';
}
// Ask Arlo (again) where its event server is. Done whenever we have no address or the connection isn't up.
async function refreshMqttUrl() {
  try {
    const sess = await api('GET', '/hmsweb/users/session/v3');
    if (sess && sess.mqttUrl) { const a = arloData(); const n = normMqtt(sess.mqttUrl); if (n && n !== a.mqttUrl) { a.mqttUrl = n; store.save(); log('[arlo] event server: ' + n); return true; } }
  } catch (e) { /* keep what we have */ }
  return false;
}

function ymd(d) { return String(d.getFullYear()) + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2); } // (the day it is here: in London it is still yesterday all morning, and then what was recorded this morning wasn't asked for)

// The hub signs itself back in with the saved email and password (this tablet is trusted by Arlo, so no code is asked).
// Done before the sign-in runs out, and straight away if it was lost. A code request or a block just leaves things as they were.
// Arlo's sign-ins last two hours. After two thirds of that a new one is fetched, but only while Arlo lets this tablet in without a code.
function renewDue() {
  const a = arloData(), life = a.tokenEnd > (a.tokenAt || 0) ? a.tokenEnd - a.tokenAt : 2 * 3600e3;
  return !!a.cred && !a.trustDuds && Date.now() - (a.tokenAt || 0) > life * 2 / 3;
}
const CODE_MS = Number(process.env.HUB_ARLO_CODE_MS || 4000);
let nextRenew = 0; // when a routine renewal may next be tried
// The hub reads the emailed code itself, so it may ask for one whenever it's signed out, however often it restarts: again after half an
// hour. Only when that doesn't get it in (no code found in Gmail, or refused) does it wait longer each time, so the inbox doesn't fill up.
const CODE_GAPS = [0.5, 2, 12, 24]; // hours
function mayAsk() { const a = arloData(); if (a.codeFix !== 2) { a.codeFix = 2; a.codeAt = 0; a.codeBad = 0; store.save(); } return Date.now() - (a.codeAt || 0) > CODE_GAPS[Math.min(3, a.codeBad || 0)] * 3600e3; }
let nextTry = 0, tries = 0, relogging = null, starting = false, byHandAt = 0, lastBack = 0, lastFail = null, lastHow = null, testedAt = 0, againAt = 0;
// Everyone who notices the sign-in is gone (the regular check, a live picture) shares one try. force: asked for in Settings.
// ask: a person tapped for it, so a code email is fine.
function relogin(why, force, ask) {
  const a = arloData();
  if (relogging) return relogging;
  const early = why === 'renewing'; // the present sign-in still works: never bother anyone with a code for this
  if (!a.cred || (!force && Date.now() < (early ? nextRenew : nextTry))) return Promise.resolve(false);
  if (a.factorAuthCode && Date.now() - byHandAt < 5 * 60000) return Promise.resolve(false); // someone is typing the code in right now
  if (early) nextRenew = Date.now() + 3600e3; else nextTry = Date.now() + (GAPS[tries++] || 60) * 60000;
  relogging = signBackIn(why, early, ask).then((ok) => {
    relogging = null;
    if (ok) { tries = 0; lastBack = Date.now(); lastFail = null; }
    events.emit('account'); // the screens show whether Arlo is signed in
    return ok;
  });
  setTimeout(() => { if (relogging) events.emit('account'); }, 1500).unref(); // taking a moment: the screens say so
  return relogging;
}
const GAPS = [3, 10, 20, 40]; // minutes between tries, then every hour
async function signBackIn(why, early, ask) {
  const a = arloData(), began = Date.now(), byHand = () => byHandAt >= began;
  const keep = { token: a.token, tokenAt: a.tokenAt, userId: a.userId };
  let ok = false;
  try {
    const pw = Buffer.from(a.cred.pw, 'base64').toString('utf8');
    const r = await adapter.login({ email: a.cred.email, password: pw }, { keep: true, noCode: early || !(ask || mayAsk()) });
    if (r && r.step === 'done') { log('[arlo] signed in again by itself (' + why + ')'); ok = true; lastHow = 'free'; }
    else if (r && r.step === 'untrusted') { if (!early) lastFail = 'Arlo wants a code from an email, and the hub won\'t fill your inbox with them. It tries again later by itself.'; log('[arlo] not signed in again (' + why + '): Arlo wants a code, and none was asked for'); }
    else {
      log('[arlo] sign-in again needs a code; reading it from Gmail');
      let stage = null;
      const tried = new Set(); // a code Arlo refuses (an older email) isn't the end: the next one may be right
      const read = async (rounds) => {
        for (let i = 0; i < rounds && adapter.fetchCode && !ok && !byHand(); i++) {
          await sleep(i ? CODE_MS * 2 : CODE_MS);
          const code = await adapter.fetchCode(began - 20000, tried).catch((e) => { log('[arlo] reading the code from Gmail failed: ' + e.message); stage = 'Reading the code from Gmail failed: ' + e.message; return null; });
          if (!code || tried.has(code) || byHand()) continue;
          tried.add(code);
          try { await adapter.verify(code); log('[arlo] signed in again with the emailed code'); ok = true; lastHow = 'code'; }
          catch (e) { stage = 'The hub typed in the code, but Arlo said: ' + e.message; log('[arlo] code refused: ' + e.message); if (e.blocked || tried.size >= 4) break; }
        }
      };
      await read(r.known ? 6 : 14);
      if (!ok && r.known && !early && !byHand()) { // the short way didn't work: the ordinary one, with a fresh code
        const again = await adapter.login({ email: a.cred.email, password: pw }, { keep: true, byEmail: true });
        if (again && again.step === 'done') ok = true; else await read(14);
      }
      if (!ok && !early && !byHand()) { a.codeBad = (a.codeBad || 0) + 1; lastFail = stage || adapter.codeNote || 'Arlo wants a code from an email, and the hub couldn\'t find one in Gmail.'; log('[arlo] no code found in Gmail; leaving it'); }
    }
  } catch (e) { if ((a.codeAt || 0) >= began) a.codeBad = (a.codeBad || 0) + 1; lastFail = e.message; log('[arlo] sign-in again failed: ' + e.message); if (e.message === WRONG_PASSWORD) nextTry = Date.now() + 6 * 3600e3; }
  if (byHand()) return !!arloData().token; // someone signed in by hand meanwhile: theirs counts, leave it alone
  const b = arloData();
  if (!b.token && keep.token) { b.token = keep.token; b.tokenAt = keep.tokenAt; b.userId = keep.userId; }
  b.factorAuthCode = null; b.pendingToken = null; b.pendingCred = null; store.save();
  return ok;
}

const adapter = module.exports = {
  name: 'arlo',
  normMqtt,
  label: 'Arlo',
  account: true,
  autoCode: true, // the hub reads the emailed code from Gmail itself (see server.js)
  minRefreshMs: 60000,
  appPackage: 'com.arlo.app',
  loginFields: [
    { key: 'email', label: 'Arlo account email', type: 'email' },
    { key: 'password', label: 'Arlo password', type: 'password' },
  ],
  help: 'Arm or disarm your Arlo cameras here. Live video is on the Cameras page.',

  isConnected() { return !!arloData().token; },
  canSignIn() { return !!arloData().cred; },
  codeGoesTo() { const c = arloData().cred; return c ? String(c.email).toLowerCase() : ''; },
  signInNote() { const a = arloData(); return { auto: !!a.cred, trying: !!relogging, back: lastBack || null, how: lastHow, fail: lastFail, trusted: a.trusted == null ? null : a.trusted, duds: a.trustDuds || 0 }; },
  // Settings → "Test signing back in": really does it, with the saved email and password. The present sign-in is kept if it fails.
  async testSignIn() {
    if (!arloData().cred) throw new Error('The hub has no saved Arlo password yet. Tap "Sign in to Arlo again" once.');
    if (Date.now() - testedAt < 60000) throw new Error('Wait a minute between tests, so Arlo doesn\'t block the hub.');
    testedAt = Date.now();
    if (!await relogin('test', true)) throw new Error(lastFail || 'Arlo didn\'t let the hub in.');
  },

  // "Sign back in" on the Cameras page: one tap, with the saved password; a code email is read by the hub itself.
  async signInAgain() {
    if (!arloData().cred) throw new Error('The hub has no saved Arlo password yet.');
    if (relogging) await relogging;
    if (againAt && Date.now() - againAt < 60000) throw new Error('Just tried that. Wait a minute, so Arlo doesn\'t block the hub.');
    againAt = Date.now();
    if (!await relogin('asked for', true, true)) throw new Error(lastFail || 'Arlo didn\'t let the hub in.');
  },

  async login(fields, opts) {
    const f = fields || {};
    if (!f.email || !f.password) throw new Error('Enter your Arlo email and password');
    const a = arloData();
    if (!(opts && opts.keep)) { a.token = null; byHandAt = Date.now(); a.factorAuthCode = null; }
    a.pendingToken = null;
    a.pendingCred = { email: String(f.email).trim(), pw: b64(f.password) };
    await warmUp();
    let data;
    starting = true;
    try {
      data = await auth('POST', '/api/auth', { email: String(f.email).trim(), password: b64(f.password), language: 'en', EnvSource: 'prod' });
    } catch (e) {
      // Arlo itself answered and said no: the email or password is wrong.
      if (!e.blocked && (e.code === 400 || e.code === 401 || /password|credential|email|incorrect|invalid/i.test(e.message))) throw new Error(WRONG_PASSWORD);
      throw e;
    } finally { starting = false; }
    const t = data.accessToken || data;
    const mfaOff = /DISABLED|NONE/i.test(String(t.MFA_State || data.MFA_State || '')) || t.mfa === false;
    if (t.authCompleted || data.authCompleted || mfaOff) { saveToken(data); return Object.assign({ step: 'done' }, { device: await finishLogin() }); }

    a.pendingToken = t.token; a.userId = t.userId; store.save();
    const begin = (factorId, factorType) => auth('POST', '/api/startAuth', { factorId, factorType, userId: a.userId });
    // Is this tablet already trusted? Then no code is needed. If that turned out not to be so last time, it's not tried again until
    // Arlo has been asked to remember the tablet anew: each such try sends a code email. After three in a row that didn't help: once a day.
    if (a.trustFix !== 1) { a.trustFix = 1; a.trustDud = false; a.trustDuds = 0; const all = trustCookies(); if (all.length > 1) dropTrust(all[all.length - 1]); }
    if (!(opts && opts.byEmail) && !a.trustDud && ((a.trustDuds || 0) < 3 || Date.now() - (a.trustDudAt || 0) > 24 * 3600e3)) {
      const f = await auth('POST', '/api/getFactorId', { factorType: 'BROWSER', factorData: '', userId: a.userId }).catch(() => null); // refused: not trusted yet
      if (f && f.factorId) {
        const st = await begin(f.factorId, 'BROWSER').catch((e) => { log('[arlo] known browser, but: ' + e.message); return null; });
        if (st && (st.accessToken || st.token)) { a.trusted = true; a.trustDuds = 0; saveToken(st); return { step: 'done', device: await finishLogin() }; }
        a.trustDud = true; a.trustDuds = (a.trustDuds || 0) + 1; a.trustDudAt = Date.now(); a.trusted = false;
        log('[arlo] ' + dropTrust() + ' cookie(s) that no longer count put away'); store.save();
        log('[arlo] Arlo knows this tablet but still wants a code (' + Object.keys(st || {}).join(',') + ')');
        // It has sent a code for this very sign-in: use that one, even if none was wanted. Asking again would send a second, and only one of them works.
        if (st && st.factorAuthCode) { a.codeAt = Date.now(); a.factorAuthCode = st.factorAuthCode; store.save(); return { step: 'code', known: true, message: 'Arlo has sent a security code to your email. Enter it here.' }; }
      }
    }
    if (opts && opts.noCode) { a.trusted = false; return { step: 'untrusted' }; }
    const factors = await auth('GET', '/api/getFactors?data=' + Math.floor(Date.now() / 1000));
    const items = (factors && factors.items) || [];
    const pick = items.find((x) => /EMAIL/i.test(x.factorType)) || items.find((x) => /SMS/i.test(x.factorType)) || items[0];
    if (!pick) throw new Error('Arlo asked for a security code but offered no way to send one');
    a.factorLabel = (pick.factorType || '').toLowerCase() === 'sms' ? 'your phone' : 'your email';
    a.codeAt = Date.now();
    const start = await begin(pick.factorId, 'BROWSER');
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

  // Sign-in handed over by a real browser (Arlo's login blocks the hub, but not Chrome). The Arlo website's own
  // session token is sent here by the one-tap link on /arlo-link; we check it and carry on as if we had logged in.
  async importSession(token, userId) {
    token = String(token || '').trim();
    if (token.length < 20 || /\s/.test(token)) throw new Error('That is not an Arlo session');
    const a = arloData();
    a.token = token; a.pendingToken = null; a.factorAuthCode = null; a.tokenAt = Date.now(); a.tokenEnd = tokenExpiry(token);
    a.userId = userId ? String(userId) : a.userId;
    store.save();
    try {
      await api('GET', '/hmsweb/v2/users/devices?t=' + Date.now());
      if (!a.userId) {
        const sess = await api('GET', '/hmsweb/users/session/v3');
        a.userId = sess && sess.userId; store.save();
      }
    } catch (e) { a.token = null; store.save(); throw new Error('Arlo didn\'t accept that session: ' + e.message); }
    return finishLogin();
  },

  disconnect() {
    const a = arloData();
    a.token = null; a.pendingToken = null; a.factorAuthCode = null;
    a.cookies = {}; a.cred = null; // asked for: don't sign itself back in
    stopEvents(); clearInterval(listTimer); listTimer = null; clearTimeout(listRetry); noList = null; weekDone = false;
    store.save();
  },

  debug() {
    const a = arloData();
    return { hasToken: !!a.token, hasLogin: !!a.cred, tokenAgeMin: a.tokenAt ? Math.round((Date.now() - a.tokenAt) / 60000) : null,
      helper: tlsfetch.available(), arch: process.arch, gmailReader: !!adapter.fetchCode, list: noList ? { failed: noList.n, why: noList.why } : gotAt ? new Date(gotAt).toISOString().slice(11, 19) : null, events: mq.status, eventError: mq.error, recent };
  },
  events,
  // Why the newest recordings aren't here, when Arlo hasn't given its list for three minutes: { out: signed out }, or null when all is well.
  listNote() { return arloData().cred || arloData().token ? (noList && Date.now() - noList.since > 180000 ? { out: noList.out && !arloData().token, since: noList.since } : null) : null; },
  eventStatus() { return { status: mq.status, error: mq.error }; },
  _test: { handleMessage, reset() { nextTry = 0; tries = 0; nextRenew = 0; arloData().codeAt = 1; arloData().codeBad = 0; testedAt = 0; againAt = 0; coolUntil = 0; } },

  async refresh(dev) {
    if (dev.parentId) return;
    if (!arloData().token) await relogin('lost');
    else if (authFails) await relogin('refused'); // a live picture found out first
    else if (renewDue()) await relogin('renewing');
    if (!arloData().token) { dev.needs = 'account'; return; }
    const a = arloData();
    let devices;
    try {
      devices = await api('GET', '/hmsweb/v2/users/devices?t=' + Date.now());
    } catch (e) {
      // Signed out: sign back in now, and carry on as if nothing happened.
      if (e.loggedOut && await relogin('refused')) devices = await api('GET', '/hmsweb/v2/users/devices?t=' + Date.now());
      else { if (e.loggedOut && !arloData().token) dev.needs = 'account'; throw e; }
    }
    dev.needs = null;
    const children = [];
    // When each camera last recorded (motion), from the last two days of the library.
    const lastMotion = {};
    keepAsking(); const lib = await library().catch(() => []);
    for (const rec of lib || []) {
      const t = Number(rec.utcCreatedDate || rec.localCreatedDate || 0);
      if (rec.deviceId && t > (lastMotion[rec.deviceId] || 0)) lastMotion[rec.deviceId] = t;
    }
    for (const d of devices || []) {
      const type = String(d.deviceType || '').toLowerCase();
      if (!/camera|doorbell|arloq|arloqs/.test(type)) continue;
      const props = d.properties || {};
      const id = hubId(d.deviceId);
      mq.deviceIds.set(String(d.deviceId), id);
      if (d.uniqueId) mq.deviceIds.set(String(d.uniqueId), id);
      if (d.presignedLastImageUrl) images.set(id, Object.assign(images.get(id) || {}, { url: d.presignedLastImageUrl }));
      const doorbell = /doorbell/.test(type) || /^AVD|^AAD/i.test(String(d.modelId || ''));
      children.push({
        id, adapter: 'arlo', kind: 'camera', parentId: dev.id, name: d.deviceName || (doorbell ? 'Doorbell' : 'Arlo camera'),
        caps: doorbell ? ['snapshot', 'app', 'live', 'doorbell'] : ['snapshot', 'app', 'live'],
        config: { deviceId: d.deviceId, parentId: d.parentId || d.deviceId, xCloudId: d.xCloudId || '' },
        info: { model: d.modelId, cloud: true, battery: true, doorbell },
        state: {
          hasPicture: !!d.presignedLastImageUrl, battery: props.batteryLevel !== undefined ? props.batteryLevel : null, signal: typeof props.signalStrength === 'number' ? props.signalStrength : null,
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
          config: Object.assign({ locationId: l.locationId }, m && m.revision ? { revision: m.revision } : {}),
          info: { model: 'Arlo', modes: MODES }, state: { mode, modeName: MODES[mode] || (mode ? 'Custom mode' : 'Unknown'), on: !!mode && mode !== 'standby' },
        });
      }
    }
    dev.state = { cameras: children.filter((c) => c.kind === 'camera').length, events: mq.status, eventCount: mq.count, eventError: mq.error };
    if (!a.mqttUrl || mq.status !== 'connected') {
      const changed = await refreshMqttUrl();
      if (changed && mq.client && mq.status !== 'connected') stopEvents(); // reconnect to the new address
    }
    try { connectEvents(devices); keepListening(devices); } catch (e) { mq.error = e.message; }
    dev.state.events = mq.status; dev.state.eventError = mq.error; // (as it is now: the first look after a restart said "off" while it was connecting)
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
    throw new Error('Arlo cameras can only be viewed here.');
  },

  // Ask Arlo's cloud to start a live stream; it answers with an RTSP(S) address that ffmpeg reads.
  // Battery cameras only stream on request, and Arlo stops the stream after a few minutes (core/live.js restarts it).
  async liveSource(dev) {
    const a = arloData();
    const c = dev.config || {};
    if (!c.deviceId) throw new Error('Refresh Arlo first');
    const body = {
      to: c.parentId, from: a.userId + '_web', resource: 'cameras/' + c.deviceId, action: 'set', responseUrl: '', publishResponse: true,
      transId: 'web!' + crypto.randomBytes(4).toString('hex') + '!' + Date.now(), properties: { activityState: 'startUserStream', cameraId: c.deviceId },
    };
    const ask = () => api('POST', '/hmsweb/users/devices/startStream', body, { xcloudId: c.xCloudId || '' });
    const r = await ask().catch(async (e) => {
      if ((e.loggedOut || authFails) && await relogin('refused')) return ask(); // signed out: back in, and on with the picture
      throw e;
    });
    const url = r && r.url;
    if (!url) {
      log('[arlo] startStream gave no address for ' + (dev.name || c.deviceId) + ': ' + JSON.stringify(r || null).slice(0, 300));
      throw new Error('Arlo didn\'t start the stream (the camera may be asleep or offline)');
    }
    return { url: url.replace(/^rtsp:\/\//i, 'rtsps://') };
  },

  // Why an address is taking so long.
  liveWhy: () => (relogging ? 'Arlo is signing the hub back in' : null),

  // Tell a camera that sends nothing to stop whatever it is doing, then give it a moment. A camera still busy with an earlier viewing
  // gives an address but no picture. Never throws.
  async liveReset(dev) {
    const a = arloData(), c = dev.config || {}, to = c.parentId || c.deviceId;
    if (!to || !a.token) return;
    try {
      await api('POST', '/hmsweb/users/devices/notify/' + to, {
        action: 'set', resource: 'cameras/' + c.deviceId, publishResponse: true, properties: { activityState: 'idle' },
        to, from: a.userId + '_web', transId: 'web!' + crypto.randomBytes(4).toString('hex') + '!' + Date.now(),
      }, { xcloudId: c.xCloudId || '' });
      await sleep(Number(process.env.HUB_ARLO_REST_MS || 2000));
    } catch (e) { log('[arlo] ' + (dev.name || c.deviceId) + ' would not let go: ' + e.message); }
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
