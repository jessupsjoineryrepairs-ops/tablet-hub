'use strict';
// The sounds of a finished timer (core/tunes.js, core/hubsound.js), and how timers look (app.js, style.css).
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
process.env.HUB_DATA_DIR = process.env.HUB_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'hub-chimes-'));
const tunes = require('../core/tunes'), chimes = require('../core/chimes'), sound = require('../core/hubsound'), store = require('../core/store'), looks = require('../public/looks');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');

test('ten chimes: each its own, about as loud as the others, starting at once and over before it is played again', () => {
  assert.strictEqual(new Set(tunes.NAMES).size, 10); const all = tunes.NAMES.map((n, i) => tunes.tune(i)), loud = [];
  all.forEach((b, i) => {
    const top = b.reduce((a, v) => Math.max(a, Math.abs(v)), 0), first = b.findIndex((v) => Math.abs(v) > 0.05);
    assert.ok(b.every(Number.isFinite) && top > 0.25 && top <= 0.93, tunes.NAMES[i] + ' ' + top); assert.ok(first >= 0 && first < tunes.RATE * 0.15, tunes.NAMES[i]); assert.ok(b.length / tunes.RATE <= 5.1 && Math.abs(b[b.length - 1]) < 0.001);
    loud.push(10 * Math.log10(b.reduce((a, v) => a + v * v, 0) / b.length));
  });
  assert.ok(Math.max(...loud) - Math.min(...loud) < 9, loud.map((v) => v.toFixed(1)).join(' '));
  // When it gets loud and when it doesn't, a tenth of a second at a time, and how high it is: no two have both alike.
  const shape = all.map((b) => { const out = []; for (let k = 0; k < 48; k++) { let e = 0, z = 0; const n = Math.floor(tunes.RATE / 10); for (let j = k * n + 1; j < (k + 1) * n; j++) { e += b[j] * b[j]; if (b[j] * b[j - 1] < 0) z++; } out.push(Math.sqrt(e / n) * 4, z / n * 2); } return out; });
  for (let i = 0; i < 10; i++) for (let j = 0; j < i; j++) assert.ok(shape[i].reduce((a, v, k) => a + Math.abs(v - shape[j][k]), 0) / 96 > 0.05, tunes.NAMES[i] + ' and ' + tunes.NAMES[j]);
});

test('they take turns, and go on from there after a restart', () => {
  const got = []; for (let i = 0; i < 12; i++) { const c = sound.pick(); got.push(c.i); assert.strictEqual(c.kind, 't'); assert.deepStrictEqual(sound.last(), c); }
  assert.deepStrictEqual(got, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1]);
  store.flush(); store.reload(); assert.strictEqual(sound.pick().i, 2);
  for (const odd of [undefined, null, 'x', -1, 10, 99]) { store.load().chimeNext = odd; assert.strictEqual(sound.pick().i, 0); }
});

test('the doorbell sounds exactly as it always did, and nothing Christmassy is left', () => {
  const d = chimes.wav('d', 0); let sum = 0; for (let i = 44; i < d.length; i += 2) sum += Math.abs(d.readInt16LE(i));
  assert.strictEqual(d.length, 564524); assert.ok(Math.abs(sum / 618771030 - 1) < 1e-4, String(sum)); // measured before the timers got their own sounds (30 December 2026)
  for (const k of ['x', 'p']) assert.strictEqual(chimes.wav(k, 0), null); assert.strictEqual(chimes.wav('t', 10), null); assert.strictEqual(chimes.wav('d', 1), null);
  assert.strictEqual(chimes.wav('t', 3).toString('latin1', 0, 4), 'RIFF');
});

test('timers: every colour goes along with the theme', () => {
  const css = read('style.css'), at = css.indexOf('/* ---------- Timers:'); assert.ok(at > 0); assert.strictEqual(css.split('.timer-full {').length, 2, 'one place for how it looks');
  const bit = looks.tint(css.slice(at), 'forest'); for (const c of ['139,124,255', '185,176,255', '109,94,240', '207,200,255', '#8b7cff', '#6d5ef0', '#cfc8ff', '#5b4de0', '#8f7fff', '#b9b0ff']) assert.ok(!bit.includes(c), c);
  const app = read('app.js'), js = app.slice(app.indexOf('function timerRingHtml'), app.indexOf('function timerTap')); assert.doesNotMatch(js, /#[0-9a-f]{6}/i, 'no colour of its own');
});
