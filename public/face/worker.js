// Where the heads are in a photo note, so that they fit inside its shape (photoshape.js). Looked at here, on the tablet itself, beside the page (a Web Worker);
// the photo is forgotten right after, and nothing is sent anywhere. It finds that there is a face, never whose.
// In: { w, h, dots } the picture's own numbers. Out: { ready: true } once; then { heads: [[left, top, width, height, sure], …] } as shares of the picture, hair and all.
// The network is Google's (NOTICE.txt); the sums are the ones the hand uses (../hand/hand.wasm).
(function (root) {
  'use strict';
  var STEP = [[16, 2], [8, 6]], SIZE = 128, mem = null;
  function half(h) { var s = h & 0x8000 ? -1 : 1, x = (h >> 10) & 31, f = h & 1023; return x === 0 ? s * f * Math.pow(2, -24) : s * (1 + f / 1024) * Math.pow(2, x - 15); }
  function squash(x) { return 1 / (1 + Math.exp(-Math.max(-50, Math.min(50, x)))); }
  var SPOTS = []; STEP.forEach(function (g) { for (var i = 0; i < g[0] * g[0] * g[1]; i++) { var c = Math.floor(i / g[1]); SPOTS.push([(c % g[0] + 0.5) / g[0], (Math.floor(c / g[0]) + 0.5) / g[0]]); } });

  // The squares to look in: all of it, then as large as fit, then half that, for people further away. It sees a face from about a tenth of a square.
  function squares(w, h) {
    var out = [[(w - Math.max(w, h)) / 2, (h - Math.max(w, h)) / 2, Math.max(w, h), 0.6]], s = Math.min(w, h);
    [[s, 0.6], [s / 2, 0.8]].forEach(function (q) { var a = q[0], nx = Math.ceil((w - a) / (a * 0.55)) + 1, ny = Math.ceil((h - a) / (a * 0.55)) + 1, i, j; for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) out.push([nx > 1 ? (w - a) * i / (nx - 1) : 0, ny > 1 ? (h - a) * j / (ny - 1) : 0, a, q[1]]); });
    return out;
  }
  // One face is found many times over, in neighbouring places and in several squares: the surest stands for all that lie on it.
  function thin(l) {
    var out = []; l.sort(function (a, b) { return b[4] - a[4]; }).forEach(function (f) {
      if (!out.some(function (o) { var x = Math.min(o[0] + o[2], f[0] + f[2]) - Math.max(o[0], f[0]), y = Math.min(o[1] + o[3], f[1] + f[3]) - Math.max(o[1], f[1]); return x > 0 && y > 0 && x * y > 0.3 * Math.min(o[2] * o[3], f[2] * f[3]); })) out.push(f);
    });
    return out;
  }
  // The heads that count: the people in front, not a face on the telly or in a picture on the wall behind them. From the face (brow to chin) to the whole head.
  function heads(l, w, h) {
    var big = l.reduce(function (m, f) { return Math.max(m, f[2]); }, 0);
    return l.filter(function (f) { return f[2] >= big * 0.4; }).slice(0, 12).map(function (f) { return [(f[0] - 0.17 * f[2]) / w, (f[1] - 0.54 * f[3]) / h, 1.34 * f[2] / w, 1.66 * f[3] / h, f[4]]; });
  }
  function look(m, k) {
    var e = mem.e, F = mem.F, n = mem.n, all = [], i, at = n.M / 4; mem.B.set(m.dots, mem.room);
    squares(m.w, m.h).slice(0, k).forEach(function (q) {
      var x = at + n.look; e.cut(mem.room, m.w, m.h, q[0] + q[2] / 2, q[1] + q[2] / 2, q[2], 1, 0, 4 * x, SIZE); for (i = 0; i < SIZE * SIZE * 3; i++) F[x + i] = F[x + i] * 2 - 1;
      e.run(n.M, n.T, n.steps, mem.tmp);
      for (i = 0; i < SPOTS.length; i++) {
        var s = squash(F[at + n.out[1] + i]); if (s < q[3]) continue;
        var r = at + n.out[0] + 16 * i, cx = q[0] + (SPOTS[i][0] + F[r] / SIZE) * q[2], cy = q[1] + (SPOTS[i][1] + F[r + 1] / SIZE) * q[2], a = F[r + 2] / SIZE * q[2], b = F[r + 3] / SIZE * q[2];
        if (a > 8 && b > 8) all.push([cx - a / 2, cy - b / 2, a, b, s]);
      }
    });
    return heads(thin(all), m.w, m.h);
  }
  function setUp(wasm, b, most) {
    var n = new DataView(b).getUint32(0, true), h = JSON.parse(String.fromCharCode.apply(null, new Uint8Array(b, 4, n))), k = h.nets[0], at = 4 + n, i;
    if (b.byteLength !== at + 64 * k.steps + 2 * k.learned) throw new Error('net.bin is not whole');
    return WebAssembly.instantiate(wasm, {}).then(function (w) {
      var x = w.instance.exports, p = x.place(64 * k.steps + 4 * k.need + 4 * h.tmp + 4 * most + 64); if (!p) throw new Error('not enough memory');
      var F = new Float32Array(x.memory.buffer), B = new Uint8Array(x.memory.buffer), s = new DataView(b, at + 64 * k.steps);
      k.T = p; k.M = p + 64 * k.steps; B.set(new Uint8Array(b, at, 64 * k.steps), p); for (i = 0; i < k.learned; i++) F[k.M / 4 + i] = half(s.getUint16(2 * i, true));
      mem = { e: x, F: F, B: B, n: k, tmp: k.M + 4 * k.need, room: k.M + 4 * k.need + 4 * h.tmp, most: most };
    });
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { setUp: setUp, look: look, thin: thin, heads: heads, squares: squares }; return; }
  function get(f) { return fetch(f).then(function (r) { if (!r.ok) throw new Error(f + ' is missing'); return r.arrayBuffer(); }); }
  var up = Promise.all([get('../hand/hand-fast.wasm').then(function (b) { return WebAssembly.validate(b) ? b : get('../hand/hand.wasm'); }), get('net.bin')]).then(function (g) { return setUp(g[0], g[1], 960 * 960); });
  up.then(function () { root.postMessage({ ready: true }); }, function (x) { root.postMessage({ error: String((x && x.message) || x) }); });
  root.onmessage = function (ev) { up.then(function () { var t = performance.now(), l = look(ev.data); root.postMessage({ heads: l, ms: Math.round(performance.now() - t) }); }).catch(function (x) { root.postMessage({ error: String((x && x.message) || x) }); }); };
})(typeof self !== 'undefined' ? self : globalThis);
