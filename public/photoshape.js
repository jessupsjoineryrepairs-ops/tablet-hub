/* A photo inside one of the note shapes (noteshapes.js), moved and made larger or smaller until everybody's head is in it, with nothing for anyone to line up.
   The first half is plain sums (tested in test/photoshape.test.js); the second half draws it, and asks the tablet's own head finder (face/worker.js) where the heads are. */
(function (root) {
  'use strict';
  var SH = typeof module !== 'undefined' && module.exports ? require('./noteshapes') : root.HubNoteShapes;
  // How much of the bottom of a shape the words lie over: the point of the heart, the string of the balloon.
  var FOOT = { heart: 0.13, balloon: 0.13, star: 0.13, bubble: 0.03 };
  function foot(kind) { return FOOT[kind] || 0.08; }

  // Where the photo goes: the shape is 1 wide and 1 / ratio high, and the photo z wide with its left top at x, y. q: how wide the photo is for its height;
  // heads: [[left, top, width, height], …] as shares of the photo. bare: the photo doesn't cover all of the shape (people far apart): something has to go behind it.
  function place(kind, q, heads) {
    var o = SH.all[kind], H = 1 / o.ratio, low = H * (1 - foot(kind)), cover = Math.max(1, H * q), l = heads || [], z;
    if (!l.length) { z = cover; return { x: (1 - z) / 2, y: Math.max(H - z / q, Math.min(0, o.mid * H - 0.45 * z / q)), z: z, bare: false }; } // nobody found: the middle of the photo, a little above it
    var L = 1e9, T = 1e9, R = -1e9, B = -1e9, tall = 0; l.forEach(function (h) { L = Math.min(L, h[0]); T = Math.min(T, h[1]); R = Math.max(R, h[0] + h[2]); B = Math.max(B, h[1] + h[3]); tall = Math.max(tall, h[3]); });
    var near = o.reach.map(function (v, k) { return Math.min(v, o.reach[Math.max(0, k - 1)], o.reach[Math.min(100, k + 1)]); }), ring = []; for (var i = 0; i < 16; i++) ring.push([Math.cos(i * Math.PI / 8) * 0.53, Math.sin(i * Math.PI / 8) * 0.53]); // a head is an oval, with a little air round it
    var inside = function (z, x, y) {
      return l.every(function (h) { var cx = x + (h[0] + h[2] / 2) * z, cy = y + (h[1] + h[3] / 2) * z / q; return ring.every(function (r) { var v = cy + r[1] * h[3] * z / q; return v > 0 && v < low && Math.abs(cx + r[0] * h[2] * z - 0.5) < near[Math.round(v / H * 100)] - 0.012; }); });
    };
    // As large as it goes: a head at most about half as high as the shape, so that there's still something of the person and the room, and no closer than the photo stays sharp.
    var top = Math.min(0.56 * H * q / tall, cover * 3), hunt = function (full) {
      for (var z = full ? Math.max(top, cover) : top; z > (full ? cover * 0.9999 : 0.12); z = full && z > cover ? Math.max(cover, z * 0.96) : z * 0.96) {
        var h = z / q, best = null, x0 = 0.5 - (L + R) / 2 * z, y0 = o.mid * H - (T + B) / 2 * h; // the middle of all the heads in the middle of the shape
        if (full) { x0 = Math.max(1 - z, Math.min(0, x0)); y0 = Math.max(H - h, Math.min(0, y0)); }
        for (var a = -9; a <= 9; a++) for (var b = -9; b <= 9; b++) {
          var x = x0 + a * 0.03, y = y0 + b * 0.03 * H, gap = Math.max(0, x) + Math.max(0, 1 - x - z) + Math.max(0, y) + Math.max(0, low - y - h); if (full && (gap > 1e-9 || y + h < H - 1e-9)) continue;
          var d = Math.sqrt(a * a + b * b) * 0.03 + gap * 2; if ((!best || d < best.d) && inside(z, x, y)) best = { x: x, y: y, z: z, d: d, bare: gap > 1e-9 || y + h < H - 1e-9 };
        }
        if (best) return best;
      }
      return null;
    };
    // Covering all of the shape is best. But with a head right at the edge of the photo, or people far apart, that makes them small or isn't possible: then the photo's edge is drawn out.
    var one = hunt(true), two = one && one.z >= top * 0.75 ? null : hunt(false);
    return !one || (two && two.z > one.z * 1.35) ? two || { x: 0.5 - (L + R) / 2 * cover, y: 0, z: cover, bare: true } : one;
  }
  var sums = { place: place, foot: foot };
  if (typeof module !== 'undefined' && module.exports) { module.exports = sums; return; }

  // Draws the photo in its shape on a canvas, w by h on the screen. pic: an image or a canvas; kind '' or 'note': the whole photo, with round corners.
  function paint(c, pic, kind, q, heads, w, h) {
    var o = SH.all[kind], k = Math.min(2, root.devicePixelRatio || 1), t = c.getContext('2d'), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)); c.width = W; c.height = H; t.imageSmoothingQuality = 'high'; t.save();
    if (!o) { var r = 16 * k; t.beginPath(); t.moveTo(r, 0); t.arcTo(W, 0, W, H, r); t.arcTo(W, H, 0, H, r); t.arcTo(0, H, 0, 0, r); t.arcTo(0, 0, W, 0, r); t.clip(); t.drawImage(pic, 0, 0, W, H); t.restore(); return; }
    var b = o.box.split(' ').map(Number); t.scale(W / b[2], H / b[3]); t.translate(-b[0], -b[1]); t.clip(new Path2D(o.d)); t.setTransform(1, 0, 0, 1, 0, 0);
    var p = place(kind, q, heads);
    var x = p.x * W, y = p.y * W, z = p.z * W, v = z / q;
    if (p.bare) { // its edges go on as they end, softly
      var s = small(pic, 16, 12), f = document.createElement('canvas'), g = f.getContext('2d'), e = Math.round(z * 0.05), side = [x > 0, y > 0, x + z < W, y + v < H];
      var mid = Math.max(0, x), far = Math.min(W, x + z), hi = Math.max(0, y), lo = Math.min(H, y + v); // the part of the shape that the photo covers
      t.drawImage(s, 0, 0, 16, 12, x, y, z, v);
      if (side[1]) t.drawImage(s, 0, 0, 16, 1, x, 0, z, hi + e); if (side[3]) t.drawImage(s, 0, 11, 16, 1, x, lo - e, z, H - lo + e);
      if (side[0]) t.drawImage(c, mid + e, 0, 1, H, 0, 0, mid + e, H); if (side[2]) t.drawImage(c, Math.min(W - 1, far - e), 0, 1, H, far - e, 0, W - far + e, H);
      f.width = W; f.height = H; g.imageSmoothingQuality = 'high'; g.drawImage(pic, x, y, z, v); g.globalCompositeOperation = 'destination-out';
      [[x, 0, x + e, 0], [0, y, 0, y + e], [x + z, 0, x + z - e, 0], [0, y + v, 0, y + v - e]].forEach(function (l, i) { if (!side[i]) return; var r = g.createLinearGradient(l[0], l[1], l[2], l[3]); r.addColorStop(0, '#000'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; if (i % 2) g.fillRect(0, i === 1 ? 0 : l[3], W, i === 1 ? l[3] : H - l[3]); else g.fillRect(i ? l[2] : 0, 0, i ? W - l[2] : l[2], H); });
      t.drawImage(f, 0, 0);
    } else t.drawImage(pic, x, y, z, v);
    t.restore();
  }
  // Very small and out of focus. Halved a few times on the way: in one go a phone takes only some of the dots.
  function small(pic, w, h) {
    var k = 8, c = pic; for (; k >= 1; k /= 2) { var n = document.createElement('canvas'); n.width = w * k; n.height = h * k; n.getContext('2d').drawImage(c, 0, 0, n.width, n.height); c = n; } return c;
  }

  // Where the heads are in a picture: gives [[left, top, width, height], …], and [] when there are none or it can't be found out. Never fails, and never takes longer than six seconds.
  var worker = null, asked = Promise.resolve(), rest = 0;
  function warm() {
    clearTimeout(rest); rest = setTimeout(function () { if (worker) worker.terminate(); worker = null; }, 120000); // (it gives its room back when nobody is making a photo note)
    if (!worker) try { worker = new Worker('face/worker.js'); } catch (e) { worker = null; }
    return worker;
  }
  function find(pic) {
    return (asked = asked.then(function () {
      return new Promise(function (ok) {
        var g = warm(), w = pic.naturalWidth || pic.width, h = pic.naturalHeight || pic.height, k = Math.min(1, 960 / Math.max(w, h)), c = document.createElement('canvas'), t; if (!g || !w || !h) return ok([]);
        var end = function (l) { clearTimeout(t); g.onmessage = g.onerror = null; ok(l.map(function (q) { return q.slice(0, 4).map(function (v) { return Math.round(v * 1000) / 1000; }); })); };
        t = setTimeout(function () { g.terminate(); if (worker === g) worker = null; end([]); }, 6000);
        g.onmessage = function (e) { if (e.data.heads) end(e.data.heads); else if (e.data.error) { console.warn('[heads] ' + e.data.error); worker = null; g.terminate(); end([]); } }; g.onerror = function () { worker = null; end([]); };
        c.width = Math.round(w * k); c.height = Math.round(h * k); var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(pic, 0, 0, c.width, c.height); var d = x.getImageData(0, 0, c.width, c.height).data; g.postMessage({ w: c.width, h: c.height, dots: d }, [d.buffer]);
      });
    }).catch(function () { return []; }));
  }
  root.HubPhotoShape = { place: place, foot: foot, paint: paint, find: find, warm: warm };
})(typeof window !== 'undefined' ? window : globalThis);
