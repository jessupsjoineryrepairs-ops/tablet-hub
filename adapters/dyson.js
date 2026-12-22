'use strict';
// Dyson fans and purifiers (Pure Cool, Hot+Cool, Humidify+Cool, Purifier Big+Quiet...), controlled locally over MQTT
// on the home Wi-Fi. Sign in once with the Dyson (MyDyson app) account: Dyson emails a one-time code, and the hub
// fetches each fan's local key from the account, then talks to the fan directly. The account password is only used
// for that sign-in and is never saved. Fans are found through mDNS (_dyson_mqtt._tcp).

const crypto = require('crypto');
const store = require('../core/store');
const net = require('../core/net');

const API = process.env.HUB_DYSON_API || 'https://appapi.cp.dyson.com';
const COUNTRIES = (process.env.HUB_DYSON_COUNTRY || 'NZ,AU,GB').split(',');
const ACCOUNT_ID = 'dyson-account';
const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)); // Dyson's fixed key for the local-broker credentials
let pending = null; // set at sign-in; also remembers which country's Dyson service answered
let country = null;
// // { email, password, challengeId }: kept in memory only, between the two sign-in steps

function dysonData() {
  const db = store.load();
  db.dyson = db.dyson || { keys: {} };
  db.dyson.keys = db.dyson.keys || {};
  return db.dyson;
}
function safeJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }
async function call(method, path, body, token) {
  // Its own name: since October 2026 Dyson's website turns away the code step for anything calling itself "android client".
  const headers = { Accept: 'application/json', 'User-Agent': 'WallTabletHub/1.0' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await net.request(method, API + path, { body, timeout: 15000, headers });
  const j = safeJson(r.body);
  if (r.status < 200 || r.status >= 300) {
    const msg = (j && (j.message || j.Message || j.error)) || '';
    if (r.status === 401 || r.status === 403) throw Object.assign(plain('Dyson said "' + (msg || 'not accepted') + '" (code ' + r.status + '). Check the email, password, code and country.'), { badCode: true });
    if (r.status === 429) throw plain('Dyson is turning away sign-ins for now (code 429). Leave it for a day before trying again: each try makes it longer. Or use the Wi-Fi sticker on the fan, which needs no sign-in.');
    throw Object.assign(plain('Dyson said: ' + (msg || r.status)), { badCode: r.status === 400 });
  }
  return j || {};
}
// Dyson's service only listens to someone who has asked for this first.
const hello = () => call('GET', '/v1/provisioningservice/application/Android/version').catch(() => null);
const where = (c) => '?country=' + encodeURIComponent(c) + '&culture=en-' + encodeURIComponent(c);

// The sticker on the fan (or its manual) with the fan's own Wi-Fi name and password: the key is made from those, so no account is needed.
// "DYSON-AB1-AU-ABC1234D-475" -> { serial, type, pass }
function fromSticker(name, password) {
  const m = /^(?:DYSON-)?([A-Z0-9]{3}-[A-Z]{2,3}-[A-Z0-9]{8,})-([0-9]{3}[A-Z]?)$/.exec(String(name || '').toUpperCase().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ''));
  if (!m) throw plain('That isn\'t the name on the sticker. It looks like DYSON-AB1-AU-ABC1234D-475. It is the fan\'s own Wi-Fi name, not your home Wi-Fi.');
  if (!String(password || '').trim()) throw plain('Type the Wi-Fi password from the fan\'s sticker too (not your home Wi-Fi password).');
  return { serial: m[1], type: m[2] === '455A' ? '455' : m[2], pass: crypto.createHash('sha512').update(String(password).trim(), 'utf8').digest('base64') };
}
// The fan's local password: AES-256-CBC (zero IV) of {"serial":…,"apPasswordHash":…}, base64.
function decryptCredentials(b64) {
  const d = crypto.createDecipheriv('aes-256-cbc', KEY, Buffer.alloc(16));
  const out = Buffer.concat([d.update(Buffer.from(String(b64), 'base64')), d.final()]).toString('utf8');
  const j = JSON.parse(out);
  if (!j.apPasswordHash) throw new Error('no key');
  return j.apPasswordHash;
}
async function manifest(token) {
  let list;
  try { list = await call('GET', '/v3/manifest', null, token); } catch (e) { list = await call('GET', '/v2/provisioningservice/manifest', null, token); }
  return Array.isArray(list) ? list : (list.devices || []);
}

