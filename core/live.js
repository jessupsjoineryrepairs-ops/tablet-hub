'use strict';
// Live camera video for the dashboard.
//
// For each camera someone is watching, one ffmpeg copies the camera's own video (no re-encoding,
// so the tablet can run several at once) into short HLS pieces in data/live/<camera>/<quality>/.
// The browser plays them with hls.js. A stream stops up to a minute after the last viewer goes, and
// restarts by itself if the camera drops it.
//
// Where the video comes from is up to each adapter: adapter.liveSource(dev, quality) returns
// { url } (rtsp://, rtsps:// or http://). quality is 'sub' (small, for the camera wall) or 'main'. A cloud camera (Arlo) has one picture only: asking
// it for a second one while it plays makes both stutter, so everything that shows it shares one stream.

const { spawn } = require('child_process');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const { Direct } = require('./direct');

const DIR = path.join(path.dirname(store.FILE), 'live');
const BIG = require('os').totalmem() / 1048576 > 3500;
// Stop a camera shortly after nobody is watching: each one is a process on the tablet, and uses camera battery. A roomy tablet keeps it a minute, so going back is instant.
const IDLE_MS = Number(process.env.HUB_LIVE_IDLE_MS) || (BIG ? 60000 : 25000);
// Each camera is an ffmpeg process: more than a few at once gets the whole tablet's apps killed on a 2 GB tablet. One with over 3.5 GB can show more.
const maxStreams = (totalMB) => (totalMB > 3500 ? 8 : 3);
const MAX_STREAMS = Number(process.env.HUB_LIVE_MAX) || maxStreams(require('os').totalmem() / 1048576);
const SMALL_MS = 20 * 60000; // how long a camera's sharp picture is left alone when it didn't come smoothly
const LOW_MEM_MB = Number(process.env.HUB_LIVE_LOW_MEM_MB) || 320;
function freeMemMB() { try { const m = /MemAvailable:\s+(\d+) kB/.exec(require('fs').readFileSync('/proc/meminfo', 'utf8')); return m ? Math.round(Number(m[1]) / 1024) : null; } catch (e) { return null; } }
const WARM_MS = 30000, WARM_MAX = 12; // an hour
const READY_WAIT_MS = 20000, RECENT_MS = 25000;
const ASK_MS = Number(process.env.HUB_LIVE_ASK_MS) || 25000; // the longest a camera's own service gets to hand over an address
const QUIET_MS = Number(process.env.HUB_LIVE_QUIET_MS) || 8000, QUIET_CLOUD_MS = Number(process.env.HUB_LIVE_QUIET_MS) || 6000; // (an Arlo takes long enough to come back as it is)
const NOTHING_MS = Number(process.env.HUB_LIVE_NOTHING_MS) || 0; // for the tests

let tlsCache = null;
// Does this ffmpeg have TLS (needed for rtsps:// streams)? Asked once.
function tlsNote() {
  if (tlsCache) return tlsCache;
  try {
    const out = require('child_process').execFileSync(process.env.HUB_FFMPEG || 'ffmpeg', ['-hide_banner', '-protocols'], { timeout: 5000 }).toString();
    tlsCache = /\btls\b/.test(out) ? 'ffmpeg has TLS' : 'this ffmpeg has NO TLS';
  } catch (e) { tlsCache = 'ffmpeg check failed'; }
  return tlsCache;
}

// Termux's ffmpeg often can't find the system certificates on its own, so rtsps:// (Arlo) fails with
// "certificate verify failed". Point it at Termux's bundle; only if there is none (or it still fails) skip the check.
function caFile() {
  const list = [process.env.SSL_CERT_FILE, process.env.PREFIX && process.env.PREFIX + '/etc/tls/cert.pem', '/data/data/com.termux/files/usr/etc/tls/cert.pem',
    '/etc/ssl/certs/ca-certificates.crt', '/etc/ssl/cert.pem'].filter(Boolean);
  return list.find((f) => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } }) || null;
}

// Did the camera itself say 401? (Not just any 401: the hub's own video pieces are numbered, and seg401.ts is one of them.)
const refused = (log) => /401 Unauthorized|(failed|returned):? 401\b/i.test(log);

