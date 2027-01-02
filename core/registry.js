'use strict';
// Keeps the list of devices, merges scan results, polls state, runs actions,
// and tells the dashboard about changes.

const EventEmitter = require('events');
const store = require('./store');
const palette = require('./palette');
const myfx = require('./myfx'), mirror = require('./mirror'), by = require('./bywhom'), tempo = require('./tempo');
const OWN_MS = Number(process.env.HUB_OWN_LOOK_MS) || 15000; const SEASON_MS = Number(process.env.HUB_SEASON_MS) || 60000; // for so long after the hub told a light something, what it says may still be on its way

const KIND_ORDER = ['light', 'plug', 'climate', 'fan', 'tv', 'speaker', 'camera', 'security', 'internet', 'bridge', 'unknown'];

class Registry extends EventEmitter {
  constructor(adapters) {
    super();
    this.adapters = adapters; // name -> adapter module
    this.devices = new Map(); // id -> device
    this.busy = new Set();
    this.running = new Map(); // id -> promise: that read has finished
    // Restore devices we've seen before so the dashboard is filled straight away.
    const saved = store.load().devices;
    for (const id of Object.keys(saved)) {
      const s = saved[id];
      if (!this.adapters[s.adapter]) continue;
      this.devices.set(id, this._fromSaved(id, s));
    }
  }

  _fromSaved(id, s) {
    return {
      id, adapter: s.adapter, kind: s.kind || 'unknown', ip: s.ip, port: s.port,
      name: s.name || s.defaultName || id, defaultName: s.defaultName || s.name,
      room: s.room || '', hidden: !!s.hidden, icon: s.icon || '', parentId: s.parentId || null,
      config: s.config || {}, info: s.info || {}, caps: s.caps || [],
      state: (this.adapters[s.adapter].restoreState && !s.parentId && this.adapters[s.adapter].restoreState()) || {},
      online: false, needs: s.needs || null, lastSeen: s.lastSeen || 0, error: null,
    };
  }

  _persist(dev) {
    const db = store.load();
    // Unknown devices are not saved: they're re-found on every scan.
    if (dev.adapter === 'unknown') return;
    db.devices[dev.id] = {
      adapter: dev.adapter, kind: dev.kind, ip: dev.ip, port: dev.port, name: dev.name,
      defaultName: dev.defaultName, room: dev.room, hidden: dev.hidden, icon: dev.icon || undefined, parentId: dev.parentId,
      config: dev.config, info: dev.info, caps: dev.caps, needs: dev.needs, lastSeen: dev.lastSeen,
    };
    store.save();
  }

  // Add or update a device from a scan. `found` = { id, adapter, kind, ip, name, ... }
  // Brands the hub leaves completely alone: not added, checked or controlled.
  _drop(id) {
    if (!this.devices.has(id)) return;
    this.devices.delete(id);
    delete store.load().devices[id];
    store.save();
    this.emit('remove', id);
  }

  // Kinds of device the hub leaves out (e.g. smart plugs).
  setOffKinds(kinds) {
    this.offKinds = new Set(kinds || []);
    for (const dev of this.list()) if (this.offKinds.has(dev.kind)) this._drop(dev.id);
  }

  setOff(names) {
    this.offBrands = new Set(names || []);
    for (const dev of this.list()) if (this.offBrands.has(dev.adapter)) this.action(dev.id, 'forget');
  }

