// A hand held up and turned like a big knob: clockwise is louder, anticlockwise softer (worker.js finds the hand, app.js turns the music).
// Seen from the person's own side. The camera looks back at them, so what they turn clockwise turns anticlockwise in its picture; that is put right here, once.
// The volume follows the hand like a knob, with every look: there is no waiting. An open hand that is held up upright is enough, in two pictures one after the
// other; how it was held then is where the turn is measured from. Every degree counts the same both ways: turned back as far, the music is back where it was, and
// where the hand stops, it stops. Held very far round, it goes on by itself. Whoever wants to turn further closes the hand, turns it back and opens it again.
// A hand that is taken away leaves the music where it was, also when it was turned back upright on the way.
// What it does is for the time being until the hand comes to rest. If it turns out to be something else (a wave that swings over to the other side, an arm that is
// put down, somebody walking past), it is put back. A hand that has been seen waving has to be held still first.
(function (root) {
  'use strict';
  var DEAD = 8, SLACK = 1.5, GAIN = 0.8, MOST = 75, HELD = 24, ROUND = 52, GO = 600, REST = 150, SWUNG = 480, FAR = 112, QUICK = 260, LONG = 12000, LOST = 900, DRIFT = 1.6, LINGER = 1300, BRISK = 330, HELDFOR = 450, RISE = 40; // (and as long as it may still be put back, it never gets much louder)
  function far(a, b) { var x = a[0] - b[0], y = a[1] - b[1]; return Math.sqrt(x * x + y * y); }
  function off(a, b) { var d = a - b; return d > 180 ? d - 360 : d < -180 ? d + 360 : d; }
  // p: the 21 joints, in dots of the camera's picture as it comes (not mirrored); w, h: its size.
  function look(p, w, h) {
    var k = [0, 0]; [5, 9, 13, 17].forEach(function (i) { k[0] += p[i][0] / 4; k[1] += p[i][1] / 4; });
    var size = far(p[0], k), out = 0, x = k[0] - p[0][0], y = k[1] - p[0][1];
    [[8, 6], [12, 10], [16, 14], [20, 18]].forEach(function (f) { if (far(p[f[0]], p[0]) > 1.12 * far(p[f[1]], p[0])) out++; });
    // The palm has to be in the picture; held close to the tablet, the fingertips may reach out of it.
    var inside = p.every(function (q, i) { var m = i % 4 === 1 && i > 4 || !i ? 0.02 : 0.2; return q[0] > -m * w && q[1] > -m * h && q[0] < (1 + m) * w && q[1] < (1 + m) * h; });
    return { turn: -Math.atan2(x, -y) * 180 / Math.PI, size: size, x: (k[0] + p[0][0]) / 2, y: (k[1] + p[0][1]) / 2, near: size / h,
      open: out === 4, some: out >= 3, flat: far(p[5], p[17]) > 0.42 * size, inside: inside };
  }
  function fit(s) { return s.some && s.flat && s.inside && s.near > 0.035 && s.near < 0.62; }
  // see(hand or null, ms) -> { on: the dial shows, turn: how far, move: louder or softer by so many hundredths, now; begin: a turn begins here (2: the first in a
  // while), back: put the music back to where that turn began (2: to where the first of them began) }
  function Turn() { this.fresh(); }
  Turn.prototype.fresh = function () { this.last = null; this.on = false; this.zero = 0; this.used = 0; this.seen = 0; this.tired = false; this.calm = 0; this.first = null; this.waved = 0; this.stray = 0; this.shut = 0; this.way = 0; this.pos = 0; this.next = 0; this.open = false; this.row = 0; this.till = 0; this.peak = 0; this.heads = 0; this.tip = 0; this.tipAt = 0; this.at = [0, 0]; this.other = 0; this.since = 0; this.came = 0; this.nest = 999; this.rise = 0; this.top = 0; };
  // To and fro: true where the hand turns round again (12 degrees back from its furthest) so soon after the times before that it is waving.
  Turn.prototype.zig = function (d, t) {
    if (Math.abs(d - this.nest) > 4) { this.nest = d; this.came = t; } else if (t - this.came > 260) this.at = [0, 0]; // it stopped there: that isn't waving
    if (!this.heads) { if (Math.abs(d - this.tip) > 12) { this.heads = d > this.tip ? 1 : -1; this.tip = d; this.tipAt = t; } return false; }
    if ((d - this.tip) * this.heads >= 0) { this.tip = d; this.tipAt = t; return false; }
    if (Math.abs(d - this.tip) < 12) return false;
    var now = this.tipAt, one = now - this.at[0], two = this.at[0] - this.at[1], over = Math.min(this.tip * this.heads, -this.other * this.heads); this.at = [now, this.at[0]]; this.other = this.tip; this.heads = -this.heads; this.tip = d; this.tipAt = t;
    return one < BRISK || (one < 1.5 * BRISK && two < 1.5 * BRISK) || (one < 2 * BRISK && two < 2 * BRISK && over > 6); // (slower, but past the middle each time)
  };
  Turn.prototype.see = function (s, t) {
    var l = this.last, back = 0, self = this, out = function (on, turn, move, begin) { return { on: on, turn: Math.round(turn), move: move || 0, begin: begin || 0, back: back }; };
    var undo = function (all) { if (all && self.row) { back = 2; self.row = 0; } else if (self.open) back = Math.max(back, self.row === 1 ? 2 : 1); if (self.open && self.row === 1) self.row = 0; self.open = false; };
    if (!s) { if (this.open && t - this.seen > 420) undo(); if (t - this.seen > LOST) { this.fresh(); return out(false, 0); } return out(this.on, 0); }
    if (l && (far([s.x, s.y], [l.x, l.y]) > 5 * l.size || s.size > 1.8 * l.size || l.size > 1.8 * s.size)) { undo(); this.fresh(); l = null; } // another hand
    this.seen = t; s.t = t; this.last = s;
    var dt = l ? Math.max(0.03, (t - l.t) / 1000) : 1, by = l ? off(s.turn, l.turn) : 0, spin = l ? Math.abs(by) / dt : 999, drift = 9;
    if (l) { // a hand that turns from the wrist or the elbow goes sideways along with its turn. What it moves besides that is not turning.
      var up = (s.turn + l.turn) / 2 * Math.PI / 180, dx = -(s.x - l.x) / s.size, dy = -(s.y - l.y) / s.size, side = dx * Math.cos(up) - dy * Math.sin(up), along = dx * Math.sin(up) + dy * Math.cos(up), a0 = by * Math.PI / 180, r = Math.abs(a0) > 0.01 ? Math.max(-0.5, Math.min(5, side / a0)) : 0;
      side -= r * a0; drift = Math.sqrt(side * side + along * along) / dt;
    }
    if (drift > 1.3 || spin > 50) this.calm = 0; else if (!this.calm) this.calm = dt < 0.24 ? l.t : t; // at rest since the picture before
    this.stray = drift > DRIFT ? this.stray + dt : 0;
    if (!this.on) {
      if (drift > 1.6) this.tired = false; // moved: it may mean something again
      if (this.tired || !fit(s) || Math.abs(s.turn) > 40) { if (!fit(s)) this.first = null; if (!this.first || Math.abs(s.turn) > 60 || t - this.first.t > 1000) return out(false, 0); }
      else if (!this.first || t - this.first.t > 1000) { this.first = s; return out(false, 0); }
      this.on = true; this.used = this.since = t; this.zero = Math.max(-30, Math.min(30, this.first.turn)); // (held a little askew: that is where it starts)
    }
    if (t - this.since < 250 && this.zero * (this.zero - s.turn) > 0) this.zero = this.zero > 0 ? Math.max(0, s.turn) : Math.min(0, s.turn); // (it is still being put upright)
    var d = off(s.turn, this.zero), a = Math.abs(d), way = a >= DEAD ? (d > 0 ? 1 : -1) : 0, begin = 0, move = 0, still = this.calm ? t - this.calm : 0;
    this.shut = Math.abs(s.turn) > FAR || !s.some ? this.shut + 1 : 0; // (one blurred picture may look like that)
    if (this.shut > 2 || t - this.used > LONG) { undo(); var fist = !s.some; this.fresh(); this.seen = t; this.tired = !fist; return out(false, 0); } // put down, closed, or only resting there
    if (a < DEAD) this.zero += d * 0.04; // (within these few degrees nothing turns)
    if (t - this.came > (a >= DEAD ? HELDFOR : 700)) { this.open = false; this.row = this.till = 0; } // held there: a turn, whatever comes next
    // Waving: over to the other side about as far, or to and fro faster than anybody turns a knob.
    if (way && way !== this.way && (!this.way || a >= Math.max(DEAD, Math.min(24, 0.36 * this.peak)) || t > this.till)) {
      // Clockwise and then the other way is how somebody tries it out, or changes their mind: only when it swings over at once, or goes on doing it (zig), is it a wave.
      if (this.way && t < this.till) { if (t - this.top < QUICK) { undo(true); this.waved = t; } else { this.open = false; this.till = t + LINGER; } }
      this.way = way; this.next = 0; this.peak = a;
    }
    var b = d * this.way; if (b > this.peak) this.peak = b; if (b > this.peak - 3) this.top = t;
    var turned = this.heads; if (this.zig(d, t) || (this.waved && turned && this.heads !== turned && t - this.waved < 2400)) { undo(true); this.waved = t; } // (and it is still waving while it goes on)
    if (this.open && this.stray > 0.2) { undo(); this.waved = t; } // on its way somewhere
    if (this.open && still >= (a >= DEAD ? REST : 500)) { this.open = false; this.till = t + LINGER; } // it came to rest: that was meant
    if (this.row && !this.open && t > this.till) this.row = 0;
    var wait = this.waved && t - this.waved < 2400;
    if (wait && still >= SWUNG && (a >= HELD || a < DEAD)) { this.waved = 0; wait = false; }
    var to = way * (Math.min(MOST, a) - DEAD); // a hand is never quite still: the first few degrees, to either side, are nothing
    if (wait || this.stray > 0.2) this.pos = to; // what it turned meanwhile doesn't count
    else if (!this.stray) {
      var by1 = to - this.pos, go = Math.abs(by1) > SLACK ? by1 - (by1 > 0 ? SLACK : -SLACK) : !to ? by1 : 0;
      if (go) {
        if (!this.open && still < REST) { this.open = true; begin = this.row++ ? 1 : 2; if (begin === 2) this.rise = 0; }
        move = GAIN * go; if (this.open && this.row) { if (move > 0) move = Math.min(move, Math.max(0, RISE - this.rise)); this.rise += move; } // (what is held back now comes as soon as it is sure)
        this.pos += move / GAIN; this.till = t + LINGER; this.used = t;
      }
      if (a >= ROUND && still >= GO && t >= this.next) { if (this.next) move += way * 4; this.next = t + 300; this.used = t; } else if (still < GO) this.next = 0;
    }
    return out(true, d, move, begin);
  };
  var out = { Turn: Turn, look: look };
  if (typeof module !== 'undefined' && module.exports) module.exports = out; else root.HandTurn = out;
})(typeof self !== 'undefined' ? self : this);
