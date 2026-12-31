'use strict';
// Playlists for the lights: "I want to be able to make a playlist for the living room lights" (30 December 2026). Effects, or themes for several lights together (core/themes.js),
// one after the other, all of them for the same time. Other lights can go along with it: "I choose an effect for the Nanoleaf Shapes, and the Tapo strips in the living room
// play the same thing, matched to it: sort of the same colour and speed" (core/match.js finds it, and they change together). The hub keeps it going, also when no screen is open and after a restart.
// It goes before the schedules (Automation.held): one that comes by meanwhile leaves its lights alone, and has them back when the playlist is stopped.
// It never switches a light on by itself, and a light that somebody switched off or gave something else (a tap, Nova, its own app) is out of it until it's played again.
const { by } = require('./bywhom'), themes = require('./themes'), match = require('./match'), myfx = require('./myfx'), mirror = require('./mirror');
const MOST = 60, LEAD_MS = 1500, GRACE_MS = 6000; // (a light that fades in may say it's off for a moment)
const mix = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

// "I need to be able to set a time for when it plays and stops" (30 December 2026). at: { on: '18:00', off: '22:00' or '', days: [0-6] }. -> the time it is in now: { key, until }, or null
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/, LATE_MS = 3 * 60000;
function inside(at, now) {
  if (!at) return null; const t = now || new Date(), put = (day, hm) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + day, +hm.slice(0, 2), +hm.slice(3));
  for (const day of [0, -1]) { // (from ten until two belongs to the evening it began)
    const from = put(day, at.on); if (!at.days.includes(from.getDay())) continue;
    const until = at.off ? put(day + (at.off <= at.on ? 1 : 0), at.off).getTime() : 0;
    if (t >= from && t.getTime() < (until || from.getTime() + LATE_MS)) return { key: [from.getFullYear(), from.getMonth() + 1, from.getDate(), at.on].join('-'), until };
  }
  return null;
}

