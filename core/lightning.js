'use strict';
// "I need to get alerts when lightning is coming" (2 January 2027).
// Seen from space: NOAA's weather satellite over the Pacific (GOES-West) has a camera that looks for nothing but lightning, all day and night, as far as New Zealand and a good part of the
// Tasman Sea. Every 20 seconds it puts out a small file with the flashes it saw, about 20 seconds later, free for everybody to use (https://registry.opendata.aws/noaa-goes). The live map on the
// lightning page is Blitzortung's, and that may not be used for warnings, so nothing of it is used here.
// It sees a flash to within some 10 km. And it sees the evening sun on the sea as well: on 27 and 30 December 2026 fifty thousand "flashes" in five hours over the Tasman, every one of them where a
// flat sea sends the sun to the satellite. In the five days looked at there was none of that from 23 degrees off. So there a flash only counts when the rain radar has real rain at that place.
const zlib = require('zlib'), EventEmitter = require('events'), net = require('./net'), store = require('./store');

const API = process.env.HUB_LIGHTNING || (process.env.HUB_WU_API ? '' : 'https://noaa-goes18.s3.amazonaws.com'), MIN = 60000, RAD = Math.PI / 180;
const FAR = 400, KEEP = 60 * MIN, WATCH = 45 * MIN; // km round home that counts; how long a flash is kept; how long it stays awake after the last one
const SUN = 27, SAT = { lon: -137, r: 42164 / 6371 }; // degrees from the mirror; where the satellite is
const LINK = 30, MANY = 3, FRESH = 12 * MIN, HERE = 12, PASS = 18, SOON = 50; // km between flashes of one storm; how many make a storm; minutes; km that is close; km it may pass by at; minutes ahead it's told
const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

// ---------- The file (NetCDF-4, that is HDF5): only what's needed to take a few lists of numbers out of it ----------
const at8 = (b, p) => { const n = Number(b.readBigUInt64LE(p)); return n < b.length ? n : -1; };
function field(b, name) {
  let i = -1, at = -1; // its entry in the table of contents: the length of the name, the name, where it is
  while (at < 0 && (i = b.indexOf(name, i + 1, 'latin1')) > 0) if (b[i - 1] === name.length && i + name.length + 8 <= b.length) { const a = at8(b, i + name.length); if (a > 0 && b.toString('latin1', a, a + 4) === 'OHDR') at = a; }
  if (at < 0) throw new Error('no ' + name + ' in the lightning file');
  const fl = b[at + 5], steps = []; let p = at + 6 + (fl & 32 ? 16 : 0) + (fl & 16 ? 4 : 0), n = 0, size = 0, kind = 0, tree = -1; const end = b.readUIntLE(p, 1 << (fl & 3)) + (p += 1 << (fl & 3));
  while (p + 4 <= end) {
    const t = b[p], len = b.readUInt16LE(p + 1), d = p + 4 + (fl & 4 ? 2 : 0); p = d + len;
    if (t === 1) n = b[d + 1] ? at8(b, d + 4) : 1; // how many
    else if (t === 3) { kind = b[d] & 15; size = b.readUInt32LE(d + 4); } // what kind of number
    else if (t === 11) { let q = d + 2; for (let k = 0; k < b[d + 1]; k++) { steps.push(b.readUInt16LE(q)); q += 6 + b.readUInt16LE(q + 4) * 4; } } // how it was packed
    else if (t === 8 && b[d] === 3 && b[d + 1] === 2) tree = at8(b, d + 3); // where the pieces are
  }
  if (!(n > 0) || !size || n * size > 4e6) return [];
  const out = Buffer.alloc(n * size), walk = (a, deep) => {
    if (a < 0 || deep > 6) return; if (b.toString('latin1', a, a + 4) !== 'TREE') throw new Error('the lightning file looks different');
    for (let k = 0, m = b.readUInt16LE(a + 6); k < m; k++) {
      const q = a + 24 + k * 32, skip = b.readUInt32LE(q + 4), off = Number(b.readBigUInt64LE(q + 8)), to = at8(b, q + 24); if (to < 0) continue; if (b[a + 5]) { walk(to, deep + 1); continue; }
      let c = b.subarray(to, to + b.readUInt32LE(q));
      for (let s = steps.length - 1; s >= 0; s--) { if (skip >> s & 1) continue; if (steps[s] === 1) c = zlib.inflateSync(c); else if (steps[s] === 2) { const w = c.length / size, o = Buffer.alloc(c.length); for (let x = 0; x < w; x++) for (let y = 0; y < size; y++) o[x * size + y] = c[y * w + x]; c = o; } }
      c.copy(out, off * size, 0, Math.min(c.length, out.length - off * size));
    }
  }; walk(tree, 0);
  return Array.from({ length: n }, (_, k) => (kind === 1 ? out.readFloatLE(k * 4) : size === 2 ? out.readInt16LE(k * 2) : out.readInt32LE(k * 4)));
}
// The flashes in one file: [{ lat, lon }]
function flashes(b) { const la = field(b, 'flash_lat'), lo = field(b, 'flash_lon'); return la.map((lat, i) => ({ lat, lon: lo[i] })).filter((f) => Number.isFinite(f.lat) && Number.isFinite(f.lon) && Math.abs(f.lat) <= 90); }
const timeOf = (key) => { const m = /_s(\d{4})(\d{3})(\d\d)(\d\d)(\d\d)/.exec(key); return m ? Date.UTC(+m[1], 0, +m[2], +m[3], +m[4], +m[5]) : 0; };
const keyAt = (t) => { const d = new Date(t), y = d.getUTCFullYear(), n = (x, k) => String(x).padStart(k || 2, '0'), day = n(Math.floor((t - Date.UTC(y, 0, 0)) / 86400000), 3); return 'GLM-L2-LCFA/' + y + '/' + day + '/' + n(d.getUTCHours()) + '/OR_GLM-L2-LCFA_G18_s' + y + day + n(d.getUTCHours()) + n(d.getUTCMinutes()) + n(d.getUTCSeconds()); };

