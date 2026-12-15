'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { verdict } = require('../core/frameable');

test('framing verdict follows the site headers', () => {
  assert.strictEqual(verdict({}), true);
  assert.strictEqual(verdict({ 'x-frame-options': 'SAMEORIGIN' }), false);
  assert.strictEqual(verdict({ 'x-frame-options': 'DENY' }), false);
  assert.strictEqual(verdict({ 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" }), false);
  assert.strictEqual(verdict({ 'content-security-policy': "frame-ancestors 'none'" }), false);
  assert.strictEqual(verdict({ 'content-security-policy': 'frame-ancestors *' }), true);
  assert.strictEqual(verdict({ 'content-security-policy': "default-src 'self'" }), true);
});
