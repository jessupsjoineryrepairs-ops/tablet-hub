'use strict';
const test = require('node:test'), assert = require('node:assert');
global.window = {};
require('../public/art.js');
const A = global.window.HubArt;

test('a light gets the icon that fits what it is', () => {
  const g = (adapter, name, model) => A.guess({ kind: 'light', adapter, name, info: { model } });
  assert.strictEqual(g('tapo', 'Tapo L930-5', 'L930'), 'strip');
  assert.strictEqual(g('nanoleaf', 'Nanoleaf Shapes', 'NL42'), 'hexes');
  assert.strictEqual(g('nanoleaf', 'Nanoleaf Triangles', 'NL22'), 'tris');
  assert.strictEqual(g('nanoleaf', 'Lounge triangles', 'NL42'), 'tris', 'the name decides first');
  assert.strictEqual(g('wiz', 'Hall', ''), null);
  assert.strictEqual(A.guess({ kind: 'tv', name: 'LED strip TV' }), null);
});
test('every icon draws, with a name', () => {
  for (const k of A.list) { assert.ok(/^[a-z]{1,10}$/.test(k), k); assert.ok(A.label(k)); assert.ok(!/NaN|undefined/.test(A.draw(k) + A.draw(k, true)), k); }
  assert.strictEqual(A.draw('nope'), '');
});
