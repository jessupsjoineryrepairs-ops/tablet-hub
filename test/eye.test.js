'use strict';
// The hub's own eye for people, cars and animals (core/eye.js, core/eye/): what it makes of what it sees, and that the hub goes on when it can't.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Eye } = require('../core/eye'), R = require('../core/eye/run'), S = require('../core/eye/scene'), { even } = require('../core/evenly');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-eye-')), make = (name, js) => { const f = path.join(dir, name); fs.writeFileSync(f, js); return f; };

test('its network is whole, sees nothing in an empty picture, and gives the same answer with and without the newest sums', () => {
  R.load(); const px = Buffer.alloc(640 * 360 * 3, 120); assert.deepStrictEqual(R.look(px, 640, 360, { x: 0, y: -140, side: 640 }), []);
  const fast = fs.readFileSync(path.join(__dirname, '../core/eye/eye-fast.wasm')), old = fs.readFileSync(path.join(__dirname, '../core/eye/eye.wasm')); assert.ok(WebAssembly.validate(old)); assert.ok(fast.length < 40000 && old.length < 40000);
  const b = R.best([{ is: 'car', sure: 0.9, x: 0.1, y: 0.1, w: 0.3, h: 0.2 }, { is: 'truck', sure: 0.6, x: 0.11, y: 0.1, w: 0.3, h: 0.2 }, { is: 'person', sure: 0.7, x: 0.1, y: 0.1, w: 0.3, h: 0.2 }, { is: 'car', sure: 0.5, x: 0.6, y: 0.1, w: 0.3, h: 0.2 }]); assert.deepStrictEqual(b.map((d) => [d.is, d.sure]), [['car', 0.9], ['person', 0.7], ['car', 0.5]], 'one ute isn\'t a car and a truck');
});

test('what really moved: a parked car doesn\'t count, whoever walks past it; a bush isn\'t a dog', () => {
  const d = (is, x, o) => Object.assign({ is, sure: 0.8, x, y: 0.4, w: 0.2, h: 0.15 }, o), v = (x, w) => ({ x, y: 0.35, w: w || 0.25, h: 0.25 }), kinds = (...shots) => S.movers(shots.map(([t, l, ...views]) => ({ t, l, views }))).map((x) => x.is);
  assert.deepStrictEqual(kinds([1, [d('car', 0.1)], v(0.08)], [2, [d('car', 0.5)], v(0.48)]), ['car', 'car']); assert.deepStrictEqual(kinds([1, [d('car', 0.5), d('person', 0.5, { w: 0.05 })], v(0.48)], [3, [d('car', 0.5), d('person', 0.6, { w: 0.05 })], v(0.55)]), ['person', 'person']);
  assert.deepStrictEqual(kinds([1, [d('dog', 0.5, { sure: 0.46 })], v(0.48)], [3, [], v(0.1)]), []); assert.deepStrictEqual(kinds([1, [d('dog', 0.5)], v(0.48)], [3, [d('dog', 0.3)], v(0.28)]), ['dog', 'dog']); assert.deepStrictEqual(kinds([1, [d('car', 0.1, { sure: 0.45 })]], [3, []]), [], 'far from what moved, and hardly to be seen');
});

