'use strict';
// "Is there a way that I can have an area in my hub where I can look through all the recordings of motion, people, trucks and cars that happened during the night, say from 8 o'clock till 6 in the morning?
// Every night, and once it's within a week it just re-loops, so it's easy to manage. And this is within every camera I have." (1 January 2027)
//   A camera on the home Wi-Fi (Tapo) is watched all night (core/lookout.js, the same watching as for a truck). When something moves, its own video is kept: from four seconds before until five after.
//   An Arlo records by itself: its recordings of the night are fetched and kept, because Arlo's addresses for them run out.
//   Google says what it was (the same key as Nova); pictures of a camera inside the house are never sent there, they keep what Arlo says.
// And the truck that is looked out for: "it's got to record any time of the day for the truck." Every time it's seen is in here too, day or night, and that stays until somebody deletes it.
// Everything is in data/nights/, on the tablet only. A night goes after seven nights, or sooner when the tablet gets full, but never one that was kept with the star.
const EventEmitter = require('events'), fs = require('fs'), path = require('path');
const net = require('./net'), { run, jpegs, cutter, views, goThrough, INSIDE } = require('./lookout');

const DAY = 86400000, NIGHTS = 7, BEFORE = 4, AFTER = 5, LONGEST = 90, FREE_MB = 2500, MOST_MB = 20000, ASK_A_DAY = 400, SLOW_MS = Number(process.env.HUB_NIGHTS_SLOW_MS) || 4000;
const KINDS = ['person', 'car', 'truck', 'animal', 'other'];
const two = (n) => String(n).padStart(2, '0'), mins = (s) => { const q = String(s).split(':').map(Number); return q[0] * 60 + (q[1] || 0); };
const dayOf = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
// The night a moment belongs to: the day it began on.
const nightOf = (t) => { const d = new Date(t); if (d.getHours() < 12) d.setDate(d.getDate() - 1); return dayOf(d); };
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

class Nights extends EventEmitter {
  constructor({ store, registry, lookout, ask, dir }) {
    super(); Object.assign(this, { store, registry, lookout, ask, dir: dir || path.join(path.dirname(store.FILE), 'nights'), queue: [], asked: 0, recent: new Map() });
    lookout.nights = this; // it watches the cameras for both (core/lookout.js)
    lookout.on('film', (s) => this.truck(s).catch((e) => console.warn('[nights] ' + e.message))); lookout.on('wrong', (s) => this.notIt(s));
  }
  get d() { const db = this.store.load(); if (!db.nights) db.nights = { on: true, from: '20:00', until: '06:00', off: [] }; return db.nights; }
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

  now(t) { const d = this.d, n = new Date(t || Date.now()), m = n.getHours() * 60 + n.getMinutes(), a = mins(d.from), b = mins(d.until); return !!d.on && (a === b ? true : a < b ? m >= a && m < b : m >= a || m < b); }
  cameras() { return this.lookout.cameras(); }
  cams() { const off = this.d.off || []; return this.cameras().filter((c) => !off.includes(c.id)); }
  // The ones to be watched right now.
  wants() { return this.now() && !this.full ? this.cams().filter((c) => c.adapter !== 'arlo').map((c) => c.id) : []; }

  start() {
    if (this.timer) return; this._rescue(); this.tidy(); this.timer = setInterval(() => { this.tidy(); this._later(); }, 5 * 60000); if (this.timer.unref) this.timer.unref();
  }
  stop() { clearInterval(this.timer); this.timer = null; for (const w of this.lookout.watches.values()) if (w.run && w.run.clip) w.run.clip.stop(); this.flush(); }

  // The hub was started again in the middle of a recording (an update): what there is of it is kept.
  async _rescue() {
    const open = this.book.open || {}; this.book.open = {}; let l = []; try { l = fs.readdirSync(this.dir).filter((f) => /^tmp-/.test(f)); } catch (e) { /* nothing there yet */ }
    for (const f of l) { const id = f.slice(4, -4), o = open[id], film = id + '.mp4'; try { if (o) { await run(['-i', this.file(f), '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', this.file(film)], null, null, 60000, true); await this._whole({ id, cam: o.cam, at: o.at, film }); } } catch (e) { this.drop(film); } this.drop(f); }
  }
  // A recording of which only the film is there: how long it is, and what moved in it.
  async _whole(x) { const g = await goThrough(this.file(x.film), true), big = g.list[0]; if (!x.len) x.len = Math.round(g.len); return this._add(x, big ? big.best : [{ t: Math.min(2, x.len / 2), x: 0, y: 0, w: 1, h: 1 }], g.dim); }

