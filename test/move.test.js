'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// The old and new tablet, as two folders.
const oldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'move-old-'));
const newDir = fs.mkdtempSync(path.join(os.tmpdir(), 'move-new-'));

function load(dir) {
  process.env.HUB_DATA_DIR = path.join(dir, 'data');
  process.env.HUB_ADB_DIR = path.join(dir, 'android');
  delete require.cache[require.resolve('../tools/move')];
  return require('../tools/move');
}

test('settings and the Fire Stick key move from the old tablet to the new one, once, with the right code only', async () => {
  fs.mkdirSync(path.join(oldDir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(oldDir, 'android'), { recursive: true });
  fs.writeFileSync(path.join(oldDir, 'data', 'store.json'), JSON.stringify({ devices: { tv: { config: { key: 'LGKEY' } } } }));
  fs.writeFileSync(path.join(oldDir, 'android', 'adbkey'), 'PRIVATE');
  fs.writeFileSync(path.join(oldDir, 'android', 'adbkey.pub'), 'PUBLIC');
  fs.mkdirSync(path.join(newDir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(newDir, 'data', 'store.json'), '{"devices":{}}');

  const sender = load(oldDir);
  const { server, code } = sender.send({ code: '123456', port: 18095, host: '127.0.0.1', ip: '127.0.0.1' });
  await new Promise((r) => server.once('listening', r));

  const receiver = load(newDir);
  await assert.rejects(receiver.get('127.0.0.1', '654321', { port: 18095, stopHub: false }), /code was wrong/);
  const r = await receiver.get('127.0.0.1', code, { port: 18095, stopHub: false });
  assert.deepStrictEqual(r.done.sort(), ['adbkey', 'adbkey.pub', 'store.json']);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(newDir, 'data', 'store.json'), 'utf8')).devices.tv.config.key, 'LGKEY');
  assert.strictEqual(fs.readFileSync(path.join(newDir, 'android', 'adbkey'), 'utf8'), 'PRIVATE');
  assert.strictEqual(fs.readFileSync(path.join(newDir, 'data', 'store.json.before-move'), 'utf8'), '{"devices":{}}'); // the new tablet's own copy is kept aside

  await new Promise((r) => (server.listening ? server.once('close', r) : r())); // the sender stops after one handover
  assert.strictEqual(server.listening, false);
});

test('a broken settings file is refused before anything is changed', () => {
  const receiver = load(newDir);
  const before = fs.readFileSync(path.join(newDir, 'data', 'store.json'), 'utf8');
  assert.throws(() => receiver.install({ 'store.json': Buffer.from('{not json').toString('base64') }, { stopHub: false }));
  assert.strictEqual(fs.readFileSync(path.join(newDir, 'data', 'store.json'), 'utf8'), before);
});
