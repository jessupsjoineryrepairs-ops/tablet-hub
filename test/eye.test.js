'use strict';
// The hub's own eye for people, cars and animals (core/eye.js, core/eye/): what it makes of what it sees, and that the hub goes on when it can't.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Eye } = require('../core/eye'), R = require('../core/eye/run'), S = require('../core/eye/scene'), { even, sound } = require('../core/evenly');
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
  // A long recording on a busy tablet: as long as it says it's at work it isn't stuck, but not for ever.
  const w = make('work.js', 'process.send({ ready: true }); process.on("message", (m) => { let n = 0; setInterval(() => { process.send(++n > 8 && m.a.file === "long" ? { id: m.id, got: 7 } : { id: m.id, on: 1 }); }, 50); }); process.on("disconnect", () => process.exit(0));'), l = new Eye({ patience: 200, most: 1500, file: w }); assert.strictEqual(await l.recording('long'), 7); const t0 = Date.now(); await assert.rejects(l.recording('ever'), /eye/i); assert.ok(Date.now() - t0 > 1000); l.stop();
});

test('a van that stays where it is, though what is drawn round it jumps about; somebody in front of it changes nothing', () => {
  const pic = (x, man) => { const w = 320, h = 180, px = Buffer.alloc(w * h * 3); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let c = 90 + ((i * 7 + j * 3) % 11); if (i >= x && i < x + 130 && j > 50 && j < 140) c = (i - x) % 26 < 9 || j > 120 ? 40 : 220; if (man && i > x + 20 && i < x + 45 && j > 60 && j < 160) c = 120 + (j % 9) * 8; px.fill(c, (j * w + i) * 3, (j * w + i) * 3 + 3); } return { px, w, h }; };
  const box = (x, y) => ({ is: 'car', sure: 0.77, x: x / 320, y: 0.28 + (y || 0), w: 0.41, h: 0.5 }), g = { x: 0, y: 0 }; assert.ok(S.stays(pic(100), pic(100, true), box(100), g)); assert.ok(!S.stays(pic(100), pic(150), box(100), g)); assert.ok(!S.stays(pic(20), pic(260), box(20), g));
  const a = S.movers([{ t: 1, l: [box(100)], views: [], pic: pic(100) }, { t: 5, l: [box(100, 0.08)], views: [], pic: pic(100, true) }]); assert.deepStrictEqual([a.length, a.parked], [0, true]); const b = S.movers([{ t: 1, l: [box(20)], views: [], pic: pic(20) }, { t: 5, l: [box(160)], views: [], pic: pic(160) }]); assert.deepStrictEqual([b.length, b.parked], [2, false]);
});

// "These should not be under cars, these are people, these cars are not moving" (2 January 2027)
test('a car only counts when it\'s seen to go: not one that somebody hides, nor one in another light; but one that is there and then gone', () => {
  const pic = (x, o) => { const w = 320, h = 180, px = Buffer.alloc(w * h * 3), k = Object.assign({ light: 1, man: null }, o); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let c = 60 + ((i * 7 + j * 3) % 11) + ((i >> 4) + (j >> 4)) % 2 * 40; if (x !== null && i >= x && i < x + 130 && j > 50 && j < 140) c = (i - x) % 26 < 9 || j > 120 ? 40 : 200; if (k.man !== null && i > k.man && i < k.man + 70 && j > 30) c = 100 + (j % 9) * 8 + (i % 5) * 9; px.fill(Math.min(255, c * k.light), (j * w + i) * 3, (j * w + i) * 3 + 3); } return { px, w, h }; };
  const car = (x, w, y) => ({ is: 'car', sure: 0.77, x: x / 320, y: y || 0.28, w: w || 0.41, h: 0.5 }), man = (x) => ({ is: 'person', sure: 0.9, x: x / 320, y: 0.16, w: 0.22, h: 0.84 }), all = { x: 0, y: 0, w: 1, h: 1 }, go = (...l) => { const r = S.movers(l.map(([t, seen, p, ...views]) => ({ t, l: seen, pic: p, views }))); return [[...new Set(r.map((d) => d.is))].join('+'), r.parked]; };
  assert.deepStrictEqual(go([1, [car(100), man(190)], pic(100, { man: 190 }), all], [5, [man(110)], pic(100, { man: 110 }), all]), ['person', true], 'hidden for the most part a moment later');
  assert.deepStrictEqual(go([1, [car(100)], pic(100), all], [5, [car(104, 0.62, 0.05), man(110)], pic(100, { man: 110, light: 0.6 }), all]), ['person', true], 'darker, and what is drawn round it is larger');
  assert.deepStrictEqual(go([1, [car(100), man(190)], pic(100, { man: 190 }), all]), ['person', true], 'seen once, and nothing says that it went');
  assert.deepStrictEqual(go([1, [car(100), man(0)], pic(100, { man: 0 }), all], [5, [man(0)], pic(null, { man: 0 }), all]), ['car+person', false]); assert.deepStrictEqual(go([1, [car(10)], pic(10), all], [2, [car(170)], pic(170), all]), ['car', false]);
});

