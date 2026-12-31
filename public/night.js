// How the wall tablet goes dark at night (used by app.js, checked by test/night.test.js).
// Its screen is an LCD: a lamp shines behind the whole picture. A dark sheet over the picture alone leaves that lamp on, which is why black looked grey
// ("at the moment it looks like really grey", 31 December 2026). The Home app (1.15: HubApp.screenLight) turns the lamp itself down. With the lamp low the
// sheet can be thinner: the picture keeps its colours and is darker all the same. The lamp can't go out completely while the hub is showing: with the
// screen off Android puts the page to sleep, and then Nova hears nobody.
(function (root) {
  'use strict';
  // Settings → Night mode: how dark -> the lamp in % (0: as low as it goes), the sheet with the lamp down, and the sheet when only a sheet can be used.
  var LOOKS = [[0.5, 12, 0.2, 0.5], [0.75, 0, 0.25, 0.75], [0.9, 0, 0.6, 0.9], [1, 0, 1, 1]];
  var CARD = 14, CARD_MS = 30000; // something to read comes up in the dark: this bright, for this long
  function look(level, lamp) {
    var l = LOOKS.reduce(function (a, b) { return Math.abs(b[0] - level) < Math.abs(a[0] - level) ? b : a; });
    return { light: lamp ? l[1] : -1, sheet: lamp ? l[2] : l[3], black: l[0] === 1 };
  }
  // What the lamp should do while the screen is dark. seen: what lies on top of the sheet right now: full (a timer going off, an app or a window that fills
  // the screen: as bright as by day) and cards (their names). A card that stays, such as rain, doesn't light the room all night: only when it's new.
  function Watch() { this.had = []; this.until = 0; }
  Watch.prototype.light = function (n, level, seen) {
    var had = this.had, base = look(level, true).light;
    if (seen.cards.some(function (c) { return had.indexOf(c) < 0; })) this.until = n + CARD_MS;
    this.had = seen.cards;
    if (seen.full) return -1;
    return seen.cards.length && (n < this.until || seen.busy) ? Math.max(CARD, base) : base;
  };
  root.HubNight = { look: look, Watch: Watch, CARD: CARD, CARD_MS: CARD_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HubNight;
})(typeof window !== 'undefined' ? window : {});
