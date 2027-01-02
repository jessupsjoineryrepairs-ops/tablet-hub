'use strict';
// The live wind map: what is asked of Open-Meteo, what is made of it, and that the map shows that wind where it blows.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), path = require('path');

test('the wind of the whole country, asked for once; an old one stays when it can\'t be reached', async () => {
  let asked = 0, down = false; const web = http.createServer((q, r) => {
    asked++; if (down) { r.writeHead(500); return r.end(); } const u = new URL(q.url, 'http://x'), la = u.searchParams.get('latitude').split(','), lo = u.searchParams.get('longitude').split(','), n = +u.searchParams.get('forecast_hours'), t0 = Math.floor(Date.now() / 3600000) * 3600;
    assert.equal(la.length, lo.length); assert.ok(q.url.length < 4000, 'not too long: ' + q.url.length); assert.equal(u.searchParams.get('timeformat'), 'unixtime');
    r.end(JSON.stringify(la.map((a, i) => ({ latitude: +a, longitude: +lo[i], hourly: { time: Array.from({ length: n }, (_, h) => t0 + h * 3600), wind_speed_10m: Array.from({ length: n }, (_, h) => (+a > -40 ? 20 : 40) + h), wind_direction_10m: Array.from({ length: n }, () => 270) } }))));
  }); await new Promise((r) => web.listen(0, '127.0.0.1', r)); process.env.HUB_WX_BACKUP = 'http://127.0.0.1:' + web.address().port;
  try {
    const W = require('../core/windmap'), k = await W.get(), i = 4 * k.lons.length + 11; assert.equal(k.t.length, 49); assert.equal(k.u[0].length, k.lats.length * k.lons.length); assert.ok(Math.abs(k.t[0] - Date.now()) < 3600000);
    assert.deepEqual([k.u[0][i], Math.abs(k.v[0][i])], [20, 0], 'a west wind goes to the east'); const n = asked; await W.get(); assert.equal(asked, n, 'kept');
    down = true; assert.equal((await W.get(Date.now() + 5 * 3600000)).at, k.at); await assert.rejects(W.get(Date.now() + 14 * 3600000), /reached/);
    const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const M = box.window.HubRain, at = (h, lat, lon) => { const p = M.spot(lat, lon); return M.wind(k, h, p[0], p[1]); };
    const north = at(0, -36.85, 174.76), south = at(0, -45.87, 170.5); assert.ok(Math.abs(north[0] - 20) < 0.5 && Math.abs(north[1]) < 0.2, north.join()); assert.ok(Math.abs(south[0] - 40) < 0.5, south.join()); assert.ok(Math.abs(at(10, -36.85, 174.76)[0] - 30) < 0.5);
  } finally { web.close(); }
});

test('the rain map: thin round gauges that stay dry, and what they say in a few letters', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const M = box.window.HubRain, at = (o) => Object.assign({ lat: -37.7, lon: 176.2, rate: 0, dry: 0 }, o);
  const w = (o, sure) => M.dryAt([at(o)], sure)[3]; assert.equal(w({ dry: 5 }), 0); assert.equal(w({ rate: 0.4, dry: 60 }), 0); assert.ok(w({ dry: 60 }) > 0.9 && w({ dry: 15 }) > 0.4 && w({ dry: 15 }) < 0.6); assert.equal(w({ dry: 60 }, 0), 0, 'not over a real picture'); assert.equal(M.dryAt(Array(20).fill(at({ dry: 60 }))).length, 36);
  assert.deepEqual([at({ rate: 1.4 }), at({ rate: 0.04 }), at({ dry: 40 }), at({})].map(M.fell), ['1.4 mm/h', '0.1 mm/h', 'dry', '0 mm/h']);
});