// ---------- The sun on the sea ----------
// How far, in degrees, the satellite is from where a flat sea at that place would send the sun.
function mirror(t, lat, lon) {
  const d = t / 86400000 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(l)), east = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) - (18.697374558 + 24.06570982441908 * d) % 24 * 15 * RAD;
  const v = (a, o, r) => [r * Math.cos(a) * Math.cos(o), r * Math.cos(a) * Math.sin(o), r * Math.sin(a)], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const up = v(lat * RAD, lon * RAD, 1), sun = v(dec, east, 1), s = v(0, SAT.lon * RAD, SAT.r).map((x, i) => x - up[i]), k = dot(up, sun), m = up.map((x, i) => 2 * k * x - sun[i]);
  return Math.acos(Math.max(-1, Math.min(1, dot(m, s) / Math.sqrt(dot(s, s))))) / RAD;
}

// ---------- What it means for home ----------
// x, y: km east and south of home, as in core/radar.js
const place = (home, f) => ({ t: f.t, x: ((f.lon - home.lon + 540) % 360 - 180) * 111.32 * Math.cos((home.lat + f.lat) / 2 * RAD), y: (home.lat - f.lat) * 111.2 });
const far = (p) => Math.hypot(p.x, p.y), side = (p) => SIDES[Math.round(Math.atan2(p.x, -p.y) / Math.PI * 4 + 8) % 8];
// Those that belong together: each within LINK km of another, in the last half hour. A flash on its own isn't a storm.
function storms(l, now, few) {
  const left = l.filter((f) => now - f.t < 30 * MIN), out = [];
  while (left.length) { const s = [left.pop()]; for (let i = 0; i < s.length; i++) for (let j = left.length - 1; j >= 0; j--) if (Math.hypot(left[j].x - s[i].x, left[j].y - s[i].y) <= LINK) s.push(left.splice(j, 1)[0]);
    if (s.length >= (few ? 2 : MANY) && new Set(s.map((f) => f.t)).size >= 2) out.push(s); }
  return out;
}
// How it goes, from the flashes themselves: which way, and how fast, do those of a while ago have to go to lie best on the new ones. km an hour, or null when that can't be told.
// hint: how the rain goes by the radar, or the wind up there; the likeliest, so it takes something to get away from that.
function going(l, now, hint) {
  const fresh = l.filter((f) => now - f.t < 15 * MIN), old = l.filter((f) => now - f.t >= 15 * MIN && now - f.t < 50 * MIN); if (fresh.length < 5 || old.length < 5) return hint || null;
  const thin = (x) => { const k = Math.ceil(x.length / 40); return x.filter((f, i) => i % k === 0); }, A = thin(fresh), B = thin(old);
  const fit = (vx, vy) => { let n = 0; for (const o of B) { let m = 0; for (const f of A) { const h = (f.t - o.t) / 3600000, dx = o.x + vx * h - f.x, dy = o.y + vy * h - f.y; m += Math.exp(-(dx * dx + dy * dy) / 200); } n += Math.min(1.5, m); }
    const c = hint ? Math.hypot(vx - hint.x, vy - hint.y) / 30 : Math.hypot(vx, vy) / 70; return n / B.length * Math.exp(-c * c / 2); };
  let best = { n: 0, x: 0, y: 0 }; const go = (x0, y0, wide, step) => { for (let x = x0 - wide; x <= x0 + wide; x += step) for (let y = y0 - wide; y <= y0 + wide; y += step) { if (Math.hypot(x, y) > 110) continue; const n = fit(x, y); if (n > best.n) best = { n, x, y }; } };
  go(0, 0, 105, 15); go(best.x, best.y, 10, 5); return best.n < 0.12 ? hint || null : { x: best.x, y: best.y };
}
// -> null, or { km, side, speed, mins (till it's close; null when it can't be told), close, coming, n }
// move: how the rain goes, by the radar. The storm goes along with that.
const look = (l, now, move, few) => judge(storms(l, now, few).map((s) => ({ s, v: going(l.filter((f) => s.some((g) => Math.hypot(f.x - g.x, f.y - g.y) < 80)), now, move && Math.hypot(move.x, move.y) >= 6 ? move : null) })), now, few);
function judge(list, now, few) {
  let best = null;
  for (const { s, v } of list) {
    const sp = v ? Math.hypot(v.x, v.y) : 0;
    const here = s.filter((f) => now - f.t < 25 * MIN).map((f) => { const h = v ? Math.min(25, (now - f.t) / MIN) / 60 : 0; return { t: f.t, x: f.x + (v ? v.x * h : 0), y: f.y + (v ? v.y * h : 0), was: f }; }); if (!here.length) continue;
    const d = here.map((p) => ({ p, far: far(p) })).sort((a, b) => a.far - b.far), edge = d[Math.min(d.length - 1, d.length > 5 ? 1 : 0)], new_ = s.filter((f) => now - f.t < FRESH), close = new_.filter((f) => far(f) <= HERE + 3).length >= (few ? 1 : 2) || (new_.some((f) => far(f) <= HERE) && edge.far <= HERE);
    const o = { km: Math.round(edge.far), side: side(edge.p), speed: Math.round(sp), n: s.length, mins: null, close, coming: false };
    if (!close && sp >= 6) { // does it come by, and when
      const hits = here.map((p) => { const along = -(p.x * v.x + p.y * v.y) / sp, off = Math.abs(p.x * v.y - p.y * v.x) / sp, r = PASS; if (off > r || along < -5) return null; return { m: Math.max(0, (along - Math.sqrt(Math.max(0, HERE * HERE - Math.min(off, HERE) * Math.min(off, HERE)))) / sp * 60), p }; }).filter(Boolean).sort((a, b) => a.m - b.m);
      if (hits.length >= Math.max(2, Math.min(4, here.length * 0.15))) { const h = hits[Math.min(hits.length - 1, hits.length > 5 ? 1 : 0)]; if (h.m <= SOON) Object.assign(o, { coming: true, mins: Math.round(h.m), km: Math.round(far(h.p)), side: side(h.p) }); }
    } else if (!close && edge.far <= 30) o.coming = true; // round here, and there's no telling where it goes
    const worth = (x) => (x.close ? 1000 : x.coming ? 500 - (x.mins == null ? 30 : x.mins) : -x.km); if (!best || worth(o) > worth(best)) best = o;
  }
  return best;
}

