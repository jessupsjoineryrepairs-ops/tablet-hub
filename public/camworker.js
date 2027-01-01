'use strict';
// A camera's pictures, shown the moment they come. The hub sends each one as it arrives (core/direct.js); here it is unpacked, decoded by the tablet's video chip and handed to a <video> on the
// page (app.js playFast). The browser's own player wants half a second in hand, and speeding it up or jumping ahead shows; this one keeps only what the camera's Wi-Fi asks for
// (pace.js, Soon). In a worker, so that whatever the page is busy with doesn't hold the pictures up. One worker for all cameras.
importScripts('pace.js');
var cams = {}, turnUntil = 0;
var now = function () { return performance.now() / 1000; };

// ---------- Unpacking ----------
var u32 = function (b, i) { return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0; };
function find(b, t, from) { var a = t.charCodeAt(0), c = t.charCodeAt(1), d = t.charCodeAt(2), e = t.charCodeAt(3); for (var i = from || 0; i + 4 <= b.length; i++) if (b[i] === a && b[i + 1] === c && b[i + 2] === d && b[i + 3] === e) return i; return -1; }
function Bits(b) { this.b = b; this.i = 0; }
Bits.prototype.u = function (n) { var v = 0; while (n--) { v = v * 2 + ((this.b[this.i >> 3] >> (7 - (this.i & 7))) & 1); this.i++; } return v; };
Bits.prototype.ue = function () { var z = 0; while (!this.u(1)) if (++z > 31 || this.i > this.b.length * 8) throw new Error('Bad picture header'); return z ? Math.pow(2, z) - 1 + this.u(z) : 0; };
Bits.prototype.se = function () { var v = this.ue(); return v & 1 ? (v + 1) / 2 : -v / 2; };
// The camera's picture header (SPS), with one thing added: pictures come in the order they are shown. Without that a video chip keeps several back to be sure, a quarter of a second or more.
function prompt(sps) {
  var b = [], i, z = 0; for (i = 1; i < sps.length; i++) { if (z >= 2 && sps[i] === 3) { z = 0; continue; } b.push(sps[i]); z = sps[i] ? 0 : z + 1; }
  var r = new Bits(b), p = r.u(8), refs, k, n, c, nal = false, vcl = false; r.u(16); r.ue();
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138].indexOf(p) >= 0) {
    if ((c = r.ue()) === 3) r.u(1); r.ue(); r.ue(); r.u(1);
    if (r.u(1)) for (i = 0; i < (c === 3 ? 12 : 8); i++) if (r.u(1)) { var last = 8, next = 8; for (k = 0; k < (i < 6 ? 16 : 64); k++) { if (next) next = (last + r.se() + 256) % 256; last = next || last; } }
  }
  r.ue(); k = r.ue(); if (k === 0) r.ue(); else if (k === 1) { r.u(1); r.se(); r.se(); n = r.ue(); while (n--) r.se(); }
  refs = r.ue(); r.u(1); r.ue(); r.ue(); if (!r.u(1)) r.u(1); r.u(1); if (r.u(1)) { r.ue(); r.ue(); r.ue(); r.ue(); }
  var out = [], put = function (v, n) { while (n--) out.push(Math.floor(v / Math.pow(2, n)) % 2); }, pue = function (v) { var l = 0; while (Math.pow(2, l + 1) <= v + 1) l++; put(0, l); put(v + 1, l + 1); }, copy = function (to) { for (var j = 0; j < to; j++) out.push((b[j >> 3] >> (7 - (j & 7))) & 1); };
  var at = r.i;
  if (!r.u(1)) { copy(at); put(1, 1); put(0, 8); } // no extras yet: aspect, overscan, signal, chroma, timing, nal, vcl and pic_struct, all "not said"
  else {
    if (r.u(1) && r.u(8) === 255) r.u(32); if (r.u(1)) r.u(1); if (r.u(1)) { r.u(4); if (r.u(1)) r.u(24); } if (r.u(1)) { r.ue(); r.ue(); } if (r.u(1)) { r.u(32); r.u(32); r.u(1); }
    var hrd = function () { var m = r.ue() + 1; r.u(8); while (m--) { r.ue(); r.ue(); r.u(1); } r.u(20); };
    if ((nal = r.u(1))) hrd(); if ((vcl = r.u(1))) hrd(); if (nal || vcl) r.u(1); r.u(1); copy(r.i);
  }
  put(1, 1); put(1, 1); pue(2); pue(1); pue(16); pue(16); pue(0); pue(Math.max(1, refs)); put(1, 1); while (out.length % 8) out.push(0);
  var res = [sps[0]]; z = 0; for (i = 0; i < out.length; i += 8) { var v = 0; for (k = 0; k < 8; k++) v = v * 2 + out[i + k]; if (z >= 2 && v <= 3) { res.push(3); z = 0; } res.push(v); z = v ? 0 : z + 1; }
  return new Uint8Array(res);
}
// The header box of the stream -> { codec, scale, description }
function header(b) {
  var i = find(b, 'avcC'), h = find(b, 'mdhd'); if (i < 4 || h < 0) throw new Error('No H.264');
  var c = b.slice(i + 4, i - 4 + u32(b, i - 4)), n = (c[6] << 8) | c[7], sps = c.slice(8, 8 + n), rest = c.slice(8 + n), s = prompt(sps), d = new Uint8Array(8 + s.length + rest.length);
  if ((c[5] & 31) !== 1 || (c[4] & 3) !== 3) throw new Error('An odd header');
  d.set(c.slice(0, 6)); d[6] = s.length >> 8; d[7] = s.length & 255; d.set(s, 8); d.set(rest, 8 + s.length);
  return { codec: 'avc1.' + [c[1], c[2], c[3]].map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join(''), scale: u32(b, h + (b[h + 4] === 1 ? 24 : 16)), description: d };
}
// Its time, from a moof.
function timeOf(b) {
  var t = find(b, 'tfdt'), r = find(b, 'trun'); if (t < 0 || r < 0) throw new Error('No time');
  if (b[r + 6] & 8) throw new Error('Out of order'); // pictures that are shown in another order than they come
  return b[t + 4] === 1 ? u32(b, t + 8) * 4294967296 + u32(b, t + 12) : u32(b, t + 8);
}
// One picture, without the headers the camera repeats in it (the decoder has its own). -> { key, data }
function picture(b) {
  var keep = [], n = 0, key = false, i = 0; while (i + 5 <= b.length) { var l = u32(b, i) + 4, t = b[i + 4] & 31; if (t === 5) key = true; if (t !== 7 && t !== 8 && t !== 9) { keep.push([i, Math.min(b.length, i + l)]); n += l; } i += l; }
  var d = new Uint8Array(n), o = 0; keep.forEach(function (k) { d.set(b.subarray(k[0], k[1]), o); o += k[1] - k[0]; }); return { key: key, data: d };
}