const WIND = (u, v) => ({ lats: [-34, -36.5, -39, -41.5, -44, -46.5], lons: [166, 168.8, 171.6, 174.4, 177.2, 180], u: Array(36).fill(u), v: Array(36).fill(v) });
// "The scroll bar plays but the rain just stays still" (2 January 2027). Drizzle with a good part of it hanging on the hills: in two pictures an hour apart it seemed to have stayed where it was, so the same
// rain was laid under every picture.
test('light rain that hangs on the hills moves on with the time, picture after picture, and it says so when nobody knows which way', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const H = box.window.HubRain, w = 660, h = 855, KM = 14.4 * 88.1 / w;
  const hash = (a, b, c) => { let n = Math.imul((a * 374761393 + b * 668265263 + c * 982451653) | 0, 1274126177); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }, soft = (t) => t * t * (3 - 2 * t), noise = (x, y, k) => { const a = Math.floor(x), b = Math.floor(y), p = soft(x - a), q = soft(y - b); return (hash(a, b, k) * (1 - p) + hash(a + 1, b, k) * p) * (1 - q) + (hash(a, b + 1, k) * (1 - p) + hash(a + 1, b + 1, k) * p) * q; };
  const pic = (min, dry) => { const px = new Uint8Array(w * h), e = 40 * min / 60, s = 15 * min / 60; if (!dry) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 0.5 * noise((x * KM - e) / 30, (y * KM - s) / 30, 1) + 0.5 * noise(x * KM / 25, y * KM / 25, 2) - 0.55; if (v > 0) px[y * w + x] = Math.min(36, 18 + v * 100); } return { t: min * 60000, w, h, px }; };
  const A = pic(0), B = pic(60), bow = [60, 80, 100, 120].map((t) => pic(t, true)), moved = (l) => { const n = (a, b) => { let k = 0; for (let i = 0; i < a.px.length; i++) if (a.px[i] && !b.px[i]) k++; return k / a.px.filter(Boolean).length; }; return l.slice(1).map((p, i) => n(l[i], p)); };
  const before = H.beneath(bow, A, B), now = H.beneath(bow, A, B, null, WIND(44, -10)); assert.ok(before.every((p) => p.still), 'without the wind it can\'t tell'); assert.ok(now.every((p) => !p.still)); assert.ok(moved(now).every((n) => n > 0.1), moved(now).join());
  const f = H.flow(A, B, 6, WIND(44, -10)), c = f[2 * 9 + 6]; assert.ok(Math.abs(c[0] * w * KM - 40) < 14 && Math.abs(c[1] * h * KM - 15) < 12, [c[0] * w * KM, c[1] * h * KM].join());
});
test('what carries the rain: the wind at two heights, kept an hour; without it the map goes on', async () => {
  let asked = 0, down = false; const web = http.createServer((q, r) => { asked++; if (down) { r.writeHead(500); return r.end(); } const n = new URL(q.url, 'http://x').searchParams.get('latitude').split(',').length; r.end(JSON.stringify(Array.from({ length: n }, () => ({ hourly: { time: [0, 3600], wind_speed_850hPa: [30, 30], wind_direction_850hPa: [270, 270], wind_speed_700hPa: [50, null], wind_direction_700hPa: [270, null] } })))); });
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); process.env.HUB_WX_BACKUP = 'http://127.0.0.1:' + web.address().port; delete require.cache[require.resolve('../core/drift')]; const D = require('../core/drift'), t = Date.now();
  try {
    down = true; assert.equal(await D.get(t), null); down = false; assert.equal(await D.get(t + 60000), null, 'not asked again at once'); const d = await D.get(t + 180000); assert.equal(d.u.length, d.lats.length * d.lons.length); assert.ok(Math.abs(d.u[0] - 110 / 3) < 0.1 && Math.abs(d.v[0]) < 0.1, d.u[0] + ' ' + d.v[0]);
    const n = asked; await D.get(t + 600000); assert.equal(asked, n); assert.equal(D.parts([{ hourly: {} }]), null); assert.equal(D.parts([]), null);
  } finally { web.close(); }
});

