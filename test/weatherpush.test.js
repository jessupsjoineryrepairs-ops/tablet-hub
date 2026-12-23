'use strict';
// A console that sends to the hub: the reading shows at once and is passed on to Weather Underground.
const test = require('node:test'), assert = require('node:assert'), http = require('http');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/wx-');

test('a reading sent by the console is used and passed on, but only for our own station', async () => {
  const got = []; let code = 200;
  const srv = http.createServer((q, r) => { got.push(q.url); r.writeHead(code); r.end('success'); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.HUB_WU_UPLOAD = 'http://127.0.0.1:' + srv.address().port;
  const { Weather } = require('../core/weather'), w = new Weather();
  require('../core/store').load().weather = { stationId: 'ITEST1', apiKey: 'k', units: 'm' };
  const send = async (qs) => { const url = '/weatherstation/updateweatherstation.php?' + qs, q = new URL(url, 'http://x').searchParams; const ok = w.ingestLocal(q); if (ok) w.pushed(url, q); for (let i = 0; i < 100 && w.passing; i++) await new Promise((k) => setTimeout(k, 10)); return ok; };
  const good = 'ID=ITEST1&PASSWORD=pw&tempf=68&windspeedmph=10&humidity=50&realtime=1';
  assert.strictEqual(await send(good), true);
  assert.strictEqual(w.local.temp, 20); assert.strictEqual(w.local.wind, 16.1);
  assert.deepStrictEqual(got, ['/weatherstation/updateweatherstation.php?' + good]);
  assert.strictEqual(w.publicSettings().push.passedOn, true);
  await send(good.replace('ITEST1', 'OTHER')); assert.strictEqual(got.length, 1, 'somebody else\'s station is not passed on');
  assert.strictEqual(await send('ID=ITEST1&PASSWORD=pw'), false);
  code = 500; await send(good); assert.match(w.publicSettings().push.error, /500/);
  assert.ok(!JSON.stringify(w.publicSettings()).includes('pw'), 'the station password never reaches the screen');
  srv.close();
});
