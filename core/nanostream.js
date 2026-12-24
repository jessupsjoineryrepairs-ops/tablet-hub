'use strict';
// Painting a design on Nanoleaf panels live, for those that won't take it as an effect. The Nanoleaf is put in its streaming mode ("extControl" v2) and
// is told each panel's colour over UDP, with a fade as long as the time to the next message, so it moves as smoothly as an effect of its own.
const dgram = require('dgram');
const { colourAt } = require('./designs');
const PORT = 60222;
const running = new Map(); // device id -> { name, timer }
let sock = null;

// panels, then for each: panel id, red, green, blue, white, fade in tenths of a second
function packet(list, tenths) {
  const b = Buffer.alloc(2 + list.length * 8);
  b.writeUInt16BE(list.length, 0);
  list.forEach(([id, c], i) => { const o = 2 + i * 8; b.writeUInt16BE(id, o); b[o + 2] = c[0]; b[o + 3] = c[1]; b[o + 4] = c[2]; b.writeUInt16BE(tenths, o + 6); });
  return b;
}
// The first Nanoleafs (Light Panels, NL22) have their own port and count in bytes: panels, then for each: id, frames, red, green, blue, white, fade
function packet1(list, tenths) {
  return Buffer.from([list.length].concat(...list.map(([id, c]) => [id & 255, 1, c[0], c[1], c[2], 0, Math.min(255, tenths)])));
}
function start(dev, name, film) {
  stop(dev);
  const rounds = film.map((p) => p.frames.reduce((n, f) => n + f[1], 0));
  // How often: twice within the quickest change of colour, at most five times a second; once a second is plenty for a slow one.
  const least = Math.min(...film.map((p) => Math.min(999, ...p.frames.filter((f, i) => String(f[0]) !== String(p.frames[(i || p.frames.length) - 1][0])).map((f) => f[1]))));
  const step = least >= 20 ? 10 : least >= 8 ? 4 : 2, t0 = Date.now();
  if (!sock) { sock = dgram.createSocket('udp4'); sock.on('error', () => { try { sock.close(); } catch (e) { /* closed already */ } sock = null; }); if (sock.unref) sock.unref(); }
  const paint = (fade) => {
    const t = (Date.now() - t0) / 100 + step; // where it should be when this fade is done
    const first = /^NL22/i.test((dev.info || {}).model || '');
    if (sock) sock.send((first ? packet1 : packet)(film.map((p, i) => [p.id, colourAt(p.frames, t % rounds[i])]), fade), first ? 60221 : PORT, dev.ip, () => {});
    else start(dev, name, film);
  };
  const x = { name, timer: setInterval(() => paint(step), step * 100) };
  if (x.timer.unref) x.timer.unref();
  running.set(dev.id, x);
  paint(5);
}
function stop(dev) { const x = running.get(dev.id); if (x) { clearInterval(x.timer); running.delete(dev.id); } }
const playing = (dev) => (running.get(dev.id) || {}).name || null;

module.exports = { PORT, packet, packet1, start, stop, playing };
