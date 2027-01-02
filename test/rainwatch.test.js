'use strict';
// "Rain is coming" (core/radar.js), with a pretend radar that hands out map tiles like the real one.
// It takes a while, so it runs as two halves at the same time: every other test here, the rest from rainwatch2.test.js.
const real = require('node:test'), HALF = process.env.RAIN_HALF === '2' ? 1 : 0; let nth = 0;
const test = Object.assign((name, fn) => (nth++ % 2 === HALF ? real(name, fn) : null), { before: real.before, after: real.after });
const assert = require('node:assert'), http = require('http'), zlib = require('zlib'), fs = require('fs'), os = require('os'), path = require('path');

const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function chunk(t, d) { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); let c = 0xffffffff; for (const x of b) c = crcs[(c ^ x) & 255] ^ (c >>> 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE((c ^ 0xffffffff) >>> 0, b.length + 4); return o; }
// at(x, y): a colour, or -1. With each of the five ways a line can be packed.
function draw(w, h, at, palette) {
  const cols = palette ? [-1, 0x88ddee, 0x0077aa, 0x005588, 0xffaa00] : null, n = palette ? 1 : 4, rows = [];
  for (let y = 0; y < h; y++) { const l = Buffer.alloc(w * n); for (let x = 0; x < w; x++) { const c = at(x, y); if (palette) l[x] = cols.indexOf(c); else if (c >= 0) l.set([c >> 16, c >> 8 & 255, c & 255, 255], x * 4); } rows.push(l); }
  const out = rows.map((l, y) => { const f = y % 5, o = Buffer.alloc(l.length + 1); o[0] = f; for (let i = 0; i < l.length; i++) { const a = i >= n ? l[i - n] : 0, b = y ? rows[y - 1][i] : 0, c = y && i >= n ? rows[y - 1][i - n] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); o[i + 1] = l[i] - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]; } return o; });
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = palette ? 3 : 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head)].concat(palette ? [chunk('PLTE', Buffer.from([0, 0, 0].concat(...cols.slice(1).map((c) => [c >> 16, c >> 8 & 255, c & 255])))), chunk('tRNS', Buffer.from([0]))] : [], [chunk('IDAT', zlib.deflateSync(Buffer.concat(out))), chunk('IEND', Buffer.alloc(0))]));
}

const HOME = { lat: -37.7, lon: 176.2 }, T0 = Date.UTC(2026, 11, 28, 1, 0);
let rain = () => -1, frames = [], palette = false, asked = 0, every = 10, n = 0, drawn = {}; // rain(east km, south km, minutes since T0): a colour
const srv = http.createServer((q, r) => {
  if (q.url === '/public/weather-maps.json') return r.end(JSON.stringify({ host: 'http://127.0.0.1:' + srv.address().port, radar: { past: frames.map((m) => ({ time: (T0 + m * 60000) / 1000, path: '/v2/radar/' + m })) } }));
  const m = q.url.match(/^\/v2\/radar\/(-?\d+)\/512\/6\/(\d+)\/(\d+)\/2\/0_0\.png$/); asked++; assert.ok(m, q.url);
  const all = 256 * 128, k = 40075.017 * Math.cos(HOME.lat * Math.PI / 180) / all, x0 = (HOME.lon + 180) / 360 * all, y0 = (1 - Math.asinh(Math.tan(HOME.lat * Math.PI / 180)) / Math.PI) / 2 * all;
  const at = Math.floor(+m[1] / every) * every, key = [n, m[2], m[3], at, palette]; // every: how many minutes there are between two that differ
  r.end(drawn[key] = drawn[key] || tile(+m[2], +m[3], x0, y0, k, at));
});
function tile(tx, ty, x0, y0, k, at) { const c = []; for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) c.push(rain((tx * 512 + i * 2 + 1 - x0) * k, (ty * 512 + j * 2 + 1 - y0) * k, at)); return draw(512, 512, (x, y) => c[(y >> 1) * 256 + (x >> 1)], palette); } // a dot of two by two
// A band of rain with ragged edges and heavier middles, its middle at (x, y) at T0, moving vx, vy km an hour.
const shower = (x, y, vx, vy, wide, long) => (e, s, m) => { const dx = e - x - vx * m / 60, dy = s - y - vy * m / 60, a = Math.hypot(dx / wide, dy / long) + 0.18 * Math.sin(dx / 5) * Math.cos(dy / 7); return a > 1 ? -1 : a > 0.7 ? 0x88ddee : a > 0.35 ? 0x0077aa : 0x005588; };
let R, said;
const watch = (...a) => { delete require('../core/store').load().rainMind; return new R.RainWatch(...a); }; // as on a hub that starts for the first time
test.before(async () => { await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-rain-')); process.env.HUB_RADAR = 'http://127.0.0.1:' + srv.address().port; R = require('../core/radar'); const calm = R.RainWatch.prototype.calm; R.RainWatch.prototype.calm = function () { this.most = 1e9; return calm.call(this); }; });
test.after(() => srv.close());
const back = (now) => Array.from({ length: 13 }, (_, i) => now - 4 - (12 - i) * 10);
// Runs the clock from picture to picture and says what it told at which minute.
async function run(upTo, f) {
  rain = f; n++; said = []; const w = watch(() => HOME); let now = 0; w.on('coming', (c) => said.push(Object.assign({ m: now }, c)));
  for (now = 4; now <= upTo; now += 10) { frames = back(now); await w.check(T0 + now * 60000); } return w;
}

test('reads the pictures, with see-through and with a palette', () => {
  for (const pal of [false, true]) { const p = R.png(draw(20, 11, (x, y) => x < 5 ? -1 : y % 2 ? 0x0077aa : 0x005588, pal)); assert.equal(p.at(4, 3), -1); assert.equal(p.at(7, 3), 0x0077aa); assert.equal(p.at(19, 10), 0x005588); }
  assert.equal(R.dbz(0x0077aa), 25); assert.equal(R.dbz(0x005588), 30); assert.equal(R.dbz(0xcec087), 8); assert.equal(R.dbz(-1), 0);
  assert.throws(() => R.png(Buffer.from('<html>Too many requests, please slow down</html>')));
});

test('rain near Matamata that heads this way: told once, with where it is and how long it takes', async () => {
  await run(150, shower(-62, 12, 45, -9, 22, 26)); // its edge is some 40 km off, coming at 46 km an hour
  assert.deepEqual(said.slice(1).map((x) => x.title), ['Moderate rain is coming', 'Rain is stopping soon'], 'its middle is harder, and then it ends'); const s = said[0], here = s.m + s.mins;
  assert.ok(here > 35 && here < 80, 'here after ' + here + ' minutes'); assert.ok(s.m < 30, 'told in good time: ' + s.m);
  assert.ok(s.km <= 45 || s.mins <= 30, 'close: ' + s.km + ' km'); assert.match(s.text, /^Near (Matamata|the Kaimais|Te Aroha|Katikati|Tīrau), here in (about|over) /); assert.equal(s.title, 'Spitting is coming', 'its edge is thin');
});

test('rain that goes by, goes away or stands still says nothing', async () => {
  await run(90, shower(-60, -75, 50, 0, 22, 22)); assert.deepEqual(said, [], 'goes by to the north');
  await run(60, shower(40, 0, 45, 0, 20, 25)); assert.deepEqual(said, [], 'goes away');
  await run(60, shower(-45, 5, 0, 0, 20, 25)); assert.deepEqual(said, [], 'stands still');
  await run(30, () => -1); assert.deepEqual(said, [], 'dry');
});

test('nothing while it\'s already raining at home, or with an old picture, or when it\'s switched off', async () => {
  const w = await run(30, (e, s, m) => { const a = shower(0, 0, 0, 0, 14, 14)(e, s, m); return a >= 0 ? a : shower(-70, 0, 40, 0, 20, 25)(e, s, m); }); assert.deepEqual(said.filter((x) => x.was === 'coming'), []); assert.equal(w.last.wet, true);
  n++; rain = shower(-62, 12, 45, -9, 22, 26); frames = [-30, -20, -10, 0]; const o = watch(() => HOME); o.on('coming', () => assert.fail('told')); assert.equal(await o.check(T0 + 50 * 60000), null);
  const st = require('../core/store').load(); st.settings.rainWatch = false; asked = 0; assert.equal(await o.check(T0 + 60000), null); assert.equal(asked, 0); st.settings.rainWatch = true;
});

test('the card stays, and says what happens to the rain', async () => {
  const st = require('../core/store').load(); st.rainCard = null; const seen = [];
  n++; rain = shower(-62, 12, 45, -9, 22, 26); const w = watch(() => HOME); for (const e of ['coming', 'card']) w.on(e, (c) => { if (seen[seen.length - 1] !== c.title) seen.push(c.title); });
  for (let now = 4; now <= 180; now += 10) { frames = back(now); await w.check(T0 + now * 60000); }
  assert.deepEqual(seen, ['Spitting is coming', 'Moderate rain is coming', 'Rain is stopping soon', 'The rain has passed']); assert.equal(st.rainCard.was, 'over');
  // Heads here, then turns away.
  st.rainCard = null; seen.length = 0; const to = shower(-62, 12, 45, -9, 22, 26), far = shower(-62, -90, 45, -20, 22, 26); const v = watch(() => HOME); v.on('card', (c) => seen.push(c.title));
  n++; rain = to; for (const now of [4, 14, 24]) { frames = back(now); await v.check(T0 + now * 60000); } assert.equal(st.rainCard.was, 'coming');
  n++; rain = far; for (const now of [84, 94, 104, 114]) { frames = back(now); await v.check(T0 + now * 60000); } assert.equal(st.rainCard.title, 'The rain missed us');
});

test('a picture that was seen isn\'t fetched again', async () => {
  palette = true; n++; rain = shower(-62, 12, 45, -9, 22, 26); const w = watch(() => HOME); frames = [-30, -20, -10, 0]; asked = 0; await w.check(T0 + 60000); const first = asked; assert.ok(first <= 4 * 12, String(first)); await w.check(T0 + 5 * 60000); assert.equal(asked, first);
  frames = [-20, -10, 0, 10]; await w.check(T0 + 11 * 60000); assert.ok(asked > first && asked <= first + 12); palette = false;
});

// Seen on the real one on 29 December 2026: the same picture six times running, under six times of day.
test('a radar that is new only once an hour: the repeats are left out, and it still tells in time', async () => {
  every = 60; try {
    const w = await run(240, shower(-150, 12, 45, -4, 25, 60)); assert.ok(said.length && said.slice(1).every((x) => x.was === 'clearing' || /^Moderate/.test(x.title))); const s = said[0], here = s.m + s.mins; // its edge is 125 km off, coming at 45 km an hour: here after some 165 minutes
    assert.ok(here > 135 && here < 200, 'here after ' + here); assert.ok(s.mins >= 15, 'told ' + s.mins + ' minutes before'); assert.ok(Math.abs(w.view().move.x - 45) < 10, JSON.stringify(w.view().move));
    const m = await w.map(T0 + 240 * 60000); assert.deepEqual(m.frames.map((f) => (f.t - T0) / 60000 % 60), m.frames.map(() => m.frames[0] && (m.frames[0].t - T0) / 60000 % 60)); assert.ok(m.frames.length >= 2 && m.frames.length <= 4, String(m.frames.length));
    // Just started: when the oldest one really came nobody knows, so that isn't used.
    const v = watch(() => HOME); frames = back(234); const q = await v.map(T0 + 234 * 60000); assert.deepEqual(q.frames.map((f) => f.path), m.frames.slice(-q.frames.length).map((f) => f.path)); assert.ok(q.frames.length >= 1 && !q.frames.some((f) => f.unsure));
  } finally { every = 10; }
});

// "I need like a 20-minute to half an hour warning before rain is going to come to my address", from any direction.
test('rain from every side is told some half an hour before', async () => {
  const st = require('../core/store').load();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, f = shower(-70 * Math.cos(a), -70 * Math.sin(a), 48 * Math.cos(a), 48 * Math.sin(a), 24, 24), at = (m) => { let c = 0; for (let x = -4; x <= 4; x += 2) for (let y = -4; y <= 4; y += 2) if (f(x, y, m) >= 0) c++; return c >= 7; };
    st.rainCard = null; n++; rain = f; said = []; const w = watch(() => HOME); let now = 0, here = 0; while (!at(here)) here++; w.on('coming', (c) => said.push(Object.assign({ m: now }, c)));
    for (now = 4; now <= here; now += 5) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); }
    assert.equal(said.length, 1, 'side ' + i); assert.ok(here - said[0].m >= 20 && here - said[0].m <= 42, said[0].side + ': told ' + (here - said[0].m) + ' minutes before'); if (process.env.SHOW) console.log(said[0].side, here - said[0].m, said[0].text);
  }
  st.rainCard = null;
});

