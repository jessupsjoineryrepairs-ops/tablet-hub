'use strict';
// A strip that goes along with a Nanoleaf: "the Shapes are playing one half red and then flicking to the next half blue, and the Tapo strips are doing something completely different.
// Can you make sure that the strips are really matching the Shapes?" (31 December 2026). An effect of its own, however much alike, has its own time and its own order. The hub knows
// what every panel of a Nanoleaf shows at any moment (core/designs.js, adapters/nanoleaf.js: film), so it paints that on the strip: what is on the left of the wall on the left of the
// strip, at the same moment. A strip that shows one colour at a time gets the strongest one of the moment. What it plays is called 'with:<the Nanoleaf>', and follows that one from effect to effect.
// "When the Nanoleafs are flashing different colours, the strips are still fading to the same colour. They need to be flickering at the same time, so it's all in sync" (31 December 2026):
// whatever flashes or hops is painted along, however it moves (before, only some kinds of it were), and as often as that strip answers. What only drifts looks better the way the strip does it
// by itself (core/match.js).
const { rgbToHex } = require('./color');
const PARTS = 16, BLINK = 60, SOON = 170, SOFT = 600, JUMP = 70, SNAP = 50, FLASHES = 0.4; // ms: a blink of a tenth of a second is made this much longer at both ends, or it would be missed; not sooner after each other than this; one that melts. How far apart is a jump; ms: how long a jump takes; so many a second is flashing
const is = (v) => /^with:./.test(String(v)), from = (v) => String(v).slice(5), idOf = (d) => 'with:' + d.id;
const top = (c) => Math.max(c[0], c[1], c[2]);

// What such a movement is like (core/match.js LIKE, its first word), for a strip that takes different colours along it, and for one that doesn't.
const ONE = /^(siren|hop|beat|burst|storm|melt|breathe|open|fill)$/, ALONG = /^(siren|hop|beat|burst|storm|melt|breathe|open|fill|blocks|turn)$/;
function fits(registry, src, effect, dev) {
  const a = registry.adapters[src.adapter] || {}, b = registry.adapters[dev.adapter] || {}; if (!a.film || !b.paints || b.fxEvery || !a.film(src, effect)) return false;
  const way = dev.info && dev.info.strip && (dev.config || {}).along; if (way === 'c') return true; // (painted by the hub anyway)
  const r = (require('./choices').base(effect) || {}).recipe, word = ((r && require('./match').LIKE.panels[r.move]) || '').split(' ')[0]; return (way === 'b' ? ALONG : ONE).test(word) || lively(a.film(src, effect), way === 'b');
}

const alike = (c, d) => { const u = top(c) || 1, v = top(d) || 1; return Math.hypot(...c.map((x, k) => x * 255 / u - d[k] * 255 / v)) < 120; };
// The wall at one moment, from left to right: for every part the strongest panel near it, so that two colours never mix into a pale one.
function wall(f, t, parts) {
  const { colourAt } = require('./designs'), now = f.film.map((p) => { const round = p.frames.reduce((n, x) => n + x[1], 0) || 1, c = colourAt(p.frames, ((t / 100) % round + round) % round); return { x: p.x, c, v: top(c) / 255 }; }), wide = 2.4 / Math.sqrt(now.length), out = [];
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
// How many times a second it flashes, on a strip that takes colours along it (row) or on one of a single colour.
const known = new WeakMap(); // film -> { row, one }
function flashes(f, row) {
  const k = row ? 'row' : 'one', had = known.get(f.film) || {}; if (had[k] !== undefined) return had[k];
  const go = row ? null : flashed(f, 0); let was = null, n = 0; if (go) go.next();
  for (let t = 0; t < 12000; t += 100) { const l = row ? wall(f, t, PARTS) : [go.next(t).value]; if (was && l.filter((c, i) => Math.max(...c.map((v, j) => Math.abs(v - was[i][j]))) > JUMP).length >= (row ? 4 : 1)) n++; was = l; }
  had[k] = n / 12; known.set(f.film, had); return had[k];
}
const lively = (f, row) => flashes(f, true) >= FLASHES && (row || flashes(f, false) >= FLASHES); // (one colour can hop where the wall itself only drifts: that is no flashing)
const apart = (a, b) => (!a || !b || a.length !== b.length ? 999 : Math.max(...a.map((c, i) => Math.max(...c.map((v, k) => Math.abs(v - b[i][k]))))));

// -> look(now): what to paint now ({ along, of, fade } or { color, level }), or null when there is nothing new. look.lost(): it didn't arrive.
function follow(registry, id, value) {
  let shown = null, at = 0, last = null, took = 130, slow = 1, go = null, of = null, from0 = 0, seen = 0;
  const look = (now) => {
    const gap = Math.min(600, Math.max(SOON, took * 1.2) * slow); if (now - at < gap) return null;
    const dev = registry.get(id), src = registry.get(from(value)), a = src && registry.adapters[src.adapter], f = a && a.film && a.film(src); if (!dev || !f || !f.film.length) return null;
    const row = dev.info && dev.info.strip && /^[bc]$/.test((dev.config || {}).along || ''), lead = Math.min(300, 30 + took * 0.7); // (sent this much earlier, so it is there at the very moment)
    const see = (t) => {
      const l = [0, -BLINK, BLINK].map((d) => wall(f, t + d - f.t0, PARTS)), p = l[0].map((c, i) => l.reduce((m, x) => (top(x[i]) > top(m) * 1.15 ? x[i] : m), c)); return row ? p : [strongest(p)];
    };
    let is, p = null, fade = SNAP; const soon = now + lead;
    if (!row && lively(f, false)) {
      if (of !== f.film || from0 !== f.t0 || now - seen > 9000) { of = f.film; from0 = f.t0; go = flashed(f, Math.floor((soon - f.t0) / 5000) * 5000 - 5000); go.next(); } seen = now; // (all strips from the same moment, so they show the same)
      is = [go.next(soon - f.t0).value]; if (apart(is, shown) > 25) p = is;
    } else {
      is = see(soon); const far = apart(is, shown), later = far > JUMP ? null : see(now + SOFT);
      if (!later) p = is; else if (now - at >= SOFT) { if (apart(later, is) > JUMP) p = far > 6 ? is : null; else if (apart(later, shown) > 6) { p = later; fade = SOFT; } } // (a jump that is still to come waits for its moment)
    }
    if (!p) return null; last = shown; shown = p; at = now;
    if (row) return { along: p, of: value, fade };
    const c = p[0], v = top(c); return v < 3 ? { color: (last && last[0] && top(last[0]) > 3 && rgbToHex(...last[0].map((x) => x * 255 / top(last[0])))) || '#ffffff', level: 1 } : { color: rgbToHex(...c.map((x) => x * 255 / v)), level: Math.max(1, Math.round(v / 2.55)) };
  };
  look.took = (ms) => { took += (Math.min(600, ms) - took) * 0.2; slow = Math.max(1, slow * 0.98); }; // how long this strip takes to answer: no more pictures than it can keep up with
  look.lost = () => { shown = null; slow = Math.min(3, slow * 1.5); }; return look;
}
const nameOf = (registry, v) => { const d = registry.get(from(v)); return 'Same as ' + ((d && d.name) || 'the Nanoleaf'); };
const palette = (registry, v) => { const d = registry.get(from(v)); const s = (d && d.state) || {}; return d ? require('./palette').of(d, s) || ((s.effects || []).find((x) => x.id === s.effect) || {}).colors || null : null; }; // (for its tile)
module.exports = { palette, is, idOf, fits, wall, flashes, lively, follow, nameOf, PARTS };
