// How an effect looks on the screen while it moves (public/lights.js, public/maker.js): on the panels of a Nanoleaf as they hang, or as a strip that throws its light on the
// wall it hangs on. player() says which colour everything has at so many seconds; wall(), lamp() and strip() paint those colours on a canvas.
(function () {
  'use strict';
  var E = window.HubEffects, SPOTS = 32; // bits of light along a strip in a picture
  function mod(a, n) { return ((a % n) + n) % n; }
  function small(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function css(c, v) { return 'rgb(' + Math.round(c[0] * v) + ',' + Math.round(c[1] * v) + ',' + Math.round(c[2] * v) + ')'; }

  // ---- What it plays ----
  // Each works its colours out once for every step, and in between only mixes them: the picture can be drawn as often as the screen likes. What at() gives is
  // used again for the next picture.
  function blank(n) { var l = []; while (l.length < n) l.push([0, 0, 0]); return l; }
  function blend(out, a, b, f) { for (var i = 0; i < out.length; i++) { var o = out[i], c = a[i], d = b[i]; o[0] = c[0] + (d[0] - c[0]) * f; o[1] = c[1] + (d[1] - c[1]) * f; o[2] = c[2] + (d[2] - c[2]) * f; } return out; }
  // step: how many seconds one takes, row(n): all the colours at the nth, hard: it hops
  function stepped(step, row, many, hard) {
    var was = null, a, b, out = blank(many);
    return function (t) {
      var s = t / step, n = Math.floor(s);
      if (n !== was) { a = b && n === was + 1 ? b : row(n); b = hard ? null : row(n + 1); was = n; }
      return hard ? a : blend(out, a, b, s - n);
    };
  }
  // From lists of [colour, seconds to get there], one for every panel: each always on its way to the next one.
  function filmed(films) {
    var out = blank(films.length), at = films.map(function (f) { return { round: long(f), i: 0, from: 0, to: -1 }; });
    return function (t) {
      films.forEach(function (f, k) {
        var x = at[k], s = t % x.round, o = out[k], c, d, v;
        if (s < x.from || s >= x.to) { x.from = 0; for (x.i = 0; x.i < f.length - 1 && s >= x.from + f[x.i][1]; x.i++) x.from += f[x.i][1]; x.to = x.from + f[x.i][1]; }
        c = f[x.i ? x.i - 1 : f.length - 1][0]; d = f[x.i][0]; v = Math.min(1, (s - x.from) / f[x.i][1]); o[0] = c[0] + (d[0] - c[0]) * v; o[1] = c[1] + (d[1] - c[1]) * v; o[2] = c[2] + (d[2] - c[2]) * v;
      });
      return out;
    };
  }
  // Along a strip: from one light to the next without a jump, as the strip does it. Where a colour takes more than one light it's looked at more often.
  function running(run, lights) {
    var k = run.wide > 1 ? 4 : 1, s = run.step / 1000 / k, at = stepped(s, function (n) { return E.strand(run, lights, (n + 0.001) * s); }, lights, run.hop);
    // One picture after the other: it stays, and melts into the next in the last bit.
    return run.shots && !run.hop ? function (t) { var f = t % s, m = Math.min(0.5, s / 2); return at(t - f + Math.max(0, f - s + m) / m * s * 0.999); } : at;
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
    var like = x.like, still = function (l) { return { at: function () { return l; }, still: true }; }, P, run, list, round, n;
    if (o.places) {
      if (x.films) return { at: filmed(x.films) };
      if (x.still || !like) return still(same(x.still || [26, 26, 40], o.places.length));
      P = E.plan(like, o.places); n = o.places.map(function (p) { return E.steps(P, p); });
      return { at: stepped(P.dt, function (s) { return o.places.map(function (p, i) { return P.at(p, mod(s, n[i])); }); }, o.places.length, P.hard), still: n.every(function (k) { return k === 1; }),
        round: n.every(function (k) { return k === n[0]; }) ? n[0] * P.dt : 0, lead: P.hard ? 0 : P.dt * (P.k || 1) }; // round: seconds till it begins again. lead: what is sent to the panels is on its way to the first step for so long (effects.js frames)
    }
    if (x.still) return still(same(x.still, SPOTS));
    run = o.one ? null : x.run || (like && !x.one ? E.along(like) : null);
    if (run) return run.still ? still(E.strand(run, SPOTS, 0)) : { at: running(run, SPOTS) };
    list = x.one || (like ? beats(E.single(like)) : [[[26, 26, 40], 1]]); round = long(list);
    return { at: function (t) { return same(oneAt(list, round, t), SPOTS); } };
  }
  // The next minute or so of one colour after the other.
  function beats(one) {
    var out = [], t = 0, s = one.every / 1000;
    for (var n = 0; n < 160 && t < 70; n++) { var c = one.at(t, n); out.push([E.dim(E.rgb(c.color), c.level / 100), s]); t += s; }
    return out;
  }

  // The same, so many times as fast: the speed somebody chose for it. (Small pictures keep the speed of the lights as well: "I don't want the previews to be sped up, I want them to
  // be actually as they are on the lights", 30 December 2026.)
  function quick(p, k) { if (!k || k === 1 || p.still) return p; var n = p.round ? p.round / (Math.max(1, Math.round(p.round * 10 / k)) / 10) : k; return { at: function (t) { return p.at(t * n); }, lead: (p.lead || 0) / n }; }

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
  // The look of the panels themselves: a little lighter in the middle, a darker rim, and a thin bright edge.
  function sheen(b, w, h, f, shapes) {
    var c = small(w, h), g = c.getContext('2d');
    b.shapes.forEach(function (s, i) {
      var x = f.x + s.x * f.k, y = f.y + s.y * f.k, r = s.r * f.k, q = g.createRadialGradient(x, y - r * 0.12, r * 0.1, x, y, r);
      q.addColorStop(0, 'rgba(255,255,255,.2)'); q.addColorStop(0.6, 'rgba(255,255,255,.05)'); q.addColorStop(1, 'rgba(0,0,0,.12)');
      g.fillStyle = q; g.fill(shapes[i]); g.lineWidth = Math.max(1, f.k * 1.6); g.strokeStyle = 'rgba(255,255,255,.2)'; g.stroke(shapes[i]);
    });
    return c;
  }
  // The light on the wall around them: how much every panel gives to each spot of a very small picture of the wall. Only a little: the panels are what it's about ("dim down the glow", 26 December 2026).
  function spill(b, w, h, room, cw, big) {
    var ch = Math.max(6, Math.round(cw * h / w)), f = fit(b, w, h, room), at = [], much = [], to = [], x, y;
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) {
      var px = (x + 0.5) / cw * w, py = (y + 0.5) / ch * h;
      b.shapes.forEach(function (s, i) { var r = s.r * f.k, d = (Math.pow(f.x + s.x * f.k - px, 2) + Math.pow(f.y + s.y * f.k - py, 2)) / (r * r), v = (big ? 0.17 : 0.24) * Math.exp(-d * (big ? 0.75 : 0.62)) + (big ? 0.022 : 0) * Math.exp(-d * 0.14); if (v > 0.006) { at.push(i); much.push(v); } });
      to.push(at.length);
    }
    return { w: cw, h: ch, at: at, much: much, to: to };
  }
  // All that stays the same for a wall at one size, made once: every small picture shares it.
  function ready(b, w, h, room, big) {
    var key = [w, h, room, big ? 1 : 0].join(), all = b.sizes || (b.sizes = {}), f, shapes; if (all[key]) return all[key];
    if (Object.keys(all).length > 5) b.sizes = all = {};
    f = fit(b, w, h, room);
    shapes = b.shapes.map(function (s) { var p = new Path2D(); s.pts.forEach(function (q, i) { p[i ? 'lineTo' : 'moveTo'](f.x + (s.x + (q[0] - s.x) * 0.955) * f.k, f.y + (s.y + (q[1] - s.y) * 0.955) * f.k); }); p.closePath(); return p; });
    return (all[key] = { f: f, shapes: shapes, sheen: sheen(b, w, h, f, shapes), spill: spill(b, w, h, room, big ? 46 : 26, big) });
  }
  // A very small picture of a wall with light on it, blown up: twice for a big one, as that is smooth and quick.
  function glow(g, t, w, h, big) {
    var s = t.wall; t.q.putImageData(t.px, 0, 0);
    if (big) { var mw = Math.round(w / 4), mh = Math.round(h / 4), m = t.mid || (t.mid = small(mw, mh)), q = m.getContext('2d'); if (m.width !== mw || m.height !== mh) { m.width = mw; m.height = mh; } q.globalCompositeOperation = 'copy'; q.imageSmoothingQuality = 'high'; q.drawImage(s, 0.5, 0.5, s.width - 1, s.height - 1, 0, 0, mw, mh); s = m; g.imageSmoothingQuality = 'medium'; g.drawImage(s, 0, 0, mw, mh, 0, 0, w, h); return; }
    g.imageSmoothingQuality = 'high'; g.drawImage(s, 0.5, 0.5, s.width - 1, s.height - 1, 0, 0, w, h);
  }
  function wallOf(c, w, h) { var t = c._glow; if (!t || t.wall.width !== w || t.wall.height !== h) { t = c._glow = { wall: small(w, h), mid: null }; t.q = t.wall.getContext('2d'); t.px = t.q.createImageData(w, h); } return t; }
  // Half as much light looks a lot more than half as bright: how much more, for every brightness of a colour.
  var SEEN = [1]; for (var n = 1; n < 256; n++) SEEN.push(Math.pow(n / 255, -0.28));
  // The panels on a canvas. o: { v: how bright (0-1), room: how much of it they fill, big: the big picture, tap: they can be tapped, pick: which one is chosen }
  function wall(c, b, cols, o) {
    var g = c.getContext('2d'), w = c.width, h = c.height, v = o.v == null ? 1 : o.v, R = ready(b, w, h, o.room || 0.94, o.big), S = R.spill, t = wallOf(c, S.w, S.h), d = t.px.data, i, n = 0, x, k;
    for (i = 0; i < S.to.length; i++) {
      var r = 0, gr = 0, bl = 0; for (; n < S.to[i]; n++) { x = cols[S.at[n]]; if (!x) continue; k = S.much[n]; r += x[0] * k; gr += x[1] * k; bl += x[2] * k; }
      var m = Math.max(r, gr, bl) * v, a = m > 255 ? 255 : m, u = m > 0 ? 255 / m * v : 0; d[i * 4] = r * u; d[i * 4 + 1] = gr * u; d[i * 4 + 2] = bl * u; d[i * 4 + 3] = a; // see-through where it's dark
    }
    g.clearRect(0, 0, w, h); glow(g, t, w, h, o.big);
    for (i = 0; i < R.shapes.length; i++) {
      x = cols[i] || [0, 0, 0]; m = Math.max(x[0], x[1], x[2]); k = 1 - Math.min(1, m / 70); a = SEEN[Math.min(255, Math.round(m * v))] * v; // an unlit one is still a panel
      g.fillStyle = 'rgb(' + Math.round(Math.max(x[0] * a, 17 * k)) + ',' + Math.round(Math.max(x[1] * a, 17 * k)) + ',' + Math.round(Math.max(x[2] * a, 29 * k)) + ')'; g.fill(R.shapes[i]);
      if (o.tap) { g.lineWidth = Math.max(1, R.f.k * 2.4); g.strokeStyle = 'rgba(255,255,255,.4)'; g.stroke(R.shapes[i]); }
    }
    g.drawImage(R.sheen, 0, 0);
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
  // Straight along a wall, as most of them hang ("they don't go around a TV, they're most of the time straight along a wall", 30 December 2026): a line of little lights under a ledge, and
  // the wall below it washed in their colours, further down softer and more mixed.
  var ROWS = 18, LINE = 4.4, FALL = [], NEAR = [];
  for (var y = 0; y < ROWS; y++) {
    var far = y + 0.5 - LINE, down = far > 0; FALL.push(down ? 0.85 * Math.exp(-far / 4.4) + 0.22 * Math.exp(-far * far / 90) : 0.5 * Math.exp(-far * far / 1.6));
    var w = [], sum = 0, soft = 0.55 + Math.abs(far) * 0.3; for (var q = -4; q <= 4; q++) { w.push(Math.exp(-q * q / (2 * soft * soft))); sum += w[q + 4]; } NEAR.push(w.map(function (v) { return v / sum; })); // each spot of the wall is lit by the lights next to it too
  }
  // o: { v: how bright, big: the big picture, with the edge of a floor, tap: its parts can be tapped }
  function strip(c, cols, v, o) {
    o = o || {}; v = v == null ? 1 : v; var g = c.getContext('2d'), w = c.width, h = c.height, t = wallOf(c, SPOTS, ROWS), px = t.px.data, x, y, i, k, a, b, line = lineOf(h, o.tap), n = 0;
    for (y = 0; y < ROWS; y++) for (x = 0; x < SPOTS; x++) {
      var r = 0, gr = 0, bl = 0, N = NEAR[y], f = FALL[y] * v; for (k = 0; k < 9; k++) { a = cols[x + k - 4 < 0 ? 0 : x + k - 4 >= SPOTS ? SPOTS - 1 : x + k - 4]; b = N[k]; r += a[0] * b; gr += a[1] * b; bl += a[2] * b; }
      i = n++ * 4; px[i] = 13 + r * f; px[i + 1] = 13 + gr * f; px[i + 2] = 24 + bl * f; px[i + 3] = 255;
    }
    // The wall is drawn so that its line of light is where the strip hangs.
    g.fillStyle = '#0a0a13'; g.fillRect(0, 0, w, h); g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.translate(0, line - h * LINE / ROWS); glow(g, t, w, h + Math.max(0, h * LINE / ROWS - line) + 1, o.big); g.restore();
    var parts = o.tap ? E.PARTS : SPOTS, step = w / parts, d = o.tap ? Math.min(step * 0.86, h * 0.16) : Math.max(2, Math.min(step * 0.62, h * 0.05)), rail = d * (o.tap ? 1.3 : 1.7);
    x = g.createLinearGradient(0, 0, 0, line); x.addColorStop(0, '#1b1b28'); x.addColorStop(1, '#0c0c14'); g.fillStyle = x; g.fillRect(0, 0, w, line - rail / 2 - h * 0.012); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, line - rail / 2 - h * 0.012, w, Math.max(1, h * 0.008)); // the ledge above it
    g.fillStyle = 'rgba(8,8,16,.55)'; g.fillRect(0, line - rail / 2, w, rail);
    for (i = 0; i < parts; i++) { // the lights themselves, brighter than their light on the wall
      a = cols[Math.floor(i * SPOTS / parts)]; k = Math.max(a[0], a[1], a[2]); var on = Math.min(1, k * v / 255), lift = SEEN[Math.min(255, Math.round(k * v))] * v, cx = (i + 0.5) * step;
      if (k * v < 9) g.fillStyle = 'rgb(34,34,48)'; else { x = [Math.min(255, a[0] * lift), Math.min(255, a[1] * lift), Math.min(255, a[2] * lift)]; g.fillStyle = css(E.mix(x, [255, 255, 255], o.tap ? 0 : 0.5 * on), 1); }
      if (o.tap) { g.beginPath(); g.arc(cx, line, d / 2, 0, 7); g.fill(); g.lineWidth = Math.max(1, w * 0.0025); g.strokeStyle = 'rgba(255,255,255,.6)'; g.stroke(); } else g.fillRect(cx - d * 0.75, line - d / 2, d * 1.5, d);
    }
    if (o.big) { // the floor, with a little of the light on it
      y = h * 0.9; g.fillStyle = 'rgba(6,6,12,.62)'; g.fillRect(0, y, w, h - y); g.fillStyle = 'rgba(255,255,255,.09)'; g.fillRect(0, y - h * 0.03, w, Math.max(1, h * 0.004)); g.fillRect(0, y, w, Math.max(1, h * 0.003));
    }
  }
  function lineOf(h, tap) { return h * (tap ? 0.4 : 0.18); }
  // Which of the sixteen parts is under a finger, or close to it.
  function part(c, x, y) { return Math.abs(y - lineOf(c.height, true)) > c.height * 0.2 || x < 0 || x >= c.width ? -1 : Math.floor(x / c.width * E.PARTS); }

  // A lamp, a bulb or a tree: one colour that fills the room, from a round bulb on its cord.
  var LAMPS = {}, LW = 28, LH = 24, MID = 0.47;
  function shine(high) { // how much light falls on each spot of the wall, in a picture this much higher than wide
    var key = Math.round(high * 40), l = LAMPS[key], k = Math.min(1, high * 1.35), x, y; if (l) return l; l = LAMPS[key] = [];
    for (y = 0; y < LH; y++) for (x = 0; x < LW; x++) { var dx = ((x + 0.5) / LW - 0.5) / k, dy = ((y + 0.5) / LH - MID) * high / k, d = dx * dx + dy * dy; l.push(0.4 * Math.exp(-d * 28) + 0.2 * Math.exp(-d * 6.5)); }
    return l;
  }
  function lamp(c, col, v) {
    var g = c.getContext('2d'), w = c.width, h = c.height, L = shine(h / w), t = wallOf(c, LW, LH), px = t.px.data, i; v = v == null ? 1 : v;
    for (i = 0; i < L.length; i++) { var k = L[i] * v; px[i * 4] = Math.min(255, 9 + col[0] * k); px[i * 4 + 1] = Math.min(255, 9 + col[1] * k); px[i * 4 + 2] = Math.min(255, 19 + col[2] * k); px[i * 4 + 3] = 255; }
    glow(g, t, w, h, w > 500);
    var r = Math.min(w, h * 1.35) * 0.105, x = w / 2, y = h * MID, m = Math.max(col[0], col[1], col[2]), a = SEEN[Math.max(0, Math.min(255, Math.round(m * v)))] * v, now = [col[0] * a, col[1] * a, col[2] * a], q = g.createRadialGradient(x, y + r * 0.12, r * 0.08, x, y, r);
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x - r * 0.045, 0, r * 0.09, y - r); g.fillStyle = '#0c0c14'; g.fillRect(x - r * 0.24, y - r * 1.34, r * 0.48, r * 0.42);
    q.addColorStop(0, css(E.mix(E.mix([30, 30, 44], now, Math.min(1, m / 50)), [255, 255, 255], 0.62 * m / 255 * v), 1)); q.addColorStop(0.72, css(E.mix([24, 24, 36], now, Math.min(1, m / 50)), 1)); q.addColorStop(1, css(E.mix([30, 30, 44], now, 0.72 * Math.min(1, m / 50)), 1));
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = q; g.fill(); g.lineWidth = Math.max(1, r * 0.03); g.strokeStyle = 'rgba(255,255,255,.24)'; g.stroke();
  }

  // A canvas as sharp as the screen, but never bigger than it's worth.
  function size(c, most, wide, high) { // wide, high: how big it is on the page, when that is known already
    var k = Math.min(window.devicePixelRatio || 1, most), w = Math.max(2, Math.round((wide || c.clientWidth) * k)), h = Math.max(2, Math.round((high || c.clientHeight) * k));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }
  window.HubGlow = { SPOTS: SPOTS, player: player, quick: quick, filmed: filmed, running: running, board: board, wall: wall, hit: hit, strip: strip, lamp: lamp, part: part, size: size };
})();
