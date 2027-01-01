'use strict';
// "I had a dodgy truck drive up and down the road a few times. Would you be able to notify me when a truck that looks the same drives past the camera?" (1 January 2027)
// Show the hub a photo of a car or truck, and it says so when one like it goes past a camera: on the hub, or after a set time by flashing a Nanoleaf.
//   A camera on the home Wi-Fi (Tapo) is watched all the time. It lets only two streams out at once, so this shares the full picture with full screen (core/direct.js).
//   Something that moves through the picture and is big enough for a car is cut out of the sharp picture and compared with the photo by Google (the same key as Nova).
//   An Arlo is asleep until something moves near it: what it recorded is gone through as soon as Arlo has it.
// Pictures of other cars are not kept. The photo, and pictures and film of the one looked for, are in data/lookout, on the tablet only.
const EventEmitter = require('events'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const direct = require('./direct'), net = require('./net');

const W = 160, H = 90, FPS = 5, CW = W / 2, CH = H / 2; // the small grey picture that movement is looked for in, and its blocks of two by two
const RING_MS = 14000, MOST_A_DAY = 800, KEEP = 40, KEEP_MS = 30 * 86400000, SAME_MS = 20000;
const INSIDE = /bed|lounge|living|kitchen|nursery|hall|stair|inside|indoor|office|playroom|bath/i; // (by its name or room: what such a camera sees is never sent to Google unless somebody chooses it here)
const ffmpeg = () => process.env.HUB_FFMPEG || 'ffmpeg';
const wait = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); if (t.unref) t.unref(); });

