'use strict';
// The cards at the top: every kind has its scene and its icon, and the rain card knows how long it still takes.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const pub = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');

test('every scene a card asks for is there, and draws', () => {
  const box = { window: {}, performance: { now: () => 0 }, frames: [] };
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : /Gradient/.test(k) ? () => ({ addColorStop(p, c) { assert.ok(p >= 0 && p <= 1 && !/NaN|undefined/.test(c), c); } }) : (...a) => { for (const v of a) assert.ok(typeof v !== 'number' || Number.isFinite(v), String(k) + ' ' + a); }), set: (o, k, v) => { o[k] = v; return true; } });
  box.requestAnimationFrame = (f) => box.frames.push(f); box.document = { createElement: () => ({ getContext: () => ctx }) };
  require('vm').runInNewContext(pub('scene.js'), box);
  const wants = JSON.parse('{' + /var SCENE = \{([^}]*)\}/.exec(pub('app.js'))[1].replace(/(\w+):/g, '"$1":').replace(/'/g, '"') + '}');
  assert.ok(wants.rain && wants.mail && wants.newdev);
  for (const [kind, name] of Object.entries(wants)) for (const o of kind === 'rain' ? [{ mood: 'coming', near: 0.4 }, { mood: 'here', heavy: true }, { mood: 'over' }] : [{}]) {
    assert.ok(box.window.HubScene.scenes.includes(name), kind); if (kind !== 'call') assert.match(box.window.HubScene.icons[kind], /^<svg/);
    const el = { isConnected: true, clientWidth: 700, clientHeight: 66, getContext: () => ctx, getAttribute: () => name }; box.frames = [];
    box.window.HubScene.start({ querySelectorAll: () => [el] }, o); assert.equal(box.frames.length, 1);
    for (let i = 1; i < 90; i++) box.frames.pop()(i * 40);
    el.isConnected = false; box.frames.pop()(9e6); assert.equal(box.frames.length, 0, 'a card that has gone costs nothing');
  }
});

test('the rain card counts down in tens', () => {
  const { words } = require('../core/radar'), at = (mins) => words({ mins, km: 20, side: 'west', where: 'Te Aroha' }).soon;
  assert.deepEqual([5, 18, 33, 47, 60, 90].map(at), [10, 20, 30, 50, 60, 90]);
});
