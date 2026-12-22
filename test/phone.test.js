'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Phone } = require('../core/phone');

function fakeStore(settings) {
  const db = { settings: Object.assign({ dimStart: '22:00', dimEnd: '07:00' }, settings || {}) };
  return { load: () => db, save: () => {} };
}
// Far in the future, so the two-hour limit (which uses the real clock) never empties the list part-way through a test.
const noon = new Date(2099, 11, 22, 12, 0);
const night = new Date(2099, 11, 22, 23, 30);

test('by default the wall gets the sender only, and the text only when someone taps to read it', () => {
  const p = new Phone(fakeStore());
  const seen = [];
  p.on('notice', (n) => seen.push(n));
  assert.strictEqual(p.accept({ from: 'Mum', app: 'WhatsApp', text: 'Dinner at 6?' }, noon), 'shown');
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].from, 'Mum');
  assert.strictEqual(seen[0].text, '');
  assert.ok(!JSON.stringify(p.view()).includes('Dinner'));
  assert.ok(!JSON.stringify(seen).includes('Dinner'));
  assert.strictEqual(p.read(seen[0].id).text, 'Dinner at 6?');
  assert.strictEqual(p.accept({ from: 'Mum', app: 'WhatsApp', text: 'Or 7?' }, noon), 'shown');
  assert.strictEqual(seen.length, 2, 'a second, different message shows too');
  p.clear();
  assert.strictEqual(p.read(seen[0].id), null);
  assert.deepStrictEqual(p.texts, {});
});

test('showing the text is a choice, and choosing sender-only again forgets texts already held', () => {
  const p = new Phone(fakeStore({ phoneMsgs: { show: 'text' } }));
  p.accept({ from: 'Mum', app: 'Messages', text: 'Dinner at 6?' }, noon);
  assert.strictEqual(p.view().recent[0].text, 'Dinner at 6?');
  p.setSettings({ show: 'sender' });
  assert.strictEqual(p.view().recent[0].text, '');
});

test('quiet at night and off show nothing', () => {
  const p = new Phone(fakeStore());
  assert.strictEqual(p.accept({ from: 'Mum' }, night), 'night');
  p.setSettings({ nightOff: false });
  assert.strictEqual(p.accept({ from: 'Mum' }, night), 'shown');
  p.setSettings({ show: 'off' });
  assert.strictEqual(p.accept({ from: 'Mum' }, noon), 'off');
  assert.strictEqual(p.view().recent.length, 0);
});

test('calls, repeats and junk', () => {
  const p = new Phone(fakeStore());
  p.accept({ from: 'Mum', kind: 'call', app: 'Phone' }, noon);
  assert.strictEqual(p.view().recent[0].kind, 'call');
  p.accept({ from: 'Mum', kind: 'call', app: 'Phone' }, new Date(noon.getTime() + 5000));
  assert.strictEqual(p.view().recent.length, 1); // the same notification reposted
  assert.strictEqual(p.accept({ from: '  ' }, noon), 'bad');
  assert.strictEqual(p.accept({ from: 'A'.repeat(500) }, noon), 'shown');
  assert.strictEqual(p.view().recent[0].from.length, 60);
});

test('the phone widget shows the chosen scenes in order, or the first four', () => {
  const scenes = [1, 2, 3, 4, 5].map((i) => ({ id: 's' + i, name: 'Scene ' + i, actions: [] }));
  const p = new Phone(fakeStore());
  assert.deepStrictEqual(p.widgetScenes(scenes).map((x) => x.id), ['s1', 's2', 's3', 's4']);
  p.setSettings({ widget: ['s5', 'gone', 's2'] });
  assert.deepStrictEqual(p.widgetScenes(scenes), [{ id: 's5', name: 'Scene 5' }, { id: 's2', name: 'Scene 2' }]);
});
