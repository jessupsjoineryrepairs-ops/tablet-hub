'use strict';
// How far behind a camera's live video is, for each way its pictures may come in (public/pace.js).
const test = require('node:test'), assert = require('node:assert');
const Pace = require('../public/pace.js');

// Fifteen pictures a second that arrive in one go every `burst` seconds, played from `late` seconds further behind than needed. -> how far behind after 40 s, and how often it stood still
function run(burst, late) {
  const all = Array.from({ length: 180 * 15 }, (_, i) => ({ t: (i + 1) / 15, at: Math.ceil((i / 15 + 1e-6) / burst) * burst })), p = new Pace(), behind = []; let i = 0, end = 0, at = null, last = 0, rate = 1, gaps = [], stood = 0, was = false;
  for (let n = 0; n < 170000; n += 20) {
    let got = false; while (i < all.length && all[i].at <= n / 1000) { end = all[i++].t; got = true; }
    if (got) { if (last) gaps.push({ t: n, v: (n - last) / 1000 }); last = n; gaps = gaps.filter((x) => n - x.t < 60000); }
    const gap = gaps.map((x) => x.v).sort((a, b) => b - a)[2] || 0;
    if (at == null) { if (end > gap + 0.6 + late) at = end - gap - 0.6 - late; continue; }
    if (end - at < 0.001) { if (!was && n > 40000) stood++; was = true; } else { was = false; at = Math.min(end, at + 0.02 * rate); }
    if (n % 120 === 0) rate = p.next(n, end - at, gap, false);
    if (n > 40000) behind.push(end - at + n / 1000 - last / 1000);
  }
  return { behind: behind.reduce((a, b) => a + b, 0) / behind.length, stood };
}
test('as close to now as the camera allows, however late it started, and it never stands still', () => {
  for (const [burst, most] of [[0.07, 0.8], [0.5, 1.2], [1, 1.7], [1.5, 2.2], [2, 2.75]]) for (const late of [0, 1.5, 3]) {
    const r = run(burst, late); assert.ok(r.behind <= most, burst + ' s, ' + late + ' late: ' + r.behind.toFixed(2) + ' s behind'); assert.strictEqual(r.stood, 0, burst + ' s, ' + late + ' late: stood still ' + r.stood + '×');
  }
});
test('too little in hand: a touch slower until there is enough again', () => {
  const p = new Pace(); let n = 0; const go = (lag, k) => { let r; for (let i = 0; i < k; i++) r = p.next(n += 120, lag, 1, false); return r; };
  assert.strictEqual(go(0.2, 5), 0.88); p.clear(); assert.strictEqual(go(0.7, 5), 0.94); assert.strictEqual(go(1.4, 5), 1); assert.strictEqual(go(2.2, 40), 1.12); assert.strictEqual(go(4.5, 40), 1.6); assert.strictEqual(go(1.3, 40), 1);
});
test('far behind: it skips to now, but not for what is only between two bursts', () => {
  for (const [lag, gap, far] of [[7, 4, true], [7, 0.1, true], [2.2, 0.1, true], [1.5, 0.1, false], [2.8, 1, false], [3, 1.5, false], [7, 6, true], [6, 6, false]]) assert.strictEqual(Pace.tooFar(lag, gap), far, lag + ' s behind, away ' + gap + ' s');
});

// Pictures that keep coming but stay away for half a second to two seconds every 20 s or so, as from an Arlo.
test('an Arlo that stutters: fewer stops than before, and still close to now', () => {
  let seed = 7; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647, all = []; let until = -1, next = 5;
  for (let i = 0; i < 12000; i++) { const t = (i + 1) / 20; if (t > next) { until = t + 0.5 + r() * 1.5; next = until + 8 + r() * 24; } all.push({ t, at: Math.max(until, t + 0.03 + r() * 0.08) }); }
  const play = (calm) => {
    const c = new Pace.Calm(), p = new Pace(); let gaps = [], i = 0, end = 0, at = null, last = 0, rate = 1, was = false, stops = 0, fastest = 1; const behind = [];
    const gap = () => gaps.map((x) => x.v).sort((a, b) => b - a)[2] || 0;
    for (let n = 0; n < 600000; n += 20) {
      let got = false; while (i < all.length && all[i].at <= n / 1000) { end = all[i++].t; got = true; }
      if (got) { if (last) { c.came(n, (n - last) / 1000); gaps.push({ t: n, v: (n - last) / 1000 }); gaps = gaps.filter((x) => n - x.t < 60000); } last = n; }
      if (at == null) { if (end > 1) at = end - 1; continue; }
      if (end - at < 0.001) { if (!was) stops++; was = true; } else { was = false; at = Math.min(end, at + 0.02 * rate); }
      if (n % 120 === 0) { rate = calm ? c.next(n, end - at) : p.next(n, end - at, gap(), false); fastest = Math.max(fastest, rate); }
      behind.push(end - at + (n - last) / 1000);
    }
    return { stops, fastest, behind: behind.reduce((a, b) => a + b, 0) / behind.length };
  };
  const before = play(false), now = play(true);
  assert.ok(now.stops * 2 < before.stops, now.stops + ' stops, before ' + before.stops); assert.ok(now.behind < 2.2, now.behind.toFixed(2) + ' s behind'); assert.ok(now.fastest <= 1.15);
});
test('Arlo ending a viewing is no reason to stay further behind', () => {
  const c = new Pace.Calm(); c.came(1000, 9); c.came(2000, 8); assert.strictEqual(c.want(), 0.6); c.came(3000, 4); c.came(4000, 4); assert.strictEqual(c.want(), 3); c.came(200000, 0.2); assert.ok(c.want() < 1);
});
