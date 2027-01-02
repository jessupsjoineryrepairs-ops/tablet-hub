'use strict';
// The lights panel (public/live.js): the colours on a light's tile glide. "The colors don't glide along smoothly" (2 January 2027).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../public/effects.js'), A = require('../adapters/tapo-along'), read = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');

function panel(film, hz) { // one light on a panel that is open, on a screen with so many pictures a second
  let at = 1000, next = null; const seen = [], start = Date.now(), cls = new Set();
  const canvas = { getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (p) => seen.push({ at, px: Array.from(p.data) }) }) };
  const row = { isConnected: true, classList: { add: (c) => cls.add(c), remove: (...c) => c.forEach((x) => cls.delete(x)) }, getAttribute: () => 'a', querySelector: (q) => (q === '.lq-play' ? canvas : null) };
  const root = { querySelectorAll: () => [row], closest: () => ({ classList: { contains: () => false } }) };
  const d = { id: 'a', online: true, state: { on: true, effect: 'x', effects: [] } };
  const win = { HubEffects: E, HubUI: { state: { devices: { a: d } }, api: () => Promise.resolve({ film: film() }) } };
  const ctx = { window: win, document: { body: { classList: { contains: () => false } } }, performance: { now: () => at }, Date: { now: () => start + at }, requestAnimationFrame: (f) => { next = f; return 1; }, Path2D: class { moveTo() {} lineTo() {} closePath() {} }, Promise, Math, JSON, Object, Float32Array, console };
  vm.runInNewContext(read('glow.js'), ctx); vm.runInNewContext(read('live.js'), ctx);
  return { live: win.HubLive, root, seen, cls, run: async (ms) => { for (const end = at + ms; at < end;) { await null; at += 1000 / hz; const f = next; next = null; if (f) f(at); } } };
}
const steps = (seen) => seen.slice(1).map((x, i) => x.px.reduce((n, v, k) => n + Math.abs(v - seen[i].px[k]), 0) / x.px.length);

test('colours that run along a strip slide over its tile, as evenly on every screen, and a redraw of the panel doesn\'t make them jump', async () => {
  for (const hz of [60, 90, 120]) for (const id of ['tapo:lagoon', 'tapo:ripples']) {
    const p = panel(() => JSON.parse(JSON.stringify({ run: A.runOf(id) })), hz); p.live.mount(p.root); await p.run(1500); p.seen.length = 0; await p.run(3000);
    const gaps = p.seen.slice(1).map((x, i) => x.at - p.seen[i].at); assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1 && gaps[0] > 24 && gaps[0] < 42, hz + ': every time after as many pictures of the screen: ' + gaps.slice(0, 5));
    const all = steps(p.seen).sort((a, b) => a - b); assert.ok(all[0] > 0 && all[all.length - 1] < 2 * all[all.length >> 1], hz + ' ' + id + ': ' + all.map((v) => v.toFixed(2)));
    p.seen.length = 0; for (let i = 0; i < 5; i++) { p.live.fresh(); p.live.mount(p.root); await p.run(400); } // something about the light changed, and its film was asked for again
    assert.ok(Math.max(...steps(p.seen)) < 2.5 * all[all.length >> 1], hz + ' ' + id + ': no jump'); assert.ok(p.cls.has('live'));
  }
});

test('a light of one colour goes from one into the next without standing still and jumping', async () => {
  const p = panel(() => ({ one: [[[255, 0, 0], 3], [[0, 0, 255], 3]] }), 60); p.live.mount(p.root); await p.run(1000); p.seen.length = 0; await p.run(6000);
  assert.ok(Math.max(...steps(p.seen)) < 4, 'it took a whole colour in half a second: ' + Math.max(...steps(p.seen)));
});
