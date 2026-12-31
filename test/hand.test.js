'use strict';
// The music turned with a hand (public/hand): the page's own worker, looking at drawn hands, and what counts as a turn.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const HAND = path.join(__dirname, '..', 'public', 'hand'), { Turn, look } = require('../public/hand/turn');
const { boost, share, stepTo } = require('../public/playing');
const W = 960, H = 540;

// The worker, with its files read from disk. other: a file to swap, or false for one that is missing.
function open(other = {}) {
  return new Promise((ok, no) => {
    let last; const got = [];
    const ctx = { WebAssembly: other.plain ? Object.assign(Object.create(WebAssembly), { validate: () => false, instantiate: WebAssembly.instantiate }) : WebAssembly, Float32Array, Uint8Array, Uint16Array, Uint32Array, Math, JSON, Promise, Error, String, performance: { now: () => 0 },
      fetch: async (f) => { got.push(f); return { ok: other[f] !== false, arrayBuffer: async () => { const b = other[f] || fs.readFileSync(path.join(HAND, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } }; },
      importScripts: (f) => vm.runInContext(fs.readFileSync(path.join(HAND, f), 'utf8'), ctx),
      postMessage: (d) => { last = d; if (d.ready) ok({ got, see: (m) => { last = null; ctx.onmessage({ data: Object.assign({ w: W, h: H, show: true }, m) }); assert.ok(last && !last.error, last && last.error); return last; }, fresh: () => ctx.onmessage({ data: { fresh: true } }) }); else if (d.error) no(new Error(d.error)); } };
    ctx.self = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(HAND, 'worker.js'), 'utf8'), ctx);
  });
}
// An open hand, palm to the camera, drawn as a person would with a thick pen. own: how far it is turned, clockwise as they see it themselves; so the other way round here.
let room = null;
function drawn(o) {
  const d = new Uint8ClampedArray(W * H * 4), k = o.size / 200, a = -(o.own || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), side = o.left ? -1 : 1, bones = [];
  const at = (x, y) => [o.x + (side * x * c - y * s) * k, o.y + (side * x * s + y * c) * k], bone = (x0, y0, x1, y1, r, tone) => bones.push([at(x0, y0), at(x1, y1), r * k, tone]);
  if (o.ball) bones.push([[o.ball, 300], [o.ball, 420], 60, 0.6]);
  if (!o.empty) {
    bone(0, 20, 0, 420, 27, 0.93); for (const x of [-26, -9, 9, 26]) bone(x * 0.75, 0, x, -78, 19, 1);
    for (const [x, y, x1, y1, r] of [[-33, -80, -52, -168, 10.5], [-11, -86, -15, -192, 11], [12, -84, 20, -180, 10.5], [32, -72, 52, -142, 9], [-30, -18, -88, -88, 12]]) { bone(x, y, x1, y1, r, 1.04); if (o.back) bone(x1, y1, x1, y1, r * 0.72, 1.12); }
    if (!o.back) { // its palm: the thick of the thumb, the lines in it, and no nails
      bone(-26, 0, -14, 30, 20, 1.08); bone(26, -10, 22, 36, 15, 1.08);
      for (const [x, y, x1, y1] of [[-38, -52, 30, -46], [-34, -30, 34, -22], [-24, -34, -14, 14]]) bone(x, y, x1, y1, 2.5, 0.72);
      for (const [x, y, x1, y1] of [[-33, -80, -52, -168], [-11, -86, -15, -192], [12, -84, 20, -180], [32, -72, 52, -142]]) for (const f of [0.02, 0.36, 0.66]) { const mx = x + (x1 - x) * f, my = y + (y1 - y) * f; bone(mx - 7, my, mx + 7, my, 2, 0.76); }
    }
  }
  if (!room) { room = new Float32Array(W * H * 3); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 3) { const v = 92 + 30 * y / H + ((x * 7 + y * 13) % 11), dark = (x % 240) > 200 && y > 200 ? 1 : 0; room[i] = v - 30 * dark; room[i + 1] = v + 6 - 34 * dark; room[i + 2] = v + 14 - 40 * dark; } }
  const lit = o.lit || 1; for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { d[i] = room[j] * lit; d[i + 1] = room[j + 1] * lit; d[i + 2] = room[j + 2] * lit; d[i + 3] = 255; }
  for (const [p, q, w, tone] of bones) {
    const ux = q[0] - p[0], uy = q[1] - p[1], l = ux * ux + uy * uy;
    for (let y = Math.max(0, Math.floor(Math.min(p[1], q[1]) - w)); y < Math.min(H, Math.max(p[1], q[1]) + w); y++) for (let x = Math.max(0, Math.floor(Math.min(p[0], q[0]) - w)); x < Math.min(W, Math.max(p[0], q[0]) + w); x++) {
      const t = l ? Math.max(0, Math.min(1, ((x - p[0]) * ux + (y - p[1]) * uy) / l)) : 0, e = Math.hypot(x - p[0] - t * ux, y - p[1] - t * uy) / w; if (e >= 1) continue;
      const v = tone * (1.02 - 0.42 * e * e * e) * lit, i = 4 * (y * W + x); d[i] = 226 * v; d[i + 1] = 172 * v; d[i + 2] = 146 * v;
    }
  }
  return d;
}
// The music, as the page moves it (hands.js): how far it is from where it started, and the furthest it has been.
function knob() { let was = 0, first = 0; const k = { level: 0, most: 0, hear: (x) => { if (x.back) k.level = x.back === 2 ? first : was; if (x.begin === 2) first = k.level; k.level += x.move; if (x.mark) was = k.level; k.most = Math.max(k.most, k.level); } }; return k; }
// Plays a film at so many ms a picture. how(seconds) -> how the hand is held. Gives where the music ends up, and when the dial was there.
function play(e, how, secs, ms = 125) {
  const r = { level: 0, most: 0, ready: null, did: {} }, k = knob();
  for (let t = 0; t < secs * 1000; t += ms) {
    const x = e.see({ dots: drawn(how(t / 1000)), t: 5000 + t }); r.did[x.did] = (r.did[x.did] || 0) + 1;
    if (x.on && r.ready === null) r.ready = t / 1000; k.hear(x);
  }
  r.level = Math.round(k.level); r.most = Math.round(k.most);
  return r;
}
const ease = (t, a, b) => (t < a ? 0 : t > b ? 1 : (1 - Math.cos(Math.PI * (t - a) / (b - a))) / 2);
const turned = (own, o) => (t) => Object.assign({ size: 170, x: 480, y: 330 + 600 * (1 - ease(t, 0.3, 0.8)) }, o, { own: own * ease(t, 2, 2.5) });

