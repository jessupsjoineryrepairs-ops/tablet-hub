'use strict';
// "I can't read the temperature, it shows nothing for yesterday on my phone, make sure it's always there" (3 January 2027, ten past midnight). The hub over midnight, by the clock here, with a pretend
// Weather Underground that has yesterday, has an old answer, has nothing, is slow or is down; also with a restart just before or after midnight, and on the days the clocks change.
process.env.TZ = 'Pacific/Auckland';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-days-')); process.env.HUB_WU_API = 'http://wu';
const net = require('../core/net'), store = require('../core/store'), { Weather } = require('../core/weather'), { keyOf, span, before } = require('../core/weatherdays');
const Real = Date, MIN = 60000, HOUR = 60 * MIN, DIR = path.join(process.env.HUB_DATA_DIR, 'weather'); let NOW = 0, asked = [], rows = [], mode = {}, db = store.load();
class Clock extends Real { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
const at = (...a) => new Real(...a).getTime(), iso = (t) => new Real(t).toISOString(), obs = (l) => ({ status: 200, body: JSON.stringify({ observations: l }) });
// The weather at a moment: warmest at 3 pm, coolest at 3 am, one strong gust at 4:40 pm, and a shower between 10 and 11 am. By the hours of that day's own clock.
const is = (t) => { const d = new Real(t), h = d.getHours() + d.getMinutes() / 60; return { temp: Math.round((18 - 6 * Math.cos((h - 3) / 12 * Math.PI) + d.getDate() / 10) * 10) / 10, gust: Math.abs(h - 16.667) < 0.05 ? 41.4 : 12, rain: h < 10 ? 0 : h < 11 ? Math.round((h - 10) * 42) / 10 : 4.2 }; };
const line = (t) => { const x = is(t); return { obsTimeUtc: iso(t), humidityAvg: 70, uvHigh: 0, solarRadiationHigh: 0, metric: { tempAvg: x.temp, windspeedAvg: 6, windgustHigh: x.gust, precipTotal: x.rain, precipRate: 0, pressureMax: 1014, dewptAvg: 12 } }; };
const lines = (from, to) => { const l = []; for (let t = from + 5 * MIN - 2000; t < to; t += 5 * MIN) l.push(line(t)); return l; };
test.before(() => { global.Date = Clock; store.save = () => {};
  net.request = async (m, url) => {
    const p = url.slice(9).split('?')[0], date = (/date=(\d{8})/.exec(url) || [])[1]; asked.push({ p, t: NOW, date }); if (mode.down) throw new Error('no answer');
    if (/current/.test(p)) { const x = is(NOW); return obs([{ stationID: 'ITEST1', obsTimeUtc: iso(NOW - 10000), lat: -41, lon: 174, metric: { temp: x.temp, windSpeed: 5, windGust: Math.min(x.gust, 9), precipRate: 0, precipTotal: x.rain, pressure: 1014 } }]); }
    if (/all\/1day/.test(p)) { const from = span(keyOf(NOW))[0], l = mode.no1day ? [] : lines(from, NOW - 30000); return l.length ? obs(l) : { status: 204, body: '' }; }
    if (/history\/all/.test(p)) { const w = mode.past || 'all', [from, to] = span(date); if (w === 'slow') await new Promise((ok) => { mode.let = ok; }); if (w === 'down') return { status: 503, body: '' };
      return w === 'none' ? { status: 204, body: '' } : obs(lines(from, w === 'one' ? from + 6 * MIN : w === 'old' ? from + 7 * HOUR : Math.min(to, NOW))); }
    if (/hourly\/7day/.test(p)) { if (!mode.week) return { status: 404, body: '' }; const l = []; for (let t = span(before(6, NOW)[5])[0] + HOUR - 5000; t < NOW; t += HOUR) l.push(line(t)); return obs(l); }
    if (/forecast\/daily/.test(p)) { const d = new Real(NOW - 3 * HOUR), n = (i) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][(d.getDay() + i) % 7], late = d.getHours() >= 12, l = [0, 1, 2, 3, 4]; // (it goes to the next day at 3 am, and the first day's high is gone after 3 pm)
      return { status: 200, body: JSON.stringify({ dayOfWeek: l.map(n), temperatureMax: l.map((i) => (i || !late ? 20 + d.getDate() + i : null)), temperatureMin: l.map((i) => 10 + d.getDate() + i), daypart: [{ iconCode: l.flatMap((i) => [i || !late ? 32 : null, 11]), precipChance: l.flatMap((i) => [i || !late ? 10 * i : null, 95]), wxPhraseLong: l.flatMap((i) => [i || !late ? 'Day ' + i : null, 'Rain']) }] }) }; }
    return { status: 404, body: '' };
  }; });
