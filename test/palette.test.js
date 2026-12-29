'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../core/palette');

test('room photo colours: from the effect a light is playing', () => {
  assert.deepStrictEqual(P.of({ adapter: 'tapo' }, { effect: 'tapo:candycane' }), ['#ff0000', '#ffffff']);
  assert.deepStrictEqual(P.of({ adapter: 'hue' }, { effect: 'fx:christmas' }).length, 4);
  assert.strictEqual(P.of({ adapter: 'wled' }, { effect: 'fx:12' }), null);
  assert.strictEqual(P.of({ adapter: 'tapo' }, { color: '#ff0000' }), null, 'a plain colour needs no list');
  assert.deepStrictEqual(P.ofTapo({ display_colors: [[240, 100, 100]] }), ['#0000ff'], 'picked in the Tapo app');
  assert.strictEqual(P.ofTapo({ hue_range: [0, 120], saturation_range: [100, 100] }).length, 3);
  assert.deepStrictEqual(P.ofNanoleaf([{ hue: 0, saturation: 100, brightness: 100 }, { hue: 0, saturation: 0, brightness: 0 }]), ['#ff0000']);
  const tree = { steps: [{ c: '#ff0000', ms: 5000 }, { c: '#fa0500', ms: 5000 }, { c: '#00ff00', ms: 6000 }, { c: '#000000', ms: 9000 }] };
  assert.deepStrictEqual(P.of({ adapter: 'twinkly' }, { effect: 'movie:1' }, tree), ['#ff0000', '#00ff00']);
  assert.deepStrictEqual(P.of({ adapter: 'twinkly' }, { mode: 'playlist' }, tree), ['#ff0000', '#00ff00'], 'a playlist');
  const { moviePalette } = require('../core/tree');
  assert.deepStrictEqual(moviePalette(Buffer.from([200, 0, 0, 0, 200, 0, 200, 0, 0, 0, 0, 0]), 4), ['#ff0000', '#00ff00'], 'every colour on the tree, not just the main one');
  assert.strictEqual(P.of({ adapter: 'twinkly' }, { effect: 'effect:1' }, { steps: null }), null);
});

test('room photo colours: what the light itself reports wins', () => {
  assert.deepStrictEqual(P.of({ adapter: 'tapo' }, { effect: 'tapo:candycane', palette: ['#0000ff'] }), ['#0000ff']);
  assert.deepStrictEqual(P.ofAnim('2 7 1 255 0 0 0 20 9 1 0 255 0 0 20'), ['#ff0000', '#00ff00']);
  assert.strictEqual(P.white(0), null);
  assert.notStrictEqual(P.white(2500), P.white(6500));
});

test('the screen hears when the tree\'s colours arrive', async () => {
  const { Tree } = require('../core/tree'), said = [];
  const d = { id: 'twinkly-tree', info: { strings: [{ id: 's', ip: '1', leds: 4 }] } };
  const t = new Tree({ get: () => d, emit: (n, x) => said.push(n + ' ' + x.id) }, { twinkly: {
    read: async (x, p) => (p === '/led/mode' ? { mode: 'movie' } : p === '/led/movie/config' ? { leds_number: 4, frame_delay: 1000 } : { id: 1 }),
    readRaw: async () => Buffer.from([200, 0, 0, 0, 200, 0, 200, 0, 0, 0, 0, 0]) } });
  await t.update(); await t.update();
  assert.deepStrictEqual(said, ['change twinkly-tree']);
  assert.deepStrictEqual(t.palette, ['#ff0000', '#00ff00']);
});

test('which colours are meant as white, and how warm', () => {
  const k = P.kelvin; assert.deepStrictEqual(['#ffffff', '#e6f0ff'].map(k), [6500, 6500]);
  assert.ok(k('#ffd9a8') < 3000 && k('#ffe4bf') < 3600 && k('#ffe4bf') > k('#ffd9a8')); assert.deepStrictEqual(['#ff0000', '#0000ff', '#ffff00', '#ff9632', '#ffc0cb', '#808080'].map(k), [null, null, null, null, null, null]);
});

test('white on a Tapo light is its own white, not red, green and blue together', () => {
  const T = require('../adapters/tapo')._test, dev = (range) => { const d = { info: {}, config: {}, state: {}, caps: [] }; T.applyInfo(d, { model: 'L920', device_on: true, brightness: 50, hue: 0, saturation: 100, color_temp: 0, color_temp_range: range }); return d; };
  assert.deepStrictEqual(T.plain(dev([9000, 9000]), '#ffffff'), { device_on: true, color_temp: 9000 }); assert.deepStrictEqual(T.plain(dev([2500, 6500]), '#ffffff'), { device_on: true, color_temp: 6500 });
  assert.ok(T.plain(dev([2500, 6500]), '#ffd9a8').color_temp < 3000, 'warm white where it can'); assert.ok(T.plain(dev([9000, 9000]), '#ffd9a8').saturation > 20, 'mixed where it can\'t');
  const no = T.plain(dev(), '#ffffff'); assert.ok(no.hue > 200 && no.hue < 230 && no.saturation > 5 && no.color_temp === 0); assert.deepStrictEqual(T.plain(dev([9000, 9000]), '#ff0000'), { device_on: true, hue: 0, saturation: 100, color_temp: 0 });
});
