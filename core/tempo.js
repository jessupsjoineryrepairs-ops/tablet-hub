'use strict';
// How fast an effect plays on a light: the Speed slider next to its colour and brightness (public/app.js). 1-100, the middle (50) is as it was made, the ends are three
// times slower and three times quicker. Kept for each effect on each light, in config.tempo, so it plays that way the next time as well.
const MID = 50, SNAP = 3, MOST = 40;
const at = (dev, value) => { const t = ((dev && dev.config) || {}).tempo; return (t && value && t[value]) || MID; };
const of = (dev, value) => { const n = at(dev, value); return n === MID ? 1 : Math.pow(3, (n - MID) / 50); };
function put(dev, value, n) {
  n = Math.max(1, Math.min(100, Math.round(Number(n)))); if (!Number.isFinite(n)) throw new Error('How fast?');
  if (Math.abs(n - MID) <= SNAP) n = MID; // close to the middle is the middle
  const t = Object.assign({}, dev.config.tempo); delete t[value]; if (n !== MID) t[value] = n;
  for (const k of Object.keys(t).slice(0, -MOST)) delete t[k];
  dev.config.tempo = t;
  return n;
}
// Does what this light plays have a speed that can be set? fx: the hub's own player (core/fx.js).
function can(dev, value, adapter, fx) {
  if (!value || value === 'my:try' || value === 'fx:tree') return false; // (being built: it has its own speed there; the tree sets the pace of its copies)
  if (fx && fx.current(dev.id) === value) return true;
  return !!(adapter && adapter.speeds && adapter.speeds(dev, value));
}
module.exports = { MID, at, of, put, can };
