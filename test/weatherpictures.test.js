'use strict';
// Forecast pictures from Open-Meteo on the station's own forecast (core/weather.js).
const test = require('node:test'), assert = require('node:assert');
const { pictureOf, pictures, withPictures } = require('../core/weather');

const hours = (n, o) => Array.from({ length: n }, () => Object.assign({ code: 1, cloud: 20, mm: 0 }, o));
test('a day is rain only when there is a fair bit of it', () => {
  assert.strictEqual(pictureOf(hours(12, {})), 'clear');
  assert.strictEqual(pictureOf(hours(12, { cloud: 50 })), 'partly');
  assert.strictEqual(pictureOf(hours(12, { cloud: 90, code: 3 })), 'cloud');
  assert.strictEqual(pictureOf(hours(11, { cloud: 50 }).concat(hours(1, { code: 61, mm: 1, cloud: 90 }))), 'partly', 'one short shower');
  assert.strictEqual(pictureOf(hours(8, {}).concat(hours(4, { code: 61, mm: 0.8 }))), 'rain');
  assert.strictEqual(pictureOf(hours(10, {}).concat(hours(2, { code: 95, mm: 3 }))), 'storm');
});
test('the station keeps its temperatures; the pictures, words and rain chance are Open-Meteo\'s', () => {
  const time = [], code = [], cloud = [], mm = [], chance = [];
  for (const d of ['2026-12-28', '2026-12-29']) for (let h = 0; h < 24; h++) { time.push(d + 'T' + String(h).padStart(2, '0') + ':00'); code.push(1); cloud.push(d.endsWith('28') ? 50 : 10); mm.push(0); chance.push(h === 12 ? 15 : 0); }
  const sky = Object.assign({ today: '2026-12-28', evening: false }, pictures({ time, weather_code: code, cloud_cover: cloud, precipitation: mm, precipitation_probability: chance }, '2026-12-28T11:00'));
  const f = { high: 26, low: 16, text: 'Showers', icon: 'rain', rainChance: 60, night: false, days: [{ name: 'Mon', high: 26, low: 16, icon: 'rain' }, { name: 'Tue', high: 23, low: 17, icon: 'rain' }, { name: 'Wed', high: 24, low: 18, icon: 'rain' }] };
  const out = withPictures(f, sky);
  assert.deepStrictEqual([out.high, out.low, out.icon, out.text, out.rainChance], [26, 16, 'partly', 'Partly cloudy', 15]);
  assert.deepStrictEqual(out.days.map((d) => [d.high, d.icon]), [[26, 'partly'], [23, 'clear'], [24, 'rain']], 'a day Open-Meteo says nothing about stays as it was');
  assert.deepStrictEqual(out.days[0].parts, ['partly', 'partly', 'partly'], 'morning, afternoon, evening');
  assert.strictEqual(f.icon, 'rain', 'the station\'s own forecast is left alone');
  assert.strictEqual(withPictures(f, null), f);
});

