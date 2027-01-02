// The lights panel (swipe in from the right): every light's tile plays what that light is playing, over the whole tile. The hub says what that is (core/film.js);
// A Nanoleaf also gets a small picture of its own panels.
// "Still stuttering" (2 January 2027, on the wall tablet): every tile was drawn again thirty times a second, and stood still whenever the page had anything else to do. Now each is drawn once,
// as a long picture that holds its whole round, and the graphics chip moves that past the tile by itself, at the full speed of the screen, also while the page is busy.
(function () {
  'use strict';
  var U = window.HubUI, E = window.HubEffects, G = window.HubGlow, films = {}, rows = [], WIDE = 64, LIGHTS = 32, ROWS = 400, TALL = 1.5, MELT = 450, menu = null, slow = 0, pics = 0, queue = 0, held = [];
  function dice(a, b) { var x = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return x - Math.floor(x); }
  function isOn(d) { return d.online && !!(d.state || {}).on; }

  // What to play for a light: { still } one look that stays, { twinkle } or what the hub said. null: nothing known, the tile stays plain.
  // The same as at the last look: the very same one, or the tile would be drawn and faded in anew two or three times a second (2 January 2027: it was, for every light on a plain colour and for the tree).
  var kept = {};
  function keep(d, x) { var k = JSON.stringify(x), o = kept[d.id]; return o && o.k === k ? o.x : (kept[d.id] = { k: k, x: x }).x; }
  function filmOf(d) {
    var s = d.state || {}, pal = (s.palette || []).map(E.rgb);
    if (!isOn(d)) return null;
    if (d.adapter === 'twinkly' && !s.color && !/^(fx|my):/.test(s.effect || '')) return keep(d, { twinkle: pal.length ? pal : [[255, 214, 150], [255, 236, 200]] }); // (one of its built-in effects, whose colours it doesn't tell: warm white)
    if (!s.effect) return keep(d, { still: s.color ? [E.rgb(s.color)] : pal.length ? pal : [E.rgb(s.white || '#ffd2a0')] });
    var src = /^with:/.test(s.effect) && U.state.devices[s.effect.slice(5)], with_ = src && src.state && [src.state.effect, src.state.tempo, src.state.since]; // (it goes along with that one)
    var e = (s.effects || []).filter(function (x) { return x.id === s.effect; })[0] || {}, key = JSON.stringify([s.effect, with_, s.tempo, s.along, s.palette, e.colors, e.move]), f = films[d.id];
    if (!f || f.key !== key || f.old || (!f.film && Date.now() - f.at > 2500)) {
      f = films[d.id] = { key: key, at: Date.now(), film: f ? f.film : null }; // (the one before goes on until the new one is here)
      U.api('GET', '/api/devices/' + encodeURIComponent(d.id) + '/film').then(function (r) { f.film = r.film && ready(r.film); f.at = Date.now(); soon(); }, function () { f.film = null; f.at = Date.now(); });
    }
    return f.film || (pal.length || s.color ? keep(d, { still: pal.length ? pal : [E.rgb(s.color)] }) : null);
  }
  // Once for every film: how much each panel counts at every spot across the tile, and the outlines for the small picture.
  function ready(f) {
    if (f.follow) { f.a = f.b = f.c; f.t0 = 0; return f; }
    if (!f.panels) return f;
    var at = f.panels.at, x, wide = !f.panels.svg ? 50 : at.length < 16 ? 9 : 14; f.near = []; // (a few panels in a row reach into each other, so light that goes from one to the next slides over the tile)
    for (x = 0; x < WIDE; x++) {
      var px = x / (WIDE - 1) * 2 - 1, w = at.map(function (p) { var dx = p[0] - px, dy = p[1] * 0.35; return Math.exp(-(dx * dx + dy * dy) * wide); }), sum = w.reduce(function (a, b) { return a + b; }, 0) || 1;
      f.near.push(w.map(function (v, i) { return [i, v / sum]; }).filter(function (v) { return v[1] > 0.02; }));
    }
    f.at = G.filmed(f.films); if (!f.panels.svg) return f; // (a strip that goes along with a Nanoleaf: no picture of panels)
    f.box = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(f.panels.svg) || [0, 100, 100]).slice(1).map(Number);
    f.shapes = (f.panels.svg.match(/points="[^"]+"/g) || []).map(function (p) { return p.slice(8, -1).split(' ').map(function (q) { return q.split(',').map(Number); }); });
    var k = Math.min(150 / f.box[0], 116 / f.box[1]), x0 = (150 - f.box[0] * k) / 2, y0 = (116 - f.box[1] * k) / 2;
    f.paths = f.shapes.map(function (s) { var p = new Path2D(); s.forEach(function (q, m) { p[m ? 'lineTo' : 'moveTo'](x0 + q[0] * k, y0 + q[1] * k); }); p.closePath(); return p; });
    return f;
  }
  function long(l) { return l.reduce(function (a, b) { return a + b[1]; }, 0); }
  function oneAt(list, t) { // from one colour into the next all the time, gently at both ends
    t = t % long(list);
    for (var i = 0; i < list.length; i++) { var s = list[i][1], m = t / s; if (t < s) return E.mix(list[i][0], list[(i + 1) % list.length][0], m * m * (3 - 2 * m)); t -= s; }
    return list[0][0];
  }
  function picture(w, h) { var c = document.createElement('canvas'), g; c.width = w; c.height = h; g = c.getContext('2d'); return { c: c, g: g, px: g.createImageData(w, h) }; }
  function dot(p, i, c) { var o = p.px.data; i *= 4; o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = 255; }

  // The whole round of a film in one picture, and how it has to move: { c: the canvas, css, from, to: where it is at the start and the end of a round, ms: how long that takes }
  // What runs along a strip lies there from left to right and slides by.
  function sliding(run) {
    var N = run.list.length, w = Math.max(1, run.wide), round = N * w, all = round + LIGHTS, wide = Math.max(all, Math.min(2048, Math.round(all * 2))), p = picture(wide, 1), i, v, n, q = all / wide;
    for (i = 0; i < wide; i++) { v = (i + 0.5) * q - 0.5; v = ((run.back ? v - LIGHTS + 1 : -v) / w % N + N) % N; n = Math.floor(v); dot(p, i, E.mix(run.list[n % N], run.list[(n + 1) % N], v - n)); }
    p.g.putImageData(p.px, 0, 0); var far = 'translate3d(' + (-round / all * 100) + '%,0,0)', here = 'translate3d(0,0,0)';
    return { c: p.c, css: 'width:' + all / LIGHTS * 100 + '%;height:100%', from: run.back ? here : far, to: run.back ? far : here, ms: N * run.step, lag: 0 };
  }
  // Anything else lies there from top to bottom, a line for every moment, and goes by so stretched that the tile never shows more than one moment and a bit. at(t) -> the colours from left to right
  function passing(at, wide, secs, melt) {
    var n = Math.max(2, Math.min(ROWS, Math.ceil(secs / 0.1))), dt = secs / n, p = picture(wide, n + 3), y, x, l, m, k, tail = melt ? Math.min(3, secs / 4) : 0; // melt: one that doesn't come round by itself: its end melts into its beginning
    for (y = -1; y < n + 2; y++) {
      var t = ((y + n) % n) * dt, k = tail ? Math.max(0, (t - secs + tail) / tail) : 0; l = at(t).map(function (c) { return c.slice ? c.slice() : c; }); m = k ? at(0) : null;
      for (x = 0; x < wide; x++) dot(p, (y + 1) * wide + x, m ? E.mix(l[x], m[x], k) : l[x]);
    }
    p.g.putImageData(p.px, 0, 0); var all = n + 3;
    return { c: p.c, css: 'width:100%;height:' + all * TALL * 100 + '%', from: 'translate3d(0,' + -100 / all + '%,0)', to: 'translate3d(0,' + -100 * (n + 1) / all + '%,0)', ms: secs * 1000, lag: (0.5 - 0.5 / TALL) * dt * 1000 };
  }
  function across(cs) { return function (near) { var r = 0, g = 0, b = 0, k, c, m; for (k = 0; k < near.length; k++) { c = cs[near[k][0]]; m = near[k][1]; r += c[0] * m; g += c[1] * m; b += c[2] * m; } return [r, g, b]; }; }
  function reel(f) {
    var i, p, round;
    if (f.films) { round = long(f.films[0]); var even = f.films.every(function (l) { return Math.abs(long(l) - round) < 0.05; }); return passing(function (t) { return f.near.map(across(f.at(t))); }, WIDE, even ? round : Math.min(60, Math.max.apply(null, f.films.map(long)) * 6), !even); }
    if (f.twinkle) return passing(function (t) { var l = []; for (i = 0; i < WIDE; i++) { var q = t / 2.4 + dice(i, 3), n = Math.floor(q); l.push(E.mix([8, 14, 26], f.twinkle[Math.floor(dice(i, n) * f.twinkle.length)], Math.sin(Math.PI * (q - n)))); } return l; }, WIDE, 24, true);
    if (f.run && !f.run.still && !f.run.shots && !f.run.hop) return sliding(f.run);
    if (f.run && !f.run.still) { var go = G.running(f.run, LIGHTS); return passing(function (t) { return go(t); }, LIGHTS, (f.run.shots || f.run.list).length * f.run.step / 1000 * (f.run.shots ? 1 : Math.max(1, f.run.wide))); }
    if (f.one && f.one.length > 1) return passing(function (t) { var c = oneAt(f.one, t); return [c, c]; }, 2, long(f.one));
    var l = f.run ? E.strand(f.run, LIGHTS, 0) : f.one ? [f.one[0][0]] : f.still; p = picture(Math.max(2, l.length), 1); for (i = 0; i < p.c.width; i++) dot(p, i, l[Math.min(i, l.length - 1)]); p.g.putImageData(p.px, 0, 0);
    return { c: p.c, css: 'width:100%;height:100%' };
  }

  function bright(r) { return 0.4 + 0.6 * (r.dim ? r.dim.value : 100) / 100; }
  // On top of what was there: it comes up over that, and then that goes.
  function over(r, el, ms) {
    var was = r.top; el.style.opacity = r.v; r.box.appendChild(el); r.top = el; if (!was) return;
    el.animate([{ opacity: 0 }, { opacity: r.v }], { duration: ms, easing: 'linear' }); setTimeout(function () { [].slice.call(r.box.childNodes).forEach(function (x) { if (x !== r.top && x.hubAt < el.hubAt) x.remove(); }); }, ms + 60);
  }
  var born = 0;
  function show(r, f, since) {
    var el, now = Date.now(), c;
    if (f.follow) { el = document.createElement('i'); c = f.b; el.style.cssText = 'width:100%;height:100%;background:rgb(' + c.map(Math.round).join() + ')'; } else {
      var x = reel(f); el = x.c; el.style.cssText = x.css;
      if (x.ms) { var run = el.animate([{ transform: x.from }, { transform: x.to }], { duration: x.ms, iterations: Infinity, easing: 'linear' }); run.currentTime = ((now + (U.state.skew || 0) - (since || 0) + x.lag) % x.ms + x.ms) % x.ms; }
    }
    el.hubAt = ++born; over(r, el, f.follow ? Math.max(120, f.ms) : MELT); r.f = f; r.since = since; r.row.classList.add('live');
  }
  function look(r) {
    var d = r.d = U.state.devices[r.id], f = d && filmOf(d), since, v = bright(r);
    if (!f) { if (r.f) { r.row.classList.remove('live', 'shapes'); r.box.textContent = ''; r.top = r.f = null; } return; }
    if (Math.abs(v - (r.v || 0)) > 0.004) { r.v = v; if (r.top) r.top.style.opacity = v; }
    since = f.films && (d.state || {}).since || f.since || 0; if (r.f !== f || Math.abs((r.since || 0) - since) > 120) show(r, f, since); // (something else from here on, or the same one from another point)
    r.row.classList.toggle('shapes', !!(f.shapes && r.pic));
  }
  // One tile after the other, each with a picture of the screen of its own, so the panel slides in without a hitch.
  function soon() { if (queue) { queue = 2; return; } if (!open()) return; var i = 0; queue = 1; (function next() { if (!open()) { queue = 0; return; } if (i < rows.length) { look(rows[i++]); return requestAnimationFrame(next); } if (queue === 2) { queue = 1; i = 0; return requestAnimationFrame(next); } queue = 0; })(); }
  function open() { return rows.length && menu && !menu.classList.contains('hidden') && rows[0].row.isConnected; }
  // The small picture of the panels: a dozen times a second is enough for that, and it's all the page itself still draws.
  function small() {
    if (!open()) return stop();
    if (document.body.classList.contains('fx-open')) return;
    rows.forEach(function (r) {
      var f = r.f; if (!f || !f.shapes || !r.pic || (r.seen !== undefined && !r.seen)) return; if (!r.p) { r.pic.width = 150; r.pic.height = 116; r.p = r.pic.getContext('2d'); }
      var cs = f.at(Math.max(0, r.since ? (Date.now() + (U.state.skew || 0) - r.since) / 1000 : Date.now() / 1000 % 86400)), key = cs.map(function (c) { return (c[0] >> 2) + ',' + (c[1] >> 2) + ',' + (c[2] >> 2); }).join() + r.v; if (r.key === key) return; r.key = key;
      r.p.clearRect(0, 0, 150, 116); f.paths.forEach(function (p, m) { var c = cs[m]; r.p.fillStyle = 'rgb(' + Math.round(14 + (c[0] - 14) * r.v) + ',' + Math.round(14 + (c[1] - 14) * r.v) + ',' + Math.round(24 + (c[2] - 24) * r.v) + ')'; r.p.fill(p); });
    });
  }
  // What moves for ever behind the open panel stands still meanwhile: nobody looks at it, and it takes as much of a tablet as all of this.
  function hush() { if (!document.getAnimations) return; document.getAnimations().forEach(function (a) { var t = a.effect && a.effect.target; if (a.playState === 'running' && a.effect.getTiming().iterations === Infinity && t && !menu.contains(t) && !t.closest('#cPop, .pop, .sheet')) { a.pause(); held.push(a); } }); }
  function stop() { clearInterval(slow); clearInterval(pics); slow = pics = 0; held.forEach(function (a) { try { if (a.playState === 'paused') a.play(); } catch (e) { /* its element is gone */ } }); held = []; }
  // The tiles are there, or something about them changed (public/app.js): those that were there already carry on where they were.
  function mount(root) {
    var els = [].slice.call(root.querySelectorAll('[data-live]')), same = els.length === rows.length && els.every(function (e, i) { return rows[i].row === e; });
    menu = root.closest('.menu');
    if (!same) rows = els.map(function (row) { return { id: row.getAttribute('data-live'), row: row, box: row.querySelector('.lq-play'), dim: row.querySelector('input[type=range]'), pic: row.querySelector('.lq-pic') }; });
    soon(); if (!open() || slow) return;
    slow = setInterval(function () { if (!open()) return stop(); rows.forEach(look); }, 400); pics = setInterval(small, 83); setTimeout(hush, 300);
  }
  // The next colour of a light that the hub gives them one at a time: glide there.
  function tint(t) {
    var f = (films[t.id] || {}).film, at = performance.now(); if (!f || !f.follow) return; f.a = E.mix(f.a, f.b, Math.min(1, (at - f.t0) / f.ms)); f.b = t.c; f.t0 = at; f.ms = t.ms;
    if (open()) rows.forEach(function (r) { if (r.id === t.id && r.f === f) { if (r.top) { r.top.style.background = 'rgb(' + f.a.map(Math.round).join() + ')'; if (r.top.getAnimations) r.top.getAnimations().forEach(function (a) { a.cancel(); }); } show(r, f, r.since); } });
  }
  window.HubLive = { mount: mount, tint: tint, closed: stop, _reel: reel, _ready: ready, fresh: function () { Object.keys(films).forEach(function (k) { films[k].old = true; }); } };
})();