// 2 January 2027, 11:50: MetService's radar had light rain from Auckland to Tauranga, the live map not a drop. Rainbow's picture had left it out, and the hourly one, that had it, wasn't used.
test('rain that Rainbow leaves out is laid under its pictures, moved on; what it does have is not drawn twice; and the thinnest rain is light', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const H = box.window.HubRain;
  const w = 600, h = 900, M = 60000, pic = (t, ...l) => { const px = new Uint8Array(w * h); for (const [cx, cy, r, v] of l) for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (x >= 0 && x < w && y >= 0 && y < h && Math.hypot(x - cx, y - cy) < r * (0.8 + 0.2 * Math.sin(5 * Math.atan2(y - cy, x - cx)))) px[y * w + x] = Math.max(px[y * w + x], v); return { t: t * M, w, h, px }; }, at = (p, x, y) => p.px[y * w + x];
  // Two fields of light rain that go 30 dots an hour east: Rainbow has neither. Three pictures of it, from ten minutes before to fifty after the last hourly one.
  const A = pic(0, [170, 300, 60, 24], [400, 650, 50, 24]), B = pic(60, [200, 300, 60, 24], [430, 650, 50, 24]), none = [50, 70, 110].map((t) => pic(t)), got = H.beneath(none, A, B), mid = (p, y) => { let l = w, r = 0; for (let x = 0; x < 320; x++) if (at(p, x, y)) { l = Math.min(l, x); r = Math.max(r, x); } return (l + r) / 2; };
  assert.equal(got.length, 3); got.forEach((p, i) => { assert.equal(p.t, none[i].t); assert.ok(at(p, 200, 300) >= (i < 2 ? 20 : 15) && at(p, 430, 650) >= (i < 2 ? 20 : 15), String(i)); }); assert.ok(at(got[2], 200, 300) < at(got[1], 200, 300) - 2, 'the older it is the fainter'); assert.ok(Math.abs(mid(got[2], 300) - mid(got[0], 300) - 30) < 7, mid(got[0], 300) + ' ' + mid(got[2], 300)); assert.ok(none.every((p) => !p.px.some((v) => v)), 'theirs are left as they are');
  // Rainbow has the first one, a bit further on (7 km, as measured that evening): that one stays just as it is. The other is still put in.
  const some = [50, 70, 110].map((t) => pic(t, [207 + (t - 60) / 2, 303, 57, 26])), two = H.beneath(some, A, B); two.forEach((p, i) => { assert.ok(at(p, 430, 650) >= 15); for (let y = 200; y < 420; y += 4) for (let x = 100; x < 320; x += 4) assert.equal(at(p, x, y), at(some[i], x, y)); });
  // It has all of it: the very same pictures. And only the core of a shower: the light rain round it is put in, the core isn't there twice.
  const all = [60, 80].map((t) => pic(t, [200 + (t - 60) / 2, 300, 60, 24], [430 + (t - 60) / 2, 650, 50, 24])); assert.ok(H.beneath(all, A, B).every((p, i) => p === all[i]));
  const core = H.beneath([60, 110].map((t) => pic(t, [225, 300, 18, 100])), pic(0, [170, 300, 60, 24], [170, 300, 16, 100]), pic(60, [200, 300, 60, 24], [200, 300, 16, 100])); assert.ok(core.every((p) => at(p, 212, 328) >= 15 && at(p, 225, 300) === 100 && at(p, 197, 300) < 60), core.map((p) => at(p, 197, 300)).join());
  // With one hourly picture: along with the wind up there; and when that isn't known either it stays where it was, and says so.
  const one = H.beneath([pic(110)], null, B)[0], blows = H.beneath([pic(110)], null, B, null, WIND(40, 0))[0]; assert.ok(at(one, 200, 300) >= 15 && one.still); assert.ok(!blows.still && mid(blows, 300) - mid(B, 300) > 10, mid(B, 300) + ' ' + mid(blows, 300));
  // The colours of a real square of that day: from the thinnest to just below the first blue.
  const dust = [[142, 133, 111, 94], [158, 147, 117, 110], [170, 158, 121, 120], [194, 180, 130, 140], [214, 200, 143, 170], [222, 208, 151, 190]].map((c) => H.field(Uint8Array.from(Array(9).fill(c).flat()), 3, 3)[4]); assert.ok(dust.every((v, i) => v >= 14 && v <= 42 && (!i || v >= dust[i - 1])) && dust[0] <= 18 && dust[5] >= 40, dust.join()); // (from 5 to 14 dBZ)
  assert.ok(H.field(Uint8Array.from(Array(9).fill([136, 221, 238, 255]).flat()), 3, 3)[4] >= dust[5]); assert.equal(H.field(Uint8Array.from(Array(9).fill([133, 125, 106, 78]).flat()), 3, 3)[4], 0);
});

