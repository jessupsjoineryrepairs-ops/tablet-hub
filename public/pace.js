// How fast a camera's live video plays, so that it stays as close to now as its Wi-Fi allows (used by app.js, checked by test/pace.test.js).
// Video comes in bursts, so what is in hand goes up and down by itself. Just after a burst there has to be enough for the wait until the next one ("want"),
// and no more: that is what is looked at, over the last few seconds. What is left just before the next burst (at least a little) is the other half of it.
// It used to speed up only when that rest alone was more than "want", which left a camera that sends once a second (Arlo) twice as far behind as it had to be.
(function (root) {
  'use strict';
  // The most that has to be in hand, for a video that stays away this long now and then.
  function want(gap) { return Math.min(2, Math.max(0.6, gap + 0.35)); }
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
  // The Arlo cameras: "I don't mind if it stutters a bit. It just can't be lagging behind. What I see in the camera has to be what's outside" (28 December 2026).
  // Their pictures come over the internet from a camera on a battery, and stay away for seconds now and then. Nothing is kept in hand for that: the picture
  // stands still until there is a new one, and then it's the newest.
  function Now() { this.gaps = []; this.pace = new Pace(); }
  // away: seconds without a picture until this one.
  Now.prototype.came = function (n, away) { var g = this.gaps; if (away > 0.12) g.push({ t: n, v: away }); while (g.length && n - g[0].t > 60000) g.shift(); };
  Now.prototype.gap = function () { return this.gaps.map(function (x) { return x.v; }).sort(function (a, b) { return b - a; })[2] || 0; };
  Now.prototype.want = function () { return Math.min(1, Math.max(0.5, this.gap() + 0.2)); };
  Now.prototype.tooFar = function (lag) { return lag > this.want() + 0.8; };
  Now.prototype.clear = function () { this.pace.clear(); };
  Now.prototype.next = function (n, lag) { return this.pace.next(n, lag, this.want() - 0.35, false); };
  Pace.Now = Now;
  Pace.want = want; Pace.tooFar = tooFar;
  root.HubPace = Pace;
  if (typeof module !== 'undefined' && module.exports) module.exports = Pace;
})(typeof window !== 'undefined' ? window : globalThis);