  upsert(found) {
    if (!found || !found.id) return null;
    if (this.offBrands && this.offBrands.has(found.adapter)) return null;
    if (this.offKinds && this.offKinds.has(found.kind)) { this._drop(found.id); return null; }
    // The same device can be found two ways: by its own id (e.g. mDNS) or, as a fallback, by its address
    // ("nanoleaf-192168146"). Keep one: the real id wins, and keeps the pairing, name and room.
    const ipId = found.ip ? found.adapter + '-' + String(found.ip).replace(/[^0-9]/g, '') : null;
    if (ipId && found.id === ipId) {
      const twin = this.list().find((d) => d.adapter === found.adapter && d.ip === found.ip && d.id !== ipId && !d.parentId);
      if (twin) { this._drop(ipId); return twin; }
    } else if (ipId && this.devices.has(ipId) && !this.devices.has(found.id)) {
      const old = this.devices.get(ipId);
      this._drop(ipId);
      found = Object.assign({}, found, { config: Object.assign({}, old.config, found.config), room: found.room || old.room });
      if (old.name && old.name !== old.defaultName) found.name = found.name || old.name;
      this.upsert(found);
      const d = this.devices.get(found.id);
      if (d && old.name && old.name !== old.defaultName) d.name = old.name;
      if (d && old.room) d.room = old.room;
      if (d && old.icon) d.icon = old.icon;
      return d;
    }
    // An adapter whose ids come from the address (cameras) can recognise a device that has moved to a new one.
    const ad = this.adapters[found.adapter];
    if (ad && ad.recognise) {
      const same = ad.recognise(found, this.list().filter((d) => d.adapter === found.adapter));
      if (same.drop) this._drop(same.drop);
      found = same.found;
    }
    let dev = this.devices.get(found.id);
    const isNew = !dev;
    if (isNew) {
      dev = {
        id: found.id, adapter: found.adapter, kind: found.kind || 'unknown', ip: found.ip, port: found.port,
        name: found.name || found.id, defaultName: found.name || found.id, room: found.room || '',
        hidden: false, parentId: found.parentId || null, config: {}, info: {}, caps: [], state: {},
        online: true, needs: null, lastSeen: Date.now(), error: null,
      };
      this.devices.set(dev.id, dev);
    }
    const look = () => JSON.stringify([dev.ip, dev.port, dev.kind, dev.parentId, dev.name, dev.defaultName, dev.caps, dev.needs, dev.info, dev.config, dev.state, dev.online]), before = isNew ? '' : look();
    if (found.ip) dev.ip = found.ip; // devices can change IP; we follow by id (MAC / serial)
    if (found.port) dev.port = found.port;
    if (found.kind) dev.kind = found.kind;
    if (found.parentId) dev.parentId = found.parentId;
    const prevDefault = dev.defaultName;
    if (found.name) dev.defaultName = found.name;
    // Take a better name when it was only the brand before (e.g. "Nanoleaf" → "Nanoleaf Shapes"), unless renamed here.
    // Something inside an account (a Wi-Fi group, a cloud lamp) follows a new name given in that account.
    const label = String((this.adapters[found.adapter] || {}).label || found.adapter || '').toLowerCase();
    const generic = (n) => { n = String(n || '').toLowerCase(); return n === label || n === label + ' panels'; };
    if (found.name && (isNew || dev.name === dev.id || (found.parentId && dev.name === prevDefault) || (dev.name === prevDefault && generic(prevDefault) && !generic(found.name)))) dev.name = found.name;
    if (found.caps) dev.caps = found.caps;
    if (found.needs !== undefined) dev.needs = found.needs;
    if (found.info) dev.info = Object.assign({}, dev.info, found.info);
    // Something inside an account: what the account says now counts (an Arlo camera moved to another base station is reached another way).
    if (found.config) dev.config = found.parentId ? Object.assign({}, dev.config, found.config) : Object.assign({}, found.config, dev.config);
    if (found.state && (isNew || !found.guess)) dev.state = Object.assign({}, dev.state, found.state); // (guess: found again, but it can't tell how it is)
    dev.online = true;
    dev.lastSeen = Date.now();
    // What's inside a bridge or an account is found again at every round. Nothing new: nothing to write down or to redraw on the screens.
    if (look() === before && Date.now() - (dev._keptAt || 0) < 3600000) return dev;
    dev._keptAt = Date.now();
    this._persist(dev);
    this.emit('change', dev);
    return dev;
  }

  // After a scan: remove leftover copies nobody set up. An unpaired, unnamed device with no room that this scan
  // didn't find goes if another device of the same brand now answers at its address (the same thing under a new id),
  // or if it hasn't been seen for a day. Anything paired, renamed or put in a room is kept.
  pruneStale(foundIds) {
    const removed = [];
    const now = Date.now();
    const found = this.list().filter((d) => foundIds.has(d.id));
    for (const dev of this.list()) {
      if (foundIds.has(dev.id) || dev.parentId || dev.adapter === 'unknown') continue;
      const setUp = Object.keys(dev.config || {}).length || dev.room || (dev.name && dev.name !== dev.defaultName) || dev.hidden;
      if (setUp || dev.needs !== 'pair') continue;
      const twin = found.some((d) => d.adapter === dev.adapter && d.ip === dev.ip);
      if (twin || now - (dev.lastSeen || 0) > 24 * 3600000) { this._drop(dev.id); removed.push(dev.id); }
    }
    return removed;
  }

  get(id) { return this.devices.get(id); }

