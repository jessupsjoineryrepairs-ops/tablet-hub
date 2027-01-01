'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/cm-');

test('a camera whose address changes keeps its name, room and login', async (t) => {
  const camera = require('../adapters/camera'), tapo = require('../adapters/tapo'), { Registry } = require('../core/registry');
  const found = (ip, mac) => ({ id: 'camera-' + ip.replace(/\./g, '-'), adapter: 'camera', kind: 'camera', ip, name: 'Tapo camera', caps: ['snapshot'], info: { model: 'C200', mac } });
  const reg = new Registry({ camera });
  const dev = reg.upsert(found('127.0.0.61', 'AA-BB-CC-00-00-01'));
  dev.config.url = 'rtsp://me:p%40ss@127.0.0.61:554/stream2'; dev.name = 'Side gate'; dev.room = 'Outside'; dev.caps = ['snapshot', 'live'];

  // A scan sees it at a new address, where a leftover "set me up" copy already sits.
  reg.devices.set('camera-127-0-0-62', Object.assign({}, dev, { id: 'camera-127-0-0-62', ip: '127.0.0.62', config: {}, needs: 'credentials' }));
  reg.upsert(found('127.0.0.62', 'AA-BB-CC-00-00-01'));
  assert.deepStrictEqual(reg.list().map((d) => [d.id, d.name, d.room, d.config.url, d.caps.length]), [['camera-127-0-0-61', 'Side gate', 'Outside', 'rtsp://me:p%40ss@127.0.0.62:554/stream2', 2]]);

  // Another camera gets the first one's old address: they stay two cameras.
  reg.upsert(found('127.0.0.61', 'AA-BB-CC-00-00-02'));
  assert.deepStrictEqual(reg.list().map((d) => d.id).sort(), ['camera-127-0-0-61', 'camera-aabbcc000002']);

  // Between scans: it stops answering, and the hub asks where it went.
  const srv = net.createServer((c) => c.end()); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); t.after(() => srv.close());
  const port = srv.address().port; dev.config.url = 'rtsp://me:pw@127.0.0.62:' + port + '/stream2';
  const was = tapo.discover; let asked = 0; tapo.discover = async () => { asked++; return [found('127.0.0.9', 'AA-BB-CC-00-00-99'), found('127.0.0.1', 'aabbcc000001')]; }; t.after(() => { tapo.discover = was; });
  await reg.refresh(dev, true); assert.strictEqual(asked, 0, 'one miss is nothing');
  await reg.refresh(dev, true);
  assert.strictEqual(dev.ip, '127.0.0.1'); assert.strictEqual(dev.online, true); assert.strictEqual(dev.name, 'Side gate');

  srv.close(); await reg.refresh(dev, true); await reg.refresh(dev, true); await reg.refresh(dev, true);
  assert.strictEqual(dev.online, false); assert.strictEqual(dev.needs, null, 'still set up'); assert.strictEqual(asked, 1, 'not asked over and over');
});

test('a new Tapo camera is tried with the account of the one that is here, and nothing else is', () => {
  const { sameAccount } = require('../adapters/camera');
  const cam = (n, url, mac) => ({ id: 'c' + n, adapter: 'camera', ip: '10.0.0.' + n, config: url ? { url } : {}, info: mac ? { mac: 'AA-BB-CC-00-00-0' + n } : {} });
  const old = cam(1, 'rtsp://me:p%40ss@10.0.0.1:554/stream2', true), too = cam(2, 'rtsp://me:p%40ss@10.0.0.2:554/stream1', true), other = cam(3, 'rtsp://x:y@10.0.0.3:554/live0', false), fresh = cam(4, '', true);
  assert.deepStrictEqual(sameAccount(fresh, [old, too, other, fresh]), ['rtsp://me:p%40ss@10.0.0.4:554/stream2'], 'once, and only a Tapo\'s account');
  assert.deepStrictEqual(sameAccount(cam(5, '', false), [old]), [], 'not known to be a Tapo: it isn\'t told anything');
  assert.deepStrictEqual(sameAccount(fresh, [fresh, other]), []);
});

test('every camera is shown whole, all on one page, close together and none much smaller than the rest', () => {
  const s = require('fs').readFileSync(__dirname + '/../public/app.js', 'utf8'), i = s.indexOf('  function camLayout('), camLayout = eval('(' + s.slice(i, s.indexOf('  // The shape of a camera', i)) + ')'), W = 16 / 9;
  const used = (l, w, h) => l.reduce((n, r) => n + r.width * r.height, 0) / (w * h);
  for (const [w, h] of [[1204, 860], [1920, 1000], [860, 1204]]) for (const kinds of [[W], [1], [1, W], [W, W, W, W], [1, W, W, W, W], [0.75, W, W, W, W], [W, 1, W, 4 / 3, W, W], Array(9).fill(W), Array(16).fill(W)]) {
    const l = camLayout(kinds, w, h), what = kinds.map((k) => k.toFixed(2)) + ' on ' + w + 'x' + h; assert.strictEqual(l.length, kinds.length);
    l.forEach((r, n) => {
      assert.ok(Math.abs(r.width / r.height / kinds[n] - 1) < 0.001, what + ': nothing cut off'); assert.ok(r.left > -0.1 && r.top > -0.1 && r.left + r.width < w + 0.1 && r.top + r.height < h + 0.1, what + ': on the page');
      l.slice(n + 1).forEach((o) => assert.ok(Math.min(r.left + r.width, o.left + o.width) - Math.max(r.left, o.left) < 0.1 || Math.min(r.top + r.height, o.top + o.height) - Math.max(r.top, o.top) < 0.1, what + ': not over each other'));
    });
    if (kinds.length === 5) { const area = l.map((r) => r.width * r.height); if (w > h) assert.ok(used(l, w, h) > 0.75 && Math.max(...area) < 4 * Math.min(...area), what + ': ' + used(l, w, h).toFixed(2) + ' ' + area.map(Math.round)); }
  }
  assert.deepStrictEqual(camLayout([], 100, 100), []);
});

