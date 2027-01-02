'use strict';
// One answer out of everything that knows about the rain (core/raincast.js), with pretend forecasts that answer the way Open-Meteo's documents say.
// The numbers in it were held against the real rain at the nearest airport (September 2025 to March 2026); that took a gigabyte of old forecasts, so it isn't done again here. What is: that it adds up the way it should.
process.env.TZ = 'Pacific/Auckland';
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const MIN = 60000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 11, 29, 22, 0), HOME = { lat: 10.12345, lon: 20.35499 }; let asked = [], status = 200, refuse = null, none = [], rain = () => 0, M, st, srv; // (11 in the morning; a made-up home)
const ALL = ['ecmwf_ifs', 'ukmo_global_deterministic_10km', 'icon_global', 'gfs_global', 'gem_global', 'meteofrance_arpege_world', 'jma_gsm'];
let clockNow = T0;
test.before(async () => {
  srv = http.createServer((q, r) => {
    asked.push(q.url); const names = new URL('http://x' + q.url).searchParams.get('models').split(','); r.statusCode = status; if (status !== 200) return r.end('{"error":true,"reason":"no"}');
    if (refuse === '?' && names.length > 5) { r.statusCode = 400; return r.end('{"error":true,"reason":"no such thing"}'); } const bad = names.find((n) => n === refuse); if (bad) { r.statusCode = 400; return r.end(JSON.stringify({ error: true, reason: 'Data corrupted at path \'\'. Cannot initialize MultiDomains from invalid String value ' + bad + '.' })); }
    const from = Math.floor(clockNow / (24 * HOUR)) * 24, time = Array.from({ length: 72 }, (_, i) => (from + i) * 3600), h = { time }; for (const n of names) h['precipitation_' + n] = time.map((t) => (none.includes(n) ? null : rain(n, (t * 1000 - T0) / HOUR))); // (the rain of the hour that ends then; hours from T0)
    r.end(JSON.stringify({ hourly: h }));
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-cast-')); process.env.HUB_WX_BACKUP = 'http://127.0.0.1:' + srv.address().port; M = require('../core/raincast'); st = require('../core/store').load();
});
test.after(() => srv.close());
test.beforeEach(() => { asked = []; status = 200; refuse = null; none = []; rain = () => 0; clockNow = T0; delete st.raincast; });
const make = (o) => { const has = Object.assign({ gauge: 0, near: null, radar: null, bow: null, pts: [] }, o), c = new M.RainCast({ place: () => HOME, gauge: () => has.gauge, caught: () => has.pts, near: () => has.near, radar: () => has.radar, bow: () => has.bow }); c.has = has; return c; };
const ask = async (c, t) => { clockNow = t; await c.ask(t); return c; }, seen = (now, o) => Object.assign({ at: now - MIN, picture: now - 8 * MIN, near: 0, nearer: 0 }, o), bow = (now, mm) => ({ at: now - MIN, list: Array.from({ length: 240 }, (_, i) => ({ t: now - MIN + i * MIN, mm: mm(i) })) });

test('seven forecasts in one question, every half hour, without the house in it: a sixth of a day\'s free questions in a whole month', async () => {
  const c = make(); for (let m = 0; m < 24 * 60; m += 5) await ask(c, T0 + m * MIN); assert.ok(asked.length >= 46 && asked.length <= 49, String(asked.length)); assert.ok(asked.length * 31 < 1600);
  const q = new URL('http://x' + asked[0]).searchParams; assert.equal(q.get('latitude'), '10.12'); assert.equal(q.get('longitude'), '20.35'); assert.deepEqual(q.get('models').split(','), ALL); assert.equal(q.get('hourly'), 'precipitation');
});
test('one that goes by another name now is left out and tried again a day later; no answer at all: again in ten minutes, and the old one holds for some hours', async () => {
  rain = () => 2; refuse = 'jma_gsm'; const c = await ask(make(), T0); assert.equal(asked.length, 2); assert.equal(Object.keys(c.sky.mm).length, 6); assert.ok(!asked[1].includes('jma_gsm')); await ask(c, T0 + 31 * MIN); assert.equal(asked.length, 3); refuse = null; await ask(c, T0 + 25 * HOUR); assert.ok(asked[3].includes('jma_gsm'));
  refuse = '?'; asked = []; const q = await ask(make(), T0); assert.equal(asked.length, 2); assert.equal(Object.keys(q.sky.mm).length, 5); refuse = null; asked = [0, 0, 0, 0]; // (it doesn't say which: the five it has known for longest)
  assert.equal(Object.keys(c.sky.mm).length, 7); const t = T0 + 25 * HOUR; status = 503; await ask(c, t + 30 * MIN); await ask(c, t + 35 * MIN); assert.equal(asked.length, 5); await ask(c, t + 40 * MIN); assert.equal(asked.length, 6);
  assert.ok(c.view(t + 2 * HOUR).hours.length > 12); assert.match(c.view(t + 2 * HOUR).error, /503/); const late = c.view(t + 9 * HOUR); assert.equal(late.p12, null); assert.equal(late.hours.length, 0); assert.equal(late.state, 'unknown');
});
test('a service with nothing for here doesn\'t count, and its silence isn\'t taken for dry', async () => {
  rain = () => 2; const a = await ask(make(), T0), p = a.view(T0).p3; none = ['gfs_global', 'jma_gsm']; const b = await ask(make(), T0), v = b.view(T0); assert.equal(v.p3, p); assert.deepEqual(v.agree, { yes: 5, of: 5 }); assert.equal(v.sources.find((s) => s.id === 'jma_gsm').says, 'Not in today');
});
test('however sure they all are, it never says certain, and never that it can\'t rain', async () => {
  rain = () => 30; const wet = await ask(make({ gauge: 5, radar: seen(T0, { wet: true, level: 3 }), bow: bow(T0, () => 9) }), T0); for (const h of wet.view(T0).hours) assert.ok(h.p <= 95);
  rain = () => 0; const dry = await ask(make({ radar: seen(T0), bow: bow(T0, () => 0) }), T0), v = dry.view(T0); for (const h of v.hours) assert.ok(h.p >= 2 && h.p <= 5, String(h.p)); assert.equal(v.title, 'Looks dry for the next 12 hours'); assert.equal(v.state, 'dry'); assert.equal(v.short, 'Looks dry');
});
test('rain in the forecasts for the afternoon: likely, from when, how hard and until when; one of seven isn\'t enough', async () => {
  rain = (n, h) => (h > 4 && h <= 7 ? 3 : 0); const v = (await ask(make({ radar: seen(T0), bow: bow(T0, () => 0) }), T0)).view(T0); assert.equal(v.state, 'likely'); assert.equal(v.title, 'Rain likely from about 3 PM'); assert.match(v.text, /^Steady rain, over by about [67] PM\./); assert.ok(v.p3 <= 15 && v.p12 >= 80, v.p3 + ' ' + v.p12); assert.equal(v.short, 'Rain likely 3 PM');
  assert.equal(v.sources.find((s) => s.id === 'icon_global').says, 'Rain from 3 PM, 9 mm by 6 PM'); rain = (n, h) => (n === 'gem_global' && h > 4 && h <= 7 ? 3 : 0); const w = (await ask(make(), T0)).view(T0); assert.equal(w.state, 'dry', w.title); assert.ok(w.p12 > v.p3, String(w.p12));
  rain = (n, h) => (['gem_global', 'ecmwf_ifs', 'icon_global'].includes(n) && h > 4 && h <= 6 ? 0.9 : 0); const m = (await ask(make(), T0)).view(T0); assert.equal(m.state, 'maybe', m.title); assert.match(m.title, /^Might rain (between|from about)/); assert.match(m.text, /if it comes/); assert.match(m.short, /^[34]\d?[05]?% rain \d/, m.short);
});
test('the radar\'s warning goes first, whatever the forecasts say, and two that see the same are surer than one', async () => {
  const near = { coming: { mins: 20, where: 'Somewhere', km: 15, side: 'north-west', level: 1, sure: 1 } }, c = await ask(make({ radar: seen(T0, near) }), T0), v = c.view(T0); assert.equal(v.state, 'coming'); assert.equal(v.title, 'Rain in about 20 minutes'); const one = c.look(T0, T0 + HOUR, T0).p; assert.ok(one > 0.5, String(one));
  c.has.bow = bow(T0, (i) => (i > 20 && i < 50 ? 1.5 : 0)); assert.ok(c.look(T0, T0 + HOUR, T0).p > one); c.has.bow = bow(T0, () => 0); const not = c.look(T0, T0 + HOUR, T0).p; assert.ok(not < one && not > 0.35, String(not));
  // no radar for it: the forecasts alone are a good deal less sure than with a radar that sees nothing
  rain = () => 1; const f = await ask(make(), T0 + 40 * MIN), t = T0 + 40 * MIN, alone = f.look(t, t + HOUR, t).p; f.has.radar = seen(t); f.has.bow = bow(t, () => 0); assert.ok(f.look(t, t + HOUR, t).p < alone * 0.6); f.has.radar = seen(t - 30 * MIN); f.has.bow = null; assert.equal(f.look(t, t + HOUR, t).p, alone); // (a look of half an hour ago says nothing)
});
test('it rains: until when, and whether more is on its way', async () => {
  rain = (n, h) => (h <= 3 ? 2 : h > 8 && h <= 10 ? 4 : 0); const v = (await ask(make({ gauge: 2.4 }), T0)).view(T0); assert.equal(v.title, 'Raining now'); assert.match(v.text, /over by about (2|3) PM/); assert.match(v.text, /More is likely from about 7 PM/); assert.equal((await ask(make({ gauge: 0.6 }), T0)).view(T0).title, 'Spitting now');
  const c = await ask(make({ gauge: 2.4, radar: seen(T0, { wet: true, clear: { mins: 21 } }) }), T0); assert.match(c.view(T0).text, /clearing in about 20 minutes/);
});
test('the gauge is silent: the stations near it say whether it rains', async () => {
  const c = await ask(make({ gauge: null, near: { wet: 2, n: 3, at: T0 } }), T0); assert.equal(c.wetNow(), true); assert.equal(c.view(T0).sources.find((s) => s.id === 'near').says, 'Wet at 2 of 3'); c.has.near = null; assert.equal(c.wetNow(), null); assert.notEqual(c.view(T0).state, 'now');
});
test('nothing but the radar: it says so for the hour it can see, and no further. Nothing at all: it doesn\'t guess', async () => {
  const c = make({ radar: seen(T0) }), v = c.view(T0); assert.equal(v.title, 'Looks dry for the next hour or so'); assert.equal(v.hours.length, 2); assert.equal(v.p12, null); const n = make({ gauge: null }).view(T0); assert.equal(n.state, 'unknown'); assert.equal(n.p3, null); assert.equal(n.short, '');
});

// Some weeks of it, looked at every half hour: it rains for three hours out of every sixteen. wrong: a service that isn't any good.
async function weeks(days, o) {
  const wetAt = (t) => ((((t - T0) / HOUR) % 16) + 16) % 16 < 3, c = make(); rain = (n, h) => (o && o.wrong === n ? o.says(h) : wetAt(T0 + (h - 0.5) * HOUR) ? 2 : 0); const pts = []; let total = 0;
  for (let m = -90; m <= days * 24 * 60; m += 5) { const t = T0 + m * MIN; if (wetAt(t - MIN)) total += 0.2; pts.push({ t, total }); if (m < 0) continue; c.has.pts = o && o.silent ? [] : pts.slice(-19); c.has.gauge = o && o.silent ? null : wetAt(t - MIN) ? 2.4 : 0; c.has.radar = o && o.radar ? o.radar(t, wetAt) : null; clockNow = t; if (m % 30 === 0) await c.check(t); } return c;
}
test('a forecast that is always wrong loses its say by itself, the good ones keep theirs, and the answer is the better for it', async () => {
  const c = await weeks(21, { wrong: 'gfs_global', says: () => 3 }); assert.ok(c.weight('gfs_global') < 0.3, String(c.weight('gfs_global'))); assert.ok(c.weight('icon_global') > 0.8); assert.ok(c.weight('ecmwf_ifs') >= 1.6); const t = T0 + 21 * 24 * HOUR, who = c.view(t).sources.find((s) => s.id === 'gfs_global'); assert.equal(who.low, true);
  const r = c.view(t).record; assert.ok(r.days >= 20 && r.days <= 23 && r.right > 80 && r.seen > 90, JSON.stringify(r)); assert.ok(JSON.stringify(st.raincast).length < 12000, String(JSON.stringify(st.raincast).length)); // (and it doesn't keep much)
});
test('a radar that calls out for nothing counts for less after some weeks, one that is right for more', async () => {
  const cry = await weeks(14, { radar: (t) => seen(t, { coming: { mins: 20, level: 1, where: '', km: 9, side: 'west' } }) }), good = await (async () => { const a = cry.worth('radar', 0, 'coming'); delete st.raincast; await weeks(14, { radar: (t, wet) => seen(t, wet(t + 20 * MIN) ? { coming: { mins: 20, level: 1, where: '', km: 9, side: 'west' } } : {}) }); return [a, cry.worth('radar', 0, 'coming')]; })();
  const begin = Math.log(0.55 / 0.012); assert.ok(good[0] < begin / 3, String(good[0])); assert.ok(good[1] > good[0] + 2, String(good)); });
test('nothing is learned from a gauge that is silent', async () => { await weeks(4, { silent: true }); const m = st.raincast; assert.deepEqual(m.told, {}); assert.deepEqual(m.by, {}); assert.ok(!m.shift); });
test('the page: the answer on top, a bar for each hour that can be tapped, what each source says, and nothing of a name runs as code', async () => {
  const box = { window: {}, Date, Math }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/nextrain.js'), 'utf8'), box); const html = (v, k) => box.window.HubNextRain.html(v, k, (n) => '<svg data-i="' + n + '"></svg>');
  rain = (n, h) => (n !== 'jma_gsm' && h > 4 && h <= 7 ? 3 : 0); const c = await ask(make({ radar: seen(T0), bow: bow(T0, () => 0), near: { wet: 0, n: 3, at: T0 - 9 * MIN } }), T0), v = JSON.parse(JSON.stringify(c.view(T0))), h = html(v, null);
  assert.match(h, /<h3>Rain likely from about 3&nbsp;PM<\/h3>/); assert.equal((h.match(/data-nrh=/g) || []).length, 12); assert.match(h, /<b>0 of 7<\/b> weather services have rain in the next 3 hours/); assert.match(h, /Rain from 3&nbsp;PM, 9 mm by 6&nbsp;PM/); assert.match(h, /Dry for 12 hours/); assert.match(h, /9 min ago/); assert.match(h, /data-i="rain"/); assert.match(h, /open-meteo\.com/); assert.match(h, /keeps score/);
  const b = (x) => /class="nr-h on" data-nrh="(\d+)"/.exec(x)[1]; assert.equal(v.hours[+b(h)].p, Math.max(...v.hours.slice(0, 12).map((x) => x.p))); assert.equal(b(html(v, 2)), '2'); assert.match(html(v, 0), /<b>Now to 12 PM:<\/b>/);
  v.sources[1].says = '<img src=x onerror=alert(1)>'; assert.ok(!html(v, null).includes('<img')); const none = make({ gauge: null }).view(T0); assert.match(html(JSON.parse(JSON.stringify(none)), null), /Can't tell just now/);
});
test('"will it rain?": what it all comes to, when the radar has nothing to say', async () => {
  const { answer } = require('../core/answers'), w = { data: { temp: 21, forecast: { rainChance: 40, days: [] }, units: {} } }, say = (c, radar) => answer('will it rain', { weather: w, rain: radar || '', ahead: c.spoken(T0), now: new Date(T0) });
  rain = (n, h) => (h > 4 && h <= 7 ? 3 : 0); const c = await ask(make(), T0); assert.match(say(c), /^Probably, from about 3 PM\. Steady rain/); assert.match(say(c, 'Dry for 3 h+'), /^Probably, from about 3 PM/); assert.match(say(c, 'Rain in 25 min'), /^Yes, rain in about 25 minutes/); assert.match(answer('will it rain tonight', { weather: w, rain: '', ahead: c.spoken(T0), now: new Date(T0) }), /40 percent/);
  rain = () => 0; const d = await ask(make(), T0); assert.match(say(d), /^I don't think so\. It looks dry for the next 12 hours\./); assert.match(c.spoken(T0).sure, /percent chance in the next 12 hours/); assert.equal(make({ gauge: null }).spoken(T0).text, ''); assert.match(answer('will it rain', { weather: w, rain: '', ahead: null, now: new Date(T0) }), /40 percent/);
});
test('a "might rain" card that next to no forecast has rain for isn\'t shown; with rain in the forecasts it is, and a real warning always', async () => {
  const c = await ask(make(), T0), W = require('../core/radar').RainWatch, w = new W(() => HOME, () => 0, null); assert.equal(w.doubt(T0), false, 'no forecasts to ask'); w.sky = (t) => c.apart(t); assert.ok(c.apart(T0) < 0.04, String(c.apart(T0))); assert.equal(w.doubt(T0), true);
  rain = (n, h) => (h > 0 && h <= 2 && ['ecmwf_ifs', 'gem_global', 'icon_global'].includes(n) ? 0.5 : 0); const d = await ask(make(), T0); w.sky = (t) => d.apart(t); assert.ok(d.apart(T0) > 0.08, String(d.apart(T0))); assert.equal(w.doubt(T0), false); assert.equal(make().apart(T0), null);
});
