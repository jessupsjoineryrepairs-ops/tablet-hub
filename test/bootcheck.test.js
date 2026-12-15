'use strict';
// The updater only installs a version if it starts in "boot check" mode and answers /health. Prove that mode works.
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('boot check mode starts and answers /health without touching devices', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-boot-'));
  const port = 21000 + Math.floor(Math.random() * 5000);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { HUB_BOOT_CHECK: '1', HUB_PORT: String(port), HUB_HOST: '127.0.0.1', HUB_DATA_DIR: data }), stdio: 'ignore' });
  try {
    let body = null;
    for (let i = 0; i < 40 && !body; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try { const r = await fetch('http://127.0.0.1:' + port + '/health'); if (r.ok) body = await r.json(); } catch (e) { /* not up yet */ }
    }
    assert.ok(body && body.ok && body.boot === true, 'health answered');
  } finally { child.kill('SIGKILL'); fs.rmSync(data, { recursive: true, force: true }); }
});
