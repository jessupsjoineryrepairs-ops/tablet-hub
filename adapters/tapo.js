'use strict';
// TP-Link Tapo plugs, bulbs, light strips and switches, and newer Kasa devices.
// They are found with a UDP broadcast on port 20002 and controlled locally over the
// "KLAP" protocol, which needs your Tapo / TP-Link account email and password.
// Those are only used here on the tablet to make a login key; they are never sent anywhere.
// Tapo cameras found this way are handed to the camera adapter (they use a camera account).

const crypto = require('crypto');
const net = require('../core/net');
const store = require('../core/store');
const stripFx = require('./tapo-effects'), official = require('./tapo-official'), along = require('./tapo-along'), tempo = require('../core/tempo'), E = require('../public/effects.js');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

const DISCOVERY_PORT = Number(process.env.HUB_TAPO_DISCOVERY_PORT || 20002);
// Fixed discovery request used by TP-Link's own apps.
const DISCOVERY_QUERY = Buffer.from('020000010000000000000000463cb5d3', 'hex');

const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const sha1 = (b) => crypto.createHash('sha1').update(b).digest();
const md5 = (b) => crypto.createHash('md5').update(b).digest();
const cat = (...a) => Buffer.concat(a.map((x) => (Buffer.isBuffer(x) ? x : Buffer.from(x))));

// Login keys. v2 is used by Tapo ("SMART.*") devices, v1 by newer Kasa ("IOT.*") devices.
function authHashes(email, password) {
  return {
    v1: md5(cat(md5(email), md5(password))).toString('hex'),
    v2: sha256(cat(sha1(email), sha1(password))).toString('hex'),
  };
}
// Devices that were never set up in the app accept these.
const BLANK = authHashes('', '');
const KASA_DEFAULT = authHashes('kasa@tp-link.net', 'kasaSetup');

function savedKeys() {
  const t = store.load().settings.tplink;
  return t && t.v1 ? t : null;
}

// ---------- KLAP session ----------
const sessions = new Map(); // ip -> session

function url(dev, path) { return 'http://' + dev.ip + ':' + (dev.port || 80) + path; }

async function handshake(dev, keys) {
  const local = crypto.randomBytes(16);
  const r1 = await net.request('POST', url(dev, '/app/handshake1'), { body: local, raw: true, headers: { 'Content-Type': 'application/octet-stream' } });
  if (r1.status !== 200 || r1.body.length < 48) throw new Error('Tapo handshake failed (' + r1.status + ')');
  const cookie = String((r1.headers['set-cookie'] || [''])[0]).split(';')[0];
  const remote = r1.body.slice(0, 16), serverHash = r1.body.slice(16, 48);
  const prefer = dev.config.lv === 1 ? ['v1', 'v2'] : ['v2', 'v1'];
  const candidates = [];
  for (const k of [keys, BLANK, KASA_DEFAULT].filter(Boolean)) for (const v of prefer) candidates.push(Buffer.from(k[v], 'hex'));
  const auth = candidates.find((a) => sha256(cat(local, remote, a)).equals(serverHash));
  if (!auth) {
    const err = new Error(keys ? 'Your Tapo email or password was not accepted by this device.' : 'Enter your Tapo app email and password.');
    err.needsCredentials = true;
    throw err;
  }
  const r2 = await net.request('POST', url(dev, '/app/handshake2'), {
    body: sha256(cat(remote, local, auth)), raw: true, headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream' },
  });
  if (r2.status !== 200) throw new Error('Tapo handshake step 2 failed (' + r2.status + ')');
  const ivFull = sha256(cat('iv', local, remote, auth));
  const s = {
    cookie, key: sha256(cat('lsk', local, remote, auth)).slice(0, 16), iv: ivFull.slice(0, 12),
    seq: ivFull.readInt32BE(28), sig: sha256(cat('ldk', local, remote, auth)).slice(0, 28),
    expires: Date.now() + 20 * 3600 * 1000,
  };
  sessions.set(dev.ip, s);
  return s;
}

