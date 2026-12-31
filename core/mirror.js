'use strict';
// A strip that goes along with a Nanoleaf: "the Shapes are playing one half red and then flicking to the next half blue, and the Tapo strips are doing something completely different.
// Can you make sure that the strips are really matching the Shapes?" (31 December 2026). An effect of its own, however much alike, has its own time and its own order. The hub knows
// what every panel of a Nanoleaf shows at any moment (core/designs.js, adapters/nanoleaf.js: film), so it paints that on the strip: what is on the left of the wall on the left of the
// strip, at the same moment. A strip that shows one colour at a time gets the strongest one of the moment. What it plays is called 'with:<the Nanoleaf>', and follows that one from effect to effect.
// Only for what a strip can't do by itself in step: it takes a new picture two or three times a second, so what drifts or runs along looks better the way the strip does it (core/match.js).
const { rgbToHex } = require('./color');
const PARTS = 16, LEAD = 120, HOLD = 320, SOON = 350, SOFT = 600, JUMP = 70; // ms: until a picture is on the strip; a blink shorter than this doesn't count; not sooner after each other than this; one that melts; how far apart is a jump
const is = (v) => /^with:./.test(String(v)), from = (v) => String(v).slice(5), idOf = (d) => 'with:' + d.id;
const top = (c) => Math.max(c[0], c[1], c[2]);

// What such a movement is like (core/match.js LIKE, its first word), for a strip that takes different colours along it, and for one that doesn't.
const ONE = /^(siren|hop|beat|burst|storm|melt|breathe|open|fill)$/, ALONG = /^(siren|hop|beat|burst|storm|melt|breathe|open|fill|blocks|turn)$/;
function fits(registry, src, effect, dev) {
  const a = registry.adapters[src.adapter] || {}, b = registry.adapters[dev.adapter] || {}; if (!a.film || !b.paints || b.fxEvery || !a.film(src, effect)) return false;
  const way = dev.info && dev.info.strip && (dev.config || {}).along; if (way === 'c') return true; // (painted by the hub anyway)
  const r = (require('./choices').base(effect) || {}).recipe, word = ((r && require('./match').LIKE.panels[r.move]) || '').split(' ')[0]; return (way === 'b' ? ALONG : ONE).test(word);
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
const apart = (a, b) => (!a || !b || a.length !== b.length ? 999 : Math.max(...a.map((c, i) => Math.max(...c.map((v, k) => Math.abs(v - b[i][k]))))));

// -> look(now): what to paint now ({ along, of, fade } or { color, level }), or null when there is nothing new. look.lost(): it didn't arrive.
function follow(registry, id, value) {
  let shown = null, at = 0, last = null;
  const look = (now) => {
    const dev = registry.get(id), src = registry.get(from(value)), a = src && registry.adapters[src.adapter], f = a && a.film && a.film(src); if (!dev || !f || !f.film.length) return null;
    const row = dev.info && dev.info.strip && /^[bc]$/.test((dev.config || {}).along || '');
    const see = (t) => { // with what blinks for less than a third of a second left on
      const l = [0, -HOLD / 2, HOLD / 2].map((d) => wall(f, t + d - f.t0, PARTS)), p = l[0].map((c, i) => l.reduce((m, x) => (top(x[i]) > top(m) * 1.15 ? x[i] : m), c)); return row ? p : [strongest(p)];
    };
    const is = see(now + LEAD), far = apart(is, shown), later = far > JUMP && now - at >= SOON ? null : see(now + SOFT); let p = null, fade = 100;
    if (!later) p = is; else if (now - at >= SOFT) { if (apart(later, is) > JUMP) p = far > 6 ? is : null; else if (apart(later, shown) > 6) { p = later; fade = SOFT; } } // (a jump that is still to come waits for its moment)
    if (!p) return null; last = shown; shown = p; at = now;
    if (row) return { along: p, of: value, fade };
    const c = p[0], v = top(c); return v < 3 ? { color: (last && last[0] && top(last[0]) > 3 && rgbToHex(...last[0].map((x) => x * 255 / top(last[0])))) || '#ffffff', level: 1 } : { color: rgbToHex(...c.map((x) => x * 255 / v)), level: Math.max(1, Math.round(v / 2.55)) };
  };
  look.lost = () => { shown = null; }; return look;
}
const nameOf = (registry, v) => { const d = registry.get(from(v)); return 'Same as ' + ((d && d.name) || 'the Nanoleaf'); };
const palette = (registry, v) => { const d = registry.get(from(v)); const s = (d && d.state) || {}; return d ? require('./palette').of(d, s) || ((s.effects || []).find((x) => x.id === s.effect) || {}).colors || null : null; }; // (for its tile)
module.exports = { palette, is, idOf, fits, wall, follow, nameOf, PARTS };