  list() {
    return Array.from(this.devices.values()).sort((a, b) =>
      (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)) || a.name.localeCompare(b.name));
  }

  // A TV with Google Cast built in answers twice: as itself (with a remote) and as a cast player (volume only). Resolves the TV's id
  // when this is that second copy, so it's only shown once. Matched by address, or by the same name in the same room (Wi-Fi and cable).
  // A Google speaker or display found two ways (by its own id and by its address) gets two ids: same address and port, or same name and
  // room. One is shown: the one that answers. A speaker group lives on another port, and stays.
  castTwin(dev) {
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''), group = (d) => /group/i.test((d.info && d.info.model) || '') || (d.port && d.port !== 8009);
    if (dev.adapter !== 'chromecast' || group(dev)) return null;
    const same = Array.from(this.devices.values()).filter((d) => d === dev || (d.adapter === 'chromecast' && !d.hidden && !group(d) &&
      ((d.ip && d.ip === dev.ip) || (norm(d.name) && norm(d.name) === norm(dev.name) && (!d.room || !dev.room || d.room === dev.room)))));
    const best = same.sort((a, b) => (b.online !== false) - (a.online !== false) || !!b.room - !!a.room || b.id.length - a.id.length || (a.id < b.id ? -1 : 1))[0];
    return best === dev ? null : best.id;
  }

  twinOf(dev) {
    const cast = this.castTwin(dev); if (cast) return cast;
    if (dev.adapter !== 'chromecast' || /google (home|nest)|home mini|nest (mini|audio|hub)/i.test((dev.info && dev.info.model) || '')) return null; // a Google speaker is never a TV's second copy, whatever it's called
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const tv = Array.from(this.devices.values()).find((d) => d.kind === 'tv' && d.adapter !== 'chromecast' && !d.hidden && !d.needs &&
      ((d.ip && d.ip === dev.ip) || (norm(d.name) && norm(d.name) === norm(dev.name) && (!d.room || !dev.room || d.room === dev.room))));
    return tv ? tv.id : null;
  }

  publicView(dev) {
    const twin = this.twinOf(dev);
    const adapter = this.adapters[dev.adapter] || {};
    let state = dev.state, caps = dev.caps;
    // Something cast to the TV: its second copy knows the title, so the TV's own tile shows it.
    if (dev.kind === 'tv' && state && state.on !== false) {
      const cast = Array.from(this.devices.values()).find((d) => d.online !== false && d.state && d.state.playing && d.state.nowPlaying && this.twinOf(d) === dev.id);
      if (cast) state = Object.assign({}, state, { playing: true, paused: false, nowPlaying: cast.state.nowPlaying });
    }
    // Every colour light also gets the hub's own effects (core/fx.js).
    if (this.fx && dev.kind === 'light' && (dev.caps || []).includes('color')) {
      caps = caps.includes('effects') ? caps : caps.concat('effects');
      state = Object.assign({}, state, { fxKind: myfx.kindOf(adapter, dev), effects: myfx.LIST(adapter, dev).concat(state.effects || [], this.fx.list()) });
      if (dev.adapter === 'tapo' && (dev.info || {}).strip) state.effects = require('../adapters/tapo-short').mark(state.effects, state.along);
      const cur = this.fx.current(dev.id);
      if (cur) { state.effect = cur; if (mirror.is(cur)) { state.effectName = mirror.nameOf(this, cur); state.step = mirror.stepOf(dev); } } else { if (adapter.since) state.since = adapter.since(dev); if (adapter.how) state.how = adapter.how(dev) || undefined; }
    }
    if (dev.kind === 'light' && state && state.on !== false && tempo.can(dev, state.effect, adapter, this.fx)) state = Object.assign({}, state, { tempo: tempo.at(dev, state.effect) });
    if (dev.kind === 'light' && state && (state.effect || state.palette || dev.adapter === 'twinkly')) state = Object.assign({}, state, { palette: mirror.is(state.effect) ? mirror.palette(this, state.effect) : palette.of(dev, state, this.tree) });
    return {
      id: dev.id, adapter: dev.adapter, brand: adapter.label || dev.adapter, kind: dev.kind, ip: dev.ip,
      name: dev.name, defaultName: dev.defaultName, room: dev.room, icon: dev.icon || '', hidden: dev.hidden || !!twin, twin: twin || undefined,
      parentId: dev.parentId, caps, state, online: dev.online, needs: dev.needs,
      changed: dev.kind === 'light' && dev.config && dev.config.lookLog || undefined,
      error: dev.error, info: dev.info, lastSeen: dev.lastSeen, help: adapter.help || null, fields: adapter.fields || null,
    };
  }

  // How fast the effect it plays goes (core/tempo.js).
  async _tempo(dev, value) {
    const adapter = this.adapters[dev.adapter] || {}, playing = this.fx && this.fx.current(dev.id), effect = playing || (dev.state || {}).effect;
    if (!tempo.can(dev, effect, adapter, this.fx)) throw new Error('Nothing with a speed is playing on ' + dev.name);
    const old = tempo.at(dev, effect), was = tempo.of(dev, effect), now = tempo.put(dev, effect, value);
    if (now !== old) {
      if (playing) this.fx.retime(dev.id);
      else try { await adapter.action(dev, 'tempo', { effect, was }, this.ctx(dev)); dev.online = true; dev.error = null; } catch (e) { tempo.put(dev, effect, old); this.emit('change', dev); throw new Error(friendlyError(e)); }
    }
    this._persist(dev); this.emit('change', dev);
    return { ok: true, tempo: now };
  }

  // What a light shows, and that in a word or two: [id, name]; null when it isn't known.
  _lookOf(dev, action, value) { // action, value: what it was just told
    const s = dev.state || {}, id = action === 'effect' ? value : (this.fx && this.fx.current(dev.id)) || s.effect;
    if (action === 'power' ? !value : !action && s.on === false) return ['off', 'Off'];
    if (action === 'color' || (!id && (s.color || s.white))) return ['colour', 'A colour'];
    if (!id) return null;
    if (id === myfx.TRY) return [id, 'An effect being made']; if (mirror.is(id)) return [id, mirror.nameOf(this, id)];
    const e = myfx.get(id) || (s.effects || []).concat(this.fx ? this.fx.list() : []).find((x) => x.id === id);
    return [String(id), e ? e.name : String(id).replace(/^Hub /, '')];
  }
  // Each time a light shows something else: what, when and by whom, for its own page. A look that changed "by itself" can be looked up there.
  _logLook(dev, who, action, value) {
    const look = dev.kind === 'light' && dev.config && this._lookOf(dev, action, value); if (!look) return false;
    if (this.season) this.season.seen(this, dev, look, action === 'color' ? value : null);
    const was = dev.config.lookNow, what = look[1]; if (was === look[0]) return false;
    dev.config.lookNow = look[0];
    const log = dev.config.lookLog || [], last = log[log.length - 1]; if (last && last.by === who && /^the playlist/.test(who)) log.pop(); // (a playlist changes all the time: only the newest of it, or nothing else could be found there)
    if (was || who) dev.config.lookLog = log.concat({ at: Date.now(), what, by: who || '' }).slice(-15);
    return true;
  }

  // Ask the adapter for fresh state. Bridges (Hue, Kasa strips) can return child devices.
  remove(id) {
    if (!this.devices.has(id)) return;
    this.devices.delete(id);
    delete store.load().devices[id];
    store.save();
    this.emit('remove', id);
  }

  async refresh(dev, force) {
    const adapter = this.adapters[dev.adapter];
    if (!adapter || !adapter.refresh) return;
    if (this.busy.has(dev.id)) return force && adapter.waits ? this.running.get(dev.id) : undefined;
    // Cloud accounts (eero, Arlo) are checked less often.
    if (adapter.minRefreshMs && !force && Date.now() - (dev._refreshedAt || 0) < adapter.minRefreshMs) return;
    if (!force && adapter.resting && adapter.resting(dev)) return;
    dev._refreshedAt = Date.now();
    if (dev.needs === 'pair' || dev.needs === 'credentials' || dev.needs === 'account') {
      // A saved "log in again" is re-checked when a login is still stored (it may only have been a hiccup).
      const stillLoggedIn = dev.needs === 'account' && adapter.isConnected && adapter.isConnected();
      // An account with a saved email and password can sign itself back in: it must keep getting its turn.
      const canSignIn = dev.needs === 'account' && adapter.canSignIn && adapter.canSignIn();
      if (!adapter.refreshWhileUnpaired && !stillLoggedIn && !canSignIn) return;
    }
    this.busy.add(dev.id);
    let done; this.running.set(dev.id, new Promise((r) => { done = r; }));
    const before = JSON.stringify([dev.state, dev.online, dev.needs, dev.error, dev.name]), shown = dev.online && dev.state ? { on: dev.state.on, color: dev.state.color, effect: dev.state.effect } : null;
    const oldDefault = dev.defaultName, lit = dev.kind === 'light' && dev.online && !!(dev.state || {}).on, toldAt = (this.lookAt || {})[dev.id];
    try {
      const children = await adapter.refresh(dev, this.ctx(dev));
      // Use the name set in the brand's own app, unless it was renamed here.
      if (dev.defaultName !== oldDefault && dev.name === oldDefault) dev.name = dev.defaultName;
      // It turned out to be a kind the hub leaves out (e.g. a plug, once logged in).
      if (this.offKinds && this.offKinds.has(dev.kind)) { this.busy.delete(dev.id); this._drop(dev.id); return; }
      dev.online = true;
      dev.error = null;
      dev._noReply = 0;
      dev.lastSeen = Date.now();
      if (Array.isArray(children)) {
        for (const c of children) this.upsert(c);
        if (adapter.pruneChildren) {
          const keep = new Set(children.map((c) => c.id));
          for (const d of this.list()) if (d.parentId === dev.id && !keep.has(d.id)) this.remove(d.id);
        }
      }
    } catch (e) {
      const error = friendlyError(e);
      dev._refreshedAt = 0; // asked again at the next round, also when it's normally asked less often
      // One missed answer doesn't make a light "not responding": it's asked once more first.
      if (dev.kind === 'light' && dev.online && error === NO_ANSWER && !dev._noReply) {
        dev._noReply = 1;
        dev._noReplyT = setTimeout(() => this.refresh(dev, true).catch(() => null), 2500); if (dev._noReplyT.unref) dev._noReplyT.unref();
      } else { dev.online = false; dev.error = error; }
    } finally {
      this.busy.delete(dev.id); this.running.delete(dev.id); done();
    }
    // A lamp reads back in-between values while it fades (or its old value just after a command). For a few seconds after a
    // brightness was set, keep showing what was asked for, and remember what the lamp really said.
    const w = dev._want;
    if (w && dev.state && dev.state.brightness != null) {
      dev._raw = dev.state.brightness;
      if (Date.now() < w.until && Math.abs(dev.state.brightness - w.value) > 3) dev.state = Object.assign({}, dev.state, { brightness: w.value });
    }
    if (lit && dev.online && dev.state && dev.state.on === false && (this.lookAt || {})[dev.id] === toldAt) this.emit('lightOff', dev.id, ''); // not by the hub
    // A Nanoleaf says what it plays. Something else than the hub asked for: picked in its own app, by a schedule there, or with the buttons or a touch on it.
    // Whatever the hub still wanted to do with it gives way to that.
    const settled = dev.online && !dev._noReply && !dev._handing && (this.lookAt || {})[dev.id] === toldAt && Date.now() - (toldAt || 0) > OWN_MS;
    if (adapter.tellsLook && settled) {
      const first = !dev.config.lookNow;
      if (this._logLook(dev, first ? '' : adapter.tellsLook)) { if (!first) (this.lookSeen = this.lookSeen || {})[dev.id] = (this.lookAt = this.lookAt || {})[dev.id] = Date.now(); this._persist(dev); } // (lookSeen: seen on the light, not told by the hub)
    }
    // A light that says exactly what it shows (Tapo) has another colour or effect, or came on, without the hub: written down for its page.
    if (adapter.outside && settled && shown && dev.kind === 'light' && !(this.fx && this.fx.current(dev.id))) {
      const s = dev.state || {}, h = require('./palette').hue, a = h(shown.color), b = h(s.color), came = !!s.on && shown.on === false, other = !!s.on && ((s.effect || null) !== (shown.effect || null) || (!s.effect && a != null && b != null && Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) > 20));
      if (came || other) {
        const e = s.effect && (s.effects || []).find((x) => x.id === s.effect), what = s.effect ? (e && e.name) || s.effectName || 'An effect' : require('./palette').colourName(s.color) || 'White';
        dev.config.lookNow = s.effect ? String(s.effect) : 'colour'; dev.config.lookLog = (dev.config.lookLog || []).concat({ at: Date.now(), what, by: adapter.outside(dev) }).slice(-15); this._persist(dev); console.log('[light] ' + dev.name + ' shows ' + what + ' by itself: ' + adapter.outside(dev));
      }
    }
    // It plays a Christmas look that nobody picked: its own memory, its app, or another hub. Back to the last other one.
    if (this.season && dev.kind === 'light' && settled && Date.now() - (dev._season || 0) > SEASON_MS && this.season.wrong(this, dev, this._lookOf(dev))) {
      dev._season = Date.now(); const to = this.season.instead(this, dev), go = () => this.action(dev.id, to[0], to[1]).catch(() => this.action(dev.id, 'color', '#ff9632')).catch((e) => console.warn('[season] ' + dev.name + ': ' + e.message));
      dev.config.lastFx = null; console.log('[season] ' + dev.name + ' plays a Christmas look nobody picked: ' + to[1]); setTimeout(() => by.by(this.season.WHY, go).then(() => { if (adapter.tidy) setTimeout(() => adapter.tidy(dev, (y) => require('./designs').moodOf(y) === 'Christmas').catch(() => {}), 20000).unref(); }), 0); // (and it doesn't keep the hub's own ones)
    }
    if (dev.online && !dev._noReply) this._remember(dev);
    for (const d of this.devices.values()) if (d.parentId === dev.id) this._remember(d);
    if (JSON.stringify([dev.state, dev.online, dev.needs, dev.error, dev.name]) !== before) {
      this._persist(dev);
      this.emit('change', dev);
    }
  }

  // How bright a light is while it's on, so that switching it on brings that back. Only a value seen twice in a row counts: not one read
  // halfway through a fade, and not the hub's own effects.
  _remember(dev) {
    const s = dev.state || {}, b = s.brightness;
    if (dev.kind !== 'light' || s.on !== true || !(b > 0) || (this.fx && this.fx.current(dev.id))) { dev._seenBright = null; return; }
    if (dev._want && Date.now() < dev._want.until) return;
    if (dev._seenBright === b && dev.config.lastBright !== b) { dev.config.lastBright = b; this._persist(dev); }
    dev._seenBright = b;
  }

  async refreshAll() {
    const devs = this.list().filter((d) => d.adapter !== 'unknown' && !d.parentId && !(this.offBrands && this.offBrands.has(d.adapter)));
    // A few at a time, not all at once: dozens of simultaneous requests every few seconds is a lot for a 2 GB tablet.
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(4, devs.length) }, async () => { while (i < devs.length) await this.refresh(devs[i++]).catch(() => {}); }));
  }

  // The TV a Fire Stick is plugged into: the one in its room. Without a room, the only TV that is showing something plugged in.
  tvOf(stick) {
    const tvs = Array.from(this.devices.values()).filter((d) => (d.adapter === 'lgtv' || d.adapter === 'samsungtv') && !d.hidden && !d.needs && d.online !== false && d.state && d.state.on);
    const same = tvs.filter((d) => stick.room && d.room === stick.room), near = same.length ? same : tvs.filter((d) => (!stick.room || !d.room) && d.state.input);
    return near.length > 1 ? near.find((d) => d.state.input) || null : near[0] || null;
  }

  // o.hub: played by the hub, also when the light could do it itself.
  async action(id, action, value, o) {
    const dev = this.devices.get(id);
    if (!dev) throw new Error('No such device');
    // A stick's sound comes out of its TV, and most sticks can't turn that up or down themselves: the TV does it.
    if (dev.adapter === 'firetv' && action === 'key' && /^(VolumeUp|VolumeDown|Mute)$/.test(value)) {
      const tv = this.tvOf(dev), key = tv && (tv.adapter === 'lgtv' ? value : { VolumeUp: 'KEY_VOLUP', VolumeDown: 'KEY_VOLDOWN', Mute: 'KEY_MUTE' }[value]);
      if (tv) return this.action(tv.id, 'key', key, o);
    }
    // Settings handled here for every device.
    if (action === 'rename') { dev.name = String(value || '').trim().slice(0, 40) || dev.defaultName; }
    else if (action === 'room') { dev.room = String(value || '').slice(0, 40); }
    else if (action === 'icon') { dev.icon = /^[a-z]{1,10}$/.test(String(value || '')) ? String(value) : ''; } // a name from public/art.js; empty = chosen by the hub
    else if (action === 'hide') { dev.hidden = !!value; }
    else if (action === 'tempo') return this._tempo(dev, value);
    else if (action === 'forget') {
      this.devices.delete(id);
      delete store.load().devices[id];
      store.save();
      this.emit('remove', id);
      return { ok: true };
    } else {
      const adapter = this.adapters[dev.adapter];
      if (!adapter || !adapter.action) throw new Error('This device can only be viewed');
      if (action === 'step') { if (dev.kind !== 'light') throw new Error('Only lights go along with others'); const r = mirror.step(dev, value); this._persist(dev); this.emit('change', dev); return { ok: true, step: r }; } // how it goes along with a Nanoleaf (core/mirror.js)
      if (action === 'color' || action === 'effect') dev._picked = Date.now();
      // Adapters only need to understand "power"; turn a toggle into on/off here.
      if (action === 'toggle') { action = 'power'; value = !dev.state.on; }
      // Christmas looks only in December, or when somebody picks one (core/season.js).
      const other = this.season && ['power', 'effect'].includes(action) && !(o && o.look) && this.season.guard(this, dev, action, value);
      if (other) { console.log('[season] ' + dev.name + ': ' + other[1] + ' instead of a Christmas look'); dev.config.lastFx = null; return by.by(by.who() ? by.who() + ' (not the Christmas look)' : this.season.WHY, () => this.action(id, other[0], other[1])); }
      let result; const upTo = (this.lookAt || {})[dev.id] || 0;
      if (['power', 'effect', 'color'].includes(action)) (this.lookAt = this.lookAt || {})[dev.id] = Math.max(Date.now(), (this.lookAt[dev.id] || 0) + 1); const told = ['power', 'effect', 'color'].includes(action) && this.lookAt[dev.id]; // when it was last told what to show (Automation._keep gives way to that)
      const wasOn = !!(dev.state && dev.state.on), still = () => !told || this.lookAt[dev.id] === told, off = () => (dev._offFor || 0) > (told || upTo); // still: nobody has told it something else since. off: it was switched off since
      if (action === 'power' && !value) { dev._offFor = told; clearTimeout(dev._wantT); dev._want = null; } // (checking a dimming must not bring it back on while it's being switched off)
      if (this.fx) {
        // One built here is painted on by Nanoleaf's own adapter, panel by panel; any other light gets its colours from the hub.
        if (action === 'effect' && this.fx.isFx(value) && !(myfx.is(value) && (myfx.get(value) || {}).for === 'panels' && myfx.kindOf(adapter, dev) === 'panels' && !(o && o.hub)) && !(adapter.runs && adapter.runs(dev, value) && !(o && o.hub))) {
          // The hub's own effects: switch the light on, then the hub drives its colours.
          try {
            await this.fx.stop(dev.id);
            await adapter.action(dev, 'power', true, this.ctx(dev));
            if (off()) return { ok: true }; // it stays off
            dev.state = Object.assign({}, dev.state, { on: true });
            await this.fx.start(dev.id, value);
            dev.config.lastFx = null; this._logLook(dev, by.who() || 'the hub', action, value);
          } catch (e) { this.fx.stop(dev.id); dev.error = friendlyError(e); this.emit('change', dev); throw new Error(dev.error); }
          dev.online = true; dev.error = null;
          this._persist(dev); this.emit('change', dev);
          return { ok: true, note: value === 'fx:tree' && this.tree && this.tree.off ? 'The Christmas tree is off. This light will copy it once it\'s on.' : undefined };
        }
        // Switched off while the hub plays an effect on it: that one starts again when it's switched on. Anything else picked since counts instead.
        if (action === 'power' && !value) dev.config.lastFx = this.fx.current(dev.id) || (wasOn ? null : dev.config.lastFx) || null;
        else if (action === 'color' || action === 'effect') dev.config.lastFx = null;
        if (action === 'color' || action === 'effect' || (action === 'power' && !value)) await this.fx.stop(dev.id);
      }
      try {
        result = await adapter.action(dev, action, value, Object.assign(this.ctx(dev), { shown: o && o.shown, led: !!(o && o.led) })); // led: others go along with it (core/mirror.js). shown: called when the light has the new colours, if that's before it's done
        dev.online = true;
        dev.error = null;
      } catch (e) {
        const near = action === 'effect' && e.refused && this.fx && ((adapter.runs && adapter.runs(dev, value) && value) || (adapter.hubEffect && adapter.hubEffect(value)));
        if (near) { console.warn('[fx] ' + dev.name + ' refused ' + value + ' (' + e.message + '), playing ' + near); return Object.assign(await this.action(id, 'effect', near, { hub: true }), { note: 'This light can\'t run that one itself, so the hub is playing a similar one.', why: e.message }); }
        dev.error = friendlyError(e);
        dev._refreshedAt = 0; // looked at again at the next round
        this.emit('change', dev);
        throw new Error(dev.error);
      }
      if (action === 'power') { clearTimeout(dev._wantT); dev._want = null; } // switched off just after dimming: checking the dimming must not bring it back on
      if (action === 'brightness' && Number(value) > 0) dev.config.lastBright = Math.round(Number(value));
      // Switched on: as bright as it was. Lamps that come on at another level are put right a moment later.
      if (action === 'power' && value && !wasOn && dev.kind === 'light' && (dev.caps || []).includes('brightness') && dev.config.lastBright > 0) {
        this._holdBrightness(dev, dev.config.lastBright, adapter);
        dev.state = Object.assign({}, dev.state, { brightness: dev.config.lastBright });
      }
      if (action === 'color' && dev.state) dev.state = Object.assign({}, dev.state, { on: true, color: String(value) });
      if (this.fx && action === 'power' && value && !wasOn && !(o && o.look) && this.fx.isFx(dev.config.lastFx) && !this.fx.current(dev.id)) {
        dev.state = Object.assign({}, dev.state, { on: true });
        const again = this.fx.start(dev.id, dev.config.lastFx);
        if (again) again.catch(() => {}); // the light is on either way; the next colour tries again
      }
      if (action === 'power' && !value && wasOn && still() && dev.kind === 'light') this.emit('lightOff', dev.id, require('./bywhom').who() || 'the hub');
      if (action === 'power') (this.switchedAt = this.switchedAt || {})[id] = Date.now(); // (a schedule trying again gives way to whoever came after it)
      // Pairing can add child devices (e.g. Hue lights).
      if (result && Array.isArray(result.children)) for (const c of result.children) this.upsert(c);
      if (result && result.removeChild) this.remove(result.removeChild);
      // Show the new value straight away; the real state is read back in the background afterwards,
      // so the screen (and a dragged brightness slider) never waits for a second round trip to the light.
      if (action === 'brightness' && value != null && !off()) this._holdBrightness(dev, Math.round(Number(value)), adapter);
      if (action === 'brightness' && value != null && dev.state && !off()) dev.state = Object.assign({}, dev.state, { on: true, brightness: Math.round(Number(value)) });
      else if (action === 'power' && dev.state && still()) dev.state = Object.assign({}, dev.state, { on: !!value });
      if (told && !(o && o.look) && this.lookAt[dev.id] === told) this._logLook(dev, by.who() || 'the hub', action, value); // (not when something else was asked for meanwhile)
      if (!(result && result.skipRefresh)) {
        const target = dev.parentId ? this.devices.get(dev.parentId) || dev : dev;
        // A child (e.g. a Hue light) gets its new state through its parent's refresh.
        // Once, after the last of them: a finger on a slider mustn't wait for the light to be read back in between.
        if (action === 'power') clearTimeout(dev._readT);
        const first = action === 'color' && !dev._seen; if (action === 'color') dev._seen = true; // a light just set up still has to tell its name
        if (action === 'brightness' || (action === 'color' && !first) || (result && result.refreshLater)) { clearTimeout(dev._readT); dev._readT = setTimeout(() => { this.refresh(target, true).then(() => this.emit('change', dev), () => {}); }, 400); }
        else await this.refresh(target, true);
      }
      this._persist(dev);
      this.emit('change', dev);
      return Object.assign({ ok: true }, result || {});
    }
    this._persist(dev);
    this.emit('change', dev);
    return { ok: true };
  }

  // Brightness that doesn't stick (a command dropped while another was fading): a few seconds after the last change, read the lamp
  // and send the value again, once, if it is somewhere else.
  _holdBrightness(dev, value, adapter) {
    dev._want = { value, until: Date.now() + 9000 };
    clearTimeout(dev._wantT);
    dev._wantT = setTimeout(async () => {
      try {
        const target = dev.parentId ? this.devices.get(dev.parentId) || dev : dev;
        await this.refresh(target, true);
        const w = dev._want;
        if (w && w.value === value && dev._raw != null && (dev.state || {}).on !== false && Math.abs(dev._raw - value) > 3) {
          await adapter.action(dev, 'brightness', value, this.ctx(dev));
          w.until = Date.now() + 5000;
        }
      } catch (e) { /* the next normal poll will show the truth */ }
      this.emit('change', dev);
    }, 2500);
    if (dev._wantT.unref) dev._wantT.unref();
  }

  // "All the lights on, white": the colour switches it on by itself. Switched on as well, it would first (or last!) show what it played before.
  colourTurnsOn(dev) { return !!(dev && (this.adapters[dev.adapter] || {}).colourTurnsOn); }
  // Was a colour or an effect asked for along with "on"? They can come in any order, so wait for a moment.
  async pickedToo(dev) { if (!this.colourTurnsOn(dev)) return false; await new Promise((r) => setTimeout(r, 40)); return Date.now() - (dev._picked || 0) < 3000; }

  // A quick command with no state refresh afterwards (used by effects that change colour every second).
  async send(id, action, value) {
    const dev = this.devices.get(id), adapter = dev && this.adapters[dev.adapter];
    if (!adapter || !adapter.action) throw new Error('No such device');
    // "paint" is a colour with its own brightness, 0-100 of how bright the light is set. Lights that can't do that get the colour, and nothing for a dark moment.
    if (action === 'paint' && !adapter.paints) { if (value.level < 12) return; action = 'color'; value = value.color; }
    await adapter.action(dev, action, value, this.ctx(dev));
    if (value && value.along) return; // different colours along it: no one colour to show
    const color = action === 'paint' ? value.color : value, now = Date.now();
    if (action !== 'color' && action !== 'paint') return void this.emit('change', dev);
    dev.state = Object.assign({}, dev.state, { on: true, color });
    if (now - (dev._shownAt || 0) > 1300) { dev._shownAt = now; this.emit('change', dev); } // a quick effect needn't be on every screen colour by colour
  }

  ctx(dev) {
    return {
      parent: dev.parentId ? this.devices.get(dev.parentId) : null,
      children: () => this.list().filter((d) => d.parentId === dev.id),
      all: () => this.list(), drop: (id) => this.remove(id),
      save: () => this._persist(dev),
    };
  }
}

const OWN_FAULT = 'The hub couldn\'t do that, so the light wasn\'t changed.', SAID_NO = 'It didn\'t take that just now. Try it once more.';
const NO_ANSWER = 'Not responding. Is it switched on?';
function friendlyError(e) {
  const m = (e && e.message) || String(e);
  // Something wrong in the hub itself, or a bare number from a light: nobody can do anything with that on the screen ("Maximum call stack size exceeded", "it said 400 or something", 2 January 2027). It's in the log.
  if (e instanceof RangeError || e instanceof TypeError || e instanceof ReferenceError || e instanceof SyntaxError) { console.error('[hub] ' + (e.stack || m).split('\n').slice(0, 4).join(' | ')); return OWN_FAULT; }
  if (/\bsaid [45]\d\d$/.test(m)) { console.warn('[hub] ' + m); return SAID_NO; }
  if (/ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|timeout|no reply|ETIMEDOUT|socket hang up/i.test(m)) {
    return NO_ANSWER;
  }
  return m.slice(0, 160);
}

module.exports = { Registry, friendlyError };