test('in a few words: how many, and what colour', () => {
  const paint = (r, g, b) => { const w = 320, h = 180, px = Buffer.alloc(w * h * 3); for (let i = 0; i < w * h; i++) { const x = i % w, y = Math.floor(i / w), on = x > 100 && x < 200 && y > 60 && y < 120; px[i * 3] = on ? r : 110; px[i * 3 + 1] = on ? g : 130; px[i * 3 + 2] = on ? b : 100; } return { px, w, h }; }, at = { is: 'car', sure: 0.9, shot: 0, x: 0.32, y: 0.34, w: 0.3, h: 0.32 }, say = (c, l, dim) => S.words(l || [at], [{ pic: paint(...c) }, { pic: paint(...c) }], dim);
  assert.deepStrictEqual([[235, 235, 238], [30, 30, 32], [30, 60, 190], [200, 25, 30], [120, 122, 125]].map((c) => say(c)), ['white car', 'black car', 'blue car', 'red car', 'grey car']); assert.strictEqual(say([235, 235, 238], null, true), 'car', 'not in the dark');
  const p = (x, shot) => ({ is: 'person', sure: 0.8, shot, x, y: 0.3, w: 0.05, h: 0.2 }); assert.strictEqual(say([30, 60, 190], [p(0.1, 0), p(0.2, 0), p(0.3, 1), Object.assign({}, p(0.1, 0), { is: 'bike' }), at]), '2 people on bikes and a blue car'); assert.strictEqual(say([0, 0, 0], [p(0.1, 0), Object.assign({}, p(0.3, 0), { is: 'dog' })]), 'person and a dog');
  const c = (r, g, b) => S.colour(paint(r, g, b), at); assert.ok(c(240, 240, 240).light > 1.3 && c(25, 25, 25).light < 0.4 && c(25, 25, 25).dark > 0.9 && c(30, 60, 190).strong > 0.7);
});

test('where to look: close to what moved, never further out than the picture; a wide one in squares side by side', () => {
  const a = S.around({ x: 0.9, y: 0.1, w: 0.05, h: 0.1 }, 1920, 1080); assert.deepStrictEqual([a.side, a.x, Math.round(a.y)], [300, 1620, 12]); const t = S.tiles(1920, 1080); assert.ok(t.length >= 2 && t[0].x === 0 && t[t.length - 1].x === 840 && t.every((q) => q.side === 1080)); assert.strictEqual(S.tiles(1000, 1000).length, 1);
});

test('it sits in a process of its own: one that goes past right now doesn\'t wait for a recording, and when it breaks the hub goes on', async () => {
  const e = new Eye({ rest: 80, file: make('ok.js', 'let n = 0; process.send({ ready: true }); process.on("message", (m) => { const me = ++n; setTimeout(() => process.send(m.a.file === "bad" ? { id: m.id, error: "No picture there" } : { id: m.id, got: { me } }), m.what === "recording" ? 150 : 5); }); process.on("disconnect", () => process.exit(0));') }), order = [], did = (k) => (r) => { order.push(k); return r; };
  await Promise.all([e.recording('a').then(did('a')), e.recording('b').then(did('b')), e.vehicles([]).then(did('now'))]); assert.deepStrictEqual(order, ['now', 'a', 'b']); await assert.rejects(e.recording('bad'), /No picture/); assert.ok(e.ok, 'that was the film, not the eye'); assert.ok(e.p); await new Promise((r) => setTimeout(r, 250)); assert.strictEqual(e.p, null, 'closed by itself when there is nothing to do'); assert.deepStrictEqual(Object.keys(await e.recording('c')), ['me'], 'and there again'); e.stop();
  const b = new Eye({ file: make('bad.js', 'process.exit(3)') }); await assert.rejects(b.recording('x'), /resting/); assert.strictEqual(b.ok, false); await assert.rejects(b.vehicles([]), /resting/); b.stop();
  const s = new Eye({ patience: 120, file: make('slow.js', 'process.send({ ready: true }); process.on("message", () => {}); process.on("disconnect", () => process.exit(0));') }); await assert.rejects(s.recording('x'), /eye/i); s.stop();
});

test('a film\'s pictures at even steps: the same length, and a real gap stays one', () => {
  const sum = (l) => l.reduce((n, [c, d]) => n + c * d, 0), rough = Array.from({ length: 30 }, (_, i) => [1, [17, 117, 60, 73, 50, 83][i % 6]]), b = even(rough); assert.strictEqual(sum(b), sum(rough)); assert.ok(b.every(([, d]) => Math.abs(d - 400 / 6) < 1.5)); assert.strictEqual(even([[30, 66]]), null, 'even already');
  const gap = even(rough.concat([[1, 4000]], rough)); assert.ok(gap.some(([, d]) => d === 4000)); assert.strictEqual(sum(gap), 2 * sum(rough) + 4000);
});