test('a gauge further off: what is left of the way gets shorter', () => {
  const g = (since) => R.settle({ wet: false, speed: 40 }, [{ name: 'Matamata', rate: 1, mins: 57, km: 37, side: 'west', since }], 30).coming; assert.equal(g(0).mins, 57); assert.equal(g(25).mins, 32); assert.equal(g(70).mins, 5); assert.equal(g(90), null, 'it should have been here long ago');
});

test('spitting: a whole field of the faintest colour counts as light rain, a few specks do not', () => {
  const field = (from, thin) => { const g = new Uint8Array(R.N * R.N); for (let r = 0; r < R.N; r++) for (let c = 0; c < R.N; c++) { const x = (c + 0.5) * R.CELL - R.HALF; if (x < from && x > from - 90 && (!thin || (r * 7 + c * 3) % 5 === 0)) g[r * R.N + c] = 8; if (x < from - 50 && x > from - 90 && Math.sin(r / 5) > 0.2 && Math.sin(c / 3 + r / 9) > -0.4) g[r * R.N + c] = 25; } return g; };
  const l = R.look(HOME, [{ t: T0, g: field(-90) }, { t: T0 + 3600000, g: field(-50) }], 0); assert.equal(l.coming, null, 'only the faintest colour: three in four of those never get here'); assert.ok(l.maybe);
  const some = (from) => field(from).map((v, i) => (v && i % 4 ? Math.max(15, v) : v)), k = R.look(HOME, [{ t: T0, g: some(-90) }, { t: T0 + 3600000, g: some(-50) }], 0); assert.ok(k.coming && k.coming.light && k.coming.mins >= 55 && k.coming.mins <= 85, JSON.stringify(k)); assert.equal(R.words(k.coming).title, 'Spitting is coming');
  const far = R.look(HOME, [{ t: T0, g: field(-90, true) }, { t: T0 + 3600000, g: field(-50, true) }], 0); assert.ok(!far.coming || !far.coming.light, JSON.stringify(far));
});

test('the card has the time it gets here, and keeps to it', () => {
  const st = require('../core/store').load(), w = watch(() => HOME), t = Date.now(), at = (m, mins, more) => { w.follow(Object.assign({ coming: { mins, km: 20, where: 'Te Aroha', side: 'west' } }, more), t + m * 60000, false); return Math.round((st.rainCard.at - t) / 60000); };
  st.rainCard = { id: t, title: 'Rain is coming', text: 'x', was: 'coming', at: t + 30 * 60000 };
  assert.equal(at(5, 27), 30, 'two minutes later: leave it'); assert.equal(at(10, 35), 45, 'a quarter of an hour later: say so'); assert.equal(at(42, 5), 45, 'the last minutes are not put back'); assert.equal(at(47, 5), 45);
  at(50, 15, { gap: true }); assert.equal(st.rainCard.title, 'It\'s spitting'); st.rainCard = null;
});

