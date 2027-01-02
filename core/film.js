'use strict';
// What a light is playing, as something the screen can play too (public/live.js, the lights panel that swipes in from the right). Worked out from the effect
// itself: lights don't tell which colour they have at a moment. One of:
//   { panels: { svg, at: [[x, y], …] }, films: [[[colour, seconds to get there], …] for every panel] }
//   { run: { list, step, wide, back, still } }   colours along a strip (public/effects.js strand)
//   { one: [[colour, seconds it stays], …] }     one colour all over, then the next
//   { follow: true, c, ms }                      one colour the hub sends moment by moment: the screen is told each of them ('tint')
// since (with any of them): when it began, by the hub's clock.
const E = require('../public/effects.js'), designs = require('./designs'), fx = require('./fx'), official = require('../adapters/tapo-official'), along = require('../adapters/tapo-along'), tempo = require('./tempo');
const { hsvToRgb, hexToRgb } = require('./color');

const rgb = (h) => { const c = hexToRgb(h); return [c.r, c.g, c.b]; }, times = (c, v) => c.map((x) => Math.round(x * v));
const hsv = (c) => { const x = hsvToRgb(((c[0] % 360) + 360) % 360, c[1] / 100, c[2] / 100); return [x.r, x.g, x.b]; };
const MOVE = { flow: 'flow', wheel: 'wheel', explode: 'burst', highlight: 'sparkle', random: 'jump', fade: 'fade' }; // Nanoleaf's own movements, the nearest of ours

// Nanoleaf's "panels; id frames R G B W T …", by panel; T is in tenths of a second.
function anim(data) {
  const n = String(data || '').trim().split(/\s+/).map(Number), out = {};
  for (let i = 1, p = 0; p < n[0] && i + 1 < n.length; p++) { const id = n[i++], many = n[i++], f = []; for (let k = 0; k < many && i + 4 < n.length; k++, i += 5) f.push([[n[i], n[i + 1], n[i + 2]], Math.max(1, n[i + 4]) / 10]); if (f.length) out[id] = f; }
  return out;
}
function ofPanels(dev, value, palette) {
  const p = dev._panels, all = designs.places(p.list, p.turn), d = designs.byId(value), secs = (films) => films.map((f) => f.map((x) => [x[0].map(Math.round), x[1] / 10]));
  let films = d && designs.framesOf(d, all); if (films) films = secs(films); else {
    const own = dev._anim && dev._anim.of === value ? dev._anim : {}, is = own.data ? anim(own.data) : {}, colors = d ? d.colours : palette;
    if (all.some((x) => is[x.id])) films = all.map((x) => is[x.id] || [[[0, 0, 0], 1]]);
    else if (colors && colors.length) films = secs(E.frames({ for: 'panels', move: MOVE[designs.moveKey(own.plugin)] || 'flow', colors, speed: 4 }, all));
  }
  return films && { panels: { svg: designs.canvas(all), at: all.map((x) => [x.x, x.y]) }, films };
}
// TP-Link's own effect, as it runs along.
function ofOfficial(e) {
  // (a strip shows its list light by light; ours has the first one in front, see public/effects.js strand)
  if (e.sequence) return { list: e.direction === 3 ? e.sequence.map(hsv) : e.sequence.map(hsv).reverse(), step: Math.max(150, e.transition || 0, e.duration || 0), wide: Math.max(1, e.spread || 1), back: e.direction === 3 };
  const cs = (e.display_colors || []).map(hsv), dark = (e.backgrounds || []).map(hsv), list = [];
  cs.concat(cs).forEach((c, i) => list.push(c, times(dark.length ? dark[i % dark.length] : c, 0.35), times(c, 0.12))); // here and there, over the colour underneath
  return cs.length ? { list, step: 500, wide: 2, back: false } : null;
}
// The next half minute or so of an effect the hub plays, one colour after the other.
function ofHub(value, tree) {
  if (value === 'fx:tree') return tree && tree.steps ? tree.steps.slice(0, 60).map((s) => [rgb(s.c), s.ms / 1000]) : null;
  const f = fx.find(value); if (!f) return null;
  const play = f.make(0), out = []; let t = 0;
  for (let n = 0; n < 50 && t < 90; n++) { const c = play(t, n), s = (play.every ? play.every() : f.every) / 1000; if (!c) break; out.push([typeof c === 'string' ? rgb(c) : times(rgb(c.color), c.level / 100), s]); t += s; }
  return out.length ? out : null;
}
// As fast as it plays on this light.
function of(dev, state, tree) {
  const f = made(dev, state, tree), k = tempo.of(dev, state && state.effect); if (!f || k === 1) return f;
  const secs = (l) => l.map((x) => [x[0], Math.round(x[1] / k * 1000) / 1000]);
  if (f.films) return Object.assign({}, f, { films: f.films.map(secs) });
  return f.one ? { one: secs(f.one) } : f;
}
function made(dev, state, tree) {
  const value = String((state && state.effect) || '');
  if (!value) return null;
  if (dev.adapter === 'tuya' && (dev.config || {}).fades) { const l = require('../adapters/tuya').fades(value); if (l) return { one: l }; } // it fades through these by itself
  const panels = dev._panels && dev._panels.list.length > 1;
  if (panels && !/^(fx|tapo):/.test(value)) return ofPanels(dev, value, state.palette);
  if (dev.info && dev.info.strip) {
    const k = official.of(value), quick = tempo.of(dev, value), run = k ? along.quicker(ofOfficial(official.OFFICIAL[k]), quick) : along.runs(dev, value) || along.paints(dev, value) ? along.runFor(dev, value, quick) : null;
    if (run) return { run };
    if (value === 'tapo:other') return state.palette ? { run: { list: state.palette.map(rgb), step: 900, wide: 4, back: false } } : null;
  }
  const one = ofHub(value, tree) || (state.palette && state.palette.map((c) => [rgb(c), 3]));
  return one ? { one } : null;
}
// What this light itself plays now, for its tile. An effect the hub drives: from what the hub sends.
function now(dev, state, registry) {
  const fx = registry.fx, cur = fx && fx.current(dev.id), on = cur && fx.shows(dev.id), mirror = require('./mirror');
  if (!cur) return of(dev, state, registry.tree);
  if (mirror.is(cur) && (!on || !on.one) && mirror.rowed(dev)) { // beside a Nanoleaf: each part of it goes along with one panel
    const src = registry.get(cur.slice(5)), a = src && registry.adapters[src.adapter], f = a && a.film && a.film(src); if (!f || !f.film.length) return null;
    const at = mirror.spots(f.film); return { panels: { at: at.map((i, k) => [(k + 0.5) / at.length * 2 - 1, 0]) }, films: at.map((i) => f.film[i].frames.map(([c, t]) => [mirror.tone(c).map(Math.round), t / 10])), since: f.t0 || undefined };
  }
  if (on && on.one) return { follow: true, c: on.one, ms: on.ms };
  if (!on) return null; // (its first colour is on its way: asked again in a moment)
  const f = of(dev, state, registry.tree); return f && f.run && on && on.row ? Object.assign({ since: Math.round(on.row) }, f) : f;
}
module.exports = { of, now, anim, ofOfficial, ofHub };