function encrypt(s, plain) {
  s.seq = s.seq === 2147483647 ? -2147483648 : s.seq + 1;
  const seqBuf = Buffer.alloc(4);
  seqBuf.writeInt32BE(s.seq);
  const c = crypto.createCipheriv('aes-128-cbc', s.key, cat(s.iv, seqBuf));
  const ct = cat(c.update(plain), c.final());
  return { seq: s.seq, seqBuf, body: cat(sha256(cat(s.sig, seqBuf, ct)), ct) };
}
function decrypt(s, seqBuf, body) {
  const d = crypto.createDecipheriv('aes-128-cbc', s.key, cat(s.iv, seqBuf));
  return cat(d.update(body.slice(32)), d.final()).toString('utf8');
}

// One request at a time per device: the strip counts them, and refuses ones that arrive out of order (an effect while its state was being read).
const queue = new Map(); // ip -> the last request
function klapRequest(dev, obj) {
  const run = (queue.get(dev.ip) || Promise.resolve()).then(() => klapSend(dev, obj));
  queue.set(dev.ip, run.catch(() => null));
  return run;
}
// Send one JSON request over KLAP; logs in again if the session has expired.
async function klapSend(dev, obj, retry = true) {
  let s = sessions.get(dev.ip);
  if (!s || s.expires < Date.now()) s = await handshake(dev, savedKeys());
  const e = encrypt(s, JSON.stringify(obj));
  const r = await net.request('POST', url(dev, '/app/request?seq=' + e.seq), {
    body: e.body, raw: true, headers: { Cookie: s.cookie, 'Content-Type': 'application/octet-stream' },
  });
  if (r.status !== 200) {
    sessions.delete(dev.ip);
    if (retry) return klapSend(dev, obj, false);
    throw new Error('Tapo request failed (' + r.status + ')');
  }
  return JSON.parse(decrypt(s, e.seqBuf, r.body));
}

async function smart(dev, method, params) {
  const req = { method, request_time_milis: Date.now(), terminal_uuid: 'd2FsbC10YWJsZXQtaHViLTAwMQ==' };
  if (params) req.params = params;
  const r = await klapRequest(dev, req);
  if (r.error_code !== 0) throw Object.assign(new Error('Tapo error ' + r.error_code), { refused: true });
  return r.result || {};
}

// ---------- Device info ----------
function b64(s) { try { return Buffer.from(String(s || ''), 'base64').toString('utf8'); } catch (e) { return s; } }

