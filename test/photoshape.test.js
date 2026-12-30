'use strict';
// Photos in the note shapes: everybody's head is inside, whatever the shape and wherever they stand (public/photoshape.js), and the tablet's own head finder (public/face).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const P = require('../public/photoshape'), SH = require('../public/noteshapes'), F = require('../public/face/worker');
// Is this point (the shape is 1 wide) inside the outline itself, not only inside the sums?
function outline(o) { const b = o.box.split(' ').map(Number), pts = o.d.slice(1, -1).split('L').map((p) => p.split(' ').map(Number)).map((p) => [(p[0] - b[0]) / b[2], (p[1] - b[1]) / b[2]]); return (x, y) => { let c = false; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; if ((p[1] > y) !== (q[1] > y) && x < p[0] + (y - p[1]) / (q[1] - p[1]) * (q[0] - p[0])) c = !c; }); return c; }; }
const GROUPS = { one: [[0.35, 0.2, 0.2, 0.36]], 'one at the edge': [[0.02, 0.1, 0.18, 0.32]], 'one far away': [[0.6, 0.4, 0.05, 0.09]], 'one very near': [[0.2, 0.02, 0.55, 0.95]], two: [[0.2, 0.3, 0.2, 0.36], [0.5, 0.35, 0.18, 0.32]], 'far apart': [[0.02, 0.2, 0.18, 0.34], [0.8, 0.3, 0.17, 0.33]], 'tall and small': [[0.3, 0.02, 0.17, 0.3], [0.5, 0.62, 0.15, 0.28]],
  five: [[0.05, 0.3, 0.15, 0.27], [0.24, 0.2, 0.15, 0.27], [0.43, 0.32, 0.14, 0.26], [0.61, 0.2, 0.15, 0.27], [0.8, 0.33, 0.15, 0.27]] };
test('every head is inside every shape, above the words', () => {
  for (const kind of SH.ids) for (const q of [4 / 3, 16 / 9, 3 / 4]) for (const g of Object.keys(GROUPS)) {
    const o = SH.all[kind], H = 1 / o.ratio, heads = GROUPS[g].map((h) => [h[0], h[1], h[2], h[2] * q * 1.3]), p = P.place(kind, q, heads), inn = outline(o), at = [kind, q.toFixed(2), g].join(' ');
    for (const h of heads) for (let i = 0; i < 24; i++) { const x = p.x + (h[0] + h[2] / 2 + Math.cos(i * Math.PI / 12) * h[2] / 2) * p.z, y = p.y + (h[1] + h[3] / 2 + Math.sin(i * Math.PI / 12) * h[3] / 2) * p.z / q; assert.ok(inn(x, y) && y < H * (1 - P.foot(kind)), at); }
    if (!p.bare) assert.ok(p.x <= 1e-6 && p.y <= 1e-6 && p.x + p.z >= 1 - 1e-6 && p.y + p.z / q >= H - 1e-6, at + ': no empty corner'); if (g === 'one' || (g === 'two' && q < 1.4)) assert.ok(!p.bare, at);
    if (g === 'one') assert.ok(heads[0][3] * p.z / q > 0.3 * H, at + ': not lost in it');
  }
});
test('nobody found: the middle of the photo, over all of the shape', () => {
  for (const kind of SH.ids) for (const q of [4 / 3, 3 / 4]) for (const l of [[], null]) { const p = P.place(kind, q, l); assert.ok(!p.bare && p.x <= 1e-6 && p.y <= 1e-6 && p.x + p.z >= 0.999 && p.y + p.z / q >= 1 / SH.all[kind].ratio - 0.001, kind + q + JSON.stringify(p)); }
});
test('the head finder starts from its files, sees nobody in an empty picture, and keeps one of each', async () => {
  const b = fs.readFileSync(path.join(__dirname, '../public/face/net.bin')); await F.setUp(fs.readFileSync(path.join(__dirname, '../public/hand/hand.wasm')), b.buffer.slice(b.byteOffset, b.byteOffset + b.length), 960 * 960);
  const dots = new Uint8Array(320 * 240 * 4); for (let i = 0; i < dots.length; i++) dots[i] = i % 4 === 3 ? 255 : 90 + (i >> 6) % 60; assert.deepStrictEqual(F.look({ w: 320, h: 240, dots }), []);
  assert.strictEqual(F.thin([[10, 10, 50, 50, 0.7], [12, 11, 52, 50, 0.9], [100, 10, 40, 40, 0.8]]).length, 2);
  assert.strictEqual(F.heads([[10, 10, 50, 50, 0.9], [100, 10, 40, 40, 0.8], [200, 10, 12, 12, 0.9]], 320, 240).length, 2, 'not the little face on the wall');
  assert.ok(F.squares(960, 720).length < 24);
});
