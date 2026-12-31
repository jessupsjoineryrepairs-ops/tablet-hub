'use strict';
// How fast an effect plays on a light: the Speed slider next to its colour and brightness (public/app.js). 1-100, the middle (50) is as it was made, the ends are three
// times slower and three times quicker. Kept for each effect on each light, in config.tempo, so it plays that way the next time as well.
const MID = 50, SNAP = 3, MOST = 40;
const own = (value) => { const p = /^my:/.test(String(value)) && require('./myfx').pick(value); return (p && p.tempo) || MID; }; // one that was chosen at a speed (core/choices.js) has that one, until it's changed on a light
const at = (dev, value) => { const t = ((dev && dev.config) || {}).tempo; return (t && value && t[value]) || own(value); };
const round = (n) => { n = Math.max(1, Math.min(100, Math.round(Number(n)))); if (!Number.isFinite(n)) throw new Error('How fast?'); return Math.abs(n - MID) <= SNAP ? MID : n; }; // close to the middle is the middle
const forget = (dev, value) => { if (dev.config.tempo && dev.config.tempo[value]) { dev.config.tempo = Object.assign({}, dev.config.tempo); delete dev.config.tempo[value]; } return value; };
const of = (dev, value) => { const n = at(dev, value); return n === MID ? 1 : Math.pow(3, (n - MID) / 50); };
function put(dev, value, n) {
  n = round(n);
  const t = Object.assign({}, dev.config.tempo); delete t[value]; if (n !== own(value)) t[value] = n;
  for (const k of Object.keys(t).slice(0, -MOST)) delete t[k];
  dev.config.tempo = t;
  return n;
}
// Does what this light plays have a speed that can be set? fx: the hub's own player (core/fx.js).
function can(dev, value, adapter, fx) {
  if (!value || value === 'my:try' || value === 'fx:tree' || /^with:/.test(value)) return false; // (being built: it has its own speed there; the tree sets the pace of its copies, and a Nanoleaf that of a strip that goes along)
  if (fx && fx.current(dev.id) === value) return true;
  return !!(adapter && adapter.speeds && adapter.speeds(dev, value));
}
module.exports = { MID, round, forget, at, of, put, can };
