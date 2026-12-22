'use strict';
// The family message board: short notes anyone can leave on the wall ("Gone to netball, back at 5").
// Saved in data/store.json under "notes", newest first, at most 12; each can be ticked off (removed).

const EventEmitter = require('events');

const COLOURS = ['yellow', 'pink', 'blue', 'green'];

class Notes extends EventEmitter {
  constructor(store) { super(); this.store = store; }
  list() { const db = this.store.load(); return Array.isArray(db.notes) ? db.notes : []; }
  add(body, now) {
    const text = String((body && body.text) || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) throw new Error('Write something first');
    const from = String((body && body.from) || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const db = this.store.load();
    const n = { id: Math.random().toString(36).slice(2, 10), text, from, colour: COLOURS.includes(body && body.colour) ? body.colour : COLOURS[this.list().length % COLOURS.length], at: (now || new Date()).getTime() };
    db.notes = [n].concat(this.list()).slice(0, 12);
    this.store.save();
    this.emit('change', db.notes);
    return n;
  }
  remove(id) {
    const db = this.store.load();
    db.notes = this.list().filter((n) => n.id !== id);
    this.store.save();
    this.emit('change', db.notes);
  }
}

module.exports = { Notes };
