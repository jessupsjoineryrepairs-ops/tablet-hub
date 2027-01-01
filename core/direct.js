'use strict';
// Live video with next to no delay: ffmpeg passes each picture on as it arrives (fragmented MP4 on its
// output, nothing written to disk) and the browser plays it as it comes. Several screens share one connection to the camera.

const { spawn } = require('child_process');

// The top-level MP4 boxes that are complete so far, and what's left over.
function boxes(buf) {
  const out = [];
  let i = 0;
  while (i + 8 <= buf.length) {
    const n = buf.readUInt32BE(i);
    if (n < 8) throw new Error('Not a video stream');
    if (i + n > buf.length) break;
    out.push({ type: buf.toString('latin1', i + 4, i + 8), data: buf.subarray(i, i + n) });
    i += n;
  }
  return { out, rest: buf.subarray(i) };
}
// A full picture (H.264 type 5) in this mdat? A screen that joins must begin at one.
function isKey(mdat) {
  let i = 8;
  while (i + 5 <= mdat.length) { if ((mdat[i + 4] & 31) === 5) return true; i += 4 + mdat.readUInt32BE(i); }
  return false;
}
// "avc1.4d0028", from the header; null if it isn't H.264.
function codecOf(moov) {
  const i = moov.indexOf('avcC');
  return i < 0 ? null : 'avc1.' + moov.toString('hex', i + 5, i + 8);
}

// Where a one-picture piece says when it is shown and for how long (offsets into the moof; -1: not there).
function stampOf(m) {
  const at = (t) => { const i = m.indexOf(t, 0, 'latin1'); return i < 0 ? -1 : i - 4; };
  const d = at('tfdt'), h = at('tfhd'), r = at('trun');
  if (d < 0 || h < 0 || r < 0 || m.readUInt32BE(r + 12) !== 1) return null;
  const hf = m.readUIntBE(h + 9, 3), rf = m.readUIntBE(r + 9, 3), long = m[d + 8] === 1;
  const hd = hf & 8 ? h + 16 + (hf & 1 ? 8 : 0) + (hf & 2 ? 4 : 0) : -1, rd = rf & 0x100 ? r + 16 + (rf & 1 ? 4 : 0) + (rf & 4 ? 4 : 0) : -1;
  if (hd < 0 && rd < 0) return null;
  return { d: d + 12, long, dur: rd >= 0 ? rd : hd, t: long ? Number(m.readBigUInt64BE(d + 12)) : m.readUInt32BE(d + 12) };
}
// Even out the camera's time stamps. Some cameras stamp pictures in bunches (two or three at nearly the same moment, then a wait); a browser
// throws away all but one of each bunch, which looks jerky however good the Wi-Fi is. Same pictures, same speed, evenly spaced. A jump in
// the camera's clock leaves no hole either.
class Even {
  constructor(scale) { this.scale = scale || 90000; this.last = null; this.out = null; this.steps = []; this.off = 0; this.bunched = 0; this.n = 0; }
  // The camera was asked again and its clock starts over: carry on where the last picture ended.
  jump() { this.jumped = true; }
  // The piece's own time in, { t, dur } out; t is always where the one before ended.
  next(t) {
    if (this.last != null) {
      const step = t - this.last;
      if (this.jumped || step < 0 || step > this.scale) this.off += step - this.period(); // a jump, or a gap: carry on as if it weren't there
      else { this.steps.push(step); if (this.steps.length > 60) this.steps.shift(); this.n++; if (step < this.period() / 3) this.bunched++; }
    } else { this.out = t; }
    this.last = t; this.jumped = false;
    const p = this.period(), late = (t - this.off) - this.out;
    const at = this.out, dur = Math.max(1, Math.round(p * (1 + Math.max(-0.15, Math.min(0.25, late / (p * 15))))));
    this.out += dur;
    return { t: at, dur };
  }
  period() { const s = this.steps; return s.length < 5 ? this.scale / 15 : Math.max(this.scale / 120, s.reduce((a, b) => a + b, 0) / s.length); }
}
// How the pictures are packed: the same before and after a new start means a screen can play straight on.
const confOf = (moov) => { const i = moov.indexOf('avcC'); return i < 4 ? '' : scaleOf(moov) + moov.toString('hex', i, i - 4 + moov.readUInt32BE(i - 4)); };
// A WebSocket that takes video like an answer to a request does. (A browser has only six ordinary connections to the hub: five cameras would use them all up.)
function socketOut(ws, late) { // late: this screen wants to hear how late the pictures reach the hub
  // "They're like so far behind" (1 January 2027): on slow Wi-Fi the video waits in line here, up to a quarter of a minute of it, and the screen can't tell. So it says how much it has got
  // ({"got": number of pieces}), and wait() is how long the oldest one it hasn't got yet has been on its way.
  const sent = []; let n = 0, tells = false;
  if (late) ws.on('message', (m) => { let j; try { j = JSON.parse(m); } catch (e) { return; } if (!j || !(j.got >= 0)) return; tells = true; while (sent.length && sent[0].n <= j.got) sent.shift(); });
  return { wait: () => (tells && sent.length ? (Date.now() - sent[0].t) / 1000 : 0), tell: late ? (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } : null, writeHead: (n, h) => ws.send(JSON.stringify({ codec: h['X-Codec'], q: h['X-Picture'] })), write: (b) => { if (ws.readyState !== 1) return; ws.send(b); n++; if (late) { sent.push({ n, t: Date.now() }); if (sent.length > 6000) sent.shift(); } }, end: () => ws.close(), destroy: () => ws.terminate(), on: (n, f) => ws.on(n, f),
    get writableLength() { return ws.bufferedAmount; }, get destroyed() { return ws.readyState > 1; } };
}
const scaleOf = (moov) => { const i = moov.indexOf('mdhd'); return i < 0 ? 0 : moov.readUInt32BE(i + (moov[i + 4] === 1 ? 24 : 16)); };

