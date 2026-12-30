'use strict';
// Playlists for the lights: "I want to be able to make a playlist for the living room lights" (30 December 2026). Effects, or themes for several lights together (core/themes.js),
// one after the other, all of them for the same time. Other lights can go along with it: "I choose an effect for the Nanoleaf Shapes, and the Tapo strips in the living room
// play the same thing, matched to it: sort of the same colour and speed" (core/match.js finds it, and they change together). The hub keeps it going, also when no screen is open and after a restart.
// It never switches a light on by itself, and a light that was switched off, or given something else by anybody (a tap, Nova, a schedule, its own app), is out of it until it's played again.
const { by } = require('./bywhom'), themes = require('./themes'), match = require('./match'), myfx = require('./myfx');
const MOST = 60, GRACE_MS = 6000; // (a light that fades in may say it's off for a moment)
const mix = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

class LightLists {
  constructor(store, registry, tell) {
    this.store = store; this.registry = registry; this.tell = tell || (() => {}); this.busy = new Set(); this.known = new Map(); this.fresh = new Set(this.on().map((r) => r.id)); // fresh: carried over from before a restart
    registry.on('change', (d) => { if (d && d.kind === 'light') this.gone(d.id); });
  }
  start(ms) { this.timer = setInterval(() => this.tick().catch((e) => console.warn('[playlist] ' + e.message)), ms || 1000); if (this.timer.unref) this.timer.unref(); }
  all() { const db = this.store.load(); return Array.isArray(db.lightLists) ? db.lightLists : (db.lightLists = []); }
  on() { const db = this.store.load(); return Array.isArray(db.lightListsOn) ? db.lightListsOn : (db.lightListsOn = []); }
  get(id) { const p = this.all().find((x) => x.id === id); if (!p) throw new Error('That playlist was deleted in the meantime'); return p; }
  run(id) { return this.on().find((r) => r.id === id); }
  view() { return this.all().map((p) => { const r = this.run(p.id); return Object.assign({}, p, { on: r ? { item: r.now, next: r.next, devices: Object.keys(r.told) } : null }); }); }
  _saved() { this.store.save(); this.tell(this.view()); }

  save(b) {
    const old = b.id ? this.get(b.id) : null, name = String(b.name || '').trim().slice(0, 40), text = (v, n) => String(v || '').slice(0, n);
    const items = (Array.isArray(b.items) ? b.items : []).filter((x) => x && x.id).slice(0, MOST).map((x) => ({ id: text(x.id, 80), name: text(x.name, 60) })), devices = Array.from(new Set((Array.isArray(b.devices) ? b.devices : []).map(String))).filter((id) => (this.registry.get(id) || {}).kind === 'light');
    const follow = Array.from(new Set((Array.isArray(b.follow) ? b.follow : []).map(String))).filter((id) => !devices.includes(id) && (this.registry.get(id) || {}).kind === 'light');
    if (!name) throw new Error('Give it a name');
    if (items.length < 2) throw new Error('Pick at least two effects');
    if (!devices.length) throw new Error('Pick at least one light');
    if (this.all().some((x) => x !== old && x.name.toLowerCase() === name.toLowerCase())) throw new Error('There is already a playlist called "' + name + '". Give this one another name.');
    const p = Object.assign(old || { id: 'pl' + require('crypto').randomBytes(5).toString('hex') }, { name, tab: text(b.tab, 80), items, devices, follow, seconds: Math.max(10, Math.min(14400, Math.round(Number(b.seconds)) || 60)), mixed: !!b.mixed });
    if (!old) this.all().push(p);
    this._saved(); return p;
  }
  remove(id) { this.stop(id); const db = this.store.load(); db.lightLists = this.all().filter((x) => x.id !== id); this._saved(); }
  stop(id) { const db = this.store.load(); if (!this.run(id)) return; db.lightListsOn = this.on().filter((r) => r.id !== id); this.fresh.delete(id); this._saved(); } // (what plays now stays: only the changing stops)