test('a hand turned clockwise, as its owner sees it, is louder, and anticlockwise softer: left and right, near and further away, and in the evening', async () => {
  for (const left of [false, true]) for (const own of [42, -42]) {
    const r = play(await open(), turned(own, { left }), 5), way = (left ? 'left ' : 'right ') + own;
    assert.ok(r.ready > 0.3 && r.ready < 1.3, way + ': a hand held up is seen before it turns: ' + r.ready);
    const l = r.level * Math.sign(own); assert.ok(l >= 15 && l <= 32, way + ': ' + JSON.stringify(r));
  }
  for (const left of [false, true]) { const q = play(await open({ plain: true }), turned(42, { left }), 3); assert.ok(q.ready > 0.3 && q.ready < 1.3 && q.level >= 15, 'with the other set of sums, that rounds a little differently: ' + JSON.stringify(q)); }
  let r = play(await open(), turned(42, { size: 140, x: 700, lit: 0.4 }), 5); assert.ok(r.level >= 12, 'further away, to the side, in a dark room: ' + JSON.stringify(r));
  r = play(await open(), turned(-42, {}), 5, 250); assert.ok(r.level <= -12, 'four pictures a second: ' + JSON.stringify(r));
});

test('it answers quickly: a hand that comes up, is still for a moment and is turned, and one that is up already when the camera comes on', async () => {
  for (const left of [false, true]) for (const own of [42, -42]) {
    const e = await open(); let dial = null, first = null, t = 0; // (up at 0.8 s, turned from 1.4 to 1.7 s; 45 ms for a look, then as long as the worker itself says)
    while (t < 2500 && first === null) {
      const s = t / 1000, r = e.see({ dots: drawn({ left, size: 170, x: 480, y: 330 + 600 * (1 - ease(s, 0.35, 0.8)), own: own * ease(s, 1.4, 1.7) }), t: 5000 + t });
      if (r.on && dial === null) dial = t; if (r.move) { assert.strictEqual(Math.sign(r.move), Math.sign(own)); first = t; } t += (r.did === 'still' ? 10 : r.did === 'looked' ? 80 : 45) + r.wait;
    }
    assert.ok(dial !== null && dial < 1450, own + ' ' + left + ' dial ' + dial); assert.ok(first !== null && first < 1720, own + ' ' + left + ' the music moves at ' + first);
  }
  const e = await open(), dots = drawn({ size: 170, x: 480, y: 330 }); e.fresh(); let r; for (let t = 0; t < 900 && !(r && r.on); t += 100) r = e.see({ dots, t: 5000 + t }); assert.ok(r.on, 'nothing moved, and still it was seen');
});

