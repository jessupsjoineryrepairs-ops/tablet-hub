// A hand held up and turned like a big knob: clockwise is louder, anticlockwise softer (worker.js finds the hand, app.js turns the music).
// Seen from the person's own side. The camera looks back at them, so what they turn clockwise turns anticlockwise in its picture; that is put right here, once.
// The hand first has to say it means it: open, upright, and still for a moment. Then a turn counts from how it was held, for as long as it stays turned.
// Somebody walking past, waving, pointing or reaching for the screen never holds an open hand still like that and then turns it.
(function (root) {
  'use strict';
  var STILL = 450, FIRST = 24, KEEP = 15, FAST = 48, SETTLED = 200, FAR = 85, LONG = 12000, LOST = 1100;
  function far(a, b) { var x = a[0] - b[0], y = a[1] - b[1]; return Math.sqrt(x * x + y * y); }
  function off(a, b) { var d = a - b; return d > 180 ? d - 360 : d < -180 ? d + 360 : d; }
  // p: the 21 joints, in dots of the camera's picture as it comes (not mirrored); w, h: its size.
  function look(p, w, h) {
    var k = [0, 0]; [5, 9, 13, 17].forEach(function (i) { k[0] += p[i][0] / 4; k[1] += p[i][1] / 4; });
    var size = far(p[0], k), out = 0, x = k[0] - p[0][0], y = k[1] - p[0][1];
    [[8, 6], [12, 10], [16, 14], [20, 18]].forEach(function (f) { if (far(p[f[0]], p[0]) > 1.12 * far(p[f[1]], p[0])) out++; });
    var inside = p.every(function (q) { return q[0] > -0.02 * w && q[1] > -0.02 * h && q[0] < 1.02 * w && q[1] < 1.02 * h; });
    return { turn: -Math.atan2(x, -y) * 180 / Math.PI, size: size, x: (k[0] + p[0][0]) / 2, y: (k[1] + p[0][1]) / 2, near: size / h,
      open: out === 4, some: out >= 3, flat: far(p[5], p[17]) > 0.42 * size, inside: inside };
  }
  // see(hand or null, ms) -> { on: a turn counts now, turn: how far, steps: +1 louder or -1 softer, now }
  function Turn() { this.fresh(); }
  Turn.prototype.fresh = function () { this.was = []; this.on = false; this.zero = 0; this.next = 0; this.way = 0; this.used = 0; this.seen = 0; this.tired = false; this.calm = 0; };
  Turn.prototype.see = function (s, t) {
    var none = { on: this.on, turn: 0, steps: 0 }, w = this.was, l = w[w.length - 1];
    if (!s) { if (t - this.seen > LOST) { this.fresh(); none.on = false; } return none; }
    if (l && (far([s.x, s.y], [l.x, l.y]) > 4 * l.size || s.size > 1.8 * l.size || l.size > 1.8 * s.size)) { this.fresh(); w = this.was; l = null; } // another hand
    this.seen = t; s.t = t; w.push(s); while (w.length > 2 && t - w[1].t > 1600) w.shift();
    var fast = l ? far([s.x, s.y], [l.x, l.y]) / s.size / Math.max(0.03, (t - l.t) / 1000) : 9, spin = l ? Math.abs(off(s.turn, l.turn)) / Math.max(0.03, (t - l.t) / 1000) : 999;
    if (fast > 1.6 || spin > 130) this.calm = 0; else if (!this.calm) this.calm = t;
    if (!this.on) {
      if (fast > 1.6) this.tired = false; // moved: it may mean something again
      // The last few pictures: at least three close together, or four on a tablet that is slow (three far apart could be somebody waving in step with them).
      var i = w.length - 1, slow = false; while (i > 0 && (t - w[i].t < STILL * 0.85 || w.length - i < (slow ? 4 : 3)) && w[i].t - w[i - 1].t < 600) { if (w[i].t - w[i - 1].t > 260) slow = true; i--; }
      var held = w.slice(i), good = !this.tired && t - held[0].t >= STILL * 0.85 && held.length >= (slow ? 4 : 3) && held.every(function (o) {
        return o.open && o.flat && o.inside && o.near > 0.035 && o.near < 0.42 && Math.abs(o.turn) < 32 && far([o.x, o.y], [s.x, s.y]) < 0.45 * s.size && Math.abs(off(o.turn, s.turn)) < 9; });
      if (!good) return { on: false, turn: 0, steps: 0 };
      this.on = true; this.used = t; this.way = 0; this.zero = Math.max(-18, Math.min(18, held.reduce(function (n, o) { return n + o.turn; }, 0) / held.length)); // (held askew: going back upright isn't a turn)
      return { on: true, turn: 0, steps: 0 };
    }
    var d = off(s.turn, this.zero), a = Math.abs(d);
    if (Math.abs(s.turn) > FAR || !s.some || t - this.used > LONG) { this.fresh(); this.seen = t; this.tired = true; return { on: false, turn: 0, steps: 0 }; } // put down, closed, or only resting there
    if (a < 10) this.zero += off(s.turn, this.zero) * 0.04;
    var way = a >= (this.way ? KEEP : FIRST) ? (d > 0 ? 1 : -1) : 0;
    if (way !== this.way) { this.way = way; this.next = 0; }
    var steps = 0;
    if (way) { this.used = t; if (this.calm && t - this.calm >= SETTLED && t >= this.next) { steps = way; this.next = t + (a > FAST ? 190 : 340); } }
    return { on: true, turn: Math.round(d), steps: steps };
  };
  var out = { Turn: Turn, look: look };
  if (typeof module !== 'undefined' && module.exports) module.exports = out; else root.HandTurn = out;
})(typeof self !== 'undefined' ? self : this);
