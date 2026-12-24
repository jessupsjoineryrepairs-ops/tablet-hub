'use strict';
// Lighting effects for Tapo LED strips (L900, L920, L930). The strip runs these itself, so they are smooth
// (no stepping like effects the hub plays by changing the colour). Colours are [hue 0-360, saturation 0-100, brightness 0-100].
// "sequence" = colours flowing along the strip, "random" = sparkles picked at random.

const { hsvToRgb, rgbToHex } = require('../core/color');

const seq = (name, colors, o) => ({ name, type: 'sequence', sequence: colors, transition: 1500, duration: 0, spread: 8, direction: 1, repeat_times: 0, segments: [0], expansion_strategy: 1, ...o });
const rnd = (name, o) => ({ name, type: 'random', duration: 0, transition: 600, fadeoff: 500, segments: [0], expansion_strategy: 1, ...o });

// Which way the colours run. TP-Link's own effects use 1, 3 and 4, and nothing published says what the numbers mean. Reading 3 as out from the
// middle and 4 as in from the ends is a best guess, not yet seen on a real strip: if it's wrong, change the numbers here and every effect follows.
const ALONG = 1, OUT = 3, IN = 4;

const EFFECTS = {
  // Soft ones. On the real strips 1.5 seconds a step and 7 wide couldn't be seen moving, so transition x spread stays at 7000 or less.
  meeting: seq('Meet in the Middle', [[275, 100, 90], [320, 95, 100], [38, 95, 100], [320, 95, 60], [265, 100, 35]], { transition: 800, spread: 5, direction: IN, about: 'Violet and gold run in from both ends' }),
  curtains: seq('Opening Curtains', [[348, 100, 100], [18, 100, 100], [40, 90, 100], [230, 100, 45], [250, 100, 30]], { transition: 800, spread: 5, direction: OUT, about: 'Red and amber open out from the middle' }),
  ripples: seq('Raindrop Ripples', [[185, 90, 100], [200, 100, 55], [215, 100, 20], [215, 100, 12], [200, 100, 40]], { transition: 500, spread: 3, direction: OUT, about: 'Drops landing in the middle of a dark pool' }),
  tide: seq('Moon Tide', [[235, 100, 30], [225, 90, 70], [200, 25, 100], [180, 80, 80], [230, 100, 45]], { transition: 1000, spread: 6, direction: IN, about: 'Silver and navy water coming in' }),
  mermaid: seq('Mermaid', [[170, 85, 100], [185, 70, 90], [265, 75, 95], [310, 65, 100], [200, 90, 80]], { transition: 900, spread: 6, direction: IN, about: 'Sea green, violet and pink' }),
  peacock: seq('Peacock', [[178, 100, 90], [150, 100, 80], [225, 100, 100], [280, 90, 80], [45, 95, 100]], { transition: 800, spread: 5, direction: OUT, about: 'Teal, royal blue and a flash of gold' }),
  blossom: seq('Cherry Blossom', [[340, 60, 100], [335, 30, 100], [350, 80, 90], [110, 55, 60], [340, 50, 100]], { transition: 1000, spread: 5, direction: IN, about: 'Pinks with a little spring green' }),
  river: seq('Lava River', [[0, 100, 60], [12, 100, 100], [35, 100, 100], [8, 100, 90], [0, 100, 25]], { transition: 900, spread: 5, direction: ALONG, about: 'Glowing red and orange, creeping along' }),
  koi: seq('Koi Pond', [[188, 100, 45], [192, 100, 35], [20, 100, 100], [30, 25, 100], [188, 100, 45], [195, 100, 30], [185, 100, 40], [15, 100, 100], [190, 100, 35]], { transition: 700, spread: 3, direction: ALONG, about: 'Orange and white fish gliding through teal' }),
  lavender: seq('Lavender Field', [[268, 60, 90], [285, 45, 100], [320, 40, 100], [120, 45, 50], [260, 75, 80]], { transition: 1100, spread: 6, direction: ALONG, about: 'Lilac, soft pink and sage, calm' }),
  sunrise: seq('Tequila Sunrise', [[345, 100, 90], [10, 100, 100], [28, 100, 100], [45, 90, 100], [28, 100, 100], [10, 100, 100]], { transition: 1000, spread: 6, direction: ALONG, about: 'Raspberry melting into orange and gold' }),
  breath: seq('Slow Breath', [[190, 90, 100], [190, 95, 14], [262, 85, 100], [262, 95, 14], [330, 80, 100], [330, 95, 14]], { transition: 1000, spread: 7, direction: ALONG, about: 'One colour breathes in and out, then the next' }),
  embers: rnd('Glowing Embers', { hue_range: [0, 26], saturation_range: [92, 100], brightness_range: [15, 90], transition: 1400, fadeoff: 1000, about: 'What is left of the fire, glowing here and there' }),
  firefly: rnd('Firefly Night', { hue_range: [52, 95], saturation_range: [70, 100], brightness_range: [5, 90], transition: 1200, fadeoff: 1000, about: 'Little yellow-green glows in the dark' }),
  jelly: rnd('Jellyfish', { hue_range: [185, 315], saturation_range: [65, 100], brightness_range: [25, 100], transition: 1500, fadeoff: 1100, about: 'Blue, violet and pink drifting in deep water' }),
  snow: rnd('Soft Snow', { hue_range: [200, 220], saturation_range: [0, 35], brightness_range: [20, 100], transition: 1300, fadeoff: 1000, about: 'Cool white and pale blue, falling gently' }),

  // Not soft at all: hard edges, dark gaps and quick jumps.
  racers: seq('Race Cars', [[0, 100, 100], [0, 100, 30], [0, 0, 0], [0, 0, 0], [0, 0, 0], [210, 100, 100], [210, 100, 30], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { transition: 180, spread: 1, direction: ALONG, about: 'A red and a blue car chasing each other' }),
  sleigh: seq('Santa\'s Sleigh', [[0, 100, 100], [35, 100, 100], [40, 90, 60], [40, 80, 25], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { transition: 260, spread: 1, direction: ALONG, about: 'A red nose with a trail of gold dust' }),
  train: seq('Colour Train', [[0, 100, 100], [45, 100, 100], [120, 100, 100], [200, 100, 100], [290, 100, 100]], { transition: 600, spread: 1, direction: ALONG, about: 'Blocks of bright colour marching along' }),
  clash: seq('Crash in the Middle', [[190, 100, 100], [200, 100, 30], [0, 0, 0], [0, 0, 0], [25, 100, 100], [15, 100, 30], [0, 0, 0], [0, 0, 0]], { transition: 220, spread: 1, direction: IN, about: 'Sparks shoot in from both ends and meet' }),
  popcorn: rnd('Popcorn', { hue_range: [28, 52], saturation_range: [30, 100], brightness_range: [0, 100], transition: 120, fadeoff: 350, about: 'Quick warm pops all over the place' }),
  confetti: rnd('Confetti', { hue_range: [0, 360], saturation_range: [85, 100], brightness_range: [20, 100], transition: 250, fadeoff: 300, about: 'Every colour at once, jumping about' }),

  rainbow: seq('Rainbow Flow', [[0, 100, 100], [60, 100, 100], [120, 100, 100], [180, 100, 100], [240, 100, 100], [300, 100, 100]], { transition: 700, spread: 7 }),
  aurora: seq('Aurora Dance', [[130, 100, 90], [165, 90, 100], [200, 80, 90], [265, 90, 90], [290, 80, 80], [165, 90, 100]], { transition: 900, spread: 6, direction: 4 }),
  ocean: seq('Deep Ocean', [[190, 100, 70], [205, 100, 100], [225, 90, 80], [175, 90, 100], [210, 70, 60]], { transition: 800, spread: 6 }),
  sunset: seq('Sunset Glow', [[8, 100, 90], [20, 100, 100], [35, 95, 100], [330, 90, 85], [285, 85, 70], [20, 100, 100]], { transition: 1000, spread: 7 }),
  neon: seq('Neon Rave', [[320, 100, 100], [180, 100, 100], [55, 100, 100], [280, 100, 100]], { transition: 450, spread: 4 }),
  candycane: seq('Candy Cane', [[0, 100, 100], [0, 0, 100], [0, 100, 100], [0, 0, 100]], { transition: 900, spread: 3, direction: 1 }),
  christmas: seq('Christmas Chase', [[0, 100, 100], [120, 100, 85], [42, 100, 100], [0, 0, 100], [120, 100, 85]], { transition: 1200, spread: 5 }),
  // Soft, but plain to see: red to green by way of gold. On the real strips 1.5 seconds a step and 7 wide couldn't be seen moving at all, and at
  // 7 seconds and 20 wide they sat on one colour (a pale gold that looked white).
  noel: seq('Christmas Glow', [[0, 100, 100], [28, 100, 100], [125, 100, 100], [28, 100, 100]], { transition: 500, spread: 5 }),
  fire: rnd('Fire', { hue_range: [0, 32], saturation_range: [85, 100], brightness_range: [45, 100], transition: 350, fadeoff: 400 }),
  lightning: rnd('Lightning Storm', { hue_range: [200, 240], saturation_range: [0, 35], brightness_range: [8, 100], transition: 70, fadeoff: 350 }),
  sparkle: rnd('Starry Sparkle', { hue_range: [30, 60], saturation_range: [0, 40], brightness_range: [10, 100], transition: 900, fadeoff: 900 }),
  northern: rnd('Northern Lights', { hue_range: [140, 300], saturation_range: [70, 100], brightness_range: [40, 100], transition: 1300, fadeoff: 900 }),
  comet: seq('Comet Chase', [[30, 100, 100], [15, 100, 100], [0, 100, 60], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { spread: 1, transition: 300 }),
  heartbeat: seq('Heartbeat', [[350, 100, 100], [350, 100, 10]], { spread: 10, transition: 400 }),
};

// For the screen: what it looks like in words, which way it runs, its colours, and a picture (below).
const ABOUT = { rainbow: 'Every colour, flowing along', aurora: 'Green and violet northern lights', ocean: 'Deep blues, rolling slowly', sunset: 'Orange, pink and purple, softly', neon: 'Quick pinks, blues and yellows',
  candycane: 'Red and white stripes', christmas: 'Red, green, gold and white', noel: 'Red to green by way of gold, gently', fire: 'A lively flame', lightning: 'Dark clouds and quick flashes', sparkle: 'Warm white stars',
  northern: 'Soft greens and violets coming and going', comet: 'One bright tail racing along', heartbeat: 'A red pulse' };
const moves = (e) => (e.type === 'random' ? (e.transition < 300 ? 'Quick jumps' : 'Here and there') : e.direction === IN ? 'Ends to middle' : e.direction === OUT ? 'Middle to ends' : 'Flows along');
const hexOf = (h, s, v) => { const c = hsvToRgb(((h % 360) + 360) % 360, s / 100, v / 100); return rgbToHex(c.r, c.g, c.b); };
const span = (r, t) => r[0] + (r[1] - r[0]) * t;
const coloursOf = (e) => (e.type === 'random' ? [0, 0.25, 0.5, 0.75, 1].map((t) => hexOf(span(e.hue_range, t), span(e.saturation_range, 1 - t / 2), 100)) : e.sequence.filter((c) => c[2]).map((c) => hexOf(c[0], c[1], c[2])));
const LIST = Object.keys(EFFECTS).map((k) => { const e = EFFECTS[k]; return { id: 'tapo:' + k, name: e.name, by: 'hub', about: e.about || ABOUT[k], move: moves(e), colors: coloursOf(e).slice(0, 8), pic: true }; });

// A still picture of an effect: the lights of a strip in an arch, with arrows for the way the colours run.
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
  const arrow = (x, way) => '<path d="M' + (x - 9 * way) + ' 150l' + 18 * way + ' 14l' + -18 * way + ' 14" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>';
  const arrows = !cs ? '' : e.direction === IN ? arrow(112, 1) + arrow(208, -1) : e.direction === OUT ? arrow(138, -1) + arrow(182, 1) : arrow(148, 1) + arrow(174, 1);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 250">' + dots.join('') + arrows + '</svg>';
}

// The request body the strip expects. Every field the strip's own effects have is there: it refuses one that is incomplete.
function payload(key, brightness) {
  const e = EFFECTS[key];
  if (!e) throw new Error('Unknown strip effect');
  const out = Object.assign({ custom: 1, id: 'hub-' + key, brightness: Math.max(1, Math.min(100, Math.round(brightness) || 100)), enable: 1 }, JSON.parse(JSON.stringify(e)));
  delete out.about; // for the screen, not for the strip
  if (e.type === 'random') {
    const at = (t) => { const mid = (r) => Math.round(r[0] + (r[1] - r[0]) * t); return [mid(e.hue_range), mid(e.saturation_range), 100]; };
    Object.assign(out, { random_seed: 1 + Math.floor(Math.random() * 99), display_colors: [at(0), at(0.5), at(1)], init_states: [at(0.5)], backgrounds: [at(0), at(1)].map((c) => [c[0], c[1], Math.max(10, e.brightness_range[0])]) });
  } else out.display_colors = e.sequence.filter((c, n) => c[2] && e.sequence.findIndex((x) => String(x) === String(c)) === n).slice(0, 4);
  return out;
}
const offPayload = (key) => Object.assign(payload(EFFECTS[key] ? key : 'aurora'), { enable: 0 });

// The nearest of the hub's own effects (core/fx.js), for a strip that refuses to run this one itself.
const NEAR = { racers: 'party', sleigh: 'christmas', train: 'party', clash: 'party', popcorn: 'fireplace', confetti: 'party', meeting: 'rainbow', curtains: 'sunset', ripples: 'ocean', tide: 'ocean', mermaid: 'aurora', peacock: 'aurora', blossom: 'twinkle', river: 'fireplace', koi: 'ocean', lavender: 'aurora', sunrise: 'sunset', breath: 'aurora',
  embers: 'fireplace', firefly: 'candle', jelly: 'aurora', snow: 'twinkle',
  rainbow: 'rainbow', aurora: 'aurora', ocean: 'ocean', sunset: 'sunset', neon: 'party', candycane: 'christmas', christmas: 'christmas', noel: 'noel', fire: 'fireplace',
  lightning: 'twinkle', sparkle: 'twinkle', northern: 'aurora', comet: 'fireplace', heartbeat: 'candle' };
const hubEffect = (value) => { const k = NEAR[String(value).replace(/^tapo:/, '')]; return k ? 'fx:' + k : null; };

function keyForName(name) { return Object.keys(EFFECTS).find((k) => EFFECTS[k].name === name) || null; }

module.exports = { EFFECTS, LIST, picture, payload, offPayload, hubEffect, keyForName };
