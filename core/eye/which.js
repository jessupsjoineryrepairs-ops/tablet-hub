'use strict';
// "On the doorbell it's being called a cat or a sheep. It's a goldendoodle" (2 January 2027). What the net has learned it from are dogs photographed from the side, the head in the picture. A doorbell looks down on one from close
// by: the same dog upside down, or a woolly back without a head, is a cat to it, and a cat it then says quite firmly. (Tried with 1300 photos of dogs and cats, squeezed, turned, cut and in black and white, as from above: of
// the curly dogs half were a cat, or nearly.) Turned the right way up it knows better. So: an animal is looked at from close by in all four directions, at up to three moments, and what it's plainest in counts most.
// (The picture as it is counts four times as much as a turned one: most of them do stand upright.)
// A small one, far off on the lawn, needs some of the lawn round it to be seen for what it is, and even then a cat looks a little more like a dog, or a sheep, than it should: that is taken off (tried with 56 of them in three sizes).
// tell: above nought more like a dog, below it more like a cat (run.js). Sheep, horses and cows don't come to a front door: those count for the dog.
const PETS = ['dog', 'cat', 'horse', 'sheep', 'pet'], MOST = 3, PLAIN = 3, TURNED = 0.25, FAR = 0.8, DOG = 0.2, CAT = -1.3, HOME = -0.7;
// home: there is a dog in the house, so what could be either is the dog. Not what is plainly a cat.
const sort = (tell, home) => (tell === null || tell === undefined ? 'pet' : tell > (home ? HOME : DOG) ? 'dog' : tell < CAT ? 'cat' : 'pet');
const inside = (d, e) => { const x = e.x + e.w / 2, y = e.y + e.h / 2; return x > d.x && x < d.x + d.w && y > d.y && y < d.y + d.h; };
// l: the animal as it was seen, [{ shot, x, y, w, h, sure }]; pics: the pictures. Gives back how much it's like a dog, or null when it can't be told.
async function which(look, pics, l) {
  const by = new Map(); for (const d of l) if (PETS.includes(d.is) && (!by.has(d.shot) || by.get(d.shot).sure < d.sure)) by.set(d.shot, d); let sum = 0, all = 0, n = 0;
  for (const d of [...by.values()].sort((a, b) => b.sure * Math.sqrt(b.w * b.h) - a.sure * Math.sqrt(a.w * a.h)).slice(0, MOST)) {
    const p = pics[d.shot], long = Math.max(d.w * p.w, d.h * p.h), far = long < p.h * 0.25 ? FAR : 0, side = Math.max(300, p.h * 0.42, long * 1.35), x = (d.x + d.w / 2) * p.w - side / 2, y = (d.y + d.h / 2) * p.h - side / 2; let some = false;
    for (let turn = 0; turn < 4; turn++) { const e = (await look(p, [{ x, y, side, turn }], 0.1, true)).filter((o) => o.is === 'pet' && o.tell !== undefined && inside(d, o)).sort((a, b) => b.sure - a.sure)[0]; if (!e) continue; const w = Math.pow(e.sure, 4) * (turn ? TURNED : 1); sum += (e.tell - far) * w; all += w; some = true; }
    if (some) n++; if (n > 1 && Math.abs(sum / all) > PLAIN) break; // (plain twice: that's enough)
  }
  return all ? Math.round(sum / all * 100) / 100 : null;
}
// One that was sorted before this was known: where in it is the animal? T: { frame, tiles }; at: the moments to look at.
async function again(T, look, file, at, len) {
  const pics = [], l = []; for (const t of at) { let p; try { p = await T.frame(file, Math.max(0, Math.min(Math.max(0.1, len - 0.3), t))); } catch (e) { continue; } const d = (await look(p, T.tiles(p.w, p.h), undefined, true)).filter((e) => PETS.includes(e.is)).sort((a, b) => b.sure - a.sure)[0]; if (d) l.push(Object.assign({}, d, { shot: pics.length })); pics.push(p); if (l.length >= MOST) break; }
  return which(look, pics, l);
}
module.exports = { which, again, sort };
