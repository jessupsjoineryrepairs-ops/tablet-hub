'use strict';
const test = require('node:test');
const assert = require('node:assert');
const lite = require('../core/lite');

test('bedroom screen photos: each one once before any comes again, and none that has gone', () => {
  assert.strictEqual(lite.photo([]), null);
  const all = ['a', 'b', 'c', 'd', 'e'];
  const round = () => all.map(() => lite.photo(all)).sort();
  assert.deepStrictEqual(round(), all);
  assert.deepStrictEqual(round(), all);
  lite.photo(all); // part-way through a round, all but one album goes
  for (let i = 0; i < 6; i++) assert.strictEqual(lite.photo(['b']), 'b');
});

test('bedroom screen devices: lights, heat pumps and fans, nothing else', () => {
  const d = (kind) => lite.device({ id: kind, name: kind, kind, online: true, caps: ['onoff'], state: { on: true } });
  for (const k of ['light', 'climate', 'fan']) assert.strictEqual(d(k).kind, k);
  for (const k of ['tv', 'speaker', 'plug', 'camera']) assert.strictEqual(d(k), null);
});