// ---- Something going past ----
// feed(grey picture, seconds) gives back what has gone past by now: { from, to, best: [{ t, x, y, w, h }], dark, k }, the box as shares of the picture.
// "As soon as it sees that truck, it notifies me": the first time with early, while it is still in the picture and has been seen whole; k is the same for both.
class Motion {
  constructor(bg) { this.bg = bg ? Float32Array.from(bg) : null; this.dev = new Float32Array(W * H).fill(2); this.tracks = []; this.calm = 0; this.level = 0; this.most = []; }
  feed(f, t) { const turns = this.fixed ? [] : this._turn(f, t); return turns.concat(this._feed(f, t)); }
  // "I've got it on motion track, so when it tracks a car, it'll track it." While the camera turns everything moves, and the car it follows stands still in the middle. So then whole pictures
  // are looked at ({ turn: true }): the first after a second, and the rest when it stands still again or after four seconds; then once more, for as long as it goes on turning.
  _turn(f, t) {
    const p = this.prev; this.prev = Uint8Array.from(f); if (!p) return []; const n = W * H, hist = new Int32Array(511), cols = new Int32Array(8); let mid = 0, c = 0, sum = 0;
    for (let i = 0; i < n; i++) { hist[f[i] - p[i] + 255]++; sum += f[i]; } while (c < n / 2) c += hist[mid++]; mid -= 256; const lim = 5 + 0.06 * sum / n;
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
    if (many > n * 0.6 || (this.turning && !this.fixed)) { this.bg = Float32Array.from(f); this.calm = 2; return this._done(t, true); } // the camera turned, or went over to night
    if (this.calm) { this.calm--; this.bg = Float32Array.from(f); return []; }
    const list = this._blobs(on, f, bg); if (list[0]) this.most = this.most.concat({ t, a: list[0].a, box: list[0] }).sort((a, b) => b.a - a.a).slice(0, 12);
    for (const k of this.tracks) { // each one goes on with the piece nearest to where it should be by now
      const l = k.p[k.p.length - 1], e = k.p[k.p.length - 2], dt = e ? (t - l.t) / Math.max(0.1, l.t - e.t) : 0, gx = l.cx + (e ? (l.cx - e.cx) * dt : 0), gy = l.cy + (e ? (l.cy - e.cy) * dt : 0);
      let best = null, far = 1e9; for (const b of list) { if (b.used) continue; const q = Math.min(Math.hypot(b.cx - gx, (b.cy - gy) * 1.5), Math.hypot(b.cx - l.cx, (b.cy - l.cy) * 1.5)); if (q < far) { far = q; best = b; } }
      if (best && far < 22 && best.a < l.a * 6 && best.a > l.a / 6) { best.used = true; k.p.push(Object.assign(best, { t })); }
    }
    for (const b of list) if (!b.used && this.tracks.length < 8) this.tracks.push({ p: [Object.assign(b, { t })] });
    const soon = []; for (const k of this.tracks) { const l = k.p[k.p.length - 1]; if (k.early || l.t !== t || k.p.length < 3) continue; const top = Math.max(...k.p.map((b) => b.a)); if (k.p.filter(whole).length < 2 && k.p.length < 7 && l.a > top * 0.9) continue; const g = passed(k.p); if (g) { k.early = true; soon.push(Object.assign(g, { early: true, k, best: g.best.slice(-2) })); } }
    return soon.concat(this._done(t, false));
  }
  _blobs(on, f, bg) {
    const seen = new Uint8Array(CW * CH), out = [];
    for (let s = 0; s < on.length; s++) {
      if (on[s] < 2 || seen[s]) continue; const st = [s]; seen[s] = 1; const b = { x0: CW, y0: CH, x1: 0, y1: 0, a: 0, dk: 0, px: 0 };
      while (st.length) {
        const i = st.pop(), x = i % CW, y = (i / CW) | 0; b.a++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
        for (let q = 0; q < 4; q++) { const j = (y * 2 + (q >> 1)) * W + x * 2 + (q & 1); b.px++; if (f[j] < bg[j] - 9) b.dk++; }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const u = x + dx, v = y + dy, j = v * CW + u; if (u >= 0 && v >= 0 && u < CW && v < CH && on[j] >= 2 && !seen[j]) { seen[j] = 1; st.push(j); } }
      }
      if (b.a >= 3) out.push(b);
    }
    for (let again = true; again;) { // a car is often seen in pieces (its windows, its wheels)
      again = false;
      for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j]; if (a.x0 > b.x1 + 3 || b.x0 > a.x1 + 3 || a.y0 > b.y1 + 2 || b.y0 > a.y1 + 2) continue;
        out[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), a: a.a + b.a, dk: a.dk + b.dk, px: a.px + b.px }; out.splice(j, 1); again = true; break;
      }
    }
    return out.filter((b) => b.a >= 10).map((b) => Object.assign(b, { cx: (b.x0 + b.x1 + 1) / 2, cy: (b.y0 + b.y1 + 1) / 2, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 })).sort((a, b) => b.a - a.a).slice(0, 8);
  }
  _done(t, all) {
    const out = [];
    this.tracks = this.tracks.filter((k) => {
      const l = k.p[k.p.length - 1], f = k.p[0]; if (!all && t - l.t < 0.7 && l.t - f.t < 20) return true;
      k.over = true; const go = passed(k.p); if (go) out.push(Object.assign(go, { k })); return false;
    });
    return out;
  }
  end(t) { return this._done(t, true); }
  // Is something moving through the picture at this moment? (core/nights.js: that is when it's recorded.) Somebody on foot, far away, is small and thin, so this asks for less than a car going past does;
  // a branch in the wind goes nowhere. only: something big, that goes a long way (for a night with a storm).
  going(t, only) {
    for (const k of this.tracks) {
      const l = k.p[k.p.length - 1]; if (t - l.t > 0.5 || k.p.length < (only ? 5 : 4)) continue; let x0 = 99, x1 = 0, y0 = 99, y1 = 0, a = 0; for (const b of k.p) { x0 = Math.min(x0, b.cx); x1 = Math.max(x1, b.cx); y0 = Math.min(y0, b.cy); y1 = Math.max(y1, b.cy); a = Math.max(a, b.a); }
      if (a >= (only ? 30 : 10) && Math.hypot(x1 - x0, (y1 - y0) * 1.3) >= (only ? 16 : 5)) return k;
    }
    return null;
  }
}
const whole = (b) => b.x0 > 0 && b.x1 < CW - 1;
// Far enough, big enough, and not as thin as somebody walking.
function passed(p) {
  if (p.length < 3) return null;
  const moved = Math.max(...['x0', 'x1', 'cx'].map((k) => Math.max(...p.map((b) => b[k])) - Math.min(...p.map((b) => b[k])))), up = Math.max(...p.map((b) => b.cy)) - Math.min(...p.map((b) => b.cy));
  const big = Math.max(...p.map((b) => b.a)), shape = p.map((b) => b.w / b.h).sort((a, b) => a - b)[p.length >> 1];
  if (Math.hypot(moved, up) < 12 || big < 16 || shape < 0.75) return null;
  return { from: p[0].t, to: p[p.length - 1].t, best: views(p), dark: p.reduce((n, b) => n + b.dk, 0) / Math.max(1, p.reduce((n, b) => n + b.px, 0)) };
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
  return 'crop=w=floor(iw*' + w.toFixed(4) + '/2)*2:h=floor(ih*' + h.toFixed(4) + '/2)*2:x=iw*' + each('x', w) + ':y=ih*' + each('y', h) + ',scale=w=min(' + (w * h > 0.9 ? 1280 : 800) + '\\,iw):h=-2';
}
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
class Watch {
  constructor(look, id) { this.look = look; this.id = id; this.stopped = false; this.tries = 0; this.at = 0; this.passes = 0; this._go(); }
  get state() { return Date.now() - this.at < 10000 ? 'watching' : this.error || 'starting'; }
  async _go() {
    if (this.stopped) return; const q = this.tries % 4 === 3 ? 'sub' : 'main', me = this.run = { ring: [], init: [], motion: new Motion(), got: 0, times: [] }, self = this, ev = new EventEmitter();
    me.sink = Object.assign(ev, { destroyed: false, writeHead() {}, write(b) { try { self._piece(me, b); } catch (e) { self.error = e.message; this.destroy(); } }, end() { this.destroy(); }, destroy() { if (this.destroyed) return; this.destroyed = true; ev.emit('close'); } });
    Object.defineProperty(me.sink, 'writableLength', { get: () => (me.dec ? me.dec.stdin.writableLength : 0) });
    ev.on('close', () => { if (me.clip) me.clip.stop(); if (me.dec) { try { me.dec.stdin.end(); me.dec.kill('SIGKILL'); } catch (e) { /* gone */ } } if (this.run !== me || this.stopped) return; this.tries = Date.now() - (me.since || Date.now()) > 60000 ? 0 : this.tries + 1; this.timer = setTimeout(() => this._go(), Math.min(20000, 1500 * Math.pow(1.7, this.tries))); if (this.timer.unref) this.timer.unref(); });
    try { await this.look.live.serveDirect(this.id, q, null, me.sink); me.since = Date.now(); } catch (e) { this.error = e.message; me.sink.destroy(); }
    clearInterval(this.pulse); this.pulse = setInterval(() => { if (me.since && Date.now() - Math.max(me.since, this.at) > 20000) { this.error = 'The camera stopped sending video'; me.sink.destroy(); } }, 5000); if (this.pulse.unref) this.pulse.unref(); // (a stream that hangs is let go of and asked for again)
  }
  _piece(me, b) {
    const type = b.toString('latin1', 4, 8);
    if (type === 'ftyp' || type === 'moov') { me.init.push(b); if (type === 'moov') me.scale = direct.scaleOf(b); return; }
    const s = direct.stampOf(b.subarray(0, b.readUInt32BE(0))), key = direct.isKey(b.subarray(b.readUInt32BE(0))), t = s && me.scale ? s.t / me.scale : 0;
    if (!me.dec) { // one in three of its pictures is plenty to see something move (a camera gives fifteen a second)
      if (!key) return; const dur = s && me.scale ? b.readUInt32BE(s.dur) / me.scale : 0; me.step = dur > 0.01 && dur < 0.5 ? Math.max(1, Math.round(1 / dur / FPS)) : 3; this._decoder(me); me.dec.stdin.write(sets(Buffer.concat(me.init)));
    }
    const r = { b, key, t, at: Date.now() }; me.times.push(t); me.ring.push(r); if (me.clip) me.clip.add(r); const old = Date.now() - RING_MS; let cut = -1; for (let i = 1; i < me.ring.length && me.ring[i].at < old; i++) if (me.ring[i].key) cut = i; if (cut > 0) me.ring.splice(0, cut);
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
      for (; rest.length - i >= W * H; i += W * H) { const at = me.got++ * me.step, t = me.times[at - (me.cut || 0)]; if (me.times.length > 2000) { me.cut = (me.cut || 0) + 1000; me.times.splice(0, 1000); } if (t === undefined) continue; this.at = Date.now(); this.error = null; this.behind = me.ring.length ? Math.max(0, me.ring[me.ring.length - 1].t - t) : 0; for (const g of me.motion.feed(rest.subarray(i, i + W * H), t)) this._went(me, g); if (this.look.nights) this.look.nights.frame(this, me, t); }
      rest = Buffer.from(rest.subarray(i));
    });
  }
  // It goes past: sharp pictures of it out of the last seconds, and the film for if it's the one. Asked about at once; and once more with the best pictures when it has gone, unless it was clear already.
  async _went(me, g) {
    if (!this.look.looks(this.id)) return; // (only recorded, then)
    if (!g.early) { if (!g.turn) this.passes++; const was = g.k.first && await g.k.first; if (was === 'yes' || (was === 'no' && g.dark < 0.5)) return; }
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
      return await this.look.check({ cam: this.id, at, pics, dark: g.dark, dim, early: g.early, turn: g.turn, film: async (file) => {
        for (let i = 0; i < 40 && !g.k.over; i++) await wait(250); await wait(1200); const from = key(Math.max(0, near(g.from - 1))), to = near(g.k.p[g.k.p.length - 1].t + 1.5); await run(['-f', 'mp4', '-i', 'pipe:0', '-c', 'copy', '-movflags', '+faststart', '-y', file], Buffer.concat([head].concat(me.ring.slice(from, to + 1).map((r) => r.b))));
      } });
    } catch (e) { this.look.note('Something went past, but: ' + e.message); }
  }
  stop() { this.stopped = true; clearTimeout(this.timer); clearInterval(this.pulse); if (this.run && this.run.sink) this.run.sink.destroy(); }
}

