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

// 2 January 2027, 11:50: MetService's radar had light rain from Auckland to Tauranga, the live map not a drop. Rainbow's picture had left it out, and the hourly one, that had it, wasn't used.
test('rain that Rainbow leaves out is laid under its pictures, moved on; what it does have is not drawn twice; and the thinnest rain is light', () => {
  const box = { window: {}, Math, Uint8Array, Float32Array }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/rainmap.js'), 'utf8'), box); const H = box.window.HubRain;
  const w = 600, h = 900, M = 60000, pic = (t, ...l) => { const px = new Uint8Array(w * h); for (const [cx, cy, r, v] of l) for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (x >= 0 && x < w && y >= 0 && y < h && Math.hypot(x - cx, y - cy) < r * (0.8 + 0.2 * Math.sin(5 * Math.atan2(y - cy, x - cx)))) px[y * w + x] = Math.max(px[y * w + x], v); return { t: t * M, w, h, px }; }, at = (p, x, y) => p.px[y * w + x];
  // Two fields of light rain that go 30 dots an hour east: Rainbow has neither. Three pictures of it, from ten minutes before to fifty after the last hourly one.
  const A = pic(0, [170, 300, 60, 24], [400, 650, 50, 24]), B = pic(60, [200, 300, 60, 24], [430, 650, 50, 24]), none = [50, 70, 110].map((t) => pic(t)), got = H.beneath(none, A, B), mid = (p, y) => { let l = w, r = 0; for (let x = 0; x < 320; x++) if (at(p, x, y)) { l = Math.min(l, x); r = Math.max(r, x); } return (l + r) / 2; };
  assert.equal(got.length, 3); got.forEach((p, i) => { assert.equal(p.t, none[i].t); assert.ok(at(p, 200, 300) >= 20 && at(p, 430, 650) >= 20, String(i)); }); assert.ok(Math.abs(mid(got[2], 300) - mid(got[0], 300) - 30) < 7, mid(got[0], 300) + ' ' + mid(got[2], 300)); assert.ok(none.every((p) => !p.px.some((v) => v)), 'theirs are left as they are');
  // Rainbow has the first one, a bit further on: that one stays just as it is. The other is still put in.
  const some = [50, 70, 110].map((t) => pic(t, [215 + (t - 60) / 2, 306, 56, 26])), two = H.beneath(some, A, B); two.forEach((p, i) => { assert.ok(at(p, 430, 650) >= 20); for (let y = 200; y < 420; y += 4) for (let x = 100; x < 320; x += 4) assert.equal(at(p, x, y), at(some[i], x, y)); });
  // It has all of it: the very same pictures. And only the core of a shower: the light rain round it is put in, the core isn't there twice.
  const all = [60, 80].map((t) => pic(t, [200 + (t - 60) / 2, 300, 60, 24], [430 + (t - 60) / 2, 650, 50, 24])); assert.ok(H.beneath(all, A, B).every((p, i) => p === all[i]));
  const core = H.beneath([60, 110].map((t) => pic(t, [225, 300, 18, 100])), pic(0, [170, 300, 60, 24], [170, 300, 16, 100]), pic(60, [200, 300, 60, 24], [200, 300, 16, 100])); assert.ok(core.every((p) => at(p, 212, 328) >= 20 && at(p, 225, 300) === 100 && at(p, 197, 300) < 60), core.map((p) => at(p, 197, 300)).join());
  assert.ok(at(H.beneath([pic(110)], null, B)[0], 200, 300) >= 20, 'with one hourly picture: where it was');
  // The colours of a real square of that day: from the thinnest to just below the first blue.
  const dust = [[142, 133, 111, 94], [158, 147, 117, 110], [170, 158, 121, 120], [194, 180, 130, 140], [214, 200, 143, 170], [222, 208, 151, 190]].map((c) => H.field(Uint8Array.from(Array(9).fill(c).flat()), 3, 3)[4]); assert.ok(dust.every((v, i) => v >= 17 && v <= 30 && (!i || v >= dust[i - 1])), dust.join());
  assert.ok(H.field(Uint8Array.from(Array(9).fill([136, 221, 238, 255]).flat()), 3, 3)[4] >= dust[5]); assert.equal(H.field(Uint8Array.from(Array(9).fill([133, 125, 106, 78]).flat()), 3, 3)[4], 0);
});
