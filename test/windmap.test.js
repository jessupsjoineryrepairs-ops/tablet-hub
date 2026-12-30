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
