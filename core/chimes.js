'use strict';
// Renders a timer chime (see public/chimes.js) to a 16-bit mono WAV, so the wall tablet's kiosk app can play it itself
// with no touch on the page. Soft bells = a sine plus quieter bright overtones with a quick attack and long decay.
const SHARED = require('../public/chimes');
const RATE = 22050;
const cache = new Map();

function render(ch) {
  const total = ch.n.reduce((a, x) => a + x[1], 0);
  const beat = ch.beat || Math.min(ch.slow ? 0.42 : 0.3, 3.4 / total);
  const seconds = total * beat + (ch.handbell || ch.gong ? 3.2 : 2.4);
  const buf = new Float32Array(Math.ceil(seconds * RATE));
  const bell = (freq, at, len, vol) => {
    const start = Math.floor(at * RATE), n = Math.min(buf.length - start, Math.floor((len + 0.05) * RATE));
    for (const [mul, amp] of [[1, 0.9], [2.76, ch.gong ? 0.5 : 0.25], [5.4, 0.08]]) {
      const w = 2 * Math.PI * freq * mul / RATE, peak = vol * 0.35 * amp;
      const decay = Math.log(0.0001 / peak) / (len * RATE);
      for (let i = 0; i < n; i++) {
        const env = i < 0.01 * RATE ? (i / (0.01 * RATE)) * peak : peak * Math.exp(decay * (i - 0.01 * RATE));
        buf[start + i] += Math.sin(w * i) * env;
      }
    }
  };
  const jingle = (at) => {
    const start = Math.floor(at * RATE), n = Math.floor(0.18 * RATE);
    let prev = 0;
    for (let i = 0; i < n && start + i < buf.length; i++) {
      const x = Math.random() * 2 - 1, hp = x - prev; prev = x; // crude high-pass: bright and tinkly
      buf[start + i] += hp * 0.3 * Math.pow(1 - i / n, 2) * 0.5;
    }
  };
  let at = 0;
  for (const [note, beats] of ch.n) {
    const hz = 440 * Math.pow(2, (note - 69) / 12), dur = beats * beat;
    bell(hz, at, Math.max(0.9, dur + (ch.handbell || ch.gong ? 1.8 : 0.9)), 0.5);
    if (ch.jingle && beats <= 1.5) jingle(at);
    at += dur;
  }
  const last = ch.n[ch.n.length - 1];
  if (!ch.gong) bell(440 * Math.pow(2, (last[0] - 69 - 12) / 12), at - last[1] * beat, 1.8, 0.35);
  let peak = 0.001;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
  const gain = Math.min(0.92 / peak, 3);
  const pcm = Buffer.alloc(44 + buf.length * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + buf.length * 2, 4); pcm.write('WAVEfmt ', 8);
  pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(RATE, 24);
  pcm.writeUInt32LE(RATE * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(buf.length * 2, 40);
  for (let i = 0; i < buf.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(buf[i] * gain * 32767))), 44 + i * 2);
  return pcm;
}

// The same sound, quieter: vol 0 to 1.
function softer(pcm, vol) {
  if (!(vol < 1)) return pcm;
  const out = Buffer.from(pcm);
  for (let i = 44; i + 1 < out.length; i += 2) out.writeInt16LE(Math.round(out.readInt16LE(i) * vol), i);
  return out;
}

// kind 'x' (Christmas) or 'p' (plain), index 0-9; 'd' 0 is the doorbell
function wav(kind, i) {
  const list = kind === 'd' ? SHARED.BELL : SHARED.list(kind === 'x'), ch = list[i];
  if (!ch) return null;
  const k = kind + i;
  if (!cache.has(k)) cache.set(k, render(ch));
  return cache.get(k);
}

module.exports = { softer, wav };
