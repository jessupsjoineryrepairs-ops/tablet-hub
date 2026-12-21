'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Backup } = require('../core/backup');

test('one copy a day, the newest 7 kept, and a restore keeps the settings it replaced', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-backup-'));
  const FILE = path.join(dir, 'store.json');
  const store = { FILE, flush() {} };
  const b = new Backup(store);
  assert.strictEqual(b.make(), null); // nothing to copy yet
  for (let d = 1; d <= 9; d++) {
    fs.writeFileSync(FILE, JSON.stringify({ day: d }));
    b.make(new Date(2026, 11, d, 3, 0));
  }
  fs.writeFileSync(FILE, JSON.stringify({ day: 9, again: true }));
  b.make(new Date(2026, 11, 9, 15, 0)); // same day: replaced, not added
  const l = b.list();
  assert.strictEqual(l.length, 7);
  assert.strictEqual(l[0].day, '2026-12-09');
  assert.strictEqual(l[6].day, '2026-12-03');
  assert.ok(JSON.parse(b.read(l[0].name)).again);
  b.restore('store-2026-12-05.json');
  assert.strictEqual(JSON.parse(fs.readFileSync(FILE, 'utf8')).day, 5);
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'backups', 'before-restore.json'), 'utf8')).again);
  assert.throws(() => b.read('../store.json'), /No such backup/);
  fs.writeFileSync(FILE, '{broken');
  assert.throws(() => b.make(new Date(2026, 11, 10)));
  assert.strictEqual(b.list()[0].day, '2026-12-09'); // a broken file is never kept as a copy
});

test('with a HomeHub folder, backups and room photos are copied there for Syncthing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-mirror-'));
  const FILE = path.join(dir, 'store.json');
  fs.writeFileSync(FILE, '{}');
  fs.mkdirSync(path.join(dir, 'roomphotos'));
  fs.writeFileSync(path.join(dir, 'roomphotos', 'abcdefabcdefabcd.jpg'), 'jpg');
  const b = new Backup({ FILE });
  b.sharedDir = path.join(dir, 'HomeHub');
  b.make(new Date(2026, 11, 22));
  assert.ok(!fs.existsSync(b.sharedDir)); // no folder: nothing copied out
  fs.mkdirSync(b.sharedDir);
  b.make(new Date(2026, 11, 22));
  assert.deepStrictEqual(fs.readdirSync(path.join(b.sharedDir, 'backups')), ['store-2026-12-22.json']);
  assert.deepStrictEqual(fs.readdirSync(path.join(b.sharedDir, 'room-photos')), ['abcdefabcdefabcd.jpg']);
});
