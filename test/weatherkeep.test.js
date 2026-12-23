'use strict';
// The weather stays on the home page through a restart, and when Weather Underground stops answering.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');

test('weather survives a restart and a refusal', async () => {
  let refuse = false; const asked = [];
  const srv = http.createServer((q, r) => {
    asked.push(q.url.split('?')[0]);
    if (refuse) { r.statusCode = 429; return r.end(); }
    if (/observations\/current/.test(q.url)) return r.end(JSON.stringify({ observations: [{ stationID: 'ITEST1', obsTimeUtc: new Date().toISOString(), lat: -41, lon: 174, humidity: 60, winddir: 10, metric: { temp: 18.4, windSpeed: 9, windGust: 15, precipTotal: 0 } }] }));
    if (/forecast\/daily/.test(q.url)) return r.end(JSON.stringify({ temperatureMax: [21], temperatureMin: [12], dayOfWeek: ['Monday'], daypart: [{ iconCode: [32, 31], wxPhraseLong: ['Sunny', 'Clear'], precipChance: [5, 5] }] }));
    r.statusCode = 204; r.end();
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-wx-')); process.env.HUB_WU_API = 'http://127.0.0.1:' + srv.address().port;
  const store = require('../core/store'), { Weather } = require('../core/weather');
  const a = new Weather(); await a.configure({ stationId: 'ITEST1', apiKey: 'k', units: 'm' });
  assert.strictEqual(a.view().data.temp, 18.4);
  refuse = true; asked.length = 0;
  const b = new Weather(); // the hub restarted
  assert.strictEqual(b.view().data.temp, 18.4, 'there at once'); assert.strictEqual(b.view().data.forecast.high, 21);
  await b.refresh();
  assert.strictEqual(b.view().data.temp, 18.4, 'and kept when refused'); assert.match(b.view().error, /1,500/);
  assert.deepStrictEqual(asked, ['/v2/pws/observations/current'], 'one question, not four');
  delete store.load().weatherLast;
  const c = new Weather(); await c.refresh(); assert.strictEqual(c.view().data, null);
  c.ingestLocal(new URLSearchParams({ tempf: '68', windspeedmph: '5', humidity: '50' })); // the console's own reading fills in
  assert.strictEqual(c.view().data.temp, 20); assert.strictEqual(c.view().data.units.temp, '°C');
  srv.close(); srv.closeAllConnections();
});
