'use strict';
// The weather stays on the home page through a restart, and when Weather Underground stops answering.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');

test('weather survives a restart and a refusal', async () => {
  let refuse = false; const asked = [];
  const srv = http.createServer((q, r) => {
    asked.push(q.url.split('?')[0]);
    if (refuse && !/v1\/forecast\?lat/.test(q.url)) { r.statusCode = refuse; return r.end(); }
    if (/observations\/current/.test(q.url)) return r.end(JSON.stringify({ observations: [{ stationID: 'ITEST1', obsTimeUtc: new Date().toISOString(), lat: -41, lon: 174, humidity: 60, winddir: 10, metric: { temp: 18.4, windSpeed: 9, windGust: 15, precipTotal: 0 } }] }));
    if (/forecast\/daily/.test(q.url)) return r.end(JSON.stringify({ temperatureMax: [21], temperatureMin: [12], dayOfWeek: ['Monday'], daypart: [{ iconCode: [32, 31], wxPhraseLong: ['Sunny', 'Clear'], precipChance: [5, 5] }] }));
    if (/v1\/forecast\?latitude/.test(q.url)) return r.end(JSON.stringify({ current: { time: '2026-12-24T07:15', temperature_2m: 16.2, relative_humidity_2m: 71, apparent_temperature: 15, weather_code: 61, wind_speed_10m: 22, wind_direction_10m: 200, wind_gusts_10m: 40, is_day: 1 }, hourly: { time: ['2026-12-24T06:00', '2026-12-24T07:00', '2026-12-24T08:00'], precipitation: [0.4, 0.2, 9] }, daily: { time: ['2026-12-24', '2026-12-25'], weather_code: [61, 0], temperature_2m_max: [19, 23], temperature_2m_min: [11, 12], precipitation_probability_max: [80, 5] } }));
    r.statusCode = 204; r.end();
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-wx-')); process.env.HUB_WU_API = 'http://127.0.0.1:' + srv.address().port; process.env.HUB_WX_BACKUP = process.env.HUB_WU_API;
  const store = require('../core/store'), { Weather } = require('../core/weather');
  const a = new Weather(); await a.configure({ stationId: 'ITEST1', apiKey: 'k', units: 'm' });
  assert.strictEqual(a.view().data.temp, 18.4);
  refuse = 429; asked.length = 0;
  const b = new Weather(); // the hub restarted
  assert.strictEqual(b.view().data.temp, 18.4, 'there at once'); assert.strictEqual(b.view().data.forecast.high, 21);
  await b.refresh();
  assert.strictEqual(b.view().data.temp, 18.4, 'and kept when refused'); assert.match(b.view().error, /1,500/);
  assert.deepStrictEqual(asked, ['/v2/pws/observations/current'], 'one question, not four');
  // The key stops working: the area's weather from the backup, until a new key is in.
  refuse = 401; delete store.load().weatherLast;
  const k = new Weather(); await k.refresh(); let v = k.view();
  assert.match(v.error, /didn't accept/); assert.ok(v.data.backup); assert.strictEqual(v.data.temp, 16.2); assert.strictEqual(v.data.rainToday, 0.6); assert.strictEqual(v.data.gust, 40);
  assert.strictEqual(v.data.forecast.high, 19); assert.strictEqual(v.data.forecast.icon, 'rain'); assert.deepStrictEqual(v.data.forecast.days.map((x) => x.name), ['Thu', 'Fri']);
  k.ingestLocal(new URLSearchParams({ tempf: '68' })); assert.strictEqual(k.view().data.temp, 20, 'the console comes first');
  refuse = false; const n = new Weather(); await n.configure({ apiKey: 'new' }); v = n.view(); assert.strictEqual(v.error, null); assert.ok(!v.data.backup); assert.strictEqual(v.data.temp, 18.4); assert.strictEqual(v.data.forecast.high, 21);
  // The stations round home have it too: then theirs, not the forecast for the area.
  refuse = 500; delete store.load().weatherLast; const near = new Weather(); near.beside = () => ({ n: 3, temp: 17.3, hum: 77, wind: 12, gust: 19, dir: 300, total: 2.4 }); await near.refresh(); v = near.view().data;
  assert.deepStrictEqual([v.temp, v.humidity, v.wind, v.gust, v.windDir, v.rainToday, v.round, v.feelsLike], [17.3, 77, 12, 19, 300, 2.4, 3, 16.1]); assert.strictEqual(near.mine().temp, undefined, 'and those are not its own'); refuse = false;
  refuse = 429; delete store.load().weatherLast; delete store.load().weatherPlace;
  const c = new Weather(); await c.refresh(); assert.strictEqual(c.view().data, null);
  c.ingestLocal(new URLSearchParams({ tempf: '68', windspeedmph: '5', humidity: '50' })); // the console's own reading fills in
  assert.strictEqual(c.view().data.temp, 20); assert.strictEqual(c.view().data.units.temp, '°C');
  srv.close(); srv.closeAllConnections();
});

test('the key: one refusal is a hiccup, three need a new key, and an old one gets a warning in time', async () => {
  let refuse = false;
  const srv = http.createServer((q, r) => {
    if (/v1\/forecast\?latitude/.test(q.url)) return r.end(JSON.stringify({ current: { time: '2026-12-24T07:15', temperature_2m: 16, weather_code: 0, is_day: 1 }, hourly: { time: [], precipitation: [] }, daily: { time: ['2026-12-24'], weather_code: [61], temperature_2m_max: [19], temperature_2m_min: [11], precipitation_probability_max: [80] } }));
    if (refuse) { r.statusCode = 401; return r.end(); }
    if (/observations\/current/.test(q.url)) return r.end(JSON.stringify({ observations: [{ stationID: 'ITEST2', obsTimeUtc: new Date().toISOString(), lat: -41, lon: 174, metric: { temp: 18 } }] }));
    r.statusCode = 204; r.end();
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-wx-')); process.env.HUB_WU_API = process.env.HUB_WX_BACKUP = 'http://127.0.0.1:' + srv.address().port;
  delete require.cache[require.resolve('../core/weather')]; delete require.cache[require.resolve('../core/store')];
  const store = require('../core/store'), { Weather } = require('../core/weather'), w = new Weather();
  await w.configure({ stationId: 'ITEST2', apiKey: 'one', units: 'm' }); assert.strictEqual(w.view().key, '');
  const s = store.load().weather, made = s.keyAt; assert.ok(made > Date.now() - 5000);
  s.keyAt = made - 170 * 86400000; assert.strictEqual(w.view().key, 'soon');
  await w.configure({ apiKey: 'one' }); assert.strictEqual(w.view().key, 'soon', 'the same key again is no new key');
  s.keyAt = made - 200 * 86400000; assert.strictEqual(w.view().key, '', 'still working: it stops asking');
  s.keyAt = made; refuse = true;
  await w.refresh(); await w.refresh(); assert.strictEqual(w.view().key, '');
  await w.refresh(); assert.strictEqual(w.view().key, 'bad');
  // The console keeps sending: its readings stay, and the forecast comes from the backup rather than going stale.
  w.ingestLocal(new URLSearchParams({ tempf: '68' })); await w.refresh(); assert.ok(!w.view().data.backup, 'Weather Underground answered a moment ago');
  store.load().weatherLast.at = Date.now() - 30 * 60000; await w.refresh();
  let v = w.view(); assert.ok(v.data.backup); assert.strictEqual(v.data.temp, 20); assert.strictEqual(v.data.forecast.high, 19);
  refuse = false; await w.configure({ apiKey: 'two' }); v = w.view(); assert.strictEqual(v.key, ''); assert.ok(!v.data.backup); assert.strictEqual(v.error, null);
  srv.close(); srv.closeAllConnections();
});

test('top gust: the strongest since midnight, from the station, the readings since and the one just in', () => {
  const { Weather } = require('../core/weather'), w = new Weather(), now = Date.now(), midnight = new Date().setHours(0, 0, 0, 0);
  w.hist = [{ t: midnight - 60000, gust: 90 }, { t: midnight + 1, gust: 41 }]; w.live = [{ t: now + 1, gust: 38 }, { t: now + 2, gust: null }]; w.data = { gust: 20, temp: 18 }; w.win = null;
  assert.strictEqual(w.view().data.gustTop, 41, 'yesterday\'s doesn\'t count'); w.data.gust = 55; assert.strictEqual(w.view().data.gustTop, 55); assert.strictEqual(w.view().data.temp, 18);
  w.hist = []; w.live = []; w.data = { gust: null }; assert.strictEqual(w.view().data.gustTop, null);
  w.data = null; assert.strictEqual(w.view().data, null);
});

test('how hard it rains is what really fell, not the jump of the gauge at every tip', () => {
  const W = Object.values(require('../core/weather')).find((x) => typeof x === 'function' && x.prototype && x.prototype.rainNow), w = Object.create(W.prototype), now = Date.now();
  const at = (rate, falls) => { w.hist = []; w.live = falls.map((rain, i) => ({ t: now - (falls.length - 1 - i) * 5 * 60000, rain })); w.data = { at: new Date(now).toISOString(), rainRate: rate }; const r = w.rainNow(now); return r == null ? r : Math.round(r * 10) / 10; };
  assert.strictEqual(at(3, [1, 1, 1, 1, 1, 1.25]), 0.8, 'one tip in 20 minutes: drizzle, whatever the rate says'); assert.strictEqual(at(3, [1, 1.25, 1.5, 1.75, 2, 2.25]), 3); assert.strictEqual(at(0, [1, 1, 1, 1, 1, 1]), 0);
  assert.strictEqual(at(12, [1, 1, 1, 1, 2, 3]), 12, 'a sudden shower counts at once'); assert.strictEqual(at(2, [1]), 0.9, 'just started'); assert.strictEqual(at(20, [1]), 20);
  const stop = (falls) => { at(0, falls); const s = w.rainStopped(now); return s && s.since; };
  assert.strictEqual(stop([1, 1.25, 1.25, 1.5, 1.5, 1.75, 1.75, 1.75, 1.75]), null, 'a tip every ten minutes, and the next one can still come'); assert.strictEqual(stop([1, 1.25, 1.25, 1.5, 1.5, 1.75, 1.75, 1.75, 1.75, 1.75]), 20, 'long overdue: it has stopped');
  assert.strictEqual(stop([1, 2, 3, 4, 4, 4, 4]), 15, 'after a downpour sooner'); assert.strictEqual(stop([1, 1.25, 1.25, 1.25, 1.25, 1.25, 1.25, 1.25, 1.25, 1.25, 1.25]), null, 'one tip is no pace: it may be drizzling'); assert.strictEqual(stop([1, 1, 1, 1]), null);
  w.data.at = new Date(now - 3600000).toISOString(); assert.strictEqual(w.rainStopped(now), null); assert.strictEqual(w.rainNow(now), null, 'an old reading says nothing');
});
