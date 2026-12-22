'use strict';
// Works out what colours the Christmas tree (Twinkly strings) is showing right now, so room lights can
// copy it. The tree's current movie is read once from the lead string (frames of LED colours), boiled down
// to one main colour per moment, and then played back on a clock. Nothing is sent to the tree except reads.

const { rgbToHsv, hsvToRgb, rgbToHex } = require('./color');

const STEP_MS = 900; // room lights change about once a second; faster only makes them stutter
const FALLBACK = ['#ff0000', '#00c800', '#ffb000', '#ffffff'];

// One main colour for a frame: the most common hue among the lit LEDs, full strength.
function frameColor(buf, off, leds, bpl) {
  const bins = new Array(12).fill(0), sum = bins.map(() => [0, 0, 0]);
  let lit = 0;
  for (let i = 0; i < leds; i++) {
    const p = off + i * bpl, R = buf[p], G = buf[p + 1], B = buf[p + 2];
    const { h, s, v } = rgbToHsv(R, G, B);
    if (v < 0.2) continue;
    lit++;
    const b = s < 0.25 ? 0 : 1 + Math.floor(h / 36) % 10; // bin 0 = whites, 1..10 = hues (bin 11 unused)
    const w = v * (0.3 + s);
    bins[b] += w; sum[b][0] += R * w; sum[b][1] += G * w; sum[b][2] += B * w;
  }
  if (!lit) return null;
  let best = 0;
  for (let b = 1; b < 12; b++) if (bins[b] > bins[best]) best = b;
  if (!bins[best]) return null;
  const R = sum[best][0] / bins[best], G = sum[best][1] / bins[best], B = sum[best][2] / bins[best];
  const { h, s } = rgbToHsv(R, G, B);
  const c = hsvToRgb(h, Math.min(1, s * 1.15), 1);
  return rgbToHex(c.r, c.g, c.b);
}

// buf = raw movie (frames x leds x bytes-per-led), delay = ms per frame. -> [{ c, ms }] steps of ~STEP_MS.
function buildSteps(buf, leds, delay) {
  for (const bpl of [3, 4]) {
    const size = leds * bpl;
    if (!size || buf.length % size) continue;
    const frames = buf.length / size;
    if (!frames) continue;
    const every = Math.max(1, Math.round(STEP_MS / Math.max(delay, 10)));
    const steps = [];
    for (let f = 0; f < frames; f += every) {
      const c = frameColor(buf, f * size, leds, bpl);
      steps.push({ c: c || '#000000', ms: Math.min(every, frames - f) * delay });
    }
    return steps;
  }
  return null;
}

// The colours in the whole movie, most used first (a tree often shows several at once): up to 5.
function moviePalette(buf, leds) {
  const bpl = [3, 4].find((b) => leds && buf.length && buf.length % (leds * b) === 0);
  if (!bpl) return null;
  const bins = new Map(), px = buf.length / bpl, step = Math.max(1, Math.floor(px / 20000)) | 1;
  let all = 0;
  for (let i = 0; i < px; i += step) {
    const p = i * bpl, { h, s, v } = rgbToHsv(buf[p], buf[p + 1], buf[p + 2]);
    if (v < 0.2) continue;
    const k = s < 0.25 ? -1 : Math.round(h / 30) % 12, x = bins.get(k) || { w: 0, r: 0, g: 0, b: 0 };
    x.w += v; x.r += buf[p]; x.g += buf[p + 1]; x.b += buf[p + 2]; all += v; bins.set(k, x);
  }
  const out = Array.from(bins.values()).sort((a, b) => b.w - a.w).filter((x) => x.w > all * 0.05).slice(0, 5).map((x) => {
    const m = 255 / Math.max(x.r, x.g, x.b); return rgbToHex(Math.round(x.r * m), Math.round(x.g * m), Math.round(x.b * m));
  });
  return out.length ? out : null;
}

class Tree {
  constructor(registry, adapters) {
    this.registry = registry;
    this.tw = adapters.twinkly;
    this.users = 0;
    this.timer = null;
    this.key = null; this.steps = null; this.t0 = 0; this.total = 0; this.solid = null; this.busy = false;
    this.fallbackT0 = Date.now();
    this.status = { source: 'idle', text: 'Not mirroring yet. Pick Mirror Christmas tree on a light.' };
  }