// ---- A recording (Arlo) ----
// What went past in it: [{ from, to, best, dark }], or else the moments with the most movement, so nothing is missed because it stood still in the middle.
async function goThrough(file, calm) {
  const raw = await run(['-threads', '2', '-i', file, '-an', '-t', '150', '-vf', 'fps=' + FPS + ',scale=' + W + ':' + H + ':flags=area,format=gray', '-f', 'rawvideo', 'pipe:1'], null, 3e7, 90000, calm), size = W * H, n = Math.floor(raw.length / size); if (!n) throw new Error('That recording is empty');
  const at = (i) => raw.subarray(i * size, (i + 1) * size), some = Array.from({ length: Math.min(9, n) }, (x, i) => at(Math.floor((i + 0.5) * n / Math.min(9, n)))), bg = new Uint8Array(size), v = new Array(some.length);
  for (let i = 0; i < size; i++) { for (let k = 0; k < some.length; k++) v[k] = some[k][i]; v.sort((a, b) => a - b); bg[i] = v[v.length >> 1]; }
  const m = new Motion(bg), out = []; m.fixed = true; let sum = 0; for (let i = 0; i < n; i++) { out.push(...m.feed(at(i), i / FPS).filter((g) => !g.early)); sum += m.level; } out.push(...m.end(n / FPS));
  const size2 = (g) => Math.max(...g.best.map((b) => b.w * b.h)), l = out.sort((a, b) => size2(b) - size2(a)).slice(0, 4);
  if (!l.length && m.most.length) { const p = []; for (const x of m.most) if (p.length < 3 && p.every((o) => Math.abs(o.t - x.t) > 1)) p.push(roomy(Object.assign({}, x.box, { t: x.t }))); p.sort((a, b) => a.t - b.t); l.push({ from: p[0].t, to: p[p.length - 1].t, best: p, dark: 1 }); }
  return { list: l, dim: sum / n < 60, len: n / FPS };
}
const cutClip = async (file, g) => { const out = []; for (const v of g.best) out.push(...jpegs(await run(['-ss', Math.max(0, v.t).toFixed(2), '-i', file, '-frames:v', '1', '-vf', cutter([v])].concat(JPG)).catch(() => Buffer.alloc(0)))); return out; };

