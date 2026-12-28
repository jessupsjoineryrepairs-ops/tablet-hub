'use strict';
// Kitchen-style countdown timers ("Hey Nova, set a 5 minute timer"). They live on the hub, so every screen shows
// the same countdown, and they carry on if the hub restarts. When one runs out the screens ring and speak.

const EventEmitter = require('events');
const crypto = require('crypto');
const store = require('./store');

const MAX_SECONDS = 24 * 3600;
const MAX_TIMERS = 8;

function sayDuration(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const parts = [];
  if (h) parts.push(h + (h === 1 ? ' hour' : ' hours'));
  if (m) parts.push(m + (m === 1 ? ' minute' : ' minutes'));
  if (s) parts.push(s + (s === 1 ? ' second' : ' seconds'));
  return parts.join(' and ') || '0 seconds';
}

class Timers extends EventEmitter {
  constructor() {
    super();
    this.tick = null; this.next = null;
    this.on('change', () => this._soon());
  }

  _db() {
    const db = store.load();
    db.timers = db.timers || [];
    return db.timers;
  }

  start() {
    clearInterval(this.tick);
    this.tick = setInterval(() => this._check(), 1000);
    this._check();
  }

  list() { return this._db().map((t) => ({ id: t.id, label: t.label, seconds: t.seconds, endsAt: t.endsAt, action: !!t.action })); }

  add(seconds, label) {
    seconds = Math.round(Number(seconds));
    if (!(seconds >= 1)) throw Object.assign(new Error('How long should the timer be?'), { plain: true });
    if (seconds > MAX_SECONDS) throw Object.assign(new Error('Timers can be up to 24 hours long.'), { plain: true });
    const db = this._db();
    if (db.length >= MAX_TIMERS) throw Object.assign(new Error('That\'s a lot of timers already. Cancel one first.'), { plain: true });
    const t = { id: crypto.randomBytes(4).toString('hex'), label: String(label || '').replace(/[^A-Za-z0-9' -]/g, '').trim().slice(0, 30), seconds, endsAt: Date.now() + seconds * 1000 };
    db.push(t);
    store.save();
    this.emit('change', this.list());
    return t;
  }

  // A delayed command ("turn the PlayStation off in 10 minutes"): shows with the timers and runs the action when it ends.
  // spec = { steps: [{ deviceId, action, value }], said: 'PlayStation is off.' }
  addAction(seconds, label, spec) {
    seconds = Math.round(Number(seconds));
    if (!(seconds >= 1)) throw Object.assign(new Error('When should that happen?'), { plain: true });
    if (seconds > MAX_SECONDS) throw Object.assign(new Error('I can only plan up to 24 hours ahead.'), { plain: true });
    const db = this._db();
    if (db.length >= MAX_TIMERS * 2) throw Object.assign(new Error('That\'s a lot of timers and plans already. Cancel one first.'), { plain: true });
    const t = { id: crypto.randomBytes(4).toString('hex'), label: String(label || '').replace(/[^A-Za-z0-9' -]/g, '').trim().slice(0, 40), seconds, endsAt: Date.now() + seconds * 1000, action: spec };
    db.push(t);
    store.save();
    this.emit('change', this.list());
    return t;
  }

  // Cancel one by id or by label, or all of them. Returns how many were stopped.
  // Planned internet blocks stay unless the PIN was given (this.locked, set in server.js, says which those are).
  cancel(which, pinOk) {
    const all = this._db(), held = pinOk || !this.locked ? [] : all.filter((t) => this.locked(t));
    const db = all.filter((t) => !held.includes(t));
    const w = String(which || '').toLowerCase().trim();
    // Every timer is on its own. With no name, "cancel the timer" is one: the soonest that rings, or else the soonest plan. All of them only for "all".
    const one = w ? null : db.slice().sort((a, b) => !!a.action - !!b.action || a.endsAt - b.endsAt)[0];
    const keep = w === 'all' ? [] : db.filter((t) => (w ? !(t.id === which || (t.label && t.label.toLowerCase() === w)) : t !== one));
    const n = db.length - keep.length; db.splice(0, db.length, ...keep);
    all.splice(0, all.length, ...held.concat(db).sort((a, b) => a.endsAt - b.endsAt));
    store.save();
    this.emit('change', this.list());
    return n;
  }

  // "Add two minutes to the timer": the soonest one that isn't a plan.
  more(seconds) {
    const t = this._db().filter((x) => !x.action).sort((a, b) => a.endsAt - b.endsAt)[0];
    if (!t) return null;
    const add = Math.min(Math.round(seconds), MAX_SECONDS - t.seconds);
    t.seconds += add; t.endsAt += add * 1000;
    store.save();
    this.emit('change', this.list());
    return t;
  }

  // The soonest to finish, for "how long is left".
  soonest() {
    return this._db().slice().sort((a, b) => a.endsAt - b.endsAt)[0] || null;
  }

  // On the second itself, not at the next look.
  _soon() {
    clearTimeout(this.next); const t = this.soonest(); if (!t || !this.tick) return;
    const ms = t.endsAt - Date.now(); if (ms < 60000) this.next = setTimeout(() => { this._check(); this._soon(); }, Math.max(1, ms)); // (it can fire a moment early: then once more)
  }

  _check() {
    const db = this._db(), now = Date.now();
    const done = db.filter((t) => t.endsAt <= now);
    if (!done.length) return;
    for (const t of done) db.splice(db.indexOf(t), 1);
    store.save();
    this.emit('change', this.list());
    for (const t of done) {
      if (t.action) {
        // Run it unless the hub was off for a long time past the moment.
        if (now - t.endsAt < 15 * 60000) this.emit('action', t);
        continue;
      }
      // A timer that ran out while the hub was off is dropped quietly after a couple of minutes.
      if (now - t.endsAt < 120000) this.emit('done', { id: t.id, label: t.label, seconds: t.seconds, said: sayDuration(t.seconds) });
    }
  }
}

// "Set a ten minute timer" sounds just like "set eighteen minute timer", and was taken for that time and again (28 December 2026). So an "18 minute
// timer" is ten minutes. Eighteen it is when it's said another way ("a timer for 18 minutes"), or when it is asked for again right away.
// words: what was heard; seconds: what was made of it. -> the seconds that were meant
let tenAt = 0;
function meantTen(words, seconds, now = Date.now()) {
  const w = String(words || '').toLowerCase();
  if (seconds !== 1080) return seconds;
  if (/\b(?:10|ten)[\s-]*min/.test(w) && !/\b(?:18|eighteen)\b/.test(w)) return 600; // heard right, taken wrong
  if (!/\b(?:18|eighteen)[\s-]*min(?:ute)?\b/.test(w)) return seconds;
  if (now - tenAt < 90000) { tenAt = 0; return seconds; }
  tenAt = now; return 600;
}

module.exports = { Timers, sayDuration, meantTen };
