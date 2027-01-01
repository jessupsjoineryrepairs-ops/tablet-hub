'use strict';
// The car or truck to look out for (core/lookout.js): seen while it goes past, compared, told, and the lights just as they were afterwards.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), dgram = require('dgram');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-lookout-')), sh = path.join(dir, 'ff.sh');
process.env.HUB_DATA_DIR = dir; process.env.HUB_NANO_SETTLE_MS = '40'; process.env.HUB_FFMPEG = sh; process.env.HUB_DIRECT_SLOW_MS = '300';
const { Lookout, Motion, goThrough, shifted, W, H, FPS } = require('../core/lookout'), { Direct } = require('../core/direct'), A = require('../adapters/nanoleaf'), S = require('../core/nanostream');
const alive = setInterval(() => {}, 1000); test.after(() => clearInterval(alive)); // (the hub's own waiting doesn't keep a program going)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (f()) return true; return false; };

// A street: things are { at, v: blocks a second, w, h, y, c: how light }, going from left to right.
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function street(s, things, light = 120, shift = () => 0) {
  return Array.from({ length: Math.round(s * FPS) }, (_, i) => {
    const t = i / FPS, f = new Uint8Array(W * H), dx = shift(t);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = light * (y < 30 ? 1.5 : y < 62 ? 0.8 : 1) + (((x + dx) >> 4) % 2 ? 12 : 0) + rnd() * 6;
    for (const o of things) { const x0 = Math.round((t - o.at) * o.v - o.w); if (t < o.at) continue; for (let y = o.y; y < o.y + o.h; y++) for (let x = Math.max(0, x0); x < Math.min(W, x0 + o.w); x++) f[y * W + x] = o.c + rnd() * 6; }
    return f;
  });
}
const truck = { at: 3, v: 50, w: 44, h: 20, y: 40, c: 15 }, pale = { at: 3, v: 50, w: 40, h: 18, y: 41, c: 235 };
const look = (l) => { const m = new Motion(), out = []; l.forEach((f, i) => m.feed(f, i / FPS).forEach((g) => out.push(Object.assign({ said: i / FPS }, g)))); return out.concat(m.end(l.length / FPS)); };

test('a truck is seen while it is still going past; a person is not one', () => {
  const g = look(street(12, [truck])), early = g.filter((x) => x.early), all = g.filter((x) => !x.early);
  assert.strictEqual(all.length, 1); assert.strictEqual(early.length, 1); assert.strictEqual(early[0].k, all[0].k);
  const whole = truck.at + truck.w / truck.v, gone = truck.at + (W + truck.w) / truck.v; assert.ok(early[0].said < gone - 1 && early[0].said > whole, 'said at ' + early[0].said + ', whole from ' + whole + ', gone at ' + gone);
  assert.ok(all[0].dark > 0.6, 'dark: ' + all[0].dark); const b = all[0].best[0]; assert.ok(b.w >= 0.27 && b.h >= 0.2 && b.y < 0.45 && b.y + b.h > 0.66, JSON.stringify(b));
  assert.ok(look(street(12, [pale])).find((x) => !x.early).dark < 0.12, 'a white one');
  assert.strictEqual(look(street(20, [{ at: 3, v: 9, w: 5, h: 16, y: 44, c: 20 }])).length, 0, 'a person');
  const still = look(street(12, [truck])); assert.ok(still.every((x) => !x.turn));
  assert.ok(look(street(14, [truck, Object.assign({}, pale, { at: 9 })], 30)).filter((x) => !x.early).length >= 1, 'in the dark');
});

// "I've got it on motion track, so when it tracks a car or something, it'll track it." (1 January 2027)
test('a camera that turns after something: whole pictures, soon after it begins and when it stands still again; now and then when it goes on and on', () => {
  const turn = (from, to) => (t) => Math.max(0, Math.min(t, to) - from) * 40, g = look(street(14, [], 120, turn(4, 7))); assert.ok(g.length && g.every((x) => x.turn && x.best.every((b) => b.w === 1 && b.h === 1)), JSON.stringify(g));
  assert.deepStrictEqual(g.map((x) => !!x.early), [true, false]); assert.ok(g[0].said >= 4.8 && g[0].said <= 6, 'the first at ' + g[0].said); assert.ok(g[1].said <= 9 && g[1].best.length === 3 && g[1].k === g[0].k && g[1].k.over);
  const long = look(street(50, [], 120, turn(3, 48))).filter((x) => !x.early); assert.ok(long.length >= 5 && long.length <= 8, long.length + ' times in 45 seconds');
});