// "So it knows that it's drizzling now. If there's heavier rain coming, the card should come up saying moderate rain or heavy rain or intense rain coming."
test('the hourly radar is read as strong as it is: RainViewer\'s own table', () => {
  const { dbz } = require('../core/radar'); for (const [v, c] of [[8, 0xcec087], [15, 0x88ddee], [15, 0x36bae5], [20, 0x00a3e0], [25, 0x0077aa], [30, 0x005588], [30, 0x004768], [35, 0xffee00], [40, 0xffaa00], [40, 0xff8100], [45, 0xff4400], [50, 0xc10000], [55, 0xffaaff]]) assert.equal(dbz(c), v, c.toString(16)); assert.equal(dbz(-1), 0);
});
// 2 January 2027, 10:10 pm: a trace had gone over home half an hour before, that nobody felt. It counted as a spell of rain, and the real rain behind it got its first card only when it was called moderate.
test('a trace overhead that nobody feels does not keep the real rain behind it quiet', async () => {
  const st = require('../core/store').load(); n++; st.rainCard = null; delete st.rainMind; const said = [], w = watch(() => HOME, () => false); let now = 0; w.on('coming', (c) => said.push(Object.assign({ m: now }, c)));
  rain = (e, s, m) => { const x = e - 60 * m / 60, wob = Math.sin(x / 9) * Math.cos(s / 7); return Math.hypot((x + 19) / 5, s / 30) < 1 ? 0xcec087 : x < -84 + 4 * wob && x > -170 && Math.abs(s) < 80 ? (wob > 0.3 ? 0x005588 : 0x0077aa) : -1; }; // the trace is over home for some ten minutes, twenty minutes in, the rain gets here after some 84
  for (now = 4; now <= 80; now += 5) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); }
  assert.ok(st.rainMind.wet > T0, 'the trace was seen'); assert.equal(said.length, 1, JSON.stringify(said.map((x) => [x.m, x.title, x.mins]))); assert.ok(said[0].drops && / is coming$/.test(said[0].title) && said[0].m >= 40 && said[0].m <= 64 && Math.abs(said[0].m + said[0].mins - 82) < 12, JSON.stringify([said[0].m, said[0].title, said[0].mins])); st.rainCard = null; delete st.rainMind;
});
test('harder rain behind the drizzle: a card of its own, with how hard, how far and when', async () => {
  const st = require('../core/store').load(), names = [[0x005588, 'Moderate rain'], [0xffaa00, 'Heavy rain'], [0xc10000, 'Intense rain']];
  for (const [colour, name] of names) {
    n++; st.rainCard = null; said = []; const cards = [], wob = (e, s) => Math.sin(e / 9) * Math.cos(s / 7), w = watch(() => HOME, () => false);
    rain = (e, s, m) => { const x = e - 48 * m / 60, core = Math.hypot((x + 75) / 16, (s + 4) / 22) + 0.15 * wob(x, s); return core < 0.75 ? colour : core < 1 ? 0x0077aa : Math.abs(s) < 70 && x > -170 && x < 60 && wob(x + 40, s) < 0.75 ? 0xcec087 : -1; };
    let now = 0; w.on('coming', (c) => said.push(Object.assign({ m: now }, c))); w.on('card', (c) => cards.push(c.title));
    for (now = 4; now <= 150; now += 5) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); }
    assert.equal(said.length, 1, name + ': ' + JSON.stringify(said.map((x) => [x.m, x.title]))); const s = said[0], here = s.m + s.mins; // its near edge is some 62 km off, at 48 km an hour: about 78 minutes
    assert.equal(s.title, name + ' is coming'); assert.ok(s.mins >= 25 && s.mins <= 40 && Math.abs(here - 78) < 14, here + ' ' + s.mins); assert.ok(Math.abs(s.km - 48 * s.mins / 60) < 5 && s.speed > 40, String(s.km)); assert.equal(s.at, T0 + here * 60000);
    assert.ok(cards.indexOf(name) >= 0, cards.join()); assert.ok(cards.lastIndexOf('It\'s spitting') > cards.indexOf(name), 'and back to spitting: ' + cards.join()); if (process.env.SHOW) console.log(name, s.m, s.mins, s.km, s.text, cards.join(' > '));
  }
  st.rainCard = null;
});

test('the gauge at home: how much falls says what it is called; drizzle it can\'t feel is still spitting', async () => {
  const st = require('../core/store').load(), f = shower(-20, 0, 30, 0, 90, 60); n++; rain = (e, s, m) => (f(e, s, m) >= 0 ? 0xcec087 : -1); let rate = 0.4; const w = watch(() => HOME, () => rate); st.rainCard = { id: T0, title: 'x', text: 'x', was: 'coming' };
  const at = async (now, r) => { rate = r; frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); return st.rainCard.title; };
  assert.equal(await at(4, 0), 'It\'s spitting', 'not felt yet'); assert.equal(await at(9, 0.4), 'It\'s spitting'); assert.equal(await at(12, 1.8), 'It\'s spitting', 'a few tips, and light on the radar'); assert.equal(await at(14, 2.2), 'It\'s raining'); assert.ok(st.rainLog.some((x) => x.said === 'It\'s raining' && x.gauge === 2.2 && x.radar < 0.7), 'kept, with why'); assert.equal(await at(19, 5), 'Moderate rain'); assert.equal(await at(24, 0.5), 'It\'s spitting');
  for (const m of [29, 39, 49, 59]) assert.equal(await at(m, 0), 'It\'s spitting', 'drizzle at ' + m); rain = () => -1; const t = []; for (let m = 64; m <= 109; m += 5) t.push(await at(m, 0)); assert.equal(t[1], 'It\'s spitting'); assert.equal(t.pop(), 'The rain has passed'); st.rainCard = null;
});

// "The rain radar should show that it stopped raining here, and it has stopped raining."
test('the gauge has stopped tipping: it is over at once, though the radar still has a trace; a real shower behind it is news again', async () => {
  const st = require('../core/store').load(); n++; said = []; let colour = 0xcec087, rate = 0.8, over = null, now = 0; rain = (e, s, m) => { const x = e - 30 * m / 60; return Math.hypot(x / 100, s / 90) + 0.18 * Math.sin(x / 5) * Math.cos(s / 7) < 1 ? colour : -1; };
  const w = watch(() => HOME, () => rate, null, () => over), at = async (m) => { now = m; frames = back(4 + Math.floor((m - 4) / 10) * 10); await w.check(T0 + m * 60000); return st.rainCard.title; }; st.rainCard = { id: T0, title: 'x', text: 'x', was: 'coming' };
  assert.equal(await at(4), 'It\'s spitting'); over = { at: 1, since: 20 }; assert.equal(await at(9), 'The rain has passed', 'not half an hour later'); for (const m of [14, 24, 34]) { rate = 0; assert.equal(await at(m), 'The rain has passed', 'and it stays that way'); } assert.equal(st.rainLog.pop().said, 'Nothing');
  n++; colour = 0x88ddee; st.rainCard = { id: T0, title: 'x', text: 'x', was: 'coming' }; assert.equal(await at(44), 'It\'s spitting', 'clearly more than the trace there was: it spits again');
  over = null; rate = 0.8; st.rainCard = { id: T0, title: 'x', text: 'x', was: 'here' }; assert.equal(await at(46), 'It\'s spitting', 'it tips again');
  n++; colour = 0x0077aa; rate = 0; over = { at: 2, since: 15 }; assert.equal(await at(54), 'It\'s spitting', 'plenty on the radar: not over yet'); over = { at: 2, since: 40 }; assert.equal(await at(59), 'The rain has passed', 'that would have tipped it long ago: an old picture'); st.rainCard = null;
});

// "So the rain stopped for a bit and it's just starting to spit again."
test('stopped, with a trace overhead: the next bit of spitting is told beforehand, with where it is now', async () => {
  const st = require('../core/store').load(); n++; const got = []; let now = 0; // a trace everywhere, and from 60 km off something more
  rain = (e, s, m) => { const x = e - 45 * m / 60; return Math.abs(s) > 95 || x < -150 || x > 100 ? -1 : x + 5 * Math.sin(s / 9) < -60 ? (Math.sin(x / 6) * Math.cos(s / 7) > 0.5 ? 0x00a3e0 : 0x88ddee) : Math.sin(x / 7) * Math.cos(s / 8) > 0.8 ? 0x88ddee : 0xcec087; };
  const w = watch(() => HOME, () => 0, null, () => ({ at: 5, since: 25 })); st.rainCard = { id: T0, title: 'x', text: 'x', was: 'here' };
  for (now = 14; now <= 100; now += 5) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); got.push([now, st.rainCard.title, st.rainCard.km]); }
  const first = got.find((x) => x[1] === 'Spitting is coming'), here = got.find((x) => x[0] > 30 && x[1] === 'It\'s spitting'); assert.ok(first && here, JSON.stringify(got)); assert.ok(here[0] - first[0] >= 15 && here[0] - first[0] <= 45 && Math.abs(here[0] - 80) <= 20, JSON.stringify(got)); assert.ok(first[2] < 35, 'where it is now: ' + first[2]); st.rainCard = null;
});

// "I need a card for like when there's an actual clearing of rain, when the rain's going to stop in like 15 minutes, half an hour."
test('the back of the rain is on its way: a card of its own that counts down to it, and then the rain has passed', async () => {
  const st = require('../core/store').load(); n++; st.rainCard = null; said = []; const cards = [], wob = (e, s) => 6 * Math.sin(s / 11) * Math.cos(e / 13); let now = 0;
  rain = (e, s, m) => { const x = e - 45 * m / 60; return x + wob(x, s) > -60 && x < 40 && Math.abs(s) < 80 ? (Math.sin(x / 5) * Math.cos(s / 6) > 0.4 ? 0x0077aa : 0xcec087) : -1; }; // its back is 60 km off: here after 80 minutes
  const w = watch(() => HOME, () => 0); w.on('coming', (c) => said.push(Object.assign({ m: now }, c))); w.on('card', (c) => cards.push([now, c.title]));
  for (now = 4; now <= 130; now += 5) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); }
  const stop = said.filter((x) => x.was === 'clearing'); assert.equal(stop.length, 1, JSON.stringify(said.concat(cards))); const s = stop[0], ends = (s.at - T0) / 60000;
  assert.equal(s.title, 'Rain is stopping soon'); assert.ok(ends - s.m >= 20 && ends - s.m <= 33 && Math.abs(ends - 80) < 14, s.m + ' ' + ends);
  const over = cards.find((x) => x[1] === 'The rain has passed'); assert.ok(over && over[0] >= 65 && over[0] <= 100, JSON.stringify(cards)); st.rainCard = null;
});

