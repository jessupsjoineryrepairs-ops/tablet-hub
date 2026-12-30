'use strict';
// The family message board: short notes anyone can leave on the wall ("Gone to netball, back at 5").
// Saved in data/store.json under "notes", newest first, at most 12; each can be ticked off (removed).
// A note can have a place and a size of its own on the home screen, as a share of it (public/notes.js; without them it finds its own), and a
// look: 'note' or a shape (public/noteshapes.js). Without a look the screen goes by the words.
// A note can also be a photo taken on the tablet, with or without words: photo is the name of its picture in data/notephotos, ratio how wide it
// is for its height. The picture is there only as long as the note is: it goes the moment the note does, and it is in no backup.

const EventEmitter = require('events');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const { of: lookOf } = require('../public/noteshapes');
const TEXT = 600;
const PHOTO = /^[a-f0-9]{16}\.jpg$/, BIGGEST = 4e6;
// Where the heads are in a photo (public/photoshape.js), as shares of it: only used to fit the photo into a shape, and gone with the note.
const headsOf = (l) => (Array.isArray(l) ? l.slice(0, 12).filter((h) => Array.isArray(h) && h.length === 4 && h.every((v) => Number.isFinite(v) && v > -1 && v < 2) && h[2] > 0 && h[3] > 0) : null);
const COLOURS = ['yellow', 'pink', 'blue', 'green'];

class Notes extends EventEmitter {
  constructor(store, dir) { super(); this.store = store; this.dir = dir || (store.FILE ? path.join(path.dirname(store.FILE), 'notephotos') : ''); }
  list() { const db = this.store.load(); return Array.isArray(db.notes) ? db.notes : []; }

  // The pictures. Where one is (null: there's no such picture), keeping one, and clearing out every one that no note has.
  photoFile(name) { return this.dir && PHOTO.test(String(name || '')) ? path.join(this.dir, name) : null; }
  _keep(n, jpg, ratio) {
    if (!(jpg.length > 3 && jpg[0] === 0xff && jpg[1] === 0xd8)) throw new Error('That isn\'t a photo');
    if (jpg.length > BIGGEST) throw new Error('That photo is too big');
    const name = crypto.randomBytes(8).toString('hex') + '.jpg';
    try { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(path.join(this.dir, name), jpg, { mode: 0o600 }); } catch (e) { try { fs.unlinkSync(path.join(this.dir, name)); } catch (x) { /* not there */ } throw new Error('The hub couldn\'t save the photo'); }
    n.photo = name; n.ratio = ratio >= 0.3 && ratio <= 3 ? Math.round(ratio * 1000) / 1000 : 1.333; delete n.heads;
  }
  _sweep() {
    const used = new Set(this.list().map((n) => n.photo));
    let names = []; try { names = this.dir ? fs.readdirSync(this.dir) : []; } catch (e) { /* never had one */ }
    for (const f of names) if (!used.has(f)) { try { fs.unlinkSync(path.join(this.dir, f)); } catch (e) { console.error('[notes] a photo could not be deleted: ' + e.message); } }
  }
  // When the hub starts: a picture left behind (the power went off halfway) goes, and a note whose picture is gone (settings put back from a
  // backup) goes on as an ordinary note, or goes too when it had no words.
  tidy() {
    const l = this.list(), lost = l.filter((n) => n.photo && !(this.photoFile(n.photo) && fs.existsSync(this.photoFile(n.photo))));
    if (lost.length) {
      lost.forEach((n) => { delete n.photo; delete n.ratio; delete n.heads; delete n.size; });
      this.store.load().notes = l.filter((n) => n.text || n.photo); this.store.save(); this.emit('change', this.list());
    }
    this._sweep();
  }

  add(body, now, jpg) {
    const text = String((body && body.text) || '').replace(/\s+/g, ' ').trim().slice(0, TEXT);
    if (!text && !jpg) throw new Error('Write something first');
    const from = String((body && body.from) || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const db = this.store.load();
    const n = { id: Math.random().toString(36).slice(2, 10), text, from, colour: COLOURS.includes(body && body.colour) ? body.colour : COLOURS[this.list().length % COLOURS.length], at: (now || new Date()).getTime() };
    if (lookOf(body && body.look)) n.look = lookOf(body.look);
    if (jpg) { this._keep(n, jpg, Number(body && body.ratio)); if (headsOf(body && body.heads)) n.heads = headsOf(body.heads); }
    db.notes = [n].concat(this.list()).slice(0, 12);
    this.store.save(); this._sweep();
    this.emit('change', db.notes);
    return n;
  }
  // New words, another look, or where they are now: { id, text, from, look, size: null } and/or { places: [{ id, pos, size, f: how big its letters are when it sizes itself, top }] }.
  // jpg: another photo for it.
  change(body, now, jpg) {
    const b = body || {}, share = (v, lo) => (Number.isFinite(v) ? Math.max(lo, Math.min(100, v)) : null);
    const two = (o, x, y, lo) => { const p = o && share(o[x], lo), q = o && share(o[y], lo); return p == null || q == null ? null : { [x]: p, [y]: q }; };
    const find = (id) => this.list().find((n) => n.id === String(id || ''));
    if (b.id != null) {
      const n = find(b.id); if (!n) throw new Error('That note is gone');
      if (b.text != null) { const text = String(b.text).replace(/\s+/g, ' ').trim().slice(0, TEXT); if (!text && !n.photo && !jpg) throw new Error('Write something first'); if (jpg) { this._keep(n, jpg, Number(b.ratio)); this._sweep(); } n.text = text; }
      if (n.photo && headsOf(b.heads)) n.heads = headsOf(b.heads);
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
    this.store.save(); this._sweep();
    this.emit('change', db.notes);
  }
}

module.exports = { Notes };
