'use strict';
// Video straight through: real ffmpeg video in, and what a screen gets. A pretend ffmpeg plays the camera's part.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-direct-')), sh = path.join(dir, 'ff.sh');
process.env.HUB_DATA_DIR = dir;
const { Direct, boxes, isKey, codecOf } = require('../core/direct');
const box = (type, ...d) => { const b = Buffer.concat(d), h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, b]); };
const nal = (t) => Buffer.from([0, 0, 0, 2, t, 9]), pic = (t, n) => Buffer.concat([box('moof', Buffer.from([n])), box('mdat', nal(6), nal(t))]);
const init = Buffer.concat([box('ftyp', Buffer.from('iso5')), box('moov', Buffer.from('avcC'), Buffer.from([1, 0x4d, 0, 0x28]))]);

test('pieces are read whole, wherever they are cut', () => {
  const all = Buffer.concat([init, pic(0x65, 1)]), r = boxes(all.subarray(0, all.length - 3));
  assert.deepStrictEqual(r.out.map((b) => b.type), ['ftyp', 'moov', 'moof']); assert.ok(r.rest.length);
  assert.strictEqual(codecOf(r.out[1].data), 'avc1.4d0028'); assert.strictEqual(codecOf(box('moov', Buffer.from('hvcC'))), null);
  assert.ok(isKey(box('mdat', nal(6), nal(0x65)))); assert.ok(!isKey(box('mdat', nal(0x41))));
});

test('two screens share one camera connection, begin at a full picture, and it ends when they leave', async () => {
  fs.writeFileSync(path.join(dir, 'a'), Buffer.concat([init, pic(0x41, 1), pic(0x65, 2), pic(0x41, 3)])); // begins with half a picture
  fs.writeFileSync(sh, '#!/bin/sh\necho x >> ' + dir + '/starts\ncat ' + dir + '/a\nexec sleep 20\n', { mode: 0o755 });
  process.env.HUB_FFMPEG = sh;
  const d = new Direct({ idleMs: 100 });
  const srv = http.createServer((q, r) => d.serve('c', async () => ({ url: 'rtsp://x' }), q, r).catch((e) => { r.statusCode = 503; r.end(e.message); }));
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const want = Buffer.concat([init, pic(0x65, 2), pic(0x41, 3)]);
  const watch = () => new Promise((ok) => { const q = http.get({ port: srv.address().port }, (r) => { let b = Buffer.alloc(0); r.on('data', (x) => { b = Buffer.concat([b, x]); if (b.length >= want.length) ok({ b, codec: r.headers['x-codec'], q }); }); r.on('error', () => {}); }); q.on('error', () => {}); });
  const [a, b] = await Promise.all([watch(), watch()]);
  assert.ok(a.b.equals(want) && b.b.equals(want)); assert.strictEqual(a.codec, 'avc1.4d0028');
  assert.strictEqual(fs.readFileSync(dir + '/starts', 'utf8'), 'x\n', 'one connection');
  a.q.destroy(); b.q.destroy();
  for (let i = 0; i < 30 && d.feeds.size; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.strictEqual(d.feeds.size, 0);
  fs.writeFileSync(path.join(dir, 'a'), Buffer.concat([box('ftyp'), box('moov', Buffer.from('hvcC'))]));
  const no = await fetch('http://127.0.0.1:' + srv.address().port); assert.strictEqual(no.status, 503); assert.match(await no.text(), /H\.265/);
  d.close(); srv.close(); srv.closeAllConnections();
});

test('left-over ffmpegs of an earlier run are stopped, others are left alone', async () => {
  const { sweep } = require('../core/live'), cp = require('child_process'), path = require('path'), dir = path.join(path.dirname(require('../core/store').FILE), 'live');
  // stand-ins: a program called ffmpeg that just waits, with the arguments a camera would have
  const sh = (file) => cp.spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)', file], { argv0: '/usr/bin/ffmpeg', stdio: 'ignore' });
  const ours = sh(path.join(dir, 'cam', 'sub', 'index.m3u8')), other = sh('/somewhere/else.mp4');
  await new Promise((r) => setTimeout(r, 300));
  const gone = new Promise((r) => ours.on('exit', () => r(true)));
  assert.strictEqual(sweep(), 1); assert.strictEqual(await gone, true); assert.strictEqual(other.exitCode, null); other.kill('SIGKILL');
});

test('time stamps that come in bunches are evened out, at the same speed, with no holes', () => {
  const { Even } = require('../core/direct');
  for (const [name, at] of [['pairs', (n) => Math.floor(n / 2) * 12000 + (n % 2) * 600], ['wobble', (n) => n * 6000 + ((n * 7919) % 100) * 50], ['even', (n) => n * 6000], ['clock jumps', (n) => n * 6000 + (n > 200 ? 9e6 : 0) - (n > 300 ? 2e7 : 0)]]) {
    const e = new Even(90000); let end = null, worst = 0; const T0 = 5000;
    for (let n = 0; n < 600; n++) {
      const x = e.next(T0 + at(n));
      if (end != null) assert.strictEqual(x.t, end, name + ': no holes'); end = x.t + x.dur;
      if (n > 60) worst = Math.max(worst, Math.abs(x.dur - 6000));
    }
    assert.ok(worst < 1300, name + ' evenly spaced: ' + worst); assert.ok(Math.abs(end - T0 - 600 * 6000) < 14000, name + ' keeps the camera\'s speed: ' + (end - T0 - 600 * 6000));
  }
});
