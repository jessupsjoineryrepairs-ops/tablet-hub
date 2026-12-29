// More movements, each in one piece: what it's called, what it's like, and how it looks at any moment. effects.js has the first ones, and explains the words used
// here (a place, a dial, what `n`, `dt`, `len` and `hard` are). The same file runs in the browser and in the hub.
(function (more) { if (typeof module !== 'undefined' && module.exports) module.exports = more; else more(window.HubEffects); })(function (E) {
  'use strict';
  var H = E.help, TAU = 2 * Math.PI, WHITE = [255, 255, 255], dim = H.dim, mix = E.mix, mod = H.mod, dice = H.dice, clamp = H.clamp, swing = H.swing, bell = H.bell, ramp = H.ramp, sum = H.sum;
  // o: { cs: the colours, list: at least two of them, N, dir: 1 or -1, secs: for one colour, big: 0.5-2.1 from `size`, base: the first colour, rest: the others, soft: any place between the colours }
  function panels(id, name, about, set, make) { E.add('panels', Object.assign({ id: id, name: name, about: about }, set), make); }
  function dist(p, x, y) { return Math.sqrt((p.gx - x) * (p.gx - x) + (p.gy - y) * (p.gy - y)); }
  function out(p) { return Math.sqrt(p.gx * p.gx + p.gy * p.gy); }
  function dt(o, k) { return Math.max(0.1, o.secs / k); }
  function many(o, n) { return Math.max(1, Math.round(n * o.big)); }
  function few(o, n, p) { return many(o, n * Math.min(1.8, Math.max(1, p.ex * p.ey / 4))); } // a big wall takes more of them
  // Several lights on one panel: as bright as the brightest of them, in the colour of the strongest ones. Adding them up would make something pale. on: [colour, how much]
  function blend(low, on) {
    var c = [0, 0, 0], w = 0, v = 0; on.forEach(function (x) { var k = x[1] * x[1] * x[1]; if (x[1] > v) v = x[1]; w += k; c = [c[0] + x[0][0] * k, c[1] + x[0][1] * k, c[2] + x[0][2] * k]; });
    if (v < 0.01) return low; v = Math.min(1, v); return mix(low, dim(c, 1 / w), v);
  }
  function even(o) { return o.cs.length % 2 ? o.cs.length * 2 : o.cs.length; } // for what goes there and back, a new colour each way

  // ---- Calm ----
  panels('bands', 'Side by side', 'Your colours next to each other over the wall, standing still', { still: true, group: 'calm', melts: true, near: 'fade' }, function (o) {
    return { n: 1, dt: 1, at: function (p) { return o.crisp ? o.list[Math.min(o.N - 1, Math.floor((p.x + 1) / 2 * o.N))] : ramp(o.list, (p.x + 1) / 2); } };
  });
  panels('clouds', 'Passing clouds', 'Soft patches of light drift slowly over the first colour', { group: 'calm', way: true, dial: 'Size', near: 'tide' }, function (o) {
    return { n: 60, dt: dt(o, 4), at: function (p, s) {
      var u = o.dir * s / 60, x = p.gx / o.big, y = p.gy / o.big, f = 0.5 * swing(x * 0.13 - u + 0.1 * Math.sin(TAU * (y * 0.12 + u))) + 0.32 * swing(x * 0.21 + y * 0.17 - 2 * u + 0.4) + 0.18 * swing(y * 0.23 - x * 0.09 + u), v = clamp((f - 0.34) * 2.1);
      return H.melt(dim(o.base, 0.42), ramp(o.rest, swing(x * 0.07 - u + 0.2)), v * v * (3 - 2 * v));
    } };
  });
  panels('flag', 'Flag', 'Your colours in stripes, waving in the wind', { group: 'calm', way: true, near: 'fade' }, function (o) {
    var tall = function (p) { return p.ey > 1.5; }, edge = function (v) { var i = Math.min(o.N - 1, Math.floor(clamp(v) * o.N * 0.9999)); return o.list[i]; };
    return { n: 40, dt: dt(o, 6), at: function (p, s) { // stripes on top of each other where the wall is high enough, or the other way round: next to each other
      var u = s / 40, v = tall(p) && o.dir > 0 ? (1 - p.y) / 2 : (p.x + 1) / 2, w = swing(p.gx * 0.2 + p.gy * 0.06 - 2 * o.dir * u); return mix(dim(edge(v), 0.4 + 0.6 * w), WHITE, 0.16 * Math.pow(w, 6));
    } };
  });
  panels('spots', 'Stage lights', 'Big soft spots glide over the wall and mix where they cross', { group: 'calm', dial: 'Size', dark: true, near: 'mix' }, function (o) {
    return { n: 72, dt: dt(o, 6), at: function (p, s) {
      var u = s / 72, on = [], M = Math.max(3, Math.min(5, o.cs.length)); for (var j = 0; j < M; j++) on.push([o.cs[j % o.cs.length], Math.pow(bell(dist(p, p.ex * 0.95 * Math.sin(TAU * ([1, 2, 1, 3, 2][j] * u + dice(j, 21))), p.ey * 0.9 * Math.sin(TAU * ([2, 1, 3, 1, 3][j] * u + dice(j, 22)))), 1.45 * o.big), 0.7)]); return blend(dim(o.base, 0.05), on);
    } };
  });
  // 27 December 2026: "I want some calmer ones". Nothing in these goes dark, hops or flashes.
  panels('lull', 'Lullaby', 'One long breath of light goes slowly from end to end, and everything around it stays softly lit', { group: 'calm', way: true, dial: 'Width', near: 'tide' }, function (o) {
    return { n: o.N * 24, dt: dt(o, 6), at: function (p, s) { var u = s / 24, x = (p.gx + p.gy * 0.25) * 0.075 / o.big; return dim(o.soft(u * 0.5 * 2 - o.dir * x), 0.5 + 0.5 * swing(u - o.dir * x * 1.6)); } };
  });
  panels('ripple', 'Still water', 'Very soft rings of light widen from the middle, like on a pond in the evening', { group: 'calm', way: true, dial: 'Width', near: 'tide' }, function (o) {
    return { n: o.N * 24, dt: dt(o, 6), at: function (p, s) { var u = s / 24, r = out(p) * 0.17 / o.big; return dim(o.soft(u - o.dir * r * 0.6), 0.48 + 0.52 * swing(2 * u - o.dir * r)); } };
  });
  panels('horizon', 'Horizon', 'The colours lie over each other like an evening sky, and drift up and down a little', { group: 'calm', near: 'fade' }, function (o) {
    return { n: 48, dt: dt(o, 5), at: function (p, s) {
      var u = s / 48, h = p.ey > 1.5 ? (1 - p.y) / 2 : (p.x + 1) / 2; return dim(ramp(o.list, 0.08 + 0.84 * h + 0.13 * Math.sin(TAU * (u + p.gx * 0.05)) + 0.05 * Math.sin(TAU * (2 * u + dice(p.i, 51)))), 0.74 + 0.26 * swing(u + p.gx * 0.06 + 0.3));
    } };
  });
  panels('cinders', 'Last embers', 'What is left of a fire: every panel glows up and sinks away in its own time', { group: 'calm', near: 'candle' }, function (o) {
    return { n: 60, dt: dt(o, 6), at: function (p, s) {
      var u = s / 60, k = 1 + Math.floor(dice(p.i, 52) * 2), v = 0.7 * swing(k * u + dice(p.i, 53)) + 0.3 * swing((k + 1) * u + dice(p.i, 54)); return dim(ramp(o.list, clamp(v + 0.12 * Math.sin(TAU * (u + p.gx * 0.1)))), 0.3 + 0.7 * v);
    } };
  });
  panels('night', 'Starry sky', 'A still night sky. Here and there a star comes up slowly and fades again. The first colour is the sky', { group: 'calm', dial: 'How many', near: 'tide' }, function (o, all) {
    var lit = {}, places = all && all.length ? all : [], first = places.slice().sort(function (a, b) { return dice(a.i, 55) - dice(b.i, 55); }).slice(0, Math.max(1, Math.round(places.length * 0.3 * o.big))); first.forEach(function (p) { lit[p.id] = true; });
    return { n: 80, dt: dt(o, 6), at: function (p, s) {
      var u = s / 80, sky = dim(o.base, 0.42 + 0.16 * swing(u + p.gx * 0.08 + p.gy * 0.05)), is = lit[p.id], v = is ? Math.pow(swing((1 + Math.floor(dice(p.i, 56) * 2)) * u + dice(p.i, 57)), 2.4) : 0; return is ? H.melt(sky, o.rest[Math.floor(dice(p.i, 58) * o.rest.length)], v * 0.95) : sky;
    } };
  });
  panels('moon', 'Moonlight', 'One big soft light sails slowly over the wall and back. The last colour is the moon', { group: 'calm', dial: 'Size', near: 'tide' }, function (o) {
    var sky = o.N > 2 ? o.list.slice(0, -1) : [dim(o.list[0], 0.4), o.list[0]], moon = o.list[o.N - 1];
    return { n: 60, dt: dt(o, 4), at: function (p, s) {
      var u = s / 60, x = 0.92 * p.ex * Math.sin(TAU * u), y = p.ey * 0.45 * Math.cos(2 * TAU * u), d = dist(p, x, y), v = bell(d, 1.35 * o.big), c = dim(ramp(sky, 0.5 + 0.5 * p.y * 0.8 + 0.12 * Math.sin(TAU * (u + p.gx * 0.06))), 0.6); return H.melt(H.melt(c, moon, 0.45 * bell(d, 2.6 * o.big)), moon, v);
    } };
  });
  // 30 December 2026: "make some more calm ones"
  panels('veil', 'Veils', 'Two thin veils of light slide past each other, and the colours change where they cross', { group: 'calm', way: true, dial: 'Width', near: 'tide' }, function (o) {
    return { n: 60, dt: dt(o, 5), at: function (p, s) {
      var u = o.dir * s / 60, x = p.gx / o.big, y = p.gy / o.big, a = swing(x * 0.1 + y * 0.05 - u), b = swing(y * 0.07 - x * 0.08 - 2 * u + 0.3); return dim(ramp(o.list, 0.08 + 0.6 * a + 0.3 * b), 0.46 + 0.3 * a + 0.24 * b);
    } };
  });
  panels('hammock', 'Hammock', 'All of the light sways gently from side to side, like lying in a hammock', { group: 'calm', dial: 'Width', near: 'fade' }, function (o) {
    return { n: 48, dt: dt(o, 5), at: function (p, s) {
      var u = s / 48, side = Math.sin(TAU * u), x = p.gx / p.ex; return dim(ramp(o.list, 0.5 + 0.34 * x / o.big + 0.3 * side + 0.06 * Math.sin(TAU * (u + p.gy * 0.12))), 0.72 + 0.28 * clamp(0.5 - 0.75 * x * side));
    } };
  });
  panels('zoom', 'Hyperspace', 'The colours come rushing at you from the middle, faster and faster', { group: 'lively', way: true, dial: 'Width', dark: true, near: 'jump' }, function (o) {
    return { n: o.N * 8, dt: dt(o, 6), at: function (p, s) { var r = Math.log(1 + out(p) * 1.1) * 1.25 / o.big, v = s / 8 - o.dir * r; return dim(o.soft(v), 0.12 + 0.88 * Math.pow(swing(2 * v + 0.12 * dice(p.i, 23)), 1.3)); } };
  });

  // ---- Nature ----
  panels('waterfall', 'Waterfall', 'Water pours down the wall in streaks and foams at the bottom', { group: 'nature', dial: 'Length', near: 'tide' }, function (o) {
    return { n: 60, dt: dt(o, 10), at: function (p, s) {
      var u = s / 60, col = Math.round(p.gx * 1.15) + 20, v = Math.pow(swing(p.gy * 0.2 / o.big + (3 + Math.floor(dice(col, 24) * 3)) * u + dice(col, 25)), 1.4), low = clamp((-p.y - 0.35) * 1.7) * (0.35 + 0.65 * swing((4 + Math.floor(dice(p.i, 26) * 4)) * u + dice(p.i, 27)));
      return mix(dim(ramp(o.list, 0.15 + 0.85 * v), 0.22 + 0.78 * v), WHITE, 0.7 * low);
    } };
  });
  panels('bubbles', 'Bubbles', 'Bubbles rise, wobble and pop', { group: 'nature', dial: 'How many', dark: true, near: 'sparkle' }, function (o) {
    return { n: 80, dt: dt(o, 11), at: function (p, s) {
      var on = [], J = few(o, 7, p);
      for (var j = 0; j < J; j++) {
        var age = mod(s - Math.floor((j + 0.7 * dice(j, 28)) * 80 / J), 80), high = p.ey * (0.1 + 0.85 * dice(j, 29)), pop = (high + p.ey + 0.9) / (0.15 + 0.06 * dice(j, 30)), x = (dice(j, 31) * 2 - 1) * p.ex * 0.88 + 0.35 * Math.sin(TAU * (age / 16 + dice(j, 32))), c = o.rest[j % o.rest.length], d;
        if (age <= pop) on.push([c, bell(dist(p, x, -p.ey - 0.8 + age * (high + p.ey + 0.8) / pop), 0.68 + 0.25 * age / pop)]); else if (age < pop + 5) { d = dist(p, x, high); on.push([mix(c, WHITE, 0.55), bell(d - (age - pop) * 0.32, 0.6) * Math.exp(-(age - pop) / 2.2)]); }
      }
      return blend(dim(o.base, 0.17 + 0.09 * swing(s / 80 + p.gx * 0.15)), on);
    } };
  });
  panels('sun', 'Sun up, sun down', 'The sun comes up, crosses the wall and goes down. Then the stars come out. The last colour is the sun', { group: 'nature', way: true, near: 'dawn' }, function (o) {
    var sky = o.N > 2 ? o.list.slice(0, -1) : [dim(o.list[0], 0.3), o.list[0]], sun = o.list[o.N - 1];
    return { n: 80, dt: dt(o, 4), at: function (p, s) {
      var u = s / 80, q = (u - 0.04) / 0.72, day = q > 0 && q < 1, h = day ? Math.sin(Math.PI * q) : 0, low = 1 - (p.y + 1) / 2, x = -o.dir * p.ex * 1.05 * Math.cos(Math.PI * clamp(q)), y = -p.ey * 1.05 + 1.75 * p.ey * h, d = dist(p, x, y), rim = clamp(h * 4) * clamp((1.15 - h) * 1.6);
      var c = dim(ramp(sky, clamp(h * 1.05 - 0.12 + low * rim * 0.45)), 0.2 + 0.8 * clamp(h * 1.6)), star = dice(p.i, 34) < 0.3 ? clamp((u - 0.8) * 14) * clamp((0.99 - u) * 14) * (0.35 + 0.65 * swing(5 * u + dice(p.i, 35))) : 0;
      if (day) { d = clamp(1.5 * bell(d, 1.1) - 0.25); c = mix(H.melt(c, sun, 0.7 * bell(dist(p, x, y), 2.3) * clamp(h * 5) * (1 - h)), mix(sun, WHITE, 0.2 * h), d * d * (3 - 2 * d)); } return star ? mix(c, WHITE, star * 0.85) : c;
    } };
  });
  panels('slosh', 'Slosh', 'Light tips from side to side like water in a bottle', { group: 'nature', dark: true, near: 'tide' }, function (o) {
    return { n: 60, dt: dt(o, 9), at: function (p, s) {
      var u = s / 60, tilt = 1.05 * Math.sin(TAU * u) + 0.22 * Math.sin(TAU * 3 * u), f = tilt * p.gx / p.ex - (p.ey > 1.5 ? 0.85 : 0.35) * p.gy / p.ey + 0.12 * Math.sin(TAU * (p.gx * 0.22 - 2 * u)), v = clamp(0.5 + 1.5 * f), full = v * v * (3 - 2 * v);
      return mix(dim(ramp(o.list, clamp(0.95 - f * 0.55)), 0.05 + 0.95 * full), WHITE, 0.5 * bell(v - 0.45, 0.16));
    } };
  });

  // ---- Lively ----
  panels('mirrorball', 'Disco ball', 'Little spots of light sweep round the whole wall, like from a mirror ball', { group: 'lively', way: true, dial: 'How many', dark: true, near: 'sparkle' }, function (o) {
    return { n: 60, dt: dt(o, 6), at: function (p, s) {
      var row = Math.round(p.gy / 0.87) + 10, W = 2 * p.ex + 2.6, K = many(o, p.ex > 3 ? 4 : 3), on = [], j, x, turns = row % 3 === 0 ? 2 : 1;
      for (j = 0; j < K; j++) { x = mod((j + 0.7 * dice(row, 36 + j)) / K + o.dir * turns * s / 60, 1) * W - W / 2; on.push([mix(o.rest[Math.floor(dice(row + 3, 45 + j) * o.rest.length)], WHITE, 0.25), bell(p.gx - x, 0.6)]); } return blend(dim(o.base, 0.13), on);
    } };
  });
  panels('traffic', 'Night traffic', 'Lights stream past each other, one colour going, the other coming', { group: 'lively', way: true, dial: 'How many', dark: true, near: 'flash' }, function (o) {
    return { n: 60, dt: dt(o, 9), at: function (p, s) {
      var up = p.gy > 0.05, way = (up ? 1 : -1) * o.dir, W = 2 * p.ex + 3, K = many(o, p.ex > 3 ? 4 : 3), v = 0, c = o.cs[up ? 0 : 1 % o.cs.length], j, lag, w;
      for (j = 0; j < K; j++) { w = [2, 3, 2, 3, 2, 3, 2, 3, 2][j]; lag = mod(way * (p.gx * -1) + W / 2 + (j + 0.5 * dice(j, up ? 46 : 47)) * W / K + w * s / 60 * W, W); if (lag > W - 0.7) lag -= W; w = lag < 0 ? 1 + lag / 0.7 : Math.exp(-lag / 1.1); if (w > v) { v = w; c = o.cs[(up ? 0 : 1) + (j % 3 === 2 && o.cs.length > 3 ? 2 : 0)] || o.cs[0]; } }
      return mix(dim(c, Math.max(0.05, v)), WHITE, 0.35 * clamp(v * 3 - 2));
    } };
  });
  panels('brush', 'Paintbrush', 'One light wanders over the wall and leaves its colour behind, then paints over it with the next', { group: 'lively', near: 'jump' }, function (o) {
    var L = 40, all = L * o.cs.length, when = {}, pos = function (p, i) { var u = o.dir * i / L; return [p.ex * 0.98 * Math.sin(TAU * (2 * u + 0.09)), p.ey * 0.98 * Math.sin(TAU * (3 * u + 0.31))]; };
    var hits = function (p) { var l = when[p.id], best = 9, at = 0, i, x, d; if (l) return l; l = when[p.id] = []; for (i = 0; i < L; i++) { x = pos(p, i); d = dist(p, x[0], x[1]); if (d < 0.72) l.push(i); if (d < best) { best = d; at = i; } } if (!l.length) l.push(at); return l; };
    return { n: all, dt: dt(o, 10), at: function (p, s) {
      var l = hits(p), back = all, r = 0, k, i, b; for (k = 0; k < o.cs.length; k++) for (i = 0; i < l.length; i++) { b = mod(s - k * L - l[i], all); if (b < back) { back = b; r = k; } }
      return mix(dim(o.cs[r], back > 22 ? 0.5 : 0.5 + 0.5 * Math.exp(-back / 6)), WHITE, back < 1 ? 0.5 : 0);
    } };
  });
  panels('blinds', 'Blinds', 'Strips of the next colour slide open all over the wall at once', { group: 'lively', way: true, dial: 'Width', from: 2, near: 'jump' }, function (o) {
    return { n: 10 * o.N, dt: dt(o, 6), at: function (p, s) { var r = Math.floor(s / 10), w = 2.3 * o.big, at = mod(o.dir * p.gx + 40 * w, w) / w, v = clamp((s % 10 / 5 - at) * 4); return mix(o.list[mod(r - 1, o.N)], o.list[r % o.N], v); } };
  });
  panels('tug', 'Tug of war', 'Two colours push each other back and forth until one of them wins', { group: 'lively', near: 'jump' }, function (o) {
    var WHERE = [-1.35, -0.7, -0.25, -0.5, -0.8, -0.45, 0.05, 0.3, 0.05, -0.35, -0.1, 0.35, 0.6, 0.25, 0.45, 0.85, 1.1, 1.35, 1.35, 1.35], n = WHERE.length, R = o.N % 2 ? o.N * 2 : o.N;
    return { n: n * R, dt: dt(o, 6), at: function (p, s) {
      var r = Math.floor(s / n), i = s % n, x = p.gx / p.ex * (r % 2 ? -1 : 1), v = clamp((WHERE[i] - x) * p.ex * 0.9 + 0.5), won = i >= 17 ? [0.6, 0.3, 0.1][i - 17] : 0; return mix(mix(o.list[r % o.N], o.list[(r + 1) % o.N], v), WHITE, Math.max(won, 0.55 * bell(v - 0.5, 0.3)));
    } };
  });
  panels('solar', 'Solar system', 'Planets circle the middle of the wall, the far ones slowly, round a glowing sun. The first colour is the sun', { on: 'rings', feel: 'lively', way: true, dark: true, near: 'fade' }, function (o) {
    return { n: 90, dt: dt(o, 10), at: function (p, s) {
      var u = s / 90, on = [[mix(o.base, WHITE, 0.15), (0.85 + 0.15 * swing(3 * u)) * bell(out(p), 1.3)]], M = Math.max(3, Math.min(5, o.rest.length)), j, k, a, r;
      for (j = 0; j < M; j++) for (k = 0; k < 2; k++) { r = 0.42 + 0.58 * j / (M - 1); a = TAU * (o.dir * [5, 3, 2, 1, 1][j] * (u - k * 0.022 * (j + 1)) + dice(j, 48)); on.push([o.rest[j % o.rest.length], (k ? 0.45 : 1) * bell(dist(p, p.ex * r * Math.sin(a), Math.max(0.45, p.ey * r) * Math.cos(a)), 0.9)]); }
      return blend(dim(o.base, 0.05), on);
    } };
  });
  panels('siren', 'Blue lights', 'The two sides flash in turn, like an emergency', { group: 'lively', dark: true, near: 'siren' }, function (o) {
    var K = Math.ceil(o.N / 2); return { n: 16 * K, dt: Math.max(0.2, o.secs / 9), at: function (p, s) { var k = Math.floor(s / 16), i = s % 8, left = p.x < 0, c = o.list[(2 * k + (left ? 0 : 1)) % o.N]; return dim(c, left ? [1, 0.12, 1, 0.12][i] || 0.04 : [1, 0.12, 1, 0.12][i - 4] || 0.04); } };
  });
  panels('glitch', 'Glitch', 'A picture that jumps and breaks up, like a game gone wrong', { group: 'lively', near: 'mix' }, function (o) {
    return { n: 56, dt: Math.max(0.1, o.secs / 12), hard: true, at: function (p, s) {
      var t = Math.floor(s / 2), burst = [0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0][t], line = Math.round(p.gy / 0.87) + 9, block = Math.floor(p.gx / 1.6 + 20), c = ramp(o.list, (p.y + 1) / 2 * 0.5 + 0.25 * swing(t / 28));
      if (!burst) return dim(c, 0.62 + 0.1 * (line % 2)); if (dice(line, 50 + s) < 0.45) return o.list[Math.floor(dice(line * 3 + block, 90 + s) * o.N)]; return dice(p.i, 140 + s) < 0.16 ? WHITE : dim(c, dice(block, 200 + s) < 0.3 ? 0.06 : 0.75);
    } };
  });
  panels('stream', 'Code rain', 'Streams run down the wall, each with a bright head and a long tail', { group: 'lively', dial: 'Length', dark: true, near: 'flicker' }, function (o) {
    return { n: 60, dt: dt(o, 10), at: function (p, s) {
      var col = Math.round(p.gx * 1.1) + 20, H = 2 * p.ey + 4.5, v = 0, w = 0; for (var j = 0; j < 2; j++) { var lag = mod(p.gy + (2 + Math.floor(dice(col, 51 + j) * 2)) * s / 60 * H + (dice(col, 53) + j * 0.5) * H, H), x = Math.exp(-lag / (1.15 * o.big)); if (lag > H - 0.6) x = Math.max(x, 1 - (H - lag) / 0.6); v = Math.max(v, x); w = Math.max(w, bell(Math.min(lag, H - lag), 0.42)); }
      return mix(dim(o.cs[mod(col * 5, o.cs.length)], Math.max(0.05, v)), WHITE, 0.62 * w);
    } };
  });
  panels('candles', 'Birthday candles', 'Candles lit one by one. They flicker a while, then somebody blows them out', { group: 'lively', dark: true, near: 'candle' }, function (o, all) {
    var T = all.length, turn = {}, flame = {}; all.slice().sort(function (a, b) { return dice(a.i, 55) - dice(b.i, 55); }).forEach(function (p, i) { turn[p.id] = i / T; }); all.forEach(function (p) { flame[p.id] = o.cs[Math.floor(dice(p.i, 56) * o.cs.length)]; });
    return { n: 76, dt: dt(o, 11), at: function (p, s) {
      var lit = 2 + turn[p.id] * 30, gone = 60 + (p.x + 1) * 3.2, u = s / 76, c = flame[p.id], hum = 0.74 + 0.26 * Math.sin(TAU * (11 * u + dice(p.i, 57))) * swing(7 * u + dice(p.i, 58)); if (s < lit) return dim(c, 0.03);
      if (s < lit + 1.5) return mix(c, WHITE, 0.6); if (s < gone) return dim(c, clamp(hum - (s > 58 ? 0.25 * dice(p.i, 200 + s) : 0))); return s < gone + 4 ? dim([120, 130, 165], 0.4 * (1 - (s - gone) / 4)) : dim(c, 0.03);
    } };
  });
  // Ten beats, fewer panels at every one, and then it goes off.
  panels('countdown', 'Countdown', 'The wall counts down from ten, then fireworks in all your colours', { group: 'sparkle', near: 'heart' }, function (o, all) {
    var T = all.length, rank = {}, B = 9; all.slice().sort(function (a, b) { return (a.at || [0])[0] - (b.at || [0])[0] || a.i - b.i; }).forEach(function (p, i) { rank[p.id] = i; });
    return { n: 86, dt: dt(o, 9), at: function (p, s) {
      if (s < 40) { var k = Math.floor(s / 4), v = [1, 0.74, 0.55, 0.42][s % 4], left = Math.ceil(T * (10 - k) / 10 - 0.001), was = Math.ceil(T * (11 - k) / 10 - 0.001), c = o.cs[k % o.cs.length]; return rank[p.id] < left ? mix(dim(c, v), WHITE, s % 4 ? 0 : 0.3) : rank[p.id] < was && k ? dim(WHITE, [0.8, 0.35, 0.12, 0.05][s % 4]) : dim(c, 0.03); }
      var t = s - 41, on = []; if (t < 0) return dim(o.base, 0.03);
      for (var j = 0; j < B; j++) { var age = t - [0, 5, 8, 13, 16, 19, 24, 27, 30][j], r = dist(p, j ? (dice(j, 61) * 2 - 1) * p.ex * 0.85 : 0, j ? (dice(j, 62) * 2 - 1) * p.ey * 0.8 : 0), x; if (age < 0 || age > 15) continue; x = r > age * (j ? 0.75 : 1.5) + 0.7 ? 0 : Math.exp(-age / (j ? 4.6 : 5.5)) * (0.6 + 0.4 * dice(p.i, 210 + s)) * (j ? bell(r, 3) : 1); if (x > 0.02) on.push([mix(o.cs[j % o.cs.length], WHITE, age < 1.5 ? 0.6 : 0.1 * dice(p.i, 260 + s)), Math.min(1, x * 1.5)]); }
      return blend(dim(o.base, 0.03), on);
    } };
  });

  // ---- For rings ----
  panels('blocks', 'Falling blocks', 'Blocks drop from the top and pile up until the wall is full. Then it clears', { on: 'rings', feel: 'lively', near: 'jump' }, function (o, all) {
    var order = all.filter(function (p) { return p.role === 'leaf'; }), cols = {}, info = {}, end = 0; if (!order.length) order = all.slice();
    order.forEach(function (p) { var c = Math.round(p.gx / 0.9); (cols[c] = cols[c] || []).push(p); info[p.id] = { col: c }; }); Object.keys(cols).forEach(function (c) { cols[c].sort(function (a, b) { return b.gy - a.gy; }).forEach(function (p, i) { info[p.id].deep = i; }); }); // deep: how many are above it
    order.sort(function (a, b) { return (a.gy + 1.1 * dice(a.i, 63)) - (b.gy + 1.1 * dice(b.i, 63)); }); Object.keys(cols).forEach(function (c) { var l = order.filter(function (p) { return info[p.id].col === Number(c); }).sort(function (a, b) { return a.gy - b.gy; }), spots = order.map(function (p, i) { return info[p.id].col === Number(c) ? i : -1; }).filter(function (i) { return i >= 0; }); spots.forEach(function (i, k) { order[i] = l[k]; }); }); // the lowest free one of its column
    order.forEach(function (p, j) { var x = info[p.id]; x.from = 2 * j; x.home = 2 * j + x.deep; x.c = o.cs[j % o.cs.length]; end = Math.max(end, x.home); });
    return { n: end + 10, dt: dt(o, 11), at: function (p, s) {
      var x = info[p.id], t = s - end - 2, c, j; if (!x) return dim(o.base, t >= 0 && t < 4 ? 0.6 : 0.08); if (t >= 0) return t < 4 ? mix(x.c, WHITE, t % 2 ? 0.1 : 0.75) : dim(x.c, t === 4 ? 0.3 : 0.03);
      if (s >= x.home) return mix(x.c, WHITE, s === x.home ? 0.45 : 0); for (j = 0; j < order.length; j++) { c = info[order[j].id]; if (c.col === x.col && c.from + x.deep === s && c.deep >= x.deep) return dim(c.c, 0.9); } return dim(x.c, 0.03);
    } };
  });
  panels('munch', 'Dot eater', 'A hungry light goes round every ring and eats the dots. Then they come back', { on: 'rings', feel: 'lively', way: true, dark: true, near: 'jump' }, function (o) {
    return { n: 20, dt: dt(o, 7), at: function (p, s) {
      var i = mod(s + (p.ring || 0) * 5, 20), dot = o.rest[(p.ring || 0) % o.rest.length], turn = o.dir * (p.spin || 1), k = turn > 0 ? p.k : 5 - p.k, at = Math.floor(i / 2); if (p.role === 'link') return dim(dot, 0.12); if (p.role === 'candle') return i < 12 ? dim(o.base, i % 2 ? 0.25 : 0.7) : dim(dot, 0.25 + 0.75 * (i % 2));
      if (i < 12) return k === at ? mix(o.base, WHITE, i % 2 ? 0 : 0.25) : k < at ? dim(dot, 0.03) : dim(dot, 0.42); i -= 12; return k === i ? dot : dim(dot, k < i ? 0.42 : 0.03);
    } };
  });
  panels('dice', 'Dice', 'Every ring rolls a number from one to six, slows down and shows it', { on: 'rings', feel: 'lively', dark: true, near: 'jump' }, function (o) {
    var FACE = [[0], [0, 3], [0, 2, 4], [0, 1, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5]], CHANGE = [0, 1, 2, 3, 4, 5, 7, 9, 12, 15], R = Math.ceil(o.cs.length / 4) * 2;
    return { n: 30 * R, dt: dt(o, 10), at: function (p, s) {
      var ring = p.ring || 0, T = mod(s - ring * 2, 30 * R), go = Math.floor(T / 30), i = T % 30, c = o.cs[(ring + go) % o.cs.length], last = CHANGE.filter(function (x) { return x <= i; }).length - 1, face = Math.floor(dice(ring * 7 + go, 70 + last) * 6), won = last === CHANGE.length - 1, on;
      if (p.role !== 'leaf') return dim(c, p.role === 'candle' ? (won ? (i % 4 < 2 && i < 23 ? 1 : 0.4) : 0.15) : 0.08); on = FACE[face].indexOf(mod(p.k + last * 2, 6)) >= 0; return on ? mix(dim(c, i > 27 ? 0.5 : 1), WHITE, won && i < 17 ? 0.5 : 0) : dim(c, 0.05);
    } };
  });
  panels('crackle', 'Ring fireworks', 'A spark in the middle, and a whole ring bursts open, now here, now there', { on: 'rings', feel: 'sparkle', dark: true, near: 'flash' }, function (o) {
    return { n: 64, dt: dt(o, 12), at: function (p, s) {
      var on = [dim(o.base, 0.03)], J = Math.max(5, (p.rings || 4) * 2 + 1), j, age, v, ring; for (j = 0; j < J; j++) { ring = mod(j * 3 + Math.floor(j / (p.rings || 4)), p.rings || 4); if (ring !== p.ring) continue; age = mod(s - Math.floor(j * 64 / J), 64); v = p.role === 'candle' ? [0.4, 1, 0.5, 0.2][age] || 0 : p.role === 'leaf' ? [0, 0, 1, 1, 0.9, 0.78, 0.66, 0.55, 0.45, 0.36, 0.28, 0.21, 0.15, 0.1, 0.06][age] || 0 : [0, 0, 0, 0.6, 1, 0.6, 0.35, 0.2, 0.1][age] || 0; if (age > 3) v *= 0.45 + 0.55 * dice(p.i, 300 + s); on.push(dim(mix(o.cs[j % o.cs.length], WHITE, age < 3 ? 0.55 : 0), v)); } return sum(on);
    } };
  });
  panels('sling', 'Slingshot', 'Two comets swing round one ring, shoot over to the next, and on to the last, then back', { on: 'rings', feel: 'lively', dial: 'Tail', dark: true, near: 'flash' }, function (o, all) {
    var rings = [], path = [], when = {}, leaves = function (r) { return all.filter(function (p) { return p.ring === r && p.role === 'leaf'; }).sort(function (a, b) { return a.k - b.k; }); }, near = function (l, q) { var best = 0; l.forEach(function (p, i) { if (dist(p, q.gx, q.gy) < dist(l[best], q.gx, q.gy)) best = i; }); return best; }, i, k, at, n;
    for (i = 0; i < 12; i++) { var l = leaves(i); if (l.length) rings.push(l); }
    rings.forEach(function (l, r) { // in where the last one let go, once round and on until the next ring is close
      var next = rings[r + 1], mid = next && { gx: next.reduce(function (a, p) { return a + p.gx; }, 0) / next.length, gy: next.reduce(function (a, p) { return a + p.gy; }, 0) / next.length }, turn = l[0].spin || 1, stop = mid ? near(l, mid) : 0; at = path.length ? near(l, path[path.length - 1].p) : 0;
      for (k = 0; k < 13; k++) { i = mod(at + turn * k, l.length); path.push({ p: l[i], r: r }); if (k >= l.length - 1 && i === stop) break; }
      if (next) { var links = all.filter(function (p) { return p.role === 'link' && dist(p, l[stop].gx, l[stop].gy) < 1.3 && next.some(function (q) { return dist(p, q.gx, q.gy) < 1.3; }); }); if (links[0]) path.push({ p: links[0], r: r }); }
    });
    path = path.concat(path.slice(1, -1).reverse()); n = Math.max(1, Math.floor(path.length / 2)); path.forEach(function (x, j) { (when[x.p.id] = when[x.p.id] || []).push([j, x.r]); }); // the second one is half a trip behind, so it all begins again after half a trip
    return { n: n, dt: dt(o, 13), at: function (p, s) { var best = n, r = 0; (when[p.id] || []).forEach(function (x) { var lag = mod(s - x[0], n); if (lag < best) { best = lag; r = x[1]; } }); return mix(dim(o.cs[r % o.cs.length], Math.max(0.04, best < 12 ? Math.exp(-best / (2.3 * o.big)) : 0)), WHITE, best ? 0 : 0.45); } };
  });

  // ---- For a zigzag ----
  panels('frog', 'Frog hop', 'A light hops along, two at a time, with a splash wherever it lands', { on: 'row', feel: 'lively', dark: true, near: 'flash' }, function (o) {
    var T = even(o), hops = function (p) { return Math.max(1, Math.ceil(((p.n || 1) - 1) / 2)); };
    return { len: function (p) { return hops(p) * 5 * T; }, dt: dt(o, 9), at: function (p, s) {
      var h = hops(p), trip = Math.floor(s / (5 * h)), c = o.cs[trip % o.cs.length], i = s % (5 * h), k = Math.floor(i / 5), t = i % 5, L = (p.n || 1) - 1, spot = function (x) { return trip % 2 ? L - Math.min(L, 2 * x) : Math.min(L, 2 * x); }, a = p.at && p.at.length ? p.at[0] : 0, from = spot(k), to = spot(k + 1), v = 0.04;
      if (t < 2) { v = Math.max(v, a === from ? [0.75, 0.6][t] : 0); if (k === 0 && t === 0 && a === from) v = 1; } if (t === 2) v = Math.max(v, a === (from + to) / 2 ? 0.55 : a === from ? 0.2 : 0); if (t >= 3) v = Math.max(v, a === to ? 1 : Math.abs(a - to) === 1 ? [0.5, 0.25][t - 3] : Math.abs(a - to) === 2 ? [0, 0.2][t - 3] : 0); return mix(dim(c, v), WHITE, t === 3 && a === to ? 0.5 : 0);
    } };
  });
  panels('sabre', 'Light sabre', 'A blade shoots out from one end, hums, and slides back in. Then one from the other end', { on: 'row', feel: 'lively', dark: true, near: 'heart' }, function (o) {
    var T = even(o); return { n: 34 * T, dt: Math.max(0.1, o.secs / 14), at: function (p, s) {
      var go = Math.floor(s / 34), i = s % 34, len = p.n || 1, a = p.at && p.at.length ? p.at[0] : 0, c = o.cs[go % o.cs.length], tip; if (go % 2) a = len - 1 - a; tip = i < 6 ? (i + 1) / 6 * len : i < 26 ? len : i < 31 ? (31 - i) / 5 * len : 0;
      if (a >= tip) return dim(c, 0.03); return mix(dim(c, 0.78 + 0.22 * Math.sin(i * 2.4 + a * 0.5)), WHITE, a >= tip - 1.6 && (i < 6 || i > 25) ? 0.65 : 0.12);
    } };
  });
  panels('rally', 'Rally', 'Table tennis, faster and faster, until somebody misses', { on: 'row', feel: 'lively', dark: true, near: 'jump' }, function (o) {
    var LONG = [9, 8, 7, 6, 5, 4, 3], all = LONG.reduce(function (a, b) { return a + b; }, 0) + 12; // an odd number of times over the table: the other one serves next
    return { n: 2 * all, dt: dt(o, 12), at: function (p, s) {
      var game = Math.floor(s / all), i = s % all, len = p.n || 1, a = p.at && p.at.length ? p.at[0] : 0, k = 0, ends = [o.rest[0], o.rest[o.rest.length > 1 ? 1 : 0]], me = a < len / 2 ? 0 : 1, end = Math.min(a, len - 1 - a), x, v; if (game) a = len - 1 - a;
      while (k < LONG.length && i >= LONG[k]) i -= LONG[k++]; if (k === LONG.length) return (a > len / 2 && end < 2) ? dim(ends[me], [1, 0.1, 1, 0.1, 1, 0.1][Math.floor(i / 2)] || 0.1) : dim(ends[me], end < 1 ? 0.3 : 0.04); // missed
      x = i / LONG[k] * (len - 1); if (k % 2) x = len - 1 - x; v = Math.max(bell(a - x, 0.6), 0.32 * bell(a - x + (k % 2 ? -1 : 1), 0.7)); return end < 1 && v < 0.35 ? dim(ends[me], 0.45) : mix(dim(o.base, Math.max(0.04, v)), WHITE, end < 1 ? 0.5 : 0.15 * v);
    } };
  });

  // ---- Along a strip: { list: the colours in a row, the first in front, step: seconds to move on by one, wide: how many lights each takes } ----
  function strip(id, name, about, set, make) { E.add('strip', Object.assign({ id: id, name: name, about: about, along: true, way: true }, set), make); }
  function room(o, each) { return Math.max(1, Math.floor(24 / Math.max(1, o.cs.length)) - (each || 0)); } // a strip takes no more than twenty-four colours at once
  strip('slopes', 'Slopes', 'Each colour starts bright and slides down to nothing, one behind the other', { feel: 'calm', dark: true, dial: 'Length', near: 'breathe' }, function (o) {
    var l = [], n = Math.min(room(o), Math.max(3, Math.round(5 * o.big))), wide = o.big > 2 ? 2 : 1; o.cs.forEach(function (c) { for (var i = 0; i < n; i++) l.push(dim(c, Math.pow(1 - i / n, 1.5))); }); return { list: l, step: o.secs / (wide > 1 ? 3 : 5), wide: wide };
  });
  strip('shimmer', 'Shimmer', 'Each colour in many shades, like silk in the light', { feel: 'calm', dial: 'Width', from: 2, near: 'candle' }, function (o) {
    var l = [], V = [1, 0.62, 0.86, 0.5, 0.95, 0.7, 0.58, 0.9], n = Math.min(8, room(o)); o.cs.forEach(function (c, k) { for (var i = 0; i < n; i++) l.push(dim(H.melt(c, o.cs[(k + 1) % o.cs.length], i / n * 0.6), V[(i + k * 3) % 8])); }); return { list: l, step: o.secs / 3, wide: Math.max(1, Math.round(2 * o.big)) };
  });
  strip('lanterns', 'Lanterns', 'Soft round lights, far apart, float past in the dark', { feel: 'calm', dial: 'Gap', from: 2, dark: true, near: 'tide' }, function (o) {
    var l = [], gap = Math.min(room(o, 3), Math.max(1, Math.round(2 * o.big))); o.cs.forEach(function (c) { l.push(dim(c, 0.3), c, dim(c, 0.3)); for (var i = 0; i < gap; i++) l.push([0, 0, 0]); }); return { list: l, step: o.secs / 2, wide: 2 };
  });
  strip('halves', 'Half and half', 'One half in one colour, the other half in the next, turning round and round', { feel: 'lively', near: 'jump' }, function (o) {
    var l = [], cs = o.cs.length < 2 ? [o.cs[0], dim(o.cs[0], 0.08)] : o.cs, n = Math.max(3, Math.min(8, Math.floor(24 / cs.length))); cs.forEach(function (c) { for (var i = 0; i < n; i++) l.push(c); }); return { list: l, step: o.secs / 6 };
  });
  strip('snake', 'Snake', 'One long snake of all your colours, with the dark behind it', { feel: 'lively', dial: 'Length', dark: true, near: 'jump' }, function (o) {
    var l = [], n = o.cs.length, body = Math.max(n, Math.round(10 * Math.pow(o.big, 0.65))), i, c; for (i = 0; i < body; i++) { c = o.cs[Math.floor(i * n / body)]; l.push(i ? dim(c, i % 2 ? 0.72 : 1) : mix(c, WHITE, 0.2)); } for (var g = Math.max(4, 16 - l.length); g > 0 && l.length < 24; g--) l.push([0, 0, 0]); return { list: l, step: o.secs / 8 };
  });
  strip('rope', 'Candy rope', 'Wide stripes with a thin white line between them, winding along', { feel: 'lively', dial: 'Length', from: 2, near: 'jump' }, function (o) {
    var l = [], n = Math.min(room(o, 1), Math.max(2, Math.round(3 * o.big))); o.cs.forEach(function (c) { for (var i = 0; i < n; i++) l.push(c); l.push(WHITE); }); return { list: l, step: o.secs / 4 };
  });
  strip('cracker', 'Firecracker', 'Bursts of sparks, then a moment of quiet, then more', { feel: 'sparkle', dark: true, near: 'storm' }, function (o) {
    var l = []; [[0, 1, 1], [0, 0.35], 0, [1, 1], [1, 0.5, 1], [2, 0.25], [2, 1, 1], [0, 0.6], 0, [1, 0.9], [3, 0.3], [3, 1, 1], 0, 0, [2, 0.7], [2, 0.18], 0, 0, 0, 0].forEach(function (x) { l.push(x ? mix(dim(o.cs[x[0] % o.cs.length], x[1]), WHITE, x[2] ? 0.25 : 0) : [0, 0, 0]); }); return { list: l, step: o.secs / 13 };
  });
  strip('rapids', 'Rushing water', 'Streaks of light rush past, bright on their tops', { feel: 'nature', near: 'tide' }, function (o) {
    var l = [], V = [0.35, 0.9, 1, 0.55, 0.25, 0.7, 0.4, 1, 0.8, 0.3, 0.6, 0.2, 0.95, 0.5, 0.3, 0.75]; V.forEach(function (v, i) { var c = o.cs[Math.floor(i / 16 * o.cs.length * 2) % o.cs.length]; l.push(v === 1 ? mix(c, WHITE, 0.2) : dim(c, v * 0.85)); }); return { list: l, step: o.secs / 9 };
  });
  strip('tinsel', 'Tinsel', 'Your colours with silver glittering between them', { feel: 'sparkle', near: 'sparkle' }, function (o) {
    var l = [], S = [[215, 230, 255], [120, 140, 185], [255, 255, 255], [90, 105, 150]], n = Math.max(1, Math.min(3, Math.floor(8 / o.cs.length))); for (var r = 0; r < n; r++) o.cs.forEach(function (c, k) { l.push(c, dim(c, 0.55), S[(k + r) % 4]); }); return { list: l, step: o.secs / 5 };
  });

  // ---- A whole strip, or a lamp: { every: seconds from one to the next, at: (how many before, seconds) -> [which colour, how bright 0-1] } ----
  function whole(id, name, about, set, make) { E.add('strip', Object.assign({ id: id, name: name, about: about }, set), make); }
  var r = Math.random;
  whole('tele', 'TV light', 'Flickers as if somebody is watching TV. Good for when nobody is home', { feel: 'calm' }, function (o) {
    var c = 0, v = 0.6, hold = 0; return { every: Math.max(0.6, o.secs / 3), at: function () { if (hold-- <= 0) { hold = Math.floor(r() * r() * 7); if (r() < 0.55) c = Math.floor(r() * o.cs.length); v = 0.22 + 0.78 * r(); } return [c, clamp(v * (0.9 + 0.2 * r()))]; } };
  });
  whole('cloudy', 'Passing clouds', 'Steady light that dims now and then, as if a cloud goes by', { feel: 'calm' }, function (o) {
    return { every: 0.7, at: function (n, t) { var p = t / (o.secs * 5), f = p % 1, v = f < 0.5 ? 1 : 0.32 + 0.68 * Math.pow(Math.abs(Math.cos(Math.PI * (f - 0.5) * 2)), 1.5); return [Math.floor(p + 0.25) % o.cs.length, v]; } };
  });
  whole('waltz', 'Waltz', 'One strong beat and two soft ones, colour by colour', { feel: 'lively' }, function (o) { return { every: Math.max(0.6, o.secs / 3), at: function (n) { return [Math.floor(n / 3) % o.cs.length, [1, 0.34, 0.5][n % 3]]; } }; });
  whole('stairs', 'Staircase', 'Climbs up in four steps, then the next colour starts from the bottom', { feel: 'lively' }, function (o) { return { every: Math.max(0.6, o.secs / 3), at: function (n) { return [Math.floor(n / 5) % o.cs.length, [0.12, 0.3, 0.55, 1, 1][n % 5]]; } }; });
  whole('beacon', 'Lighthouse', 'Mostly dark, then a slow bright sweep comes by', { feel: 'nature' }, function (o) { return { every: 0.6, at: function (n, t) { var p = t / (o.secs * 2.4), f = p % 1; return [Math.floor(p) % o.cs.length, 0.05 + 0.95 * bell(f - 0.5, 0.13)]; } }; });
});
