'use strict';
// "Is there a way that I can have an area in my hub where I can look through all the recordings of motion, people, trucks and cars that happened during the night, say from 8 o'clock till 6 in the morning?
// Every night, and once it's within a week it just re-loops, so it's easy to manage. And this is within every camera I have." (1 January 2027)
// And then: "do motion on all of them throughout the day and not just night time. I want to go through the movement of every day on every camera." So now it's day and night; only the night can still be chosen.
// A day here goes from six in the morning until six the next, so that a night isn't cut in two.
//   A camera on the home Wi-Fi (Tapo) is watched all the time (core/lookout.js, the same watching as for a truck). When something moves, its own video is kept: from four seconds before until five after.
//   An Arlo records by itself: its recordings are fetched and kept, because Arlo's addresses for them run out.
//   Google says what it was (the same key as Nova); pictures of a camera inside the house are never sent there, they keep what Arlo says.
// And the truck that is looked out for: "it's got to record any time of the day for the truck." Every time it's seen is in here too, and that stays until somebody deletes it.
// Everything is in data/nights/, on the tablet only. A day goes after seven days, or sooner when the tablet gets full, but never one that was kept with the star.
const EventEmitter = require('events'), fs = require('fs'), path = require('path');
const net = require('./net'), { json } = require('./gemini'), { run, jpegs, cutter, views, passed, went, goThrough, INSIDE } = require('./lookout');

const DAY = 86400000, NIGHTS = 7, BEFORE = 4, AFTER = 5, LONGEST = 90, FREE_MB = 2500, MOST_MB = 20000, ASK_A_DAY = 400, SLOW_MS = Number(process.env.HUB_NIGHTS_SLOW_MS) || 4000;
const KINDS = ['person', 'truck', 'car', 'animal', 'other'];
// "The filtering with cars and people has to work properly, and when both are in the picture they are in both." (1 January 2027) So a recording has everything that moved in it; the first is what it's shown as.
const kindsOf = (c) => c.kinds || (c.kind ? [c.kind === 'vehicle' ? 'car' : c.kind] : []);
const has = (c, ...k) => kindsOf(c).some((x) => k.includes(x));
function set(x, l) { x.kinds = KINDS.filter((k) => l.includes(k)); if (x.kinds.length > 1) x.kinds = x.kinds.filter((k) => k !== 'other'); x.kind = x.kinds[0] || null; }
// The moments to look at, out of everything that moved: three of whatever was largest and went furthest, and one of the two next. The other sort goes first there: somebody on foot beside a car, or a car behind somebody on foot.
function moments(tracks, t0) {
  const mid = (l) => l[l.length >> 1], at = (v) => Object.assign(v, { t: v.t - t0 }), l = tracks.map((p) => ({ p, car: !!passed(p), s: Math.max(...p.map((b) => b.a)) * Math.min(30, Math.max(...p.map((b) => b.cx)) - Math.min(...p.map((b) => b.cx)) + 3) })).sort((a, b) => b.s - a.s); if (!l.length) return null;
  return { best: views(l[0].p).map(at), more: l.slice(1).sort((a, b) => (b.car !== l[0].car) - (a.car !== l[0].car) || b.s - a.s).slice(0, 2).map((o) => at(mid(views(o.p)))), cars: l.every((o) => o.car) };
}
const two = (n) => String(n).padStart(2, '0'), mins = (s) => { const q = String(s).split(':').map(Number); return q[0] * 60 + (q[1] || 0); };
const dayOf = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
// The day a moment belongs to: what happens in the small hours still belongs to the day before.
const nightOf = (t) => { const d = new Date(t); if (d.getHours() < 6) d.setDate(d.getDate() - 1); return dayOf(d); };
const wait = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); if (t.unref) t.unref(); });

// ---- One recording, while it is being made ----
class Clip {
  constructor(nights, watch, me, t) {
    Object.assign(this, { nights, me, cam: watch.id, from: t, last: t, tracks: new Map(), dim: me.motion.level < 60 });
    let i = me.ring.length - 1; while (i > 0 && (me.ring[i].t > t - BEFORE || !me.ring[i].key)) i--; if (!me.ring[i] || !me.ring[i].key) i = Math.max(0, me.ring.findIndex((r) => r.key));
    this.id = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); this.tmp = nights.put('tmp-' + this.id + '.mp4');
    this.t0 = me.ring[i].t; this.at = me.ring[i].at; this.out = fs.createWriteStream(this.tmp, { mode: 0o600 }); this.out.on('error', (e) => { this.bad = e; });
    for (const b of me.init) this.out.write(b); for (const r of me.ring.slice(i)) this.add(r); (nights.book.open = nights.book.open || {})[this.id] = { cam: this.cam, at: Math.round(this.at) }; nights.save();
  }
  add(r) { if (!this.over && !this.bad) { this.end = r.t; this.out.write(r.b); } }
  // What moved most, for the picture of it.
  saw(k) { this.tracks.set(k, k.p); if (this.tracks.size > 12) this.tracks.delete([...this.tracks.keys()].sort((a, b) => a.p.length - b.p.length)[0]); }
  stop() { if (this.over) return; this.over = true; if (this.me.clip === this) this.me.clip = null; this.out.end(() => this.nights._made(this)); }
}

