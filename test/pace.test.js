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
  for (const [lag, gap, far] of [[7, 4, true], [7, 0.1, true], [2.2, 0.1, true], [1.5, 0.1, false], [2.8, 1, false], [3, 1.5, false], [5, 6, true], [4.4, 6, false]]) assert.strictEqual(Pace.tooFar(lag, gap), far, lag + ' s behind, away ' + gap + ' s');
});

// Pictures that stay away for one to four seconds every 12 s or so, as from an Arlo on weak Wi-Fi.
test('an Arlo: whenever pictures come, what is shown is what is outside', () => {
  let seed = 7; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647, all = [], c = new Pace.Now(); let until = -1, next = 5;
  for (let i = 0; i < 6000; i++) { const t = (i + 1) / 20; if (t > next) { until = t + 1 + r() * 3; next = until + 5 + r() * 14; } all.push({ t, at: Math.max(until, t + 0.03 + r() * 0.08) }); }
  let i = 0, end = 0, at = null, last = 0, rate = 1; const lag = [];
  for (let n = 0; n < 300000; n += 20) {
    let got = false; while (i < all.length && all[i].at <= n / 1000) { end = all[i++].t; got = true; }
    if (got) { if (last) c.came(n, (n - last) / 1000); last = n; }
    if (at == null) { if (end > c.want()) at = end - c.want(); continue; }
    at = Math.min(end, at + 0.02 * rate);
    if (n % 120 === 0) { if (c.tooFar(end - at)) { at = end - c.want(); c.clear(); rate = 1; } else rate = c.next(n, end - at); if (n - last < 300) lag.push(n / 1000 - at); }
  }
  lag.sort((a, b) => a - b); assert.ok(lag[Math.floor(lag.length * 0.99)] < 2.1, 'at worst ' + lag[Math.floor(lag.length * 0.99)].toFixed(2)); assert.ok(lag[Math.floor(lag.length / 2)] < 1.3, 'mostly ' + lag[Math.floor(lag.length / 2)].toFixed(2));
});

// The quick player of the hub's tablet (public/camworker.js): when each picture is shown. -> how far behind the promptest way it is, and how evenly they come
function quick(cloud, lateOf, secs) {
  const c = new Pace.Soon(cloud), all = []; let last = 0, i = 0, off = null, shown = [], wait = []; for (let k = 0; k < secs * 15; k++) { const m = k / 15; last = Math.max(last, m + lateOf(m)); all.push({ m, at: last }); }
  for (let n = 0; n < secs; n += 0.004) { while (i < all.length && all[i].at <= n) { c.came(n, all[i].m); wait.push(all[i++].m); } off = c.move(n, false, wait.length ? wait[0] : null); let f = null; while (wait.length && off != null && wait[0] + off <= n + 0.002) f = wait.shift(); if (f != null) shown.push({ n, m: f }); }
  const lag = shown.filter((x) => x.n > 5).map((x) => x.n - x.m).sort((a, b) => a - b), gaps = shown.slice(1).map((x, k) => ({ n: x.n, v: x.n - shown[k].n })).filter((x) => x.n > 5), n = Math.round((secs - 5) * 15);
  return { half: lag[lag.length >> 1], worst: lag[Math.floor(lag.length * 0.999)], still: gaps.filter((x) => x.v > 0.2).length, left: n - lag.length, uneven: Math.sqrt(gaps.reduce((a, x) => a + (x.v - 1 / 15) ** 2, 0) / gaps.length) };
}
test('the quick player: as good as now on good Wi-Fi, short waits don\'t show, a long one is over at once', () => {
  let seed = 11; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  let q = quick(false, () => 0.02 + r() * 0.03, 40); assert.ok(q.half < 0.12 && q.still === 0 && q.left < 3 && q.uneven < 0.012, 'calm ' + JSON.stringify(q));
  q = quick(false, () => 0.02 + r() * 0.15, 40); assert.ok(q.half < 0.28 && q.still === 0 && q.left < 8 && q.uneven < 0.02, 'wobbly ' + JSON.stringify(q));
  q = quick(false, (m) => 0.03 + Math.max(0, m % 7 < 0.4 ? 0.4 - m % 7 : 0), 90); assert.ok(q.half < 0.55 && q.still <= 4 && q.left < 12, 'a wait of 0.4 s every 7 s, bridged once it is known ' + JSON.stringify(q));
  q = quick(true, (m) => 0.03 + Math.max(0, m % 15 < 2.5 ? 2.5 - m % 15 : 0), 90); assert.ok(q.half < 0.4, 'an Arlo that stays away: not behind for it ' + JSON.stringify(q));
});
test('the quick player: late pictures go by a little faster, no jump under a second; its clock never runs backwards', () => {
  const c = new Pace.Soon(false); let n = 0; for (; n < 3; n += 1 / 15) { c.came(n + 0.03, n); c.move(n + 0.03, false); }
  n -= 1 / 15; const off = c.off; c.off = off + 0.5; let was = c.off, steps = []; for (let k = 0; k < 120; k++) { n += 1 / 60; if (k % 4 === 0) c.came(n + 0.03, n); c.move(n + 0.03, false); steps.push(was - c.off); was = c.off; }
  assert.ok(Math.max(...steps) < 0.03, 'never more than two and a half times as fast'); assert.ok(Math.abs(c.off - off) < 0.03, 'caught up');
  c.off = off + 3; c.move(n + 0.05, false); assert.ok(c.off < off + 0.1, 'three seconds behind: at once');
});
