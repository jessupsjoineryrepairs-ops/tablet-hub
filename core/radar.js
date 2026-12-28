'use strict';
// "Rain is coming": watches the rain radar, works out which way the rain is moving, and says so when it's heading for home.
// "If there's rain, like in Hamilton or Matamata, and it's actually heading towards us, can I get a notification?" (28 December 2026)
// The radar pictures are RainViewer's (free for personal use, with credit: https://www.rainviewer.com/api.html), which for New Zealand are
// MetService's radars: a new one every 10 minutes. Asked for as map tiles about 250 km wide, so they say no more than which region this is.

const EventEmitter = require('events');
const zlib = require('zlib');
const net = require('./net');
const store = require('./store');

const API = process.env.HUB_RADAR || (process.env.HUB_WU_API ? '' : 'https://api.rainviewer.com');
const ZOOM = 7, TILE = 256, HALF = 160, CELL = 2; // a map of 320 km round home, in squares of 2 km
const N = 2 * HALF / CELL;
const RAIN = 20, WINDOW = 95; // dBZ from which it's rain you'd notice (about half a millimetre an hour); how many minutes ahead it looks
// The colours of RainViewer's one colour scheme (Universal Blue): from how many dBZ.
const COLOURS = [[10, 0x88ddee], [15, 0x0099cc], [20, 0x0077aa], [25, 0x005588], [30, 0xffee00], [35, 0xffaa00], [40, 0xff7700], [45, 0xff4400], [50, 0xee0000], [55, 0x990000], [60, 0xffaaff], [65, 0xff77ff], [70, 0xff44ff], [75, 0xff00ff]];
const TOWNS = [['Hamilton', -37.787, 175.279], ['Matamata', -37.81, 175.773], ['Morrinsville', -37.657, 175.529], ['Cambridge', -37.888, 175.468], ['Te Aroha', -37.541, 175.711], ['Paeroa', -37.378, 175.671], ['Thames', -37.138, 175.54],
  ['Waihi', -37.392, 175.84], ['Katikati', -37.553, 175.916], ['Whangamatā', -37.21, 175.872], ['Whitianga', -36.833, 175.7], ['Tauranga', -37.687, 176.166], ['Mount Maunganui', -37.64, 176.185], ['Te Puke', -37.785, 176.325], ['Maketu', -37.76, 176.455],
  ['Whakatāne', -37.953, 176.99], ['Ōpōtiki', -38.005, 177.287], ['Rotorua', -38.137, 176.251], ['Tīrau', -37.978, 175.757], ['Putāruru', -38.05, 175.78], ['Tokoroa', -38.22, 175.871], ['Te Awamutu', -38.009, 175.326], ['Ōtorohanga', -38.184, 175.21], ['Te Kūiti', -38.334, 175.164],
  ['Raglan', -37.801, 174.871], ['Taupō', -38.686, 176.07], ['Murupara', -38.455, 176.705], ['Huntly', -37.56, 175.159], ['Pukekohe', -37.2, 174.901], ['Auckland', -36.85, 174.763]];

