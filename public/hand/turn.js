// A hand held up and turned like a big knob: clockwise is louder, anticlockwise softer (worker.js finds the hand, app.js turns the music).
// Seen from the person's own side. The camera looks back at them, so what they turn clockwise turns anticlockwise in its picture; that is put right here, once.
// It begins with an open hand that is held up upright and still for a moment; how it was held then is where the turn is measured from.
// It is a real knob: the music goes along with the hand both ways, at once and all the time ("I went to twist it back and it didn't do anything. It's got to be as responsive as
// possible", 31 December 2026). One comfortable twist is about half of the way from soft to loud, and held far round it goes on, so nobody has to turn, go back and turn again.
// The hand can be taken away at any moment: the music stays where it is. A wave, to and fro past upright, or an arm that is put down sideways, is put back.
(function (root) {
  'use strict';
  var DEAD = 6, SLACK = 2, REST = 3, MOST = 80, FAR = 112, LONG = 12000, HOLD = 350, QUICK = 80, SETTLE = 220, UPRIGHT = 38, LOST = 1500, DRIFT = 1.6, LINGER = 1300, BRISK = 410, RISE = 28, CIRCLE = 30, ROUND = 60, GO = 500;
  var AWAY = 900, LITTLE = 18, GAP = 500; // what it turned back by just before it was taken away, and no more than this; out of sight for longer than this: from here on
  // How loud for how far round, in hundredths: nothing near upright, a little for a little way, and from there on every degree the same ("the bar to 0 to 100% is real funny",
  // 31 December 2026: it went quicker further on, and in jumps). 25 degrees is 9, 45 is 25, 65 is 41. ("I just moved a tiny bit and it moves really exactly. So I have to
  // move my hand a little bit longer": that is why near upright is nothing. "Make it more quicker and more responsive", the same day: it was the first 12 degrees, a quarter of a second
  // of turning before anything happened.)
  function loud(d) { var a = Math.min(MOST, Math.abs(d)), v = a < DEAD ? 0 : a < 20 ? 0.5 * (a - DEAD) : 0.5 * (20 - DEAD) + 0.8 * (a - 20); return d < 0 ? -v : v; }
  // What the camera shows is a moment old by the time it has been looked at. A hand that turns briskly has gone on meanwhile, so the music does too; as it slows down that goes to nothing.
  function lead(rate) { var r = Math.abs(rate), v = Math.min(8, 0.04 * r * Math.max(0, Math.min(1, (r - 60) / 50))); return rate < 0 ? -v : v; }
  function least(a, b) { return Math.abs(a) < Math.abs(b) ? a : b; }
  function far(a, b) { var x = a[0] - b[0], y = a[1] - b[1]; return Math.sqrt(x * x + y * y); }
  function off(a, b) { var d = a - b; return d > 180 ? d - 360 : d < -180 ? d + 360 : d; }
  // p: the 21 joints, in dots of the camera's picture as it comes (not mirrored); w, h: its size.
  function look(p, w, h) {
    var k = [0, 0]; [5, 9, 13, 17].forEach(function (i) { k[0] += p[i][0] / 4; k[1] += p[i][1] / 4; });
    var size = far(p[0], k), out = 0, x = k[0] - p[0][0], y = k[1] - p[0][1];
    [[8, 6], [12, 10], [16, 14], [20, 18]].forEach(function (f) { if (far(p[f[0]], p[0]) > 1.12 * far(p[f[1]], p[0])) out++; });
    // The knuckles have to be in the picture; held close to the tablet, or lower than its camera, the fingertips or the wrist may reach out of it.
    var inside = p.every(function (q, i) { var m = i % 4 === 1 && i > 4 ? 0.02 : i ? 0.25 : 0.35; return q[0] > -m * w && q[1] > -m * h && q[0] < (1 + m) * w && q[1] < (1 + m) * h; });
    return { turn: -Math.atan2(x, -y) * 180 / Math.PI, size: size, x: (k[0] + p[0][0]) / 2, y: (k[1] + p[0][1]) / 2, near: size / h, tall: far(p[12], p[0]) / h,
      real: real(p, size), open: out === 4, some: out >= 3, flat: far(p[5], p[17]) > 0.42 * size, edge: far(p[5], p[17]) < 0.22 * size, inside: inside };
  }
  // Is it really an open hand that is held up, and not something that looks like one, or a hand that is busy? Four straight fingers in a row, together or spread wide ("like a spaced out hand"), going about the way the hand goes, and near enough.
  function real(p, size) {
    var ux = 0, uy = 0, side = [], ok = 0; [5, 9, 13, 17].forEach(function (i) { ux += (p[i][0] - p[0][0]) / 4; uy += (p[i][1] - p[0][1]) / 4; }); var u = Math.sqrt(ux * ux + uy * uy) || 1; ux /= u; uy /= u;
    [5, 9, 13, 17].forEach(function (i) {
      var way = far(p[i], p[i + 3]), all = far(p[i], p[i + 1]) + far(p[i + 1], p[i + 2]) + far(p[i + 2], p[i + 3]), along = (p[i + 3][0] - p[i][0]) * ux + (p[i + 3][1] - p[i][1]) * uy;
      side.push(p[i][1] * ux - p[i][0] * uy); if (way > 0.86 * all && way > 0.4 * size && way < 2.4 * size && along > (i === 9 || i === 13 ? 0.68 : 0.5) * way) ok++;
    });
    var a = side[1] - side[0], b = side[2] - side[1], c = side[3] - side[2]; return ok === 4 && a * b > 0 && b * c > 0;
  }
  // (Nearer than a hand's length is a hand that is doing something at the tablet. "I just got a false alert on the volume, I was just fiddling", 31 December 2026: it was 0.8, and less sure.)
  // Further than about a metre is somebody in the room. "Someone was having a drink about 1.5 metres away and it picks up the volume. You need to make sure it's a palm in front of it", the same day: so it is
  // near, and it shows its palm: the back of a hand, as round a glass, is nothing. (palm: the back of a real hand is about -2, a palm 2 to 7; the second network can tell, see worker.js)
  var CLOSE = 0.5, FARTHEST = 0.2, SURE = 0.8, BACK = -0.7;
  function fit(s) { return s.open && s.real && s.flat && s.inside && s.tall > FARTHEST && s.near < CLOSE && !(s.sure < SURE) && !(s.palm <= BACK); }
  // see(hand or null, ms) -> { on: the dial shows, turn: how far, move: louder or softer by so many hundredths, now; begin: 2 where the hand begins to turn,
  // back: 2 to put the music back to how it was then; mark: the hand is (nearly) at rest, so what the music is at now is what was meant; back: 1 to put it back to that }
  function Turn() { this.fresh(); }
  Turn.prototype.fresh = function () {
    this.last = this.first = null; this.on = this.tired = false; this.angle = this.zero = this.used = this.seen = this.since = this.calm = this.stray = this.shut = this.waved = this.looks = this.miss = 0;
    this.pos = this.given = this.began = this.till = this.rise = 0; this.rate = this.total = this.marked = this.markAt = this.set = 0; this.from = null; // the turning
    this.heads = this.tip = this.tipAt = this.other = this.came = 0; this.nest = 999; this.at = [0, 0]; // waving
    this.falls = false; this.vx = this.vy = this.round = this.circle = this.slow = 0; this.dir = null; // circles
  };
  // To and fro: true where the hand turns round again (12 degrees back from its furthest) so soon after the times before that it is waving.
  Turn.prototype.zig = function (d, t) {
    if (Math.abs(d - this.nest) > 4) { this.nest = d; this.came = t; } else if (t - this.came > 260) this.at = [0, 0]; // it stopped there: that isn't waving
    if (!this.heads) { if (Math.abs(d - this.tip) > 12) { this.heads = d > this.tip ? 1 : -1; this.tip = d; this.tipAt = t; } return false; }
    if ((d - this.tip) * this.heads >= 0) { this.tip = d; this.tipAt = t; return false; }
    if (Math.abs(d - this.tip) < 12) return false;
    var now = this.tipAt, one = now - this.at[0], two = this.at[0] - this.at[1], z = this.zero, h = this.heads, even = function (u, v) { return Math.min(u, v) > Math.max(6, 0.55 * Math.max(u, v)); }, over = even((this.tip + z) * h, -(this.other + z) * h); this.at = [now, this.at[0]]; this.other = this.tip; this.heads = -this.heads; this.tip = d; this.tipAt = t;
    return over && one < BRISK && two < 1.5 * BRISK; // (quickly, and about as far past upright each time: turned up and down again more slowly is a knob)
  };
  // Circles, as the owner of the hand sees them: how far round it went since the last look (degrees, clockwise more than 0), once it has gone nearly all the way round.
  Turn.prototype.circles = function (dx, dy, dt) {
    this.vx = 0.5 * this.vx + 0.5 * dx / dt; this.vy = 0.5 * this.vy + 0.5 * dy / dt;
    if (Math.sqrt(this.vx * this.vx + this.vy * this.vy) < 0.8) { this.slow += dt; if (this.slow > 0.3) { this.round = this.circle = 0; this.dir = null; } return 0; }
    var dir = Math.atan2(this.vx, this.vy) * 180 / Math.PI, by = this.dir === null ? 0 : off(dir, this.dir); this.dir = dir; this.slow = 0;
    if (Math.abs(by) > 100) { this.round = this.circle = 0; return 0; } // it went back the way it came
    if (by * this.round < 0) this.round *= 0.5; this.round += by; if (this.circle * this.round < 90) this.circle = 0;
    if (Math.abs(this.round) > 300) { this.circle = this.round > 0 ? 1 : -1; this.round = 360 * this.circle; }
    return this.circle && by * this.circle > 0 ? by : 0;
  };
  Turn.prototype.see = function (s, t) {
    var l = this.last, back = 0, self = this, begin = 0, move = 0, mark = false, out = function (on, turn) { return { on: on, turn: Math.round(turn), move: move, begin: begin, back: back, mark: mark }; };
    var undo = function () { if (t < self.till && t - self.began < 3000) back = 2; self.till = 0; self.markAt = 0; }, rest = function () { mark = true; self.marked = self.total; self.markAt = t; };
    var turn = function (by) { // the music goes along
      if (t > self.till) { begin = 2; self.began = t; self.rise = 0; }
      if (by > 0 && t - self.began < 800) by = Math.min(by, Math.max(0, RISE + 0.08 * (t - self.began) - self.rise)); // (never all of it with a bang: the rest comes a moment later)
      self.rise += by; move += by; self.total += by; self.till = t + LINGER; self.used = t; return by;
    };
    // The hand goes: it is taken away, closed, or the arm is put down. What it turned back by as it went isn't meant, and nor is an arm that falls sideways: the music is what it was when
    // the hand was last at rest ("it says it's at something and then it goes to something else", 31 December 2026: it went back to how it was before the turn).
    var leave = function (falls) {
      var by = self.total - self.marked, d = off(self.angle, self.zero); if (self.markAt && t - self.markAt < AWAY + 400 && by && (falls || (by * d <= 0 && Math.abs(by) <= LITTLE))) { back = 1; self.total = self.marked; self.markAt = 0; }
    };
    var gap = l ? t - l.t : 0;
    if (!s) { if (!this.on && ++this.miss > 1) this.first = null; // (one look that missed it is nothing)
      if (this.on && this.markAt && t - this.seen > 120) { leave(this.falls); this.markAt = 0; this.falls = false; } if (t - this.seen > LOST) { this.fresh(); return out(false, 0); } return out(this.on, 0); }
    if (l && (far([s.x, s.y], [l.x, l.y]) > 5 * l.size || s.size > 1.8 * l.size || l.size > 1.8 * s.size)) { this.fresh(); l = null; } // another hand
    this.seen = t; s.t = t; this.last = s;
    var dt = l ? Math.max(0.03, (t - l.t) / 1000) : 1, by = l ? off(s.turn, l.turn) : 0, spin = l ? Math.abs(by) / dt : 999, drift = 9, round = 0;
    if (l) { // a hand that turns from the wrist or the elbow goes sideways along with its turn. What it moves besides that is not turning.
      var up = (s.turn + l.turn) / 2 * Math.PI / 180, dx = -(s.x - l.x) / s.size, dy = -(s.y - l.y) / s.size, side = dx * Math.cos(up) - dy * Math.sin(up), along = dx * Math.sin(up) + dy * Math.cos(up), a0 = by * Math.PI / 180, r = Math.abs(a0) > 0.01 ? Math.max(-0.5, Math.min(5, side / a0)) : 0;
      side -= r * a0; drift = Math.sqrt(side * side + along * along) / dt; round = this.circles(dx, dy, dt);
    }
    if (drift > 1.3 || spin > 50) this.calm = 0; else if (!this.calm) this.calm = dt < 0.24 ? l.t : t; // at rest since the picture before
    this.stray = drift > DRIFT ? this.stray + dt : 0; this.falls = Math.abs(s.turn) > 100 || (Math.abs(s.turn) > 70 && by * s.turn > 0 && spin > 50); // (an arm that is put down sideways goes out of sight like that. Nobody turns a knob further than 100)
    if (!this.on) { // "There has to be an actual hand in front of the camera" (31 December 2026): only a hand that is held up open, upright and still for a moment. Anything else is nothing.
      if (drift > 1.6 || Math.abs(off(s.turn, this.angle)) > 14) this.tired = false; // moved: it may mean something again
      var f = this.first;
      if (this.tired || !fit(s) || Math.abs(s.turn) > UPRIGHT) { if (this.tired || ++this.miss > 1) this.first = null; return out(false, 0); }
      // "When I stick my hand up it needs to come up straight away" (31 December 2026): one that came up and stopped is there at the second look. One that came swinging to
      // where it is now, sideways or out of upright, may be waving, and has to be still for longer.
      if (!this.from || t - this.from.seen > 700) this.from = s; this.from.seen = t; var o = this.from, quick = !(s.sure < 0.9) && Math.abs(s.turn) < 27 && Math.abs(s.turn) < Math.abs(o.turn) + 12 && Math.abs(s.x - o.x) < 0.9 * s.size;
      // It may still be coming up ("it has to be like right there", 31 December 2026): then the dial is there before the hand has stopped, and the music waits until it has.
      var rises = quick && !!f && f.y - s.y > 0.05 * s.size && Math.abs(s.x - f.x) < f.y - s.y && far([s.x, s.y], [f.x, f.y]) < 1.5 * s.size && Math.abs(off(s.turn, f.turn)) < 22;
      if (!f || (!rises && (Math.abs(off(s.turn, f.turn)) > 9 || far([s.x, s.y], [f.x, f.y]) > 0.3 * s.size))) { this.first = s; this.looks = 1; this.miss = 0; return out(false, 0); }
      if (++this.looks < (quick ? 2 : 3) || t - f.t < (rises ? 30 : quick ? QUICK : HOLD)) return out(false, 0);
      this.on = true; this.used = this.since = t; this.angle = s.turn; this.zero = Math.max(-UPRIGHT, Math.min(UPRIGHT, (f.turn + s.turn) / 2)); // (held a little askew: that is where it starts)
      this.set = f.t + SETTLE;
    }
    if (this.set && drift > 1.3 && t - this.since < 1200) this.set = Math.max(this.set, t + 120); // (still on its way)
    if (t < this.set) { this.angle = s.turn; this.zero = Math.max(-UPRIGHT, Math.min(UPRIGHT, s.turn)); this.pos = this.given = 0; rest(); return out(true, 0); } // (still being put upright)
    this.set = 0;
    // A hand that is held still is seen a few degrees to either side: small differences count for less, a real turn at once and in full.
    var step = off(s.turn, this.angle); this.angle = off(this.angle + step * Math.min(1, 0.3 + Math.abs(step) / 11), 0);
    var d = off(this.angle, this.zero), a = Math.abs(d), way = d > 0 ? 1 : -1, still = this.calm ? t - this.calm : 0, went = this.rate; this.rate = 0.5 * this.rate + 0.5 * by / dt;
    this.shut = Math.abs(s.turn) > FAR || !s.some ? this.shut + 1 : 0; // (one blurred picture may look like that)
    if (this.shut > 2 || t - this.used > LONG) { leave(Math.abs(s.turn) > FAR); this.fresh(); this.seen = t; this.tired = s.some; this.angle = s.turn; return out(false, 0); } // put down, closed, or only resting there
    if (a < DEAD) this.zero += d * 0.04; // (within these few degrees nothing turns)
    var here = function () { self.pos = d; self.given = loud(d); }; // from here on, whatever it was before
    if (this.circle) { if (round) turn(round / 360 * CIRCLE); this.waved = 0; here(); rest(); return out(true, d); } // round and round
    var turned = this.heads; if (this.zig(d, t) || (this.waved && turned && this.heads !== turned && t - this.waved < 1200)) { if (!this.waved) undo(); this.waved = t; } // (and it is still waving while it goes on)
    if (this.waved && (t - this.waved > 1200 || still >= 300)) this.waved = 0;
    if (this.stray > 0.2 && this.markAt) leave();
    if (this.waved || this.stray > 0.2 || gap > GAP) { here(); return out(true, d); } // what it turned meanwhile doesn't count
    if (this.stray || s.edge || this.falls) return out(true, d);
    var e = d + (by * this.rate > 0 && a < MOST ? lead(least(by / dt, this.rate)) : 0), play = still > 200 ? REST : SLACK; // (it ends with the turn: what it did a moment ago doesn't push it on. At rest it takes a little more to begin again)
    if (e > this.pos + play) this.pos = e - play; else if (e < this.pos - play) this.pos = e + play;
    var to = loud(this.pos), more = to - this.given;
    if (Math.abs(more) > 0.05) {
      if (went * this.rate < 0 && more * went < 0) rest(); more = turn(more); this.given += more; // (where it turns round is where it was meant to go)
    }
    if (Math.abs(this.rate) < 30 && Math.abs(by) / dt < 45) rest(); // (not where it just begins to go)
    if (a >= ROUND && still >= GO) turn(way * Math.min(0.25, dt) * Math.min(28, 12 + (still - GO) / 100)); // held very far round it goes on, evenly, and quicker after a while
    return out(true, d);
  };
  var out = { Turn: Turn, look: look, CLOSE: CLOSE, FARTHEST: FARTHEST, BACK: BACK };
  if (typeof module !== 'undefined' && module.exports) module.exports = out; else root.HandTurn = out;
})(typeof self !== 'undefined' ? self : this);
