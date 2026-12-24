'use strict';
// Lighting effects made for Tapo LED strips. Colours are [hue 0-360, saturation 0-100, brightness 0-100]; "sequence" = one colour after
// the other, "random" = picked at random. They were first sent to the strips as effects of their own: the real strips said yes to that and then
// stayed on one pale colour. So the hub plays them (player below, core/fx.js): the whole strip changes colour together.
// What is built into the strips themselves is in tapo-official.js.

const { hsvToRgb, rgbToHex } = require('../core/color');
const official = require('./tapo-official');

const seq = (name, colors, o) => ({ name, type: 'sequence', sequence: colors, transition: 1500, duration: 0, spread: 8, direction: 1, repeat_times: 0, segments: [0], expansion_strategy: 1, ...o });
const rnd = (name, o) => ({ name, type: 'random', duration: 0, transition: 600, fadeoff: 500, segments: [0], expansion_strategy: 1, ...o });

const ALONG = 1, OUT = 3, IN = 4;

const EFFECTS = {
  // Soft ones.
  meeting: seq('Violet and Gold', [[275, 100, 90], [320, 95, 100], [38, 95, 100], [320, 95, 60], [265, 100, 35]], { transition: 800, spread: 5, direction: IN, about: 'Violet and gold, turn about' }),
  curtains: seq('Red Velvet', [[348, 100, 100], [18, 100, 100], [40, 90, 100], [230, 100, 45], [250, 100, 30]], { transition: 800, spread: 5, direction: OUT, about: 'Theatre reds and amber, then night blue' }),
  ripples: seq('Raindrop Ripples', [[185, 90, 100], [200, 100, 55], [215, 100, 20], [215, 100, 12], [200, 100, 40]], { transition: 800, spread: 3, direction: OUT, about: 'Drops lighting up a dark pool' }),
  tide: seq('Moon Tide', [[235, 100, 30], [225, 90, 70], [200, 25, 100], [180, 80, 80], [230, 100, 45]], { transition: 1000, spread: 6, direction: IN, about: 'Silver and navy water coming in' }),
  mermaid: seq('Mermaid', [[170, 85, 100], [185, 70, 90], [265, 75, 95], [310, 65, 100], [200, 90, 80]], { transition: 900, spread: 6, direction: IN, about: 'Sea green, violet and pink' }),
  peacock: seq('Peacock', [[178, 100, 90], [150, 100, 80], [225, 100, 100], [280, 90, 80], [45, 95, 100]], { transition: 800, spread: 5, direction: OUT, about: 'Teal, royal blue and a flash of gold' }),
  blossom: seq('Cherry Blossom', [[340, 60, 100], [335, 30, 100], [350, 80, 90], [110, 55, 60], [340, 50, 100]], { transition: 1000, spread: 5, direction: IN, about: 'Pinks with a little spring green' }),
  river: seq('Lava River', [[0, 100, 60], [12, 100, 100], [35, 100, 100], [8, 100, 90], [0, 100, 25]], { transition: 900, spread: 5, direction: ALONG, about: 'Glowing red and orange, slowly' }),
  koi: seq('Koi Pond', [[188, 100, 45], [192, 100, 35], [20, 100, 100], [30, 25, 100], [188, 100, 45], [195, 100, 30], [185, 100, 40], [15, 100, 100], [190, 100, 35]], { transition: 700, spread: 3, direction: ALONG, about: 'Orange and white fish passing through teal' }),
  lavender: seq('Lavender Field', [[268, 60, 90], [285, 45, 100], [320, 40, 100], [120, 45, 50], [260, 75, 80]], { transition: 1100, spread: 6, direction: ALONG, about: 'Lilac, soft pink and sage, calm' }),
  sunrise: seq('Tequila Sunrise', [[345, 100, 90], [10, 100, 100], [28, 100, 100], [45, 90, 100], [28, 100, 100], [10, 100, 100]], { transition: 1000, spread: 6, direction: ALONG, about: 'Raspberry melting into orange and gold' }),
  breath: seq('Slow Breath', [[190, 90, 100], [190, 95, 14], [262, 85, 100], [262, 95, 14], [330, 80, 100], [330, 95, 14]], { transition: 1000, spread: 7, direction: ALONG, about: 'One colour breathes in and out, then the next' }),
  embers: rnd('Glowing Embers', { hue_range: [0, 26], saturation_range: [92, 100], brightness_range: [15, 90], transition: 1400, fadeoff: 1000, about: 'What is left of the fire, glowing here and there' }),
  firefly: rnd('Firefly Night', { hue_range: [52, 95], saturation_range: [70, 100], brightness_range: [5, 90], transition: 1200, fadeoff: 1000, about: 'Little yellow-green glows in the dark' }),
  jelly: rnd('Jellyfish', { hue_range: [185, 315], saturation_range: [65, 100], brightness_range: [25, 100], transition: 1500, fadeoff: 1100, about: 'Blue, violet and pink drifting in deep water' }),
  snow: rnd('Soft Snow', { hue_range: [200, 220], saturation_range: [0, 35], brightness_range: [20, 100], transition: 1300, fadeoff: 1000, about: 'Cool white and pale blue, falling gently' }),

  // Not soft at all: dark gaps and quick jumps.
  racers: seq('Race Cars', [[0, 100, 100], [0, 100, 30], [0, 0, 0], [0, 0, 0], [0, 0, 0], [210, 100, 100], [210, 100, 30], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { transition: 180, spread: 1, direction: ALONG, about: 'A red one flashes past, then a blue one' }),
  sleigh: seq('Santa\'s Sleigh', [[0, 100, 100], [35, 100, 100], [40, 90, 60], [40, 80, 25], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { transition: 260, spread: 1, direction: ALONG, about: 'A red nose, then a trail of gold dust' }),
  train: seq('Colour Train', [[0, 100, 100], [45, 100, 100], [120, 100, 100], [200, 100, 100], [290, 100, 100]], { transition: 600, spread: 1, direction: ALONG, about: 'One bright colour after the other, no fading' }),
  clash: seq('Sparks', [[190, 100, 100], [200, 100, 30], [0, 0, 0], [0, 0, 0], [25, 100, 100], [15, 100, 30], [0, 0, 0], [0, 0, 0]], { transition: 220, spread: 1, direction: IN, about: 'Icy blue and orange flashes' }),
  popcorn: rnd('Popcorn', { hue_range: [28, 52], saturation_range: [30, 100], brightness_range: [0, 100], transition: 120, fadeoff: 350, about: 'Quick warm pops' }),
  confetti: rnd('Confetti', { hue_range: [0, 360], saturation_range: [85, 100], brightness_range: [20, 100], transition: 250, fadeoff: 300, about: 'Any colour next, jumping about' }),

  rainbow: seq('Rainbow Flow', [[0, 100, 100], [60, 100, 100], [120, 100, 100], [180, 100, 100], [240, 100, 100], [300, 100, 100]], { transition: 700, spread: 7 }),
  aurora: seq('Aurora Dance', [[130, 100, 90], [165, 90, 100], [200, 80, 90], [265, 90, 90], [290, 80, 80], [165, 90, 100]], { transition: 900, spread: 6, direction: 4 }),
  ocean: seq('Deep Ocean', [[190, 100, 70], [205, 100, 100], [225, 90, 80], [175, 90, 100], [210, 70, 60]], { transition: 800, spread: 6 }),
  sunset: seq('Sunset Glow', [[8, 100, 90], [20, 100, 100], [35, 95, 100], [330, 90, 85], [285, 85, 70], [20, 100, 100]], { transition: 1000, spread: 7 }),
  neon: seq('Neon Rave', [[320, 100, 100], [180, 100, 100], [55, 100, 100], [280, 100, 100]], { transition: 450, spread: 4 }),
  candycane: seq('Candy Cane', [[0, 100, 100], [0, 0, 100], [0, 100, 100], [0, 0, 100]], { transition: 900, spread: 3, direction: 1 }),
  christmas: seq('Christmas Chase', [[0, 100, 100], [120, 100, 85], [42, 100, 100], [0, 0, 100], [120, 100, 85]], { transition: 1200, spread: 5 }),
  noel: seq('Christmas Glow', [[0, 100, 100], [28, 100, 100], [125, 100, 100], [28, 100, 100]], { transition: 900, spread: 5 }),
  fire: rnd('Fire', { hue_range: [0, 32], saturation_range: [85, 100], brightness_range: [45, 100], transition: 350, fadeoff: 400 }),
  lightning: rnd('Lightning Storm', { hue_range: [200, 240], saturation_range: [0, 35], brightness_range: [8, 100], transition: 70, fadeoff: 350 }),
  sparkle: rnd('Starry Sparkle', { hue_range: [30, 60], saturation_range: [0, 40], brightness_range: [10, 100], transition: 900, fadeoff: 900 }),
  northern: rnd('Northern Lights', { hue_range: [140, 300], saturation_range: [70, 100], brightness_range: [40, 100], transition: 1300, fadeoff: 900 }),
  comet: seq('Comet Chase', [[30, 100, 100], [15, 100, 100], [0, 100, 60], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { spread: 1, transition: 300 }),
  heartbeat: seq('Heartbeat', [[350, 100, 100], [350, 100, 10]], { spread: 10, transition: 400 }),
};

// The ones that flicker, as they run along a strip that can show different colours next to each other: lights and near-dark between them.
// [colours, ms a step, how many lights each colour takes, the other way]
const RUN = {
  embers: [[[8, 100, 85], [0, 100, 28], [16, 100, 100], [0, 100, 12], [4, 100, 55], [22, 95, 95], [0, 100, 18], [10, 100, 45]], 800, 4],
  firefly: [[[70, 90, 95], [80, 100, 8], [80, 100, 3], [80, 100, 3], [58, 90, 75], [85, 100, 6], [85, 100, 3]], 900, 2],
  jelly: [[[190, 90, 100], [220, 100, 30], [275, 80, 100], [250, 100, 25], [310, 75, 100], [230, 100, 25]], 1000, 4, true],
  snow: [[[210, 8, 100], [215, 45, 30], [205, 60, 12], [200, 5, 85], [220, 50, 22], [210, 20, 60], [215, 60, 10]], 700, 2],
  popcorn: [[[40, 60, 100], [30, 100, 6], [30, 100, 6], [48, 35, 100], [30, 100, 6], [32, 100, 100], [30, 100, 6], [30, 100, 6], [30, 100, 6]], 220, 1],
  confetti: [[0, 50, 200, 120, 290, 25, 330, 220].reduce((l, h) => l.concat([[h, 100, 100], [h, 100, 8]]), []), 260, 1],
  fire: [[[18, 100, 100], [4, 100, 65], [28, 95, 100], [0, 100, 35], [12, 100, 90], [34, 90, 100], [2, 100, 45], [20, 100, 85]], 300, 2],
  lightning: [[[215, 15, 100], [220, 60, 20], [225, 80, 7], [225, 80, 7], [210, 5, 100], [215, 30, 55], [225, 80, 7], [225, 80, 7], [225, 80, 7], [225, 80, 7]], 150, 1],
  sparkle: [[[42, 25, 100], [38, 60, 10], [38, 60, 10], [50, 8, 100], [38, 60, 10], [35, 40, 65], [38, 60, 10], [38, 60, 10]], 600, 1],
  northern: [[[140, 90, 100], [170, 90, 60], [200, 85, 95], [265, 85, 100], [295, 85, 65], [160, 100, 40]], 1100, 5, true],
  heartbeat: [[[350, 100, 100], [350, 100, 30], [350, 100, 90], [350, 100, 10], [350, 100, 6], [350, 100, 6], [350, 100, 6]], 260, 2],
};
// How an effect runs along a strip: { colors, step, wide, back }
function alongOf(key) {
  const e = EFFECTS[key], r = RUN[key];
  return r ? { colors: r[0], step: r[1], wide: r[2], back: !!r[3] } : e ? { colors: e.sequence, step: Math.max(150, e.transition), wide: e.spread, back: e.direction === IN } : null;
}

// For the screen: what it looks like in words, which way it runs, its colours, and a picture (below).
const ABOUT = { rainbow: 'Every colour, one into the next', aurora: 'Green and violet northern lights', ocean: 'Deep blues, rolling slowly', sunset: 'Orange, pink and purple, softly', neon: 'Quick pinks, blues and yellows',
  candycane: 'Red, white, red, white', christmas: 'Red, green, gold and white', noel: 'Red to green by way of gold, gently', fire: 'A lively flame', lightning: 'Dark clouds and quick flashes', sparkle: 'Warm white stars',
  northern: 'Soft greens and violets coming and going', comet: 'An orange flash that burns out', heartbeat: 'A red pulse' };
const quick = (e) => e.transition < 700;
const moves = (e) => (quick(e) ? 'Quick' : 'Soft');
const hexOf = (h, s, v) => { const c = hsvToRgb(((h % 360) + 360) % 360, s / 100, v / 100); return rgbToHex(c.r, c.g, c.b); };
const span = (r, t) => r[0] + (r[1] - r[0]) * t;
const coloursOf = (e) => (e.type === 'random' ? [0, 0.25, 0.5, 0.75, 1].map((t) => hexOf(span(e.hue_range, t), span(e.saturation_range, 1 - t / 2), 100)) : e.sequence.filter((c) => c[2]).map((c) => hexOf(c[0], c[1], c[2])));
const LIST = Object.keys(EFFECTS).map((k) => { const e = EFFECTS[k]; return { id: 'tapo:' + k, name: e.name, by: 'hub', about: e.about || ABOUT[k], move: moves(e), colors: coloursOf(e).slice(0, 8), pic: true }; })
  .concat(Object.keys(official.OFFICIAL).map((k) => ({ id: 'strip:' + k, name: official.OFFICIAL[k].name, about: official.ABOUT[k], colors: official.OFFICIAL[k].display_colors.map((c) => hexOf(c[0], c[1], 100)) })));

// A still picture of an effect: its colours on the lights of a strip in an arch.
function picture(id) {
  const e = EFFECTS[String(id).replace(/^tapo:/, '')];
  if (!e) return null;
  const N = 27, dots = [], cs = e.type === 'random' ? null : e.sequence;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1), a = Math.PI * (1 - u), x = 160 + 128 * Math.cos(a), y = 186 - 134 * Math.sin(a);
    let c;
    if (!cs) { const r = (n) => { const v = Math.sin((i + 1) * n) * 9973; return v - Math.floor(v); }; c = hexOf(span(e.hue_range, r(12.9)), span(e.saturation_range, r(78.2)), span(e.brightness_range, Math.pow(r(37.7), 1.4))); } else {
      const run = e.direction === IN || e.direction === OUT ? Math.abs(u - 0.5) * 2 : u, p = (e.direction === OUT ? run : e.direction === IN ? 1 - run : run) * (cs.length - 1), n = Math.min(cs.length - 2, Math.floor(p)), f = p - n;
      const A = hsvToRgb(cs[n][0] % 360, cs[n][1] / 100, cs[n][2] / 100), B = hsvToRgb(cs[n + 1][0] % 360, cs[n + 1][1] / 100, cs[n + 1][2] / 100);
      c = rgbToHex(A.r + (B.r - A.r) * f, A.g + (B.g - A.g) * f, A.b + (B.b - A.b) * f);
    }
    dots.push('<circle cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) + '" r="26" fill="' + c + '" opacity=".16"/><circle cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) + '" r="10" fill="' + c + '"/>');
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 250">' + dots.join('') + '</svg>';
}

// An effect as the hub plays it: { every: how often to set a colour (ms), at: (seconds, how many times before) -> [hue, saturation, brightness] }. A whole strip shows one
// colour, so what was a dark gap along it becomes one short dim moment, and the strip itself softens each change a little.
const LOW = 6;
function player(key) {
  const e = EFFECTS[key];
  if (!e) return null;
  if (e.type === 'random') {
    const r = Math.random, dark = e.brightness_range[0] < 20 ? 1.7 : 1; // mostly dark with bright moments, not all of one level
    return { every: Math.max(500, Math.min(1500, e.transition)), at: () => [span(e.hue_range, r()), span(e.saturation_range, r()), Math.max(LOW, span(e.brightness_range, Math.pow(r(), dark)))] };
  }
  const list = [];
  e.sequence.forEach((c, i) => {
    const was = list[list.length - 1], me = c[2] ? c : [(was || e.sequence.find((x) => x[2]))[0], 100, LOW];
    if (!was || String(was) !== String(me)) list.push(me);
  });
  if (list.length > 1 && String(list[0]) === String(list[list.length - 1])) list.pop();
  if (quick(e)) return { every: 600, at: (t, n) => list[n % list.length] };
  return { every: 700, at: (t) => { const p = (t / 1.9) % list.length, i = Math.floor(p), f = p - i; return glide(list[i], list[(i + 1) % list.length], f < 0.45 ? 0 : (f - 0.45) / 0.55); } };
}
// From one colour to the next round the colour wheel. Straight from red to green, or orange to teal, goes through a pale cream: those hop.
function glide(a, b, f) {
  const way = ((b[0] - a[0]) % 360 + 540) % 360 - 180;
  if (Math.abs(way) > 70 || Math.min(a[1], b[1]) < 15) return f < 0.5 ? a : b;
  return [(a[0] + way * f + 360) % 360, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// The nearest of the hub's own effects (core/fx.js), for a strip that refuses to run one of its own.
const hubEffect = (value) => { const k = official.of(value); return k ? 'fx:' + (official.NEAR[k] || k) : null; };

module.exports = { EFFECTS, LIST, alongOf, picture, player, glide, hexOf, hubEffect };
