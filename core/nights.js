'use strict';
// "Is there a way that I can have an area in my hub where I can look through all the recordings of motion, people, trucks and cars that happened during the night, say from 8 o'clock till 6 in the morning?
// Every night, and once it's within a week it just re-loops, so it's easy to manage. And this is within every camera I have." (1 January 2027)
// And then: "do motion on all of them throughout the day and not just night time. I want to go through the movement of every day on every camera." So now it's day and night; only the night can still be chosen.
// A day goes from midnight to midnight; only "last night", asked for in words, goes on into the next morning.
//   A camera on the home Wi-Fi (Tapo) is watched all the time (core/lookout.js, the same watching as for a truck). When something moves, its own video is kept: from four seconds before until five after.
//   An Arlo records by itself: its recordings are fetched and kept, because Arlo's addresses for them run out.
//   What it was, the tablet sees by itself (core/eye.js), also inside the house: those pictures never leave it. Google (the same key as Nova) only adds the words, several recordings in one question, and not many
//   of those a day: "You need to fix this so it doesn't use all the quota. I need this running properly."
// And the truck that is looked out for: "it's got to record any time of the day for the truck." Every time it's seen is in here too, and that stays until somebody deletes it.
// Everything is in data/nights/, on the tablet only. A day goes after seven days, or sooner when the tablet gets full, but never one that was kept with the star.
const EventEmitter = require('events'), fs = require('fs'), path = require('path');
const net = require('./net'), { evenly, sound, inPieces } = require('./evenly'), { SQUARE } = require('./eye/scene'), { json, quotaDay, USED_UP } = require('./gemini'), pets = require('./pets'), { run, jpegs, cutter, views, passed, went, goThrough, INSIDE } = require('./lookout');

const DAY = 86400000, NIGHTS = 7, BEFORE = 4, AFTER = 5, LONGEST = 90, FREE_MB = 2500, MOST_MB = 20000, ASK_A_DAY = 60, ALONE = 20, TOGETHER = 8, SLOW_MS = Number(process.env.HUB_NIGHTS_SLOW_MS) || 4000;
const KINDS = ['person', 'bike', 'truck', 'car', 'animal']; // ("remove the other, because there's pretty much nothing else that it could be")
// "The filtering with cars and people has to work properly, and when both are in the picture they are in both." (1 January 2027) So a recording has everything that moved in it; the first is what it's shown as.
const kindsOf = (c) => (c.kinds || (c.kind ? [c.kind === 'vehicle' ? 'car' : c.kind] : [])).filter((k) => KINDS.includes(k));
// Scooters, motorbikes and bicycles, in the words about it (not one that only stands there).
const wheels = (t) => /\b(?:scooters?|(?:motor|mini|dirt|push|e)?[- ]?bikes?|biking|bicycles?|cyclists?|cycling|motorcycles?|mopeds?|skateboards?|trikes?|tricycles?)\b/i.test(String(t || '').replace(/\b(?:parked|standing|leaning|past|by|near|beside|next to|behind) (?:an? |the |two )?(?:[\w-]+ ){0,2}?(?:motor|mini|dirt|push|e)?[- ]?(?:scooters?|bikes?|bicycles?|motorcycles?)\b/gi, ''));
// "Just add the truck category with cars" (1 January 2027): on the screen a ute, a van and a truck are cars.
// (peek: who was plain to see at the first look, until all of it was gone through)
const sofar = (c) => { const l = kindsOf(c); return l.length || c.eyed || !c.peek ? l : c.peek; }, shown = (c) => [...new Set(sofar(c).map((k) => (k === 'truck' ? 'car' : k)))];
const has = (c, ...k) => kindsOf(c).some((x) => k.includes(x));
function set(x, l) { x.kinds = KINDS.filter((k) => l.includes(k)); x.kind = x.kinds[0] || null; }
// The moments to look at, out of everything that moved: three of whatever was largest and went furthest, and one of the two next. The other sort goes first there: somebody on foot beside a car, or a car behind somebody on foot.
function moments(tracks, t0) {
  const mid = (l) => l[l.length >> 1], at = (v) => Object.assign(v, { t: v.t - t0 }), l = tracks.map((p) => ({ p, car: !!passed(p), s: Math.max(...p.map((b) => b.a)) * Math.min(30, Math.max(...p.map((b) => b.cx)) - Math.min(...p.map((b) => b.cx)) + 3) })).sort((a, b) => b.s - a.s); if (!l.length) return null;
  return { best: views(l[0].p).map(at), more: l.slice(1).sort((a, b) => (b.car !== l[0].car) - (a.car !== l[0].car) || b.s - a.s).slice(0, 2).map((o) => at(mid(views(o.p)))), cars: l.every((o) => o.car), went: l.some((o) => o.car || went(o.p)) };
}
const short = (l) => l.map((v) => [v.t, v.x, v.y, v.w, v.h].map((n) => Math.round(n * 1000) / 1000)), long = (l) => (l || []).map(([t, x, y, w, h]) => ({ t, x, y, w, h }));
const two = (n) => String(n).padStart(2, '0'), mins = (s) => { const q = String(s).split(':').map(Number); return q[0] * 60 + (q[1] || 0); };
const dayOf = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
// "It should just be today and yesterday. Yesterday up until midnight, and then today is from midnight onwards." (2 January 2027) The day a moment is in, by the clock of the tablet, and the day that was so many days ago
// (by the calendar: a day is an hour longer or shorter when the clocks change).
const dayAt = (t) => dayOf(new Date(t)), daysAgo = (n) => { const d = new Date(); return dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12)); };
// The night a moment belongs to, for "last night" when somebody asks for it in words, and for when a recording goes: what happens in the small hours still belongs to the day before.
const nightOf = (t) => { const d = new Date(t); if (d.getHours() < 6) d.setDate(d.getDate() - 1); return dayOf(d); };
// Whatever takes longer than that isn't waited for: one that hangs never holds up the others.
const within = (p, ms) => { let t; return Promise.race([p, new Promise((ok, no) => { t = setTimeout(() => no(new Error('It took too long')), ms); if (t.unref) t.unref(); })]).finally(() => clearTimeout(t)); };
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

// How loud the loudest moments of a sound are (16 bits, 8000 a second), looked at a tenth of a second at a time; null when there is nothing to go by.
function loud(b) {
  const l = []; for (let o = 0; o + 1600 <= b.length; o += 1600) { let m = 0, q = 0; for (let i = 0; i < 1600; i += 2) m += b.readInt16LE(o + i); m /= 800; for (let i = 0; i < 1600; i += 2) q += (b.readInt16LE(o + i) - m) ** 2; l.push(Math.sqrt(q / 800)); }
  return l.length ? l.sort((p, q) => p - q)[Math.floor((l.length - 1) * 0.97)] : null;
}

