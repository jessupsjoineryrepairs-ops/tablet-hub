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
// "They're still not playing in sync", and a little later: "No, the strips are way too flashy for what the Shapes are doing" (31 December 2026). Every part of a strip took the strongest
// panel near it, moment by moment, and that is another one all the time: what drifted on the wall hopped on the strip, up to six times as restless, five times a second. Now every part goes
// along with one panel and stays with it. The strip is told where that will be a little later and glides there, on a beat that all the strips share. A colour is always one that the panel
// really has, never a mix of two. Only when a good part of the wall changes at one blow do the strips change at one blow too. So a strip is never more restless than the wall
// (test/mirror.test.js measures that for every effect).
const { rgbToHex, rgbToHsv, hsvToRgb } = require('./color'), { colour, eased } = require('./nanostream');
const PARTS = 16, FADE = 1500, JUMP = 70, BLOW = 0.35, GAP = 420, SNAP = 150, CALM = 1000, BRISK = 500, ONE = 1500; // ms: from one effect into the next. How far apart is a jump; how much of the wall must jump for it to be a blow; ms: no two pictures sooner after each other; how long a blow takes; the beat of a calm effect, and of a restless one; and the slowest for a strip of one colour
const is = (v) => /^with:./.test(String(v)), from = (v) => String(v).slice(5), idOf = (d) => 'with:' + d.id;
const top = (c) => Math.max(c[0], c[1], c[2]), far = (a, b) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));

// Does this strip take different colours along it? Somebody looked at it and said so (adapters/tapo-along.js); not asked yet: these models do.
const rowed = (dev) => { const w = (dev.config || {}).along; return !!(dev.info && dev.info.strip) && (w ? /^[abc]$/.test(w) : /^L9[23]/i.test(String(dev.info.model || ''))); };
// Can it be painted along with this effect? With every one of which the hub knows what the panels show.
function fits(registry, src, effect, dev) {
  const a = registry.adapters[src.adapter] || {}, b = registry.adapters[dev.adapter] || {}; return !!(a.film && b.paints && !b.fxEvery && a.film(src, effect));
}

const alike = (c, d) => { const u = top(c) || 1, v = top(d) || 1; return Math.hypot(...c.map((x, k) => x * 255 / u - d[k] * 255 / v)) < 120; };
const kept = new WeakMap(), keep = (film, what, make) => { let k = kept.get(film); if (!k) kept.set(film, k = {}); return k[what] === undefined ? (k[what] = make()) : k[what]; }; // worked out once for a film