// "Make it as accurate as possible with the rain that's coming. It's got to always look ahead for a fine spell when spitting's coming, when rain's coming."
test('always the next change: spitting, then rain, then a fine spell, then rain again', async () => {
  const st = require('../core/store').load(), old = st.rainMind; st.rainMind = { said: 0, wet: 0 }; st.rainCard = null; n++; const news = []; let now = 0, falls = 0;
  const wob = (e, s) => 5 * Math.sin(s / 11) * Math.cos(e / 13), rough = (x, s) => Math.sin(x / 5) * Math.cos(s / 6);
  rain = (e, s, m) => { const x = e - 45 * m / 60 + wob(e - 45 * m / 60, s); if (Math.abs(s) > 85) return -1; return x > -72 && x < -40 ? (rough(x, s) > 0.5 ? 0x00a3e0 : 0xcec087) : x > -105 && x <= -72 ? (rough(x, s) > 0.3 ? 0x005588 : 0x0077aa) : x > -190 && x < -150 ? (rough(x, s) > 0.3 ? 0x005588 : 0x0077aa) : -1; };
  const w = watch(() => HOME, () => falls); w.on('coming', (c) => news.push([now, c.title, Math.round((c.at - T0) / 60000)])); w.on('card', (c) => news.push([now, c.title]));
  for (now = 4; now <= 230; now += 5) { const x = -45 * now / 60; falls = x < -74 && x > -103 || x < -152 && x > -188 ? 2 : 0; frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); }
  const at = (t, after) => news.find((x) => x[1] === t && x[2] && x[0] > (after || 0)), all = JSON.stringify(news); if (process.env.SHOW) console.log(all);
  const near = (x, when) => { assert.ok(x, when + ' missing: ' + all); assert.ok(x[2] - x[0] >= 15 && x[2] - x[0] <= 38 && Math.abs(x[2] - when) <= 12, when + ': ' + all); return x[0]; };
  near(at('Spitting is coming'), 53); near(at('Rain is coming') || at('Moderate rain is coming'), 96); const dry = near(at('Rain is stopping soon'), 140); near(at('Rain is coming', dry) || at('Moderate rain is coming', dry), 200);
  assert.ok(news.some((x) => x[1] === 'The rain has passed' && x[0] > 130 && x[0] < 165), all); st.rainMind = old; st.rainCard = null;
});

test('a dry break of a few minutes does not end it, a longer one does', () => {
  const st = require('../core/store').load(), w = watch(() => HOME), t = Date.now(); st.rainMind = { said: 0, wet: t }; st.rainCard = { id: t, title: 'It\'s spitting', text: 'x', was: 'here' };
  w.follow({}, t + 20 * 60000); assert.equal(st.rainCard.title, 'It\'s spitting'); w.follow({}, t + 25 * 60000); assert.equal(st.rainCard.title, 'The rain has passed'); st.rainCard = null; delete st.rainMind;
});

test('the card says spitting while it spits, and raining once it rains', () => {
  const st = require('../core/store').load(), w = watch(() => HOME), say = (l) => { w.follow(l, Date.now(), false); return st.rainCard.title; }; st.rainCard = { id: Date.now(), title: 'Rain is coming', text: 'x', was: 'coming' };
  assert.equal(say({ wet: true, spit: true }), 'It\'s spitting'); assert.equal(say({ wet: true }), 'It\'s raining'); assert.equal(say({ due: true }), 'It\'s spitting'); assert.equal(say({}), 'The rain has passed'); st.rainCard = null;
  const g = new Uint8Array(R.N * R.N), h = new Uint8Array(R.N * R.N); for (let i = 0; i < g.length; i++) { const x = i % R.N, y = Math.floor(i / R.N); if (Math.hypot(x - 100, y - 100) < 30) g[i] = 8; if (Math.hypot(x - 96, y - 100) < 30) h[i] = 8; if (Math.hypot(x - 60, y - 60) < 14) h[i] = 25; if (Math.hypot(x - 64, y - 60) < 14) g[i] = 25; }
  const l = R.look(HOME, [{ t: T0, g: h }, { t: T0 + 600000, g }], 0); assert.deepEqual([l.wet, l.spit], [true, true], JSON.stringify(l));
});

test('an hourly picture was taken on the hour, though it comes twenty minutes later', async () => {
  every = 60; try { n++; rain = shower(-60, 0, 20, 0, 25, 40); const w = watch(() => HOME), shift = 20; const h = Date.UTC(2026, 11, 28, 1, 0); assert.equal(h, T0);
    const f = { t: T0 + shift * 60000, till: T0 + 50 * 60000 }; assert.equal(w.taken(f), T0); assert.equal(w.taken({ t: f.t, till: f.t, hourly: true }), T0); assert.equal(w.taken({ t: f.t, till: f.t }), f.t); assert.equal(w.taken({ t: f.t, till: f.till, unsure: true }), f.t);
  } finally { every = 10; }
});

test('the gauges on the way are asked, and decide', async () => {
  every = 60; const st = require('../core/store').load(); try {
    for (const rate of [0, 2]) {
      st.rainCard = null; n++; rain = shower(-150, 12, 45, -4, 25, 60); let put = 0; said = []; const w = watch(() => HOME, null, { look: async (l) => { put++; assert.ok(l.length); return l.map((t) => Object.assign({ rate }, t)); } }); let now = 0; w.on('coming', (c) => said.push(Object.assign({ m: now }, c)));
      for (now = 4; now <= 114; now += 10) { frames = back(now); await w.check(T0 + now * 60000); }
      assert.ok(put > 0); if (rate) { assert.equal(said.length, 1); assert.match(said[0].text, /^Raining in .+ now, here in /); assert.ok(said[0].km <= 45 && said[0].mins <= 60, said[0].text); } else assert.ok(!said.length || (said[0].m - 4) % 60 <= 15, 'only on a fresh picture');
    }
  } finally { every = 10; st.rainCard = null; }
});

test('the rain gauge at home knows better than the radar', async () => {
  n++; rain = shower(0, 0, 5, 0, 30, 30); frames = back(4); let g = false; const w = watch(() => HOME, () => g); assert.equal((await w.check(T0 + 240000)).wet, false); g = null; assert.equal((await w.check(T0 + 240000)).wet, true);
  n++; rain = () => -1; g = true; const v = watch(() => HOME, () => g); frames = back(4); await v.check(T0 + 240000); rain = shower(80, 80, 9, 0, 9, 9); n++; frames = back(14); assert.equal((await v.check(T0 + 14 * 60000)).wet, true);
});

// 29 December 2026, 2:17: an hour into light rain that the gauge at home hadn't felt, the hub was updated and said "Rain is coming, raining in Morrinsville now, 10 min".
test('already raining lightly, the gauge at home still dry, and the hub starts again: no "rain is coming"', async () => {
  const st = require('../core/store').load(); st.rainCard = null; n++; rain = shower(-40, 0, 45, 0, 70, 60); said = []; { const f = rain; rain = (e, s, m) => { const c = f(e, s, m); return c === 0x005588 ? 0x0077aa : c; }; }
  const make = (f) => { const w = f(() => HOME, () => false, { look: async (l) => l.map((t) => Object.assign({ rate: 1 }, t)) }); w.on('coming', (c) => said.push(c)); return w; };
  let w = make(watch); for (const now of [4, 14, 24]) { frames = back(now); await w.check(T0 + now * 60000); } assert.equal(w.last.due, true); assert.deepEqual(said, []);
  w = make((...a) => new R.RainWatch(...a)); for (const now of [34, 44]) { frames = back(now); await w.check(T0 + now * 60000); } assert.deepEqual(said, []);
  st.rainCard = { id: Date.now(), title: 'Rain is coming', text: 'x', was: 'coming' }; frames = back(54); await w.check(T0 + 54 * 60000); assert.equal(st.rainCard.title, 'It\'s spitting'); st.rainCard = null;
});