// ---- Is it the one? ----
const ASK = 'You help a family look out for ONE particular vehicle with their security camera.\n';
const RULES = 'Is it the same vehicle, or one that looks the same? Compare the kind of body (ute, van, car; single or double cab), its colour, and what is on it: canopy or open tray, roof racks, bull bar or nudge bar, side steps, wheels, signwriting, damage. ' +
  'The camera may be far away, blurred, in other light, from the other side, or black and white at night (then colour says nothing, and lights may dazzle).\n' +
  '"yes": the body and everything that can be seen match, and nothing is different.\n"maybe": the same kind of vehicle, but too little can be seen to be sure.\n"no": another kind of body or another colour, or something that can be seen is different, or there is no vehicle in the pictures. Most are "no".\n' +
  'Answer with JSON only: {"what":"the vehicle the camera saw, in a few words","same":"yes, maybe or no","why":"one short sentence","plate":"its number plate if you can really read it, else empty"}';
const json = (t) => { const m = /\{[\s\S]*\}/.exec(String(t)); return JSON.parse(m ? m[0] : 'x'); };

class Lookout extends EventEmitter {
  // ask(parts) -> what Google says; recordings: the Arlo adapter's events
  constructor({ store, registry, live, ask, dir }) {
    super(); Object.assign(this, { store, registry, live, ask, dir: dir || path.join(path.dirname(store.FILE), 'lookout'), watches: new Map(), log: [], clips: [], done: new Set(), line: [], waiting: 0 });
  }
  get d() { const db = this.store.load(); if (!db.lookout) db.lookout = { on: false, photos: [], not: [], cams: null, until: '21:00', again: '07:00', light: null, seen: [], what: '' }; return db.lookout; }
  note(t) { this.log.unshift({ at: Date.now(), t }); this.log.length = Math.min(this.log.length, 12); console.log('[lookout] ' + t); this.emit('change'); }
  file(name) { return /^[a-z0-9-]+\.(jpg|mp4)$/.test(name) ? path.join(this.dir, name) : null; }
  _put(name, b) { fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(this.file(name), b, { mode: 0o600 }); return name; }
  _drop(name) { try { if (name) fs.unlinkSync(this.file(name)); } catch (e) { /* gone */ } }