const PORT = Number(process.env.HUB_DYSON_PORT || 1883);
const LINK_TYPES = ['455', '469', '475']; // older "Link" models use different setting names
const MODELS = {
  '358': 'Pure Humidify+Cool', '358K': 'Pure Humidify+Cool', '358E': 'Pure Humidify+Cool', '438': 'Pure Cool Tower', '438E': 'Pure Cool Tower',
  '455': 'Pure Hot+Cool Link', '469': 'Pure Cool Link Desk', '475': 'Pure Cool Link', '520': 'Pure Cool Desk', '527': 'Pure Hot+Cool', '527E': 'Pure Hot+Cool',
  '664': 'Purifier Big+Quiet', '739': 'Purifier Cool', '705': 'Purifier Hot+Cool',
};
const plain = (m) => { const e = new Error(m); e.plain = true; return e; };

// "475_ABC-AU-XYZ1234A" (mDNS instance name) -> { type: '475', serial: 'ABC-AU-XYZ1234A' }
function parseName(name) {
  const m = /^([0-9]{3}[A-Z]?)_([A-Z0-9]{3}-[A-Z]{2,3}-[A-Z0-9]{8})/i.exec(String(name || ''));
  if (m) return { type: m[1].toUpperCase(), serial: m[2].toUpperCase() };
  const s = /^DYSON-([A-Z0-9]{3}-[A-Z]{2,3}-[A-Z0-9]{8})-([0-9]{3}[A-Z]?)/i.exec(String(name || ''));
  return s ? { type: s[2].toUpperCase(), serial: s[1].toUpperCase() } : null;
}

// Valour's Room: use the one that exists, or make it (renaming an older "Vala's room"), so the fan lands there by itself.
const ROOM = 'Valour\'s Room';
function valaRoom() {
  const db = store.load();
  db.rooms = Array.isArray(db.rooms) ? db.rooms : [];
  const have = db.rooms.find((r) => /valour/i.test(r));
  if (have) return have;
  const old = db.rooms.findIndex((r) => /^vala\W*s room$/i.test(r));
  if (old >= 0) {
    const was = db.rooms[old];
    db.rooms[old] = ROOM;
    for (const d of Object.values(db.devices || {})) if (d && d.room === was) d.room = ROOM;
  } else db.rooms.push(ROOM);
  store.save();
  return ROOM;
}

function deviceFrom(ip, port, type, serial) {
  return {
    id: 'dyson-' + serial.toLowerCase(), adapter: 'dyson', kind: 'fan', ip, port: PORT || port, name: 'Dyson', room: valaRoom(),
    caps: ['onoff', 'fan'], config: { type, serial }, info: { model: 'Dyson ' + (MODELS[type] || type), serial, link: LINK_TYPES.includes(type) },
    needs: 'account', state: {},
  };
}

// ---------- state <-> Dyson's settings ----------
const speedNum = (v) => { const n = parseInt(v, 10); return isFinite(n) ? n : null; };
const speedStr = (n) => String(Math.max(1, Math.min(10, Math.round(n)))).padStart(4, '0');
const pick = (v) => (Array.isArray(v) ? v[v.length - 1] : v); // CURRENT-STATE gives [old,new] pairs on STATE-CHANGE

function parseState(msg, link) {
  const ps = msg['product-state'] || {};
  const g = (k) => (ps[k] === undefined ? undefined : pick(ps[k]));
  const fpwr = g('fpwr'), fmod = g('fmod'), fnsp = g('fnsp'), auto = g('auto');
  const on = link ? (fmod === 'FAN' || fmod === 'AUTO') : (fpwr === 'ON' || (g('fnst') === 'FAN' && fpwr !== 'OFF'));
  const isAuto = link ? fmod === 'AUTO' : auto === 'ON';
  return { on, auto: isAuto, speed: fnsp === 'AUTO' ? null : speedNum(fnsp), oscillating: g('oson') === 'ON', nightMode: g('nmod') === 'ON' };
}

