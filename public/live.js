// The lights panel (swipe in from the right): every light's tile plays what that light is playing, over the whole tile. The hub says what that is (core/film.js);
// it's drawn here, about thirty times a second, and only while the panel is open. A Nanoleaf also gets a small picture of its own panels.
(function () {
  'use strict';
  var U = window.HubUI, E = window.HubEffects, G = window.HubGlow, films = {}, rows = [], WIDE = 64, HIGH = 3, LIGHTS = 32, SOFT = 110, menu = null, eye = null, turn = 0, last = 0, each = 16.7, count = 0, calm = 0, base = Date.now() - performance.now(), cost = 0, half = false, odd = false;
  function dice(a, b) { var x = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return x - Math.floor(x); }
  function isOn(d) { return d.online && !!(d.state || {}).on; }

  // What to play for a light: { still } one look that stays, { twinkle } or what the hub said. null: nothing known, the tile stays plain.
  function filmOf(d) {
    var s = d.state || {}, pal = (s.palette || []).map(E.rgb);
    if (!isOn(d)) return null;
    if (d.adapter === 'twinkly' && !s.color && !/^(fx|my):/.test(s.effect || '')) return { twinkle: pal.length ? pal : [[255, 214, 150], [255, 236, 200]] }; // (one of its built-in effects, whose colours it doesn't tell: warm white)
    if (!s.effect) return { still: s.color ? [E.rgb(s.color)] : pal.length ? pal : [E.rgb(s.white || '#ffd2a0')] };
    var src = /^with:/.test(s.effect) && U.state.devices[s.effect.slice(5)], with_ = src && src.state && [src.state.effect, src.state.tempo, src.state.since]; // (it goes along with that one)
    var e = (s.effects || []).filter(function (x) { return x.id === s.effect; })[0] || {}, key = JSON.stringify([s.effect, with_, s.tempo, s.along, s.palette, e.colors, e.move]), f = films[d.id];
    if (!f || f.key !== key || f.old || (!f.film && Date.now() - f.at > 2500)) {
      f = films[d.id] = { key: key, at: Date.now(), film: f ? f.film : null }; // (the one before goes on until the new one is here)
      U.api('GET', '/api/devices/' + encodeURIComponent(d.id) + '/film').then(function (r) { f.film = r.film && ready(r.film); f.at = Date.now(); rows.forEach(function (x) { if (x.id === d.id) x.look = 0; }); }, function () { f.film = null; f.at = Date.now(); });
    }
    return f.film || (pal.length ? { still: pal } : s.color ? { still: [E.rgb(s.color)] } : null);
  }
  // Once for every film: how much each panel counts at every spot of the tile, and the outlines for the small picture.
  function ready(f) {
    if (f.follow) { f.a = f.b = f.c; f.t0 = 0; return f; }
    if (!f.panels) return f;
    var at = f.panels.at, x, y, wide = !f.panels.svg ? 50 : at.length < 16 ? 9 : 14; f.near = []; // (a few panels in a row reach into each other, so light that goes from one to the next slides over the tile)
    for (y = 0; y < HIGH; y++) for (x = 0; x < WIDE; x++) {
      var px = x / (WIDE - 1) * 2 - 1, py = 1 - y / (HIGH - 1) * 2, w = at.map(function (p) { var dx = p[0] - px, dy = (p[1] - py) * 0.6; return Math.exp(-(dx * dx + dy * dy) * wide); }), sum = w.reduce(function (a, b) { return a + b; }, 0) || 1;
      f.near.push(w.map(function (v, i) { return [i, v / sum]; }).filter(function (v) { return v[1] > 0.02; }));
    }
    f.at = G.filmed(f.films); if (!f.panels.svg) return f; // (a strip that goes along with a Nanoleaf: no picture of panels)
    f.box = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(f.panels.svg) || [0, 100, 100]).slice(1).map(Number);
    f.shapes = (f.panels.svg.match(/points="[^"]+"/g) || []).map(function (p) { return p.slice(8, -1).split(' ').map(function (q) { return q.split(',').map(Number); }); });
    var k = Math.min(150 / f.box[0], 116 / f.box[1]), x0 = (150 - f.box[0] * k) / 2, y0 = (116 - f.box[1] * k) / 2;
    f.paths = f.shapes.map(function (s) { var p = new Path2D(); s.forEach(function (q, m) { p[m ? 'lineTo' : 'moveTo'](x0 + q[0] * k, y0 + q[1] * k); }); p.closePath(); return p; });
    return f;
  }
  function oneAt(list, t) { // from one colour into the next all the time, gently at both ends
    var round = list.reduce(function (a, b) { return a + b[1]; }, 0); t = t % round;
    for (var i = 0; i < list.length; i++) { var s = list[i][1], m = t / s; if (t < s) return E.mix(list[i][0], list[(i + 1) % list.length][0], m * m * (3 - 2 * m)); t -= s; }
    return list[0][0];
  }
  // What runs along a strip slides over the tile, wherever it is between two lights. ("The colors don't glide along smoothly", 2 January 2027: it went from light to light, and a narrow
  // colour faded out on one while it came up on the next.) One that is made to hop, and pictures one after the other, go as they do on the strip.
  function slide(run, t, o) {
    var on = t * 1000 / run.step, l = run.list, N = l.length, w = Math.max(1, run.wide), i, k, p, v, n, a, b;
    for (i = 0; i < WIDE; i++) {
      p = (i + 0.5) / WIDE * LIGHTS - 0.5; v = ((on - (run.back ? LIGHTS - 1 - p : p) / w) % N + N) % N; n = Math.floor(v); v -= n; a = l[n % N]; b = l[(n + 1) % N];
      for (k = 0; k < 3; k++) o[i * 3 + k] = a[k] + (b[k] - a[k]) * v;
    }
    o.copyWithin(WIDE * 3, 0, WIDE * 3); o.copyWithin(WIDE * 6, 0, WIDE * 3);
  }
  // The tile, WIDE x HIGH spots of colour that the browser melts together: red, green and blue of each, one after the other, into `o`.
  function spots(f, t, seed, o) {
    var i, j, k, n = WIDE * HIGH, c, m, v, line;
    if (f.films) {
      var cs = f.now = f.at(t);
      for (i = 0; i < n; i++) { var w = f.near[i], r = 0, g = 0, b = 0; for (k = 0; k < w.length; k++) { c = cs[w[k][0]]; m = w[k][1]; r += c[0] * m; g += c[1] * m; b += c[2] * m; } o[i * 3] = r; o[i * 3 + 1] = g; o[i * 3 + 2] = b; }
      return;
    }
    if (f.follow) { v = Math.min(1, (performance.now() - f.t0) / f.ms); c = E.mix(f.a, f.b, v); for (i = 0; i < n; i++) set(o, i, c); return; }
    if (f.twinkle) { for (i = 0; i < n; i++) { var p = t / 2.4 + dice(i, seed), q = Math.floor(p); set(o, i, E.mix([8, 14, 26], f.twinkle[Math.floor(dice(i, q) * f.twinkle.length)], Math.sin(Math.PI * (p - q)))); } return; }
    if (f.run && !f.run.still && !f.run.shots && !f.run.hop) return slide(f.run, t, o);
    if (f.run) line = f.run.still ? f.line || (f.line = E.strand(f.run, WIDE, 0)) : (f.go = f.go || G.running(f.run, LIGHTS))(t); else if (f.one) c = oneAt(f.one, t);
    for (i = 0; i < WIDE; i++) {
      if (line) c = line[Math.floor(i * line.length / WIDE)]; else if (f.still) { v = i / (WIDE - 1) * (f.still.length - 1); j = Math.min(f.still.length - 1, Math.floor(v)); c = E.mix(f.still[j], f.still[Math.min(f.still.length - 1, j + 1)], v - j); }
      for (k = 0; k < HIGH; k++) set(o, i + k * WIDE, c);
    }
  }
  function set(o, i, c) { o[i * 3] = c[0]; o[i * 3 + 1] = c[1]; o[i * 3 + 2] = c[2]; }

  // now: this moment in ms. Something else from here on, or the same one from another point: it melts into that, without a jump.
  function draw(r, now) {
    if (now >= r.look) { r.look = now + 400; r.d = U.state.devices[r.id]; r.f = r.d && filmOf(r.d); }
    var f = r.f, row = r.row, i, n = WIDE * HIGH, px = r.px.data, o = r.o; if (!f) { if (r.was) { row.classList.remove('live', 'shapes'); r.was = null; r.p = null; } return; }
    var since = f.films && (r.d.state || {}).since || f.since || 0, v = 0.4 + 0.6 * (r.dim ? r.dim.value : 100) / 100; // (as the panels are on the wall at this very moment, when the hub knows)
    if (r.was && (r.was !== f || r.since !== since)) { r.from.set(r.s); r.melt = now; r.pics = f.shapes && r.cols && r.cols.length === f.shapes.length ? r.cols.map(function (c) { return c.slice(); }) : null; }
    var soft = r.was && now > r.at ? 1 - Math.exp((r.at - now) / SOFT) : 1, s = r.s; r.at = now; r.v = r.was ? r.v + (v - r.v) * soft : v;
    spots(f, since ? Math.max(0, (now + (U.state.skew || 0) - since) / 1000) : now / 1000 % 86400, r.i, o);
    var k = Math.min(1, (now - r.melt) / 450), a = k < 1 ? r.from : null; if (a) for (i = 0; i < n * 3; i++) o[i] = a[i] + (o[i] - a[i]) * k;
    for (i = 0; i < n * 3; i++) s[i] += (o[i] - s[i]) * soft; // nothing changes from one picture to the next in one go
    for (i = 0; i < n; i++) { px[i * 4] = s[i * 3] * r.v; px[i * 4 + 1] = s[i * 3 + 1] * r.v; px[i * 4 + 2] = s[i * 3 + 2] * r.v; }
    r.g.putImageData(r.px, 0, 0); if (!r.was) row.classList.add('live'); r.was = f; r.since = since;
    if (!f.shapes || !r.pic) { if (r.p) { row.classList.remove('shapes'); r.p = null; } return; }
    if (!r.p) { r.pic.width = 150; r.pic.height = 116; r.p = r.pic.getContext('2d'); row.classList.add('shapes'); }
    var g = r.p, now1 = r.cols = f.now; g.clearRect(0, 0, 150, 116);
    f.paths.forEach(function (p, m) { var c = now1[m]; if (a && r.pics) c = E.mix(r.pics[m], c, k); g.fillStyle = 'rgb(' + Math.round(14 + (c[0] - 14) * r.v) + ',' + Math.round(14 + (c[1] - 14) * r.v) + ',' + Math.round(24 + (c[2] - 24) * r.v) + ')'; g.fill(p); });
  }
  // All in step with the screen, about thirty times a second and every time after as many of its pictures: with a timer one came after two of them and the next after
  // three, and that looked jerky ("the effects are a little bit glitchy, can you make that smooth?", 2 January 2027). When drawing takes a tablet too long, half of them at a time.
  function beat(at) {
    if (!rows.length || !menu || menu.classList.contains('hidden') || !rows[0].row.isConnected) { turn = 0; return; } // closed
    turn = requestAnimationFrame(beat);
    var dt = at - last, i, t0, now; last = at; if (dt > 2 && dt < 50) each += (dt - each) * 0.05;
    if (at < calm || document.body.classList.contains('fx-open') || ++count % Math.max(1, Math.round(31 / each))) return; // calm: it is still sliding in; fx-open: the effects cover it all
    now = at + base; if (Math.abs(now - Date.now()) > 400) { base = Date.now() - at; now = at + base; }
    half = half ? cost > 2.5 : cost > 7; odd = !odd; t0 = performance.now();
    for (i = 0; i < rows.length; i++) if (rows[i].see && !(half && i % 2 === +odd)) draw(rows[i], now);
    cost += (performance.now() - t0 - cost) * 0.1;
  }
  // The tiles are there, or something about them changed (public/app.js): those that were there already carry on where they were.
  function mount(root) {
    var els = [].slice.call(root.querySelectorAll('[data-live]')), same = els.length === rows.length && els.every(function (e, i) { return rows[i].row === e; }), now = Date.now();
    menu = root.closest('.menu');
    if (!same) {
      if (eye) eye.disconnect(); eye = window.IntersectionObserver ? new IntersectionObserver(function (l) { l.forEach(function (x) { rows.forEach(function (r) { if (r.row === x.target) r.see = x.isIntersecting; }); }); }) : null;
      rows = els.map(function (row, i) {
        var c = row.querySelector('.lq-play'), g, px; c.width = WIDE; c.height = HIGH; g = c.getContext('2d'); px = g.createImageData(WIDE, HIGH); for (var k = 3; k < px.data.length; k += 4) px.data[k] = 255; if (eye) eye.observe(row);
        return { id: row.getAttribute('data-live'), i: i, row: row, g: g, px: px, o: new Float32Array(WIDE * HIGH * 3), s: new Float32Array(WIDE * HIGH * 3), at: 0, from: new Float32Array(WIDE * HIGH * 3), melt: 0, look: 0, see: true, dim: row.querySelector('input[type=range]'), pic: row.querySelector('.lq-pic') };
      });
    }
    rows.forEach(function (r) { r.look = 0; }); // (looked at anew with the next picture)
    if (!same || !turn) rows.forEach(function (r) { draw(r, now); });
    if (rows.length && !turn) { last = performance.now(); calm = last + 260; turn = requestAnimationFrame(beat); }
  }
  // The next colour of a light that the hub gives them one at a time: glide there.
  function tint(t) { var f = (films[t.id] || {}).film, at = performance.now(); if (!f || !f.follow) return; f.a = E.mix(f.a, f.b, Math.min(1, (at - f.t0) / f.ms)); f.b = t.c; f.t0 = at; f.ms = t.ms; }
  window.HubLive = { mount: mount, tint: tint, fresh: function () { Object.keys(films).forEach(function (k) { films[k].old = true; }); } };
})();