// "Make sure it's picking up the right object" (2 January 2027)
test('a cat or a dog, small and running: it counts when it\'s there at two moments in the same size; an insect, a branch or somebody small doesn\'t', async () => {
  const { animals } = require('../core/eye/animal'), T = { around: S.around, frame: async (f, t) => ({ w: 1000, h: 500, t }) }, box = (x, y, w, h) => ({ x, y, w, h });
  // seen: at which moment what is to be seen: [is, sure from close by, sure from further away, its place]
  const go = async (seen, o) => { const at = (t) => seen.filter((e) => Math.abs(e[0] - t) < 0.05), shots = seen.filter((e) => !e[5]).map((e) => ({ t: e[0], pic: { w: 1000, h: 500, t: e[0] }, views: [box(e[4].x - 0.02, e[4].y - 0.02, e[4].w + 0.04, e[4].h + 0.04)], pets: [Object.assign({ is: 'pet', sure: e[2] }, e[4])] })).filter((e, i, l) => l.findIndex((q) => q.t === e.t) === i); let looks = 0;
    const r = await animals(T, async (p, [q], least, pets) => { looks++; assert.ok(least <= 0.2 && pets); return at(p.t).map((e) => Object.assign({ is: e[1], sure: q.side > 400 ? e[3] : e[2] }, e[4])); }, 'film', shots, 9); return o ? looks : [r.length, ...new Set(r.map((d) => d.is))]; };
  assert.deepStrictEqual(await go([[1, 'pet', 0.8, 0.6, box(0.2, 0.7, 0.07, 0.12)], [2, 'pet', 0.6, 0.5, box(0.6, 0.72, 0.06, 0.13)]]), [2, 'pet'], 'it ran across'); assert.deepStrictEqual(await go([[1, 'pet', 0.8, 0.6, box(0.2, 0.7, 0.07, 0.12)], [2, 'pet', 0.6, 0.5, box(0.6, 0.72, 0.2, 0.06)]]), [0], 'another size a moment later');
  const large = (b) => [[1, 'pet', 0.85, 0.8, box(0.2, 0.3, 0.3, 0.5)], [2, 'pet', b, b, box(0.4, 0.3, 0.3, 0.5)], [3, 'pet', 0.8, 0.8, box(0.4, 0.3, 0.3, 0.5)]];
  assert.deepStrictEqual([await go(large(0.6)), await go(large(0.8))], [[0], [3, 'pet']], 'an insect is large, and plain one moment and not the next; a cat at the door is plain every time'); const cat = [1, 2].map((t) => ['pet', 'cat'].map((is) => [t, is, is === 'cat' ? 0.6 : 0.8, 0.6, box(t / 5, 0.7, 0.07, 0.12)])).flat(); assert.deepStrictEqual(await go(cat), [2, 'cat'], 'and which one, when that is plain');
  // A dog right at the doorbell (2 January 2027): not plain every time, but there at four moments. Also where nothing moved just then, in a picture that was looked at whole; not when nothing ever moved there.
  const dog = [0.8, 0.72, 0.62, 0.62].map((v, i) => [i + 1, 'pet', v, v, box(0.3 + i / 100, 0.3, 0.3, 0.5)]); assert.deepStrictEqual([await go(dog), await go(dog.slice(0, 3)), await go(dog.map((e, i) => (i ? [e[0], e[1], 0.62, 0.62, e[4]] : e)))], [[4, 'pet'], [0], [0]], 'it stays; it was gone after three; never quite plain again');
  const at = box(0.3, 0.3, 0.3, 0.5), still = (view) => animals(T, async () => [Object.assign({ is: 'pet', sure: 0.72 }, at)], 'film', [1, 3, 5, 7].map((t, i) => ({ t, all: true, pic: { w: 1000, h: 500, t }, views: i ? [] : [view], pets: [Object.assign({ is: 'pet', sure: 0.6 }, at)] })), 9); assert.deepStrictEqual([(await still(box(0.4, 0.5, 0.1, 0.1))).length, (await still(box(0.8, 0.1, 0.1, 0.1))).length], [4, 0]);
  assert.deepStrictEqual(await go([[1, 'pet', 0.6, 0.5, box(0.2, 0.7, 0.07, 0.12)], [2, 'pet', 0.6, 0.5, box(0.3, 0.7, 0.07, 0.12)]]), [0], 'never plain');
  assert.deepStrictEqual(await go([[1, 'pet', 0.8, 0.7, box(0.2, 0.7, 0.07, 0.2)], [1, 'person', 0.9, 0.8, box(0.2, 0.7, 0.07, 0.2)], [2, 'pet', 0.8, 0.7, box(0.3, 0.7, 0.07, 0.2)], [2, 'person', 0.9, 0.8, box(0.3, 0.7, 0.07, 0.2)]]), [0], 'rather somebody, far away');
  const out = [[5, 'pet', 0.8, 0.7, box(0.4, 0.7, 0.07, 0.12)], [5.4, 'pet', 0.7, 0.6, box(0.5, 0.7, 0.07, 0.12), true]]; assert.deepStrictEqual(await go(out), [1, 'pet'], 'it came out of the bushes'); assert.deepStrictEqual(await go(out.slice(0, 1)), [0], 'there for one moment only'); assert.strictEqual(await go([[1, 'pet', 0.1, 0.1, box(0.2, 0.7, 0.07, 0.12)]], true), 0, 'nothing like it: not looked at twice');
  assert.strictEqual(S.words([{ is: 'person', shot: 0 }, { is: 'pet', shot: 0 }], [{}], false), 'person and an animal');
});