// When the hub itself was held up last: what came late then is not the camera's doing.
let stuck = 0, due = Date.now() + 300; setInterval(() => { held(); due = Date.now() + 300; }, 300).unref();
function held() { const n = Date.now(); if (n - due > 450) stuck = n; return stuck; }
const HOLE_MS = 800; // pictures that stay away this long show, however they are played

class Direct {
  // hole(feed, ms): a camera's pictures stayed away for so long.
  constructor(opts) { this.hole = opts && opts.hole; this.idleMs = opts && opts.idleMs != null ? opts.idleMs : 4000; this.feeds = new Map(); }

  // Send a camera to a browser. Rejects (nothing sent yet) if it doesn't start.
  async serve(key, source, req, res) {
    let f = this.feeds.get(key);
    if (!f) { f = Object.assign(this.feed(key), { fed: false }); this.feeds.set(key, f); this._start(f, source); }
    return this.join(f, res);
  }
  // Pictures that come from a stream that runs anyway (core/live.js), rather than from an ffmpeg of its own.
  feed(key) { return { key, fed: true, init: [], gop: [], codec: null, conf: null, viewers: new Set(), waiting: [], rest: Buffer.alloc(0), moof: null }; }
  // That stream starts again: its screens stay, and play on when it's the same kind of picture.
  again(f) { f.rest = Buffer.alloc(0); f.moof = null; f.gop = []; f.came = 0; f.bad = false; f.base = null; f.late = 0; f.lateFrom = 0; if (f.even) f.even.jump(); }
  take(f, d) { if (f.bad || f.ended) return; try { this._take(f, d); } catch (e) { this._end(f, e); } }
  async join(f, res) {
    clearTimeout(f.idle);
    f.pending = (f.pending || 0) + 1;
    // (a screen that goes away while the camera still wakes up must not keep it going)
    try { if (!f.codec) await new Promise((ok, no) => { f.waiting.push({ ok, no }); res.on('close', () => { f.waiting = f.waiting.filter((w) => w.ok !== ok); no(new Error('The screen is gone')); }); }); }
    finally { f.pending--; if (!f.viewers.size && !f.pending) this._idle(f, res); }
    if (res.destroyed) return;
    clearTimeout(f.idle);
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'X-Codec': f.codec, 'X-Picture': f.key.split('/').pop(), 'Cache-Control': 'no-store' });
    if (res.socket) res.socket.setNoDelay(true);
    for (const b of f.init.concat(f.gop)) res.write(b);
    f.viewers.add(res); res.since = Date.now();
    res.on('close', () => { f.viewers.delete(res); if (!f.viewers.size && !f.pending) this._idle(f, res); });
  }
  // (along: not a screen but the hub's own watching, core/lookout.js. When that lets go it has another one already, so the camera is free of this one at once.)
  _idle(f, res) { if (f.fed) return; clearTimeout(f.idle); f.idle = setTimeout(() => this._end(f, new Error('Nobody is watching')), res && res.along ? 0 : this.idleMs); }

  async _start(f, source) {
    let src;
    try { src = await source(); } catch (e) { return this._end(f, e); }
    if (f.ended) return;
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', 'nobuffer', '-flags', 'low_delay', '-rtsp_transport', 'tcp', '-timeout', '10000000', '-analyzeduration', '500000', '-probesize', '500000',
      '-i', src.url, '-map', '0:v:0', '-c:v', 'copy', '-an', '-f', 'mp4', '-movflags', 'empty_moov+default_base_moof+frag_every_frame', '-flush_packets', '1', 'pipe:1'];
    let err = '';
    const proc = f.proc = spawn(process.env.HUB_FFMPEG || 'ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    proc.stderr.on('data', (d) => { err = (err + d).slice(-600); });
    proc.on('error', (e) => this._end(f, e.code === 'ENOENT' ? new Error('ffmpeg is not installed. In Termux run: pkg install ffmpeg') : e));
    proc.on('close', () => this._end(f, new Error(require('./live').refused(err) ? 'Wrong camera username or password' : 'The camera stopped sending video')));
    f.slow = setTimeout(() => this._end(f, new Error('The camera is slow to start')), Number(process.env.HUB_DIRECT_SLOW_MS) || 12000); // (not f.late: that is how late the pictures are, and then this was never cleared and every full screen stopped after twelve seconds)
    proc.stdout.on('data', (d) => { try { this._take(f, d); } catch (e) { this._end(f, e); } });
  }
  _take(f, d) {
    const r = boxes(f.rest.length ? Buffer.concat([f.rest, d]) : d);
    f.rest = r.rest;
    for (const b of r.out) {
      if (b.type === 'ftyp') f.first = b.data;
      else if (b.type === 'moov') {
        const codec = codecOf(b.data);
        if (!codec) return this._end(f, new Error('This picture is H.265, which the tablet can\'t play straight through'));
        const conf = confOf(b.data);
        if (f.conf != null && f.conf !== conf) { for (const v of f.viewers) v.end(); f.viewers.clear(); f.conf = null; } // another kind of picture: they begin again
        if (f.conf == null) { f.init = [f.first, b.data].filter(Boolean); f.even = new Even(scaleOf(b.data)); f.conf = conf; f.codec = null; }
        f.found = codec;
      } else if (b.type === 'moof') {
        f.moof = Buffer.from(b.data);
        const s = f.even && stampOf(f.moof);
        if (s) {
          this._lateness(f, s.t / f.even.scale);
          const e = f.even.next(s.t);
          if (s.long) f.moof.writeBigUInt64BE(BigInt(e.t), s.d); else f.moof.writeUInt32BE(e.t >>> 0, s.d);
          f.moof.writeUInt32BE(e.dur, s.dur);
          if (f.even.n === 150) console.log('[live] ' + f.key + ' straight through: ' + (f.even.scale / f.even.period()).toFixed(1) + ' pictures a second, ' + Math.round(f.even.bunched / 1.5) + '% bunched up (evened out)');
        }
      }
      else if (b.type === 'mdat' && f.moof) {
        const piece = Buffer.concat([f.moof, b.data]); f.moof = null;
        const key = isKey(b.data), now = Date.now(), away = f.came ? now - f.came : 0; f.came = now;
        if (away > HOLE_MS && this.hole && now - held() > 1500) this.hole(f, away);
        if (key) f.gop = [];
        else if (!f.gop.length) continue; // nothing to show before the first full picture
        f.gop.push(piece);
        if (f.gop.length > 600) f.gop = f.gop.slice(0, 1); // a camera that hardly ever sends one: don't collect for ever
        if (!f.codec) { f.codec = f.found; clearTimeout(f.slow); for (const w of f.waiting.splice(0)) w.ok(); }
        for (const v of f.viewers) {
          if (v.writableLength > 6e6) { v.destroy(); continue; } // a screen that can't keep up at all starts afresh
          // One that falls behind leaves out what it missed and goes on at the next full picture: standing still for a moment, and then it's now again.
          const w = v.wait ? v.wait() : 0; if (v.skips && key && w < 1.2) v.skips = false; else if (!v.skips && w > 2.5 && Date.now() - v.since > 6000) { v.skips = true; console.log('[live] ' + f.key + ': a screen is ' + w.toFixed(1) + ' s behind, it skips to now'); }
          if (w > 1.5 && v.tell && /\/main$/.test(f.key) && now - v.since > 6000 && !(now - v.went < 15000)) { v.went = now; v.tell({ go: 'sub', mine: true }); } // (the sharp picture is too much for the way to this screen: app.js asks for the small one)
          if (!v.skips) v.write(piece);
        }
      }
    }
  }
  // How late the pictures are when they get here: the camera's clock against ours, measured from the promptest one so far.
  // (A camera on bad Wi-Fi, or its service, can hold pictures up for seconds without a screen being able to tell.)
  _lateness(f, t) {
    const n = Date.now(), off = n / 1000 - t;
    if (f.base == null || t < f.clock || off < f.base) f.base = off;
    else f.base += Math.min(1, t - f.clock) * 0.0003; // (the camera's clock and ours never run quite the same: that is not being late)
    f.clock = t; f.late = off - f.base;
    if (f.late < (f.most || 4)) f.lateFrom = 0; else if (!f.lateFrom) f.lateFrom = n;
    if (f.late < 1.5) f.slowFrom = 0; else if (!f.slowFrom) f.slowFrom = n; else if (n - f.slowFrom > 3000) { f.slowFrom = n; if (this.hole) this.hole(f, 4000); } // (they keep coming, but later and later: as bad as staying away)
    if (n - (f.told || 0) < 500) return;
    f.told = n; for (const v of f.viewers) if (v.tell) v.tell({ late: Math.round((f.late + (v.wait ? Math.max(0, v.wait() - 0.5) : 0)) * 10) / 10 });
  }
  _end(f, e) {
    if (f.ended) return;
    if (f.fed) { f.bad = true; f.conf = f.codec = f.even = null; f.init = []; f.gop = []; } else f.ended = true;
    clearTimeout(f.idle); clearTimeout(f.slow);
    if (this.feeds.get(f.key) === f) this.feeds.delete(f.key);
    if (f.proc) { try { f.proc.kill('SIGKILL'); } catch (er) { /* gone */ } }
    for (const w of f.waiting.splice(0)) w.no(e);
    if (this.hole && !f.fed && f.came && !/Stopping/.test(e.message) && [...f.viewers].some((v) => !v.along)) this.hole(f, 4000); // (it stopped in the middle of being watched)
    for (const v of f.viewers) v.end();
    f.viewers.clear();
  }
  end(f, e) { this._end(f, e); f.ended = true; }
  close() { for (const f of [...this.feeds.values()]) this._end(f, new Error('Stopping')); }
}

module.exports = { Direct, held, socketOut, boxes, isKey, codecOf, Even, stampOf, scaleOf };