  cameras() { return this.registry.list().filter((d) => d.kind === 'camera' && !d.hidden && (d.adapter === 'arlo' || this.live.canPlay(d))); }
  // "It's got to record whenever any cameras see that truck." Until somebody chooses: every one that isn't inside the house.
  cams() { const l = this.cameras(), d = this.d; if (d.cams) return l.filter((c) => d.cams.includes(c.id)); return l.filter((c) => !INSIDE.test(c.name + ' ' + (c.room || ''))); }
  lights() { return this.registry.list().filter((d) => d.adapter === 'nanoleaf' && !d.hidden); }
  light() { const l = this.lights(); return l.find((x) => x.id === this.d.light) || l.find((x) => /^NL22/i.test((x.info || {}).model || '') || /triang/i.test(x.name)) || l.find((x) => /bed/i.test((x.room || '') + x.name)) || l[0] || null; }
  night(t) { const d = this.d, n = new Date(t || Date.now()), m = n.getHours() * 60 + n.getMinutes(), at = (s) => { const q = String(s).split(':').map(Number); return q[0] * 60 + (q[1] || 0); }, a = at(d.until), b = at(d.again); return a === b ? false : a < b ? m >= a && m < b : m >= a || m < b; }

  // Every few seconds: are the right cameras watched?
  start() { if (this.timer) return; this.sync(); this.timer = setInterval(() => this.sync(), 5000); if (this.timer.unref) this.timer.unref(); }
  looks(id) { const d = this.d; return !!(d.on && d.photos.length) && this.cams().some((c) => c.id === id); }
  sync() {
    const d = this.d, want = d.on && d.photos.length ? this.cams().filter((c) => c.adapter !== 'arlo').map((c) => c.id) : []; if (this.nights) for (const id of this.nights.wants()) if (!want.includes(id)) want.push(id);
    for (const [id, w] of this.watches) if (!want.includes(id)) { w.stop(); this.watches.delete(id); }
    for (const id of want) if (!this.watches.has(id)) this.watches.set(id, new Watch(this, id));
    const old = (d.seen || []).filter((x) => Date.now() - x.at > KEEP_MS).concat((d.seen || []).slice(KEEP)); if (old.length) { old.forEach((x) => { this._drop(x.pic); this._drop(x.film); }); d.seen = d.seen.filter((x) => !old.includes(x)); this.store.save(); }
  }
  stop() { clearInterval(this.timer); this.timer = null; for (const w of this.watches.values()) w.stop(); this.watches.clear(); }