test('a van that drives past on a lawn isn\'t parked because the empty lawn looks a little like it; and no bike either', async () => {
  const pic = (x, w = 320, h = 180) => { const px = Buffer.alloc(w * h * 3); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let c = 60 + ((i * 7 + j * 3) % 11) + ((i >> 4) + (j >> 4)) % 2 * 40; if (i >= x && i < x + 100 && j > 84 && j < 130) c = (i - x) % 26 < 9 ? 40 : 200; px.fill(c, (j * w + i) * 3, (j * w + i) * 3 + 3); } return { px, w, h }; };
  const van = (x) => ({ is: 'truck', sure: 0.8, x: x / 320, y: 0.28, w: 100 / 320, h: 0.5 }), still = () => ({ x: 0, y: 0 }), run = async (there) => { const shots = [{ t: 1, l: [van(10)], views: [], pic: pic(10), turn: still }, { t: 2, l: [van(200)], views: [], pic: pic(200), turn: still }], asked = [], bare = await S.emptied(async (p, sq, least) => { asked.push(least); return there; }, shots); for (const s of shots) s.bare = bare(s); return [S.movers(shots).length, asked.length]; };
  const like = S.alike(pic(10), pic(200), van(10), { x: 0, y: 0 }); assert.ok(like >= 0.3 && like < 0.8, 'the empty place looks a little like it: ' + like); assert.deepStrictEqual(await run([]), [2, 2]); assert.deepStrictEqual(await run([van(10), van(200)]), [0, 2], 'a vehicle faintly seen there after all: parked');
  const on = { is: 'bike', sure: 0.6, x: 0.3, y: 0.4, w: 0.2, h: 0.3 }, v = { x: 0.28, y: 0.38, w: 0.25, h: 0.35 }; assert.deepStrictEqual(S.movers([{ t: 1, l: [on], views: [v] }]).map((d) => d.is), ['bike']); assert.deepStrictEqual(S.movers([{ t: 1, l: [Object.assign({}, on, { sure: 0.5 })], views: [v] }]).length, 0, 'hardly a bike, and nobody on it'); assert.deepStrictEqual(S.movers([{ t: 1, l: [on, Object.assign({}, on, { is: 'car', sure: 0.73 })], views: [v] }]).filter((d) => d.is === 'bike'), []);
});