  // What one light plays for an entry; null: nothing it has. p: the playlist, for a light that goes along with another
  _of(item, dev, p) {
    if (p && (p.follow || []).includes(dev.id)) {
      const from = p.devices.map((id) => this.registry.get(id)).filter(Boolean)[0], key = [from && from.id, item.id, dev.id].join('|'), had = this.known.get(key); if (!from) return null;
      if (had && (!myfx.is(had) || myfx.get(had))) return had;
      const m = match.closest(this.registry, from, item.id, dev); if (!m) return null; if (myfx.pick(m.id)) this.registry.emit('change', dev); // its list has a new one
      if (this.known.size > 400) this.known.clear(); this.known.set(key, m.id); return m.id;
    }
    const view = this.registry.publicView(dev), t = /^all:/.test(item.id) && themes.LIST.find((x) => x.id === item.id);
    if (/^all:/.test(item.id)) return t ? t.plays[themes.kindOf(dev, view)] || null : null;
    const has = (view.state || {}).effects; return !Array.isArray(has) || !has.length || has.some((e) => e.id === item.id) ? item.id : null;
  }
  _look(id) { return (this.registry.lookAt || {})[id] || 0; }
  // Does it still play what it was given here?
  _mine(r, id) {
    const d = this.registry.get(id), t = r.told[id]; if (!d || !t) return false;
    if (this.fresh.has(r.id)) return !d.online || ((d.state || {}).on !== false && (d.state || {}).effect === t.effect);
    return this._look(id) === t.look && !(d.online && (d.state || {}).on === false && Date.now() - t.at > GRACE_MS);
  }
  gone(id) {
    for (const r of this.on().slice()) {
      if (!r.told[id] || this.busy.has(r.id) || this.fresh.has(r.id) || this._mine(r, id)) continue;
      delete r.told[id]; if (Object.keys(r.told).length) this._saved(); else this.stop(r.id);
    }
  }
  // Somebody asked for it: every light of it comes on.
  async play(id) {
    const p = this.get(id), db = this.store.load(), lights = p.devices.concat(p.follow || []).filter((x) => this.registry.get(x)); if (!lights.length) throw new Error('None of its lights are in the hub any more');
    for (const r of this.on().slice()) { if (r.id !== id) { lights.forEach((x) => delete r.told[x]); if (Object.keys(r.told).length) continue; } db.lightListsOn = this.on().filter((x) => x !== r); }
    const r = { id, order: [], i: -1, now: 0, next: 0, told: {} }; this.on().push(r); this.fresh.delete(id);
    const failed = await this._go(p, r, lights); if (!Object.keys(r.told).length) { this.stop(id); throw new Error(failed[0] || 'None of its lights can play these'); }
    return { name: p.name, failed };
  }
  // While one is being made: the lights that go along show what they would play for it.
  async show(b) {
    const p = { devices: [String(b.from || '')], follow: (Array.isArray(b.follow) ? b.follow : []).slice(0, 20).map(String) };
    await Promise.all(p.follow.map((id) => { const d = this.registry.get(id), e = d && d.kind === 'light' && this._of({ id: String(b.id || '') }, d, p); return e && this.registry.action(id, 'effect', e).catch(() => {}); }));
  }
  async next(id) { const p = this.get(id), r = this.run(id); if (!r) return this.play(id); return { name: p.name, failed: await this._go(p, r, await this._still(r)) }; }
  // Asked first: one that was just switched off at its own app or by hand must not come back on.
  async _still(r) {
    const ids = Object.keys(r.told); await Promise.all(ids.map((id) => Promise.resolve(this.registry.refresh(this.registry.get(id), true)).catch(() => {})));
    ids.filter((id) => !this._mine(r, id)).forEach((id) => delete r.told[id]);
    return Object.keys(r.told).filter((id) => (this.registry.get(id) || {}).online);
  }
  async _go(p, r, lights) {
    if (this.busy.has(r.id)) return []; this.busy.add(r.id); const failed = [];
    try {
      for (let n = 0; n < p.items.length; n++) { // one that none of them has any more is skipped
        if (++r.i >= r.order.length) { const was = r.now, l = p.items.map((x, i) => i); r.order = p.mixed ? mix(l) : l; if (p.mixed && r.order.length > 1 && r.order[0] === was && r.next) r.order.push(r.order.shift()); r.i = 0; }
        const item = p.items[r.order[r.i]], todo = item ? lights.map((id) => [id, this._of(item, this.registry.get(id), p)]).filter((x) => x[1]) : []; if (!todo.length) continue;
        r.now = r.order[r.i]; r.next = Date.now() + p.seconds * 1000;
        await Promise.all(todo.map(async ([id, effect]) => {
          try { await by('the playlist “' + p.name + '”', () => this.registry.action(id, 'effect', effect)); r.told[id] = { look: this._look(id), effect, at: Date.now() }; }
          catch (e) { failed.push((this.registry.get(id) || {}).name + ': ' + e.message); if (r.told[id]) r.told[id].look = this._look(id); }
        }));
        break;
      }
      if (r.next <= Date.now()) r.next = Date.now() + p.seconds * 1000;
    } finally { this.busy.delete(r.id); }
    this.fresh.delete(r.id); this._saved(); return failed;
  }
  async tick() {
    for (const r of this.on().slice()) {
      const p = this.all().find((x) => x.id === r.id); if (!p) { this.stop(r.id); continue; }
      if (Date.now() < r.next || this.busy.has(r.id)) continue;
      const lights = await this._still(r); if (!Object.keys(r.told).length) { this.stop(r.id); continue; }
      if (lights.length && this.on().includes(r)) await this._go(p, r, lights);
    }
  }
}
module.exports = { LightLists };