function buildCommand(dev, action, value) {
  const link = !!(dev.info && dev.info.link);
  const data = {};
  const on = (b) => (b ? 'ON' : 'OFF');
  if (action === 'power') {
    if (link) data.fmod = value ? 'FAN' : 'OFF'; else data.fpwr = on(!!value);
  } else if (action === 'fan') {
    const v = value || {};
    if (v.speed != null && v.speed !== 'auto') {
      const n = Number(v.speed);
      if (!(n >= 1 && n <= 10)) throw plain('Fan speed is 1 to 10');
      data.fnsp = speedStr(n);
      if (link) data.fmod = 'FAN'; else { data.fpwr = 'ON'; data.auto = 'OFF'; }
    }
    if (v.auto != null || v.speed === 'auto') {
      const a = v.speed === 'auto' ? true : !!v.auto;
      if (link) data.fmod = a ? 'AUTO' : 'FAN'; else { data.auto = on(a); if (a) data.fpwr = 'ON'; }
    }
    if (v.oscillate != null) data.oson = on(!!v.oscillate);
    if (v.night != null) data.nmod = on(!!v.night);
    if (!Object.keys(data).length) throw plain('Nothing to change');
  } else throw new Error('Unknown action ' + action);
  return data;
}

// Ways of presenting the login. The fan's access list can depend on the client id as well as the user name.
const VARIANTS = [
  { user: (s) => s, client: () => null },
  { user: (s) => s, client: (s) => s },
  { user: (s) => s.toLowerCase(), client: () => null },
  { user: (s) => s, client: () => 'dyson_hub' },
  { user: (s) => s, client: () => null, pass: (p) => crypto.createHash('sha512').update(p).digest('base64') }, // hashed once more
];

// ---------- MQTT (a short connection per request: the fan only allows a few at once) ----------
function withFan(dev, fn, timeout, proto) {
  const cfg = dev.config || {};
  proto = proto || cfg.proto || 3;
  if (!cfg.mqttPass) { dev.needs = 'account'; return Promise.reject(Object.assign(new Error('needs account'), { needsAccount: true })); }
  const mqtt = require('mqtt');
  return new Promise((resolve, reject) => {
    let done = false, stage = 'connecting';
    const seen = [], granted = [];
    const client = mqtt.connect('mqtt://' + dev.ip + ':' + (dev.port || PORT), {
      username: (VARIANTS[cfg.variant || 0] || VARIANTS[0]).user(cfg.serial), password: ((VARIANTS[cfg.variant || 0] || VARIANTS[0]).pass || ((p) => p))(cfg.mqttPass), protocolVersion: proto, protocolId: proto === 3 ? 'MQIsdp' : 'MQTT', reconnectPeriod: 0, connectTimeout: 6000,
      clientId: (VARIANTS[cfg.variant || 0] || VARIANTS[0]).client(cfg.serial) || 'hub_' + crypto.randomBytes(4).toString('hex'),
    });
    const finish = (err, val) => {
      if (done) return; done = true; clearTimeout(timer);
      // Say goodbye properly: some fans keep a dropped connection open, and after a few of those let nobody in until they are unplugged.
      try { client.end(false); setTimeout(() => { try { client.end(true); } catch (e) { /* closed */ } }, 800).unref(); } catch (e) { /* closed */ }
      if (err) reject(err); else resolve(val);
    };
    const timer = setTimeout(() => finish(plain('The Dyson fan didn\'t answer. Check it is plugged in and on the Wi-Fi. (' + dev.ip + ':' + (dev.port || PORT) + ', stopped at: ' + stage + (granted.length ? ', subscribed ' + granted.join(' ') : '') + (seen.length ? ', heard ' + seen.slice(0, 5).join(' ') : ', heard nothing') + ', topic ' + (cfg.type || '?') + '/' + (cfg.serial || '?') + ')')), timeout || 8000);
    client.on('error', (e) => {
      if (/not authori|bad user|identifier rejected|refused: not/i.test(e.message)) {
        finish(Object.assign(plain('The Dyson fan didn\'t accept that Wi-Fi password. Sign in to Dyson again in Settings.'), { needsAccount: true, raw: e.message, proto }));
      } else finish(plain('Can\'t reach the Dyson fan (' + e.message + ')'));
    });
    client.on('message', (t, buf) => { if (seen.length < 8) seen.push(t + '=' + String(buf).slice(0, 60).replace(/\s+/g, '')); });
    client.on('packetreceive', (pk) => { if (pk.cmd === 'suback') granted.push(JSON.stringify(pk.granted)); });
    client.on('connect', () => { stage = 'connected, waiting for the fan\'s reply'; fn(client, finish); });
  });
}