// The evening of 2 January 2027, held against MetService's radar: a band over the Kaimais had been wiped off by gauges that it had only just reached, and the heavy rain in the west was as pale as drizzle.
test('a dry gauge only speaks for rain that has been over it; and the rain is as hard as the radar had it at the same time', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const H = box.window.HubRain, w = 600, h = 900, M = 60000;
  const pic = (t, ...l) => { const px = new Uint8Array(w * h); for (const [a, b, c, d, v] of l) for (let y = b; y < d; y++) for (let x = a; x < c; x++) px[y * w + x] = v; return { t: t * M, w, h, px }; }, go = Array(108).fill([85 / w, 0]), at = (p, x, y) => p.px[y * w + x];
  const band = pic(0, [280, 200, 300, 600, 45]), all = pic(0, [20, 200, 420, 600, 45]); // 20 dots wide, and 400; both 85 dots an hour to the east
  assert.ok(H.heard(band, go, 60 * M, 298, 400, 0, 60) < 0.2, 'there for a quarter of an hour at most'); assert.ok(H.heard(all, go, 60 * M, 298, 400, 0, 60) > 0.9, 'over it all that time, and not a drop'); assert.equal(H.heard(all, go, 60 * M, 298, 400, 0, 5), 0, 'dry for five minutes');
  const gauge = (s) => H.dryAt([Object.assign({ lat: -37.7, lon: 176.2, rate: 0, dry: 60 }, s)])[3]; assert.equal(gauge({ heard: 0 }), 0); assert.ok(gauge({ heard: 0.5 }) < gauge({}) * 0.6);
  // Rainbow: all of it light. The radar of an hour ago: the north half heavy. Rain that the radar has lighter, or not at all, stays as it is.
  const R = (t, v) => pic(t, [60 + t, 200, 260 + t, 400, v], [60 + t, 400, 260 + t, 600, 60]), A = R(-60, 105), B = R(0, 105), bow = [0, 20, 40, 60].map((t) => R(t, 60)), got = H.beneath(bow, A, B, null, WIND(85 * 14.4 * 88.1 / w, 0)), z = got[3];
  assert.ok(at(z, 220, 300) > 95 && at(z, 220, 300) < 115, String(at(z, 220, 300))); assert.ok(at(z, 220, 560) < 66, String(at(z, 220, 560))); assert.equal(at(z, 400, 300), 0); assert.ok(z.up); const same = [0, 20, 40, 60].map((t) => R(t, 105)); assert.ok(H.beneath(same, A, B, null, WIND(85 * 14.4 * 88.1 / w, 0)).every((p, i) => p === same[i]), 'as hard already: the very same pictures');
});
test('one steady speed: the pictures together say how fast it goes, and working it out again changes nothing', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const H = box.window.HubRain, M = 60000;
  const way = (x) => [[x, 0]], o = { frames: [0, 20, 40, 60].map((t) => ({ t: t * M, path: 'p' + t })), ways: { 'p0>p20': way(0.02), 'p20>p40': way(0.04), 'p40>p60': way(0.03), 'p20>p60': way(0.07) } }, tug = () => Math.abs(o.ways['p0>p20'][0][0] - o.ways['p20>p40'][0][0]);
  const was = tug(); H.even(o); assert.ok(tug() < was * 0.4, String(tug())); assert.ok(Math.abs(o.ways['p20>p60'][0][0] - 0.0635) < 0.003, 'twice as long, twice as far: ' + o.ways['p20>p60'][0][0]); const k = JSON.stringify(o.ways); H.even(o); assert.equal(JSON.stringify(o.ways), k);
});
// "On my one it was just some little bits of blue in the middle" (2 January 2027): every colour of the hourly radar was taken for 5 dBZ less than it is. Each against RainViewer's own table.
test('the colours of the hourly radar are read as strong as they are, and the map has MetService\'s colours at MetService\'s strengths', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const H = box.window.HubRain;
  const read = (c) => H.field(Uint8Array.from(Array(9).fill([c >> 16, c >> 8 & 255, c & 255, 255]).flat()), 3, 3)[4] / 3;
  for (const [v, c] of [[15, 0x88ddee], [20, 0x00a3e0], [25, 0x0077aa], [30, 0x005588], [35, 0xffee00], [40, 0xffaa00], [45, 0xff4400], [50, 0xc10000], [55, 0xffaaff], [60, 0xff77ff]]) assert.equal(read(c), v, c.toString(16));
  const is = (v) => { const [r, g, b] = H.shade(v); return r > 200 && g > 120 && b < 60 ? 'yellow' : b > 180 && r < 60 && g < 130 ? 'blue' : b > 200 && g > 150 && r < 140 ? 'light blue' : r > 160 && g < 40 && b < 40 ? 'red' : b > 170 && g < 80 ? 'purple' : '?'; };
  assert.equal([12, 16, 19, 21, 25, 29, 31, 35, 39, 41, 44, 46, 49].map(is).join(), 'yellow,yellow,yellow,blue,blue,blue,light blue,light blue,light blue,red,red,purple,purple');
});
test('a gauge that measures harder rain than the map has lifts the rain round it, and only the rain that is there', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const H = box.window.HubRain, w = 600, h = 900, M = 60000;
  const p = H.spot(-37.7, 176.2), X = Math.round(p[0] * w), Y = Math.round(p[1] * w), pic = (t) => { const px = new Uint8Array(w * h); for (let y = Y - 60; y < Y + 60; y++) for (let x = X - 60; x < X + 6; x++) px[y * w + x] = 60; return { t: t * M, w, h, px }; }, B = pic(0), at = (q, x, y) => q.px[y * w + x];
  const go = (rate, more) => { const a = pic(0), b = pic(40), o = H.gauge({ frames: [{ t: 0, id: 1, path: 'a' }, { t: 40 * M, id: 2, path: 'b' }], pics: { a, b }, ways: {} }, [Object.assign({ lat: -37.7, lon: 176.2, name: 'x', rate, dry: 0 }, more)], 45 * M); return Object.assign(o.frames.map((f) => o.pics[f.path]), { paths: o.frames.map((f) => f.path) }); }, on = go(6);
  assert.ok(at(on[1], X, Y) > 80 && at(on[1], X, Y) <= 105, String(at(on[1], X, Y))); assert.equal(at(on[1], X - 40, Y), 60, 'far off'); assert.equal(at(on[1], X + 8, Y), 0, 'dry stays dry'); assert.equal(at(on[0], X, Y), 60, 'not in the older picture'); assert.equal(at(go(0.6)[1], X, Y), 60, 'no harder than the map has it');
  // 11:34 pm that day: 39.6 mm an hour at home, where MetService had its very heavy rain, and light rain on the map. Close to that gauge it's as hard as it says, further off it isn't; and each time it says something else it's another picture.
  const red = go(39.6, { home: true }), km = (n) => Math.round(n / (14.4 * 88.1 / w)); assert.ok(at(red[1], X, Y) >= 45 * 3, String(at(red[1], X, Y))); assert.ok(at(red[1], X - km(9), Y) < 40 * 3 && at(red[1], X - km(9), Y) > 60); assert.equal(at(red[1], X + 8, Y), 0); assert.equal(at(red[0], X, Y), 60, 'not in the older picture');
  // And with the rain on its way east, 60 km an hour: what fell there in the last ten minutes is by now up to 10 km further east, and not west of it.
  const wide = { t: 40 * M, w, h, px: new Uint8Array(w * h).fill(45) }, east = H.gauge({ frames: [{ t: wide.t, id: 1, path: 'a' }], pics: { a: wide }, ways: { 'a>a': Array.from({ length: 200 }, () => [60 / (14.4 * 88.1), 0]) } }, [{ lat: -37.7, lon: 176.2, name: 'x', rate: 39.6, home: true }], 40 * M), ep = east.pics[east.frames[0].path]; assert.ok(at(ep, X + km(8), Y) >= 40 * 3 && at(ep, X - km(8), Y) < 30 * 3, [at(ep, X + km(8), Y), at(ep, X - km(8), Y)].join());
  assert.notEqual(red.paths[1], on.paths[1]); assert.equal(red.paths[1], go(40, { home: true }).paths[1]); assert.equal(red.paths[0], on.paths[0]);
  assert.ok(at(go(39.6)[1], X, Y) <= 96, 'the gauge of somebody else, by one tip'); assert.ok(at(go(39.6, { firm: true })[1], X, Y) >= 45 * 3, 'and when that much did fall');
  // An earlier picture goes by what the gauge measured then, not by what it says now.
  const then = (() => { const a = pic(-40), b = pic(40), o = H.gauge({ frames: [{ t: -40 * M, id: 1, path: 'a' }, { t: 40 * M, id: 2, path: 'b' }], pics: { a, b }, ways: {} }, [{ lat: -37.7, lon: 176.2, name: 'x', rate: 0.4, home: true, past: [[-40 * M, 39.6], [0, 2]] }], 45 * M); return o.frames.map((f) => at(o.pics[f.path], X, Y)); })(); assert.ok(then[0] >= 45 * 3 && then[1] === 60, then.join());
  const none = (o) => { const e = { t: 40 * M, w, h, px: new Uint8Array(w * h) }, r = H.gauge({ frames: [{ t: e.t, id: 1, path: 'a' }], pics: { a: e }, ways: {} }, [Object.assign({ lat: -37.7, lon: 176.2, name: 'x', rate: 8 }, o)], 45 * M); return at(r.pics[r.frames[0].path], X, Y); }; assert.ok(none({ home: true }) > 90, 'rain at home that no radar has'); assert.equal(none({ firm: true }), 0);
});