const jpg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(900, n), Buffer.from([0xff, 0xd9])]);
let now = 0;
function home(o) {
  const mine = path.join(dir, 'h' + now++); fs.mkdirSync(mine); const db = {}, asked = [], seen = [];
  const used = { battery: 80 }, cams = o.cams || [{ id: 'lawn', kind: 'camera', name: 'Front Lawn', adapter: 'camera' }, { id: 'garage', kind: 'camera', name: 'Garage', adapter: 'arlo', state: used }, { id: 'bed', kind: 'camera', name: 'Bedroom', adapter: 'arlo', state: used }], nl = [{ id: 'n1', adapter: 'nanoleaf', name: 'Lounge', info: { model: 'NL42' } }, { id: 'n2', adapter: 'nanoleaf', name: 'Bed wall', info: { model: 'NL22' } }];
  const k = new Lookout({ store: { load: () => db, save() {}, FILE: path.join(mine, 'store.json') }, registry: { list: () => cams.concat(nl), get: (id) => cams.find((c) => c.id === id) }, live: { canPlay: () => true, serveDirect: async () => { throw new Error('off'); } },
    ask: async (p) => { const txt = p.map((x) => x.text || '').join(' '); asked.push(p); if (/Describe the vehicle/.test(txt)) return 'Here: {"vehicle":' + !o.none + ',"what":"Green van with a ladder","name":"the green van","shade":"' + (o.shade || 'dark') + '","box":null}'; if (/Something moved in these pictures/.test(txt)) { assert.ok(!/van|black|look for/i.test(txt.replace(/"ute, van, truck, suv, car or unclear"|in black and white/g, '')), 'nothing about what is looked for'); return typeof o.there === 'function' ? o.there(asked.length, p) : o.there || '{"what":"a vehicle","vehicles":[{"picture":1,"body":"unclear","colour":"unknown","driving":true,"sure":90}]}'; } return o.say(asked.length, p); } });
  k.on('seen', (s) => seen.push(s)); return { k, asked, seen, db, mine };
}
const yes = '{"same":"yes","what":"green van","why":"Same ladder","plate":"ab123"}', no = '{"same":"no","what":"red car","why":"Another colour"}', maybe = '```json\n{"same":"maybe","what":"a van"}\n```';
const pass = (x) => Object.assign({ cam: 'lawn', at: Date.now(), pics: [jpg(1), jpg(2)], dark: 0.9, dim: false }, x);

test('how far the camera turned between two pictures', () => {
  const wide = new Uint8Array(400 * 140); for (let k = 0; k < 400; k++) { const x0 = (rnd() * 380) | 0, y0 = (rnd() * 120) | 0, w = 4 + rnd() * 30, h = 4 + rnd() * 25, c = 40 + rnd() * 170; for (let y = y0; y < y0 + h && y < 140; y++) for (let x = x0; x < x0 + w && x < 400; x++) wide[y * 400 + x] = c; }
  const view = (x0, y0) => { const f = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = wide[(y + y0) * 400 + x + x0] + rnd() * 6; return f; };
  for (const [dx, dy] of [[0, 0], [10, 0], [-30, 4], [60, -8]]) { const s = shifted(view(150, 20), view(150 + dx, 20 + dy)); assert.deepStrictEqual([Math.round(-s.x * W) + 0, Math.round(-s.y * H) + 0], [dx, dy]); } assert.strictEqual(shifted(view(20, 20), view(220, 20)), null);
});

