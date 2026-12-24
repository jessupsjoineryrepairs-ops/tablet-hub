'use strict';
// Things that keep the hub steady: one stream per Arlo camera that carries on, settings that survive a cut-off file, no needless messages.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steady-'));
process.env.HUB_DATA_DIR = dir; process.env.HUB_FFMPEG = path.join(dir, 'ffmpeg');
// Stands in for ffmpeg: notes how it was started, writes a playlist, and ends when the file "cut" is there.
fs.writeFileSync(process.env.HUB_FFMPEG, '#!/bin/sh\nfor a; do last="$a"; done\necho "$@" >> "' + dir + '/calls"\ncase "$*" in *" -i "*) ;; *) exit 0;; esac\nprintf "#EXTM3U\\n#EXTINF:0.5,\\nseg0.ts\\n" >> "$last"\ni=0; while [ $i -lt 100 ]; do [ -f "' + dir + '/cut" ] && { rm "' + dir + '/cut"; exit 0; }; sleep 0.1; i=$((i+1)); done\n', { mode: 0o755 });
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const calls = () => { try { return fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').filter((x) => / -i /.test(x)); } catch (e) { return []; } };
const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > (ms || 6000)) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 25)); } };

test('an Arlo camera has one stream, small or full size, and goes on in the same list when Arlo ends it', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'); let asks = 0;
  const devs = { arlo: { id: 'arlo', name: 'Garage', adapter: 'x', caps: ['live'], info: { cloud: true } }, tapo: { id: 'tapo', name: 'Gate', adapter: 'x', caps: ['live'], info: {} } };
  const l = new Live({ get: (id) => devs[id], adapters: { x: { liveSource: async () => { asks++; return { url: 'rtsp://10.0.0.1/ok' }; } } } });
  try {
    const a = await l.ensure('arlo', 'sub'), b = await l.ensure('arlo', 'main');
    assert.strictEqual(a, b); assert.strictEqual(asks, 1);
    assert.deepStrictEqual([l.view().arlo.main.state, l.view().arlo.sub.state, l.status('arlo', 'main').state], ['live', 'live', 'live']);
    assert.ok(!/append_list/.test(calls()[0]));
    fs.writeFileSync(path.join(a.dir, 'seg0.ts'), 'x'); fs.writeFileSync(path.join(dir, 'cut'), '');
    await until(() => calls().length === 2, 3000);
    assert.match(calls()[1], /append_list/); assert.ok(fs.existsSync(path.join(a.dir, 'seg0.ts')), 'what was there stays');
    await l.ensure('arlo', 'main'); await until(() => a.state === 'live');
    const s = await l.ensure('tapo', 'sub'), m = await l.ensure('tapo', 'main');
    assert.notStrictEqual(s, m, 'a camera in the house has a small and a large picture of its own');
  } finally { l.close(); }
});

test('settings cut off halfway: the copy from the last start, else the newest nightly one', () => {
  const d = path.join(dir, 'st'), file = path.join(d, 'store.json'); fs.mkdirSync(path.join(d, 'backups'), { recursive: true });
  const name = () => execFileSync(process.execPath, ['-e', 'const s=require("./core/store");process.stdout.write(String(s.load().who));process.exit()'], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { HUB_DATA_DIR: d }), stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  assert.strictEqual(name(), 'undefined', 'the very first start');
  fs.writeFileSync(path.join(d, 'backups', 'store-2026-12-01.json'), '{"who":"old"}'); fs.writeFileSync(path.join(d, 'backups', 'store-2026-12-02.json'), '{"who":"night"}');
  fs.writeFileSync(file, '{"who":"me"}'); assert.strictEqual(name(), 'me');
  fs.writeFileSync(file, '{"who":"me","dev'); assert.strictEqual(name(), 'me');
  assert.ok(fs.existsSync(file + '.broken'));
  fs.writeFileSync(file, ''); fs.writeFileSync(file + '.last', '{"wh'); assert.strictEqual(name(), 'night');
});

test('a thing found again just as it was is not announced again; a change is, and the account knows best how to reach it', () => {
  const { Registry } = require('../core/registry'), r = new Registry({ x: { name: 'x', label: 'X' } }); let n = 0; r.on('change', () => n++);
  const it = (more) => Object.assign({ id: 'x-1', adapter: 'x', kind: 'camera', parentId: 'acc', name: 'Garage', caps: ['live'], config: { base: 'A' }, state: { battery: 80 } }, more);
  r.upsert(it()); r.upsert(it()); r.upsert(it()); assert.strictEqual(n, 1);
  r.upsert(it({ state: { battery: 79 } })); assert.strictEqual(n, 2);
  r.get('x-1').config.lastFx = 'keep'; r.upsert(it({ state: { battery: 79 }, config: { base: 'B' } }));
  assert.deepStrictEqual([n, r.get('x-1').config], [3, { base: 'B', lastFx: 'keep' }]);
  r.get('x-1').online = false; r.upsert(it({ state: { battery: 79 }, config: { base: 'B' } })); assert.strictEqual(n, 4, 'back again');
});

test('lights on a schedule go together, and one that doesn\'t answer gets a second go', { timeout: 15000 }, async () => {
  const { Automation } = require('../core/automation'), did = []; let miss = 1;
  const devs = ['a', 'b'].map((id) => ({ id, name: id, kind: 'light', state: {} }));
  const A = new Automation({ get: (id) => devs.find((d) => d.id === id), list: () => devs, action: async (id, act, v) => { if (id === 'a' && miss-- > 0) throw new Error('no answer'); did.push(id + ' ' + act + ' ' + v); return {}; } });
  const out = await A._do([{ deviceId: 'a', action: 'power', value: true }, { deviceId: 'a', action: 'brightness', value: 40 }, { deviceId: 'b', action: 'power', value: true }]);
  assert.deepStrictEqual([out.failed, did], [[], ['b power true', 'a power true', 'a brightness 40']]);
});
