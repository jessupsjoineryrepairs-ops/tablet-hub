'use strict';
// The hub's own eye for people, cars and animals. "You need to fix this so it doesn't use all the quota. I need this running properly." (1 January 2027)
// Until then every recording and every passing car was a question to Google, and by the evening the free ones for the day were gone: for the truck and for Nova too. Now the tablet looks by itself first
// (eye/run.js, in a process of its own, behind everything else), and Google is only asked what the tablet can't know: is this dark ute THE ute? Pictures that are looked at here go nowhere.
const { fork } = require('child_process'), path = require('path');

class Eye {
  constructor(o) { Object.assign(this, { file: path.join(__dirname, 'eye', 'run.js'), rest: 300000, patience: 40000, most: 240000 }, o); this.line = []; this.jobs = new Map(); this.no = 0; this.fails = 0; this.looks = 0; }
  // Is there any use in asking it? After three failures it's left alone for an hour; the hub then goes by shape, as it did before.
  get ok() { return !(this.sick > Date.now()); }
  _start() {
    const p = this.p = fork(this.file, [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: [] }); let err = ''; this.ready = false; p.stderr.on('data', (d) => { err = (err + d).slice(-300); }); if (p.stderr.unref) p.stderr.unref();
    const gone = (e) => {
      if (this.p !== p) return; this.p = null; this.ready = false; clearTimeout(this.late); const why = String(e || err || 'it stopped').trim().slice(0, 200), l = [...this.jobs.values()], waits = l.length || this.line.length; this.jobs.clear(); for (const j of l) { clearTimeout(j.late); j.no(new Error('The eye: ' + why)); }
      if (waits) { this.error = why; if (++this.fails >= 3) { this.sick = Date.now() + 3600000; this.fails = 0; console.warn('[eye] resting for an hour: ' + why); for (const j of this.line.splice(0)) j.no(new Error('The eye is resting')); } } this._next();
    };
    p.on('message', (m) => { if (m.ready) { this.ready = true; clearTimeout(this.late); return this._next(); } const j = this.jobs.get(m.id); if (j && m.on) { clearTimeout(j.late); j.late = this._limit(p, Math.min(this.patience, j.from + this.most - Date.now())); return; } if (!j) return m.error ? gone(m.error) : undefined; this.jobs.delete(m.id); clearTimeout(j.late); this.fails = 0; if (m.error) j.no(new Error(m.error)); else { this.looks++; j.ok(m.got); } this._next(); });
    p.on('error', (e) => gone(e.message)); p.on('exit', () => gone()); this.late = this._limit(p);
  }
  // (patience: how long without a sign of life. A long recording on a busy tablet takes a minute or two: that isn't being stuck.)
  _limit(p, ms) { const t = setTimeout(() => { p.kill('SIGKILL'); }, Math.max(0, ms === undefined ? this.patience : ms)); t.unref(); return t; }
  // One recording at a time; something that goes past right now doesn't wait for it. (With nothing to do it doesn't keep the hub from closing, and after five minutes it closes itself.)
  _next() {
    clearTimeout(this.sleep); const busy = !!(this.jobs.size || this.line.length); if (busy && !this.p) this._start(); const p = this.p; if (!p) return; for (const x of [p, p.channel]) if (x && x.ref) { if (busy) x.ref(); else x.unref(); }
    if (!busy) { this.sleep = setTimeout(() => this.stop(), this.rest); this.sleep.unref(); return; } if (!this.ready) return;
    for (let i = 0; i < this.line.length;) { const j = this.line[i]; if (![...this.jobs.values()].every((x) => x.first !== j.first)) { i++; continue; } this.line.splice(i, 1); this.jobs.set(j.id, j); j.from = Date.now(); j.late = this._limit(p); p.send({ id: j.id, what: j.what, a: j.a }, () => {}); }
  }
  stop() { clearTimeout(this.late); clearTimeout(this.sleep); const p = this.p, e = new Error('The eye was closed'); this.p = null; this.ready = false; if (p) p.kill(); for (const j of [...this.jobs.values()].concat(this.line.splice(0))) { clearTimeout(j.late); j.no(e); } this.jobs.clear(); }
  _ask(what, a, first) { return this.ok ? new Promise((ok, no) => { this.line.push({ id: ++this.no, what, a, ok, no, first: !!first }); this._next(); }) : Promise.reject(new Error('The eye is resting')); }
  // A recording: what moved in it? -> { kinds: ['person', 'car', ...], sure: { person: 0.8 }, what: 'White car' } (views: where and when something moved, see core/lookout.js)
  recording(file, views, len, dim, all, others) { return this._ask('recording', { file, views, len, dim, all, others }); } // all: look through the whole of it, not only where something moved; others: recordings of other hours, to tell the garden from people
  // Is what's in this place (box) at that moment something that always stands there, a bush perhaps? a: { file, t, len, box: { x, y, w, h }, is: 'person', others }
  stands(a) { return this._ask('stands', a); }
  // Sharp pictures of something that went past (JPEG): the vehicles in them -> [{ n: which picture, body, sure, box: [top, left, bottom, right, 0 to 1000], colour, dark }]
  vehicles(pics, dim, wide) { return this._ask('vehicles', { pics, dim, wide }, true); } // wide: whole pictures, in which it may be small
}
module.exports = { Eye };
