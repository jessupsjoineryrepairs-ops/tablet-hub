'use strict';
// Painting a design on Nanoleaf panels live: one just picked or being built shows at once this way, and one that a Nanoleaf won't take as an effect all the
// time. The Nanoleaf is put in its streaming mode ("extControl" v2) and is told each panel's colour over UDP. A quick effect goes ten times a second, which
// is how fine its steps are; in a slower one a fade takes a little longer than the time to the next message, so nothing stands still when one is late.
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
// The same one once more, with a colour or the speed changed: it carries on from where it was. first: the way of the first Nanoleafs. since: when it began,
// for one that the Nanoleaf was playing itself until now.
function start(dev, name, film, first, since) {
  const old = running.get(dev.id), again = old && (old.name === name || JSON.stringify(old.film) === JSON.stringify(film));
  const rounds = film.map((p) => p.frames.reduce((n, f) => n + f[1], 0)), round = rounds.every((n) => n === rounds[0]) ? rounds[0] * 100 : 0;
  let t0 = again ? old.t0 : since || Date.now();
  if (again && round && old.round && old.round !== round) t0 = Date.now() - (Date.now() - t0) % old.round / old.round * round; // faster or slower, from the same step
  stop(dev);
  // How often, in tenths of a second: ten times a second for a quick one, so every step of it is met exactly; once a second is plenty for a slow one.
  const least = Math.min(...film.map((p) => Math.min(999, ...p.frames.filter((f, i) => String(f[0]) !== String(p.frames[(i || p.frames.length) - 1][0])).map((f) => f[1]))));
  const step = least >= 20 ? 10 : least >= 8 ? 4 : 1, over = step > 1 || least > 2 ? 1 : 0; // over: how much longer a fade takes than the time to the next message (a hop stays a hop)
  if (!sock) { sock = dgram.createSocket('udp4'); sock.on('error', () => { try { sock.close(); } catch (e) { /* closed already */ } sock = null; }); if (sock.unref) sock.unref(); }
  const x = { name, film, round, t0, timer: null }; running.set(dev.id, x);
  let tick = Math.floor((Date.now() - t0) / 100); // tenths of a second since it began: every message goes at a whole one, where the steps of the film are
  const paint = (fade) => { // where it should be when this fade is done
    if (!sock) return start(dev, name, film, first);
    sock.send((first ? packet1 : packet)(film.map((p, i) => [p.id, colourAt(p.frames, (tick + fade) % rounds[i])]), fade), first ? 60221 : PORT, dev.ip, () => {});
  };
  const next = () => {
    x.timer = setTimeout(() => { paint(step + over); if (running.get(dev.id) !== x) return; tick = Math.max(tick + step, Math.ceil((Date.now() - t0 + 30) / 100)); next(); }, Math.max(1, t0 + tick * 100 - Date.now()));
    if (x.timer.unref) x.timer.unref();
  };
  paint(again ? 1 : 3); tick += again ? 2 : 3; next();
}
// Every panel dark, once: what the panels show when the painting stops while it is switched off.
function blank(dev, ids, first) {
  if (!sock) { sock = dgram.createSocket('udp4'); sock.on('error', () => { try { sock.close(); } catch (e) { /* closed already */ } sock = null; }); if (sock.unref) sock.unref(); }
  const list = ids.map((id) => [id, [0, 0, 0]]); sock.send((first ? packet1 : packet)(list, 1), first ? 60221 : PORT, dev.ip, () => {});
}
function stop(dev) { const x = running.get(dev.id); if (x) { clearTimeout(x.timer); running.delete(dev.id); } }
const playing = (dev) => (running.get(dev.id) || {}).name || null;

// How far into its film it is, in tenths of a second (what the Nanoleaf is to carry on from when it takes over).
const at = (dev, later) => { const x = running.get(dev.id); return x ? Math.round((Date.now() + (later || 0) - x.t0) / 100) : 0; };

const round = (dev) => (running.get(dev.id) || {}).round || Infinity; // how long one round of it takes, in ms (Infinity: its panels don't all come round together)

module.exports = { PORT, packet, packet1, start, stop, blank, playing, at, round, _t0: (dev) => (running.get(dev.id) || {}).t0 };
