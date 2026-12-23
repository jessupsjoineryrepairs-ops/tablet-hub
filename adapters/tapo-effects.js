'use strict';
// Lighting effects for Tapo LED strips (L900, L920, L930). The strip runs these itself, so they are smooth
// (no stepping like effects the hub plays by changing the colour). Colours are [hue 0-360, saturation 0-100, brightness 0-100].
// "sequence" = colours flowing along the strip, "random" = sparkles picked at random.

const seq = (name, colors, o) => ({ name, type: 'sequence', sequence: colors, transition: 1500, duration: 0, spread: 8, direction: 1, repeat_times: 0, segments: [0], expansion_strategy: 1, ...o });
const rnd = (name, o) => ({ name, type: 'random', duration: 0, transition: 600, fadeoff: 500, segments: [0], expansion_strategy: 1, ...o });

const EFFECTS = {
  rainbow: seq('Rainbow Flow', [[0, 100, 100], [60, 100, 100], [120, 100, 100], [180, 100, 100], [240, 100, 100], [300, 100, 100]], { transition: 1800, spread: 14 }),
  aurora: seq('Aurora Dance', [[130, 100, 90], [165, 90, 100], [200, 80, 90], [265, 90, 90], [290, 80, 80], [165, 90, 100]], { transition: 2800, spread: 12, direction: 4 }),
  ocean: seq('Deep Ocean', [[190, 100, 70], [205, 100, 100], [225, 90, 80], [175, 90, 100], [210, 70, 60]], { transition: 2400, spread: 16 }),
  sunset: seq('Sunset Glow', [[8, 100, 90], [20, 100, 100], [35, 95, 100], [330, 90, 85], [285, 85, 70], [20, 100, 100]], { transition: 5000, spread: 22 }),
  neon: seq('Neon Rave', [[320, 100, 100], [180, 100, 100], [55, 100, 100], [280, 100, 100]], { transition: 450, spread: 4 }),
  candycane: seq('Candy Cane', [[0, 100, 100], [0, 0, 100], [0, 100, 100], [0, 0, 100]], { transition: 900, spread: 3, direction: 1 }),
  christmas: seq('Christmas Chase', [[0, 100, 100], [120, 100, 85], [42, 100, 100], [0, 0, 100], [120, 100, 85]], { transition: 1200, spread: 5 }),
  // Slow and soft: long stretches of colour drifting into each other, red to green by way of gold.
  noel: seq('Christmas Glow', [[0, 100, 100], [30, 100, 100], [125, 100, 85], [36, 75, 100]], { transition: 7000, spread: 20 }),
  fire: rnd('Fire', { hue_range: [0, 32], saturation_range: [85, 100], brightness_range: [45, 100], transition: 350, fadeoff: 400 }),
  lightning: rnd('Lightning Storm', { hue_range: [200, 240], saturation_range: [0, 35], brightness_range: [8, 100], transition: 70, fadeoff: 350 }),
  sparkle: rnd('Starry Sparkle', { hue_range: [30, 60], saturation_range: [0, 40], brightness_range: [10, 100], transition: 900, fadeoff: 900 }),
  northern: rnd('Northern Lights', { hue_range: [140, 300], saturation_range: [70, 100], brightness_range: [40, 100], transition: 2200, fadeoff: 1500 }),
  comet: seq('Comet Chase', [[30, 100, 100], [15, 100, 100], [0, 100, 60], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { spread: 1, transition: 300 }),
  heartbeat: seq('Heartbeat', [[350, 100, 100], [350, 100, 10]], { spread: 16, transition: 500 }),
};

const LIST = Object.keys(EFFECTS).map((k) => ({ id: 'tapo:' + k, name: EFFECTS[k].name, by: 'hub' }));

// The request body the strip expects. Every field the strip's own effects have is there: it refuses one that is incomplete.
function payload(key, brightness) {
  const e = EFFECTS[key];
  if (!e) throw new Error('Unknown strip effect');
  const out = Object.assign({ custom: 1, id: 'hub-' + key, brightness: Math.max(1, Math.min(100, Math.round(brightness) || 100)), enable: 1 }, JSON.parse(JSON.stringify(e)));
  if (e.type === 'random') {
    const at = (t) => { const mid = (r) => Math.round(r[0] + (r[1] - r[0]) * t); return [mid(e.hue_range), mid(e.saturation_range), 100]; };
    Object.assign(out, { random_seed: 1 + Math.floor(Math.random() * 99), display_colors: [at(0), at(0.5), at(1)], init_states: [at(0.5)], backgrounds: [at(0), at(1)].map((c) => [c[0], c[1], Math.max(10, e.brightness_range[0])]) });
  } else out.display_colors = e.sequence.filter((c, n) => c[2] && e.sequence.findIndex((x) => String(x) === String(c)) === n).slice(0, 4);
  return out;
}
const offPayload = (key) => Object.assign(payload(EFFECTS[key] ? key : 'aurora'), { enable: 0 });

// The nearest of the hub's own effects (core/fx.js), for a strip that refuses to run this one itself.
const NEAR = { rainbow: 'rainbow', aurora: 'aurora', ocean: 'ocean', sunset: 'sunset', neon: 'party', candycane: 'christmas', christmas: 'christmas', noel: 'noel', fire: 'fireplace',
  lightning: 'twinkle', sparkle: 'twinkle', northern: 'aurora', comet: 'fireplace', heartbeat: 'candle' };
const hubEffect = (value) => { const k = NEAR[String(value).replace(/^tapo:/, '')]; return k ? 'fx:' + k : null; };

function keyForName(name) { return Object.keys(EFFECTS).find((k) => EFFECTS[k].name === name) || null; }

module.exports = { EFFECTS, LIST, payload, offPayload, hubEffect, keyForName };
