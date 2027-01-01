'use strict';
// A closing window shrinks away into what it was opened from (public/minimise.js).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { quad, matrix, goal } = require('../public/minimise'), read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const box = { left: 300, top: 60, width: 640, height: 600 }, put = (m, x, y) => { const w = m[3] * x + m[7] * y + m[15]; return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w, w]; };
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, a + ' ' + b);
test('it starts where the window is and ends in its goal, whichever way that lies', () => {
  for (const to of [{ x: 200, y: 700, w: 60 }, { x: 640, y: 10, w: 80 }, { x: 6, y: 400, w: 90 }, { x: 1198, y: 300, w: 40 }, { x: 620, y: 360, w: 50 }]) {
    const [a, , c] = quad(box, to, 0); near(a[0], 300); near(a[1], 60); near(c[0], 940); near(c[1], 660);
    const e = quad(box, to, 1), mid = (i) => e.reduce((s, p) => s + p[i], 0) / 4; near(mid(0), to.x); near(mid(1), to.y); assert.ok(Math.max(...e.map((p) => p[0])) - Math.min(...e.map((p) => p[0])) <= to.w + 0.01);
    for (let t = 0; t <= 1; t += 1 / 16) { const q = quad(box, to, t), m = matrix(640, 600, q); assert.ok(m.every(Number.isFinite)); [[0, 0], [640, 0], [640, 600], [0, 600]].forEach(([x, y], i) => { const p = put(m, x, y); near(p[0], q[i][0]); near(p[1], q[i][1]); assert.ok(p[2] > 0, 'never turned inside out'); }); }
  }
  const q = quad(box, { x: 200, y: 700, w: 60 }, 0.5); assert.ok(q[2][0] - q[3][0] < (q[1][0] - q[0][0]) * 0.75, 'the side nearest the goal is drawn in first');
});
test('on the way it goes evenly: from one worked-out moment to the next is never far, so the browser has nothing to make up in between', () => {
  const { STEPS } = require('../public/minimise'), to = { x: 300, y: 850, w: 60 }; let most = 0;
  for (let i = 1; i <= STEPS; i++) { const a = quad(box, to, (i - 1) / STEPS), b = quad(box, to, i / STEPS); a.forEach((p, k) => { most = Math.max(most, Math.hypot(p[0] - b[k][0], p[1] - b[k][1])); }); }
  assert.ok(most < 18, 'at most ' + most.toFixed(1)); 
  const moves = read('minimise.js').match(/frames\.push\(\{(.*)\}\);/)[1]; assert.ok(/transform: /.test(moves) && /opacity: /.test(moves) && !/(?:transformOrigin|filter|background\w*|width|height): /.test(moves), 'only what the graphics chip moves by itself'); assert.ok(!/backgroundColor/.test(read('minimise.js')), 'and nothing is painted on the way');
});
test('nothing to go back to: the bottom edge; something off the screen: the edge nearest to it', () => {
  assert.deepStrictEqual(goal(null, 1200, 750), { x: 600, y: 744, w: 90 }); const g = goal({ left: 100, top: 2000, width: 76, height: 76 }, 1200, 750); assert.ok(g.y === 744 && g.x === 138);
});
test('a window is closed at once: only its picture stays, taps go through it, and less motion means none', () => {
  const js = read('minimise.js'), css = read('style.css'); assert.match(js, /prefers-reduced-motion: reduce/); assert.match(css, /\[data-away\], \[data-away\] \* \{ pointer-events: none !important; \}/); assert.ok(read('index.html').includes('src="minimise.js"'));
});
test('only windows shrink away: the pages you swipe between slide, home from the cameras just like the others', () => {
  const js = read('minimise.js'), css = read('style.css');
  assert.match(js, /\n  wins\.forEach\(function \(w\) \{ seen\.observe\(w,/); assert.ok(!/pages\b[^\n]*seen\.observe/.test(js), 'the pages are not watched');
  assert.ok(!/\.page\[data-away\]/.test(css) && !/#pg-home\.slide-in/.test(css), 'the home page slides in too'); assert.match(css, /\.page\.slide-in-l \{ animation: inL/);
});
test('the PIN pad wears the neon look, in colours that go along with the theme', () => {
  assert.match(read('index.html'), /class="sheet-card pin-card neon"/); const css = read('style.css'), bit = css.slice(css.indexOf('/* The PIN pad: the same'), css.indexOf('/* A window on its way out')), out = require('../public/looks').tint(bit, 'forest');
  for (const c of ['139,124,255', '185,176,255', '109,94,240', '#8b7cff', '#cfc8ff', '#8f7fff', '#5b4de0']) assert.ok(bit.includes(c) && !out.includes(c), c);
});
