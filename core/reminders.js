'use strict';
// Reminders and alarms: "remind me to call Mum tomorrow at 9", "wake me at 6:30 on weekdays". Kept in data/store.json, so they
// survive a restart. Timers (core/timers.js) are the ones that count down on the screen.
const crypto = require('crypto');
const EventEmitter = require('events');
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n) => String(n).padStart(2, '0');
const plain = (m) => Object.assign(new Error(m), { plain: true });
const clock = (t) => { const [h, m] = t.split(':').map(Number); return ((h % 12) || 12) + (m ? ':' + pad(m) : '') + (h >= 12 ? ' pm' : ' am'); };
const LATE = 12 * 3600 * 1000, LATE_REPEAT = 20 * 60000; // the hub was off at the time: how late is still worth saying

class Reminders extends EventEmitter {
  constructor(store) { super(); this.store = store; }
  _db() { const db = this.store.load(); if (!Array.isArray(db.reminders)) db.reminders = []; return db.reminders; }
  _save() { this.store.save(); this.emit('change', this.list()); }
  list() { return this._db().slice().sort((a, b) => a.at - b.at).map((r) => Object.assign({}, r, { when: this.when(r) })); }

  // { text, alarm, seconds } or { text, alarm, time: 'HH:MM', date?: 'YYYY-MM-DD', days?: [0-6] }
  add(o, now) {
    now = now || new Date();
    const text = String(o.text || '').replace(/\s+/g, ' ').trim().slice(0, 140), alarm = !!o.alarm;
    if (!text && !alarm) throw plain('What should I remind you about?');
    const days = Array.isArray(o.days) ? Array.from(new Set(o.days.map(Number).filter((n) => n >= 0 && n <= 6))).sort() : [];
    const r = { id: crypto.randomBytes(4).toString('hex'), text, alarm, days, time: null, at: 0 };
    if (o.seconds) {
      if (!(Number(o.seconds) >= 1)) throw plain('When should that be?');
      r.at = now.getTime() + Math.round(Number(o.seconds)) * 1000; r.days = [];
    } else {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(o.time || ''))) throw plain('What time should that be?');
      r.time = o.time;
      if (days.length || !o.date) r.at = this._next(r, now);
      else {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw plain('What day should that be?');
        r.at = new Date(o.date + 'T' + o.time + ':00').getTime();
      }
      if (!(r.at > now.getTime())) throw plain('That time has already gone.');
    }
    if (this._db().length >= 60) throw plain('That\'s a lot of reminders. Cancel some first.');
    this._db().push(r);
    this._save();
    return Object.assign({}, r, { when: this.when(r, now) });
  }

  _next(r, now) {
    const [h, m] = r.time.split(':').map(Number);
    for (let i = 0; i < 9; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m);
      if (d > now && (!r.days.length || r.days.includes(d.getDay()))) return d.getTime();
    }
    return 0;
  }

  when(r, now) {
    now = now || new Date();
    const n = r.days.length, d = new Date(r.at), t = clock(pad(d.getHours()) + ':' + pad(d.getMinutes()));
    if (n) return (n === 7 ? 'every day' : r.days.join() === '1,2,3,4,5' ? 'on weekdays' : r.days.join() === '0,6' ? 'at weekends' : 'every ' + r.days.map((x) => DAYS[x]).join(' and ')) + ' at ' + t;
    const gap = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    return (gap === 0 ? '' : gap === 1 ? 'tomorrow ' : gap < 7 ? 'on ' + DAYS[d.getDay()] + ' ' : 'on ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' ') + 'at ' + t;
  }

  // By id, by a word in it, or all. what: { id } or { text, alarm, all }. Returns the ones that went.
  remove(what) {
    const db = this._db(), q = String(what.text || '').toLowerCase().trim();
    let gone = what.id ? db.filter((r) => r.id === what.id) : db.filter((r) => (what.alarm === undefined || !!r.alarm === !!what.alarm) && (!q || r.text.toLowerCase().includes(q)));
    if (!what.id && !what.all && gone.length > 1) throw plain('Which one? ' + gone.slice(0, 4).map((r) => (r.text || 'Alarm') + ' ' + this.when(r)).join(', or ') + '.');
    for (const r of gone) db.splice(db.indexOf(r), 1);
    if (gone.length) this._save();
    return gone;
  }

  tick(now) {
    now = now || new Date();
    const due = this._db().filter((r) => r.at <= now.getTime());
    if (!due.length) return;
    for (const r of due) {
      const late = now.getTime() - r.at, said = Object.assign({}, r, { late: late > 5 * 60000 });
      if (r.days.length) r.at = this._next(r, now); else this._db().splice(this._db().indexOf(r), 1);
      if (late < (r.days.length ? LATE_REPEAT : r.alarm ? 3600000 : LATE)) this.emit('due', said);
    }
    this._save();
  }

  start() { clearInterval(this.timer); this.timer = setInterval(() => { try { this.tick(); } catch (e) { console.error('[reminders] ' + e.message); } }, 5000); if (this.timer.unref) this.timer.unref(); }
}
module.exports = { Reminders, clock };