// Does this piece hold a full picture (a keyframe)? A player can only begin at one of those. MPEG-TS marks it as "random access".
function hasKey(buf) {
  for (let i = 0; i + 188 <= buf.length; i += 188) {
    if (buf[i] !== 0x47) return false;
    if ((buf[i + 3] & 0x20) && buf[i + 4] > 0 && (buf[i + 5] & 0x40)) return true;
  }
  return false;
}
// Tell a player that joins where to begin: the newest piece with a full picture that is at least `behind` seconds old (else the
// oldest one there is). Beginning anywhere else, it chokes on half pictures for many seconds.
function withStart(text, isKey, behind) {
  const segs = [];
  text.replace(/#EXTINF:([\d.]+)[^\n]*\n(?:#[^\n]*\n)*([^#\s]+)/g, (all, d, name) => { segs.push({ d: Number(d), name }); return all; });
  let back = 0, pick = null;
  for (let i = segs.length - 1; i >= 0; i--) {
    back += segs[i].d;
    if (isKey(segs[i].name)) { pick = back; if (back >= behind) break; }
  }
  return pick == null ? text : text.replace(/^#EXTM3U\r?\n/, (h) => h + '#EXT-X-START:TIME-OFFSET=-' + Math.max(0.01, pick - 0.02).toFixed(3) + '\n');
}

const safe = (s) => String(s).replace(/[^a-z0-9_-]/gi, '_');

// Stop ffmpegs an earlier run of this hub left behind: only those writing into this hub's own live folder.
function sweep(root) {
  let n = 0;
  try {
    for (const pid of fs.readdirSync(root || '/proc')) {
      if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
      let args; try { args = fs.readFileSync(path.join(root || '/proc', pid, 'cmdline'), 'latin1').split('\0'); } catch (e) { continue; } // not ours to see
      if (args.some((a) => /(^|\/)ffmpeg$/.test(a)) && args.some((a) => a.startsWith(DIR + path.sep))) { try { process.kill(Number(pid), 'SIGKILL'); n++; } catch (e) { /* gone */ } }
    }
  } catch (e) { /* no /proc here */ }
  if (n) console.log('[live] stopped ' + n + ' left-over video process' + (n > 1 ? 'es' : ''));
  return n;
}

class Live extends EventEmitter {
  constructor(registry) {
    super();
    this.registry = registry;
    this.streams = new Map(); // key -> stream
    this.rough = new Map(); this.direct = new Direct({ idleMs: BIG ? 20000 : 4000, hole: (f, ms) => this._hole(f, ms) }); // with next to no delay
    sweep(); // left over from last run
    fs.rmSync(DIR, { recursive: true, force: true });
    // However the hub stops (an update, a restart), its ffmpegs go with it. Left behind, they keep the camera busy and write over the next run's files.
    process.on('exit', () => { for (const s of this.streams.values()) { try { if (s.proc) s.proc.kill('SIGKILL'); } catch (e) { /* gone */ } } this.direct.close(); });
    this.timer = setInterval(() => this._reap(), 2000);
    this.timer.unref();
  }

  view() {
    const out = {};
    for (const s of this.streams.values()) {
      out[s.devId] = out[s.devId] || {};
      const cloud = ((this.registry.get(s.devId) || {}).info || {}).cloud;
      out[s.devId][s.quality] = { state: s.state, error: s.error, last: s.state === 'live' ? null : s.last || null, step: s.state === 'starting' ? s.step || null : null, codec: s.codec || null, heavy: !!s.transcode };
      if (cloud) out[s.devId].main = out[s.devId].sub;
    }
    return out;
  }
  _changed() { this.emit('change', this.view()); }
  _q(devId, quality) { const d = this.registry.get(devId); return quality === 'main' && !(d && d.info && d.info.cloud) ? 'main' : 'sub'; }
  _get(devId, quality) { return this.streams.get(safe(devId) + '/' + this._q(devId, quality)); }

  // What is going on with one camera, asked for by a screen that has been waiting a while.
  status(devId, quality) {
    const s = this._get(devId, quality);
    return Object.assign({ playing: this.streams.size, memory: freeMemMB(), best: this.best(devId) }, s ? { state: s.state, step: s.step || null, tries: (s.nothing || 0) + 1, lasted: s.lasted || null, seconds: Math.round((Date.now() - (s.at || Date.now())) / 1000), last: s.error || s.last || null } : { state: 'none' });
  }

  // Can this device play live? (Used by the dashboard to choose video or pictures.)
  canPlay(dev) {
    const a = dev && this.registry.adapters[dev.adapter];
    return !!(a && a.liveSource && dev.caps && dev.caps.indexOf('live') >= 0);
  }

  // Start (or keep alive) a stream; resolves when its playlist exists.
  async ensure(devId, quality) {
    quality = this._q(devId, quality);
    const dev = this.registry.get(devId);
    if (!this.canPlay(dev)) throw new Error('This camera can\'t show live video here');
    const key = safe(devId) + '/' + quality;
    let s = this.streams.get(key);
    if (!s) {
      // Never let video push the tablet into killing apps: past the limit, or when memory is short, only an idle camera makes room.
      if (this.streams.size >= MAX_STREAMS) this._stopOldest(8000);
      if (this.streams.size >= MAX_STREAMS) throw new Error('Too many cameras at once for this tablet. Close one first.');
      const mem = freeMemMB();
      if (mem != null && mem < LOW_MEM_MB && this.streams.size > 0) {
        this._stopOldest(8000);
        if (this.streams.size > 0) throw new Error('The tablet is short of memory right now, so it can only show the cameras already open.');
      }
      s = { key, devId, quality, dir: path.join(DIR, safe(devId), quality), state: 'starting', error: null, seen: Date.now(), tries: 0, proc: null, ready: null, feed: this.direct.feed(key) };
      this.streams.set(key, s);
      this._start(s);
    }
    s.seen = Date.now();
    // Someone is waiting for this one: another camera that wants to start must not push it out meanwhile.
    s.waiting = (s.waiting || 0) + 1;
    try { await this._waitReady(s); } finally { s.waiting--; s.seen = Date.now(); }
    return s;
  }

  // The same without waiting: null while it is still starting. A browser has six connections to the hub, and cameras that wait for their picture kept all of them
  // busy, so those that had theirs couldn't show it.
  async peek(devId, quality) {
    quality = this._q(devId, quality);
    if (!this._get(devId, quality)) { const p = this.ensure(devId, quality); p.catch(() => {}); if (!this._get(devId, quality)) await p; } // (it can't: says why)
    const s = this.touch(devId, quality);
    if (!s) throw new Error('Stream stopped');
    if (s.state === 'error' && /not installed|can't show/.test(s.error || '')) throw new Error(s.error);
    return s.state === 'live' || this._recent(s) ? s : null;
  }

  // "The cameras look a lot better in the Tapo app than mine" (1 January 2027). What a screen gets of a camera on the home Wi-Fi: its sharp picture. The hub gets that from it all day anyway
  // (core/lookout.js), and the screen gets the same one, so it costs the camera nothing extra. While it doesn't get here smoothly, the small one: live and smooth still go first.
  best(devId) { const d = this.registry.get(devId), i = d && d.info || {}; return !d || i.cloud || i.battery || Date.now() < this._rough(safe(devId)).until ? 'sub' : 'main'; }
  _rough(k) { let r = this.rough.get(k); if (!r) this.rough.set(k, r = { holes: [], until: 0, hold: SMALL_MS }); return r; }
  // Its sharp picture stayed away for a moment. Three times in a minute and a half: the small one for a while, longer each time.
  _hole(f, ms) {
    const m = /^(.*)\/main$/.exec(f.key), n = Date.now(); if (!m) return; const r = this._rough(m[1]);
    r.holes = r.holes.filter((t) => n - t < 90000).concat(ms > 3000 ? [n, n] : n); if (r.holes.length < 3) return; r.holes = [];
    if (n >= r.until) { if (n - r.until > 3 * 3600000) r.hold = SMALL_MS; r.until = n + r.hold; r.hold = Math.min(4 * 3600000, r.hold * 2); console.log('[live] ' + m[1] + ': its Wi-Fi can\'t keep up with the sharp picture, so the small one on the screens for ' + Math.round((r.until - n) / 60000) + ' min'); }
    this._down(f);
  }
  small(devId, until) { const k = safe(devId), r = this._rough(k), f = this.direct.feeds.get(k + '/main'); r.until = Math.max(r.until, until); if (f) this._down(f); }
  _down(f) { for (const v of f.viewers) if (!v.along && v.tell) v.tell({ go: 'sub' }); } // (they change over by themselves: app.js playNow)
  // Is its sharp picture on a screen now?
  sharp(devId) { const f = this.direct.feeds.get(safe(devId) + '/main'); return !!f && [...f.viewers].some((v) => !v.along); }

  // Straight through to a screen (core/direct.js). The small picture, and the only one of a cloud camera, comes out of the stream that runs for it anyway;
  // the big one of a camera on the home Wi-Fi has a connection of its own.
  serveDirect(devId, quality, req, res) {
    const dev = this.registry.get(devId);
    if (!this.canPlay(dev)) return Promise.reject(new Error('This camera can\'t show live video here'));
    if (quality === 'best') {
      if (this.best(devId) === 'sub') return this.serveDirect(devId, 'sub', req, res);
      return this.serveDirect(devId, 'main', req, res).catch((e) => {
        if (res.destroyed || /screen is gone/.test(e.message)) throw e; // no sharp one: the small one, and for a while that straight away
        if (!/Too many|password|Stopping/.test(e.message)) { const r = this._rough(safe(devId)); r.until = Math.max(r.until, Date.now() + (/H\.265/.test(e.message) ? 12 * 3600000 : 600000)); }
        return this.serveDirect(devId, 'sub', req, res);
      });
    }
    if (quality !== 'low' && this._q(devId, quality) === 'sub') return this.peek(devId, 'sub').then(() => {
      const s = this.touch(devId, 'sub'); if (!s) throw new Error('Stream stopped');
      if (s.transcode) throw new Error('This picture is H.265, which the tablet can\'t play straight through');
      return this.direct.join(s.feed, res);
    });
    const key = safe(devId) + '/' + quality, mem = freeMemMB(); // (low: the small picture without the pieces on the disk, for the hub's own watching)
    if (!this.direct.feeds.has(key) && ((!res.along && this.direct.feeds.size >= (BIG ? 6 : 2)) || (mem != null && mem < LOW_MEM_MB))) return Promise.reject(new Error('Too many cameras at once for this tablet.'));
    return this.direct.serve(key, () => this.registry.adapters[dev.adapter].liveSource(dev, quality), req, res);
  }

  // The doorbell rang: its picture comes first. Uses a stream it already has, else makes room for one. Returns the quality to play.
  bell(devId) {
    const has = [...this.streams.values()].find((s) => s.devId === devId && s.state !== 'error');
    if (has) { has.seen = Date.now(); return has.quality; }
    const mem = freeMemMB();
    while (this.streams.size && (this.streams.size >= MAX_STREAMS || (mem != null && mem < LOW_MEM_MB))) this._stopOldest(0);
    this.ensure(devId, 'sub').catch(() => null); // the one the screens begin with
    return 'sub';
  }

  // Somebody is walking up to the doorbell: wake its camera now, so it's live by the time they press. For half a minute, and not all day long in a busy street (it runs on a battery).
  warm(devId) {
    const t = Date.now(), l = this.warmed = (this.warmed || []).filter((x) => t - x < 3600000);
    if (l.length >= WARM_MAX || [...this.streams.values()].some((s) => s.devId === devId) || !this.canPlay(this.registry.get(devId))) return false;
    l.push(t);
    this.ensure(devId, 'sub').then((s) => { s.seen = Math.max(0, Date.now() - this._idle(devId) + WARM_MS); }, () => null); // (a screen that shows it keeps it going)
    return true;
  }

  // Keep a stream alive while its pieces are being fetched.
  touch(devId, quality) {
    const s = this._get(devId, quality);
    if (s) s.seen = Date.now();
    return s;
  }

  // How long a camera goes on after the last one stopped watching. On a battery not long: "I don't want to lose too much battery on my Arlos" (1 January 2027).
  _idle(devId) { const d = this.registry.get(devId); return d && d.info && d.info.battery ? Math.min(IDLE_MS, 20000) : IDLE_MS; }
  // Is anybody watching an Arlo now? Then fetching its recordings can wait: they come over the same internet.
  busy() { this._watched(); return [...this.streams.values()].some((s) => ((this.registry.get(s.devId) || {}).info || {}).cloud && Date.now() - s.seen < 6000); }

  // A screen that gets it straight through asks for nothing: it watches as long as it's connected.
  _watched() { for (const s of this.streams.values()) if (this._eyes(s)) s.seen = Date.now(); }
  _along(s) { return !!s.feed && [...s.feed.viewers].some((v) => v.along); } // (it lets go by itself as soon as its own stream runs: until then this one stays, so that nothing is missed)
  _eyes(s) { const f = s.feed; return !!f && (f.pending > 0 || [...f.viewers].some((v) => !v.along)); } // (the hub's own watching keeps nothing going: it goes back to its own stream)
  // Is this camera on a screen now, or was it a moment ago? Then there is only one stream from it, the small one: that is what the hub itself watches as well (core/lookout.js).
  watched(devId, ms) { const s = this._get(devId, 'sub'); return !!s && !s.stopped && s.state !== 'error' && (this._eyes(s) || Date.now() - s.seen < (ms || 15000)); }
  ready(devId) { const s = this._get(devId, 'sub'); return !!(s && s.feed && s.feed.codec); }

  // A screen has no more use for this one. If nobody else watches it either, the camera is let go of now rather than in a minute.
  done(devId, quality) {
    const s = this._get(devId, quality), at = Date.now(); if (!s) return;
    const t = setTimeout(() => { this._watched(); if (!s.stopped && !s.waiting && s.seen <= at + 500 && this.streams.get(s.key) === s) { if (this._along(s)) s.seen = Math.min(s.seen, Date.now() - 20000); else { this._stop(s); this._changed(); } } }, Number(process.env.HUB_LIVE_DONE_MS) || 4000); if (t.unref) t.unref();
  }

  file(devId, quality, name) {
    if (!/^(index\.m3u8|seg\d+\.ts)$/.test(name)) return null;
    const s = this.touch(devId, quality);
    return s ? path.join(s.dir, name) : null;
  }

  // The playlist, saying where to begin. Each piece is looked into once.
  playlist(devId, quality) {
    const f = this.file(devId, quality, 'index.m3u8'), s = f && this.touch(devId, quality);
    if (!f) return null;
    const text = fs.readFileSync(f, 'utf8'), old = s.keys || {}, keys = {};
    const out = withStart(text, (n) => { if (old[n] == null) { try { old[n] = hasKey(fs.readFileSync(path.join(s.dir, path.basename(n)))); } catch (e) { return false; } } return old[n]; }, 2.5);
    for (const n of Object.keys(old)) if (text.includes(n)) keys[n] = old[n]; // forget pieces that are gone
    s.keys = keys;
    return out;
  }
  // The newest piece with a full picture, if this camera is playing: a still can come from that instead of asking the camera for one more stream.
  still(devId) {
    for (const s of this.streams.values()) {
      if (s.devId !== devId || s.state !== 'live') continue;
      const n = Object.keys(s.keys || {}).filter((k) => s.keys[k]).sort((a, b) => parseInt(b.slice(3), 10) - parseInt(a.slice(3), 10))[0];
      if (n) return path.join(s.dir, n);
    }
    return null;
  }

  stop(devId) {
    for (const s of [...this.streams.values()]) if (!devId || s.devId === devId) this._stop(s);
    this._changed();
  }

  async _start(s) {
    const dev = this.registry.get(s.devId);
    const adapter = dev && this.registry.adapters[dev.adapter];
    s.state = 'starting';
    s.error = null;
    s.step = 'asking';
    s.at = Date.now();
    this._changed();
    let src;
    try {
      // Nothing came last time: the camera may be stuck in an earlier viewing (the hub restarted, a phone went away). Let it go first, now and then.
      // The same after it went quiet or fell behind: it still thinks it is sending.
      const stuck = s.quiet; s.quiet = false;
      if ((stuck || (s.nothing && s.nothing % 3 === 1)) && adapter.liveReset) { console.log('[live] ' + s.devId + ' sent nothing: asking it to let go of the last viewing'); await adapter.liveReset(dev); }
      let late;
      src = await Promise.race([adapter.liveSource(dev, s.quality), new Promise((ok, no) => {
        late = setTimeout(() => no(new Error((adapter.liveWhy && adapter.liveWhy()) || (dev.info && dev.info.cloud ? 'Arlo' : 'The camera') + ' took too long to answer')), ASK_MS);
      })]).finally(() => clearTimeout(late));
    } catch (e) {
      console.log('[live] ' + s.devId + ' could not get a stream: ' + e.message);
      return this._failed(s, e.message);
    }
    console.log('[live] ' + s.devId + ' starting ffmpeg for ' + String(src.url).replace(/^(\w+:\/\/)[^/]*@/, '$1').replace(/[?].*$/, '?…'));
    if (!this.streams.has(s.key) || s.stopped) return;
    s.step = 'waiting';
    this._changed();
    // It was playing a moment ago (Arlo ends each stream after a few minutes): go on in the same playlist, so the screens carry on where they were.
    const list = path.join(s.dir, 'index.m3u8'), goOn = this._recent(s), had = goOn ? fs.statSync(list).mtimeMs : 0;
    if (!goOn) {
      try { fs.rmSync(s.dir, { recursive: true, force: true }); fs.mkdirSync(s.dir, { recursive: true }); } catch (e) { return this._failed(s, 'The tablet could not save the video: ' + e.message); }
      s.keys = {};
    }
    const isRtsp = /^rtsps?:/i.test(src.url);
    const args = ['-hide_banner', '-loglevel', 'verbose', '-nostdin'];
    if (/^rtsps:/i.test(src.url)) {
      const ca = caFile();
      // Arlo hands out streams by bare IP address, which can never match a certificate name: don't try to verify those.
      const byIp = /^rtsps:\/\/(?:[^/@]*@)?\d{1,3}(?:\.\d{1,3}){3}[:/]/i.test(src.url);
      if (ca && !s.insecure && !byIp) args.push('-ca_file', ca); else args.push('-tls_verify', '0');
    }
    if (isRtsp) args.push('-rtsp_transport', 'tcp', '-timeout', '10000000', '-user_agent', 'LibVLC/3.0.18 (LIVE555 Streaming Media v2016.11.28)'); // some cloud cameras (Arlo) are fussy about who is asking
    else args.push('-re'); // a recording served over http: play it at real speed
    if (!s.tries || goOn) args.push('-analyzeduration', '1500000', '-probesize', '1000000', '-fpsprobesize', '0'); // (0: doesn't watch it for half a second first to count the pictures) // start sooner; a retry of one that never played looks longer
    args.push('-fflags', '+genpts', '-i', src.url, '-map', '0:v:0');
    if (s.transcode) args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-threads', '1', '-vf', 'scale=-2:' + (s.quality === 'main' || (dev.info && dev.info.cloud) ? '720' : '480'), '-pix_fmt', 'yuv420p', '-g', '30');
    else args.push('-c:v', 'copy');
    const through = !s.transcode && !s.noThrough; // the same pictures once more, straight to the screens (core/direct.js)
    if (through) args.push('-an', '-f', 'mp4', '-movflags', 'empty_moov+default_base_moof+frag_every_frame', '-flush_packets', '1', 'pipe:1', '-map', '0:v:0', '-c:v', 'copy');
    if (s.transcode) this.direct._end(s.feed, new Error('This picture is H.265, which the tablet can\'t play straight through'));
    this.direct.again(s.feed); s.feed.most = dev.info && dev.info.cloud ? 3 : 2;
    args.push('-an',
      // Half-second pieces, cut without waiting for the camera's next full picture (often 4 seconds away), so the first one is ready at once.
      '-f', 'hls', '-hls_time', '0.5', ...(dev.info && dev.info.cloud && !goOn ? ['-hls_init_time', '0.2'] : []), '-hls_list_size', '40', '-hls_flags', 'delete_segments+omit_endlist+split_by_time' + (goOn ? '+append_list' : ''),
      '-hls_segment_filename', path.join(s.dir, 'seg%d.ts'), list);
    let proc;
    try {
      proc = spawn(process.env.HUB_FFMPEG || 'ffmpeg', args, { stdio: ['ignore', through ? 'pipe' : 'ignore', 'pipe'] });
    } catch (e) { return this._failed(s, e.message); }
    s.proc = proc;
    if (through) proc.stdout.on('data', (d) => { if (s.proc === proc) this.direct.take(s.feed, d); });
    let err = '';
    proc.stderr.on('data', (d) => {
      err = (err + d).slice(-4000);
      if (!s.codec) {
        const m = /Video: (\w+)/.exec(err);
        if (m) {
          s.codec = m[1];
          // Browsers on tablets often can't play H.265: convert it to H.264 (heavier on the tablet, so only when needed).
          if (/hevc|h265/i.test(s.codec) && !s.transcode) {
            // Converting video is by far the heaviest thing the hub does: one at a time.
            if ([...this.streams.values()].some((o) => o !== s && o.transcode)) { try { proc.kill('SIGKILL'); } catch (e) {} s.proc = null; return this._failed(s, 'Only one H.265 camera can be shown at a time on this tablet.'); }
            s.transcode = true;
            console.log('[live] ' + s.devId + ' sends H.265, restarting with conversion to H.264');
            const old = proc;
            s.proc = null;
            try { old.kill('SIGKILL'); } catch (e) {}
            setTimeout(() => { if (!s.stopped && this.streams.has(s.key)) this._start(s); }, 300);
          }
        }
      }
    });
    proc.on('error', (e) => {
      s.proc = null;
      this._failed(s, e.code === 'ENOENT' ? 'ffmpeg is not installed. In Termux run: pkg install ffmpeg' : e.message);
    });
    proc.on('close', () => { // (not 'exit': what it said last can come in just after that)
      if (s.proc !== proc) return;
      s.proc = null;
      if (s.stopped) return;
      // The most telling lines ffmpeg printed (the last line alone is usually just "Input/output error").
      const lines = err.split('\n').map((l) => l.trim().replace(/\S*:\/\/\S+/g, '<address>').replace(/^\[[^\]]+\]\s*/, '')).filter(Boolean);
      // An address, but not one picture came (28 December 2026: "Exiting with exit code -22"). It is the camera, not this ffmpeg: it has to let go before it is asked again.
      const got = /Video: [^\n]*\d{3,}x\d{3,}/.test(err), empty = !got && /dimensions not set|could not find codec parameters/i.test(err);
      if (empty) s.quiet = true;
      const key = lines.filter((l) => !/^a=/.test(l)).filter((l) => /error|fail|refused|denied|certificate|tls|ssl|unauthor|forbidden|not found|40\d|50\d|method|protocol|timed/i.test(l));
      const pick = [].concat(key.slice(0, 2), lines.slice(-1)).filter((l, i, a) => a.indexOf(l) === i);
      let clean = pick.join(' / ').slice(0, 260);
      console.log('[live] ' + s.devId + ' ffmpeg ended: ' + lines.slice(-12).join(' | '));
      // Say where it was trying to go (no tokens) and whether this ffmpeg can do secure streams at all.
      const where = (/^(\w+):\/\/(?:[^/@]*@)?([^/?]+)/.exec(src.url) || []).slice(1).join('://');
      clean += ' [' + (where || 'no address') + '; ' + tlsNote() + ']';
      if (/certificate verify failed|unable to get local issuer/i.test(err) && !s.insecure) { s.insecure = true; console.log('[live] ' + s.devId + ' certificate check failed, retrying without it'); }
      if (through && got && !s.wasLive && (/could not write header|error (initializing|opening) output|muxer/i.test(err) || s.nothing >= 3)) s.noThrough = true; // never let that keep a picture away (only when there was one: an empty first try must not leave the camera on the slow way round for good)
      const cloud = !!(dev && dev.info && dev.info.cloud);
      const why = empty && cloud ? (s.tries < 1 && s.wasLive ? 'Reconnecting…' : 'The camera is connected but sent no picture') : s.wasLive && s.tries < 2 ? 'Reconnecting…' // Arlo ends each stream after a few minutes: that's normal
        : refused(err) ? (cloud ? 'Arlo didn\'t let the picture through. Trying again…' : 'Wrong camera username or password')
        : /Connection refused|timed out|No route/i.test(err) ? (cloud ? 'Can\'t reach Arlo\'s video' : 'Can\'t reach the camera') : cloud && !s.wasLive ? 'Arlo answered, but the camera sent no picture' + (clean ? ' (' + clean + ')' : '') : 'The camera stopped sending video' + (clean ? ' (' + clean + ')' : '');
      this._failed(s, why);
    });
    // If ffmpeg hasn't written a first picture in 25 seconds (18 for Arlo, where a fresh start helps more than waiting), stop it and say so (it is retried while someone watches).
    const t0 = Date.now();
    const giveUp = setTimeout(() => {
      if (s.stopped || s.proc !== proc || s.state === 'live') return;
      console.log('[live] ' + s.devId + ' no video in time: ' + (err.split('\n').pop() || '').replace(/\S*:\/\/\S+/g, '<address>').slice(0, 160));
      try { proc.kill('SIGKILL'); } catch (e) {}
    }, NOTHING_MS || (dev.info && dev.info.cloud ? 18000 : 25000));
    // Arlo's first go: after 9 seconds (7 when it had played) without a word about a picture there won't be one. Asking again gets it sooner than waiting on.
    const deaf = !NOTHING_MS && dev.info && dev.info.cloud && (!s.nothing || (s.wasLive && s.nothing % 3)) ? setTimeout(() => {
      if (s.stopped || s.proc !== proc || s.state === 'live' || /Video: /.test(err)) return;
      console.log('[live] ' + s.devId + ' nothing yet: asking again');
      s.quiet = true;
      try { proc.kill('SIGKILL'); } catch (e) { /* gone */ }
    }, s.wasLive ? 7000 : 9000) : null; // (one that played a moment ago is awake)
    proc.on('exit', () => clearTimeout(deaf));
    proc.on('exit', () => clearTimeout(giveUp));
    // Mark ready once the first playlist is written.
    const poll = setInterval(() => {
      if (s.stopped || s.proc !== proc) return clearInterval(poll);
      let at = 0; try { at = fs.statSync(list).mtimeMs; } catch (e) { /* not there yet */ }
      if (at && at !== had) {
        clearInterval(poll);
        s.state = 'live'; s.liveAt = Date.now();
        s.wasLive = true;
        s.tries = 0; s.nothing = 0; s.last = null;
        this._changed();
      }
    }, 100);
  }

  _failed(s, message) {
    if (s.stopped) return;
    if (s.state !== 'live') s.nothing = (s.nothing || 0) + 1;
    else if (s.liveAt) { s.lasted = Math.round((Date.now() - s.liveAt) / 1000); console.log('[live] ' + s.devId + ' played for ' + s.lasted + ' s'); } // (Arlo ends a viewing by itself: always after the same time?)
    s.state = 'error';
    s.error = message;
    if (message !== 'Reconnecting…') s.last = message;
    this._changed();
    if (/not installed|can't show/.test(message)) return; // retrying won't help
    // Try again with growing gaps while someone is still watching.
    s.tries++;
    // A camera on the home Wi-Fi that did play is asked again soon: it only let go for a moment.
    const home = !((this.registry.get(s.devId) || {}).info || {}).cloud, wait = s.tries === 1 && this._recent(s) ? 200 : !home && s.tries === 1 ? 500 : Math.min(s.wasLive && !/password/.test(message) ? (home ? 4000 : 5000) : 30000, 1000 * Math.pow(2, Math.min(s.tries, 5)));
    clearTimeout(s.retry);
    s.retry = setTimeout(() => {
      if (!s.stopped && Date.now() - s.seen < this._idle(s.devId)) this._start(s);
    }, wait);
  }

  // Did it play until a moment ago? Then its playlist still stands while the camera is asked again.
  _recent(s) { try { return !!s.wasLive && Date.now() - fs.statSync(path.join(s.dir, 'index.m3u8')).mtimeMs < RECENT_MS; } catch (e) { return false; } }

  _waitReady(s) {
    return new Promise((resolve, reject) => {
      const t0 = Date.now();
      const check = () => {
        if (s.state === 'live' || this._recent(s)) return resolve(s);
        if (s.stopped) return reject(new Error('Stream stopped'));
        if (Date.now() - t0 > READY_WAIT_MS) return reject(new Error(s.error || 'The camera is slow to start. Trying again…'));
        if (s.state === 'error' && /not installed|can't show/.test(s.error || '')) return reject(new Error(s.error));
        setTimeout(check, 80);
      };
      check();
    });
  }

  _stop(s) {
    s.stopped = true;
    clearTimeout(s.retry);
    if (s.feed) this.direct.end(s.feed, new Error('Stream stopped'));
    if (s.proc) { try { s.proc.kill('SIGKILL'); } catch (e) {} s.proc = null; }
    this.streams.delete(s.key);
    fs.rmSync(s.dir, { recursive: true, force: true });
    const dev = this.registry.get(s.devId);
    const adapter = dev && this.registry.adapters[dev.adapter];
    if (adapter && adapter.liveStopped && ![...this.streams.values()].some((x) => x.devId === s.devId)) {
      Promise.resolve(adapter.liveStopped(dev)).catch(() => null);
    }
  }

  // Make room by stopping the stream nobody has fetched for longest, but never one still being watched (idle under idleMs):
  // stopping those made cameras on the same page evict each other, so none ever started.
  _stopOldest(idleMs) {
    this._watched();
    const oldest = [...this.streams.values()].filter((s) => !s.waiting || !idleMs).sort((a, b) => a.seen - b.seen)[0];
    if (oldest && Date.now() - oldest.seen >= (idleMs || 0)) this._stop(oldest);
  }

  _reap() {
    let changed = false;
    this._watched();
    // It says it plays, but nothing new has come for a while (the camera went quiet without hanging up): begin again, in the same playlist.
    for (const s of this.streams.values()) {
      if (s.state !== 'live' || !s.proc) continue;
      let at = 0; try { at = fs.statSync(path.join(s.dir, 'index.m3u8')).mtimeMs; } catch (e) { /* gone */ }
      const quiet = ((this.registry.get(s.devId) || {}).info || {}).cloud ? QUIET_CLOUD_MS : QUIET_MS;
      // Its pictures keep reaching the hub late (2 s, an Arlo 3 s): a new start is up to date again. An Arlo sooner ("the doorbell was lagging quite behind", 1 January 2027), but each time it
      // didn't help for long, twice as much time goes by before the next: asking again and again only costs its battery.
      const f = s.feed, cloud = quiet === QUIET_CLOUD_MS, n = Date.now(); if (s.heldAt && n - s.heldAt > 300000) s.heldAt = s.holdOn = 0;
      const held = f && f.lateFrom && n - f.lateFrom > (cloud ? 4000 : 8000) && n - s.at > (cloud ? s.holdOn || 15000 : 60000); if (held && cloud) { s.heldAt = n; s.holdOn = Math.min(240000, (s.holdOn || 15000) * 2); }
      if (held) console.log('[live] ' + s.devId + ' is ' + f.late.toFixed(1) + ' s late: starting it again');
      if (held || Date.now() - at > quiet) s.quiet = true;
      if (held) { f.lateFrom = 0; try { s.proc.kill('SIGKILL'); } catch (e) { /* gone */ } } else if (Date.now() - at > quiet) { console.log('[live] ' + s.devId + ' went quiet: starting it again'); try { s.proc.kill('SIGKILL'); } catch (e) { /* gone */ } }
    }
    for (const s of [...this.streams.values()]) {
      const n = Date.now() - s.seen; if (n > this._idle(s.devId) && (!this._along(s) || n > 240000)) { this._stop(s); changed = true; }
    }
    if (changed) this._changed();
  }

  close() {
    clearInterval(this.timer);
    this.direct.close();
    for (const s of [...this.streams.values()]) this._stop(s);
  }
}

module.exports = { hasKey, withStart, refused, Live, maxStreams, sweep };
