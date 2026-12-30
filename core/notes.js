'use strict';
// The family message board: short notes anyone can leave on the wall ("Gone to netball, back at 5").
// Saved in data/store.json under "notes", newest first, at most 12; each can be ticked off (removed).
// A note can have a place and a size of its own on the home screen, as a share of it (public/notes.js; without them it finds its own), and a
// look: 'note' or a shape (public/noteshapes.js). Without a look the screen goes by the words.

const EventEmitter = require('events');

const { of: lookOf } = require('../public/noteshapes');
const TEXT = 600;
const COLOURS = ['yellow', 'pink', 'blue', 'green'];

class Notes extends EventEmitter {
  constructor(store) { super(); this.store = store; }
  list() { const db = this.store.load(); return Array.isArray(db.notes) ? db.notes : []; }
  add(body, now) {
    const text = String((body && body.text) || '').replace(/\s+/g, ' ').trim().slice(0, TEXT);
    if (!text) throw new Error('Write something first');
    const from = String((body && body.from) || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const db = this.store.load();
    const n = { id: Math.random().toString(36).slice(2, 10), text, from, colour: COLOURS.includes(body && body.colour) ? body.colour : COLOURS[this.list().length % COLOURS.length], at: (now || new Date()).getTime() };
    if (lookOf(body && body.look)) n.look = lookOf(body.look);
    db.notes = [n].concat(this.list()).slice(0, 12);
    this.store.save();
    this.emit('change', db.notes);
    return n;
  }
  // New words, another look, or where they are now: { id, text, from, look, size: null } and/or { places: [{ id, pos, size, f: how big its letters are when it sizes itself, top }] }.
  change(body, now) {
    const b = body || {}, share = (v, lo) => (Number.isFinite(v) ? Math.max(lo, Math.min(100, v)) : null);
    const two = (o, x, y, lo) => { const p = o && share(o[x], lo), q = o && share(o[y], lo); return p == null || q == null ? null : { [x]: p, [y]: q }; };
    const find = (id) => this.list().find((n) => n.id === String(id || ''));
    if (b.id != null) {
      const n = find(b.id); if (!n) throw new Error('That note is gone');
      if (b.text != null) { const text = String(b.text).replace(/\s+/g, ' ').trim().slice(0, TEXT); if (!text) throw new Error('Write something first'); n.text = text; }
      if (b.from != null) n.from = String(b.from).replace(/\s+/g, ' ').trim().slice(0, 30);
      if (lookOf(b.look)) n.look = lookOf(b.look); else if (b.look === '') delete n.look;
      if (b.size === null) delete n.size;
    }
    for (const p of Array.isArray(b.places) ? b.places.slice(0, 12) : []) {
      const n = p && find(p.id), pos = p && two(p.pos, 'x', 'y', 0), size = p && two(p.size, 'w', 'h', 2);
      if (!n) continue;
      if (pos) n.pos = pos; if (size) n.size = size; if (p.f >= 15 && p.f <= 60) n.f = p.f; if (p.top) n.top = (now || new Date()).getTime();
    }
    this.store.save();
    this.emit('change', this.list());
  }
  remove(id) {
    const db = this.store.load();
    db.notes = this.list().filter((n) => n.id !== id);
    this.store.save();
    this.emit('change', db.notes);
  }
}

module.exports = { Notes };
