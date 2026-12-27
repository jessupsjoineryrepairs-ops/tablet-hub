// How fast a camera's live video plays, so that it stays as close to now as its Wi-Fi allows (used by app.js, checked by test/pace.test.js).
// Video comes in bursts, so what is in hand goes up and down by itself. Just after a burst there has to be enough for the wait until the next one ("want"),
// and no more: that is what is looked at, over the last few seconds. What is left just before the next burst (at least a little) is the other half of it.
// It used to speed up only when that rest alone was more than "want", which left a camera that sends once a second (Arlo) twice as far behind as it had to be.
(function (root) {
  'use strict';
  // The most that has to be in hand, for a video that stays away this long now and then.
  function want(gap) { return Math.min(4, Math.max(0.6, gap + 0.35)); }
  // So far behind that playing faster takes too long: skip to now. Never for what's simply between two bursts (that is up to "gap" more than "want").
  // "It goes from 0 point something seconds behind to like 7 seconds" (28 December 2026): it used to wait until it was 4 s more than "want", up to 8 s.
  function tooFar(lag, gap) { return lag > want(gap) + Math.max(1.5, Math.min(2.5, gap)); }
  function Pace() { this.hand = []; this.rate = 1; }
  Pace.prototype.clear = function (rate) { this.hand = []; this.rate = rate || 1; };
  // n: now in ms, lag: seconds in hand, gap: how long it stays away now and then. turned: the camera was being turned until just now. -> how fast to play
  Pace.prototype.next = function (n, lag, gap, turned) {
    var h = this.hand, w = want(gap), most = 0, least = 99, spare;
    h.push({ t: n, v: lag }); while (n - h[0].t > 4000) h.shift();
    h.forEach(function (x) { most = Math.max(most, x.v); least = Math.min(least, x.v); });
    spare = Math.min(most - w, least - 0.2);
    if (turned || most < w - 0.4) this.rate = most < w - 1 ? 0.88 : 0.94;
    else if (this.rate < 1 && most >= w) this.rate = 1;
    else if (n - h[0].t > 3500 && spare > 0.3) this.rate = spare > 2.5 ? 1.6 : spare > 1.2 ? 1.3 : 1.12;
    else if (this.rate > 1 && spare < 0.15) this.rate = 1;
    return this.rate;
  };
  // The Arlo cameras (28 December 2026): their pictures come over the internet from a camera on a battery, and now and then stay away for a second or
  // three. Keeping as little in hand as for a camera at home made them run dry, speed up and skip, again and again. So these remember the waits of the
  // last three minutes rather than one, keep the second longest in hand (3 s at most), and catch up so gently that it can't be seen.
  function Calm() { this.gaps = []; this.pace = new Pace(); }
  // away: seconds without a picture until this one. (Over 5 s: Arlo ended the viewing and was asked again. No reason to stay further behind.)
  Calm.prototype.came = function (n, away) { var g = this.gaps; if (away > 0.12 && away <= 5) g.push({ t: n, v: away }); while (g.length && n - g[0].t > 180000) g.shift(); };
  Calm.prototype.gap = function () { var a = 0, b = 0; this.gaps.forEach(function (x) { if (x.v > a) { b = a; a = x.v; } else if (x.v > b) b = x.v; }); return b; };
  Calm.prototype.want = function () { return Math.min(3, want(this.gap())); };
  Calm.prototype.tooFar = function (lag) { return lag > this.want() + 2.5; };
  Calm.prototype.clear = function () { this.pace.clear(); };
  Calm.prototype.next = function (n, lag) { return Math.min(1.15, this.pace.next(n, lag, this.want() - 0.35, false)); };
  Pace.Calm = Calm;
  Pace.want = want; Pace.tooFar = tooFar;
  root.HubPace = Pace;
  if (typeof module !== 'undefined' && module.exports) module.exports = Pace;
})(typeof window !== 'undefined' ? window : globalThis);
