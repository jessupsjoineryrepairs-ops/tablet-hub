'use strict';
// One count of everything that is asked with the Weather Underground key, kept through restarts. The key may ask 1,500 times a day; the key's own pages don't say when such a day begins,
// so what counts is the last 24 hours, whichever those are. Two share it: the station here (core/weather.js: the reading, the history, the forecasts) and the stations elsewhere
// (core/gauges.js: the rain cards need those, so theirs is kept free for them). Together 1,300 at most: the same key may be in use on something else in the house.
const store = require('./store');
const HOUR = 3600000, DAY = 24 * HOUR, OWN = 850, OTHERS = 450, TOGETHER = 1300, SPELL = 8, FLOOR = 18;

// { hour: [the station here, the others] }. A hub that asked before it kept count starts with about what it asked then, or the first day could be too much.
function book(now) {
  const db = store.load(); if (db.wuAsked) return db.wuAsked; db.wuAsked = {}; if (db.weatherLast) for (let i = 1, h = Math.floor(now / HOUR); i <= 24; i++) db.wuAsked[h - i] = [30, 10]; return db.wuAsked;
}
function count(others, now) {
  now = now || Date.now(); const b = book(now), h = Math.floor(now / HOUR); for (const k of Object.keys(b)) if (k < h - 24 || k > h) delete b[k];
  (b[h] = b[h] || [0, 0])[others ? 1 : 0]++;
}
// In the last 24 hours, and the rest of the hour those began in. later: what is still in it so many hours from now.
function used(others, now, later) {
  now = now || Date.now(); const b = book(now), h = Math.floor(now / HOUR); let n = 0; for (const k of Object.keys(b)) if (k >= h - 24 + (later || 0) && k <= h) n += b[k][others ? 1 : 0]; return n;
}
// It said "too many" in the last week: something else asks with this key too, so this takes less.
const tight = (now) => (now || Date.now()) - (store.load().rainTight || 0) < 7 * DAY;
const most = (now) => tight(now) ? 500 : Math.min(OWN, TOGETHER - used(true, now));
// How many times an hour the station here can be asked from now on. Every hour that drops out of the 24 makes room again; so for each of those moments: what is left until then, used up over the next
// SPELL hours, with enough kept back to go on slowly (FLOOR an hour) after that. Without that a windy morning would leave nothing for the evening.
function room(now) {
  now = now || Date.now(); const m = most(now), gone = now % HOUR / HOUR; let r = Infinity;
  for (let j = 0; j <= 24; j++) { const h = j + 1 - gone; r = Math.min(r, (m - used(false, now, j) - FLOOR * Math.max(0, h - SPELL)) / Math.min(h, SPELL)); } return Math.max(0, r);
}
// What the others have left. Theirs is 450 (200 in a tight week), and more on a day when the two together are nowhere near: each restart of the hub asks afresh.
const spare = (now) => Math.max((tight(now) ? 200 : OTHERS) - used(true, now), tight(now) ? 0 : TOGETHER - 100 - used(true, now) - used(false, now));
module.exports = { count, used, room, spare, tight, most };
