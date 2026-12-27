'use strict';
// IP cameras that offer RTSP or an HTTP snapshot (Tapo, Reolink, Eufy with RTSP on,
// Hikvision, Dahua/Amcrest, most ONVIF cameras). The dashboard shows a still image that refreshes.
// Ring, Nest, Arlo, Blink and most doorbells only work through their own cloud apps.

const { spawn } = require('child_process');
const net = require('../core/net');
const ptz = require('../core/ptz');

const cache = new Map(); // id -> { at, jpeg }

function candidates(ip, user, pass) {
  const cred = user ? encodeURIComponent(user) + ':' + encodeURIComponent(pass || '') + '@' : '';
  const r = (path) => 'rtsp://' + cred + ip + ':554' + path;
  return [
    r('/stream2'), // Tapo (low-res stream: quicker)
    'http://' + ip + '/cgi-bin/api.cgi?cmd=Snap&channel=0&rs=hub&user=' + encodeURIComponent(user || '') + '&password=' + encodeURIComponent(pass || ''), // Reolink
    r('/h264Preview_01_sub'), // Reolink
    r('/live0'), // Eufy
    r('/Streaming/Channels/102'), // Hikvision
    r('/cam/realmonitor?channel=1&subtype=1'), // Dahua / Amcrest
    r('/onvif1'), r('/stream1'), r('/live'), r('/11'), r('/'),
  ];
}

function ffmpegFrame(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = spawn(process.env.HUB_FFMPEG || 'ffmpeg', ['-loglevel', 'error'].concat(/^rtsps?:/.test(url) ? ['-rtsp_transport', 'tcp'] : [], ['-i', url,
        '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '6', '-f', 'image2', '-vcodec', 'mjpeg', 'pipe:1']));
    } catch (e) { reject(e); return; }
    const out = [];
    let err = '';
    const t = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('Camera did not send a picture in time')); }, timeout);
    proc.stdout.on('data', (d) => out.push(d));
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('error', (e) => {
      clearTimeout(t);
      reject(e.code === 'ENOENT' ? new Error('ffmpeg is not installed. In Termux run: pkg install ffmpeg') : e);
    });
    proc.on('close', (code) => {
      clearTimeout(t);
      const buf = Buffer.concat(out);
      if (code === 0 && buf.length > 1000) resolve(buf);
      else reject(new Error(require('../core/live').refused(err) ? 'Wrong camera username or password' : 'No picture from this address'));
    });
  });
}

async function grab(url) {
  if (/^https?:/.test(url)) {
    const u = new URL(url);
    const opts = { raw: true, timeout: 6000 };
    if (u.username) { opts.auth = decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password); u.username = ''; u.password = ''; }
    const r = await net.request('GET', u.toString(), opts);
    if (r.status === 401) throw new Error('Wrong camera username or password');
    if (r.status !== 200 || !/image/.test(r.headers['content-type'] || '') || r.body.length < 1000) throw new Error('No picture from this address');
    return r.body;
  }
  return ffmpegFrame(url);
}

