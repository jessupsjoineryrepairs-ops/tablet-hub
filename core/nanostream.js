'use strict';
// Painting a design on Nanoleaf panels live: one just picked or being built shows at once this way, and one that a Nanoleaf won't take as an effect all the
// time. The Nanoleaf is put in its streaming mode ("extControl" v2) and is told each panel's colour over UDP. A quick effect goes ten times a second, which
// is how fine its steps are, a slower one five times. "They're just sort of laggy and glitchy a bit" (2 January 2027): a fade takes longer than the time to the
// next message, so nothing stands still when one is late over the Wi-Fi, and a message the hub itself is late with says where the panels should be by now.
const dgram = require('dgram');
const { colourAt } = require('./designs');
const PORT = 60222;
const running = new Map(); // device id -> { name, film, round, timer, t0 }
let sock = null;

// panels, then for each: panel id, red, green, blue, white, fade in tenths of a second
function packet(list, tenths) {
  const b = Buffer.alloc(2 + list.length * 8);
  b.writeUInt16BE(list.length, 0);
  list.forEach(([id, c], i) => { const o = 2 + i * 8; b.writeUInt16BE(id, o); b[o + 2] = c[0]; b[o + 3] = c[1]; b[o + 4] = c[2]; b.writeUInt16BE(tenths, o + 6); });
  return b;
}
// The first Nanoleafs (Light Panels, NL22) with old software have their own port and count in bytes: panels, then for each: id, frames, red, green, blue, white, fade
function packet1(list, tenths) {
  return Buffer.from([list.length].concat(...list.map(([id, c]) => [id & 255, 1, c[0], c[1], c[2], 0, Math.min(255, tenths)])));
}
// What panel number i shows at a moment (ms, by the hub's clock). x: { film: [{ frames }], t0, fade: { film, t0, at, ms }: what it is still coming from }. A strip that goes along
// (core/mirror.js) works it out in the very same way, so the two can't differ, also half-way from one effect into the next.
const long = new WeakMap(), roundOf = (p) => { let n = long.get(p.frames); if (!n) long.set(p.frames, n = p.frames.reduce((a, f) => a + f[1], 0) || 1); return n; };
const there = (x, i, ms) => { const n = roundOf(x.film[i]), t = (ms - (x.t0 || 0)) / 100; return colourAt(x.film[i].frames, ((t % n) + n) % n); };
const eased = (f, ms) => { const k = f ? (ms - f.at) / f.ms : 1; return k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k); };
function colour(x, i, ms) { const c = there(x, i, ms), k = eased(x.fade, ms); return k >= 1 || !x.fade.film[i] ? c : there(x.fade, i, ms).map((v, j) => Math.round(v + (c[j] - v) * k)); }
// The same one once more, with a colour or the speed changed: it carries on from where it was. first: the way of the first Nanoleafs. since: when it began,
// for one that the Nanoleaf was playing itself until now. from: { film, t0, ms }: it fades into this one out of that one, in so many ms.
function start(dev, name, film, first, since, from) {
  const old = running.get(dev.id), again = old && (old.name === name || JSON.stringify(old.film) === JSON.stringify(film));
  const rounds = film.map((p) => p.frames.reduce((n, f) => n + f[1], 0)), round = rounds.every((n) => n === rounds[0]) ? rounds[0] * 100 : 0;
  let t0 = again ? old.t0 : since || Date.now();
  if (again && round && old.round && old.round !== round) t0 = Date.now() - (Date.now() - t0) % old.round / old.round * round; // faster or slower, from the same step
  stop(dev);
  // How often, in tenths of a second: ten times a second for a quick one, so every step of it is met exactly; half as often is plenty for a slow one.
  const least = Math.min(...film.map((p) => Math.min(999, ...p.frames.filter((f, i) => String(f[0]) !== String(p.frames[(i || p.frames.length) - 1][0])).map((f) => f[1]))));
  const step = least >= 8 ? 2 : 1, over = least >= 5 ? 2 : least > 2 ? 1 : 0; // over: how much longer a fade takes than the time to the next message (a hop stays a hop)
  open();
  const x = { name, film, first, round, t0, timer: null, fade: again ? old.fade : from && from.film.length === film.length ? { film: from.film, t0: from.t0, at: Date.now(), ms: from.ms } : null }; running.set(dev.id, x);
  let tick = Math.floor((Date.now() - t0) / 100); // tenths of a second since it began: every message goes at a whole one, where the steps of the film are
  const paint = (fade) => { // where it should be when this fade is done
    if (!sock) return start(dev, name, film, first);
    x.sent = (x.sent || 0) + 1;
    sock.send((first ? packet1 : packet)(film.map((p, i) => [p.id, x.fade ? colour(x, i, t0 + (tick + fade) * 100) : colourAt(p.frames, (tick + fade) % rounds[i])]), fade), first ? dev._port1 || 60221 : PORT, dev.ip, () => {});
  };
  const next = () => {
    x.timer = setTimeout(() => { const slip = Date.now() - t0 - tick * 100; if (slip > 60) x.late = (x.late || 0) + 1; x.most = Math.max(x.most || 0, Math.round(slip)); tick = Math.max(tick, Math.floor((Date.now() - t0) / 100)); if (x.fade && Date.now() > x.fade.at + x.fade.ms) x.fade = null; const go = x.fade ? 1 : step; paint(go + (x.fade ? 1 : over)); if (running.get(dev.id) !== x) return; tick = Math.max(tick + go, Math.ceil((Date.now() - t0 + 80) / 100)); next(); }, Math.max(1, t0 + tick * 100 - Date.now()));
    if (x.timer.unref) x.timer.unref();
  };
  const soon = again || x.fade; paint(soon ? 1 : 3); tick += soon ? 2 : 3; next();
}
function open() { if (!sock) { sock = dgram.createSocket('udp4'); sock.on('error', () => { try { sock.close(); } catch (e) { /* closed already */ } sock = null; }); if (sock.unref) sock.unref(); } }
// A signal (core/lookout.js): every panel bright red and white in turn, twice a second, for so many ms. What the hub was painting then goes on from where it would have been by now.
async function flash(dev, ids, first, ms, gone) { // gone(): it was told something else, off for one, and nothing may light it after that
  const x = running.get(dev.id), from = Date.now(); if (x) clearTimeout(x.timer);
  while (Date.now() - from < ms && !(gone && gone())) {
    open(); const c = Math.floor((Date.now() - from) / 250) % 2 ? [255, 255, 255] : [255, 0, 0]; sock.send((first ? packet1 : packet)(ids.map((id) => [id, c]), 0), first ? dev._port1 || 60221 : PORT, dev.ip, () => {});
    await new Promise((ok) => setTimeout(ok, 80)); if (running.get(dev.id) !== x) return; // something else was picked meanwhile
  }
  if (x) start(dev, x.name, x.film, x.first);
}
function stop(dev) { const x = running.get(dev.id); if (x) { clearTimeout(x.timer); running.delete(dev.id); } }
const playing = (dev) => (running.get(dev.id) || {}).name || null;

// How far into its film it is, in tenths of a second (what the Nanoleaf is to carry on from when it takes over).
const at = (dev, later) => { const x = running.get(dev.id); return x ? Math.round((Date.now() + (later || 0) - x.t0) / 100) : 0; };

const round = (dev) => (running.get(dev.id) || {}).round || Infinity; // how long one round of it takes, in ms (Infinity: its panels don't all come round together)

module.exports = { colour, eased, now: (dev) => running.get(dev.id) || null, PORT, packet, packet1, start, stop, flash, playing, at, round, _t0: (dev) => (running.get(dev.id) || {}).t0 };