// 1 January 2027: one service said 82% rain for an afternoon that four others kept dry, and it was the one that was listened to.
function five(per) { // per[model](hour) -> { code, cloud, mm, chance, temp }
  const time = []; for (const d of ['2027-01-01', '2027-01-02']) for (let h = 0; h < 24; h++) time.push(d + 'T' + String(h).padStart(2, '0') + ':00');
  const h = { time }; for (const m in per) { const v = time.map((t, i) => per[m](i)); h['weather_code_' + m] = v.map((x) => x && x.code); h['cloud_cover_' + m] = v.map((x) => x && x.cloud); h['precipitation_' + m] = v.map((x) => x && x.mm); h['precipitation_probability_' + m] = v.map((x) => x && x.chance); h['temperature_2m_' + m] = v.map((x) => x && x.temp); }
  return h;
}
const WETT = { code: 61, cloud: 95, mm: 1, chance: 85, temp: 20 }, DRY = { code: 2, cloud: 50, mm: 0, chance: 10, temp: 24 };
test('five forecasts together: one that says rain is not rain, most of them are; the best one counts twice', () => {
  const of = (wet) => pictures(five(Object.fromEntries(['ecmwf_ifs', 'ukmo_global_deterministic_10km', 'icon_global', 'gfs_global', 'gem_global'].map((m, i) => [m, () => (wet.includes(i) ? WETT : DRY)]))), '2027-01-01T08:00');
  let p = of([0]); assert.strictEqual(p.left.icon, 'partly'); assert.strictEqual(p.left.rainChance, 35); assert.strictEqual(p.hours[0].chance, 35); assert.strictEqual(Math.round(p.hours[0].temp * 10) / 10, 22.7);
  p = of([0, 1]); assert.strictEqual(p.left.icon, 'rain'); p = of([1, 2]); assert.strictEqual(p.left.icon, 'partly'); p = of([0, 1, 2, 3, 4]); assert.strictEqual(p.left.rainChance, 100); assert.deepStrictEqual(p.days['2027-01-02'].parts, ['rain', 'rain', 'rain']);
  const gone = five({ ecmwf_ifs: () => WETT, icon_global: () => null, gfs_global: () => DRY, gem_global: () => DRY, ukmo_global_deterministic_10km: () => DRY }); assert.strictEqual(pictures(gone, '2027-01-01T08:00').left.icon, 'partly', 'one with nothing to say is left out');
});
test('what is left of today: rain that has been is no chance of rain any more', () => {
  const h = five({ ecmwf_ifs: (i) => (i < 11 ? WETT : DRY), gfs_global: (i) => (i < 11 ? WETT : DRY) }), p = pictures(h, '2027-01-01T13:20');
  assert.deepStrictEqual([p.left.icon, p.left.rainChance], ['partly', 10]); assert.ok(p.days['2027-01-01'].rainChance > 80); assert.strictEqual(p.hours[0].t, '2027-01-01T14:00'); assert.ok(p.hours.length >= 24);
  const out = withPictures({ high: 25, low: 15, text: 'x', icon: 'rain', rainChance: 90, days: [{ name: 'Fri', icon: 'rain' }, { name: 'Sat', icon: 'rain' }] }, Object.assign({ today: '2027-01-01', evening: false }, p)); assert.deepStrictEqual([out.rainChance, out.icon, out.days[1].rainChance], [10, 'partly', 10]);
  assert.strictEqual(pictures(h, '2027-01-01T22:10').left, null, 'late in the evening: the night');
});
test('Nova: the next hours by the clock here, and how old the readings are when they are old', () => {
  const { Weather } = require('../core/weather'), w = Object.create(Weather.prototype), now = Date.now(); w.data = { at: new Date(now - 42 * 60000).toISOString() };
  w.sky = Object.assign({ at: now - 2 * 3600000, from: '2027-01-01T13:45', today: '2027-01-01' }, pictures(five({ ecmwf_ifs: () => DRY }), '2027-01-01T13:45'));
  const a = w.ahead(now); assert.strictEqual(a.old, 42); assert.strictEqual(a.hours[0].at, '4 pm', 'asked two hours later'); assert.strictEqual(a.hours[8].at, 'tomorrow 12 am'); assert.strictEqual(a.hours[0].rain_percent, 10); assert.strictEqual(a.hours.length, 24);
  w.sky.at = now - 5 * 3600000; assert.deepStrictEqual(w.ahead(now).hours, [], 'too old to go by');
});
test('asked about rain without the live voice: the radar knows best', () => {
  const { answer } = require('../core/answers'), weather = { data: { temp: 24.4, feelsLike: 24.6, rainRate: 0, forecast: { high: 26, low: 17, text: 'Cloudy', rainChance: 40, days: [] } } }, say = (q, rain) => answer(q, { weather, rain });
  assert.strictEqual(say('will it rain', 'Rain in 25 min'), 'Yes, rain in about 25 minutes.'); assert.strictEqual(say('will it rain', 'Raining now'), 'Yes, it\'s raining now.'); assert.strictEqual(say('do i need an umbrella', 'Stopping soon'), 'It\'s raining, but it should stop soon.');
  assert.strictEqual(say('will it rain', 'Dry for 3 h+'), 'Not for the next three hours. Later on there\'s a 40 percent chance.'); assert.strictEqual(say('will it rain', ''), 'Maybe: a 40 percent chance of rain.'); assert.strictEqual(say('will it rain tonight', 'Dry for 3 h+'), 'Maybe: a 40 percent chance of rain.');
  assert.strictEqual(say('will it rain', 'Light rain about'), 'It might. There\'s light rain about, but none on its way here that I can see.');
  assert.strictEqual(say('what\'s the weather', 'Spitting now'), 'It\'s 24 degrees outside and spitting. A high of 26, cloudy.'); assert.match(say('what\'s the weather', 'Rain in an hour?'), /cloudy\. Maybe rain in about an hour\.$/); assert.match(say('what\'s the weather', 'Dry for 3 h+'), /40 percent chance of rain\.$/);
});