// The camera's small and full-size streams. Cameras usually offer both on different paths.
const STREAM_PAIRS = [
  ['/stream2', '/stream1'], // Tapo
  ['/h264Preview_01_sub', '/h264Preview_01_main'], // Reolink
  ['/Streaming/Channels/102', '/Streaming/Channels/101'], // Hikvision
  ['subtype=1', 'subtype=0'], // Dahua / Amcrest
];
function streamUrls(url) {
  for (const [sub, main] of STREAM_PAIRS) {
    if (url.includes(sub)) return { sub: url, main: url.replace(sub, main) };
    if (url.includes(main)) return { sub: url.replace(main, sub), main: url };
  }
  return { sub: url, main: url };
}
const canLive = (dev) => /^rtsps?:/i.test((dev.config && dev.config.url) || '');
function setCaps(dev) { dev.caps = (canLive(dev) ? ['snapshot', 'live'] : ['snapshot']).concat(dev.config.turn ? ['turn'] : []); }
const account = (dev) => { try { const u = new URL(dev.config.url); return { user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) }; } catch (e) { return {}; } };
// Does this camera turn? Asked until it answers, at most every 10 minutes, and again once a day.
async function askTurn(dev) {
  const a = account(dev);
  if (!a.user || Date.now() - (dev._turnAsked || 0) < (dev._turnKnown ? 86400000 : 600000)) return;
  dev._turnAsked = Date.now();
  try {
    const t = await ptz.find(dev.ip, a.user, a.pass, dev.config.onvifPort);
    dev._turnKnown = true;
    if (t) dev.config.turn = t; else delete dev.config.turn;
    dev.info = Object.assign({}, dev.info, { turnNote: t ? '' : 'This camera says it can\'t turn.' });
  } catch (e) {
    if (!dev.config.turn) dev.info = Object.assign({}, dev.info, { turnNote: 'Can\'t turn it yet: ' + (e.refused ? 'the camera refused the camera account' : 'the camera doesn\'t answer to turning') + '. In the Tapo app: Me → Tapo Lab → Third-Party Compatibility on.' });
    console.log('[camera] ' + dev.id + ' turning: ' + e.message);
  }
  setCaps(dev);
}

function hide(url) { return url.replace(/\/\/[^@/]*@/, '//***@').replace(/password=[^&]*/, 'password=***'); }

