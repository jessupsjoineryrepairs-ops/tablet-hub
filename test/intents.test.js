'use strict';
// The built-in voice assistant's phrase understanding, against a made-up home.
const test = require('node:test');
const assert = require('node:assert');
const { parse, normalise, vocabulary, splitItems } = require('../core/intents');

const home = {
  now: new Date(2026, 11, 14, 10, 0), // Monday 14 Dec 2026
  rooms: ['Living room', 'Kitchen', 'Bedroom', 'Outside'],
  devices: [
    { id: 'tw', name: 'Christmas tree', brand: 'Twinkly', kind: 'light', room: 'Living room', caps: ['onoff', 'brightness', 'color', 'effects'], state: { on: false, effects: [{ id: 'movie:1', name: 'Rainbow' }, { id: 'movie:2', name: 'Snow fall' }, { id: 'effect:0', name: 'Built-in effect 1' }] } },
    { id: 'nl', name: 'Shapes', brand: 'Nanoleaf', kind: 'light', room: 'Living room', caps: ['onoff', 'brightness', 'color', 'effects'], state: { effects: [{ id: 'Northern Lights', name: 'Northern Lights' }, { id: 'Sunset', name: 'Sunset' }] } },
    { id: 'lamp', name: 'Lounge lamp', brand: 'TP-Link Tapo', kind: 'light', room: 'Living room', caps: ['onoff', 'brightness', 'color'], state: {} },
    { id: 'kit', name: 'Kitchen downlights', brand: 'TP-Link Tapo', kind: 'light', room: 'Kitchen', caps: ['onoff', 'brightness'], state: {} },
    { id: 'bed', name: 'Bedside lamp', brand: 'TP-Link Tapo', kind: 'light', room: 'Bedroom', caps: ['onoff', 'brightness', 'color'], state: {} },
    { id: 'porch', name: 'Porch light', brand: 'TP-Link Tapo', kind: 'plug', room: 'Outside', caps: ['onoff'], state: {} },
    { id: 'hp', name: 'Heat pump', brand: 'Sensibo', kind: 'climate', room: 'Living room', caps: ['onoff', 'climate'], state: { targetTemperature: 20 }, info: { modes: { heat: {}, cool: {}, fan: {} } } },
    { id: 'sonos', name: 'Kitchen speaker', brand: 'Sonos', kind: 'speaker', room: 'Kitchen', caps: ['playpause', 'volume', 'next'], state: {} },
    { id: 'tv', name: 'Samsung TV', brand: 'Samsung TV', kind: 'tv', room: 'Living room', caps: ['onoff', 'remote'], state: {}, info: { keys: ['KEY_POWER', 'KEY_VOLUP', 'KEY_VOLDOWN', 'KEY_MUTE', 'KEY_CHUP', 'KEY_CHDOWN', 'KEY_PLAY', 'KEY_PAUSE'] } },
    { id: 'kids', name: 'Kids', brand: 'eero', kind: 'internet', caps: ['onoff'], state: {} },
    { id: 'arlo', name: 'Arlo home', brand: 'Arlo', kind: 'security', caps: ['mode'], info: { modes: { mode0: 'Disarmed', mode1: 'Armed' } }, state: {} },
  ],
  scenes: [{ id: 'mn', name: 'Movie night' }, { id: 'bt', name: 'Bedtime' }],
  aliases: [{ name: 'big light', target: 'device:lamp' }],
};

