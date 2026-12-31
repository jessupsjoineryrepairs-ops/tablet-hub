'use strict';
// Night on the wall tablet (public/night.js): how dark, and what may turn the lamp behind the screen up again.
const test = require('node:test');
const assert = require('node:assert');
const N = require('../public/night.js');

test('with the lamp down the sheet over the picture is thinner; without the Home app it is as it was', () => {
  for (const [level, sheet] of [[0.5, 0.5], [0.75, 0.75], [0.9, 0.9], [1, 1]]) {
    const old = N.look(level, false), now = N.look(level, true);
    assert.strictEqual(old.sheet, sheet); assert.strictEqual(old.light, -1, 'left alone');
    assert.ok(now.sheet <= old.sheet && now.light >= 0 && now.light < N.CARD);
  }
  assert.ok(N.look(0.5, true).light > N.look(0.75, true).light, 'a little is brighter than quite dark');
  assert.deepStrictEqual([0.5, 0.75, 0.9, 1].map((l) => N.look(l, true).black), [false, false, false, true]);
  assert.strictEqual(N.look(0.7, true).sheet, N.look(0.75, true).sheet, 'a level from elsewhere: the nearest');
});

test('in the dark a new card lights the screen a little for half a minute, one that stays does not light it all night', () => {
  const w = new N.Watch(), see = (cards, o) => Object.assign({ cards, full: false, busy: false }, o);
  assert.strictEqual(w.light(0, 1, see([])), 0);
  assert.strictEqual(w.light(1000, 1, see(['rain'])), N.CARD);
  assert.strictEqual(w.light(20000, 1, see(['rain'])), N.CARD);
  assert.strictEqual(w.light(1000 + N.CARD_MS, 1, see(['rain'])), 0, 'still there, still raining');
  assert.strictEqual(w.light(60000, 1, see(['rain', 'message'])), N.CARD, 'another one');
  assert.strictEqual(w.light(61000, 1, see([])), 0, 'swiped away: dark at once');
  assert.strictEqual(w.light(62000, 1, see([], { full: true })), -1, 'a timer going off or an app: as by day');
  assert.strictEqual(w.light(63000, 1, see(['voicePill'], { busy: true })), N.CARD);
  assert.strictEqual(w.light(200000, 1, see(['voicePill'], { busy: true })), N.CARD, 'for as long as Nova talks');
});
