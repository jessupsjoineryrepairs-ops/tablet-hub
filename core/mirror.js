'use strict';
// A strip that goes along with a Nanoleaf: "the Shapes are playing one half red and then flicking to the next half blue, and the Tapo strips are doing something completely different.
// Can you make sure that the strips are really matching the Shapes?" (31 December 2026). An effect of its own, however much alike, has its own time and its own order. The hub knows
// what every panel of a Nanoleaf shows at any moment (core/designs.js, adapters/nanoleaf.js: film), so it paints that on the strip: what is on the left of the wall on the left of the
// strip, at the same moment. A strip that shows one colour at a time gets the strongest one of the moment. What it plays is called 'with:<the Nanoleaf>', and follows that one from effect to effect.
// "When the Nanoleafs are flashing different colours, the strips are still fading to the same colour. They need to be flickering at the same time, so it's all in sync" (31 December 2026):
// whatever flashes or hops is painted along, however it moves, and as often as that strip answers.
// "The Shapes were orange, blue and something else, and the strips were just a plain blue. Recalibrate all the strips to be the same colour and moving at the same time." "The strips need to
// fade between effects in the playlist." "It's got to be really immersive, exactly the same as the Shapes: the colours, what it's doing, the movement, the speed, everything" (31 December 2026): so
// all of it is painted along now, what drifts too (that had an effect of the strip's own, nearly alike). While strips go along the hub paints the Nanoleaf as well (adapters/nanoleaf.js: _led), so there
// is one clock for all of them, and from one effect into the next they fade together (core/nanostream.js: colour).
const { rgbToHex } = require('./color'), { colour, eased } = require('./nanostream');
const PARTS = 16, BLINK = 40, SOON = 150, GLIDE = 300, FADE = 1500, JUMP = 70, SNAP = 50, FLASHES = 0.4; // ms: a blink of a tenth of a second is made this much longer at both ends, or it would be missed; not sooner after each other than this; while it glides, a new picture this often, each melting into the next; from one effect into the next. How far apart is a jump; ms: how long a jump takes; so many a second is flashing
const is = (v) => /^with:./.test(String(v)), from = (v) => String(v).slice(5), idOf = (d) => 'with:' + d.id;
const top = (c) => Math.max(c[0], c[1], c[2]);

// Does this strip take different colours along it? Somebody looked at it and said so (adapters/tapo-along.js); not asked yet: these models do.
const rowed = (dev) => { const w = (dev.config || {}).along; return !!(dev.info && dev.info.strip) && (w ? /^[abc]$/.test(w) : /^L9[23]/i.test(String(dev.info.model || ''))); };
// Can it be painted along with this effect? With every one of which the hub knows what the panels show.
function fits(registry, src, effect, dev) {
  const a = registry.adapters[src.adapter] || {}, b = registry.adapters[dev.adapter] || {}; return !!(a.film && b.paints && !b.fxEvery && a.film(src, effect));
}

