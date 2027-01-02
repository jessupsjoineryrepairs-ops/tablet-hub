'use strict';
// "The front lawn camera is picking up a piece of a bush and classing it as a person. There's quite a few bushes in front of that camera" (2 January 2027). A bush can have the shape of somebody, and with the wind in it
// something moves there as well. But it stands: it's in the same place when the recording starts and when it ends, and in the recordings of other hours too. So what isn't plainly somebody, and doesn't go anywhere, is
// looked for in those. Somebody who stands there the whole time isn't in the others.
const PLAIN = 0.8, PETS = ['dog', 'cat', 'horse', 'sheep', 'pet'], sort = (d) => (PETS.includes(d.is) ? 'animal' : d.is);
const lap = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / (a.w * a.h + b.w * b.h - w * h) : 0; };
// How much of that place shows the same in another picture, when the camera or the wind may have moved it a hair. go: how far the whole picture went.
function same(T, a, b, d, go) { let m = null; for (const r of [0, 0.006, 0.014]) for (const i of [0, 1, -1]) for (const j of [0, 1, -1]) { if (r ? !i && !j : i || j) continue; const v = T.alike(a, b, d, { x: go.x + i * r, y: go.y + j * r * 1.2 }); if (v !== null && (m === null || v > m)) m = v; } return m; }
// Is there "somebody" in that place in another picture too, and how surely?
async function again(look, p, d, go) {
  const at = Object.assign({}, d, { x: d.x + go.x, y: d.y + go.y }); let b = 0;
  for (const q of [1.7, 1.25, 2.3]) { const side = Math.min(p.h * 1.2, Math.max(200, d.h * p.h * q, d.w * p.w * q)); for (const e of await look(p, [{ x: (at.x + d.w / 2) * p.w - side / 2, y: (at.y + d.h / 2) * p.h - side / 2, side }], 0.15, d.is === 'pet')) if (sort(e) === sort(d) && lap(at, e) > 0.45) b = Math.max(b, e.sure); if (b >= 0.3) break; } return b;
}
async function pictures(T, l) { const out = []; for (const [f, t] of l) try { const pic = await T.frame(f, Math.max(0, t)); out.push({ pic, grey: T.small(pic) }); } catch (e) { /* that one can't be read */ } return out; }
const ends = (T, file, len) => pictures(T, [[file, 0.15], [file, len - 0.4]]), hours = (T, others) => { const got = []; return async (i) => (i < others.length ? got[i] = got[i] || (await pictures(T, [[others[i], 0.2]]))[0] || {} : null); }; // (one after the other, for as long as they're needed)
// Is it there when the recording starts, and when it ends?
async function still(T, look, d, shot, two) { let yes = 0; for (const e of two) { const go = T.moved(shot.grey, e.grey); if (!go || !(same(T, shot.pic, e.pic, d, go) >= 0.45 || (await again(look, e.pic, d, go)) >= 0.2)) return false; yes++; } return yes > 0; }
// And at other hours? true, false, or null when there is nothing to hold it against: a camera that turns along with whoever walks there looks another way at times, so only the ones that show the same place count.
const ENOUGH = 4;
async function always(T, look, d, shot, far) {
  let n = 0, there = 0, seen = 0; for (let i = 0, o; n < ENOUGH && (o = await far(i)); i++) {
    const go = o.pic && T.moved(shot.grey, o.grey); if (!go) continue; const x = d.x + go.x + d.w / 2, y = d.y + go.y + d.h / 2; if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98) continue; const v = same(T, shot.pic, o.pic, d, go); if (v === null) continue;
    const e = (await again(look, o.pic, d, go)) >= 0.2 && v >= 0.35; n++; if (e) seen++; if (e || v >= 0.6) there++;
  } return n ? there * 2 > n || (there * 2 === n && seen > 0) : null;
}
// T: { frame, alike, moved, small }; l: what was seen; others: recordings of the same camera at other hours. Gives back { l: without the bushes, bush: [where they stand], unsure: it stands still and there was nothing to compare it with }
async function weed(T, look, file, shots, l, len, others) {
  const drop = [], bush = []; let unsure = false, two = null, far = null;
  for (const k of ['person', 'animal']) {
    const all = l.filter((d) => sort(d) === k).sort((a, b) => b.sure - a.sure), spots = []; if (!all.length || all[0].sure >= PLAIN) continue;
    for (const d of all) { const s = spots.find((x) => lap(x[0], d) > 0.4); if (s) s.push(d); else spots.push([d]); } if (spots.length > 4) continue; // (all over the place: that moves)
    two = two || await ends(T, file, len); let go = false; for (const s of spots) if (!(await still(T, look, s[0], shots[s[0].shot], two))) { go = true; break; } if (go) continue; // (somebody goes somewhere: then the others that were seen are them too, or people with them)
    far = far || hours(T, others); for (const s of spots) { const a = await always(T, look, s[0], shots[s[0].shot], far); if (a) { drop.push(...s); bush.push(Math.round((s[0].x + s[0].w / 2) * 100) / 100); } else if (a === null) unsure = true; }
  }
  return { l: l.filter((d) => !drop.includes(d)), bush, unsure };
}
// Somebody else (Google) says there is a person or an animal, in this place at that moment, and the tablet saw nobody: is it something that always stands there?
async function stands(T, look, { file, t, len, box, is, others }) { const d = Object.assign({ is }, box), [shot] = await pictures(T, [[file, t]]); return !!shot && await still(T, look, d, shot, await ends(T, file, len)) && (await always(T, look, d, shot, hours(T, others))) === true; }
module.exports = { weed, stands, same, again };
