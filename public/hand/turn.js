// A hand held up and turned like a big knob: clockwise is louder, anticlockwise softer (worker.js finds the hand, app.js turns the music).
// Seen from the person's own side. The camera looks back at them, so what they turn clockwise turns anticlockwise in its picture; that is put right here, once.
// It answers at once: an open hand that is held up upright is enough, in two pictures one after the other, and a turn may come straight away. How it was held then
// is where the turn is measured from. A turn counts as soon as it comes to rest, and for as long as it stays turned.
// Somebody waving or walking past doesn't come to rest; and once a hand has been seen swinging to and fro, it has to stay turned a good deal longer.
(function (root) {
  'use strict';
  var FIRST = 24, KEEP = 15, FAST = 48, REST = 150, SWUNG = 480, FAR = 85, LONG = 12000, LOST = 900;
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
  function fit(s) { return s.open && s.flat && s.inside && s.near > 0.035 && s.near < 0.42; }
  // see(hand or null, ms) -> { on: a turn counts now, turn: how far, steps: +1 louder or -1 softer, now }
  function Turn() { this.fresh(); }
  Turn.prototype.fresh = function () { this.last = null; this.on = false; this.zero = 0; this.next = 0; this.way = 0; this.used = 0; this.seen = 0; this.tired = false; this.calm = 0; this.peak = null; this.dir = 0; this.swing = []; this.first = null; this.gave = null; };
  // To and fro: every time the turning goes back the other way by more than a little.
  Turn.prototype.swings = function (a, t) {
    if (this.peak === null) { this.peak = a; return; }
    var d = off(a, this.peak);
    if (!this.dir) { if (Math.abs(d) > 12) { this.dir = d > 0 ? 1 : -1; this.peak = a; } }
    else if (d * this.dir > 0) this.peak = a;
    else if (Math.abs(d) > 12) { this.dir = -this.dir; this.peak = a; this.swing.push(t); }
    while (this.swing.length && t - this.swing[0] > 1700) this.swing.shift();
  };
  Turn.prototype.see = function (s, t) {
    var none = { on: this.on, turn: 0, steps: 0 }, l = this.last;
    if (!s) { if (t - this.seen > LOST) { this.fresh(); none.on = false; } return none; }
    if (l && (far([s.x, s.y], [l.x, l.y]) > 5 * l.size || s.size > 1.8 * l.size || l.size > 1.8 * s.size)) { this.fresh(); l = null; } // another hand
    this.seen = t; s.t = t; this.last = s; this.swings(s.turn, t);
    var dt = l ? Math.max(0.03, (t - l.t) / 1000) : 1, fast = l ? far([s.x, s.y], [l.x, l.y]) / s.size / dt : 9, spin = l ? Math.abs(off(s.turn, l.turn)) / dt : 999;
    if (fast > 1.3 || spin > 50) this.calm = 0; else if (!this.calm) this.calm = dt < 0.24 ? l.t : t; // at rest since the picture before
    if (!this.on) {
      if (fast > 1.6) this.tired = false; // moved: it may mean something again
      if (this.tired || !fit(s) || Math.abs(s.turn) > 32) { if (!fit(s)) this.first = null; if (!this.first || Math.abs(s.turn) > 60 || t - this.first.t > 1000) return { on: false, turn: 0, steps: 0 }; }
      else if (!this.first || t - this.first.t > 1000) { this.first = s; return { on: false, turn: 0, steps: 0 }; }
      this.on = true; this.used = t; this.way = 0; this.zero = Math.max(-18, Math.min(18, this.first.turn)); // (held askew: going back upright isn't a turn)
    }
    var d = off(s.turn, this.zero), a = Math.abs(d);
    if (Math.abs(s.turn) > FAR || !s.some || t - this.used > LONG) { this.fresh(); this.seen = t; this.tired = true; return { on: false, turn: 0, steps: 0 }; } // put down, closed, or only resting there
    if (a < 10) this.zero += off(s.turn, this.zero) * 0.04;
    var way = a >= (this.way ? KEEP : FIRST) ? (d > 0 ? 1 : -1) : 0;
    if (way !== this.way) { this.way = way; this.next = 0; }
    // One step, and the hand swings right over to the other side: that was somebody waving slowly. The step is taken back.
    var g = this.gave; if (g && g.many === 1 && t - g.t < 1300 && d * g.way < -8) { this.gave = null; this.swing.push(t); return { on: true, turn: Math.round(d), steps: -g.way }; }
    var steps = 0, rest = this.swing.length ? SWUNG : REST;
    if (way) { this.used = t; if (this.calm && t - this.calm >= rest && t >= this.next) { steps = way; this.gave = g && g.way === way && t - g.t < 1300 ? { way: way, t: t, many: g.many + 1 } : { way: way, t: t, many: 1 }; this.next = t + (a > FAST ? 190 : 340); } }
    return { on: true, turn: Math.round(d), steps: steps };
  };
  var out = { Turn: Turn, look: look };
  if (typeof module !== 'undefined' && module.exports) module.exports = out; else root.HandTurn = out;
})(typeof self !== 'undefined' ? self : this);
