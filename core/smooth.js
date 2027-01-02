'use strict';
// How smoothly the lights list ran on each screen: what public/smooth.js measured the last time it was open there. Only numbers and the names of the hub's own files: nothing about the home.
const store = require('./store');
const KINDS = ['tablet', 'phone', 'computer'], num = (v, most) => Math.max(0, Math.min(most, Math.round(Number(v)) || 0)), word = (v, n) => String(v || '').replace(/[^\w .,()+-]/g, '').slice(0, n);
function note(b) {
  if (!b || !KINDS.includes(b.screen)) return; const s = store.load().settings, all = s.smooth || (s.smooth = {});
  all[b.screen] = { at: Date.now(), secs: num(b.secs, 600), hz: num(b.hz, 500), tiles: num(b.tiles, 200), frames: num(b.frames, 1e6), late: num(b.late, 1e6), worst: num(b.worst, 1e6), draw: num(b.draw, 1e6), moving: num(b.moving, 1000), video: num(b.video, 50), build: word(b.build, 20), version: word(b.version, 12),
    busy: (Array.isArray(b.busy) ? b.busy : []).slice(0, 4).map((x) => ({ what: word((x || {}).what, 60), ms: num((x || {}).ms, 1e6) })) };
  store.save();
}
module.exports = { note, view: () => store.load().settings.smooth || {} };