test('people about in the room: after a while it looks less often', async () => {
  const e = await open(); let r, many = 0; for (let t = 0; t < 6000; t += 100) { r = e.see({ dots: drawn({ empty: true, lit: 1, ball: 200 + t / 10 }), t: 5000 + t }); if (r.did === 'looked') many = Math.max(many, r.wait); if (t < 1000 && r.did === 'looked') assert.ok(r.wait <= 20); }
  assert.ok(many >= 220);
});

test('waving, walking past, letting the arm drop and a hand that only rests there leave the music alone', async () => {
  const none = (r, what, most) => assert.ok(Math.abs(r.level) < (most || 3) && r.most <= 43, what + ': ' + JSON.stringify(r)), gone = (t, s) => (t > s ? { empty: true } : null), up = (t) => 330 + 600 * (1 - ease(t, 0.3, 0.8));
  none(play(await open(), (t) => gone(t, 4) || ({ size: 170, x: 480 + 50 * Math.sin(12 * t), y: up(t), own: 30 * Math.sin(12 * t) }), 6, 70), 'waving');
  none(play(await open(), (t) => ({ size: 170, x: -100 + 280 * t, y: 330, own: 15 * Math.sin(6 * t) }), 5), 'walking past');
  none(play(await open(), (t) => ({ size: 170, x: 480, y: up(t), own: 120 * ease(t, 2, 2.6) }), 5), 'the arm drops sideways', 7);
  for (const s of [0.02, 0.05]) none(play(await open(), (t) => ({ size: 170, x: 480, y: up(t + s), own: 120 * ease(t + s, 2, 2.6) }), 4, 125), 'the arm drops sideways, seen a little earlier', 7); // (it was then left at 55 louder. A few hundredths nobody hears)
  const near = play(await open(), (t) => ({ size: 700, x: 480, y: 480 + 600 * (1 - ease(t, 0.3, 0.8)), own: 40 * ease(t, 2, 2.5) }), 4); assert.ok(near.level === 0 && near.ready === null, 'a hand right at the tablet, busy with it: ' + JSON.stringify(near));
  none(play(await open(), (t) => ({ size: 170, x: 480, y: up(t), own: 12 }), 5), 'held up and not turned');
});

