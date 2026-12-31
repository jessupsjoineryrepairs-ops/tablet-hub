'use strict';
// "Same for all" on a light schedule (public/plan.js): the effect of one light on the others. "If I pick an effect for the strips, it won't let me use that same effect on the Nanoleaf
// Shapes. Can it just match it to the closest one?" (30 December 2026). A light that has the effect plays it. Any other plays the one of its own that is nearest: first how it moves,
// then the colours, the mood and the speed. When its colours are others, it is given those of the effect that was picked (core/choices.js), and the speed that was chosen goes along.
const E = require('../public/effects.js'), lab = require('./lab'), choices = require('./choices'), myfx = require('./myfx'), tempo = require('./tempo'), themes = require('./themes'), season = require('./season'), fx = require('./fx');

// What each movement is like, the strongest first. Two that share their first word are the nearest.
const LIKE = {
  panels: {
    orbit: 'turn chase', atom: 'chase turn', kaleido: 'drift turn', wash: 'turn drift', spiral: 'turn drift', beam: 'beam turn', roulette: 'chase turn', eq: 'beat hop', halves: 'turn blocks', pass: 'drift turn', bloom: 'breathe open',
    fairy: 'twinkle', clock: 'fill turn', prop: 'turn chase', eyes: 'hop breathe', bounce: 'chase beam', pendulum: 'beam wave', juggle: 'chase drift', slide: 'chase water', twist: 'drift turn', wings: 'breathe open', beat: 'beat', piano: 'hop twinkle',
    zip: 'blocks fill', cross: 'chase burst', meet: 'chase burst', open: 'blocks open', flip: 'hop blocks', rows: 'drift blocks', stack: 'blocks fill', mirror: 'drift', pairs: 'blocks chase', worm: 'chase blocks', glow: 'drift breathe', silk: 'drift aurora',
    flow: 'drift', rise: 'drift', slant: 'drift', burst: 'drift wave', candle: 'candle fire', swap: 'melt drift', breathe: 'breathe', fade: 'melt', aurora: 'aurora wave', sea: 'wave water', lava: 'lava drift', drops: 'twinkle wave', meteor: 'chase twinkle',
    glowfly: 'twinkle', fall: 'twinkle water', flicker: 'fire candle', storm: 'storm', tide: 'wave breathe', shock: 'burst beat', marquee: 'march blocks', spin: 'turn march', wheel: 'turn drift', chase: 'chase', snake: 'snake chase', wipe: 'blocks fill',
    fill: 'fill blocks', scan: 'beam chase', sides: 'siren hop', jump: 'hop', heart: 'beat', glitter: 'glint twinkle', sparkle: 'twinkle', confetti: 'confetti twinkle', rocket: 'burst', paint: 'still', bands: 'still drift', clouds: 'cloud wave', flag: 'march drift',
    spots: 'drift lava', lull: 'wave breathe', ripple: 'wave drift', horizon: 'still drift', cinders: 'fire breathe', night: 'twinkle cloud', moon: 'cloud wave', veil: 'aurora drift', hammock: 'drift wave', zoom: 'drift chase', waterfall: 'water chase',
    bubbles: 'twinkle lava', sun: 'dawn', slosh: 'wave water', mirrorball: 'glint twinkle', traffic: 'chase march', brush: 'snake drift', blinds: 'blocks', tug: 'blocks siren', solar: 'turn chase', siren: 'siren hop', glitch: 'hop storm', stream: 'water chase',
    candles: 'candle fill', countdown: 'burst beat', blocks: 'blocks fill', munch: 'chase turn', dice: 'hop', crackle: 'burst', sling: 'chase turn', frog: 'chase hop', sabre: 'fill beam', rally: 'chase beam',
  },
  strip: {
    paint: 'still', run: 'drift', wave: 'wave', aurora: 'aurora wave', embers: 'fire candle', fairy: 'twinkle', blocks: 'march blocks', stripes: 'march glint', train: 'march blocks', comet: 'chase', trail: 'chase snake', meteors: 'chase twinkle', laser: 'chase storm',
    pulse: 'beat chase', beads: 'march twinkle', marquee: 'march', glints: 'glint twinkle', morse: 'march hop', bands: 'still drift', fade: 'melt drift', breathe: 'breathe', candle: 'candle fire', tide: 'wave breathe', dawn: 'dawn', dusk: 'dusk breathe',
    jump: 'hop', flash: 'burst hop', heart: 'beat', sparkle: 'twinkle', flicker: 'fire candle', storm: 'storm', siren: 'siren hop', mix: 'hop confetti', slopes: 'wave drift', shimmer: 'drift aurora', lanterns: 'twinkle candle', halves: 'turn blocks',
    snake: 'snake chase', rope: 'march turn', cracker: 'burst twinkle', rapids: 'water chase', tinsel: 'glint march', tele: 'tele storm', cloudy: 'cloud breathe', waltz: 'beat hop', stairs: 'fill hop', beacon: 'beam breathe',
  },
};
// Words that are close to each other, for when nothing has the same one.
const NEXT = {}; for (const l of ['drift melt aurora wave turn', 'wave breathe water aurora cloud', 'melt breathe hop', 'twinkle glint confetti', 'fire candle lava', 'chase snake beam water', 'march blocks snake', 'blocks fill hop open', 'hop siren confetti', 'burst storm confetti', 'beat burst breathe hop', 'dawn dusk', 'dusk breathe melt candle', 'dawn melt fire', 'lava drift wave', 'still drift melt', 'turn march chase', 'cloud breathe melt', 'beam wave', 'siren blocks beat', 'storm hop', 'fill march']) {
  const [a, ...rest] = l.split(' '); rest.forEach((b) => { (NEXT[a] = NEXT[a] || new Set()).add(b); (NEXT[b] = NEXT[b] || new Set()).add(a); });
}
const wordsOf = (r) => ((r && (LIKE[r.for === 'panels' ? 'panels' : 'strip'][r.move])) || '').split(' ').filter(Boolean);
// How much two movements are alike, 0-1.
function alike(a, b) {
  const x = wordsOf(a), y = wordsOf(b); if (!x.length || !y.length) return 0;
  if (x[0] === y[0]) return x[1] === y[1] ? 1 : 0.92; if (x[1] && x[1] === y[0] || y[1] && y[1] === x[0]) return 0.68; if (NEXT[x[0]] && NEXT[x[0]].has(y[0])) return 0.5; return x[1] && x[1] === y[1] ? 0.4 : 0;
}
// Colours: how far apart two sets are, 0-1. What is nearly dark doesn't count.
const lit = (list) => (list || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).map(E.rgb).filter((c) => Math.max(...c) >= 45);
function apart(a, b) {
  const x = lit(a), y = lit(b); if (!x.length || !y.length) return 0.5;
  const one = (from, to) => from.reduce((n, c) => n + Math.min(...to.map((d) => Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]))), 0) / from.length / 441;
  return (one(x, y) + one(y, x)) / 2;
}
const plain = (n) => String(n || '').toLowerCase().replace(/^hub /, '').replace(/[^a-z0-9]+/g, ' ').trim(), bare = (id) => { const p = myfx.pick(id); return p ? p.of : id; };
const GLOW = /christmas ?glow/i; // it was asked to go for good, so nothing here brings it back
const view = (registry, dev) => { const s = registry.publicView(dev).state || {}; return { all: s.effects || [], lab: lab.of(dev, s, registry.tree) }; };
// How it moves: what it is made with, else what is known to come near it.
const recipe = (x) => { const b = choices.base(x.id); return b && !b.film ? b.recipe : x.like || {}; };
const colours = (x) => { const p = myfx.pick(x.id); return (p && p.chosen) || ((x.colors || []).length ? x.colors : x.by === 'own' ? [] : recipe(x).colors) || []; };
const pace = (x) => E.speedOf(recipe(x).speed) + ((x.tempo || tempo.MID) - tempo.MID) / 12;

