'use strict';
// Nova's own ear (public/ear): the real thing, on real sound. The recordings are made-up voices in an ordinary room (test/ear).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const EAR = path.join(__dirname, '..', 'public', 'ear');

// The page's own worker, with the files read from disk.
function open(other = {}) {
  return new Promise((ok, no) => {
    let last;
    const ctx = { WebAssembly, Float32Array, Int32Array, Uint32Array, Uint16Array, Uint8Array, Math, JSON, Promise, Error, String,
      fetch: async (f) => ({ ok: !(f in other) || !!other[f], arrayBuffer: async () => { const b = other[f] || fs.readFileSync(path.join(EAR, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } }),
      postMessage: (d) => {
        if (d.error) return no(new Error(d.error));
        if (d.ready) return ok({ lines: d.ready.lines, hear: (f) => { last = undefined; ctx.onmessage({ data: { hear: f } }); assert.notStrictEqual(last, undefined, 'every piece gets one answer'); return last; }, fresh: () => ctx.onmessage({ data: { fresh: true } }) });
        last = d.sure;
      } };
    vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(EAR, 'worker.js'), 'utf8'), ctx);
  });
}
function sound(name) { const b = fs.readFileSync(path.join(__dirname, 'ear', name + '.wav')), x = new Float32Array((b.length - 44) >> 1); for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(44 + 2 * i) / 32768; return x; }
// How sure it was at its surest, and how long after the start it first was as sure as that line.
function listen(e, x, piece, line) {
  let top = -99, at = null; const all = new Float32Array(x.length + 16000); all.set(x);
  for (let i = 0; i < all.length; i += piece) { const s = e.hear(all.slice(i, i + piece)); if (s === null) continue; if (s > top) top = s; if (at === null && s >= line) at = (i + piece) / 16000; }
  return { top, at };
}
const CALLS = JSON.parse(fs.readFileSync(path.join(__dirname, 'ear', 'list.json'))); // [name, what is said, where her name ends]

test('her ear: hears "Hey Nova" in every voice, as good as at once, and isn\'t fooled by "Hey, no!" or other talk', async () => {
  const e = await open(), line = e.lines[2];
  assert.ok(line.sure > line.maybe && line.maybe > line.faint); assert.ok(e.lines[1].sure >= line.sure && line.sure >= e.lines[3].sure);
  for (const [name, said, end] of CALLS) {
    e.fresh(); const r = listen(e, sound(name), 683, line.sure); // (683: what a tablet's microphone gives at a time)
    if (end) { assert.ok(r.top >= line.sure, name + ' "' + said + '": ' + r.top.toFixed(1)); assert.ok(r.at < end + 0.6, name + ' took ' + (r.at - end).toFixed(2) + 's'); }
    else assert.ok(r.top < line.sure, name + ' "' + said + '": ' + r.top.toFixed(1));
  }
});

test('her ear: the size of the pieces makes no difference, nor what was heard before a conversation', async () => {
  const e = await open(), x = sound(CALLS[0][0]);
  listen(e, x, 1280, 0); // (how loud the room is, it goes on knowing)
  e.fresh(); const a = listen(e, x, 1280, 0).top; e.fresh(); assert.strictEqual(listen(e, x, 1280, 0).top, a, 'afresh is afresh');
  e.fresh(); assert.ok(Math.abs(listen(e, x, 333, 0).top - a) < 0.05); e.fresh(); assert.ok(Math.abs(listen(e, x, 5000, 0).top - a) < 0.05);
  e.fresh(); assert.ok(listen(e, new Float32Array(64000), 1280, 0).top < e.lines[3].maybe, 'a dead microphone is not a call');
});

test('her ear: files that are missing, cut short or don\'t belong together are noticed', async () => {
  const net = fs.readFileSync(path.join(EAR, 'net.bin'));
  await assert.rejects(open({ 'nova.bin': null }), /nova\.bin is missing/);
  await assert.rejects(open({ 'net.bin': net.subarray(0, net.length - 4) }), /net\.bin is not whole/);
});
