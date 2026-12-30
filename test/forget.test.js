'use strict';
// The Christmas tree comes off the hub: gone from the devices and from everything that mentioned it, and nothing else is lost.
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const T = 'twinkly-tree', L = 'nanoleaf-1', on = (deviceId, action, value) => ({ deviceId, action: action || 'power', value: value === undefined ? true : value });
const home = () => ({
  devices: { [T]: { adapter: 'twinkly', ip: '10.9.9.9', name: 'Christmas tree', room: 'Living room', kind: 'light' }, [L]: { adapter: 'nanoleaf', ip: '10.9.9.8', name: 'Shapes', room: 'Living room', kind: 'light' } },
  rooms: ['Living room'],
  settings: { treeV1: true, tabletCamWidgetV1: true, offBrands: [], fxRunning: { [L]: 'tree' },
    widgets: [{ id: 'a', tap: 'devices', devices: [T] }, { id: 'b', tap: 'devices', devices: [T, L] }, { id: 'c', tap: 'weather', devices: [] }, { id: 'd', tap: 'scene', scene: 's1', devices: [] }, { id: 'e', tap: 'scene', scene: 's2', devices: [] }],
    roomViews: { 'Living room': { photo: '/x.jpg', spots: { [T]: [1, 2], [L]: [3, 4] }, marks: [{ match: 'tree|twinkly', bulbs: true }, { match: 'nanoleaf' }] } } },
  automation: { scenes: [{ id: 's1', name: 'Tree on', actions: [on(T)] }, { id: 's2', name: 'Evening', actions: [on(T), on(L), on(L, 'effect', 'fx:tree')] }],
    schedules: [{ id: 'h1', sceneId: 's1' }, { id: 'h2', sceneId: 's2' }, { id: 'h3', step: on(T) }, { id: 'h4', steps: [on(T), on(L)] }] },
  rules: [{ id: 'r1', when: { type: 'on', id: T }, do: [{ type: 'on', id: L }] }, { id: 'r2', when: { type: 'doorbell', id: '' }, do: [{ type: 'on', id: T }, { type: 'on', id: L }] }, { id: 'r3', when: { type: 'doorbell', id: '' }, do: [{ type: 'scene', id: 's1' }] }],
  timers: [{ id: 't1', label: 'eggs', seconds: 60, endsAt: Date.now() + 9e6 }, { id: 't2', endsAt: Date.now() + 9e6, action: { steps: [on(T, 'power', false)] } }],
});
const check = (db) => {
  const s = db.settings, a = db.automation;
  assert.deepStrictEqual(s.widgets.map((w) => w.id), ['b', 'c', 'e']);
  assert.deepStrictEqual(s.widgets[0].devices, [L]);
  assert.deepStrictEqual(a.scenes, [{ id: 's2', name: 'Evening', actions: [on(L), on(L, 'effect', 'fx:christmas')] }]);
  assert.deepStrictEqual(a.schedules.map((x) => x.id), ['h2', 'h4']);
  assert.deepStrictEqual(a.schedules[1].steps, [on(L)]);
  assert.deepStrictEqual(db.rules.map((r) => [r.id, r.do.length]), [['r2', 1]]);
  assert.deepStrictEqual(db.timers.map((t) => t.id), ['t1']);
  assert.deepStrictEqual(s.roomViews['Living room'].spots, { [L]: [3, 4] });
  assert.strictEqual(s.roomViews['Living room'].marks.length, 1);
  assert.strictEqual(s.roomViews['Living room'].photo, '/x.jpg');
};

test('the tree is taken out of everything that mentioned it, and only the tree', () => {
  const db = home();
  require('../core/forget').forgetTree(db);
  check(db);
  assert.deepStrictEqual(db.settings.fxRunning, { [L]: 'christmas' });
  assert.doesNotThrow(() => require('../core/forget').forgetTree({}), 'an empty hub');
});

test('starting the hub does it once, and the tree stays off', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-tree-')), port = 26000 + Math.floor(Math.random() * 3000);
  fs.writeFileSync(path.join(data, 'store.json'), JSON.stringify(home()));
  const env = Object.assign({}, process.env, { HUB_BOOT_CHECK: '1', HUB_PORT: String(port), HUB_HOST: '127.0.0.1', HUB_DATA_DIR: data });
  delete env.HUB_OFF_BRANDS;
  const run = async () => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: 'ignore' }), done = new Promise((r) => child.on('exit', r));
    try {
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 250));
        try { const r = await fetch('http://127.0.0.1:' + port + '/api/state'); if (r.ok) return await r.json(); } catch (e) { /* not up yet */ }
      }
      throw new Error('the hub did not start');
    } finally { child.kill('SIGTERM'); await done; }
  };
  try {
    let st = await run();
    assert.deepStrictEqual(st.devices.map((d) => d.id), [L]);
    assert.deepStrictEqual(st.settings.offBrands, ['twinkly']);
    assert.ok(!JSON.stringify(st.devices).includes('fx:tree'), 'copying the tree is no longer offered');
    check(JSON.parse(fs.readFileSync(path.join(data, 'store.json'), 'utf8')));
    st = await run();
    assert.deepStrictEqual(st.devices.map((d) => d.id), [L], 'still gone after another start');
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});