// Older fans speak MQTT 3.1, newer ones may want 3.1.1: if one is refused, try the other and remember which worked.
async function withFanAuto(dev, fn, timeout) {
  const first = (dev.config || {}).proto || 3, second = first === 3 ? 4 : 3;
  try {
    const r = await withFan(dev, fn, timeout, first);
    return r;
  } catch (e) {
    if (!e.needsAccount || !e.raw) throw e;
    const r = await withFan(dev, fn, timeout, second).catch((e2) => { e2.raw = (e.raw || '') + ' / ' + (e2.raw || ''); throw e2; });
    dev.config = Object.assign({}, dev.config, { proto: second });
    return r;
  }
}

const topic = (dev, t) => dev.config.type + '/' + dev.config.serial + '/' + t;

// One connection to each fan stays open once it is known how to talk to it, so a tap works at once.
const links = new Map(); // serial -> { client, sig, ready, wait }
function closeLink(serial) {
  const l = links.get(serial);
  if (!l) return;
  links.delete(serial);
  l.wait.splice(0).forEach((w) => w.no(plain('Lost the Dyson fan')));
  try { l.client.end(false); setTimeout(() => { try { l.client.end(true); } catch (e) { /* closed */ } }, 800).unref(); } catch (e) { /* closed */ }
}
function openLink(dev) {
  const cfg = dev.config, v = VARIANTS[cfg.variant || 0] || VARIANTS[0], proto = cfg.proto || 3;
  const sig = [dev.ip, dev.port, cfg.mqttPass, cfg.variant, proto, cfg.type].join('|'), had = links.get(cfg.serial);
  if (had && had.sig === sig) return had;
  closeLink(cfg.serial);
  const client = require('mqtt').connect('mqtt://' + dev.ip + ':' + (dev.port || PORT), {
    username: v.user(cfg.serial), password: (v.pass || ((p) => p))(cfg.mqttPass), protocolVersion: proto, protocolId: proto === 3 ? 'MQIsdp' : 'MQTT',
    reconnectPeriod: 0, connectTimeout: 5000, keepalive: 30, clientId: v.client(cfg.serial) || 'hub_' + crypto.randomBytes(4).toString('hex'),
  });
  const l = { client, sig, wait: [] };
  l.ready = new Promise((ok, no) => {
    client.on('connect', () => client.subscribe(cfg.type + '/' + cfg.serial + '/status/current', { qos: 0 }, (e) => (e ? no(e) : ok())));
    client.on('error', no); client.on('close', () => no(new Error('closed')));
  });
  l.ready.catch(() => {});
  client.on('close', () => { if (links.get(cfg.serial) === l) closeLink(cfg.serial); }); // the next look opens a new one
  client.on('message', (t, buf) => {
    let j; try { j = JSON.parse(buf.toString()); } catch (e) { return; }
    if (j.msg === 'CURRENT-STATE' || j.msg === 'STATE-CHANGE') l.wait.splice(0).forEach((w) => w.ok(j));
  });
  links.set(cfg.serial, l);
  return l;
}
const within = (p, ms) => { let t; return Promise.race([p, new Promise((ok, no) => { t = setTimeout(() => no(plain('The Dyson fan didn\'t answer.')), ms); })]).finally(() => clearTimeout(t)); };
async function askLink(dev) {
  const l = openLink(dev);
  await within(l.ready, 5000);
  const answer = new Promise((ok, no) => l.wait.push({ ok, no }));
  l.client.publish(topic(dev, 'command'), JSON.stringify({ msg: 'REQUEST-CURRENT-STATE', time: new Date().toISOString() }), { qos: 0 });
  return within(answer, 4500);
}

