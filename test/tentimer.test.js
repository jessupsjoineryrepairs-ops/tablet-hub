'use strict';
// "A ten minute timer" heard as "eighteen minute timer" (core/timers.js).
const test = require('node:test'), assert = require('node:assert');
test('a ten minute timer is ten minutes, and eighteen can still be had', () => {
  const { meantTen } = require('../core/timers'); let now = 1e9; const ten = (w, s = 1080) => meantTen(w, s, now += 100000);
  for (const w of ['set 18 minute timer', 'set an 18-minute timer', 'Set a 18-minute timer.', 'set eighteen minute timer', 'set a 10-minute timer', 'set a ten minute timer', '18 min timer']) assert.strictEqual(ten(w), 600, w);
  for (const w of ['set a timer for 18 minutes', 'a timer for eighteen minutes', 'no, 18 minutes', '']) assert.strictEqual(ten(w), 1080, w);
  assert.strictEqual(ten('set an 8 minute timer', 480), 480); assert.strictEqual(ten('set a 10 minute timer', 600), 600);
  now += 100000; assert.strictEqual(meantTen('set an 18 minute timer', 1080, now), 600); assert.strictEqual(meantTen('set an 18 minute timer', 1080, now + 20000), 1080, 'asked again: they do mean eighteen');
  assert.strictEqual(meantTen('set an 18 minute timer', 1080, now + 30000), 600);
});