// The list of a light, the nearest first: [{ x, score, kin }]. kin: made to go with it (the same name, or the same theme for the whole house)
function rank(src, list, xmas, one) { // one: that light shows one colour at a time
  const base = bare(src.id), name = plain((choices.base(src.id) || src).name), mine = colours(src), how = recipe(src), becomes = { for: 'strip', move: E.near(how) }, sets = themes.LIST.filter((t) => Object.values(t.plays).includes(base));
  return list.filter((x) => !x.pick && x.id !== 'fx:tree' && x.id !== myfx.TRY && !GLOW.test(x.id + ' ' + x.name) && !(season.isXmas(x.id, x) && (season.off() || !xmas))).map((x) => {
    const same = plain(x.name) === name, set = !same && sets.some((t) => Object.values(t.plays).includes(x.id)), can = x.tint || x.from, own = x.by === 'own', is = recipe(x), move = Math.max(alike(how, is), one ? (is.move === becomes.move ? 1 : 0.9 * alike(becomes, is)) : 0), fits = same || (set && move >= 0.5);
    let score = move + (is.move === how.move ? 0.06 : 0) - apart(mine, colours(x)) * (can ? 0.35 : 1.2) - Math.min(8, Math.abs(pace(src) - E.speedOf(is.speed))) * 0.02;
    if (src.mood && src.mood === x.mood) score += 0.1;
    if (same) score += own && src.chosen ? 0.3 : 1; else if (set) score += sets.length > 1 ? 0.12 : 0.3; else if (own) score -= 0.5; // (what a light's own effect is like is only a guess)
    if (/Christ|New Y/.test(x.mood || '') && x.mood !== src.mood && !fits) score -= 0.15; // (for its own time of the year)
    if (x.fold && !fits) score -= 0.08; if (x.film && !fits) score -= 0.08; // (painted for one picture: it takes other colours less well)
    if (x.by === 'me' && !same) score -= 0.1;
    return { x, score, kin: fits };
  }).sort((a, b) => b.score - a.score);
}

