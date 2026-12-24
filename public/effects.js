// Effects people build themselves (public/lights.js, core/myfx.js): how each movement looks at any moment. The same file runs in the browser for the
// picture that moves on the screen, and in the hub for the lights, so what you see is what they play. There are two kinds, as the lights are nothing alike:
//   for: 'panels' = Nanoleaf, a colour for every panel. { name, move, colors: ['#rrggbb', …], speed: 1-10, back: true = the other way round,
//        panels: { panel id: '#rrggbb' } for "paint" }
//   for: 'strip' = a Tapo strip, or any light that is one colour all over. { name, move, colors, bright: [how bright each colour is, 5-100], speed, back }
//        panels: { part 0-15: '#rrggbb' } for "paint". The movements marked `along` put different colours along it, for strips that can; the others change the whole strip at once.
// A place: one panel as core/panels.js roles() describes it, with `at` (when a chase comes past it, sometimes more than once a round), `n` (how long that round
// is), `turn` (0-1, where it is on the way round) and `odd` (every other panel).
(function (root) {
  'use strict';
  var MOVES = {
    // on: 'rings' = hexagons in rings with small triangles in and between them, 'row' = panels in one long zigzag; the others suit any.
    panels: [
      { id: 'orbit', name: 'Planets', about: 'A bright panel circles every ring, each ring in its own colour', way: true, on: 'rings' },
      { id: 'halves', name: 'Half moons', about: 'Every ring is half one colour and half another, and turns like a cog', way: true, on: 'rings' },
      { id: 'pass', name: 'Ring to ring', about: 'Each ring has its own colour and hands it on to the next one', way: true, on: 'rings' },
      { id: 'bloom', name: 'Bloom', about: 'Every ring opens like a flower, from the small triangle in the middle', on: 'rings' },
      { id: 'fairy', name: 'Fairy lights', about: 'The rings glow softly while the small triangles twinkle', on: 'rings' },
      { id: 'clock', name: 'Clock', about: 'Every ring fills up like a clock, then empties again', way: true, on: 'rings' },
      { id: 'prop', name: 'Propeller', about: 'Two bright panels opposite each other whirl round every ring', way: true, on: 'rings' },
      { id: 'eyes', name: 'Eyes', about: 'The small triangles and the rings around them light up in turn', on: 'rings' },
      { id: 'bounce', name: 'Bounce', about: 'A ball of light runs down the zigzag and back again', on: 'row' },
      { id: 'meet', name: 'Crash', about: 'Two lights race in from both ends and flash where they meet', on: 'row' },
      { id: 'open', name: 'Curtain', about: 'Each new colour opens from the middle to both ends', on: 'row' },
      { id: 'flip', name: 'Up and down', about: 'The triangles that point up and the ones that point down take turns', on: 'row' },
      { id: 'rows', name: 'Two lanes', about: 'The top row runs one way and the bottom row the other', way: true, on: 'row' },
      { id: 'stack', name: 'Stack up', about: 'Panels slide in one by one and pile up at the end', way: true, on: 'row' },
      { id: 'mirror', name: 'Mirror', about: 'Both halves the same, with colours running out from the middle', way: true, on: 'row' },
      { id: 'pairs', name: 'Diamonds', about: 'Two triangles together make a diamond, and the diamonds light up one after the other', way: true, on: 'row' },
      { id: 'worm', name: 'Caterpillar', about: 'It stretches out, then pulls its tail in, all the way along', way: true, on: 'row' },
      { id: 'flow', name: 'Flow', about: 'The colours drift across the wall', way: true },
      { id: 'rise', name: 'Rise', about: 'The colours climb from the bottom to the top', way: true },
      { id: 'slant', name: 'Slant', about: 'The colours drift from corner to corner', way: true },
      { id: 'spin', name: 'Spin', about: 'The colours go round and round the panels', way: true },
      { id: 'wheel', name: 'Pinwheel', about: 'The colours turn round the middle of the wall', way: true },
      { id: 'burst', name: 'Ripple', about: 'Colours spread out from the middle', way: true },
      { id: 'chase', name: 'Chase', about: 'A bright light with a tail runs from panel to panel', way: true },
      { id: 'snake', name: 'Snake', about: 'A long snake of all your colours crawls from panel to panel', way: true },
      { id: 'wipe', name: 'Dominoes', about: 'Each new colour tips over the old one, panel by panel', way: true },
      { id: 'fill', name: 'Fill up', about: 'The panels light up one by one, then go out one by one', way: true },
      { id: 'scan', name: 'Back and forth', about: 'A beam sweeps from side to side, a new colour each time' },
      { id: 'sides', name: 'Left and right', about: 'The left half and the right half take turns' },
      { id: 'tide', name: 'Tide', about: 'Light rolls in over the wall and out again, with the colours changing slowly', way: true },
      { id: 'swap', name: 'Swap', about: 'Panels next to each other have different colours, and swap them' },
      { id: 'fall', name: 'Fall', about: 'Like snow or rain, over the first colour', way: true },
      { id: 'sparkle', name: 'Sparkle', about: 'The first colour, with single panels lighting up' },
      { id: 'confetti', name: 'Confetti', about: 'Every panel comes and goes in its own time, in any of your colours' },
      { id: 'rocket', name: 'Fireworks', about: 'Bursts that spread to the panels around them and fade' },
      { id: 'storm', name: 'Lightning', about: 'The first colour kept dark, with sudden flashes of the others' },
      { id: 'flicker', name: 'Campfire', about: 'Like a fire, hotter at the bottom' },
      { id: 'jump', name: 'Disco', about: 'Every panel hops to another colour, no fading' },
      { id: 'heart', name: 'Heartbeat', about: 'All of it beats twice, then rests, colour by colour' },
      { id: 'breathe', name: 'Breathe', about: 'All of it slowly brighter and darker, colour by colour' },
      { id: 'fade', name: 'Melt', about: 'All of it melts from one colour into the next' },
      { id: 'paint', name: 'Paint it', about: 'Colour each panel yourself' }
    ],
    strip: [
      { id: 'paint', name: 'Paint it', about: 'Colour each part of the strip yourself', along: true, still: true },
      { id: 'run', name: 'Run along', about: 'Your colours flow along the strip, one melting into the next', along: true, way: true },
      { id: 'blocks', name: 'Blocks', about: 'Blocks of your colours march along the strip', along: true, way: true },
      { id: 'wave', name: 'Waves', about: 'Bright and dark waves of each colour roll along the strip', along: true, way: true },
      { id: 'stripes', name: 'Stripes', about: 'Narrow stripes, every light another colour', along: true, way: true },
      { id: 'beads', name: 'Beads', about: 'Single coloured lights with dark in between, like Christmas lights on the move', along: true, way: true },
      { id: 'train', name: 'Train', about: 'Long wagons of colour with a gap between them', along: true, way: true },
      { id: 'comet', name: 'Comet', about: 'Bright heads with a tail race along the dark strip', along: true, way: true },
      { id: 'bands', name: 'Side by side', about: 'Your colours next to each other along the strip, standing still', along: true, still: true },
      { id: 'fade', name: 'Melt', about: 'One colour melts into the next' },
      { id: 'jump', name: 'Jump', about: 'Straight to the next colour, no fading' },
      { id: 'breathe', name: 'Breathe', about: 'Each colour comes up slowly and goes down again' },
      { id: 'flash', name: 'Flash', about: 'Each colour flashes, then fades away' },
      { id: 'heart', name: 'Heartbeat', about: 'Two quick beats of a colour, then a rest' },
      { id: 'sparkle', name: 'Twinkle', about: 'The first colour, with the others lighting up now and then' },
      { id: 'flicker', name: 'Flicker', about: 'Like a candle or a fire, never the same' },
      { id: 'storm', name: 'Lightning', about: 'The first colour kept dark, with sudden flashes of the others' },
      { id: 'dawn', name: 'Sunrise', about: 'Starts almost dark and grows brighter through your colours, then begins again' },
      { id: 'siren', name: 'Siren', about: 'Two colours at a time, back and forth, quickly' },
      { id: 'mix', name: 'Surprise', about: 'Any of your colours next, at any brightness' }
    ]
  };
  var MAX = 8, PARTS = 16; // a strip takes sixteen colours along its length (TP-Link's own effects have that many)
  function movesFor(kind, layout) { return MOVES[kind].filter(function (m) { return !m.on || m.on === layout; }); }
  function moveOf(e) { return MOVES[e.for === 'panels' ? 'panels' : 'strip'].filter(function (m) { return m.id === e.move; })[0] || null; }
  function rgb(hex) { var n = parseInt(String(hex).replace('#', ''), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function hex(c) { return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(''); }
  function mix(a, b, t) { t = Math.max(0, Math.min(1, t)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function dim(c, v) { return [c[0] * v, c[1] * v, c[2] * v]; }
  function mod(a, n) { return ((a % n) + n) % n; }
  // The same "random" number every time for the same two numbers.
  function dice(a, b) { var x = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return x - Math.floor(x); }
  // Far apart on the colour wheel: halfway between them is a grey that looks creamy on a strip, so a strip hops over it.
  function hue(c) { var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]), d = mx - mn; if (!d || d < mx * 0.25) return null; return 60 * (mx === c[0] ? mod((c[1] - c[2]) / d, 6) : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4); }
  function far(a, b) { var x = hue(a), y = hue(b); return x === null || y === null || Math.abs(mod(x - y + 180, 360) - 180) > 70; }

  function secsAt(speed) { return 6 * Math.pow(0.4 / 6, (Math.max(1, Math.min(10, Number(speed) || 5)) - 1) / 9); } // for one colour: 6 s at 1, 1.8 s at 5, 0.4 s at 10
  function coloursOf(e) { var cs = (e.colors || []).slice(0, MAX).map(rgb); return cs.length ? cs : [[255, 160, 60]]; }

  // ---- Panels. { n: steps in one round, dt: seconds a step, hard: hops instead of fading, at: function (place, step) -> [r, g, b] } ----
  function plan(e) {
    var cs = coloursOf(e), move = e.move, dir = e.back ? -1 : 1, secs = secsAt(e.speed);
    var list = cs.length === 1 ? [cs[0], dim(cs[0], 0.15)] : cs, N = list.length, Q = 4, base = cs[0], rest = cs.length > 1 ? cs.slice(1) : [cs[0]], low = cs.length > 1 ? 0.55 : 0.12, wide = Math.min(N, 5);
    // Between the colours: stays a while on each one, then goes over to the next.
    var pal = function (v) { v = mod(v, N); var i = Math.floor(v), f = v - i; return mix(list[i], list[(i + 1) % N], f < 0.35 ? 0 : (f - 0.35) / 0.65); };
    // Where a panel is on the way from the first to the last.
    var step = function (p) { var a = Math.min.apply(null, p.at && p.at.length ? p.at : [0]); return dir > 0 ? a : (p.n || 1) - 1 - a; };
    if (move === 'flow') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.x + 1) / 2 * wide * 0.8); } };
    if (move === 'spin') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.spin || 1) * (p.turn || 0) * N); } };
    if (move === 'burst') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * Math.sqrt(p.x * p.x + p.y * p.y) * wide * 0.55); } };
    if (move === 'rise') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.y + 1) / 2 * wide * 0.7); } };
    if (move === 'wheel') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * Math.atan2(p.x, p.y) / (2 * Math.PI) * N); } };
    if (move === 'swap') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q + (p.odd ? 1 : 0)); } };
    if (move === 'heart') return { n: cs.length * 8, dt: Math.max(0.1, secs / 8), at: function (p, s) { return dim(cs[Math.floor(s / 8) % cs.length], [1, 0.25, 1, 0.3, 0.1, 0.06, 0.06, 0.06][s % 8]); } };
    if (move === 'snake') return { n: 0, each: 1, dt: Math.max(0.1, secs / 6), at: function (p, s) { // as long as two thirds of the way
      var len = p.n || 1, seg = Math.max(1, Math.floor(len * 0.65 / cs.length)), best = cs.length * seg, back;
      (p.at || []).forEach(function (a) { back = mod(s - (dir > 0 ? a : len - 1 - a), len); if (back < best) best = back; });
      return best < cs.length * seg ? dim(cs[Math.floor(best / seg)], best % seg ? 0.75 : 1) : dim(cs[0], 0.03);
    } };
    if (move === 'wipe') return { n: 0, each: N, dt: Math.max(0.1, secs / 6), at: function (p, s) { var len = p.n || 1, r = Math.floor(s / len); return list[step(p) <= s % len ? r % N : mod(r - 1, N)]; } };
    if (move === 'fill') return { n: 0, each: cs.length * 2, dt: Math.max(0.1, secs / 6), at: function (p, s) {
      var len = p.n || 1, r = Math.floor(s / len), lit = r % 2 ? step(p) > s % len : step(p) <= s % len, c = cs[Math.floor(r / 2) % cs.length];
      return lit ? c : dim(c, 0.04);
    } };
    if (move === 'scan') return { n: 16 * cs.length, dt: Math.max(0.1, secs / 6), at: function (p, s) { // eight steps over, eight back
      var i = s % 8, over = Math.floor(s / 8), x = (over % 2 ? 7 - i : i) / 7 * 2 - 1, far = Math.abs(p.x - x);
      return dim(cs[over % cs.length], Math.max(0.05, 1 - far * 1.5));
    } };
    if (move === 'rocket') return { n: 36, dt: Math.max(0.1, secs / 8), at: function (p, s) {
      var len = p.n || 1, best = 0, c = 0;
      for (var j = 0; j < 4; j++) {
        var from = Math.floor(dice(j, 5) * len), far = Math.min.apply(null, (p.at && p.at.length ? p.at : [0]).map(function (a) { return Math.abs(a - from); })), v = far > 3 ? 0 : ([0.8, 1, 0.55, 0.28, 0.1][mod(s - j * 9 - far, 36)] || 0) * (1 - far * 0.2);
        if (v > best) { best = v; c = j; }
      }
      return mix(dim(cs[c % cs.length], 0.03 + best * 0.97), [255, 255, 255], best >= 1 ? 0.3 : 0);
    } };
    if (move === 'storm') return { n: 60, dt: Math.max(0.1, secs / 14), at: function (p, s) { // five flashes a round, each over some of the panels, most of them double
      for (var j = 0; j < 5; j++) { var v = [1, 0.15, 0.85, 0.35, 0.12][mod(s - j * 12 - Math.floor(dice(j, 7) * 7), 60)]; if (v && dice(p.i, j + 20) < 0.6) return mix(dim(base, 0.12), rest[j % rest.length], v); }
      return dim(base, 0.12);
    } };
    // ---- For rings: leaf = a hexagon of a ring (k: its place in it), candle = the small one in the middle, link = one between two rings
    var ringOf = function (p) { return p.ring || 0; }, cog = function (p) { return dir * (p.spin || 1); };
    if (move === 'orbit') return { n: 6, dt: Math.max(0.1, secs / 4), at: function (p, s) {
      var c = cs[ringOf(p) % cs.length];
      if (p.role !== 'leaf') return p.role === 'candle' ? dim(cs[(ringOf(p) + 1) % cs.length], 0.55) : dim(c, 0.1);
      var back = mod(cog(p) * (s - cog(p) * p.k), 6); return back === 0 ? mix(c, [255, 255, 255], 0.25) : dim(c, back === 1 ? 0.5 : back === 2 ? 0.25 : 0.12);
    } };
    if (move === 'halves') return { n: 6, dt: Math.max(0.1, secs / 4), at: function (p, s) {
      var a = list[ringOf(p) % N], b = list[(ringOf(p) + 1) % N];
      return p.role === 'leaf' ? (mod(p.k - cog(p) * s, 6) < 3 ? a : b) : dim(p.role === 'candle' ? b : a, 0.35);
    } };
    if (move === 'pass') return { n: N * Q, dt: secs / Q, at: function (p, s) { var c = pal(s / Q - dir * ringOf(p) + (p.role === 'candle' ? 1 : 0)); return p.role === 'link' ? dim(c, 0.35) : c; } };
    if (move === 'bloom') return { n: 12 * cs.length, dt: Math.max(0.1, secs / 6), at: function (p, s) {
      var i = Math.floor(s / 12), age = s % 12 - (p.role === 'candle' ? 0 : p.role === 'leaf' ? 1 + Math.floor((p.k || 0) / 2) : 5), v = age < 0 ? 0 : [0.6, 1, 1, 1, 0.9, 0.7, 0.4, 0.15][age] || 0.03;
      return dim(cs[(i + ringOf(p) + (p.role === 'candle' ? 1 : 0)) % cs.length], Math.max(0.03, v));
    } };
    if (move === 'fairy') return { n: 24, dt: secs / 4, at: function (p, s) {
      if (p.role === 'leaf') return dim(base, 0.3 + 0.14 * Math.sin(2 * Math.PI * (s / 12 + ringOf(p) / 4)));
      var v = [1, 0.5, 0.15][mod(s - Math.floor(dice(p.i, 3) * 24), 8)] || 0.06; return dim(rest[p.i % rest.length], v);
    } };
    if (move === 'clock') return { n: 14 * N, dt: Math.max(0.1, secs / 6), at: function (p, s) { // six panels on, six off
      var t = s % 14, c = list[(Math.floor(s / 14) + ringOf(p)) % N], k = dir > 0 ? p.k || 0 : 5 - (p.k || 0);
      if (p.role !== 'leaf') return dim(c, p.role === 'candle' ? 0.7 : 0.15);
      return t < 7 ? (k < t ? c : dim(c, 0.05)) : k >= t - 7 ? c : dim(c, 0.05);
    } };
    if (move === 'prop') return { n: 3 * N, dt: Math.max(0.1, secs / 5), at: function (p, s) {
      var c = list[(Math.floor(s / 3) + ringOf(p)) % N]; if (p.role !== 'leaf') return dim(c, p.role === 'candle' ? 1 : 0.08);
      return dim(c, [1, 0.3, 0.06][mod(cog(p) * (s - cog(p) * p.k), 3)]);
    } };
    if (move === 'eyes') return { n: 4 * cs.length, dt: secs / 3, at: function (p, s) {
      var i = Math.floor(s / 4), v = [1, 0.7, 0.08, 0.5][s % 4], w = [0.08, 0.5, 1, 0.7][s % 4];
      return p.role === 'leaf' ? dim(cs[(i + ringOf(p)) % cs.length], v) : dim(cs[(i + ringOf(p) + 1) % cs.length], w);
    } };
    if (move === 'sides') return { n: 4 * cs.length, dt: secs / 4, at: function (p, s) { var t = mod(s - (p.x > 0 ? 2 : 0), 4 * cs.length); return dim(cs[Math.floor(t / 4)], [1, 0.8, 0.08, 0.05][t % 4]); } };
    if (move === 'slant') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.x + p.y + 2) / 4 * wide * 0.9); } };
    if (move === 'tide') return { n: 12 * cs.length, dt: Math.max(0.1, secs / 5), at: function (p, s) { var i = Math.floor(s / 12) % cs.length, f = s % 12 / 12; return dim(mix(cs[i], cs[(i + 1) % cs.length], f), 0.08 + 0.92 * Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * (s / 12 - dir * (p.x + 1) * 0.35)), 1.5)); } };
    if (move === 'confetti') return { n: 24, dt: Math.max(0.1, secs / 4), at: function (p, s) {
      var t = mod(s - Math.floor(dice(p.i, 41) * 24), 24), j = Math.floor(t / 8); return dim(cs[Math.floor(dice(p.i * 3 + j, 42) * cs.length)], [0.3, 1, 1, 0.8, 0.5, 0.25, 0.08, 0.05][t % 8]);
    } };
    // ---- For a zigzag: a = how far a panel is from its start
    if (move === 'bounce') return { n: 0, each: cs.length % 2 ? cs.length * 2 : cs.length, dt: Math.max(0.1, secs / 8), at: function (p, s) {
      var len = p.n || 1, a = step(p), best = 0, col = cs[0], lens = len * (cs.length % 2 ? cs.length * 2 : cs.length);
      for (var j = 3; j >= 0; j--) { var x = mod(s - j, lens), r = Math.floor(x / len), at = r % 2 ? len - 1 - x % len : x % len; if (at === a) { best = [1, 0.45, 0.2, 0.08][j]; col = cs[r % cs.length]; } }
      return dim(col, Math.max(0.03, best));
    } };
    if (move === 'meet') return { n: 0, each: cs.length, dt: Math.max(0.1, secs / 6), at: function (p, s) {
      var len = p.n || 1, a = step(p), left = a < len / 2, d = Math.min(a, len - 1 - a), half = Math.ceil(len / 2), r = Math.floor(s / len), b = s % len, c = cs[(r + (left ? 0 : 1)) % cs.length];
      if (b < half) return dim(c, [1, 0.4, 0.15][b - d] || 0.03);
      var out = b - half - (half - 1 - d), v = [1, 0.5, 0.2][out] || 0.03; // the flash, back out to the ends
      return mix(dim(c, v), [255, 255, 255], out === 0 ? 0.5 : 0);
    } };
    if (move === 'open') return { n: 0, each: N, dt: Math.max(0.1, secs / 6), at: function (p, s) { var len = p.n || 1, r = Math.floor(s / len); return list[Math.abs(step(p) - (len - 1) / 2) <= s % len ? r % N : mod(r - 1, N)]; } };
    if (move === 'mirror') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * Math.abs((p.turn || 0) - ((p.n || 1) - 1) / 2 / (p.n || 1)) * 2 * Math.min(N, 3)); } };
    if (move === 'pairs') return { len: function (p) { return Math.ceil((p.n || 1) / 2) * 2 * cs.length; }, dt: Math.max(0.1, secs / 5), at: function (p, s) {
      var many = Math.ceil((p.n || 1) / 2), me = Math.floor(step(p) / 2), back = mod(Math.floor(s / 2) - me, many), c = cs[mod(Math.floor((Math.floor(s / 2) - back) / many), cs.length)];
      return back === 0 ? c : dim(c, back === 1 ? 0.35 : 0.04);
    } };
    if (move === 'worm') return { len: function (p) { return (p.n || 1) * 3 * cs.length; }, dt: Math.max(0.1, secs / 7), at: function (p, s) { // the head goes two on, then the tail follows
      var len = p.n || 1, all = len * 3 * cs.length, u = Math.floor(s / 6), t = s % 6, tail = u * 2 + Math.max(0, t - 3) * 2 / 3, head = u * 2 + 1 + Math.min(3, t) * 2 / 3 + (t > 3 ? 0 : 0), a = step(p), lit = 0;
      [0, len].forEach(function (o) { var x = a + o, h = mod(head, len), l = head - tail; if (x <= h + len && x >= h + len - l) lit = Math.max(lit, x > h + len - 1 ? 1 : 0.6); if (x <= h && x >= h - l) lit = Math.max(lit, x > h - 1 ? 1 : 0.6); });
      return lit ? dim(cs[Math.floor(s / (all / cs.length)) % cs.length], lit) : dim(base, 0.03);
    } };
    if (move === 'flip') return { n: 4 * cs.length, dt: secs / 4, at: function (p, s) { return dim(cs[Math.floor(mod(s - (p.odd ? 2 : 0), 4 * cs.length) / 4)], [1, 0.8, 0.08, 0.05][mod(s - (p.odd ? 2 : 0), 4)]); } };
    if (move === 'rows') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.y > 0 ? 1 : -1) * (p.x + 1) / 2 * Math.min(N, 3) + (p.y > 0 ? 0 : 1)); } };
    if (move === 'stack') return { len: function (p) { var n = Math.min(12, p.n || 1); return n * (n + 1) / 2 + 6; }, dt: Math.max(0.1, secs / 10), at: function (p, s) {
      var len = p.n || 1, n = Math.min(12, len), a = Math.floor(step(p) * n / len); // more panels than twelve go together
      for (var i = 0; i < n; i++) { var run = n - i, home = n - 1 - i; if (s < run) return a === s ? cs[i % cs.length] : a > home ? cs[(n - 1 - a) % cs.length] : dim(base, 0.03); s -= run; }
      return s < 4 ? cs[(n - 1 - a) % cs.length] : dim(base, 0.03);
    } };
    if (move === 'breathe') return { n: cs.length * 4, dt: secs / 2, at: function (p, s) { return dim(cs[Math.floor(s / 4) % cs.length], [0.06, 0.6, 1, 0.6][s % 4]); } };
    if (move === 'jump') return { n: cs.length < 2 ? 2 : N * 2, dt: secs, hard: true, at: function (p, s) { return list[mod(Math.floor(s) + p.i * 5 + Math.floor(dice(p.i, 3) * N), N)]; } };
    if (move === 'chase') {
      var tail = [1, 0.6, 0.32, 0.14, 0.05];
      return { n: 0, each: cs.length, dt: Math.max(0.1, secs / 6), at: function (p, s) { // one round for every colour
        var len = p.n || 1, best = tail.length, c = 0;
        (p.at || []).forEach(function (a) { var back = mod(s, len) - (dir > 0 ? a : len - 1 - a), was = back < 0; if (was) back += len; if (back < best) { best = back; c = mod(Math.floor(s / len) - (was ? 1 : 0), cs.length); } });
        return best < tail.length ? mix(dim(cs[c], tail[best]), [255, 255, 255], best ? 0 : 0.25) : dim(cs[0], 0.03);
      } };
    }
    if (move === 'sparkle' || move === 'fall') {
      var fall = move === 'fall', len = fall ? 40 : 24, glow = fall ? [1, 0.6, 0.3, 0.12] : [0.5, 1, 0.55];
      return { n: len, dt: secs / (fall ? 6 : 3), at: function (p, s) {
        var x = fall ? Math.round((p.x + 1) * 4) + 5 : p.i, down = fall ? Math.round((1 - dir * p.y) * 7) : 0, best = 0, col = base;
        for (var j = 0; j < 2; j++) {
          var from = fall ? Math.floor(dice(x, 1) * 20) + j * (17 + Math.floor(dice(x, 2) * 6)) : Math.floor(dice(x, j + 1) * 24), v = glow[mod(s - from - down, len)] || 0;
          if (v > best) { best = v; col = rest[Math.floor(dice(x, j + 9) * rest.length)]; }
        }
        return mix(dim(base, low), col, best);
      } };
    }
    if (move === 'flicker') return { n: 16, dt: Math.max(0.1, secs / 6), at: function (p, s) { return dim(cs[Math.min(cs.length - 1, Math.floor(dice(p.i + 11, s) * cs.length))], Math.max(0.12, 1 - 0.35 * (p.y + 1) / 2 - dice(p.i, s) * 0.6)); } };
    if (move === 'paint') { var map = e.panels || {}; return { n: 1, dt: 1, at: function (p) { return map[p.id] ? rgb(map[p.id]) : [6, 6, 12]; } }; }
    return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q); } }; // melt
  }
  function steps(P, p) { return P.len ? P.len(p) : P.n || (p.n || 1) * P.each; }
  // The colour of a panel at so many seconds, moving smoothly from step to step.
  function colour(P, p, t) { var n = steps(P, p), s = mod(t / P.dt, n), i = Math.floor(s); return P.hard ? P.at(p, i) : mix(P.at(p, i), P.at(p, (i + 1) % n), s - i); }
  // For Nanoleaf: every panel's frames [colour, tenths of a second to get there], all rounds equally long.
  function frames(e, places) {
    var P = plan(e), t = Math.max(1, Math.round(P.dt * 10));
    return places.map(function (p) {
      var out = [], n = steps(P, p), add = function (c, d) { // a long stretch of one colour is one frame
        c = c.map(Math.round); var a = out[out.length - 1], b = out[out.length - 2];
        if (a && b && String(a[0]) === String(c) && String(b[0]) === String(c)) a[1] += d; else out.push([c, d]);
      };
      for (var s = 0; s < n; s++) { var c = P.at(p, s); if (P.hard && t > 1) { add(c, 1); add(c, t - 1); } else add(c, t); }
      return out;
    });
  }

  // ---- Along a strip that shows different colours next to each other. { list: the colours in a row, step: ms to move on by one, wide: how many lights a colour
  // takes, melting into the next when that's more than one, back, still }; null for a movement of the whole strip. ----
  function along(e) {
    var m = MOVES.strip.filter(function (x) { return x.id === e.move && x.along; })[0]; if (!m) return null;
    var secs = secsAt(e.speed), cs = coloursOf(e).map(function (c, i) { return dim(c, Math.max(5, Math.min(100, (e.bright || [])[i] || 100)) / 100); }), list = [], ms = function (s) { return Math.round(Math.max(100, Math.min(3000, s * 1000))); };
    if (e.move === 'paint') { var map = e.panels || {}, k; for (k = 0; k < PARTS; k++) list.push(map[k] ? rgb(map[k]) : [0, 0, 0]); return { list: list, step: 0, wide: 1, back: false, still: true }; }
    if (e.move === 'bands') return { list: cs, step: 0, wide: 1, back: false, still: true };
    if (e.move === 'run') { if (cs.length < 2) cs.push(dim(cs[0], 0.12)); while (list.length < 4) list = list.concat(cs); return { list: list, step: ms(secs / 2), wide: 5, back: !!e.back }; }
    if (e.move === 'blocks') { if (cs.length < 2) cs.push([0, 0, 0]); cs.forEach(function (c) { list.push(c, c, c); }); return { list: list, step: ms(secs / 4), wide: 1, back: !!e.back }; }
    var none = [0, 0, 0];
    if (e.move === 'wave') { cs.forEach(function (c) { list.push(c, dim(c, 0.08)); }); return { list: list, step: ms(secs / 2), wide: 4, back: !!e.back }; }
    if (e.move === 'stripes') { if (cs.length < 2) cs.push(none); while (list.length < 6) list = list.concat(cs); return { list: list, step: ms(secs / 3), wide: 1, back: !!e.back }; }
    if (e.move === 'beads') { cs.forEach(function (c) { list.push(c, none, none); }); return { list: list, step: ms(secs / 4), wide: 1, back: !!e.back }; }
    if (e.move === 'train') { cs.forEach(function (c) { list.push(c, c, c, c, none); }); return { list: list, step: ms(secs / 5), wide: 1, back: !!e.back }; }
    cs.forEach(function (c) { list.push(c, dim(c, 0.45), dim(c, 0.18), dim(c, 0.06), [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]); });
    return { list: list, step: ms(secs / 8), wide: 1, back: !!e.back };
  }
  // The colours of so many lights along it, at so many seconds.
  function strand(run, lights, t) {
    var out = [], N = run.list.length, on = run.still ? 0 : t * 1000 / run.step;
    if (run.wide <= 1) on = Math.floor(on);
    for (var i = 0; i < lights; i++) {
      if (run.still) { out.push(run.list[Math.min(N - 1, Math.floor(i / lights * N))]); continue; }
      var v = mod((run.back ? lights - 1 - i : i) / run.wide - on, N), n = Math.floor(v); // the first one of the list goes in front
      out.push(run.wide > 1 ? mix(run.list[n], run.list[(n + 1) % N], v - n) : run.list[n]);
    }
    return out;
  }

  // ---- A light of one colour. { every: ms from one colour to the next, at: function (seconds, how many before) -> { color: at its fullest, level: 0-100 } } ----
  // A strip takes a new colour about twice a second, and softens each change a little itself.
  var NEAREST = { orbit: 'fade', halves: 'jump', pass: 'fade', bloom: 'breathe', fairy: 'sparkle', bounce: 'flash', meet: 'flash', open: 'jump', flip: 'jump', rows: 'fade', stack: 'jump', flow: 'fade', rise: 'fade', spin: 'fade', wheel: 'fade', burst: 'flash', chase: 'flash', snake: 'jump', wipe: 'jump', fill: 'breathe', scan: 'flash', swap: 'jump', fall: 'sparkle', rocket: 'flash', paint: 'fade',
    clock: 'jump', prop: 'jump', eyes: 'jump', mirror: 'fade', pairs: 'flash', worm: 'jump', slant: 'fade', sides: 'jump', tide: 'breathe', confetti: 'mix', wave: 'breathe', stripes: 'jump', beads: 'flash', train: 'jump',
    run: 'fade', blocks: 'jump', comet: 'flash', bands: 'fade' }; // one for panels or along a strip, on a light that can't
  function single(e) {
    var move = NEAREST[e.move] || e.move, cs = coloursOf(e), secs = Math.max(secsAt(e.speed), 0.6), ms = function (s) { return Math.max(600, Math.min(6000, Math.round(s * 1000))); }, r = Math.random, N = cs.length;
    var look = function (i, v) { return { c: cs[i], v: v * Math.max(5, Math.min(100, (e.bright || [])[i] || 100)) }; };
    var out = function (x) { var top = Math.max(x.c[0], x.c[1], x.c[2]); return top < 3 ? { color: '#ffffff', level: 1 } : { color: hex(dim(x.c, 255 / top)), level: Math.max(1, Math.min(100, Math.round(x.v * top / 255))) }; };
    var beats = function (each, list) { return { every: ms(each), at: function (t, n) { n = n || 0; return out(look(Math.floor(n / list.length) % N, list[n % list.length])); } }; };
    if (move === 'jump') return N < 2 ? beats(secs, [1, 0.15]) : beats(secs, [1]);
    if (move === 'flash') return beats(secs / 3, [1, 0.45, 0.16, 0.05]);
    if (move === 'heart') return beats(secs / 3, [1, 0.3, 1, 0.12, 0.06, 0.06]);
    if (move === 'breathe') return { every: 600, at: function (t) { var p = t / (secs * 1.6), i = Math.floor(p) % N, f = p - Math.floor(p); return out(look(i, 0.05 + 0.95 * Math.pow(Math.sin(Math.PI * f), 1.4))); } };
    if (move === 'flicker') return { every: ms(secs / 3), at: function () { return out(look(Math.floor(r() * N), 0.35 + 0.65 * r())); } };
    if (move === 'siren') return { every: 600, at: function (t, n) { n = n || 0; var i = Math.floor(n / 8) * 2; return out(N < 2 ? look(0, n % 2 ? 0.1 : 1) : look((i + n % 2) % N, 1)); } };
    if (move === 'dawn') return { every: 700, at: function (t) { var f = t / (secs * 6) % 1, p = Math.min(N - 1, f * N), i = Math.floor(p), j = Math.min(N - 1, i + 1), g = p - i; return out({ c: far(cs[i], cs[j]) ? cs[g < 0.5 ? i : j] : mix(cs[i], cs[j], g), v: (0.03 + 0.97 * f) * look(i, 1).v }); } };
    if (move === 'mix') return { every: ms(secs), at: function () { return out(look(Math.floor(r() * N), 0.2 + 0.8 * r())); } };
    if (move === 'sparkle' || move === 'storm') {
      var storm = move === 'storm', on = 0;
      return { every: ms(secs / 3), at: function (t, n) { // never two lit in a row; the storm's flashes sometimes come double
        if (n && on < 1 && r() < (storm ? 0.22 : 0.4)) on = storm && r() < 0.5 ? 2 : 1; else on = on - 1;
        return out(on > 0 ? look(N > 1 ? 1 + Math.floor(r() * (N - 1)) : 0, 1) : look(0, storm ? 0.1 : N > 1 ? 0.6 : 0.2));
      } };
    }
    // Melt: stays on each colour, then goes over to the next. Halfway between two that are far apart is a pale cream on a strip: those hop.
    return { every: ms(Math.min(1, secs / 3)), at: function (t) {
      if (N < 2) return out(look(0, 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(Math.PI * t / secs))));
      var p = t / secs, i = Math.floor(p) % N, j = (i + 1) % N, f = Math.max(0, (p - Math.floor(p) - 0.4) / 0.6), a = look(i, 1), b = look(j, 1);
      return out(far(a.c, b.c) ? (f < 0.5 ? a : b) : { c: mix(a.c, b.c, f), v: a.v + (b.v - a.v) * f });
    } };
  }
  root.HubEffects = { MOVES: MOVES, MAX: MAX, PARTS: PARTS, dim: dim, moveOf: moveOf, movesFor: movesFor, plan: plan, along: along, strand: strand, colour: colour, frames: frames, single: single, rgb: rgb, hex: hex, mix: mix };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HubEffects;
})(typeof window !== 'undefined' ? window : {});
