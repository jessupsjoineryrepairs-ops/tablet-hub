// The lights panel (swipe in from the right): every light's tile plays what that light is playing, over the whole tile. The hub says what that is (core/film.js);
// it's drawn here, about twelve times a second, and only while the panel is open. A Nanoleaf also gets a small picture of its own panels.
(function () {
  'use strict';
  var U = window.HubUI, E = window.HubEffects, films = {}, rows = [], timer = 0, WIDE = 32, HIGH = 3;
  function dice(a, b) { var x = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return x - Math.floor(x); }
  function isOn(d) { return d.online && !!(d.state || {}).on; }

  // What to play for a light: { still } one look that stays, { twinkle } or what the hub said. null: nothing known, the tile stays plain.
  function filmOf(d) {
    var s = d.state || {}, pal = (s.palette || []).map(E.rgb);
    if (!isOn(d)) return null;
    if (d.adapter === 'twinkly' && !s.color && !/^(fx|my):/.test(s.effect || '')) return { twinkle: pal.length ? pal : [[255, 214, 150], [255, 236, 200]] }; // (one of its built-in effects, whose colours it doesn't tell: warm white)
    if (!s.effect) return { still: s.color ? [E.rgb(s.color)] : pal.length ? pal : [E.rgb(s.white || '#ffd2a0')] };
    var e = (s.effects || []).filter(function (x) { return x.id === s.effect; })[0] || {}, key = JSON.stringify([s.effect, s.along, s.palette, e.colors, e.move]), f = films[d.id];
    if (!f || f.key !== key || f.old || (!f.film && Date.now() - f.at > 10000)) {
      f = films[d.id] = { key: key, at: Date.now(), film: f && f.key === key ? f.film : null };
      U.api('GET', '/api/devices/' + encodeURIComponent(d.id) + '/film').then(function (r) { f.film = r.film && ready(r.film); f.at = Date.now(); if (r.film && films[d.id] === f) tick(); }, function () { f.at = Date.now(); });
    }
    return f.film || (pal.length ? { still: pal } : s.color ? { still: [E.rgb(s.color)] } : null);
  }
  // Once for every film: how much each panel counts at every spot of the tile, and the outlines for the small picture.
  function ready(f) {
    if (!f.panels) return f;
    var at = f.panels.at, x, y; f.near = [];
    for (y = 0; y < HIGH; y++) for (x = 0; x < WIDE; x++) {
      var px = x / (WIDE - 1) * 2 - 1, py = 1 - y / (HIGH - 1) * 2, w = at.map(function (p) { var dx = p[0] - px, dy = (p[1] - py) * 0.6; return Math.exp(-(dx * dx + dy * dy) * 14); }), sum = w.reduce(function (a, b) { return a + b; }, 0) || 1;
      f.near.push(w.map(function (v, i) { return [i, v / sum]; }).filter(function (v) { return v[1] > 0.02; }));
    }
    f.box = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(f.panels.svg) || [0, 100, 100]).slice(1).map(Number);
    f.shapes = (f.panels.svg.match(/points="[^"]+"/g) || []).map(function (p) { return p.slice(8, -1).split(' ').map(function (q) { return q.split(',').map(Number); }); });
    f.rounds = f.films.map(function (l) { return l.reduce(function (a, b) { return a + b[1]; }, 0); });
    return f;
  }
  // A panel's colour at so many seconds: always on its way to the next frame.
  function frameAt(list, round, t) {
    var was = list[list.length - 1][0]; t = t % round;
    for (var i = 0; i < list.length; i++) { if (t < list[i][1]) return E.mix(was, list[i][0], t / list[i][1]); t -= list[i][1]; was = list[i][0]; }
    return was;
  }
  function oneAt(list, t) { // stays on a colour, and melts into the next in the last bit
    var round = list.reduce(function (a, b) { return a + b[1]; }, 0); t = t % round;
    for (var i = 0; i < list.length; i++) { var s = list[i][1], m = Math.min(0.6, s); if (t < s) return E.mix(list[i][0], list[(i + 1) % list.length][0], (t - s + m) / m); t -= s; }
    return list[0][0];
  }
  // The tile, WIDE x HIGH spots of colour that the browser melts together.
  function spots(f, t, seed) {
    var out = [], i;
    if (f.films) { var cs = f.films.map(function (l, k) { return frameAt(l, f.rounds[k], t); }); f.now = cs; return f.near.map(function (w) { return w.reduce(function (a, b) { var c = cs[b[0]]; return [a[0] + c[0] * b[1], a[1] + c[1] * b[1], a[2] + c[2] * b[1]]; }, [0, 0, 0]); }); }
    if (f.twinkle) { for (i = 0; i < WIDE * HIGH; i++) { var p = t / 2.4 + dice(i, seed), n = Math.floor(p), up = Math.sin(Math.PI * (p - n)); out.push(E.mix([8, 14, 26], f.twinkle[Math.floor(dice(i, n) * f.twinkle.length)], up)); } return out; }
    if (f.run && f.run.still) out = E.strand(f.run, WIDE, 0);
    else if (f.run) { var at = t * 1000 / f.run.step, a = E.strand(f.run, WIDE, (Math.floor(at) + 0.001) * f.run.step / 1000), b = E.strand(f.run, WIDE, (Math.floor(at) + 1.001) * f.run.step / 1000); out = a.map(function (c, k) { return E.mix(c, b[k], at - Math.floor(at)); }); }
    else if (f.one) { var c = oneAt(f.one, t); for (i = 0; i < WIDE; i++) out.push(c); }
    else for (i = 0; i < WIDE; i++) { var v = i / (WIDE - 1) * (f.still.length - 1), j = Math.min(f.still.length - 1, Math.floor(v)); out.push(E.mix(f.still[j], f.still[Math.min(f.still.length - 1, j + 1)], v - j)); }
    return out.concat(out, out);
  }

  function draw(r, t) {
    var d = U.state.devices[r.id], f = d && filmOf(d), row = r.row; if (!f) { row.classList.remove('live', 'shapes'); return; }
    var dim = row.querySelector('input[type=range]'), v = 0.4 + 0.6 * (dim ? dim.value : 100) / 100, px = r.g.createImageData(WIDE, HIGH), list;
    list = spots(f, t, r.i);
    for (var i = 0; i < list.length; i++) { px.data[i * 4] = list[i][0] * v; px.data[i * 4 + 1] = list[i][1] * v; px.data[i * 4 + 2] = list[i][2] * v; px.data[i * 4 + 3] = 255; }
    r.g.putImageData(px, 0, 0); row.classList.add('live');
    if (!f.shapes || !r.pic) return;
    if (!r.p) { r.pic.width = 150; r.pic.height = 116; r.p = r.pic.getContext('2d'); row.classList.add('shapes'); }
    var k = Math.min(150 / f.box[0], 116 / f.box[1]), x0 = (150 - f.box[0] * k) / 2, y0 = (116 - f.box[1] * k) / 2, g = r.p; g.clearRect(0, 0, 150, 116);
    f.shapes.forEach(function (s, n) { var c = f.now[n]; g.fillStyle = E.hex(E.mix([14, 14, 24], c, v)); g.beginPath(); s.forEach(function (q, m) { g[m ? 'lineTo' : 'moveTo'](x0 + q[0] * k, y0 + q[1] * k); }); g.closePath(); g.fill(); });
  }
  function tick() {
    if (document.hidden) return;
    if (!rows.length || !document.body.contains(rows[0].row) || !rows[0].row.offsetParent) { clearInterval(timer); timer = 0; rows = []; return; } // closed
    var t = Date.now() / 1000 % 86400; rows.forEach(function (r) { draw(r, t); });
  }
  // The tiles were just drawn anew (public/app.js): they carry on where they were.
  function mount(root) {
    rows = [].map.call(root.querySelectorAll('[data-live]'), function (row, i) { var c = row.querySelector('.lq-play'); c.width = WIDE; c.height = HIGH; return { id: row.getAttribute('data-live'), i: i, row: row, g: c.getContext('2d'), pic: row.querySelector('.lq-pic') }; });
    tick(); if (rows.length && !timer) timer = setInterval(tick, 80);
  }
  window.HubLive = { mount: mount, fresh: function () { Object.keys(films).forEach(function (k) { films[k].old = true; }); } };
})();