test('it is a knob: twisted back, the music comes back with it at once, every time; where the hand is taken away, it stays', async () => {
  const up = (t) => 330 + 600 * (1 - ease(t, 0.3, 0.8)), at = async (how, secs) => play(await open(), how, secs, 70).level;
  for (const way of [1, -1]) {
    const turn = (t) => way * 42 * ease(t, 1.2, 1.6), hand = (t, less) => ({ size: 170, x: 480, y: up(t), own: turn(t) - way * less }), once = await at((t) => hand(t, 0), 2.2);
    assert.ok(once * way >= 18, 'turned: ' + once);
    const stays = await at((t) => hand(t, 0), 5); assert.ok(Math.abs(stays - once) <= 2, 'held there, it doesn\'t creep: ' + once + ' ' + stays);
    // "I went to twist it back and it didn't do anything" (31 December 2026)
    const half = await at((t) => hand(t, 20 * ease(t, 1.7, 1.9)), 2.1); assert.ok(half * way <= once * way - 12 && half * way > 2, 'halfway back: ' + once + ' ' + half);
    const back = await at((t) => hand(t, 42 * ease(t, 1.7, 2.1)), 2.4); assert.ok(Math.abs(back) <= 4, 'all the way back: ' + once + ' ' + back);
    const past = await at((t) => hand(t, 84 * ease(t, 1.7, 2.3)), 2.6); assert.ok(Math.abs(past + once) <= 6, 'and on to the other side: ' + once + ' ' + past);
    const twice = await at((t) => hand(t, 42 * ease(t, 1.9, 2.3) - 42 * ease(t, 2.6, 3)), 3.5); assert.ok(Math.abs(twice - once) <= 4, 'turned twice, the same place: ' + once + ' ' + twice);
    const down = await at((t) => Object.assign(hand(t, 0), { y: up(t) + 700 * ease(t, 1.7, 2.1) }), 4); assert.ok(Math.abs(down - once) <= 3, 'taken away: ' + once + ' ' + down);
  }
});

test('an empty room costs next to nothing: only the tiny pictures are compared, also when a lamp goes on', async () => {
  const r = play(await open(), (t) => ({ empty: true, lit: t > 1.5 ? 1.25 : 1 }), 3);
  assert.deepStrictEqual(Object.keys(r.did), ['still'], JSON.stringify(r.did));
});

test('both sets of sums give the same answer, and a file that is missing or cut short is said, not guessed', async () => {
  const dots = drawn({ size: 170, x: 480, y: 330 }), slow = fs.readFileSync(path.join(HAND, 'hand.wasm')), joints = [];
  for (const other of [{}, { 'hand-fast.wasm': Buffer.from([0, 1, 2, 3]) }]) {
    const e = await open(other); assert.strictEqual(e.got.includes('hand.wasm'), !!other['hand-fast.wasm'] || !WebAssembly.validate(fs.readFileSync(path.join(HAND, 'hand-fast.wasm')))); // (Node 20 doesn't know the fast sums) assert.ok(slow.length > 1000);
    e.see({ dots: drawn({ empty: true }), t: 0 }); let r; for (let t = 125; t < 2000 && !(r && r.did === 'hand'); t += 125) r = e.see({ dots, t }); assert.strictEqual(r.did, 'hand'); joints.push(r.sight);
  }
  joints[0].forEach((p, i) => assert.ok(Math.hypot(p[0] - joints[1][i][0], p[1] - joints[1][i][1]) < 0.5));
  await assert.rejects(open({ 'net.bin': false }), /net\.bin is missing/);
  await assert.rejects(open({ 'net.bin': fs.readFileSync(path.join(HAND, 'net.bin')).subarray(0, 100000) }), /not whole/);
});