test('the live rain map gets the pictures of the last hours, and never an address that isn\'t one', async () => {
  const w = await run(24, shower(-60, 0, 40, 0, 25, 40)); assert.ok(Math.abs(w.view().move.x - 40) < 8 && Math.abs(w.view().move.y) < 8, JSON.stringify(w.view().move)); assert.ok(w.view().about > 1);
  const m = await w.map(T0 + 24 * 60000); assert.equal(m.now, T0 + 24 * 60000); assert.deepEqual(m.frames[m.frames.length - 1], { t: T0 + 20 * 60000, id: T0 + 20 * 60000, path: '/v2/radar/20' }); assert.deepEqual(m.move, w.view().move);
  const v = watch(() => HOME); v.pics = { at: T0, host: '', frames: [{ t: T0, path: '/v2/x' }] }; await assert.rejects(v.map(T0));
});

test('its squares come through the hub, each asked for once, and only what is on the map', async () => {
  const w = watch(() => HOME), now = Math.floor(Date.now() / 60000) - T0 / 60000; n++; rain = (e, s, m) => shower(-60, 0, 40, 0, 25, 40)(e, s, m - now); frames = [now - 14, now - 4]; const t = T0 + frames[1] * 60000; await w.map(); asked = 0;
  const [a, b] = await Promise.all([w.tile(t, 61, 41), w.tile(t, 61, 41)]); assert.equal(a, b); assert.equal(a.readUInt32BE(0), 0x89504e47); await w.tile(t, 61, 41); assert.equal(asked, 1);
  assert.equal(await w.tile(t + 1, 63, 39), null); assert.equal(await w.tile(t, 12, 39), null); assert.equal(asked, 1);
});

test('which way the rain went, for each part of the map: north one way, south another; and what stood still stands still', () => {
  const box = { window: {}, Math, Uint8Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box);
  const w = 600, h = 900, pic = (nx, ny, sx, sy) => { const px = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const n = y < h / 2, X = x - (n ? nx : sx), Y = y - (n ? ny : sy), v = 60 + 60 * Math.sin(X / 23) * Math.cos(Y / 31) + 40 * Math.sin(X / 57 + Y / 41); px[y * w + x] = v > 50 ? Math.min(150, v) : 0; } return { w, h, px }; };
  const f = box.window.HubRain.flow(pic(0, 0, 0, 0), pic(12, 6, -6, 9), 1), at = (c, r) => [f[r * 9 + c][0] * 600, f[r * 9 + c][1] * 900], near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 3);
  assert.ok(near(at(3, 1), [12, 6]), String(at(3, 1))); assert.ok(near(at(5, 10), [-6, 9]), String(at(5, 10)));
  const still = box.window.HubRain.flow(pic(0, 0, 0, 0), pic(0, 0, 0, 0), 1); assert.ok(still.every((v) => Math.abs(v[0]) + Math.abs(v[1]) < 0.002));
  assert.ok(box.window.HubRain.flow({ w, h, px: new Uint8Array(w * h) }, pic(0, 0, 0, 0), 1).every((v) => v[0] === 0 && v[1] === 0), 'dry');
});

// "I got a rain thing saying it was coming from the Kaimais, then near the Mount, but it actually hasn't rained here. It just has to be certain." (29 December 2026)
test('only rain that is as good as certain is told; a gauge over the hills alone is not', async () => {
  const st = require('../core/store').load(), by = shower(-60, -120, 40, 0, 30, 30), go = async (colour, thin) => { // heavy rain that goes by, and a band of that colour that heads this way (thin: only a strip of it)
    const band = shower(-60, 0, 40, 0, 25, thin ? 5 : 40);
    const w = watch(() => HOME), said = []; w.on('coming', (c) => said.push(c.title)); st.rainCard = null; n++; rain = (e, s, m) => (band(e, s, m) >= 0 ? colour : by(e, s, m)); for (const m of [4, 14, 24, 34, 44]) { frames = back(m); await w.check(T0 + m * 60000); } return said;
  };
  assert.deepEqual(await go(0xcec087), [], 'a trace: no pop-up'); assert.equal(st.rainCard, null, 'and no card: too seldom it gets here'); assert.deepEqual(await go(0x88ddee, true), []); assert.equal(st.rainCard.title, 'Might drizzle'); assert.match(st.rainCard.text, /maybe here within the hour/); assert.deepEqual(await go(0x88ddee), ['Spitting is coming']); assert.deepEqual(await go(0x0077aa), ['Rain is coming']);
  const g = (l, all) => R.settle(Object.assign({ wet: false, speed: 40 }, l), all.map((name) => ({ name, rate: 1, mins: 30, km: 30, side: 'west', since: 0 })), 30).coming.sure;
  assert.equal(g({}, ['Matamata']), 0); assert.equal(g({}, ['Matamata', 'Morrinsville']), 1); assert.equal(g({ coming: { mins: 30, sure: 0.2 } }, ['Matamata']), 1); st.rainCard = null; delete st.rainMind;
});

test('it rains without a word beforehand: the card comes when the gauge at home feels it, once', async () => {
  const st = require('../core/store').load(); st.rainCard = null; let mm = 0; const w = watch(() => HOME, () => mm), said = []; w.on('coming', (c) => said.push(c)); n++; rain = shower(-100, 60, -10, 30, 25, 25);
  const at = async (m) => { frames = back(m); await w.check(T0 + m * 60000); }; await at(4); await at(14); assert.equal(st.rainCard, null); mm = 0.6; await at(24); assert.equal(st.rainCard.title, 'It\'s spitting'); assert.equal(said.length, 0, 'no pop-up');
  st.rainCard = null; await at(34); assert.equal(st.rainCard, null, 'swiped away: it stays away'); delete st.rainMind;
});

test('might drizzle: it comes, comes to more, or stays away', () => {
  const st = require('../core/store').load(), w = watch(() => HOME), t = Date.now(), up = () => { w.lost = 0; st.rainCard = { id: t, title: 'Might drizzle', text: 'x', was: 'maybe' }; }, now = (l, fresh) => { w.follow(l, t + 60000, fresh); return st.rainCard.title; }, maybe = { mins: 20 };
  up(); assert.equal(now({ maybe }), 'Might drizzle'); assert.equal(now({ due: true, mm: 0.12 }), 'Might drizzle', 'a trace overhead'); assert.equal(now({ due: true, felt: true, mm: 0.2 }), 'It\'s spitting');
  up(); assert.equal(now({ coming: { mins: 25, level: 1, km: 20, side: 'west' } }), 'Rain is coming');
  up(); assert.equal(now({}), 'Might drizzle'); assert.equal(now({}, true), 'It stayed dry'); assert.equal(st.rainCard.was, 'over'); st.rainCard = null;
});

// "Some drizzle again", twice after "No more on its way here", and then: "it's raining quite hard now".
test('rain close by that goes nowhere in particular: it does not promise that it stays dry', async () => {
  const st = require('../core/store').load(), go = async (sky, damp, wet) => { let mm = wet ? 0.6 : 0; const w = new R.RainWatch(() => HOME, () => mm, null, null, () => damp); st.rainCard = null; st.rainMind = { said: 0, wet: 0, mightAt: 0 }; n++; rain = sky; for (const m of [4, 14]) { frames = back(m); await w.check(T0 + m * 60000); } mm = 0; for (const m of [24, 34, 44, 54, 64]) { frames = back(m); await w.check(T0 + m * 60000); } return [(st.rainCard || {}).title, w]; };
  const blobs = (far) => (e, s, m) => { const a = Math.floor(m / 10) * 2.1; return [0, 1, 2, 3].some((i) => Math.hypot(e - Math.cos(a + i * 1.6) * far, s - Math.sin(a + i * 1.6) * far) < 7) ? 0x88ddee : -1; };
  assert.equal((await go(blobs(16), 70))[0], undefined, 'rain about isn\'t rain coming: that\'s for the tile'); const more = async (...a) => !!((await go(...a))[1].last.maybe || {}).recent; assert.ok(await more(blobs(16), 95, true)); assert.ok(await more(blobs(36), 95, true));
  assert.ok(!(await more(blobs(36), 60, true)), 'the air is dry'); assert.ok(!(await more(blobs(36), 95)), 'it has not rained here');
  const w = (await go(blobs(16), 95, true))[1], t = Date.now(); st.rainCard = { id: t, was: 'maybe', title: 'Might drizzle', text: '' }; w.lost = 0; w.follow({}, t, true); w.follow({}, t, false); assert.equal(st.rainCard.title, 'It stayed dry'); st.rainCard = null; delete st.rainMind;
});