const macOf = (d) => String((d.info && d.info.mac) || '').toLowerCase().replace(/[^0-9a-f]/g, '');
// The router gave the camera a new address: keep its name, room and login, and go to the new one.
function moveTo(dev, ip) {
  if (!ip || dev.ip === ip) return;
  const old = dev.ip; dev.ip = ip;
  if (dev.config.url && old) dev.config.url = dev.config.url.replace(/^(\w+:\/\/(?:[^/]*@)?)([^/:?]+)/, (all, head, host) => (host === old ? head + ip : all));
  if (dev.config.turn) dev.config.turn.url = dev.config.turn.url.replace('//' + old + ':', '//' + ip + ':');
  if (dev.config.url) dev.info = Object.assign({}, dev.info, { stream: hide(dev.config.url) });
  cache.delete(dev.id);
  console.log('[camera] ' + dev.id + ' has moved to ' + ip);
}
// Not answering: ask the Wi-Fi where the camera with this one's own ID is now (Tapo cameras answer that). At most every 2 minutes.
// After half an hour without it, every 15 minutes.
async function lookFor(dev, ctx) {
  const mac = macOf(dev);
  if (Date.now() - (dev._looked || 0) < ((dev._looks || 0) > 15 ? 900000 : 120000)) return false;
  dev._looked = Date.now(); dev._looks = (dev._looks || 0) + 1;
  const list = mac ? await require('./tapo').discover({ localIp: await net.localIp() }).catch(() => []) : [];
  const me = list.find((d) => d.adapter === 'camera' && macOf(d) === mac), ip = (me && me.ip) || await searchFor(dev, ctx).catch(() => null);
  if (!ip || ip === dev.ip) return false;
  moveTo(dev, ip);
  if (ctx && ctx.all) for (const d of ctx.all()) if (d !== dev && d.adapter === 'camera' && d.ip === ip && !(d.config || {}).url) ctx.drop(d.id); // found as a new one in the meantime
  return true;
}
// Not every camera answers that, and one added by its address never told its ID: unplugged for a day it came back at another address and was never
// found again (27 December 2026). So: what the Wi-Fi's own list says, and otherwise every camera nobody here knows is asked who it is, with this one's account.
const plain = (m) => String(m || '').toLowerCase().replace(/[^0-9a-f]/g, '');
const wifiRows = (ctx) => [].concat(...((ctx && ctx.all) ? ctx.all() : []).filter((d) => d.adapter === 'eero').map((d) => (d.state && d.state.clients) || [])).filter((c) => c.connected && c.ip);
const modelOf = (t) => (/\b[a-z]{1,3}\d{2,4}[a-z]?\b/i.exec(String(t || '')) || [''])[0].toUpperCase();
async function searchFor(dev, ctx) {
  const rows = wifiRows(ctx), self = dev.config.self || {}, mine = self.wifi && rows.find((c) => plain(c.mac) === self.wifi);
  if (mine && mine.ip !== dev.ip) return mine.ip;
  const a = account(dev); if (!a.user) return null;
  const cams = (ctx && ctx.all ? ctx.all() : []).filter((d) => d !== dev && d.adapter === 'camera' && (d.config || {}).url), taken = new Set(cams.filter((d) => d.online !== false).map((d) => d.ip).concat(dev.ip));
  let ips = rows.map((c) => c.ip);
  if (!ips.length) { const base = String(await net.localIp() || dev.ip || '').split('.').slice(0, 3).join('.'); for (let i = 1; i < 255; i++) ips.push(base + '.' + i); }
  const port = dev.config.onvifPort || 2020, found = [];
  await net.pool([...new Set(ips)].filter((ip) => !taken.has(ip)), 32, async (ip) => {
    if (!await net.tcpOpen(ip, port, 1200)) return;
    const w = await ptz.whoIs(ip, a.user, a.pass, port).catch(() => null);
    if (w && !(w.serial && w.serial !== self.serial && cams.some((d) => (d.config.self || {}).serial === w.serial))) found.push(Object.assign({ ip }, w)); // (another one of ours that moved finds itself)
  });
  const one = (l) => (l.length === 1 ? l[0].ip : null);
  if (self.serial) return one(found.filter((w) => w.serial === self.serial));
  const model = modelOf(self.model) || modelOf((dev.info || {}).model) || modelOf(dev.defaultName), alike = model ? found.filter((w) => modelOf(w.model) === model) : [];
  if (alike.length) return one(alike);
  return !model && !cams.some((d) => d.online === false && !(d.config.self || {}).serial) ? one(found) : null; // nothing known about it: only when it can't be another one
}
// While it answers: what it can be told by later. Once a day.
async function learn(dev, ctx) {
  if (Date.now() - (dev._learnt || 0) < 86400000) return;
  const at = wifiRows(ctx).filter((c) => c.ip === dev.ip), self = Object.assign({}, dev.config.self), a = account(dev);
  if (at.length === 1) self.wifi = plain(at[0].mac);
  const w = a.user ? await ptz.whoIs(dev.ip, a.user, a.pass, dev.config.onvifPort).catch(() => null) : null;
  if (w && w.serial) { self.serial = w.serial; self.model = w.model; }
  dev._learnt = self.wifi && self.serial ? Date.now() : Date.now() - 86400000 + 600000; // (not everything yet: again in ten minutes)
  if (JSON.stringify(self) !== JSON.stringify(dev.config.self || {})) { dev.config.self = self; if (ctx && ctx.save) ctx.save(); }
}
const answers = (dev) => { let u; try { u = new URL(dev.config.url); } catch (e) { return true; } return net.tcpOpen(u.hostname, Number(u.port) || (/^rtsp/.test(u.protocol) ? 554 : 80), 2500); };

