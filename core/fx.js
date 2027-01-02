'use strict';
// Effects the hub plays itself on any colour light (Tapo, Nanoleaf, WiZ, Hue…), so every light has
// the same set to pick from, and they work in scenes and schedules. "Mirror Christmas tree" copies the
// colours the Twinkly tree is playing (see core/tree.js).

const store = require('./store');
const { HUB } = require('./palette');
const { hsvToRgb, rgbToHex, hexToRgb, rgbToHsv } = require('./color');
const strip = require('../adapters/tapo-effects');
const myfx = require('./myfx'), mirror = require('./mirror'), effects = require('../public/effects.js'), tempo = require('./tempo');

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

// Each effect: (seconds since start, how many colours before) -> colour, with a random offset per light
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
  sunset: { name: 'Sunset', make: (o) => (t) => hsv(8 + 14 * (1 + Math.sin(t / 11 + o)), 1) },
  rainbow: { name: 'Rainbow', make: (o) => (t) => hsv(t * 20 + o * 57, 1) },
  party: { name: 'Party', make: () => () => hsv(Math.floor(r() * 12) * 30, 1) },
  twinkle: { name: 'Twinkle', make: () => () => (r() < 0.3 ? hsv(r() * 360, 0.35) : hsv(40, 0.45 + r() * 0.2)) },
  tree: { name: 'Mirror Christmas tree', tree: true },
};
const ABOUT = { christmas: ['Christmas', 'Red, green, gold and white'], noel: ['Christmas', 'Slowly from red to green by way of gold'], planets: ['Christmas', 'The colours of the planets on the wall'], candy: ['Christmas', 'Red and white in turn'], bulbs: ['Christmas', 'Hops from one colour to the next'], snow: ['Christmas', 'Cold blue and white, slowly'], tree: ['Christmas', 'The colours the tree is playing'],
  fireplace: ['Calm', 'Orange and red, always moving'], candle: ['Calm', 'A small warm flame'], twinkle: ['Calm', 'Warm light that glints now and then'], sunset: ['Calm', 'Red into orange and back, slowly'], aurora: ['Nature', 'Green and violet, drifting'], ocean: ['Nature', 'Deep blues, rolling slowly'], rainbow: ['Lively', 'Every colour in turn'], party: ['Party', 'Another colour every moment'] };
