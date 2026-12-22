'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { TabletCam } = require('../core/tabletcam');
const jpg = Buffer.from([0xff, 0xd8, 1, 2, 3]);
const make = (o) => { const said = []; const c = new TabletCam((m) => said.push(m), o); return { c, said }; };

test('tablet camera: starts, passes pictures on, and turns off when the viewer leaves', async () => {
  const { c, said } = make();
  const p = c.start();
  assert.strictEqual(said[0].on, true);
  assert.strictEqual(c.push('wrong', jpg), false);
  assert.strictEqual(c.push(said[0].key, Buffer.from('not a picture')), true);
  assert.strictEqual(c.now.frame, null);
  assert.strictEqual(c.push(said[0].key, jpg), true);
  const v = await p;
  assert.strictEqual((await c.next(v, 0)).seq, 1);
  assert.strictEqual(await c.next('someone else', 0), null);
  assert.strictEqual(await c.next(said[0].key, 0), null, 'the tablet\'s key, which every screen hears, does not show pictures');
  const waiting = c.next(v, 1);
  c.push(said[0].key, jpg);
  assert.strictEqual((await waiting).seq, 2);
  c.leave(v);
  assert.deepStrictEqual(said[1], { on: false });
  assert.strictEqual(c.push(said[0].key, jpg), false);
  assert.strictEqual(await c.next(v, 0), null);
});

test('tablet camera: talking goes both ways, only between the phone that asked and the tablet', async () => {
  const { c, said } = make({ waitMs: 200 });
  const p = c.start(), key = said[0].key; c.push(key, jpg); const v = await p, w = await c.start();
  const a = Buffer.from([1, 0]), b = Buffer.from([2, 0]);
  assert.strictEqual(c.sound(key, a), false, 'the microphone does nothing until Talk is on');
  assert.strictEqual(c.talk(v, true), null);
  assert.deepStrictEqual(said[1], { on: true, key, talk: true });
  assert.match(c.talk(w, true), /already talking/);
  assert.strictEqual(c.sound(w, a), false); assert.strictEqual(await c.hear(w, 0), null);
  const hearing = c.hear(key, 0); c.sound(v, a);
  assert.deepStrictEqual((await hearing).pcm, a);
  c.sound(key, b); c.sound(key, b);
  assert.deepStrictEqual((await c.hear(v, 1)).pcm, b);
  assert.strictEqual((await c.hear(v, 2)).pcm.length, 0);
  for (let i = 0; i < 40; i++) c.sound(v, Buffer.alloc(6400));
  assert.ok((await c.hear(key, 0)).pcm.length <= 64000);
  const waiting = c.hear(key, 99); c.leave(v);
  assert.strictEqual(await waiting, null); assert.strictEqual(said[said.length - 1].talk, false); assert.ok(c.now);
  c.leave(w); assert.strictEqual(c.now, null);
});

test('tablet camera: Stop on the tablet, no answer, nobody watching and the time limit all turn it off', async () => {
  const a = make(); const p = a.c.start(); a.c.refuse(a.said[0].key, 'No camera'); await assert.rejects(p, /No camera/);
  const b = make({ firstMs: 30 }); await assert.rejects(b.c.start(), /didn't answer/); assert.deepStrictEqual(b.said[1], { on: false });
  const d = make({ idleMs: 0 }); const q = d.c.start(); d.c.push(d.said[0].key, jpg); await q; await new Promise((r) => setTimeout(r, 5)); d.c._check(); assert.strictEqual(d.c.now, null);
  const e = make({ maxMs: 0 }); const r = e.c.start(); e.c.push(e.said[0].key, jpg); await r; await new Promise((x) => setTimeout(x, 5)); e.c._check(); assert.match(e.c.why, /five minutes/);
});
