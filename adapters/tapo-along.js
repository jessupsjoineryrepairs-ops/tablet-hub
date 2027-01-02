'use strict';
// Different colours along a Tapo strip: effects the strip runs itself, in our colours. TP-Link publishes nothing about them, and the first ones the hub made
// were accepted by the real strips, which then stayed on one pale colour. So there are three ways, and which one a strip takes is found out by looking at it
// (public/maker.js asks), kept in config.along:
//   a = dressed as TP-Link's own Rainbow, with only the colours and the speed changed
//   b = as a homemade one, the way the open "tapo" library documents it for the L920 and L930
//   c = the hub paints it: a still picture along the strip, a new one a little further on about twice a second
//   none = it shows one colour at a time
const official = require('./tapo-official');
const { rgbToHsv, hsvToRgb } = require('../core/color');
const E = require('../public/effects.js'), myfx = require('../core/myfx'), tempo = require('../core/tempo');

const WAYS = ['a', 'b', 'c'], LIGHTS = 16; // colours in a painted picture
const hsv = (c) => { const x = rgbToHsv(c[0], c[1], c[2]); return [Math.round(x.h) % 360, Math.round(x.s * 100), Math.round(x.v * 100)]; };
const shown = (list) => list.filter((c, i) => c[2] > 20 && list.findIndex((x) => String(x) === String(c)) === i).slice(0, 4);
const count = (n) => Array.from({ length: n }, (_, i) => i);
const bright = (b) => Math.max(1, Math.min(100, Math.round(b) || 100));

// What runs along for an effect, or null when it's one for the whole strip: { list, step, wide, back, still } (see public/effects.js)
function runOf(value) {
  if (myfx.is(value)) { const e = myfx.get(value); return e && e.for === 'strip' ? E.along(e) : null; }
  const k = /^tapo:([a-z]+)$/.exec(String(value)), r = k && require('./tapo-effects').alongOf(k[1]);
  if (!r) return null;
  const run = { list: r.colors.map((c) => { const x = hsvToRgb(c[0] % 360, c[1] / 100, c[2] / 100); return [x.r, x.g, x.b]; }), step: r.step, wide: r.wide, back: r.back, calm: r.calm };
  return r.done ? run : E.smooth(run);
}
// A still picture along the strip.
function still(colours, b, fade) {
  const seq = colours.map(hsv);
  return { custom: 1, id: 'c0a1b2c3d4e5f60718293a4b5c6d7e8f', name: 'Side by side', enable: 1, brightness: bright(b), type: 'static', display_colors: shown(seq).length ? shown(seq) : seq.slice(0, 1), segments: count(seq.length), expansion_strategy: 1, sequence: seq, duration: 0, transition: fade || 400, spread: 1, direction: 1, repeat_times: 0 }; // (it refuses one with a field missing)
}
// The effect for the strip to run by itself.
function payload(way, run, b) {
  if (run.still) return still(E.strand(run, LIGHTS, 0), b);
  // Light by light it shows the list in this order and moves that along, so for one that goes forwards the first colour comes last: a comet flies nose first.
  const list = run.list.map(hsv), seq = run.back ? list : list.slice().reverse(), common = { brightness: bright(b), enable: 1, sequence: seq, display_colors: shown(list), transition: run.step, spread: run.wide, direction: run.back ? 4 : 1 };
  if (way === 'a') return Object.assign(official.payload('rainbow', b), common);
  return Object.assign({ custom: 1, id: 'a0b1c2d3e4f5061728394a5b6c7d8e9f', name: 'Running along', type: 'sequence', segments: count(seq.length), expansion_strategy: 1, duration: 50, repeat_times: 0 }, common);
}
// k times as fast.
const quicker = (r, k) => (r && !r.still && k && k !== 1 ? Object.assign({}, r, { step: Math.max(100, Math.round(r.step / k)) }) : r);
const wayOf = (dev) => (dev.info && dev.info.strip && WAYS.includes((dev.config || {}).along) ? dev.config.along : null);
// Does the strip run this one itself?
const runs = (dev, value) => { const w = wayOf(dev), r = w && runOf(value); return !!r && !r.shots && (w !== 'c' || !!r.still); };
// Painted by the hub: the colours at so many seconds, or null. Pictures that come one after the other always are.
// Not further than one light from one picture to the next, and each melts into the next for longer than that takes: else it jumps, or stands still when the next one is late.
const PAINT = 600, slowed = (r) => (r && !r.still && !r.shots ? Object.assign({}, r, { step: Math.max(r.step, PAINT * r.wide) }) : r);
const runFor = (dev, value, k) => { const r = quicker(runOf(value), k); return wayOf(dev) === 'c' ? slowed(r) : r; }; // as this strip shows it
const paints = (dev, value) => { const w = wayOf(dev), r = w && runFor(dev, value, tempo.of(dev, value)); return r && !r.still && (w === 'c' || r.shots) ? Object.assign((t) => E.strand(r, LIGHTS, t), { step: r.step, every: r.shots ? 200 : PAINT, fade: r.shots ? undefined : PAINT * 1.4 }) : null; };

module.exports = { WAYS, LIGHTS, PAINT, runOf, runFor, quicker, payload, still, runs, paints };