const COOL = { hue: 215, saturation: 12, color_temp: 0 }; // white for one without a white of its own: a little blue takes the peach out of it
// A plain colour, as it wants it. "All the Tapo strips are sort of a peachy colour, they're not actual white" (29 December 2026): that is what
// red, green and blue together look like on them, so white is its own white.
function plain(dev, value) {
  const c = hexToRgb(value), x = rgbToHsv(c.r, c.g, c.b), k = require('../core/palette').kelvin(value), w = dev.info.whites;
  if (k && w && (w[1] > w[0] || k >= 6000)) return { device_on: true, color_temp: clamp(k, w[0], w[1]) };
  return Object.assign({ device_on: true, hue: Math.round(x.h) % 360, saturation: Math.max(1, Math.round(x.s * 100)), color_temp: 0 }, k >= 6000 ? COOL : {});
}
// "Whenever the new effect comes on, the strips flow from one end to the next, they're not changing at the same time when the Shapes do" (31 December 2026): a strip that runs an
// effect pushes the next one in from its end, light by light. So the whole of it goes to the new colours first, at once, and the effect starts from there.
// One that takes homemade effects (way b) gets the new colours side by side; any other its strongest colour.
const LAY = 250, strongest = (l) => l.reduce((a, c) => (c[1] * c[2] > a[1] * a[2] ? c : a));
async function lay(dev, body, run, bright) {
  if (run && dev.config.along === 'b') { try { await smart(dev, 'set_lighting_effect', along.still(E.strand(run, along.LIGHTS, 0), bright, 200)); return; } catch (e) { if (!e.refused) throw e; } }
  const c = strongest(body.sequence), to = [c[0] % 360, Math.max(1, c[1]), 100], off = Object.assign({}, official.payload(dev._fxKey || 'aurora', bright), { enable: 0 });
  for (const k of ['display_colors', 'sequence', 'init_states', 'backgrounds']) if (Array.isArray(off[k])) off[k] = off[k].map(() => to);
  await smart(dev, 'set_device_info', Object.assign({ hue: to[0], saturation: to[1], color_temp: 0 }, bright > 0 ? { brightness: clamp(bright, 1, 100) | 0 } : {})); // (first the colour, under the effect that still runs: so no older one shows)
  await smart(dev, 'set_lighting_effect', off);
}
const dimmed = (dev) => Math.max(1, Math.round(dev.config.paintBri * dev._level / 100));
function applyInfo(dev, i) {
  const st = { on: !!i.device_on };
  if (i.brightness !== undefined) st.brightness = dev.config && dev.config.paintBri != null ? dev.config.paintBri : i.brightness; // (while an effect plays on it, its own goes up and down)
  if (i.hue !== undefined && !i.color_temp && i.saturation) {
    const c = hsvToRgb(i.hue, i.saturation / 100, 1);
    st.color = rgbToHex(c.r, c.g, c.b);
  } else st.color = null;
  st.white = st.color ? null : require('../core/palette').white(i.color_temp);
  dev.state = Object.assign({}, dev.state, st);
  const caps = ['onoff'];
  if (i.brightness !== undefined) caps.push('brightness');
  // Some colour lights leave hue out while in white or effect mode: once a light has colour (or is a known colour model), keep it.
  if (i.hue !== undefined || i.saturation !== undefined || /^(L5[3-9]\d|L6[3-9]\d|L9[0-3]\d)/i.test(String(i.model || '')) || (dev.caps || []).includes('color')) caps.push('color');
  // LED strips run their own lighting effects (see tapo-effects.js); list them and say which is playing.
  if (i.lighting_effect !== undefined) {
    caps.push('effects');
    const le = i.lighting_effect || {};
    if (le.enable && le.brightness) dev.state.brightness = le.brightness;
    dev.state.effects = stripFx.LIST;
    // One of its own the hub knows: the tick goes there. Anything else ("other") was picked in the Tapo app.
    // One the hub sent it: known by its colours (it may be dressed as one of TP-Link's).
    const ran = dev.config && dev.config.ran, ours = le.enable && ran && (JSON.stringify(le.display_colors) === ran.is || Date.now() - (dev._fxAt || 0) < 10000) ? ran.value : null;
    let k = le.enable && !ours ? official.seen(le) : null;
    const seen = le.enable ? require('../core/palette').ofTapo(le) : null; // the strip lists its colours: true even for an effect picked in the Tapo app
    if (!k && !ours && dev._fxKey && Date.now() - (dev._fxAt || 0) < 10000) k = dev._fxKey; // just set; the strip may not report it yet
    else if (!le.enable) dev._fxKey = null;
    dev.state.effect = ours || (k ? 'strip:' + k : (le.enable ? 'tapo:other' : null));
    dev.state.along = (dev.config && dev.config.along) || null; // see tapo-along.js
    dev.state.palette = Date.now() - (dev._fxAt || 0) < 10000 ? null : seen;
    dev.state.effectName = le.enable && !k && !ours && le.name ? String(le.name).slice(0, 30) : null;
    if (le.enable) dev._plain = false;
    // In its own words, for Settings → Scenes → Edit: it can't be looked at from anywhere else when it doesn't do what it should.
    const says = [i.model, 'firmware ' + String(i.fw_ver || '?').split(' ')[0], le.enable ? 'effect ' + (le.name || le.id || '?') : 'no effect', 'hue ' + i.hue + ', saturation ' + i.saturation + ', white ' + (i.color_temp || 'off')].join(' · ');
    dev.info = Object.assign({}, dev.info, { strip: true, says });
  }
  dev.caps = caps;
  dev.kind = caps.length > 1 || /BULB|LIGHT/.test(dev.info.type || '') ? 'light' : 'plug';
  if (i.nickname) dev.defaultName = b64(i.nickname);
  const ct = i.color_temp_range; if (Array.isArray(ct) && ct[0] > 0 && ct[1] >= ct[0]) dev.info.whites = [ct[0], ct[1]]; // its own white, from warm to cool; many strips have just the one (9000 to 9000)
  dev.info = Object.assign({}, dev.info, { model: i.model || dev.info.model, firmware: i.fw_ver });
}