// Which topic root a fan uses (its model code: 438, 438E, 438K...) isn't always what we guessed, and the fan drops the
// connection if we ask for a topic it doesn't own. So try one root per connection, the likely one first, and remember
// the root the fan actually answers on.
async function readState(dev) {
  const cfg = dev.config || {};
  if (cfg.typeFound) { try { return await askLink(dev); } catch (e) { closeLink(cfg.serial); } } // else: the slower, careful way below
  const roots = [cfg.type, '438', '438E', '438K', '438M', '520', '527'].filter((r, i, l) => r && l.indexOf(r) === i).slice(0, cfg.typeFound ? 1 : 5);
  const tried = [];
  for (const root of roots) {
    const attempt = Object.assign({}, dev, { config: Object.assign({}, cfg, { type: root }) });
    try {
      const m = await withFanAuto(attempt, (client, finish) => {
        client.on('message', (t, buf) => {
          let j; try { j = JSON.parse(buf.toString()); } catch (e) { return; }
          if (j.msg === 'CURRENT-STATE' || j.msg === 'STATE-CHANGE') finish(null, j);
        });
        const ask = JSON.stringify({ msg: 'REQUEST-CURRENT-STATE', time: new Date().toISOString() });
        client.subscribe(root + '/' + cfg.serial + '/status/current', { qos: 0 }, (err) => {
          if (err) return finish(plain('subscribe refused'));
          client.publish(root + '/' + cfg.serial + '/command', ask, { qos: 0 });
        });
      }, 4500);
      dev.config = Object.assign({}, dev.config, { type: root, typeFound: true, proto: attempt.config.proto || (dev.config || {}).proto });
      dev.info = Object.assign({}, dev.info, { link: LINK_TYPES.includes(root) });
      return m;
    } catch (e) {
      tried.push(root + ': ' + (e.needsAccount ? 'login refused (' + e.raw + ')' : '') + String(e.message).replace(/^(The Dyson fan didn't answer\.|Can't reach the Dyson fan) ?/, '').slice(0, 90));
    }
  }
  // Every subscribe was refused: perhaps it is the way we log in. Try the other variants on the likely root.
  if (tried.length && tried.every((t) => /subscribe refused|login refused/.test(t)) && !cfg.variantFound) {
    for (let v = 1; v < VARIANTS.length; v++) {
      const attempt = Object.assign({}, dev, { config: Object.assign({}, cfg, { variant: v, type: roots[0] }) });
      try {
        const m = await withFanAuto(attempt, (client, finish) => {
          client.on('message', (t, buf) => { let j; try { j = JSON.parse(buf.toString()); } catch (e) { return; } if (j.msg === 'CURRENT-STATE' || j.msg === 'STATE-CHANGE') finish(null, j); });
          const ask = JSON.stringify({ msg: 'REQUEST-CURRENT-STATE', time: new Date().toISOString() });
          client.subscribe(roots[0] + '/' + cfg.serial + '/status/current', { qos: 0 }, (err) => { if (err) return finish(plain('subscribe refused')); client.publish(roots[0] + '/' + cfg.serial + '/command', ask, { qos: 0 }); });
        }, 4500);
        dev.config = Object.assign({}, dev.config, { variant: v, variantFound: true, type: roots[0], typeFound: true });
        return m;
      } catch (e) {
        tried.push('login variant ' + v + ': ' + String(e.raw || e.message).slice(0, 60));
      }
    }
  }
  // Nothing worked: find out what this fan does let us listen to, once an hour, and keep the answer in info.diag.
  if (Date.now() - ((dev.info || {}).diagAt || 0) > 3600000) {
    dev.info = Object.assign({}, dev.info, { diagAt: Date.now(), diag: await diagnose(dev) });
  }
  if (tried.every((t) => /login refused/.test(t))) throw Object.assign(plain('The Dyson fan refused the login'), { needsAccount: true, raw: tried.join(' | ') });
  throw plain('The Dyson fan didn\'t reply (' + dev.ip + ':' + (dev.port || PORT) + '; tried ' + tried.join(' | ') + ')');
}

