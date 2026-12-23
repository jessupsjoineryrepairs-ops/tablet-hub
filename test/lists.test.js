'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Lists } = require('../core/lists'), { parse } = require('../core/intents');
const fake = () => { const db = {}; return { load: () => db, save() {} }; };

test('named lists: made, added to, ticked, renamed, deleted and brought back', () => {
  const l = new Lists(fake());
  assert.throws(() => l.create('  '));
  const c = l.create('camping list', ['tent', 'gas bottle']).list;
  assert.strictEqual(c.name, 'Camping');
  assert.strictEqual(l.create('Camping').had, true, 'the same name is the same list');
  assert.deepStrictEqual(l.add('the camping list', ['Tent', 'Pegs']), ['Pegs'], 'nothing twice');
  assert.strictEqual(l.tick('camping', 'gas').done, true);
  assert.strictEqual(l.tick('camping', 'kayak'), null);
  assert.deepStrictEqual(l.add('camping', ['gas bottle']), ['Gas bottle'], 'needed again');
  l.tick('camping', 'tent'); assert.strictEqual(l.clearTicked('camping'), 1);
  l.rename('camping', 'Beach trip');
  assert.throws(() => l.need('camping'), /no list called camping/);
  l.remove('beach trip'); assert.strictEqual(l.list().length, 0);
  assert.strictEqual(l.restore().items.length, 2); assert.strictEqual(l.list()[0].name, 'Beach trip');
});

test('what people say about lists, and the shopping list stays the shopping list', () => {
  const ctx = { lists: ['Camping', 'Christmas presents'] }, p = (t) => { const r = parse(t, ctx); return r.intent === 'tool' ? [r.name, JSON.parse(JSON.stringify(r.input))] : r.intent + (r.reason ? ':' + r.reason : ''); };
  assert.deepStrictEqual(p('create a list called holiday jobs'), ['create_list', { name: 'Holiday jobs' }]);
  assert.deepStrictEqual(p('make a new list and call it garage'), ['create_list', { name: 'Garage' }]);
  assert.deepStrictEqual(p('can you start a beach list with towels and sunscreen'), ['create_list', { name: 'Beach', items: ['Towels', 'Sunscreen'] }]);
  assert.strictEqual(p('create a new list'), 'unknown:list_name');
  assert.deepStrictEqual(p('add the tent and pegs to the camping list'), ['change_list', { list: 'Camping', add: ['Tent', 'Pegs'] }]);
  assert.deepStrictEqual(p('put a bike on the christmas presents list'), ['change_list', { list: 'Christmas presents', add: ['Bike'] }]);
  assert.deepStrictEqual(p('tick off the tent on the camping list'), ['change_list', { list: 'Camping', tick: ['Tent'] }]);
  assert.deepStrictEqual(p('remove pegs from the camping list'), ['change_list', { list: 'Camping', remove: ['Pegs'] }]);
  assert.deepStrictEqual(p('what\'s on the camping list'), ['show_list', { list: 'Camping' }]);
  assert.deepStrictEqual(p('show my lists'), ['show_list', {}]);
  assert.deepStrictEqual(p('delete the camping list'), ['delete_list', { list: 'Camping' }]);
  assert.deepStrictEqual(p('bring back the camping list'), ['restore_list', { list: 'camping' }]);
  assert.strictEqual(p('add paint to the shed list'), 'list_missing');
  for (const [t, want] of [['add milk to the shopping list', 'shop_add'], ['add milk to the list', 'shop_add'], ['put eggs on my list', 'shop_add'], ['whats on the shopping list', 'shop_list'], ['take milk off the list', 'shop_remove'], ['clear the shopping list', 'shop_empty'], ['add milk', 'shop_add']]) assert.strictEqual(p(t), want, t);
});