// "I want them to be on the hub like as soon as possible" (2 January 2027)
test('what is urgent goes first: a first look doesn\'t wait for a recording, and an old one stands still for a new one', async () => {
  const say = 'const turns = []; process.send({ ready: true }); process.on("message", async (m) => { turns.push(m.turn); for (let i = 0; i < 4; i++) { while (turns.some((t) => t < m.turn)) await new Promise((r) => setTimeout(r, 3)); await new Promise((r) => setTimeout(r, 15)); } turns.splice(turns.indexOf(m.turn), 1); process.send({ id: m.id, got: m.what }); }); process.on("disconnect", () => process.exit(0));', e = new Eye({ rest: 80, file: make('turns.js', say) }), order = [], did = (k) => () => order.push(k);
  const l = [e.recording('old', [], 9, false, true, [], true).then(did('old')), e.recording('old2', [], 9, false, true, [], true).then(did('old2')), e.recording('new', [], 9).then(did('new'))]; await new Promise((r) => setTimeout(r, 60)); l.push(e.peek('quick', null, 9).then(did('quick'))); await Promise.all(l); assert.deepStrictEqual(order.filter((k) => k !== 'quick'), ['new', 'old', 'old2']); assert.ok(order.indexOf('quick') < order.indexOf('old')); e.stop();
});

test('an insect in front of the lens isn\'t somebody', () => {
  const d = (is, sure, x) => ({ is, sure, x: x === undefined ? 0.4 : x, y: 0.3, w: 0.1, h: 0.3 }); // (broad and flickering: a moth; slim, or plain every time: somebody)
  assert.ok(S.unsure(d('person', 0.78), 0.6)); assert.ok(!S.unsure(d('person', 0.78), 0.35)); assert.ok(!S.unsure(d('person', 0.93), 0.9)); assert.ok(S.unsure(d('dog', 0.7), 1.2)); assert.ok(!S.unsure(d('car', 0.5), 2));
  assert.deepStrictEqual([S.holds(d('person', 0.78), 0.66, 0.35), S.holds(d('person', 0.68), 0.66, 0.28), S.holds(d('person', 0.69), 0.69, 0.9), S.holds(d('person', 0.65), 0.33, 0.47), S.holds(d('person', 0.54, 0.95), 0.6, 0.1), S.holds(d('dog', 0.72), 1, 0.3), S.holds(d('dog', 0.72), 1, 0.7)], [false, false, true, true, false, false, true]);
  // Somebody on a bike is out of that place half a second later, but seen just as large in another picture. Something of another size there is something else.
  const at = (shot, sure, x, o) => Object.assign(d('person', sure, x), { shot }, o), l = [at(0, 0.77, 0.1), at(1, 0.88, 0.5), at(1, 0.5, 0.5), at(2, 0.9, 0.8), at(3, 0.95, 0.2, { h: 0.5, w: 0.17 }), Object.assign(d('dog', 0.9, 0.3), { shot: 4 })]; assert.deepStrictEqual(S.others(l, l[0]), [0.88, 0.9]); assert.deepStrictEqual(S.others([l[0]], l[0]), []);
});

