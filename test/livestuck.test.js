'use strict';
// A camera that gives an address but sends nothing (still busy with an earlier viewing) is told to let go, and then shows its picture.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-'));
process.env.HUB_DATA_DIR = dir; process.env.HUB_LIVE_NOTHING_MS = '400'; process.env.HUB_FFMPEG = path.join(dir, 'ffmpeg');
// Stands in for ffmpeg: writes a playlist only for an address that ends in "ok".
fs.writeFileSync(process.env.HUB_FFMPEG, '#!/bin/sh\nfor a; do last="$a"; case "$a" in *://*ok) good=1;; esac; done\n[ "$good" = 1 ] && printf "#EXTM3U\\n" > "$last"\nexec sleep 20\n', { mode: 0o755 });

test('a stuck camera is let go of and tried again; one that is fine is left alone', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'), calls = []; let stuck = true;
  const dev = { id: 'c', name: 'C', adapter: 'x', caps: ['live'], info: { cloud: true } };
  const l = new Live({ get: () => dev, adapters: { x: { liveSource: async () => { calls.push('ask'); return { url: 'rtsps://10.0.0.1/' + (stuck ? 'no' : 'ok') }; }, liveReset: async () => { calls.push('reset'); stuck = false; } } } });
  try {
    const seen = []; l.on('change', (v) => { const s = v.c && v.c.sub; if (s) seen.push(s.state + '/' + (s.step || '') + '/' + (s.last ? 'why' : '')); });
    await l.ensure('c', 'sub');
    assert.deepStrictEqual(calls, ['ask', 'reset', 'ask']);
    assert.deepStrictEqual(seen, ['starting/asking/', 'starting/waiting/', 'error//why', 'starting/asking/why', 'starting/waiting/why', 'live//']);
    l.stop(); calls.length = 0; await l.ensure('c', 'sub'); assert.deepStrictEqual(calls, ['ask']);
  } finally { l.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