for (const k of Object.keys(ABOUT)) Object.assign(EFFECTS[k], { mood: ABOUT[k][0], about: ABOUT[k][1] });
// Made with a movement (public/effects.js), so the Lab can open them too and make something else of them.
const made = (mood, name, about, move, colors, speed, since) => { const mine = { for: 'strip', move, colors, speed }; return { mood, name, about, mine, since: since || '2026-12-26', every: effects.single(mine).every, make: () => effects.single(mine).at }; };
Object.assign(EFFECTS, {
  sandman: made('Calm', 'Sandman', 'Dim ember colours, going down slowly. Good for falling asleep', 'dusk', ['#ff5a00', '#c81e00', '#780a14'], 1),
  clouds: made('Calm', 'Passing clouds', 'Warm light, and now and then a cloud goes by', 'cloudy', ['#ffa03c', '#ff821e'], 2),
  tide: made('Calm', 'Slow tide', 'Blue and turquoise, coming and going', 'tide', ['#0032ff', '#00c8c8'], 1),
  velvet: made('Calm', 'Velvet', 'Orange, raspberry and purple, very slowly', 'fade', ['#ff5000', '#ff0064', '#7800dc'], 0),
  lull: made('Calm', 'Lullaby', 'Violet and blue, one long breath at a time', 'tide', ['#5a28ff', '#1e3cff', '#a028ff'], 0, '2026-12-27'),
  hearth: made('Calm', 'Last embers', 'Red and orange, glowing up and sinking away', 'tide', ['#ff3200', '#c81400', '#ff5a00'], 1, '2026-12-27'),
  dusky: made('Calm', 'Evening sky', 'Orange, rose and violet, melting very slowly', 'fade', ['#ff6400', '#ff1e50', '#a01eff'], -1, '2026-12-27'),
  forest: made('Calm', 'Forest', 'Moss and pine green, coming and going', 'tide', ['#14b428', '#00a050', '#50be00'], 0, '2026-12-27'),
  moon: made('Calm', 'Moonlight', 'Deep blue that brightens and fades like the moon behind clouds', 'cloudy', ['#0a3cff', '#3c28ff'], 1, '2026-12-27'),
  sunrise: made('Nature', 'Slow sunrise', 'From deep red to bright gold', 'dawn', ['#780a00', '#ff3c00', '#ff9614'], 2),
  lighthouse: made('Nature', 'Lighthouse', 'Dark, and then a slow bright sweep comes by', 'beacon', ['#ffa028', '#1e78ff'], 5),
  thunder: made('Nature', 'Thunderstorm', 'Dark blue, and sudden flashes', 'storm', ['#0a1e8c', '#dce6ff', '#ffffff'], 5),
  lava: made('Nature', 'Lava', 'Red and orange, glowing up and down', 'breathe', ['#ff1e00', '#ff6400', '#c80a00'], 3),
  tv: made('Lively', 'Somebody\'s home', 'Flickers like a TV in a dark room, for when nobody is home', 'tele', ['#2850ff', '#ffffff', '#ff8c28', '#28a0ff'], 5),
  heart: made('Lively', 'Heartbeat', 'Two beats and a rest', 'heart', ['#ff0028'], 5),
  waltz: made('Lively', 'Vienna waltz', 'One strong beat and two soft ones', 'waltz', ['#ffaa00', '#ff0050', '#7800ff'], 5),
  steps: made('Lively', 'Step by step', 'Climbs up in steps: green, gold, red', 'stairs', ['#00dc3c', '#ffb400', '#ff1e00'], 6),
  goal: made('Party', 'Goal!', 'Green and gold, back and forth', 'siren', ['#00c83c', '#ffb400'], 6),
  police: made('Party', 'Blue lights', 'Red and blue in turn, like an emergency', 'siren', ['#ff0000', '#0028ff'], 5),
  disco: made('Party', 'Disco', 'Any party colour next, bright or dark', 'mix', ['#ff0096', '#00c8ff', '#ffc800', '#7800ff', '#00e664'], 8),
  popart: made('Party', 'Pop art', 'Strong colours, one hop at a time', 'jump', ['#ff0078', '#ffdc00', '#00b4ff', '#ff5000'], 6),
  santa: made('Christmas', 'Santa\'s coat', 'Red, breathing slowly, and a little gold', 'breathe', ['#ff0000', '#ff0000', '#ffa014'], 3),
  starlight: made('Christmas', 'Star of gold', 'Gold that sparkles', 'sparkle', ['#ff9600', '#ffaa28'], 4),
  fizz: made('New Year', 'Gold fizz', 'Gold that sparkles quickly', 'sparkle', ['#ffa01e', '#ff7800'], 7),
  midnight: made('New Year', 'Nearly midnight', 'Climbs up step by step, over and over', 'stairs', ['#ffb400', '#ff0050', '#00a0ff', '#8c32ff'], 8),
  fireworks: made('New Year', 'Fireworks', 'Dark, and then a burst of colour', 'flash', ['#ffb400', '#ff0050', '#00b4ff', '#8c32ff'], 5),
});
// Any effect the hub plays, by its full name: 'fx:ocean' above, or 'tapo:racers' made for the strips (adapters/tapo-effects.js), which has a
// brightness of its own at every moment. { every: ms from one colour to the next, make: (offset) -> how it goes }
function find(value) {
  if (myfx.is(value)) { // built by someone here; looked up at every colour, so a change to it shows at once
    if (!myfx.get(value)) return null;
    let was = null, how = null;
    const now = () => { const e = myfx.get(value); if (e !== was) { was = e; how = e && effects.single(e); } return how; };
    return { every: now().every, make: () => { const fn = (t, n) => { const h = now(); return h && h.at(t, n); }; fn.every = () => (now() || { every: 1500 }).every; return fn; } };
  }
  if (mirror.is(value)) return { every: 600, with: true, make: () => () => null }; // what a Nanoleaf shows (core/mirror.js)
  const m = /^(fx|tapo):([a-z]+)$/.exec(String(value));
  if (!m) return null;
  if (m[1] === 'fx') return Object.prototype.hasOwnProperty.call(EFFECTS, m[2]) ? Object.assign({ every: 1500 }, EFFECTS[m[2]]) : null;
  const p = Object.prototype.hasOwnProperty.call(strip.EFFECTS, m[2]) ? strip.player(m[2]) : null;
  return p && { every: p.every, make: () => (t, n) => { const c = p.at(t, n); return { color: hsv(c[0], c[1] / 100), level: Math.round(c[2]) }; } };
}
const full = (key) => (String(key).indexOf(':') < 0 ? 'fx:' + key : String(key)); // as saved: the hub's own simple ones without "fx:"
const LIST = Object.keys(EFFECTS).map((k) => ({ id: 'fx:' + k, name: EFFECTS[k].name, about: EFFECTS[k].about, colors: HUB[k] || (EFFECTS[k].mine || {}).colors }));
const of = (value) => { const m = /^fx:([a-z]+)$/.exec(String(value)); return m && Object.prototype.hasOwnProperty.call(EFFECTS, m[1]) ? EFFECTS[m[1]] : null; };

