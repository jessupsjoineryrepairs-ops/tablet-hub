'use strict';
// Look through the wall tablet's own front camera from your phone (Cameras → Hub tablet).
// Always behind the PIN: start() is only reached with one (server.js), and hands the viewer a secret id that every picture needs.
// The tablet switches its camera on when told, says so on its screen the whole time, and sends small pictures one at a time.
// Talking: with Talk on, sound goes both ways (16 kHz, 16-bit, one channel), held for about two seconds. Without it the microphone is off.
// Only the newest is held, in memory: nothing is recorded. It ends when nobody has asked for a picture for a few seconds, when
// someone taps Stop on the tablet, or after five minutes.

const crypto = require('crypto');

const id = () => crypto.randomBytes(18).toString('hex');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const MAX_BYTES = 400 * 1024;
const KEEP = 64000; // two seconds of sound
const pipe = () => ({ parts: [], seq: 0 });

class TabletCam {
  constructor(tell, opts) {
    this.tell = tell; // (message for every screen; only the tablet acts on it)
    this.o = Object.assign({ firstMs: 15000, idleMs: 12000, stallMs: 12000, maxMs: 5 * 60000, waitMs: 5000 }, opts || {});
    this.now = null; // { key, viewers: Map(id -> last seen), frame, seq, at, since }
    this.waiting = new Set();
    this.why = 'The camera has stopped.';
  }

  // Resolves with the viewer's id once the first picture is here, or fails saying why not.
  async start() {
    if (!this.now) {
      this.now = { key: id(), viewers: new Map(), frame: null, seq: 0, at: Date.now(), since: Date.now() };
      this.tell({ on: true, key: this.now.key });
      this.tick = setInterval(() => this._check(), 1000);
    }
    const s = this.now, v = id();
    s.viewers.set(v, Date.now() + this.o.firstMs);
    const until = Date.now() + this.o.firstMs;
    while (this.now === s && !s.frame && Date.now() < until) await this._news(until - Date.now());
    if (this.now !== s) throw new Error(this.why);
    if (!s.frame) { this.stop('The tablet didn\'t answer. Is the hub open on its screen, and is the camera allowed (Cam Feed → Settings on the tablet)?'); throw new Error(this.why); }
    s.viewers.set(v, Date.now());
    return v;
  }

  _news(ms) {
    return new Promise((ok) => {
      const done = () => { clearTimeout(t); this.waiting.delete(done); ok(); };
      const t = setTimeout(done, Math.max(1, ms));
      this.waiting.add(done);
    });
  }
  _wake() { for (const f of Array.from(this.waiting)) f(); }

  // A picture from the tablet. False: stop sending.
  push(key, jpg) {
    const s = this.now;
    if (!s || !same(key, s.key)) return false;
    if (!(jpg && jpg.length > 3 && jpg.length <= MAX_BYTES && jpg[0] === 0xff && jpg[1] === 0xd8)) return true; // not a picture: ignored
    if (!s.frame) console.log('[tabletcam] first picture ' + (Date.now() - s.since) + ' ms after it was asked for');
    s.frame = jpg; s.seq++; s.at = Date.now();
    this._wake();
    return true;
  }

  // The next picture after number `after`; null when this viewer has nothing to look at any more.
  async next(viewer, after) {
    const s = this.now;
    if (!s || !s.viewers.has(viewer)) return null;
    s.viewers.set(viewer, Date.now());
    const until = Date.now() + this.o.waitMs;
    while (this.now === s && s.seq <= after && Date.now() < until) await this._news(until - Date.now());
    if (this.now !== s || !s.viewers.has(viewer)) return null;
    s.viewers.set(viewer, Date.now());
    return { seq: s.seq, jpg: s.frame };
  }

  // One phone talks at a time; the tablet is told, and shows it.
  talk(viewer, on) {
    const s = this.now;
    if (!s || !s.viewers.has(viewer)) return 'The camera has stopped.';
    if (on && s.talker && s.talker !== viewer) return 'Someone else is already talking through the tablet.';
    if (!!on === (s.talker === viewer)) return null;
    s.talker = on ? viewer : null; s.toTablet = pipe(); s.toPhone = pipe();
    this.tell({ on: true, key: s.key, talk: !!on });
    this._wake();
    return null;
  }
  // Which way this caller's sound goes: the phone that's talking, or the tablet. Null for anyone else.
  _side(who) {
    const s = this.now;
    if (!s || !s.talker) return null;
    return who === s.talker ? { out: s.toTablet, in: s.toPhone } : same(who, s.key) ? { out: s.toPhone, in: s.toTablet } : null;
  }
  sound(who, pcm) {
    const side = this._side(who);
    if (!side) return false;
    if (!pcm.length || pcm.length % 2) return true;
    side.out.parts.push({ seq: ++side.out.seq, pcm });
    let size = 0;
    for (let i = side.out.parts.length - 1; i >= 0; i--) { size += side.out.parts[i].pcm.length; if (size > KEEP) { side.out.parts.splice(0, i + 1); break; } }
    this._wake();
    return true;
  }
  // Everything said since number `after` (nothing, after a few quiet seconds); null when the talking is over.
  async hear(who, after) {
    const mine = this._side(who), until = Date.now() + this.o.waitMs;
    if (!mine) return null;
    const live = () => { const n = this._side(who); return n && n.in === mine.in; };
    while (live() && mine.in.seq <= after && Date.now() < until) await this._news(until - Date.now());
    if (!live()) return null;
    return { seq: mine.in.seq, pcm: Buffer.concat(mine.in.parts.filter((x) => x.seq > after).map((x) => x.pcm)) };
  }

  leave(viewer) {
    const s = this.now;
    if (!s || !s.viewers.has(viewer)) return;
    this.talk(viewer, false);
    s.viewers.delete(viewer);
    if (!s.viewers.size) this.stop('Closed.');
  }
  // From the tablet: Stop was tapped, or the camera wouldn't start.
  refuse(key, why) { if (this.now && same(key, this.now.key)) this.stop(String(why || 'Someone at the tablet stopped the camera.').slice(0, 200)); }

  _check() {
    const s = this.now, t = Date.now();
    if (!s) return;
    for (const [v, seen] of s.viewers) if (t - seen > this.o.idleMs) { this.talk(v, false); s.viewers.delete(v); }
    if (!s.viewers.size) return this.stop('Closed.');
    if (s.frame && t - s.at > this.o.stallMs) return this.stop('The tablet stopped sending pictures.');
    if (t - s.since > this.o.maxMs) this.stop('The camera turns off after five minutes. Open it again to carry on.');
  }

  stop(why) {
    if (!this.now) return;
    this.why = why; this.now = null; clearInterval(this.tick);
    this.tell({ on: false });
    this._wake();
  }
}

module.exports = { TabletCam, MAX_BYTES };