  // The first string of the combined "Christmas tree" device.
  strings() {
    const d = this.registry.get('twinkly-tree');
    const s = d && d.info && d.info.strings && d.info.strings[0];
    return s ? [{ id: s.id, ip: s.ip, port: s.port, info: { leds: s.leds }, config: {}, state: {} }] : [];
  }

  need(on) {
    this.users = Math.max(0, this.users + (on ? 1 : -1));
    if (this.users && !this.timer) { this.timer = setInterval(() => this.update(), 20000); this.update(); }
    if (!this.users) { clearInterval(this.timer); this.timer = null; this.key = null; }
  }

  async update() {
    if (this.busy) return;
    const lead = this.strings()[0];
    if (!lead || !this.tw || !this.tw.read) return;
    this.busy = true;
    const was = JSON.stringify([this.off, this.solid, this.palette]);
    try {
      const mode = (await this.tw.read(lead, '/led/mode')).mode;
      let key = mode;
      if (mode === 'movie' || mode === 'playlist') { const cur = await this.tw.read(lead, '/movies/current').catch(() => ({})); key = mode + ':' + cur.id + ':' + (cur.unique_id || ''); }
      this.mode = mode;
      if (key === this.key) return;
      this.key = key; this.steps = null; this.palette = null; this.solid = null;
      if (mode === 'off') { this.solid = null; this.off = true; this.status = { source: 'off', text: 'The tree is off, so the lights stay as they are.' }; return; }
      this.off = false;
      if (mode === 'color') { const c = await this.tw.read(lead, '/led/color'); this.solid = rgbToHex(c.red, c.green, c.blue); this.status = { source: 'solid', text: 'The tree is one solid colour; the lights copy it.' }; return; }
      if (mode === 'movie' || mode === 'playlist') {
        const cfg = await this.tw.read(lead, '/led/movie/config');
        const leds = Number(cfg.leds_number || (lead.info && lead.info.leds) || 0);
        const delay = Number(cfg.frame_delay) || 100;
        const raw = await this.tw.readRaw(lead, '/led/movie/full');
        const steps = buildSteps(raw, leds, delay);
        if (steps && steps.length) {
          this.palette = moviePalette(raw, leds);
          this.steps = steps; this.total = steps.reduce((a, s) => a + s.ms, 0); this.t0 = Date.now();
          this.status = { source: 'movie', text: 'Copying the tree\'s effect: ' + steps.length + ' colour changes over ' + Math.round(this.total / 1000) + ' seconds, read from the tree itself.' };
          return;
        }
        this.status = { source: 'fallback', text: 'Could not read the tree\'s colours (' + leds + ' lights, ' + raw.length + ' bytes). Playing a plain Christmas cycle instead.' };
        return;
      }
      this.status = mode === 'rt'
        ? { source: 'live', text: 'Another app is driving the tree live (real-time mode), so its colours can\'t be read. Playing a plain Christmas cycle instead.' }
        : { source: 'fallback', text: 'The tree is on a built-in effect (' + mode + ') whose colours can\'t be read. Choose a saved effect in the Twinkly app (they are movies) and the hub can copy it. Playing a plain Christmas cycle meanwhile.' };
    } catch (e) { this.status = { source: 'error', text: 'Could not read the tree: ' + String(e.message).slice(0, 80) + '. Keeping the last colours.' }; } finally {
      this.busy = false;
      // Screens showing the tree on a room photo need to hear about its new colours.
      const d = this.registry.get('twinkly-tree');
      if (d && this.registry.emit && JSON.stringify([this.off, this.solid, this.palette]) !== was) this.registry.emit('change', d);
    }
  }

  // What the room lights should show right now (null = leave them alone).
  colorNow() {
    if (this.off) return null;
    if (this.solid) return this.solid;
    if (this.steps) {
      let t = (Date.now() - this.t0) % this.total;
      for (const s of this.steps) { if (t < s.ms) return s.c; t -= s.ms; }
      return this.steps[0].c;
    }
    // No movie to read (a built-in effect, or the tree isn't reachable): a gentle Christmas cycle.
    return FALLBACK[Math.floor((Date.now() - this.fallbackT0) / 4000) % FALLBACK.length];
  }
}

module.exports = { Tree, buildSteps, moviePalette, frameColor };
