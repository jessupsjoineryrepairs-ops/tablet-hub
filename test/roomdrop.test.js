'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { RoomDrops, lock, unlock } = require('../core/roomdrop');

test('room photo: opens once with the right code only, and the next one opens by itself', async () => {
  const dir = process.env.HUB_DROPS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'drops-'));
  const jpg = Buffer.from('a picture of a room'), header = { rooms: ['living room', 'lounge'], ratio: 2.8, marks: [{ match: 'tree', x: 1, y: 2 }] };
  const file = await lock(header, jpg, '1234 5678 9012');
  assert.ok(!file.includes(jpg) && !file.includes('living room'), 'nothing readable in the file');
  await assert.rejects(unlock(file, '123456789013'));
  fs.writeFileSync(path.join(dir, 'a.bin'), file);
  const db = { rooms: ['Kitchen', 'Front Lounge'], settings: {} }, saved = []; let told = 0;
  const d = new RoomDrops({ load: () => db, save() {} }, (room, pic, extra) => saved.push([room, pic.toString(), extra.marks.length]), () => told++);
  assert.deepStrictEqual(await d.open(''), [], 'no code yet');
  await assert.rejects(d.open('000000000000'), /didn't open/);
  assert.deepStrictEqual(d.waiting(), ['a.bin']);
  assert.deepStrictEqual(await d.open('123456789012'), ['Front Lounge']);
  assert.deepStrictEqual(saved, [['Front Lounge', 'a picture of a room', 1]]);
  assert.strictEqual(told, 1);
  assert.deepStrictEqual(d.waiting(), []);
  fs.writeFileSync(path.join(dir, 'b.bin'), await lock(header, jpg, '123456789012'));
  assert.deepStrictEqual(await d.open(''), ['Front Lounge'], 'same code: no typing');
  assert.ok(!JSON.stringify(db.settings).includes('123456789012'), 'the code is not in the settings every screen gets');
});

test('room photo: the photo and one glow picture per light come apart again', async () => {
  const dir = process.env.HUB_DROPS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'drops-'));
  fs.writeFileSync(path.join(dir, 'c.bin'), await lock({ rooms: ['lounge'], marks: [{ layer: 1, layer2: 2 }], parts: [4, 3, 5] }, Buffer.from('baseonetwo22'), '1'));
  const db = { rooms: ['Lounge'], settings: {} }; let got;
  await new RoomDrops({ load: () => db, save() {} }, (room, pic, extra, glows) => { got = [pic].concat(glows).map(String); }, () => {}).open('1');
  assert.deepStrictEqual(got, ['base', 'one', 'two22']);
});