test('a photo of it, the cameras and the light it uses, and night by the clock', async () => {
  const h = home({ say: () => no }), { k } = h;
  await assert.rejects(k.addPhoto(Buffer.alloc(900)), /isn't a photo/); await k.addPhoto(jpg(9)); const v = k.view(); k.stop();
  assert.deepStrictEqual([v.on, v.name, v.what, v.photos.length, v.light, v.until, v.again], [true, 'green van', 'Green van with a ladder', 1, 'n2', '21:00', '07:00']);
  assert.deepStrictEqual(v.cams.map((c) => c.on), [true, true, false], 'the road, not the bedroom');
  const at = (t) => k.night(new Date('2027-01-01T' + t + ':00').getTime()); assert.deepStrictEqual(['20:59', '21:00', '23:30', '06:59', '07:00', '12:00'].map(at), [false, true, true, true, false, false]);
  assert.strictEqual(k.file('../store.json'), null); assert.strictEqual(k.file('photo-a.jpg/..'), null);
  const bad = home({ none: true, say: () => no }); await assert.rejects(bad.k.addPhoto(jpg(9)), /no car or truck/); assert.strictEqual(bad.k.view().on, false);
});

test('the one: told at once; another: not; unsure while it goes past: once more when it has gone', async () => {
  let say = yes; const h = home({ say: () => say }), { k, seen } = h; await k.addPhoto(jpg(9)); k.stop();
  assert.strictEqual(await k.check(pass({ early: true })), 'yes'); assert.strictEqual(seen.length, 1); assert.deepStrictEqual([seen[0].name, seen[0].sure, seen[0].plate], ['Front Lawn', 'yes', 'AB123']); assert.ok(fs.existsSync(k.file(seen[0].pic)));
  await k.check(pass()); assert.strictEqual(seen.length, 1, 'the same one going past is told once');
  say = no; await k.check(pass({ at: Date.now() + 60000 })); assert.strictEqual(seen.length, 1);
  say = maybe; assert.strictEqual(await k.check(pass({ at: Date.now() + 120000, early: true })), 'maybe'); assert.strictEqual(seen.length, 1); await k.check(pass({ at: Date.now() + 120000 })); assert.strictEqual(seen.length, 2); assert.strictEqual(seen[1].sure, 'maybe');
  say = no; await k.check(pass({ at: 9, turn: true, dark: 1 })); assert.ok(h.asked[h.asked.length - 1].some((p) => /was turning.*parked/.test(p.text || ''))); say = maybe;
  const n = h.asked.length; await k.check(pass({ at: 5, dark: 0.02 })); assert.strictEqual(h.asked.length, n, 'a white one in daylight isn\'t asked about'); await k.check(pass({ at: 5, dark: 0.02, dim: true, old: true })); assert.strictEqual(h.asked.length, n + 2, 'what is there, and then whether it is the one');
  // "Not it": shown to Google from then on, and this very one never alarms again. "That's it": it knows it from this camera too.
  say = yes; const pic = seen[1].pic; k.change({ id: seen[1].id, wrong: true }); assert.ok(!k.view().seen.some((s) => s.id === seen[1].id)); await k.check(pass({ at: seen[1].at })); assert.strictEqual(seen.length, 2); assert.ok(h.asked[h.asked.length - 1].some((p) => /NOT it/.test(p.text || ''))); assert.ok(fs.existsSync(k.file(pic)));
  k.change({ id: seen[0].id, right: true }); assert.strictEqual(k.view().photos.length, 2); await k.check(pass({ at: seen[0].at })); assert.strictEqual(seen.length, 2, 'and isn\'t told again');
  for (const p of k.view().photos) k.change({ dropPhoto: p }); assert.strictEqual(k.view().on, false); assert.strictEqual(await k.check(pass()), null);
});

// "I've been having some false alerts with [the truck] on the patio. I only need to look for it on the doorbell, front lawn and garage." (1 January 2027)
test('only the cameras at the road; what the patio took for it goes, once; an old camera on the Arlo account isn\'t one', async () => {
  const on = { battery: 90 }, arlo = (id, name, state) => ({ id, kind: 'camera', name, adapter: 'arlo', state }), cams = [{ id: 'patio', kind: 'camera', name: 'Patio', adapter: 'camera' }, { id: 'lawn', kind: 'camera', name: 'Front Lawn', adapter: 'camera' }, arlo('bell', 'Doorbell', on), arlo('door', 'Door', {}), arlo('garage', 'Garage', { hasPicture: true }), arlo('bed', 'Bedroom', on)], h = home({ say: () => no, cams }), { k, db } = h;
  await k.addPhoto(jpg(9)); k.stop(); const names = () => k.cams().map((c) => c.name), all = () => k.view().cams.map((c) => c.name); assert.deepStrictEqual(names(), ['Front Lawn', 'Doorbell', 'Garage']); assert.deepStrictEqual(all(), ['Patio', 'Front Lawn', 'Doorbell', 'Garage', 'Bedroom'], 'no "Door"');
  const see = (id, name, sure) => ({ id, at: Date.now() - 1000, cam: id, name, sure, pic: k._put('seen-' + id + '.jpg', 'x') }), wrong = []; k.on('wrong', (s) => wrong.push(s.name)); k.d.cams = ['patio', 'lawn']; k.d.seen = [see('a', 'Patio', 'yes'), see('b', 'Front Lawn', 'maybe'), see('c', 'Patio', 'sure')];
  k.start(); k.stop(); assert.deepStrictEqual(names(), ['Front Lawn', 'Doorbell', 'Garage']); assert.deepStrictEqual(k.d.seen.map((s) => s.id), ['b', 'c'], 'but not what somebody said is right'); assert.deepStrictEqual(wrong, ['Patio']); assert.strictEqual(fs.existsSync(k.file('seen-a.jpg')), false);
  k.change({ cams: ['patio', 'lawn'] }); k.start(); k.stop(); assert.deepStrictEqual(names(), ['Patio', 'Front Lawn'], 'chosen by hand after that: stays');
  db.settings = { wallCameras: ['lawn', 'bell', 'bed'] }; assert.deepStrictEqual(all(), ['Patio', 'Front Lawn', 'Doorbell', 'Bedroom'], 'an Arlo that isn\'t on the page with all of them, and sends nothing'); k.library = [{ id: 'x', cam: 'garage', at: 1 }]; assert.ok(all().includes('Garage'), 'it does record'); db.settings = { showEmptyCameras: true }; assert.ok(all().includes('Door'));
});

// "I just got another false alert on the front lawn that there was [the truck], and it had zoomed into the bush." (1 January 2027)
test('first what is there, without a hint; only a vehicle that drives is compared with the photo, and both answers have to fit', async () => {
  let say, there; const car = (o, n) => Object.assign({ picture: n || 1, body: 'ute', colour: 'green', driving: true, sure: 90 }, o), see = (...l) => JSON.stringify({ what: l.length ? 'a vehicle' : 'a bush in the wind', vehicles: l }); const h = home({ say: () => say, there: () => there }), { k, seen } = h; await k.addPhoto(jpg(9)); k.stop(); k.d.name = 'green ute'; k.d.what = 'Green double-cab ute'; let t = 0;
  const is = async (x, more, l) => { say = JSON.stringify(Object.assign({ same: 'yes', what: 'x' }, x)); there = see(...(l || [car()])); return k.check(pass(Object.assign({ at: (t += 60000) }, more))); };
  const n0 = h.asked.length; assert.strictEqual(await is({ body: 'ute', colour: 'green', driving: true }, {}, []), 'no', 'a bush, whatever is said about it afterwards'); assert.strictEqual(h.asked.length, n0 + 1, 'so that isn\'t even asked'); assert.match(k.log[0].t, /a bush in the wind/); assert.strictEqual(seen.length, 0);
  assert.strictEqual(await is({}, {}, [car({ sure: 30 })]), 'no', 'a dark shape'); assert.strictEqual(await is({}, {}, [car({ body: 'none' })]), 'no'); assert.strictEqual(await is({}, {}, [car({ driving: false })]), 'no', 'parked'); assert.strictEqual(await is({}, {}, [car({ colour: 'white' })]), 'no'); assert.strictEqual(seen.length, 0);
  assert.strictEqual(await is({ body: 'ute', colour: 'green', driving: true }), 'yes'); assert.strictEqual(await is({}), 'yes', 'an answer without it is taken as it is');
  assert.strictEqual(await is({ body: 'ute', colour: 'white' }), 'no'); assert.strictEqual(await is({ body: 'ute', colour: 'dark red' }), 'yes'); assert.strictEqual(await is({ body: 'ute', colour: 'silver' }, { dim: true }, [car({ colour: 'grey' })]), 'yes', 'at night the colour says little');
  assert.strictEqual(await is({ body: 'none' }), 'no'); assert.strictEqual(await is({ body: 'person' }), 'no'); assert.strictEqual(await is({ body: 'ute', driving: false }), 'no', 'parked'); assert.strictEqual(await is({ body: 'car', same: 'maybe' }), 'no'); assert.strictEqual(await is({ body: 'truck' }), 'yes', 'some call a ute that'); assert.strictEqual(await is({ body: 'suv' }), 'maybe', 'a ute with a canopy can look like that');
  assert.strictEqual(await is({ body: 'ute' }, {}, [car({ body: 'suv' })]), 'maybe', 'a car, until it was said what is looked for'); assert.strictEqual(await is({ body: 'ute', same: 'maybe' }, {}, [car({ body: 'suv' })]), 'no'); assert.strictEqual(await is({ body: 'ute', same: 'maybe' }, {}, [car({ body: 'unclear' })]), 'maybe');
  // Somebody's green ute is parked behind the bush: it stays where it is, also when the camera turns. Measured, not asked.
  const where = [{ t: 1, x: 0.2, y: 0.3, w: 0.4, h: 0.4 }, { t: 2, x: 0.25, y: 0.3, w: 0.4, h: 0.4 }], box = (l, r) => ({ box: [300, l, 700, r] }), ute = { body: 'ute', colour: 'green', driving: true };
  assert.strictEqual(await is(ute, { parts: where }, [car(box(300, 700)), car(box(175, 575), 2)]), 'no', 'the same place, in another cut-out'); assert.strictEqual(await is(ute, { parts: where }, [car(box(300, 700)), car(box(400, 800), 2)]), 'yes'); assert.strictEqual(await is(ute, { parts: where }, [car(box(300, 700))]), 'yes', 'seen once: as it is said');
  const all = [{ t: 1, x: 0, y: 0, w: 1, h: 1 }, { t: 2, x: 0, y: 0, w: 1, h: 1 }], turn = (x) => ({ turn: true, parts: all, shift: () => (x === null ? null : { x, y: 0 }) }), two = (a, b) => [car(box(a, a + 200)), car(box(b, b + 200), 2)];
  assert.strictEqual(await is(ute, turn(-0.3), two(600, 300)), 'no', 'it went with everything else'); assert.strictEqual(await is(ute, turn(-0.3), two(400, 410)), 'yes', 'the camera follows it'); assert.strictEqual(await is(ute, turn(0), two(400, 402)), 'no'); assert.strictEqual(await is(ute, turn(null), two(400, 402)), 'yes', 'can\'t be measured');
  // Google not clear about what is there: asked again after it has gone, never an alarm.
  const n = seen.length; there = 'x'; say = yes; assert.strictEqual(await k.check(pass({ at: (t += 60000), early: true })), null); assert.strictEqual(seen.length, n);
});

// "You need to fix this so it doesn't use all the quota. I need this running properly." (1 January 2027)
test('the tablet looks first: a bush, a parked car and a white or blue one are no question; what could be the one always is', async () => {
  const h = home({ say: () => yes, there: () => '{"what":"a ute","vehicles":[{"picture":1,"body":"ute","colour":"green","driving":true,"sure":90}]}' }), { k, seen } = h; await k.addPhoto(jpg(9)); k.stop(); k.d.shade = 'dark'; k.d.name = k.d.what = 'green ute'; let sees = [], at = 0; k.eye = { ok: true, vehicles: async () => sees };
  const v = (o) => Object.assign({ n: 0, body: 'car', sure: 80, box: [300, 300, 700, 700], colour: 'black', dark: 0.6, light: 0.5, strong: 0.1 }, o), is = async (l, more) => { sees = l; const n = h.asked.length, r = await k.check(pass(Object.assign({ at: (at += 60000), dark: 1 }, more))); return [r, h.asked.length - n]; };
  assert.deepStrictEqual(await is([v({ colour: 'white', dark: 0.24, light: 1.15 })]), ['no', 0]); assert.deepStrictEqual(await is([v({ colour: 'blue', dark: 0.1, light: 0.63, strong: 0.48 })]), ['no', 0]); assert.deepStrictEqual(await is([], { early: true }), [null, 0]);
  const where = [{ t: 1, x: 0.2, y: 0.3, w: 0.4, h: 0.4 }, { t: 2, x: 0.25, y: 0.3, w: 0.4, h: 0.4 }]; k.spare = 0; k.spared = Date.now(); assert.deepStrictEqual(await is([v({ box: [300, 300, 700, 700] }), v({ n: 1, box: [300, 175, 700, 575] })], { parts: where }), ['no', 0], 'a dark one that is parked'); assert.deepStrictEqual(await is([]), ['no', 0]);
  assert.deepStrictEqual(await is([v()]), ['yes', 2]); assert.deepStrictEqual(await is([v({ colour: 'white', dark: 0.02, light: 0.76, strong: 0.16 })]), ['yes', 2], 'a dark one in a picture that is far too light'); assert.deepStrictEqual(await is([v({ colour: 'white', dark: 0.1, light: 1.2 }), v({ n: 1 })]), ['yes', 2], 'a white one, and behind it a dark one'); assert.deepStrictEqual(await is([v({ colour: '', dark: 0.1, light: 1.2 })], { dim: true }), ['yes', 2], 'at night the colour says little'); assert.strictEqual(seen.length, 4);
  k.spare = 2; k.spared = Date.now(); assert.deepStrictEqual([(await is([]))[1], (await is([v({ sure: 25 })]))[1], (await is([]))[1]], [2, 2, 0], 'nothing to be seen isn\'t the last word, but not every time'); k.eye.vehicles = async () => { throw new Error('gone'); }; assert.deepStrictEqual(await is([]), ['yes', 2], 'without its eye it asks as before'); assert.ok(k.view().asked >= 14);
});

test('an ordinary car, plain to see, is one question and no more; the one is compared', async () => {
  const h = home({ say: () => yes, there: () => '{"what":"a car","vehicles":[{"picture":1,"body":"hatchback","colour":"grey","driving":true,"sure":92}]}' }), { k } = h; await k.addPhoto(jpg(9)); k.stop(); k.d.name = 'green ute'; const n = h.asked.length, g = {}; assert.strictEqual(await k.check(pass({ k: g })), 'no'); assert.deepStrictEqual([h.asked.length - n, g.clear], [1, true]); assert.match(k.log[0].t, /grey hatchback/);
});

test('nothing left at Google for today: not asked on and on, and what went past meanwhile is looked at afterwards', async () => {
  let out = true; const h = home({ say: () => { if (out) throw Object.assign(new Error('used up'), { quota: true }); return yes; }, there: () => { if (out) throw Object.assign(new Error('used up'), { quota: true }); return '{"vehicles":[{"picture":1,"body":"ute","driving":true,"sure":90}]}'; } }), { k, seen } = h; out = false; await k.addPhoto(jpg(9)); k.stop(); out = true; const t = Date.now() - 60000, found = []; k.on('found', (s) => found.push(s.cam));
  assert.strictEqual(await k.check(pass({ at: t })), null); const n = h.asked.length; await k.check(pass({ at: t + 5000, early: true })); await k.check(pass({ at: t + 30000 })); assert.strictEqual(h.asked.length, n, 'one try, then it waits'); assert.deepStrictEqual([k.view().late, k.view().problem.quota, seen.length], [2, true, 0]);
  out = false; k.out = Date.now() - 1; await k._late(); assert.strictEqual(seen.length, 2); assert.strictEqual(seen[0].at, t, 'with the time it was there'); assert.deepStrictEqual([found.length, k.view().late, k.view().problem], [2, 0, null]);
});

test('what it took for the ute before it looked this way: bushes go by themselves, once', async () => {
  const h = home({ say: () => no, there: (n, p) => (p[0].jpeg[10] === 7 ? '{"what":"a bush","vehicles":[]}' : '{"what":"a ute","vehicles":[{"picture":1,"body":"ute","colour":"green","driving":false}]}') }), { k } = h; await k.addPhoto(jpg(9)); k.stop();
  const see = (id, n, sure) => ({ id, at: Date.now() - 1000, cam: 'lawn', name: 'Front Lawn', sure, pic: k._put('seen-' + id + '.jpg', jpg(n)) }); k.d.seen = [see('a', 7, 'yes'), see('b', 3, 'yes'), see('c', 7, 'sure')]; const wrong = []; k.on('wrong', (s) => wrong.push(s.id));
  await k._again(); assert.deepStrictEqual(k.d.seen.map((s) => s.id), ['b', 'c'], 'not a ute, and not what somebody said is right'); assert.deepStrictEqual(wrong, ['a']); const n = h.asked.length; await k._again(); assert.strictEqual(h.asked.length, n);
});

test('leaves in the wind are not a car; a car in front of them is', () => {
  const clumps = Array.from({ length: 50 }, () => ({ x: 50 + rnd() * 60, y: 25 + rnd() * 45, s: 3 + rnd() * 5, c: 25 + rnd() * 30, f: 1 + rnd() * 2.5, p: rnd() * 6 })), cars = [100, 130, 160, 190, 220].map((at) => Object.assign({}, truck, { at, v: 60 }));
  const windy = (o) => street(240, o, 120).map((f, i) => { const t = i / FPS, g = Math.max(0, Math.sin(t / 7) + Math.sin(t / 3.1) * 0.7); for (const c of clumps) { const dx = Math.sin(t * c.f + c.p + c.x / 20) * 5 * g, dy = Math.cos(t * c.f * 1.3 + c.p) * 2 * g; for (let y = -c.s; y <= c.s; y++) for (let x = -c.s; x <= c.s; x++) { const a = (c.y + dy + y) | 0, b = (c.x + dx + x) | 0; if (x * x + y * y <= c.s * c.s && a >= 0 && a < H && b >= 0 && b < W) f[a * W + b] = c.c; } } return f; });
  const none = look(windy([])).filter((g) => !g.turn && !g.early), some = look(windy(cars)).filter((g) => !g.turn); assert.ok(none.length <= 3, none.length + ' times in four minutes of wind'); for (const c of cars) assert.ok(some.some((g) => g.to > c.at && g.from < c.at + 4), 'the one at ' + c.at);
});

test('Google not answering while it goes past: asked again after it has gone', async () => {
  let n = 0; const h = home({ say: () => { if (n++ < 1) throw new Error('busy'); return yes; } }), { k, seen } = h; await k.addPhoto(jpg(9)); k.stop();
  assert.strictEqual(await k.check(pass({ early: true })), null); assert.match(k.view().problem.error, /busy/); await k.check(pass()); assert.strictEqual(seen.length, 1); assert.strictEqual(k.view().problem, null);
});

test('an Arlo\'s recording is gone through as soon as it is there; the last two days give no alarm', async () => {
  fs.writeFileSync(path.join(dir, 'raw'), Buffer.concat(street(9, [truck]).map((f) => Buffer.from(f)))); fs.writeFileSync(path.join(dir, 'jpg'), jpg(5));
  fs.writeFileSync(sh, '#!/bin/sh\nfor last; do :; done\ncase "$*" in *rawvideo*) cat ' + dir + '/raw;; *image2pipe*) cat ' + dir + '/jpg;; *) cp ' + dir + '/jpg "$last";; esac\n', { mode: 0o755 });
  const g = await goThrough('x.mp4'); assert.strictEqual(g.list.length, 1); assert.ok(g.list[0].best.length >= 2);
  const web = http.createServer((q, r) => { r.writeHead(/gone/.test(q.url) ? 403 : 200); r.end(Buffer.alloc(5000, 1)); }); await new Promise((ok) => web.listen(0, '127.0.0.1', ok)); const url = 'http://127.0.0.1:' + web.address().port + '/';
  const h = home({ say: () => yes }), { k, seen } = h;
  try {
    await k.addPhoto(jpg(9)); k.stop(); k.d.since = Date.now() - 600000; const t = Date.now();
    const list = [{ id: 'a', cam: 'garage', at: t - 1000, url }, { id: 'b', cam: 'bed', at: t, url }, { id: 'c', cam: 'garage', at: t - 7200000, url }, { id: 'd', cam: 'garage', at: t - 9000000, url: url + 'gone' }];
    k.recordings(list); k.recordings(list); assert.ok(await until(() => seen.length && k.d.seen[0].film && !k.busy)); assert.strictEqual(k.d.upto, t - 1000); assert.strictEqual(seen.length, 1); assert.strictEqual(seen[0].name, 'Garage'); assert.ok(Math.abs(seen[0].at - t) < 9000);
    k.lookBack(); assert.ok(await until(() => !k.back.busy)); assert.strictEqual(seen.length, 1, 'no alarm for what was'); assert.deepStrictEqual([k.back.n, k.back.found, k.back.failed], [3, 2, 1]); assert.strictEqual(k.d.seen.length, 2); assert.strictEqual(k.d.seen[1].old, true);
    assert.ok(!fs.readdirSync(path.join(h.mine, 'lookout')).some((f) => /^tmp/.test(f)), 'the recordings aren\'t kept');
    // The hub was off for some hours: what the Arlos recorded meanwhile is still gone through, without an alarm for what is long past.
    k.done.clear(); k.d.since = 0; k.d.upto = t - 5 * 3600000; k.recordings([{ id: 'e', cam: 'garage', at: t - 4 * 3600000, url }, { id: 'f', cam: 'garage', at: t - 6 * 3600000, url }]); assert.ok(await until(() => k.d.seen.some((s) => Math.abs(s.at - (t - 4 * 3600000)) < 20000 && s.film) && !k.busy)); assert.strictEqual(seen.length, 1); assert.ok(!k.d.seen.some((s) => Math.abs(s.at - (t - 6 * 3600000)) < 20000));
  } finally { web.close(); web.closeAllConnections(); }
});

test('full screen goes on for as long as it is looked at: how late the pictures are is not when to give up', async () => {
  const box = (type, ...d) => { const b = Buffer.concat(d), h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, b]); }, u = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const pic = (n) => Buffer.concat([box('moof', box('traf', box('tfhd', u(0), u(1)), box('tfdt', u(0), u(n * 1000)), box('trun', u(0x100), u(1), u(1000)))), box('mdat', u(2), Buffer.from([0x65, 9]))]);
  fs.writeFileSync(path.join(dir, 'i'), Buffer.concat([box('ftyp', Buffer.from('iso5')), box('moov', box('mdhd', u(0), u(0), u(0), u(15000)), Buffer.from('avcC'), Buffer.from([1, 0x4d, 0, 0x28]))])); for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(dir, 'p' + i), pic(i));
  fs.writeFileSync(sh, '#!/bin/sh\ncat ' + dir + '/i\nfor i in 0 1 2 3 4 5 6 7 8 9 10 11; do cat ' + dir + '/p$i; sleep 0.07; done\nexec sleep 5\n', { mode: 0o755 });
  const d = new Direct({ idleMs: 50 }), srv = http.createServer((q, r) => d.serve('c', async () => ({ url: 'rtsp://x' }), q, r).catch((e) => r.destroy(e))); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  let got = 0, over = 0; const q = http.get({ port: srv.address().port }, (r) => { r.on('data', (b) => { got += b.length; }); r.on('close', () => { over = Date.now(); }); r.on('error', () => {}); }); q.on('error', () => {});
  await until(() => got > 0); await sleep(1100); assert.strictEqual(over, 0, 'still going'); q.destroy(); d.close(); srv.close(); srv.closeAllConnections();
});