test('what counts as a turn', () => {
  // Joints of an open hand, turned own degrees clockwise as its owner sees it (so the other way round in the camera's picture).
  const hand = (own, o = {}) => { const a = -own * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), at = (x, y) => [480 + (o.x || 0) + x * c - y * s, 300 + (o.y || 0) + x * s + y * c], p = [at(0, 0)];
    for (let f = 0; f < 5; f++) for (let j = 1; j < 5; j++) { const fold = o.fist && f && j > 2; p.push(at((f - 2.5) * 22 * (o.edge ? 0.2 : 1), fold ? -70 : f ? -80 - 28 * (j - 1) : -30 * j)); } return look(p, 960, 540); };
  assert.ok(Math.abs(hand(30).turn - 30) < 2 && Math.abs(hand(-30).turn + 30) < 2);
  const run = (f, secs, ms = 50) => { const k = new Turn(), v = knob(); let on = false; for (let t = 0; t <= secs * 1000; t += ms) { const r = k.see(f(t / 1000), 1000 + t); if (r.on) on = true; v.hear(r); } return [Math.round(v.level), Math.round(v.most), on]; };
  const to = (own, a = 1, b = 1.4) => (t) => hand(own * ease(t, a, b));
  // It goes along with the hand, look by look: a new place for every new angle.
  { const k = new Turn(), v = knob(), seen = []; for (let t = 0; t <= 1500; t += 50) { v.hear(k.see(to(50)(t / 1000), 1000 + t)); if (t >= 1100 && t <= 1350) seen.push(v.level); } seen.reduce((a, b) => { assert.ok(b > a, 'every look: ' + seen); return b; }); }
  const some = run(to(35), 1.6), far = run(to(60), 1.6), softer = run(to(-60), 1.6); assert.ok(some[0] >= 12 && far[0] > some[0] + 8, 'further round is louder: ' + some + ' ' + far); assert.ok(Math.abs(softer[0] + far[0]) <= 3, softer + ' ' + far);
  assert.ok(Math.abs(run(to(40), 4)[0] - run(to(40), 1.8)[0]) <= 1, 'where it stops, the music stops'); assert.ok(run(to(68), 4)[0] > run(to(68), 1.8)[0] + 12, 'held very far round it goes on');
  // One twist is about half of it; up and down again and again, however fast, it is where the hand is, with nothing lost, nothing put back and no wait.
  assert.ok(run(to(65), 2)[0] >= 42, 'one twist: ' + run(to(65), 2));
  for (const w of [1, -1]) for (const f of [0.3, 0.5, 0.8, 1.2, 1.6]) {
    const k = new Turn(), at = []; let sum = 0; for (let t = 0; t < 6000; t += 50) { const q = t / 1000, own = q < 1 ? 0 : 20 * (1 - Math.cos(2 * Math.PI * f * (q - 1))), m = k.see(hand(w * own), 1000 + t); assert.ok(!m.back, 'nothing is put back'); sum += m.move * w; at.push([own, sum]); }
    const late = at.slice(40), top = late.filter((x) => x[0] > 39), low = late.filter((x) => x[0] < 1); assert.ok(top.length && low.length && top.every((x) => x[1] > 15) && low.every((x) => x[1] < 3), f + ' times a second: ' + JSON.stringify([top, low]));
  }
  { // at the top of the scale and twisted further: back is back from the first degrees on (hands.js stops at 100)
    const k = new Turn(); let v = 70, top = 0, first = null; for (let t = 0; t < 3000; t += 50) { const q = t / 1000; v = Math.max(0, Math.min(100, v + k.see(hand(60 * ease(q, 1, 1.5) - 40 * ease(q, 1.9, 2.3)), 1000 + t).move)); top = Math.max(top, v); if (q > 1.9 && first === null && v < 97) first = t; }
    assert.ok(top === 100 && first <= 2150 && v < 72, JSON.stringify([top, first, v]));
  }
  { // out of sight for a moment while it is turned: it goes on from there, without a jump
    const k = new Turn(); let sum = 0, on = true; for (let t = 0; t < 3500; t += 50) { const q = t / 1000, m = k.see(q > 1.7 && q < 2.6 ? null : hand(40 * ease(q, 1, 1.4) - 30 * ease(q, 2.8, 3.1)), 1000 + t); if (q > 1) on = on && m.on; sum += m.move; if (q > 2.6 && q < 2.8) assert.ok(sum > 15); }
    assert.ok(on && sum < 4, on + ' ' + sum);
  }
  // "There has to be an actual hand in front of the camera" (31 December 2026): hands that are busy, move about, are bent or hang never bring up the dial.
  const never = (f, secs, what) => { const k = new Turn(); for (let t = 0; t < secs * 1000; t += 50) { const m = k.see(f(t / 1000), 1000 + t); assert.ok(!m.on && !m.move, what); } };
  never((t) => hand(30 * Math.sin(5 * t), { x: 60 * Math.sin(5 * t) }), 6, 'waving from the start'); never((t) => hand(20 * Math.sin(2.3 * t), { x: 180 * Math.sin(1.7 * t), y: 90 * Math.sin(2.9 * t) }), 8, 'talking with the hands');
  never((t) => hand(170 + 5 * Math.sin(t)), 5, 'hanging down'); never((t) => hand(80), 5, 'lying on its side'); never((t) => Object.assign(hand(0), { sure: 0.65 }), 5, 'something that may be a hand'); never((t) => Object.assign(hand(0), { near: 0.05, tall: 0.1 }), 5, 'at the other end of the room');
  never((t) => (Math.floor(t * 5) % 2 ? null : Object.assign(hand(0), { sure: 0.85 })), 5, 'now and then something that looks like one');
  for (const w of [1, -1]) { const v = run((t) => { const c = t < 1 ? 0 : w * 2 * Math.PI * 0.8 * (t - 1); return hand(10 * Math.sin(c), { x: -45 * Math.sin(c), y: -45 * Math.cos(c) }); }, 4)[0] * w; assert.ok(v >= 25, 'circles: ' + v); }
  // "It's quite sensitive, I just moved a tiny bit and it moves" (31 December 2026)
  assert.strictEqual(run(to(9), 6)[0], 0, 'a tiny bit is nothing'); assert.ok(run(to(20), 6)[0] <= 7, 'a little way is a little: ' + run(to(20), 6));
  { // "Make it more quicker and more responsive" (31 December 2026): turned briskly, the music goes within a sixth of a second, and it doesn't overshoot; held still again, however unsteady, it stays
    for (const w of [1, -1]) { const k = new Turn(); let sum = 0, first = null, most = 0; for (let t = 0; t < 3000; t += 50) { sum += k.see(hand(w * 50 * ease(t / 1000, 1, 1.45) + (t % 100 ? 0.8 : -0.8)), 1000 + t).move * w; if (first === null && sum > 1) first = t - 1000; most = Math.max(most, sum); } assert.ok(first !== null && first <= 170, 'the music moves after ' + first); assert.ok(most - sum <= 3 && sum >= 25, 'no further than the hand went: ' + most + ' ' + sum); }
  }
  { // "Fingers need to be all together at the moment. Can you make them spaced out": together or spread wide, both are an open hand
    const fan = (own, wide) => { const a = -own * Math.PI / 180, turnp = (x, y) => [480 + x * Math.cos(a) - y * Math.sin(a), 300 + x * Math.sin(a) + y * Math.cos(a)], p = [turnp(0, 0)]; for (let f = 0; f < 5; f++) for (let j = 1; j < 5; j++) { const w = (f - 2.5) * wide / 1.5 * Math.PI / 180, r = 28 * (j - 1); p.push(f ? turnp((f - 2.5) * 22 + r * Math.sin(w), -80 - r * Math.cos(w)) : turnp(-30 - 18 * j, -14 * j)); } return look(p, 960, 540); };
    for (const wide of [0, 15, 30, 45]) { const r = run((t) => fan(45 * ease(t, 1, 1.5), wide), 2); assert.ok(r[2] && r[0] >= 15, wide + ' degrees apart: ' + r); }
  }
  { // "When I stick my hand up it needs to come up straight away" (31 December 2026): it comes up, stops, and there the dial is; one that swings to and fro is not it
    const k = new Turn(); let on = null; for (let t = 0; t < 1500 && on === null; t += 60) if (k.see(hand(15 * (1 - ease(t / 1000, 0, 0.4)), { y: 300 * (1 - ease(t / 1000, 0, 0.4)) }), 1000 + t).on) on = t; assert.ok(on !== null && on <= 480, 'the dial after ' + on);
  }
  { // "It has to be like right there" (31 December 2026): it is there while the hand still comes up, and the music waits until the hand has stopped, also when it comes up askew
    const k = new Turn(); let on = null, moved = 0; for (let t = 0; t < 1500; t += 60) { const r = k.see(hand(20 * (1 - ease(t / 1000, 0, 0.5)), { y: 260 * (1 - ease(t / 1000, 0, 0.5)) }), 1000 + t); if (r.on && on === null) on = t; moved += Math.abs(r.move); } assert.ok(on !== null && on < 500, 'there before it has stopped: ' + on); assert.strictEqual(moved, 0);
  }
  // "When I remove my hand it says it's at something and then it goes to something else": the hand goes, whichever way it goes, and the music is what it was when the hand was last held still.
  for (const w of [1, -1]) for (const [how, gone] of [['down', (q) => hand(w * 45, { y: 900 * q })], ['turning back', (q) => hand(w * (45 - 25 * q), { y: 300 * q })], ['falling over', (q) => hand(w * (45 + 75 * q))], ['falling back', (q) => hand(w * (45 - 130 * q), { y: 200 * q })], ['closed', (q) => hand(w * 45, { fist: true })]]) {
    const v = run((t) => (t < 2 ? hand(w * 45 * ease(t, 1, 1.4)) : t < 2.3 ? gone(ease(t, 2, 2.3)) : null), 4)[0], set = run((t) => hand(w * 45 * ease(t, 1, 1.4)), 2)[0]; assert.ok(Math.abs(v - set) <= 2, how + ': ' + set + ' became ' + v);
  }
  assert.deepStrictEqual(run((t) => hand(5 * Math.sin(3 * t)), 5), [0, 0, true], 'a hand is never quite still');
  assert.deepStrictEqual(run((t) => hand(t < 0.15 ? 15 : 0), 3), [0, 0, true], 'coming up askew and put upright is no turn');
  // "It's not working" (31 December 2026): somebody who tries it turns clockwise and then the other way, and that was put back as if it were waving.
  for (const a of [40, 60]) {
    const way = run((t) => hand(a * (ease(t, 1, 1.5) - ease(t, 2, 2.5))), 3)[0], both = run((t) => hand(a * (ease(t, 1, 1.5) - 2 * ease(t, 1.9, 2.7))), 4.5);
    assert.ok(Math.abs(way) <= 4, a + ' clockwise and back: ' + way); assert.ok(both[1] >= 17 && both[0] <= -17, a + ' and then well the other way, which is softer: ' + both);
  }
  { const big = run(to(95, 1, 1.7), 2.4)[0]; assert.ok(big >= 25, 'as far round as an arm goes: ' + big); }
  assert.ok(run((t) => hand(-28 + 60 * ease(t, 1, 1.5)), 2)[0] >= 12, 'held askew to begin with');
  for (const f of [1.8, 2.4]) for (const a of [20, 32, 45]) { const w = run((t) => (t > 4 ? null : hand(t < 0.6 ? 0 : a * Math.sin(2 * Math.PI * f * (t - 0.6)))), 6); assert.ok(Math.abs(w[0]) < 2 && w[1] <= 50, 'waving ' + f + ' times a second, ' + a + ' degrees: put back ' + w); }
  { const w = run((t) => (t < 1 ? hand(0) : t < 1.4 ? hand(40 * ease(t, 1, 1.4)) : null), 3); assert.ok(w[0] >= 18, 'taken away as soon as it was turned: it stays: ' + w); }
  { const w = run((t) => hand(120 * ease(t, 1, 1.6)), 3); assert.ok(w[1] > 5 && w[0] === 0, 'the arm goes down: ' + w); }
  assert.deepStrictEqual(run(() => hand(45), 3), [0, 0, false], 'it has to start upright');
  assert.deepStrictEqual(run((t) => hand(t < 1 ? 0 : 40, { fist: true }), 3), [0, 0, false], 'a fist'); assert.deepStrictEqual(run((t) => hand(t < 1 ? 0 : 40, { edge: true }), 3), [0, 0, false], 'the edge of a hand');
  assert.deepStrictEqual(run((t) => (t < 1 ? hand(0) : null), 3).slice(0, 2), [0, 0], 'gone');
  assert.strictEqual(run((t) => (t < 1 ? hand(0) : hand(40, { x: 900 * (t % 0.4) })), 3)[0], 0, 'on the move');
});

