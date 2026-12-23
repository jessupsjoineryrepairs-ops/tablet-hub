'use strict';
// Named lists the family keeps for as long as they like ("Camping", "Jobs for the weekend"): made by Nova or on the Lists page.
// Saved in data/store.json under "lists", newest first. A deleted list is kept in "listsGone" (the last five), so it can come back.

const EventEmitter = require('events');
const { normalise } = require('./intents');

const clean = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
const id = () => Math.random().toString(36).slice(2, 10);
const key = (s) => normalise(s).replace(/^(the|my|our|a) /, '').replace(/ list$/, '');
const same = (a, b) => a === b || a.replace(/s$/, '') === b.replace(/s$/, '');

class Lists extends EventEmitter {
  constructor(store) { super(); this.store = store; }
  list() { const db = this.store.load(); return Array.isArray(db.lists) ? db.lists : []; }
  gone() { const db = this.store.load(); return Array.isArray(db.listsGone) ? db.listsGone : []; }
  // A list by its id or its name, however it was said ("camping", "the camping list").
  find(ref, from) {
    const all = from || this.list(), k = key(String(ref || ''));
    if (!k) return null;
    const part = all.filter((l) => (' ' + key(l.name) + ' ').includes(' ' + k + ' '));
    return all.find((l) => l.id === ref) || all.find((l) => same(key(l.name), k)) || (part.length === 1 ? part[0] : null);
  }
  need(ref) {
    const l = this.find(ref);
    if (!l) throw new Error('There\'s no list called ' + (clean(ref, 40) || 'that'));
    return l;
  }
  _save(lists) { const db = this.store.load(); if (lists) db.lists = lists; this.store.save(); this.emit('change', this.list()); }
  create(name, items) {
    name = cap(clean(name, 40).replace(/ list$/i, ''));
    if (!name) throw new Error('Give the list a name first');
    let l = this.list().find((x) => same(key(x.name), key(name)));
    const had = !!l;
    if (!l) {
      if (this.list().length >= 50) throw new Error('There are 50 lists already. Delete one first');
      l = { id: id(), name, at: Date.now(), items: [] };
      this._save([l].concat(this.list()));
    }
    if (items && items.length) this.add(l.id, items);
    return { list: l, had };
  }
  // Something already on the list isn't added twice; if it was ticked off, it's needed again.
  add(ref, items) {
    const l = this.need(ref), added = [];
    for (const raw of [].concat(items || []).slice(0, 50)) {
      const text = cap(clean(raw, 200)); if (!text) continue;
      const old = l.items.find((x) => x.text.toLowerCase() === text.toLowerCase());
      if (old && !old.done) continue;
      if (old) old.done = false;
      else { if (l.items.length >= 300) throw new Error('That list is full'); l.items.push({ id: id(), text, done: false }); }
      added.push(text);
    }
    this._save();
    return added;
  }
  item(l, ref) {
    const k = normalise(String(ref || '')), m = l.items.find((x) => x.id === ref);
    if (m || !k) return m || null;
    const n = (x) => normalise(x.text);
    return l.items.find((x) => n(x) === k) || l.items.find((x) => same(n(x), k)) || l.items.find((x) => (' ' + n(x) + ' ').includes(' ' + k + ' ')) || null;
  }
  tick(ref, item, done) { const l = this.need(ref), it = this.item(l, item); if (it) { it.done = done !== false; this._save(); } return it; }
  take(ref, item) { const l = this.need(ref), it = this.item(l, item); if (it) { l.items = l.items.filter((x) => x !== it); this._save(); } return it; }
  clearTicked(ref) { const l = this.need(ref), n = l.items.length; l.items = l.items.filter((x) => !x.done); this._save(); return n - l.items.length; }
  rename(ref, name) { const l = this.need(ref); name = cap(clean(name, 40).replace(/ list$/i, '')); if (!name) throw new Error('Give the list a name first'); l.name = name; this._save(); return l; }
  remove(ref) {
    const l = this.need(ref);
    this.store.load().listsGone = [l].concat(this.gone()).slice(0, 5);
    this._save(this.list().filter((x) => x !== l));
    return l;
  }
  restore(ref) {
    const gone = this.gone(), l = ref ? this.find(ref, gone) : gone[0];
    if (!l) throw new Error('There\'s no deleted list like that to bring back');
    this.store.load().listsGone = gone.filter((x) => x !== l);
    this._save([l].concat(this.list()));
    return l;
  }
}

module.exports = { Lists };
