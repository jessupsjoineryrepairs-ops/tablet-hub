'use strict';
// What the Effect Lab (public/lights.js) shows for one light: everything it can play, what each is for, and how the screen draws it moving:
//   like   a recipe for public/effects.js: the effect itself or, for one that isn't made with a recipe, the nearest to it in the same colours
//          (what "make your own version" starts with)
//   film   painted panel by panel: the screen asks for its frames when it's about to show them (/api/effects/film)
//   run, one   what a strip plays, as core/film.js says it
const E = require('../public/effects.js'), store = require('./store'), designs = require('./designs'), myfx = require('./myfx'), film = require('./film'), fx = require('./fx');
const tapo = require('../adapters/tapo-effects'), official = require('../adapters/tapo-official'), along = require('../adapters/tapo-along');

const NEAR = { wreaths: 'pass', planets: 'orbit', xplanets: 'orbit', clockwork: 'spin', fireflies: 'glowfly', lava: 'lava', waves: 'sea', campfire: 'flicker', arctic: 'aurora', thunder: 'storm', comet: 'chase', pulse: 'heart',
  wheels: 'spin', garden: 'bloom', neon: 'jump', days: 'rise', bulbs: 'spin', candy: 'slant', snowfall: 'fall', fireworks: 'rocket', radar: 'beam', pingpong: 'scan', dominoes: 'wipe', catmouse: 'snake', glass: 'fill', disco: 'jump' };
const THEIRS = { flow: 'flow', wheel: 'wheel', explode: 'burst', highlight: 'sparkle', random: 'swap', fade: 'fade' }; // Nanoleaf's own movements
const short = require('../adapters/tapo-short'), choices = require('./choices'), tempo = require('./tempo');
const fresh = (day) => (day && Date.now() - Date.parse(day) < 21 * 86400e3 ? day : undefined); // made in the last three weeks
const strong = (list) => { const out = []; for (const c of list) { const m = Math.max(...c); if (m < 40) continue; const h = E.hex(c.map((v) => v * 255 / m)); if (!out.includes(h)) out.push(h); } return out.slice(0, 5); };

// A light's own effects often don't say their colours: then the ones their name brings to mind, for the picture, and to start your own from.
const LOOKS = [[/candy|cane|santa/i, ['#ff0000', '#ffffff']], [/christ|xmas|noel|jingle|festiv/i, ['#ff0000', '#00c81e', '#ffb400']], [/snow|ice|icy|frost|winter|arctic/i, ['#ffffff', '#78b4ff', '#bee1ff']],
  [/fire|flame|lava|ember|volcan|blaze|halloween/i, ['#ff2800', '#ff7800', '#ffb400']], [/candle|cozy|cosy|warm|bed|night light|golden|wake|sunrise/i, ['#ff9632', '#ffb45a', '#ff7d1e']], [/north|aurora|polar/i, ['#00ff96', '#00c8c8', '#8c3cff']],
  [/ocean|sea|water|deep|dive|wave|rain|blue/i, ['#0032c8', '#0096ff', '#00dcd2']], [/forest|jungle|spring|green|garden|mojito|plant/i, ['#009632', '#64d21e', '#00b478']], [/sunset|summer|fall|autumn|beach|savann/i, ['#ff5000', '#ffa01e', '#ff3278']],
  [/roman|love|heart|pink|rose/i, ['#ff1e50', '#ff64a0', '#c81ec8']], [/star|sparkl|glitter|twinkl/i, ['#ffdca0', '#ffffff', '#ffc864']], [/daylight|cool|focus|white|read|relax/i, ['#fff0dc', '#ffe1be']]];
const looks = (name) => (LOOKS.find((x) => x[0].test(name)) || [0, ['#ff0000', '#ffb400', '#00d23c', '#00aaff', '#aa1eff']])[1].slice();

// The things we love: ids of effects, for all lights together.
const loved = () => { const l = store.load().settings.fxLoved; return Array.isArray(l) ? l : []; };
function love(id, on) {
  const l = loved().filter((x) => x !== String(id));
  if (on) l.unshift(String(id).slice(0, 90));
  store.load().settings.fxLoved = l.slice(0, 200); store.save();
  return loved();
}

