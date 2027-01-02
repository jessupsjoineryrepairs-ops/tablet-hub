// From 10 PM to 8 AM the hub makes no sound by itself, every night and on every screen ("Can the hub have no sounds from 10.00 till 8.00am", 2 January 2027).
// What would have made one still shows. These hours are apart from night mode's, which are about how dark the screen is. Everything the hub starts by itself asks
// here first, the screens (app.js: hushed) and the hub (server.js: hushed). Not asked: alarms and timers, Nova answering, and music or a clip that somebody starts.
(function (root) {
  'use strict';
  var FROM = 22 * 60, TO = 8 * 60; // minutes after midnight
  var ALL_THE_SAME = {
    asked: true, // pressed just now: a test, a volume slider let go of
    reminder: true, // set for this very moment
    bell: false // the doorbell. true: it rings at night too
  }; // anything else, such as a card that comes up, a message or an announcement: silent
  function night(d) { var m = d.getHours() * 60 + d.getMinutes(); return m >= FROM || m < TO; }
  function silent(what, d) { return night(d) && ALL_THE_SAME[what] !== true; }
  root.HubHush = { silent: silent };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HubHush;
})(typeof window !== 'undefined' ? window : {});
