'use strict';
// Effects the hub plays itself on any colour light (Tapo, Nanoleaf, WiZ, Hue…), so every light has
// the same set to pick from, and they work in scenes and schedules. "Mirror Christmas tree" copies the
// colours the Twinkly tree is playing (see core/tree.js).

const store = require('./store');
const { hsvToRgb, rgbToHex, hexToRgb } = require('./color');

const hsv = (h, s, v) => { const c = hsvToRgb(((h % 360) + 360) % 360, Math.max(0, Math.min(1, s)), v == null ? 1 : v); return rgbToHex(c.r, c.g, c.b); };
const mix = (a, b, t) => { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.r + (y.r - x.r) * t, x.g + (y.g - x.g) * t, x.b + (y.b - x.b) * t); };
const r = Math.random;
function palette(list, secs) { // slow crossfade through a list of colours
  return (t) => { const p = (t / secs) % list.length, i = Math.floor(p), f = p - i; return mix(list[i], list[(i + 1) % list.length], f < 0.7 ? f / 0.7 : 1); };
}

// Each effect: (seconds since start, per-light random offset) -> colour
const EFFECTS = {
  christmas: { name: 'Christmas', make: () => palette(['#ff0000', '#00c800', '#ffb000', '#ffffff', '#00c800', '#ff0000'], 4) },
  fireplace: { name: 'Fireplace', make: () => () => hsv(8 + r() * 28, 0.85 + r() * 0.15) },
  candle: { name: 'Candle', make: () => () => hsv(32 + r() * 8, 0.75 + r() * 0.2) },
  aurora: { name: 'Aurora', make: (o) => (t) => hsv(150 + 90 * Math.sin(t / 14 + o) + 40 * Math.sin(t / 5 + o * 2), 0.8) },
  ocean: { name: 'Ocean', make: (o) => (t) => hsv(200 + 30 * Math.sin(t / 8 + o), 0.85 - 0.15 * Math.sin(t / 5 + o)) },
  sunset: { name: 'Sunset', make: (o) => (t) => hsv(18 + 22 * (1 + Math.sin(t / 12 + o)) + (Math.sin(t / 30 + o) > 0.6 ? 300 : 0), 0.9) },
  rainbow: { name: 'Rainbow', make: (o) => (t) => hsv(t * 20 + o * 57, 1) },
  party: { name: 'Party', make: () => () => hsv(Math.floor(r() * 12) * 30, 1) },
  twinkle: { name: 'Twinkle', make: () => () => (r() < 0.3 ? hsv(r() * 360, 0.35) : hsv(40, 0.45 + r() * 0.2)) },
  tree: { name: 'Mirror Christmas tree', tree: true },
};
const LIST = Object.keys(EFFECTS).map((k) => ({ id: 'fx:' + k, name: EFFECTS[k].name }));

class Fx {
  constructor(registry, tree) {
    this.registry = registry;
    this.tree = tree;
    this.running = new Map(); // device id -> { key, fn, t0, last, busy }
    this.timer = null;
  }

  list() { return LIST; }
  isFx(v) { return /^fx:/.test(String(v)) && !!EFFECTS[String(v).slice(3)]; }
  current(id) { const x = this.running.get(id); return x ? 'fx:' + x.key : null; }

  _save() {
    const db = store.load();
    const m = {};
    for (const [id, x] of this.running) m[id] = x.key;
    db.settings.fxRunning = m;
    store.save();
  }

  start(id, value, noSave) {
    const key = String(value).slice(3), def = EFFECTS[key];
    if (!def) throw new Error('Unknown effect');
    this.running.set(id, { key, fn: def.tree ? null : def.make(r() * 6.28), t0: Date.now(), last: null, busy: false });
    if (def.tree && this.tree) this.tree.need(true);
    this._kick();
    if (!noSave) this._save();
  }

  stop(id) {
    if (!this.running.delete(id)) return;
    if (this.tree && ![...this.running.values()].some((x) => x.key === 'tree')) this.tree.need(false);
    if (!this.running.size) { clearInterval(this.timer); this.timer = null; }
    this._save();
  }

  // After a restart (the hub updates itself often) carry on with the effects that were playing.
  restore() {
    const m = store.load().settings.fxRunning || {};
    for (const id of Object.keys(m)) if (this.registry.get(id) && EFFECTS[m[id]]) this.start(id, 'fx:' + m[id], true);
  }

  _kick() { if (!this.timer && this.running.size) { this.timer = setInterval(() => this._tick(), 1500); this._tick(); } }

  _tick() {
    const now = Date.now();
    for (const [id, x] of this.running) {
      if (x.busy) continue;
      const dev = this.registry.get(id);
      if (!dev) { this.running.delete(id); continue; }
      let hex;
      try { hex = x.fn ? x.fn((now - x.t0) / 1000) : (this.tree ? this.tree.colorNow() : null); } catch (e) { hex = null; }
      if (!hex || hex === x.last) continue;
      x.busy = true; x.last = hex;
      this.registry.send(id, 'color', hex).catch(() => { x.last = null; }).then(() => { x.busy = false; });
    }
  }
}

module.exports = { Fx, EFFECTS, LIST };
