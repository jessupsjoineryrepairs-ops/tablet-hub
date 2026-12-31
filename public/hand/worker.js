// The hub's own eye for a hand, for turning the music up and down (turn.js). It runs beside the page (a Web Worker), so the hub never waits for it.
// Pictures are looked at here, on the tablet, and forgotten: none is kept, and nothing is sent anywhere.
// To save work it does as little as it can: while nothing moves it only compares two tiny grey pictures. When something moves it looks for a palm, a few times a
// second. Only with a hand in sight does it follow the joints.
// In: { pic: ImageBitmap, t: ms } (or { dots, w, h, t }: the picture's own numbers). Out: { ready: true } once; then for every picture
// { did: 'still', 'looked' or 'hand', on, turn, move, begin, back, ms, wait }. Or { error }.
/* global HandTurn, importScripts, OffscreenCanvas */
(function () {
  'use strict';
  importScripts('turn.js');
  var e = null, F = null, B = null, nets = null, tmp = 0, room = 0, most = 0, turn = new HandTurn.Turn();
  var box = null, awake = -1, looked = 0, next = 0, tries = 0, mid = [0.5, 0.5], tiny = null, sight = null, last = null, way = null, palmy = null, small = null, big = null, since = 0;
  var TW = 48, TH = 27, SURE = 0.6, FOLLOW = 0.45, NEAR = 70, came = 0, large = -1e9;
  var CLOSE = [0, 6, 0, 6, 1, 0, 6, 3], ANY = [0, 6, 1, 2, 3, 6, 4, 5]; // which square to look in, one after the other (0: as high as the picture, 6: higher still, 1, 3 and 5: half as high, 2 and 4: its left and right); something close by moves: it fills most of the picture
  function half(h) { var s = h & 0x8000 ? -1 : 1, x = (h >> 10) & 31, f = h & 1023; return x === 0 ? s * f * Math.pow(2, -24) : x === 31 ? s * 65504 : s * (1 + f / 1024) * Math.pow(2, x - 15); }
  function squash(x) { return 1 / (1 + Math.exp(-x)); }
  function get(f) { return fetch(f).then(function (r) { if (!r.ok) throw new Error(f + ' is missing'); return r.arrayBuffer(); }); }

  // ---- the camera's picture ----
  function canvas(c, w, h) { if (!c || c.canvas.width !== w || c.canvas.height !== h) { c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); } return c; }
  function dots(m, w, h) { // its numbers, w x h
    if (m.dots) return m.dots;
    var c = w === TW ? (small = canvas(small, w, h)) : (big = canvas(big, w, h)); c.drawImage(m.pic, 0, 0, w, h); return c.getImageData(0, 0, w, h).data;
  }
  // Did something move? Where, from left and top (0) to right and bottom (1). A lamp that goes on, or the camera getting used to the light, changes everything alike: that isn't movement.
  function moved(m) {
    var d = dots(m, TW, TH), g = new Float32Array(TW * TH), x, y, i, all = 0, n = 0, at = 0, up = 0, k = m.dots ? m.w / TW : 1, l = m.dots ? m.h / TH : 1;
    for (y = 0, i = 0; y < TH; y++) for (x = 0; x < TW; x++, i++) { var o = 4 * (m.dots ? Math.floor((y + 0.5) * l) * m.w + Math.floor((x + 0.5) * k) : i); g[i] = d[o] * 0.3 + d[o + 1] * 0.6 + d[o + 2] * 0.1; }
    var was = tiny; tiny = g; if (!was) return null;
    for (i = 0; i < g.length; i++) all += (g[i] - was[i]) / g.length;
    for (y = 0, i = 0; y < TH; y++) for (x = 0; x < TW; x++, i++) if (Math.abs(g[i] - was[i] - all) > 14) { n++; at += x; up += y; }
    return n < 3 ? null : [(at / n + 0.5) / TW, (up / n + 0.5) / TH, n];
  }

  // ---- a palm ----
  // The network looks at a square and answers for 2016 places in it: 24 x 24 of them twice, then 12 x 12 six times.
  function place(i) { return i < 1152 ? [((i >> 1) % 24 + 0.5) / 24, (Math.floor((i >> 1) / 24) + 0.5) / 24] : (i -= 1152, [(Math.floor(i / 6) % 12 + 0.5) / 12, (Math.floor(i / 72) + 0.5) / 12]); }
  function palm(w, h, x0, y0, side, sure) {
    var n = nets[0], f = F, at = n.M / 4 + n.out[1], best = -1, top = 0, i;
    e.cut(room, w, h, x0 + side / 2, y0 + side / 2, side, 1, 0, n.M + 4 * n.look, n.size); e.run(n.M, n.T, n.steps, tmp);
    for (i = 0; i < 2016; i++) { // only a hand that is held up: from the wrist to the middle finger goes more up than sideways
      if (f[at + i] <= top || squash(f[at + i]) < (sure || SURE)) continue;
      var d = n.M / 4 + n.out[0] + i * 18, dx = f[d + 8] - f[d + 4], dy = f[d + 9] - f[d + 5]; if (-dy > Math.abs(dx) * (turn.on || turn.first ? 0.25 : 0.7)) { top = f[at + i]; best = i; }
    }
    if (best < 0) return null;
    // Neighbours see the same palm: together they are steadier than one.
    var P = place(best), sum = 0, v = [0, 0, 0, 0, 0, 0], o = n.M / 4 + n.out[0], q = o + best * 18, cx = P[0] + f[q] / n.size, cy = P[1] + f[q + 1] / n.size, sz = f[q + 2] / n.size;
    for (i = 0; i < 2016; i++) {
      if (f[at + i] < 0) continue;
      var p = place(i), r = o + i * 18, a = p[0] + f[r] / n.size, b = p[1] + f[r + 1] / n.size, s = f[r + 2] / n.size, k = squash(f[at + i]);
      if (Math.abs(a - cx) > sz * 0.35 || Math.abs(b - cy) > sz * 0.35 || s > sz * 1.5 || s < sz / 1.5) continue;
      sum += k; [a, b, p[0] + f[r + 4] / n.size, p[1] + f[r + 5] / n.size, p[0] + f[r + 8] / n.size, p[1] + f[r + 9] / n.size].forEach(function (z, j) { v[j] += z * k; });
      sz = Math.max(sz, s);
    }
    v = v.map(function (z) { return z / sum * side; });
    // From the palm to a turned square round the whole hand: the wrist at the bottom, the middle finger up.
    var ux = v[4] - v[2], uy = v[5] - v[3], u = Math.sqrt(ux * ux + uy * uy) || 1, S = sz * side; ux /= u; uy /= u;
    return { x: x0 + v[0] + ux * S * 0.5, y: y0 + v[1] + uy * S * 0.5, side: S * 3.6, c: -uy, s: ux };
  }
  // ---- its joints ----
  function joints(w, h, b, sure) {
    var n = nets[1], at = n.M / 4, p = [], i, k = b.side / n.size;
    e.cut(room, w, h, b.x, b.y, b.side, b.c, b.s, n.M + 4 * n.look, n.size); e.run(n.M, n.T, n.steps, tmp);
    var is = squash(F[at + n.out[1]]); if (is < (sure || SURE)) return null; p.sure = is; p.side = F[at + n.out[2]];
    for (i = 0; i < 21; i++) { var x = F[at + n.out[0] + 3 * i] * k - b.side / 2, y = F[at + n.out[0] + 3 * i + 1] * k - b.side / 2; p.push([b.x + x * b.c - y * b.s, b.y + x * b.s + y * b.c]); }
    return p;
  }
  function round(p) { // the square to look in next time
    var mx = (p[5][0] + p[17][0]) / 4 + p[9][0] / 2, my = (p[5][1] + p[17][1]) / 4 + p[9][1] / 2, ux = mx - p[0][0], uy = my - p[0][1], u = Math.sqrt(ux * ux + uy * uy) || 1; ux /= u; uy /= u;
    var a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; // measured along the hand (a) and across it (b)
    p.forEach(function (q) { var a = q[0] * ux + q[1] * uy, b = -q[0] * uy + q[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); });
    var a = (a0 + a1) / 2, b = (b0 + b1) / 2; return { x: a * ux - b * uy, y: a * uy + b * ux, side: Math.max(a1 - a0, b1 - b0) * 1.55, c: -uy, s: ux };
  }
  // A hand that is turning has turned further by the next picture: the square goes along with it, as fast as it went last.
  function track(b, t) {
    var l = way, k = l && t > l.t && t - l.t < 220 ? 1 / (t - l.t) : 0, da = k ? Math.atan2(b.s * l.b.c - b.c * l.b.s, b.c * l.b.c + b.s * l.b.s) : 0;
    way = { b: b, t: t, w: da * k, x: k ? (b.x - l.b.x) * k : 0, y: k ? (b.y - l.b.y) * k : 0 }; return b;
  }
  function ahead(b, t) {
    if (!way || !way.w || t - way.t > 220) return b;
    var k = t - way.t, a = Math.max(-0.5, Math.min(0.5, way.w * k)), c = Math.cos(a), s = Math.sin(a), lim = b.side * 0.2;
    return { x: b.x + Math.max(-lim, Math.min(lim, way.x * k)), y: b.y + Math.max(-lim, Math.min(lim, way.y * k)), side: b.side, c: b.c * c - b.s * s, s: b.s * c + b.c * s };
  }
  function full(m) { // (some cameras give more than they were asked for)
    var w = m.pic ? m.pic.width : m.w, h = m.pic ? m.pic.height : m.h, k = m.pic ? Math.min(1, 960 / w, 540 / h) : 1; w = Math.round(w * k); h = Math.round(h * k);
    if (w * h > most) throw new Error('the picture is too large'); B.set(dots(m, w, h), room); return [w, h];
  }
  function held(p, z) { var s = HandTurn.look(p, z[0], z[1]); s.sure = p.sure; var side = p.side * ((p[5][1] - p[0][1]) * (p[17][0] - p[0][0]) - (p[5][0] - p[0][0]) * (p[17][1] - p[0][1]) > 0 ? 1 : -1); palmy = s.palm = palmy === null ? side : 0.6 * palmy + 0.4 * Math.max(-4, Math.min(4, side)); return s; } // (it says whether it is a left or a right hand, and with where the thumb is that tells the palm from the back)
  function see(m) {
    var t = m.t, z, p, mv;
    if (box) {
      tiny = null; // (with a hand in sight, what moves doesn't matter)
      z = full(m); p = joints(z[0], z[1], ahead(box, t), FOLLOW);
      if (p) { box = track(round(p), t); awake = t + 2500; sight = p; var s = held(p, z), r = turn.see(s, t); r.at = s.turn; r.did = 'hand'; r.why = r.on ? '' : !s.open || !s.real ? 'open' : s.near >= HandTurn.CLOSE || !s.inside ? 'close' : Math.abs(s.turn) > 38 ? 'up' : s.tall <= HandTurn.FARTHEST ? 'far' : s.palm <= HandTurn.BACK ? 'palm' : 'still'; if (r.on || !since) since = t; if ((!r.on && t - since > 15000) || Math.abs(r.at) > 118) { box = null; since = 0; next = t + 1500; } return r; } // (a hand that rests in sight: only a look now and then)
      mid = [box.x / z[0], box.y / z[1]]; last = { x: box.x, y: box.y, side: box.side * 1.9, till: t + 1500 }; box = null; since = 0; looked = 0; next = 0;
    } else { mv = moved(m); if (mv) { awake = t + 2500; mid = mv; if (mv[2] > NEAR) { tries = 0; large = t; } if (t - came > 1200) looked = 0; came = t; } } // (something large moves, so close by: it keeps looking as often as it can)
    if (awake === Infinity) awake = t + 2000; // the camera has just come on: a hand may be up already
    var o = turn.see(null, t); o.did = 'still'; if (t > awake) tries = 0;
    if (t > awake || t < next) return o;
    o.did = 'looked'; z = full(m);
    // One square is as high as the picture, and the next half as high, for a hand that is further away: first where it moved, then the rest of a wide picture.
    // In between one that is higher than the picture: a hand held close with its fingers spread fills all of it, and the network has to see some room round a hand.
    // A hand that was in sight a moment ago is looked for where it was.
    var near = !!last && t < last.till && !last.just, no = near ? 0 : (t - large < 600 ? CLOSE : ANY)[looked++ % 8], wide = no === 6; if (wide) no = 0; var side = wide ? z[1] * 1.6 : no % 2 ? z[1] / 2 : z[1], fit = function (v, all) { return side > all ? (all - side) / 2 : Math.max(0, Math.min(all - side, v - side / 2)); };
    if (last) last.just = near; // (there, and the rest of the picture in turn)
    if (near) { side = Math.max(z[1] / 3, Math.min(z[1], last.side)); box = palm(z[0], z[1], fit(last.x, z[0]), fit(last.y, z[1]), side, FOLLOW); } // (a hand that turns fast is blurred)
    else box = palm(z[0], z[1], no === 2 ? 0 : no === 4 ? z[0] - side : fit(mid[0] * z[0], z[0]), fit(mid[1] * z[1] - (no === 3 ? side / 2 : no === 5 ? side / 4 : 0), z[1]), side); if (!box) { tries++; return o; }
    p = joints(z[0], z[1], box); if (!p) { box.side *= 0.72; p = joints(z[0], z[1], box); } // (the first square is a guess from the palm alone)
    if (!p) { box = null; tries++; return o; }
    palmy = null; box = track(round(p), t); sight = p; since = t; looked = 0; tries = 0; var back = o.back; o = turn.see(held(p, z), t); o.back = Math.max(o.back, back); o.did = 'hand'; return o;
  }
  // How long the tablet may rest before the next picture. Something moves: a hand may be coming up, so it hardly rests at all; but when that goes on for a
  // while without a hand (people about in the room), it looks about three times a second.
  function pause(did, ms, t) { return did === 'still' ? 28 : did === 'looked' ? tries > 14 ? Math.max(220, 2 * ms) : 15 : turn.on || t - since < 2000 ? 4 : Math.max(60, ms); }
  onmessage = function (ev) {
    var m = ev.data; if (m.fresh) { awake = Infinity; tiny = null; box = last = null; tries = 0; next = 0; turn.fresh(); return; } if (!e) { if (m.pic && m.pic.close) m.pic.close(); return; }
    var t0 = performance.now(), r;
    if (m.anew) { turn.fresh(); box = last = null; since = 0; } // (the screen was touched: whatever hand was seen before that has nothing to do with the music)
    try { r = see(m); r.ms = Math.round(performance.now() - t0); r.wait = pause(r.did, r.ms, m.t); if (m.show) r.sight = r.did === 'hand' ? sight : null; } catch (x) { r = { error: String((x && x.message) || x) }; }
    if (m.pic && m.pic.close) m.pic.close();
    postMessage(r);
  };
  // hand-fast.wasm does the same with half the work, on a browser that knows how.
  Promise.all([get('hand-fast.wasm').then(function (b) { return WebAssembly.validate(b) ? b : get('hand.wasm'); }), get('net.bin')]).then(function (got) {
    var b = got[1], n = new Uint32Array(b, 0, 1)[0], h = JSON.parse(String.fromCharCode.apply(null, new Uint8Array(b, 4, n))), at = 4 + n, need = 64;
    if (b.byteLength !== h.nets.reduce(function (s, x) { return s + 64 * x.steps + 2 * x.learned; }, at)) throw new Error('net.bin is not whole');
    return WebAssembly.instantiate(got[0], {}).then(function (w) {
      var x = w.instance.exports, i; most = 1280 * 720; h.nets.forEach(function (k) { need += 64 * k.steps + 4 * k.need + 16; });
      var p = x.place(need + 4 * h.tmp + 4 * most); if (!p) throw new Error('not enough memory');
      F = new Float32Array(x.memory.buffer); B = new Uint8Array(x.memory.buffer);
      h.nets.forEach(function (k) { k.T = p; B.set(new Uint8Array(b, at, 64 * k.steps), p); at += 64 * k.steps; p += 64 * k.steps; });
      h.nets.forEach(function (k) { k.M = p; var s = new Uint16Array(b, at, k.learned); for (i = 0; i < k.learned; i++) F[p / 4 + i] = half(s[i]); at += 2 * k.learned; p += 4 * k.need; });
      tmp = p; p += 4 * h.tmp; room = p; nets = h.nets; e = x;
      for (i = 0; i < 4; i++) { var k = nets[i % 2]; x.run(k.M, k.T, k.steps, tmp); } // the first time is slow: the browser is still getting ready for the sums
      postMessage({ ready: true });
    });
  }).catch(function (x) { postMessage({ error: String((x && x.message) || x) }); });
})();
