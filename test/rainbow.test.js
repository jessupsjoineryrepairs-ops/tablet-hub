'use strict';
// Rainbow.ai's look at the rain (core/rainbow.js), with a pretend one that answers as its documents say.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = { lat: -37.6912, lon: 176.1678 }, MIN = 60000, T0 = Date.UTC(2026, 11, 29, 22, 0), KEY = 'a-pretend-key-1234'; let asked = [], status = 200, at = T0, rate = () => 0, junk = null, B, st;
const srv = http.createServer((q, r) => {
  asked.push(q); r.statusCode = status; if (junk != null) return r.end(junk); if (status !== 200) return r.end('{"code":"quota_exceeded"}');
  r.end(JSON.stringify({ forecast: Array.from({ length: 240 }, (_, i) => ({ timestampBegin: at / 1000 + i * 60, timestampEnd: at / 1000 + i * 60 + 60, precipRate: rate(i), precipType: 'rain' })) }));
});
test.before(async () => { await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-bow-')); process.env.HUB_RAINBOW = 'http://127.0.0.1:' + srv.address().port; B = require('../core/rainbow').Rainbow; st = require('../core/store').load(); });
test.after(() => srv.close());
test.beforeEach(() => { asked = []; status = 200; at = T0; rate = () => 0; junk = null; delete st.rainbow; });

test('without a key nothing is asked; with one: the right question, the key in the header, and never in what a screen gets', async () => {
  const b = new B(); assert.equal(await b.look(HOME, T0), null); assert.equal(asked.length, 0); rate = (i) => (i >= 40 && i < 70 ? 1.2 : 0);
  const v = await b.configure('  ' + KEY + ' ', HOME, T0); assert.equal(asked.length, 1); assert.equal(asked[0].url, '/nowcast/v1/precip-global/176.17/-37.69'); assert.equal(asked[0].headers['ocp-apim-subscription-key'], KEY);
  assert.equal(v.on, true); assert.equal(v.error, null); assert.ok(!JSON.stringify(v).includes(KEY)); const n = await b.look(HOME, T0); assert.ok(n.mins >= 30 && n.mins <= 41, String(n.mins)); assert.equal(n.dry, false); assert.match(b.says(T0), /^rain here in about (30|35|40) min$/);
  await assert.rejects(b.configure('two words', HOME, T0)); assert.equal(st.rainbow.key, KEY); assert.equal((await b.configure('', HOME, T0)).on, false); assert.equal(st.rainbow.key, '');
});
test('asked every ten minutes, a whole month of that is well under the free ten thousand, and it stops by itself', async () => {
  const b = new B(); await b.configure(KEY, HOME, T0); for (let m = 5; m <= 24 * 60; m += 5) { at = T0 + m * MIN; await b.look(HOME, at); } assert.ok(asked.length <= 146 && asked.length * 31 < 5000, String(asked.length));
  st.rainbow.used = 8000; const n = asked.length; st.rainbow.month = '2026-12'; const later = T0 + 25 * 60 * MIN; assert.ok(new Date(later).toISOString().startsWith('2026-12')); at = later; assert.equal(await b.look(HOME, later), null); assert.equal(asked.length, n); assert.match(b.view().error, /next month/);
  at = Date.UTC(2027, 0, 1, 1); assert.ok(await b.look(HOME, at)); assert.equal(st.rainbow.used, 1);
});
test('a wrong key, used up, down or gibberish: said plainly, no throw, and not asked again and again', async () => {
  const b = new B(); status = 401; assert.match((await b.configure(KEY, HOME, T0)).error, /accept this key/); assert.equal(b.view().bad, true); await b.look(HOME, T0 + 60 * MIN); assert.equal(asked.length, 1);
  status = 200; assert.equal((await b.configure(KEY, HOME, T0)).error, null, 'the same key again, now it works'); status = 429; assert.ok(await b.look(HOME, T0 + 10 * MIN), 'the last answer still counts for a while'); assert.match(b.view().error, /used up/); assert.equal(b.view().bad, false); assert.equal(await b.look(HOME, T0 + 40 * MIN), null); assert.equal(asked.length, 3);
  for (const j of ['<html>', '{}', '{"forecast":[{"timestampBegin":1,"precipRate":"x"}]}', 'null']) { const c = new B(); st.rainbow.key = KEY; status = 200; junk = j; assert.equal(await c.look(HOME, T0), null, j); assert.match(c.view().error, /can't read/); }
});
test('held against the gauge at home: who saw the rain, who cried wolf, and when Rainbow was wrong', async () => {
  let pts = []; const b = new B(() => pts), run = async (t, bow, hub, mm) => { at = t; rate = () => bow; b.triedAt = 0; await b.look(HOME, t); b.note(t, hub); pts = Array.from({ length: 13 }, (_, i) => ({ t: t + i * 5 * MIN, total: 1 + (i >= 6 ? mm : 0) })); b.note(t + 50 * MIN, false); };
  await b.configure(KEY, HOME, T0); st.rainbow.open = []; await run(T0 + 60 * MIN, 1, false, 0.5); await run(T0 + 180 * MIN, 1, true, 0); await run(T0 + 300 * MIN, 0, true, 0.5); await run(T0 + 420 * MIN, 0, false, 0); await run(T0 + 540 * MIN, 0.2, false, 0);
  assert.deepEqual(b.view().score, { rain: 2, dry: 2, bowHit: 1, bowFalse: 1, hubHit: 1, hubFalse: 1 }); assert.deepEqual(b.view().wrong.map((x) => [x.said, x.fell]), [[0.5, 0], [0, 0.5]]);
  assert.equal((await b.configure('another-key-5678', HOME, T0)).score, null, 'a new key starts anew');
});
