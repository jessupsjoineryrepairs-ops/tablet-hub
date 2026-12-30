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
test('never without a key, not for a while after a refusal, and three hundred times a day at most', async () => {
  asked = []; assert.deepEqual(await new G(() => '').look([TOWN], T0), []); assert.equal(asked.length, 0);
  const g = new G(() => 'k1'); status = 429; await g.look([TOWN], T0); const n = asked.length; await g.look([TOWN], T0 + 3600000); assert.equal(asked.length, n); status = 200; await g.look([TOWN], T0 + 4 * 3600000); assert.ok(asked.length > n);
  const h = new G(() => 'k1'); asked = []; for (let i = 0; i < 400; i++) { h.read.clear(); await h.rain(TOWN, T0 + i); } assert.equal(asked.length, 300);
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