// A PNG picture -> { w, h, at(x, y): 0xRRGGBB, or -1 where it's see-through }. Only what map tiles use: not interlaced, 8 bits a channel or a palette.
function png(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a picture');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), depth = buf[24], type = buf[25], parts = []; let pal = null, clear = null;
  if (buf[28] || w > 1024 || h > 1024 || (type === 3 ? depth > 8 : depth !== 8)) throw new Error('A kind of picture it can\'t read');
  for (let i = 8; i + 8 <= buf.length;) {
    const n = buf.readUInt32BE(i), t = buf.toString('latin1', i + 4, i + 8), d = buf.subarray(i + 8, i + 8 + n); i += n + 12;
    if (t === 'PLTE') pal = d; else if (t === 'tRNS') clear = d; else if (t === 'IDAT') parts.push(d); else if (t === 'IEND') break;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], bpp = Math.max(1, ch * depth >> 3), line = Math.ceil(w * ch * depth / 8), raw = zlib.inflateSync(Buffer.concat(parts), { maxOutputLength: (line + 1) * h }), px = Buffer.alloc(line * h);
  if (raw.length < (line + 1) * h) throw new Error('Half a picture');
  for (let y = 0; y < h; y++) {
    const f = raw[y * (line + 1)], from = y * (line + 1) + 1, to = y * line;
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? px[to + x - bpp] : 0, b = y ? px[to + x - line] : 0, c = y && x >= bpp ? px[to + x - line - bpp] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      px[to + x] = raw[from + x] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0);
    }
  }
  const at = (x, y) => {
    const o = y * line;
    if (type === 3) { const k = (px[o + (x * depth >> 3)] >> (8 - depth - (x * depth & 7))) & ((1 << depth) - 1); return clear && k < clear.length && clear[k] < 128 ? -1 : (pal[k * 3] << 16) | (pal[k * 3 + 1] << 8) | pal[k * 3 + 2]; }
    const i = o + x * ch; if (type === 6 && px[i + 3] < 128 || type === 4 && px[i + 1] < 128) return -1;
    return type === 0 || type === 4 ? px[i] * 0x10101 : (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
  };
  return { w, h, at };
}
function dbz(c) { // the colour it's nearest to (dust-coloured is less than rain that reaches the ground)
  if (c < 0) return 0; const r = c >> 16, g = c >> 8 & 255, b = c & 255; let best = 0, far = Math.pow(r - 0xce, 2) + Math.pow(g - 0xc0, 2) + Math.pow(b - 0x87, 2);
  for (const [v, k] of COLOURS) { const d = Math.pow(r - (k >> 16), 2) + Math.pow(g - (k >> 8 & 255), 2) + Math.pow(b - (k & 255), 2); if (d < far) { far = d; best = v; } }
  return best;
}

// Where a place is on the map of the whole world, in dots.
const worldX = (lon) => (lon + 180) / 360 * TILE * Math.pow(2, ZOOM);
const worldY = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * TILE * Math.pow(2, ZOOM);
function kmDot(lat) { return 40075.017 * Math.cos(lat * Math.PI / 180) / (TILE * Math.pow(2, ZOOM)); }
// The tiles needed round a place.
function tiles(home) {
  const r = HALF / kmDot(home.lat), x = worldX(home.lon), y = worldY(home.lat), l = [];
  for (let i = Math.floor((x - r) / TILE); i <= Math.floor((x + r) / TILE); i++) for (let j = Math.floor((y - r) / TILE); j <= Math.floor((y + r) / TILE); j++) l.push([i, j]);
  return l;
}
// Tiles -> squares of 2 km with home in the middle (column east, row south): the dBZ there.
function grid(home, pics) { // pics: { 'x/y': png }
  const g = new Uint8Array(N * N), k = kmDot(home.lat), x0 = worldX(home.lon), y0 = worldY(home.lat);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const x = Math.floor(x0 + ((c + 0.5) * CELL - HALF) / k), y = Math.floor(y0 + ((r + 0.5) * CELL - HALF) / k), p = pics[Math.floor(x / TILE) + '/' + Math.floor(y / TILE)];
    if (p) g[r * N + c] = dbz(p.at(x % TILE, y % TILE));
  }
  return g;
}

