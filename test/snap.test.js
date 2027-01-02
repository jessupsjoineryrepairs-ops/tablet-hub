'use strict';
// Widgets on the home page land in line with each other, always the same space apart (public/snap.js).
const test = require('node:test'), assert = require('node:assert');
const { land, GAP } = require('../public/snap');
const area = { left: 14, top: 66, right: 1190, bottom: 737 }, box = (x, y, w, h) => ({ left: x, top: y, right: x + w, bottom: y + h });
const SIZES = [[76, 76], [108, 108], [228, 108], [108, 228], [228, 228]];
const gap = (a, b) => Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);

test('dropped roughly beside another one it stands exactly one gap from it, in line', () => {
  const a = box(100, 300, 108, 108);
  assert.deepEqual(land({ x: 231, y: 312, w: 108, h: 108 }, [a], [], area), { x: 220, y: 300 });
  assert.deepEqual(land({ x: 95, y: 431, w: 108, h: 108 }, [a], [], area), { x: 100, y: 420 });
  assert.deepEqual(land({ x: 232, y: 322, w: 76, h: 76 }, [a], [], area), { x: 220, y: 316 }, 'a small one beside its middle');
  assert.deepEqual(land({ x: 470, y: 305, w: 108, h: 108 }, [a], [], area), { x: 460, y: 300 }, 'further along the row: whole places are left free');
});
test('between two that are just far enough apart, the gap is the same on both sides', () => {
  assert.deepEqual(land({ x: 228, y: 309, w: 108, h: 108 }, [box(100, 300, 108, 108), box(340, 300, 108, 108)], [], area), { x: 220, y: 300 });
});
test('built up from nothing in any order and size: never over another one or off the screen, and always one gap from a neighbour', () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const solid = [box(890, 66, 270, 600), box(1086, 690, 106, 47), box(34, 20, 340, 140)]; let beside = 0, n = 0;
  for (let round = 0; round < 60; round++) {
    const set = [];
    for (let i = 0; i < 8; i++) {
      const [w, h] = SIZES[rnd(5)], p = land({ x: rnd(1100), y: rnd(700), w, h }, set, solid, area); if (!p) continue; const b = box(p.x, p.y, w, h);
      assert.ok(b.left >= area.left && b.top >= area.top && b.right <= area.right + 0.01 && b.bottom <= area.bottom + 0.01, 'on the screen');
      for (const o of set.concat(solid)) assert.ok(gap(b, o) >= GAP - 1, 'clear of the rest: ' + gap(b, o));
      if (set.length) { n++; if (set.some((o) => Math.abs(gap(b, o) - GAP) < 1)) beside++; } set.push(b);
    }
  }
  assert.ok(n > 300 && beside > 0);
});
test('with no room left at all it says so', () => { assert.equal(land({ x: 20, y: 70, w: 108, h: 108 }, [], [box(14, 66, 1176, 671)], area), null); });
