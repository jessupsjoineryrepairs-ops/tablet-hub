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