test.after(() => { global.Date = Real; fs.rmSync(process.env.HUB_DATA_DIR, { recursive: true, force: true }); });
const hub = () => { const w = new Weather(); w.wetSoon = () => 0; return w; };
const fresh = (t, how) => { NOW = t; asked = []; mode = how || {}; for (const k of ['wuAsked', 'gustToday', 'rainTight', 'weatherLast', 'weatherLive', 'weatherPlace']) delete db[k]; fs.rmSync(DIR, { recursive: true, force: true }); db.weather = { stationId: 'ITEST1', apiKey: 'k', units: 'm', consoleIp: '' }; return hub(); };
const run = async (w, to, each) => { for (; NOW < to; NOW += 15000) { if (each) each(); await w.tick(); } NOW = to; }, dated = () => asked.filter((a) => a.date).length;
// What the page shows for yesterday: the tile, the day's button and its chart.
const seen = async (w, day) => { const d = (await w.pastDays()).days[0], c = await w.pastView(d.day); assert.equal(d.day, day); return { high: d.top.temp && d.top.temp.v, low: d.low.temp && d.low.temp.v, gust: d.top.gust && d.top.gust.v, rain: d.top.rain && d.top.rain.v, at: d.top.gust && d.top.gust.t, n: c.points.length, last: c.points.length && c.points[c.points.length - 1].t, points: c.points, whole: d.whole }; };
const good = (v, day, name) => { const [from, to] = span(day), x = lines(from, to).map((l) => l.metric); assert.equal(v.high, Math.max(...x.map((l) => l.tempAvg)), name + ': high'); assert.equal(v.low, Math.min(...x.map((l) => l.tempAvg)), name + ': low'); assert.equal(v.gust, 41.4, name + ': gust'); assert.equal(v.rain, 4.2, name + ': rain');
  assert.ok(v.n >= (to - from) / (5 * MIN) - 4, name + ': ' + v.n + ' points'); assert.ok(to - v.last < 6 * MIN, name + ': up to midnight'); let gap = 0; for (let i = 1; i < v.points.length; i++) gap = Math.max(gap, v.points[i].t - v.points[i - 1].t); assert.ok(gap <= 11 * MIN, name + ': no gap of ' + gap / MIN); assert.ok(v.points.every((p) => p.t >= from && p.t < to), name + ': only that day'); };
const START = at(2027, 0, 2, 20), NIGHT = at(2027, 0, 3), DAY2 = '20270102';