const about = (km) => (km > 20 ? Math.round(km / 5) * 5 : Math.max(1, km)), mins = (m) => (m < 8 ? 'any minute' : 'in about ' + Math.round(m / 5) * 5 + ' min');
// What the card says of it.
function words(o, now) {
  if (o.close) return { was: 'close', title: 'Lightning is close', text: (o.km < 4 ? 'Right round here' : 'About ' + about(Math.min(o.km, HERE + 3)) + ' km ' + o.side) + '. Stay inside', soon: 0, at: 0, km: o.km, side: o.side, speed: o.speed };
  const c = { was: 'coming', title: 'Lightning is coming', text: about(o.km) + ' km ' + o.side + (o.mins == null ? '' : ', here ' + mins(o.mins)), soon: 0, at: 0, km: o.km, side: o.side, speed: o.speed };
  return o.mins == null ? c : Object.assign(c, { soon: Math.max(5, Math.round(o.mins / 5) * 5), at: now + o.mins * MIN });
}

class Lightning extends EventEmitter {
  // place(): { lat, lon } or null. o.move(): how the rain goes by the radar, { x, y } km an hour, or null. o.rain(x, y): the hardest rain the radar has round there (km east and south of home), in dBZ.
  // o.storms(): how many weather services have thunder here in the next hours.
  constructor(place, o) { super(); this.place = place; this.o = Object.assign({ move: () => null, rain: () => 0, storms: () => 0 }, o); this.hits = []; this.key = ''; this.seen = 0; this.asked = 0; this.at = 0; this.now_ = null; this.sure = 0; this.born = Date.now(); }
  on_() { return store.load().settings.lightningWatch !== false; }
  db() { return this.box || store.load(); }
  card(now) { const c = this.db().lightningCard; return c && (now || Date.now()) - c.id < 24 * 3600000 ? c : null; }
  view() { return { at: this.at, awake: this.awake(Date.now()), storm: this.now_, seen: this.hits.length }; }
  awake(now) { return now - this.seen < WATCH || this.o.storms() > 0; }
  // The newest files. Nothing about: one file every two minutes will do. With lightning somewhere round New Zealand, or thunder in the forecast: all of them, every 20 seconds.
  async check(now) {
    now = now || Date.now(); const home = this.place(); if (!API || !this.on_() || !home || home.lat == null) return null;
    let all = this.awake(now); if (!all && now - this.asked < 2 * MIN - 5000) return this.now_; this.asked = now;
    let from = Math.max(timeOf(this.key) || 0, now - (all ? 30 : 4) * MIN), fresh = await this.list(from), todo = all ? fresh : fresh.slice(-1); let found = await this.take(todo, home, now);
    if (found && !all) { from = now - 30 * MIN; todo = (await this.list(from)).filter((k) => !todo.includes(k)); await this.take(todo, home, now); } // the first one: what went before it?
    if (fresh.length) { this.key = fresh[fresh.length - 1]; this.at = timeOf(this.key); }
    this.hits = this.hits.filter((h) => now - h.t < KEEP).sort((a, b) => a.t - b.t);
    if (now - this.at > 12 * MIN) return (this.now_ = null); // no news from the satellite: then there's nothing to say
    this.now_ = look(this.hits, now, this.o.move(), this.o.storms() > 1); this.follow(this.now_, now); return this.now_;
  }
  async list(from) {
    const r = await net.request('GET', API + '/?list-type=2&max-keys=400&prefix=GLM-L2-LCFA/&start-after=' + encodeURIComponent(this.key && timeOf(this.key) === from ? this.key : keyAt(from)), { timeout: 15000 }); if (r.status !== 200) throw new Error('The lightning satellite answered ' + r.status);
    return (String(r.body).match(/<Key>[^<]+/g) || []).map((k) => k.slice(5)).filter((k) => /^[\w./-]+\.nc$/.test(k) && timeOf(k));
  }
  // Where the sun shines on the sea there's no thick cloud: with hard rain at that place it's real, or with fair rain when thunder is in the forecast.
  wet(p) { const r = this.o.rain(p.x, p.y); return r >= 38 || (r >= 28 && this.o.storms() > 0); }
  // -> was there any lightning within FAR km
  async take(keys, home, now) {
    let found = false; const todo = keys.slice(-120);
    await Promise.all([1, 2, 3, 4].map(async () => { for (;;) {
      const k = todo.shift(); if (!k) return; let l; try { const r = await net.request('GET', API + '/' + k, { timeout: 20000, raw: true }); if (r.status !== 200) continue; l = flashes(r.body); } catch (e) { this.error = e.message; continue; }
      const t = timeOf(k); for (const f of l) { if (Math.abs(f.lat - home.lat) > 5) continue; const p = place(home, { t, lat: f.lat, lon: f.lon }); if (far(p) > FAR || (mirror(t, f.lat, f.lon) < SUN && !this.wet(p))) continue; this.hits.push(p); found = true; this.seen = Math.max(this.seen, t); }
    } }));
    return found;
  }
  keep(c, pop) { this.db().lightningCard = c; store.save(); this.emit(pop ? 'coming' : 'card', c); }
  follow(o, now) {
    const c = this.card(now), up = c && c.was !== 'over' ? c : null, n = o && (o.close || o.coming) ? words(o, now) : null;
    if (n) {
      this.sure++; if (!up && !o.close && this.sure < 3) return; // seen in three looks on end, a minute: then it's so
      if (n.was === 'coming' && up && up.was === 'close' && now - (up.last || 0) < 15 * MIN) return; // it was close just now: that stays for a quarter of an hour
      const pop = !up || (n.was === 'close' && up.was !== 'close'); if (n.at && up && up.at && Math.abs(n.at - up.at) < 5 * MIN) n.at = up.at; // not put back for a few minutes' difference
      const was = up || {}; n.id = up ? up.id : now; n.last = n.was === 'close' || was.was !== 'close' ? now : was.last; const same = up && ['title', 'text', 'at'].every((k) => was[k] === n[k]);
      if (same) { up.last = n.last; return; } return this.keep(n, pop);
    }
    this.sure = 0;
    if (up && now - up.last > (up.was === 'close' ? 30 : 20) * MIN) this.keep({ id: up.id, last: up.last, was: 'over', title: up.was === 'close' ? 'Lightning has passed' : 'The lightning missed us', text: up.was === 'close' ? 'None close by for half an hour' : 'It\'s no longer heading here', soon: 0, at: 0 });
  }
  // No news from the satellite for half an hour, or nobody wants to be told any more: then the card goes too. An old warning is worse than none.
  stale(now) {
    now = now || Date.now(); const c = this.card(now), off = !this.on_(); if (!c || c.was === 'over' || (!off && (now - this.at <= 12 * MIN || now - Math.max(c.last || c.id, this.born) < 30 * MIN))) return false;
    this.now_ = null; this.sure = 0; this.keep({ id: c.id, last: c.last, was: 'over', title: off ? 'Lightning warnings are off' : 'Can\'t see the lightning now', text: off ? 'The bell on the lightning map turns them on' : 'The satellite isn\'t answering', soon: 0, at: 0 }); return true;
  }
  // In a few words, for Nova.
  next(now) {
    now = now || Date.now(); if (!this.at || now - this.at > 12 * MIN) return ''; const c = this.card(now), o = this.now_; if (c && c.was !== 'over') return c.title + '. ' + c.text + '.';
    return o ? 'There is lightning about ' + about(o.km) + ' km ' + o.side + ' of here, not heading this way.' : this.hits.length ? 'There was a flash of lightning far off in the last hour, nothing close.' : 'No lightning within ' + FAR + ' km.';
  }
  start() { let busy = false; const go = () => { if (busy) return; busy = true; this.check().then(() => { this.error = null; }, (e) => { this.error = e.message; }).then(() => { busy = false; this.stale(); }); }; clearInterval(this.timer); setTimeout(go, 50000).unref(); this.timer = setInterval(go, 20000); this.timer.unref(); }
}

module.exports = { Lightning, field, flashes, mirror, storms, going, look, judge, words, place, far, timeOf, keyAt, SUN, FAR, HERE };