const alike = (c, d) => { const u = top(c) || 1, v = top(d) || 1; return Math.hypot(...c.map((x, k) => x * 255 / u - d[k] * 255 / v)) < 120; };
// The wall at one moment, from left to right: for every part the strongest panel near it, so that two colours never mix into a pale one.
function wall(f, t, parts) {
  const now = f.film.map((p, i) => { const c = colour(f, i, t + (f.t0 || 0)); return { x: p.x, c, v: top(c) / 255 }; }), wide = 2.4 / Math.sqrt(now.length), out = [];
  for (let i = 0; i < parts; i++) {
    const at = (i + 0.5) / parts * 2 - 1, l = now.map((p) => ({ c: p.c, w: Math.pow(Math.exp(-Math.pow((p.x - at) / wide, 2) * 2) * (0.04 + p.v), 3) })), first = l.reduce((a, b) => (b.w > a.w ? b : a)), o = [0, 0, 0]; let sum = 0;
    for (const p of l) if (p === first || alike(p.c, first.c)) { sum += p.w; for (let k = 0; k < 3; k++) o[k] += p.c[k] * p.w; } // (only with others of about the same colour)
    out.push(sum ? o.map((v) => Math.round(v / sum)) : first.c);
  }
  return out;
}
// The one colour that is seen most of it
function strongest(list) {
  let best = null; for (const c of list) { const s = list.reduce((n, d) => n + (alike(c, d) ? Math.pow(top(d) / 255, 2) : 0), 0) + top(c) / 2550; if (!best || s > best[0]) best = [s, c]; }
  return best[1];
}
// For a strip of one colour, while the wall flashes in many: the colour that flashed up last, and that until the next flash. (The one most seen could be the same all the time.)
function* flashed(f, t) { // t: where it begins; then, with .next(until), the colour at that moment
  let was = null, cur = null, until = t;
  for (;;) {
    for (; t <= until; t += 100) {
      const l = wall(f, t, PARTS); let best = null;
      if (was) l.forEach((c, i) => { if (top(c) < 60 || Math.max(...c.map((v, k) => Math.abs(v - was[i][k]))) <= JUMP) return; const w = l.reduce((n, d, j) => n + (alike(c, d) ? top(d) / 255 * (Math.max(...d.map((v, k) => Math.abs(v - was[j][k]))) > JUMP ? 4 : 1) : 0), 0) * (cur && alike(c, cur) ? 0.6 : 1); if (!best || w > best[0]) best = [w, c]; });
      const all = strongest(l); if (!cur || best) cur = best ? best[1] : all; else if (top(all) < 40 || !l.some((c) => alike(c, cur) && top(c) > 40)) cur = all; else cur = l.filter((c) => alike(c, cur)).reduce((a, c) => (top(c) > top(a) ? c : a), [0, 0, 0]); // (dark, or that colour is gone; or it dims)
      was = l;
    }
    until = yield cur;
  }
}
// For a strip of one colour, while the wall drifts: it goes along with one panel, the one that comes through the most colours. (The colour most seen could be the same all the time: "just a plain blue".)
const guides = new WeakMap();
function guide(f) {
  if (guides.has(f.film)) return guides.get(f.film); const all = { film: f.film, t0: 0 }; let best = [0, -1];
  f.film.forEach((p, i) => { let way = 0, lit = 0, was = null; for (let t = 0; t < 60000; t += 500) { const c = colour(all, i, t); lit += top(c) / 255; if (was) way += Math.hypot(...c.map((v, k) => v - was[k])) / 255; was = c; } const s = way * (0.2 + lit / 120); if (way > 0.5 && s > best[0] * 1.02) best = [s, i]; });
  guides.set(f.film, best[1]); return best[1]; // (-1: nothing moves)
}
// How many times a second it flashes, on a strip that takes colours along it (row) or on one of a single colour.
const known = new WeakMap(); // film -> { row, one }
function flashes(f, row) {
  const k = row ? 'row' : 'one', had = known.get(f.film) || {}; if (had[k] !== undefined) return had[k]; f = { film: f.film, t0: 0 };
  const go = row ? null : flashed(f, 0); let was = null, n = 0; if (go) go.next();
  for (let t = 0; t < 12000; t += 100) { const l = row ? wall(f, t, PARTS) : [go.next(t).value]; if (was && l.filter((c, i) => Math.max(...c.map((v, j) => Math.abs(v - was[i][j]))) > JUMP).length >= (row ? 4 : 1)) n++; was = l; }
  had[k] = n / 12; known.set(f.film, had); return had[k];
}
const lively = (f, row) => flashes(f, true) >= FLASHES && (row || flashes(f, false) >= FLASHES); // (one colour can hop where the wall itself only drifts: that is no flashing)
const apart = (a, b) => (!a || !b || a.length !== b.length ? 999 : Math.max(...a.map((c, i) => Math.max(...c.map((v, k) => Math.abs(v - b[i][k]))))));

