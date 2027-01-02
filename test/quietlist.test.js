'use strict';
// While the lights panel is open the rest of the page waits, so its colours glide by undisturbed: what the wall tablet said held it up was the page behind and the hand gesture (2 January 2027).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm'), read = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');

test('the hand gesture waits while the panel is open, and is there again when it closes', async () => {
  let open = false, asked = 0, shots = 0, every = null, later = [], stopped = 0; const worker = { postMessage(m) { if (m.pic) shots++; }, terminate() {} };
  const track = { stop() { stopped++; }, readyState: 'live' }, stream = { getTracks: () => [track], getVideoTracks: () => [track] }, doc = { hidden: false, addEventListener() {}, createElement: () => ({ videoWidth: 640, play: () => Promise.resolve() }) };
  let plays = true;
  const U = { $: () => null, state: {}, onTablet: () => true, camBusy: () => false, lightsOpen: () => open, musicVolume: () => { asked++; return 40; }, frontCam: () => Promise.resolve(stream) }, win = { HubUI: U, HubMedia: { hears: () => true, onTablet: () => plays }, addEventListener() {} };
  const ctx = { window: win, HubMedia: win.HubMedia, document: doc, localStorage: { getItem: (k) => (k === 'hubHand' ? '1' : null), setItem() {} }, Worker: function () { return worker; }, createImageBitmap: () => Promise.resolve({ close() {} }), setInterval: (f) => { every = f; }, setTimeout: (f, ms) => { later.push([f, ms || 0]); return later.length; }, clearTimeout() {}, requestAnimationFrame() {}, performance, console, Promise, Date: class extends Date { static now() { return ctx.t; } }, t: 1e12 };
  vm.runInNewContext(read('hands.js'), ctx);
  const go = async (n) => { for (let i = 0; i < n; i++) { ctx.t += 300; every(); await new Promise((r) => setImmediate(r)); const l = later; later = []; l.forEach((x) => x[0]()); await new Promise((r) => setImmediate(r)); if (shots !== go.was) { go.was = shots; worker.onmessage({ data: { did: 'still', wait: 30 } }); } } };
  await go(2); worker.onmessage({ data: { ready: true } }); await go(10); assert.ok(shots > 3, 'it looks while music plays');
  open = true; await go(1); const n = shots, a = asked; await go(20); assert.strictEqual(shots, n, 'no looks while the panel is open'); assert.ok(asked - a <= 4, 'and the tablet is hardly asked anything: ' + (asked - a)); assert.strictEqual(stopped, 0);
  open = false; await go(5); assert.ok(shots > n, 'closed: it looks again');
  open = true; plays = false; await go(60); assert.ok(stopped, 'the music stopped: the camera goes off all the same');
});
test('what a device says draws only the panel while that is open, and the page behind as soon as it closes', async () => {
  const src = read('app.js'), a = src.indexOf('  var behind = false;'), b = src.indexOf('  function on(es, name, fn)'); assert.ok(a > 0 && b > a);
  let hid = true; const did = [], ctx = { $: () => ({ classList: { contains: () => hid } }), state: {}, finger: 0, renderQueued: false, lqRender: () => did.push('panel'), render: () => did.push('page'), renderSheet: () => did.push('sheet'), setTimeout: (f) => f(), Date };
  vm.runInNewContext(src.slice(a, b) + ';this.q = queueRender; this.c = catchUp;', ctx);
  ctx.q(); hid = false; ctx.q(); ctx.q(); assert.deepStrictEqual(did, ['page', 'panel', 'panel']); hid = true; ctx.c(); ctx.c(); assert.deepStrictEqual(did, ['page', 'panel', 'panel', 'page']);
  assert.match(src, /function closeLights\(\) \{.*catchUp\(\); \}/);
});