// One connection per pattern: what does the fan say to this subscribe, and what does it publish if it says yes?
async function diagnose(dev) {
  const serial = (dev.config || {}).serial;
  const patterns = ['#', '+/+/status/current', serial + '/#', '+/' + serial + '/#', '+/' + serial + '/status/current'];
  const out = [];
  for (const pat of patterns) {
    try {
      const r = await withFanAuto(dev, (client, finish) => {
        const seen = [];
        client.on('message', (t, buf) => { if (seen.length < 4) seen.push(t + '=' + String(buf).slice(0, 40).replace(/\s+/g, '')); });
        client.subscribe(pat, { qos: 0 }, (err, granted) => {
          if (err) return finish(null, 'refused');
          setTimeout(() => finish(null, 'ok' + (seen.length ? ' heard ' + seen.join(' ') : ', heard nothing')), 2500);
        });
      }, 6000);
      out.push(pat + ' -> ' + r);
    } catch (e) { out.push(pat + ' -> ' + String(e.message).slice(0, 50)); }
  }
  return out.join(' | ');
}

async function sendCommand(dev, data) {
  if (dev.config.typeFound) {
    try {
      const l = openLink(dev);
      await within(l.ready, 5000);
      const body = JSON.stringify({ msg: 'STATE-SET', time: new Date().toISOString(), 'mode-reason': 'LAPP', data });
      return await within(new Promise((ok, no) => l.client.publish(topic(dev, 'command'), body, { qos: 1 }, (e) => (e ? no(e) : ok()))), 4000);
    } catch (e) { closeLink(dev.config.serial); } // once more, on a connection of its own (a setting sent twice does no harm)
  }
  return withFanAuto(dev, (client, finish) => {
    const body = { msg: 'STATE-SET', time: new Date().toISOString(), 'mode-reason': 'LAPP', data };
    client.publish(topic(dev, 'command'), JSON.stringify(body), { qos: 1 }, (err) => finish(err || null));
  });
}