function fromDiscovery(r, address) {
  const type = r.device_type || '';
  const model = r.device_model || '';
  const ip = r.ip || address;
  const mac = String(r.mac || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  const schm = r.mgt_encrypt_schm || {};
  if (/IPCAMERA|DOORBELL/.test(type)) {
    return {
      id: 'camera-' + ip.replace(/\./g, '-'), adapter: 'camera', kind: 'camera', ip, name: 'Tapo camera ' + model.replace(/\(.*\)/, '').trim(),
      caps: ['snapshot'], info: { model, mac: r.mac },
    };
  }
  if (/HUB/.test(type)) return null; // Tapo hubs (H100/H200) are not supported yet; shown as "other"
  if (schm.encrypt_type && schm.encrypt_type !== 'KLAP') {
    return {
      id: 'tapo-' + mac, adapter: 'tapo', kind: 'plug', ip, name: 'Tapo ' + model, caps: [],
      info: { model, mac: r.mac, type, note: 'This device has old firmware. Update it in the Tapo app, then scan again.' },
      needs: 'update',
    };
  }
  return {
    id: 'tapo-' + mac, adapter: 'tapo', kind: /BULB|STRIP/i.test(type + model) || /^L\d/.test(model) ? 'light' : 'plug',
    ip, port: schm.http_port || 80, name: (/KASA|IOT/.test(type) ? 'Kasa ' : 'Tapo ') + model.replace(/\(.*\)/, '').trim(),
    caps: ['onoff'], info: { model, mac: r.mac, type },
    config: { lv: /^IOT\./.test(type) ? 1 : (schm.lv || 2), iot: /^IOT\./.test(type) },
  };
}

// The schedules made in the Tapo app live in the light itself and run without the hub. They can be read: shown on its page, so that nobody has to guess why it changed.
const OWN_MS = 20 * 60000;
async function ownTimes(dev) {
  if (Date.now() - (dev._ownAt || 0) < OWN_MS) return; dev._ownAt = Date.now();
  let r; try { r = await smart(dev, 'get_schedule_rules', { start_index: 0 }); } catch (e) { return; } // (not every light has them)
  const own = r.enable === false ? [] : (r.rule_list || []).filter((x) => x && x.enable && x.s_min >= 0 && x.s_min < 1440).slice(0, 12).map((x) => ({
    at: String(Math.floor(x.s_min / 60)).padStart(2, '0') + ':' + String(x.s_min % 60).padStart(2, '0'), on: !(x.desired_states && x.desired_states.on === false), sun: /sun/.test(x.s_type || '') || undefined, once: x.mode === 'once' || undefined }));
  if (JSON.stringify(own) !== JSON.stringify(dev.info.own || [])) dev.info = Object.assign({}, dev.info, { own });
}

module.exports = {
  name: 'tapo',
  colourTurnsOn: true, // a colour switches it on by itself
  // It showed something else, and the hub had nothing to do with it (core/registry.js).
  outside(dev, now) {
    const d = now || new Date(), m = d.getHours() * 60 + d.getMinutes(), mine = ((dev.info || {}).own || []).find((x) => { const a = Number(x.at.slice(0, 2)) * 60 + Number(x.at.slice(3)); return !x.sun && (m - a + 1440) % 1440 <= 3; });
    return mine ? 'its own schedule in the Tapo app (' + mine.at + ')' : 'not the hub: the Tapo app, a schedule there, or its own button';
  },
  label: 'TP-Link Tapo / Kasa',
  help: 'Enter the email and password you use in the Tapo (or Kasa) app. They are only used on this tablet, to make a login key, and are not saved as they are. All your Tapo devices use the same login.',
  fields: [{ key: 'username', label: 'Tapo app email', type: 'email' }, { key: 'password', label: 'Tapo app password', type: 'password' }],

  async discover(ctx) {
    const replies = await net.udpCollect({ targets: net.broadcastTargets(ctx.localIp), port: DISCOVERY_PORT, payload: DISCOVERY_QUERY, wait: 2500 });
    const found = new Map();
    for (const r of replies) {
      if (r.msg.length <= 16) continue;
      let j;
      try { j = JSON.parse(r.msg.slice(16).toString('utf8')); } catch (e) { continue; }
      const d = j && j.result && fromDiscovery(j.result, r.address);
      if (d && !found.has(d.id)) found.set(d.id, d);
    }
    return Array.from(found.values());
  },

  async refresh(dev) {
    if (dev.needs === 'update') return;
    try {
      if (dev.config.iot) {
        // Newer Kasa: the classic Kasa commands, carried over KLAP.
        const kasa = require('./kasa');
        const s = (await klapRequest(dev, { system: { get_sysinfo: {} } })).system.get_sysinfo;
        const me = kasa._test.sysinfoToDevices(dev.ip, s)[0];
        dev.state = Object.assign({}, dev.state, me.state);
        dev.caps = me.caps; dev.kind = me.kind;
        dev.config = Object.assign({}, dev.config, me.config);
        if (s.alias) dev.defaultName = s.alias;
      } else {
        const i = await smart(dev, 'get_device_info');
        applyInfo(dev, i);
        if (dev.kind === 'light') await ownTimes(dev);
        // Switched on somewhere else after an effect had left it dim: as bright as it was set.
        if (i.device_on && dev._painting === false && dev.config.paintBri != null) { await smart(dev, 'set_device_info', { brightness: dev.config.paintBri }); dev.config.paintBri = null; }
        if (/P110|P115|P125|KP125M/.test(dev.info.model || '')) {
          const p = await smart(dev, 'get_current_power').catch(() => null);
          if (p && p.current_power !== undefined) dev.state = Object.assign({}, dev.state, { power: p.current_power });
        }
      }
      dev.needs = null;
    } catch (e) {
      if (e.needsCredentials) { dev.needs = 'credentials'; dev.error = null; return; }
      throw e;
    }
  },
  refreshWhileUnpaired: true,
  effectPicture: (dev, id) => stripFx.picture(id),
  hubEffect: stripFx.hubEffect, // the hub's own effect to play when a strip refuses one of these

  speeds: (dev, value) => !!(dev.info || {}).strip && (!!official.of(value) || (along.runs(dev, value) && !along.runOf(value).still)), // (core/tempo.js)
  leads: true, // slower to answer than most: told first when lights change together (core/lightlists.js)
  runs: along.runs, paintsAlong: along.paints, // different colours along the strip, by itself or painted by the hub
  paints: true, // takes a colour with a brightness of its own (core/fx.js)
  async action(dev, action, value, ctx) {
    if (action === 'credentials') {
      const v = value || {};
      if (!v.username || !v.password) throw new Error('Enter both the email and the password.');
      const keys = authHashes(String(v.username).trim(), String(v.password));
      sessions.delete(dev.ip);
      await handshake(dev, keys); // throws if this device doesn't accept them
      const db = store.load();
      db.settings.tplink = { v1: keys.v1, v2: keys.v2, email: String(v.username).trim().replace(/^(.).*(@.*)$/, '$1…$2') };
      store.save();
      sessions.clear();
      dev.needs = null;
      return;
    }
    if (dev.config.iot) {
      let cmd;
      if (action === 'power') cmd = { system: { set_relay_state: { state: value ? 1 : 0 } } };
      else if (action === 'brightness') cmd = { 'smartlife.iot.dimmer': { set_brightness: { brightness: clamp(value, 1, 100) | 0 } } };
      else throw new Error('Unknown action ' + action);
      await klapRequest(dev, cmd);
      return;
    }
    if (action === 'tempo') { action = 'effect'; value = value.effect; } // the same one, sent with its new speed
    if (action !== 'brightness') clearTimeout(dev._fxCheck); // no looking again whether it plays the one before
    const turn = action === 'brightness' ? dev._turn : (dev._turn = (dev._turn || 0) + 1);
    // How bright it was set, put back after an effect that went up and down with it.
    const own = dev.config.paintBri, tidy = () => { dev._painting = false; if (own != null) { dev.config.paintBri = null; if (ctx) ctx.save(); } };
    if (action === 'effect') {
      const key = official.of(value), quick = tempo.of(dev, value), run = along.runs(dev, value) ? along.quicker(along.runOf(value), quick) : null;
      if (!dev.info.strip || !(key || run)) throw new Error('This light doesn\'t have that effect');
      const bright = own != null ? own : dev.state.brightness;
      if (!dev.state.on || own != null) await smart(dev, 'set_device_info', Object.assign({ device_on: true }, own != null ? { brightness: own } : {}));
      const other = dev.state.on && (dev.state.effect || dev._plain === false) && dev.state.effect !== String(value);
      tidy();
      const body = run ? along.payload(dev.config.along, run, bright) : official.payload(key, bright, quick);
      if (other && body.type === 'sequence') {
        await lay(dev, body, run, bright).catch((e) => { if (!e.refused) throw e; }); if (ctx && ctx.shown) ctx.shown();
        await new Promise((r) => setTimeout(r, LAY)); if (dev._turn !== turn) return { skipRefresh: true }; // (something else was asked for meanwhile)
      }
      try { await smart(dev, 'set_lighting_effect', body); } finally { dev.config.ran = run ? { value: String(value), is: JSON.stringify(body.display_colors) } : null; }
      dev._fxKey = key; dev._fxAt = Date.now(); dev._plain = false;
      // A strip can say yes and carry on as it was: look a moment later, and send it once more if so.
      clearTimeout(dev._fxCheck);
      if (run) {
        const mine = dev.config.ran, near = (a) => Array.isArray(a) && a.length === body.display_colors.length && a.every((c, i) => c.every((n, k) => Math.abs(n - body.display_colors[i][k]) < 4));
        dev._fxCheck = setTimeout(async () => {
          try {
            const i = await smart(dev, 'get_device_info'), le = i.lighting_effect || {};
            if (dev._turn !== turn || dev.config.ran !== mine || !i.device_on || (le.enable && near(le.display_colors))) return;
            console.warn('[tapo] ' + dev.name + ' is not playing ' + value + ' (it says: ' + (le.enable ? le.name || le.id : 'no effect') + '), sending it again');
            await smart(dev, 'set_lighting_effect', body);
          } catch (e) { /* the next look at the strip says what it plays */ }
        }, 2500);
      } else dev._fxCheck = setTimeout(async () => {
        try {
          const i = await smart(dev, 'get_device_info'), le = i.lighting_effect || {};
          if (dev._turn !== turn || dev._fxKey !== key || !i.device_on || (le.enable && official.seen(le) === key)) return;
          console.warn('[tapo] ' + dev.name + ' is not playing ' + key + ' (it says: ' + (le.enable ? le.name || le.id : 'no effect') + '), sending it again');
          await smart(dev, 'set_lighting_effect', official.payload(key, bright, quick));
        } catch (e) { /* the next look at the strip says what it plays */ }
      }, 2500);
      if (dev._fxCheck && dev._fxCheck.unref) dev._fxCheck.unref();
      if (ctx) ctx.save();
      dev.state = Object.assign({}, dev.state, { on: true, effect: String(value) });
      return { refreshLater: true };
    }
    // Which way this strip takes colours along it (found out by someone looking at it).
    if (action === 'along') {
      dev.config.along = along.WAYS.concat('none').includes(value) ? value : null;
      dev.state = Object.assign({}, dev.state, { along: dev.config.along });
      if (ctx) ctx.save();
      return { skipRefresh: true };
    }
    if (action === 'paint' && value.along) { // one still picture after the other; the strip's own brightness stays as it was set
      await smart(dev, 'set_lighting_effect', along.still(value.along, own != null ? own : dev.state.brightness, value.fade));
      if (!dev._rowSeen) { // the first time: did it really take that? One that says yes and shows nothing of it gets one colour at a time (core/mirror.js)
        const le = (await smart(dev, 'get_device_info').catch(() => ({}))).lighting_effect; if (le && !le.enable) throw Object.assign(new Error('It doesn\'t show colours along it'), { refused: true }); dev._rowSeen = !!le;
      }
      dev.config.ran = { value: value.of, is: '' }; dev._fxAt = Date.now(); dev._fxKey = null; dev._plain = false; dev.state.effect = value.of;
      return;
    }
    // A plain colour on a strip must switch its effect off first, or the effect keeps running over it.
    // Also when the hub doesn't know of one: a colour under a running effect doesn't show.
    if ((action === 'color' || action === 'paint') && dev.info.strip && (dev.state.effect || !dev._plain)) {
      // It wants the whole effect described, with enable 0: a short "off" is refused. Described in the colour that is coming, so no other one flashes by.
      const c = hexToRgb(action === 'paint' ? value.color : value), x = rgbToHsv(c.r, c.g, c.b), off = Object.assign(official.payload(dev._fxKey || 'aurora', 100), { enable: 0 }), to = [Math.round(x.h) % 360, Math.round(x.s * 100), 100], same = Object.assign({}, off);
      for (const k of ['display_colors', 'sequence', 'init_states', 'backgrounds']) if (Array.isArray(off[k])) same[k] = off[k].map(() => to);
      await smart(dev, 'set_lighting_effect', same).catch((e) => { if (!e.refused) throw e; return smart(dev, 'set_lighting_effect', off); }).catch((e) => { if (!e.refused) throw e; console.warn('[tapo] ' + dev.name + ' would not stop its effect: ' + e.message); });
      dev.state.effect = null; dev._fxKey = null; dev._plain = true; dev.config.ran = null;
    }
    // A colour of an effect the hub plays, with a brightness that is part of how bright the light is set.
    if (action === 'paint') {
      const c = hexToRgb(value.color), hsv = rgbToHsv(c.r, c.g, c.b);
      if (own == null) { dev.config.paintBri = dev.state.brightness || 100; if (ctx) ctx.save(); }
      dev._painting = true; dev._level = clamp(value.level, 1, 100);
      return smart(dev, 'set_device_info', { hue: Math.round(hsv.h) % 360, saturation: Math.max(1, Math.round(hsv.s * 100)), color_temp: 0, brightness: dimmed(dev) });
    }
    if (action === 'brightness' && dev._painting) {
      dev.config.paintBri = clamp(value, 1, 100) | 0;
      await smart(dev, 'set_device_info', { device_on: true, brightness: dimmed(dev) });
      return;
    }
    // Dimming while an effect plays: the effect has a brightness of its own.
    if (action === 'brightness' && dev.info.strip && dev.state.effect && dev.state.on) {
      try { await smart(dev, 'set_lighting_effect', { brightness: clamp(value, 1, 100) | 0, bAdjusted: true }); return; } catch (e) { if (!e.refused) throw e; }
    }
    let params;
    if (action === 'power') params = Object.assign({ device_on: !!value }, value && own != null ? { brightness: own } : {});
    else if (action === 'brightness') params = { device_on: true, brightness: clamp(value, 1, 100) | 0 };
    else if (action === 'color') {
      params = plain(dev, value);
      if (own != null) params.brightness = own;
    } else throw new Error('Unknown action ' + action);
    await smart(dev, 'set_device_info', params).catch((e) => { // its white refused: mixed, then
      if (!e.refused || !params.color_temp) throw e; return smart(dev, 'set_device_info', Object.assign(params, COOL));
    });
    if (action !== 'power' || value) tidy(); else dev._painting = false; // off: put right when it's switched on again
  },

  // Tapo hubs and any device that answered discovery but we couldn't use.
  _test: { plain, applyInfo, authHashes, encrypt, decrypt, fromDiscovery, sessions },
};
