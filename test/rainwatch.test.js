'use strict';
// "Rain is coming" (core/radar.js), with a pretend radar that hands out map tiles like the real one.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), zlib = require('zlib'), fs = require('fs'), os = require('os'), path = require('path');

const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function chunk(t, d) { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); let c = 0xffffffff; for (const x of b) c = crcs[(c ^ x) & 255] ^ (c >>> 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE((c ^ 0xffffffff) >>> 0, b.length + 4); return o; }
// at(x, y): a colour, or -1. With each of the five ways a line can be packed.
function draw(w, h, at, palette) {
  const cols = palette ? [-1, 0x0099cc, 0x005588, 0xffee00, 0xff7700] : null, n = palette ? 1 : 4, rows = [];
  for (let y = 0; y < h; y++) { const l = Buffer.alloc(w * n); for (let x = 0; x < w; x++) { const c = at(x, y); if (palette) l[x] = cols.indexOf(c); else if (c >= 0) l.set([c >> 16, c >> 8 & 255, c & 255, 255], x * 4); } rows.push(l); }
  const out = rows.map((l, y) => { const f = y % 5, o = Buffer.alloc(l.length + 1); o[0] = f; for (let i = 0; i < l.length; i++) { const a = i >= n ? l[i - n] : 0, b = y ? rows[y - 1][i] : 0, c = y && i >= n ? rows[y - 1][i - n] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); o[i + 1] = l[i] - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]; } return o; });
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = palette ? 3 : 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head)].concat(palette ? [chunk('PLTE', Buffer.from([0, 0, 0].concat(...cols.slice(1).map((c) => [c >> 16, c >> 8 & 255, c & 255])))), chunk('tRNS', Buffer.from([0]))] : [], [chunk('IDAT', zlib.deflateSync(Buffer.concat(out))), chunk('IEND', Buffer.alloc(0))]));
}