// A pretend Nanoleaf: what it was told, and what was painted on it.
async function leaf(ip, o) {
  const st = Object.assign({ on: false, bri: 35, mode: 'hs', hue: 200, sat: 60, effect: '*Solid*', painted: [], log: [] }, o), udp = dgram.createSocket('udp4'); await new Promise((r) => udp.bind(S.PORT, ip, r)); udp.on('message', (b) => st.painted.push(Array.from(b.subarray(4, 7)).join()));
  const web = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { const j = b ? JSON.parse(b) : null, out = (s, x) => { r.writeHead(s); r.end(x ? JSON.stringify(x) : ''); };
    if (q.method === 'GET') return out(200, { name: 'N', model: 'NL42', state: { on: { value: st.on }, brightness: { value: st.bri }, hue: { value: st.hue }, sat: { value: st.sat }, ct: { value: 4000 }, colorMode: st.mode }, effects: { select: st.effect, effectsList: ['Forest'] }, panelLayout: { layout: { positionData: [{ panelId: 1, x: 0, y: 0, o: 0, shapeType: 7 }, { panelId: 2, x: 100, y: 0, o: 0, shapeType: 7 }] }, globalOrientation: { value: 0 } } });
    st.log.push(JSON.stringify(j)); if (/state$/.test(q.url)) { if (j.on) st.on = j.on.value; if (j.brightness) st.bri = j.brightness.value; if (j.hue) { st.hue = j.hue.value; st.sat = j.sat.value; st.mode = 'hs'; st.effect = '*Solid*'; } return out(204); }
    if (j.select) { st.effect = j.select; st.mode = 'effect'; return out(204); } if (j.write.animType === 'extControl') { if (st.noLive) return out(400); st.effect = '*ExtControl*'; st.mode = 'effect'; return out(204); } out(200, {}); }); });
  await new Promise((r) => web.listen(16021, ip, r)); st.dev = { id: 'nanoleaf-' + ip, name: 'N', ip, port: 16021, config: { token: 't' }, info: {}, state: {} }; await A.refresh(st.dev); st.close = () => { S.stop(st.dev); udp.close(); web.close(); web.closeAllConnections(); }; return st;
}
test('the lights flash red and white, and are then just as they were: off, a colour, or an effect', async () => {
  for (const [ip, o] of [['127.0.0.141', {}], ['127.0.0.142', { on: true, effect: 'Forest', mode: 'effect' }], ['127.0.0.143', { on: true, noLive: true }]]) {
    const st = await leaf(ip, o), was = [st.on, st.bri, st.mode, st.effect, st.hue, st.sat]; if (o.effect) was.splice(4, 2);
    try {
      const a = A.flash(st.dev, 900), b = A.flash(st.dev, 900); assert.strictEqual(a, b, 'two at the same time are one'); await sleep(450); assert.strictEqual(st.on, true); assert.strictEqual(st.bri, 100); await A.refresh(st.dev); assert.strictEqual(st.dev.state.on, was[0], 'the hub doesn\'t take the signal for what somebody chose'); await a;
      if (o.noLive) assert.ok(st.log.filter((l) => /"hue":\{"value":0\},"sat":\{"value":100\}/.test(l)).length >= 1); else assert.ok(st.painted.includes('255,0,0') && st.painted.includes('255,255,255'), st.painted.slice(0, 9).join(' '));
      assert.deepStrictEqual([st.on, st.bri, st.mode, st.effect].concat(o.effect ? [] : [st.hue, st.sat]), was, ip);
    } finally { st.close(); }
  }
  const st = await leaf('127.0.0.144', { on: true }); try { const f = A.flash(st.dev, 800); await sleep(250); await A.action(st.dev, 'power', false, { save() {} }); await f; assert.strictEqual(st.on, false, 'switched off meanwhile: stays off'); } finally { st.close(); }
});
