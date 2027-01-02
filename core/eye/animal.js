'use strict';
// "Make sure it's picking up the right object: people, car, animal, bike" (2 January 2027). Of 26 pretend recordings of cats and dogs on a lawn only five were filed under animals. The tablet did see them, a small dot each
// time, but not whether it was a dog, a cat or a sheep; and it looked for them again in the same place, where an animal that runs no longer is.
// So: how sure it is of any animal at all ("pet", run.js), at the moments something moved, from close by and from a little further away. It counts when it's there at two moments, in the same size.
// An insect in front of the lens looks a little like one as well, but it's large, and plain one moment and not the next. So what fills a quarter of the picture has to be plain every time: a cat at the door is.
// A dog right at the doorbell is as large, and seen from above it isn't plain every time: of 39 pretend recordings of one, 8 were left out as if it were a moth. But it's still there the next moment, and the one after that.
// So a large one also counts when it's there at four moments, quite plain at two of them; also where nothing moved just then, as long as something did move where it is. (Tried with 39 dogs, 17 cats and 64 insects and spiders.)
const SMALL = 0.25, ENOUGH = 0.5, PLAIN = 0.7, STAYS = 0.6, LARGE = 0.75, OTHERS = ['person', 'car', 'truck', 'bike'], SORTS = ['dog', 'cat', 'horse', 'sheep'];
const large = (d) => d.h >= SMALL || d.w >= SMALL;
const lap = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / (a.w * a.h + b.w * b.h - w * h) : 0; };
const like = (a, b) => Math.abs(Math.log(a.h / b.h)) < 0.45 && Math.abs(Math.log(a.w / b.w)) < 0.6, within = (c, m) => (d) => { const x = d.x + d.w / 2, y = d.y + d.h / 2; return x > c.x - m && x < c.x + c.w + m && y > c.y - m && y < c.y + c.h + m; };
// What is in this square (and in one that is half as wide again) like an animal? where: the place its middle has to be in. Gives back { top: how sure at best, mean: of both looks, d: its place, by: how sure it is of each sort }, or null.
async function near(look, pic, q, where) {
  let sum = 0, top = 0, d = null, other = 0; const by = {};
  for (const side of [q.side, q.side * 1.5]) {
    const l = await look(pic, [{ x: q.x + q.side / 2 - side / 2, y: q.y + q.side / 2 - side / 2, side }], 0.1, true), p = l.filter((e) => e.is === 'pet' && where(e)).sort((a, b) => b.sure - a.sure)[0]; if (!p) continue;
    for (const e of l) if (lap(e, p) > 0.4) { if (OTHERS.includes(e.is)) other = Math.max(other, e.sure); else if (SORTS.includes(e.is)) by[e.is] = Math.max(by[e.is] || 0, e.sure); } sum += p.sure; if (p.sure > top) { top = p.sure; d = p; }
  }
  return d && other < top ? { top, mean: sum / 2, d, by } : null;
}
// T: { around, frame }; shots: as in scene.js, with what looked a little like an animal (pets). Gives back what moved there and is an animal: [{ is, sure, x, y, w, h, shot, at, near }]
async function animals(T, look, file, shots, len) {
  const seen = []; for (const [n, s] of shots.entries()) for (const v of s.views.filter((x) => x.w < 0.9)) { const where = within(v, 0.01); if (!s.pets.some((e) => where(e) && e.sure >= 0.3)) continue; const m = await near(look, s.pic, T.around(v, s.pic.w, s.pic.h), where); if (m) seen.push(Object.assign(m, { shot: n, t: s.t })); }
  const touch = (d) => shots.some((s) => s.views.some((v) => v.w < 0.9 && v.x < d.x + d.w && v.x + v.w > d.x && v.y < d.y + d.h && v.y + v.h > d.y));
  for (const [n, s] of shots.entries()) { const e = s.all && s.pets.filter((d) => large(d) && d.sure >= 0.3 && touch(d)).sort((a, b) => b.sure - a.sure)[0]; if (!e || seen.some((m) => m.shot === n && lap(m.d, e) > 0.3)) continue; const m = await near(look, s.pic, T.around(e, s.pic.w, s.pic.h), within(e, 0)); if (m) seen.push(Object.assign(m, { shot: n, t: s.t })); }
  seen.sort((a, b) => b.mean - a.mean); const a = seen[0]; if (!a || a.mean < ENOUGH) return []; const l = [a], big = large(a.d), many = big ? 3 : 2, good = (m) => big || m.mean >= ENOUGH; for (const b of seen) if (l.every((m) => m.shot !== b.shot) && like(a.d, b.d) && good(b)) l.push(b);
  if (l.length < many && a.top >= PLAIN) for (const dt of [0.4, -0.4, 0.8, -0.8]) { // (it came out of the bushes, or went behind them: then a moment before and after)
    const t = a.t + dt; if (l.length >= many) break; if (t < 0 || t > len - 0.2 || l.some((m) => Math.abs(m.t - t) < 0.2)) continue; let p; try { p = await T.frame(file, t); } catch (e) { continue; } const m = await near(look, p, T.around(a.d, p.w, p.h), within(a.d, 0.15)); if (m && good(m) && like(a.d, m.d)) l.push(Object.assign(m, { t, also: true }));
  }
  const at = (v) => l.filter((m) => m.mean >= v).length, plain = at(PLAIN) === l.length && at(LARGE) > 1, stays = at(STAYS) > 3 && at(PLAIN) > 1; if (l.length < 2 || Math.max(...l.map((m) => m.top)) < PLAIN || (big && !plain && !stays)) return [];
  const sum = (k) => l.reduce((n, m) => n + (m.by[k] || 0), 0) / l.length, [one, two] = SORTS.map((k) => [k, sum(k)]).sort((x, y) => y[1] - x[1]), is = one[1] >= 0.45 && one[1] > two[1] * 1.6 ? one[0] : 'pet';
  return l.filter((m) => !m.also).map((m) => Object.assign({}, m.d, { is, sure: Math.min(PLAIN, m.top), shot: m.shot, at: m.t, near: true })); // (never surer than that: when Google says it's something else, it is)
}
module.exports = { animals, large };