// How far the rain moved from one picture to the next: { x, y } in km an hour (east, south), or null when it can't be told.
function motion(a, b, hours) {
  const most = Math.min(40, Math.ceil(110 * hours / CELL)), v = (z) => z < 15 ? 0 : z >= 45 ? 4 : z >= 30 ? 3 : z >= 20 ? 2 : 1, A = Uint8Array.from(a, v), B = Uint8Array.from(b, v), from = []; let sa = 0, sb = 0, best = null;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const k = r * N + c; if (A[k]) { from.push(r, c); sa += A[k] * A[k]; } sb += B[k] * B[k]; }
  if (from.length < 60 || sb < 60) return null; // hardly any rain about
  const step = Math.max(1, Math.floor(from.length / 2 / 1000)) * 2;
  const score = (dx, dy) => { let s = 0; for (let i = 0; i < from.length; i += step) { const r = from[i] + dy, c = from[i + 1] + dx; if (r >= 0 && c >= 0 && r < N && c < N) s += A[from[i] * N + from[i + 1]] * B[r * N + c]; } return s * step / 2; };
  const sc = {}; for (let dy = -most; dy <= most; dy++) for (let dx = -most; dx <= most; dx++) { const s = sc[dx + ',' + dy] = score(dx, dy); if (!best || s > best.s) best = { s, dx, dy }; }
  const like = best.s / Math.sqrt(sa * sb); if (like < 0.4 || Math.abs(best.dx) === most || Math.abs(best.dy) === most) return null;
  // Finer than a square: the top between the squares beside it.
  const top = (l, m, r) => { const d = l - 2 * m + r; return d < 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0; }, g = (x, y) => sc[(best.dx + x) + ',' + (best.dy + y)];
  return { x: (best.dx + top(g(-1, 0), best.s, g(1, 0))) * CELL / hours, y: (best.dy + top(g(0, -1), best.s, g(0, 1))) * CELL / hours, like };
}
// How wet it is round a spot (km east and south of home): the share of the squares within `wide` km that have rain, and the most dBZ in them.
function round(g, x, y, wide) {
  let wet = 0, all = 0, top = 0; const c0 = (x + HALF) / CELL - 0.5, r0 = (y + HALF) / CELL - 0.5, k = wide / CELL;
  for (let r = Math.ceil(r0 - k); r <= r0 + k; r++) for (let c = Math.ceil(c0 - k); c <= c0 + k; c++) {
    if (Math.pow(r - r0, 2) + Math.pow(c - c0, 2) > k * k || r < 0 || c < 0 || r >= N || c >= N) continue; all++; const v = g[r * N + c]; if (v >= RAIN) wet++; if (v > top) top = v;
  }
  return { share: all ? wet / all : 0, top };
}
function townNear(home, x, y) {
  let best = null; const k = Math.cos(home.lat * Math.PI / 180) * 111.32;
  for (const [name, lat, lon] of TOWNS) { const tx = (lon - home.lon) * k, ty = (home.lat - lat) * 110.95, d = Math.hypot(tx - x, ty - y); if (Math.hypot(tx, ty) > 12 && (!best || d < best.d)) best = { name, d }; } // (not the town home is in)
  return best && best.d <= 22 ? best.name : null;
}
const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
// The pictures [{ t, g }], oldest first -> { wet: raining at home now } and, when rain is on its way, coming: { mins, where, side, km, heavy, speed }.
function look(home, list) {
  const last = list[list.length - 1], out = { wet: false, coming: null }; if (!last) return out;
  let any = 0; for (const x of last.g) if (x >= 15) any++; out.about = Math.round(any / last.g.length * 1000) / 10; // how much of the map has rain, in %
  out.wet = round(last.g, 0, 0, 5).share >= 0.2;
  const moves = list.slice(-4, -1).map((p) => motion(p.g, last.g, (last.t - p.t) / 3600000)).filter(Boolean); if (moves.length < 2) return out;
  const mid = (k) => moves.map((m) => m[k]).sort((a, b) => a - b)[Math.floor((moves.length - 1) / 2)], v = { x: mid('x'), y: mid('y') }, speed = Math.hypot(v.x, v.y);
  if (moves.some((m) => Math.hypot(m.x - v.x, m.y - v.y) > Math.max(15, speed * 0.5))) return out; // they don't agree on which way it goes
  out.speed = Math.round(speed); out.move = { x: Math.round(v.x), y: Math.round(v.y) }; if (out.wet || speed < 6) return out;
  for (let m = 5; m <= WINDOW; m += 5) {
    const x = -v.x * m / 60, y = -v.y * m / 60, far = Math.hypot(x, y); if (far > HALF - 10) break;
    const w = round(last.g, x, y, 4 + far * 0.06); if (w.share < 0.3) continue; // the further off, the wider it looks: but then a good part of it must be rain
    // Rain is there only if it was there before too: not something that falls apart on the way.
    const before = list[list.length - 2], h = (last.t - before.t) / 3600000; if (round(before.g, x - v.x * h, y - v.y * h, 6 + far * 0.06).share < 0.2) continue;
    out.coming = { mins: m, km: Math.round(far), where: townNear(home, x, y), side: SIDES[Math.round(Math.atan2(x, -y) / Math.PI * 4 + 8) % 8], heavy: w.top >= 40, speed: Math.round(speed) }; break;
  }
  return out;
}
function words(c) { // short: the card has one line
  const m = c.mins < 15 ? 'in about 10 min' : c.mins >= 75 ? 'in over an hour' : c.mins >= 55 ? 'in about an hour' : 'in about ' + Math.round(c.mins / 10) * 10 + ' min';
  return { title: c.heavy ? 'Heavy rain is coming' : 'Rain is coming', text: (c.where ? 'Near ' + c.where : c.km + ' km ' + c.side) + ', here ' + m };
}

