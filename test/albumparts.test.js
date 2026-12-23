'use strict';
// A big shared album: Google's page holds only the first part, the rest is asked for a part at a time.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-parts-')); process.env.HUB_PHOTOS_ANY_HOST = '1'; process.env.HUB_PHOTOS_PART = '3';
const { Photos } = require('../core/photos'), store = require('../core/store');

test('every photo of a big album is fetched, and a part that fails loses nothing', async () => {
  let n = 8, broken = false, loop = false, bad = '', port; const asked = [];
  const id = (i) => 'AF1Qip' + String(i).padStart(24, 'x'), pic = (i) => [id(i), ['http://127.0.0.1:' + port + '/pw/' + id(i), 1200, 800]];
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/short') { r.writeHead(302, { location: '/share/ALBUM_1?key=KEY1' }); return r.end(); }
    if (u.pathname === '/share/ALBUM_1') return r.end('<html><meta property="og:title" content="Big - Google Photos"><script>' + JSON.stringify([1, 2, 3].map(pic)) + '</script>');
    if (/batchexecute/.test(u.pathname)) { let b = ''; q.on('data', (c) => { b += c; }); return q.on('end', () => {
      const a = JSON.parse(JSON.parse(new URLSearchParams(b).get('f.req'))[0][0][1]); asked.push(a);
      if (broken && a[1]) { r.statusCode = 500; return r.end(); }
      const from = Number(a[1] || 1), items = []; for (let i = from; i < from + 3 && i <= n; i++) items.push(pic(i)); if (from === 1) items.push([id(99), pic(99)[1], 1, { 76647426: [12000] }]);
      r.end(")]}'\n\n" + JSON.stringify([['wrb.fr', 'snAcKc', JSON.stringify([null, items, loop ? '4' : from + 3 <= n ? String(from + 3) : null, []])]]));
    }); }
    if (bad && u.pathname.includes(bad)) { r.statusCode = 429; return r.end(); }
    r.end(Buffer.alloc(3000, u.pathname));
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); port = srv.address().port;
  const p = new Photos(), done = async () => { while (p.syncing) await new Promise((ok) => setTimeout(ok, 20)); };
  const a = p.addAlbum('http://127.0.0.1:' + port + '/short'); await done();
  assert.strictEqual(a.error, null); assert.strictEqual(p.list().length, 8); assert.deepStrictEqual(asked[0], ['ALBUM_1', null, null, 'KEY1']);
  broken = true; await p.syncOne(a); assert.strictEqual(p.list().length, 8, 'kept');
  broken = false; loop = true; await p.syncOne(a); assert.strictEqual(p.list().length, 8, 'the same part twice is not the end of the album'); assert.ok(a.partial);
  loop = false; n = 9; bad = id(9); await p.syncOne(a); assert.strictEqual(p.list().length, 8); assert.strictEqual(a.total, 9); assert.ok(p.again.get(a.id)); assert.ok(p.tries.get(a.id) > 0, 'one did not download: tried again soon');
  bad = ''; await p.syncOne(a); assert.strictEqual(p.list().length, 9); assert.strictEqual(p.tries.get(a.id), 0); assert.ok(!a.partial);
  n = 7; await p.syncOne(a); assert.strictEqual(p.list().length, 7, 'taken out of the album');
  srv.close(); srv.closeAllConnections(); clearTimeout(p._saveTimer); store.flush && store.flush();
});