const blend = (a, b, k) => a.map((c, i) => c.map((v, j) => Math.round(v + (b[i][j] - v) * k)));
// -> look(now): what to paint now ({ along, of, fade } or { color, level }), or null when there is nothing new. look.lost(error): it didn't arrive.
function follow(registry, id, value) {
  let shown = null, at = 0, last = null, took = 130, slow = 1, go = null, of = null, from0 = 0, seen = 0, plain = false, was = null, own = null, base = null;
  const look = (now) => {
    const soonest = Math.min(600, Math.max(SOON, took * 1.15) * slow); if (now - at < soonest) return null;
    const dev = registry.get(id), src = registry.get(from(value)), a = src && registry.adapters[src.adapter]; let f = a && a.film && a.film(src); if (!dev || !f || !f.film.length) return null;
    const row = !plain && rowed(dev), lead = Math.min(300, 30 + took * 0.7), soon = now + lead, glide = Math.min(700, Math.max(GLIDE, took * 1.6) * slow); // lead: sent this much earlier, so it is there at the very moment
    // Another effect: out of the one before into this one. The Nanoleaf says how it does that itself (fade), when the hub paints it.
    if (was && was.film !== f.film) { own = f.fade ? null : { film: was.film, t0: was.t0, at: now, ms: FADE }; base = shown; } was = { film: f.film, t0: f.t0 };
    if (own && now > own.at + own.ms) own = null; const fade = f.fade || own; if (!fade) base = null; f = { film: f.film, t0: f.t0, fade }; const calm = { film: f.film, t0: f.t0 };
    const see = (t) => {
      if (row) { const l = [0, -BLINK, BLINK].map((d) => wall(f, t + d - f.t0, PARTS)); return l[0].map((c, i) => l.reduce((m, x) => (top(x[i]) > top(m) * 1.15 ? x[i] : m), c)); }
      const g = guide(calm), p = [g < 0 ? strongest(wall(calm, t - f.t0, PARTS)) : colour(calm, g, t)]; return base && base.length === 1 ? blend(base, p, eased(fade, t)) : p;
    };
    let is, p = null, melt = SNAP;
    if (!row && lively(calm, false)) {
      if (of !== f.film || from0 !== f.t0 || now - seen > 9000) { of = f.film; from0 = f.t0; go = flashed(calm, Math.floor((soon - f.t0) / 5000) * 5000 - 5000); go.next(); } seen = now; // (all strips from the same moment, so they show the same)
      is = [go.next(soon - f.t0).value]; if (base && base.length === 1) is = blend(base, is, eased(fade, soon)); if (apart(is, shown) > (base ? 6 : 25)) p = is;
    } else {
      // (what is right for longest until the next picture can be there, not what is right at its very first moment)
      is = see(soon + 0.45 * soonest); const far = apart(is, shown), later = far > JUMP ? null : see(soon + glide);
      if (!later) { p = is; if (!shown || fade) melt = glide; } else if (now - at >= glide) { if (apart(later, is) > JUMP && !fade) p = far > 6 ? is : null; else if (apart(later, shown) > 4) { p = later; melt = Math.round(glide * 1.15); } } // (a jump that is still to come waits for its moment. A little longer than until the next one, so it never stands still in between)
    }
    if (!p) return null; last = shown; shown = p; at = now;
    if (row) return { along: p, of: value, fade: melt };
    const c = p[0], v = top(c); return v < 3 ? { color: (last && last[0] && top(last[0]) > 3 && rgbToHex(...last[0].map((x) => x * 255 / top(last[0])))) || '#ffffff', level: 1 } : { color: rgbToHex(...c.map((x) => x * 255 / v)), level: Math.max(1, Math.round(v / 2.55)) };
  };
  look.took = (ms) => { took += (Math.min(600, ms) - took) * 0.2; slow = Math.max(1, slow * 0.98); }; // how long this strip takes to answer: no more pictures than it can keep up with
  look.lost = (e) => { if (e && e.refused && !plain) { const d = registry.get(id); plain = true; console.warn('[mirror] ' + ((d || {}).name || id) + ' won\'t take different colours along it: one at a time, then'); } shown = null; slow = Math.min(3, slow * 1.5); }; return look; // (it says no to a picture)
}
const nameOf = (registry, v) => { const d = registry.get(from(v)); return 'Same as ' + ((d && d.name) || 'the Nanoleaf'); };
const palette = (registry, v) => { const d = registry.get(from(v)); const s = (d && d.state) || {}; return d ? require('./palette').of(d, s) || ((s.effects || []).find((x) => x.id === s.effect) || {}).colors || null : null; }; // (for its tile)
module.exports = { GLIDE, FADE, rowed, guide, palette, is, idOf, fits, wall, flashes, lively, follow, nameOf, PARTS };