// What `to` plays for the effect `id` of the light `from`. -> { id, name, colors, same } or null, when nobody knows that effect any more
// exact: in the very colours of that effect, also where its own namesake has others (a playlist: they are seen side by side)
function closest(registry, from, id, to, seen, exact) {
  const get = (d) => { const k = d.id; return seen[k] || (seen[k] = view(registry, d)); }; seen = seen || {};
  const src = get(from).lab.list.find((x) => x.id === id) || get(to).lab.list.find((x) => x.id === id) || (fx.of(id) && fx.LIST.find((x) => x.id === id && x.id !== 'fx:tree')), speed = tempo.at(from, id), pick = myfx.pick(id), there = get(to), has = (k) => there.all.some((x) => x.id === k);
  const say = (v, same) => { const e = myfx.get(v) || there.all.find((x) => x.id === v) || {}; return { id: v, name: e.name || String(v), colors: e.chosen || e.colors || [], same }; };
  // Its speed on that light, without touching what that light plays right now: one that only the light itself knows keeps its own.
  const give = (k, o) => (choices.base(k) ? choices.value(to, k, Object.assign({ speed }, o)) : k);
  if (has(id) && !(to.adapter === 'nanoleaf' && GLOW.test(id + ' ' + say(id).name)) && !(pick && pick.film && !has(pick.of))) return say(give(id, pick && pick.chosen ? { colors: pick.chosen, scheme: schemeOf(pick) } : {}), true);
  if (!src) return null;
  const best = rank(src, there.lab.list, season.isXmas(id, src), there.lab.kind !== 'panels' && there.lab.one)[0]; if (!best) return null;
  let mine = colours(src); if (exact && !src.chosen) { const deep = mine.filter((h) => { const c = E.rgb(h); return Math.min(...c) < 0.6 * Math.max(...c); }); if (lit(deep).length > 1) mine = deep; } // (a pale one looks creamy on a strip)
  const other = (best.x.tint || best.x.from) && mine.length && (src.chosen || (exact ? apart(mine, colours(best.x)) > 0.03 : !best.kin && apart(mine, colours(best.x)) > 0.1));
  return say(give(best.x.id, other ? { colors: src.chosen ? mine : bright(mine), scheme: src.chosen ? schemeOf(pick) : 'same colours' } : {}), false);
}
const schemeOf = (p) => String((p || {}).name || '').split(' · ')[1] || 'my colours';
// Its real colours: not the darker shades of one that is there already (a comet's tail), which would make the other light dull.
const bright = (list) => {
  const top = (c) => Math.max(...c), l = list.filter((c) => lit([c]).length).map((h) => ({ h, c: E.rgb(h) })), full = (c) => c.map((v) => v * 255 / top(c)), near = (a, b) => Math.hypot(...full(a).map((v, i) => v - full(b)[i])) < 100;
  const out = l.filter((a) => !l.some((b) => top(b.c) > top(a.c) * 1.25 && near(a.c, b.c))).map((x) => x.h); return out.length ? out : list;
};

// { from: the light, effect, to: [ids] } -> { lights: { id: what it plays, or null } }
function same(registry, b) {
  const from = registry.get(String(b.from || '')), id = String(b.effect || ''), seen = {}, lights = {};
  if (!from || from.kind !== 'light' || !id) throw new Error('Pick an effect first');
  for (const k of (Array.isArray(b.to) ? b.to : []).slice(0, 60).map(String)) {
    const d = registry.get(k); if (!d || d === from || d.kind !== 'light' || !(d.caps || []).includes('color')) continue;
    lights[k] = closest(registry, from, id, d, seen);
    if (lights[k] && myfx.pick(lights[k].id)) registry.emit('change', d); // its list has a new one
  }
  return { lights };
}
module.exports = { same, closest, rank, alike, LIKE };