// ---------- One camera ----------
function Cam(k, m) {
  var c = this; c.k = k; c.soon = new HubPace.Soon(m.cloud); c.out = m.out.getWriter(); c.todo = []; c.ready = []; c.sent = []; c.asked = {}; c.inside = 0; c.end = 0; c.last = 0; c.shownM = null; c.shownAt = 0; c.shown = c.came = 0; c.froze = 0; c.lateness = 0; c.errs = 0; c.timer = 0; c.took = [];
  c.out.closed.catch(function () {});
  c.ws = new WebSocket(m.url); c.ws.binaryType = 'arraybuffer';
  c.ws.onclose = function () { c.fail('Reconnecting…'); };
  c.ws.onmessage = function (ev) {
    if (c.gone) return; if (typeof ev.data !== 'string') c.got(); // (said to the hub, so that it knows when this screen falls behind)
    try {
      if (typeof ev.data === 'string') { var j = JSON.parse(ev.data); if (j.late != null) c.lateness = j.late; else if (j.go) postMessage({ k: c.k, on: 'go', mine: !!j.mine }); else if (j.codec) postMessage({ k: c.k, on: 'kind', q: j.q }); else c.fail(j.error || 'Reconnecting…'); return; }
      var b = new Uint8Array(ev.data), i = 0;
      while (i + 8 <= b.length) { var n = u32(b, i), t = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]); if (n < 8) break; c.box(t, b.subarray(i, i + n)); i += n; }
    } catch (e) { c.fail(e.message, true); }
  };
  c.beat = setInterval(function () { c.tell(); }, 500);
}
Cam.prototype.got = function () { var c = this; c.pieces = (c.pieces || 0) + 1; if (!c.saying) c.saying = setTimeout(function () { c.saying = 0; if (c.ws.readyState === 1) c.ws.send('{"got":' + c.pieces + '}'); }, 250); };
Cam.prototype.box = function (t, b) {
  var c = this;
  if (t === 'moov') { c.head = header(b); c.open(); }
  else if (t === 'moof') c.time = timeOf(b) / c.head.scale;
  else if (t === 'mdat' && c.time != null) {
    var p = picture(b.subarray(8)), n = now(); p.m = c.time; c.time = null;
    if (c.end && (p.m < c.end - 0.5 || p.m > c.end + 30)) { c.soon = new HubPace.Soon(c.soon.most < 0.4); c.todo = []; c.need = true; } // another clock
    c.soon.came(n, p.m); c.end = p.m; c.last = n; c.came++;
    if (p.key) c.need = false; else if (c.need) return;
    c.todo.push(p); if (!c.timer) c.timer = setTimeout(function () { c.timer = 0; c.run(); }, 0); // (those that came along with it first)
    else if (c.wakes > n + 0.004) { clearTimeout(c.timer); c.timer = 0; c.run(); }
  }
};
Cam.prototype.open = function () {
  var c = this; if (c.dec && c.dec.state !== 'closed') c.dec.close(); c.inside = 0; c.sent = []; c.asked = {}; c.need = true;
  var mine = c.dec = new VideoDecoder({
    output: function (f) { if (c.gone || c.dec !== mine) return f.close(); var a = c.asked[f.timestamp]; delete c.asked[f.timestamp]; c.sent.shift(); c.inside = Math.max(0, c.inside - 1); if (a) c.decoded(now() - a.t, a.late); c.ready.push(f); c.run(); },
    error: function (e) { if (c.gone || c.dec !== mine) return; if (++c.errs > 2) return c.fail('the tablet can\'t decode it: ' + e.message, true); c.todo = []; c.open(); } // from the next full picture on
  });
  mine.configure({ codec: c.head.codec, description: c.head.description, optimizeForLatency: true });
};
// How long the video chip takes: that much has to be in hand as well.
Cam.prototype.decoded = function (s, late) { var t = this.took; if (late) return; t.push(s); if (t.length > 60) t.shift(); if (t.length % 10 === 0) this.soon.slow = Math.min(0.4, t.slice().sort(function (a, b) { return a - b; })[Math.floor(t.length * 0.9)] + 0.01); };
Cam.prototype.run = function () {
  var c = this, n = now(), off, i, f = null, next = Infinity; if (c.gone || !c.dec) return;
  off = c.soon.move(n, Date.now() < turnUntil, c.ready.length ? c.ready[0].timestamp / 1e6 : c.sent.length ? c.sent[0] : c.todo.length ? c.todo[0].m : null); if (off == null) return;
  // Into the decoder: what is due soon. Far behind and there is a newer full picture: from that one on.
  for (i = c.todo.length - 1; i > 0; i--) if (c.todo[i].key && c.todo[i].m + off <= n) { c.todo.splice(0, i); break; }
  var ahead = c.soon.slow + 0.04;
  while (c.todo.length && c.dec.state === 'configured' && (c.inside + c.ready.length < 3 || c.todo[0].m + off - n <= ahead)) {
    var p = c.todo.shift(), ts = Math.round(p.m * 1e6); c.asked[ts] = { t: n, late: c.dec.decodeQueueSize > 1 }; c.inside++; c.sent.push(p.m);
    c.dec.decode(new EncodedVideoChunk({ type: p.key ? 'key' : 'delta', timestamp: ts, data: p.data }));
  }
  if (c.todo.length) next = c.todo[0].m + off - ahead;
  // Out of it: the newest that is due.
  while (c.ready.length && c.ready[0].timestamp / 1e6 + off <= n + 0.002) { if (f) f.close(); f = c.ready.shift(); }
  if (c.ready.length) next = Math.min(next, c.ready[0].timestamp / 1e6 + off);
  if (f) { if (c.shownAt && n - c.shownAt > 0.6) c.froze++; c.shownM = f.timestamp / 1e6; c.shownAt = n; c.shown++; c.out.write(f).catch(function () {}); if (c.shown === 1) postMessage({ k: c.k, on: 'first' }); }
  clearTimeout(c.timer); c.timer = 0; c.wakes = next;
  if (next < Infinity) c.timer = setTimeout(function () { c.timer = 0; c.run(); }, Math.max(1, (next - n) * 1000));
};
Cam.prototype.tell = function () {
  var c = this, n = now(); c.hist = (c.hist || []).concat({ t: n, c: c.came, s: c.shown, f: c.froze }).filter(function (x) { return n - x.t < 60.3; }); var o = c.hist.filter(function (x) { return n - x.t < 10.3; })[0], s = n - o.t;
  postMessage({ k: c.k, on: 'stats', away: c.last ? n - c.last : 0, behind: c.shownM == null ? 0 : Math.max(0, c.end - c.shownM) + (n - c.last) + c.lateness, late: c.lateness, gap: c.soon.spare(), froze: c.froze, lately: c.froze - c.hist[0].f, fps: s > 4 ? Math.round((c.came - o.c) / s) : 0, shown: s > 4 ? Math.round((c.shown - o.s) / s) : 0 });
};
// never: this way won't do for this camera on this tablet
Cam.prototype.fail = function (msg, never) { if (this.gone) return; postMessage({ k: this.k, on: 'fail', msg: msg, never: !!never }); this.stop(); };
Cam.prototype.stop = function () {
  var c = this; if (c.gone) return; c.gone = true; clearTimeout(c.timer); clearInterval(c.beat); c.ws.onclose = null; c.ws.close(); c.ready.forEach(function (f) { f.close(); }); c.ready = []; c.todo = [];
  try { if (c.dec && c.dec.state !== 'closed') c.dec.close(); } catch (e) { /* closed by itself */ } c.out.close().catch(function () {}); delete cams[c.k];
};
onmessage = function (ev) {
  var m = ev.data, c = cams[m.k];
  if (m.do === 'open') cams[m.k] = new Cam(m.k, m);
  else if (m.do === 'turn') turnUntil = m.until;
  else if (m.do === 'rest' && c) { c.need = true; c.todo = []; c.box = function () {}; c.ready.forEach(function (f) { f.close(); }); c.ready = []; if (c.dec && c.dec.state !== 'closed') c.dec.close(); c.dec = null; } // (the connection stays, so the camera stays awake)
  else if (m.do === 'close' && c) c.stop();
};
if (typeof module !== 'undefined' && module.exports) module.exports = { prompt: prompt, header: header, picture: picture, timeOf: timeOf };
