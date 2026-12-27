'use strict';
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-trail-'));
const T = require('../core/trail'), now = Date.now(), at = (min, n, e, acc) => ({ t: now - min * 60000, lat: 10 + n / 111195, lon: 20 + e / 109500, acc: acc || 15 });
test('where the bike was: every sighting once, kept over a restart, old ones and nonsense left out', () => {
  assert.strictEqual(T.any(), false); assert.strictEqual(T.add([at(60, 0, 0), at(30, 500, 0), at(60, 0, 0), { t: now, lat: 0, lon: 0 }, { t: now, lat: 'x', lon: 1 }, null, at(-60, 0, 0), at(70 * 1440, 0, 0)]), 2);
  assert.strictEqual(T.add([at(60, 0, 0), at(45, 250, 0)]), 1); T._forget(); const d = T.day(now - 86400000, now + 1); assert.deepStrictEqual(d.stops.map((s) => s.from), [60, 45, 30].map((m) => now - m * 60000)); assert.strictEqual(d.last.t, now - 30 * 60000); assert.ok(d.times.length);
  assert.strictEqual(T.day(now - 50 * 60000, now).stops.length, 2, 'only the day that is asked for');
  assert.strictEqual(fs.statSync(path.join(process.env.HUB_DATA_DIR, 'bike-trail.json')).mode & 0o77, 0, 'nobody else on the tablet can read it');
});
test('a stay is one stop with a from and a to, and one wild spot is left out', () => {
  const s = T.stops([at(100, 0, 0), at(90, 20, 10, 8), at(80, 5, 20), at(70, 900, 0), at(68, 90000, 0), at(66, 1000, 0), at(20, 1010, 0)]);
  assert.deepStrictEqual(s.map((x) => [x.n, Math.round((x.to - x.from) / 60000)]), [[3, 20], [1, 0], [2, 46]]); assert.strictEqual(s[0].acc, 8, 'the surest of them');
  assert.ok(Math.abs(T.far(at(0, 0, 0), at(0, 300, 400)) - 500) < 5);
});