test('rain on the radar that never gets down: no card says it is spitting, and the same with wet gauges does', async () => {
  const st = require('../core/store').load();
  for (const dry of [true, false]) {
    n++; st.rainCard = null; rain = (e, s, m) => { const x = e - 40 * m / 60; return Math.hypot((x + 70) / 120, s / 90) + 0.15 * Math.sin(x / 6) * Math.cos(s / 8) < 1 ? 0x88ddee : -1; }; let now = 0; const cards = new Set(), t0 = T0 - 90 * 60000;
    const pts = () => { const l = []; for (let m = Math.max(-80, now - 85); m <= now; m += 9) l.push({ t: T0 + m * 60000, total: dry ? 2 : 2 + Math.floor((m + 90) * 0.3 / 60 / 0.25) * 0.25 }); return l; };
    const w = watch(() => HOME, () => 0, { look: async (l) => l.map((t) => Object.assign({}, t, { rate: 0, pts: pts() })), spare: () => false }, null, null, pts); st.rainMind = { said: 0, wet: 0, felt: t0 - 24 * 3600000 };
    for (now = 4; now <= 100; now += 5) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); if (st.rainCard) cards.add(st.rainCard.title); }
    assert.equal(cards.has('It\'s spitting'), !dry, (dry ? 'dry: ' : 'wet: ') + [...cards].join());
  }
  st.rainCard = null; st.rainMind = {};
});

test('Rainbow as a second look: it backs up a "might", keeps one quiet that only the radar sees, and never takes back or gives a warning by itself', async () => {
  const st = require('../core/store').load(), by = shower(-60, -120, 40, 0, 30, 30), band = shower(-60, 0, 40, 0, 25, 5), faint = (e, s, m) => (band(e, s, m) >= 0 ? 0x88ddee : by(e, s, m)), real = shower(-62, 12, 45, -9, 22, 26);
  const go = async (f, bow) => { n++; rain = f; st.rainCard = null; const got = [], w = watch(() => HOME); let now = 0; if (bow) w.rainbow = { look: async () => bow(now), note() {}, says: () => '' }; for (const e of ['coming', 'card']) w.on(e, (c) => { if (got[got.length - 1] !== c.title) got.push(c.title); }); for (now = 4; now <= 44; now += 10) { frames = back(now); await w.check(T0 + now * 60000); } return got; };
  const alone = await go(faint); assert.ok(alone.includes('Might drizzle') && !alone.includes('Spitting is coming'), alone.join()); const trace = shower(-60, 0, 40, 0, 25, 40); assert.ok((await go((e, s, m) => (trace(e, s, m) >= 0 ? 0xcec087 : by(e, s, m)), (m) => ({ mins: Math.max(0, 50 - m), dry: false }))).includes('Spitting is coming')); assert.deepEqual((await go(faint, () => ({ mins: null, dry: true }))).filter((t) => t === 'Might drizzle' || / is coming/.test(t)), []);
  const plain = await go(real); assert.ok(plain.some((t) => / is coming/.test(t))); assert.deepEqual(await go(real, () => ({ mins: null, dry: true })), plain, 'a real warning stays'); assert.deepEqual(await go(() => -1, () => ({ mins: 10, dry: false })), [], 'and none by itself');
  st.rainCard = null;
});

test('the map shows whichever radar is newer, says whose it is, and doesn\'t wait long for the other', async () => {
  n++; rain = shower(-62, 12, 45, -9, 22, 26); const w = watch(() => HOME), now = T0 + 24 * 60000, bow = (m) => [0, 20].map((d) => ({ t: T0 + (m - 20 + d) * 60000, id: 1, path: '/bow/' + d, bow: '8', z7: [] })); frames = back(24); w.patience = 50; let give = null; w.rainbow = { map: () => give, says: () => 'x', look: async () => null, note() {} };
  assert.equal((await w.map(now)).src, 'radar'); give = Promise.resolve(bow(23)); let m = await w.map(now); assert.equal(m.src, 'rainbow'); assert.equal(m.frames.length, 2); assert.ok(m.own.length && m.own.every((f) => !f.path.includes('/bow/')), 'ours go along, for what Rainbow leaves out'); give = Promise.resolve(bow(-40)); assert.equal((await w.map(now)).src, 'radar', 'an older one'); give = Promise.resolve(null); assert.equal((await w.map(now)).src, 'radar'); give = new Promise(() => {}); m = await w.map(now); assert.equal(m.src, 'radar'); assert.equal(m.soon, true);
});

// "Make sure they're going to be more accurate: the map, the tiles, the warnings when it comes and goes" (30 December 2026)
test('rain that only Rainbow\'s own look sees: a quiet "might" once it has said so twice, and the weather tile says what comes next', async () => {
  const st = require('../core/store').load(), go = async (says, trust) => { n++; rain = () => -1; st.rainCard = st.rainMind = null; const got = [], tile = [], w = watch(() => HOME); let now = 0; w.rainbow = { look: async () => says(now), now: () => says(now), trust: () => trust !== false, note() {}, says: () => '' }; w.on('coming', (c) => got.push('!' + c.title)); w.on('card', (c) => got.push(c.title + '. ' + c.text)); w.on('next', (x) => tile.push(x.text)); for (now = 4; now <= 74; now += 10) { frames = back(now); await w.check(T0 + now * 60000); } return { got, tile }; };
  const at = (t, mm) => (m) => ({ at: T0 + m * 60000, mins: Math.max(0, t - m), mm, dry: false });
  const rains = await go(at(44, 2)); assert.equal(rains.got[0], 'Might rain. Maybe here in about 30 min'); assert.ok(!rains.got.some((t) => t[0] === '!'), 'no pop-up'); assert.deepEqual(rains.tile.slice(0, 2), ['', 'Might rain']);
  assert.match((await go(at(44, 0.4))).got[0], /^Might drizzle/); assert.deepEqual((await go(at(44, 2), false)).got, [], 'not when it was wrong more often than right'); assert.deepEqual((await go(at(44, 0.1))).got, [], 'a trace');
  assert.deepEqual((await go((m) => (m === 14 ? at(44, 2)(m) : { at: T0 + m * 60000, mins: null, dry: true }))).got, [], 'said only once');
  const gone = await go((m) => (m < 30 ? at(44, 2)(m) : { at: T0 + m * 60000, mins: null, dry: true })); assert.match(gone.got[1], /^It stayed dry\. The rain/); assert.equal(gone.tile[gone.tile.length - 1], 'Dry for 3 h+');
  assert.deepEqual((await go(at(190, 2))).tile.slice(0, 1), ['Rain in 3 hours?']);
  // With a card up, the tile says the same as the card.
  const w = watch(() => HOME), now = T0 + 60 * 60000, card = (c) => { st.rainCard = Object.assign({ id: now }, c); w.last = { at: now }; return w.next(now).text; };
  assert.deepEqual([card({ title: 'Spitting is coming', was: 'coming', at: now + 21 * 60000 }), card({ title: 'Rain is coming', was: 'coming', at: now }), card({ title: 'It\'s raining', was: 'here' }), card({ title: 'Heavy rain', was: 'here' }), card({ title: 'Rain is stopping soon', was: 'clearing' }), card({ title: 'The rain has passed', was: 'over' })], ['Spitting in 20 min', 'Rain any minute', 'Raining now', 'Heavy rain now', 'Stopping soon', '']);
  st.rainCard = null;
});

