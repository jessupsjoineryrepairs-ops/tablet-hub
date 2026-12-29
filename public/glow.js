// How an effect looks on the screen while it moves (public/lights.js, public/maker.js): on the panels of a Nanoleaf as they hang, or as a strip that throws its light on the
// wall behind a TV. player() says which colour everything has at so many seconds; wall(), card(), tv() and strip() paint those colours on a canvas.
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

  // How many times quicker a small picture goes. "Some of them were just static images, they weren't actually animated" (30 December 2026): those were the calm ones, that take
  // half a minute or more to get anywhere, so on a card nothing seemed to happen. Each goes just quick enough to see it move within two seconds, whenever you look, and no
  // quicker: a calm one still looks calm. The big picture, and the lights themselves, keep their own speed.
  var PACES = [1, 1.5, 2, 3, 4, 6, 8, 12], LOOK = 2, SEE = 46, LEAST = 18;
  function pace(p) {
    if (p.still) return 1; if (p.pace) return p.pace;
    var best = 1, most = 0, i, v; for (i = 0; i < PACES.length; i++) { v = moved(p, PACES[i]); if (v > most * 1.2) { best = PACES[i]; most = v; } if (v >= 1) break; } // (one that only flickers a little doesn't show more by going quicker)
    return (p.pace = best);
  }
  // How much there is to see of it at that speed: 1 or more is enough. A dim one changes less and is seen as well.
  function moved(p, k) {
    var got = [], light = 0, many = 0, j, q, m;
    for (j = 0; j < 10; j++) {
      var a = null; m = 0;
      for (q = 0; q < 4; q++) {
        var b = p.at((3 + j * LOOK * 1.3 + q * LOOK / 3) * k), n = 0, z;
        for (z = 0; z < b.length; z++) { light += Math.max(b[z][0], b[z][1], b[z][2]); many++; if (a) n += Math.max(Math.abs(b[z][0] - a[z][0]), Math.abs(b[z][1] - a[z][1]), Math.abs(b[z][2] - a[z][2])); }
        if (!a) a = b.map(function (c) { return [c[0], c[1], c[2]]; }); else m = Math.max(m, n / b.length);
      }
      got.push(m);
    }
    got.sort(function (x, y) { return x - y; }); return Math.min(got[5] / SEE, got[1] / LEAST) / Math.max(0.35, Math.min(1, light / many / 150));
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
  // On a card: a line of light with its glow on the wall above and below.
  var ROWS = 14, LINE = 8.2, FALL = [];
  for (var y = 0; y < ROWS; y++) { var far = Math.abs(y - LINE); FALL.push(0.68 * Math.exp(-far * far / (y < LINE ? 12 : 6)) + 0.06 * Math.max(0, 1 - far / 9)); }
  function strip(c, cols, v) {
    var g = c.getContext('2d'), w = c.width, h = c.height, t = wallOf(c, SPOTS, ROWS), px = t.px, l = t.l, p1, x, y, i; v = v == null ? 1 : v;
    if (!l) { t.line = small(SPOTS, 1); l = t.l = t.line.getContext('2d'); t.p1 = l.createImageData(SPOTS, 1); } p1 = t.p1;
    for (y = 0; y < ROWS; y++) for (x = 0; x < SPOTS; x++) { // each spot is lit by its neighbours too
      var a = cols[x], b = cols[Math.max(0, x - 1)], d = cols[Math.min(SPOTS - 1, x + 1)], k = FALL[y] * v; i = (y * SPOTS + x) * 4;
      px.data[i] = 8 + (a[0] * 0.5 + (b[0] + d[0]) * 0.25) * k; px.data[i + 1] = 8 + (a[1] * 0.5 + (b[1] + d[1]) * 0.25) * k; px.data[i + 2] = 18 + (a[2] * 0.5 + (b[2] + d[2]) * 0.25) * k; px.data[i + 3] = 255;
    }
    for (x = 0; x < SPOTS; x++) { a = cols[x]; var m = Math.max(a[0], a[1], a[2]) / 255 * 0.35 * v; p1.data[x * 4] = a[0] * v + (255 - a[0]) * m; p1.data[x * 4 + 1] = a[1] * v + (255 - a[1]) * m; p1.data[x * 4 + 2] = a[2] * v + (255 - a[2]) * m; p1.data[x * 4 + 3] = Math.min(255, 24 + m * 2100); }
    l.putImageData(p1, 0, 0); glow(g, t, w, h);
    var hi = Math.max(3, h * 0.045), at = h * (LINE + 0.5) / ROWS - hi / 2; g.drawImage(t.line, 0.5, 0, SPOTS - 1, 1, 0, at, w, hi);
  }
  // The big picture: a TV with the strip behind it, up on the left, over the top and down on the right. Its light falls on the wall.
  var TW = 48, TH = 36, FAR = 4, LIT = null;
  // Where the strip and the TV are, in a picture this much higher than wide: always a wide screen, in the middle.
  function set(high) { var half = Math.min(0.33, 0.36 * high / 0.62), tall = half * 0.6; return { l: 0.5 - half, r: 0.5 + half, top: 0.47 * high - tall, bot: 0.47 * high + tall }; }
  function ring(i, n, s) { // where bit i of n sits; both ways counted in widths of the picture
    var side = s.bot - s.top, over = s.r - s.l, d = (i + 0.5) / n * (side * 2 + over);
    return d < side ? [s.l, s.bot - d] : d < side + over ? [s.l + d - side, s.top] : [s.r, s.top + d - side - over];
  }
  // How much each bit of the strip gives to every spot of the wall: every light close by, and the soft light further away from four of them together.
  function light(high) {
    var s = set(high), at = [], i, x, y; for (i = 0; i < SPOTS; i++) at.push(ring(i, SPOTS, s)); LIT = { high: high, at: [], much: [], to: [], far: [] };
    for (y = 0; y < TH; y++) for (x = 0; x < TW; x++) {
      var near = at.map(function (p) { var dx = (x + 0.5) / TW - p[0], dy = (y + 0.5) / TH * high - p[1]; return dx * dx + dy * dy; });
      near.forEach(function (d, k) { var v = 0.2 * Math.exp(-d * 210); if (v > 0.003) { LIT.at.push(k); LIT.much.push(v); } }); LIT.to.push(LIT.at.length);
      for (i = 0; i < SPOTS; i += FAR) LIT.far.push(near.slice(i, i + FAR).reduce(function (a, d) { return a + 0.036 * Math.exp(-d * 28); }, 0));
    }
  }
  function tv(c, cols, o) {
    var high = c.height / c.width, S = set(high); if (!LIT || Math.abs(high - LIT.high) > 0.004) light(high);
    var g = c.getContext('2d'), w = c.width, h = c.height, t = wallOf(c, TW, TH), px = t.px.data, v = o.v == null ? 1 : o.v, n = 0, f = 0, far = [], i, k, l, x;
    for (i = 0; i < SPOTS; i += FAR) { x = [0, 0, 0]; for (k = i; k < i + FAR; k++) { x[0] += cols[k][0] * v / FAR; x[1] += cols[k][1] * v / FAR; x[2] += cols[k][2] * v / FAR; } far.push(x); }
    for (i = 0; i < TW * TH; i++) {
      var r = 9, gr = 9, b = 19; for (; n < LIT.to[i]; n++) { x = cols[LIT.at[n]]; l = LIT.much[n] * v; r += x[0] * l; gr += x[1] * l; b += x[2] * l; }
      for (k = 0; k < far.length; k++) { x = far[k]; l = LIT.far[f++]; r += x[0] * l; gr += x[1] * l; b += x[2] * l; }
      var m = Math.max(r, gr, b), s = m > 255 ? 255 / m : 1; px[i * 4] = r * s; px[i * 4 + 1] = gr * s; px[i * 4 + 2] = b * s; px[i * 4 + 3] = 255;
    }
    glow(g, t, w, h, true);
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
  function size(c, most) {
    var k = Math.min(window.devicePixelRatio || 1, most), w = Math.max(2, Math.round(c.clientWidth * k)), h = Math.max(2, Math.round(c.clientHeight * k));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }
  window.HubGlow = { SPOTS: SPOTS, player: player, pace: pace, filmed: filmed, running: running, board: board, wall: wall, hit: hit, strip: strip, tv: tv, lamp: lamp, part: part, size: size };
})();