  // ---- A camera that is watched ---- five times a second, with what moves in its picture
  frame(w, me, t) {
    const c = me.clip, k = me.motion.going(t, !c && this.busy(w.id)), moves = k || me.motion.turning;
    if (!c) { if (moves && this.now() && !this.full && this.cams().some((x) => x.id === w.id)) { me.clip = new Clip(this, w, me, t); if (k) me.clip.saw(k); } return; }
    if (moves) c.last = t; if (k) c.saw(k);
    if (t - c.last > AFTER || t - c.from > LONGEST || t < c.from) c.stop();
  }
  // Rain, moths round the lamp, a tree in a storm: when half of the last half hour was recorded, only something big that goes somewhere starts another one.
  busy(id) { const l = (this.recent.get(id) || []).filter((x) => Date.now() - x.at < 1800000); return l.reduce((n, x) => n + x.len, 0) > 900; }

  async _made(c) {
    const len = (c.end || 0) - c.t0, id = c.id, film = id + '.mp4', over = () => { this.drop(path.basename(c.tmp)); if (this.book.open) delete this.book.open[id]; this.save(); }; if (c.bad || len < 1.5) return over();
    try {
      await run(['-i', c.tmp, '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', this.file(film)], null, null, 60000, true);
      // The best three moments of whatever was largest and went furthest.
      const l = [...c.tracks.values()].map((p) => ({ p, s: Math.max(...p.map((b) => b.a)) * Math.min(30, Math.max(...p.map((b) => b.cx)) - Math.min(...p.map((b) => b.cx)) + 3) })).sort((a, b) => b.s - a.s), best = l.length ? views(l[0].p).map((v) => Object.assign(v, { t: v.t - c.t0 })) : [{ t: Math.min(len - 0.5, BEFORE + 1), x: 0, y: 0, w: 1, h: 1 }];
      await this._add({ id, cam: c.cam, at: Math.round(c.at), len: Math.round(len), film }, best, c.dim);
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
    x.name = cam ? cam.name : 'Camera'; x.night = nightOf(x.at); x.size = fs.statSync(f).size; x.hit = Math.round(Math.max(0, mid.t - 1.5) * 10) / 10; x.dim = dim || undefined; if (!x.kind) x.kind = null;
    x.best = best.map((v) => [v.t, v.x, v.y, v.w, v.h].map((n) => Math.round(n * 1000) / 1000)); // (until Google has said what it is)
    const b = this.book, s = (this.lookout.d.seen || []).filter((y) => this._same(x, y)); if (s.length) { this._mark(x, s[0]); for (const c of b.clips.filter((y) => s.some((z) => y.id === 's' + z.id))) { this.drop(c.film); this.drop(c.pic); b.clips = b.clips.filter((y) => y !== c); } }
    b.clips = b.clips.filter((c) => c.id !== x.id).concat(x).sort((p, q) => q.at - p.at); this.save();
    if (!x.truck) await this._what(x); return x;
  }
  // ---- The one that is looked out for ---- s: a time it was seen (core/lookout.js), with its film
  _mark(x, s) { x.truck = s.id; x.keep = true; x.kind = /car|hatch|sedan|wagon|suv/i.test(this.lookout.d.name || '') ? 'car' : 'truck'; x.none = undefined; x.what = (s.sure === 'maybe' ? 'might be the ' : 'the ') + (this.lookout.d.name || 'truck'); delete x.best; }
  _same(x, s) { return x.cam === s.cam && s.at > x.at - 6000 && s.at < x.at + (x.len + 4) * 1000; }
  async truck(s) {
    const b = this.book, x = b.clips.find((c) => c.truck === s.id || this._same(c, s)); if (x) { this._mark(x, s); return this.save(); } // in the night it was recorded anyway
    const id = 's' + s.id, y = { id, cam: s.cam, name: s.name, at: s.at - 1500, film: id + '.mp4', night: nightOf(s.at) }; fs.copyFileSync(this.lookout.file(s.film), this.put(y.film));
    if (s.pic) { y.pic = id + '.jpg'; fs.copyFileSync(this.lookout.file(s.pic), this.put(y.pic)); } y.size = fs.statSync(this.file(y.film)).size; y.len = Math.round((await goThrough(this.file(y.film)).catch(() => ({ len: 0 }))).len) || 8;
    if (!b.clips.some((c) => c.truck === s.id)) { this._mark(y, s); b.clips = b.clips.concat(y).sort((p, q) => q.at - p.at); this.save(); }
  }
  notIt(s) { for (const x of this.book.clips.filter((c) => c.truck === s.id)) { if (x.id === 's' + s.id) this.change({ id: x.id, remove: true }); else { x.truck = x.keep = undefined; x.what = ''; } } this.save(); }

  outside(x) { const c = this.registry.get(x.cam); return !INSIDE.test((c ? c.name + ' ' + (c.room || '') : x.name) || ''); }
  // What was it?
  async _what(x) {
    const full = { x: 0, y: 0, w: 1, h: 1 }, f = this.file(x.film), v = (x.best || []).map(([t, a, b, w, h]) => ({ t, x: a, y: b, w, h }));
    if (x.kind && x.kind !== 'vehicle') { delete x.best; return this.save(); }
    if (!this.outside(x)) { x.kind = x.kind === 'vehicle' ? 'car' : 'other'; delete x.best; return this.save(); }
    const day = new Date().toDateString(); if (this.day !== day) { this.day = day; this.asked = 0; } if (this.asked >= ASK_A_DAY) return;
    try {
      const pics = []; for (const o of [Object.assign({}, v[v.length >> 1], full)].concat(v)) { const b = jpegs(await run(['-ss', Math.max(0, Math.min(x.len - 0.2, o.t)).toFixed(2), '-i', f, '-frames:v', '1', '-vf', cutter([o]), '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'], null, null, 20000, true).catch(() => Buffer.alloc(0)))[0]; if (b) pics.push(b); }
      if (!pics.length) throw new Error('no picture'); this.asked++;
      const t = await this.ask([{ text: 'These pictures are from a home security camera (' + x.name + ') ' + (x.dim ? 'at night' : 'in the evening or early morning') + '. The first is the whole picture, the others show what moved in it, at different moments.' }].concat(pics.slice(0, 4).map((jpeg) => ({ jpeg })), [{ text:
        'What moved? Answer with JSON only: {"kind":"person, car, truck, animal, other or nothing","what":"what it is and does, in at most nine plain words"}\n"person": anybody on foot, on a bike or a scooter, also when there is a vehicle too. "truck": a ute, pickup, van, truck or bus. "car": any other car. "nothing": rain, insects, branches, shadows or lights. Something parked that doesn\'t move doesn\'t count. In black and white, don\'t guess a colour.' }]));
      const m = /\{[\s\S]*\}/.exec(String(t)), r = JSON.parse(m ? m[0] : 'x'), k = String(r.kind || '').toLowerCase().trim();
      x.kind = KINDS.includes(k) ? k : 'other'; x.what = k === 'nothing' && !r.what ? '' : String(r.what || '').replace(/[.\s]+$/, '').slice(0, 90); if (k === 'nothing') x.none = true; delete x.best; this.problem = null;
    } catch (e) { x.tries = (x.tries || 0) + 1; this.problem = e.message; if (x.tries > 12) { x.kind = x.kind === 'vehicle' ? 'car' : 'other'; delete x.best; } }
    this.save();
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
    if (this.fetching) return; this.fetching = true;
    try {
      for (let r; !this.full && (r = this.queue.shift());) {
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
    for (const c of b.clips.filter((x) => !x.keep && x.night < last)) gone(c);
    let free = this.room(), used = this.used(); const old = b.clips.filter((c) => !c.keep).reverse();
    while ((free < FREE_MB || used > MOST_MB) && old.length) { const c = old.shift(), mb = (c.size || 0) / 1048576; gone(c); free += mb; used -= mb; }
    this.full = free < FREE_MB / 2; // (full of other things, then: nothing is recorded rather than the tablet coming to a stop)
  }

  change(b) {
    const d = this.d, hm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || ''), x = b.id && this.book.clips.find((c) => c.id === b.id);
    if (b.on !== undefined) d.on = !!b.on; if (hm(b.from)) d.from = b.from; if (hm(b.until)) d.until = b.until; if (Array.isArray(b.cams)) d.off = this.cameras().map((c) => c.id).filter((id) => !b.cams.includes(id));
    if (x && b.keep !== undefined) x.keep = b.keep ? true : undefined; if (x && b.seen) x.seen = true;
    if (x && KINDS.includes(b.kind)) { x.kind = b.kind; x.none = undefined; delete x.best; }
    if (x && b.remove) { this.drop(x.film); this.drop(x.pic); this.book.clips = this.book.clips.filter((c) => c !== x); }
    this.store.save(); this.save(); this.lookout.sync();
  }
  // For Nova: "did anybody come past last night?"
  said() {
    const v = this.view(), n = v.nights.find((x) => x.key === v.night); if (!v.on || v.night === 'truck' || v.night === 'kept') return ''; const l = v.clips.filter((c) => !c.none), t = (at) => new Date(at).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });
    const some = l.filter((c) => c.truck || c.kind === 'person' || c.kind === 'truck').concat(l.filter((c) => !c.truck && c.kind === 'car')).slice(0, 12).sort((a, b) => a.at - b.at);
    return 'Camera recordings of the night that began on ' + v.night + ' (every night ' + v.from + ' to ' + v.until + ', the page "recordings" shows them): ' + (l.length ? l.length + ' in all, ' + n.people + ' with people, ' + n.cars + ' with cars or trucks. ' + some.map((c) => t(c.at) + ' ' + c.name + ': ' + (c.what || c.kind)).join('; ') : 'nothing') + '.';
  }
  // night: the one to look at; none: the newest with something in it
  view(night) {
    const d = this.d, b = this.book, cams = this.cams().map((c) => c.id), by = {}; for (const c of b.clips) { if (c.truck && !this.now(c.at)) continue;  const n = by[c.night] = by[c.night] || { key: c.night, n: 0, people: 0, cars: 0 }; n.n++; if (c.kind === 'person') n.people++; if (c.kind === 'car' || c.kind === 'truck') n.cars++; }
    // The nights there are to look at: seven of them, tonight when it has begun; and before them every time the truck was seen, and after them what was kept.
    const tonight = nightOf(Date.now()), l = [], early = new Date().getHours() < 12, mine = b.clips.filter((c) => c.truck), kept = b.clips.filter((c) => c.keep && !c.truck), none = (k) => ({ key: k, n: 0, people: 0, cars: 0 });
    for (let i = 0; i <= NIGHTS; i++) { const k = nightOf(Date.now() - i * DAY); if (i ? i < NIGHTS || by[k] : this.now() || by[k] || early) l.push(by[k] || none(k)); }
    const first = l.find((n) => n.n) || l[0]; if (mine.length) l.unshift({ key: 'truck', n: mine.length, name: this.lookout.d.name || 'truck' }); if (kept.length) l.push({ key: 'kept', n: kept.length });
    const key = l.some((n) => n.key === night) ? night : first.key, list = key === 'truck' ? mine : key === 'kept' ? kept : b.clips.filter((c) => c.night === key && (!c.truck || this.now(c.at)));
    return { on: !!d.on, from: d.from, until: d.until, recording: this.now(), tonight, night: key, nights: l, full: !!this.full, used: Math.round(this.used()), waiting: this.queue.length + (this.fetching ? 1 : 0), problem: this.problem || null,
      cams: this.cameras().map((c) => { const w = this.lookout.watches.get(c.id); return { id: c.id, name: c.name, on: cams.includes(c.id), arlo: c.adapter === 'arlo', state: c.adapter === 'arlo' ? 'arlo' : w ? w.state : 'off', rec: !!(w && w.run && w.run.clip) }; }),
      clips: list.map((c) => ({ id: c.id, cam: c.cam, name: c.name, at: c.at, len: c.len, kind: c.kind === 'vehicle' ? 'car' : c.kind, what: c.what || '', film: c.film, pic: c.pic, keep: !!c.keep, truck: !!c.truck, seen: !!c.seen, none: !!c.none, hit: c.hit || 0, size: c.size })) };
  }
}
module.exports = { Nights, Clip, nightOf, KINDS };