// "The front lawn camera is picking up a piece of a bush and classing it as a person" (2 January 2027)
test('a bush that looks like somebody: it stands there at other hours as well; somebody who stands still doesn\'t, and what nothing can be held against is left to Google', async () => {
  const G = require('../core/eye/garden'); let read = []; // a film: what stands at each place at that moment ('b' the bush, 'm' a man, '-' the lawn); a place is a tenth of the picture wide
  const film = { now: 'b---m-----', walk: (t) => (t < 1 ? '----------' : '---m------'), h1: 'b---------', h2: 'b---------', h3: 'b---------', h4: 'b---------', h5: 'b---------', turned: 'turned', mown: '----------' }, line = (f, t) => (typeof film[f] === 'function' ? film[f](t) : film[f]);
  const T = { frame: async (f, t) => { read.push(f); if (!film[f]) throw new Error('gone'); return { s: line(f, t), w: 1000, h: 500 }; }, small: (p) => p.s, moved: (p, q) => (q === 'turned' ? null : { x: 0, y: 0 }), alike: (p, q, d) => { const i = Math.floor((d.x + d.w / 2) * 10); return p.s[i] === q.s[i] ? 0.9 : 0.3; } };
  const look = async () => [], at = (i, sure, shot = 0) => ({ is: 'person', sure, x: i / 10 + 0.01, y: 0.3, w: 0.08, h: 0.4, shot }), shot = (f, t) => ({ pic: { s: line(f, t), w: 1000, h: 500 }, grey: line(f, t) }), weed = (f, l, others) => G.weed(T, look, f, [shot(f, 4)], l, 9, others), all = ['turned', 'h1', 'gone', 'h2', 'h3', 'h4', 'h5'];
  let r = await weed('now', [at(0, 0.6), at(4, 0.7)], all); assert.deepStrictEqual([r.l.map((d) => d.sure), r.bush, r.unsure], [[0.7], [0.05], false]); assert.ok(!read.includes('h5'), 'four that show the same place are enough'); assert.strictEqual(read.filter((f) => f === 'h1').length, 1, 'each read once');
  r = await weed('walk', [at(3, 0.6)], all); assert.deepStrictEqual([r.l.length, r.bush], [1, []], 'not there when it starts'); read = []; r = await weed('now', [at(0, 0.85)], all); assert.deepStrictEqual([r.l.length, read], [1, []], 'plainly somebody: not even looked at');
  for (const l of [[], ['turned', 'gone']]) { r = await weed('now', [at(0, 0.6)], l); assert.deepStrictEqual([r.l.length, r.unsure], [1, true]); } r = await weed('now', [at(0, 0.6)], ['mown', 'mown', 'h1']); assert.strictEqual(r.l.length, 1);
  const box = (i) => ({ x: i / 10 + 0.01, y: 0.3, w: 0.08, h: 0.4 }), stands = (f, i, others) => G.stands(T, look, { file: f, t: 4, len: 9, box: box(i), is: 'person', others }); assert.deepStrictEqual([await stands('now', 0, all), await stands('now', 4, all), await stands('walk', 3, all), await stands('now', 0, []), await stands('gone', 0, all)], [true, false, false, false, false]);
});

test('wheels under somebody\'s feet: a scooter or a bike; not a wheel somewhere else, and not one faint sight of one', async () => {
  const pic = { px: Buffer.alloc(0), w: 1280, h: 720 }, man = (shot) => ({ is: 'person', shot, x: 0.4, y: 0.3, w: 0.1, h: 0.5 }), bike = (sure, x) => ({ is: 'bike', sure, x: x || 0.38, y: 0.6, w: 0.14, h: 0.22 }), shots = [{ pic }, { pic }], go = (...l) => { let i = 0; return S.riding(async () => l[i++] || [], shots, [man(0), man(1)]); };
  assert.ok(await go([bike(0.7)], [])); assert.ok(await go([bike(0.5)], [bike(0.35)])); assert.strictEqual(await go([bike(0.4)], []), 0); assert.strictEqual(await go([Object.assign(bike(0.9), { y: 0.78, h: 0.03 })], []), 0, 'shoes'); assert.strictEqual(await go([bike(0.9, 0.7)], [bike(0.9, 0.7)]), 0);
  assert.strictEqual(S.words([man(0)], shots, true, 0.6), 'person on a bike or scooter');
});