const HOME = { lat: -37.7, lon: 176.2 }, T0 = Date.UTC(2026, 11, 28, 1, 0);
let rain = () => -1, frames = [], palette = false, asked = 0; // rain(east km, south km, minutes since T0): a colour
const srv = http.createServer((q, r) => {
  if (q.url === '/public/weather-maps.json') return r.end(JSON.stringify({ host: 'http://127.0.0.1:' + srv.address().port, radar: { past: frames.map((m) => ({ time: (T0 + m * 60000) / 1000, path: '/v2/radar/' + m })) } }));
  const m = q.url.match(/^\/v2\/radar\/(-?\d+)\/(?:256\/7|512\/6)\/(\d+)\/(\d+)\/2\/0_0\.png$/); asked++; assert.ok(m, q.url);
  const all = 256 * 128, k = 40075.017 * Math.cos(HOME.lat * Math.PI / 180) / all, x0 = (HOME.lon + 180) / 360 * all, y0 = (1 - Math.asinh(Math.tan(HOME.lat * Math.PI / 180)) / Math.PI) / 2 * all;
  r.end(draw(256, 256, (x, y) => rain((m[2] * 256 + x - x0) * k, (m[3] * 256 + y - y0) * k, +m[1]), palette));
});
// A band of rain with ragged edges and heavier middles, its middle at (x, y) at T0, moving vx, vy km an hour.
const shower = (x, y, vx, vy, wide, long) => (e, s, m) => { const dx = e - x - vx * m / 60, dy = s - y - vy * m / 60, a = Math.hypot(dx / wide, dy / long) + 0.18 * Math.sin(dx / 5) * Math.cos(dy / 7); return a > 1 ? -1 : a > 0.7 ? 0x0099cc : a > 0.35 ? 0x005588 : 0xffee00; };
let R, said;
test.before(async () => { await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-rain-')); process.env.HUB_RADAR = 'http://127.0.0.1:' + srv.address().port; R = require('../core/radar'); });
test.after(() => srv.close());
// Runs the clock from picture to picture and says what it told at which minute.
async function run(upTo, f) {
  rain = f; said = []; const w = new R.RainWatch(() => HOME); let now = 0; w.on('coming', (c) => said.push(Object.assign({ m: now }, c)));
  for (now = 4; now <= upTo; now += 10) { frames = [now - 34, now - 24, now - 14, now - 4]; await w.check(T0 + now * 60000); } return w;
}

test('reads the pictures, with see-through and with a palette', () => {
  for (const pal of [false, true]) { const p = R.png(draw(20, 11, (x, y) => x < 5 ? -1 : y % 2 ? 0x005588 : 0xffee00, pal)); assert.equal(p.at(4, 3), -1); assert.equal(p.at(7, 3), 0x005588); assert.equal(p.at(19, 10), 0xffee00); }
  assert.equal(R.dbz(0x005588), 25); assert.equal(R.dbz(0xffee00), 30); assert.equal(R.dbz(0xcec087), 0); assert.equal(R.dbz(-1), 0);
  assert.throws(() => R.png(Buffer.from('<html>Too many requests, please slow down</html>')));
});

test('rain near Matamata that heads this way: told once, with where it is and how long it takes', async () => {
  await run(150, shower(-62, 12, 45, -9, 22, 26)); // its edge is some 40 km off, coming at 46 km an hour
  assert.equal(said.length, 1); const s = said[0], here = s.m + s.mins;
  assert.ok(here > 35 && here < 80, 'here after ' + here + ' minutes'); assert.ok(s.m < 30, 'told in good time: ' + s.m);
  assert.match(s.text, /^Near (Matamata|Te Aroha|Katikati|Tīrau), here in (about|over) /); assert.equal(s.title, 'Rain is coming');
});

test('rain that goes by, goes away or stands still says nothing', async () => {
  await run(90, shower(-60, -75, 50, 0, 22, 22)); assert.deepEqual(said, [], 'goes by to the north');
  await run(60, shower(40, 0, 45, 0, 20, 25)); assert.deepEqual(said, [], 'goes away');
  await run(60, shower(-45, 5, 0, 0, 20, 25)); assert.deepEqual(said, [], 'stands still');
  await run(30, () => -1); assert.deepEqual(said, [], 'dry');
});

test('nothing while it\'s already raining at home, or with an old picture, or when it\'s switched off', async () => {
  const w = await run(30, (e, s, m) => { const a = shower(0, 0, 0, 0, 14, 14)(e, s, m); return a >= 0 ? a : shower(-70, 0, 40, 0, 20, 25)(e, s, m); }); assert.deepEqual(said, []); assert.equal(w.last.wet, true);
  rain = shower(-62, 12, 45, -9, 22, 26); frames = [-30, -20, -10, 0]; const o = new R.RainWatch(() => HOME); o.on('coming', () => assert.fail('told')); assert.equal(await o.check(T0 + 50 * 60000), null);
  const st = require('../core/store').load(); st.settings.rainWatch = false; asked = 0; assert.equal(await o.check(T0 + 60000), null); assert.equal(asked, 0); st.settings.rainWatch = true;
});

test('the card stays, and says what happens to the rain', async () => {
  const st = require('../core/store').load(); st.rainCard = null; const seen = [];
  rain = shower(-62, 12, 45, -9, 22, 26); const w = new R.RainWatch(() => HOME); w.on('card', (c) => seen.push(c.title));
  for (let now = 4; now <= 180; now += 10) { frames = [now - 34, now - 24, now - 14, now - 4]; await w.check(T0 + now * 60000); }
  assert.equal(seen.filter((x) => x === 'It\'s raining').length, 1); assert.equal(seen[seen.length - 1], 'The rain has passed'); assert.equal(st.rainCard.was, 'over');
  // Heads here, then turns away.
  st.rainCard = null; seen.length = 0; const to = shower(-62, 12, 45, -9, 22, 26), far = shower(-62, -90, 45, -20, 22, 26); const v = new R.RainWatch(() => HOME); v.on('card', (c) => seen.push(c.title));
  rain = to; for (const now of [4, 14, 24]) { frames = [now - 34, now - 24, now - 14, now - 4]; await v.check(T0 + now * 60000); } assert.equal(st.rainCard.was, 'coming');
  rain = far; for (const now of [84, 94, 104, 114]) { frames = [now - 34, now - 24, now - 14, now - 4]; await v.check(T0 + now * 60000); } assert.equal(st.rainCard.title, 'The rain missed us');
});

test('a picture that was seen isn\'t fetched again', async () => {
  palette = true; rain = shower(-62, 12, 45, -9, 22, 26); const w = new R.RainWatch(() => HOME), n = R.tiles(HOME).length; frames = [-30, -20, -10, 0]; asked = 0; await w.check(T0 + 60000); assert.equal(asked, 4 * n); await w.check(T0 + 5 * 60000); assert.equal(asked, 4 * n);
  frames = [-20, -10, 0, 10]; await w.check(T0 + 11 * 60000); assert.equal(asked, 5 * n); palette = false;
});

test('the live rain map: two hours of pictures, the way the rain goes, and never an address that isn\'t one', async () => {
  const w = await run(24, shower(-60, 0, 40, 0, 25, 40)); assert.ok(Math.abs(w.view().move.x - 40) < 8 && Math.abs(w.view().move.y) < 8, JSON.stringify(w.view().move)); assert.ok(w.view().about > 1);
  frames = Array.from({ length: 16 }, (_, i) => -130 + i * 10); const m = await w.map(T0 + 24 * 60000);
  assert.equal(m.frames.length, 13); assert.deepEqual(m.frames[12], { t: T0 + 20 * 60000, path: '/v2/radar/20' }); assert.match(m.host, /^http:\/\/127/); assert.deepEqual(m.move, w.view().move);
  w.pics = { at: T0 + 24 * 60000, host: 'javascript:x', frames: [] }; assert.equal((await w.map(T0 + 24 * 60000)).host, '');
});

test('its squares come through the hub, each asked for once, and only what is on the map', async () => {
  const w = new R.RainWatch(() => HOME), now = Math.floor(Date.now() / 60000); frames = [now - T0 / 60000 - 14, now - T0 / 60000 - 4]; const t = T0 + frames[1] * 60000; asked = 0;
  const [a, b] = await Promise.all([w.tile(t, 63, 39), w.tile(t, 63, 39)]); assert.equal(a, b); assert.equal(a.readUInt32BE(0), 0x89504e47); await w.tile(t, 63, 39); assert.equal(asked, 1);
  assert.equal(await w.tile(t + 1, 63, 39), null); assert.equal(await w.tile(t, 12, 39), null); assert.equal(asked, 1);
});

test('which way the rain went, for each part of the map: north one way, south another; and what stood still stands still', () => {
  const box = { window: {}, Math, Uint8Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box);
  const w = 600, h = 900, pic = (nx, ny, sx, sy) => { const px = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const n = y < h / 2, X = x - (n ? nx : sx), Y = y - (n ? ny : sy), v = 60 + 60 * Math.sin(X / 23) * Math.cos(Y / 31) + 40 * Math.sin(X / 57 + Y / 41); px[y * w + x] = v > 50 ? Math.min(150, v) : 0; } return { w, h, px }; };
  const f = box.window.HubRain.flow(pic(0, 0, 0, 0), pic(12, 6, -6, 9), 1), at = (c, r) => [f[r * 6 + c][0] * 600, f[r * 6 + c][1] * 900], near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 3);
  assert.ok(near(at(2, 1), [12, 6]), String(at(2, 1))); assert.ok(near(at(3, 7), [-6, 9]), String(at(3, 7)));
  const still = box.window.HubRain.flow(pic(0, 0, 0, 0), pic(0, 0, 0, 0), 1); assert.ok(still.every((v) => Math.abs(v[0]) + Math.abs(v[1]) < 0.002));
  assert.ok(box.window.HubRain.flow({ w, h, px: new Uint8Array(w * h) }, pic(0, 0, 0, 0), 1).every((v) => v[0] === 0 && v[1] === 0), 'dry');
});
