// The live rain map: the last two hours of the rain radar moving over the North Island, with a play button. Weather → Live maps → Rain.
// The radar pictures are RainViewer's (a new one every ten minutes, see core/radar.js); the land is the hub's own picture (public/globe), so only the rain has to be fetched.
(function () {
  'use strict';
  var RAD = Math.PI / 180, W0 = 172.3, E0 = 178.9, merc = function (lat) { return Math.log(Math.tan((45 + lat / 2) * RAD)) / RAD; }, MN = merc(-34.2), MS = merc(-41.9); // what that picture of the land shows
  var ZOOM = 6, SIDE = 512, N = Math.pow(2, ZOOM), LOOP = 7000, REST = 1500, land = null, made = {}, now = null; // LOOP: how long the two hours take; made: the pictures of the rain that are here already
  // The whole map is 1 wide and TALL high; in this every place is a number.
  var TALL = (MN - MS) / (E0 - W0);
  function spot(lat, lon) { return [(lon - W0) / (E0 - W0), (MN - merc(lat)) / (E0 - W0)]; }
  function tileAt(x, y) { return [(x / N * 360 - 180 - W0) / (E0 - W0), (MN - (180 - y / N * 360)) / (E0 - W0), 360 / N / (E0 - W0)]; } // a square of the radar: left, top, how wide
  var TILES = (function () { var l = []; for (var x = Math.floor((W0 + 180) / 360 * N); x <= Math.floor((E0 + 180) / 360 * N); x++) for (var y = Math.floor((180 - MN) / 360 * N); y <= Math.floor((180 - MS) / 360 * N); y++) l.push([x, y]); return l; })();
  var TOWNS = [['Auckland', -36.86, 174.76, 1], ['Wellington', -41.29, 174.78, 1], ['Hamilton', -37.79, 175.28, 1], ['Tauranga', -37.69, 176.17, 1], ['Napier', -39.49, 176.9, 1], ['New Plymouth', -39.06, 174.08, 1], ['Rotorua', -38.14, 176.25, 1.6], ['Gisborne', -38.66, 178.02, 1], ['Whangārei', -35.73, 174.32, 1],
    ['Taupō', -38.69, 176.07, 1.3], ['Whakatāne', -37.95, 176.99, 1.8], ['Matamata', -37.81, 175.77, 2.2], ['Thames', -37.14, 175.54, 1.8], ['Whitianga', -36.83, 175.7, 2], ['Whangamatā', -37.21, 175.87, 2.4], ['Katikati', -37.55, 175.92, 3], ['Te Puke', -37.785, 176.325, 3.6], ['Tokoroa', -38.22, 175.87, 2.4], ['Ōpōtiki', -38.0, 177.29, 2], ['Palmerston North', -40.36, 175.61, 1]];
  function hm(t) { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([ap])\.?m\.?/i, function (x, y) { return ' ' + y.toLowerCase() + 'm'; }); }

  // The land, darker and greyer, so that the blue of the rain stands out on it.
  function getLand(done) {
    if (land) return done(); var img = new Image();
    img.onload = function () {
      var c = document.createElement('canvas'), g; c.width = c.height = 1600; g = c.getContext('2d'); g.drawImage(img, 0, 0, 1600, 1600);
      g.globalCompositeOperation = 'saturation'; g.fillStyle = 'rgba(128,128,128,.62)'; g.fillRect(0, 0, 1600, 1600);
      g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(8,11,28,.38)'; g.fillRect(0, 0, 1600, 1600); land = c; done();
    };
    img.src = '/globe/ni-land.jpg';
  }
  // One picture of the rain, put together from its squares. done(true) when they are all there.
  function getRain(host, f, done) {
    if (made[f.path]) return done(true);
    var c = document.createElement('canvas'), k = N / 360 * (E0 - W0) * SIDE, left = TILES.length, ok = true; c.width = Math.round(k); c.height = Math.round(k * TALL); var g = c.getContext('2d');
    TILES.forEach(function (t) {
      var img = new Image(), at = tileAt(t[0], t[1]), over = false, end = function (good) { if (over) return; over = true; clearTimeout(late); if (good) g.drawImage(img, at[0] * c.width, at[1] * c.width, at[2] * c.width, at[2] * c.width); else ok = false; if (!--left) { if (ok) made[f.path] = c; done(ok); } };
      var late = setTimeout(function () { end(false); img.src = ''; }, 20000); img.onload = function () { end(true); }; img.onerror = function () { end(false); };
      img.src = host + f.path + '/' + SIDE + '/' + ZOOM + '/' + t[0] + '/' + t[1] + '/2/1_0.png';
    });
  }

  function mount(box, home) {
    if (now) now.end();
    home = home && home.lat != null && home.lat < -34.2 && home.lat > -41.9 && home.lon > W0 && home.lon < E0 ? home : { lat: -37.69, lon: 176.17 };
    box.innerHTML = '<canvas></canvas><div class="rm-say">Getting the rain…</div><div class="rm-z"><button data-z="1" aria-label="Closer">+</button><button data-z="-1" aria-label="Further off">−</button></div>' +
      '<div class="rm-bar"><button class="rm-play" aria-label="Play or pause"></button><input type="range" min="0" max="1000" value="1000" aria-label="Time"><b></b></div>';
    var cv = box.querySelector('canvas'), g = cv.getContext('2d'), mix = document.createElement('canvas'), mg = mix.getContext('2d'), say = box.querySelector('.rm-say'), play = box.querySelector('.rm-play'), bar = box.querySelector('input'), time = box.querySelector('.rm-bar b');
    var on = true, going = true, held = false, pos = 0, rest = 0, was = 0, frames = [], info = null, k = 0, mid = spot(home.lat, home.lon), at = mid.slice(), raf = 0, soon = 0, W = 0, H = 0, D = 1, dirty = true, label = '';
    function icon() { play.innerHTML = going ? '<svg viewBox="0 0 24 24"><path d="M7 5h3.600v14H7zM13.400 5H17v14h-3.600z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'; }
    function least() { return Math.min(W, H / TALL); }
    function keep() { k = Math.max(least(), Math.min(Math.max(W, H) * 7, k)); [[W, 1], [H, TALL]].forEach(function (x, i) { var half = x[0] / 2 / k; at[i] = half * 2 >= x[1] ? x[1] / 2 : Math.max(half, Math.min(x[1] - half, at[i])); }); dirty = true; }
    function size() { var w = box.clientWidth, h = box.clientHeight; if (!w || !h || (w === W && h === H)) return; W = w; H = h; D = Math.min(1.5, window.devicePixelRatio || 1); cv.width = mix.width = Math.round(W * D); cv.height = mix.height = Math.round(H * D); if (!k) k = Math.min(W, H) * 2.7; keep(); }
    function zoom(by, x, y) { var o = k, dx = (x == null ? 0 : x - W / 2), dy = (y == null ? 0 : y - H / 2); k *= by; k = Math.max(least(), Math.min(Math.max(W, H) * 7, k)); at[0] += dx / o - dx / k; at[1] += dy / o - dy / k; keep(); }
    // From one radar picture to the next: both move along with the wind the hub worked out, while the one melts into the other. So the rain glides instead of hopping.
    function draw() {
      var ready = frames.filter(function (f) { return made[f.path]; }), l = (0.5 * W - at[0] * k) * D, t = (0.5 * H - at[1] * k) * D, s = k * D;
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#070b1c'; g.fillRect(0, 0, cv.width, cv.height); if (land) g.drawImage(land, l, t, s, s * TALL);
      if (ready.length) {
        var a = ready[0].t, z = ready[ready.length - 1].t, when = a + (z - a) * pos, i = 0; while (i < ready.length - 2 && ready[i + 1].t <= when) i++;
        var A = ready[i], B = ready[Math.min(ready.length - 1, i + 1)], gap = B.t - A.t, f = gap ? Math.max(0, Math.min(1, (when - A.t) / gap)) : 0, mv = info.move, km = 360 / (E0 - W0) / 40075 / Math.cos(home.lat * RAD), step = function (F, ms) { return mv && gap < 1500000 ? [mv.x * ms / 3600000 * km * s, mv.y * ms / 3600000 * km * s] : [0, 0]; };
        mg.globalCompositeOperation = 'source-over'; mg.clearRect(0, 0, mix.width, mix.height); mg.globalCompositeOperation = 'lighter';
        [[A, 1 - f, when - A.t], [B, gap ? f : 0, when - B.t]].forEach(function (x) { if (x[1] < 0.004) return; var o = step(x[0], x[2]); mg.globalAlpha = x[1]; mg.drawImage(made[x[0].path], l + o[0], t + o[1], s, s * TALL); });
        g.globalAlpha = 0.85; g.drawImage(mix, 0, 0); g.globalAlpha = 1;
        var ago = Math.round((z - when) / 60000), txt = hm(when) + (ready.length < 2 ? '' : ago < 1 ? '<small>newest</small>' : '<small>' + (ago >= 60 ? Math.floor(ago / 60) + ' h ' : '') + ago % 60 + ' min before</small>'); if (txt !== label) time.innerHTML = label = txt;
      }
      g.setTransform(D, 0, 0, D, 0, 0); g.textBaseline = 'middle'; g.lineJoin = 'round';
      var near = k / Math.max(W, 700); g.font = '600 14px system-ui, sans-serif'; g.lineWidth = 3; g.strokeStyle = 'rgba(4,8,24,.8)';
      TOWNS.forEach(function (n) { if (near < n[3] * 0.98 && n[3] > 1) return; var p = spot(n[1], n[2]), x = W / 2 + (p[0] - at[0]) * k, y = H / 2 + (p[1] - at[1]) * k; if (x < -90 || y < -10 || x > W + 10 || y > H + 10) return; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fill(); g.strokeText(n[0], x + 8, y); g.fillText(n[0], x + 8, y); });
      var hx = W / 2 + (mid[0] - at[0]) * k, hy = H / 2 + (mid[1] - at[1]) * k; g.fillStyle = '#ff5a4f'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(hx, hy, 7, 0, 7); g.fill(); g.stroke(); // home
    }
    function tick(t) {
      if (!on) return; if (!document.body.contains(box)) return end();
      raf = requestAnimationFrame(tick); if (document.hidden || t - was < 30) return;
      var dt = Math.min(200, t - was); was = t; size(); if (!W) return;
      var many = frames.filter(function (f) { return made[f.path]; }).length;
      if (going && !held && many > 1) {
        if (rest > 0) { rest -= dt; if (rest <= 0) pos = 0; } else { pos += dt / LOOP; if (pos >= 1) { pos = 1; rest = REST; } }
        bar.value = Math.round(pos * 1000); dirty = true;
      }
      if (dirty) { dirty = false; bar.style.setProperty('--p', pos * 100 + '%'); draw(); }
    }
    function said() {
      var have = frames.filter(function (f) { return made[f.path]; }).length, s = !have ? 'Getting the rain…' : info.about != null && info.about < 0.3 ? 'Hardly any rain about just now' : ''; if (have && have < 2) s = 'Getting the hours before…'; say.textContent = s; say.style.display = s ? '' : 'none';
    }
    function load() {
      clearTimeout(soon); if (!on) return;
      fetch('/api/weather/radar/map').then(function (r) { return r.json(); }).then(function (j) {
        if (!on) return; if (j.error || !(j.frames || []).length) throw new Error(j.error || 'none');
        info = j; frames = j.frames; Object.keys(made).forEach(function (p) { if (!frames.some(function (f) { return f.path === p; })) delete made[p]; }); // no older ones kept: a small tablet
        // The newest first, so there is something to see; then back in time, two at once.
        var todo = frames.slice().reverse(), busy = 0, bad = 0; said();
        (function next() {
          if (!on || info !== j) return;
          while (busy < 2 && todo.length && bad < 3) { busy++; getRain(j.host, todo.shift(), function (good) { busy--; if (!good) bad++; if (!on || info !== j) return; dirty = true; said(); next(); }); }
          if (!busy) { if (bad && !frames.some(function (f) { return made[f.path]; })) lost(); clearTimeout(soon); soon = setTimeout(load, bad ? 20000 : 240000); }
        })();
      }).catch(function () { if (!on) return; if (!frames.some(function (f) { return made[f.path]; })) lost(); soon = setTimeout(load, 20000); });
    }
    function lost() { say.style.display = ''; say.textContent = 'The rain radar can\'t be reached just now. Trying again…'; }
    function end() { on = false; cancelAnimationFrame(raf); clearTimeout(soon); if (now && now.end === end) now = null; }
    ['touchstart', 'touchmove', 'pointerdown', 'mousedown'].forEach(function (e) { box.addEventListener(e, function (x) { x.stopPropagation(); }, { passive: true }); }); // a finger here moves the map, not the window
    play.onclick = function () { going = !going; if (going && pos >= 1) { pos = 0; rest = 0; } icon(); };
    bar.oninput = function () { held = true; pos = bar.value / 1000; rest = 0; dirty = true; }; bar.onchange = function () { held = false; rest = pos >= 1 ? REST : 0; };
    box.querySelector('.rm-z').onclick = function (e) { var b = e.target.closest('[data-z]'); if (b) zoom(b.getAttribute('data-z') > 0 ? 1.5 : 1 / 1.5); };
    var fingers = {};
    cv.onpointerdown = function (e) { fingers[e.pointerId] = [e.offsetX, e.offsetY]; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } };
    cv.onpointermove = function (e) {
      var f = fingers[e.pointerId], ids = Object.keys(fingers); if (!f) return; var o = f.slice(), x = e.offsetX, y = e.offsetY; f[0] = x; f[1] = y;
      if (ids.length === 1) { at[0] -= (x - o[0]) / k; at[1] -= (y - o[1]) / k; return keep(); }
      var q = fingers[ids.filter(function (i) { return i !== String(e.pointerId); })[0]], a = Math.max(20, Math.hypot(o[0] - q[0], o[1] - q[1])), b = Math.max(20, Math.hypot(x - q[0], y - q[1]));
      at[0] -= (x - o[0]) / 2 / k; at[1] -= (y - o[1]) / 2 / k; zoom(b / a, (x + q[0]) / 2, (y + q[1]) / 2);
    };
    cv.onpointerup = cv.onpointercancel = function (e) { delete fingers[e.pointerId]; };
    cv.addEventListener('wheel', function (e) { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
    now = { end: end, look: function () { return { pos: pos, going: going, ready: frames.filter(function (f) { return made[f.path]; }).length, k: k, at: at.slice() }; } };
    icon(); getLand(function () { dirty = true; }); load(); raf = requestAnimationFrame(tick);
  }
  window.HubRain = { mount: mount, look: function () { return now && now.look(); } };
})();
