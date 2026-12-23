'use strict';
// Joining live video that is already running: the player must be told to begin at a full picture.
const test = require('node:test'), assert = require('node:assert');
const { hasKey, withStart } = require('../core/live');

const packet = (flags) => { const b = Buffer.alloc(188); b[0] = 0x47; b[3] = flags == null ? 0x10 : 0x30; if (flags != null) { b[4] = 7; b[5] = flags; } return b; };
test('a full picture is recognised in a video piece', () => {
  assert.strictEqual(hasKey(Buffer.concat([packet(), packet(0x50)])), true);
  assert.strictEqual(hasKey(Buffer.concat([packet(), packet(0x10)])), false);
  assert.strictEqual(hasKey(Buffer.alloc(0)), false);
});

test('the playlist says where to begin', () => {
  const list = (n) => '#EXTM3U\n#EXT-X-TARGETDURATION:1\n' + Array.from({ length: n }, (_, i) => '#EXTINF:0.500000,\nseg' + i + '.ts\n').join('');
  const at = (n, keys) => { const m = /TIME-OFFSET=-([\d.]+)/.exec(withStart(list(n), (s) => keys.includes(s), 2.5)); return m && Number(m[1]); };
  assert.strictEqual(at(20, ['seg2.ts', 'seg10.ts', 'seg18.ts']), 4.98, 'the newest that leaves a cushion');
  assert.strictEqual(at(4, ['seg0.ts']), 1.98, 'just started: the only one there is');
  assert.strictEqual(at(4, []), null, 'none yet: left as it was');
  assert.match(withStart(list(4), () => true, 2.5), /^#EXTM3U\n#EXT-X-START:/);
});
