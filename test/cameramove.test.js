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
