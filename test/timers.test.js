'use strict';
// Timers are separate: stopping, cancelling or ending one never touches another.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
process.env.HUB_DATA_DIR = process.env.HUB_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'hub-timers-'));
const { Timers } = require('../core/timers'), planned = require('../core/planned');
const spec = { steps: [{ deviceId: 'kids', action: 'power', value: false }], said: 'Off.' };

test('one timer ends, the block that was planned after it stays and comes at its own time', () => {
  const T = new Timers(), got = []; T._db().length = 0; T.on('done', (t) => got.push(['rings', t.id])); T.on('action', (t) => got.push(['does', t.id]));
  const a = T.add(900, ''), b = T.addAction(1800, 'Block kids', spec);
  T._db()[0].endsAt = Date.now() - 5; T._check();
  assert.deepStrictEqual(got, [['rings', a.id]]); assert.deepStrictEqual(T.list().map((t) => t.id), [b.id]);
  T._db()[0].endsAt = Date.now() - 5; T._check(); assert.deepStrictEqual(got[1], ['does', b.id]); assert.strictEqual(T.list().length, 0);
});

test('"cancel the timer" is one timer, the one that rings; all of them only when asked', () => {
  const T = new Timers(); T._db().length = 0;
  const p = T.addAction(600, 'Block kids', spec), a = T.add(900, ''), b = T.add(1200, 'pasta');
  assert.strictEqual(T.cancel(''), 1); assert.deepStrictEqual(T.list().map((t) => t.id).sort(), [p.id, b.id].sort());
  assert.strictEqual(T.cancel('pasta'), 1); assert.strictEqual(T.cancel(a.id), 0); assert.deepStrictEqual(T.list().map((t) => t.id), [p.id]);
  assert.strictEqual(T.cancel(''), 1); assert.strictEqual(T.cancel(''), 0);
  T.add(60); T.add(70); T.addAction(80, 'x', spec); T.locked = (t) => !!t.action; assert.strictEqual(T.cancel('all'), 2); assert.strictEqual(T.list().length, 1); assert.strictEqual(T.cancel(''), 0); assert.strictEqual(T.cancel('all', true), 1);
});

test('whether a time was said', () => {
  for (const w of ['set a timer to block the kids\' devices', 'and block the kids', 'set another timer to block the kids then']) assert.ok(!planned.timed(w), w);
  for (const w of ['block the kids in 20 minutes', 'block them in twenty minutes', 'block the kids in half an hour', 'block the kids at 8pm', 'block the kids at eight', 'block the kids at bedtime', 'block the kids when the timer goes off', 'yes', 'Yeah, do that']) assert.ok(planned.timed(w), w);
});
