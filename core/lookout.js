'use strict';
// "I had a dodgy truck drive up and down the road a few times. Would you be able to notify me when a truck that looks the same drives past the camera?" (1 January 2027)
// Show the hub a photo of a car or truck, and it says so when one like it goes past a camera: on the hub, or after a set time by flashing a Nanoleaf.
//   A camera on the home Wi-Fi (Tapo) is watched all the time. It lets only two streams out at once, so this shares the full picture with full screen (core/direct.js).
//   Something that moves through the picture and is big enough for a car is cut out of the sharp picture and compared with the photo by Google (the same key as Nova).
//   An Arlo is asleep until something moves near it: what it recorded is gone through as soon as Arlo has it.
// Pictures of other cars are not kept. The photo, and pictures and film of the one looked for, are in data/lookout, on the tablet only.
const EventEmitter = require('events'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const direct = require('./direct'), net = require('./net'), { evenly } = require('./evenly');

const RESTLESS = 6; // how often a spot may begin to move again in some minutes before it counts as leaves in the wind (in one recording: 4)
const { SQUARE } = require('./eye/scene'), { shifted, W, H } = require('./shifted'), FPS = 5, CW = W / 2, CH = H / 2; // the small grey picture that movement is looked for in, and its blocks of two by two
const RING_MS = 14000, MOST_A_DAY = 300, KEEP = 40, KEEP_MS = 30 * 86400000, SAME_MS = 20000;
const INSIDE = /bed|lounge|living|kitchen|nursery|hall|stair|inside|indoor|office|playroom|bath/i; // (by its name or room: what such a camera sees is never sent to Google unless somebody chooses it here)
const ROAD = /\bdoor|front|lawn|garage|drive|street|road|gate/i; // (the ones a car can go past: "I only need to look for the truck on the doorbell, front lawn and garage")
// What kind of body, out of a few words about it.
const bodyOf = (s) => (/\bute\b|pick-?up/i.test(s || '') ? 'ute' : /\bvan\b/i.test(s || '') ? 'van' : /truck|lorry/i.test(s || '') ? 'truck' : /\bsuv\b|4wd|4x4|wagon/i.test(s || '') ? 'suv' : /\bcar\b|hatch|sedan|saloon|coupe/i.test(s || '') ? 'car' : '');
const pale = (s) => /white|silver|cream|beige|yellow|orange|\bred\b|light/i.test(s || '') && !/black|dark/i.test(s || '');
const ffmpeg = () => process.env.HUB_FFMPEG || 'ffmpeg';
const wait = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); if (t.unref) t.unref(); });

