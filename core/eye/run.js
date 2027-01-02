'use strict';
// The hub's own eye for people, cars and animals. It sits in a process of its own (core/eye.js starts it), behind everything else in the queue for the processor, so the hub and its screen never wait for it.
// Pictures come in as plain numbers, are looked at here on the tablet, and are forgotten.
const fs = require('fs'), path = require('path');
const half = (h) => { const s = h & 0x8000 ? -1 : 1, x = (h >> 10) & 31, f = h & 1023; return x === 0 ? s * f * Math.pow(2, -24) : x === 31 ? s * 65504 : s * (1 + f / 1024) * Math.pow(2, x - 15); };
// What it is asked about, out of the ninety sorts of things it knows.
const SORTS = [[0, 'person', 0.42], [1, 'bike', 0.45], [2, 'car', 0.4], [3, 'bike', 0.45], [40, 'board', 0.6], [5, 'truck', 0.45], [7, 'truck', 0.45], [16, 'cat', 0.45], [17, 'dog', 0.45], [18, 'horse', 0.5], [19, 'sheep', 0.5]];
// A cat that is a small dot in the picture could be a dog as well, or a sheep: it's an animal all the same. So how sure it is of any of them together counts too (scene.js makes sure of it).
const PETS = [16, 17, 18, 19, 20, 22], PET = 0.25;
// Is it more like a dog, or like a cat? What was found for either round the place where it's plainest: above nought a dog (or what a woolly one is taken for, which counts a little less: a sheep, a horse, a cow, a bear), below it a cat (which.js).
function tell(i, s, place) { const { F } = n, at = place(i); let dog = -7, cat = -7; for (let j = 0; j < n.many; j++) { const o = s + j * 90; if (!PETS.some((id) => F[o + id] > -3) || over(place(j), at) < 0.5) continue; cat = Math.max(cat, F[o + 16]); for (const id of PETS) if (id !== 16) dog = Math.max(dog, F[o + id] - (id === 17 ? 0 : 1)); } return Math.round((Math.min(4, dog) - Math.min(4, cat)) * 100) / 100; }
let n = null;