module.exports = {
  name: 'dyson',
  label: 'Dyson',
  account: true,
  keepDevicesOnDisconnect: true,
  autoCode: true, // the hub reads the emailed code from Gmail itself (see server.js)
  scanAfterLogin: true,
  mdnsServices: ['_dyson_mqtt._tcp.local'],
  refreshWhileUnpaired: true,
  help: 'Two ways; fill in one. 1: the account you use in the MyDyson app. Dyson then emails a code. 2: the Wi-Fi sticker on the fan or in its manual (most fans from before 2021), with no sign-in at all. The fan must already be on your Wi-Fi. After this the hub talks straight to the fan; passwords aren\'t saved.',
  loginFields: [{ key: 'email', label: 'MyDyson account email', type: 'email' }, { key: 'password', label: 'MyDyson account password', type: 'password' }, { key: 'country', label: 'Country of the account, 2 letters (optional, e.g. NZ)', type: 'text' },
    { key: 'stickerName', label: 'OR from the fan\'s sticker: Wi-Fi name (DYSON-…)', type: 'text' }, { key: 'stickerPass', label: 'Wi-Fi password on the fan\'s sticker', type: 'text' }],

  isConnected() { return Object.keys(dysonData().keys).length > 0; },

  async login(fields) {
    if (fields && (fields.stickerName || fields.stickerPass)) {
      const k = fromSticker(fields.stickerName, fields.stickerPass);
      closeLink(k.serial);
      dysonData().keys[k.serial] = { pass: k.pass, type: k.type, root: null, model: null, name: null, sticker: true };
      store.save(); valaRoom();
      return { step: 'done', device: { id: ACCOUNT_ID, adapter: 'dyson', kind: 'bridge', name: 'Dyson', caps: [], info: { model: 'Dyson sticker' }, needs: null } };
    }
    const email = String((fields && fields.email) || '').trim(), password = String((fields && fields.password) || '');
    if (!email || !password) throw plain('Enter the email and password for your MyDyson account');
    // Dyson keeps accounts per country: ask NZ first, then the neighbours, until one knows this email.
    const typed = fields && fields.country ? String(fields.country).trim().toUpperCase() : null;
    // Once a country has worked, use only that one: asking several countries in a row can get the email throttled.
    const known = Object.keys(dysonData().keys).length ? dysonData().country : null; // (older versions kept a country before it had really worked)
    const tries = (typed ? [typed] : known ? [known] : COUNTRIES).filter((c, i, l) => c && l.indexOf(c) === i);
    let r = null, lastErr = null, nobody = 0;
    pending = null;
    await hello();
    for (const c of tries) {
      try {
        const who = await call('POST', '/v3/userregistration/email/userstatus' + where(c), { email }).catch(() => null);
        if (who && /unregistered|not.?found/i.test(String(who.accountStatus || ''))) { nobody++; continue; }
        r = await call('POST', '/v3/userregistration/email/auth' + where(c), { email });
        country = c; break;
      } catch (e) { lastErr = e; if (!/accept|authenticate/i.test(e.message)) throw e; }
    }
    if (!r && nobody === tries.length) { delete dysonData().country; store.save(); throw plain('Dyson has no account for ' + email + ' in ' + tries.join(', ') + '. Check the email in the MyDyson app, and type the account\'s country below.'); }
    if (!r) throw lastErr || plain('Dyson didn\'t send a code.');
    if (!r.challengeId) throw plain('Dyson didn\'t send a code. Check the email address.');
    pending = { email, password, challengeId: r.challengeId };
    return { step: 'code', message: 'Dyson has emailed a code to ' + email + '. Enter it here.' };
  },

  async verify(code) {
    if (!pending) throw plain('Start again: enter your email and password first');
    const p = pending;
    await hello();
    const r = await call('POST', '/v3/userregistration/email/verify' + where(country || COUNTRIES[0]), { email: p.email, password: p.password, otpCode: String(code || '').trim(), challengeId: p.challengeId });
    if (!r.token) throw Object.assign(plain('Dyson didn\'t accept the code.'), { badCode: true });
    dysonData().country = country; store.save(); // only once it really worked: a wrong one would be used for every try after
    const keys = {};
    for (const d of await manifest(r.token)) {
      const serial = d.serialNumber || d.Serial || d.serial;
      const enc = ((d.connectedConfiguration || d.ConnectedConfiguration || {}).mqtt || (d.connectedConfiguration || d.ConnectedConfiguration || {}).MQTT || {});
      const cred = enc.localBrokerCredentials || enc.LocalBrokerCredentials;
      if (!serial || !cred) continue;
      try { keys[String(serial).toUpperCase()] = { pass: decryptCredentials(cred), root: enc.mqttRootTopicLevel || enc.MqttRootTopicLevel || null, model: d.model || d.Model || null, name: d.name || d.Name || null, type: d.productType || d.ProductType || null }; } catch (e) { /* not a fan we can use */ }
    }
    pending = null;
    valaRoom(); // make the room now, so it's there even before the fan is found
    if (!Object.keys(keys).length) throw plain('That account has no Dyson fans the hub can control. Is the fan added in the MyDyson app?');
    dysonData().keys = Object.assign({}, dysonData().keys, keys);
    for (const serial of Object.keys(keys)) closeLink(serial);
    store.save();
    return { id: ACCOUNT_ID, adapter: 'dyson', kind: 'bridge', name: 'Dyson', caps: [], info: { model: 'Dyson account' }, needs: null };
  },

  disconnect() {
    for (const serial of [...links.keys()]) closeLink(serial);
    pending = null; dysonData().keys = {}; store.save();
  },

  fromMdns(svc) {
    const p = parseName(svc.name) || parseName(svc.instance) || parseName((svc.txt && (svc.txt.serial || svc.txt.name)) || '');
    if (!p) return null;
    return deviceFrom(svc.ip, svc.port, p.type, p.serial);
  },

  // Fans that don't announce themselves by mDNS: knock on port 1883 and see which stored key it accepts.
  probePorts: [1883],
  async probe(ip, port) {
    const keys = dysonData().keys;
    for (const serial of Object.keys(keys)) {
      const type = keys[serial].type || (/^[A-Z0-9]{3}-/.test(serial) ? '438' : '438');
      const dev = { ip, port, config: { type, serial, mqttPass: keys[serial].pass }, info: {} };
      try {
        await withFan(dev, (client, finish) => finish(null, true), 4000);
      } catch (e) { continue; }
      const d = deviceFrom(ip, port, String(type), serial);
      return d;
    }
    return null;
  },

  async refresh(dev) {
    if (dev.kind === 'bridge') { valaRoom(); return; }
    const k = dysonData().keys[String((dev.config || {}).serial || '').toUpperCase()];
    if (k) {
      dev.config = Object.assign({}, dev.config, { mqttPass: k.pass });
      // The Dyson account knows the model exactly; the fan's network name can be ambiguous. The topics start with it.
      if (k.root && !dev.config.typeFound && String(k.root) !== String(dev.config.type)) { dev.config.type = String(k.root); dev.info = Object.assign({}, dev.info, { link: LINK_TYPES.includes(String(k.root)) }); }
      else if (!dev.config.typeFound && k.type && String(k.type) !== String(dev.config.type)) { dev.config.type = String(k.type); dev.info = Object.assign({}, dev.info, { link: LINK_TYPES.includes(String(k.type)) }); }
      // Earlier versions called it "Dyson fan" or used the name from the Dyson app ("Master bedroom"): it is just "Dyson".
      if (dev.name === k.name || dev.name === 'Dyson fan') dev.name = 'Dyson';
      if (dev.defaultName === k.name || dev.defaultName === 'Dyson fan') dev.defaultName = 'Dyson';
    }
    else { dev.config = Object.assign({}, dev.config, { mqttPass: null }); }
    if (!dev.config.mqttPass) { dev.needs = 'account'; return; }
    try {
      const m = await readState(dev);
      dev.state = Object.assign({}, dev.state, parseState(m, !!dev.info.link));
      dev.needs = null;
    } catch (e) {
      dev.info = Object.assign({}, dev.info, { lastError: e.message }); // the tile shortens long errors; this keeps all of it
      if (e.needsAccount) {
        dev.needs = 'account'; dev.error = null;
        if (e.raw) dev.info = Object.assign({}, dev.info, { lastError: e.raw }); // so it can be diagnosed from /api/state
        return;
      }
      throw e;
    }
    if (dev.info && dev.info.lastError) dev.info = Object.assign({}, dev.info, { lastError: null });
  },

  async action(dev, action, value) {
    if (!(dev.config || {}).mqttPass) throw plain('Sign in to Dyson first (Settings → Dyson).');
    const data = buildCommand(dev, action, value);
    await sendCommand(dev, data);
    // Show the change straight away; the registry reads the real state back afterwards.
    const st = dev.state = Object.assign({}, dev.state);
    if (action === 'power') st.on = !!value;
    else {
      const v = value || {};
      if (v.speed != null && v.speed !== 'auto') { st.speed = Number(v.speed); st.auto = false; st.on = true; }
      if (v.auto != null || v.speed === 'auto') { st.auto = v.speed === 'auto' ? true : !!v.auto; if (st.auto) st.on = true; }
      if (v.oscillate != null) st.oscillating = !!v.oscillate;
      if (v.night != null) st.nightMode = !!v.night;
    }
  },

  _test: { parseName, buildCommand, parseState, decryptCredentials, fromSticker, links },
};
