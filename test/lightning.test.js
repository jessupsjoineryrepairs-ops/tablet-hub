'use strict';
// "Lightning is coming" (core/lightning.js), with a pretend satellite store that hands out files like the real one.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), zlib = require('zlib'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = { lat: -37.7, lon: 176.2 }, MIN = 60000, T0 = Date.UTC(2026, 11, 31, 1, 0); // in the afternoon: no sun on the sea there
const u64 = (n) => { const b = Buffer.alloc(8, n < 0 ? 255 : 0); if (n >= 0) b.writeBigUInt64LE(BigInt(n)); return b; }, hex = (s) => Buffer.from(s, 'hex');
// A file the way NOAA packs them: a table of contents, and for each list what kind of numbers it has, how they're packed and where the pieces are.
function file(lists) {
  let b = Buffer.from('\x89HDF\r\n\x1a\n\x02'.padEnd(48, '\0'), 'latin1'); const put = (x) => { const at = b.length; b = Buffer.concat([b, x]); return at; }, names = [];
  for (const [name, v] of Object.entries(lists)) {
    const raw = Buffer.alloc(2048 * 4); v.forEach((x, i) => raw.writeFloatLE(x, i * 4)); const mixed = Buffer.alloc(raw.length); for (let i = 0; i < 2048; i++) for (let k = 0; k < 4; k++) mixed[k * 2048 + i] = raw[i * 4 + k];
    const data = zlib.deflateSync(mixed), to = put(data), sizes = Buffer.alloc(8); sizes.writeUInt32LE(data.length);
    const tree = v.length ? put(Buffer.concat([Buffer.from('TREE\x01\x00\x01\x00', 'latin1'), u64(-1), u64(-1), sizes, u64(0), u64(0), u64(to)])) : -1;
    const msg = (t, x) => { const h = Buffer.alloc(4); h[0] = t; h.writeUInt16LE(x.length, 1); return Buffer.concat([h, Buffer.alloc(2), x]); };
    const all = Buffer.concat([msg(1, Buffer.concat([hex('02010101'), u64(v.length), u64(-1)])), msg(3, hex('11201f000400000000002000170800177f000000')), msg(11, hex('02020200010001000400000001000100010005000000')), msg(8, Buffer.concat([hex('030202'), u64(tree), hex('0008000004000000')]))]);
    const head = Buffer.from('OHDR\x02\x0d\0\0', 'latin1'); head.writeUInt16LE(all.length, 6); names.push([name, put(Buffer.concat([head, all, Buffer.alloc(4)]))]);
  }
  for (const [name, at] of names) put(Buffer.concat([Buffer.from([name.length]), Buffer.from(name), u64(at)])); put(Buffer.alloc(40)); return b;
}
let sky = () => [], asked = { list: 0, files: 0 }, off = false, L; // sky(t): the flashes of the twenty seconds from t, as [km east, km south] of home
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); if (off) { r.statusCode = 503; return r.end(); }
  if (u.pathname === '/') { asked.list++; const from = u.searchParams.get('start-after'), l = []; assert.strictEqual(u.searchParams.get('prefix'), 'GLM-L2-LCFA/'); for (let t = Math.floor((L.timeOf(from) - MIN) / 20000) * 20000; t <= now_ - 40000 && l.length < 400; t += 20000) { const k = L.keyAt(t) + '0_e0_c0.nc'; if (k > from) l.push(k); } return r.end('<ListBucketResult>' + l.map((k) => '<Contents><Key>' + k + '</Key></Contents>').join('') + '</ListBucketResult>'); }
  asked.files++; const l = sky(L.timeOf(u.pathname)); r.end(file({ flash_lat: [20].concat(l.map((p) => HOME.lat - p[1] / 111.2)), flash_lon: [-90].concat(l.map((p) => HOME.lon + p[0] / 111.32 / Math.cos((HOME.lat - p[1] / 222.4) * Math.PI / 180))) }));
});
let now_ = T0;
test.before(async () => { await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-zap-')); process.env.HUB_LIGHTNING = 'http://127.0.0.1:' + srv.address().port; L = require('../core/lightning'); });
test.after(() => srv.close());
// Runs the clock, a look every 20 seconds (or what's asked for), and says what was told at which minute.
async function run(mins, f, o, start) {
  const t0 = start || T0, said = [], w = new L.Lightning(() => HOME, o); w.box = {}; sky = (t) => f((t - t0) / MIN); w.on('coming', (c) => said.push(Object.assign({ m: Math.round((now_ - t0) / MIN), pop: true }, c))); w.on('card', (c) => said.push(Object.assign({ m: Math.round((now_ - t0) / MIN) }, c)));
  asked = { list: 0, files: 0 }; for (now_ = t0; now_ <= t0 + mins * MIN; now_ += 20000) await w.check(now_); now_ -= 20000; return { w, said, pops: said.filter((c) => c.pop) };
}
// A storm at (x, y) at the start, moving vx, vy km an hour, with a flash in one of so many files, now and then.
const luck = (k) => { const v = Math.sin(k * 12.9898 + 4) * 43758.5453; return v - Math.floor(v); }, near = (x, y, k = ++nth) => [x + (luck(k) - 0.5) * 14, y + (luck(k + 0.5) - 0.5) * 14]; let nth = 0;
const storm = (x, y, vx, vy, every = 3) => (m) => (luck(Math.round(m * 3)) < 1 / every ? [near(x + vx * m / 60, y + vy * m / 60)] : []);

test('a storm that comes this way: told beforehand, then that it\'s close, then that it has passed', async () => {
  const { pops, said, w } = await run(170, storm(-60, 10, 45, -5)); // here after 80 minutes
  assert.strictEqual(pops.length, 2, JSON.stringify(pops)); assert.strictEqual(pops[0].title, 'Lightning is coming'); assert.match(pops[0].text, /^\d+ km (west|south-west), here in about \d+ min$/); assert.ok(pops[0].m >= 2 && pops[0].m <= 50, 'at ' + pops[0].m); assert.ok(pops[0].at > T0);
  assert.strictEqual(pops[1].title, 'Lightning is close'); assert.match(pops[1].text, /Stay inside$/); assert.ok(pops[1].m >= 45 && pops[1].m <= 78, 'close at ' + pops[1].m); assert.strictEqual(pops[1].id, pops[0].id);
  const end = said[said.length - 1]; assert.strictEqual(end.title, 'Lightning has passed'); assert.ok(end.m > 110 && end.m < 150, 'passed at ' + end.m); assert.strictEqual(w.card(now_).was, 'over');
});
test('a storm that goes by at a distance, and one that goes away: nothing is told', async () => {
  assert.deepStrictEqual((await run(90, storm(-60, -70, 60, 0))).said, []);
  const { said, w } = await run(60, storm(50, 0, 50, 0)); assert.deepStrictEqual(said, []); assert.match(w.next(now_), /lightning about \d+ km east of here, not heading this way/);
});
test('a flash or two on their own are no storm', async () => {
  const { said, w } = await run(60, (m) => (Math.abs(m - 9.33) < 0.1 || Math.abs(m - 49.33) < 0.1 ? [[-15, 5]] : [])); assert.deepStrictEqual(said, []); assert.match(w.next(now_), /nothing close/);
});
test('with thunder in the forecast of two services, two flashes are enough', async () => {
  const two = (m) => (Math.abs(m - 10) < 0.1 || Math.abs(m - 14) < 0.1 ? [[-22, 5]] : []); assert.strictEqual((await run(30, two, { storms: () => 2 })).pops.length, 1); assert.strictEqual((await run(30, two, { storms: () => 0 })).pops.length, 0);
});
test('the evening sun on the sea isn\'t lightning; with hard rain on the radar at that place it is', async () => {
  const six = Date.UTC(2026, 11, 30, 6, 0); assert.ok(L.mirror(six, -37.6, 176.4) < L.SUN); assert.ok(L.mirror(T0, -37.6, 176.4) > 40); // seven in the evening
  const glitter = (m) => (luck(Math.round(m * 3)) < 0.7 ? [near(20, -10), near(25, -15), near(15, -12)] : []); let r = await run(30, glitter, { storms: () => 1 }, six); assert.deepStrictEqual(r.said, []); assert.strictEqual(r.w.hits.length, 0);
  r = await run(30, glitter, { rain: (x, y) => (Math.hypot(x - 20, y + 10) < 40 ? 45 : 0) }, six); assert.ok(r.pops.length >= 1); assert.match(r.pops[0].title, /^Lightning is/);
});
test('nothing about: one small file every two minutes; lightning seen: all of them, and what went before', async () => {
  const r = await run(40, () => []); assert.ok(asked.files <= 21 && asked.files >= 18, 'files ' + asked.files); assert.strictEqual(r.w.awake(now_), false); assert.strictEqual(r.w.next(now_), 'No lightning within 400 km.');
  const q = await run(30, storm(-150, 0, 10, 0, 1)); assert.ok(q.w.awake(now_)); assert.ok(asked.files > 80, 'files ' + asked.files); assert.ok(q.w.hits.length > 60); assert.strictEqual(new Set(q.w.hits.map((h) => h.t)).size, q.w.hits.length, 'none counted twice');
});
test('switched off, or no answer from the satellite: nothing is made up', async () => {
  const store = require('../core/store'); store.load().settings.lightningWatch = false; let r = await run(10, storm(-20, 0, 30, 0)); assert.strictEqual(asked.list, 0); assert.deepStrictEqual(r.said, []); store.load().settings.lightningWatch = true;
  r = await run(20, () => []); off = true; now_ += 20 * MIN; await assert.rejects(r.w.check(now_), /satellite answered 503/); off = false; assert.strictEqual(r.w.next(now_), '');
});
test('the satellite goes quiet with a card up: after half an hour the card goes, and switched off it goes at once', async () => {
  const { w, said } = await run(60, storm(-60, 10, 45, -5)); const n = said.length, up = w.card(now_); assert.notStrictEqual(up.was, 'over'); const last = Math.max(up.last, w.at);
  w.born = T0; assert.strictEqual(w.stale(now_), false, 'news a moment ago'); assert.strictEqual(w.stale(last + 20 * MIN), false); assert.strictEqual(w.stale(last + 45 * MIN), true);
  assert.strictEqual(said.length, n + 1); assert.deepStrictEqual([said[n].was, said[n].title, said[n].id], ['over', 'Can\'t see the lightning now', up.id]); assert.strictEqual(w.stale(last + 50 * MIN), false, 'once');
  const b = await run(60, storm(-60, 10, 45, -5)); b.w.on_ = () => false; assert.strictEqual(b.w.stale(now_), true); assert.strictEqual(b.w.card(now_).title, 'Lightning warnings are off');
});
test('Nova says it when asked', () => {
  const { answer } = require('../core/answers'), o = { lightning: 'No lightning within 400 km.' };
  for (const q of ['Is there any lightning about?', 'is there lightning coming', 'how close is the lightning', 'any thunderstorms about']) assert.strictEqual(answer(q, o), o.lightning, q); assert.notStrictEqual(answer('will there be thunder tomorrow', o), o.lightning);
});