// Which panel each part of the strip goes along with: along a line across the wall, from the bottom left to the top right. So neighbours on the strip are neighbours on the wall, and what
// goes across the wall and what goes up it both go along the strip.
const spots = (film, parts) => keep(film, 'spots' + (parts || PARTS), () => {
  const n = parts || PARTS, used = film.map(() => 0); return Array.from({ length: n }, (_, i) => {
    const at = (i + 0.5) / n * 2 - 1; let best = 0, least = Infinity; film.forEach((p, k) => { const c = Math.abs(p.x - at) + 0.35 * Math.abs((p.y || 0) - at) + 0.12 * used[k]; if (c < least - 1e-9) { least = c; best = k; } }); used[best]++; return best;
  });
});
// The wall at one moment, as the strip has it: from left to right, each part what its panel shows.
const wall = (f, t, parts) => spots(f.film, parts).map((i) => colour(f, i, t + (f.t0 || 0)));
// The one colour that is seen most of it. was: the colour until now, which stays as long as it's about as strong.
function strongest(list, was) {
  let best = null; for (const c of list) { const s = (list.reduce((n, d) => n + (alike(c, d) ? Math.pow(top(d) / 255, 2) : 0), 0) + top(c) / 2550) * (was && alike(c, was) ? 1.4 : 1); if (!best || s > best[0]) best = [s, c]; }
  return best[1];
}
// What a panel shows for a while, said in one colour: the one it has longest, as bright as it is all in all. A colour it doesn't have would come of an average (red and green make a dirty yellow).
function gist(list, was) {
  const v = list.reduce((n, c) => n + top(c), 0) / list.length, first = strongest(list, was), l = list.filter((c) => alike(c, first)), w = l.reduce((n, c) => n + top(c), 0); if (v < 3 || !w) return [0, 0, 0];
  const c = [0, 1, 2].map((k) => l.reduce((n, x) => n + x[k], 0) / w); return c.map((x) => Math.min(255, Math.round(x * v / Math.max(...c))));
}
// How restless the wall is: how far a panel goes in a second, as a part of all the way from dark to bright. That sets the beat.
const restless = (film) => keep(film, 'restless', () => { const f = { film, t0: 0 }, n = 150; let way = 0; film.forEach((p, i) => { let was = colour(f, i, 0); for (let k = 1; k <= n; k++) { const c = colour(f, i, k * 100); way += Math.hypot(...c.map((v, j) => v - was[j])); was = c; } }); return way / film.length / 255 / (n / 10); });
const beat = (film) => Math.round(Math.max(BRISK, Math.min(CALM, CALM - 600 * restless(film))) / 100) * 100;
// Does a good part of the wall change at one blow at this tenth of a second (since it began), and not just go on moving?
const share = (film, k) => { const l = keep(film, 'share', () => new Map()); if (!l.has(k)) { if (l.size > 3000) l.clear(); const f = { film, t0: 0 }; l.set(k, film.filter((p, i) => far(colour(f, i, k * 100), colour(f, i, k * 100 + 200)) > JUMP).length / film.length); } return l.get(k); };
const blow = (film, k) => { const s = share(film, k); return s >= BLOW && s >= share(film, k - 1) && s > share(film, k + 1) && s > 2.5 * share(film, k - 3); };
const nextBlow = (film, k, until) => { for (; k < until; k++) if (blow(film, k)) return k; return null; };
const blows = (film) => keep(film, 'blows', () => { let n = 0; for (let k = 0; k < 200; k++) if (blow(film, k)) n++; return n / 20; }); // a second
// For a strip of one colour, while the wall drifts: it goes along with one panel, one that comes through the most colours. (The colour most seen could be the same all the time: "just a plain blue".)
const guide = (film) => keep(film, 'guide', () => {
  const f = { film, t0: 0 }; let best = [0, -1]; film.forEach((p, i) => { let way = 0, lit = 0, was = null; for (let t = 0; t < 60000; t += ONE) { const l = []; for (let k = 0; k < ONE; k += 250) l.push(colour(f, i, t + k)); const c = gist(l, was); lit += top(c) / 255; if (was) way += Math.hypot(...c.map((v, k) => v - was[k])) / 255; was = c; } const s = way * (0.2 + lit / 40); if (way > 0.5 && s > best[0] * 1.02) best = [s, i]; }); return best[1]; // (-1: nothing moves)
});
const light = (f, t) => f.film.reduce((n, p, i) => n + top(colour(f, i, t)), 0) / f.film.length; // how bright the wall is all in all
const brightest = (film) => keep(film, 'bright', () => { let m = 1; for (let t = 0; t < 30000; t += 300) m = Math.max(m, light({ film, t0: 0 }, t)); return m; });
// Cream and pale gold look dirty on a strip, and white looks like a peach: white gets a little blue, and a pale warm colour more of itself.
function tone(c) {
  const v = top(c); if (v < 3) return c; const x = rgbToHsv(c[0], c[1], c[2]); if (x.s >= 0.6 || (x.s >= 0.15 && (x.h > 75 && x.h < 345))) return c;
  const o = x.s < 0.15 ? hsvToRgb(215, 0.12, x.v) : hsvToRgb(x.h, 0.55 + (x.s - 0.15) * 0.3, x.v); return [o.r, o.g, o.b];
}
const apart = (a, b) => (!a || !b || a.length !== b.length ? 999 : Math.max(...a.map((c, i) => far(c, b[i]))));

