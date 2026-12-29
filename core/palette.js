'use strict';
// The colours a light is showing while it plays an effect, for the room photo (public/app.js): a list of hex colours, or null when
// they can't be known (the photo then uses the colours that light had when the photo was taken).
const { hsvToRgb, rgbToHex, hexToRgb, rgbToHsv } = require('./color');
const tapo = require('../adapters/tapo-effects'), official = require('../adapters/tapo-official'), myfx = require('./myfx');

const HUB = { // core/fx.js
  christmas: ['#ff0000', '#00c800', '#ffb000', '#ffffff'], noel: ['#ff0000', '#ff7800', '#00b428'], bulbs: ['#ff0000', '#00c81e', '#ff6400'], planets: ['#ff0000', '#ffffff', '#00c81e', '#ff6400'], candy: ['#ff0000', '#ffffff'], snow: ['#0a5cff', '#7fb0ff', '#c8dcff'], fireplace: ['#ff3a08', '#ff7a18', '#ffa030'], candle: ['#ff9a3c', '#ffb45a'],
  aurora: ['#22ff9a', '#22c8ff', '#6a5cff'], ocean: ['#1488ff', '#18c8ff', '#2050ff'], sunset: ['#ff5a1e', '#ffa01e', '#ff2a6a'],
  rainbow: ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff'], party: ['#ff0080', '#00ff80', '#8000ff', '#ffff00'], twinkle: ['#ffc070', '#ffe0b0'],
};
const hsv = (h, s, v) => { const c = hsvToRgb(((h % 360) + 360) % 360, Math.max(0, Math.min(100, s)) / 100, v == null ? 1 : Math.max(0.35, v / 100)); return rgbToHex(c.r, c.g, c.b); };
const tidy = (list) => { const out = list.filter((c, i) => c && list.indexOf(c) === i).slice(0, 8); return out.length ? out : null; };

// A Tapo strip's effect: its list of colours, or the range it picks from.
function ofTapo(e) {
  if (!e) return null;
  const seq = [e.sequence, e.display_colors].find((x) => Array.isArray(x) && x.length && Array.isArray(x[0]));
  if (seq) return tidy(seq.map((c) => hsv(c[0], c[1], c[2])));
  if (Array.isArray(e.hue_range)) { const [a, b] = e.hue_range, s = e.saturation_range || [100, 100]; return tidy([0, 0.5, 1].map((t) => hsv(a + (b - a) * t, (s[0] + s[1]) / 2))); }
  return null;
}
// Panels each set to their own colour: "panels; id frames R G B W T …".
function ofAnim(data) {
  const n = String(data || '').trim().split(/\s+/).map(Number), out = [];
  let i = 1;
  for (let p = 0; p < n[0] && i < n.length; p++) { i++; const frames = n[i++]; for (let f = 0; f < frames && i + 4 < n.length + 1; f++, i += 5) if (n[i] + n[i + 1] + n[i + 2] > 20) out.push(rgbToHex(n[i], n[i + 1], n[i + 2])); }
  return tidy(out);
}
// The colour of a white light at so many kelvin (warm 2500 … cool 6500), as it looks on a wall.
function white(k) {
  if (!k) return null;
  const t = Math.max(0, Math.min(1, (k - 2200) / 4300)), mix = (a, b) => Math.round(a + (b - a) * t);
  return rgbToHex(255, mix(178, 246), mix(102, 255));
}
const ofNanoleaf = (p) => (Array.isArray(p) ? tidy(p.filter((c) => c && c.brightness !== 0).map((c) => hsv(c.hue, c.saturation, c.brightness))) : null);

// The main colours of the tree's movie (core/tree.js), the ones shown longest first.
function ofTree(tree) {
  if (!tree || tree.off) return null;
  if (tree.solid) return [tree.solid];
  if (tree.palette) return tree.palette;
  if (!tree.steps) return null;
  const by = new Map(); let all = 0;
  for (const s of tree.steps) {
    if (s.c === '#000000') continue;
    const k = [1, 3, 5].map((i) => Math.round(parseInt(s.c.substr(i, 2), 16) / 85)).join(), x = by.get(k) || { c: s.c, ms: 0 };
    x.ms += s.ms; all += s.ms; by.set(k, x);
  }
  return tidy(Array.from(by.values()).sort((a, b) => b.ms - a.ms).filter((x) => x.ms > all * 0.06).slice(0, 5).map((x) => x.c));
}

function of(dev, state, tree) {
  const e = String((state && state.effect) || '');
  if (!e) return dev.adapter === 'twinkly' && state && !state.color ? ofTree(tree) : null; // a playlist has no effect name
  const hub = /^fx:([a-z]+)$/.exec(e);
  if (hub) return hub[1] === 'tree' ? ofTree(tree) || HUB.christmas : HUB[hub[1]] || ((require('./fx').of(e) || {}).mine || {}).colors || null;
  if (myfx.is(e)) return myfx.get(e) ? myfx.colours(myfx.get(e)) : null;
  if (state.palette) return state.palette; // the light said so itself
  if (/^tapo:/.test(e) && tapo.EFFECTS[e.slice(5)]) return ofTapo(tapo.EFFECTS[e.slice(5)]);
  if (official.of(e)) return ofTapo(official.OFFICIAL[official.of(e)]);
  if (dev.adapter === 'twinkly') return ofTree(tree);
  return null;
}
// Which way round the colour wheel (0-360), or null for white and near white; and that in a word.
function hue(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || ''); if (!m) return null;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255), top = Math.max(r, g, b), d = top - Math.min(r, g, b); if (!top || d / top < 0.2) return null;
  return ((top === r ? (g - b) / d : top === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360;
}
const colourName = (hex) => { const h = hue(hex); return h == null ? '' : [[14, 'Red'], [42, 'Orange'], [70, 'Yellow'], [165, 'Green'], [200, 'Light blue'], [255, 'Blue'], [290, 'Purple'], [340, 'Pink'], [361, 'Red']].find((x) => h < x[0])[1]; };
// The other way round: a colour that is meant as white, as so many kelvin; null for a real colour. Lights have proper white for that: mixed from red, green and blue it isn't.
function kelvin(hex) {
  const c = hexToRgb(hex), x = rgbToHsv(c.r, c.g, c.b); if (x.v < 0.85) return null;
  if (x.s < 0.03) return 6500; // plain white: clean, nothing warm about it
  if (x.h >= 20 && x.h <= 52 && x.s <= 0.45) return Math.round((5000 - Math.min(1, x.s / 0.36) * 2300) / 50) * 50;
  return x.h >= 195 && x.h <= 245 && x.s <= 0.12 ? 6500 : null;
}
module.exports = { kelvin, hue, colourName, HUB, of, ofAnim, white, ofTapo, ofNanoleaf, ofTree };