// For a light that takes its colours over the internet, a few a minute at most: slowly round through the colours of the effect, in small steps.
function soft(colors, secs) {
  const hs = colors.map((c) => { const x = hexToRgb(c); return rgbToHsv(x.r, x.g, x.b); });
  return (t) => {
    const p = t / secs, a = hs[Math.floor(p) % hs.length], b = hs[(Math.floor(p) + 1) % hs.length], f = p - Math.floor(p);
    const from = a.s < 0.15 ? b.h : a.h, to = b.s < 0.15 ? from : b.h; // (white has no hue of its own)
    return hsv(from + ((to - from + 540) % 360 - 180) * f, a.s + (b.s - a.s) * f);
  };
}

// Does an effect go by the clock alone (a slow rainbow), and not colour by colour or by chance?
function timed(def) {
  try {
    const fn = def.make(0), say = (t, n) => JSON.stringify(fn(t, n)), a = say(3.3, 0);
    return [0, 0, 1, 2, 5, 9, 14].every((n) => say(3.3, n) === a) && [9.1, 20.3, 47.7].some((t) => say(t, 0) !== a);
  } catch (e) { return false; }
}

class Fx {
  constructor(registry, tree) {
    this.registry = registry;
    this.tree = tree;
    this.running = new Map(); // device id -> { key, fn, every, t0, n, next, last, sent }
    this.timer = null;
  }

  // Copying the tree is only offered while there is a tree.
  list() { return this.registry.get('twinkly-tree') ? LIST : LIST.filter((x) => x.id !== 'fx:tree'); }
  isFx(v) { return !!find(v); }
  current(id) { const x = this.running.get(id); return x ? full(x.key) : null; }
  // How it goes on this light, for its tile (core/film.js): { row: when its run along the strip began }, or { one: the colour it has now }, one at a time. null: nothing sent yet
  shows(id) { const x = this.running.get(id); return !x || !x.shown ? null : x.shown.along ? { row: x.steps == null ? null : x.rowAt - x.steps * x.stepMs } : { one: x.shown.c, ms: x.shown.ms }; }

  _save() {
    const db = store.load();
    const m = {};
    for (const [id, x] of this.running) m[id] = x.key;
    db.settings.fxRunning = m;
    store.save();
  }

  // waits: nothing is sent until the light itself has said that it's on
  start(id, value, noSave, waits) {
    const key = String(value).replace(/^fx:/, ''), def = find(value);
    if (!def) throw new Error('Unknown effect');
    // Colours along a strip that the hub paints itself (adapters/tapo-along.js), looked up each time: it may be changed while it plays.
    const along = () => { const d = this.registry.get(id), a = d && this.registry.adapters && this.registry.adapters[d.adapter]; return a && a.paintsAlong ? a.paintsAlong(d, value) : null; };
    const x = { key, along, look: def.with ? mirror.follow(this.registry, id, value) : null, fn: def.tree ? null : def.make(r() * 6.28), every: def.every, least: 500, only: !def.tree && timed(def), t: 0, was: Date.now(), n: 0, next: 0, last: null, sent: null, fails: 0, waits: !!waits };
    if (x.only && !def.with) x.every = Math.min(x.every, 750); // (one that goes by the clock: twice as many colours, so each is half as far from the one before)
    const d = this.registry.get(id), a = (d && this.registry.adapters && this.registry.adapters[d.adapter]) || {};
    if (a.fxEvery && !def.with) {
      const colors = def.tree ? null : require('./palette').of(d, { effect: full(key) });
      x.every = x.least = a.fxEvery; x.over = a.takesOver && a.runs;
      if (colors && colors.length) { x.fn = soft(colors, 42); x.only = true; } else if (x.fn) x.fn.every = null;
    }
    this.running.set(id, x);
    this._mirror();
    this._kick();
    if (!noSave) this._save();
    if (x.look && x.sent) return x.sent.catch((e) => { if (!e.refused || this.running.get(id) !== x) throw e; x.sent = null; x.next = 0; this._tick(); return x.sent; }); // (no colours along it: one at a time, then)
    return x.sent; // the first colour: fails when the light refuses it
  }

  // What it plays was just changed (it's being built): the light gets it now, not with its next colour.
  nudge(id) { const x = this.running.get(id); if (!x) return; if (x.n) x.n--; x.next = 0; this._tick(); }

  // Its speed was just changed: no waiting for as long as before.
  retime(id) { const x = this.running.get(id); if (x && x.next) x.next = Math.min(x.next, Date.now() + this._gap(x, this.registry.get(id))); }
  // How long until its next colour. One that goes by the clock gets no fewer of them when it's slow, so it stays smooth.
  _gap(x, dev) {
    const every = x.fn && x.fn.every ? x.fn.every() : x.every, k = tempo.of(dev, full(x.key));
    return k === 1 || (k < 1 && x.only) ? every : Math.max(Math.min(every, x.least), every / k);
  }