// "Make sure that rain warnings on my tiles and the cards are accurate for only when rain is coming" (2 January 2027).
test('a "might" card takes a second one that has the rain: a gauge on the way, or Rainbow; the tile says when rain goes by', async () => {
  const st = require('../core/store').load(), by = shower(-60, -120, 40, 0, 30, 30), band = shower(-60, 0, 40, 0, 25, 5), faint = (e, s, m) => (band(e, s, m) >= 0 ? 0x88ddee : by(e, s, m));
  const go = async (fell, bow, sky) => { n++; rain = sky || faint; st.rainCard = null; delete st.rainMind; const got = [], w = new R.RainWatch(() => HOME, () => 0, { look: async (l) => l.slice(0, 2).map((t) => Object.assign({}, t, { rate: 0, pts: [0, 1].map((i) => ({ t: clock - 30 * 60000 * (1 - i), total: i * fell })) })), spare: () => false }); let clock = 0; if (bow) w.rainbow = { look: async () => bow, note() {}, says: () => '' }; w.on('card', (c) => got.push(c.title)); for (const m of [4, 14, 24, 34]) { clock = T0 + m * 60000; frames = back(m); await w.check(clock); } return got; };
  assert.ok(!(await go(0)).some((t) => /^Might/.test(t)), 'the radar alone'); assert.ok((await go(0.25)).some((t) => /^Might/.test(t)), 'a gauge on the way caught some'); assert.ok(!(await go(0.25, null, (e, s, m) => (band(e, s, m) >= 0 ? 0xcec087 : by(e, s, m)))).some((t) => /^Might/.test(t)), 'next to nothing on the radar');
  const w = watch(() => HOME), t = Date.now(), says = (l) => { st.rainCard = null; w.last = Object.assign({ at: t }, l); return w.next(t).text; };
  assert.deepEqual([says({ nearer: 0.1, move: { x: 30, y: 0 }, speed: 30 }), says({ nearer: 0.1, move: { x: 30, y: 0 }, speed: 30, upwind: true }), says({ near: 0.2 }), says({ near: 0.2, move: { x: 30, y: 0 }, speed: 30 })], ['Rain passing by', 'Rain about', 'Light rain about', 'Light rain passing by']);
  // The stations round home: with the one here silent, two that are wet say it rains; with a trace over home and two dry ones, no card out of the blue.
  const near = async (mine, by, colour) => { const far = shower(-60, -120, 40, 0, 30, 30); n++; rain = (e, s, m) => (far(e, s, m) >= 0 ? far(e, s, m) : colour); st.rainCard = null; delete st.rainMind; const x = new R.RainWatch(() => HOME, () => mine, { look: async () => [], nearby: async (h, id, t) => Object.assign({ at: t, n: 3 }, by), spare: () => false }); for (const m of [4, 14, 24, 34, 44]) { frames = back(m); await x.check(T0 + m * 60000); } return (st.rainCard || {}).title; };
  assert.equal(await near(null, { wet: 2, dry: 0, rate: 2.2 }, 0x00a3e0), 'It\'s raining'); assert.equal(await near(0, { wet: 0, dry: 3, rate: 0 }, 0x88ddee), undefined); assert.equal(await near(0, { wet: 2, dry: 0, rate: 0.3 }, 0x88ddee), 'It\'s spitting');
  st.rainCard = null; delete st.rainMind;
});

// "My rain notifications at the top should be a little bit more accurate too" (30 December 2026): Rainbow's pictures are new every ten minutes, ours once an hour.
test('the cards go by Rainbow\'s fresh pictures: rain only they have is told, rain a gauge has stays, and without them it is as before', async () => {
  every = 60; const st = require('../core/store').load(), real = shower(-62, 12, 45, -9, 22, 26), notes = [];
  const shots = (f, now) => [40, 20, 0].map((b) => { const m = Math.floor((now - 5) / 10) * 10 - b, g = new Uint8Array(R.N * R.N); for (let r = 0; r < R.N; r++) for (let c = 0; c < R.N; c++) g[r * R.N + c] = R.dbz(f((c + 0.5) * R.CELL - R.HALF, (r + 0.5) * R.CELL - R.HALF, m)); return { t: T0 + m * 60000, g }; });
  const go = async (old, fresh, gauges) => { n++; rain = old; st.rainCard = null; const got = [], w = watch(() => HOME, null, gauges); let now = 0; w.rainbow = { look: async () => null, says: () => '', note: (t, hub, was) => notes.push([hub, was]), near: async () => (fresh ? shots(fresh, now) : null) }; w.on('coming', (c) => got.push(c)); for (now = -120; now <= 60; now += 5) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); } return { got, w }; };
  try {
    const none = () => -1, seen = await go(none, real); assert.ok(seen.got.some((c) => / is coming/.test(c.title) && c.bow), 'told from the fresh ones alone, with their name on it'); assert.equal(seen.w.last.by, 'rainbow'); assert.ok(notes.some((x) => x[0] === true && !x[1]), 'and that the old way had nothing');
    const as = await go(real, null), plain = as.got.map((c) => c.title); assert.ok(plain.length && !as.got[0].bow); assert.equal(as.w.last.by, 'radar'); assert.ok(!st.rainCard.bow);
    const wet = { spare: () => false, look: async (l) => l.map((t) => Object.assign({}, t, { rate: 1.5, pts: [] })) }, thin = (e, s) => (Math.abs(e - 150) < 6 && Math.abs(s) < 6 ? 0x88ddee : -1), k = await go(real, thin, wet); assert.ok(k.got.some((c) => / is coming/.test(c.title)), 'gauges on the way have it: told, though the fresh ones see none here');
  } finally { every = 10; st.rainCard = null; st.rainMind = {}; }
});

// "It was working, and now it said there was no rain" (2 January 2027): light rain from Auckland to Tauranga that Rainbow's pictures don't have.
test('light rain that Rainbow leaves out still counts: the home page and the map don\'t say that it\'s dry, and where it has the rain nothing is put in', async () => {
  every = 60; const st = require('../core/store').load(), N = R.N, side = (i) => (i + 0.5) * R.CELL - R.HALF, far = shower(60, 150, 20, 20, 22, 22);
  const light = (e, s, m) => { const x = e - 20 * m / 60, y = s - 20 * m / 60; if (Math.hypot(x + 60, y + 50) > 95 + 12 * Math.sin(x / 9) || Math.hypot(e, s) < 14) return far(e, s, m); return Math.sin(x / 11) * Math.cos(y / 13) > 0.55 ? 0x88ddee : 0xcec087; };
  const field = (f, m) => { const g = new Uint8Array(N * N); for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) g[r * N + c] = R.dbz(f(side(c), side(r), m)); return g; };
  const go = async (old, fresh, outlook) => { n++; rain = old; st.rainCard = null; const w = watch(() => HOME); let now = 0; if (outlook != null) w.outlook = () => outlook; w.rainbow = { look: async () => ({ at: T0 + now * 60000, mins: null, dry: true }), now: () => ({ at: T0 + now * 60000, mins: null, dry: true }), trust: () => true, says: () => 'no rain here for hours', note() {}, near: async () => [40, 20, 0].map((b) => { const m = Math.floor((now - 5) / 10) * 10 - b; return { t: T0 + m * 60000, g: field(fresh, m) }; }) };
    for (now = -60; now <= 30; now += 30) { frames = back(4 + Math.floor((now - 4) / 10) * 10); await w.check(T0 + now * 60000); } return { last: w.last, tile: w.next(T0 + (now - 30) * 60000).text, map: w.bowSays(T0 + (now - 30) * 60000, w.last), w }; };
  try {
    const a = await go(light, far); assert.equal(a.last.by, 'rainbow'); assert.equal(a.last.blind, true); assert.ok(a.last.near > 0.3, String(a.last.near)); assert.match(a.tile, /^(Light rain about|Might drizzle|Spitting)/); assert.equal(a.map, '');
    const b = await go(light, light); assert.equal(b.last.blind, false, 'it has it itself'); assert.doesNotMatch(b.tile, /^Dry/);
    const c = await go(far, far); assert.equal(c.last.blind, false); assert.equal(c.tile, 'Dry for 3 h+'); assert.equal(c.map, 'no rain here for hours'); assert.equal((await go(far, far, 0.5)).tile, '', 'but half of the forecasts have rain in those hours'); assert.equal((await go(far, far, 0.1)).tile, 'Dry for 3 h+');
  } finally { every = 10; st.rainCard = null; st.rainMind = {}; }
  // Hard rain that isn't on Rainbow's has gone: never more than light rain is put in. And without knowing which way it goes, only where it's all round.
  const z = { t: T0, g: new Uint8Array(N * N) }, old = { t: T0 - 30 * 60000, g: new Uint8Array(N * N).fill(45) }, u = R.under(z, old, { x: 10, y: 0 }); assert.equal(Math.max(...u), 20); assert.ok(z.g.every((x) => !x)); old.g.fill(0); assert.equal(R.under(z, old, null), null);
  for (let r = 60; r < 120; r++) for (let c = 60; c < 70; c++) old.g[r * N + c] = 8; assert.equal(R.under(z, old, null), null); const p = R.under(z, old, { x: 40, y: 0 }); assert.equal(p[90 * N + 75], 8, 'half an hour on'); assert.equal(p[90 * N + 62], 0);
});

const shelf = (clock, box = {}) => { const src = require('fs').readFileSync(require('path').join(__dirname, '../public/app.js'), 'utf8'), a = src.indexOf('  var SHOWN = 15 * 60000;'); assert.ok(a > 0); // what a screen does with the card (public/app.js)
  return new Function('localStorage', 'Date', 'state', src.slice(a, src.indexOf('  // Rain on an iron roof', a)) + 'return { gone: rainGone, hidden: rainHidden, late: rainLate };')({ getItem: (k) => box[k] || null, setItem: (k, v) => { box[k] = String(v); } }, { now: () => clock.t }, {}); };
