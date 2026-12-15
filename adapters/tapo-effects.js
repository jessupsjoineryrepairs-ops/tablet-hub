'use strict';
// Lighting effects for Tapo LED strips (L900, L920, L930). The strip runs these itself, so they are smooth
// (no stepping like effects the hub plays by changing the colour). Colours are [hue 0-360, saturation 0-100, brightness 0-100].
// "sequence" = colours flowing along the strip, "random" = sparkles picked at random, "pulse" = a pulse running along it.

const seq = (name, colors, o) => ({ name, type: 'sequence', sequence: colors, transition: 1500, duration: 0, spread: 8, direction: 1, repeat_times: 0, segments: [0], expansion_strategy: 1, ...o });
const rnd = (name, o) => ({ name, type: 'random', duration: 0, transition: 600, fadeoff: 500, segments: [0], expansion_strategy: 2, ...o });
const pulse = (name, colors, o) => ({ name, type: 'pulse', sequence: colors, transition: 500, duration: 0, fadeoff: 600, spread: 6, direction: 1, repeat_times: 0, backgrounds: [[0, 100, 8]], segments: [0], expansion_strategy: 1, ...o });

const EFFECTS = {
  rainbow: seq('Rainbow Flow', [[0, 100, 100], [60, 100, 100], [120, 100, 100], [180, 100, 100], [240, 100, 100], [300, 100, 100]], { transition: 1800, spread: 14 }),
  aurora: seq('Aurora Dance', [[130, 100, 90], [165, 90, 100], [200, 80, 90], [265, 90, 90], [290, 80, 80], [165, 90, 100]], { transition: 2800, spread: 12, direction: 4 }),
  ocean: seq('Deep Ocean', [[190, 100, 70], [205, 100, 100], [225, 90, 80], [175, 90, 100], [210, 70, 60]], { transition: 2400, spread: 16 }),
  sunset: seq('Sunset Glow', [[8, 100, 90], [20, 100, 100], [35, 95, 100], [330, 90, 85], [285, 85, 70], [20, 100, 100]], { transition: 5000, spread: 22 }),
  neon: seq('Neon Rave', [[320, 100, 100], [180, 100, 100], [55, 100, 100], [280, 100, 100]], { transition: 450, spread: 4 }),
  candycane: seq('Candy Cane', [[0, 100, 100], [0, 0, 100], [0, 100, 100], [0, 0, 100]], { transition: 900, spread: 3, direction: 1 }),
  christmas: seq('Christmas Chase', [[0, 100, 100], [120, 100, 85], [42, 100, 100], [0, 0, 100], [120, 100, 85]], { transition: 1200, spread: 5 }),
  fire: rnd('Fire', { hue_range: [0, 32], saturation_range: [85, 100], brightness_range: [45, 100], transition: 350, fadeoff: 400 }),
  lightning: rnd('Lightning Storm', { hue_range: [200, 240], saturation_range: [0, 35], brightness_range: [8, 100], transition: 70, fadeoff: 350 }),
  sparkle: rnd('Starry Sparkle', { hue_range: [30, 60], saturation_range: [0, 40], brightness_range: [10, 100], transition: 900, fadeoff: 900 }),
  northern: rnd('Northern Lights', { hue_range: [140, 300], saturation_range: [70, 100], brightness_range: [40, 100], transition: 2200, fadeoff: 1500 }),
  comet: pulse('Comet Chase', [[30, 100, 100], [15, 100, 100], [0, 100, 80]], { spread: 7, transition: 300, fadeoff: 700 }),
  heartbeat: pulse('Heartbeat', [[350, 100, 100]], { spread: 30, transition: 250, fadeoff: 900, backgrounds: [[350, 100, 10]] }),
};

const LIST = Object.keys(EFFECTS).map((k) => ({ id: 'tapo:' + k, name: EFFECTS[k].name }));

// The request body the strip expects.
function payload(key) {
  const e = EFFECTS[key];
  if (!e) throw new Error('Unknown strip effect');
  return Object.assign({ custom: 1, id: 'hub-' + key, brightness: 100, enable: 1 }, JSON.parse(JSON.stringify(e)),
    e.type === 'random' ? { random_seed: Math.floor(Math.random() * 1e6) } : {});
}

function keyForName(name) { return Object.keys(EFFECTS).find((k) => EFFECTS[k].name === name) || null; }

module.exports = { EFFECTS, LIST, payload, keyForName };
