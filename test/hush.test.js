'use strict';
// "Can the hub have no sounds from 10.00 till 8.00am" (2 January 2027): public/hush.js, and that the screens and the hub ask it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('../public/hush.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), at = (h, m, s) => new Date(2027, 0, 3, h, m, s || 0);
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };

test('silent from 10 PM to 8 AM to the minute, across midnight, whatever it is that comes up', () => {
  for (const [h, m, s, want] of [[21, 59, 59, false], [22, 0, 0, true], [23, 59, 59, true], [0, 0, 0, true], [2, 0, 0, true], [7, 59, 59, true], [8, 0, 0, false], [12, 0, 0, false]]) {
    for (const what of ['card', 'announce', 'plan', 'bell', 'something new', undefined]) assert.strictEqual(H.silent(what, at(h, m, s)), want, what + ' at ' + h + ':' + m);
    for (const what of ['reminder', 'asked']) assert.strictEqual(H.silent(what, at(h, m, s)), false, what);
  }
});

test('on a screen: what comes up makes no sound in those hours, also with other hours for night mode; Nova\'s beep and a volume slider do', () => {
  const src = read('public/app.js'), made = (now, kind, what, skew) => {
    let n = 0; const node = { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, frequency: { setValueAtTime() {} }, start() { n++; }, stop() {} }, Clock = class extends Date { constructor(t) { super(t); } static now() { return +now; } };
    const window = { AudioContext: class { constructor() { this.state = 'running'; this.currentTime = 0; } createOscillator() { return node; } createGain() { return node; } } };
    new Function('HubHush', 'Date', 'state', 'window', 'loud', 'volNow', 'volHold', cut(src, '  function hushed(what)', '\n  // The colour theme') + cut(src, '  function chirp(kind', '  function voiceReply') + 'return chirp;')(H, Clock, { skew: skew || 0, settings: { dimStart: '23:30', dimEnd: '06:00' } }, window, () => 1, () => null, () => {})(kind, what); return n;
  };
  assert.deepStrictEqual([at(21, 59), at(22, 0), at(2, 0), at(7, 59), at(8, 0)].map((t) => made(t, 'message')), [1, 0, 0, 0, 1]);
  assert.strictEqual(made(at(2, 0)), 1, 'Nova'); assert.strictEqual(made(at(2, 0), 'message', 'asked'), 1); assert.strictEqual(made(at(2, 0), 'message', 'reminder'), 1);
  assert.strictEqual(made(at(21, 10), 'message', undefined, 3600000), 0, 'this screen\'s clock is an hour slow: it\'s the hub\'s that counts');
  const roof = cut(src, '  function roofPlay(', '  function rainCard('); assert.strictEqual(roof.split("hushed('card')").length, 3, 'rain on the roof asks when it wants to begin, and once more when it is loaded');
});

const atTheHub = (now, run) => { // the hub's own part of server.js, with everything round it pretended
  const src = read('server.js'), did = [], Clock = class extends Date { constructor(...a) { super(...(a.length ? a : [+now])); } static now() { return +now; } };
  const env = { Date: Clock, require: (f) => (f === './public/hush' ? H : require(f)), store: { load: () => ({ settings: { chimeVolume: 0.8 } }), save() {} }, registry: { get: () => null }, live: {}, adapters: { nanoleaf: { flash: async () => { throw new Error('off'); } } }, console: { log() {}, warn() {} }, setTimeout: (f) => f(),
    lookout: { night: () => env.dark, light: () => ({}), d: { name: 'truck' }, note: (t) => did.push('note: ' + t) }, broadcast: (n, d) => did.push(n + (d.quiet ? ' quiet' : '')), wallSay: () => { did.push('said'); return true; }, hubSound: { doorbell: async () => { did.push('chime'); return true; } } };
  const fns = new Function(...Object.keys(env), cut(src, 'const hushed = ', 'for (const name of Object.keys(adapters))') + cut(src, 'async function truckAlarm', "lookout.on('seen'") + 'return { ring, truckAlarm, BELL };')(...Object.keys(env).map((k) => env[k]));
  return run(fns, did, env);
};
test('at the hub: the doorbell shows without a chime, and nothing is said about a truck; a test of them does sound', async () => {
  for (const [t, quiet] of [[at(21, 59), false], [at(22, 0), true], [at(2, 0), true], [at(7, 59), true], [at(8, 0), false]]) await atTheHub(t, async (f, did, env) => {
    f.ring('x'); assert.deepStrictEqual(did.splice(0), quiet ? ['doorbell quiet'] : ['doorbell', 'chime']); f.ring('x', true); assert.deepStrictEqual(did.splice(0), ['doorbell', 'chime']);
    const s = { at: +t, name: 'Front', sure: 'yes' }; env.dark = false; await f.truckAlarm(s); assert.deepStrictEqual(did.splice(0), quiet ? ['lookout'] : ['lookout', 'said']); await f.truckAlarm(s, 'card'); assert.deepStrictEqual(did.splice(0), ['lookout', 'said']);
    env.dark = true; await f.truckAlarm(s); const l = did.splice(0); assert.strictEqual(l.includes('said'), !quiet, 'the lights would not flash'); assert.match(l.join(), quiet ? /no sound from 10 PM to 8 AM/ : /said it aloud/);
  });
});
