'use strict';
// The days before today, kept by the hub itself. "It shows nothing for yesterday, make sure it's always there" (3 January 2027, ten past midnight): the hub used to throw the day's readings away at midnight and
// ask Weather Underground for them, which just then gives an old answer, half a day or nothing. Now what the hub has seen stays on the disk, a small file for each day, and whatever Weather Underground
// says later is added to it. Nothing that is here is ever taken away by an answer.
const fs = require('fs'), path = require('path');
const store = require('./store');
const MIN = 60000, DAY = 24 * 60 * MIN, ROW = 5 * MIN, KEEP = 7, HOLE = 75 * MIN;

const keyOf = (t) => { const d = new Date(t); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); };
// When a day (YYYYMMDD) begins and when the next one does, by the calendar: 23 or 25 hours when the clocks change.
const span = (day) => [0, 1].map((n) => new Date(+day.slice(0, 4), day.slice(4, 6) - 1, +day.slice(6) + n).getTime());
// So many days before today, newest first.
const before = (n, now) => { const d = new Date(now), out = []; for (let i = 1; i <= n; i++) out.push(keyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i, 12).getTime())); return out; };

// Two lists of readings as one. What is there stays: another answer only fills in what it lacks, and a stronger gust.
function join(had, more, from, to) {
  const all = new Map(had.map((p) => [p.t, p])); let news = false;
  for (const p of more || []) {
    if (!p || !(p.t >= from && p.t < to)) continue; const is = all.get(p.t); if (!is) { all.set(p.t, Object.assign({}, p)); news = true; continue; }
    for (const k of Object.keys(p)) if (typeof p[k] === 'number' && (typeof is[k] !== 'number' || (k === 'gust' && p[k] > is[k]))) { is[k] = p[k]; news = true; }
  }
  return news ? { list: [...all.values()].sort((a, b) => a.t - b.t), news } : { list: had, news };
}
// The hub's own readings that no line of Weather Underground stands for: a line holds the five minutes before it.
function alone(lines, own) { let i = 0; return own.filter((p) => { while (i < lines.length && lines[i].t < p.t) i++; return !(i < lines.length && lines[i].t - p.t <= ROW + 30000); }); }
// All there is of a day, in order. hours: Weather Underground's other list, one line an hour; only for where there is nothing better.
function points(r) {
  const by = (a, b) => a.t - b.t, l = r.lines.concat(alone(r.lines, r.own)).sort(by); let i = 0;
  const more = (r.hours || []).filter((h) => { while (i < l.length && l[i].t <= h.t) i++; return !(i && h.t - l[i - 1].t <= 11 * MIN) && !(i < l.length && l[i].t - h.t <= ROW); }), g = r.gust, all = l.concat(more);
  if (g && !all.some((p) => p.gust >= g.v)) all.push({ t: g.t, gust: g.v }); // (one that the console sent here itself can be missing from Weather Underground)
  return all.sort(by);
}
// Is there something for every part of the day, with no more than eleven minutes without?
function full(r, from, to) { let t = from; for (const p of points(r).concat({ t: to })) { if (p.t - t > 11 * MIN) return false; t = p.t; } return true; }
// What is missing of a day. "21.2°, low 21.2°, top gust 0" (3 January 2027, 12:40 am) was one single reading of Saturday, shown as if that was all of Saturday. gap: the longest time without readings, when that
// is more than an hour and a quarter; share: how much of the day is there, 0 to 1.
function missing(r, from, to) {
  let t = from, gap = null, none = 0; for (const p of points(r).filter((x) => typeof x.temp === 'number').concat({ t: to })) { const n = p.t - t; if (n > HOLE) { none += n; if (!gap || n > gap[1] - gap[0]) gap = [t, p.t]; } t = p.t; }
  return { gap, share: Math.round((1 - none / (to - from)) * 100) / 100 };
}

// A day: { of (which station, in which units), lines (Weather Underground's, every five minutes), own (the readings in between), hours, gust (the strongest the hub saw: { v, t }), whole, tries, next }.
class Days {
  constructor(dir) { this.dir = dir || path.join(path.dirname(store.FILE), 'weather'); this.all = new Map(); }
  file(day) { return path.join(this.dir, day + '.json'); }
  get(day, of) {
    let r = this.all.get(day); if (r && r.of === of) return r;
    try { r = JSON.parse(fs.readFileSync(this.file(day), 'utf8')); } catch (e) { r = null; } // none, or cut short: then Weather Underground is asked
    const [from, to] = span(day), ok = (l) => (Array.isArray(l) ? join([], l, from, to).list : []);
    r = r && r.of === of ? { of, lines: ok(r.lines), own: ok(r.own), hours: ok(r.hours), gust: r.gust && typeof r.gust.v === 'number' ? r.gust : null, whole: !!r.whole, tries: r.tries || 0, next: r.next || 0 } : { of, lines: [], own: [], hours: [], gust: null, whole: false, tries: 0, next: 0 };
    this.all.set(day, r); return r;
  }
  // More of a day -> was any of it new?
  add(day, of, more) {
    const r = this.get(day, of), [from, to] = span(day), a = join(r.lines, more.lines, from, to), b = join(r.own, more.own, from, to), h = join(r.hours, more.hours, from, to), g = more.gust, louder = !!g && g.t >= from && g.t < to && !(r.gust && r.gust.v >= g.v);
    r.lines = a.list; r.own = b.news || a.news ? alone(a.list, b.list) : r.own; r.hours = h.list; if (louder) r.gust = { v: g.v, t: g.t }; return a.news || b.news || h.news || louder;
  }
  write(day) {
    const r = this.all.get(day); if (!r || !(r.lines.length || r.own.length || r.gust || r.tries)) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true }); const f = this.file(day);
      fs.writeFileSync(f + '.tmp', JSON.stringify({ of: r.of, lines: r.lines, own: r.own, hours: r.hours, gust: r.gust, whole: r.whole, tries: r.tries, next: r.next }), { mode: 0o600 }); fs.renameSync(f + '.tmp', f);
    } catch (e) { console.warn('[weather] could not keep the readings of ' + day + ': ' + e.message); }
  }
  // Only the last week stays.
  tidy(now) {
    const stay = new Set(before(KEEP, now).concat(keyOf(now))); for (const day of this.all.keys()) if (!stay.has(day)) this.all.delete(day);
    try { for (const n of fs.readdirSync(this.dir)) if (/^\d{8}\.json(\.tmp)?$/.test(n) && !stay.has(n.slice(0, 8))) fs.unlinkSync(path.join(this.dir, n)); } catch (e) { /* nothing kept yet */ }
  }
}
module.exports = { Days, points, full, missing, keyOf, span, before, MIN, DAY };
