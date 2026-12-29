'use strict';
// The rain gauges in the towns the rain comes from (core/gauges.js), and what they do to the rain warning, with a pretend Weather Underground.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = { lat: -37.7, lon: 176.2 }, T0 = Date.UTC(2026, 11, 29, 1, 0); let asked = [], rates = {}, status = 200, late = 0, G, R;
const srv = http.createServer((q, r) => {
  asked.push(q.url); r.statusCode = status; if (status !== 200) return r.end('{}'); const u = new URL(q.url, 'http://x'); assert.equal(u.searchParams.get('apiKey'), 'k1');
  if (u.pathname === '/v3/location/near') { const id = 'S' + Math.round(-u.searchParams.get('geocode').split(',')[0] * 1000); return r.end(JSON.stringify({ location: { stationId: [id + 'c', id + 'far', id + 'a', id + 'bad'], distanceKm: [4, 30, 1, 0.5], qcStatus: [1, 1, 1, -1] } })); }
  const id = u.searchParams.get('stationId'); if (rates[id] === undefined) { r.statusCode = 204; return r.end(); }
  r.end(JSON.stringify({ observations: [{ stationID: id, obsTimeUtc: new Date(T0 - late).toISOString(), metric: { precipRate: rates[id] } }] }));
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
