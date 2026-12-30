'use strict';
// The ten sounds a finished timer can make, one after the other (hubsound.js keeps whose turn it is). Made here from plain waves: no recordings, no known
// tunes, nothing Christmassy, and none that goes "ding dong" like the doorbell. Each has its own instrument and its own rhythm, starts at once,
// and is over within five seconds, because it is played again and again until somebody presses Stop.
const RATE = 22050, SECONDS = 4.9, TAU = 2 * Math.PI;
const hz = (note) => 440 * Math.pow(2, (note - 69) / 12);

// One note. parts: [times the pitch, how loud, how long compared with the note]; attack in seconds; to: the pitch it slides to (in `slide` seconds);
// wobble: [times a second, how far] for a voice that trembles.
function note(buf, f, at, len, vol, parts, o = {}) {
  const from = Math.round(at * RATE), attack = Math.max(1, (o.attack || 0.004) * RATE);
  for (const [mul, amp, share] of parts) {
    if (f * mul > RATE * 0.45) continue;
    const n = Math.min(buf.length - from, Math.round(len * share * RATE)), fall = Math.log(0.001) / (len * share * RATE), slide = (o.slide || len) * RATE; let ph = 0;
    for (let i = 0; i < n; i++) {
      const k = o.to ? Math.pow(o.to / f, Math.min(1, i / slide)) : 1, w = o.wobble ? 1 + o.wobble[1] * Math.sin(TAU * o.wobble[0] * i / RATE) : 1;
      ph += TAU * f * mul * k * w / RATE;
      const env = (o.hold ? Math.min(1, (n - i) / (0.02 * RATE)) : Math.exp(fall * i) * Math.min(1, (n - i) / 200)) * Math.min(1, i / attack);
      buf[from + i] += Math.sin(ph) * env * vol * amp;
    }
  }
}
const WOOD = [[1, 1, 1], [3.93, 0.4, 0.3], [9.2, 0.12, 0.12]], PLUCK = [[1, 1, 1], [2, 0.6, 0.7], [3, 0.35, 0.5], [4, 0.2, 0.35], [5, 0.12, 0.25], [6, 0.08, 0.2]];
const COMB = [[1, 0.9, 1], [2, 0.12, 0.8], [6.27, 0.22, 0.3]], TINE = [[1, 1, 1], [2, 0.35, 0.5], [5.4, 0.3, 0.12], [0.5, 0.25, 0.4]], DROP = [[1, 1, 1], [2.4, 0.25, 0.3]];
const BOWL = [[1, 0.8, 1], [1.006, 0.7, 1], [2.71, 0.7, 0.75], [2.725, 0.5, 0.7], [5.1, 0.3, 0.35]], GLASS = [[1, 1, 1], [2.01, 0.3, 0.8], [3.02, 0.22, 0.6]], SQUARE = [[1, 1, 1], [3, 0.33, 1], [5, 0.2, 1], [7, 0.14, 1]], PIPE = [[1, 1, 1], [2, 0.18, 1]];

