'use strict';
// A new top gust on the hub as soon as can be, without running out of the questions that the Weather Underground key may ask in a day. With a pretend Weather Underground and a pretend clock.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-gust-')); process.env.HUB_WU_API = 'http://wu';
const net = require('../core/net'), store = require('../core/store'), calls = require('../core/wucalls'), { Weather } = require('../core/weather');
const Real = Date, MIN = 60000, HOUR = 60 * MIN; let NOW = 0, asked = [], now = {}, rows = [], code = 200;
class Clock extends Real { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
const day = new Real(2027, 0, 2, 9, 0).getTime(), iso = (t) => new Real(t).toISOString(), db = store.load();
test.before(() => { global.Date = Clock; store.save = () => {};
  net.request = async (m, url) => {
    const p = url.slice(9).split('?')[0]; asked.push({ p, t: NOW }); if (code !== 200) return { status: code, body: '' };
    if (/current/.test(p)) return { status: 200, body: JSON.stringify({ observations: [{ stationID: 'ITEST1', obsTimeUtc: iso(now.t || NOW), lat: -41, lon: 174, metric: Object.assign({ temp: 18, windSpeed: 5, windGust: 8, precipRate: 0, precipTotal: 0 }, now) }] }) };
    if (/history\/all/.test(p)) { const l = rows.filter((r) => r.shown <= NOW); return l.length ? { status: 200, body: JSON.stringify({ observations: l.map((r) => ({ obsTimeUtc: iso(r.t), metric: { windgustHigh: r.gust } })) }) } : { status: 204, body: '' }; }
    return { status: 404, body: '' };
  }; });
test.after(() => { global.Date = Real; });
const fresh = (at) => { NOW = at; asked = []; rows = []; now = {}; code = 200; for (const k of ['wuAsked', 'gustToday', 'rainTight', 'weatherLast', 'weatherLive', 'weatherPlace']) delete db[k]; db.weather = { stationId: 'ITEST1', apiKey: 'k', units: 'm', consoleIp: '' }; const w = new Weather(); w.wetSoon = () => 0; return w; };
const run = async (w, mins, each) => { for (const end = NOW + mins * MIN; NOW < end; NOW += 15000) { if (each) each(NOW); await w.tick(); } };
const top = (w) => w.view().data.gustTop, count = (what) => asked.filter((a) => what.test(a.p)).length;

test('once a minute while it blows, every five minutes when it is calm, and in between when rain is about', async () => {
  const w = fresh(day); await w.refresh(); assert.equal(w.pace().gap, 300); assert.equal(w.view().data.every, 5);
  w.wetSoon = () => 0.4; assert.equal(w.pace().gap, 180, 'the rain cards go by this gauge too'); w.wetSoon = () => 0;
  now = { windGust: 31 }; NOW += 5 * MIN; await w.refresh(); assert.ok(w.pace().gap >= 60 && w.pace().gap <= 90, String(w.pace().gap)); assert.equal(w.view().data.every, 1); asked = []; await run(w, 10); const n = count(/current/); assert.ok(n >= 7 && n <= 11, String(n));
  now = { windGust: 14 }; await run(w, 25); assert.equal(w.pace().gap, 180, 'a good deal less than today\'s strongest: no new top gust is near');
});
test('a gust between two readings shows as soon as Weather Underground has its five minutes', async () => {
  const w = fresh(day); now = { windGust: 20 }; for (let i = 0; i <= 12; i++) { const t = day + i * 5 * MIN - 2000; rows.push({ t, shown: t + 20000, gust: i === 8 ? 30.4 : 20 }); }
  let saw = 0; await run(w, 55, () => { if (!saw && w.data && top(w) === 30.4) saw = NOW; }); assert.ok(saw, 'never'); assert.ok(saw - rows[8].t < 2 * MIN, (saw - rows[8].t) / MIN + ' minutes after the line was there'); assert.equal(w.view().data.gustTopAt, rows[8].t);
  const h = count(/history/); assert.ok(h >= 10 && h <= 13, 'once for each line: ' + h);
});
test('a gust that the console sends here shows at once, and stays the top gust when Weather Underground never heard of it, also after a restart', async () => {
  const w = fresh(day), seen = []; now = { windGust: 12 }; await w.refresh(); w.on('change', (v) => seen.push(v.data.gustTop)); const send = (gust, wind) => w.ingestLocal(new URLSearchParams({ ID: 'hub', windgustmph: String(gust / 1.609344), windspeedmph: String((wind || 5) / 1.609344), tempf: '64' }));
  send(14); NOW += 300; send(30.4); assert.deepEqual(seen, [14, 30.4], 'also within a second of the one before'); assert.equal(w.view().data.gust, 30.4); NOW += 12000; send(9); assert.equal(top(w), 30.4); assert.equal(w.view().data.gust, 9);
  for (let i = 0; i < 30; i++) { NOW += MIN; send(10); } rows = [{ t: NOW - MIN, shown: 0, gust: 15 }]; w.lastHist = 0; await w.refresh(); assert.equal(top(w), 30.4, 'the history is newer and lacks it'); assert.equal(w.view().data.gustTopAt, day + 300);
  const again = new Weather(); again.wetSoon = () => 0; await again.refresh(); assert.equal(top(again), 30.4, 'the hub restarted');
  asked = []; for (let i = 0; i < 240; i++) { NOW += 15000; send(20); await w.tick(); } assert.ok(asked.length <= 12, 'next to nothing is asked meanwhile: ' + asked.length);
  NOW = new Real(2027, 0, 3, 0, 1).getTime(); send(7); assert.equal(top(w), 7, 'a new day');
});
test('a console that sends here under another name sends to Weather Underground itself: nothing is passed on', () => {
  const w = fresh(day), url = '/weatherstation/updateweatherstation.php?ID=hub&PASSWORD=hub&tempf=68'; w.pushed(url, new URL(url, 'http://x').searchParams); assert.equal(asked.length, 0); assert.equal(w.publicSettings().push.other, true); assert.equal(w.publicSettings().push.passedOn, false);
});
test('the weather of the area is not the top gust of the station', () => { const w = fresh(day); w.data = { backup: true, gust: 70, at: iso(NOW) }; w.ingestLocal(new URLSearchParams({ tempf: '64', windgustmph: '10' })); assert.equal(db.gustToday.v, 16.1); });
test('two days of wind and rain: never more than 850 questions in any 24 hours here, 1,300 with the other stations, and never silent for long', async () => {
  const w = fresh(day); let t = 0, more = 0, last = NOW, quiet = 0; const others = [];
  await run(w, 48 * 60, () => { t++; now = { windGust: 25 + (t * 7919) % 20, precipRate: 1 }; const i = Math.floor(NOW / (5 * MIN)) * 5 * MIN; if (!rows.length || rows[rows.length - 1].shown < i) { rows.push({ t: i, shown: i + 30000, gust: 30 }); if (rows.length > 300) rows.shift(); }
    more += 450 / 5760; while (more >= 1) { more--; if (calls.spare(NOW) > 0) { calls.count(true, NOW); others.push({ t: NOW }); } } const c = asked.length && asked[asked.length - 1].t; if (c > last) { quiet = Math.max(quiet, c - last); last = c; } });
  const most = (l) => { let m = 0, a = 0; for (let b = 0; b < l.length; b++) { while (l[b].t - l[a].t >= 24 * HOUR) a++; m = Math.max(m, b - a + 1); } return m; }, all = asked.concat(others).sort((a, b) => a.t - b.t);
  assert.ok(most(asked) <= 865, 'here ' + most(asked)); assert.ok(most(asked) > 700, 'and they are used: ' + most(asked)); assert.ok(most(all) <= 1310, 'together ' + most(all)); assert.ok(others.length >= 800, 'the others get theirs: ' + others.length); assert.ok(quiet <= 11 * MIN, quiet / MIN + ' minutes');
});
test('the count: the last 24 hours, kept in the store; less for a week after "too many"; the others keep what is theirs', async () => {
  fresh(day); db.weatherLast = {}; assert.equal(calls.used(false), 720, 'asked before it was counted'); assert.ok(calls.room() > 20 && calls.room() < 60); delete db.weatherLast;
  const w = fresh(day); for (let i = 0; i < 100; i++) calls.count(false); calls.count(true); assert.equal(calls.used(false), 100); assert.equal(calls.used(true), 1); NOW += 25 * HOUR; assert.equal(calls.used(false), 0); calls.count(false); assert.deepEqual(Object.values(db.wuAsked), [[1, 0]], 'old hours go');
  db.wuAsked = { [Math.floor(NOW / HOUR)]: [850, 440] }; assert.equal(calls.room(), 0); assert.equal(calls.spare(), 10); db.wuAsked = { [Math.floor(NOW / HOUR)]: [200, 500] }; assert.equal(calls.spare(), 500, 'plenty left: a hub that restarted often may ask on'); assert.equal(calls.most(), 800);
  db.wuAsked = {}; code = 429; await w.refresh(); assert.equal(w.pace().gap, 600); assert.equal(calls.most(), 500); assert.equal(calls.spare(), 200); NOW += 8 * 24 * HOUR; assert.equal(calls.most(), 850);
});