module.exports = {
  _test: { streamUrls, moveTo },
  // A scan found a camera: is it one we have, at a new address? Returns what to save it as, and a leftover copy to drop.
  recognise(found, mine) {
    const mac = macOf(found), copies = mac ? mine.filter((d) => macOf(d) === mac) : mine.filter((d) => d.ip === found.ip);
    const own = copies.find((d) => d.config.url) || copies.find((d) => d.id === found.id) || copies[0];
    if (own) {
      moveTo(own, found.ip);
      const extra = mine.find((d) => d !== own && !d.config.url && (d.id === found.id || (mac && macOf(d) === mac)) && (!mac || !macOf(d) || macOf(d) === mac));
      return { found: Object.assign({}, found, { id: own.id, caps: own.config.url ? own.caps : found.caps }), drop: extra && extra.id };
    }
    // A different camera now has the address another one's id was made from.
    const taken = mine.find((d) => d.id === found.id);
    if (taken && mac && macOf(taken) && macOf(taken) !== mac) return { found: Object.assign({}, found, { id: 'camera-' + mac }) };
    return { found };
  },
  name: 'camera',
  label: 'Camera',
  fields: [
    { key: 'username', label: 'Camera username' },
    { key: 'password', label: 'Camera password', type: 'password' },
    { key: 'url', label: 'Or the full stream address, if you know it (optional)', placeholder: 'rtsp://user:pass@192.168.4.50:554/stream1' },
  ],
  help: 'Enter the camera account username and password. Tapo: make one in the Tapo app (the camera → ⚙ → Advanced Settings → Camera Account). It is not your Tapo login. If it won\'t connect, turn on Third-Party Compatibility in the Tapo app (Me → Tapo Lab). Eufy: turn on RTSP in the Eufy app. Ring, Nest, Arlo and Blink cannot be shown here.',

  // Found by the RTSP port sweep or ONVIF discovery (see discovery/).
  probePorts: [554],
  async probe(ip, port, hints) {
    if (port !== 554) return null;
    return {
      id: 'camera-' + ip.replace(/\./g, '-'), adapter: 'camera', kind: 'camera', ip,
      name: (hints && hints.name) || 'Camera ' + ip.split('.').pop(), caps: ['snapshot'],
      needs: undefined, info: { model: (hints && hints.model) || 'RTSP camera' },
    };
  },

  async refresh(dev, ctx) {
    if (!dev.config.url) { dev.needs = 'credentials'; return; }
    dev.needs = null;
    setCaps(dev);
    dev.state = { hasPicture: true };
    if (await answers(dev)) { dev._missed = 0; dev._looks = 0; await askTurn(dev); await learn(dev, ctx); return; }
    dev._missed = (dev._missed || 0) + 1;
    if (dev._missed < 2) return; // one miss is just Wi-Fi
    if (await lookFor(dev, ctx) && await answers(dev)) { dev._missed = 0; return; }
    throw new Error('The camera isn\'t answering. The hub keeps looking for it.');
  },
  refreshWhileUnpaired: true,

  async action(dev, action, value) {
    if (action === 'credentials') {
      const v = value || {};
      if (!v.url && !await net.tcpOpen(dev.ip, 554, 2500) && !await net.tcpOpen(dev.ip, 80, 1500)) throw new Error('The camera at ' + dev.ip + ' isn\'t letting the hub in. In the Tapo app, make a Camera Account (camera → ⚙ → Advanced Settings) and turn on Third-Party Compatibility (Me → Tapo Lab). A battery Tapo camera can\'t do this.');
      const list = v.url ? [v.url] : candidates(dev.ip, v.username, v.password);
      let lastErr = null;
      let noFfmpeg = null;
      for (const url of list) {
        if (noFfmpeg && /^rtsp:/.test(url)) continue; // still try the HTTP snapshot addresses
        try {
          const jpeg = await grab(url);
          dev.config.url = url;
          dev.needs = null;
          dev._turnAsked = 0; // a new account: ask again whether it turns
          dev.info = Object.assign({}, dev.info, { stream: hide(url) });
          setCaps(dev);
          cache.set(dev.id, { at: Date.now(), jpeg });
          return {};
        } catch (e) {
          if (/ffmpeg is not installed/.test(e.message)) { noFfmpeg = e; continue; }
          lastErr = e;
          if (/Wrong camera/.test(e.message)) break;
        }
      }
      throw noFfmpeg || lastErr || new Error('Could not get a picture from this camera');
    }
    throw new Error('Unknown action ' + action);
  },

  // The stream of a Tapo camera with the accounts of the Tapo cameras that are here already. Only for one that said itself that it is a Tapo (its own ID): nobody else gets to see them.
  sameAccount(dev, all) {
    if (!macOf(dev)) return [];
    const l = all.filter((d) => d !== dev && d.adapter === 'camera' && macOf(d) && /\/stream[12]$/.test(d.config.url || '')).map(account).filter((a) => a.user);
    return [...new Set(l.map((a) => 'rtsp://' + encodeURIComponent(a.user) + ':' + encodeURIComponent(a.pass) + '@' + dev.ip + ':554/stream2'))].slice(0, 3);
  },

  // One tap on an arrow: one step, always as big. Quick taps wait for each other (three at most), so none is lost halfway through the one before.
  async step(dev, x, y) {
    if (!dev.config.turn) throw new Error('This camera can\'t be turned from here');
    const a = account(dev), one = (v) => Math.max(-1, Math.min(1, Math.round(Number(v) || 0)));
    x = one(x); y = one(y); if ((!x && !y) || (dev._steps || 0) >= 3) return;
    dev._steps = (dev._steps || 0) + 1;
    const p = (dev._look || Promise.resolve()).catch(() => {}).then(() => new Promise((ok) => setTimeout(ok, Math.max(0, 600 - (Date.now() - (dev._stepAt || 0))))))
      .then(() => ptz.step(dev.config.turn, a.user, a.pass, x, y)).finally(() => { dev._steps--; dev._stepAt = Date.now(); });
    dev._look = p; return p;
  },

  // Turn the camera while a finger is on an arrow. x and y are -1, 0 or 1; both 0 stops. It always stops by itself after 8 seconds.
  async look(dev, x, y) {
    if (!dev.config.turn) throw new Error('This camera can\'t be turned from here');
    const a = account(dev), one = (v) => Math.max(-1, Math.min(1, Math.round(Number(v) || 0)));
    const go = (px, py) => { const p = (dev._look || Promise.resolve()).catch(() => {}).then(() => ptz.move(dev.config.turn, a.user, a.pass, px, py)); dev._look = p; return p; };
    x = one(x); y = one(y);
    const mine = dev._lookN = (dev._lookN || 0) + 1;
    clearTimeout(dev._lookT);
    if (x || y) { dev._lookAt = Date.now(); dev._lookT = setTimeout(() => go(0, 0).catch(() => {}), 8000); return go(x, y); }
    await (dev._look || Promise.resolve()).catch(() => {}); // a quick tap still moves it a step
    await new Promise((ok) => setTimeout(ok, Math.max(0, 300 - (Date.now() - (dev._lookAt || 0)))));
    if (dev._lookN === mine) return go(0, 0); // not if another arrow has been pressed since
  },

  // Live video (see core/live.js): the small stream for the camera wall, the full one full screen.
  async liveSource(dev, quality) {
    if (!canLive(dev)) throw new Error('This camera only gives still pictures here');
    return { url: streamUrls(dev.config.url)[quality === 'main' ? 'main' : 'sub'] };
  },

  // Returns a JPEG Buffer. Cached for a few seconds so several screens don't hammer the camera.
  // playing: a piece of the live video already coming in. Tapo cameras allow only two streams at once, so a still never takes one from the video.
  async snapshot(dev, playing) {
    if (!dev.config.url) throw new Error('Camera not set up');
    const c = cache.get(dev.id);
    if (c && Date.now() - c.at < 4000) return c.jpeg;
    const jpeg = await (playing ? ffmpegFrame(playing).catch(() => (c ? c.jpeg : grab(dev.config.url))) : grab(dev.config.url));
    cache.set(dev.id, { at: Date.now(), jpeg });
    return jpeg;
  },
};