  // ---- The photo of the one to look for ----
  async addPhoto(jpg) {
    if (!(jpg && jpg.length > 500 && jpg[0] === 0xff && jpg[1] === 0xd8)) throw new Error('That isn\'t a photo'); const d = this.d;
    const r = json(await this.ask([{ text: ASK + 'This photo, perhaps a screenshot of a phone, shows the vehicle to look for.' }, { jpeg: jpg }, { text: 'Describe the vehicle so that it can be recognised on a camera: kind of body, make and model if you are fairly sure, colour, and what stands out (canopy, racks, bars, steps, wheels, signwriting, damage). Nothing about people. ' +
      'Answer with JSON only: {"vehicle":true or false,"what":"one or two short sentences","name":"two or three words, such as black ute","shade":"dark, light or other","box":[top,left,bottom,right of the vehicle, 0 to 1000]}' }]));
    if (!r.vehicle) throw new Error('There is no car or truck to be seen in that photo. Try another one.');
    const b = Array.isArray(r.box) && r.box.length === 4 ? r.box.map(Number) : [], good = b.every((n) => n >= 0 && n <= 1000) && b[2] - b[0] > 30 && b[3] - b[1] > 30, y = good ? Math.max(0, b[0] - 25) / 1000 : 0, x = good ? Math.max(0, b[1] - 25) / 1000 : 0;
    const cut = good ? await run(['-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0', '-frames:v', '1', '-vf', cutter([{ x, y, w: Math.min(1, (b[3] + 25) / 1000) - x, h: Math.min(1, (b[2] + 25) / 1000) - y }])].concat(JPG), jpg).catch(() => jpg) : jpg;
    d.photos = d.photos.concat(this._put('photo-' + Date.now().toString(36) + '.jpg', cut)).slice(-4); d.what = d.photos.length > 1 && d.what ? d.what : String(r.what || '').slice(0, 300); d.name = d.photos.length > 1 && d.name ? d.name : String(r.name || 'truck').slice(0, 40).toLowerCase().replace(/^(?:a|the) /, ''); d.shade = r.shade === 'dark' ? 'dark' : r.shade === 'light' ? 'light' : 'other';
    d.on = true; this.store.save(); this.note('Looking for: ' + d.what); this.sync(); return d.name;
  }

