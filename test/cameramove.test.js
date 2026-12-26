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

test('the cameras fill the whole page evenly, without holes', () => {
  const s = require('fs').readFileSync(__dirname + '/../public/app.js', 'utf8'), i = s.indexOf('  function gridFor('), gridFor = eval('(' + s.slice(i, s.indexOf('  function newCameras()')) + ')');
  assert.deepStrictEqual(gridFor(5, 1204, 860), { cols: 6, rows: 2, spans: [2, 2, 2, 3, 3] });
  assert.deepStrictEqual(gridFor(1, 1204, 860).spans, [1]); assert.deepStrictEqual(gridFor(4, 1204, 860), { cols: 2, rows: 2, spans: [1, 1, 1, 1] });
  for (let n = 1; n < 17; n++) for (const [w, h] of [[1204, 860], [1920, 1000], [860, 1204]]) { const g = gridFor(n, w, h); let row = 0, rows = 0; for (const x of g.spans) { assert.strictEqual(x % 1, 0); row += x; assert.ok(row <= g.cols); if (row === g.cols) { row = 0; rows++; } } assert.deepStrictEqual([g.spans.length, rows, row], [n, g.rows, 0], n + ' on ' + w + 'x' + h); }
});