// ---- Something going past ----
// feed(grey picture, seconds) gives back what has gone past by now: { from, to, best: [{ t, x, y, w, h }], dark, k }, the box as shares of the picture.
// "As soon as it sees that truck, it notifies me": the first time with early, while it is still in the picture and has been seen whole; k is the same for both.
class Motion {
  constructor(bg) { this.bg = bg ? Float32Array.from(bg) : null; this.dev = new Float32Array(W * H).fill(2); this.tracks = []; this.calm = 0; this.level = 0; this.most = []; }
  // The same view in another stream of the same camera: what was learnt about it goes on.
  like(o) { if (!o || !o.bg) return; this.bg = Float32Array.from(o.bg); this.dev = Float32Array.from(o.dev); if (o.rest) this.rest = Float32Array.from(o.rest); this.grain = o.grain; this.level = o.level; }
  feed(f, t) { if (!this.fixed) { this.film = this.film || []; this.film.push({ t, f: Uint8Array.from(f) }); if (this.film.length > 70) this.film.shift(); } const turns = this.fixed ? [] : this._turn(f, t); return turns.concat(this._feed(f, t)); }
  // "I've got it on motion track, so when it tracks a car, it'll track it." While the camera turns everything moves, and the car it follows stands still in the middle. So then whole pictures
  // are looked at ({ turn: true }): the first after a second, and the rest when it stands still again or after four seconds; then once more, for as long as it goes on turning.
  _turn(f, t) {
    const p = this.prev; this.prev = Uint8Array.from(f); if (!p) return []; const n = W * H, hist = new Int32Array(511), cols = new Int32Array(8); let mid = 0, c = 0, sum = 0;
    for (let i = 0; i < n; i++) { hist[f[i] - p[i] + 255]++; sum += f[i]; } while (c < n / 2) c += hist[mid++]; mid -= 256;
    // How grainy the picture is when nothing happens: at night a camera's grain is everywhere, and that isn't the camera turning.
    let wide = 0, c2 = hist[mid + 255]; while (c2 < n * 0.68 && wide < 254) { wide++; c2 += (hist[mid + 255 + wide] || 0) + (hist[mid + 255 - wide] || 0); } this.grain = this.grain === undefined ? wide : this.grain + (wide - this.grain) * (wide < this.grain ? 0.3 : this.turning ? 0.0004 : 0.002); // (not learnt from a camera that turns for a while)
    const lim = Math.max(5 + 0.06 * sum / n, 3.5 * this.grain + 1);
    for (let i = 0; i < n; i++) if (Math.abs(f[i] - p[i] - mid) > lim) cols[((i % W) / (W / 8)) | 0]++;
    this.moves = (this.moves || []).concat(cols.filter((x) => x > n / 160).length >= 7).slice(-3); const on = this.turning = this.moves.filter(Boolean).length > 1, k = this.turn, full = (at) => ({ t: at, x: 0, y: 0, w: 1, h: 1 });
    if (!k) {
      this.turns = (this.turns || []).filter((x) => t - x < 60); if (!on || (this.turns.length > 3 && t - this.turns[this.turns.length - 1] < 12)) return []; // (following somebody about the garden for minutes: now and then is enough)
      this.turns.push(t); this.turn = { a: Math.max(0, t - 0.4), still: t, p: [{ t }] }; return [];
    }
    k.p.push({ t }); if (on) k.still = t; const g = { from: k.a, to: t, dark: 1, turn: true, k };
    if (t - k.a >= 4.4 || t - k.still >= 0.8) { this.turn = null; k.over = true; return [Object.assign(g, { best: [0.4, 0.7, 1].map((x) => full(k.a + (t - k.a) * x)) })]; }
    if (!k.early && t - k.a >= 1.2) { k.early = true; return [Object.assign(g, { early: true, best: [full(k.a), full(t)] })]; }
    return [];
  }
  _feed(f, t) {
    if (!this.bg) { this.bg = Float32Array.from(f); return []; }
    const bg = this.bg, dev = this.dev, n = W * H, hist = new Int32Array(511);
    for (let i = 0; i < n; i++) hist[(f[i] - bg[i] + 255) | 0]++;
    let mid = 0, c = 0; while (c < n / 2) c += hist[mid++]; mid -= 256; // the light changed a little everywhere: not movement
    const on = new Uint8Array(CW * CH); let many = 0, sum = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, d = Math.abs(f[i] - bg[i] - mid); sum += f[i];
      if (d > 9 + 3 * dev[i]) { on[(y >> 1) * CW + (x >> 1)]++; many++; }
      dev[i] += (Math.min(40, d) - dev[i]) * 0.008; bg[i] += (f[i] - bg[i]) * (d > 9 + 3 * dev[i] ? 0.012 : 0.05);
    }
    this.level = sum / n; this.now = t;
    // Leaves in the wind: the same spot moves and stops, moves and stops. A car going past makes it move once, and the next car comes later. So each time a spot begins to move again within three seconds is counted, and forgotten within minutes.
    const rest = this.rest = this.rest || new Float32Array(CW * CH), was = this.was = this.was || new Float32Array(CW * CH).fill(-99); for (let i = 0; i < on.length; i++) { if (on[i] >= 2) { if (t - was[i] > 1.5 / FPS && t - was[i] < 3 && !this.learnt) rest[i]++; was[i] = t; } if (!this.fixed) rest[i] *= 0.9993; }
    if (many > n * 0.6 || (this.turning && !this.fixed)) { this.bg = Float32Array.from(f); this.calm = 2; return this._done(t, true); } // the camera turned, or went over to night
    if (this.calm) { this.calm--; this.bg = Float32Array.from(f); return []; }
    const list = this._blobs(on, f, bg, rest); if (list[0]) this.most = this.most.concat({ t, a: list[0].a, box: list[0] }).sort((a, b) => b.a - a.a).slice(0, 12);
    for (const k of this.tracks) { // each one goes on with the piece nearest to where it should be by now
      const l = k.p[k.p.length - 1], e = k.p[k.p.length - 2], dt = e ? (t - l.t) / Math.max(0.1, l.t - e.t) : 0, gx = l.cx + (e ? (l.cx - e.cx) * dt : 0), gy = l.cy + (e ? (l.cy - e.cy) * dt : 0);
      let best = null, far = 1e9; for (const b of list) { if (b.used) continue; const q = Math.min(Math.hypot(b.cx - gx, (b.cy - gy) * 1.5), Math.hypot(b.cx - l.cx, (b.cy - l.cy) * 1.5)); if (q < far) { far = q; best = b; } }
      if (best && far < 22 && best.a < l.a * 6 && best.a > l.a / 6) { best.used = true; k.p.push(Object.assign(best, { t })); }
    }
    for (const b of list) if (!b.used && this.tracks.length < 8) this.tracks.push({ p: [Object.assign(b, { t })] });
    const soon = []; for (const k of this.tracks) { const l = k.p[k.p.length - 1]; if (k.early || l.t !== t || k.p.length < 3) continue; const top = Math.max(...k.p.map((b) => b.a)); if (k.p.filter(whole).length < 2 && k.p.length < 7 && l.a > top * 0.9) continue; const g = passed(k.p); if (g) { k.early = true; soon.push(Object.assign(g, { early: true, k, best: g.best.slice(-2) })); } }
    return soon.concat(this._done(t, false));
  }
  _blobs(on, f, bg, rest) {
    const seen = new Uint8Array(CW * CH), out = [], most = this.fixed ? 4 : RESTLESS, near = [0, -2, 2, -2 * CW, 2 * CW], leaf = (i) => near.some((d) => rest[i + d] > most);
    for (let s = 0; s < on.length; s++) {
      if (on[s] < 2 || seen[s]) continue; const st = [s]; seen[s] = 1; const b = { x0: CW, y0: CH, x1: 0, y1: 0, a: 0, dk: 0, px: 0, lf: 0 };
      while (st.length) {
        const i = st.pop(), x = i % CW, y = (i / CW) | 0; b.a++; if (leaf(i)) b.lf++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
        for (let q = 0; q < 4; q++) { const j = (y * 2 + (q >> 1)) * W + x * 2 + (q & 1); b.px++; if (f[j] < bg[j] - 9) b.dk++; }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const u = x + dx, v = y + dy, j = v * CW + u; if (u >= 0 && v >= 0 && u < CW && v < CH && on[j] >= 2 && !seen[j]) { seen[j] = 1; st.push(j); } }
      }
      if (b.a >= 3) out.push(b);
    }
    for (let again = true; again;) { // a car is often seen in pieces (its windows, its wheels)
      again = false;
      for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j]; if (a.x0 > b.x1 + 3 || b.x0 > a.x1 + 3 || a.y0 > b.y1 + 2 || b.y0 > a.y1 + 2) continue;
        out[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), a: a.a + b.a, dk: a.dk + b.dk, px: a.px + b.px, lf: a.lf + b.lf }; out.splice(j, 1); again = true; break;
      }
    }
    return out.filter((b) => b.a >= 7).map((b) => Object.assign(b, { cx: (b.x0 + b.x1 + 1) / 2, cy: (b.y0 + b.y1 + 1) / 2, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 })).sort((a, b) => b.a - a.a).slice(0, 8);
  }
  _done(t, all) {
    const out = [];
    this.tracks = this.tracks.filter((k) => {
      const l = k.p[k.p.length - 1], f = k.p[0]; if (!all && t - l.t < 0.7 && l.t - f.t < 20) return true;
      k.over = true; if (this.gone && went(k.p)) this.gone.push(k.p); const go = passed(k.p); if (go) out.push(Object.assign(go, { k })); return false;
    });
    return out;
  }
  end(t) { return this._done(t, true); }
  // How far the camera itself turned between two moments of the last fourteen seconds.
  shift(t1, t2) { const near = (t) => (this.film || []).reduce((m, x) => (!m || Math.abs(x.t - t) < Math.abs(m.t - t) ? x : m), null), a = near(t1), b = near(t2); return a && b && Math.abs(a.t - t1) < 0.5 && Math.abs(b.t - t2) < 0.5 ? shifted(a.f, b.f) : null; }
  // Is something moving through the picture at this moment? (core/nights.js: that is when it's recorded.) Somebody on foot, far away, is small and thin, so this asks for less than a car going past does;
  // a branch in the wind goes nowhere. only: something big, that goes a long way (for a night with a storm).
  going(t, only) {
    for (const k of this.tracks) {
      if (t - k.p[k.p.length - 1].t <= 0.5 && went(k.p, only)) return k;
    }
    return null;
  }
}
// A bush in the wind: a lot of movement, to and fro, that gets nowhere. (A car that comes nearer goes sideways just as little, but it grows.)
function sways(p) {
  if (p.length < 7) return false; let way = 0, lo = 99, hi = 0; for (let i = 0; i < p.length; i++) { if (i) way += Math.abs(p[i].cx - p[i - 1].cx); lo = Math.min(lo, p[i].cx); hi = Math.max(hi, p[i].cx); }
  const n = Math.ceil(p.length / 3), mid = (l) => l.map((b) => b.a).sort((a, b) => a - b)[l.length >> 1], grows = mid(p.slice(-n)) / mid(p.slice(0, n)); return hi - lo < 24 && hi - lo < way * 0.3 && grows < 1.8 && grows > 0.55;
}
// Something far away and small only counts as a car when it goes one way, evenly: a moth round the lamp doesn't.
function straight(p) {
  let way = 0; for (let i = 1; i < p.length; i++) way += Math.hypot(p[i].cx - p[i - 1].cx, p[i].cy - p[i - 1].cy); const a = p[0], z = p[p.length - 1], far = Math.abs(z.cx - a.cx); return p.length > 3 && far > way * 0.85 && Math.abs(z.cy - a.cy) < far * 0.5;
}
function went(p, only) {
  p = p.filter((b) => b.a >= 10); if (p.length < (only ? 5 : 4)) return false; let x0 = 99, x1 = 0, y0 = 99, y1 = 0, a = 0; for (const b of p) { x0 = Math.min(x0, b.cx); x1 = Math.max(x1, b.cx); y0 = Math.min(y0, b.cy); y1 = Math.max(y1, b.cy); a = Math.max(a, b.a); }
  return a >= (only ? 30 : 10) && Math.hypot(x1 - x0, (y1 - y0) * 1.3) >= (only ? 16 : 5);
}
const whole = (b) => b.x0 > 0 && b.x1 < CW - 1;
// Far enough, big enough, and not as thin as somebody walking.
function passed(p) {
  p = p.filter((b) => !(b.lf > b.a * 0.5)); if (p.length < 3) return null; // (not what is mostly leaves in the wind)
  const moved = Math.max(...['x0', 'x1', 'cx'].map((k) => Math.max(...p.map((b) => b[k])) - Math.min(...p.map((b) => b[k])))), up = Math.max(...p.map((b) => b.cy)) - Math.min(...p.map((b) => b.cy));
  const big = Math.max(...p.map((b) => b.a)), shape = p.map((b) => b.w / b.h).sort((a, b) => a - b)[p.length >> 1];
  if (Math.hypot(moved, up) < 12 || big < 9 || shape < 0.75 || (big < 16 && !straight(p)) || sways(p)) return null; // (nine: a ute that is a fourteenth of the picture wide, on the far side of the road)
  return { from: p[0].t, to: p[p.length - 1].t, best: views(p), small: big < 16, dark: p.reduce((n, b) => n + b.dk, 0) / Math.max(1, p.reduce((n, b) => n + b.px, 0)) };
}
// The three moments it is seen best: whole, large, and not all at once. With some room around it.
function views(p) {
  const s = p.map((b) => ({ b, s: b.a * (whole(b) ? 1 : 0.4) })).sort((a, b) => b.s - a.s), out = [];
  for (const gap of [0.5, 0.19]) for (const x of s) if (out.length < 3 && !out.includes(x.b) && out.every((o) => Math.abs(o.t - x.b.t) >= gap)) out.push(x.b);
  return out.filter((b) => b.a >= s[0].b.a * 0.35).sort((a, b) => a.t - b.t).map((b) => roomy(b)); // (not one where only its tail is left)
}
function roomy(b) {
  const mx = Math.max(2, b.w * 0.14), my = Math.max(2, b.h * 0.2), x0 = Math.max(0, b.x0 - mx), y0 = Math.max(0, b.y0 - my), x1 = Math.min(CW, b.x1 + 1 + mx), y1 = Math.min(CH, b.y1 + 1 + my);
  return { t: b.t, x: x0 / CW, y: y0 / CH, w: (x1 - x0) / CW, h: (y1 - y0) / CH };
}