// Words that say nothing, what each sort is called, and words that mean much the same.
const DULL = new Set('a an the any all of in on at to by is was were did do does when who what where show me find search for and or with from there have has had come came go went past video videos recording recordings clip clips camera cameras time times last'.split(' '));
const SAY = { bike: 'bike scooter motorbike', person: 'person people somebody someone anybody visitor', car: 'car vehicle', truck: 'truck vehicle', animal: 'animal' };
const ALSO = { courier: ['courier', 'deliver', 'parcel', 'package', 'postie', 'box '], man: ['man ', 'men ', 'guy'], woman: ['woman', 'women', 'lady'], kid: ['kid', 'child', 'boy', 'girl'], dog: ['dog', 'pupp'], cat: ['cat ', 'cats ', 'kitten'], bike: ['bike', 'bicycl', 'cycl', 'scooter', 'motorb'], ute: ['ute', 'pickup', 'pick up'], truck: ['truck', 'ute ', 'van ', 'lorry'], van: ['van ', 'vans ', 'minivan', 'truck '], scooter: ['scooter', 'moped'], motorbike: ['motorb', 'motorc', 'dirt bike', 'mini bike', 'minibike'], grey: ['grey', 'gray', 'silver'], rubbish: ['rubbish', 'bin ', 'bins '] };
Object.assign(ALSO, { delivery: ALSO.courier, deliveries: ALSO.courier, parcel: ALSO.courier, package: ALSO.courier, post: ALSO.courier, postie: ALSO.courier, mail: ALSO.courier.concat('mail'), men: ALSO.man, women: ALSO.woman, lady: ALSO.woman, child: ALSO.kid, children: ALSO.kid, boy: ALSO.kid, girl: ALSO.kid, bicycle: ALSO.bike, scooter: ALSO.bike, pickup: ALSO.ute, gray: ALSO.grey, silver: ALSO.grey, people: ['person'], bin: ALSO.rubbish, star: ['star '], starred: ['star '] });
// An Arlo's recording: Arlo itself thought it worth keeping, so it's always in the list, whatever was in it.
const box = (d) => [d.x, d.y, d.w, d.h].map((v) => Math.round(v * 1000) / 1000), unbox = (l) => (l ? { x: l[0], y: l[1], w: l[2], h: l[3] } : null);
const near = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 && w * h > 0.3 * Math.min(a.w * a.h, b.w * b.h); };
const ofArlo = (x) => String(x.id)[0] === 'a', idOf = (r) => 'a' + Number(r.at).toString(36) + require('crypto').createHash('sha1').update(String(r.id)).digest('hex').slice(0, 5);
// How often a recording was gone through: 2 is with parked cars and insects known for what they are, 3 with cars only when they're seen to drive, 4 with the bushes of the garden known for what they are. HEARD: the same for its sound.
const NOW = 5, HEARD = 2, VEHICLE = '(?:van|ute|truck|car|vehicle|pickup|suv|bus|sedan|hatchback|wagon|lorry)s?';
// "This should be under people, not trucks" (1 January 2027): a van that was parked there all the time had "driven away", said Google. The words about it go as well: "A man on a bike, and a van drives away" -> "A man on a bike".
function without(t) {
  const end = new RegExp('(?:,\\s*(?:and\\s+)?|\\s+(?:and|as|while)\\s+)(?:an?\\s+|the\\s+|two\\s+)?(?:[\\w-]+\\s+){0,3}?' + VEHICLE + '\\b[^,]*$', 'i'), start = new RegExp('^(?:an?\\s+|the\\s+|two\\s+)?(?:[\\w-]+\\s+){0,2}?' + VEHICLE + '\\b[^,]*?(?:,\\s*(?:and\\s+)?|\\s+(?:and|as|while)\\s+)', 'i');
  let o = String(t || '').replace(end, ''); if (o === t) o = o.replace(start, ''); return new RegExp('^(?:an?\\s+|the\\s+)?(?:[\\w-]+\\s+){0,3}?' + VEHICLE + '\\b', 'i').test(o) ? '' : o.trim();
}
class Nights extends EventEmitter {
  constructor({ store, registry, lookout, ask, dir, note }) {
    super(); Object.assign(this, { store, registry, lookout, ask, note, dir: dir || path.join(path.dirname(store.FILE), 'nights'), queue: [], looked: 0, recent: new Map(), judged: [], bad: new Map() });
    lookout.nights = this; // it watches the cameras for both (core/lookout.js)
    lookout.on('film', (s) => this.truck(s).catch((e) => console.warn('[nights] ' + e.message))); lookout.on('found', (s) => { const x = this.book.clips.find((c) => this._same(c, s)); if (x) { this._mark(x, s); this.save(); } }); lookout.on('wrong', (s) => this.notIt(s)); lookout.on('judged', (j) => { this.judged.push(j); if (this.judged.length > 200) this.judged.shift(); });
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
  // quiet: nothing that shows has changed, so no screen has to draw its list again (in the middle of a film)
  save(quiet) { if (!quiet) this.emit('change'); if (this.saving) return; this.saving = setTimeout(() => this.flush(), 300); if (this.saving.unref) this.saving.unref(); }
  flush() { clearTimeout(this.saving); this.saving = null; if (!this._book) return; try { this.put('x.jpg'); const f = path.join(this.dir, 'list.json'); fs.writeFileSync(f + '.new', JSON.stringify(this._book), { mode: 0o600 }); fs.renameSync(f + '.new', f); } catch (e) { console.warn('[nights] the list: ' + e.message); } }

  now(t) { const d = this.d, n = new Date(t || Date.now()), m = n.getHours() * 60 + n.getMinutes(), a = mins(d.from), b = mins(d.until); return !!d.on && (d.all || (a === b ? true : a < b ? m >= a && m < b : m >= a || m < b)); }
  cameras() { return this.lookout.cameras(); }
  cams() { const off = this.d.off || []; return this.cameras().filter((c) => !off.includes(c.id)); }
  // The ones to be watched right now.
  wants() { return this.now() && !this.full ? this.cams().filter((c) => c.adapter !== 'arlo').map((c) => c.id) : []; }

  start() {
    if (this.timer) return; for (const c of this.book.clips) { if (c.none && ofArlo(c)) c.none = undefined; if (!c.mine && wheels(c.what) && !has(c, 'bike')) this._is(c, kindsOf(c).concat('person', 'bike')); } this._rescue(); this._older(); this.tidy(); this.timer = setInterval(() => { this.tidy(); this._look(); this._later(); this._sort(); }, 5 * 60000); setTimeout(() => this._look(), 15000).unref(); setTimeout(() => { this._even().then(() => this._hear()).catch(() => {}); this._later().then(() => this._sort()).catch(() => {}); }, 60000).unref(); if (this.timer.unref) this.timer.unref();
  }
  stop() { clearInterval(this.timer); this.timer = null; for (const w of this.lookout.watches.values()) if (w.run && w.run.clip) w.run.clip.stop(); this.flush(); }

  // The hub was started again in the middle of a recording (an update): what there is of it is kept.
  async _rescue() {
    const open = this.book.open || {}; this.book.open = {}; let l = []; try { l = fs.readdirSync(this.dir).filter((f) => /^tmp-/.test(f)); } catch (e) { /* nothing there yet */ }
    for (const f of l) { const id = f.slice(4, -4), o = open[id], film = id + '.mp4'; try { if (o) { await run(['-i', this.file(f), '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', this.file(film)], null, null, 60000, true); await this._whole({ id, cam: o.cam, at: o.at, film }); } } catch (e) { this.drop(film); } this.drop(f); }
  }
  // A film is played, right now, on the tablet itself (here) or on another screen; the page says so every few seconds. "Make sure the playback is correct as well and not laggy" (2 January 2027): what can wait does until it's
  // over, so the tablet has its hands free for it. And a film that somebody is looking at isn't swapped for a louder one under their eyes.
  plays(o) { const now = Date.now(); this.shown = o.on ? { id: String(o.id || ''), until: now + 9000 } : null; if (!o.here) return; this.held = o.on ? now + 9000 : 0; const eye = this.lookout.eye; if (eye && eye.hold) eye.hold(o.on ? 9000 : 0); }
  async _free(secs) { for (let i = 0; (secs === undefined || i < secs) && this.held > Date.now(); i++) await wait(1000); }
  async _unseen(id) { for (let i = 0; i < 120 && this.shown && this.shown.id === id && this.shown.until > Date.now(); i++) await wait(1000); }
  // What was recorded before the tablet could see for itself ("other are just other cars, I don't know why they're an other"), or before it knew a parked van from one that drives: gone through once more, the newest
  // first, while nobody watches a camera (but not waiting for that the whole evening).
  _todo(c) { const sure = c.eyed || {}; if (c.raw) return false; if (c.v === 2) return !c.truck && !c.mine && has(c, 'car', 'truck'); if (c.v === 3) return !c.truck && !c.mine && !has(c, 'bike') && this.outside(c) && ['person', 'animal'].some((k) => has(c, k) && !(sure[k] >= 0.8)); if (c.v === 4) return !c.truck && !c.mine && (!kindsOf(c).length || (!!c.parked && !has(c, 'car', 'truck'))); return !c.truck && !c.mine && !(c.v >= NOW) && (ofArlo(c) || !c.eyed || (has(c, 'car', 'truck') && has(c, 'person', 'animal')) || (has(c, 'person') && !(sure.person >= 0.9)) || (has(c, 'animal') && !(sure.animal >= 0.9)) || (!kindsOf(c).length && !c.none && !c.blind)); } // ("patio is thinking bugs are people", 2 January 2027; v 4: cats and dogs that it missed, and vans that drove past and were taken for parked)
  async _sort() {
    const eye = this.lookout.eye; if (!eye || this.sorting) return; this.sorting = true; let n = 0, waits = 60;
    try {
      for (;;) {
        const l = this.book.clips.filter((c) => this._todo(c)), day = l.filter((c) => dayAt(c.at) === this.want), both = (c) => has(c, 'car', 'truck') && has(c, 'person', 'animal'), x = day.find(both) || day[0] || l.find(both) || l[0]; if (!eye.ok) break; if (!x) { const z = this.book.clips.find((c) => this._leafy(c)), y = z || this.book.clips.find((c) => this._which(c)); if (!y) break; while (this.looking || this.fetching || this.held > Date.now()) await wait(1000); if (!this.book.clips.includes(y)) continue; if (!(z ? await this._leaves(y) : await this._beast(y))) break; if (z) this.save(); n++; this.save(n % 8 !== 0); await wait(SLOW_MS / 4); continue; } // (the day somebody is looking at goes first: "there's no cars on all cameras on the 27th"; and people that are under the cars as well before the rest)
        while (waits-- > 0 && this.lookout.live && this.lookout.live.busy && this.lookout.live.busy()) await wait(5000); while (this.looking || this.fetching || this.held > Date.now()) await wait(1000); if (!this.book.clips.includes(x) || !this._todo(x)) continue; // (what just came goes first)
        if (x.best) { await this._eye(x); if (!x.eyed) break; x.v = NOW; } else if (!(await this._again(x))) break;
        this.save(++n % 8 !== 0); await wait(SLOW_MS / 4);
      }
    } finally { this.sorting = false; if (n) this.save(); }
  }
  // Somebody in a recording that was sorted before it was known that a bush at dusk is a bush, or before somebody said so of that place: looked at once more, quietly, after everything else. Nobody is taken away there who goes
  // anywhere or is seen anywhere but where a bush stands. (No question to Google: what it said stays, unless it's plain that it was the bush.)
  _leafy(c) { return !c.leaf && !c.raw && !c.best && !c.truck && !c.mine && !c.blind && !!c.film && has(c, 'person') && !has(c, 'bike') && this.outside(c) && (!ofArlo(c) || this._spots(c.cam).length > 0); }
  async _leaves(x) {
    const eye = this.lookout.eye, o = { early: !ofArlo(x), spots: this._spots(x.cam) }, others = this._others(x), y = { len: x.len }; let r, bush = false;
    try {
      this._moved(y, await goThrough(this.file(x.film), true)); const v = long(y.best); r = await eye.recording(this.file(x.film), v.concat(long(y.more)), x.len, !!x.dim, ofArlo(x), others, true, o); if (!r.kinds.includes('person') && !y.went) {
        const m = v[v.length >> 1], b = r.bush || [], l = (x.who ? [Object.assign({ t: m.t }, unbox(x.who))] : await this._perhaps(x, m)).filter((d) => !b.some((e) => near(d, e))); bush = b.length + l.length > 0; for (const d of l) if (bush) bush = !!(await eye.stands(Object.assign({ file: this.file(x.film), t: Math.max(0, Math.min(x.len - 0.2, d.t)), len: x.len, box: { x: d.x, y: d.y, w: d.w, h: d.h }, is: 'person', others }, o))); } // (all of them: one that doesn't just stand there may be who was meant)
    } catch (e) { if (!eye.ok || /^The eye/.test(e.message)) return false; } x.leaf = 1; if (!r || !this.book.clips.includes(x) || x.mine) return true; for (const b of r.bush || []) if (b.sure) this._spot(x, b);
    if (r.kinds.includes('person')) { if (r.at && r.at.is === 'person') x.who = box(r.at); return true; } if (!bush) return true; const l = kindsOf(x).filter((k) => k !== 'person'); set(x, l); x.eyed = Object.assign({}, x.eyed, { person: 0 }); x.what = l.length ? r.what || '' : ''; if (!l.length) this._nothing(x); return true;
  }
  // Where the person could be that somebody saw in it: where it looks a little like one, and else where it moved most.
  async _perhaps(x, m) { const eye = this.lookout.eye, l = eye.faint ? await eye.faint(this.file(x.film), x.len) : []; return l.length ? l : m && m.w * m.h < 0.4 ? [m] : []; }
  // "Not a person": it goes out of the list, and the hub knows from then on that a bush stands there. The other recordings of that camera are held against it as well, quietly.
  _nobody(x) {
    const l = kindsOf(x).filter((k) => k !== 'person' && k !== 'bike'); set(x, x.truck ? l.concat(x.kind || []) : l); if (!x.truck) x.what = l.length && x.what ? String(x.what).replace(/^.*?\b(?:person|people)\b[^,]*?(?:,| and )\s*/i, '') : ''; if (/\b(?:person|people|man|men|woman|women|somebody|someone|boy|girl|child|kid)\b/i.test(x.what || '')) x.what = ''; else if (x.what) x.what = x.what[0].toUpperCase() + x.what.slice(1); if (!l.length) this._nothing(x); x.mine = Date.now(); x.not = 1; this._done(x);
    const learn = async () => {
      let d = unbox(x.who); const eye = this.lookout.eye;
      if (!d && eye && eye.ok) try { const r = await eye.recording(this.file(x.film), [], x.len, !!x.dim, true); if (r.at && r.at.is === 'person') d = r.at; } catch (e) { /* then by what moved */ }
      if (!d && eye && eye.ok) try { const y = { len: x.len }; this._moved(y, await goThrough(this.file(x.film), true)); const v = long(y.best), m = v[v.length >> 1], l = await this._perhaps(x, m); d = (m.w * m.h < 0.4 && l.find((e) => near(e, m))) || l[0]; } catch (e) { /* not to be told */ } // (the one that moves, when there are several)
      if (!d || !x.not) return; x.who = box(d); this._spot(x, d, true); for (const c of this.book.clips) if (c.cam === x.cam && c !== x && c.leaf && !c.mine && has(c, 'person') && (!c.who || near(unbox(c.who), d))) c.leaf = undefined; this.save(); this._sort();
    }; this.taught = learn().catch((e) => console.warn('[nights] ' + e.message));
  }
  // An animal that was called something before the tablet could tell a dog from above from a cat (core/eye/which.js): looked at once more, after everything else, and only for that.
  _which(c) { return !c.raw && !c.best && !c.truck && !c.blind && !c.pet && !!c.film && has(c, 'animal') && !/\bdogs?\b/i.test(c.what || '') && !!this.lookout.eye.which; }
  async _beast(x) {
    const eye = this.lookout.eye, t = (x.hit || 0) + 1.5; let r = { tell: null }; try { r = await eye.which(this.file(x.film), [t, t + 0.8, t - 0.8, t + 1.6, x.len * 0.5, x.len * 0.25], x.len); } catch (e) { if (!eye.ok || /^The eye/.test(e.message)) return false; } x.pet = Object.assign({}, x.pet, { tell: r.tell }); return true;
  }
  // What is said about it, with the animal called what it is, and the dog of the house by its name.
  _say(c) { return has(c, 'animal') ? pets.say(c, this.d.pet) : c.what || ''; }
  // One that was sorted before. What Google said about somebody on foot stays, unless the tablet saw that it was an insect; a car only when it really went somewhere.
  async _again(x) {
    const y = { id: x.id, at: x.at, cam: x.cam, name: x.name, film: x.film, len: x.len, kind: null, again: true }; try { const g = await goThrough(this.file(x.film), true); this._moved(y, g); y.dim = g.dim || undefined; await this._eye(y); } catch (e) { y.eyed = {}; y.blind = true; } if (!y.eyed) return false;
    const was = kindsOf(x), old = x.eyed, now = kindsOf(y), late = x.v === 2, leafy = x.v === 3, more = x.v === 4, keeps = was.filter((k) => (k === 'car' || k === 'truck' ? !(y.parked || (this._lot(x.cam) && has(x, 'person', 'animal'))) : late || more ? true : leafy && !(old && old[k]) ? true : k === 'bike' ? wheels(x.what) : wheels(x.what) || (!y.doubt && !old))), l = now.concat(keeps.filter((k) => !(k === 'car' && now.includes('truck')))), gone = was.filter((k) => !l.includes(k));
    x.eyed = late || more ? Object.assign({}, old, y.eyed) : y.eyed; x.v = NOW; x.leaf = 1; x.who = y.who || x.who; x.lot = y.lot; x.blind = y.blind; if (y.pet) x.pet = Object.assign({}, x.pet, y.pet); set(x, l); if (gone.some((k) => k === 'car' || k === 'truck') && !l.some((k) => k === 'car' || k === 'truck')) x.what = without(x.what); if (!l.length || gone.some((k) => k !== 'car' && k !== 'truck')) x.what = y.what || '';
    if (l.length) { x.none = undefined; if (!x.what || !was.length) x.what = y.what || x.what || ''; } else if (y.none) x.none = true;
    // Nothing it knows, or somebody that it isn't sure of: Google is asked, together with others.
    const faint = l.some((k) => (k === 'person' || k === 'animal') && !((x.eyed[k] || 0) >= 0.75)); if (!late && !x.none && y.best && this.outside(x) && (faint || (!l.length && y.went))) Object.assign(x, { best: y.best, more: y.more, went: y.went, bush: y.bush });
    if (ofArlo(x) && (y.seenAt || y.best)) { if (await this._pic(x, y.seenAt ? [y.seenAt] : long(y.best))) x.shape = (x.shape || 0) + 1; if (y.hit != null) x.hit = y.hit; } return true;
  }
  // "When I turn on sound there's nothing": is there any in this film, of a sort that plays everywhere, and can it be heard? An Arlo outside can be so quiet that it seems to have none: then it's made louder. The
  // pictures stay as they are.
  async _sound(x) {
    const f = this.file(x.film); let k = null, up = 1; try { k = sound(f); } catch (e) { /* can't be told */ } if (k === null) return; x.heard = HEARD; x.sound = !!k; x.still = undefined; if (!k) return this._joined(x, f); const plays = /^mp4a|^Opus/.test(k);
    try { const l = loud(await run(['-i', f, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'], null, 4e6, 60000, true)); if (l !== null && l < 10) { x.sound = false; x.still = 1; return; } if (l) up = Math.min(16, 4000 / l); } catch (e) { /* as loud as it is */ } // (still: there is a sound track, with nothing at all on it)
    if (plays && up < 1.8 && !inPieces(f)) return; const tmp = this.put('snd-' + x.id + '.mp4');
    try { await run(['-i', f, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy'].concat(plays && up < 1.8 ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '64k'].concat(up < 1.8 ? [] : ['-af', 'volume=' + up.toFixed(2) + ',alimiter=limit=0.9']), ['-movflags', '+faststart', '-y', tmp]), null, null, 60000, true); if (sound(tmp)) { await this._unseen(x.id); fs.renameSync(tmp, f); x.size = fs.statSync(f).size; x.up = (x.up || 0) + 1; } else if (!plays) x.sound = false; } catch (e) { if (!plays) x.sound = false; } finally { this.drop('snd-' + x.id + '.mp4'); }
  }
  // One without sound that came in pieces: made into one, without touching the pictures. (A player doesn't know how long those are until it has read all of it, and its bar can't go along with it.)
  async _joined(x, f) { if (!inPieces(f)) return; const tmp = this.put('snd-' + x.id + '.mp4'); try { await run(['-i', f, '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', tmp], null, null, 60000, true); if (!inPieces(tmp)) { await this._unseen(x.id); fs.renameSync(tmp, f); x.size = fs.statSync(f).size; x.up = (x.up || 0) + 1; } } catch (e) { /* as it came */ } finally { this.drop('snd-' + x.id + '.mp4'); } }
  // The ones that came before it listened like that.
  async _hear() { if (this.hearing) return; this.hearing = true; try { for (const c of this.book.clips.filter((x) => ofArlo(x) && !x.raw && x.heard !== HEARD)) { await this._free(); if (!this.book.clips.includes(c)) continue; try { await this._sound(c); } catch (e) { /* as it is */ } c.heard = HEARD; await wait(SLOW_MS / 20); this.save(true); } } finally { this.hearing = false; this.save(); } }
  // Their pictures at even steps, so they run smoothly (core/evenly.js); new ones are made that way.
  async _even() { for (const c of this.book.clips.filter((x) => !x.even && !x.raw)) { try { evenly(this.file(c.film)); } catch (e) { /* as it was */ } c.even = true; await wait(40); } this.save(true); }
  // The times the truck was seen before there were recordings: those films belong here as well.
  async _older() { for (const s of (this.lookout.d.seen || []).slice()) if (s.film && !this.book.clips.some((c) => c.truck === s.id)) try { await this.truck(s); } catch (e) { /* its film is gone */ } }
  // A recording of which only the film is there: how long it is, and what moved in it.
  async _whole(x, keep) {
    let g = null; try { g = await goThrough(this.file(x.film), true); } catch (e) { if (!keep) throw e; } // (keep: it can't be gone through, not at the third try either. It's kept all the same: nothing that Arlo recorded gets lost)
    if (g) { if (!x.len) x.len = Math.round(g.len); this._moved(x, g); } else { x.len = x.len || 10; x.went = true; x.best = [[x.len / 2, 0, 0, 1, 1]]; } return this._add(x, long(x.best), !!g && g.dim);
  }
  _moved(x, g) { const big = g.list[0], m = moments(g.moves || [], 0); if (m) { x.more = m.more.length ? short(m.more) : undefined; x.cars = m.cars || undefined; x.went = m.went || undefined; } x.best = short(m ? m.best : big ? big.best : [{ t: Math.min(2, x.len / 2), x: 0, y: 0, w: 1, h: 1 }]); }

  // ---- When was each camera really watched? ---- "I'm not too sure why it starts at 6 o'clock, because there was movement all throughout the day" (1 January 2027): until that evening only the nights were
  // recorded, and nothing said so. So the line of the day shows when there was no recording at all. (An Arlo records by itself.)
  _up() {
    const b = this.book, now = Date.now(), mine = this.now() ? this.wants() : []; if (!b.up) b.up = this._was();
    for (const [id, w] of this.lookout.watches) if (w.state === 'watching' && mine.includes(id)) { const l = b.up[id] = b.up[id] || [], z = l[l.length - 1]; if (z && now - z[1] < 180000) z[1] = now; else l.push([now, now]); }
  }
  // Before that was written down: the nights with a recording in them, and by day from the first recording to the last.
  _was() {
    const up = {}, now = Date.now(); for (const c of this.cameras().filter((x) => x.adapter !== 'arlo')) { const l = [], by = {}; for (const x of this.book.clips) if (x.cam === c.id) { const k = nightOf(x.at); (by[k] = by[k] || []).push(x); }
      for (const k of Object.keys(by).sort()) { const day = new Date(k + 'T12:00:00'), at = (d, h) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + d, h).getTime(), sun = by[k].filter((x) => !this.dark(x.at)).map((x) => x.at); if (sun.length) l.push([Math.min(...sun) - 60000, Math.min(now, Math.max(...sun) + 60000)]); if (by[k].some((x) => this.dark(x.at))) { const a = at(0, 20), z = l[l.length - 1], b = Math.min(now, at(1, 6)); if (z && z[1] > a - 1800000) z[1] = Math.max(z[1], b); else l.push([a, b]); } }
      if (l.length) up[c.id] = l; } return up;
  }

  // ---- A camera that is watched ---- five times a second, with what moves in its picture
  frame(w, me, t, past) { // past: something just went past, perhaps so fast and near that there was no time to follow it
    const c = me.clip, k = me.motion.going(t, !c && this.busy(w.id)), moves = k || me.motion.turning || past;
    if (!c) { if (moves && this.now() && !this.full && this.cams().some((x) => x.id === w.id)) { me.clip = new Clip(this, w, me, t); if (k) me.clip.saw(k); } return; }
    // Somebody is known to be in it, and they've gone: a bush that goes on moving doesn't keep it from ending. (That one begins another.)
    const leaves = k && k.p.filter((b) => b.lf > b.a * 0.5).length > k.p.length / 2; if (moves && !(c.peek && leaves && !me.motion.turning && !past)) c.last = t; if (k) c.saw(k);
    // Who is it? Looked at while it's still being recorded, so that it's known when it ends.
    if (k && !leaves && !c.peek && !c.looking && (c.peeked || 0) < 4 && t - (c.looked || 0) > 2 && k.p.length > 4) { c.looked = t; c.looking = true; this._peek(c, c.tmp, views(k.p).slice(-2).map((v) => Object.assign(v, { t: v.t - c.t0 })), t - c.t0).finally(() => { c.looking = false; }); }
    for (const o of me.motion.tracks || []) if (o !== k && went(o.p)) c.saw(o);
    if (t - c.last > AFTER || t - c.from > LONGEST || t < c.from) c.stop();
  }
  // Rain, moths round the lamp, a tree in a storm: when half of the last half hour was recorded, only something big that goes somewhere starts another one.
  busy(id) { const l = (this.recent.get(id) || []).filter((x) => Date.now() - x.at < 1800000); return l.reduce((n, x) => n + x.len, 0) > 900; }

  async _made(c) {
    const len = (c.end || 0) - c.t0, id = c.id, film = id + '.mp4', over = () => { this.drop(path.basename(c.tmp)); if (this.book.open) delete this.book.open[id]; this.save(); }; if (c.bad || len < 1.5) return over();
    try {
      await run(['-i', c.tmp, '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', this.file(film)], null, null, 60000, true); try { evenly(this.file(film)); } catch (e) { /* as it came */ }
      const m = moments([...c.tracks.values()], c.t0) || { best: [{ t: Math.min(len - 0.5, BEFORE + 1), x: 0, y: 0, w: 1, h: 1 }], more: [] };
      await this._add({ id, cam: c.cam, at: Math.round(c.at), len: Math.round(len), film, even: true, more: m.more.length ? short(m.more) : undefined, cars: m.cars || undefined, went: m.went || undefined, peek: c.peek, peekAt: c.peekAt }, m.best, c.dim);
      const r = (this.recent.get(c.cam) || []).filter((x) => Date.now() - x.at < 1800000); r.push({ at: Date.now(), len }); this.recent.set(c.cam, r);
    } catch (e) { console.warn('[nights] ' + e.message); this.drop(film); } finally { over(); }
  }
  // The picture in the list: what moved, with enough round it to see where, in the shape of a screen.
  async _pic(x, best) {
    const f = this.file(x.film), at = (t) => Math.max(0, Math.min(x.len - 0.2, t)).toFixed(2), mid = best[best.length >> 1], w = Math.min(1, Math.max(0.42, mid.w * 1.3, mid.h * 1.3)), near = { x: Math.max(0, Math.min(1 - w, mid.x + mid.w / 2 - w / 2)), y: Math.max(0, Math.min(1 - w, mid.y + mid.h / 2 - w / 2)), w, h: w };
    const shot = async (v) => jpegs(await run(['-ss', at(v.t), '-i', f, '-frames:v', '1', '-vf', cutter([v]), '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '5', 'pipe:1'], null, null, 20000, true).catch(() => Buffer.alloc(0)))[0];
    const pic = await shot(Object.assign({ t: mid.t }, near)) || await shot({ t: 0, x: 0, y: 0, w: 1, h: 1 }); if (pic) { x.pic = x.id + '.jpg'; fs.writeFileSync(this.put(x.pic), pic, { mode: 0o600 }); } return pic;
  }
  // A recording that is there: its picture, and what it was.
  async _add(x, best, dim) {
    const f = this.file(x.film), cam = this.registry.get(x.cam), mid = best[best.length >> 1];
    await this._pic(x, best); if (ofArlo(x)) { await this._sound(x).catch((e) => console.warn('[nights] sound: ' + e.message)); try { evenly(f); } catch (e) { /* as it came */ } x.even = true; } // (whatever is the matter with the sound: the recording is kept)
    x.name = cam ? cam.name : 'Camera'; x.size = fs.statSync(f).size; x.hit = Math.round(Math.max(0, mid.t - 1.5) * 10) / 10; x.dim = dim || undefined; if (!x.kind) x.kind = null;
    x.best = short(best); // (until it's known what it is)
    const b = this.book, s = (this.lookout.d.seen || []).filter((y) => this._same(x, y)); if (s.length) { this._mark(x, s[0]); for (const c of b.clips.filter((y) => s.some((z) => y.id === 's' + z.id))) { this.drop(c.film); this.drop(c.pic); b.clips = b.clips.filter((y) => y !== c); } }
    const was = b.clips.find((c) => c.id === x.id); if (was) { for (const k of ['keep', 'seen', 'mine', 'pet', 'peek', 'peekAt', 'lag']) if (was[k] !== undefined) x[k] = was[k]; if (was.mine) { set(x, kindsOf(was)); x.what = was.what; delete x.best; } } // (what somebody did with it while it was being looked at stays)
    b.clips = b.clips.filter((c) => c.id !== x.id).concat(x).sort((p, q) => q.at - p.at); this._there(x); this.save();
    await Promise.race([this._what(x).catch((e) => console.warn('[nights] ' + e.message)), wait(90000)]); return x; // (whatever takes long there: the next recording doesn't wait for it)
  }
  // ---- The one that is looked out for ---- s: a time it was seen (core/lookout.js), with its film
  _mark(x, s) { x.truck = s.id; x.keep = true; x.none = undefined; const was = kindsOf(x), k = /car|hatch|sedan|wagon|suv/i.test(this.lookout.d.name || '') ? 'car' : 'truck'; set(x, was.filter((y) => y === 'person' || y === 'bike' || y === 'animal').concat(k)); x.kind = k; x.what = (s.sure === 'maybe' ? 'might be the ' : 'the ') + (this.lookout.d.name || 'truck'); } // (Google is still asked who else was there)
  _same(x, s) { return x.cam === s.cam && s.at > x.at - 6000 && s.at < x.at + (x.len + 4) * 1000; }
  async truck(s) {
    const b = this.book, x = b.clips.find((c) => c.truck === s.id || this._same(c, s)); if (x) { this._mark(x, s); return this.save(); } // in the night it was recorded anyway
    const id = 's' + s.id, y = { id, cam: s.cam, name: s.name, at: s.at - 1500, film: id + '.mp4' }; fs.copyFileSync(this.lookout.file(s.film), this.put(y.film)); try { evenly(this.file(y.film)); } catch (e) { /* as it is */ } y.even = true;
    if (s.pic) { y.pic = id + '.jpg'; fs.copyFileSync(this.lookout.file(s.pic), this.put(y.pic)); } y.size = fs.statSync(this.file(y.film)).size; y.len = Math.round((await goThrough(this.file(y.film)).catch(() => ({ len: 0 }))).len) || 8;
    if (!b.clips.some((c) => c.truck === s.id)) { this._mark(y, s); b.clips = b.clips.concat(y).sort((p, q) => q.at - p.at); this.save(); }
  }
  _gone(x) { this.drop(x.film); this.drop(x.pic); this.book.clips = this.book.clips.filter((c) => c !== x); }
  notIt(s) { for (const x of this.book.clips.filter((c) => c.truck === s.id)) { if (x.id === 's' + s.id) this._gone(x); else { x.truck = x.keep = undefined; x.kind = null; delete x.kinds; delete x.eyed; delete x.told; x.what = ''; x.went = true; x.best = [[Math.min(x.len / 2, (x.hit || 0) + 1.5), 0, 0, 1, 1]]; } } this.save(); this._later(); }

  // "I don't want movement ones. I actually need ones that help me, like people, cars, and animals." (2 January 2027) So what was looked at and had nobody it knows in it isn't in the list, an Arlo's neither. Nothing
  // is deleted for that: those go with their day, like the others, and Cam Feed, Settings shows them to who wants to see them (the key 'left').
  // What is still to be looked at comes when it's known what it is. But nothing gets lost: what can't be looked at, because its film can't be read or the eye rests, is in the list.
  _looked(c) { return !!c.told || (!!c.eyed && !c.blind); }
  _waits(c) { const eye = this.lookout.eye; return !!(eye && eye.ok) && !!(c.raw || (c.best && !c.eyed) || this._todo(c)); }
  _only(c) { return !c.none && !kindsOf(c).length && !c.truck && !c.keep && (c.mine ? !!c.not || !(Date.now() - c.mine < 600000) : this._looked(c)); } // (only movement. Put under nothing by hand: it goes too, but not while somebody still chooses)
  _fits(c) { return !c.none && (!!c.keep || !!c.truck || (dayAt(c.at) > daysAgo(NIGHTS) && (!!sofar(c).length || (!this._only(c) && !this._waits(c))))); }
  // ---- The first look ---- "I want them to be on the hub like as soon as possible" (2 January 2027). What just came in is in the list as soon as somebody in it is plain to see; all of it is gone through after that.
  // views: where and when something moved (none: whole pictures, from the beginning).
  async _peek(x, film, views, len) {
    const eye = this.lookout.eye; if (!eye || !eye.ok || !eye.peek || x.eyed) return; x.peeked = (x.peeked || 0) + 1;
    try { const r = await eye.peek(film, views, len, this._spots(x.cam)); if (r.kinds.length && !x.eyed) { x.peek = r.kinds; x.peekAt = short([r.at])[0]; this._there(x); if (x.film) this.save(); } } catch (e) { /* then the whole look tells */ }
  }
  // How long after its end was it in the list? For the settings: the last ten of each camera.
  _there(x) { if (x.lag !== undefined || !x.film || !sofar(x).length) return; const ms = Date.now() - x.at - (x.len || 0) * 1000; x.lag = ms > -5000 && ms < 1800000 ? Math.max(0, Math.round(ms / 1000)) : null; }
  _lag(cam) { const l = this.book.clips.filter((c) => c.cam === cam && c.lag != null).slice(0, 10).map((c) => c.lag).sort((a, b) => a - b); return l.length > 2 ? l[l.length >> 1] : undefined; }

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
  // ---- What was it? ---- The tablet looks first, and the recording is sorted at once. Google then says in words what they do there (outside only).
  _is(x, l) { const k = x.truck && x.kind; set(x, k ? l.concat(k) : l); if (k) x.kind = k; }
  _done(x) { if (!x.again) for (const k of ['best', 'more', 'cars', 'went', 'said', 'tries', 'parked', 'doubt', 'bush', 'peek', 'peekAt', 'peeked']) delete x[k]; this.save(); }
  // Nothing that anybody wants to see.
  _nothing(x) { x.none = ofArlo(x) ? undefined : true; }
  // Recordings of the same camera at other hours, the nearest first: what stands there in those as well is the garden. (By night it looks for others of the night.)
  // (In the last light of the day there are none that are as dark: then the ones of about that time on the days before, and after those the others. 2 January 2027.)
  _others(x) {
    const l = [], off = (c) => { const h = Math.abs(c.at - x.at) % DAY; return Math.min(h, DAY - h); }, rank = (c) => (off(c) < 40 * 60000 ? 0 : !!c.dim === !!x.dim ? 1 : 2);
    for (const c of this.book.clips.filter((y) => y.cam === x.cam && y.id !== x.id && !y.raw && y.film && Math.abs(y.at - x.at) > 45 * 60000).sort((a, b) => rank(a) - rank(b) || Math.abs(a.at - x.at) - Math.abs(b.at - x.at))) if (l.length < 10 && l.every((y) => Math.abs(y.at - c.at) > 45 * 60000)) l.push(c); return l.map((c) => this.file(c.film));
  }
  // Where bushes are known to stand in this camera's picture: what the hub found at two different hours at least, and what somebody said isn't a person. (Forgotten when none was seen there for a month.)
  _spots(cam) { return ((this.book.spots || {})[cam] || []).filter((s) => s.you || s.n > 1).map(({ x, y, w, h }) => ({ x, y, w, h })); }
  _spot(x, d, you) {
    if (!d) return; const all = this.book.spots = this.book.spots || {}, now = x.at || Date.now(), l = all[x.cam] = (all[x.cam] || []).filter((s) => now - s.at < 30 * DAY), lap = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / (a.w * a.h + b.w * b.h - w * h) : 0; }, r = (v) => Math.round(v * 1000) / 1000;
    let s = l.find((y) => lap(y, d) > 0.45); if (!s) { s = { x: r(d.x), y: r(d.y), w: r(d.w), h: r(d.h), n: 0, at: 0 }; l.push(s); } if (you) s.you = 1; if (Math.abs(now - s.at) > 45 * 60000) s.n++; s.at = Math.max(s.at, now); while (l.length > 12) l.splice(l.reduce((a, y, i) => ((y.you ? 1e6 : 0) + y.n < (l[a].you ? 1e6 : 0) + l[a].n ? i : a), 0), 1);
  }
  // Google sees somebody and the tablet saw nobody: is that a bush that stands there at other hours as well? Then it goes, and what was said about it. a.box: where, [top, left, bottom, right] of the whole picture, 0 to 1000.
  async _bush(x, a) {
    const eye = this.lookout.eye, all = [].concat(a.kinds || a.kind || []).map((k) => String(k).toLowerCase().trim()), is = ['person', 'animal'].filter((k) => all.includes(k)), b = a.box; if (!x.eyed || is.length !== 1 || all.includes('bike') || x.eyed[is[0]] >= 0.75 || !Array.isArray(b) || b.length !== 4 || !eye || !eye.ok || !eye.stands || !this.outside(x)) return a;
    const [t, l, d, r] = b.map((v) => Math.max(0, Math.min(1, Number(v) / 1000))), others = this._others(x), spots = this._spots(x.cam), early = !ofArlo(x), v = long(x.best); if (!(d - t > 0.02 && r - l > 0.01) || (d - t) * (r - l) > 0.5 || !(others.length || early || spots.length)) return a;
    if (is[0] === 'person') x.who = box({ x: l, y: t, w: r - l, h: d - t }); try { if (!(await eye.stands({ file: this.file(x.film), t: Math.max(0, Math.min(x.len - 0.2, v[v.length >> 1].t)), len: x.len, box: { x: l, y: t, w: r - l, h: d - t }, is: is[0] === 'person' ? 'person' : 'dog', others, early, spots }))) return a; } catch (e) { return a; }
    this._spot(x, { x: l, y: t, w: r - l, h: d - t }); x.who = undefined; if (x.eyed[is[0]]) x.eyed = Object.assign({}, x.eyed, { [is[0]]: 0 }); const kinds = all.filter((k) => k !== is[0]); return { kinds, what: kinds.length ? x.what || '' : '' };
  }
  async _eye(x) {
    const eye = this.lookout.eye, said = x.said = x.said || kindsOf(x); let r = null, l = said; // (said: what Arlo says it was)
    if (eye && eye.ok) try { r = await eye.recording(this.file(x.film), long(x.best).concat(long(x.more), x.peekAt ? long([x.peekAt]) : []), x.len, !!x.dim, ofArlo(x), this.outside(x) ? this._others(x) : undefined, !!x.again, { early: !ofArlo(x), spots: this._spots(x.cam) }); } catch (e) { if (eye.ok && !/^The eye/.test(e.message)) { x.eyed = {}; x.blind = true; } } // (a film it can't read: not tried again)
    if (r) { if (r.tell !== undefined) x.pet = Object.assign({}, x.pet, { tell: r.tell }); x.eyed = r.sure || {}; x.v = NOW; x.blind = undefined; x.lot = r.parked ? 1 : undefined; x.parked = r.parked || (!r.kinds.some((k) => k === 'car' || k === 'truck') && r.kinds.some((k) => k === 'person' || k === 'animal') && this._lot(x.cam)) || undefined; if (r.doubt) x.doubt = x.went = true; x.bush = r.bush && r.bush.map((b) => Math.round((b.x + b.w / 2) * 100) / 100); for (const b of r.bush || []) if (b.sure) this._spot(x, b); x.leaf = 1; x.who = r.at && r.at.is === 'person' ? box(r.at) : undefined; if (r.unsure) for (const k of ['person', 'animal']) if (x.eyed[k] > 0.7) x.eyed[k] = 0.7; l = r.kinds.concat(said.filter((k) => !(k === 'car' && (r.kinds.includes('truck') || r.parked)))); if (!x.truck && r.what) x.what = r.what; if (r.at && ofArlo(x)) { x.hit = Math.round(Math.max(0, r.at.t - 1.5) * 10) / 10; if (!x.again && await this._pic(x, [r.at])) x.shape = (x.shape || 0) + 1; else x.seenAt = r.at; } } else if (!l.length && x.cars) l = ['car']; // (by its shape, then)
    this._is(x, l); this._there(x); if (x.eyed) x.peek = x.peekAt = undefined; if (!this.outside(x)) return this._done(x); if (r && !l.length && !x.went) { this._nothing(x); return this._done(x); } this.save(); // (rain, leaves, a light: nothing that anybody wants to see)
  }
  // Does a car stand in this camera's picture most of the time? Then somebody who walks there close by can hide it altogether, and "a car" from anybody else (Arlo, Google) is that one.
  _lot(cam) { const l = this.book.clips.filter((c) => c.cam === cam && c.v >= NOW).slice(0, 40), n = l.filter((c) => c.lot).length; return n >= 4 && n >= l.length * 0.3; }
  _asks(n) { const b = this.book, day = quotaDay(); if (!b.asks || b.asks.day !== day) b.asks = { day, n: 0 }; b.asks.n += n || 0; return b.asks.n; }
  // May Google be asked now? Not when the looking out for the truck gets no answer: that goes first. Nor when there is nothing left of the day's.
  _may() { const k = this.lookout, now = Date.now(); return !(this.out > now || k.out > now || (k.problem && now - k.problem.at < 600000)) && this._asks() < ASK_A_DAY; }
  // Looked at already for whether it's the truck, and nobody on foot there: no need to ask about it twice.
  _known(x) {
    if (x.truck || x.parked || (x.eyed ? has(x, 'person', 'animal') : !x.cars || has(x, 'person', 'animal'))) return false; const l = this.judged.filter((y) => y.body && y.cam === x.cam && y.at > x.at - 3000 && y.at < x.at + (x.len + 3) * 1000); if (!l.length) return false;
    x.what = l[0].what.replace(/[.\s]+$/, '').slice(0, 90); this._is(x, [l.some((y) => /ute|van|truck/.test(y.body)) ? 'truck' : 'car']); this._done(x); return true;
  }
  async _what(x) {
    if (!x.best) return; if (!x.eyed) await this._eye(x); if (!x.best || this._known(x)) return;
    if (Date.now() - x.at > 1.5 * DAY && !x.tries && String(x.id)[0] === 'a') return this._done(x); // (a whole week of an Arlo at once)
    if ((!x.eyed || !kindsOf(x).length || has(x, 'person', 'animal')) && this._asks() < ALONE && this._may()) await this._ask([x]); // (a few a day at once; the others wait until there are some together)
  }
  async _ask(l) {
    const still = (x) => (x.parked ? ' A vehicle stands parked there the whole time: leave it out, of the words as well.' : '') + (x.bush ? ' ' + x.bush.map((v) => 'A bush that has the shape of somebody stands ' + (v < 0.36 ? 'on the left' : v > 0.64 ? 'on the right' : 'in the middle')).join('. ') + ': leave that out.' : ''), full = { x: 0, y: 0, w: 1, h: 1 }, one = l.length === 1, parts = [], got = [];
    for (const x of l) {
      const v = long(x.best), more = long(x.more), mid = v[v.length >> 1], f = this.file(x.film), pics = [], look = one ? [Object.assign({}, mid, full)].concat(more.length ? Object.assign({}, more[0], full) : Object.assign({ t: x.len * (mid.t > x.len / 2 ? 0.25 : 0.8) }, full), more.length ? [v[0], mid].filter((y, i, q) => q.indexOf(y) === i) : v, more).slice(0, 6) : [Object.assign({}, mid, full), mid].concat(more.slice(0, 1));
      for (const o of look) { const b = jpegs(await run(['-ss', Math.max(0, Math.min(x.len - 0.2, o.t)).toFixed(2), '-i', f, '-frames:v', '1', '-vf', cutter([o]) + (one ? '' : ',scale=w=min(' + (o.w > 0.9 ? 768 : 480) + '\\,iw):h=-2'), '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'], null, null, 20000, true).catch(() => Buffer.alloc(0)))[0]; if (b) pics.push(b); }
      if (!pics.length) { x.tries = (x.tries || 0) + 1; if (x.tries > 3) this._done(x); continue; } got.push(x); parts.push({ text: (one ? 'These pictures are from one recording of a home security camera (' + x.name + ') ' + (x.dim ? 'at night' : 'by day') + '. The first two are the whole picture, at two moments; the others show what moved in it.' + still(x) : 'Recording ' + got.length + ' (' + x.name + ', ' + (x.dim ? 'at night' : 'by day') + '):' + still(x)) }, ...pics.map((jpeg) => ({ jpeg }))); }
    if (!got.length) return;
    const rules = '"person": anybody on foot, on a bike or a scooter, or getting in or out of a car. "bike": a scooter, bicycle, motorbike, mini bike or skateboard that somebody rides or pushes (name it in the words, and say "person" as well). "truck": a ute, pickup, van, truck or bus. "car": any other car. "animal": any animal. A vehicle that is in the same place in every picture is parked and doesn\'t count, not in the words either. "insect": a moth, a fly, a beetle or a spider; close to the camera it is large and blurred, and can look like somebody or like an animal. In front of some cameras stand bushes, and a bush, a branch, a post or a shadow can have the shape of somebody: what is in the same place in every picture, without a head, arms or legs that can be told apart, is nobody. An empty list: only rain, branches, shadows or lights. In black and white, don\'t guess a colour.' + pets.hint(this.d.pet), shape = '"kinds":["any of: person, bike, car, truck, animal, insect"],"what":"what they are and do, in at most nine plain words","box":[top, left, bottom, right of the person or the animal in the first picture, from 0 to 1000]' + (this.d.pet && this.d.pet.looks ? ',"ours":true or false' : '');
    try {
      const t = await this.ask((one ? [] : [{ text: 'These pictures are from ' + got.length + ' recordings of home security cameras. Of each recording the first picture is the whole view, the others show closer what moved in it.' }]).concat(parts, { text: 'What moved' + (one ? '' : ' in each recording') + '? Name every sort that did, and leave none out: when somebody walks by while a car drives past, it is both. Answer with JSON only: ' + (one ? '{' + shape + '}' : '{"recordings":[{"n":1,' + shape + '}, and so on, one for each of the ' + got.length + ']}') + '\n' + rules })); this._asks(1);
      const r = json(t), all = Array.isArray(r.recordings) ? r.recordings : [r]; let n = 0; for (const [i, x] of got.entries()) { const a = one ? all[0] : all.find((y) => y && Number(y.n) === i + 1); if (a && (a.kinds != null || a.kind != null)) { n++; this._told(x, await this._bush(x, a)); } else x.tries = (x.tries || 0) + 1; } if (!n) throw new Error('The answer wasn\'t clear'); this.problem = null; this.noes = 0;
    } catch (e) {
      if (e.quota) { this.out = Date.now() + 1800000; return this.save(); } for (const x of got) { x.tries = (x.tries || 0) + 1; if (x.tries > 8) this._done(x); } this.noes = (this.noes || 0) + 1; if (this.noes > 2) this.problem = e.message; this.save(); } // (once is nothing to worry anybody with: it is asked again by itself)
  }
  // What Google says and what the tablet saw, together: neither takes away somebody the other is sure of.
  _told(x, r) {
    const cars = ['car', 'truck'], eyed = x.eyed || {}, said = [].concat(r.kinds || r.kind || []).map((k) => String(k).toLowerCase().trim()), l = said.filter((k) => k !== 'insect'), bug = l.length < said.length, known = l.filter((k) => KINDS.includes(k) && !(x.parked && cars.includes(k))), is = (k) => (eyed[k] || 0) >= (cars.includes(k) ? 0.6 : k === 'bike' ? 0.5 : bug ? 0.9 : 0.75) || (x.said || []).includes(k);
    const all = known.concat(['person', 'bike', 'animal'].filter(is), wheels(r.what) ? ['bike'] : [], x.parked || known.some((k) => cars.includes(k)) ? [] : cars.filter(is)), words = String(r.what || '').replace(/[.\s]+$/, '').slice(0, 90);
    if (/^(?:true|false)$/.test(String(r.ours)) && this.d.pet && this.d.pet.looks) x.pet = Object.assign({}, x.pet, { ours: String(r.ours) === 'true' });
    x.told = 1; if (!x.truck) { if (known.length || (!x.parked && l.some((k) => !/^(?:nothing|none)$/.test(k)))) x.what = (x.parked ? without(words) : words) || x.what || ''; else if (!all.length) { this._nothing(x); x.what = ''; } } this._is(x, all.includes('bike') ? all.concat('person') : all); this._done(x);
  }
  // Every few minutes: what wasn't looked at yet, and what waits for Google, eight in one question. People and what nobody knows go first.
  async _later() {
    if (this.asking) return; this.asking = true;
    try {
      const eye = this.lookout.eye; if (eye) for (const x of this.book.clips.filter((c) => c.best && !c.eyed).slice(0, 30)) { if (!eye.ok) break; if (x.best && !x.eyed) await this._eye(x); }
      for (let n = 0; n < 4 && this._may(); n++) {
        const worth = (c) => (has(c, 'person', 'animal') || !kindsOf(c).length ? 1 : 0), l = this.book.clips.filter((c) => c.best && !this._known(c)).sort((a, b) => worth(b) - worth(a) || b.at - a.at); if (!l.length) break;
        if (l.length < TOGETHER && this._asks() >= ALONE && !l.some((c) => c.tries || Date.now() - c.at > 45 * 60000)) break; const was = this.noes || 0; await this._ask(l.slice(0, TOGETHER)); if ((this.noes || 0) > was) break; await wait(1500);
      }
    } finally { this.asking = false; }
  }

  // ---- The Arlos ---- list: [{ id, cam, at, url, kind, len }], the last two days
  recordings(list) {
    if (!this.d.on) return; const b = this.book, mine = this.cams().map((c) => c.id), now = Date.now(); this.arlo = list;
    // "We walked past the doorbell a lot tonight and there's none" (1 January 2027). Until then one that didn't come through three times was never asked for again; what is missing of the last day and a half is fetched after all.
    if (!b.again && list.length) { b.again = 1; b.done = b.done.filter((id) => { const r = list.find((y) => y.id === id); return !r || now - r.at > 1.5 * DAY || b.clips.some((c) => c.id === idOf(r)); }); }
    // (Kept for as long as the recordings are. It was four days: so at every start of the hub all the older ones were fetched and gone through once more, and today's had to wait in line.)
    b.done = b.done.filter((id) => list.some((r) => r.id === id) || now - Number(String(id).split(':').pop()) < (NIGHTS + 2) * DAY); const have = new Set(b.done);
    for (const r of list) if (!have.has(r.id)) { const id = idOf(r), c = b.clips.find((y) => y.id === id); if (c && !c.raw) { have.add(r.id); b.done.push(r.id); } } // (it's here already)
    for (const r of list) { const q = this.queue.find((y) => y.id === r.id); if (q) q.url = r.url; else if (r.url && mine.includes(r.cam) && this.now(r.at) && !have.has(r.id) && !((this.bad.get(r.id) || {}).until > now) && this.getting !== r.id) this.queue.push(r); } // (its address is renewed now and then)
    this.queue.sort((p, q) => q.at - p.at); this._fetch();
  }
  // "None of these are in the hub yet" (2 January 2027, an hour's worth of them). Each one was gone through before the next was even fetched, the newest first: on a busy morning the others were never reached. So
  // they're all fetched first, which takes a few seconds each, and are in the list at once, with Arlo's own picture; what was in them is looked at after that (_look).
  async _fetch() {
    if (this.fetching) return; this.fetching = true; let waits = 4; // (somebody watches an Arlo live: that goes first, for twenty seconds at the most)
    try {
      for (let r; !this.full && (r = this.queue.shift());) {
        this.getting = r.id; if (Date.now() - r.at > 600000) await this._free(60); while (Date.now() - r.at > 600000 && waits-- > 0 && this.lookout.live && this.lookout.live.busy && this.lookout.live.busy()) await wait(5000);
        const id = idOf(r), film = id + '.mp4', bad = this.bad.get(r.id) || { n: 0 }, was = this.book.clips.find((c) => c.id === id);
        try {
          const get = async (url, ms) => { const a = await within(net.request('GET', url, { raw: true, timeout: ms, followRedirect: true }), ms * 3); if (a.status !== 200 || a.body.length < 1000) throw new Error('Arlo didn\'t give it (' + a.status + ')'); return a.body; };
          fs.writeFileSync(this.put(film), await get(r.url, 40000), { mode: 0o600 }); const x = was || { id, cam: r.cam, at: r.at, len: r.len || 0, film, kind: r.kind || null }, cam = this.registry.get(r.cam), b = this.book; x.raw = x.raw || 1; x.src = r.id; x.name = cam ? cam.name : 'Camera'; x.size = fs.statSync(this.file(film)).size;
          if (!x.pic && r.thumb) try { const p = await get(r.thumb, 8000); if (p[0] === 0xff && p[1] === 0xd8) { fs.writeFileSync(this.put(id + '.jpg'), p, { mode: 0o600 }); x.pic = id + '.jpg'; } } catch (e) { /* it gets one of its own in a moment */ }
          b.clips = b.clips.filter((c) => c.id !== id).concat(x).sort((p, q) => q.at - p.at); b.done.push(r.id); this.bad.delete(r.id); this.save(); this._first(); this._look();
        } catch (e) { if (!this.book.clips.some((c) => c.id === id)) this.drop(film); bad.n++; bad.until = Date.now() + Math.min(30, bad.n * 2 - 1) * 60000 - 30000; this.bad.set(r.id, bad); console.warn('[nights] ' + e.message); } // (it comes along again with a later round, for as long as Arlo has it)
        await wait(Date.now() - r.at > DAY ? SLOW_MS / 2 : 100); // (the nights before come in gently, so the hub stays quick)
      }
    } finally { this.fetching = false; this.getting = null; this.emit('change'); }
  }
  // First a quick look at each that just came in, the newest first: who is plain to see is in the list after that, and doesn't wait for the others to be gone through. (What Arlo itself named is there already.)
  async _first() {
    const eye = this.lookout.eye; if (this.glancing || !eye || !eye.ok || !eye.peek) return; this.glancing = true;
    try { for (let x; eye.ok && (x = this.book.clips.find((c) => c.raw && !c.peeked && !kindsOf(c).length && Date.now() - c.at < DAY / 2));) { await within(this._peek(x, this.file(x.film), null, x.len || 10), 60000).catch(() => {}); x.peeked = x.peeked || 1; } } finally { this.glancing = false; }
  }
  // What was in the ones that just came: the newest first, one at a time. (raw: how many times it was tried. One that can't be gone through is fetched once more, and after that it's kept as it is.)
  async _look() {
    if (this.looking) return; this.looking = true; let waits = 24;
    try {
      for (let x; (x = this.book.clips.find((c) => c.raw && !(c.rest > Date.now())));) {
        for (this._first(); this.glancing;) await wait(50);
        while (waits-- > 0 && !this.glancing && this.lookout.live && this.lookout.live.busy && this.lookout.live.busy()) await wait(5000); await this._free(Date.now() - x.at > 600000 ? 300 : 20); if (!this.book.clips.includes(x)) continue;
        try { await within(this._whole({ id: x.id, cam: x.cam, at: x.at, len: x.len || 0, film: x.film, kind: x.kind || null, keep: x.keep, pic: x.pic }, x.raw > 2), 6 * 60000); } catch (e) { console.warn('[nights] ' + e.message); if (this.book.clips.includes(x)) { if (x.raw === 1) this.book.done = this.book.done.filter((id) => id !== x.src); if (++x.raw > 4) delete x.raw; else x.rest = Date.now() + 60000 * x.raw; this.save(true); } }
        this.looked++; await wait(Date.now() - x.at > DAY ? SLOW_MS : 300);
      }
    } finally { this.looking = false; }
  }

  // ---- Seven nights, and then over again ----
  room() { try { const s = fs.statfsSync(this.dir); return s.bavail * s.bsize / 1048576; } catch (e) { return Infinity; } }
  used() { return this.book.clips.reduce((n, c) => n + (c.size || 0), 0) / 1048576; }
  tidy() {
    const b = this.book, last = nightOf(Date.now() - NIGHTS * DAY), gone = (c) => { this.drop(c.film); this.drop(c.pic); b.clips = b.clips.filter((x) => x !== c); this.save(); };
    for (const c of b.clips.filter((x) => !x.keep && (nightOf(x.at) < last || (x.none && Date.now() - x.at > 2 * DAY)))) gone(c);
    let free = this.room(), used = this.used(); const old = b.clips.filter((c) => !c.keep).reverse().sort((p, q) => !!q.none - !!p.none); // (rain and leaves first)
    while ((free < FREE_MB || used > MOST_MB) && old.length) { const c = old.shift(), mb = (c.size || 0) / 1048576; gone(c); free += mb; used -= mb; }
    for (const id of Object.keys(b.up || {})) { b.up[id] = b.up[id].filter((u) => u[1] > Date.now() - (NIGHTS + 1) * DAY); if (!b.up[id].length) delete b.up[id]; } this.save(true);
    this.full = free < FREE_MB / 2; // (full of other things, then: nothing is recorded rather than the tablet coming to a stop)
  }

  change(b) {
    const d = this.d, hm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || ''), x = b.id && this.book.clips.find((c) => c.id === b.id);
    if (b.on !== undefined) d.on = !!b.on; if (b.all !== undefined) d.all = !!b.all; if (hm(b.from)) d.from = b.from; if (hm(b.until)) d.until = b.until; if (Array.isArray(b.cams)) d.off = this.cameras().map((c) => c.id).filter((id) => !b.cams.includes(id));
    if (b.pet) { const name = pets.clean(b.pet.name, 30), looks = pets.clean(b.pet.looks, 90); if (name || looks) d.pet = { name, looks }; else delete d.pet; }
    if (x && b.ours !== undefined) { x.pet = Object.assign({}, x.pet, { mine: !!b.ours }); if (b.ours && !has(x, 'animal')) this._is(x, kindsOf(x).concat('animal')); }
    if (x && b.keep !== undefined) x.keep = b.keep ? true : undefined; if (x && b.seen) x.seen = true;
    if (x && b.nobody) this._nobody(x);
    if (x && Array.isArray(b.kinds)) { const l = KINDS.filter((k) => b.kinds.includes(k)); if (x.not && l.includes('person')) { x.not = undefined; const d = unbox(x.who), s = (this.book.spots || {})[x.cam] || []; if (d) this.book.spots[x.cam] = s.filter((y) => !(y.you && near(y, d))); } // (it was somebody after all)
      this._is(x, l); if (!x.truck && x.what && !l.some((k) => (k === 'bike' ? wheels(x.what) : false))) x.what = String(without(x.what) || x.what); x.mine = Date.now(); x.none = undefined; this._done(x); } // (put right by hand: that stays)
    if (x && b.remove) { const s = x.truck && (this.lookout.d.seen || []).some((y) => y.id === x.truck); if (s) this.lookout.change({ id: x.truck, remove: true }); this._gone(x); }
    if (b.id && b.seen && b.keep === undefined && !b.kind && !b.remove) return this.save(true); this.store.save(); this.save(); this.lookout.sync();
  }
  // ---- Looking for something in words ---- "Go through every camera app and merge their features into mine" (1 January 2027): "courier", "dog last night", "red car garage". Nothing is asked of Google for it:
  // it goes by what was seen, where and when. Every word has to fit; when nothing has them all, the ones that fit best (but not by the time of day alone).
  find(words) {
    const l = String(words || '').toLowerCase().replace(/last night/g, 'lastnight').replace(/this morning/g, 'today morning').match(/[a-z0-9]+/g) || [], ask = l.filter((w) => !DULL.has(w)).slice(0, 8), was = nightOf(Date.now() - DAY); if (!ask.length) return [];
    const out = this.book.clips.filter((c) => this._fits(c)).map((c) => {
      const d = new Date(c.at), h = d.getHours(), k = nightOf(c.at), what = ' ' + [this._say(c), has(c, 'animal') && pets.ours(c, this.d.pet) ? 'dog' : '', c.name, kindsOf(c).map((x) => SAY[x] || '').join(' '), c.truck ? this.lookout.d.name || 'truck' : '', c.keep ? 'kept star' : ''].join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
      const when = ' ' + [d.toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).toLowerCase(), dayAt(c.at) === daysAgo(0) ? 'today' : dayAt(c.at) === daysAgo(1) ? 'yesterday' : '', this.dark(c.at) ? 'night dark ' + (k === was ? 'lastnight' : '') : 'day daytime', h < 5 ? '' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : ''].join(' ').replace(/[^a-z0-9]+/g, ' ') + ' ';
      const fit = (t, w) => (ALSO[w] || ALSO[w.replace(/s$/, '')] || [w.length > 3 ? w.replace(/(?:ies|s)$/, '') : w]).some((x) => t.includes(' ' + x)); let n = 0, seen = 0; for (const w of ask) { if (fit(what, w)) { n++; seen++; } else if (fit(when, w)) n++; } return { c, n, seen };
    });
    const whole = out.filter((x) => x.n === ask.length); if (whole.length) return whole.map((x) => x.c); const most = Math.max(0, ...out.filter((x) => x.seen).map((x) => x.n)); return most ? out.filter((x) => x.seen && x.n === most).map((x) => x.c) : [];
  }
  // The same for Nova, as lines to answer from.
  tell(words) {
    const l = this.find(words), t = (at) => new Date(at).toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return { found: l.length, newest_first: l.slice().sort((a, b) => b.at - a.at).slice(0, 25).map((c) => t(c.at) + ' ' + c.name + ': ' + (this._say(c) || kindsOf(c).join(' and ') || 'something')) };
  }
  // One picture out of a recording, sharp, to keep.
  async picture(id, t) {
    const c = this.book.clips.find((x) => x.id === id); if (!c) throw new Error('That recording is gone'); const b = await run(['-ss', Math.max(0, Math.min((c.len || 1) - 0.1, Number(t) || 0)).toFixed(2), '-i', this.file(c.film), '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '2', 'pipe:1'], null, 2e7, 15000); if (b.length < 200) throw new Error('No picture there'); return b;
  }
  // Small pictures of all of it, eight by six in one: what is shown while a finger pulls through the film. (A film itself can't jump about that quickly.) The player counts the same way: 48 in its length and a bit.
  async strip(id) {
    const c = this.book.clips.find((x) => x.id === id), m = this.strips = this.strips || new Map(); if (!c) throw new Error('That recording is gone'); if (m.has(id)) return m.get(id);
    const p = run(['-threads', '2', '-i', this.file(c.film), '-an', '-vf', 'fps=' + (48 / ((c.len || 1) + 0.5)).toFixed(4) + ',' + SQUARE + 'scale=400:-2,tile=8x6', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '6', 'pipe:1'], null, 8e6, 40000, true).then((b) => { if (b.length < 200) throw new Error('No pictures there'); return b; }); m.set(id, p); p.catch(() => m.delete(id)); if (m.size > 8) m.delete(m.keys().next().value); return p;
  }
  // For Nova: "did anybody come past last night?"
  said() {
    const d = this.d; if (!d.on) return ''; const t = (at) => new Date(at).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }), today = nightOf(Date.now()), was = nightOf(Date.now() - DAY), all = this.book.clips.filter((c) => this._fits(c) && nightOf(c.at) >= was).reverse();
    const line = (l, n) => { const some = l.filter((c) => c.truck || has(c, 'person', 'truck')).slice(-n); return l.length + ' in all, ' + l.filter((c) => has(c, 'person')).length + ' with people, ' + l.filter((c) => has(c, 'car', 'truck')).length + ' with cars or trucks' + (some.length ? ': ' + some.map((c) => t(c.at) + ' ' + c.name + ': ' + (this._say(c) || kindsOf(c).join(' and ') || 'something')).join('; ') : ''); };
    const night = all.filter((c) => this.dark(c.at) && nightOf(c.at) === was), now = all.filter((c) => nightOf(c.at) === today);
    return 'Camera recordings (the page "recordings" shows them, for seven days). Since six this morning: ' + line(now, 8) + '. Last night: ' + line(night, 8) + '.';
  }
  // In the part of the day that is called the night?
  dark(t) { const d = this.d, n = new Date(t), m = n.getHours() * 60 + n.getMinutes(), a = mins(d.from), b = mins(d.until); return a < b ? m >= a && m < b : m >= a || m < b; }
  // key: the day to look at; none: today
  view(key) {
    const d = this.d, b = this.book, cams = this.cams().map((c) => c.id), by = {}, today = daysAgo(0), l = [], mine = b.clips.filter((c) => c.truck); const kept = b.clips.filter((c) => c.keep && !c.truck);
    for (const c of b.clips) { if (!this._fits(c)) continue; const k = dayAt(c.at), n = by[k] = by[k] || { key: k, n: 0, night: 0 }; n.n++; if (this.dark(c.at)) n.night++; }
    // The days there are to look at: always the last seven ("I've just always got 7 days there up until the latest", 2 January 2027). After them what was kept, and at the very end every time the truck was seen ("so it's not the first one I see").
    for (let i = 0; i < NIGHTS; i++) { const k = daysAgo(i); l.push(by[k] || { key: k, n: 0, night: 0 }); }
    const words = /^find:/.test(key || '') ? key.slice(5).trim().slice(0, 60) : '', hits = words ? this.find(words).slice(0, 300) : null; if (words) l.unshift({ key: 'find:' + words, n: hits.length, name: words });
    const left = b.clips.filter((c) => this._only(c) && dayAt(c.at) > daysAgo(NIGHTS)), moved = {}; if (key === 'left') l.unshift({ key: 'left', n: left.length });
    if (kept.length) l.push({ key: 'kept', n: kept.length }); if (mine.length) l.push({ key: 'truck', n: mine.length, name: this.lookout.d.name || 'truck' });
    const k = words ? 'find:' + words : l.some((n) => n.key === key) ? key : today, list = words ? hits : k === 'left' ? left : k === 'truck' ? mine : k === 'kept' ? kept : b.clips.filter((c) => dayAt(c.at) === k && this._fits(c)), from = new Date(k + 'T00:00:00').getTime(), up = {};
    for (const c of left) if (dayAt(c.at) === k) moved[c.cam] = (moved[c.cam] || 0) + 1; const fresh = (c) => !!(c.raw || (c.best && !c.eyed)) && !this._fits(c);
    this.want = k; if (this.timer && !this.sorting) setImmediate(() => this._sort().catch(() => {}));
    if (from) for (const c of this.cameras()) if (c.adapter !== 'arlo' && (b.up || {})[c.id]) up[c.id] = b.up[c.id].filter((u) => u[1] > from && u[0] < from + DAY + 3600000);
    return { on: !!d.on, all: !!d.all, from: d.from, until: d.until, pet: d.pet || null, recording: this.now(), tonight: today, night: k, nights: l, full: !!this.full, used: Math.round(this.used()), waiting: this.queue.length + (this.fetching ? 1 : 0), fresh: b.clips.reduce((m, c) => m + (dayAt(c.at) === k && fresh(c) ? 1 : 0), 0), sorting: b.clips.reduce((m, c) => m + (dayAt(c.at) === k && !c.raw && this._todo(c) ? 1 : 0), 0), left: left.length, moved, problem: this.problem || null, arlo: (this.note && cams.some((id) => (this.registry.get(id) || {}).adapter === 'arlo') && this.note()) || null, rest: this.out > Date.now() || this.lookout.out > Date.now() ? USED_UP() : '', up, truck: this.lookout.d.on && this.lookout.d.photos.length ? this.lookout.d.name || 'truck' : '',
      cams: this.cameras().map((c) => { const w = this.lookout.watches.get(c.id); const z = b.clips.reduce((m, x) => (x.cam === c.id && x.at > m && this._fits(x) ? x.at : m), 0); const hears = c.adapter === 'arlo' ? b.clips.find((x) => x.cam === c.id && x.heard && !x.none) : null; return { id: c.id, name: c.name, sound: hears ? !!hears.sound : undefined, lag: this._lag(c.id), last: z ? { at: z, night: dayAt(z) } : null, on: cams.includes(c.id), arlo: c.adapter === 'arlo', inside: INSIDE.test(c.name + ' ' + (c.room || '')), state: c.adapter === 'arlo' ? 'arlo' : w ? w.state : 'off', rec: !!(w && w.run && w.run.clip) }; }),
      clips: list.map((c) => ({ id: c.id, cam: c.cam, name: c.name, at: c.at, len: c.len, kind: c.truck ? c.kind : shown(c)[0], kinds: shown(c), what: this._say(c), ours: d.pet && d.pet.name && has(c, 'animal') ? pets.ours(c, d.pet) : undefined, film: c.film, pic: c.pic, keep: !!c.keep, truck: c.truck || '', raw: c.raw ? 1 : undefined, un: !sofar(c).length && !this._looked(c) ? 1 : undefined, maybe: !!c.truck && !c.sure && /^might/.test(c.what || ''), seen: !!c.seen, hit: c.hit || 0, size: c.size, fixed: !!c.mended, mute: c.sound === false || !ofArlo(c), still: c.still ? 1 : undefined, rev: (c.mended ? 2 : 0) + (c.up || 0) * 4, shape: c.shape || 0 })) };
  }
}
module.exports = { Nights, without, wheels, loud, Clip, nightOf, dayAt, daysAgo, moments, KINDS };