function load(dir) {
  const read = (f) => fs.readFileSync(path.join(dir || __dirname, f)), fast = read('eye-fast.wasm'), e = new WebAssembly.Instance(new WebAssembly.Module(WebAssembly.validate(fast) ? fast : read('eye.wasm')), {}).exports;
  const b = read('net.bin'), long = b.readUInt32LE(0), h = JSON.parse(b.toString('utf8', 4, 4 + long)), at = 4 + long; if (b.length !== at + 64 * h.steps + 2 * h.learned) throw new Error('net.bin is not whole');
  const T = e.place(64 * h.steps + 4 * h.need + 16 + 4 * h.tmp + 64), M = T + 64 * h.steps; if (!T) throw new Error('not enough memory'); const B = new Uint8Array(e.memory.buffer), F = new Float32Array(e.memory.buffer); // (everything has its place now: the memory doesn't grow any more)
  B.set(b.subarray(at, at + 64 * h.steps), T); for (let i = 0, o = at + 64 * h.steps; i < h.learned; i++) F[M / 4 + i] = half(b.readUInt16LE(o + 2 * i));
  const P = []; for (let s = 8; s <= 128; s *= 2) { const w = Math.ceil(h.size / s); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) for (let o = 0; o < 3; o++) for (const a of [1, Math.SQRT2, Math.SQRT1_2]) { const z = 4 * s * Math.pow(2, o / 3); P.push((y + 0.5) * s, (x + 0.5) * s, z / a, z * a); } } // (the places it answers for: how far down, how far along, how high and wide)
  n = { e, F, h, T, M, tmp: M + 4 * h.need + 16, P, many: P.length / 4 };
}
const over = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w <= 0 || h <= 0 ? 0 : w * h / (a.w * a.h + b.w * b.h - w * h); };
// px: red, green, blue of a picture, w x h; sq: the square to look at, in its dots: { x, y, side } (it may reach over the edge), and turn: how many quarters the picture is turned first. least: how sure it has to be (else as in SORTS); pets: any animal together as well (is: 'pet'). Gives back [{ is, sure, x, y, w, h }], in shares of the whole picture.
function look(px, w, h, sq, least, pets) {
  if (!n) load(); const { F, M, P, h: H } = n, S = H.size, k = sq.side / S, many = Math.max(1, Math.min(4, Math.round(k))), turn = sq.turn || 0; let o = M / 4 + H.look;
  for (let v = 0; v < S; v++) for (let u = 0; u < S; u++, o += 3) { const x = turn === 1 ? v : turn === 2 ? S - 1 - u : turn === 3 ? S - 1 - v : u, y = turn === 1 ? S - 1 - u : turn === 2 ? S - 1 - v : turn === 3 ? u : v; // (several dots go into one where it gets smaller)
    let r = 0, g = 0, b = 0, c = 0; for (let j = 0; j < many; j++) { const Y = Math.floor(sq.y + (y + (j + 0.5) / many) * k); if (Y < 0 || Y >= h) continue; for (let i = 0; i < many; i++) { const X = Math.floor(sq.x + (x + (i + 0.5) / many) * k); if (X < 0 || X >= w) continue; const d = (Y * w + X) * 3; r += px[d]; g += px[d + 1]; b += px[d + 2]; c++; } }
    if (c) { F[o] = (r / c - 127) / 128; F[o + 1] = (g / c - 127) / 128; F[o + 2] = (b / c - 127) / 128; } else F[o] = F[o + 1] = F[o + 2] = 0;
  }
  n.e.see(M, n.T, H.steps, n.tmp); const s = M / 4 + H.out[0], q = M / 4 + H.out[1], l = [];
  const place = (i) => { const a = q + i * 4, ph = P[i * 4 + 2], pw = P[i * 4 + 3], hh = Math.exp(F[a + 2]) * ph, ww = Math.exp(F[a + 3]) * pw, x = F[a + 1] * pw + P[i * 4 + 1] - ww / 2, y = F[a] * ph + P[i * 4] - hh / 2; return turn === 1 ? { x: y, y: S - x - ww, w: hh, h: ww } : turn === 2 ? { x: S - x - ww, y: S - y - hh, w: ww, h: hh } : turn === 3 ? { x: S - y - hh, y: x, w: hh, h: ww } : { x, y, w: ww, h: hh }; };
  const put = (i, is, sure) => { const d = place(i); l.push({ is, sure, x: (sq.x + d.x * k) / w, y: (sq.y + d.y * k) / h, w: d.w * k / w, h: d.h * k / h }); if (is === 'pet' && sq.turn !== undefined) l[l.length - 1].i = i; };
  for (const [id, is, usual] of SORTS) { const lim = least || usual, low = Math.log(lim / (1 - lim)); for (let i = 0; i < n.many; i++) { const v = F[s + i * 90 + id]; if (v > low) put(i, is, 1 / (1 + Math.exp(-v))); } }
  if (pets) for (let i = 0; i < n.many; i++) { let no = 1; for (const id of PETS) { const v = F[s + i * 90 + id]; if (v > -4) no *= 1 - 1 / (1 + Math.exp(-v)); } if (no < 1 - (least || PET)) put(i, 'pet', 1 - no); }
  const out = best(l); for (const d of out) if (d.i !== undefined) { d.tell = tell(d.i, s, place); delete d.i; } return out;
}
// One thing is found at many places: the surest of them stays. (A ute is a car and a truck at once: the surer one.)
function best(l) { const out = [], sort = (x) => (x.is === 'truck' ? 'car' : x.is === 'cat' ? 'dog' : x.is === 'board' ? 'bike' : x.is); for (const a of l.sort((p, q) => q.sure - p.sure)) if (!out.some((b) => sort(a) === sort(b) && (over(a, b) > 0.45 || inside(a, b) > 0.8))) out.push(a); return out; }
const cut = (d) => { const x = Math.max(0, d.x), y = Math.max(0, d.y); return { x, y, w: Math.max(0.001, Math.min(1, d.x + d.w) - x), h: Math.max(0.001, Math.min(1, d.y + d.h) - y) }; }; // (only what is in the picture of it)
const inside = (p, q) => { const a = cut(p), b = cut(q), w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w <= 0 || h <= 0 ? 0 : w * h / Math.min(a.w * a.h, b.w * b.h); };
module.exports = { load, look, best, over };

if (require.main === module) {
  try { require('os').setPriority(0, 10); } catch (e) { /* not allowed here: fine */ }
  // turn: who goes first (core/eye.js). What can wait stands still while something more urgent is looked at, and says that it does.
  let held = 0; const turns = []; const scene = require('./scene'), see = (id, turn) => { let said = Date.now(); return async (p, squares, least, pets) => { const l = []; for (const q of squares) { const from = Date.now(); while (turns.some((t) => t < turn) || (turn > 1 && held > Date.now())) { await new Promise((ok) => setTimeout(ok, 20)); if (Date.now() - said > 2000) { said = Date.now(); process.send({ id, on: 1 }); } } if (Date.now() - from > 50) process.send({ id, on: 1, still: Date.now() - from }); l.push(...look(p.px, p.w, p.h, q, least, pets)); if (Date.now() - said > 2000) { said = Date.now(); process.send({ id, on: 1 }); } await new Promise((ok) => setImmediate(ok)); } return best(l); }; }; // (one square at a time: something that goes past right now gets in between)
  process.on('message', async (m) => { if (m.hold !== undefined) { held = Date.now() + m.hold; return; } const turn = m.turn || 0; turns.push(turn); try { process.send({ id: m.id, got: await scene[['vehicles', 'stands', 'peek', 'which', 'faint'].includes(m.what) ? m.what : 'recording'](see(m.id, turn), m.a) }); } catch (e) { process.send({ id: m.id, error: e.message }); } finally { turns.splice(turns.indexOf(turn), 1); } });
  process.on('disconnect', () => process.exit(0)); try { load(); process.send({ ready: true }); } catch (e) { process.send({ error: e.message }); process.exit(1); }
}