// "The new front lawn camera, I unplugged it for about a day and I plugged it back in, and now on the hub it can't reach it."
test('a camera that never told its ID is found again at its new address, and never taken for another one', async (t) => {
  const http = require('http'), camera = require('../adapters/camera'), { Registry } = require('../core/registry');
  require('../core/store').load().devices = {};
  // Pretend cameras: port P for the picture and for "who are you" alike.
  const servers = []; let P = 0; t.after(() => servers.forEach((s) => s.close()));
  const cam = (ip, model, serial, user) => new Promise((ok) => {
    const s = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
      if (/GetSystemDateAndTime/.test(b)) return r.end('<a/>');
      assert.ok(b.indexOf('secret') < 0, 'the password itself is never sent');
      if (b.indexOf('<Username>' + user + '<') < 0) { r.statusCode = 401; return r.end('NotAuthorized'); }
      r.end(/GetDeviceInformation/.test(b) ? '<tds:Model>' + model + '</tds:Model><tds:SerialNumber>' + serial + '</tds:SerialNumber>' : '<x/>');
    }); });
    servers.push(s); s.listen(P, ip, () => { P = s.address().port; ok(s); });
  });
  const reg = new Registry({ camera, eero: { name: 'eero' } }), add = (n, name, model) => { const d = reg.upsert({ id: 'cam' + n, adapter: 'camera', kind: 'camera', ip: '127.0.1.' + n, name, info: { model } }); d.config.url = 'rtsp://me:secret@127.0.1.' + n + ':' + P + '/stream2'; d.config.onvifPort = P; return d; };
  const wifi = (...l) => reg.upsert({ id: 'eero', adapter: 'eero', kind: 'internet', name: 'Wi-Fi', state: { clients: l.map(([n, mac]) => ({ ip: '127.0.1.' + n, mac, connected: true })) } });
  const twice = async (d) => { d._looked = 0; await reg.refresh(d, true); await reg.refresh(d, true); };
  await cam('127.0.1.1', 'C200', 's1', 'me'); await cam('127.0.1.9', 'C225', 's9', 'somebody');
  const patio = add(1, 'Patio', 'C200'), lawn = add(2, 'Front lawn', 'Tapo camera'); // the lawn's is at .7 now, and was never seen while the hub could learn who it is
  await cam('127.0.1.7', 'C500', 's7', 'me'); wifi([1, 'aa:01'], [9, 'aa:09'], [7, 'aa:07']);
  reg.upsert({ id: 'camera-127-0-1-7', adapter: 'camera', kind: 'camera', ip: '127.0.1.7', name: 'Camera 7', caps: ['snapshot'], info: {} }); // a scan found it in the meantime, as a new one
  await twice(lawn); assert.deepStrictEqual([lawn.ip, lawn.online, lawn.name], ['127.0.1.7', true, 'Front lawn']); assert.ok(lawn.config.url.indexOf('@127.0.1.7:') > 0); assert.ok(!reg.get('camera-127-0-1-7'), 'no second one of it');
  await reg.refresh(lawn, true); await reg.refresh(patio, true); assert.deepStrictEqual(lawn.config.self, { wifi: 'aa07', serial: 's7', model: 'C500' }); assert.strictEqual(patio.config.self.serial, 's1');

  // Both off after a power cut; two others with the same login are about. Known by their own number now.
  servers[0].close(); servers[2].close(); servers[0].closeAllConnections(); servers[2].closeAllConnections();
  await cam('127.0.1.11', 'C500', 's70', 'me'); await cam('127.0.1.12', 'C500', 's7', 'me'); wifi([11, 'bb:11'], [12, 'bb:12']);
  await twice(patio); assert.strictEqual(patio.ip, '127.0.1.1', 'not there: not swapped for another'); assert.strictEqual(patio.online, false);
  await twice(lawn); assert.strictEqual(lawn.ip, '127.0.1.12');
  // Its Wi-Fi's own number is enough.
  await cam('127.0.1.20', 'C200', 's1', 'me'); wifi([20, 'AA:01'], [11, 'bb:11']); await twice(patio); assert.deepStrictEqual([patio.ip, patio.online], ['127.0.1.20', true]);
});

// "That's a weird screen I haven't seen before": ffmpeg's own words right across the picture.
test('a camera that is coming back says so in a word, and only something you can act on is said out loud', () => {
  const s = require('fs').readFileSync(__dirname + '/../public/app.js', 'utf8'), i = s.indexOf('  function livePlain('), livePlain = eval('(' + s.slice(i, s.indexOf('  // Plays a camera into a box', i)) + ')');
  for (const m of ['Waiting for the camera to send its picture, 1 s (try 3). Last time: Arlo answered, but the camera sent no picture (a=fmtp:96 sprop-parameter-sets=Z2QA / Exiting with exit code [rtsps://10.0.0.1:443; ffmpeg has TLS])', 'The hub has the picture, but this screen isn\'t showing it yet.', 'Reconnecting… (levelLoadError)', '', undefined]) assert.strictEqual(livePlain(m), '');
  assert.match(livePlain('Wrong camera username or password'), /Cam Feed → Settings/); assert.match(livePlain('Can\'t reach the camera'), /plugged in/); assert.match(livePlain('Too many cameras at once for this tablet. Close one first.'), /Too many/);
});
