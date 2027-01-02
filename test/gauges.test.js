'use strict';
// The rain gauges in the towns the rain comes from (core/gauges.js), and what they do to the rain warning, with a pretend Weather Underground.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = { lat: -37.7, lon: 176.2 }, T0 = Date.UTC(2026, 11, 29, 1, 0); let asked = [], rates = {}, status = 200, late = 0, G, R, totals = {};
const srv = http.createServer((q, r) => {
  asked.push(q.url); r.statusCode = status; if (status !== 200) return r.end('{}'); const u = new URL(q.url, 'http://x'); assert.equal(u.searchParams.get('apiKey'), 'k1');
  if (u.pathname === '/v3/location/near') { const id = 'S' + Math.round(-u.searchParams.get('geocode').split(',')[0] * 1000); return r.end(JSON.stringify({ location: { stationId: [id + 'c', id + 'far', id + 'a', id + 'bad'], distanceKm: [4, 30, 1, 0.5], qcStatus: [1, 1, 1, -1] } })); }
  const id = u.searchParams.get('stationId'); if (rates[id] === undefined) { r.statusCode = 204; return r.end(); }
  r.end(JSON.stringify({ observations: [{ stationID: id, obsTimeUtc: new Date(T0 - late).toISOString(), metric: { precipRate: rates[id], precipTotal: totals[id] } }] }));
});
test.before(async () => { await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-gauge-')); process.env.HUB_WU_API = 'http://127.0.0.1:' + srv.address().port; G = require('../core/gauges').Gauges; R = require('../core/radar'); });
test.after(() => srv.close());
const TOWN = { name: 'Matamata', lat: -37.81, lon: 175.773 };

test('the nearest good station that answers says how hard it rains; asked again only after ten minutes, looked up once a month', async () => {
  const g = new G(() => 'k1'); rates = { S37810c: 1.8 }; asked = []; assert.equal(await g.rain(TOWN, T0), 1.8); assert.equal(asked.length, 3); assert.match(asked[1], /S37810a/);
  assert.equal(await g.rain(TOWN, T0 + 5 * 60000), 1.8); assert.equal(asked.length, 3); rates.S37810a = 0; assert.equal(await g.rain(TOWN, T0 + 10 * 60000), 0); assert.equal(asked.length, 4);
  late = 3600000; assert.equal(await g.rain(TOWN, T0 + 20 * 60000), null); late = 0; // an old reading says nothing
});
test('never without a key, not for a while after a refusal, and 450 times a day at most, 200 for a week after a refusal', async () => {
  asked = []; assert.deepEqual(await new G(() => '').look([TOWN], T0), []); assert.equal(asked.length, 0);
  const g = new G(() => 'k1'); status = 429; await g.look([TOWN], T0); const n = asked.length; await g.look([TOWN], T0 + 3600000); assert.equal(asked.length, n); status = 200; await g.look([TOWN], T0 + 4 * 3600000); assert.ok(asked.length > n);
  const db = require('../core/store').load(), h = new G(() => 'k1'); db.wuAsked = {}; asked = []; for (let i = 0; i < 400; i++) { h.read.clear(); await h.rain(TOWN, T0 + i); } assert.equal(asked.length, 200);
  const k = new G(() => 'k1'), week = T0 + 9 * 86400000; db.wuAsked = { [Math.floor(week / 3600000)]: [850, 0] }; asked = []; late = T0 - week; for (let i = 0; i < 600; i++) { k.read.clear(); await k.rain(TOWN, week + i); } assert.equal(asked.length, 450); late = 0;
});
test('which towns the rain passes: from the west Matamata, the Kaimais, not Rotorua; from the south-east others', () => {
  const w = R.onTheWay(HOME, { x: 50, y: -8 }); assert.ok(w.length >= 2 && w.length <= 6); const names = w.map((t) => t.name); assert.ok(names.includes('Matamata'), names.join()); { const e = R.onTheWay({ lat: -37.7, lon: 176.17 }, { x: 48, y: 13 }).map((t) => t.name); assert.ok(e.includes('Matamata') && e.includes('the Kaimais') && e.includes('Te Aroha'), 'the rain of 29 December 2026: ' + e.join()); } assert.ok(!names.includes('Rotorua') && !names.includes('Whakatāne')); assert.ok(w.every((t, i) => !i || t.mins >= w[i - 1].mins));
  assert.ok(R.onTheWay(HOME, { x: -30, y: -30 }).every((t) => t.lon > HOME.lon - 0.05)); assert.deepEqual(R.onTheWay(HOME, { x: 1, y: 1 }), []);
});
test('rain in Matamata now: told, with how long; dry there: not told, whatever an old picture says; a fresh picture counts by itself', () => {
  const at = (rate, mins) => [{ name: 'Matamata', rate, mins, km: 40, side: 'west' }], say = () => ({ wet: false, speed: 50, coming: { mins: 45, km: 38, where: 'Matamata', side: 'west', heavy: false } });
  const a = R.settle(say(), at(1.4, 48), 60); assert.equal(R.words(a.coming).text, 'Raining in Matamata now, here in about 50 min'); assert.deepEqual(a.gauges, [{ name: 'Matamata', rate: 1.4 }]);
  const b = R.settle(say(), at(0, 48), 60); assert.equal(b.coming, null); assert.equal(b.dry, true); assert.ok(R.settle(say(), at(0, 48), 5).coming, 'a fresh picture'); assert.ok(R.settle(say(), at(0, 95), 60).coming, 'a gauge somewhere else');
  const c = R.settle({ wet: false, speed: 50, coming: null }, at(12, 48), 60); assert.equal(R.words(c.coming).title, 'Heavy rain is coming'); assert.ok(R.settle(say(), [], 60).coming, 'no gauges: the radar alone');
});

// "It showed that there was a shower passing by, but there wasn't" (30 December 2026).
test('what the radar has is held against what the gauges caught: half of it gets down, or nothing does; a broken gauge has no say', async () => {
  const MIN = 60000, g = new Uint8Array(R.N * R.N).fill(25), still = { x: 0, y: 0 }, pts = (mm, from) => [60, 40, 20, 5].map((m, i) => ({ t: T0 - m * MIN, total: (from || 0) + mm * i / 3 })); // 25 dBZ everywhere: 1.3 mm an hour
  const none = R.ground(g, still, T0 - 60 * MIN, T0, [{ x: 0, y: 0, pts: pts(0, 4) }, { x: -40, y: 0, pts: pts(0, 1) }]); assert.equal(none.fell, 0); assert.ok(none.said > 2 && none.much < 0.15, JSON.stringify(none));
  assert.equal(R.ground(g, still, T0 - 60 * MIN, T0, [{ x: 0, y: 0, pts: pts(1.3) }]).much, 1); const half = R.ground(g, still, T0 - 60 * MIN, T0, [{ x: 0, y: 0, pts: pts(0.5) }]).much; assert.ok(half > 0.4 && half < 0.65, String(half));
  assert.equal(R.ground(new Uint8Array(R.N * R.N), still, T0, T0, [{ x: 0, y: 0, pts: pts(0) }]), null, 'dry on the radar: nothing to tell'); assert.equal(R.ground(g, still, T0, T0, [{ x: 0, y: 0, pts: pts(0).slice(-1) }]), null, 'looked once'); assert.equal(R.ground(g, still, T0, T0 + 90 * MIN, [{ x: 0, y: 0, pts: pts(0) }]), null, 'an old reading');
  assert.ok(Math.abs(R.caught([{ t: 1, total: 5 }, { t: 2, total: 5.5 }, { t: 3, total: 0.25 }], 0).mm - 0.75) < 1e-9, 'past midnight it starts at nothing');
  const w = new G(() => 'k1'), id = 'S37810a'; rates = { [id]: 0 }; totals = { [id]: 0 }; require('../core/store').load().rainGauges = {}; await w.look([TOWN], T0); late = -10 * MIN; let l = await w.look([TOWN], T0 + 10 * MIN); assert.deepEqual(l[0].pts, [], 'never caught anything: it may be broken');
  totals[id] = 0.25; late = -20 * MIN; l = await w.look([TOWN], T0 + 20 * MIN); assert.deepEqual(l[0].pts.map((p) => p.total), [0, 0, 0.25]); late = 0;
});

// "Can you grab the information from their ones and bring it into mine?" (2 January 2027)
test('the stations round home: the middle of what they say, without the one that is broken, old or in the sun; never the one at home', () => {
  const { together } = require('../core/gauges'), MIN = 60000, pts = (...l) => l.map((total, i) => ({ t: T0 - (l.length - 1 - i) * 15 * MIN, total })), s = (o) => Object.assign({ km: 3, t: T0, temp: 18, hum: 80, press: 1015, wind: 10, gust: 20, dir: 350, rate: 0, total: 1, works: true, pts: pts(1, 1, 1, 1) }, o);
  const a = together([s({}), s({ temp: 18.6, dir: 10 }), s({ temp: 27 })], { temp: 18.2 }, T0); assert.equal(a.n, 3); assert.equal(a.temp, 18.3); assert.ok(a.dir < 10 || a.dir > 350, String(a.dir)); assert.deepEqual([a.wet, a.dry], [0, 3]);
  assert.equal(together([s({}), s({ t: T0 - 60 * MIN })], null, T0), null, 'an old one is no second one'); assert.equal(together([s({ temp: -40 }), s({ press: 20 })], null, T0).temp, 18); assert.equal(together([s({ temp: -40 }), s({ press: 20 })], null, T0).press, 1015);
  const b = together([s({ pts: pts(1, 1, 1.25, 1.25) }), s({ rate: 0.6 }), s({ works: false })], null, T0); assert.deepEqual([b.wet, b.dry], [2, 0], 'one that never caught anything does not say it is dry'); assert.equal(together([s({ rate: 90 }), s({}), s({})], null, T0).wet, 0, 'a garden hose');
});
test('they are asked three at a time, not the one at home, and one that is silent makes room for the next', async () => {
  const g = new G(() => 'k1'), db = require('../core/store').load(); delete db.nearStations; db.rainTight = 0; asked = []; rates = { S37700a: 0, S37700far: 1 }; totals = {}; const none = await g.nearby(HOME, 'S37700a', T0, false, {}); assert.equal(none, null); assert.ok(!asked.some((u) => /stationId=S37700(a|far|bad)/.test(u)), asked.join());
  rates = { S37700a: 0.5, S37700c: 0.5 }; asked = []; const h = new G(() => 'k1'); delete db.nearStations; const two = await h.nearby(HOME, 'mine', T0, false, {}); assert.equal(two.n, 2); assert.equal(two.wet, 2); const n = asked.length; await h.nearby(HOME, 'mine', T0 + 10 * 60000, true, {}); assert.equal(asked.length, n); late = -15 * 60000; await h.nearby(HOME, 'mine', T0 + 15 * 60000, true, {}); assert.equal(asked.length, n + 2); late = 0; assert.equal(h.beside(T0 + 70 * 60000), null);
  assert.ok(!asked.some((u) => /-37\.70\d|176\.20\d/.test(u)), 'no nearer than a kilometre');
});

// 3 January 2027, 0:13: at 11:35 pm on the map it rained lightly at home, and the gauge had measured 39.6 mm an hour then. What it says now is no use for that, and its total had started again at midnight.
test('how hard it rained before, from what a gauge caught, over midnight too', () => {
  const { paces } = require('../core/gauges'), M = 60000, zero = Date.UTC(2027, 0, 2, 11), pts = []; let sum = 10;
  for (let m = -150; m <= 30; m += 5) { if (m === 0) sum = 0; sum += m > -35 && m <= -25 ? 3.3 : m > 0 ? 0.25 : 0; pts.push({ t: zero + m * M, total: sum }); }
  const l = paces(pts, zero + 30 * M), at = (m) => (l.find((x) => x[0] === zero + m * M) || [0, 0])[1]; assert.equal(at(-25), 39.6); assert.equal(at(-60), 0); assert.ok(at(30) > 2 && at(30) < 4, String(at(30))); assert.ok(l.every((x) => x[1] < 45), 'midnight is no cloudburst');
  assert.equal(paces([], zero), null); assert.equal(paces(pts.slice(0, 1), zero), null); assert.ok(paces([pts[0], pts[20]], pts[20].t).length === 0, 'nothing known in between: nothing said');
});
