'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Rules } = require('../core/rules');
const { Notes } = require('../core/notes');

function fakeStore() {
  const db = { settings: { dimStart: '22:00', dimEnd: '07:00' } };
  return { load: () => db, save: () => {} };
}
function setup() {
  const done = [];
  const registry = { action: async (id, action, value) => { done.push([id, action, value]); } };
  const automation = { runScene: async (id) => { done.push(['scene', id]); return {}; } };
  return { rules: new Rules(fakeStore(), registry, automation), done };
}
const tick = () => new Promise((r) => setImmediate(r));
const noon = new Date(2026, 11, 22, 12, 0), night = new Date(2026, 11, 22, 23, 0);

test('the doorbell turns the porch light on and pauses the TV, once a minute at most', async () => {
  const { rules, done } = setup();
  rules.save({ name: 'Visitors', when: { type: 'doorbell', id: '' }, do: [{ type: 'on', id: 'porch' }, { type: 'pause', id: 'tv' }] });
  assert.strictEqual(rules.trigger('doorbell', 'bell1', noon).length, 1);
  await tick();
  assert.deepStrictEqual(done, [['porch', 'power', true], ['tv', 'pause', undefined]]);
  assert.strictEqual(rules.trigger('doorbell', 'bell1', new Date(noon.getTime() + 30000)).length, 0);
  assert.strictEqual(rules.trigger('doorbell', 'bell1', new Date(noon.getTime() + 61000)).length, 1);
});

test('night-only, a chosen camera, and device on/off changes', async () => {
  const { rules, done } = setup();
  rules.save({ name: 'Yard', when: { type: 'motion', id: 'cam1' }, do: [{ type: 'scene', id: 's1' }], night: true });
  rules.save({ name: 'TV light', when: { type: 'on', id: 'tv' }, do: [{ type: 'off', id: 'lamp' }] });
  assert.strictEqual(rules.trigger('motion', 'cam1', noon).length, 0);
  assert.strictEqual(rules.trigger('motion', 'cam2', night).length, 0);
  assert.strictEqual(rules.trigger('motion', 'cam1', night).length, 1);
  rules.deviceChanged({ id: 'tv', state: { on: false } }); // first look: just remembered
  rules.deviceChanged({ id: 'tv', state: { on: true } });
  await tick();
  assert.deepStrictEqual(done, [['scene', 's1'], ['lamp', 'power', false]]);
});

test('an automation needs a trigger and at least one step', () => {
  const { rules } = setup();
  assert.throws(() => rules.save({ when: { type: 'doorbell' }, do: [] }), /what it does/);
  assert.throws(() => rules.save({ when: { type: 'on' }, do: [{ type: 'on', id: 'x' }] }), /which device/);
  const r = rules.save({ when: { type: 'doorbell' }, do: [{ type: 'on', id: 'x' }] });
  rules.save(Object.assign({}, r, { name: 'Renamed' }));
  assert.strictEqual(rules.list().length, 1);
  rules.remove(r.id);
  assert.strictEqual(rules.list().length, 0);
});

test('message board: notes go up newest first and come down', () => {
  const n = new Notes(fakeStore());
  assert.throws(() => n.add({ text: '   ' }));
  const a = n.add({ text: 'Gone to netball', from: 'Mum' });
  n.add({ text: 'Feed the cat' });
  assert.deepStrictEqual(n.list().map((x) => x.text), ['Feed the cat', 'Gone to netball']);
  n.remove(a.id);
  assert.strictEqual(n.list().length, 1);
});
