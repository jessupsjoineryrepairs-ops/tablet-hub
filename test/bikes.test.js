'use strict';
const { test } = require('node:test'), assert = require('node:assert');
test('the bike button is called after the child whose bike has the tag, or whatever it was named', () => {
  process.env.HUB_BIKE_WHO = require('crypto').createHash('sha256').update('hub mia').digest('hex').slice(0, 8);
  const B = require('../core/bikes');
  for (const n of ['Mias Phone', 'Mia\'s iPad', 'mias mac']) assert.strictEqual(B.find([{ name: 'iPhone' }, { name: 'Leos Phone' }, {}, { name: n }]), 'Mia\'s bike', n);
  assert.strictEqual(B.find([{ name: 'Leos Phone' }, { name: '' }]), ''); assert.strictEqual(B.find(undefined), '');
  assert.strictEqual(B.clean('  Mia\'s <b> bike\n '), 'Mia\'s b bike'); assert.strictEqual(B.clean('x'.repeat(50)).length, 24);
});
