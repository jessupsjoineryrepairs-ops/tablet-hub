// Effects people build themselves (public/maker.js, core/myfx.js): how each movement looks at any moment. The same file runs in the browser for the
// picture that moves on the screen, and in the hub for the lights, so what you see is what they play. There are two kinds, as the lights are nothing alike:
//   for: 'panels' = Nanoleaf, a colour for every panel. { name, move, colors: ['#rrggbb', …], speed: 1-10, back: true = the other way round,
//        panels: { panel id: '#rrggbb' } for "paint", and `then`: what the painted ones do }
//   for: 'strip' = a Tapo strip, or any light that is one colour all over. { name, move, colors, bright: [how bright each colour is, 5-100], speed, back }
//        panels: { part 0-15: '#rrggbb' } for "paint". The movements marked `along` put different colours along it, for strips that can; the others change the whole strip at once.
// Both also have size: 1-5 (3 = as it was made; what it stands for is the movement's `dial`) and glow: 0-60, how bright the dark parts stay (for one that is `dark`).
// Extras: top = something that lies on top of the movement (TOPS), topColor its colour (white), topMuch: 1-5 how often or how strong; shots = more painted
// pictures after the first one ("paint"), shown one after the other; crisp = colours with hard edges, no melting; and for panels: turns = the rings do it one
// after the other, mirror = both halves of a zigzag the same.
// A place: one panel as core/panels.js roles() describes it, with `at` (when a chase comes past it, sometimes more than once a round), `n` (how long that round
// is), `turn` (0-1, where it is on the way round), `odd` (every other panel), `gx`, `gy` (from the middle, counted in panels) and `ex`, `ey` (how far the outermost are).
(function (root) {
  'use strict';
  // group: where the Lab shows it. dial: what `size` changes. dark: has dark parts, that can be kept glowing. way: can go the other way round.
  var MOVES = {
    // on: 'rings' = hexagons in rings with small triangles in and between them, 'row' = panels in one long zigzag; the others suit any.
    panels: [
      { id: 'orbit', name: 'Planets', about: 'A bright panel circles every ring, each ring in its own colour', way: true, on: 'rings', dark: true },
      { id: 'atom', name: 'Atoms', about: 'Two lights race round every ring in opposite directions, and the middle sparks when they pass', way: true, on: 'rings', dark: true },
      { id: 'kaleido', name: 'Kaleidoscope', about: 'Every ring is a star that keeps folding into the next colours', on: 'rings' },
      { id: 'wash', name: 'Washing machine', about: 'The rings turn one way, slow down, and turn back again', way: true, on: 'rings' },
      { id: 'spiral', name: 'Whirlpool', about: 'Your colours spiral round the whole wall and into the middle', way: true, on: 'rings', dial: 'Width' },
      { id: 'beam', name: 'Lighthouse', about: 'A beam sweeps round the whole wall, a new colour every round', way: true, on: 'rings', dial: 'Tail', dark: true },
      { id: 'roulette', name: 'Roulette', about: 'A light races round each ring, slows down, stops, and the winner blinks', way: true, on: 'rings', dark: true },
      { id: 'eq', name: 'Music bars', about: 'Columns jump up and down like the bars on a stereo', on: 'rings', dark: true },
      { id: 'halves', name: 'Half moons', about: 'Every ring is half one colour and half another, and turns like a cog', way: true, on: 'rings' },
      { id: 'pass', name: 'Ring to ring', about: 'Each ring has its own colour and hands it on to the next one', way: true, on: 'rings' },
      { id: 'bloom', name: 'Bloom', about: 'Every ring opens like a flower, from the small triangle in the middle', on: 'rings', dark: true },
      { id: 'fairy', name: 'Fairy lights', about: 'The rings glow softly while the small triangles twinkle', on: 'rings' },
      { id: 'clock', name: 'Clock', about: 'Every ring fills up like a clock, then empties again', way: true, on: 'rings', dark: true },
      { id: 'prop', name: 'Propeller', about: 'Two bright panels opposite each other whirl round every ring', way: true, on: 'rings', dark: true },
      { id: 'eyes', name: 'Eyes', about: 'The small triangles and the rings around them light up in turn', on: 'rings', dark: true },
      { id: 'bounce', name: 'Bounce', about: 'A ball of light runs down the zigzag and back again', on: 'row', dark: true },
      { id: 'pendulum', name: 'Pendulum', about: 'A soft light swings from end to end, slowing down at each side', on: 'row', dial: 'Size', dark: true },
      { id: 'juggle', name: 'Juggler', about: 'Balls of light weave in and out of each other, mixing where they meet', on: 'row', dial: 'How many', from: 2, dark: true },
      { id: 'slide', name: 'Water slide', about: 'Light shoots down the zigzag and splashes at the bottom', way: true, on: 'row', dial: 'Tail', dark: true },
      { id: 'twist', name: 'Twist', about: 'Two ribbons wind round each other, one on the triangles up, one on the ones down', way: true, on: 'row', dark: true },
      { id: 'wings', name: 'Wings', about: 'Opens and folds from the middle like a butterfly', on: 'row', dark: true },
      { id: 'beat', name: 'Beat meter', about: 'Jumps out from the middle on every beat and drops back', way: true, on: 'row', dark: true },
      { id: 'piano', name: 'Piano', about: 'Somebody plays a tune on the triangles, every key its own colour', on: 'row', dark: true },
      { id: 'zip', name: 'Zip', about: 'The triangles close like a zip: one side on the way there, the other on the way back', way: true, on: 'row' },
      { id: 'cross', name: 'Crossing', about: 'Two lights start at both ends, flash as they pass and race on', on: 'row', dial: 'Tail', dark: true },
      { id: 'meet', name: 'Crash', about: 'Two lights race in from both ends and flash where they meet', on: 'row', dark: true },
      { id: 'open', name: 'Curtain', about: 'Each new colour opens from the middle to both ends', on: 'row' },
      { id: 'flip', name: 'Up and down', about: 'The triangles that point up and the ones that point down take turns', on: 'row', dark: true },
      { id: 'rows', name: 'Two lanes', about: 'The top row runs one way and the bottom row the other', way: true, on: 'row' },
      { id: 'stack', name: 'Stack up', about: 'Panels slide in one by one and pile up at the end', way: true, on: 'row', dark: true },
      { id: 'mirror', name: 'Mirror', about: 'Both halves the same, with colours running out from the middle', way: true, on: 'row' },
      { id: 'pairs', name: 'Diamonds', about: 'Two triangles together make a diamond, and the diamonds light up one after the other', way: true, on: 'row', dark: true },
      { id: 'worm', name: 'Caterpillar', about: 'It stretches out, then pulls its tail in, all the way along', way: true, on: 'row', dark: true },
      { id: 'glow', name: 'Soft glow', about: 'Your colours side by side, every panel gently breathing in its own time', group: 'calm' },
      { id: 'silk', name: 'Silk', about: 'Your colours swirl through each other, very smooth, never the same way twice', group: 'calm', dial: 'Width' },
      { id: 'flow', name: 'Flow', about: 'The colours drift across the wall', way: true, group: 'calm', dial: 'Width' },
      { id: 'rise', name: 'Rise', about: 'The colours climb from the bottom to the top', way: true, group: 'calm', dial: 'Width' },
      { id: 'slant', name: 'Slant', about: 'The colours drift from corner to corner', way: true, group: 'calm', dial: 'Width' },
      { id: 'burst', name: 'Ripple', about: 'Colours spread out from the middle', way: true, group: 'calm', dial: 'Width' },
      { id: 'candle', name: 'Candlelight', about: 'A quiet, warm flicker, like a room full of candles', group: 'calm' },
      { id: 'swap', name: 'Swap', about: 'Panels next to each other have different colours, and swap them', group: 'calm' },
      { id: 'breathe', name: 'Breathe', about: 'All of it slowly brighter and darker, colour by colour', group: 'calm', dark: true },
      { id: 'fade', name: 'Melt', about: 'All of it melts from one colour into the next', group: 'calm' },
      { id: 'aurora', name: 'Northern lights', about: 'Curtains of light wave over the wall, changing colour from bottom to top', group: 'nature', dial: 'Width', dark: true },
      { id: 'sea', name: 'Ocean', about: 'Waves roll over each other, with light on their tops', way: true, group: 'nature', dial: 'Width', dark: true },
      { id: 'lava', name: 'Lava lamp', about: 'Big soft blobs rise and sink, and melt together', group: 'nature', dial: 'Size', dark: true },
      { id: 'drops', name: 'Raindrops', about: 'Drops land here and there, and rings run out from each one', group: 'nature', dial: 'How many', dark: true },
      { id: 'meteor', name: 'Shooting stars', about: 'Stars with a long tail shoot over a night sky', way: true, group: 'nature', dial: 'Tail', dark: true },
      { id: 'glowfly', name: 'Fireflies', about: 'Little lights float around in the dark, coming and going', group: 'nature', dial: 'How many', dark: true },
      { id: 'fall', name: 'Fall', about: 'Like snow or rain, over the first colour', way: true, group: 'nature' },
      { id: 'flicker', name: 'Campfire', about: 'Like a fire, hotter at the bottom', group: 'nature' },
      { id: 'storm', name: 'Lightning', about: 'The first colour kept dark, with sudden flashes of the others', group: 'nature', dark: true },
      { id: 'tide', name: 'Tide', about: 'Light rolls in over the wall and out again, with the colours changing slowly', way: true, group: 'nature', dark: true },
      { id: 'shock', name: 'Shockwave', about: 'A flash in the middle, and a bright wave rushes out over the wall', group: 'lively', dial: 'Tail', dark: true },
      { id: 'marquee', name: 'Broadway', about: 'Every third panel lit, running on and on like the lights round a theatre sign', way: true, group: 'lively', dark: true },
      { id: 'spin', name: 'Spin', about: 'The colours go round and round the panels', way: true, group: 'lively' },
      { id: 'wheel', name: 'Pinwheel', about: 'The colours turn round the middle of the wall', way: true, group: 'lively' },
      { id: 'chase', name: 'Chase', about: 'A bright light with a tail runs from panel to panel', way: true, group: 'lively', dial: 'Tail', dark: true },
      { id: 'snake', name: 'Snake', about: 'A long snake of all your colours crawls from panel to panel', way: true, group: 'lively', dial: 'Length', dark: true },
      { id: 'wipe', name: 'Dominoes', about: 'Each new colour tips over the old one, panel by panel', way: true, group: 'lively' },
      { id: 'fill', name: 'Fill up', about: 'The panels light up one by one, then go out one by one', way: true, group: 'lively', dark: true },
      { id: 'scan', name: 'Back and forth', about: 'A beam sweeps from side to side, a new colour each time', group: 'lively', dial: 'Width', dark: true },
      { id: 'sides', name: 'Left and right', about: 'The left half and the right half take turns', group: 'lively', dark: true },
      { id: 'jump', name: 'Disco', about: 'Every panel hops to another colour, no fading', group: 'lively' },
      { id: 'heart', name: 'Heartbeat', about: 'All of it beats twice, then rests, colour by colour', group: 'lively', dark: true },
      { id: 'glitter', name: 'Glitter', about: 'Your colours drift by softly, with bright glints all over them', way: true, group: 'sparkle', dial: 'How many', from: 2 },
      { id: 'sparkle', name: 'Sparkle', about: 'The first colour, with single panels lighting up', group: 'sparkle' },
      { id: 'confetti', name: 'Confetti', about: 'Every panel comes and goes in its own time, in any of your colours', group: 'sparkle', dark: true },
      { id: 'rocket', name: 'Fireworks', about: 'Bursts that spread to the panels around them and fade', group: 'sparkle', dark: true },
      { id: 'paint', name: 'Paint it', about: 'Colour each panel yourself', then: ['still', 'turn', 'shimmer', 'breathe'] }
    ],
    strip: [
      { id: 'paint', name: 'Paint it', about: 'Colour each part of the strip yourself', along: true, still: true, then: ['still', 'run'] },
      { id: 'run', name: 'Run along', about: 'Your colours flow along the strip, one melting into the next', along: true, way: true, dial: 'Width' },
      { id: 'wave', name: 'Waves', about: 'Bright and dark waves of each colour roll along the strip', along: true, way: true, dial: 'Width', dark: true },
      { id: 'aurora', name: 'Northern lights', about: 'Uneven bands of light, some bright and some faint, drifting slowly by', along: true, way: true, dial: 'Width', dark: true },
      { id: 'embers', name: 'Embers', about: 'Glowing and fading spots, like the last of a fire', along: true, way: true, dial: 'Width', from: 2, dark: true },
      { id: 'fairy', name: 'Fairy lights', about: 'Single lights here and there, some bright and some faint, over a soft glow', along: true, way: true, dark: true },
      { id: 'blocks', name: 'Blocks', about: 'Blocks of your colours march along the strip', along: true, way: true, dial: 'Length' },
      { id: 'stripes', name: 'Stripes', about: 'Narrow stripes, every light another colour', along: true, way: true },
      { id: 'train', name: 'Train', about: 'Long wagons of colour with a gap between them', along: true, way: true, dial: 'Length', dark: true },
      { id: 'comet', name: 'Comet', about: 'Bright heads with a tail race along the dark strip', along: true, way: true, dark: true },
      { id: 'trail', name: 'Rocket trail', about: 'One bright head, and a long tail that cools down through all your colours', along: true, way: true, dark: true },
      { id: 'meteors', name: 'Meteor shower', about: 'Big and small ones, never evenly spaced', along: true, way: true, dark: true },
      { id: 'laser', name: 'Laser', about: 'The first colour kept low, with bright sparks of the others shooting through it', along: true, way: true, dark: true },
      { id: 'pulse', name: 'Pulse', about: 'Two quick beats run along the strip, then a rest', along: true, way: true, dark: true },
      { id: 'beads', name: 'Beads', about: 'Single coloured lights with dark in between, like Christmas lights on the move', along: true, way: true, dial: 'Gap', from: 2, dark: true },
      { id: 'marquee', name: 'Broadway', about: 'One bright, one low, running on like the lights round a theatre sign', along: true, way: true, dark: true },
      { id: 'glints', name: 'Glitter', about: 'Your colours with bright glints running through them', along: true, way: true },
      { id: 'morse', name: 'Dots and dashes', about: 'Long and short pieces of light, like a message going by', along: true, way: true, dark: true },
      { id: 'bands', name: 'Side by side', about: 'Your colours next to each other along the strip, standing still', along: true, still: true },
      { id: 'fade', name: 'Melt', about: 'One colour melts into the next' },
      { id: 'breathe', name: 'Breathe', about: 'Each colour comes up slowly and goes down again' },
      { id: 'candle', name: 'Candlelight', about: 'A quiet, warm flicker that never goes dark' },
      { id: 'tide', name: 'Tide', about: 'Slowly up and down like the sea, from one colour to the next' },
      { id: 'dawn', name: 'Sunrise', about: 'Starts almost dark and grows brighter through your colours, then begins again' },
      { id: 'dusk', name: 'Goodnight', about: 'Starts bright and sinks slowly to a faint glow, through your colours' },
      { id: 'jump', name: 'Jump', about: 'Straight to the next colour, no fading' },
      { id: 'flash', name: 'Flash', about: 'Each colour flashes, then fades away' },
      { id: 'heart', name: 'Heartbeat', about: 'Two quick beats of a colour, then a rest' },
      { id: 'sparkle', name: 'Twinkle', about: 'The first colour, with the others lighting up now and then' },
      { id: 'flicker', name: 'Flicker', about: 'Like a fire, never the same' },
      { id: 'storm', name: 'Lightning', about: 'The first colour kept dark, with sudden flashes of the others' },
      { id: 'siren', name: 'Siren', about: 'Two colours at a time, back and forth, quickly' },
      { id: 'mix', name: 'Surprise', about: 'Any of your colours next, at any brightness' }
    ]
  };
  // feel: what it's like (the Lab's chips, and the ideas it mixes). melts: its colours run into each other, and can have hard edges instead.
  var FEEL = { panels: { calm: 'kaleido wash beam halves pass bloom pendulum twist wings rows mirror', nature: 'spiral worm', lively: 'orbit atom roulette eq clock prop eyes bounce juggle slide beat piano zip cross meet open flip stack pairs', sparkle: 'fairy' },
    strip: { calm: 'run wave bands fade breathe candle tide dawn dusk', nature: 'aurora embers comet meteors flicker storm', lively: 'blocks stripes train trail laser pulse marquee morse jump flash heart siren mix', sparkle: 'fairy beads glints sparkle' } };
  var MELTS = ' flow spin burst rise slant wheel swap pass mirror rows silk wash kaleido fade glitter ';
  ['panels', 'strip'].forEach(function (k) { MOVES[k].forEach(function (m) {
    Object.keys(FEEL[k]).forEach(function (f) { if ((' ' + FEEL[k][f] + ' ').indexOf(' ' + m.id + ' ') >= 0) m.feel = f; }); m.feel = m.feel || m.group || 'calm';
    if (k === 'panels' && MELTS.indexOf(' ' + m.id + ' ') >= 0) m.melts = true;
  }); });
  // More movements, each in one piece (moves.js). near: what a light of one colour does instead, when it's one for panels or along a strip.
  var MORE = { panels: {}, strip: {} };
  function add(kind, m, make) { m.feel = m.feel || m.group || 'calm'; if (m.near) NEAREST[m.id] = NEAREST[m.id] || m.near; MOVES[kind].push(m); MORE[kind][m.id] = make; }
  // What can lie on top. on: for panels, for what runs along a strip, for a whole strip or a lamp. plain: it only makes the light brighter and darker.
  var TOPS = [
    { id: 'sparkle', name: 'Sparkles', about: 'Little flashes here and there', on: 'panels along whole' },
    { id: 'star', name: 'Shooting stars', about: 'Now and then one flies past, with a tail', on: 'panels along' },
    { id: 'wave', name: 'Wave of light', about: 'A bright wave rolls over it', on: 'panels along' },
    { id: 'snow', name: 'Snowflakes', about: 'Flakes come falling down', on: 'panels' },
    { id: 'storm', name: 'Lightning', about: 'Sudden flashes, now and then', on: 'panels whole' },
    { id: 'beat', name: 'Heartbeat', about: 'All of it beats like a heart', on: 'panels', plain: true },
    { id: 'breathe', name: 'Breathing', about: 'All of it slowly brighter and darker', on: 'panels whole', plain: true }
  ];
  var ENDLESS = ' fill chase wipe worm '; // one round of these can take minutes: too long to have all of it beat
  function topsFor(e) { var m = moveOf(e); if (!m || (e.for !== 'panels' && m.still && (e.then !== 'run' || (e.shots || []).length))) return []; var on = e.for === 'panels' ? 'panels' : m.along ? 'along' : 'whole'; return TOPS.filter(function (t) { return t.on.indexOf(on) >= 0 && !(t.plain && on === 'panels' && ENDLESS.indexOf(' ' + m.id + ' ') >= 0); }); }
  function topOf(e) { return e.top ? topsFor(e).filter(function (t) { return t.id === e.top; })[0] || null : null; }
  function muchOf(e) { return Math.max(1, Math.min(5, Math.round(Number(e.topMuch)) || 3)) - 1; }
  var MAX = 8, SHOTS = 12, PARTS = 16; // a strip takes sixteen colours along its length (TP-Link's own effects have that many)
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

  // From 10 (quick) down to -4 (hardly moving): the calm ones weren't calm enough while 1 was the slowest (27 December 2026).
  var SLOWEST = -4;
  function speedOf(v) { v = v == null || v === '' || isNaN(Number(v)) ? 5 : Number(v); return Math.max(SLOWEST, Math.min(10, v)); }
  function secsAt(speed) { return 6 * Math.pow(0.4 / 6, (speedOf(speed) - 1) / 9); } // for one colour: 27 s at -4, 11 s at -1, 6 s at 1, 1.8 s at 5, 0.4 s at 10
  function easy(e) { return Math.max(1, secsAt(e.speed) / 6); } // how many times calmer than 1 it is: what lies on top goes by that much slower too
  function coloursOf(e) { var cs = (e.colors || []).slice(0, MAX).map(rgb); return cs.length ? cs : [[255, 160, 60]]; }
  function brightOf(e, i) { return Math.max(5, Math.min(100, (e.bright || [])[i] || 100)) / 100; }
  function sizeOf(e) { return [0.5, 0.72, 1, 1.45, 2.1][Math.max(1, Math.min(5, Math.round(Number(e.size)) || 3)) - 1]; }
  // Halfway between two strong colours is a dull grey. This goes from one to the other by a deeper colour instead, a little darker on the way.
  function melt(a, b, t) {
    var c = mix(a, b, t), pale = Math.min(c[0], c[1], c[2]), had = Math.min(a[0], a[1], a[2]) * (1 - t) + Math.min(b[0], b[1], b[2]) * t, top = Math.max(c[0], c[1], c[2]), want = Math.max(a[0], a[1], a[2]) * (1 - t) + Math.max(b[0], b[1], b[2]) * t, less = (pale - had) * 0.75;
    if (less < 1 || top - less < 1) return c;
    var k = Math.min(want, 255) * (1 - 0.35 * Math.min(1, less / 60)) / (top - less); return [(c[0] - less) * k, (c[1] - less) * k, (c[2] - less) * k];
  }
  // The dark parts keep a faint glow of the same colour.
  function lift(c, g, base) { var m = Math.max(c[0], c[1], c[2]); if (m < 1) return dim(base, g); return dim(c, (255 * g + (1 - g) * m) / m); }
  // Lights on top of each other: they add up, without going white.
  function sum(list) { var c = [0, 0, 0]; list.forEach(function (x) { c[0] += x[0]; c[1] += x[1]; c[2] += x[2]; }); var m = Math.max(c[0], c[1], c[2]); return m > 255 ? dim(c, 255 / m) : c; }
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function swing(v) { return 0.5 + 0.5 * Math.sin(2 * Math.PI * v); }
  function bell(d, w) { return Math.exp(-d * d / (w * w)); }
  function ramp(list, t) { var v = clamp(t) * (list.length - 1), i = Math.min(list.length - 1, Math.floor(v)); return melt(list[i], list[Math.min(list.length - 1, i + 1)], v - i); }
  var WHITE = [255, 255, 255];

  // ---- Panels. { n: steps in one round, dt: seconds a step, hard: hops instead of fading, at: function (place, step) -> [r, g, b] } ----
  function plan(e, all) {
    var P = shape(e, all), g = Math.max(0, Math.min(60, Number(e.glow) || 0)) / 100, at = P.at, base = coloursOf(e)[0], m = moveOf({ for: 'panels', move: e.move }) || {};
    P.dt = Math.max(1, Math.round(P.dt * 10)) / 10; // the lights count in tenths of a second: the picture keeps the same time
    if (e.crisp && m.melts) P.hard = true;
    if (g && m.dark) P.at = function (p, s) { return lift(at(p, s), g, base); };
    if (all && all.length && (e.turns || e.mirror)) arrange(P, e, all);
    return all && all.length && topOf({ for: 'panels', move: e.move, top: e.top }) ? layered(P, e, all) : P;
  }
  // The rings one after the other, each a bit later in the same round; or the second half of a zigzag as the first one, seen in a mirror.
  function arrange(P, e, all) {
    var at = P.at, twin = {}, row;
    if (all[0].rings) { if (e.turns) P.at = function (p, s) { var n = steps(P, p); return at(p, (s + Math.round((p.ring || 0) * n / p.rings)) % n); }; return; }
    if (!e.mirror) return;
    row = all.slice().sort(function (a, b) { return (a.at || [0])[0] - (b.at || [0])[0]; }); row.forEach(function (p, i) { twin[p.id] = row[Math.min(i, row.length - 1 - i)]; });
    P.at = function (p, s) { return at(twin[p.id] || p, s); };
  }
  // ---- What lies on top of a movement on panels ----
  // The movement goes round once or more in the time of one round of the layer, so all of it begins again together. Where something is on top its steps are
  // cut finer (k bits of q tenths of a second), everywhere else a panel still goes from step to step in one go.
  var OFTEN = { sparkle: [14, 9, 6, 4, 2.7], star: [11, 7.5, 5, 3.5, 2.5], wave: [11, 8, 5.8, 4.4, 3.4], snow: [16, 11, 7.5, 5, 3.4], storm: [15, 11, 7.5, 5.5, 4], beat: 1.2, breathe: 5 }, LOW = [0.8, 0.65, 0.5, 0.32, 0.16]; // seconds from one to the next, from few to many; how dark it gets
  function layered(P, e, all) {
    var id = e.top, plain = id === 'beat' || id === 'breathe', much = muchOf(e), c = rgb(e.topColor || '#ffffff'), n0 = steps(P, all[0]), d = Math.round(P.dt * 10), at = P.at, kept = {}, on = {}, Z = easy(e), q, k, S, J;
    if (Z > 1.05) { q = Math.max(2, Math.round((id === 'breathe' ? 5 : 2) * Z)); d = Math.max(1, Math.round(d / q)) * q; } // (Z: all of the times below, that much longer)
    else { Z = 1; q = id === 'breathe' && d % 5 === 0 ? 5 : d % 2 === 0 ? 2 : d % 3 === 0 && id !== 'wave' ? 3 : 1; if (plain && q === 1 && d > 1) { d++; q = 2; } } k = d / q;
    var rounds = Math.max(1, Math.min(Math.ceil((plain ? id === 'beat' ? 12 : 45 : 160) * Z / (n0 * d)), Math.max(1, Math.floor(100 / n0)))), n = n0 * rounds;
    S = n * d / 10 / Z; J = Math.max(1, Math.round(S / (OFTEN[id][much] || OFTEN[id]))); if (!plain) J = Math.min(J, Math.max(4, Math.floor((150 - Math.min(90, n)) * q / Z / 16)));
    var under = function (p, i) { var l = kept[p.id] || (kept[p.id] = []); return l[i] || (l[i] = at(p, i)); }, when = function (j, a, wide) { return (j + wide * dice(a, 200 + j)) * S / J; };
    // When something is on a panel: [from which second, for how long, how much of it after so many seconds]
    var EVENTS = {
      sparkle: function (p, j) { return [when(j, p.i + 1, 1), 1.4, function (t) { return t < 0.2 ? 0.5 + 2.5 * t : Math.exp(-(t - 0.2) / 0.34); }]; },
      star: function (p, j) {
        var x = dice(j, 211) < 0.5 ? 0.86 : -0.86, off = Math.abs(p.gx * (x < 0 ? -0.5 : 0.5) + p.gy * 0.86 - (dice(j, 212) * 1.2 - 0.6) * (p.ex * 0.2 + p.ey)), near = off < 0.75 ? 1 : bell(off - 0.75, 0.4), far = p.ex * 0.86 + p.ey * 0.5, v = (2 * far + 1.2) / 1.4, first = p.gx * x - p.gy * 0.5 + far - 0.1; // its head is a bit before it, and it leaves a tail
        return near > 0.04 && [when(j, 7, 0.35) + first / v, 6 / v, function (t) { var l = t * v - 0.7; return near * (l < 0 ? 1 + l / 0.7 : l < 0.5 ? 1 : Math.exp((0.5 - l) / 1.7)); }];
      },
      wave: function (p, j) { var w = p.ex + p.ey * 0.35 + 1.8, v = Math.min(w / 1.4, 3); return [when(j, 9, 0) + (p.gx + p.gy * 0.35 + w - 2) / v, 4 / v, function (t) { return bell(t * v - 2, 1); }]; },
      snow: function (p, j) { return [when(j, Math.round(p.gx * 1.1) + 20, 1) + (p.ey - p.gy) / 1.25, 2.6, function (t) { return bell(t * 1.25 - 1.6, 0.62); }]; },
      storm: function (p, j) { return dice(p.i, 240 + j) < 0.65 && [when(j, 11, 0.6), 1, function (t) { return [1, 0.2, 0.85, 0.4, 0.15][Math.floor(t / 0.2 + 0.01)] || 0; }]; }
    };
    var events = function (p) { var l = on[p.id], j; if (!l) for (l = on[p.id] = [], j = 0; j < J; j++) { var x = EVENTS[id](p, j); if (x) l.push(x); } return l; };
    var strong = plain ? function (p, t) { if (id === 'breathe') return 0.5 + 0.5 * Math.cos(2 * Math.PI * t * J / S); t = mod(t, S / J); return Math.max(Math.exp(-t * 5), t > 0.29 ? 0.8 * Math.exp(-(t - 0.3) * 5) : 0); }
      : function (p, t) { for (var l = events(p), v = 0, j = 0; j < l.length; j++) { var age = mod(t - l[j][0], S); if (age < l[j][1]) v = Math.max(v, l[j][2](age)); } return v > 0.09 ? Math.min(1, v * v * (3 - 2 * v)) : 0; }; // (hardly any time in between, where a colour and white make something pale)
    return { len: function () { return n * k; }, dt: q / 10, k: k, hard: P.hard, at: function (p, s) {
      var i = Math.floor(s / k), f = P.hard ? 0 : s % k / k, now = under(p, i % n0), v = strong(p, s * q / 10 / Z); if (f) now = mix(now, under(p, (i + 1) % n0), f);
      return plain ? dim(now, LOW[much] + (1 - LOW[much]) * v) : v ? mix(now, c, v) : now;
    }, quiet: function (p, i) { // nothing on it on the way to this step of the movement, nor when it sets off (or what is left of it goes as slowly as the movement: "it takes ages to go away")
      if (plain) return false; for (var j = 0; j <= k; j++) if (strong(p, mod(i * k - j, n * k) * q / 10 / Z)) return false; return true;
    } };
  }
  function shape(e, all) {
    var cs = coloursOf(e).map(function (c, i) { return dim(c, brightOf(e, i)); }), move = e.move, dir = e.back ? -1 : 1, secs = secsAt(e.speed), big = sizeOf(e);
    var list = cs.length === 1 ? [cs[0], dim(cs[0], 0.15)] : cs, N = list.length, Q = 4, base = cs[0], rest = cs.length > 1 ? cs.slice(1) : [cs[0]], low = cs.length > 1 ? 0.55 : 0.12, wide = Math.min(N, 5);
    // Between the colours: stays a while on each one, then goes over to the next.
    var pal = function (v) { v = mod(v, N); var i = Math.floor(v), f = v - i; if (e.crisp) return list[f < 0.67 ? i : (i + 1) % N]; return melt(list[i], list[(i + 1) % N], f < 0.35 ? 0 : (f - 0.35) / 0.65); };
    var soft = function (v) { v = mod(v, N); var i = Math.floor(v), f = v - i; if (e.crisp) return list[f < 0.5 ? i : (i + 1) % N]; return melt(list[i], list[(i + 1) % N], f * f * (3 - 2 * f)); }; // never standing still
    // Where a panel is on the way from the first to the last.
    var step = function (p) { var a = Math.min.apply(null, p.at && p.at.length ? p.at : [0]); return dir > 0 ? a : (p.n || 1) - 1 - a; };
    if (move === 'flow') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.x + 1) / 2 * wide * 0.8 / big); } };
    if (move === 'spin') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.spin || 1) * (p.turn || 0) * N); } };
    if (move === 'burst') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * Math.sqrt(p.x * p.x + p.y * p.y) * wide * 0.55 / big); } };
    if (move === 'rise') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.y + 1) / 2 * wide * 0.7 / big); } };
    if (move === 'wheel') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * Math.atan2(p.x, p.y) / (2 * Math.PI) * N); } };
    if (move === 'swap') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q + (p.odd ? 1 : 0)); } };
    if (move === 'heart') return { n: cs.length * 8, dt: Math.max(0.1, secs / 8), at: function (p, s) { return dim(cs[Math.floor(s / 8) % cs.length], [1, 0.25, 1, 0.3, 0.1, 0.06, 0.06, 0.06][s % 8]); } };
    if (move === 'snake') return { n: 0, each: 1, dt: Math.max(0.1, secs / 6), at: function (p, s) { // as long as two thirds of the way
      var len = p.n || 1, long = Math.max(2, Math.min(len - 1, Math.round(len * (big < 0.6 ? 0.34 : big < 0.9 ? 0.48 : big < 1.2 ? 0.65 : big < 1.8 ? 0.8 : 0.92)))), best = long, back, of = function (n) { return Math.floor(n * cs.length / long); };
      (p.at || []).forEach(function (a) { back = mod(s - (dir > 0 ? a : len - 1 - a), len); if (back < best) best = back; });
      return best < long ? dim(cs[of(best)], best && of(best - 1) === of(best) ? 0.75 : 1) : dim(cs[0], 0.03);
    } };
    if (move === 'wipe') return { n: 0, each: N, dt: Math.max(0.1, secs / 6), at: function (p, s) { var len = p.n || 1, r = Math.floor(s / len); return list[step(p) <= s % len ? r % N : mod(r - 1, N)]; } };
    if (move === 'fill') return { n: 0, each: cs.length * 2, dt: Math.max(0.1, secs / 6), at: function (p, s) {
      var len = p.n || 1, r = Math.floor(s / len), lit = r % 2 ? step(p) > s % len : step(p) <= s % len, c = cs[Math.floor(r / 2) % cs.length];
      return lit ? c : dim(c, 0.04);
    } };
    if (move === 'scan') return { n: 16 * cs.length, dt: Math.max(0.1, secs / 6), at: function (p, s) { // eight steps over, eight back
      var i = s % 8, over = Math.floor(s / 8), x = (over % 2 ? 7 - i : i) / 7 * 2 - 1, far = Math.abs(p.x - x);
      return dim(cs[over % cs.length], Math.max(0.05, 1 - far * 1.5 / big));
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
    if (move === 'slant') return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q - dir * (p.x + p.y + 2) / 4 * wide * 0.9 / big); } };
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
      var tail = big === 1 ? [1, 0.6, 0.32, 0.14, 0.05] : Array.apply(null, Array(Math.round(5 * big))).map(function (x, i, l) { return Math.pow(1 - i / l.length, 2); });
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
    if (move === 'paint') {
      var map = e.panels || {}, of = function (id) { return map[id] ? rgb(map[id]) : [6, 6, 12]; };
      // One picture after the other: each stays for a while, and melts into the next (or hops).
      if ((e.shots || []).length) { var shots = [map].concat(e.shots); return { n: shots.length * 3, dt: Math.max(0.1, secs / 3), hard: !!e.crisp, at: function (p, s) { var c = shots[Math.floor(s / 3)][p.id]; return c ? rgb(c) : [6, 6, 12]; } }; }
      if (e.then === 'shimmer') return { n: 40, dt: Math.max(0.1, secs / 7), at: function (p, s) { return dim(of(p.id), 0.45 + 0.55 * swing((1 + Math.floor(dice(p.i, 51) * 3)) * s / 40 + dice(p.i, 52))); } };
      if (e.then === 'breathe') return { n: 4, dt: secs / 2, at: function (p, s) { return dim(of(p.id), [0.12, 0.6, 1, 0.6][s]); } };
      if (e.then === 'turn' && all) { // round each ring, or along the zigzag: every panel hands its colour to the next
        var next = {}, len = 1, groups = {};
        all.forEach(function (p) { if (p.rings && p.role !== 'leaf') return; var g = p.rings ? p.ring : 0; (groups[g] = groups[g] || []).push(p); });
        Object.keys(groups).forEach(function (g) { groups[g].sort(function (a, b) { return a.rings ? a.k - b.k : a.at[0] - b.at[0]; }).forEach(function (p, i, l) { next[p.id] = { list: l, i: i }; len = Math.max(len, l.length); }); });
        return { n: len, dt: Math.max(0.1, secs / 3), at: function (p, s) { var g = next[p.id]; return of(g ? g.list[mod(g.i - (p.rings ? cog(p) : dir) * s, g.list.length)].id : p.id); } };
      }
      return { n: 1, dt: 1, at: function (p) { return of(p.id); } };
    }
    var o = { cs: cs, list: list, N: N, dir: dir, secs: secs, big: big, base: base, rest: rest, pal: pal, soft: soft, step: step, cog: cog, crisp: !!e.crisp }, more = MORE.panels[move] ? MORE.panels[move](o, all || []) : shape2(move, o);
    if (more) return more;
    return { n: N * Q, dt: secs / Q, at: function (p, s) { return pal(s / Q); } }; // melt
  }
  // The newer ones. o: what plan() worked out about the colours, the speed and the size.
  function shape2(move, o) {
    var cs = o.cs, N = o.N, dir = o.dir, secs = o.secs, big = o.big, base = o.base, rest = o.rest, soft = o.soft, TAU = 2 * Math.PI, dt = function (k) { return Math.max(0.1, secs / k); };
    var quiet = [dim(base, 0.15)].concat(cs), many = function (n) { return Math.max(1, Math.round(n * big)); }, few = function (n, p) { return many(n * Math.min(1.8, Math.max(1, p.ex * p.ey / 4))); }, first = function (p) { return p.at && p.at.length ? p.at[0] : 0; }; // few: a big wall takes more of them
    var way = function (p) { return Math.atan2(p.gx, p.gy) / TAU; }, out = function (p) { return Math.sqrt(p.gx * p.gx + p.gy * p.gy); }; // where it is seen from the middle of the wall: 0-1 clockwise from the top, and how far
    // ---- Calm
    if (move === 'glow') return { n: 48, dt: dt(5), at: function (p, s) {
      var u = s / 48, c = ramp(o.list, (p.x + 1) / 2 + 0.16 * Math.sin(TAU * (u + dice(p.i, 1)))); return dim(c, 0.42 + 0.58 * swing((1 + Math.floor(dice(p.i, 3) * 3)) * u + dice(p.i, 2)));
    } };
    if (move === 'silk') return { n: 60, dt: dt(5), at: function (p, s) {
      var u = s / 60, x = p.gx / big, y = p.gy / big, f = Math.sin(TAU * (x * 0.11 + u)) + Math.sin(TAU * (y * 0.15 - u + 0.3)) + Math.sin(TAU * ((x + y) * 0.09 + 2 * u + 0.6)) + 0.7 * Math.sin(TAU * ((x - y) * 0.13 - 2 * u));
      return soft(N * u + f * 0.24 * N);
    } };
    if (move === 'candle') return { n: 60, dt: dt(9), at: function (p, s) {
      var u = s / 60, a = p.rings ? p.ring * 7.3 + p.i * 0.05 : p.i * 3.7, f = 0.5 * Math.sin(TAU * (2 * u + dice(Math.floor(a), 4))) + 0.32 * Math.sin(TAU * (7 * u + dice(p.i, 5))) + 0.28 * Math.sin(TAU * (13 * u + a));
      return dim(ramp(o.list, 0.5 + 0.45 * Math.sin(TAU * (u + dice(p.i, 6)))), clamp(p.role === 'candle' ? 0.86 + f * 0.14 : 0.62 + f * 0.36));
    } };
    // ---- Nature
    if (move === 'aurora') return { n: 60, dt: dt(5), at: function (p, s) {
      var u = s / 60, a = p.gx * 0.13 / big, hang = p.ey > 1.5 ? p.y : p.y * 0.4, one = Math.pow(swing(a + 0.22 * Math.sin(TAU * (u + 0.15 * hang)) + u), 1.7), two = Math.pow(swing(a * 2.1 - 2 * u + 0.12 * hang + 0.4), 2.2);
      return dim(ramp(o.list, (hang + 1) / 2 * 0.8 + 0.1 + 0.22 * Math.sin(TAU * (a * 0.8 - u))), 0.07 + 0.93 * Math.min(1, 0.78 * one + 0.5 * two));
    } };
    if (move === 'sea') return { n: 60, dt: dt(6), at: function (p, s) {
      var u = dir * s / 60, h = Math.pow(0.62 * swing(p.gx * 0.15 / big + p.gy * 0.05 - 2 * u) + 0.38 * swing(p.gx * 0.27 / big - p.gy * 0.08 - 3 * u + 0.4), 1.6), c = ramp(quiet, h * 1.12);
      return mix(c, WHITE, clamp((h - 0.74) * 2.4) * 0.7);
    } };
    if (move === 'lava') return { n: 60, dt: dt(5), at: function (p, s) {
      var u = s / 60, v = 0; [[-0.78, 0.02, 1], [-0.34, 0.55, 1], [0.08, 0.27, 1], [0.46, 0.8, 1], [0.82, 0.4, 1]].forEach(function (b, i) {
        var x = b[0] + 0.1 * Math.sin(TAU * (u + b[1] * 2)), y = 1.05 * Math.cos(TAU * (u * (i % 2 ? 1 : 2) + b[1])); v += Math.exp(-((p.x - x) * (p.x - x) * 8 + (p.y - y) * (p.y - y) * 2.6) / big);
      });
      return ramp(quiet, v * 0.95);
    } };
    if (move === 'drops') return { n: 60, dt: dt(9), at: function (p, s) {
      var on = [dim(base, 0.12)], J = few(7, p);
      for (var j = 0; j < J; j++) {
        var age = mod(s - Math.floor((j + 0.6 * dice(j, 8)) * 60 / J), 60), d; if (age > 20) continue;
        d = Math.sqrt(Math.pow(p.gx - (dice(j, 6) * 2 - 1) * p.ex * 0.9, 2) + Math.pow(p.gy - (dice(j, 7) * 2 - 1) * p.ey * 0.85, 2));
        on.push(dim(mix(cs[j % cs.length], WHITE, 0.4 * bell(age, 1.5)), Math.min(1, bell(d - age * 0.42, 0.85) * Math.exp(-age / 10) + bell(d, 0.75) * Math.exp(-age / 3))));
      }
      return sum(on);
    } };
    if (move === 'meteor') return { n: 84, dt: dt(14), at: function (p, s) {
      var x = 0.86 * dir, far = p.ex * 0.86 + p.ey * 0.5, l = p.gx * x - p.gy * 0.5, side = p.gx * 0.5 + p.gy * x, on = [dim(base, 0.13 + 0.17 * Math.pow(swing(2 * s / 84 + dice(p.i, 31)), 6))];
      for (var j = 0; j < 6; j++) {
        var age = mod(s - j * 14 - Math.floor(dice(j, 32) * 8), 84), lag = -far - 0.6 + age * 1.05 - l, off = side - ([-0.4, 0.35, -0.05, 0.6, 0.1, -0.6][j] + 0.16 * (dice(j, 33) - 0.5)) * (p.ex * 0.2 + p.ey);
        if (age > 34) continue;
        var v = (lag < -0.7 ? 0 : lag < 0 ? 1 + lag / 0.7 : Math.exp(-lag / (2.2 * big))) * bell(off, 0.85); if (v > 0.01) on.push(dim(mix(rest[j % rest.length], WHITE, 0.6 * bell(lag, 0.9)), v));
      }
      return sum(on);
    } };
    if (move === 'glowfly') return { n: 72, dt: dt(6), at: function (p, s) {
      var u = s / 72, on = [dim(base, 0.11)], M = few(6, p), near = p.ey > 1.5 ? 1.05 : 0.85;
      for (var j = 0; j < M; j++) {
        var x = p.ex * 0.92 * Math.sin(TAU * ((1 + j % 2) * u + dice(j, 11))), y = p.ey * 0.92 * Math.sin(TAU * ((1 + (j + 1) % 2) * u + dice(j, 12))), v = Math.pow(swing(3 * u + dice(j, 13)), 1.3);
        on.push(dim(rest[j % rest.length], v * bell(Math.sqrt((p.gx - x) * (p.gx - x) + (p.gy - y) * (p.gy - y)), near)));
      }
      return sum(on);
    } };
    // ---- Lively
    if (move === 'shock') return { n: 11 * cs.length, dt: dt(8), at: function (p, s) {
      var b = s % 11, c = cs[Math.floor(s / 11)], front = function (x) { return x < -0.6 ? 0 : x < 0 ? 1 + x / 0.6 : Math.exp(-x / (1.7 * big)); }, lag = b * 0.7 - out(p), v = Math.max(front(lag), 0.4 * front(lag - 2.4)); return mix(dim(c, Math.max(0.06, v)), WHITE, 0.55 * v * bell(b, 1.6)); // and a fainter one after it
    } };
    if (move === 'marquee') return { n: 3 * cs.length, dt: Math.max(0.12, secs / 5), at: function (p, s) { var j = mod((p.rings && p.role === 'leaf' ? p.ring * 7 + p.k * (p.spin || 1) : first(p)) - dir * s, 3 * cs.length); return dim(cs[Math.floor(j / 3)], j % 3 ? 0.1 : 1); } };
    if (move === 'glitter') { var K = many(2); return { n: 48, dt: dt(9), at: function (p, s) {
      var c = soft(N * s / 48 - dir * (p.gx + p.gy) * 0.16 * Math.min(N, 4) * 0.5), v = 0;
      for (var j = 0; j < K; j++) v = Math.max(v, [1, 0.5, 0.2][mod(s - Math.floor(dice(p.i + 1, 60 + j) * 48), 48)] || 0);
      return mix(dim(c, 0.5), mix(c, WHITE, 0.72), v);
    } }; }
    // ---- For rings
    var round = function (a, b) { var d = Math.abs(mod(a - b + 0.5, 1) - 0.5); return d; }; // how far apart on a ring, 0-0.5
    if (move === 'atom') return { n: 36, dt: dt(7), at: function (p, s) {
      var u = s / 36, turn = dir * (p.spin || 1), a = turn * 2 * u, b = -turn * 3 * u + p.ring * 0.13, x = cs[p.ring % cs.length], y = cs[(p.ring + 1) % cs.length];
      if (p.role !== 'leaf') return p.role === 'candle' ? dim(mix(cs[(p.ring + 2) % cs.length], WHITE, 0.35), 0.22 + 0.78 * bell(round(a, b), 0.12)) : dim(x, 0.1);
      return sum([dim(x, 0.07), dim(x, bell(round(p.k / 6, a), 0.115)), dim(y, bell(round(p.k / 6, b), 0.115))]);
    } };
    if (move === 'kaleido') return { n: N * 8, dt: secs / 6, at: function (p, s) {
      var u = s / 8, fold = Math.cos(TAU * (u + p.ring * 0.25)), c;
      if (p.role === 'link') return dim(soft(u + p.ring + 1), 0.5);
      c = soft(p.role === 'candle' ? u + p.ring * 0.5 + 1.5 : (p.k % 2 ? u : u + 1) + p.ring * 0.5); return p.role === 'candle' ? c : dim(c, 0.56 + 0.44 * (p.k % 2 ? fold : -fold));
    } };
    if (move === 'wash') return { n: 48, dt: dt(6), at: function (p, s) {
      var t = 1.1 * dir * (p.spin || 1) * Math.sin(TAU * s / 48); return p.role === 'leaf' ? soft(N * mod(p.k / 6 - t, 1) + p.ring) : dim(soft(N * s / 48 + p.ring), p.role === 'candle' ? 0.8 : 0.35);
    } };
    if (move === 'spiral') return { n: N * 8, dt: secs / 5, at: function (p, s) { var r = out(p) * 0.3 / big, a = way(p); return dim(soft(s / 8 - dir * (a * N + r * N * 0.7)), 0.3 + 0.7 * Math.pow(swing(2 * a + r * 1.6 - dir * s / 8), 1.1)); } };
    if (move === 'beam') return { n: 18 * cs.length, dt: dt(9), at: function (p, s) {
      var t = s / 18 - (dir > 0 ? mod(way(p), 1) : 1 - mod(way(p), 1)), since = mod(t, 1), c = cs[mod(Math.floor(t), cs.length)]; return mix(dim(c, Math.max(0.05, Math.exp(-since * 5.5 / big))), WHITE, 0.45 * bell(since, 0.06));
    } };
    if (move === 'roulette') { var R = Math.ceil(cs.length / 4); return { n: 52 * R, dt: dt(11), at: function (p, s) {
      var T = s - p.ring * 13, go = Math.floor(mod(T, 52 * R) / 52), t = mod(T, 52), c = cs[(p.ring + go * 4) % cs.length], end = 18 + Math.floor(dice(p.ring, 70 + go) * 6), pos = function (x) { return end * (1 - Math.pow(1 - Math.min(1, Math.max(0, x) / 32), 2.3)); };
      var won = t >= 32 ? [1, 0.15, 1, 0.15, 1, 0.15, 1, 1, 1, 0.9, 0.8, 0.65, 0.5, 0.35, 0.2, 0.1][t - 32] || 0.06 : 0; if (p.role !== 'leaf') return p.role === 'candle' ? dim(won ? WHITE : c, won ? won * 0.8 : 0.3) : dim(c, 0.08);
      var k = dir * (p.spin || 1) > 0 ? p.k : 5 - p.k; if (won) return k === Math.round(end) % 6 ? mix(dim(c, won), WHITE, won * 0.3) : dim(c, 0.07);
      var a = pos(t - 1), b = pos(t), hit = 0, i; for (i = Math.ceil(a); i <= Math.floor(b); i++) if (mod(i, 6) === k) hit = 1; // every panel it came past since the last step
      if (Math.floor(b) % 6 === k) hit = 1; else if (mod(Math.floor(b) - 1, 6) === k) hit = Math.max(hit, 0.35); return dim(c, Math.max(0.07, hit));
    } }; }
    if (move === 'eq') return { n: 48, dt: dt(9), at: function (p, s) {
      var col = Math.round((p.x + 1) * 3.5), b = Math.floor(s / 6), h = [1, 0.8, 0.6, 0.45, 0.34, 0.26][s % 6] * (0.35 + 0.65 * dice(col + 1, 80 + b)) * (b % 2 ? 0.8 : 1) + 0.12 * dice(col + 5, s), y = (p.y + 1) / 2;
      return dim(ramp(o.list, y), Math.max(0.05, clamp((h - y) * 4 + 0.75)));
    } };
    // ---- For a zigzag. a = how many panels from its start
    if (move === 'pendulum') { var C = cs.length % 2 ? cs.length * 2 : cs.length; return { n: 12 * C, dt: dt(6), at: function (p, s) {
      var len = p.n || 1, a = first(p), best = 0, col = cs[0]; for (var j = 0; j < 4; j++) { var x = mod(s - j, 12 * C), v = [1, 0.5, 0.26, 0.12][j] * bell(a - (0.5 - 0.5 * Math.cos(Math.PI * x / 12)) * (len - 1), 0.85 * big); if (v > best) { best = v; col = cs[Math.floor(x / 12) % cs.length]; } }
      return dim(col, Math.max(0.04, best));
    } }; }
    if (move === 'juggle') { var B = Math.max(2, Math.min(6, many(3))); return { n: 72, dt: dt(8), at: function (p, s) {
      var len = p.n || 1, on = [dim(base, 0.05)]; for (var j = 0; j < B; j++) on.push(dim(cs[j % cs.length], bell(first(p) - swing([2, 3, 5, 1, 4, 6][j] * s / 72 + j * 0.21) * (len - 1), 0.85))); return sum(on);
    } }; }
    if (move === 'slide') { var L = Math.min(cs.length, 6); return { n: 21 * L, dt: dt(11), at: function (p, s) {
      var len = p.n || 1, a = o.step(p), b = s % 21, c = cs[Math.floor(s / 21)], head = b <= 11 ? Math.pow(b / 11, 1.7) * (len - 1) : len - 1 + (b - 11) * 1.2, lag = head - a, v = lag < -0.6 ? 0 : lag < 0 ? 1 + lag / 0.6 : Math.exp(-lag / (1.9 * big)), age = b - 11;
      var wet = age >= 0 && a >= len - 3 ? ([1, 0.95, 0.8, 0.66, 0.54, 0.44, 0.34, 0.24, 0.14][age] || 0.06) * (1 - 0.22 * (len - 1 - a)) : 0; return mix(dim(c, Math.max(0.04, v, wet)), WHITE, age >= 0 && age < 3 && wet ? 0.6 - age * 0.2 : 0);
    } }; }
    if (move === 'twist') return { n: 60, dt: dt(6), at: function (p, s) { var u = s / 60, up = p.odd ? 0 : 0.5, v = Math.pow(swing(first(p) * 0.15 - dir * 3 * u + up), 1.25); return dim(soft(N * u + (p.odd ? 0 : 1)), 0.07 + 0.93 * v); } };
    if (move === 'wings') return { n: 16 * cs.length, dt: dt(7), at: function (p, s) {
      var mid = ((p.n || 1) - 1) / 2, d = Math.abs(first(p) - mid), w = 0.6 + (0.5 - 0.5 * Math.cos(TAU * s / 16)) * (mid + 0.5); return dim(soft(s / 16 + d / (mid || 1) * Math.min(N - 1, 1.5)), Math.max(0.04, clamp(w - d + 0.4) * (1 - 0.3 * d / (mid || 1))));
    } };
    if (move === 'beat') return { n: 32, dt: dt(10), at: function (p, s) {
      var mid = ((p.n || 1) - 1) / 2, d = Math.abs(first(p) - mid) / (mid || 1), h = [1, 0.45, 0.75, 0.35, 1, 0.55, 0.85, 0.6][Math.floor(s / 4)] * [1, 0.78, 0.5, 0.26][s % 4]; if (dir < 0) d = 1 - d; return dim(ramp(o.list, d), Math.max(0.04, clamp((h - d) * 3.4 + 0.55)));
    } };
    if (move === 'piano') return { n: 48, dt: dt(7), at: function (p, s) {
      var len = p.n || 1, a = first(p), v = 0, key = function (j) { var k = Math.floor(dice(j, 91) * len), was = Math.floor(dice(j - 1, 91) * len); return k === was ? (k + 3) % len : k; }; // never the same key twice in a row
      for (var j = 0; j < 16; j++) { var k = key(j); if (k === a || (j % 2 === 0 && (k + 4) % len === a)) v = Math.max(v, ([1, 0.8, 0.6, 0.44, 0.32, 0.22, 0.15, 0.1][mod(s - j * 3, 48)] || 0) * (k === a ? 1 : 0.7)); } // the left hand plays along on every other note
      return dim(soft(a / len * N), Math.max(0.05, v));
    } };
    if (move === 'zip') return { n: 0, each: N, dt: dt(6), at: function (p, s) { // the ones that point one way, then back over the others
      var len = p.n || 1, a = o.step(p), rank = a % 2 ? len - 1 - (a - 1) / 2 : a / 2, r = Math.floor(s / len), i = s % len; return rank === i ? mix(o.list[r % N], WHITE, 0.4) : o.list[rank < i ? r % N : mod(r - 1, N)];
    } };
    if (move === 'cross') { var G = Math.ceil(cs.length / 2); return { len: function (p) { return ((p.n || 1) + 4) * G; }, dt: dt(7), at: function (p, s) {
      var len = p.n || 1, r = Math.floor(s / (len + 4)), i = s % (len + 4), a = first(p), tail = function (lag) { return lag < 0 ? 0 : Math.exp(-lag / (0.95 * big)); }, x = cs[(2 * r) % cs.length], y = cs[(2 * r + 1) % cs.length], meets = bell(i - (len - 1) / 2, 0.8) * bell(a - (len - 1) / 2, 1.1);
      return mix(sum([dim(x, Math.max(0.03, tail(i - a))), dim(y, tail(i - (len - 1 - a)))]), WHITE, 0.7 * meets);
    } }; }
    return null;
  }
  function steps(P, p) { return P.len ? P.len(p) : P.n || (p.n || 1) * P.each; }
  // The colour of a panel at so many seconds, moving smoothly from step to step.
  function colour(P, p, t) { var n = steps(P, p), s = mod(t / P.dt, n), i = Math.floor(s); return P.hard ? P.at(p, i) : mix(P.at(p, i), P.at(p, (i + 1) % n), s - i); }
  // For Nanoleaf: every panel's frames [colour, tenths of a second to get there], all rounds equally long.
  function frames(e, places) {
    var P = plan(e, places), t = Math.max(1, Math.round(P.dt * 10));
    return places.map(function (p) {
      var out = [], n = steps(P, p), add = function (c, d) { // a long stretch of one colour is one frame
        c = c.map(Math.round); var a = out[out.length - 1], b = out[out.length - 2];
        if (a && b && String(a[0]) === String(c) && String(b[0]) === String(c)) a[1] += d; else out.push([c, d]);
      };
      var k = P.k || 1, s, i, j;
      if (P.hard) for (s = 0; s < n; s++) { var c = P.at(p, s); add(c, 1); if (t > 1) add(c, t - 1); } // sharp edges, also with something on top
      else for (i = 0; i < n / k; i++) if (k > 1 && P.quiet(p, i)) add(P.at(p, i * k), t * k); else for (j = k - 1; j >= 0; j--) add(P.at(p, mod(i * k - j, n)), t);
      return out;
    });
  }

  // ---- Along a strip that shows different colours next to each other. { list: the colours in a row, step: ms to move on by one, wide: how many lights a colour
  // takes, melting into the next when that's more than one, back, still }; null for a movement of the whole strip. ----
  function along(e) {
    var m = MOVES.strip.filter(function (x) { return x.id === e.move && x.along; })[0]; if (!m) return null;
    var g = m.dark ? Math.max(0, Math.min(60, Number(e.glow) || 0)) / 100 : 0, r = lane(e); if (g) r.list = r.list.map(function (c) { return lift(c, g, coloursOf(e)[0]); });
    r.calm = easy(e); if (e.move !== 'paint') r = smooth(r); // (a painted one goes on as it was painted)
    return fitted(topOf(e) && !r.still && !r.shots ? glinting(r, e) : r);
  }
  // A strip moves its row of colours on light by light. With a colour on one or two lights only, or a hop now and then, that looks jerky ("quite glitchy", 26 December
  // 2026). TP-Link's own smooth ones melt a colour over 7 to 16 lights and move on about eight lights a second. So: wider, most of all where it's slow, and about five
  // lights a second or more. Halfway between two colours that are far apart is a pale cream: there a strong one comes in between.
  function pales(a, b) { var c = mix(a, b, 0.5), s = function (x) { var m = Math.max(x[0], x[1], x[2]); return m ? 1 - Math.min(x[0], x[1], x[2]) / m : 1; }; return Math.max(c[0], c[1], c[2]) > 60 && s(c) < Math.min(s(a), s(b)) - 0.15; }
  // r.calm (more than 1): a calm one. Wider still, and the lights take their time: a colour goes over into the next in seconds, so nobody sees a hop.
  function smooth(r) {
    if (r.still || r.shots || !(r.step > 0)) return r;
    var N = r.list.length, w = r.wide + Math.max(N > 12 ? 1 : 2, Math.min(6, Math.round(r.step / 250))), per = r.step / w, l = r.list, next = function (i) { return l[(i + 1) % N]; }; per = per > 180 ? 180 + (per - 180) / 5 : per < 125 ? 125 - (125 - per) / 2 : per;
    if (r.calm > 1) { w = Math.min(12, w + (N > 8 ? 1 : 2)); per = Math.max(per, Math.min(360, 150 + 60 * r.calm)); }
    if (l.some(function (c, i) { return pales(c, next(i)); })) {
      if (N <= PARTS / 2) { l = l.reduce(function (o, c, i) { return o.concat([c, melt(c, next(i), 0.5)]); }, []); w = Math.max(2, Math.round(w / 2)); }
      else l = l.map(function (c, i) { return pales(c, next(i)) ? melt(c, next(i), 0.5) : c; });
    }
    return { list: l, step: Math.round(per * w), wide: w, back: r.back };
  }
  // TP-Link's own effects have sixteen colours in a row at most: a longer row is made that long, and of the colours that share a place the brightest stays.
  function fitted(r) {
    var N = r.list.length, l = [], i, k, best; if (N <= PARTS || r.shots) return r;
    for (i = 0; i < PARTS; i++) { best = null; for (k = Math.floor(i * N / PARTS); k < Math.max(Math.floor(i * N / PARTS) + 1, Math.floor((i + 1) * N / PARTS)); k++) if (!best || Math.max.apply(null, r.list[k]) > Math.max.apply(null, best)) best = r.list[k]; l.push(best); }
    r.list = l; return r;
  }
  // Something on top of what runs along: a strip knows one row of colours only, so it's worked into that, and runs along with it.
  function glinting(r, e) {
    var c = rgb(e.topColor || '#ffffff'), much = muchOf(e), N = r.list.length, f = Math.max(1, Math.min(Math.floor(24 / N), Math.floor(r.wide / 2) || 1)), wide = Math.max(1, Math.round(r.wide / f)), l = [], i, j, g;
    for (i = 0; i < N; i++) for (j = 0; j < f; j++) l.push(mix(r.list[i], r.list[(i + 1) % N], j / f)); // finer, where a colour takes many lights
    N = l.length;
    if (e.top === 'wave') l = l.map(function (x, k) { var v = 0.5 + 0.5 * Math.cos(2 * Math.PI * k * (much > 2 ? 2 : 1) / N); return mix(dim(x, 0.3 + 0.7 * v), c, v * v * [0.15, 0.25, 0.4, 0.55, 0.7][much]); });
    else if (e.top === 'star') for (g = 0; g < (N > 11 && much > 2 ? 2 : 1); g++) [1, 0.6, 0.3, 0.12].forEach(function (v, k) { if (k < N / 2) { i = Math.floor(g * N / 2) + k; l[i] = mix(l[i], c, v); } });
    else for (g = Math.min(N, [12, 9, 6, 4, 3][much]), i = 0; i < N; i += g) { j = i + (i / g % 2 && i + 1 < N ? 1 : 0); l[j] = mix(l[j], c, 0.92); }
    return { list: l, step: Math.max(100, Math.round(r.step * wide / r.wide)), wide: wide, back: r.back };
  }
  function lane(e) {
    var secs = secsAt(e.speed), big = sizeOf(e), size = function (n) { return Math.max(1, Math[big < 0.6 ? 'floor' : 'round'](n * big)); }, cs = coloursOf(e).map(function (c, i) { return dim(c, brightOf(e, i)); }), list = [], ms = function (s) { return Math.round(Math.max(100, Math.min(3000, s * 1000))); };
    if (e.move === 'paint') {
      var map = e.panels || {}, k, whole = function (o) { for (var l = [], i = 0; i < PARTS; i++) l.push(o[i] ? rgb(o[i]) : [0, 0, 0]); return l; };
      if ((e.shots || []).length) return { list: whole(map), shots: [map].concat(e.shots).map(whole), step: Math.max(600, Math.round(secs * 1000)), wide: 1, back: false, hop: !!e.crisp }; // one picture after the other
      if (e.then !== 'run') return { list: whole(map), step: 0, wide: 1, back: false, still: true };
      for (k = 0; k < PARTS; k++) list.push(whole(map)[e.back ? (k + PARTS - 1) % PARTS : (PARTS - k) % PARTS]); // it starts as it was painted, whichever way it goes
      return { list: list, step: ms(secs / 5), wide: 1, back: !!e.back };
    }
    if (e.move === 'bands') return { list: cs, step: 0, wide: 1, back: false, still: true };
    if (MORE.strip[e.move]) { k = MORE.strip[e.move]({ cs: cs, secs: secs, big: big }); return { list: k.list, step: ms(k.step), wide: k.wide || 1, back: !!e.back }; }
    if (e.move === 'run') { if (cs.length < 2) cs.push(dim(cs[0], 0.12)); while (list.length < 4) list = list.concat(cs);
      // The strip melts them itself, and halfway between two that are far apart is a pale cream: there it gets a strong colour in between.
      if (list.length <= 8 && list.some(function (c, i) { var d = list[(i + 1) % list.length]; return hue(c) !== null && hue(d) !== null && far(c, d); })) return { list: list.reduce(function (l, c, i) { return l.concat([c, melt(c, list[(i + 1) % list.length], 0.5)]); }, []), step: ms(secs / 4), wide: Math.max(1, Math.round(size(5) / 2)), back: !!e.back };
      return { list: list, step: ms(secs / 2), wide: size(5), back: !!e.back }; }
    if (e.move === 'blocks') { if (cs.length < 2) cs.push([0, 0, 0]); cs.forEach(function (c) { for (var n = Math.min(size(3), Math.floor(24 / cs.length)); n > 0; n--) list.push(c); }); return { list: list, step: ms(secs / 4), wide: 1, back: !!e.back }; }
    var none = [0, 0, 0];
    if (e.move === 'wave') { cs.forEach(function (c) { list.push(c, dim(c, 0.08)); }); return { list: list, step: ms(secs / 2), wide: size(4), back: !!e.back }; }
    if (e.move === 'stripes') { if (cs.length < 2) cs.push(none); while (list.length < 6) list = list.concat(cs); return { list: list, step: ms(secs / 3), wide: 1, back: !!e.back }; }
    if (e.move === 'beads') { cs.forEach(function (c) { list.push(c); for (var n = Math.min(size(2), Math.floor(24 / cs.length) - 1); n > 0; n--) list.push(none); }); return { list: list, step: ms(secs / 4), wide: 1, back: !!e.back }; }
    if (e.move === 'train') { cs.forEach(function (c) { for (var n = Math.min(size(4), Math.floor(24 / cs.length) - 1); n > 0; n--) list.push(c); list.push(none); }); return { list: list, step: ms(secs / 5), wide: 1, back: !!e.back }; }
    var on = function (step, wide) { return { list: list, step: ms(step), wide: wide || 1, back: !!e.back }; }, put = function (i, v) { list.push(dim(cs[i % cs.length], v)); }, i, few = Math.min(4, cs.length);
    if (e.move === 'aurora') { [[0, 1], [0, 0.3], [1, 0.75], [2, 1], [1, 0.22], [0, 0.6], [2, 0.35], [3, 0.95], [3, 0.4], [1, 1], [2, 0.18], [0, 0.8]].forEach(function (x) { put(x[0], x[1]); }); return on(secs / 1.6, size(3)); }
    if (e.move === 'embers') { [1, 0.28, 0.7, 0.1, 0.5, 0.95, 0.16, 0.38, 0.8, 0.12, 0.6, 0.2].forEach(function (v, k) { put(k, v); }); return on(secs / 2, size(2)); }
    if (e.move === 'fairy') { var glow = dim(cs[cs.length - 1], 0.07); [[0, 1], 0, 0, [1, 0.55], 0, [2, 1], 0, 0, 0, [3, 0.7], 0, [0, 0.4], 0, 0, [1, 1], 0].forEach(function (x) { if (x) put(x[0], x[1]); else list.push(glow); }); return on(secs / 2.5); }
    if (e.move === 'trail') { put(0, 1); list[0] = mix(list[0], WHITE, 0.35); put(0, 1); for (i = 1; i < 9; i++) list.push(dim(ramp(cs, i / 8), Math.pow(1 - i / 9.5, 1.5))); for (i = 0; i < 6; i++) list.push(none); return on(secs / 9); }
    if (e.move === 'meteors') { [[0, 1], [0, 0.5], [0, 0.22], [0, 0.08], 0, 0, 0, [1, 0.6], [1, 0.2], 0, 0, [2, 1], [2, 0.35], 0, 0, 0].forEach(function (x) { if (x) put(x[0], x[1]); else list.push(none); }); return on(secs / 9); }
    if (e.move === 'laser') { var low = dim(cs[0], 0.2); (cs.length > 1 ? cs.slice(1, 3) : [cs[0]]).forEach(function (c) { list.push(mix(c, WHITE, 0.3), c, dim(c, 0.35), low, low, low, low, low); }); return on(secs / 12); }
    if (e.move === 'pulse') { cs.slice(0, 2).forEach(function (c) { list.push(c, dim(c, 0.3), c, dim(c, 0.3), dim(c, 0.08), none, none, none); }); return on(secs / 6); }
    if (e.move === 'marquee') { cs.forEach(function (c, k) { list.push(c, dim(cs[(k + 1) % cs.length], 0.12)); }); return on(secs / 4); }
    if (e.move === 'glints') { for (i = 0; i < few; i++) list.push(cs[i], dim(cs[i], 0.6), i % 2 ? dim(cs[i], 0.8) : mix(cs[i], WHITE, 0.7), dim(cs[i], 0.6)); return on(secs / 5); }
    if (e.move === 'morse') { [[0, 1], [0, 1], [0, 1], 0, [1, 1], 0, [2, 1], [2, 1], [2, 1], 0, [3, 1], 0, [0, 1], 0, 0, 0].forEach(function (x) { if (x) put(x[0], x[1]); else list.push(none); }); return on(secs / 5); }
    // A comet for each colour. It takes at most twenty-four colours at once, so with more than three of them they fly closer together.
    cs.forEach(function (c) { (cs.length < 4 ? [1, 0.45, 0.18, 0.06, 0, 0, 0, 0] : cs.length < 5 ? [1, 0.4, 0.12, 0, 0, 0] : [1, 0.3, 0]).forEach(function (v) { list.push(dim(c, v)); }); });
    return on(secs / 8);
  }
  // The colours of so many lights along it, at so many seconds.
  function strand(run, lights, t) {
    var out = [], on = run.still ? 0 : t * 1000 / run.step, list = run.shots ? run.shots[mod(Math.floor(on), run.shots.length)] : run.list, N = list.length;
    if (run.wide <= 1) on = Math.floor(on);
    for (var i = 0; i < lights; i++) {
      if (run.still || run.shots) { out.push(list[Math.min(N - 1, Math.floor(i / lights * N))]); continue; }
      var v = mod(on - (run.back ? lights - 1 - i : i) / run.wide, N), n = Math.floor(v); // the first one of the list goes in front, the others come after it
      out.push(run.wide > 1 ? mix(list[n], list[(n + 1) % N], v - n) : list[n]);
    }
    return out;
  }

  // ---- A light of one colour. { every: ms from one colour to the next, at: function (seconds, how many before) -> { color: at its fullest, level: 0-100 } } ----
  // A strip takes a new colour about twice a second, and softens each change a little itself.
  var NEAREST = { orbit: 'fade', halves: 'jump', pass: 'fade', bloom: 'breathe', fairy: 'sparkle', bounce: 'flash', meet: 'flash', open: 'jump', flip: 'jump', rows: 'fade', stack: 'jump', flow: 'fade', rise: 'fade', spin: 'fade', wheel: 'fade', burst: 'flash', chase: 'flash', snake: 'jump', wipe: 'jump', fill: 'breathe', scan: 'flash', swap: 'jump', fall: 'sparkle', rocket: 'flash', paint: 'fade',
    atom: 'jump', kaleido: 'fade', wash: 'fade', spiral: 'fade', beam: 'flash', roulette: 'jump', eq: 'heart', pendulum: 'breathe', juggle: 'mix', slide: 'flash', twist: 'fade', wings: 'breathe', beat: 'heart', piano: 'flash', zip: 'jump', cross: 'flash',
    glow: 'tide', silk: 'fade', aurora: 'tide', sea: 'tide', lava: 'fade', drops: 'flash', meteor: 'storm', glowfly: 'sparkle', shock: 'flash', marquee: 'jump', glitter: 'sparkle',
    embers: 'flicker', trail: 'flash', meteors: 'flash', laser: 'storm', pulse: 'heart', glints: 'sparkle',
    clock: 'jump', prop: 'jump', eyes: 'jump', mirror: 'fade', pairs: 'flash', worm: 'jump', slant: 'fade', sides: 'jump', confetti: 'mix', wave: 'breathe', stripes: 'jump', beads: 'flash', train: 'jump',
    run: 'fade', blocks: 'jump', comet: 'flash', bands: 'fade' }; // one for panels or along a strip, on a light that can't
  function near(e) { return NEAREST[e.move] || e.move || null; } // what a movement becomes on a light of one colour
  function single(e) {
    var one = alone(e), top = e.top && moveOf(e) && !(moveOf(e).still && e.then !== 'run') ? { star: 'sparkle', wave: 'breathe', beat: 'breathe', snow: 'sparkle' }[e.top] || e.top : '', c = String(e.topColor || '#ffffff'), much = muchOf(e), more = 0;
    if (top === 'breathe') return { every: one.every, at: function (t, n) { var x = one.at(t, n); t = t / easy(e); return { color: x.color, level: Math.max(1, Math.round(x.level * (LOW[much] + (1 - LOW[much]) * (0.5 + 0.5 * Math.cos(t))))) }; } };
    if (top === 'sparkle' || top === 'storm') return { every: one.every, at: function (t, n) { // now and then one flash of it, never two in a row; lightning often comes double
      var x = one.at(t, n); if (more === 0 && n && Math.random() < [0.06, 0.1, 0.16, 0.24, 0.34][much] * (top === 'storm' ? 0.7 : 1)) more = top === 'storm' && Math.random() < 0.5 ? 3 : 1; else if (more > 0) more = more === 1 ? -1 : more - 1; else more = 0;
      return more === 1 || more === 3 ? { color: c, level: 100 } : x;
    } };
    return one;
  }
  function alone(e) {
    var move = NEAREST[e.move] || e.move, cs = coloursOf(e), secs = Math.max(secsAt(e.speed), 0.6), ms = function (s) { return Math.max(600, Math.min(6000, Math.round(s * 1000))); }, r = Math.random, N = cs.length;
    var look = function (i, v) { return { c: cs[i], v: v * Math.max(5, Math.min(100, (e.bright || [])[i] || 100)) }; };
    var out = function (x) { var top = Math.max(x.c[0], x.c[1], x.c[2]); return top < 3 ? { color: '#ffffff', level: 1 } : { color: hex(dim(x.c, 255 / top)), level: Math.max(1, Math.min(100, Math.round(x.v * top / 255))) }; };
    var beats = function (each, list) { return { every: ms(each), at: function (t, n) { n = n || 0; return out(look(Math.floor(n / list.length) % N, list[n % list.length])); } }; };
    if (MORE.strip[move]) return (function (x) { return { every: ms(x.every), at: function (t, n) { var c = x.at(n || 0, t); return out(look(c[0], c[1])); } }; })(MORE.strip[move]({ cs: cs, secs: secs }));
    if (move === 'jump') return N < 2 ? beats(secs, [1, 0.15]) : beats(secs, [1]);
    if (move === 'flash') return beats(secs / 3, [1, 0.45, 0.16, 0.05]);
    if (move === 'heart') return beats(secs / 3, [1, 0.3, 1, 0.12, 0.06, 0.06]);
    if (move === 'morse') return beats(secs / 3, [1, 0.06, 1, 0.06, 1, 1, 0.06, 0.06]);
    if (move === 'breathe') return { every: 600, at: function (t) { var p = t / (secs * 1.6), i = Math.floor(p) % N, f = p - Math.floor(p); return out(look(i, 0.05 + 0.95 * Math.pow(Math.sin(Math.PI * f), 1.4))); } };
    if (move === 'flicker') return { every: ms(secs / 3), at: function () { return out(look(Math.floor(r() * N), 0.35 + 0.65 * r())); } };
    if (move === 'candle') return { every: ms(Math.max(0.6, secs / 3)), at: function () { return out(look(Math.floor(r() * N), 0.62 + 0.38 * r())); } };
    if (move === 'tide') return { every: 700, at: function (t) { var p = t / (secs * 3), i = Math.floor(p) % N, f = p - Math.floor(p), v = 0.3 + 0.7 * (0.5 - 0.5 * Math.cos(2 * Math.PI * f)); return out(look(f < 0.96 ? i : (i + 1) % N, v)); } }; // it changes colour at low water
    if (move === 'dusk') return { every: 700, at: function (t) { var f = t / (secs * 10) % 1, i = Math.min(N - 1, Math.floor(f * N)); return out(look(i, Math.max(0.03, Math.pow(1 - f, 1.6)))); } };
    if (move === 'siren') return { every: 600, at: function (t, n) { n = n || 0; var i = Math.floor(n / 8) * 2; return out(N < 2 ? look(0, n % 2 ? 0.1 : 1) : look((i + n % 2) % N, 1)); } };
    if (move === 'dawn') return { every: 700, at: function (t) { var f = t / (secs * 6) % 1, p = Math.min(N - 1, f * N), i = Math.floor(p), j = Math.min(N - 1, i + 1), g = p - i; return out({ c: far(cs[i], cs[j]) ? cs[g < 0.5 ? i : j] : melt(cs[i], cs[j], g), v: (0.03 + 0.97 * f) * look(i, 1).v }); } };
    if (move === 'mix') return { every: ms(secs), at: function () { return out(look(Math.floor(r() * N), 0.2 + 0.8 * r())); } };
    if (move === 'sparkle' || move === 'storm') {
      var storm = move === 'storm', on = 0;
      return { every: ms(secs / 3), at: function (t, n) { // never two lit in a row; the storm's flashes sometimes come double
        if (n && on < 1 && r() < (storm ? 0.22 : 0.4)) on = storm && r() < 0.5 ? 2 : 1; else on = on - 1;
        return out(on > 0 ? look(N > 1 ? 1 + Math.floor(r() * (N - 1)) : 0, 1) : look(0, (storm ? 0.1 : N > 1 ? 0.48 : 0.16) * ((n || 0) % 2 ? 1 : storm ? 2 : 1.4))); // and between them it breathes a little
      } };
    }
    // Melt: stays on each colour, then goes over to the next. Halfway between two that are far apart is a pale cream on a strip: those hop.
    return { every: ms(Math.min(1, secs / 3)), at: function (t) {
      if (N < 2) return out(look(0, 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(Math.PI * t / secs))));
      var p = t / secs, i = Math.floor(p) % N, j = (i + 1) % N, calm = easy(e) > 1, stay = calm ? 0.05 : 0.4, f = Math.max(0, (p - Math.floor(p) - stay) / (1 - stay)), a = look(i, 1), b = look(j, 1), x = f < 0.5 ? a : b;
      return out(far(a.c, b.c) ? (calm ? { c: x.c, v: x.v * (0.3 + 0.7 * Math.abs(2 * f - 1)) } : x) : // (a calm one sinks, and comes up again in the new colour)
        { c: melt(a.c, b.c, f), v: a.v + (b.v - a.v) * f });
    } };
  }
  // ---- Other colours for an effect that is there already (lights.js, core/choices.js) ----
  function lit(c) { return Math.max(c[0], c[1], c[2]) / 255; }
  // The same recipe in the colours of a scheme. What was dark stays dark: a gap between two colours, a night sky behind the stars, and all of one that is made for sleeping.
  function tint(e, colors) {
    var x = JSON.parse(JSON.stringify(e)), to = (colors || []).slice(0, MAX); if (!to.length) return x;
    if (e.move === 'paint') { // painted by hand: every colour that was used becomes another
      var is = [], swap = function (m) { Object.keys(m || {}).forEach(function (k) { var i = is.indexOf(m[k]); if (i < 0) i = is.push(m[k]) - 1; if (lit(rgb(m[k])) >= 0.12) m[k] = to[i % to.length]; }); };
      swap(x.panels); (x.shots || []).forEach(swap); x.colors = to; delete x.bright; return x;
    }
    var was = coloursOf(e).map(function (c, i) { return dim(c, brightOf(e, i)); }), most = Math.max.apply(null, was.map(lit)), out = [], used = 0, i, v;
    if (was.every(function (c) { return lit(c) >= 0.5; }) && most >= 0.75) { x.colors = to; delete x.bright; return x; }
    for (i = 0; out.length < MAX && (i < was.length || used < to.length); i++) {
      v = i < was.length ? lit(was[i]) : most; if (v < 0.12) { out.push(hex(was[i])); continue; }
      if (v >= 0.5 && most >= 0.75) v = 1; out.push(hex(dim(rgb(to[used++ % to.length]), v)));
    }
    x.colors = out; delete x.bright; return x;
  }
  // For one that isn't made with a recipe: a colour of it, in the scheme's. from: its own colours, each becoming the one of `to` in the same place; what lies in between goes along.
  function recolour(from, to) {
    var full = function (c) { var m = Math.max(c[0], c[1], c[2]) || 1; return dim(c, 255 / m); }, a = from.map(rgb).filter(function (c) { return lit(c) >= 0.12; }).map(full), b = to.map(rgb); if (!a.length || !b.length) return function (c) { return c; };
    return function (c) {
      var m = Math.max(c[0], c[1], c[2]); if (m < 3) return c;
      var u = dim(c, 255 / m), sum = 0, o = [0, 0, 0], d = a.map(function (x) { return Math.pow(x[0] - u[0], 2) + Math.pow(x[1] - u[1], 2) + Math.pow(x[2] - u[2], 2); }), least = Math.min.apply(null, d);
      d.forEach(function (q, i) { var w = Math.exp((least - q) / 5000), t = b[i % b.length]; sum += w; o[0] += t[0] * w; o[1] += t[1] * w; o[2] += t[2] * w; });
      return [Math.round(o[0] / sum * m / 255), Math.round(o[1] / sum * m / 255), Math.round(o[2] / sum * m / 255)];
    };
  }

  root.HubEffects = { near: near, tint: tint, recolour: recolour, SLOWEST: SLOWEST, speedOf: speedOf, smooth: smooth, add: add, help: { dim: dim, melt: melt, mod: mod, dice: dice, clamp: clamp, swing: swing, bell: bell, ramp: ramp, sum: sum }, MOVES: MOVES, MAX: MAX, PARTS: PARTS, SHOTS: SHOTS, topsFor: topsFor, topOf: topOf, dim: dim, moveOf: moveOf, movesFor: movesFor, plan: plan, along: along, strand: strand, steps: steps, colour: colour, frames: frames, single: single, rgb: rgb, hex: hex, mix: mix };
  if (typeof module !== 'undefined' && module.exports) { module.exports = root.HubEffects; require('./moves.js')(root.HubEffects); } // (a browser loads moves.js after this one)
})(typeof window !== 'undefined' ? window : {});