const NAMES = ['Sunrise', 'Raindrops', 'Music Box', 'Singing Bowl', 'Harp', 'Bubbles', 'Kalimba', 'Crystal', 'Arcade', 'Songbird'];
const TUNES = [
  // Sunrise: a wooden marimba climbing in three steps, higher each time
  (b) => [[60, 64, 67, 69], [64, 67, 69, 72], [67, 72, 76, 79]].forEach((run, r) => run.forEach((n, i) => { note(b, hz(n), r * 1.05 + i * 0.15, i === 3 ? 1.3 : 0.7, i === 3 ? 1 : 0.8, WOOD); if (i === 3) note(b, hz(n - 12), r * 1.05 + 0.45, 1.1, 0.5, WOOD); })),
  // Raindrops: single high drops, never evenly spaced
  (b) => [[0, 88], [0.31, 81], [0.44, 93], [0.93, 86], [1.08, 90], [1.2, 83], [1.72, 95], [2.05, 88], [2.14, 91], [2.55, 81], [2.93, 93], [3.04, 86], [3.15, 98], [3.62, 90]].forEach(([at, n], i) => { note(b, hz(n), at, 0.5, i % 3 ? 0.75 : 1, DROP, { attack: 0.002, to: hz(n) * 0.97, slide: 0.05 }); note(b, hz(n), at + 0.17, 0.35, 0.25, DROP); }),
  // Music Box: steel teeth, turning round in a slow three-in-a-bar
  (b) => [[74, 0], [81, 1], [78, 2], [85, 3], [81, 4], [78, 5], [76, 6], [83, 7], [79, 8], [86, 9], [83, 10], [90, 11]].forEach(([n, i]) => { note(b, hz(n), i * 0.27, 1.5, i % 3 ? 0.7 : 1, COMB, { attack: 0.002 }); if (i % 3 === 0) note(b, hz(n - 12), i * 0.27, 1.6, 0.55, COMB); }),
  // Singing Bowl: two long strokes on bronze, the second one higher
  (b) => [[0, 57, 1], [2.1, 64, 0.9]].forEach(([at, n, v]) => { note(b, hz(n), at, 4.2, v, BOWL, { attack: 0.006 }); note(b, hz(n) * 8.2, at, 0.12, 0.35 * v, [[1, 1, 1]], { attack: 0.001 }); }),
  // Harp: a sweep all the way up, and a chord left ringing
  (b) => { [55, 57, 60, 62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89, 91].forEach((n, i) => note(b, hz(n), i * 0.07, 1.1, 0.6 + i * 0.015, PLUCK, { attack: 0.003 })); [65, 72, 76, 81, 84].forEach((n, i) => note(b, hz(n), 1.75 + i * 0.045, 2.6, 0.8, PLUCK, { attack: 0.003 })); },
  // Bubbles: little blips that slide upwards, in bunches
  (b) => [[0, 520], [0.13, 700], [0.26, 620], [0.39, 900], [1.05, 600], [1.18, 820], [1.31, 720], [1.44, 1080], [2.1, 520], [2.23, 700], [2.36, 900], [2.49, 1150], [2.62, 1400], [3.3, 900], [3.43, 1500]].forEach(([at, f]) => note(b, f, at, 0.22, 1, [[1, 1, 1], [2, 0.3, 0.8]], { to: f * 1.9, slide: 0.11, attack: 0.006 })),
  // Kalimba: thumbs on metal, off the beat
  (b) => [[67, 0], [74, 1], [71, 3], [79, 4], [74, 6], [76, 8], [83, 9], [79, 11], [74, 12], [71, 14], [79, 16]].forEach(([n, i]) => { note(b, hz(n), i * 0.19, 1.1, i % 4 ? 0.8 : 1, TINE, { attack: 0.002 }); if (i % 8 === 0) note(b, hz(n - 12), i * 0.19, 1.3, 0.7, TINE); }),
  // Crystal: wet fingers on glass, one chord swelling into the next
  (b) => [[0, [72, 79, 88]], [1.45, [74, 81, 90]], [2.9, [76, 83, 91]]].forEach(([at, chord]) => chord.forEach((n, i) => note(b, hz(n), at + i * 0.09, 2, 0.8, GLASS, { attack: 0.14, wobble: [5.5, 0.004] }))),
  // Arcade: a small game being won
  (b) => [[0, [72, 76, 79]], [0.42, [74, 77, 81]], [0.84, [76, 79, 84]], [2.0, [72, 76, 79]], [2.42, [74, 77, 81]], [2.84, [79, 84, 88]]].forEach(([at, ns], g) => ns.forEach((n, i) => note(b, hz(n), at + i * 0.09, i === 2 && g % 3 === 2 ? 0.55 : 0.085, 0.6, SQUARE, { hold: true, attack: 0.003 }))),
  // Songbird: clear whistles that bend, and a quick trill
  (b) => [0, 1.25, 2.5].forEach((t, r) => { note(b, 1900, t, 0.22, 0.9, PIPE, { to: 2700, slide: 0.2, hold: true, attack: 0.02 }); note(b, 2900, t + 0.27, 0.26, 0.9, PIPE, { to: 2100, slide: 0.24, hold: true, attack: 0.02 }); for (let i = 0; i < 5 + r; i++) note(b, i % 2 ? 2350 : 2950, t + 0.6 + i * 0.07, 0.06, 0.8, PIPE, { hold: true, attack: 0.008 }); }),
];
// All ten sound about as loud as each other: how hard each is pushed before its loudest bits are rounded off, and how loud it then is.
const PUSH = [1.1, 1, 1, 1.6, 1.1, 1, 1.2, 1, 1, 1], LEVEL = [1, 0.95, 0.85, 1, 1, 0.95, 1, 0.9, 0.34, 0.36];

// -> the samples, -1 to 1
function tune(i) {
  const buf = new Float32Array(Math.ceil(SECONDS * RATE)); TUNES[i](buf);
  let top = 0.001; for (const v of buf) top = Math.max(top, Math.abs(v));
  const g = PUSH[i] / top, full = 0.92 * LEVEL[i] / Math.tanh(PUSH[i]), end = 0.25 * RATE;
  for (let k = 0; k < buf.length; k++) buf[k] = Math.tanh(buf[k] * g) * full * Math.min(1, (buf.length - 1 - k) / end);
  return buf;
}
module.exports = { NAMES, RATE, tune };
