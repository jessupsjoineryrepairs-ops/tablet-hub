/* The shapes a note can have, besides the plain one: how each is drawn, its colours, and how much room it has for words at every height
   (notes.js lays the words out by that, so they always fit). Every outline is a ring of points, made here. The hub reads the names too. */
(function (root) {
  'use strict';
  function curve(a, b, c, n) { var out = [], i, t; for (i = 0; i <= n; i++) { t = i / n; out.push([(1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * b[0] + t * t * c[0], (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * b[1] + t * t * c[1]]); } return out; }
  // Corners [x, y, how far from the corner the rounding starts].
  function corners(l) {
    var out = [];
    l.forEach(function (p, i) {
      var to = function (q) { var d = Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1])), k = Math.min(0.48, p[2] / d); return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; };
      out = out.concat(curve(to(l[(i + l.length - 1) % l.length]), p, to(l[(i + 1) % l.length]), 6));
    });
    return out;
  }
  // The outline around circles [x, y, r] (or [x, y, rx, ry]) and corners [[x, y], …] laid over each other, seen from the middle.
  function around(mx, my, things) {
    var out = [], turns = [], i;
    for (i = 0; i < 240; i++) turns.push(i * Math.PI / 120);
    things.forEach(function (s) { if (Array.isArray(s[0])) s.forEach(function (p) { turns.push((Math.atan2(p[1] - my, p[0] - mx) + 2 * Math.PI) % (2 * Math.PI)); }); });
    turns.sort(function (a, b) { return a - b; }).forEach(function (t) {
      var c = Math.cos(t), s = Math.sin(t), far = 0;
      things.forEach(function (o) {
        if (Array.isArray(o[0])) return o.forEach(function (p, k) {
          var q = o[(k + 1) % o.length], ex = q[0] - p[0], ey = q[1] - p[1], det = c * -ey + s * ex; if (Math.abs(det) < 1e-9) return;
          var x = p[0] - mx, y = p[1] - my, r = (x * -ey + y * ex) / det, u = (c * y - s * x) / det; if (r > far && u >= -1e-6 && u <= 1 + 1e-6) far = r;
        });
        var rx = o[2], ry = o[3] || o[2], x0 = (mx - o[0]) / rx, y0 = (my - o[1]) / ry, dx = c / rx, dy = s / ry, A = dx * dx + dy * dy, B = x0 * dx + y0 * dy, D = B * B - A * (x0 * x0 + y0 * y0 - 1);
        if (D >= 0) far = Math.max(far, (-B + Math.sqrt(D)) / A);
      });
      out.push([mx + c * far, my + s * far]);
    });
    return out;
  }
  function star(n, out, inn, round, r2) { var l = [], i, a; for (i = 0; i < n * 2; i++) { a = Math.PI * i / n; l.push([50 + Math.sin(a) * (i % 2 ? inn : out), 50 - Math.cos(a) * (i % 2 ? inn : out), i % 2 ? r2 : round]); } return corners(l); }
  function heart() {
    var side = [], i, t; // its right half, from the dip down to the point
    for (i = 0; i <= 40; i++) { t = -Math.PI + 0.21 + i / 40 * (Math.PI + 0.001); side.push([73.5 + 24 * Math.cos(t), 25 + 24 * Math.sin(t)]); }
    for (i = 1; i <= 30; i++) { t = i / 30; side.push([(1 - t) * (1 - t) * (1 - t) * 97 + 291 * t * (1 - t) * (1 - t) + 240 * t * t * (1 - t) + 50 * t * t * t, (1 - t) * (1 - t) * (1 - t) * 30 + 156 * t * (1 - t) * (1 - t) + 210 * t * t * (1 - t) + 94 * t * t * t]); }
    return side.concat(side.slice(0, -1).reverse().map(function (p) { return [100 - p[0], p[1]]; }));
  }
  function balloon() {
    var out = [], i, t; for (i = 0; i <= 100; i++) { t = 2 * Math.PI * i / 100; if (i === 50) out.push([51.5, 100], [57, 108], [43, 108], [48.5, 100]); else out.push([50 + 45 * Math.sin(t) * (1 + 0.1 * Math.cos(t)), 50 - 50 * Math.cos(t)]); } return out;
  }
  function petals() { var l = [[50, 50, 38]], i; for (i = 0; i < 8; i++) l.push([50 + 33 * Math.sin(i * Math.PI / 4), 50 - 33 * Math.cos(i * Math.PI / 4), 16.5]); return around(50, 50, l); }

  // [name, outline, where its middle is for words (share of the height), colours: edge, main, deep]
  var LIST = {
    heart: ['Heart', heart(), 0.47, ['#ff6f86', '#e0203f', '#860c26']],
    bubble: ['Speech', corners([[0, 0, 17], [100, 0, 17], [100, 60, 17], [42, 60, 2], [21, 77, 2.5], [24, 60, 2], [0, 60, 17]]), 0.39, ['#7fe9d6', '#0c8574', '#064a42']],
    cloud: ['Cloud', around(50, 42, [[21, 42, 20], [44, 25, 23], [71, 30, 19], [81, 45, 17], [[20, 30], [82, 30], [82, 62], [20, 62]]]), 0.58, ['#b4d8ff', '#2d70c4', '#163c78']],
    star: ['Star', star(5, 54, 33, 9, 5), 0.53, ['#ffd45e', '#b06c06', '#673b02']],
    flower: ['Flower', petals(), 0.5, ['#e4a9ff', '#9539cb', '#50167a']],
    sun: ['Sun', star(14, 52, 41, 3, 3), 0.5, ['#ffb765', '#cc5510', '#7a2a06']],
    house: ['House', corners([[50, 2, 5], [71, 20.3, 1], [71, 7, 1.5], [82, 7, 1.5], [82, 29.9, 1], [99, 44.7, 3], [88, 47, 2], [88, 97, 5], [12, 97, 5], [12, 47, 2], [1, 44.7, 3]]), 0.65, ['#a4ea98', '#2b8437', '#13461c']],
    balloon: ['Balloon', balloon(), 0.45, ['#ff9bce', '#c4287a', '#6b0f3e']],
    cat: ['Cat', around(50, 52, [[50, 54, 49, 39], [[5, 1], [44, 22], [44, 54], [4, 54]], [[95, 1], [56, 22], [56, 54], [96, 54]]]), 0.6, ['#c5cde2', '#535c7c', '#242a40']]
  };
  var out = {}, ids = Object.keys(LIST);
  ids.forEach(function (id) {
    var l = LIST[id], x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, pts = l[1];
    pts.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    var w = x1 - x0, h = y1 - y0, mid = (x0 + x1) / 2, reach = [], i;
    // How far it goes to each side of its middle, as a share of its width, at every hundredth of its height: 0 where the middle is outside.
    for (i = 0; i <= 100; i++) {
      var y = y0 + h * (i === 0 ? 0.0005 : i === 100 ? 0.9995 : i / 100), near = [1e9, 1e9], cross = 0;
      pts.forEach(function (p, k) { var q = pts[(k + 1) % pts.length]; if ((p[1] > y) === (q[1] > y)) return; var x = p[0] + (y - p[1]) / (q[1] - p[1]) * (q[0] - p[0]); if (x >= mid) { cross++; near[1] = Math.min(near[1], x - mid); } else near[0] = Math.min(near[0], mid - x); });
      reach.push(cross % 2 ? Math.min(near[0], near[1]) / w : 0);
    }
    // The point furthest to the top right (its ×) and to the bottom right (the mark to pull), as shares of the box.
    var far = function (sy) { var b = pts[0], bd = -1e9; pts.forEach(function (p) { var d = (p[0] - mid) / w + sy * (p[1] - (y0 + y1) / 2) / h; if (d > bd + 1e-6) { bd = d; b = p; } }); return [(b[0] - x0) / w, (b[1] - y0) / h]; };
    var n = function (v) { return Math.round(v * 100) / 100; };
    out[id] = { id: id, name: l[0], d: 'M' + pts.map(function (p) { return n(p[0]) + ' ' + n(p[1]); }).join('L') + 'Z', box: [n(x0), n(y0), n(w), n(h)].join(' '), ratio: w / h, reach: reach, mid: l[2], colours: l[3], x: id === 'heart' ? [0.5, 0.045] : far(-1), pull: far(1) };
  });
  // Hearts were red or pink at first: there is one now.
  var api = { all: out, ids: ids, of: function (look) { return look === 'red' || look === 'pink' ? 'heart' : look === 'note' || out[look] ? look : ''; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HubNoteShapes = api;
})(typeof window !== 'undefined' ? window : globalThis);
