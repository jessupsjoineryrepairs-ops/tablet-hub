'use strict';
// Rainbow.ai's look at the rain (core/rainbow.js), with a pretend one that answers as its documents say.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), zlib = require('zlib'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = { lat: -37.6912, lon: 176.1678 }, MIN = 60000, T0 = Date.UTC(2026, 11, 29, 22, 0), KEY = 'a-pretend-key-1234'; let asked = [], status = 200, at = T0, rate = () => 0, junk = null, B, st;
// A picture of 256 dots: at(x, y) -> [red, how solid].
const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function chunk(t, d) { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); let c = 0xffffffff; for (const x of b) c = crcs[(c ^ x) & 255] ^ (c >>> 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE((c ^ 0xffffffff) >>> 0, b.length + 4); return o; }
function draw(px) { const rows = Buffer.alloc(256 * 1025); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const [v, a] = px(x, y), i = y * 1025 + 1 + x * 4; rows[i] = rows[i + 1] = rows[i + 2] = v; rows[i + 3] = a; } const h = Buffer.alloc(13); h.writeUInt32BE(256, 0); h.writeUInt32BE(256, 4); h[8] = 8; h[9] = 6; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]); }
let radar = { cover: true, numbers: true, wet: () => false }, top = 0; // the pretend radar: has it this place, does it give plain numbers, and where does it rain (share of the world, time)
function tiles(q, r) {
  if (/snapshot/.test(q.url)) { assert.equal(q.url, '/tiles/v1/snapshot?layer=radars'); return r.end(JSON.stringify({ snapshot: top / 1000 })); }
  const m = /^\/tiles\/v1\/radars\/(\d+)\/(\d)\/(\d+)\/(\d+)\?color=(\w+)&coverage=([01])$/.exec(q.url); assert.ok(m, q.url); if (m[5] === 'dbz_u8' && !radar.numbers) { r.statusCode = 422; return r.end('{}'); }
  const n = Math.pow(2, m[2]); r.end(draw((x, y) => (radar.wet((+m[3] + (x + 0.5) / 256) / n, (+m[4] + (y + 0.5) / 256) / n, m[1] * 1000) ? [32 + 25, 255] : m[6] === '1' && !radar.cover ? [90, 60] : [0, 0])));
}
const srv = http.createServer((q, r) => {
  asked.push(q); r.statusCode = status; if (junk != null) return r.end(junk); if (status !== 200) return r.end('{"code":"quota_exceeded"}'); if (/^\/tiles/.test(q.url)) return tiles(q, r);
  r.end(JSON.stringify({ forecast: Array.from({ length: 240 }, (_, i) => ({ timestampBegin: at / 1000 + i * 60, timestampEnd: at / 1000 + i * 60 + 60, precipRate: rate(i), precipType: 'rain' })) }));
});
test.before(async () => { await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-bow-')); process.env.HUB_RAINBOW = 'http://127.0.0.1:' + srv.address().port; B = require('../core/rainbow').Rainbow; st = require('../core/store').load(); });
test.after(() => srv.close());
test.beforeEach(() => { asked = []; status = 200; at = T0; rate = () => 0; junk = null; delete st.rainbow; fs.rmSync(path.join(process.env.HUB_DATA_DIR, 'rainbow-pictures.json'), { force: true }); });

test('without a key nothing is asked; with one: the right question, the key in the header, and never in what a screen gets', async () => {
  const b = new B(); assert.equal(await b.look(HOME, T0), null); assert.equal(asked.length, 0); rate = (i) => (i >= 40 && i < 70 ? 1.2 : 0);
  const v = await b.configure('  ' + KEY + ' ', HOME, T0); assert.equal(asked.length, 1); assert.equal(asked[0].url, '/nowcast/v1/precip-global/176.17/-37.69'); assert.equal(asked[0].headers['ocp-apim-subscription-key'], KEY);
  assert.equal(v.on, true); assert.equal(v.error, null); assert.ok(!JSON.stringify(v).includes(KEY)); const n = await b.look(HOME, T0); assert.ok(n.mins >= 30 && n.mins <= 41, String(n.mins)); assert.equal(n.dry, false); assert.ok(Math.abs(n.mm - 1.2) < 0.01, 'how hard: ' + n.mm); assert.equal(b.trust(), true); st.rainbow.score = { bowHit: 1, bowFalse: 4 }; assert.equal(b.trust(), false); st.rainbow.score = null; assert.match(b.says(T0), /^rain here in about (30|35|40) min$/);
  await assert.rejects(b.configure('two words', HOME, T0)); assert.equal(st.rainbow.key, KEY); assert.equal((await b.configure('', HOME, T0)).on, false); assert.equal(st.rainbow.key, '');
});
test('asked every ten minutes, a whole month of that is well under the free ten thousand, and it stops by itself', async () => {
  const b = new B(); await b.configure(KEY, HOME, T0); for (let m = 5; m <= 24 * 60; m += 5) { at = T0 + m * MIN; await b.look(HOME, at); } assert.ok(asked.length <= 146 && asked.length * 31 < 5000, String(asked.length));
  const day = Math.floor(T0 / 864e5), n = asked.length; st.rainbow.days = { [day - 31]: 5000, [day - 20]: 9000, [day]: 999 }; let t = T0 + 60 * 60000; at = t; b.last = null; b.triedAt = 0; assert.equal(await b.look(HOME, t), null); assert.equal(asked.length, n, '9,999 in 31 days, whenever their month starts'); assert.match(b.view().error, /used up/); assert.equal(b.used(t), 9999);
  t = T0 + 11 * 864e5; at = t; assert.ok(await b.look(HOME, t), 'the busy day is over a month ago'); assert.equal(b.used(t), 1000); st.rainbow.days = {}; st.rainbow.used = 40; assert.equal(b.used(t), 40, 'what was counted before counts on'); assert.equal(st.rainbow.used, undefined);
});
test('a wrong key, used up, down or gibberish: said plainly, no throw, and not asked again and again', async () => {
  const b = new B(); status = 401; assert.match((await b.configure(KEY, HOME, T0)).error, /accept this key/); assert.equal(b.view().bad, true); await b.look(HOME, T0 + 60 * MIN); assert.equal(asked.length, 1);
  status = 200; assert.equal((await b.configure(KEY, HOME, T0)).error, null, 'the same key again, now it works'); status = 429; assert.ok(await b.look(HOME, T0 + 10 * MIN), 'the last answer still counts for a while'); assert.match(b.view().error, /used up/); assert.equal(b.view().bad, false); assert.equal(await b.look(HOME, T0 + 40 * MIN), null); assert.equal(asked.length, 3);
  for (const j of ['<html>', '{}', '{"forecast":[{"timestampBegin":1,"precipRate":"x"}]}', 'null']) { const c = new B(); st.rainbow.key = KEY; status = 200; junk = j; assert.equal(await c.look(HOME, T0), null, j); assert.match(c.view().error, /can't read/); }
});
test('held against the gauge at home: who saw the rain, who cried wolf, and when Rainbow was wrong', async () => {
  let pts = []; const b = new B(() => pts), run = async (t, bow, hub, mm) => { at = t; rate = () => bow; b.triedAt = 0; await b.look(HOME, t); b.note(t, hub, !hub); pts = Array.from({ length: 13 }, (_, i) => ({ t: t + i * 5 * MIN, total: 1 + (i >= 6 ? mm : 0) })); b.note(t + 50 * MIN, false); };
  await b.configure(KEY, HOME, T0); st.rainbow.open = []; await run(T0 + 60 * MIN, 1, false, 0.5); await run(T0 + 180 * MIN, 1, true, 0); await run(T0 + 300 * MIN, 0, true, 0.5); await run(T0 + 420 * MIN, 0, false, 0); await run(T0 + 540 * MIN, 0.2, false, 0);
  assert.deepEqual(b.view().score, { rain: 2, dry: 2, bowHit: 1, bowFalse: 1, hubHit: 1, hubFalse: 1, oldHit: 1, oldFalse: 1 }); assert.deepEqual(b.view().wrong.map((x) => [x.said, x.fell]), [[0.5, 0], [0, 0.5]]);
  assert.equal((await b.configure('another-key-5678', HOME, T0)).score, null, 'a new key starts anew');
});

// "I just need that live map to be as accurate as possible" (30 December 2026).
const X = (HOME.lon + 180) / 360, Y = (1 - Math.asinh(Math.tan(HOME.lat * Math.PI / 180)) / Math.PI) / 2, KM = 1 / (40075 * Math.cos(HOME.lat * Math.PI / 180)), rainAt = (km, w) => (x, y, t) => Math.hypot(x - X - (km - 40 * (T0 - t) / 3600000) * KM, y - Y) < w * KM;
const pic = () => asked.filter((q) => /radars\//.test(q.url)).length;
test('the map: Rainbow\'s radar pictures of the last hour, finer round home when it rains about there, each square asked for once', async () => {
  const b = new B(); radar = { cover: true, numbers: true, wet: rainAt(-20, 25) }; top = T0; await b.configure(KEY, HOME, T0); const l = await b.map(HOME, T0); assert.deepEqual(l.map((f) => (T0 - f.t) / MIN), [60, 40, 20, 0]); assert.ok(l.every((f) => f.bow === 'dbz_u8' && f.z7.length === 2 && f.path === '/bow/' + f.t));
  const n = pic(); assert.equal(n, 3 + 4 * 6); assert.equal(st.rainbow.cover.ok, true); assert.ok((await b.tile(T0, 5, 31, 19)).length > 100); assert.equal(b.tile(T0, 5, 1, 1), null, 'a screen can\'t have it ask for more'); await b.map(HOME, T0 + 4 * MIN); assert.equal(pic(), n, 'no new picture yet');
  top = T0 + 10 * MIN; const k = await b.map(HOME, top); assert.equal(k[k.length - 1].t, top); assert.equal(pic(), n + 3, 'only the new one, and only round home'); assert.equal(b.used(top), 1 + n + 3); assert.ok(b.tile(top, 5, 30, 20), 'the rest of the country: as it was');
  const d = new B(); radar.wet = () => false; delete st.rainbow; await d.configure(KEY, HOME, T0); asked = []; top = T0; assert.ok((await d.map(HOME, T0)).every((f) => !f.z7.length)); assert.equal(pic(), 3 + 4 * 4, 'dry: the big squares will do');
});
test('the map: no radar for here, or no plain numbers, or new only once an hour', async () => {
  const b = new B(); radar = { cover: false, numbers: true, wet: () => false }; top = T0; await b.configure(KEY, HOME, T0); assert.equal(await b.map(HOME, T0), null); assert.equal(b.view().map, false); const n = pic(); assert.equal(n, 2); top = T0 + 20 * MIN; await b.map(HOME, top); assert.equal(pic(), n, 'not looked for again until tomorrow');
  delete st.rainbow; radar = { cover: true, numbers: false, wet: rainAt(0, 30) }; top = T0; const c = new B(); await c.configure(KEY, HOME, T0); assert.ok((await c.map(HOME, T0)).every((f) => f.bow === '8')); assert.equal(st.rainbow.cover.color, '8');
  delete st.rainbow; const w = rainAt(0, 30); radar = { cover: true, numbers: true, wet: (x, y) => w(x, y, T0) }; const e = new B(); await e.configure(KEY, HOME, T0); assert.equal(await e.map(HOME, T0), null, 'the same rain in every picture: our own knows better when it was taken'); assert.equal(e.view().map, 'slow');
});
// "As up to date as it can be, without my API stuff running out too quick" (2 January 2027).
test('the questions: never over the free ones in any month, not even with rain every day and the map open; a dry day costs little; and it never goes dark', async () => {
  const days = async (n, sky, looked) => { // sky(day): does it rain; looked(hour): is somebody at the map, else it stands open. -> per day
    const b = new B(), out = []; let most = 0, worst = 0, last = 0; st.rainbow = { key: KEY, cover: { at: T0 + 400 * 864e5, ok: true, color: 'dbz_u8' } }; const wets = Array.from({ length: 12 }, (_, i) => draw(() => [50 + i, 255])), dry = draw(() => [0, 0]);
    b.square = function (t, s, now, q, who) { const k = [t, ...s, q || ''].join('/'), had = this.pics.get(k); if (had) return had; if (!this.pay(this.mem(), now, who || 'map')) return Promise.reject(new Error('empty')); const x = Buffer.from(sky(Math.floor((now - T0) / 864e5)) ? wets[t / (10 * MIN) % 12] : dry); const p = Promise.resolve(x); this.pics.set(k, p); return p; };
    b.ask = async function (m, h, now) { if (this.pay(m, now, 'home')) { const r = sky(Math.floor((now - T0) / 864e5)); this.last = { at: now, list: Array.from({ length: 240 }, (_, i) => ({ t: now + i * MIN, mm: r ? 1 : 0 })) }; } this.triedAt = now; };
    for (let d = 0; d < n; d++) { const from = b.used(T0 + d * 864e5); let spent = 0; for (let m = 0; m < 1440; m += 10) { const t = T0 + d * 864e5 + m * MIN, r = sky(d), u = b.used(t); b.snap = t; b.snapAt = t; await b.look(HOME, t, !r); await b.near(HOME, t, r); b.madeAt = 0; const l = await b.map(HOME, t, !looked(m / 60)); if (l) last = l[l.length - 1].t; worst = Math.max(worst, last ? (t - last) / MIN : 0); const v = b.used(t); spent += Math.max(0, v - u); most = Math.max(most, v); } out.push(spent); }
    return { out, most, worst };
  };
  const dry = await days(2, () => false, (h) => h > 7 && h < 8), rain = await days(2, () => true, (h) => h > 7 && h < 9), all = await days(36, () => true, () => true), mixed = await days(36, (d) => d % 7 < 3, (h) => h > 7 && h < 10);
  assert.ok(dry.out[1] < 200 && rain.out[1] < 650, dry.out + ' ' + rain.out); assert.ok(all.most <= 9999 && mixed.most < 9999, all.most + ' ' + mixed.most); assert.ok(all.worst <= 75 && mixed.worst <= 75, 'how old the newest picture ever got: ' + all.worst + ' ' + mixed.worst);
});
test('the pictures are there again after an update of the hub, without paying twice', async () => {
  await new Promise((r) => setTimeout(r, 3300)); fs.rmSync(path.join(process.env.HUB_DATA_DIR, 'rainbow-pictures.json'), { force: true }); // (those of the tests before)
  const b = new B(); radar = { cover: true, numbers: true, wet: rainAt(-20, 25) }; top = T0; await b.configure(KEY, HOME, T0); assert.equal((await b.map(HOME, T0)).length, 4); await new Promise((r) => setTimeout(r, 3300)); assert.ok(fs.existsSync(path.join(process.env.HUB_DATA_DIR, 'rainbow-pictures.json'))); const n = pic(), c = new B(); assert.equal((await c.map(HOME, T0)).length, 4); assert.equal(pic(), n);
});

test('for the cards: one square a picture, twenty minutes apart, once an hour when it\'s dry, and the map has the same square for nothing', async () => {
  const b = new B(), R = require('../core/radar'); radar = { cover: true, numbers: true, wet: rainAt(-60, 25) }; top = T0; await b.configure(KEY, HOME, T0); asked = []; const l = await b.near(HOME, T0, true); assert.deepEqual(l.map((s) => (T0 - s.t) / MIN), [40, 20, 0]); assert.equal(pic(), 3 + 3);
  const at = (e, s) => l[2].g[Math.floor((s + R.HALF) / R.CELL) * R.N + Math.floor((e + R.HALF) / R.CELL)]; assert.equal(at(-60, 0), 25); assert.equal(at(0, 0), 0); const k = R.look(HOME, l, 5); assert.ok(k.move && Math.abs(k.move.x - 40) < 12, JSON.stringify(k.move)); assert.ok(k.coming && k.coming.mins > 35 && k.coming.mins < 80, JSON.stringify(k.coming));
  await b.map(HOME, T0); assert.equal(pic(), 6 + 4 * 6 - 3, 'three of those were here'); const n = pic(); top = T0 + 10 * MIN; await b.near(HOME, top, false); assert.equal(pic(), n + 1, 'it rains on its last picture: it goes on');
  delete st.rainbow; radar.wet = () => false; const d = new B(); top = T0; await d.configure(KEY, HOME, T0); asked = []; for (let m = 0; m <= 180; m += 5) { top = T0 + Math.floor(m / 10) * 10 * MIN; await d.near(HOME, T0 + m * MIN, false); } assert.ok(pic() <= 3 + 4, 'dry: ' + pic());
  status = 500; d.snapAt = 0; assert.ok(Array.isArray(await d.near(HOME, T0 + 200 * MIN, true)), 'no answer: what there is, and no throw'); assert.equal((await d.near(HOME, T0 + 400 * MIN, true)).length, 0, 'too old to say anything');
});
