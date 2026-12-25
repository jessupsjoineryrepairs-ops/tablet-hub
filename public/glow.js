// How an effect looks on the screen while it moves (public/lights.js): on the panels of a Nanoleaf as they hang, or as a strip that throws its light on the
// wall behind a TV. player() says which colour everything has at so many seconds; wall(), card(), tv() and strip() paint those colours on a canvas.
(function () {
  'use strict';
  var E = window.HubEffects, SPOTS = 32; // bits of light along a strip in a picture
  function small(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function css(c, v) { return 'rgb(' + Math.round(c[0] * v) + ',' + Math.round(c[1] * v) + ',' + Math.round(c[2] * v) + ')'; }

  // ---- What it plays ----
  // A panel's colour from its list of [colour, seconds to get there]: always on its way to the next one.
  function frameAt(list, round, t) {
    var was = list[list.length - 1][0]; t = t % round;
    for (var i = 0; i < list.length; i++) { if (t < list[i][1]) return E.mix(was, list[i][0], t / list[i][1]); t -= list[i][1]; was = list[i][0]; }
    return was;
  }
  function oneAt(list, round, t) { // stays on a colour, and melts into the next in the last bit
    t = t % round;
    for (var i = 0; i < list.length; i++) { var s = list[i][1], m = Math.min(0.6, s); if (t < s) return E.mix(list[i][0], list[(i + 1) % list.length][0], Math.max(0, (t - s + m) / m)); t -= s; }
    return list[0][0];
  }
  function long(list) { return list.reduce(function (a, b) { return a + b[1]; }, 0) || 1; }
  function same(c, n) { var l = []; while (l.length < n) l.push(c); return l; }
  // x: { like, films, run, one } as core/lab.js says. o: { places: the panels, or nothing for a strip, one: a light that shows one colour at a time }
  function player(x, o) {
    var like = x.like, P, run, list, round;
    if (o.places) {
      if (x.films) { list = x.films.map(long); return { at: function (t) { return x.films.map(function (f, i) { return frameAt(f, list[i], t); }); } }; }
      if (x.still) return { at: function () { return same(x.still, o.places.length); }, still: true };
      if (!like) return { at: function () { return same([26, 26, 40], o.places.length); }, still: true };
      P = E.plan(like, o.places); return { at: function (t) { return o.places.map(function (p) { return E.colour(P, p, t); }); } };
    }
    if (x.still) return { at: function () { return same(x.still, SPOTS); }, still: true };
    run = o.one ? null : x.run || (like && !x.one ? E.along(like) : null);
    if (run && run.still) { list = E.strand(run, SPOTS, 0); return { at: function () { return list; }, still: true }; }
    if (run) return { at: function (t) { // from one spot to the next without a jump, as the strip does it
      var v = t * 1000 / run.step, n = Math.floor(v), a = E.strand(run, SPOTS, (n + 0.001) * run.step / 1000), b = E.strand(run, SPOTS, (n + 1.001) * run.step / 1000);
      return a.map(function (c, k) { return E.mix(c, b[k], v - n); });
    } };
    list = x.one || (like ? beats(E.single(like)) : [[[26, 26, 40], 1]]); round = long(list);
    return { at: function (t) { return same(oneAt(list, round, t), SPOTS); } };
  }
  // The next minute or so of one colour after the other.
  function beats(one) {
    var out = [], t = 0, s = one.every / 1000;
    for (var n = 0; n < 160 && t < 70; n++) { var c = one.at(t, n); out.push([E.dim(E.rgb(c.color), c.level / 100), s]); t += s; }
    return out;
  }

  // ---- The panels ----
  // Their outlines, from the hub's picture of them (core/designs.js draw), in the same order as the places.
  function board(svg) {
    var box = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg) || [0, 100, 100]).slice(1).map(Number);
    return { w: box[0], h: box[1], shapes: (svg.match(/points="[^"]+"/g) || []).map(function (p) {
      var pts = p.slice(8, -1).split(' ').map(function (q) { return q.split(',').map(Number); }), x = 0, y = 0;
      pts.forEach(function (q) { x += q[0] / pts.length; y += q[1] / pts.length; });
      return { pts: pts, x: x, y: y, r: Math.hypot(pts[0][0] - x, pts[0][1] - y) };
    }) };
  }
  function fit(b, w, h, room) { var k = Math.min(w / b.w, h / b.h) * room; return { k: k, x: (w - b.w * k) / 2, y: (h - b.h * k) / 2 }; }
  function outline(g, s, f, grow) {
    g.beginPath();
    for (var i = 0; i < s.pts.length; i++) g[i ? 'lineTo' : 'moveTo'](f.x + (s.x + (s.pts[i][0] - s.x) * grow) * f.k, f.y + (s.y + (s.pts[i][1] - s.y) * grow) * f.k);
    g.closePath();
  }
  // Light on the wall around them: the same panels very small, blown up twice.
  function halo(g, c, b, cols, v, w, h, room, far) {
    [[c.near, 8, far ? 0.55 : 0.6], [c.far, 26, far ? 0.75 : 0]].forEach(function (l) {
      if (!l[2]) return;
      var cw = Math.max(6, Math.round(w / l[1])), ch = Math.max(6, Math.round(h / l[1])), s = l[0], q = s.getContext('2d');
      if (s.width !== cw || s.height !== ch) { s.width = cw; s.height = ch; } else q.clearRect(0, 0, cw, ch);
      var f = fit(b, cw, ch, room);
      b.shapes.forEach(function (p, i) { if (!cols[i]) return; q.fillStyle = css(cols[i], v); outline(q, p, f, l[1] > 20 ? 1.5 : 1.2); q.fill(); });
      g.globalAlpha = l[2]; g.drawImage(s, 0, 0, cw, ch, 0, 0, w, h);
    });
    g.globalAlpha = 1;
  }
  // The look of the panels themselves, once for a size: a little lighter in the middle, a darker rim, and a thin bright edge.
  function sheen(b, w, h, room) {
    var c = small(w, h), g = c.getContext('2d'), f = fit(b, w, h, room);
    b.shapes.forEach(function (s) {
      var x = f.x + s.x * f.k, y = f.y + s.y * f.k, r = s.r * f.k, q = g.createRadialGradient(x, y - r * 0.12, r * 0.1, x, y, r);
      q.addColorStop(0, 'rgba(255,255,255,.17)'); q.addColorStop(0.55, 'rgba(255,255,255,.04)'); q.addColorStop(1, 'rgba(0,0,0,.2)');
      outline(g, s, f, 0.955); g.fillStyle = q; g.fill();
      g.lineWidth = Math.max(1, f.k * 1.6); g.strokeStyle = 'rgba(255,255,255,.2)'; g.stroke();
    });
    return c;
  }
  // The panels on a canvas. o: { v: how bright (0-1), room: how much of it they fill, big: the big picture, tap: they can be tapped }
  function wall(c, b, cols, o) {
    var g = c.getContext('2d'), w = c.width, h = c.height, v = o.v == null ? 1 : o.v, room = o.room || 0.94, f = fit(b, w, h, room), t = c._glow || (c._glow = { near: small(6, 6), far: small(6, 6) });
    g.clearRect(0, 0, w, h); g.imageSmoothingQuality = 'high';
    halo(g, t, b, cols, v, w, h, room, o.big);
    b.shapes.forEach(function (s, i) {
      var x = cols[i] || [0, 0, 0], base = [17, 17, 29], k = Math.min(1, Math.max(x[0], x[1], x[2]) / 70); // an unlit one is still a panel
      outline(g, s, f, 0.955); g.fillStyle = css([Math.max(x[0] * v, base[0] * (1 - k)), Math.max(x[1] * v, base[1] * (1 - k)), Math.max(x[2] * v, base[2] * (1 - k))], 1); g.fill();
      if (o.tap) { g.lineWidth = Math.max(1, f.k * 2.4); g.strokeStyle = 'rgba(255,255,255,.4)'; g.stroke(); }
    });
    var key = w + 'x' + h + 'x' + room; if (t.key !== key || t.of !== b) { t.key = key; t.of = b; t.sheen = sheen(b, w, h, room); }
    g.drawImage(t.sheen, 0, 0);
  }
  // Which panel is under a finger (in the canvas' own pixels), or close to it.
  function hit(c, b, room, x, y) {
    var f = fit(b, c.width, c.height, room || 0.94), px = (x - f.x) / f.k, py = (y - f.y) / f.k, best = -1, d = 26;
    b.shapes.forEach(function (s, n) {
      var inside = false, i, j; for (i = 0, j = s.pts.length - 1; i < s.pts.length; j = i++) if ((s.pts[i][1] > py) !== (s.pts[j][1] > py) && px < (s.pts[j][0] - s.pts[i][0]) * (py - s.pts[i][1]) / (s.pts[j][1] - s.pts[i][1]) + s.pts[i][0]) inside = !inside;
      var far = inside ? -1 : Math.hypot(s.x - px, s.y - py) - s.r; if (far < d) { d = far; best = n; }
    });
    return best;
  }

  // ---- A strip ----
  // On a card: a line of light with its glow on the wall above and below.
  var ROWS = 14, LINE = 8.2, FALL = [];
  for (var y = 0; y < ROWS; y++) { var far = Math.abs(y - LINE); FALL.push(0.95 * Math.exp(-far * far / (y < LINE ? 15 : 7)) + 0.12 * Math.max(0, 1 - far / 9)); }
  function strip(c, cols, v) {
    var g = c.getContext('2d'), w = c.width, h = c.height, t = c._glow || (c._glow = { wall: small(SPOTS, ROWS), line: small(SPOTS, 1) }), q = t.wall.getContext('2d'), px = q.createImageData(SPOTS, ROWS), l = t.line.getContext('2d'), p1 = l.createImageData(SPOTS, 1), x, y, i; v = v == null ? 1 : v;
    for (y = 0; y < ROWS; y++) for (x = 0; x < SPOTS; x++) { // each spot is lit by its neighbours too
      var a = cols[x], b = cols[Math.max(0, x - 1)], d = cols[Math.min(SPOTS - 1, x + 1)], k = FALL[y] * v; i = (y * SPOTS + x) * 4;
      px.data[i] = 8 + (a[0] * 0.5 + (b[0] + d[0]) * 0.25) * k; px.data[i + 1] = 8 + (a[1] * 0.5 + (b[1] + d[1]) * 0.25) * k; px.data[i + 2] = 18 + (a[2] * 0.5 + (b[2] + d[2]) * 0.25) * k; px.data[i + 3] = 255;
    }
    for (x = 0; x < SPOTS; x++) { a = cols[x]; var m = Math.max(a[0], a[1], a[2]) / 255 * 0.35 * v; p1.data[x * 4] = a[0] * v + (255 - a[0]) * m; p1.data[x * 4 + 1] = a[1] * v + (255 - a[1]) * m; p1.data[x * 4 + 2] = a[2] * v + (255 - a[2]) * m; p1.data[x * 4 + 3] = Math.min(255, 24 + m * 2100); }
    q.putImageData(px, 0, 0); l.putImageData(p1, 0, 0); g.imageSmoothingQuality = 'high';
    g.drawImage(t.wall, 0.5, 0.5, SPOTS - 1, ROWS - 1, 0, 0, w, h);
    var hi = Math.max(3, h * 0.045), at = h * (LINE + 0.5) / ROWS - hi / 2; g.drawImage(t.line, 0.5, 0, SPOTS - 1, 1, 0, at, w, hi);
  }
  // The big picture: a TV with the strip behind it, up on the left, over the top and down on the right. Its light falls on the wall.
  var TW = 72, TH = 54, LIT = null, FOR = 0;
  // Where the strip and the TV are, in a picture this much higher than wide: always a wide screen, in the middle.
  function set(high) { var half = Math.min(0.33, 0.36 * high / 0.62), tall = half * 0.6; return { l: 0.5 - half, r: 0.5 + half, top: 0.47 * high - tall, bot: 0.47 * high + tall }; }
  function ring(i, n, s) { // where bit i of n sits; both ways counted in widths of the picture
    var side = s.bot - s.top, over = s.r - s.l, d = (i + 0.5) / n * (side * 2 + over);
    return d < side ? [s.l, s.bot - d] : d < side + over ? [s.l + d - side, s.top] : [s.r, s.top + d - side - over];
  }
  function light(high) { // how much each bit of the strip gives to every spot of the wall
    var n = 0, s = set(high), at = [], i; for (i = 0; i < SPOTS; i++) at.push(ring(i, SPOTS, s)); LIT = new Float32Array(TW * TH * SPOTS); FOR = high;
    for (var y = 0; y < TH; y++) for (var x = 0; x < TW; x++) for (i = 0; i < SPOTS; i++) { var dx = (x + 0.5) / TW - at[i][0], dy = (y + 0.5) / TH * high - at[i][1], d = dx * dx + dy * dy; LIT[n++] = 0.3 * Math.exp(-d * 190) + 0.1 * Math.exp(-d * 24); }
  }
  function tv(c, cols, o) {
    var high = c.height / c.width, S = set(high); if (Math.abs(high - FOR) > 0.004) light(high);
    var g = c.getContext('2d'), w = c.width, h = c.height, t = c._glow || (c._glow = { wall: small(TW, TH) }), q = t.wall.getContext('2d'), px = q.createImageData(TW, TH), n = 0, v = o.v == null ? 1 : o.v, i, k;
    for (i = 0; i < TW * TH; i++) {
      var r = 9, gr = 9, b = 19; for (k = 0; k < SPOTS; k++, n++) { var l = LIT[n]; if (l > 0.002) { r += cols[k][0] * l * v; gr += cols[k][1] * l * v; b += cols[k][2] * l * v; } }
      var m = Math.max(r, gr, b), s = m > 255 ? 255 / m : 1; px.data[i * 4] = r * s; px.data[i * 4 + 1] = gr * s; px.data[i * 4 + 2] = b * s; px.data[i * 4 + 3] = 255;
    }
    q.putImageData(px, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(t.wall, 0.5, 0.5, TW - 1, TH - 1, 0, 0, w, h);
    // The strip itself, seen from the front: the parts can be tapped when it's being painted.
    var e = w * (o.tap ? 0.034 : 0.012), parts = o.tap ? E.PARTS : SPOTS;
    for (i = 0; i < parts; i++) {
      var col = cols[Math.floor(i * SPOTS / parts)], p = ring(i, parts, S), lit = Math.max(col[0], col[1], col[2]) * v; g.beginPath(); g.arc(p[0] * w, p[1] * w, e / 2, 0, 7);
      g.fillStyle = lit < 12 ? 'rgb(30,30,46)' : css(E.mix(E.dim(col, Math.min(o.tap ? 1 : 2.6, 255 / lit)), [255, 255, 255], o.tap ? 0 : 0.35), v); g.fill(); if (o.tap) { g.lineWidth = w * 0.0025; g.strokeStyle = 'rgba(255,255,255,.55)'; g.stroke(); }
    }
    var gap = o.tap ? 0.024 : 0.013, x0 = w * (S.l + gap), y0 = w * (S.top + gap), x1 = w * (S.r - gap), y1 = w * S.bot, rr = w * 0.012; g.beginPath(); g.moveTo(x0 + rr, y0); g.arcTo(x1, y0, x1, y1, rr); g.arcTo(x1, y1, x0, y1, rr); g.arcTo(x0, y1, x0, y0, rr); g.arcTo(x0, y0, x1, y0, rr); g.closePath();
    var f = g.createLinearGradient(x0, y0, x1, y1); f.addColorStop(0, '#15151f'); f.addColorStop(0.5, '#0a0a11'); f.addColorStop(1, '#111119'); g.fillStyle = f; g.fill(); g.lineWidth = Math.max(1, w * 0.002); g.strokeStyle = 'rgba(255,255,255,.13)'; g.stroke();
    g.fillStyle = '#0b0b12'; g.fillRect(w * 0.44, y1, w * 0.12, w * 0.012); g.fillRect(w * 0.38, y1 + w * 0.012, w * 0.24, w * 0.008);
  }
  // Which of the sixteen parts is under a finger, or close to it.
  function part(c, x, y) { var best = -1, d = c.width * 0.07, s = set(c.height / c.width); for (var i = 0; i < E.PARTS; i++) { var p = ring(i, E.PARTS, s), far = Math.hypot(p[0] * c.width - x, p[1] * c.width - y); if (far < d) { d = far; best = i; } } return best; }

  // A lamp, a bulb or a tree: one colour that fills the room.
  var LAMP = [];
  for (y = 0; y < 18; y++) for (var x = 0; x < 26; x++) { var lx = (x - 12.5) / 13, ly = (y - 8) / 11, ld = lx * lx + ly * ly; LAMP.push(0.95 * Math.exp(-ld * 9) + 0.42 * Math.exp(-ld * 1.9)); }
  function lamp(c, col, v) {
    var g = c.getContext('2d'), w = c.width, h = c.height, t = c._glow || (c._glow = { wall: small(26, 18) }), q = t.wall.getContext('2d'), px = q.createImageData(26, 18), i; v = v == null ? 1 : v;
    for (i = 0; i < LAMP.length; i++) { var k = LAMP[i] * v, hot = Math.max(0, LAMP[i] - 0.95) * 200 * v * Math.max(col[0], col[1], col[2]) / 255; px.data[i * 4] = 9 + col[0] * k + hot; px.data[i * 4 + 1] = 9 + col[1] * k + hot; px.data[i * 4 + 2] = 19 + col[2] * k + hot; px.data[i * 4 + 3] = 255; }
    q.putImageData(px, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(t.wall, 0.5, 0.5, 25, 17, 0, 0, w, h);
  }

  // A canvas as sharp as the screen, but never bigger than it's worth.
  function size(c, most) {
    var k = Math.min(window.devicePixelRatio || 1, most), w = Math.max(2, Math.round(c.clientWidth * k)), h = Math.max(2, Math.round(c.clientHeight * k));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }
  window.HubGlow = { SPOTS: SPOTS, player: player, board: board, wall: wall, hit: hit, strip: strip, tv: tv, lamp: lamp, part: part, size: size };
})();