// Words that say nothing, what each sort is called, and words that mean much the same.
const DULL = new Set('a an the any all of in on at to by is was were did do does when who what where show me find search for and or with from there have has had come came go went past video videos recording recordings clip clips camera cameras time times last'.split(' '));
const SAY = { person: 'person people somebody someone anybody visitor', car: 'car vehicle', truck: 'truck vehicle', animal: 'animal', other: 'movement' };
const ALSO = { courier: ['courier', 'deliver', 'parcel', 'package', 'postie', 'box '], man: ['man ', 'men ', 'guy'], woman: ['woman', 'women', 'lady'], kid: ['kid', 'child', 'boy', 'girl'], dog: ['dog', 'pupp'], cat: ['cat ', 'cats ', 'kitten'], bike: ['bike', 'bicycl', 'cycl', 'scooter', 'motorb'], ute: ['ute', 'pickup', 'pick up'], truck: ['truck', 'ute ', 'van ', 'lorry'], grey: ['grey', 'gray', 'silver'], rubbish: ['rubbish', 'bin ', 'bins '] };
Object.assign(ALSO, { delivery: ALSO.courier, deliveries: ALSO.courier, parcel: ALSO.courier, package: ALSO.courier, post: ALSO.courier, postie: ALSO.courier, mail: ALSO.courier.concat('mail'), men: ALSO.man, women: ALSO.woman, lady: ALSO.woman, child: ALSO.kid, children: ALSO.kid, boy: ALSO.kid, girl: ALSO.kid, bicycle: ALSO.bike, scooter: ALSO.bike, pickup: ALSO.ute, gray: ALSO.grey, silver: ALSO.grey, people: ['person'], bin: ALSO.rubbish, star: ['star '], starred: ['star '] });
class Nights extends EventEmitter {
  constructor({ store, registry, lookout, ask, dir }) {
    super(); Object.assign(this, { store, registry, lookout, ask, dir: dir || path.join(path.dirname(store.FILE), 'nights'), queue: [], asked: 0, recent: new Map(), judged: [] });
    lookout.nights = this; // it watches the cameras for both (core/lookout.js)
    lookout.on('film', (s) => this.truck(s).catch((e) => console.warn('[nights] ' + e.message))); lookout.on('wrong', (s) => this.notIt(s)); lookout.on('judged', (j) => { this.judged.push(j); if (this.judged.length > 200) this.judged.shift(); });
  }
  get d() { const db = this.store.load(); if (!db.nights) db.nights = { on: true, all: true, from: '20:00', until: '06:00', off: [] }; if (db.nights.all === undefined) db.nights.all = true; return db.nights; }
  file(name) { return /^[a-z0-9-]+\.(jpg|mp4)$/.test(name || '') ? path.join(this.dir, name) : null; }
  put(name) { fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); return this.file(name); }
  drop(name) { try { if (name) fs.unlinkSync(this.file(name)); } catch (e) { /* gone */ } }
  // ---- The list of it ---- (a file of its own: the settings stay small)
  get book() {
    if (!this._book) { try { this._book = JSON.parse(fs.readFileSync(path.join(this.dir, 'list.json'), 'utf8')); } catch (e) { /* the first night */ } if (!this._book || !Array.isArray(this._book.clips)) this._book = { clips: [], done: [] }; }
    return this._book;
  }
  save() { if (this.saving) return; this.saving = setTimeout(() => this.flush(), 300); if (this.saving.unref) this.saving.unref(); this.emit('change'); }
  flush() { clearTimeout(this.saving); this.saving = null; if (!this._book) return; try { this.put('x.jpg'); const f = path.join(this.dir, 'list.json'); fs.writeFileSync(f + '.new', JSON.stringify(this._book), { mode: 0o600 }); fs.renameSync(f + '.new', f); } catch (e) { console.warn('[nights] the list: ' + e.message); } }

  now(t) { const d = this.d, n = new Date(t || Date.now()), m = n.getHours() * 60 + n.getMinutes(), a = mins(d.from), b = mins(d.until); return !!d.on && (d.all || (a === b ? true : a < b ? m >= a && m < b : m >= a || m < b)); }
  cameras() { return this.lookout.cameras(); }
  cams() { const off = this.d.off || []; return this.cameras().filter((c) => !off.includes(c.id)); }
  // The ones to be watched right now.
  wants() { return this.now() && !this.full ? this.cams().filter((c) => c.adapter !== 'arlo').map((c) => c.id) : []; }

  start() {
    if (this.timer) return; this._rescue(); this._older(); this._again(); this.tidy(); this.timer = setInterval(() => { this.tidy(); this._later(); }, 5 * 60000); if (this.timer.unref) this.timer.unref();
  }
  stop() { clearInterval(this.timer); this.timer = null; for (const w of this.lookout.watches.values()) if (w.run && w.run.clip) w.run.clip.stop(); this.flush(); }

  // The hub was started again in the middle of a recording (an update): what there is of it is kept.
  async _rescue() {
    const open = this.book.open || {}; this.book.open = {}; let l = []; try { l = fs.readdirSync(this.dir).filter((f) => /^tmp-/.test(f)); } catch (e) { /* nothing there yet */ }
    for (const f of l) { const id = f.slice(4, -4), o = open[id], film = id + '.mp4'; try { if (o) { await run(['-i', this.file(f), '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', this.file(film)], null, null, 60000, true); await this._whole({ id, cam: o.cam, at: o.at, film }); } } catch (e) { this.drop(film); } this.drop(f); }
  }
  // What was recorded before each could be of several sorts: looked at once more, the last three days.
  _again() { const b = this.book; if (b.sorts) return; b.sorts = true; for (const c of b.clips) if (!c.best && !c.kinds && Date.now() - c.at < 3 * DAY && this.outside(c)) { c.best = [[Math.min(c.len / 2, (c.hit || 0) + 1.5), 0, 0, 1, 1]]; c.recheck = true; c.tries = 1; } this.save(); setTimeout(() => this._later(), 60000).unref(); }
  // The times the truck was seen before there were recordings: those films belong here as well.
  async _older() { for (const s of (this.lookout.d.seen || []).slice()) if (s.film && !this.book.clips.some((c) => c.truck === s.id)) try { await this.truck(s); } catch (e) { /* its film is gone */ } }
  // A recording of which only the film is there: how long it is, and what moved in it.
  async _whole(x) { const g = await goThrough(this.file(x.film), true), big = g.list[0], m = moments(g.moves || [], 0); if (!x.len) x.len = Math.round(g.len); if (m) { x.more = m.more; x.cars = m.cars || undefined; } return this._add(x, m ? m.best : big ? big.best : [{ t: Math.min(2, x.len / 2), x: 0, y: 0, w: 1, h: 1 }], g.dim); }

  // ---- A camera that is watched ---- five times a second, with what moves in its picture
  frame(w, me, t, past) { // past: something just went past, perhaps so fast and near that there was no time to follow it
    const c = me.clip, k = me.motion.going(t, !c && this.busy(w.id)), moves = k || me.motion.turning || past;
    if (!c) { if (moves && this.now() && !this.full && this.cams().some((x) => x.id === w.id)) { me.clip = new Clip(this, w, me, t); if (k) me.clip.saw(k); } return; }
    if (moves) c.last = t; if (k) c.saw(k); for (const o of me.motion.tracks || []) if (o !== k && went(o.p)) c.saw(o);
    if (t - c.last > AFTER || t - c.from > LONGEST || t < c.from) c.stop();
  }
  // Rain, moths round the lamp, a tree in a storm: when half of the last half hour was recorded, only something big that goes somewhere starts another one.
  busy(id) { const l = (this.recent.get(id) || []).filter((x) => Date.now() - x.at < 1800000); return l.reduce((n, x) => n + x.len, 0) > 900; }

  async _made(c) {
    const len = (c.end || 0) - c.t0, id = c.id, film = id + '.mp4', over = () => { this.drop(path.basename(c.tmp)); if (this.book.open) delete this.book.open[id]; this.save(); }; if (c.bad || len < 1.5) return over();
    try {
      await run(['-i', c.tmp, '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', this.file(film)], null, null, 60000, true);
      const m = moments([...c.tracks.values()], c.t0) || { best: [{ t: Math.min(len - 0.5, BEFORE + 1), x: 0, y: 0, w: 1, h: 1 }] };
      await this._add({ id, cam: c.cam, at: Math.round(c.at), len: Math.round(len), film, more: m.more, cars: m.cars || undefined }, m.best, c.dim);
      const r = (this.recent.get(c.cam) || []).filter((x) => Date.now() - x.at < 1800000); r.push({ at: Date.now(), len }); this.recent.set(c.cam, r);
    } catch (e) { console.warn('[nights] ' + e.message); this.drop(film); } finally { over(); }
  }
  // A recording that is there: its picture, and what it was.
  async _add(x, best, dim) {
    const f = this.file(x.film), cam = this.registry.get(x.cam), at = (t) => Math.max(0, Math.min(x.len - 0.2, t)).toFixed(2), mid = best[best.length >> 1];
    // The picture in the list: what moved, with enough round it to see where, in the shape of a screen.
    const w = Math.min(1, Math.max(0.42, mid.w * 1.3, mid.h * 1.3)), near = { x: Math.max(0, Math.min(1 - w, mid.x + mid.w / 2 - w / 2)), y: Math.max(0, Math.min(1 - w, mid.y + mid.h / 2 - w / 2)), w, h: w };
    const shot = async (v) => jpegs(await run(['-ss', at(v.t), '-i', f, '-frames:v', '1', '-vf', cutter([v]), '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '5', 'pipe:1'], null, null, 20000, true).catch(() => Buffer.alloc(0)))[0];
    const pic = await shot(Object.assign({ t: mid.t }, near)) || await shot({ t: 0, x: 0, y: 0, w: 1, h: 1 }); if (pic) { x.pic = x.id + '.jpg'; fs.writeFileSync(this.put(x.pic), pic, { mode: 0o600 }); }
    x.name = cam ? cam.name : 'Camera'; x.size = fs.statSync(f).size; x.hit = Math.round(Math.max(0, mid.t - 1.5) * 10) / 10; x.dim = dim || undefined; if (!x.kind) x.kind = null;
    const short = (l) => l.map((v) => [v.t, v.x, v.y, v.w, v.h].map((n) => Math.round(n * 1000) / 1000)); x.best = short(best); x.more = x.more && x.more.length ? short(x.more) : undefined; // (until Google has said what it is)
    const b = this.book, s = (this.lookout.d.seen || []).filter((y) => this._same(x, y)); if (s.length) { this._mark(x, s[0]); for (const c of b.clips.filter((y) => s.some((z) => y.id === 's' + z.id))) { this.drop(c.film); this.drop(c.pic); b.clips = b.clips.filter((y) => y !== c); } }
    b.clips = b.clips.filter((c) => c.id !== x.id).concat(x).sort((p, q) => q.at - p.at); this.save();
    await this._what(x); return x;
  }
  // ---- The one that is looked out for ---- s: a time it was seen (core/lookout.js), with its film
  _mark(x, s) { x.truck = s.id; x.keep = true; const was = kindsOf(x), k = /car|hatch|sedan|wagon|suv/i.test(this.lookout.d.name || '') ? 'car' : 'truck'; set(x, was.filter((y) => y === 'person' || y === 'animal').concat(k)); x.kind = k; x.none = undefined; x.what = (s.sure === 'maybe' ? 'might be the ' : 'the ') + (this.lookout.d.name || 'truck'); } // (Google is still asked who else was there)
  _same(x, s) { return x.cam === s.cam && s.at > x.at - 6000 && s.at < x.at + (x.len + 4) * 1000; }
  async truck(s) {
    const b = this.book, x = b.clips.find((c) => c.truck === s.id || this._same(c, s)); if (x) { this._mark(x, s); return this.save(); } // in the night it was recorded anyway
    const id = 's' + s.id, y = { id, cam: s.cam, name: s.name, at: s.at - 1500, film: id + '.mp4' }; fs.copyFileSync(this.lookout.file(s.film), this.put(y.film));
    if (s.pic) { y.pic = id + '.jpg'; fs.copyFileSync(this.lookout.file(s.pic), this.put(y.pic)); } y.size = fs.statSync(this.file(y.film)).size; y.len = Math.round((await goThrough(this.file(y.film)).catch(() => ({ len: 0 }))).len) || 8;
    if (!b.clips.some((c) => c.truck === s.id)) { this._mark(y, s); b.clips = b.clips.concat(y).sort((p, q) => q.at - p.at); this.save(); }
  }
  _gone(x) { this.drop(x.film); this.drop(x.pic); this.book.clips = this.book.clips.filter((c) => c !== x); }
  notIt(s) { for (const x of this.book.clips.filter((c) => c.truck === s.id)) { if (x.id === 's' + s.id) this._gone(x); else { x.truck = x.keep = undefined; x.kind = null; delete x.kinds; x.what = ''; x.best = [[Math.min(x.len / 2, (x.hit || 0) + 1.5), 0, 0, 1, 1]]; } } this.save(); this._later(); }

  outside(x) { const c = this.registry.get(x.cam); return !INSIDE.test((c ? c.name + ' ' + (c.room || '') : x.name) || ''); }
  // "That's it", "Not it", and "that is the one" of a recording the hub let go: it learns from all three (core/lookout.js).
  async teach(x, it) {
    const k = this.lookout, s = x.truck && (k.d.seen || []).find((y) => y.id === x.truck);
    if (!it) { if (s) k.change({ id: s.id, wrong: true }); else if (x.truck) this.notIt({ id: x.truck }); return; }
    if (s) { k.change({ id: s.id, right: true }); x.sure = true; x.what = 'the ' + (k.d.name || 'truck'); return this.save(); } if (x.truck) { x.sure = true; return this.save(); }
    const pic = x.pic ? fs.readFileSync(this.file(x.pic)) : jpegs(await run(['-ss', Math.max(0, Math.min(x.len - 0.2, (x.hit || 0) + 1.5)).toFixed(2), '-i', this.file(x.film), '-frames:v', '1', '-vf', cutter([{ x: 0, y: 0, w: 1, h: 1 }]), '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'], null, null, 20000).catch(() => Buffer.alloc(0)))[0];
    const y = { id: 'm' + x.id, at: Math.round(x.at + (x.hit || 0) * 1000), cam: x.cam, name: x.name, sure: 'yes', old: true, why: '', what: '', plate: '', pic: k._put('seen-m' + x.id + '.jpg', pic) }; k.d.seen = [y].concat(k.d.seen || []).sort((a, b) => b.at - a.at); this._mark(x, y); this.save(); k.change({ id: y.id, right: true });
  }
  // A film this screen can't play (some cameras record in H.265): made into one that plays everywhere.
  async mend(id) {
    const x = this.book.clips.find((c) => c.id === id); if (!x) throw new Error('That recording is gone'); if (x.mended) throw new Error('This one won\'t play'); const k = this.mending = this.mending || new Map(); if (k.has(id)) return k.get(id);
    const p = (async () => { const tmp = this.put('fix-' + id + '.mp4'); try { await run(['-i', this.file(x.film), '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-g', '30', '-pix_fmt', 'yuv420p', '-vf', 'scale=w=min(1920\\,iw):h=-2', '-c:a', 'aac', '-movflags', '+faststart', '-y', tmp], null, null, 240000, true); if (!(fs.statSync(tmp).size > 500)) throw new Error('This one won\'t play'); fs.renameSync(tmp, this.file(x.film)); x.mended = true; x.size = fs.statSync(this.file(x.film)).size; this.save(); } finally { k.delete(id); this.drop('fix-' + id + '.mp4'); } })(); k.set(id, p); return p;
  }
  // What was it?
  async _what(x) {
    if (!x.best) return; const full = { x: 0, y: 0, w: 1, h: 1 }, f = this.file(x.film), look = (l) => (l || []).map(([t, a, b, w, h]) => ({ t, x: a, y: b, w, h })), v = look(x.best), more = look(x.more), said = kindsOf(x); // (said: what Arlo says it was)
    const done = (l) => { const k = x.truck && x.kind; set(x, l); if (k) x.kind = k; delete x.best; delete x.more; delete x.cars; this.save(); };
    if (!this.outside(x)) return done(said.length ? said : ['other']);
    // Nothing but cars, and one has been looked at already for whether it's the truck: no need to ask about it twice.
    const j = () => this.judged.filter((y) => y.cam === x.cam && y.at > x.at - 3000 && y.at < x.at + (x.len + 3) * 1000).filter((y) => y.body); if (x.cars && !has(x, 'person', 'animal')) {
      for (let i = 0; i < 6 && !j().length && Date.now() - x.at < 600000 && this.lookout.looks(x.cam); i++) await wait(SLOW_MS / 2);
      const l = j(); if (l.length) { if (!x.truck) x.what = l[0].what.replace(/[.\s]+$/, '').slice(0, 90); return done(l.map((y) => (/ute|van|truck/.test(y.body) ? 'truck' : 'car')).concat(x.truck ? said : [])); } }
    if (Date.now() - x.at > 1.5 * DAY && !x.tries && String(x.id)[0] === 'a') return done(said.length ? said : ['other']); // (a whole week of an Arlo at once: what Arlo says will do, so that Google keeps answering Nova and looking for the truck)
    if (this.lookout.problem && Date.now() - this.lookout.problem.at < 600000) return; // (Google is busy: the truck goes first)
    const day = new Date().toDateString(); if (this.day !== day) { this.day = day; this.asked = 0; } if (this.asked >= ASK_A_DAY) return;
    try {
      const pics = [], mid = v[v.length >> 1]; for (const o of [Object.assign({}, mid, full)].concat(more.length ? Object.assign({}, more[0], full) : Object.assign({ t: x.len * (mid.t > x.len / 2 ? 0.25 : 0.8) }, full), more.length ? [v[0], mid].filter((y, i, l) => l.indexOf(y) === i) : v, more)) { const b = jpegs(await run(['-ss', Math.max(0, Math.min(x.len - 0.2, o.t)).toFixed(2), '-i', f, '-frames:v', '1', '-vf', cutter([o]), '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'], null, null, 20000, true).catch(() => Buffer.alloc(0)))[0]; if (b) pics.push(b); }
      if (!pics.length) throw new Error('no picture'); this.asked++;
      const t = await this.ask([{ text: 'These pictures are from one recording of a home security camera (' + x.name + ') ' + (x.dim ? 'at night' : 'by day') + '. The first two are the whole picture, at two moments; the others show what moved in it.' }].concat(pics.slice(0, 6).map((jpeg) => ({ jpeg })), [{ text:
        'What moved? Name every sort that did, and leave none out: when somebody walks by while a car drives past, it is both. Answer with JSON only: {"kinds":["any of: person, car, truck, animal, other"],"what":"what they are and do, in at most nine plain words"}\n"person": anybody on foot, on a bike or a scooter, or getting in or out of a car. "truck": a ute, pickup, van, truck or bus. "car": any other car. A vehicle that is only parked doesn\'t count. An empty list: only rain, insects, branches, shadows or lights. In black and white, don\'t guess a colour.' }]));
      const r = json(t); if (r.kinds == null && r.kind == null) throw new Error('The answer wasn\'t clear'); const l = [].concat(r.kinds || r.kind || []).map((k) => String(k).toLowerCase().trim()), known = l.filter((k) => KINDS.includes(k)), none = !l.length || l.every((k) => /^(?:nothing|none)$/.test(k));
      if (!x.truck) x.what = none && !r.what ? '' : String(r.what || '').replace(/[.\s]+$/, '').slice(0, 90); x.none = (none && !said.length) || undefined; this.problem = null; this.noes = 0;
      const arlo = said.filter((k) => k !== 'other' && !(k === 'car' && known.includes('truck'))); done(known.length || arlo.length ? known.concat(x.recheck ? arlo.filter((k) => k === 'person' || k === 'animal') : arlo) : ['other']); delete x.recheck;
    } catch (e) { x.tries = (x.tries || 0) + 1; this.noes = (this.noes || 0) + 1; if (this.noes > 2) this.problem = e.message; // (once is nothing to worry anybody with: it is asked again by itself)
      if (x.tries > 12) done(said.length ? said : ['other']); else this.save(); }
  }
  // Google was busy, or there was no internet: asked again every few minutes.
  async _later() { if (this.asking) return; this.asking = true; try { for (const x of this.book.clips.filter((c) => c.best).slice(0, 20)) { await this._what(x); if (this.problem) break; await wait(1500); } } finally { this.asking = false; } }

  // ---- The Arlos ---- list: [{ id, cam, at, url, kind, len }], the last two days
  recordings(list) {
    if (!this.d.on) return; const b = this.book, mine = this.cams().map((c) => c.id), have = new Set(b.done);
    b.done = b.done.filter((id) => list.some((r) => r.id === id) || Date.now() - Number(String(id).split(':').pop()) < 4 * DAY);
    for (const r of list) if (r.url && mine.includes(r.cam) && this.now(r.at) && !have.has(r.id) && !this.queue.some((q) => q.id === r.id)) this.queue.push(r); else { const q = this.queue.find((y) => y.id === r.id); if (q) q.url = r.url; } // (its address is renewed now and then)
    this.queue.sort((p, q) => q.at - p.at); this._fetch();
  }
  async _fetch() {
    if (this.fetching) return; this.fetching = true; let waits = 120; // (somebody watches an Arlo live: that goes first, for ten minutes at the most)
    try {
      for (let r; !this.full && (r = this.queue.shift());) {
        while (waits-- > 0 && this.lookout.live && this.lookout.live.busy && this.lookout.live.busy()) await wait(5000);
        const id = 'a' + Number(r.at).toString(36) + require('crypto').createHash('sha1').update(String(r.id)).digest('hex').slice(0, 5), film = id + '.mp4';
        try {
          const a = await net.request('GET', r.url, { raw: true, timeout: 40000, followRedirect: true }); if (a.status !== 200 || a.body.length < 1000) throw new Error('Arlo didn\'t give it (' + a.status + ')');
          fs.writeFileSync(this.put(film), a.body, { mode: 0o600 }); await this._whole({ id, cam: r.cam, at: r.at, len: r.len || 0, film, kind: r.kind || null }); this.book.done.push(r.id); this.save();
        } catch (e) { this.drop(film); r.n = (r.n || 0) + 1; if (r.n > 3) this.book.done.push(r.id); else console.warn('[nights] ' + e.message); } // (it comes along again with the next round)
        await wait(Date.now() - r.at > DAY ? SLOW_MS : 300); // (the nights before come in gently, so the hub stays quick)
      }
    } finally { this.fetching = false; this.emit('change'); }
  }

  // ---- Seven nights, and then over again ----
  room() { try { const s = fs.statfsSync(this.dir); return s.bavail * s.bsize / 1048576; } catch (e) { return Infinity; } }
  used() { return this.book.clips.reduce((n, c) => n + (c.size || 0), 0) / 1048576; }
  tidy() {
    const b = this.book, last = nightOf(Date.now() - NIGHTS * DAY), gone = (c) => { this.drop(c.film); this.drop(c.pic); b.clips = b.clips.filter((x) => x !== c); this.save(); };
    for (const c of b.clips.filter((x) => !x.keep && nightOf(x.at) < last)) gone(c);
    let free = this.room(), used = this.used(); const old = b.clips.filter((c) => !c.keep).reverse();
    while ((free < FREE_MB || used > MOST_MB) && old.length) { const c = old.shift(), mb = (c.size || 0) / 1048576; gone(c); free += mb; used -= mb; }
    this.full = free < FREE_MB / 2; // (full of other things, then: nothing is recorded rather than the tablet coming to a stop)
  }

  change(b) {
    const d = this.d, hm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || ''), x = b.id && this.book.clips.find((c) => c.id === b.id);
    if (b.on !== undefined) d.on = !!b.on; if (b.all !== undefined) d.all = !!b.all; if (hm(b.from)) d.from = b.from; if (hm(b.until)) d.until = b.until; if (Array.isArray(b.cams)) d.off = this.cameras().map((c) => c.id).filter((id) => !b.cams.includes(id));
    if (x && b.keep !== undefined) x.keep = b.keep ? true : undefined; if (x && b.seen) x.seen = true;
    if (x && KINDS.includes(b.kind)) { set(x, [b.kind]); x.none = undefined; delete x.best; }
    if (x && b.remove) { const s = x.truck && (this.lookout.d.seen || []).some((y) => y.id === x.truck); if (s) this.lookout.change({ id: x.truck, remove: true }); this._gone(x); }
    this.store.save(); this.save(); this.lookout.sync();
  }
  // ---- Looking for something in words ---- "Go through every camera app and merge their features into mine" (1 January 2027): "courier", "dog last night", "red car garage". Nothing is asked of Google for it:
  // it goes by what was seen, where and when. Every word has to fit; when nothing has them all, the ones that fit best (but not by the time of day alone).
  find(words) {
    const l = String(words || '').toLowerCase().replace(/last night/g, 'lastnight').replace(/this morning/g, 'today morning').match(/[a-z0-9]+/g) || [], ask = l.filter((w) => !DULL.has(w)).slice(0, 8), was = nightOf(Date.now() - DAY), today = nightOf(Date.now()); if (!ask.length) return [];
    const out = this.book.clips.filter((c) => !c.none).map((c) => {
      const d = new Date(c.at), h = d.getHours(), k = nightOf(c.at), what = ' ' + [c.what, c.name, kindsOf(c).map((x) => SAY[x] || '').join(' '), c.truck ? this.lookout.d.name || 'truck' : '', c.keep ? 'kept star' : ''].join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
      const when = ' ' + [d.toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).toLowerCase(), k === today ? 'today' : k === was ? 'yesterday' : '', this.dark(c.at) ? 'night dark ' + (k === was ? 'lastnight' : '') : 'day daytime', h < 5 ? '' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : ''].join(' ').replace(/[^a-z0-9]+/g, ' ') + ' ';
      const fit = (t, w) => (ALSO[w] || ALSO[w.replace(/s$/, '')] || [w.length > 3 ? w.replace(/(?:ies|s)$/, '') : w]).some((x) => t.includes(' ' + x)); let n = 0, seen = 0; for (const w of ask) { if (fit(what, w)) { n++; seen++; } else if (fit(when, w)) n++; } return { c, n, seen };
    });
    const whole = out.filter((x) => x.n === ask.length); if (whole.length) return whole.map((x) => x.c); const most = Math.max(0, ...out.filter((x) => x.seen).map((x) => x.n)); return most ? out.filter((x) => x.seen && x.n === most).map((x) => x.c) : [];
  }
  // The same for Nova, as lines to answer from.
  tell(words) {
    const l = this.find(words), t = (at) => new Date(at).toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return { found: l.length, newest_first: l.slice().sort((a, b) => b.at - a.at).slice(0, 25).map((c) => t(c.at) + ' ' + c.name + ': ' + (c.what || kindsOf(c).join(' and ') || 'something')) };
  }
  // One picture out of a recording, sharp, to keep.
  async picture(id, t) {
    const c = this.book.clips.find((x) => x.id === id); if (!c) throw new Error('That recording is gone'); const b = await run(['-ss', Math.max(0, Math.min((c.len || 1) - 0.1, Number(t) || 0)).toFixed(2), '-i', this.file(c.film), '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '2', 'pipe:1'], null, 2e7, 15000); if (b.length < 200) throw new Error('No picture there'); return b;
  }
  // For Nova: "did anybody come past last night?"
  said() {
    const d = this.d; if (!d.on) return ''; const t = (at) => new Date(at).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }), today = nightOf(Date.now()), was = nightOf(Date.now() - DAY), all = this.book.clips.filter((c) => !c.none && nightOf(c.at) >= was).reverse();
    const line = (l, n) => { const some = l.filter((c) => c.truck || has(c, 'person', 'truck')).slice(-n); return l.length + ' in all, ' + l.filter((c) => has(c, 'person')).length + ' with people, ' + l.filter((c) => has(c, 'car', 'truck')).length + ' with cars or trucks' + (some.length ? ': ' + some.map((c) => t(c.at) + ' ' + c.name + ': ' + (c.what || c.kind)).join('; ') : ''); };
    const night = all.filter((c) => this.dark(c.at) && nightOf(c.at) === was), now = all.filter((c) => nightOf(c.at) === today);
    return 'Camera recordings (the page "recordings" shows them, for seven days). Since six this morning: ' + line(now, 8) + '. Last night: ' + line(night, 8) + '.';
  }
  // In the part of the day that is called the night?
  dark(t) { const d = this.d, n = new Date(t), m = n.getHours() * 60 + n.getMinutes(), a = mins(d.from), b = mins(d.until); return a < b ? m >= a && m < b : m >= a || m < b; }
  // key: the day to look at; none: today
  view(key) {
    const d = this.d, b = this.book, cams = this.cams().map((c) => c.id), by = {}, today = nightOf(Date.now()), l = [], mine = b.clips.filter((c) => c.truck), kept = b.clips.filter((c) => c.keep && !c.truck);
    for (const c of b.clips) { const k = nightOf(c.at), n = by[k] = by[k] || { key: k, n: 0, night: 0 }; if (c.none) continue; n.n++; if (this.dark(c.at)) n.night++; }
    // The days there are to look at: seven of them; before them every time the truck was seen, and after them what was kept.
    for (let i = 0; i <= NIGHTS; i++) { const k = nightOf(Date.now() - i * DAY); if (i < NIGHTS || by[k]) l.push(by[k] || { key: k, n: 0, night: 0 }); }
    const words = /^find:/.test(key || '') ? key.slice(5).trim().slice(0, 60) : '', hits = words ? this.find(words).slice(0, 300) : null; if (words) l.unshift({ key: 'find:' + words, n: hits.length, name: words });
    if (mine.length) l.splice(words ? 1 : 0, 0, { key: 'truck', n: mine.length, name: this.lookout.d.name || 'truck' }); if (kept.length) l.push({ key: 'kept', n: kept.length });
    const k = words ? 'find:' + words : l.some((n) => n.key === key) ? key : today, list = words ? hits : k === 'truck' ? mine : k === 'kept' ? kept : b.clips.filter((c) => nightOf(c.at) === k);
    return { on: !!d.on, all: !!d.all, from: d.from, until: d.until, recording: this.now(), tonight: today, night: k, nights: l, full: !!this.full, used: Math.round(this.used()), waiting: this.queue.length + (this.fetching ? 1 : 0), problem: this.problem || null, truck: this.lookout.d.on && this.lookout.d.photos.length ? this.lookout.d.name || 'truck' : '',
      cams: this.cameras().map((c) => { const w = this.lookout.watches.get(c.id); return { id: c.id, name: c.name, on: cams.includes(c.id), arlo: c.adapter === 'arlo', inside: INSIDE.test(c.name + ' ' + (c.room || '')), state: c.adapter === 'arlo' ? 'arlo' : w ? w.state : 'off', rec: !!(w && w.run && w.run.clip) }; }),
      clips: list.map((c) => ({ id: c.id, cam: c.cam, name: c.name, at: c.at, len: c.len, kind: kindsOf(c)[0] && (c.truck ? c.kind : kindsOf(c)[0]), kinds: kindsOf(c), what: c.what || '', film: c.film, pic: c.pic, keep: !!c.keep, truck: c.truck || '', maybe: !!c.truck && !c.sure && /^might/.test(c.what || ''), seen: !!c.seen, none: !!c.none, hit: c.hit || 0, size: c.size, fixed: !!c.mended })) };
  }
}
module.exports = { Nights, Clip, nightOf, moments, KINDS };