test('a rain card is up for a quarter of an hour, or until it is swiped away, and then only news brings one up again', () => {
  const box = {}, clock = { t: 1e12 }, f = shelf(clock, box), min = (n) => { clock.t += n * 60000; }, c = (since, id) => ({ id: id || 1, since, title: 'x' }), t = clock.t;
  assert.ok(!f.hidden(c(t))); min(14); assert.ok(!f.hidden(c(t))); min(1); assert.ok(f.hidden(c(t)), 'a quarter of an hour'); f.gone(c(t)); assert.ok(!f.hidden(c(clock.t)), 'news'); f.gone(c(clock.t)); min(1); assert.ok(f.hidden(c(clock.t - 60000)), 'swiped after a minute'); assert.ok(!f.hidden(c(clock.t, 2)), 'the next spell');
  box.rainGone = JSON.stringify({ id: 1, said: { x: 5 } }); assert.ok(!f.hidden(c(clock.t)), 'as it was kept before');
  // The hub says what is news: not the same words again within three quarters of an hour, nor a few minutes' difference.
  const st = require('../core/store').load(), w = watch(() => HOME), say = (m, title, at, id) => { w.clock = T0 + m * 60000; w.keep(Object.assign({}, st.rainCard && !id ? st.rainCard : { id: T0 + m * 60000 }, { was: /coming/.test(title) ? 'coming' : 'here', title, at: at ? T0 + at * 60000 : 0 })); return (st.rainCard.since - T0) / 60000; };
  st.rainCard = null; assert.equal(say(0, 'Rain is coming', 40, true), 0); assert.equal(say(5, 'Rain is coming', 36), 0, 'four minutes sooner'); assert.equal(say(10, 'Rain is coming', 28), 10, 'twelve minutes sooner than it said'); assert.equal(say(15, 'Rain is coming', 24), 10);
  assert.equal(say(25, 'It\'s spitting'), 25); assert.equal(say(30, 'It\'s raining'), 30); assert.equal(say(35, 'It\'s spitting'), 30, 'not to and fro'); assert.equal(say(40, 'It\'s raining'), 30); assert.equal(say(90, 'It\'s spitting'), 90); assert.equal(say(95, 'Rain is coming', 130, true), 95, 'another spell'); st.rainCard = null; delete st.rainMind;
});
test('a whole spell of rain on one screen: never two cards, none up for longer than a quarter of an hour without news, and the sound once', async () => {
  const st = require('../core/store').load(); st.rainCard = null; delete st.rainMind; let mm = 0; const clock = { t: T0 }, f = shelf(clock), w = watch(() => HOME, () => mm), log = [], real = shower(-62, 12, 45, -9, 22, 26); let up = null, drops = 0;
  const take = (c, fresh) => { if (fresh && c.drops) drops++; if (up && !fresh) { up = c; return; } if (!f.hidden(c)) { up = Object.assign({ shown: clock.t }, c); log.push(c.title); } }; w.on('coming', (c) => take(c, true)); w.on('card', (c) => take(c)); n++; rain = real;
  let most = 0; for (let m = 4; m <= 180; m += 1) { clock.t = T0 + m * 60000; if (m % 5 === 4) { frames = back(4 + Math.floor((m - 4) / 10) * 10); mm = real(0, 0, m) >= 0 ? 2.5 : 0; await w.check(clock.t); } if (up && f.late(up)) { f.gone(up); up = null; } if (up) most = Math.max(most, (clock.t - up.since) / 60000); }
  assert.ok(log.some((t) => / is coming$/.test(t)), log.join()); assert.equal(drops, 1); assert.ok(most <= 15, String(most)); assert.ok(log.length >= 2 && log.length <= 6, log.join()); assert.equal(up, null, 'nothing left up at the end'); st.rainCard = null; delete st.rainMind;
});

test('no radar for half an hour: the card says so and goes, unless the gauge at home has it; switched off it goes at once', () => {
  const st = require('../core/store').load(), t = T0, up = (was) => { st.rainMind = { said: t, wet: 0 }; st.rainCard = { id: t, was, title: was === 'here' ? 'It\'s raining' : 'Rain is coming', text: '', soon: 20, at: t + 20 * 60000 }; }, go = (g) => { const said = [], w = watch(() => HOME, () => g); w.born = t; w.last = { at: t }; w.on('card', (c) => said.push([c.was, c.title])); return { w, said }; };
  up('coming'); let { w, said } = go(0); assert.equal(w.stale(t + 25 * 60000), false); assert.equal(w.stale(t + 31 * 60000), true); assert.equal(w.stale(t + 36 * 60000), false, 'once'); assert.deepEqual(said, [['over', 'Can\'t see the rain now']]); assert.equal(st.rainCard.at, 0);
  up('here'); ({ w, said } = go(0)); w.stale(t + 31 * 60000); assert.deepEqual(said, [['over', 'The rain has passed']]); up('coming'); ({ w, said } = go(3)); w.stale(t + 31 * 60000); assert.equal(w.stale(t + 40 * 60000), false); assert.deepEqual(said, [['here', 'It\'s raining']]);
  up('coming'); ({ w, said } = go(null)); w.last = null; w.born = t + 30 * 60000; assert.equal(w.stale(t + 40 * 60000), false, 'the hub has only just started'); w.on_ = () => false; assert.equal(w.stale(t + 40 * 60000), true); assert.deepEqual(said, [['over', 'Rain warnings are off']]); st.rainCard = null; delete st.rainMind;
});

test('the map has an answer at once: what it had last, while the newest is on its way', async () => {
  const w = new R.RainWatch(() => HOME, () => 0); let give; w.quick = 20; w.map_ = () => new Promise((ok) => { give = ok; }); const a = w.map(T0); give({ frames: [1] }); assert.deepEqual(await a, { frames: [1] });
  const b = await w.map(T0 + 15 * 60000); assert.deepEqual([b.frames, b.soon, b.now], [[1], true, T0 + 15 * 60000]); give({ frames: [2] }); await new Promise((r) => setTimeout(r, 5)); assert.deepEqual((await w.map(T0 + 16 * 60000)).frames, [2]);
  const c = new R.RainWatch(() => HOME, () => 0); c.quick = 20; c.map_ = () => new Promise(() => {}); c.rainbow = { again: () => [{ t: T0 }] }; const d = await c.map(T0 + 60000); assert.deepEqual([d.src, d.frames.length, d.soon], ['rainbow', 1, true], 'the hub has just started: the pictures it kept');
});

// 2 January 2027, 8 pm: a wide band in the west and a narrow one over the Kaimais, going south-east at 85 km an hour. Rainbow's picture had the first, all of it light, and next to nothing of the second.
test('a narrow band that Rainbow leaves out is put in beside a big one that it has; and its rain is as hard as the radar had it', () => {
  const { N } = R, box = (...l) => { const g = new Uint8Array(N * N); for (const [a, b, c, d, v] of l) for (let r = b; r < d; r++) for (let k = a; k < c; k++) g[r * N + k] = v; return g; }, v = { x: 60, y: 60 }, H = 3600000;
  const old = { t: T0 - H, g: box([10, 10, 40, 110, 35], [62, 30, 72, 70, 15]) }, ref = { t: T0 - H, g: box([10, 10, 40, 110, 20]) }, z = { t: T0, g: box([40, 40, 70, 140, 20]) };
  const u = R.under(z, old, v, ref); assert.ok(u); assert.equal(u[80 * N + 97], 15, 'an hour on'); assert.equal(u[80 * N + 50], 20, 'theirs as it was');
  const s = R.strong(z, old, v, ref); assert.equal(s[80 * N + 55], 35); assert.equal(s[80 * N + 97], 0, 'no rain is added'); assert.equal(R.strong(z, { t: old.t, g: ref.g }, v, ref), null, 'the same strength: as it was'); assert.equal(R.strong(z, { t: old.t, g: box([10, 10, 40, 110, 10]) }, v, ref), null, 'never weaker'); assert.equal(R.strong(z, old, null, ref), null, 'nobody knows where it went');
});

// For the map: a gauge's own rate jumps up at one tip. Only when that much really fell between two looks is the rain round it drawn as hard as it says.
test('a hard rate in a town counts as firm only when that much fell there', async () => {
  const now = Date.now(), go = async (mm) => { const w = watch(() => HOME, () => 0, { look: async (l) => l.map((t) => Object.assign({}, t, { rate: 30, pts: [{ t: now - 12 * 60000, total: 2 }, { t: now - 2 * 60000, total: 2 + mm }] })), spare: () => true }); return (await w.spots(now)).filter((s) => !s.home); };
  const one = await go(0.3), lots = await go(4); assert.ok(one.length && one.every((s) => !s.firm)); assert.ok(lots.length && lots.every((s) => s.firm));
});