test('is there sound in a film, and which', () => {
  const box = (type, ...l) => { const b = Buffer.concat(l.map((x) => (Buffer.isBuffer(x) ? x : Buffer.from(x, 'latin1')))), h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, b]); }, z = (n) => Buffer.alloc(n), one = Buffer.from([0, 0, 0, 1]);
  const trak = (kind, codec) => box('trak', box('mdia', box('hdlr', z(8), kind, z(12)), box('minf', box('stbl', box('stsd', z(4), one, box(codec, z(28))), box('stsz', z(8), one, z(4)))))), film = (...l) => { const f = path.join(dir, 'film.mp4'); fs.writeFileSync(f, Buffer.concat([box('ftyp', 'isom'), box('mdat', z(40)), box('moov', box('mvhd', z(20)), ...l)])); return sound(f); };
  assert.strictEqual(film(trak('vide', 'avc1'), trak('soun', 'mp4a')), 'mp4a'); assert.strictEqual(film(trak('vide', 'avc1')), ''); assert.strictEqual(film(trak('soun', 'alaw')), 'alaw'); fs.writeFileSync(path.join(dir, 'no'), 'nothing'); assert.strictEqual(sound(path.join(dir, 'no')), null);
});

test('a film\'s pictures at even steps: the same length, and a real gap stays one', () => {
  const sum = (l) => l.reduce((n, [c, d]) => n + c * d, 0), rough = Array.from({ length: 30 }, (_, i) => [1, [17, 117, 60, 73, 50, 83][i % 6]]), b = even(rough); assert.strictEqual(sum(b), sum(rough)); assert.ok(b.slice(0, -1).every(([, d]) => Math.abs(d - 400 / 6) < 1.5)); assert.strictEqual(even([[30, 66]]), null, 'even already');
  const gap = even(rough.concat([[1, 4000]], rough)); assert.ok(gap.some(([, d]) => Math.abs(d - 4000) < 150)); assert.strictEqual(sum(gap), 2 * sum(rough) + 4000);
});

test('and true to what happened: a camera that slows down for the dark, and a second in which the Wi-Fi stood still', () => {
  const wild = (i) => [0, 31, 9, 44, 18, 27, 3][i % 7], far = (taken, late) => { const came = []; taken.forEach((t, i) => came.push(Math.max((came[i - 1] || 0) + 1, Math.round(t + wild(i) + late(t))))); const d = came.slice(1).map((t, i) => [1, t - came[i]]).concat([[1, 66]]), l = even(d, d.length), sum = (r) => r.reduce((n, [c, t]) => n + c * t, 0); assert.strictEqual(sum(l), sum(d)); assert.ok(l.length < 20);
    let at = came[0], i = 0, most = 0; for (const [c, t] of l) for (let k = 0; k < c; k++) { if (i < taken.length) most = Math.max(most, Math.abs(at - taken[i])); i++; at += t; } return most; };
  const day = Array.from({ length: 300 }, (_, i) => i * 1000 / 15), dark = Array.from({ length: 160 }, (_, i) => 20000 + i * 125); let most = far(day.concat(dark), () => 0); assert.ok(most < 350, 'from 15 pictures a second to 8: ' + most);
  most = far(day, (t) => (t > 12000 && t < 13000 ? 13000 - t : 0)); assert.ok(most < 250, 'a second late, and then all at once: ' + most); most = far(day.filter((t) => t < 8000 || t > 10000), () => 0); assert.ok(most < 250, 'two seconds that were never taken: ' + most);
});
