'use strict';
// "The front lawn camera is picking up a piece of a bush and classing it as a person. There's quite a few bushes in front of that camera" (2 January 2027). A bush can have the shape of somebody, and with the wind in it
// something moves there as well. But it stands: it's in the same place when the recording starts and when it ends, and in the recordings of other hours too. So what isn't plainly somebody, and doesn't go anywhere, is
// looked for in those. Somebody who stands there the whole time isn't in the others.
const PLAIN = 0.8, FAINT = 0.5, PETS = ['dog', 'cat', 'horse', 'sheep', 'pet'], sort = (d) => (PETS.includes(d.is) ? 'animal' : d.is);
const lap = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / (a.w * a.h + b.w * b.h - w * h) : 0; };
// How much of that place shows the same in another picture, when the camera or the wind may have moved it a hair. go: how far the whole picture went.
function same(T, a, b, d, go) { let m = null; for (const r of [0, 0.006, 0.014]) for (const i of [0, 1, -1]) for (const j of [0, 1, -1]) { if (r ? !i && !j : i || j) continue; const v = T.alike(a, b, d, { x: go.x + i * r, y: go.y + j * r * 1.2 }); if (v !== null && (m === null || v > m)) m = v; } return m; }
// Is there "somebody" in that place in another picture too, and how surely?
async function again(look, p, d, go) {
  const at = Object.assign({}, d, { x: d.x + go.x, y: d.y + go.y }); let b = 0;
  for (const q of [1.7, 1.25, 2.3]) { const side = Math.min(p.h * 1.2, Math.max(200, d.h * p.h * q, d.w * p.w * q)); for (const e of await look(p, [{ x: (at.x + d.w / 2) * p.w - side / 2, y: (at.y + d.h / 2) * p.h - side / 2, side }], 0.15, d.is === 'pet')) if (sort(e) === sort(d) && lap(at, e) > 0.45) b = Math.max(b, e.sure); if (b >= 0.3) break; } return b;
}
async function pictures(T, l) { const out = []; for (const [f, t] of l) try { const pic = await T.frame(f, Math.max(0, t)); out.push({ pic, grey: T.small(pic) }); } catch (e) { /* that one can't be read */ } return out; }
const hours = (T, others) => { const got = []; return async (i) => (i < others.length ? got[i] = got[i] || (await pictures(T, [[others[i], 0.2]]))[0] || {} : null); }; // (one after the other, for as long as they're needed)
// Is it there when the recording starts, and when it ends? (With the wind in it, a bush isn't the same from one picture to the next: three looks at either end, half a second apart; and a gust that has it
// bent over just at that moment is bridged by a picture from in between, which shows the same as both. mid: gives those. Gives back the pictures it's in, or null.)
async function still(T, look, d, shot, two, mid) {
  const like = (a, b) => { const go = T.moved(a.grey, b.grey); return !!go && same(T, a.pic, b.pic, d, go) >= 0.45; }; let links = null; const all = [shot]; all.like = 1; // (like: how much it shows the same at the end where it does least)
  for (const end of two) { let yes = null; for (let i = 0; !yes && i < 3; i++) { const e = await end(i), go = e && T.moved(shot.grey, e.grey); if (go && (same(T, shot.pic, e.pic, d, go) >= 0.45 || (d.sure >= PLAIN ? false : (await again(look, e.pic, d, go)) >= 0.2))) yes = e; } // (who is plain to see goes somewhere nearly always: then it only looks whether it's the same there)
    if (!yes && mid) { if (!links) { links = []; for (let i = 0, m; links.length < 3 && (m = await mid(i)) !== undefined; i++) if (m && like(shot, m)) links.push(m); } for (let i = 0; !yes && links.length && i < 3; i++) { const e = await end(i); if (e && links.some((m) => like(m, e))) yes = e; } }
    if (!yes) return null; all.push(yes); all.like = Math.min(all.like, Math.max(...[shot].concat(links || []).map((m) => { const go = T.moved(m.grey, yes.grey); return (go && same(T, m.pic, yes.pic, d, go)) || 0; }))); } return all;
}
const ends = (T, file, len) => [0.15, Math.max(0.2, len - 0.4)].map((t, n) => { const got = []; return async (i) => { const at = t + (n ? -i : i) * 0.5; if (at < 0 || at > len) return null; return got[i] = got[i] || (await pictures(T, [[file, at]]))[0] || null; }; });
// And at other hours? { n: how many recordings show that place, there: in how many of them it's there as well, seen: in how many it even looks like somebody, gone: in how many it's plain that nothing stands there }. A camera
// that turns along with whoever walks there looks another way at times; and in the last light of the day everything looks unlike it did at noon ("at 8:23, it was the bush moving on the bottom left", 2 January 2027): so a
// recording in which the surroundings aren't to be recognised either says nothing.
const ENOUGH = 4;
async function always(T, look, d, shots, far) { // (shots: the pictures of this recording that it's in)
  const shot = shots[0], most = (o, at) => shots.reduce((m, s) => { const go = T.moved(s.grey, o.grey), v = go ? same(T, s.pic, o.pic, at, go) : null; return v === null ? m : Math.max(m === null ? 0 : m, v); }, null), r = { n: 0, there: 0, seen: 0, gone: 0 }, x0 = Math.max(0, d.x - d.w * 1.5), y0 = Math.max(0, d.y - d.h * 0.4), round = { x: x0, y: y0, w: Math.min(1, d.x + d.w * 2.5) - x0, h: Math.min(1, d.y + d.h * 1.3) - y0 };
  for (let i = 0, o; r.n < ENOUGH && (o = await far(i)); i++) {
    const go = o.pic && T.moved(shot.grey, o.grey); if (!go) continue; const x = d.x + go.x + d.w / 2, y = d.y + go.y + d.h / 2; if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98) continue; const v = most(o, d); if (v === null) continue;
    const s = await again(look, o.pic, d, go), about = most(o, round), like = about !== null && about >= 0.4; if (s < 0.2 && v < 0.6 && !like) continue;
    r.n++; if (s >= 0.2 && v >= 0.25) r.seen++; if ((s >= 0.2 && v >= 0.25) || v >= 0.6) r.there++; else if (like && v < about * 0.6) r.gone++;
  } return r;
}
// Does it look like somebody at another moment of the same recording too, in the very same place? A cat that runs over the lawn is so small in its place that the lawn looks the same with and without it.
async function twice(look, s, refs) { if (new Set(s.map((d) => d.shot)).size > 1) return true; for (const e of refs.slice(1)) if ((await again(look, e.pic, s[0], { x: 0, y: 0 })) >= 0.15) return true; return false; }
const mostly = (r) => r.there * 2 > r.n || (r.there * 2 === r.n && r.seen > 0);
// A place in this camera's picture where it's known that a bush stands: by what the hub found itself, or by somebody who said so (core/nights.js). go: how far this picture went since.
const known = (spots, d) => (spots || []).some((s) => { const w = Math.min(d.x + d.w, s.x + s.w) - Math.max(d.x, s.x), h = Math.min(d.y + d.h, s.y + s.h) - Math.max(d.y, s.y); return w > 0 && h > 0 && w * h > 0.45 * Math.min(d.w * d.h, s.w * s.h) && d.h < s.h * 1.9 && d.h > s.h * 0.5; });
// T: { frame, alike, moved, small }; l: what was seen; others: recordings of the same camera at other hours; o.early: it began before anything moved (a camera on the Wi-Fi: who is there from the first picture to the last
// came from nowhere and went nowhere); o.spots: where bushes are known to stand. Gives back { l: without the bushes, bush: [where they stand], unsure: it stands still and there was nothing to compare it with }
async function weed(T, look, file, shots, l, len, others, o) {
  const drop = [], bush = [], { early, spots: places } = o || {}; let unsure = false, two = null, far = null;
  for (const k of ['person', 'animal']) {
    const all = l.filter((d) => sort(d) === k).sort((a, b) => b.sure - a.sure), spots = []; if (!all.length) continue;
    for (const d of all) { const s = spots.find((x) => lap(x[0], d) > 0.4); if (s) s.push(d); else spots.push([d]); } if (spots.length > 4) continue; // (all over the place: that moves)
    const between = (d) => { const l = shots.filter((s, i) => i !== d.shot); return async (i) => l[i]; };
    // Where a bush is known to stand, half a person isn't enough: somebody who walks past it is seen beside it as well, or isn't there from the first picture to the last.
    const there = all.filter((d) => known(places, d)); if (there.length && !all.some((e) => e.sure >= 0.45 && !there.includes(e) && !there.some((d) => lap(d, e) > 0.15))) {
      const d = there[0]; if (d.sure < FAINT || await still(T, look, d, shots[d.shot], two = two || ends(T, file, len), between(d))) { drop.push(...all); bush.push({ x: d.x, y: d.y, w: d.w, h: d.h, sure: false }); continue; } }
    two = two || ends(T, file, len); let go = false; const refs = new Map(); for (const s of spots) { const p = await still(T, look, s[0], shots[s[0].shot], two, between(s[0])); if (!p) { go = true; break; } refs.set(s, p); } if (go) continue; // (somebody goes somewhere: then the others that were seen are them too, or people with them)
    far = far || hours(T, others); for (const s of spots) {
      const d = s[0], mine = known(places, d), r = mine ? null : await always(T, look, d, refs.get(s), far), plain = d.sure >= PLAIN; // (plainly somebody, and never gone: then it has to look like somebody at other hours too)
      if (mine || (r.n && mostly(r) && (!plain || r.seen)) || (early && !plain && r.gone * 2 <= r.n && await twice(look, s, refs.get(s)))) { drop.push(...s); bush.push({ x: d.x, y: d.y, w: d.w, h: d.h, sure: !!r && r.n > 0 && mostly(r) }); } else if (!r.n) unsure = true;
    }
  }
  return { l: l.filter((d) => !drop.includes(d)), bush, unsure };
}
// Somebody else (Google) says there is a person or an animal, in this place at that moment, and the tablet saw nobody: is it something that always stands there?
async function stands(T, look, { file, t, len, box, is, others, early, spots }) {
  const d = Object.assign({ is }, box), [shot] = await pictures(T, [[file, t]]); const more = [t - 1.2, t + 1.2, t - 3, t + 3].filter((v) => v > 0 && v < len - 0.2), mid = async (i) => (i < more.length ? (await pictures(T, [[file, more[i]]]))[0] || null : undefined);
  const all = shot && await still(T, look, d, shot, ends(T, file, len), mid); if (!all) return false; if (known(spots, d)) return true;
  const r = await always(T, look, d, all, hours(T, others)); return (r.n > 0 && mostly(r)) || (!!early && r.gone * 2 <= r.n && (r.there > 0 || all.like >= 0.7));
}
module.exports = { weed, stands, same, again, known };