function panel(e, layout) {
  const d = designs.byId(e.id), can = (m) => (E.movesFor('panels', layout).some((x) => x.id === m) ? m : 'flow'), recipe = (move, colors) => (colors.length ? { for: 'panels', move: can(move), colors: colors.slice(0, E.MAX), speed: 5 } : null);
  if (e.by === 'me' || (e.by === 'pick' && !(myfx.get(e.id) || {}).film)) return { like: myfx.get(e.id) };
  if (!d) return { like: recipe(THEIRS[String(e.move || '').toLowerCase()] || 'flow', (e.colors || []).length ? e.colors : looks(e.name)) };
  if (d.mine) return { mood: designs.moodOf(d), like: d.mine, fresh: fresh(d.since) };
  return { mood: designs.moodOf(d), like: recipe(NEAR[d.key] || 'flow', d.colours), film: true };
}
function strip(e, one, tree, dev) {
  const runOf = (id) => (dev ? along.runFor(dev, id) : along.runOf(id));
  const k = /^tapo:([a-z]+)$/.exec(e.id), t = k && tapo.EFFECTS[k[1]], o = official.of(e.id);
  if (e.by === 'me' || e.by === 'pick') return { like: myfx.get(e.id) };
  if (t && t.mine) return { mood: tapo.moodOf(k[1]), like: t.mine, fresh: fresh(t.since), run: one ? undefined : runOf(e.id) }; // (as fast as a strip can go, no faster)
  const simple = fx.of(e.id); if (simple && simple.mine) return { mood: simple.mood, like: simple.mine, fresh: fresh(simple.since) };
  const run = t ? runOf(e.id) : o ? film.ofOfficial(official.OFFICIAL[o]) : null, out = { mood: t ? tapo.moodOf(k[1]) : (simple || {}).mood };
  if (run) {
    const colors = strong(run.list), at = (speed) => ({ for: 'strip', move: 'run', colors, speed });
    if (colors.length) out.like = at([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].reduce((a, b) => (Math.abs(E.along(at(b)).step - run.step) < Math.abs(E.along(at(a)).step - run.step) ? b : a)));
  } else out.like = { for: 'strip', move: 'fade', colors: ((e.colors || []).length ? e.colors : looks(e.name)).slice(0, E.MAX), speed: 4 };
  if (run && !one) out.run = run; else out.one = film.ofHub(e.id, tree) || undefined;
  return out;
}
// What can be chosen for it after it's tapped (public/lights.js): tint: the recipe its other colours go into, or the colours a painted one has now; own: colours that come with it;
// tempo: how fast it goes on this light, when that isn't as it was made. fold: left out of the short list of a Tapo strip, where another stands for it (adapters/tapo-short.js).
function dressed(dev, e, state) {
  const b = choices.base(e.id), p = myfx.pick(e.id), n = tempo.at(dev, e.id), out = { fold: e.fold, tempo: n === tempo.MID ? undefined : n };
  if (p) { out.pick = p.of; out.chosen = p.chosen; }
  if (b) { if (b.film) out.from = b.from; else if (!b.exact || p) out.tint = b.recipe; else out.tint = true; }
  const twins = dev.adapter === 'tapo' && (dev.info || {}).strip ? short.LIKE[e.id] : null, seen = new Set();
  if (short.SHELF[e.id] && twins) { out.shelf = short.SHELF[e.id]; out.rank = Object.keys(short.SHELF).indexOf(e.id); }
  if (twins && twins.length) out.own = twins.map((id) => (state.effects || []).find((x) => x.id === id)).filter((x) => x && (x.colors || []).length > 1).map((x) => [x.name, x.colors.slice(0, 6)]).filter((x) => !seen.has(String(x[1])) && seen.add(String(x[1])));
  return out;
}
function of(dev, state, tree) {
  const p = dev._panels && dev._panels.list.length > 1 ? dev._panels : null, places = p ? designs.places(p.list, p.turn) : [], layout = p ? designs.layout(p.list, p.turn) : null;
  const one = !(dev.info && dev.info.strip) || state.along === 'none'; // it shows one colour at a time
  const list = (state.effects || []).filter((e) => !(p && /^fx:/.test(e.id))).map((e) => Object.assign({ id: e.id, name: e.name, by: e.by === 'me' || e.by === 'pick' ? e.by : /^fx:/.test(e.id) ? 'simple' : e.by === 'hub' ? 'hub' : 'own', about: e.about || undefined, colors: (e.colors || []).slice(0, E.MAX) }, p ? panel(e, layout) : strip(e, one, tree, dev), dressed(dev, e, state)));
  return { kind: p ? 'panels' : 'strip', layout, svg: designs.canvas(places), places: places.map(designs.placed), one, loved: loved(), list };
}
// How one of the hub's own effects looks, by its id, on a kind of light: rings, row, or a strip (one: a light that shows one colour at a time).
function look(id, kind, one, tree) { const e = { id, by: 'hub', name: '' }, x = kind === 'rings' || kind === 'row' ? panel(e, kind) : strip(e, one, tree); const b = choices.base(id) || {}; return { like: x.like, run: x.run, one: x.one, film: x.film, tint: b.film ? undefined : b.exact ? true : b.recipe, from: b.film ? b.from : undefined }; }
module.exports = { of, love, loved, look };