const CASES = [
  ["turn on the lounge lights", {"intent": "power", "on": true, "targets": ["tw", "nl", "lamp"]}],
  ["lounge lights off", {"intent": "power", "on": false, "targets": ["tw", "nl", "lamp"]}],
  ["turn off all the lights", {"intent": "power", "on": false, "targets": ["tw", "nl", "lamp", "kit", "bed", "porch"]}],
  ["turn on the lounge lamp", {"intent": "power", "targets": ["lamp"]}],
  ["turn on the loung lamp", {"intent": "power", "targets": ["lamp"]}],
  ["turn on the big light", {"intent": "power", "targets": ["lamp"]}],
  ["switch off everything outside", {"intent": "power", "on": false, "targets": ["porch"]}],
  ["porch light", {"intent": "power", "on": "toggle", "targets": ["porch"]}],
  ["Turn ON the TV.", {"intent": "power", "on": true, "targets": ["tv"]}],
  ["twinkly rainbow", {"intent": "device", "steps": [{"id": "tw", "action": "effect", "value": "movie:1"}]}],
  ["set the christmas tree to snow fall", {"intent": "device", "steps": [{"id": "tw", "action": "effect", "value": "movie:2"}]}],
  ["nano leaf northern lights", {"intent": "device", "steps": [{"id": "nl", "action": "effect", "value": "Northern Lights"}]}],
  ["christmas tree effect two", {"intent": "device", "steps": [{"id": "tw", "action": "effect", "value": "movie:2"}]}],
  ["make the bedside lamp red", {"intent": "colour", "targets": ["bed"], "color": "#ff0000"}],
  ["lounge lamp warm white", {"intent": "colour", "targets": ["lamp"], "colourName": "warm white"}],
  ["dim the lounge to thirty", {"intent": "brightness", "value": 30, "targets": ["tw", "nl", "lamp"]}],
  ["kitchen lights fifty percent", {"intent": "brightness", "value": 50, "targets": ["kit"]}],
  ["brighter in the kitchen", {"intent": "brightness", "delta": 20, "targets": ["kit"]}],
  ["heat pump to twenty one", {"intent": "climate", "id": "hp", "change": {"targetTemperature": 21}}],
  ["set the heat pump to twenty one and a half", {"intent": "climate", "change": {"targetTemperature": 21.5}}],
  ["heat pump twenty two degrees heat", {"intent": "climate", "change": {"targetTemperature": 22, "mode": "heat"}}],
  ["heat pump warmer", {"intent": "climate", "change": {"delta": 1}}],
  ["make it warmer", {"intent": "climate", "change": {"delta": 1}}],
  ["heat pump on", {"intent": "climate", "change": {"on": true}}],
  ["heat pump to cool", {"intent": "climate", "change": {"mode": "cool"}}],
  ["heat pump fan to low", {"intent": "climate", "change": {"fanLevel": "low"}}],
  ["turn the heat pump off", {"intent": "device", "steps": [{"id": "hp", "action": "power", "value": false}]}],
  ["turn the heat pump off in an hour", {"intent": "later", "minutes": 60, "on": false, "targets": ["hp"]}],
  ["turn off the porch light in twenty minutes", {"intent": "later", "minutes": 20, "targets": ["porch"]}],
  ["turn off the porch light in an hour and twenty minutes", {"intent": "later", "minutes": 80, "targets": ["porch"]}],
  ["turn off the porch light in a minute", {"intent": "later", "minutes": 1, "targets": ["porch"]}],
  ["turn on the lounge lights for half an hour", {"intent": "power", "on": true, "forSeconds": 1800, "targets": ["tw", "nl", "lamp"]}],
  ["turn on the lounge lamp and the porch light for half an hour", {"intent": "power", "on": true, "forSeconds": 1800, "targets": ["lamp", "porch"]}],
  ["block the kids for half an hour", {"intent": "internet", "on": false, "forSeconds": 1800, "targets": ["kids"]}],
  ["block the kids for one and a half hours", {"intent": "internet", "on": false, "forSeconds": 5400, "targets": ["kids"]}],
  ["give the kids another half an hour", {"intent": "internet", "on": true, "forSeconds": 1800, "targets": ["kids"]}],
  ["give the kids another hour and a half", {"intent": "internet", "on": true, "forSeconds": 5400, "targets": ["kids"]}],
  ["set a timer for one and a half hours", {"intent": "timer_set", "seconds": 5400}],
  ["set a timer for two and a half minutes", {"intent": "timer_set", "seconds": 150}],
  ["set a timer for a quarter of an hour", {"intent": "timer_set", "seconds": 900}],
  ["run movie night", {"intent": "scene", "sceneId": "mn"}],
  ["movie night", {"intent": "scene", "sceneId": "mn"}],
  ["start the bedtime scene", {"intent": "scene", "sceneId": "bt"}],
  ["add milk and eggs to the shopping list", {"intent": "shop_add", "items": ["Milk", "Eggs"]}],
  ["add milk", {"intent": "shop_add", "items": ["Milk"]}],
  ["we need bread", {"intent": "shop_add", "items": ["Bread"]}],
  ["bananas to the grocery list", {"intent": "shop_add", "items": ["Bananas"]}],
  ["tick off milk", {"intent": "shop_tick", "items": ["Milk"]}],
  ["i got the milk", {"intent": "shop_tick", "items": ["Milk"]}],
  ["remove eggs from the shopping list", {"intent": "shop_remove", "items": ["Eggs"]}],
  ["what's on the shopping list", {"intent": "shop_list"}],
  ["what's on tomorrow", {"intent": "calendar_list", "from": "2026-12-15", "to": "2026-12-15"}],
  ["what have we got on friday", {"intent": "calendar_list", "from": "2026-12-18"}],
  ["whats on this weekend", {"intent": "calendar_list", "from": "2026-12-19", "to": "2026-12-20"}],
  ["add dentist on friday at three", {"intent": "calendar_add", "title": "Dentist", "date": "2026-12-18", "start": "15:00"}],
  ["put soccer on the twentieth at nine", {"intent": "calendar_add", "title": "Soccer", "date": "2026-12-20", "start": "09:00"}],
  ["add haircut tomorrow at half past four", {"intent": "calendar_add", "title": "Haircut", "date": "2026-12-15", "start": "16:30"}],
  ["add school trip on the third of january", {"intent": "calendar_add", "title": "School trip", "date": "2027-01-03", "start": null}],
  ["pause the internet for the kids", {"intent": "internet", "on": false, "targets": ["kids"]}],
  ["resume the internet for kids", {"intent": "internet", "on": true, "targets": ["kids"]}],
  ["kitchen speaker volume up", {"intent": "volume", "delta": 10, "targets": ["sonos"]}],
  ["turn it up", {"intent": "volume", "delta": 10}],
  ["kitchen speaker volume thirty", {"intent": "volume", "value": 30}],
  ["pause the music", {"intent": "device", "steps": [{"id": "sonos", "action": "pause"}]}],
  ["outside lights on", {"intent": "power", "on": true, "targets": ["porch"]}],
  ["make the kitchen warm white", {"intent": "unknown", "reason": "no_colour"}],
  ["make the lounge warm white", {"intent": "colour", "targets": ["tw", "nl", "lamp"]}],
  ["pause the tv", {"intent": "device", "steps": [{"id": "tv", "action": "key", "value": "KEY_PAUSE"}]}],
  ["turn the telly down", {"intent": "device", "steps": [{"id": "tv", "action": "key", "value": "KEY_VOLDOWN"}, {"id": "tv", "action": "key", "value": "KEY_VOLDOWN"}, {"id": "tv", "action": "key", "value": "KEY_VOLDOWN"}]}],
  ["turn off the tv", {"intent": "power", "on": false, "targets": ["tv"]}],
  ["is the porch light on", {"intent": "status_device", "targets": ["porch"]}],
  ["whats the temperature outside", {"intent": "status_temp", "where": "outside"}],
  ["disarm the cameras", {"intent": "device", "steps": [{"id": "arlo", "action": "mode", "value": "mode0"}]}],
  ["what can i say", {"intent": "help"}],
  ["what time is it", {"intent": "time"}],
  ["turn on the kitchen fan", {"intent": "unknown", "missing": null}],
  ["blah blah", {"intent": "unknown"}],
];

for (const [phrase, want] of CASES) {
  test('understands: ' + phrase, () => {
    const got = parse(phrase, home);
    for (const k of Object.keys(want)) assert.deepStrictEqual(got[k], want[k], phrase + ' -> ' + JSON.stringify(got));
  });
}

test('spoken numbers become digits', () => {
  assert.strictEqual(normalise('set it to twenty one point five degrees'), 'set it to 21.5 degrees');
  assert.strictEqual(normalise('fifty per cent'), '50%');
  assert.strictEqual(normalise('the twenty first'), 'the 21th');
  assert.strictEqual(normalise('a hundred percent'), '100%');
});

test('shopping items are split on and / commas', () => {
  assert.deepStrictEqual(splitItems('milk, eggs and some bread'), ['Milk', 'Eggs', 'Bread']);
});

test('the listening vocabulary includes the home\'s own names', () => {
  const v = vocabulary(home);
  for (const w of ['christmas', 'tree', 'nanoleaf', 'movie', 'night', 'rainbow', 'milk', 'twenty']) assert.ok(v.includes(w), w);
});