// Only somebody who sees them can say whether they are on time and lively enough (the buttons under a playlist that plays, public/fxlists.js). Kept with the strip.
// move: calm, normal, lively. late: so many ms later than the wall it was seen to be, so it's sent that much sooner.
const MOVES = ['calm', 'normal', 'lively'], stepOf = (dev) => { const c = dev.config || {}; return { move: MOVES.includes(c.move) ? c.move : 'normal', late: Math.max(-500, Math.min(900, Math.round(Number(c.late)) || 0)) }; };
function step(dev, v) { const was = stepOf(dev), o = v || {}; dev.config = Object.assign(dev.config || {}, { move: MOVES.includes(o.move) ? o.move : was.move, late: o.late === 0 ? 0 : Math.max(-500, Math.min(900, was.late + (Math.sign(Number(o.late)) || 0) * 100)) }); return stepOf(dev); }
// -> look(now): what to paint now ({ along, of, fade } or { color, level }), or null when there is nothing new. look.lost(error): it didn't arrive.
function follow(registry, id, value) {
  let shown = null, last = null, at = 0, done = null, took = 130, slow = 1, plain = false, was = null, own = null, hue = null;
  const look = (now) => {
    const gap = Math.min(900, Math.max(GAP, took * 1.5) * slow); if (now - at < gap) return null;
    const dev = registry.get(id), src = registry.get(from(value)), a = src && registry.adapters[src.adapter]; let f = a && a.film && a.film(src); if (!dev || !f || !f.film.length) return null;
    const row = !plain && rowed(dev), film = f.film, { move, late } = stepOf(dev), soon = now + Math.min(300, 30 + took * 0.7) + late; // sent this much earlier, so it is there at the very moment. late: found out by somebody looking at it
    // Another effect: out of the one before into this one. The Nanoleaf says how it does that itself (fade), when the hub paints it.
    if (was && was.film !== film) { own = f.fade ? null : { film: was.film, t0: was.t0, at: now, ms: FADE }; done = null; } was = { film, t0: f.t0 };
    if (own && now > own.at + own.ms) own = null; const fade = f.fade || own, calm = { film, t0: f.t0 }, full = { film, t0: f.t0, fade };
    // The beat, counted from when the effect began: the same for every strip. One that is slow to answer goes along on every second or third of them.
    let T = fade ? BRISK : row ? beat(film) : Math.max(ONE, beat(film) * 2.5); if (!fade && move !== 'normal') T = move === 'calm' ? T * 1.8 : Math.max(BRISK, T * 0.6); T *= Math.ceil(gap / T); const since = soon - f.t0, n = Math.floor(since / T) + ':' + T + ':' + f.t0 + !!fade, end = (Math.floor(since / T) + 1) * T, k = Math.floor(since / 100);
    // Of the while around that moment, but not beyond the next blow
    const say = (a, b) => {
      const ts = []; for (let t = a; t < b - 20 || !ts.length; t += Math.max(100, (b - a) / 8)) ts.push(t + f.t0);
      if (row) return spots(film).map((i, j) => gist(ts.map((t) => colour(calm, i, t)), shown && shown.length > 1 && shown[j]));
      const g = blows(film) >= 0.1 ? -1 : guide(film), v = Math.max(0.3, Math.min(1, ts.reduce((m, t) => m + light(calm, t), 0) / ts.length / brightest(film)));
      const l = g >= 0 ? ts.map((t) => colour(calm, g, t)) : [].concat(...ts.slice(0, 3).map((t) => film.map((p, i) => colour(calm, i, t)))), c = strongest(l, hue), u = top(c); if (u > 40) hue = c; return [(hue || c).map((x) => x * 255 * v / (top(hue || c) || 1))];
    };
    let p, melt = Math.round((end - since) * 1.15); // (a little longer than until the next one, so it never stands still in between; so it's told where the wall is that much later)
    if (fade) { if (n === done) return null; const t = end + f.t0; if (row) p = spots(film).map((i) => colour(full, i, t)); else { const to = say(end, end + T)[0], q = eased(fade, t); p = [shown && shown.length === 1 ? shown[0].map((v, j) => v + (to[j] - v) * q) : to]; } }
    else {
      const hit = [k, k - 1].find((x) => blow(film, x) && 'b' + x !== done), next = hit !== undefined ? hit : nextBlow(film, k + 1, Math.ceil(end / 100) + 5);
      if (hit !== undefined && row | blows(film) >= 0.1) { const b = (hit + 2) * 100, then = nextBlow(film, hit + 4, hit + 2 + Math.ceil(T / 100)); done = 'b' + hit; p = say(b, then ? then * 100 : b + T); melt = move === 'calm' ? 600 : SNAP; } else {
        if (n === done || (last === 'b' && now - at < 0.6 * T)) return null; const until = next ? next * 100 : Infinity; if (until - since < gap + 50) return null; // (a blow comes in a moment: that is the next one)
        done = n; p = until < end + T * 0.65 ? say(Math.min(since, until - 150), until) : say(end - T * 0.35, end + T * 0.65); melt = Math.min(melt, Math.max(SNAP, until - since));
      }
    }
    const kind = String(done)[0] === 'b' ? 'b' : 'n'; p = p.map(tone).map((c) => c.map(Math.round)); if (apart(p, shown) <= 5) return null; shown = p; at = now; last = kind;
    if (row) return { along: p, of: value, fade: melt };
    const c = p[0], v = top(c) || 1; return { color: rgbToHex(...c.map((x) => x * 255 / v)), level: Math.max(1, Math.round(v / 2.55)) };
  };
  look.took = (ms) => { took += (Math.min(600, ms) - took) * 0.2; slow = Math.max(1, slow * 0.98); }; // how long this strip takes to answer: no more pictures than it can keep up with
  look.lost = (e) => { if (e && e.refused && !plain) { const d = registry.get(id); plain = true; console.warn('[mirror] ' + ((d || {}).name || id) + ' won\'t take different colours along it: one at a time, then'); } shown = null; done = null; slow = Math.min(3, slow * 1.5); }; return look; // (it says no to a picture)
}
const nameOf = (registry, v) => { const d = registry.get(from(v)); return 'Same as ' + ((d && d.name) || 'the Nanoleaf'); };
const palette = (registry, v) => { const d = registry.get(from(v)); const s = (d && d.state) || {}; return d ? require('./palette').of(d, s) || ((s.effects || []).find((x) => x.id === s.effect) || {}).colors || null : null; }; // (for its tile)
module.exports = { FADE, GAP, SNAP, rowed, guide, palette, is, idOf, fits, spots, wall, restless, beat, blows, follow, nameOf, tone, step, stepOf, PARTS };
