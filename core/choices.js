'use strict';
// An effect in other colours, or at another speed: what somebody chose after tapping one (public/lights.js). What was there already stays as it was, for the schedules and scenes that
// use it: each choice is an effect of its own, kept by core/myfx.js, with the name of the one it was made from. The same choice again is the same effect.
const E = require('../public/effects.js'), myfx = require('./myfx'), tempo = require('./tempo'), designs = require('./designs'), fx = require('./fx');
const tapo = require('../adapters/tapo-effects'), short = require('../adapters/tapo-short');

// The hub's simple ones that have no recipe: the movement that is nearest to it.
const SIMPLE = { christmas: 'fade', noel: 'fade', planets: 'fade', candy: 'fade', bulbs: 'jump', snow: 'tide', fireplace: 'flicker', candle: 'candle', aurora: 'fade', ocean: 'tide', sunset: 'fade', rainbow: 'fade', party: 'jump', twinkle: 'sparkle' };
// How an effect can be given other colours: { recipe, exact: the recipe is what it plays, film: painted panel by panel (its frames get the colours) }. null: it's the light's own.
function base(id) {
  const p = myfx.pick(id); if (p) return p.of === id ? null : base(p.of);
  if (myfx.is(id)) { const e = myfx.get(id); return e && id !== myfx.TRY ? { id, name: e.name, recipe: e, exact: true } : null; }
  const d = designs.byId(id);
  if (d) return d.mine ? { id, name: d.name, recipe: d.mine, exact: true } : { id, name: d.name, recipe: { for: 'panels', move: 'flow', colors: d.colours, speed: 5 }, film: true, exact: true, from: d.colours };
  const f = fx.of(id), t = /^tapo:([a-z]+)$/.exec(String(id)), e = t && Object.prototype.hasOwnProperty.call(tapo.EFFECTS, t[1]) ? tapo.EFFECTS[t[1]] : null;
  if (f) { const k = String(id).slice(3); if (f.tree) return null; return { id, name: f.name, recipe: f.mine || { for: 'strip', move: SIMPLE[k] || 'fade', colors: (fx.LIST.find((x) => x.id === id) || {}).colors || ['#ff9632'], speed: 4 }, exact: !!f.mine }; }
  if (e) return { id, name: e.name, recipe: e.mine || base(short.FOLD[id]).recipe, exact: !!e.mine };
  return short.FOLD[id] ? { id, name: (tapo.LIST.find((x) => x.id === id) || {}).name || 'Effect', recipe: base(short.FOLD[id]).recipe, exact: false } : null;
}
const hexes = (l) => (Array.isArray(l) ? l : []).filter((c) => /^#[0-9a-f]{6}$/i.test(String(c))).map((c) => c.toLowerCase()).slice(0, E.MAX);
// What this light has to be told to play. o: { colors: none = as it was made, scheme: what they're called, speed: 1-100 (core/tempo.js) }
function value(dev, id, o) {
  const b = base(id), colors = hexes(o.colors), n = tempo.round(o.speed == null ? tempo.at(dev, id) : o.speed), was = b ? b.id : String(id);
  if (!colors.length && n === tempo.at(dev, was)) return was;
  if (!b || (!colors.length && !b.exact)) { tempo.put(dev, was, n); return was; } // the light's own: only its speed can be chosen
  // (without the name of its own that one built here has: with it, the choice was kept under that name and was made from itself, round and round without an end:
  // "Maximum call stack size exceeded" on My Stained Glass, 2 January 2027)
  const e = Object.assign({}, colors.length ? E.tint(b.recipe, colors) : JSON.parse(JSON.stringify(b.recipe)), { id: undefined, of: was, tempo: n, name: (b.name + (colors.length ? ' · ' + (String(o.scheme || '').trim().slice(0, 24) || 'my colours') : '')).slice(0, 60) });
  if (b.film) { e.film = true; if (colors.length) e.colors = colors; }
  if (colors.length) e.chosen = colors; // as they were chosen, to find the scheme again
  return tempo.forget(dev, myfx.keep(e));
}
module.exports = { base, value };
