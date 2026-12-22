'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { UpdatePace, FAST_MS, SLOW_MS, BURST_MS } = require('../core/updatepace');

test('updates: looks rarely, then often for two hours after a change', () => {
  const t = Date.now(), p = new UpdatePace(0);
  assert.strictEqual(p.wait(t), SLOW_MS);
  p.saw(t);
  assert.strictEqual(p.wait(t), FAST_MS);
  assert.strictEqual(p.wait(t + BURST_MS - 1), FAST_MS);
  assert.strictEqual(p.wait(t + BURST_MS), SLOW_MS);
});

test('updates: a restart after an update keeps looking often, and a wrong clock does not', () => {
  const t = Date.now();
  assert.strictEqual(new UpdatePace(t - 60000).wait(t), FAST_MS);
  assert.strictEqual(new UpdatePace(t + 86400000).wait(t), SLOW_MS);
});
