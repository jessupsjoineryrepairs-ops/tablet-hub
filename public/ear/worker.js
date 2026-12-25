// Nova's own ear: a small speech network that knows "Hey Nova" and nothing else. It runs beside the page (a Web Worker), so a busy
// page never makes her late, and nothing said at home has to leave the tablet to find out whether she was called.
// The sums are in ear.wasm (made from tools/ear/ear.c). net.bin is a small network that knows speech in general, nova.bin is what was taught here: her name.
// In: { hear: Float32Array, 16000 a second } or { fresh: true } (forget what came before: a conversation has just ended).
// Out: { ready: its settings } once; then for every "hear" one { sure }: the surest it has been in that piece that somebody had just said
// her name (above 0 is likelier than not), or null if it hasn't got that far yet. Or { error }.
(function () {
  'use strict';
  var m = null, mem = null, at = 0, fill = 0, HOP = 1280, WARM = -16;
  // Numbers are stored at half size.
  function whole(h) {
    var s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
    return e === 0 ? s * f * Math.pow(2, -24) : e === 31 ? s * 65504 : s * (1 + f / 1024) * Math.pow(2, e - 15);
  }
  // 80 ms. Four of these make one look, which gives eight answers. When it has heard something like "hey no…" it doesn't wait for all four:
  // it looks at every one, so she is awake the moment her name is out.
  function step() {
    var n = m.step(), best = null;
    if (!n && m.warm() > WARM) n = m.early();
    for (var i = 0; i < n; i++) { var v = mem[m.scores() / 4 + i]; if (best === null || v > best) best = v; }
    return best;
  }
  function hear(a) {
    var best = null;
    for (var i = 0; i < a.length;) {
      var n = Math.min(HOP - fill, a.length - i);
      mem.set(a.subarray(i, i + n), at + fill); fill += n; i += n;
      if (fill === HOP) { fill = 0; var s = step(); if (s !== null && (best === null || s > best)) best = s; }
    }
    return best;
  }
  onmessage = function (ev) {
    if (!m) return;
    if (ev.data.fresh) { m.forget(); fill = 0; }
    else if (ev.data.hear) postMessage({ sure: hear(ev.data.hear) });
  };
  function get(f) { return fetch(f).then(function (r) { if (!r.ok) throw new Error(f + ' is missing'); return r.arrayBuffer(); }); }
  // A file of numbers: how long its settings are, its settings, the steps of the sums (if it has any), the numbers.
  function open(b, name) {
    var n = new Uint32Array(b, 0, 1)[0], h = JSON.parse(String.fromCharCode.apply(null, new Uint8Array(b, 4, n))), t = h.tape || 0, at = 4 + n + 4 * t;
    var all = h.parts.reduce(function (k, p) { return k + p[1]; }, 0);
    if (b.byteLength !== at + 4 * Math.ceil(all / 2)) throw new Error(name + ' is not whole');
    return { h: h, tape: t ? new Int32Array(b, 4 + n, t) : null, small: new Uint16Array(b, at, all) };
  }
  Promise.all([get('ear.wasm'), get('net.bin'), get('nova.bin')]).then(function (got) {
    var net = open(got[1], 'net.bin'), own = open(got[2], 'nova.bin'), a = net.h, h = own.h;
    if (h.own !== a.end) throw new Error('net.bin and nova.bin don\'t belong together');
    return WebAssembly.instantiate(got[0], {}).then(function (w) {
      var x = w.instance.exports, to = x.place(h.need, a.tape) / 4, i, k;
      if (!to) throw new Error('not enough memory');
      mem = new Float32Array(x.memory.buffer);
      new Int32Array(x.memory.buffer).set(net.tape, x.steps() / 4);
      [net, own].forEach(function (f) { k = 0; f.h.parts.forEach(function (p) { for (i = 0; i < p[1]; i++) mem[to + p[0] + i] = whole(f.small[k++]); }); });
      x.start(a.state[0], a.state[1], a.x, a.out, a.core, a.words, h.own, h.after, h.judges, h.look, h.c0, h.h1, h.h2);
      at = x.sound() / 4; m = x;
      for (k = 0; k < 40; k++) { for (i = 0; i < HOP; i++) mem[at + i] = (Math.random() - 0.5) * 0.001; m.step(); } // a few seconds of a silent room
      m.keep();
      postMessage({ ready: h });
    });
  }).catch(function (e) { postMessage({ error: String((e && e.message) || e) }); });
})();