for (const past of ['none', 'old', 'down']) test('a minute past midnight yesterday is all there, whatever Weather Underground has: ' + past, async () => {
  const w = fresh(START, { past }); await run(w, NIGHT + MIN); good(await seen(w, DAY2), DAY2, past);
  const h = w.historyView(); assert.equal(h.day, '20270103'); assert.ok(h.points.every((p) => p.t >= NIGHT), 'and none of it is in today'); assert.ok(!(w.topGust() && w.topGust().v > 20), 'nor is its gust');
  await run(w, NIGHT + 3 * HOUR); mode.past = 'all'; await run(w, NIGHT + 8 * HOUR); // (nobody looks at the page)
   const v = await seen(w, DAY2); good(v, DAY2, 'later'); assert.equal(v.whole, true); const n = dated(); await run(w, NIGHT + 22 * HOUR, () => { if (NOW % HOUR === 0) w.pastDays(); }); assert.ok(dated() - n <= 20, 'the others: ' + (dated() - n)); assert.ok(!asked.slice(-5).some((a) => a.date === DAY2));
});
test('a slow answer isn\'t waited for', async () => {
  const w = fresh(START, { past: 'slow' }); await run(w, NIGHT + 45 * MIN); const d = (await w.pastDays()).days[0]; assert.equal(d.top.gust.v, 41.4); assert.equal(d.asking, true); assert.equal((await w.pastView(DAY2)).asking, true);
});
test('the hub starts again at two minutes to midnight, at two past, or is off in between: nothing is lost, and nobody else is needed for it', async () => {
  for (const [off, on, name] of [[-2, -1, 'before'], [2, 3, 'after'], [-3, 4, 'over midnight']]) for (const stop of [true, false]) {
    let w = fresh(START, { past: 'none' }); await run(w, NIGHT + off * MIN); if (stop) w.keep(true); // (otherwise the tablet just went off: what was written in the last five minutes is there)
    NOW = NIGHT + on * MIN; mode.down = true; w = hub(); await run(w, NIGHT + 10 * MIN); const v = await seen(w, DAY2), x = name + (stop ? '' : ', cut off'); assert.equal(v.high, 24.2, x); assert.equal(v.low, 12.2, x); assert.equal(v.gust, 41.4, x); assert.equal(v.rain, 4.2, x); assert.ok(NIGHT - v.last < 13 * MIN, x + ': ' + (NIGHT - v.last) / MIN);
    assert.ok(w.historyView().points.every((p) => p.t >= NIGHT), x);
  }
});
test('what today has survives a restart without asking for it', async () => {
  let w = fresh(at(2027, 0, 2, 17)); await run(w, NOW + 30 * MIN); const n = w.historyView().points.length; assert.ok(n > 200); w.keep(true); mode.down = true; w = hub(); assert.equal(w.historyView().points.length, n); assert.equal(w.topGust().v, 41.4);
});
test('the readings that an older hub kept in its settings are taken along, also when they are yesterday\'s by now', () => {
  fresh(NIGHT + 5 * MIN); db.weatherLive = { day: DAY2, points: [{ t: NIGHT - HOUR, temp: 17.3, gust: 22 }] }; db.gustToday = { from: span(DAY2)[0], of: 'ITEST1 m', v: 30.6, t: NIGHT - 8 * HOUR }; const w = hub(); assert.equal(db.weatherLive, undefined);
  return w.pastDays().then(async () => { mode.past = 'none'; const l = w.days.get(DAY2, 'ITEST1 m'); assert.equal(l.gust.v, 30.6); assert.ok(l.own.length || l.lines.length); });
});
test('an answer only adds: a shorter or a weaker one takes nothing away', async () => {
  const w = fresh(START, { past: 'none' }); await run(w, NIGHT + MIN); const a = await seen(w, DAY2); w.days.add(DAY2, 'ITEST1 m', { lines: [{ t: a.points[100].t, temp: 1, gust: 2, rain: 0 }, { t: NIGHT + 1000, temp: 50 }] }); const b = await seen(w, DAY2); assert.deepEqual([b.high, b.low, b.gust, b.n], [a.high, a.low, a.gust, a.n]);
});
test('a gust that only the console sent here stays yesterday\'s strongest, and one seconds before midnight isn\'t today\'s', async () => {
  const w = fresh(START, { past: 'all' }), send = (gust) => w.ingestLocal(new URLSearchParams({ windgustmph: String(gust / 1.609344), windspeedmph: '3', tempf: '64' })); await run(w, NIGHT - 2 * HOUR); send(55); await run(w, NIGHT - 20000, () => send(10)); send(48); NOW = NIGHT + 15000; send(7);
  const d = (await w.pastDays()).days[0]; assert.equal(d.top.gust.v, 55); await new Promise(setImmediate); assert.equal((await w.pastDays()).days[0].top.gust.v, 55, 'also once the whole day has come'); assert.equal(w.topGust().v, 7); assert.ok(w.historyView().points.every((p) => p.gust < 20));
  assert.ok((await w.pastDay(DAY2)).some((p) => p.gust === 48), 'that one is yesterday\'s');
});
test('one old reading of yesterday never passes for all of yesterday, nor does half a day; the rest is fetched without anyone looking', async () => {
  let w = fresh(NIGHT + 10 * MIN, { past: 'one' }); let d = (await w.pastDays()).days; assert.equal(d[0].part, true); assert.ok(d[0].share < 0.05, String(d[0].share)); assert.deepEqual(d[0].gap, [span(DAY2)[0] + 5 * MIN - 2000, NIGHT]); assert.ok(d.every((x) => x.part));
  await run(w, NIGHT + 50 * MIN); mode.past = 'all'; const n = asked.length; await run(w, NIGHT + 3 * HOUR); assert.ok(asked.slice(n).some((a) => a.date === DAY2)); good(await seen(w, DAY2), DAY2, 'whole'); d = (await w.pastDays()).days; assert.equal(d[0].part, false); assert.equal(d[0].gap, null); assert.equal(d[0].share, 1);
  await run(w, NIGHT + 9 * HOUR); assert.ok((await w.pastDays()).days.every((x) => x.whole && !x.part), 'the week too');
  w = fresh(NIGHT + 10 * MIN, { past: 'old' }); d = (await w.pastDays()).days[0]; assert.equal(d.part, true); assert.ok(Math.abs(d.share - 7 / 24) < 0.01); assert.equal(d.whole, false);
});
test('when the day itself stays old, the list by the hour fills the hole', async () => {
  const w = fresh(NIGHT + 2 * HOUR, { past: 'one', week: true }); await w.pastDays(); for (let i = 0; i < 20; i++) await new Promise(setImmediate); const l = (await w.pastDays()).days; for (const d of l) { assert.equal(d.part, false, d.day); assert.ok(Math.abs(d.top.temp.v - 24 - (+d.day.slice(6)) / 10) < 0.2); assert.equal(d.top.rain.v, 4.2); }
  assert.equal(asked.filter((a) => /7day/.test(a.p)).length, 1, 'one question for all of them'); mode.past = 'all'; await run(w, NOW + 3 * HOUR); const v = await seen(w, DAY2); good(v, DAY2, 'and the whole of it is better');
});
test('a station that was off for hours: once there is no more to come, the day stands, and the page can say what is missing', async () => {
  const w = fresh(NIGHT + 9 * HOUR), off = [at(2027, 0, 2, 13), at(2027, 0, 2, 17)]; const r = w.days.get(DAY2, 'ITEST1 m'); w.days.add(DAY2, 'ITEST1 m', { lines: w.readings(JSON.stringify({ observations: lines(span(DAY2)[0], NIGHT).filter((o) => { const t = Real.parse(o.obsTimeUtc); return t < off[0] || t > off[1]; }) }), 'metric') }); r.whole = true;
  const d = (await w.pastDays()).days[0]; assert.equal(d.part, false); assert.ok(d.gap[0] <= off[0] && d.gap[1] >= off[1]); assert.ok(Math.abs(d.share - 20 / 24) < 0.01);
});
test('after midnight the forecast begins with today, also while Weather Underground\'s still begins with yesterday', async () => {
  const w = fresh(at(2027, 0, 2, 22)), f = () => w.view().data.forecast; await run(w, NOW + 30 * MIN); assert.deepEqual(f().days.map((d) => d.name), ['Sat', 'Sun', 'Mon', 'Tue', 'Wed']); assert.equal(f().rainChance, 95, 'tonight\'s');
  for (const t of [NIGHT + 20000, NIGHT + 40 * MIN, NIGHT + 2.9 * HOUR]) { await run(w, t); assert.equal(f().days[0].name, 'Sun', iso(t)); assert.equal(f().high, 23); assert.equal(f().low, 13); assert.equal(f().rainChance, 10); assert.equal(f().text, 'Day 1'); }
  await run(w, NIGHT + 5 * HOUR); assert.deepEqual(f().days.map((d) => d.name), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu']); mode.down = true; await run(w, NIGHT + 25 * HOUR); assert.equal(f().days[0].name, 'Mon', 'also when it has gone quiet'); assert.equal(hub().view().data, null, 'nothing that old after a restart');
});
test('the days the clocks change: 25 hours and 23 hours, and yesterday is the day before', async () => {
  for (const [y, m, d, hours] of [[2027, 3, 4, 25], [2027, 8, 26, 23]]) { const day = keyOf(at(y, m, d, 12)), [from, to] = span(day); assert.equal((to - from) / HOUR, hours);
    const w = fresh(at(y, m, d, 21), { past: 'none' }); await run(w, to + MIN); good(await seen(w, day), day, hours + ' hours'); const l = (await w.pastDays()).days.map((x) => x.day); assert.equal(new Set(l).size, 6); assert.deepEqual(l, before(6, NOW)); }
});
test('a day without readings is asked for less and less, and then no more; with no answer at all, one day at a time', async () => {
  let w = fresh(NIGHT + 9 * HOUR, { past: 'none' }); await run(w, NOW + 72 * HOUR, () => { if (NOW % MIN === 0) w.pastDays(); }); const l = {}; for (const a of asked) if (a.date) l[a.date] = (l[a.date] || 0) + 1; assert.ok(Object.values(l).every((n) => n <= 9), JSON.stringify(l)); const old = (await w.pastDays()).days.filter((d) => d.day < '20270104' && !d.top.temp); assert.ok(old.length && old.every((d) => d.whole), 'the page says that there are none');
  w = fresh(NIGHT + 9 * HOUR, { past: 'down' }); await run(w, NOW + 24 * HOUR, () => { if (NOW % MIN === 0) w.pastDays(); }); assert.ok(dated() <= 60, String(dated())); mode.past = 'all'; await run(w, NOW + 40 * MIN, () => { if (NOW % MIN === 0) w.pastDays(); }); assert.ok((await w.pastDays()).days.every((d) => d.top.temp), 'and all are there soon after');
});
test('no more questions than before: opening the page every hour for two days', async () => {
  const w = fresh(START); await run(w, START + 48 * HOUR, () => { if (NOW % HOUR === 0) w.pastDays(); }); assert.ok(dated() <= 10, String(dated())); const t = asked.filter((a) => a.t >= START + 24 * HOUR).length; assert.ok(t <= 850, String(t));
});
test('only a week is kept, and another station or other units start afresh', async () => {
  const w = fresh(START); fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, '20261201.json'), '{}'); fs.writeFileSync(path.join(DIR, DAY2 + '.json'), '{"of":"ITEST1 m","lines":[{"t'); assert.equal(hub().historyView().points.length, 0, 'a file cut short');
  await run(w, NIGHT + MIN); assert.ok(!fs.existsSync(path.join(DIR, '20261201.json'))); assert.ok(fs.existsSync(path.join(DIR, DAY2 + '.json'))); db.weather.units = 'e'; mode.past = 'none'; assert.equal((await w.pastDay(DAY2)).length, 0); assert.ok(w.historyView().points.length === 0);
});
// The page (public/app.js), with a pretend hub and timers that go off when they are told to.
const page = () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };
  const box = { timers: [], asks: [], went: [], drawn: 0, answer: null, state: { sheetMode: 'wx', wx: { metric: 'temp', back: 0 } } };
  const api = new Function('box', 'var state = box.state, setTimeout = function (f) { box.timers.push(f); return box.timers.length; }, clearTimeout = function () {}, fetch = function (u) { box.asks.push(u); return Promise.resolve().then(function () { return box.answer(u); }); }, pad = function (n) { return (n < 10 ? "0" : "") + n; };'
    + 'function hm(d) { return d.toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit", hour12: true }); } function renderWx() { box.drawn++; } function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }' + cut('  var wxDaysAgain = null;', '  // The weather stations round home') + cut('  function wxGo(back)', "  $('sheetBody').addEventListener('click'") + 'return { loadDays: loadDays, wxGo: wxGo, wxNoDay: wxNoDay, wxGood: wxGood, wxGap: wxGap };')(box);
  return Object.assign(box, api, { wait: async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }, later: async () => { const l = box.timers.splice(0); for (const f of l) f(); for (let i = 0; i < 12; i++) await Promise.resolve(); } });
};
const json = (o) => ({ ok: true, json: () => Promise.resolve(o) });
test('the page asks again by itself while a day is on its way, and when the hub can\'t be reached', async () => {
  const p = page(), w = p.state.wx; p.answer = () => { throw new Error('away'); }; p.loadDays(); await p.wait(); assert.equal(w.days, undefined, 'dots, not a dash'); assert.equal(p.timers.length, 1);
  p.answer = () => json({ today: '20270103', days: [{ day: DAY2, asking: true, top: {}, low: {} }] }); await p.later(); assert.equal(w.days[0].day, DAY2); assert.equal(p.timers.length, 1);
  p.answer = () => json({ today: '20270103', days: [{ day: DAY2, whole: true, top: { temp: { v: 24 } }, low: {} }] }); await p.later(); assert.equal(w.days[0].top.temp.v, 24); assert.equal(p.timers.length, 0, 'and then it\'s done'); const n = p.asks.length; p.state.sheetMode = 'x'; p.loadDays(); await p.wait(); assert.equal(p.asks.length, n + 1); assert.equal(p.timers.length, 0);
});
test('a day that is picked: what there is at once, more when it comes; and over midnight yesterday is another day', async () => {
  const p = page(), w = p.state.wx; w.days = [{ day: DAY2 }]; w.daysOf = '20270103'; p.answer = () => json({ day: DAY2, asking: true, points: [{ t: 1, temp: 20 }] }); p.wxGo(1); await p.wait(); assert.deepEqual(p.asks, ['/api/weather/history/' + DAY2]); assert.equal(w.past.points.length, 1);
  p.answer = () => json({ day: DAY2, asking: false, whole: true, points: [{ t: 1, temp: 20 }, { t: 2, temp: 21 }] }); await p.later(); assert.equal(w.past.points.length, 2); assert.equal(p.timers.length, 0);
  p.answer = (u) => json(/days/.test(u) ? { today: '20270104', days: [{ day: '20270103', whole: true, top: {}, low: {} }] } : { day: '20270103', whole: true, points: [] }); p.loadDays(); await p.wait(); await p.wait(); assert.equal(p.asks.pop(), '/api/weather/history/20270103'); assert.equal(w.past.points.length, 0);
  p.answer = () => { throw new Error('away'); }; p.wxGo(2); await p.wait(); assert.equal(w.past.failed, true); assert.equal(p.timers.length, 1, 'again in a few seconds');
  assert.equal(p.wxGood({ part: true, share: 0.01 }), false); assert.equal(p.wxGood({ part: true, share: 0.9 }), true); assert.equal(p.wxGood({ part: false, share: 0.8 }), true); assert.equal(p.wxGood(undefined), false);
  assert.match(p.wxGap({ gap: [at(2027, 0, 2, 7, 3), NIGHT] }, 'yesterday'), /^Only a part of yesterday is in so far: nothing from <b>7:03.am<\/b> to <b>midnight<\/b> yet/); assert.match(p.wxGap({ whole: true, gap: [at(2027, 0, 2, 13), at(2027, 0, 2, 17)] }, 'yesterday'), /sent nothing/); assert.equal(p.wxGap({ gap: null }), '');
  assert.match(p.wxNoDay('yesterday', { whole: false }), /by themselves/); assert.match(p.wxNoDay('Friday', { whole: true }), /has no readings for Friday/);
});
test('on a phone the figures of the day and the week are no smaller than the words over them', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8'), m = /@media \(max-width: 849px\) \{ \.st-more b \{ font-size: (\d+)px/.exec(css); assert.ok(m && +m[1] >= 24); assert.ok(css.indexOf(m[0]) > css.indexOf('.st-more b { display: block; font-size: min('), 'after the rule for the tablet');
});
test('the bar on a chart can be taken along by a finger, and up and down still scrolls the page', () => { // (tried with real touches in a browser; these are the rules it hangs on)
  const css = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8'), app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'); assert.match(css, /\.wx-in\.whole \{ touch-action: pan-y; \}/); assert.match(css, /\.wx-grab \{[^}]*touch-action: pan-y/); assert.match(css, /\.wx-swipe \{[^}]*overscroll-behavior: contain auto/);
  const draw = app.slice(app.indexOf('  function renderWx() {'), app.indexOf('  function renderWx() {') + 200); assert.match(draw, /state\.wx\.held/, 'nothing is drawn again while it is held');
});