  // ---- Something went past ----
  // pics: of one thing going past. Three are asked about at the same time at most, one that goes past now before a recording; and again later when Google doesn't answer: none is skipped.
  check(x) {
    const d = this.d; if (!d.photos.length || (!d.on && !x.old)) return Promise.resolve(null); const day = new Date().toDateString(); if (this.day !== day) { this.day = day; this.asked = this.passed = 0; } this.passed++;
    if (d.shade === 'dark' && !x.dim && x.dark < 0.12) return Promise.resolve(this.emit('change') && null); // in daylight, lighter than the road all over
    if (this.asked >= MOST_A_DAY) { if (!this.full) { this.full = day; this.note('So many cars today that Google isn\'t asked about any more of them'); } return Promise.resolve(null); } this.full = null;
    return new Promise((ok, no) => { this.line.push({ x, ok, no }); this.line.sort((a, b) => !!a.x.old - !!b.x.old); this._next(); });
  }
  _next() {
    while (this.line.length && this.waiting < (this.line[0].x.old ? 1 : 4)) { const { x, ok, no } = this.line.shift(); this.waiting++; this._judge(x).then(ok, no).finally(() => { this.waiting--; this._next(); }); }
  }
  async _say(pics, turn) {
    const d = this.d, pic = (n) => ({ jpeg: fs.readFileSync(this.file(n)) }), not = (d.not || []).slice(-3);
    return json(await this.ask([{ text: ASK + 'The vehicle to look for: ' + d.what }].concat(d.photos.map(pic), not.length ? [{ text: 'These look a bit like it but are NOT it, the family says:' }].concat(not.map(pic)) : [], [{ text: turn ? 'The camera was turning to follow something, so these are whole pictures, a second or so apart. Look at every vehicle in them, also a small one or one at the edge, and answer about the one most like it. One that is plainly parked (it stays in the same place compared with what is around it) is a "no":' : 'The camera just saw this go past (the same one, at different moments):' }], pics.slice(0, 3).map((j) => ({ jpeg: j })), [{ text: RULES }])));
  }
  async _judge(x) {
    let r = null, why = '';
    for (const ms of [0, 4000, 20000, 60000, 180000]) { if (ms) await wait(ms); try { this.asked++; r = await this._say(x.pics, x.turn); this.problem = null; break; } catch (e) { why = e.message; this.problem = { at: Date.now(), error: why }; if (x.old || x.early) break; } }
    if (!r && x.early) return null; // (asked about again in a moment, when it has gone past)
    if (!r) { this.note('A car went past ' + this._name(x.cam) + ', but Google didn\'t answer: ' + why); return null; }
    const same = /^yes/i.test(r.same) ? 'yes' : /^maybe/i.test(r.same) ? 'maybe' : 'no'; this.note((x.old ? 'Recording: ' : '') + this._name(x.cam) + ': ' + String(r.what || 'nothing').slice(0, 80) + (same === 'no' ? '' : same === 'yes' ? ' · that\'s the one' : ' · might be the one'));
    if (same === 'no' || (same === 'maybe' && x.early)) return same; // (not sure yet: the best pictures of it are still to come)
    return this._seen(x, same, r);
  }
  _name(id) { const c = this.registry.get(id); return c ? c.name : 'a camera'; }
  async _seen(x, sure, r) {
    const d = this.d; if ((d.nope || []).some((n) => n.cam === x.cam && Math.abs(n.at - x.at) < SAME_MS)) return 'no'; // ("Not it" was said of this very one)
    const twin = d.seen.find((s) => s.cam === x.cam && Math.abs(s.at - x.at) < SAME_MS); if (twin && (twin.sure !== 'maybe' || sure !== 'yes')) return twin.sure;
    const id = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), s = { id, at: Math.round(x.at), cam: x.cam, name: this._name(x.cam), sure, old: x.old || undefined, why: String(r.why || '').slice(0, 200), what: String(r.what || '').slice(0, 100), plate: /^[A-Z0-9 -]{3,8}$/i.test(r.plate || '') ? r.plate.toUpperCase() : '', pic: this._put('seen-' + id + '.jpg', x.pics[Math.min(1, x.pics.length - 1)]) };
    if (twin) { this._drop(twin.pic); this._drop(twin.film); d.seen = d.seen.filter((y) => y !== twin); } d.seen = [s].concat(d.seen).sort((a, b) => b.at - a.at); this.store.save();
    if (!x.old) this.emit('seen', s); this.emit('change');
    if (x.film) try { await x.film(this.file('film-' + id + '.mp4')); s.film = 'film-' + id + '.mp4'; this.store.save(); this.emit('film', s); this.emit('change'); } catch (e) { this.note('No film of it: ' + e.message); }
    return sure;
  }

  // ---- Arlo's recordings ---- list: [{ id, cam, at, url }], the last two days. New ones are gone through; older ones only when asked (lookBack).
  recordings(list) {
    this.library = list; const d = this.d; if (!d.on || !d.photos.length) return; const mine = this.cams().map((c) => c.id), since = Math.max(Date.now() - 20 * 60000, d.since || 0);
    for (const r of list.filter((x) => x.url && x.at > since && mine.includes(x.cam) && !this.done.has(x.id)).sort((a, b) => a.at - b.at)) { this.done.add(r.id); this.clips.push(r); }
    this._clips();
  }
  async _clips() {
    if (this.busy) return; this.busy = true;
    try { for (let r; (r = this.clips.shift());) try { await this._clip(r); } catch (e) { r.n = (r.n || 0) + 1; this.note(this._name(r.cam) + '\'s recording: ' + e.message); if (r.n < 3) { await wait(3000); this.clips.push(r); } } } finally { this.busy = false; this.emit('change'); }
  }
  async _clip(r) {
    const b = await net.request('GET', r.url, { raw: true, timeout: 30000, followRedirect: true }); if (b.status !== 200 || b.body.length < 1000) throw new Error('Arlo didn\'t give it (' + b.status + ')');
    const tmp = this.file(this._put('tmp-' + Date.now().toString(36) + '.mp4', b.body));
    try {
      const { list, dim } = await goThrough(tmp); const found = [];
      for (const g of list) { const pics = await cutClip(tmp, g); if (pics.length) found.push(await this.check({ cam: r.cam, at: r.at + g.best[0].t * 1000, pics, dark: g.dark, dim, old: r.old, film: async (f) => { await run(['-ss', Math.max(0, g.from - 2).toFixed(1), '-i', tmp, '-t', (Math.min(25, g.to - g.from + 4)).toFixed(1), '-c', 'copy', '-movflags', '+faststart', '-y', f]); } })); }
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
    return { on: !!d.on, name: d.name || '', what: d.what || '', photos: d.photos, until: d.until, again: d.again, night: this.night(), light: l && l.id, lights: this.lights().map((x) => ({ id: x.id, name: x.name })), seen: d.seen, shown: d.shown || 0, passed: this.day === day ? this.passed : 0, waiting: this.waiting, problem: this.problem || null, back: this.back || null, log: this.log,
      cams: this.cameras().map((c) => { const w = this.watches.get(c.id); return { id: c.id, name: c.name, on: on.includes(c.id), arlo: c.adapter === 'arlo', state: c.adapter === 'arlo' ? 'recordings' : w ? w.state : 'off', passes: w ? w.passes : 0 }; }) };
  }
}
module.exports = { Lookout, Motion, goThrough, cutClip, cutter, jpegs, run, views, roomy, INSIDE, W, H, FPS };
