'use strict';
// Effects the hub plays itself on any colour light (Tapo, Nanoleaf, WiZ, Hue…), so every light has
// the same set to pick from, and they work in scenes and schedules. "Mirror Christmas tree" copies the
// colours the Twinkly tree is playing (see core/tree.js).

const store = require('./store');
const { HUB } = require('./palette');
const { hsvToRgb, rgbToHex, hexToRgb } = require('./color');

const hsv = (h, s, v) => { const c = hsvToRgb(((h % 360) + 360) % 360, Math.max(0, Math.min(1, s)), v == null ? 1 : v); return rgbToHex(c.r, c.g, c.b); };
const mix = (a, b, t) => { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.r + (y.r - x.r) * t, x.g + (y.g - x.g) * t, x.b + (y.b - x.b) * t); };
const r = Math.random;
function palette(list, secs) { // slow crossfade through a list of colours
  return (t) => { const p = (t / secs) % list.length, i = Math.floor(p), f = p - i; return mix(list[i], list[(i + 1) % list.length], f < 0.7 ? f / 0.7 : 1); };
}

// Christmas glow: the hue at so many seconds, round and round. Always moving a little; quickly over the yellow in between, which looks cream on a strip.
const NOEL = [[0, -8], [3, 14], [4.5, 105], [7, 128], [9, 105], [10.5, 14], [12, -8]];
function along(list, t) {
  t %= list[list.length - 1][0];
  const i = list.findIndex((p) => t < p[0]), a = list[i - 1], b = list[i];
  return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
}

// Each effect: (seconds since start, per-light random offset) -> colour
const EFFECTS = {
  christmas: { name: 'Christmas', make: () => palette(['#ff0000', '#00c800', '#ffb000', '#ffffff', '#00c800', '#ff0000'], 4) },
  noel: { name: 'Christmas glow (slow)', make: (o) => (t) => hsv(along(NOEL, t + o * 3), 1) },
  // For the strips beside the Nanoleaf's "Christmas Planets", "Candy Canes", "Christmas Bulbs" and "Snowfall".
  planets: { name: 'Christmas planets', make: (o) => { const f = palette(HUB.planets, 6); return (t) => f(t + o * 4); } },
  candy: { name: 'Candy canes', make: (o) => { const f = palette(HUB.candy, 8); return (t) => f(t + o * 2); } },
  bulbs: { name: 'Christmas bulbs (hops)', make: (o) => (t) => HUB.bulbs[Math.floor(t / 3 + o) % 3] },
  snow: { name: 'Snow and ice', make: (o) => (t) => hsv(214 + 8 * Math.sin(t / 9 + o), 0.62 + 0.38 * Math.sin(t / 5 + o * 2)) },
  fireplace: { name: 'Fireplace', make: () => () => hsv(8 + r() * 28, 0.85 + r() * 0.15) },
  candle: { name: 'Candle', make: () => () => hsv(32 + r() * 8, 0.75 + r() * 0.2) },
  aurora: { name: 'Aurora', make: (o) => (t) => hsv(150 + 90 * Math.sin(t / 7 + o) + 40 * Math.sin(t / 3 + o * 2), 0.8) },
  ocean: { name: 'Ocean', make: (o) => (t) => hsv(200 + 30 * Math.sin(t / 4 + o), 0.85 - 0.15 * Math.sin(t / 3 + o)) },
  sunset: { name: 'Sunset', make: (o) => (t) => hsv(18 + 22 * (1 + Math.sin(t / 6 + o)) + (Math.sin(t / 15 + o) > 0.6 ? 300 : 0), 0.9) },
  rainbow: { name: 'Rainbow', make: (o) => (t) => hsv(t * 20 + o * 57, 1) },
  party: { name: 'Party', make: () => () => hsv(Math.floor(r() * 12) * 30, 1) },
  twinkle: { name: 'Twinkle', make: () => () => (r() < 0.3 ? hsv(r() * 360, 0.35) : hsv(40, 0.45 + r() * 0.2)) },
  tree: { name: 'Mirror Christmas tree', tree: true },
};
const LIST = Object.keys(EFFECTS).map((k) => ({ id: 'fx:' + k, name: EFFECTS[k].name, colors: HUB[k] }));

class Fx {
  constructor(registry, tree) {
    this.registry = registry;
    this.tree = tree;
    this.running = new Map(); // device id -> { key, fn, t0, last, sent }
    this.timer = null;
  }

  // Copying the tree is only offered while there is a tree.
  list() { return this.registry.get('twinkly-tree') ? LIST : LIST.filter((x) => x.id !== 'fx:tree'); }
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
    const x = { key, fn: def.tree ? null : def.make(r() * 6.28), t0: Date.now(), last: null, sent: null, fails: 0 };
    this.running.set(id, x);
    this._mirror();
    this._kick();
    if (!noSave) this._save();
    return x.sent; // the first colour: fails when the light refuses it
  }

  // The tree is only watched while a light copies it.
  _mirror() {
    const on = [...this.running.values()].some((x) => x.key === 'tree');
    if (this.tree && on !== !!this.mirroring) { this.mirroring = on; this.tree.need(on); }
  }

  // Resolves once a colour that was already on its way has landed, so it can't come in over whatever is set next.
  async stop(id) {
    const x = this.running.get(id);
    if (!x) return;
    this.running.delete(id);
    this._mirror();
    if (!this.running.size) { clearInterval(this.timer); this.timer = null; }
    this._save();
    if (x.sent) await x.sent.catch(() => {});
  }

  // After a restart (the hub updates itself often) carry on with the effects that were playing.
  restore() {
    const m = store.load().settings.fxRunning || {};
    for (const id of Object.keys(m)) {
      const dev = this.registry.get(id);
      if (!dev || !EFFECTS[m[id]]) continue;
      if (dev._plain === undefined) dev._plain = true; // it had a colour from the hub until just now: a strip told to stop its own effect first goes dark for a moment
      this.start(id, 'fx:' + m[id], true);
    }
  }

  _kick() { if (!this.timer && this.running.size) { this.timer = setInterval(() => this._tick(), 1500); } this._tick(); }

  _tick() {
    const now = Date.now();
    for (const [id, x] of this.running) {
      if (x.sent) continue;
      const dev = this.registry.get(id);
      if (!dev) { this.running.delete(id); continue; }
      let hex;
      try { hex = x.fn ? x.fn((now - x.t0) / 1000) : (this.tree ? this.tree.colorNow() : null); } catch (e) { hex = null; }
      if (!hex || hex === x.last) continue;
      x.last = hex;
      x.sent = this.registry.send(id, 'color', hex).then(() => { x.fails = 0; }, (e) => { x.last = null; if (++x.fails === 3) console.warn('[fx] ' + (dev.name || id) + ' is not taking colours: ' + e.message); throw e; });
      const done = () => { x.sent = null; };
      x.sent.then(done, done);
    }
  }
}

module.exports = { Fx, EFFECTS, LIST };