// ---- Cutting it out of the sharp picture ----
function run(args, input, most, ms, calm) { // calm: after everything else on the tablet
  return new Promise((ok, no) => {
    const p = spawn(ffmpeg(), ['-hide_banner', '-loglevel', 'error'].concat(args), { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] }), out = []; let err = '', size = 0; if (calm && p.pid) try { require('os').setPriority(p.pid, 15); } catch (e) { /* not allowed here: fine */ }
    const late = setTimeout(() => p.kill('SIGKILL'), ms || 30000);
    p.on('error', (e) => { clearTimeout(late); no(e.code === 'ENOENT' ? new Error('ffmpeg is not installed. In Termux run: pkg install ffmpeg') : e); });
    p.stdout.on('data', (d) => { size += d.length; if (size < (most || 2e7)) out.push(d); }); p.stderr.on('data', (d) => { err = (err + d).slice(-400); });
    p.on('close', (c) => { clearTimeout(late); const b = Buffer.concat(out); if (b.length || c === 0) ok(b); else no(new Error(err.trim().split('\n').pop() || 'No picture')); });
    if (input) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}
function jpegs(b) { const out = []; let i = 0; for (;;) { const e = b.indexOf(Buffer.from([0xff, 0xd9, 0xff, 0xd8]), i); out.push(b.subarray(i, e < 0 ? b.length : e + 2)); if (e < 0) break; i = e + 2; } return out.filter((x) => x.length > 200); }
// views: [{ n: which picture of it, x, y, w, h }]
function cutter(views) {
  const w = Math.max(...views.map((v) => v.w)), h = Math.max(...views.map((v) => v.h)), each = (k, size) => views.reduceRight((s, v, i) => 'if(eq(n\\,' + i + ')\\,' + Math.max(0, Math.min(1 - size, v[k] + v[k === 'x' ? 'w' : 'h'] / 2 - size / 2)).toFixed(4) + '\\,' + s + ')', '0');
  return SQUARE + 'crop=w=floor(iw*' + w.toFixed(4) + '/2)*2:h=floor(ih*' + h.toFixed(4) + '/2)*2:x=iw*' + each('x', w) + ':y=ih*' + each('y', h) + ',scale=w=min(' + (w * h > 0.9 ? 1280 : 800) + '\\,iw):h=-2';
}
// Which part of the whole picture each of those is.
function parts(views) { const w = Math.max(...views.map((v) => v.w)), h = Math.max(...views.map((v) => v.h)), at = (c, size) => Math.max(0, Math.min(1 - size, c - size / 2)); return views.map((v) => ({ t: v.t, x: at(v.x + v.w / 2, w), y: at(v.y + v.h / 2, h), w, h })); }
const JPG = ['-fps_mode', 'passthrough', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'];

// The pictures of a film piece as a bare H.264 stream, and what has to go before them.
const START = Buffer.from([0, 0, 0, 1]);
function plain(mdat) { const out = []; for (let i = 8; i + 4 < mdat.length;) { const n = mdat.readUInt32BE(i); out.push(START, mdat.subarray(i + 4, i + 4 + n)); i += 4 + n; } return Buffer.concat(out); }
function sets(moov) {
  const out = []; let i = moov.indexOf('avcC') + 9, n = moov[i++] & 31; if (i < 10) throw new Error('No H.264 picture');
  for (let k = 0; k < 2; k++) { for (; n > 0; n--) { const z = moov.readUInt16BE(i); out.push(START, moov.subarray(i + 2, i + 2 + z)); i += 2 + z; } if (!k) n = moov[i++]; }
  return Buffer.concat(out);
}

// ---- A camera that is watched all the time ----
// "Front lawn camera very glitchy" (1 January 2027). A camera on the Wi-Fi gives two streams at once at most, and its big one is six times as heavy as its small one, most of all while it turns. Watched all day
// in the big one, with a screen that shows the small one next to it, it had too much to send. So there is one stream from it at a time. Nobody looks, or a screen shows the big one (core/live.js best): the big one. A screen shows the small one: that one,
// which comes for that anyway ('sub'). Its Wi-Fi can't keep up with the big one: the small one for an hour or more ('low'). The new one runs before the old one is let go of, so nothing is missed.
const EASY_MS = 3600000, ROUGH_MS = 300000;
class Watch {
  constructor(look, id) { this.look = look; this.id = id; this.stopped = false; this.tries = 0; this.at = 0; this.passes = 0; this.rough = []; this.ease = EASY_MS; this._go(); }
  get state() { return Date.now() - this.at < 10000 ? 'watching' : this.error || 'starting'; }
  _want() { const l = this.look.live; return l.watched && l.watched(this.id) ? 'sub' : Date.now() < (this.easy || 0) && !(l.sharp && l.sharp(this.id)) ? 'low' : 'main'; } // (sharp: the screens have been told, and change to the small one in a moment)
  async _go(other) {
    if (this.stopped) return; const q = other || (this.tries % 4 === 3 ? 'low' : this._want()), old = other && this.run, me = { q, ring: [], init: [], motion: new Motion(), got: 0, times: [] }, self = this, ev = new EventEmitter(); if (old) { this.next = me; me.motion.like(old.motion); } else this.run = me;
    me.sink = Object.assign(ev, { along: true, destroyed: false, writeHead() {}, write(b) { try { self._piece(me, b); } catch (e) { self.error = e.message; this.destroy(); } }, end() { this.destroy(); }, destroy() { if (this.destroyed) return; this.destroyed = true; ev.emit('close'); } });
    Object.defineProperty(me.sink, 'writableLength', { get: () => (me.dec ? me.dec.stdin.writableLength : 0) });
    ev.on('close', () => { if (me.clip) me.clip.stop(); if (me.dec) { try { me.dec.stdin.end(); me.dec.kill('SIGKILL'); } catch (e) { /* gone */ } } if (this.next === me) { this.next = null; this.later = Date.now() + 20000; } if (this.run !== me || this.stopped) return; this.tries = Date.now() - (me.since || Date.now()) > 60000 ? 0 : this.tries + 1; this.timer = setTimeout(() => this._go(), Math.min(20000, 1500 * Math.pow(1.7, this.tries))); if (this.timer.unref) this.timer.unref(); });
    if (!this.pulse) { this.pulse = setInterval(() => this._beat(), 1000); if (this.pulse.unref) this.pulse.unref(); }
    try { await this.look.live.serveDirect(this.id, q, null, me.sink); me.since = Date.now(); } catch (e) { if (this.run === me) this.error = e.message; me.sink.destroy(); }
  }
  _beat() {
    const me = this.run, x = this.next, n = Date.now(); if (!me || this.stopped) return;
    if (x && x.since && n - x.since > 12000) return x.sink.destroy(); if (!me.sink.destroyed && me.since && n - Math.max(me.since, this.at) > 20000) { this.error = 'The camera stopped sending video'; return me.sink.destroy(); } // (a stream that hangs is let go of and asked for again)
    if (me.q === 'main' && me.since && n - me.since > 3600000) this.ease = EASY_MS;
    if (x || me.sink.destroyed || !me.since || n < (this.later || 0)) return; let q = this._want(); if (q === 'main' && this.tries % 4 === 3) q = 'low'; if (q === me.q) return;
    if (q === 'sub' ? this.look.live.ready(this.id) : !me.clip || n - (this.wanted = this.wanted || n) > 120000) { this.wanted = 0; this._go(q); } // (back to its own stream only when nothing is being recorded)
  }
  // The new stream has its first picture: it takes over. What was still on its way through the old one counts.
  _over(me) {
    const old = this.run; this.run = me; this.next = null; if (!old) return; for (const g of old.motion.end(old.motion.now || 0)) this._went(old, g); old.sink.destroy(); if (old.q === 'sub' && this.look.live.done) this.look.live.done(this.id, 'sub');
  }
  // How well the big one gets here. (A camera gives fifteen pictures a second; on Wi-Fi that can't keep up they come in bursts, with a second and more of nothing in between.)
  _bursts(me) {
    const n = Date.now(), gap = n - (me.came || n); me.came = n; if (me.q !== 'main' || n - direct.held() < 1500 || gap < 1200) return; this.rough = this.rough.filter((x) => n - x < ROUGH_MS).concat(n);
    if (this.rough.length >= 6) { this.rough = []; this.easy = n + this.ease; console.log('[lookout] ' + this.id + ': its Wi-Fi can\'t keep up with the big picture, so the small one for ' + Math.round(this.ease / 3600000) + ' h'); this.ease = Math.min(8 * EASY_MS, this.ease * 2); if (this.look.live.small) this.look.live.small(this.id, this.easy); }
  }
  _piece(me, b) {
    const type = b.toString('latin1', 4, 8);
    if (type === 'ftyp' || type === 'moov') { me.init.push(b); if (type === 'moov') me.scale = direct.scaleOf(b); return; }
    const s = direct.stampOf(b.subarray(0, b.readUInt32BE(0))), key = direct.isKey(b.subarray(b.readUInt32BE(0))), t = s && me.scale ? s.t / me.scale : 0;
    if (!me.dec) { // one in three of its pictures is plenty to see something move (a camera gives fifteen a second)
      if (!key) return; const dur = s && me.scale ? b.readUInt32BE(s.dur) / me.scale : 0; me.step = dur > 0.01 && dur < 0.5 ? Math.max(1, Math.round(1 / dur / FPS)) : 3; this._decoder(me); me.dec.stdin.write(sets(Buffer.concat(me.init)));
    }
    this._bursts(me); const r = { b, key, t, at: Date.now() }; me.times.push(t); me.ring.push(r); if (me.clip) me.clip.add(r); const old = Date.now() - RING_MS; let cut = -1; for (let i = 1; i < me.ring.length && me.ring[i].at < old; i++) if (me.ring[i].key) cut = i; if (cut > 0) me.ring.splice(0, cut);
    if (me.ring.length > 900) me.ring.splice(0, me.ring.length - 900);
    me.dec.stdin.write(plain(b.subarray(b.readUInt32BE(0))));
  }
  // It gets the bare pictures one by one (not as a film: ffmpeg collects seconds of that before it begins), so picture number n out of it is number n * step that went in.
  // (No '-fflags nobuffer': that keeps it two and a half seconds behind, measured.)
  _decoder(me) {
    const p = me.dec = spawn(ffmpeg(), ['-hide_banner', '-loglevel', 'error', '-threads', '1', '-probesize', '32', '-analyzeduration', '1', '-fpsprobesize', '0', '-flags', 'low_delay', '-f', 'h264', '-i', 'pipe:0', '-an', '-vf', 'select=not(mod(n\\,' + me.step + ')),scale=' + W + ':' + H + ':flags=area,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-flush_packets', '1', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    try { require('os').setPriority(p.pid, 10); } catch (e) { /* not allowed here: fine */ } // the screen and the cameras go first
    let err = ''; p.stderr.on('data', (d) => { err = (err + d).slice(-300); }); p.stdin.on('error', () => {}); p.on('error', (e) => { this.error = e.code === 'ENOENT' ? 'ffmpeg is not installed' : e.message; me.sink.destroy(); });
    p.on('close', () => { if (!me.sink.destroyed) { this.error = err.trim().split('\n').pop() || 'The picture couldn\'t be read'; me.sink.destroy(); } });
    let rest = Buffer.alloc(0); p.stdout.on('data', (d) => {
      rest = rest.length ? Buffer.concat([rest, d]) : d; let i = 0;
      for (; rest.length - i >= W * H; i += W * H) { const at = me.got++ * me.step, t = me.times[at - (me.cut || 0)]; if (me.times.length > 2000) { me.cut = (me.cut || 0) + 1000; me.times.splice(0, 1000); } if (t === undefined) continue; if (this.next === me) this._over(me); if (this.run !== me || me.sink.destroyed) return; this.at = Date.now(); this.error = null; this.behind = me.ring.length ? Math.max(0, me.ring[me.ring.length - 1].t - t) : 0; const l = me.motion.feed(rest.subarray(i, i + W * H), t); for (const g of l) this._went(me, g); if (this.look.nights) this.look.nights.frame(this, me, t, l.length > 0); }
      rest = Buffer.from(rest.subarray(i));
    });
  }
  // It goes past: sharp pictures of it out of the last seconds, and the film for if it's the one. Asked about at once; and once more with the best pictures when it has gone, unless it was clear already.
  async _went(me, g) {
    if (!this.look.looks(this.id)) return; // (only recorded, then)
    if (!g.early) { if (!g.turn) this.passes++; const was = g.k.first && await g.k.first; if (was === 'yes' || g.k.clear || (was === 'no' && g.dark < 0.5)) return; } // (clear: what was seen while it went past can't be the one, however good the next pictures are)
    const p = this._look(me, g); if (g.early) g.k.first = p; return p;
  }
  async _look(me, g) {
    const at = Date.now() - Math.max(0, (me.ring.length ? me.ring[me.ring.length - 1].t : g.to) - g.best[0].t) * 1000, dim = me.motion.level < 60;
    try {
      const near = (t) => me.ring.reduce((m, r, i) => (Math.abs(r.t - t) < Math.abs(me.ring[m].t - t) ? i : m), 0), key = (i) => { while (i > 0 && !me.ring[i].key) i--; return i; };
      const spots = g.best.map((v) => Object.assign({ i: near(v.t) }, v)), a = key(spots[0].i), z = spots[spots.length - 1].i, part = me.ring.slice(a, z + 2), head = Buffer.concat(me.init);
      const vs = spots.filter((v, i) => !i || v.i !== spots[i - 1].i), pick = vs.map((v) => 'eq(n\\,' + (v.i - a) + ')').join('+');
      const pics = jpegs(await run(['-threads', '2', '-f', 'mp4', '-i', 'pipe:0', '-an', '-vf', 'select=' + pick + ',' + cutter(vs)].concat(JPG), Buffer.concat([head].concat(part.map((r) => r.b)))));
      if (!pics.length) throw new Error('No sharp picture of it');
      return await this.look.check({ cam: this.id, at, pics, parts: parts(vs), shift: (a, b) => me.motion.shift(a, b), dark: g.dark, dim, k: g.k, early: g.early, turn: g.turn, small: g.small, film: async (file) => {
        for (let i = 0; i < 40 && !g.k.over; i++) await wait(250); await wait(1200); const from = key(Math.max(0, near(g.from - 1))), to = near(g.k.p[g.k.p.length - 1].t + 1.5); await run(['-f', 'mp4', '-i', 'pipe:0', '-c', 'copy', '-movflags', '+faststart', '-y', file], Buffer.concat([head].concat(me.ring.slice(from, to + 1).map((r) => r.b))));
      } });
    } catch (e) { this.look.note('Something went past, but: ' + e.message); }
  }
  // A still of it: the last full picture that came anyway, rather than one more stream from the camera.
  still() { const me = this.run, r = me && Date.now() - this.at < 10000 && me.ring.filter((x) => x.key).pop(); if (!r) return null; const f = path.join(os.tmpdir(), 'hub-still-' + process.pid + '-' + String(this.id).replace(/[^\w-]/g, '_') + '.mp4'); fs.writeFileSync(f, Buffer.concat(me.init.concat(r.b)), { mode: 0o600 }); return f; }
  stop() { this.stopped = true; clearTimeout(this.timer); clearInterval(this.pulse); for (const x of [this.next, this.run]) if (x && x.sink) x.sink.destroy(); }
}

// ---- A recording (Arlo) ----
// What went past in it: [{ from, to, best, dark }], or else the moments with the most movement, so nothing is missed because it stood still in the middle.
async function goThrough(file, calm) {
  const raw = await run(['-threads', '2', '-i', file, '-an', '-t', '150', '-vf', 'fps=' + FPS + ',scale=' + W + ':' + H + ':flags=area,format=gray', '-f', 'rawvideo', 'pipe:1'], null, 3e7, 90000, calm), size = W * H, n = Math.floor(raw.length / size); if (!n) throw new Error('That recording is empty');
  const at = (i) => raw.subarray(i * size, (i + 1) * size), some = Array.from({ length: Math.min(9, n) }, (x, i) => at(Math.floor((i + 0.5) * n / Math.min(9, n)))), bg = new Uint8Array(size), v = new Array(some.length);
  for (let i = 0; i < size; i++) { for (let k = 0; k < some.length; k++) v[k] = some[k][i]; v.sort((a, b) => a - b); bg[i] = v[v.length >> 1]; }
  const first = new Motion(bg); first.fixed = true; for (let i = 0; i < n; i++) first.feed(at(i), i / FPS); // (once, to know where the leaves are)
  const m = new Motion(bg), out = []; m.fixed = m.learnt = true; m.rest = first.rest; m.gone = []; // (everything that moved, somebody on foot as well)
  let sum = 0; for (let i = 0; i < n; i++) { out.push(...m.feed(at(i), i / FPS).filter((g) => !g.early)); sum += m.level; } out.push(...m.end(n / FPS));
  const size2 = (g) => Math.max(...g.best.map((b) => b.w * b.h)), l = out.sort((a, b) => size2(b) - size2(a)).slice(0, 4);
  if (!l.length && m.most.length) { const p = []; for (const x of m.most) if (p.length < 3 && p.every((o) => Math.abs(o.t - x.t) > 1)) p.push(roomy(Object.assign({}, x.box, { t: x.t }))); p.sort((a, b) => a.t - b.t); l.push({ from: p[0].t, to: p[p.length - 1].t, best: p, dark: 1 }); }
  return { list: l, moves: m.gone, dim: sum / n < 60, len: n / FPS };
}
const cutClip = async (file, g) => { const out = []; out.parts = []; for (const v of g.best) for (const j of jpegs(await run(['-ss', Math.max(0, v.t).toFixed(2), '-i', file, '-frames:v', '1', '-vf', cutter([v])].concat(JPG)).catch(() => Buffer.alloc(0)))) { out.push(j); out.parts.push(parts([v])[0]); } return out; };

// ---- Is it the one? ----
const ASK = 'You help a family look out for ONE particular vehicle with their security camera.\n';
const RULES = 'Is it the same vehicle, or one that looks the same? Compare the kind of body (ute, van, car; single or double cab), its colour, and what is on it: canopy or open tray, roof racks, bull bar or nudge bar, side steps, wheels, signwriting, damage. ' +
  'The camera may be far away, blurred, in other light, from the other side, or black and white at night (then only light or dark can be told, and lights may dazzle).\n' +
  'What moved is in the middle of the pictures. When that is a person, an animal, a shadow or a branch, and a vehicle is only parked behind it, the answer is "no".\n' +
  '"yes": the body and everything that can be seen match, and nothing is different.\n"maybe": the same kind of vehicle, but too little can be seen to be sure.\n"no": another kind of body or another colour, or something that can be seen is different, or there is no vehicle in the pictures. Most are "no".\n' +
  'Answer with JSON only: {"what":"the vehicle the camera saw, in a few words","body":"ute, van, truck, suv, car or none","colour":"its colour, or unknown","driving":true or false,"same":"yes, maybe or no","why":"one short sentence","plate":"its number plate if you can really read it, else empty"}';
// "I just got another false alert on the front lawn that there was [the truck], and it had zoomed into the bush." (1 January 2027) Shown a photo of a truck and then a bush, and asked whether it's the same, Google
// said yes. So the first question is only what is there, and never says what is looked for. No vehicle, or none that drives: that was it, whatever else might be said.
const WHAT = 'Something moved in these pictures of a home security camera, taken moments apart. Mostly that is only a bush, a hedge or a tree in the wind, a shadow, rain, a light, an insect, an animal or somebody on foot, and there is no vehicle at all: then the list is empty. ' +
  'First say what is really in the middle of the pictures. Then list the vehicles whose shape you can really see (body, windows, wheels or lights). A dark patch among leaves is not a vehicle.\n' +
  'Answer with JSON only: {"what":"what is in the middle, in a few words","vehicles":[{"picture":which picture, from 1,"body":"ute, van, truck, suv, car or unclear","colour":"its colour, or unknown in black and white","driving":true or false (false when it stays where it is compared with what is around it),"sure":0 to 100, how sure you are that it is a vehicle,"box":[top,left,bottom,right, 0 to 1000]}]}. A vehicle that is in two of the pictures is listed twice.';
const { json, quotaDay } = require('./gemini');

class Lookout extends EventEmitter {
  // ask(parts) -> what Google says; recordings: the Arlo adapter's events
  constructor({ store, registry, live, ask, dir, eye }) {
    super(); Object.assign(this, { store, registry, live, ask, eye: eye || null, late: [], spare: 6, spared: Date.now(), dir: dir || path.join(path.dirname(store.FILE), 'lookout'), watches: new Map(), log: [], clips: [], done: new Set(), line: [], waiting: 0 });
  }
  get d() { const db = this.store.load(); if (!db.lookout) db.lookout = { on: false, photos: [], not: [], cams: null, until: '21:00', again: '07:00', light: null, seen: [], what: '' }; return db.lookout; }
  note(t) { this.log.unshift({ at: Date.now(), t }); this.log.length = Math.min(this.log.length, 12); console.log('[lookout] ' + t); this.emit('change'); }
  file(name) { return /^[a-z0-9-]+\.(jpg|mp4)$/.test(name) ? path.join(this.dir, name) : null; }
  _put(name, b) { fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(this.file(name), b, { mode: 0o600 }); return name; }
  _drop(name) { try { if (name) fs.unlinkSync(this.file(name)); } catch (e) { /* gone */ } }

  cameras() { const s = this.store.load().settings || {}; return this.registry.list().filter((d) => d.kind === 'camera' && !d.hidden && (d.adapter === 'arlo' ? s.showEmptyCameras || this._used(d, s.wallCameras || []) : this.live.canPlay(d))); }
  // "There's a camera that says door and then doorbell. It should only be doorbell." (1 January 2027) An old one that is still on the Arlo account but never sends anything isn't one of theirs.
  // The page with all the cameras leaves it out as well (wallCameras in public/app.js).
  _used(d, pick) {
    const s = d.state || {}, lib = this.library || [], does = (x) => !!(x.state || {}).lastMotion || lib.some((r) => r.cam === x.id); if (does(d)) return true;
    if (!(s.hasPicture || s.battery != null)) return false; if (pick.length) return pick.includes(d.id);
    return !this.registry.list().some((x) => x.adapter === 'arlo' && x.kind === 'camera' && x !== d && does(x)); // (the others do see something, this one never: an old one)
  }
  // Until somebody chooses: the ones at the road; when none is called that, every one that isn't inside the house.
  cams() { const l = this.cameras(), d = this.d; if (d.cams) return l.filter((c) => d.cams.includes(c.id)); const out = l.filter((c) => !INSIDE.test(c.name + ' ' + (c.room || ''))), road = out.filter((c) => ROAD.test(c.name)); return road.length ? road : out; }
  // "I've been having some false alerts with [the truck] on the patio. I only need to look for it on the doorbell, front lawn and garage." (1 January 2027) Once: back to those, and what the others took for it goes.
  _road() {
    const d = this.d; if (d.road || !this.cameras().some((c) => ROAD.test(c.name))) return; d.road = true; d.cams = null;
    for (const s of d.seen.filter((x) => x.sure !== 'sure' && !ROAD.test(x.name))) { this.emit('wrong', s); this._drop(s.pic); this._drop(s.film); d.seen = d.seen.filter((x) => x !== s); } this.store.save(); this.emit('change');
  }
  lights() { return this.registry.list().filter((d) => d.adapter === 'nanoleaf' && !d.hidden); }
  light() { const l = this.lights(); return l.find((x) => x.id === this.d.light) || l.find((x) => /^NL22/i.test((x.info || {}).model || '') || /triang/i.test(x.name)) || l.find((x) => /bed/i.test((x.room || '') + x.name)) || l[0] || null; }
  night(t) { const d = this.d, n = new Date(t || Date.now()), m = n.getHours() * 60 + n.getMinutes(), at = (s) => { const q = String(s).split(':').map(Number); return q[0] * 60 + (q[1] || 0); }, a = at(d.until), b = at(d.again); return a === b ? false : a < b ? m >= a && m < b : m >= a || m < b; }

  // Every few seconds: are the right cameras watched?
  start() { if (this.timer) return; this._road(); this.sync(); const soon = setTimeout(() => this._again().catch(() => {}), 60000); if (soon.unref) soon.unref(); this.timer = setInterval(() => this.sync(), 5000); if (this.timer.unref) this.timer.unref(); }
  looks(id) { const d = this.d; return !!(d.on && d.photos.length) && this.cams().some((c) => c.id === id); }
  sync() {
    const d = this.d, want = d.on && d.photos.length ? this.cams().filter((c) => c.adapter !== 'arlo').map((c) => c.id) : []; if (this.nights) { this.nights._up(); for (const id of this.nights.wants()) if (!want.includes(id)) want.push(id); }
    for (const [id, w] of this.watches) if (!want.includes(id)) { w.stop(); this.watches.delete(id); }
    for (const id of want) if (!this.watches.has(id)) this.watches.set(id, new Watch(this, id));
    const old = (d.seen || []).filter((x) => Date.now() - x.at > KEEP_MS).concat((d.seen || []).slice(KEEP)); if (old.length) { old.forEach((x) => { this._drop(x.pic); this._drop(x.film); }); d.seen = d.seen.filter((x) => !old.includes(x)); this.store.save(); }
  }
  stop() { clearInterval(this.timer); this.timer = null; for (const w of this.watches.values()) w.stop(); this.watches.clear(); }

  // ---- The photo of the one to look for ----
  async addPhoto(jpg) {
    if (!(jpg && jpg.length > 500 && jpg[0] === 0xff && jpg[1] === 0xd8)) throw new Error('That isn\'t a photo'); const d = this.d;
    const r = json(await this.ask([{ text: ASK + 'This photo, perhaps a screenshot of a phone, shows the vehicle to look for.' }, { jpeg: jpg }, { text: 'Describe the vehicle so that it can be recognised on a camera: kind of body, make and model if you are fairly sure, colour, and what stands out (canopy, racks, bars, steps, wheels, signwriting, damage). Nothing about people. ' +
      'Answer with JSON only: {"vehicle":true or false,"what":"one or two short sentences","name":"two or three words, such as green ute","shade":"dark, light or other","box":[top,left,bottom,right of the vehicle, 0 to 1000]}' }]));
    if (!r.vehicle) throw new Error('There is no car or truck to be seen in that photo. Try another one.');
    const b = Array.isArray(r.box) && r.box.length === 4 ? r.box.map(Number) : [], good = b.every((n) => n >= 0 && n <= 1000) && b[2] - b[0] > 30 && b[3] - b[1] > 30, y = good ? Math.max(0, b[0] - 25) / 1000 : 0, x = good ? Math.max(0, b[1] - 25) / 1000 : 0;
    const cut = good ? await run(['-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0', '-frames:v', '1', '-vf', cutter([{ x, y, w: Math.min(1, (b[3] + 25) / 1000) - x, h: Math.min(1, (b[2] + 25) / 1000) - y }])].concat(JPG), jpg).catch(() => jpg) : jpg;
    d.photos = d.photos.concat(this._put('photo-' + Date.now().toString(36) + '.jpg', cut)).slice(-4); d.what = d.photos.length > 1 && d.what ? d.what : String(r.what || '').slice(0, 300); d.name = d.photos.length > 1 && d.name ? d.name : String(r.name || 'truck').slice(0, 40).toLowerCase().replace(/^(?:a|the) /, ''); d.shade = r.shade === 'dark' ? 'dark' : r.shade === 'light' ? 'light' : 'other';
    d.on = true; this.store.save(); this.note('Looking for: ' + d.what); this.sync(); return d.name;
  }

  // ---- Something went past ----
  // pics: of one thing going past. Three are asked about at the same time at most, one that goes past now before a recording; and again later when Google doesn't answer: none is skipped.
  // "You need to fix this so it doesn't use all the quota. I need this running properly." (1 January 2027) On a busy road every car was up to four questions to Google, and by five o'clock there were none left.
  // Now the tablet's own eye looks first (core/eye.js): a bush, somebody on foot, a parked car or a white hatchback is no question any more. Only what might be the one is.
  async check(x) {
    const d = this.d; if (!d.photos.length || (!d.on && !x.old)) return null; const day = new Date().toDateString(); if (this.day !== day) { this.day = day; this.passed = 0; } this.passed++;
    if (d.shade === 'dark' && !x.dim && x.dark < 0.12) { this.emit('change'); return null; } // in daylight, lighter than the road all over
    // Something tiny in the dark is mostly a moth at the lamp: three of those in ten minutes are asked about, no more, so that there are questions left for the cars.
    if (x.small && x.dim) { this.tiny = (this.tiny || []).filter((y) => Math.abs(y.at - x.at) < 600000); if (this.tiny.filter((y) => y.cam === x.cam).length >= 3) return null; this.tiny.push({ at: x.at, cam: x.cam }); }
    const eye = await this._eye(x); if (eye === 'no') { if (x.k) x.k.clear = true; this.emit('change'); return 'no'; } if (eye === 'none') { this.emit('change'); return x.early ? null : 'no'; }
    if (this._asks() >= MOST_A_DAY) { if (!this.many) { this.many = true; this.note('So many cars today that Google isn\'t asked about any more of them'); } return null; } this.many = false;
    if (this.out > Date.now()) return this._keep(x); // nothing left at Google for now: this one waits
    return new Promise((ok, no) => { this.line.push({ x, ok, no }); this.line.sort((a, b) => !!a.x.old - !!b.x.old); this._next(); });
  }
  // What the tablet itself sees: 'ask' (it could be the one), 'no' (a vehicle that can't be), 'none' (no vehicle that drives). When it sees nothing that's mostly right, but it isn't the last word on it: a few of
  // those an hour are still asked about, and more in the dark, where it sees less. The one that is looked for must never be missed.
  async _eye(x) {
    if (!this.eye || !this.eye.ok) return 'ask'; let l; try { l = await this.eye.vehicles(x.pics, x.dim, !!x.turn); } catch (e) { return 'ask'; }
    const d = this.d, go = this._drives(l, x), now = Date.now();
    if (!go.some((v) => v.sure >= 35)) { this.spare = Math.min(8, this.spare + (now - this.spared) / (x.dim ? 300000 : 1200000)); this.spared = now; if (x.early || this.spare < 1) return 'none'; this.spare--; return 'ask'; }
    // (A black one in far too light a picture still is darker than its surroundings. Something it's hardly sure of only counts when it is really dark.)
    const could = (v) => (d.shade === 'dark' ? v.dark >= 0.3 || (v.sure >= 35 && !(v.light > 1 || (v.strong > 0.38 && /red|orange|yellow|green|blue|purple/.test(v.colour)))) : d.shade === 'light' ? v.dark < 0.6 || v.light > 0.6 : true); return x.dim || go.some(could) ? 'ask' : 'no';
  }
  // Google's day: its free questions come back at midnight in California. How many were used is kept, also when the hub starts again.
  _asks(n) { const d = this.d, day = quotaDay(); if (!d.asks || d.asks.day !== day) d.asks = { day, n: 0 }; if (n) { d.asks.n += n; this.store.save(); } return d.asks.n; }
  // Google has nothing left: no use in asking on and on. What could be the one is kept (its pictures, in memory) and looked at as soon as there is an answer again; a try every quarter of an hour.
  _rest(e) { if (!e.quota) return false; this.outs = (this.outs || 0) + 1; this.out = Date.now() + (this.outs < 3 ? 15 : 30) * 60000; clearTimeout(this.wake); this.wake = setTimeout(() => this._late(), this.out - Date.now() + 1000); if (this.wake.unref) this.wake.unref(); return true; }
  _keep(x) { if (x.early) return null; const turned = {}, p = x.parts || []; if (x.shift) for (const a of p) for (const b of p) if (a.t < b.t) turned[a.t + '-' + b.t] = x.shift(a.t, b.t); // (how far the camera turned is only known for a while)
    this.late.push(Object.assign({}, x, { film: null, k: null, shift: x.shift && ((a, b) => turned[a + '-' + b] || null) })); if (this.late.length > 80) this.late.shift(); this.emit('change'); return null; }
  async _late() {
    if (this.lating) return; this.lating = true;
    try { while (this.late.length && !(this.out > Date.now())) { const x = this.late.shift(); await new Promise((ok) => { this.line.push({ x: Object.assign(x, { late: true }), ok, no: ok }); this._next(); }); await wait(1500); } } finally { this.lating = false; this.emit('change'); }
  }
  _next() {
    while (this.line.length && this.waiting < (this.line[0].x.old ? 1 : 4)) { const { x, ok, no } = this.line.shift(); this.waiting++; this._judge(x).then(ok, no).finally(() => { this.waiting--; this._next(); }); }
  }
  async _say(pics, turn) {
    const d = this.d, pic = (n) => ({ jpeg: fs.readFileSync(this.file(n)) }), not = (d.not || []).slice(-3);
    const r = json(await this.ask([{ text: ASK + 'The vehicle to look for: ' + d.what }].concat(d.photos.map(pic), not.length ? [{ text: 'These look a bit like it but are NOT it, the family says:' }].concat(not.map(pic)) : [], [{ text: turn ? 'The camera was turning to follow something, so these are whole pictures, a second or so apart. Look at every vehicle in them, also a small one or one at the edge, and answer about the one most like it. One that is plainly parked (it stays in the same place compared with what is around it) is a "no":' : 'The camera just saw this go past (the same one, at different moments):' }], pics.slice(0, 3).map((j) => ({ jpeg: j })), [{ text: RULES }])));
    if (!/^(?:yes|no|maybe)/i.test(String(r.same).trim())) throw new Error('The answer wasn\'t clear'); return r; // (never taken for a "no": it's asked again)
  }
  // What is there at all? Gives back what was in the middle, and the vehicles that may be driving.
  async _what(x) {
    const r = json(await this.ask(x.pics.slice(0, 3).map((j) => ({ jpeg: j })).concat({ text: WHAT }))); if (!Array.isArray(r.vehicles)) throw new Error('The answer wasn\'t clear');
    const d = this.d, all = r.vehicles.filter((v) => v && !(Number(v.sure) < 60) && !/^(?:none|no\b|nothing|person|animal|bush|tree)/i.test(v.body || '')).map((v) => Object.assign({}, v, { n: Math.max(1, Math.min(x.pics.length, Math.round(Number(v.picture)) || 1)) - 1, box: Array.isArray(v.box) && v.box.length === 4 && v.box.every((q) => q >= 0 && q <= 1000) && v.box[2] - v.box[0] > 8 && v.box[3] - v.box[1] > 8 ? v.box.map(Number) : null }));
    return { what: String(r.what || ''), all, list: this._drives(all, x).filter((v) => v.driving !== false && !(d.shade === 'dark' && !x.dim && pale(v.colour))) };
  }
  // Is it parked? Measured: the same place in the whole picture at two moments, also when the camera itself turned in between. (A bush that moves in front of somebody's parked ute is not the ute going past.)
  _drives(all, x) {
    if (!x.parts) return all; const at = (v) => { const p = x.parts[v.n]; return v.box && p ? { t: p.t, n: v.n, l: p.x + p.w * v.box[1] / 1000, r: p.x + p.w * v.box[3] / 1000, u: p.y + p.h * v.box[0] / 1000, d: p.y + p.h * v.box[2] / 1000 } : null; };
    const turned = {}, turn = (a, b) => { const k = a.n + '-' + b.n; if (!(k in turned)) turned[k] = x.shift ? x.shift(a.t, b.t) : { x: 0, y: 0 }; return turned[k]; };
    return all.filter((v) => { const a = at(v); if (!a) return true; let still = 0; for (const o of all) { const b = at(o); if (!b || o.n === v.n || Math.abs(b.t - a.t) < 0.15) continue; const s = a.n < b.n ? turn(a, b) : turn(b, a), q = a.n < b.n ? 1 : -1; if (!s) continue;
      const go = Math.max(Math.abs(b.l - a.l - q * s.x), Math.abs(b.r - a.r - q * s.x), Math.abs(b.u - a.u - q * s.y), Math.abs(b.d - a.d - q * s.y)); if (go < Math.max(x.turn ? 0.03 : 0.012, (a.r - a.l) * 0.07)) still++; } return !still; });
  }
  async _judge(x) {
    let r = null, why = '', see = null, same = 'no', plain = false; const fine = () => { this.problem = null; this.outs = 0; if (this.out) { this.out = 0; this._late().catch(() => {}); } };
    for (const ms of [0, 4000, 20000, 60000, 180000]) {
      if (ms) await wait(ms); if (this.out > Date.now()) return this._keep(x);
      try {
        if (!see) { see = await this._what(x); this._asks(1); fine(); } if (!see.list.length) { r = { what: see.what || 'nothing' }; break; }
        if (see.list.every((v) => /^(?:car|hatch|sedan|saloon|coupe)/i.test(v.body || '') && Number(v.sure) >= 85) && /ute|truck|van/.test(bodyOf(this.d.name) || bodyOf(this.d.what))) { plain = true; r = { what: [see.list[0].colour, see.list[0].body].filter((t) => t && !/unknown/i.test(t)).join(' '), body: 'car' }; break; } // (an ordinary car, plain to see: no need to compare it)
        r = await this._say(x.pics, x.turn); this._asks(1); same = this._fits(r, x); fine(); break;
      } catch (e) { why = e.message; this.problem = { at: Date.now(), error: why, quota: !!e.quota }; if (this._rest(e)) return this._keep(x); if (x.old || x.early) break; }
    }
    if (!r && x.early) return null; // (asked about again in a moment, when it has gone past)
    if (!r) { this.note('Something went past ' + this._name(x.cam) + ', but Google didn\'t answer: ' + why); return null; } if (plain && x.k) x.k.clear = true;
    // What was seen without a hint has to fit as well: a car or an SUV then can only be a "might be".
    const d = this.d, want = bodyOf(d.name) || bodyOf(d.what), like = (v) => { const is = bodyOf(v.body); return !want || !is || is === want || (/ute|truck/.test(want) && /ute|truck/.test(is)); }; if (same !== 'no' && !see.list.some(like)) same = same === 'yes' ? 'maybe' : 'no';
    const one = see.list.concat(see.all.filter((v) => v.driving !== false))[0];
    this.emit('judged', { cam: x.cam, at: x.at, what: String(r.what || ''), body: bodyOf(r.body) || (one ? bodyOf(one.body) || 'car' : '') }); this.note((x.old ? 'Recording: ' : x.late ? 'Looked at afterwards: ' : '') + this._name(x.cam) + ': ' + String(r.what || 'nothing').slice(0, 80) + (same === 'no' ? '' : same === 'yes' ? ' · that\'s the one' : ' · might be the one'));
    if (same === 'no' || (same === 'maybe' && x.early)) return same; // (not sure yet: the best pictures of it are still to come)
    return this._seen(Object.assign({}, x, { shows: await this._show(x, see.list) }), same, r);
  }
  // The picture on the card: the one with the most of it, and close to it.
  async _show(x, list) {
    const size = (v) => (v.box ? (v.box[2] - v.box[0]) * (v.box[3] - v.box[1]) : 1), v = list.slice().sort((a, b) => size(b) - size(a))[0], j = x.pics[v ? v.n : Math.min(1, x.pics.length - 1)]; if (!v || !v.box || size(v) > 4e5) return j;
    const [u, l, b, r] = v.box, mx = (r - l) * 0.3, my = (b - u) * 0.4, X = Math.max(0, l - mx) / 1000, Y = Math.max(0, u - my) / 1000;
    return run(['-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0', '-frames:v', '1', '-vf', cutter([{ x: X, y: Y, w: Math.min(1, (r + mx) / 1000) - X, h: Math.min(1, (b + my) / 1000) - Y }])].concat(JPG), j, 2e7, 8000).then((c) => (c.length > 500 ? c : j), () => j);
  }
  // What it took for the ute before it looked this way: every picture that nobody said is right is looked at once more, and goes when there is no vehicle like that in it.
  async _again() {
    const d = this.d; if (d.looked || !d.photos.length) return; d.looked = true; this.store.save();
    for (const s of d.seen.filter((x) => x.sure !== 'sure')) {
      let see; try { see = await this._what({ pics: [fs.readFileSync(this.file(s.pic))], dim: true }); this._asks(1); } catch (e) { if (!/ENOENT/.test(e.code || '')) { d.looked = false; } continue; } // (no answer now: after the next start)
      if (!see.all.length && d.seen.includes(s)) { this.emit('wrong', s); this._drop(s.pic); this._drop(s.film); d.seen = d.seen.filter((x) => x !== s); this.note(s.name + ': that was no vehicle (' + see.what.slice(0, 60) + '), taken off the list'); }
      await wait(1500);
    }
    this.store.save(); this.emit('change');
  }
  // Now and then Google says "yes" to what it has itself just called a white hatchback. So what it saw has to fit as well.
  _fits(r, x) {
    const d = this.d, same = /^yes/i.test(r.same) ? 'yes' : /^maybe/i.test(r.same) ? 'maybe' : 'no', want = bodyOf(d.name) || bodyOf(d.what), is = bodyOf(r.body); if (same === 'no') return same;
    if (/^(?:none|no\b|nothing|person|animal)/i.test(r.body || '') || r.driving === false || (d.shade === 'dark' && !x.dim && pale(r.colour))) return 'no';
    return !want || !is || is === want || (/ute|truck/.test(want) && /ute|truck/.test(is)) ? same : same === 'yes' ? 'maybe' : 'no';
  }
  _name(id) { const c = this.registry.get(id); return c ? c.name : 'a camera'; }
  async _seen(x, sure, r) {
    const d = this.d; if ((d.nope || []).some((n) => n.cam === x.cam && Math.abs(n.at - x.at) < SAME_MS)) return 'no'; // ("Not it" was said of this very one)
    const twin = d.seen.find((s) => s.cam === x.cam && Math.abs(s.at - x.at) < SAME_MS); if (twin && (twin.sure !== 'maybe' || sure !== 'yes')) return twin.sure;
    const id = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), s = { id, at: Math.round(x.at), cam: x.cam, name: this._name(x.cam), sure, old: x.old || undefined, why: String(r.why || '').slice(0, 200), what: String(r.what || '').slice(0, 100), plate: /^[A-Z0-9 -]{3,8}$/i.test(r.plate || '') ? r.plate.toUpperCase() : '', pic: this._put('seen-' + id + '.jpg', x.shows || x.pics[Math.min(1, x.pics.length - 1)]) };
    if (twin) { this._drop(twin.pic); this._drop(twin.film); d.seen = d.seen.filter((y) => y !== twin); } d.seen = [s].concat(d.seen).sort((a, b) => b.at - a.at); this.store.save();
    if (!x.old) this.emit('seen', s); this.emit('change'); if (!x.film) this.emit('found', s); // (its film is the recording of that camera: core/nights.js)
    if (x.film) try { await x.film(this.file('film-' + id + '.mp4')); try { evenly(this.file('film-' + id + '.mp4')); } catch (e) { /* as it came */ } s.film = 'film-' + id + '.mp4'; this.store.save(); this.emit('film', s); this.emit('change'); } catch (e) { this.note('No film of it: ' + e.message); }
    return sure;
  }

  // ---- Arlo's recordings ---- list: [{ id, cam, at, url }], the last two days. New ones are gone through; older ones only when asked (lookBack).
  recordings(list) {
    this.library = list; const d = this.d; if (!d.on || !d.photos.length) return; const mine = this.cams().map((c) => c.id), now = Date.now(), since = Math.max(now - 12 * 3600000, d.since || 0, d.upto ? Math.min(d.upto - 600000, now - 20 * 60000) : now - 20 * 60000); // (and what came while the hub was off)
    for (const r of list.filter((x) => x.url && x.at > since && mine.includes(x.cam) && !this.done.has(x.id)).sort((a, b) => a.at - b.at)) { this.done.add(r.id); this.clips.push(now - r.at > 3600000 ? Object.assign({}, r, { old: true }) : r); }
    this._clips();
  }
  async _clips() {
    if (this.busy) return; this.busy = true;
    try { for (let r; (r = this.clips.shift());) try { await this._clip(r); if (r.at > (this.d.upto || 0)) { this.d.upto = r.at; this.store.save(); } } catch (e) { r.n = (r.n || 0) + 1; this.note(this._name(r.cam) + '\'s recording: ' + e.message); if (r.n < 3) { await wait(3000); this.clips.push(r); } } } finally { this.busy = false; this.emit('change'); }
  }
  async _clip(r) {
    const b = await net.request('GET', r.url, { raw: true, timeout: 30000, followRedirect: true }); if (b.status !== 200 || b.body.length < 1000) throw new Error('Arlo didn\'t give it (' + b.status + ')');
    const tmp = this.file(this._put('tmp-' + Date.now().toString(36) + '.mp4', b.body));
    try {
      const { list, dim } = await goThrough(tmp, true); const found = [];
      for (const g of list) { const pics = await cutClip(tmp, g); if (pics.length) found.push(await this.check({ cam: r.cam, at: r.at + g.best[0].t * 1000, pics, parts: pics.parts, dark: g.dark, dim, old: r.old, small: g.small, film: async (f) => { await run(['-ss', Math.max(0, g.from - 2).toFixed(1), '-i', tmp, '-t', (Math.min(25, g.to - g.from + 4)).toFixed(1), '-c', 'copy', '-movflags', '+faststart', '-y', f]); } })); }
      return found;
    } finally { this._drop(path.basename(tmp)); }
  }
  // Has it been past already? What the Arlos recorded in the last two days, newest first. Gives no alarm.
  async lookBack() {
    if (this.back && this.back.busy) return this.back; const mine = this.cams().map((c) => c.id), l = (this.library || []).filter((x) => x.url && mine.includes(x.cam)).sort((a, b) => b.at - a.at).slice(0, 60);
    const b = this.back = { busy: true, n: 0, of: l.length, found: 0, at: Date.now() }; this.emit('change');
    (async () => { for (const r of l) { this.done.add(r.id); if (!this.d.photos.length) break; try { b.found += (await this._clip(Object.assign({}, r, { old: true }))).filter((x) => x === 'yes' || x === 'maybe').length; } catch (e) { b.failed = (b.failed || 0) + 1; b.error = e.message; } b.n++; this.emit('change'); } b.busy = false; this.note('Went through ' + b.n + ' recordings: ' + (b.found ? 'it was there ' + b.found + (b.found === 1 ? ' time' : ' times') : 'it wasn\'t there') + (b.failed ? ' (' + b.failed + ' couldn\'t be opened)' : '')); })();
    return b;
  }

  // ---- "You can even do a test run on the hub to make sure it actually goes on" ---- Each part for real: the camera's video, Google, and then the alarm itself (server.js).
  async test(step) {
    const d = this.d, out = [], add = (ok, t) => { out.push({ ok, t }); step(out); };
    if (!d.photos.length) { add(false, 'No photo yet. Choose one first.'); return out; } add(true, 'Photo: ' + d.what);
    for (const c of this.cams()) {
      if (c.adapter === 'arlo') { const l = (this.library || []).filter((x) => x.cam === c.id); add(!!this.library, c.name + ': ' + (this.library ? l.length + (l.length === 1 ? ' recording' : ' recordings') + ' in the last two days' : 'Arlo hasn\'t answered yet')); continue; }
      let w = this.watches.get(c.id); if (!w) { this.sync(); w = this.watches.get(c.id); } for (let i = 0; i < 50 && w && w.state !== 'watching'; i++) await wait(500);
      add(!!w && w.state === 'watching', c.name + ': ' + (w ? (w.state === 'watching' ? 'watching, ' + (w.behind || 0).toFixed(1) + ' seconds behind' : w.state) : 'switched off'));
    }
    try { const a = await this._say([fs.readFileSync(this.file(d.photos[0]))]); add(/^(yes|maybe)/i.test(a.same), /^(yes|maybe)/i.test(a.same) ? 'Google recognises it' : 'Google didn\'t recognise its own photo: ' + (a.why || '')); } catch (e) { add(false, 'Google didn\'t answer: ' + e.message); }
    return out;
  }

  change(b) {
    const d = this.d, hm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
    if (b.on !== undefined) { d.on = !!b.on; if (d.on) d.since = Date.now(); } if (Array.isArray(b.cams)) d.cams = b.cams.map(String).filter((id) => this.cameras().some((c) => c.id === id)); if (hm(b.until)) d.until = b.until; if (hm(b.again)) d.again = b.again; if (b.light) d.light = String(b.light);
    if (b.seenIt) d.shown = Math.max(d.shown || 0, Number(b.seenIt) || 0);
    if (b.dropPhoto) { this._drop(b.dropPhoto); d.photos = d.photos.filter((p) => p !== b.dropPhoto); if (!d.photos.length) { d.on = false; d.what = d.name = ''; (d.not || []).forEach((n) => this._drop(n)); d.not = []; } }
    const s = b.id && d.seen.find((x) => x.id === b.id);
    if (s && b.wrong) { this.emit('wrong', s); d.nope = (d.nope || []).concat({ cam: s.cam, at: s.at }).slice(-20); d.not = (d.not || []).concat(s.pic); const more = d.not.splice(0, Math.max(0, d.not.length - 3)); more.forEach((n) => this._drop(n)); this._drop(s.film); d.seen = d.seen.filter((x) => x !== s); } // the next one like that isn't it either
    if (s && b.right && s.sure !== 'sure') { s.sure = 'sure'; if (d.photos.length < 4) d.photos = d.photos.concat(this._put('photo-' + s.id + '.jpg', fs.readFileSync(this.file(s.pic)))); } // known from this camera too, now
    if (s && b.remove) { this._drop(s.pic); this._drop(s.film); d.seen = d.seen.filter((x) => x !== s); }
    this.store.save(); this.sync(); this.emit('change');
  }
  view() {
    const d = this.d, l = this.light(), on = this.cams().map((c) => c.id), day = new Date().toDateString();
    return { on: !!d.on, name: d.name || '', what: d.what || '', photos: d.photos, until: d.until, again: d.again, night: this.night(), light: l && l.id, lights: this.lights().map((x) => ({ id: x.id, name: x.name })), seen: d.seen, shown: d.shown || 0, passed: this.day === day ? this.passed : 0, waiting: this.waiting, late: this.late.length, asked: this._asks(), problem: this.problem || null, back: this.back || null, log: this.log,
      cams: this.cameras().map((c) => { const w = this.watches.get(c.id); return { id: c.id, name: c.name, on: on.includes(c.id), arlo: c.adapter === 'arlo', state: c.adapter === 'arlo' ? 'recordings' : w ? w.state : 'off', passes: w ? w.passes : 0 }; }) };
  }
}
module.exports = { Watch, Lookout, passed, went, sways, shifted, parts, Motion, goThrough, cutClip, cutter, jpegs, run, views, roomy, INSIDE, ROAD, W, H, FPS };
