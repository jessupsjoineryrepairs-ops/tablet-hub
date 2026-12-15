'use strict';
// Dyson fans and purifiers (Pure Cool, Pure Cool Link, Hot+Cool, Humidify+Cool), controlled locally over MQTT
// on the home Wi-Fi. No Dyson account is needed: the fan's own "Wi-Fi password" (the product key on the
// sticker under the filter cover or in the manual) is the login. Only a hash of it is kept, not the password.
// The fan must already be set up on Wi-Fi with the MyDyson app. Found through mDNS (_dyson_mqtt._tcp).

const crypto = require('crypto');
const store = require('../core/store');

const PORT = Number(process.env.HUB_DYSON_PORT || 1883);
const LINK_TYPES = ['455', '469', '475']; // older "Link" models use different setting names
const MODELS = {
  '358': 'Pure Humidify+Cool', '358K': 'Pure Humidify+Cool', '358E': 'Pure Humidify+Cool', '438': 'Pure Cool Tower', '438E': 'Pure Cool Tower',
  '455': 'Pure Hot+Cool Link', '469': 'Pure Cool Link Desk', '475': 'Pure Cool Link', '520': 'Pure Cool Desk', '527': 'Pure Hot+Cool', '527E': 'Pure Hot+Cool',
  '664': 'Purifier Big+Quiet', '739': 'Purifier Cool', '705': 'Purifier Hot+Cool',
};
const plain = (m) => { const e = new Error(m); e.plain = true; return e; };

// The fan's MQTT password is the base64 of the SHA-512 of the Wi-Fi password on its sticker.
function mqttPassword(wifiPassword) {
  return crypto.createHash('sha512').update(String(wifiPassword).trim()).digest('base64');
}

// "475_ABC-AU-XYZ1234A" (mDNS instance name) -> { type: '475', serial: 'ABC-AU-XYZ1234A' }
function parseName(name) {
  const m = /^([0-9]{3}[A-Z]?)_([A-Z0-9]{3}-[A-Z]{2,3}-[A-Z0-9]{8})/i.exec(String(name || ''));
  if (m) return { type: m[1].toUpperCase(), serial: m[2].toUpperCase() };
  const s = /^DYSON-([A-Z0-9]{3}-[A-Z]{2,3}-[A-Z0-9]{8})-([0-9]{3}[A-Z]?)/i.exec(String(name || ''));
  return s ? { type: s[2].toUpperCase(), serial: s[1].toUpperCase() } : null;
}

// Vala's room: use the one that already exists, or add it, so the fan lands in her room by itself.
function valaRoom() {
  const db = store.load();
  db.rooms = Array.isArray(db.rooms) ? db.rooms : [];
  const have = db.rooms.find((r) => /vala/i.test(r));
  if (have) return have;
  db.rooms.push('Vala\'s room');
  store.save();
  return 'Vala\'s room';
}

function deviceFrom(ip, port, type, serial) {
  return {
    id: 'dyson-' + serial.toLowerCase(), adapter: 'dyson', kind: 'fan', ip, port: PORT || port, name: 'Dyson fan', room: valaRoom(),
    caps: ['onoff', 'fan'], config: { type, serial }, info: { model: 'Dyson ' + (MODELS[type] || type), serial, link: LINK_TYPES.includes(type) },
    needs: 'credentials', state: {},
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

// ---------- MQTT (a short connection per request: the fan only allows a few at once) ----------
function withFan(dev, fn, timeout) {
  const cfg = dev.config || {};
  if (!cfg.mqttPass) { dev.needs = 'credentials'; return Promise.reject(Object.assign(new Error('needs credentials'), { needsCredentials: true })); }
  const mqtt = require('mqtt');
  return new Promise((resolve, reject) => {
    let done = false;
    const client = mqtt.connect('mqtt://' + dev.ip + ':' + (dev.port || PORT), {
      username: cfg.serial, password: cfg.mqttPass, protocolVersion: 3, protocolId: 'MQIsdp', reconnectPeriod: 0, connectTimeout: 6000,
      clientId: 'hub_' + crypto.randomBytes(4).toString('hex'),
    });
    const finish = (err, val) => {
      if (done) return; done = true; clearTimeout(timer);
      try { client.end(true); } catch (e) { /* closed */ }
      if (err) reject(err); else resolve(val);
    };
    const timer = setTimeout(() => finish(plain('The Dyson fan didn\'t answer. Check it is plugged in and on the Wi-Fi.')), timeout || 8000);
    client.on('error', (e) => {
      if (/not authori|bad user|identifier rejected|refused: not/i.test(e.message)) {
        finish(Object.assign(plain('The Dyson fan didn\'t accept that Wi-Fi password. Check the product key on its sticker.'), { needsCredentials: true }));
      } else finish(plain('Can\'t reach the Dyson fan (' + e.message + ')'));
    });
    client.on('connect', () => fn(client, finish));
  });
}

const topic = (dev, t) => dev.config.type + '/' + dev.config.serial + '/' + t;

function readState(dev) {
  return withFan(dev, (client, finish) => {
    client.on('message', (t, buf) => {
      let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
      if (m.msg === 'CURRENT-STATE' || m.msg === 'STATE-CHANGE') finish(null, m);
    });
    client.subscribe(topic(dev, 'status/current'), () => {
      client.publish(topic(dev, 'command'), JSON.stringify({ msg: 'REQUEST-CURRENT-STATE', time: new Date().toISOString() }));
    });
  });
}

function sendCommand(dev, data) {
  return withFan(dev, (client, finish) => {
    const body = { msg: 'STATE-SET', time: new Date().toISOString(), 'mode-reason': 'LAPP', data };
    client.publish(topic(dev, 'command'), JSON.stringify(body), { qos: 1 }, (err) => finish(err || null));
  });
}

module.exports = {
  name: 'dyson',
  label: 'Dyson',
  mdnsServices: ['_dyson_mqtt._tcp.local'],
  help: 'Enter the Wi-Fi password printed on the Dyson\'s sticker (under the filter cover, or in the manual). It is not your home Wi-Fi password. The fan needs to be set up on your Wi-Fi with the MyDyson app first.',
  fields: [{ key: 'password', label: 'Dyson Wi-Fi password (from its sticker)', type: 'password' }],
  refreshWhileUnpaired: false,

  fromMdns(svc) {
    const p = parseName(svc.name) || parseName(svc.instance) || parseName((svc.txt && (svc.txt.serial || svc.txt.name)) || '');
    if (!p) return null;
    return deviceFrom(svc.ip, svc.port, p.type, p.serial);
  },

  async refresh(dev) {
    try {
      const m = await readState(dev);
      dev.state = Object.assign({}, dev.state, parseState(m, !!dev.info.link));
      dev.needs = null;
    } catch (e) {
      if (e.needsCredentials) { dev.needs = 'credentials'; dev.error = null; return; }
      throw e;
    }
  },

  async action(dev, action, value) {
    if (action === 'credentials') {
      const pw = String((value || {}).password || '').trim();
      if (!pw) throw plain('Enter the Wi-Fi password from the Dyson\'s sticker.');
      const probe = Object.assign({}, dev, { config: Object.assign({}, dev.config, { mqttPass: mqttPassword(pw) }) });
      const m = await readState(probe).catch((e) => { dev.needs = 'credentials'; throw e; }); // throws if it doesn't accept it
      dev.config.mqttPass = probe.config.mqttPass;
      dev.state = Object.assign({}, dev.state, parseState(m, !!dev.info.link));
      dev.needs = null;
      return;
    }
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

  _test: { mqttPassword, parseName, buildCommand, parseState },
};