test('a pip is made louder while the music is turned down, as far as it can be, and nothing else is', () => {
  assert.strictEqual(boost({ all: 40, at: 40 }), 1); assert.strictEqual(boost({ all: 40, at: 80 }), 1); assert.ok(share({ all: 40, at: 80 }) < 1);
  assert.ok(boost({ all: 60, at: 47 }) > 1.5); assert.strictEqual(boost({ all: 100, at: 7 }), 4); assert.strictEqual(boost({ all: 60, at: 0 }), 1);
});
// "Someone was having a drink about 1.5 metres away, and it picks up the volume. You need to make sure it's a palm in front of it" (31 December 2026)
test('only a palm, and only near: somebody further off in the room is nothing, nor is the back of a hand', async () => {
  const r = play(await open(), turned(42, { size: 72 }), 4); assert.ok(r.ready === null && r.level === 0 && r.did.hand > 5, 'seen, but too far: ' + JSON.stringify(r));
  const real = { open: true, real: true, flat: true, inside: true, some: true, turn: 0, size: 100, x: 400, y: 300, near: 0.2, tall: 0.42, sure: 0.99 }, dial = (o) => { const k = new Turn(); let on = false; for (let t = 0; t < 1500; t += 60) on = k.see(Object.assign({}, real, o), 1000 + t).on || on; return on; };
  assert.ok(dial({ palm: 3 })); assert.ok(!dial({ palm: -3 }), 'the back of it'); assert.ok(!dial({ palm: 3, near: 0.07, tall: 0.14 }), 'about 1.5 metres off'); assert.ok(!dial({ palm: 3, sure: 0.75 }));
  const w = fs.readFileSync(path.join(HAND, 'worker.js'), 'utf8'); assert.ok(/palmy = s\.palm/.test(w)); const e = await open(); e.fresh(); let n = 0; for (let t = 0; t < 1000; t += 100) if (e.see({ dots: drawn({ size: 170, x: 480, y: 330 }), t: 5000 + t }).on) n++; assert.ok(n >= 6, 'a palm: ' + n);
});
// "The hand gauge is pretty fine, but then the volume's glitchy" (31 December 2026)
test('the loudness goes step by step to where the hand is, never to and fro on the edge between two, and all the way to nothing and to full', () => {
  for (const step of [100 / 15, 100 / 25, 2]) {
    const go = (at, want) => { const l = []; for (let n = 0; n < 200; n++) { const to = stepTo(at, want, step); if (to === null) break; l.push(Math.round((to - at) / step * 100) / 100); at = to; } return { at, l }; };
    const a = go(40 - 40 % step, 83); assert.ok(a.l.every((d) => d === 1) && Math.abs(a.at - 83) <= 0.63 * step, JSON.stringify(a)); assert.ok(go(80 - 80 % step, 20).l.every((d) => d === -1)); assert.strictEqual(go(5 * step, 0).at, 0); assert.ok(go(50 - 50 % step, 100).at > 99.5);
    let at = 6 * step, moves = 0; for (let n = 0; n < 40; n++) { const to = stepTo(at, 6.5 * step + (n % 2 ? 0.1 : -0.1) * step, step); if (to !== null) { at = to; moves++; } } assert.ok(moves <= 1, 'a trembling hand: ' + moves);
  }
});