  // "They should play what the effect actually shows on the hub" (2 January 2027): a light of one colour gets its colours one by one, many of them by chance, so its tile goes along with what is sent.
  _showed(id, x, c, now) {
    if (c.along) { x.shown = { along: true }; return; }
    const v = typeof c === 'string' ? 1 : Math.max(0, Math.min(100, c.level)) / 100, h = hexToRgb(typeof c === 'string' ? c : c.color), rgb = [h.r, h.g, h.b].map((n) => Math.round(n * v)), was = x.shown && x.shown.c;
    const gap = x.sentAt ? now - x.sentAt : 600, far = was ? Math.max(...rgb.map((n, i) => Math.abs(n - was[i]))) : 0; x.sentAt = now;
    x.shown = { c: rgb, ms: Math.round(Math.max(150, far > 110 ? Math.min(450, gap) : Math.min(2500, gap * 1.1))) }; // (a hop stays a hop)
    this.registry.emit && this.registry.emit('tint', { id, c: rgb, ms: x.shown.ms });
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
    if (!this.running.size) { clearInterval(this.timer); clearInterval(this.fast); this.timer = this.fast = null; }
    this._save();
    if (x.sent) await x.sent.catch(() => {});
  }

  // After a restart (the hub updates itself often) carry on with the effects that were playing.
  restore() {
    const m = store.load().settings.fxRunning || {};
    for (const id of Object.keys(m)) {
      const dev = this.registry.get(id);
      if (!dev || !find(full(m[id]))) continue;
      if (dev._plain === undefined) dev._plain = true; // it had a colour from the hub until just now: a strip told to stop its own effect first goes dark for a moment
      this.start(id, full(m[id]), true, true);
    }
  }

  // Ten times a second; and in step with a Nanoleaf forty times, so that a flash is there when it flashes.
  _kick() { if (!this.timer && this.running.size) { this.timer = setInterval(() => this._tick(), 100); } if (!this.fast && [...this.running.values()].some((x) => x.look)) { this.fast = setInterval(() => { if ([...this.running.values()].some((x) => x.look)) this._tick(true); else { clearInterval(this.fast); this.fast = null; } }, 25); } this._tick(); }

  _tick(quick) {
    const now = Date.now();
    for (const [id, x] of this.running) {
      if (quick && !x.look) continue;
      const dev = this.registry.get(id);
      x.t += (now - x.was) / 1000 * (dev ? tempo.of(dev, full(x.key)) : 1); x.was = now; // its own clock, as fast as was asked for
      if (x.sent || now < x.next) continue;
      if (!dev) { this.running.delete(id); continue; }
      if (dev.state && dev.state.on === false) { x.last = null; continue; } // switched off somewhere else: it waits until the light is on again
      if (x.waits && !(dev.online && dev.state && dev.state.on)) continue; x.waits = false; // (just after a start: a light that was off must not come on by a colour for an effect it had once)
      // It turns out the light can do this one itself (known once it has been read, after a restart).
      if (x.over && x.over(dev, full(x.key)) && this.registry.action) { x.over = null; this.registry.action(id, 'effect', full(x.key)).catch(() => {}); continue; }
      const row = x.look ? null : x.along();
      x.next = x.look ? 0 : now + (row ? row.every || 600 : this._gap(x, dev));
      if (row && row.step) { x.steps = (x.steps || 0) + (x.rowAt ? (now - x.rowAt) / row.step : 0); x.rowAt = now; x.stepMs = row.step; } // counted in steps, so it goes on from where it is when these get shorter
      let c;
      try { c = x.look ? x.look(now) : row ? { along: row(row.step ? x.steps * row.step / 1000 : x.t), of: full(x.key), fade: row.fade } : x.fn ? x.fn(x.t, x.n++) : (this.tree ? this.tree.colorNow() : null); } catch (e) { c = null; }
      if (!c) continue;
      const key = typeof c === 'string' ? c : c.along ? String(c.along) : c.color + c.level;
      if (key === x.last) continue;
      x.last = key;
      x.sent = this.registry.send(id, typeof c === 'string' ? 'color' : 'paint', c).then(() => { x.fails = 0; this._showed(id, x, c, now); if (x.look) x.look.took(Date.now() - now); }, (e) => { x.last = null; if (x.look) { x.look.lost(e); x.next = Date.now() + 1000; } if (++x.fails === 3) console.warn('[fx] ' + (dev.name || id) + ' is not taking colours: ' + e.message); throw e; });
      const done = () => { x.sent = null; };
      x.sent.then(done, done);
    }
  }
}

module.exports = { Fx, EFFECTS, LIST, find, full, of };
