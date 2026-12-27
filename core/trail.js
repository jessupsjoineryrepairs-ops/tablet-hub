'use strict';
// Where the bike has been: every spot its tag was seen at, kept on this tablet only (data/bike-trail.json, never in the code or anywhere else), so the map can draw a
// line of it afterwards (public/bike.js). A tag is seen when somebody's phone passes it, so the spots come now and then, and the line joins them in order.
const fs = require('fs'), path = require('path');
const DIR = process.env.HUB_DATA_DIR || path.join(__dirname, '..', 'data'), FILE = path.join(DIR, 'bike-trail.json');
const KEEP = 60 * 86400000, MOST = 20000, TOO_FAST = 130; // days kept; km/h no bike (and no car it's in) goes
let spots = null; // [{ t: when it was seen, lat, lon, acc: how sure, in metres }], oldest first

function all() {
  if (!spots) try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); spots = Array.isArray(j) ? j.filter(good) : []; } catch (e) { spots = []; }
  return spots;
}
const good = (p) => !!p && [p.t, p.lat, p.lon].every(Number.isFinite) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && !(p.lat === 0 && p.lon === 0);
function save() { const tmp = FILE + '.new'; fs.writeFileSync(tmp, JSON.stringify(spots), { mode: 0o600 }); fs.renameSync(tmp, FILE); }
// Metres between two spots.
function far(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lon - a.lon) * r / 2);
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y)));
}
// The same sighting is told again at every look: only the new ones count. -> how many
function add(list, now = Date.now()) {
  const have = new Set(all().map((p) => p.t)); let n = 0;
  for (const q of list || []) {
    const p = q && { t: Math.round(Number(q.t)), lat: Math.round(q.lat * 1e6) / 1e6, lon: Math.round(q.lon * 1e6) / 1e6, acc: Math.max(0, Math.round(Number(q.acc) || 0)) };
    if (!good(p) || have.has(p.t) || p.t > now + 300000 || p.t < now - KEEP) continue;
    have.add(p.t); spots.push(p); n++;
  }
  if (n) { spots.sort((a, b) => a.t - b.t); spots = spots.filter((p) => p.t >= now - KEEP).slice(-MOST); save(); }
  return n;
}
// One spot far off that it would have had to fly to and back from was a phone that didn't know where it was itself.
function real(list) {
  const quick = (a, b) => Math.max(0, far(a, b) - a.acc - b.acc) / 1000 / (Math.max(30000, b.t - a.t) / 3600000) > TOO_FAST;
  return list.filter((p, i) => !(i && i < list.length - 1 && quick(list[i - 1], p) && quick(p, list[i + 1]) && !quick(list[i - 1], list[i + 1])));
}
// Spots after each other that are the same place, as far as anybody can tell: one stop, from when to when.
function stops(list) {
  const out = [];
  for (const p of real(list)) {
    const s = out[out.length - 1];
    if (s && far(s, p) <= Math.max(40, Math.min(120, Math.max(s.acc, p.acc)))) { if (p.acc < s.acc) Object.assign(s, { lat: p.lat, lon: p.lon, acc: p.acc }); s.to = p.t; s.n++; } else out.push({ lat: p.lat, lon: p.lon, acc: p.acc, from: p.t, to: p.t, n: 1 });
  }
  return out;
}
// from, to: the day that is looked at, by the clock of the screen that asks.
function day(from, to) {
  const l = all(), last = l[l.length - 1] || null;
  return { stops: stops(l.filter((p) => p.t >= from && p.t < to)), last, times: l.map((p) => Math.floor(p.t / 3600000) * 3600000).filter((t, i, a) => t !== a[i - 1]) }; // times: the hours with something in them, to know which days have a line
}
module.exports = { add, day, stops, far, any: () => all().length > 0, _forget: () => { spots = null; } };