class RainWatch extends EventEmitter {
  constructor(place) { super(); this.place = place; this.list = []; this.said = 0; this.lost = 0; this.last = null; } // place(): { lat, lon } or null
  on_() { return store.load().settings.rainWatch !== false; }
  view() { return this.last; }
  // The card on the home page: it stays until it's swiped away, so what it says is kept right. { id, title, text, was: coming, here or over }
  card() { const c = store.load().rainCard; return c && Date.now() - c.id < 24 * 3600000 ? c : null; }
  keep(c) { store.load().rainCard = c; store.save(); }
  follow(l, now) {
    const c = store.load().rainCard; if (!c || c.was === 'over') return;
    let n = null;
    if (l.wet) n = { title: 'It\'s raining', text: 'The rain has got here', was: 'here' };
    else if (l.coming) n = Object.assign(words(l.coming), { was: 'coming' });
    else if (c.was === 'here') n = { title: 'The rain has passed', text: 'No more on its way here', was: 'over' };
    else if (++this.lost >= 3) n = { title: 'The rain missed us', text: 'It\'s no longer heading here', was: 'over' }; // three pictures running: one can be wrong
    if (l.wet || l.coming) this.lost = 0;
    if (n && (n.title !== c.title || n.text !== c.text)) { this.keep(Object.assign({}, c, n)); this.emit('card', this.card()); }
  }
  async frame(host, f, home) {
    const pics = {};
    await Promise.all(tiles(home).map(async ([x, y]) => {
      const r = await net.request('GET', host + f.path + '/' + TILE + '/' + ZOOM + '/' + x + '/' + y + '/2/0_0.png', { timeout: 20000, raw: true });
      if (r.status !== 200) throw new Error('The radar answered ' + r.status); pics[x + '/' + y] = png(r.body);
    }));
    return { t: f.time * 1000, g: grid(home, pics) };
  }
  // For the live rain map (public/rainmap.js): where the pictures of the last two hours are, and which way the rain goes (km an hour east and south).
  async map(now) {
    now = now || Date.now(); if (!API) throw new Error('No radar');
    if (!this.pics || now - this.pics.at > 60000) { const j = await net.getJson(API + '/public/weather-maps.json', { timeout: 15000 }); this.pics = { at: now, host: String(j.host || ''), frames: ((j.radar || {}).past || []).slice(-13).map((f) => ({ t: f.time * 1000, path: String(f.path) })).filter((f) => /^\/[\w/-]+$/.test(f.path)) }; }
    const l = this.last && now - this.last.at < 20 * 60000 ? this.last : {};
    return { host: /^https?:\/\/[\w.:-]+$/.test(this.pics.host) ? this.pics.host : '', frames: this.pics.frames, move: l.move || null, about: l.about == null ? null : l.about };
  }
  // The radar allows a hundred requests a minute for the whole house: at most 75 of them for the map, the rest wait their turn.
  async calm() {
    const l = this.asks = this.asks || []; for (;;) { const now = Date.now(); while (l.length && now - l[0] > 60000) l.shift(); if (l.length < 75) { l.push(now); return; } await new Promise((r) => setTimeout(r, 1000)); }
  }
  // Fetched before anybody looks, one after the other, so that the map can play at once: all of them after a start, then six squares every ten minutes.
  async warm() {
    if (this.warming || !API) return; this.warming = true;
    try { const m = await this.map(); for (const f of m.frames.slice().reverse()) for (const x of [62, 63]) for (const y of [38, 39, 40]) if (!(this.tiles && this.tiles.has(f.path + '/512/6/' + x + '/' + y))) { await this.tile(f.t, x, y); await new Promise((r) => setTimeout(r, 300)); } }
    catch (e) { /* at the next round */ } finally { this.warming = false; }
  }
  // One square of one of those pictures. Through the hub: every screen gets it from here, and the radar is asked for it once.
  async tile(t, x, y) {
    const m = await this.map(), f = m.frames.find((p) => p.t === t); if (!f || !m.host || !(x >= 60 && x <= 64 && y >= 37 && y <= 41)) return null;
    const had = this.tiles = this.tiles || new Map(), key = f.path + '/512/6/' + x + '/' + y; for (const k of had.keys()) if (!m.frames.some((p) => k.startsWith(p.path + '/'))) had.delete(k);
    if (!had.has(key)) { const go = this.calm().then(() => net.request('GET', m.host + key + '/2/0_0.png', { timeout: 20000, raw: true })).then((r) => { if (r.status !== 200 || r.body.length < 33 || r.body.readUInt32BE(0) !== 0x89504e47) throw new Error('The radar answered ' + r.status); return r.body; }); had.set(key, go); go.catch(() => had.delete(key)); }
    return had.get(key);
  }
  async check(now) {
    const home = this.place(); if (!API || !home || home.lat == null || !this.on_()) return null; now = now || Date.now();
    const key = home.lat + ',' + home.lon; if (this.key !== key) { this.key = key; this.list = []; }
    const j = await net.getJson(API + '/public/weather-maps.json', { timeout: 15000 }), past = ((j.radar || {}).past || []).slice(-4);
    if (!past.length || now - past[past.length - 1].time * 1000 > 35 * 60000) return null; // an old picture says nothing about now
    const list = []; let fresh = false;
    for (const f of past) { const had = this.list.find((x) => x.t === f.time * 1000); if (!had) fresh = true; list.push(had || await this.frame(j.host, f, home)); }
    this.list = list; if (!fresh) return this.last;
    const l = look(home, list), age = Math.round((now - list[list.length - 1].t) / 60000), was = this.last; // the picture is some minutes old: the rain has come nearer since
    if (l.coming) l.coming.mins = Math.max(5, l.coming.mins - age);
    this.last = Object.assign({ at: now }, l);
    // Once for each spell of rain. Far away it must be so in two pictures running; close by there's no time for that.
    const sure = l.coming && (l.coming.mins <= 35 || (was && was.coming && now - was.at < 25 * 60000));
    if (sure && now - this.said > 2 * 3600000 && (!this.wetAt || now - this.wetAt > 3600000)) { this.said = now; const c = words(l.coming); this.keep(Object.assign({ id: now, was: 'coming' }, c)); this.emit('coming', Object.assign({ id: now }, l.coming, c)); }
    else this.follow(l, now);
    if (l.wet) this.wetAt = now;
    return this.last;
  }
  start() { const go = () => this.check().then(() => { this.error = null; }, (e) => { this.error = e.message; }).then(() => this.warm()); clearInterval(this.timer); setTimeout(go, 40000).unref(); this.timer = setInterval(go, 5 * 60000); this.timer.unref(); }
}

module.exports = { RainWatch, png, dbz, motion, look, words, tiles, grid, townNear, N, CELL, HALF, TILE, ZOOM };