class LightLists {
  constructor(store, registry, tell) {
    this.store = store; this.registry = registry; this.tell = tell || (() => {}); this.busy = new Set(); this.known = new Map(); this.turn = new Set(); this.fresh = new Set(this.on().map((r) => r.id)); // fresh: carried over from before a restart
    registry.on('change', (d) => { if (d && d.kind === 'light') this.gone(d.id); });
  }
  // "Can you make sure that the effects on the playlist are playing for 5 minutes" (31 December 2026): the ones that were there already too, once. After that it's as it is set.
  five() {
    const s = this.store.load().settings; if (s.listsFive) return; s.listsFive = true; const all = this.all().filter((p) => p.seconds !== 300);
    for (const p of all) { const r = this.run(p.id); if (r && r.next) r.next += (300 - p.seconds) * 1000; p.seconds = 300; } if (all.length) this._saved(); else this.store.save();
  }
  start(ms) { this.five(); this.born = Date.now(); this.timer = setInterval(() => this.tick().catch((e) => console.warn('[playlist] ' + e.message)), ms || 1000); if (this.timer.unref) this.timer.unref(); }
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
    let at = null; if (b.at) {
      const days = Array.from(new Set((Array.isArray(b.at.days) ? b.at.days : []).map(Number).filter((n) => n >= 0 && n <= 6))).sort(), on = String(b.at.on || ''), off = String(b.at.off || '');
      if (!CLOCK.test(on)) throw new Error('Pick a time for it to start'); if (off && !CLOCK.test(off)) throw new Error('Pick a time for it to stop');
      if (on === off) throw new Error('It can\'t start and stop at the same time'); if (!days.length) throw new Error('Pick at least one day'); at = { on, off, days };
    }
    const moved = !old || JSON.stringify(old.at || null) !== JSON.stringify(at); if (old && moved) { delete old.ran; const r = this.run(old.id); if (r) r.until = (inside(at) || {}).until || 0; } // (other times: they count from now on)
    const p = Object.assign(old || { id: 'pl' + require('crypto').randomBytes(5).toString('hex') }, { name, tab: text(b.tab, 80), items, devices, follow, seconds: Math.max(10, Math.min(14400, Math.round(Number(b.seconds)) || 300)), mixed: !!b.mixed, at });
    if (!old) this.all().push(p);
    this._saved(); return p;
  }
  remove(id) { const r = this.run(id); this._drop(id); const db = this.store.load(); db.lightLists = this.all().filter((x) => x.id !== id); this._saved(); return this._back(r); }
  // Stopped by hand: what plays now stays, unless a schedule has been waiting for these lights.
  stop(id) { const r = this.run(id); this._drop(id); return this._back(r); }
  async _back(r, but) { return (r && r.missed && this.release && await this.release(Object.fromEntries(Object.entries(r.missed).filter(([id]) => r.told[id] && !(but || []).includes(id))))) || []; }
  // A schedule is about to set these lights: -> those it must leave alone
  held(s, ids) { const out = []; for (const r of this.on()) for (const id of ids) if (r.told[id]) { (r.missed = r.missed || {})[id] = { id: s.id, at: Date.now() }; out.push(id); } if (out.length) this.store.save(); return out; }
  _drop(id) { const db = this.store.load(); if (!this.run(id)) return; db.lightListsOn = this.on().filter((r) => r.id !== id); this.fresh.delete(id); this._saved(); } // (what plays now stays: only the changing stops)

  // What one light plays for an entry; null: nothing it has. p: the playlist, for a light that goes along with another
  _of(item, dev, p) {
    if (p && (p.follow || []).includes(dev.id)) {
      const from = p.devices.map((id) => this.registry.get(id)).filter(Boolean)[0], key = [from && from.id, item.id, dev.id].join('|'), had = this.known.get(key); if (!from) return null;
      if (mirror.fits(this.registry, from, item.id, dev)) return mirror.idOf(from); // painted on it panel by panel, at the same moment
      if (had && (!myfx.is(had) || myfx.get(had))) return had;
      const m = match.closest(this.registry, from, item.id, dev, null, true); if (!m) return null; if (myfx.pick(m.id)) this.registry.emit('change', dev); // its list has a new one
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
    if (this.fresh.has(r.id)) return !d.online || ((d.state || {}).on !== false && ((this.registry.fx && this.registry.fx.current(id)) || (d.state || {}).effect) === t.effect); // (one the hub itself plays isn't in what the light says)
    return this._look(id) === t.look && !(d.online && (d.state || {}).on === false && Date.now() - t.at > GRACE_MS);
  }
  gone(id) {
    for (const r of this.on().slice()) {
      if (!r.told[id] || this.busy.has(r.id) || this.fresh.has(r.id) || this._mine(r, id)) continue;
      delete r.told[id]; if (Object.keys(r.told).length) this._saved(); else this._drop(r.id);
    }
  }
  // Somebody asked for it: every light of it comes on.
  async play(id, now) {
    const time = inside(this.get(id).at, now); if (time) this.get(id).ran = time.key; // within its hours: it stops at the end of them, and once stopped by hand it doesn't start again
    const p = this.get(id), db = this.store.load(), lights = p.devices.concat(p.follow || []).filter((x) => this.registry.get(x)); if (!lights.length) throw new Error('None of its lights are in the hub any more');
    const missed = {}; for (const r of this.on().slice()) { Object.assign(missed, Object.fromEntries(Object.entries(r.missed || {}).filter(([x]) => r.told[x] && lights.includes(x)))); if (r.id !== id) { lights.forEach((x) => delete r.told[x]); if (Object.keys(r.told).length) continue; } db.lightListsOn = this.on().filter((x) => x !== r); }
    const r = { id, order: [], i: -1, now: 0, next: 0, told: {}, missed, until: (time && time.until) || 0 }; this.on().push(r); this.fresh.delete(id);
    const failed = await this._go(p, r, lights); if (!Object.keys(r.told).length) { this._drop(id); throw new Error(failed[0] || 'None of its lights can play these'); }
    return { name: p.name, failed };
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
        const led = new Set(todo.map((x) => x[1]).filter(mirror.is)), plays = (id) => this.registry.fx && this.registry.fx.current(id); // the Nanoleafs that strips go along with
        // They change at the same moment: the ones that are slow to answer (Tapo) are told first, and the others when those have it, or after a second or so.
        const leads = (id) => !!((this.registry.adapters || {})[(this.registry.get(id) || {}).adapter] || {}).leads, first = todo.filter(([id]) => leads(id)), has = {}, all = Promise.all(first.map(([id]) => new Promise((ok) => { has[id] = ok; })));
        let late; const ready = first.length && first.length < todo.length ? Promise.race([all, new Promise((ok) => { late = setTimeout(ok, LEAD_MS); })]).then(() => clearTimeout(late)) : null;
        await Promise.all(todo.map(async ([id, effect]) => {
          if (led.has(effect) && r.told[id] && plays(id) === effect) { r.told[id].at = Date.now(); if (has[id]) has[id](); return; } // (it goes along already: from effect to effect by itself, without a break)
          try { if (ready && !has[id]) await ready; await by('the playlist “' + p.name + '”', () => this.registry.action(id, 'effect', effect, { shown: has[id], led: led.has('with:' + id) })); r.told[id] = { look: this._look(id), effect, at: Date.now() }; }
          catch (e) { failed.push((this.registry.get(id) || {}).name + ': ' + e.message); if (r.told[id]) r.told[id].look = this._look(id); }
          if (has[id]) has[id]();
        }));
        break;
      }
      if (r.next <= Date.now()) r.next = Date.now() + p.seconds * 1000;
    } finally { this.busy.delete(r.id); }
    this.fresh.delete(r.id); this._saved(); return failed;
  }
  // Its time is over: the lights that still play it are for the schedule that is going now, or else they go off.
  async finish(p, r, now) {
    await this._still(r); const ids = Object.keys(r.told); this._drop(r.id); if (now - r.until > 2 * 3600000 || !ids.length) return; // (the hub was off for hours: too late to do anything about it)
    const taken = this.handBack ? await this.handBack(ids, new Date(now)) : []; taken.push(...await this._back(r, taken)); // (or to one that came by meanwhile and has no end)
    await Promise.all(ids.filter((id) => !taken.includes(id)).map((id) => by('the end of the playlist “' + p.name + '”', () => this.registry.action(id, 'power', false)).catch((e) => console.warn('[playlist] ' + id + ': ' + e.message))));
  }
  async tick(when) {
    const now = when || Date.now();
    for (const p of this.all().slice()) {
      const time = inside(p.at, new Date(now)); if (!time || p.ran === time.key || this.turn.has(p.id)) continue;
      const r = this.run(p.id); p.ran = time.key; if (r) { r.until = time.until; this._saved(); continue; } // it plays already: from now on it keeps to its hours
      this.turn.add(p.id); try { await by('the playlist “' + p.name + '”', () => this.play(p.id, new Date(now))); } catch (e) { console.warn('[playlist] ' + p.name + ': ' + e.message); } finally { this.turn.delete(p.id); }
    }
    await Promise.all(this.on().slice().filter((r) => !this.turn.has(r.id)).map(async (r) => { this.turn.add(r.id); try { await this._turn(r, now); } finally { this.turn.delete(r.id); } })); // (one that takes long mustn't get a second turn meanwhile)
  }
  async _turn(r, now) {
    const p = this.all().find((x) => x.id === r.id); if (!p) return this._drop(r.id);
    if (this.busy.has(r.id)) return; if (r.until && now >= r.until) return this.finish(p, r, now); if (Date.now() < r.next) return;
    // Just started again, after an update: first every light of it is found and plays on (server.js: Fx.restore, after 8 s), so they go on together.
    const up = Date.now() - (this.born || 0); if (this.fresh.has(r.id) && (up < 12000 || (up < 40000 && Object.keys(r.told).some((id) => !(this.registry.get(id) || {}).online)))) return;
    const lights = await this._still(r); if (!Object.keys(r.told).length) return this._drop(r.id);
    if (lights.length && this.on().includes(r)) await this._go(p, r, lights);
  }
}
module.exports = { LightLists, inside };
