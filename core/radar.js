'use strict';
// "Rain is coming": watches the rain radar, works out which way the rain is moving, and says so when it's heading for home.
// "If there's rain, like in Hamilton or Matamata, and it's actually heading towards us, can I get a notification?" (28 December 2026)
// The radar pictures are RainViewer's (free for personal use, with credit: https://www.rainviewer.com/api.html), which for New Zealand are
// MetService's radars. They have a time every 10 minutes, but what is on them is new only about once an hour (seen 29 December 2026: the same
// bytes from 10:20 to 11:10). So the repeats are left out, and the rain is moved on from the last real picture, the way it was going.
// Asked for as map tiles 625 km wide, so they say no more than which part of the country this is.

const EventEmitter = require('events');
const zlib = require('zlib');
const net = require('./net');
const store = require('./store');

const API = process.env.HUB_RADAR || (process.env.HUB_WU_API ? '' : 'https://api.rainviewer.com');
const ZOOM = 6, TILE = 512, HALF = 200, CELL = 2; // a map of 400 km round home, in squares of 2 km
const XS = [61, 62, 63], YS = [38, 39, 40, 41], KEEP = 3 * 3600000, OLD = 100 * 60000; // the tiles that show New Zealand; how long a picture is kept; from when it says nothing about now
const N = 2 * HALF / CELL;
const RAIN = 20, LIGHT = 15, SPIT = 8, WINDOW = 95; // dBZ from which it's rain you'd notice (about half a millimetre an hour); how many minutes ahead it looks
// The colours of RainViewer's one colour scheme (Universal Blue), one for each dBZ from 0 up, as in their own table (https://www.rainviewer.com/files/rainviewer_api_colors_table.csv; also in public/rainmap.js).
// Until 2 January 2027 every one of them was taken for 5 dBZ less than it is, and that is half the rain.
const COLOURS = '827b69 857d6a 88806c 8b826d 8e856f 928871 9e9375 aa9e79 b6a97e c2b482 cec087 d2c48b d6c88f dacc93 ded097 88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 00699c 006295 005b8e 005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff ff9fff ff95ff ff8bff ff81ff ff77ff ff6cff ff62ff ff58ff ff4eff'.split(' ').map((c) => parseInt(c, 16)), known = new Map();
const TOWNS = [['Hamilton', -37.787, 175.279], ['Matamata', -37.81, 175.773], ['Morrinsville', -37.657, 175.529], ['Cambridge', -37.888, 175.468], ['Te Aroha', -37.541, 175.711], ['Paeroa', -37.378, 175.671], ['Thames', -37.138, 175.54],
  ['Waihi', -37.392, 175.84], ['Katikati', -37.553, 175.916], ['Whangamatā', -37.21, 175.872], ['Whitianga', -36.833, 175.7], ['Tauranga', -37.687, 176.166], ['Mount Maunganui', -37.64, 176.185], ['Te Puke', -37.785, 176.325], ['Maketu', -37.76, 176.455],
  ['Whakatāne', -37.953, 176.99], ['Ōpōtiki', -38.005, 177.287], ['Rotorua', -38.137, 176.251], ['Tīrau', -37.978, 175.757], ['Putāruru', -38.05, 175.78], ['Tokoroa', -38.22, 175.871], ['Te Awamutu', -38.009, 175.326], ['Ōtorohanga', -38.184, 175.21], ['Te Kūiti', -38.334, 175.164],
  ['Raglan', -37.801, 174.871], ['the Kaimais', -37.86, 175.95], ['Taupō', -38.686, 176.07], ['Murupara', -38.455, 176.705], ['Huntly', -37.56, 175.159], ['Pukekohe', -37.2, 174.901], ['Auckland', -36.85, 174.763]];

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
    const i = o + x * ch; if (type === 6 && px[i + 3] < 100 || type === 4 && px[i + 1] < 100) return -1; // (the lightest rain is half see-through: from 120)
    return type === 0 || type === 4 ? px[i] * 0x10101 : (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
  };
  // The dot as it is, see-through or not: to tell whether two dots are the same.
  const dot = (x, y) => { const o = y * line, i = o + x * ch; if (type === 3) { const k = (px[o + (x * depth >> 3)] >> (8 - depth - (x * depth & 7))) & ((1 << depth) - 1); return [pal[k * 3], pal[k * 3 + 1], pal[k * 3 + 2], clear && k < clear.length ? clear[k] : 255].join(); } return px.subarray(i, i + ch).join(); };
  return { w, h, at, dot };
}
// The colour it's nearest to. Dust-coloured is the lightest there is, SPIT: a few specks of it say nothing, but on 29 December 2026 a whole field of it
// was the spitting rain that got to Tauranga at 1:20, as the pictures of 12:00 and of 1:00 both had it. Without it the hub said 1:50.
function dbz(c) { // in steps of 5
  if (c < 0) return 0; let v = known.get(c); if (v) return v; let far = 1e9;
  COLOURS.forEach((k, i) => { const d = Math.pow((c >> 16) - (k >> 16), 2) + Math.pow((c >> 8 & 255) - (k >> 8 & 255), 2) + Math.pow((c & 255) - (k & 255), 2); if (i >= 5 && d < far) { far = d; v = i; } });
  v = v < 15 ? SPIT : v - v % 5; if (known.size > 4000) known.clear(); known.set(c, v); return v;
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
  const most = Math.min(55, Math.ceil(110 * hours / CELL)), v = (z) => z < 15 ? 0 : z >= 45 ? 4 : z >= 30 ? 3 : z >= 20 ? 2 : 1, A = Uint8Array.from(a, v), B = Uint8Array.from(b, v), from = []; let sa = 0, sb = 0, best = null;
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
function round(g, x, y, wide, from) {
  let wet = 0, all = 0, top = 0; const c0 = (x + HALF) / CELL - 0.5, r0 = (y + HALF) / CELL - 0.5, k = wide / CELL;
  for (let r = Math.ceil(r0 - k); r <= r0 + k; r++) for (let c = Math.ceil(c0 - k); c <= c0 + k; c++) {
    if (Math.pow(r - r0, 2) + Math.pow(c - c0, 2) > k * k || r < 0 || c < 0 || r >= N || c >= N) continue; all++; const v = g[r * N + c]; if (v >= (from || RAIN)) wet++; if (v > top) top = v;
  }
  return { share: all ? wet / all : 0, top };
}
// How hard it rains round a spot: 0 light, 1 rain, 2 moderate (some 2.5 mm an hour), 3 heavy (10), 4 intense (50).
const HARD = [[50, 0.15], [40, 0.18], [30, 0.25], [RAIN, 0.25]];
function level(g, x, y, wide) { const i = HARD.findIndex(([v, share]) => round(g, x, y, wide, v).share >= share); return i < 0 ? 0 : 4 - i; }
// How much rain that is, on average, in mm an hour (Marshall and Palmer's sum). "Why does it say it's raining when it's only spitting?" (29 December 2026): the radar
// had 20 dBZ then, half a millimetre an hour. From 1 it's raining, below that it's spitting.
const RAINS = 1;
function amount(g, x, y, wide) {
  let all = 0, mm = 0; const n = Math.ceil(wide / CELL), cx = Math.floor((x + HALF) / CELL), cy = Math.floor((y + HALF) / CELL);
  for (let j = cy - n; j <= cy + n; j++) for (let i = cx - n; i <= cx + n; i++) { if (i < 0 || j < 0 || i >= N || j >= N || Math.hypot((i + 0.5) * CELL - HALF - x, (j + 0.5) * CELL - HALF - y) > wide) continue; all++; const d = g[j * N + i]; if (d >= 5) mm += Math.pow(Math.pow(10, d / 10) / 200, 0.625); }
  return all ? mm / all : 0;
}
function townNear(home, x, y) {
  let best = null; const k = Math.cos(home.lat * Math.PI / 180) * 111.32;
  for (const [name, lat, lon] of TOWNS) { const tx = (lon - home.lon) * k, ty = (home.lat - lat) * 110.95, d = Math.hypot(tx - x, ty - y); if (Math.hypot(tx, ty) > 12 && (!best || d < best.d)) best = { name, d }; } // (not the town home is in)
  return best && best.d <= 22 ? best.name : null;
}
// "It just has to be certain that rain is actually going to be coming here" (29 December 2026, after two cards for spitting that never came). Every picture of that day held against
// the next one, at 900 places: a trace on its way (0.12 mm an hour) got there as spitting one time in four at the time told, and three in four with twenty minutes either way; from
// 0.25 for ten minutes on end it was nearly nine in ten. The two that never came had 0.09 and 0.19, the real one at 1:20 pm had 0.28. So only from there it is told. A card that is up stays from KEEPS on; after one that was wrong it takes AGAIN for a while.
// Less than that, from MIGHT on, is drizzle that may or may not get here (three in four within twenty minutes of the time): "I just really want to know if it is going to drizzle
// or rain". That gets a quiet card with "might". That evening 0.17 and 0.19 became drizzle and 0.09 nothing. HERE: from then on it could be felt, right over home.
// "Only when rain is coming" (2 January 2027). In made-up weather half the quiet "might" cards came to nothing, and with light rain hanging on the hills nearly all of them. So the radar's word alone is no longer enough for
// one: a gauge on the way must have caught some, or Rainbow's own look must have it coming too. And out of the blue, with a gauge at home that feels nothing, it takes ALONE on the radar before it says that it's spitting.
const ALONE = 0.3;
// "Just make sure that rain warnings on my tiles and the cards are accurate for only when rain is coming" (2 January 2027). A "might" isn't worth a card either when next to no forecast has any rain for it (core/raincast.js).
// By the real rain at the nearest airport over 22 months: of the dry hours in unsettled weather nearly eight out of ten are below DOUBT, of the hours before rain one in four. With how often a "might" comes true in made-up weather, those below it
// would be right about one time in five. "It's spitting", out of the blue and by the radar alone with a gauge that feels nothing, stays away below NONE (six out of ten, and one in eight). A real warning is never held back by either.
const DOUBT = 0.08, NONE = 0.04;
// And a "might" on the radar alone must be nearly as sure as a real warning. In made-up weather (16 half days) 14 of 22 such cards came to nothing at MIGHT, and 1 of 6 at CARD; every shower that was felt was told all the same.
// What's below it is still on the weather tile ("Light rain about"). So is "drizzle on and off", which was most of those that came to nothing. And Rainbow's own look, twice on end, still counts.
const CARD = 0.18;
const BLIND = 30 * 60000; // how long a card stands without a look at the radar
const SURE = 0.25, KEEPS = 0.18, AGAIN = 0.4, MIGHT = 0.11, HERE = 0.16;
function sureOf(g, from, m) { let top = 0; const at = (i) => { const p = from(i); return p.far > HALF - 10 ? 0 : amount(g, p.x, p.y, 5 + p.far * 0.05); }; for (let i = m; i <= m + 10; i += 5) top = Math.max(top, (at(i - 5) + at(i) + at(i + 5)) / 3); return top; }
const FAR = ['Whakatāne', 'Ōpōtiki', 'Rotorua', 'Taupō', 'Hamilton', 'Thames', 'Whitianga', 'Tokoroa', 'Auckland'];
const DRY = 30; // minutes without rain that count as a clearing
const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
// The pictures [{ t, g }], oldest first, all different; age: how many minutes old the last one is. The rain is moved on by that much first.
// -> { wet: raining at home now } and, when rain is on its way, coming: { mins (from now), where, side, km, heavy, speed }.
function look(home, list, age) {
  const last = list[list.length - 1], out = { wet: false, coming: null }; age = Math.max(0, age || 0); if (!last) return out;
  let any = 0; for (const x of last.g) if (x >= 15) any++; out.about = Math.round(any / last.g.length * 1000) / 10; // how much of the map has rain, in %
  if (age < 20) out.wet = round(last.g, 0, 0, 5).share >= 0.2;
  if (!out.wet && (age < 20 ? round(last.g, 0, 0, 5, SPIT).share >= 0.5 : age < 75 && round(last.g, 0, 0, 25, SPIT).share >= 0.7)) out.wet = true; if (out.wet) { out.mm = amount(last.g, 0, 0, 5); out.level = level(last.g, 0, 0, 5); if (out.level < 2) { out.level = out.mm < RAINS ? 0 : 1; out.spit = !out.level; } } // without a direction yet: all light rain round here
  // Pictures up to an hour and a quarter apart: over a longer time rain changes too much to be known again.
  const old = list.slice(-4, -1).filter((p) => last.t - p.t <= 75 * 60000), moves = old.map((p) => { const by = last.by = last.by || {}; return by[p.t + '/' + last.t] !== undefined ? by[p.t + '/' + last.t] : (by[p.t + '/' + last.t] = motion(p.g, last.g, (last.t - p.t) / 3600000)); }).filter(Boolean); if (moves.length < Math.min(2, old.length) || !moves.length || (moves.length === 1 && moves[0].like < 0.45)) return out;
  const mid = (k) => moves.map((m) => m[k]).sort((a, b) => a - b)[Math.floor((moves.length - 1) / 2)], v = { x: mid('x'), y: mid('y') }, speed = Math.hypot(v.x, v.y);
  if (moves.some((m) => Math.hypot(m.x - v.x, m.y - v.y) > Math.max(15, speed * 0.5))) return out; // they don't agree on which way it goes
  out.speed = Math.round(speed); out.move = { x: Math.round(v.x), y: Math.round(v.y) };
  const from = (m) => { const x = -v.x * m / 60, y = -v.y * m / 60; return { x, y, far: Math.hypot(x, y) }; }, here = from(age); // where on the picture the rain is that is here so many minutes after it
  const over = (from) => (here.far > HALF - 10 ? 0 : round(last.g, here.x, here.y, 5 + here.far * 0.03, from).share);
  out.spit = false; out.wet = over(RAIN) >= 0.25; if (!out.wet && over(SPIT) >= 0.5) out.wet = out.spit = true;
  if (here.far <= HALF - 10) { const wide = 5 + here.far * 0.03; out.level = out.wet ? level(last.g, here.x, here.y, wide) : 0; out.mm = amount(last.g, here.x, here.y, wide); if (out.wet && out.level < 2) { out.level = out.mm < RAINS ? 0 : 1; out.spit = !out.level; } }
  const tell = (m, more) => { const n = from(m - age); return Object.assign({ mins: Math.round(m - age), km: Math.round(n.far), where: townNear(home, n.x, n.y), side: SIDES[Math.round(Math.atan2(n.x, -n.y) / Math.PI * 4 + 8) % 8], speed: Math.round(speed) }, more); };
  // The hardest it gets from m on, within a quarter of an hour. It must have been about as hard one picture before.
  const peak = (m) => { let top = 0; for (let i = m; i <= m + 15; i += 5) { const p = from(i); if (p.far < HALF - 10) top = Math.max(top, level(last.g, p.x, p.y, 4 + p.far * 0.05)); } return top; };
  // Already raining: is there harder rain behind it? "If there's heavier rain coming, the card should come up saying moderate rain or heavy rain or intense rain" (29 December 2026)
  if (out.wet && speed >= 6) for (let m = age + 5; m <= age + WINDOW; m += 5) {
    const p = from(m), wide = 4 + p.far * 0.05; if (p.far > HALF - 10) break; let hard = level(last.g, p.x, p.y, wide); if (hard < 2) hard = amount(last.g, p.x, p.y, wide) >= Math.max(RAINS * 1.5, (out.mm || 0) * 2) ? 1 : 0; if (hard <= out.level) continue; // (from spitting to rain counts too, when it's clearly more)
    const before = list[list.length - 2], b = from(m + (last.t - before.t) / 60000); if (b.far < HALF - 10 && level(before.g, b.x, b.y, 7 + p.far * 0.07) < hard - 1) continue;
    out.more = tell(m, { level: Math.max(hard, peak(m)) }); break;
  }
  // And where does it end? "I need a card for when there's an actual clearing of rain, when the rain's going to stop in like 15 minutes, half an hour." (29 December 2026)
  // Only a real clearing: nothing over home for half an hour, and it was there one picture before too.
  if (out.wet && speed >= 6) {
    const before = list[list.length - 2], gap = (before.t - last.t) / 60000, free = (g, p, much) => p.far <= HALF - 10 && round(g, p.x, p.y, 5 + p.far * 0.06, SPIT).share < much;
    for (let m = age + 5; m <= age + 50 && !out.clear; m += 5) { let ok = true; for (let i = m; i <= m + DRY && ok; i += 5) { const b = from(i - gap); ok = free(last.g, from(i), 0.12) && (b.far > HALF - 10 || free(before.g, b, 0.3)); } if (ok) out.clear = { mins: Math.round(m - age) }; }
    if (out.clear && out.more) { if (out.more.mins > out.clear.mins) out.more = null; else out.clear = null; } // the next change is the news
  }
  if (out.wet || speed < 6) return out;
  for (let m = Math.max(0, age - 20); m <= age + 150 && !out.upwind; m += 10) { const p = from(m); if (p.far < HALF - 10 && round(last.g, p.x, p.y, 10 + p.far * 0.1).share >= 0.06) out.upwind = true; } // some rain on the way here: worth asking the gauges
  for (let m = age + 5; m <= age + WINDOW; m += 5) {
    const p = from(m); if (p.far > HALF - 10) break;
    const w = round(last.g, p.x, p.y, 4 + p.far * 0.06, LIGHT), light = w.share < 0.28; if (light && round(last.g, p.x, p.y, 4 + p.far * 0.06, SPIT).share < 0.5) continue; // (light rain counts: from 0.3 mm an hour) // the further off, the wider it looks: but then a good part of it must be rain
    // Rain is there only if it was there before too: not something that falls apart on the way.
    const before = list[list.length - 2], b = from(m + (last.t - before.t) / 60000); if (b.far < HALF - 10 && round(before.g, b.x, b.y, 6 + p.far * 0.06, light ? SPIT : LIGHT).share < 0.2) continue;
    const sure = sureOf(last.g, from, m); if (sure < KEEPS) { if (!out.coming && sure >= MIGHT && !out.maybe) out.maybe = tell(m, { level: 0, light: true, sure }); continue; } // a trace: most of those never get here, but there may be more behind it
    const top = peak(m), much = Math.max(...[0, 5, 10, 15].map((i) => { const q = from(m + i); return q.far > HALF - 10 ? 0 : amount(last.g, q.x, q.y, 4 + q.far * 0.05); })), hard = top >= 2 ? top : much >= RAINS ? 1 : 0;
    // Light rain in front, and the real rain right behind it (the evening of 2 January 2027): where that begins goes along (behind), for when the light rain isn't enough for a card, or not news.
    const one = tell(m, { level: hard, light: !hard, sure, real: sure >= AGAIN && (amount(last.g, p.x, p.y, 4 + p.far * 0.05) >= RAINS || level(last.g, p.x, p.y, 4 + p.far * 0.05) >= 2) }); if (!out.coming) out.coming = one; else if (one.real) out.coming.behind = one; if (one.real) break;
  }
  return out;
}
// Dry at home under a trace: when is there enough on its way to spit again (much: from how many mm an hour)? For ten minutes at least, within some half an hour.
function again(home, l, g, age, much) {
  if (!l.move || !(l.speed >= 6)) return null; const at = (m) => { const x = -l.move.x * (age + m) / 60, y = -l.move.y * (age + m) / 60; return { x, y, far: Math.hypot(x, y) }; }, has = (m) => { const p = at(m); return p.far < HALF - 10 && amount(g, p.x, p.y, 5 + p.far * 0.03) >= much; };
  for (let m = 5; m <= 35; m += 5) if (has(m) && has(m + 5) && has(m + 10)) { const p = at(m - age); return { mins: m, km: Math.round(p.far), where: townNear(home, p.x, p.y), side: SIDES[Math.round(Math.atan2(p.x, -p.y) / Math.PI * 4 + 8) % 8], speed: l.speed, level: 0, light: true, sure: sureOf(g, (i) => at(i - age), m + age) }; }
  return null;
}
// The towns the rain passes on its way here: at most six, spread over the way. -> [{ name, lat, lon, km, mins, side }]
function onTheWay(home, v) {
  const speed = Math.hypot(v.x, v.y), k = Math.cos(home.lat * Math.PI / 180) * 111.32, l = []; if (speed < 6) return l;
  for (const [name, lat, lon] of TOWNS) {
    const x = (lon - home.lon) * k, y = (home.lat - lat) * 110.95, along = -(x * v.x + y * v.y) / speed, off = Math.abs(x * v.y - y * v.x) / speed; if (along < 12 || along > 60 || off > 21 + along * 0.1) continue;
    l.push({ name, lat, lon, off, km: Math.round(Math.hypot(x, y)), mins: Math.round(along / speed * 60), side: SIDES[Math.round(Math.atan2(x, -y) / Math.PI * 4 + 8) % 8] });
  }
  l.sort((a, b) => a.off - b.off); const out = []; for (const t of l) if (out.length < 6 && !out.some((o) => Math.abs(o.mins - t.mins) * speed / 60 < 8 && Math.abs(o.off - t.off) < 8)) out.push(t);
  return out.sort((a, b) => a.mins - b.mins);
}
// What the radar thinks, held against the gauges on the way: raining there now settles it; all dry where the radar thinks the rain is by now, and it isn't coming.
function settle(l, gauges, age) {
  l.gauges = gauges.map((g) => ({ name: g.name, rate: Math.round(g.rate * 10) / 10 })); if (l.wet || !gauges.length) return l;
  // It set off from there when that gauge first got wet (since), so what is left of the way gets shorter; the radar can have it nearer still, and then says where. Long after it
  // should have been here it says nothing any more: Morrinsville kept a card up with 10 minutes to go (29 December 2026).
  const left = (g) => Math.max(5, g.mins - Math.round(g.since || 0)), wet = gauges.filter((g) => g.rate >= 0.2 && g.mins <= WINDOW && (g.since || 0) <= g.mins + 20).sort((a, b) => left(a) - left(b))[0];
  if (wet && l.coming && l.coming.mins < left(wet) - 15) { l.coming.sure = Math.max(l.coming.sure || 0, SURE); return l; }
  // Rain in one gauge isn't rain at home: the hills are in between. The radar must have some for here too, or a second gauge.
  if (wet) l.coming = { sure: gauges.filter((g) => g.rate >= 0.2).length > 1 || (l.coming && l.coming.sure >= KEEPS) ? 1 : 0, mins: Math.min(left(wet), l.coming ? l.coming.mins : 999), km: wet.km, where: wet.name, side: wet.side, level: howHard(wet.rate), speed: l.speed, gauge: true };
  else if (l.coming && !l.coming.light && age > 15 && gauges.some((g) => g.mins >= l.coming.mins - 15 && g.mins <= l.coming.mins + 25)) { l.coming = null; l.dry = true; }
  return l;
}
// Does the rain on the radar get to the ground? A radar looks a kilometre or more above it, and thin rain often dries up on the way down: on the map it's a shower, and nobody feels a drop.
// "It showed that there was a shower passing by, but there wasn't" (30 December 2026). So what the radar had over each gauge in the last hour is added up, and held against what that gauge caught.
// places: [{ x, y (km from home), pts: [{ t, total }] }] -> { much: 0.1 to 1, how much of it gets down; said: mm by the radar; fell: mm in the gauges; n }, or null when there was too little to tell.
const HOUR = 65 * 60000, TIP = 0.25, DRYUP = 0.35, ALL = 0.8; // from how many mm on the radar and none in the gauge it's sure: at home, and in all of them together (fine drizzle takes a while to tip one)
function caught(pts, from) { // -> { t0, t1, mm } from the last look before `from`, or the first there is
  if (!pts || pts.length < 2) return null; let i = 0; while (i < pts.length - 2 && pts[i + 1].t <= from) i++; let mm = 0;
  for (let k = i + 1; k < pts.length; k++) { const d = pts[k].total - pts[k - 1].total; mm += d >= 0 ? d : pts[k].total; } // (it starts at nothing again at midnight)
  return { t0: Math.max(from, pts[i].t), t1: pts[pts.length - 1].t, mm };
}
function ground(g, move, born, now, places) {
  let said = 0, fell = 0, n = 0;
  for (const p of places) {
    const c = caught(p.pts, now - HOUR); if (!c || now - c.t1 > 25 * 60000 || c.t1 - c.t0 < 15 * 60000) continue; let mm = 0, off = false;
    for (let t = c.t0 + 150000; t < c.t1; t += 300000) { const h = (t - born) / 3600000, x = p.x - move.x * h, y = p.y - move.y * h; if (Math.hypot(x, y) > HALF - 10) { off = true; break; } mm += amount(g, x, y, 5) / 12; }
    if (off) continue; said += mm; fell += c.mm; n++;
  }
  if (!n || said < 0.2) return null; return { much: Math.max(0.1, Math.min(1, (fell + TIP) / (said + TIP))), said: Math.round(said * 100) / 100, fell: Math.round(fell * 100) / 100, n };
}
// "It was working, and now it said there was no rain" (2 January 2027): Rainbow's pictures leave light rain out. They were dry with light rain from Auckland to Tauranga, so the weather on the home
// page said dry as well. So the light rain of the hourly radar is laid under them, moved on to the time of theirs, where they have next to none of it. (The live map does the same: beneath in
// public/rainmap.js.) Never more than light: harder rain they do have, and when it isn't on theirs it has gone.
// z, old: { t, g }; move: km an hour. -> the squares with that in it, or null when there is nothing to put in
// ref: theirs of about the same time as the hourly one. What they leave out is looked for there, close by: on that evening a big band in the west had made up for the narrow one over the Kaimais that
// theirs didn't have, twenty kilometres from home. Without it, with an hour between the two, in a wide circle.
const WIN = 18, CLOSE = 9, MOSTLY = 0.25;
const go_ = (move, h) => [move ? Math.round(move.x * h / CELL) : 0, move ? Math.round(move.y * h / CELL) : 0];
function moved(g, dx, dy) { const m = new Uint8Array(N * N); for (let r = Math.max(0, dy); r < Math.min(N, N + dy); r++) for (let c = Math.max(0, dx); c < Math.min(N, N + dx); c++) m[r * N + c] = g[(r - dy) * N + c - dx]; return m; }
function sums(f) { const w = N + 1, S = new Float64Array(w * w); for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const i = (r + 1) * w + c + 1; S[i] = S[i - 1] + S[i - w] - S[i - w - 1] + f(r * N + c); } return (r, c, k) => { const t = Math.max(0, r - k), b = Math.min(N, r + k + 1), l = Math.max(0, c - k), e = Math.min(N, c + k + 1); return S[b * w + e] - S[t * w + e] - S[b * w + l] + S[t * w + l]; }; }
function under(z, old, move, ref) {
  const near = ref && Math.abs(ref.t - old.t) <= 25 * 60000 ? ref : null, h = (z.t - old.t) / 3600000, still = !move && Math.abs(h) > 0.4, [dx, dy] = go_(move, h), m = moved(old.g, dx, dy), [ex, ey] = near ? go_(move, (old.t - near.t) / 3600000) : [0, 0], by = near ? moved(near.g, ex, ey) : z.g, win = near ? CLOSE : WIN;
  const P = near ? old.g : m, had = sums((k) => (P[k] >= SPIT ? 1 : 0)), has = sums((k) => (by[k] >= SPIT ? 1 : 0)), full = (2 * win + 1) * (2 * win + 1);
  let g = null, n = 0; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const k = r * N + c; if (m[k] < SPIT || z.g[k]) continue; const y = near ? r - dy : r, x = near ? c - dx : c, a = had(y, x, win); // (near: counted where it was then)
    if (a < full * (still ? 0.7 : 0.04) || has(y, x, win) >= a * MOSTLY) continue; if (!g) g = Uint8Array.from(z.g); g[k] = Math.min(RAIN, m[k]); n++;
  }
  return n >= 60 ? g : null;
}
// How hard it rains. The same evening: heavy rain off Raglan on MetService's radar, and all of Rainbow's in one light blue. Where it rains is Rainbow's word, the newer one; where the hourly radar had that same
// rain harder at the same time, by the mm of it within some ten kilometres, it's made as hard, moved along with it. Never less hard. -> the squares, or null when there is nothing to change. (The live map: lift.)
const MMH = Array.from({ length: 128 }, (_, d) => (d < 5 ? 0 : Math.pow(Math.pow(10, d / 10) / 200, 0.625)));
function strong(z, old, move, ref) {
  if (!ref || Math.abs(ref.t - old.t) > 25 * 60000) return null; const by = moved(ref.g, ...go_(move, (old.t - ref.t) / 3600000)), h = (z.t - old.t) / 3600000, [dx, dy] = go_(move, h), fade = Math.max(0, 1 - Math.max(0, Math.abs(h) - 1.25) / 1.5); if (!fade || (!move && Math.abs(h) > 0.4)) return null;
  const both = (k) => old.g[k] >= SPIT && by[k] >= SPIT, n = sums((k) => (both(k) ? 1 : 0)), a = sums((k) => (both(k) ? MMH[old.g[k]] : 0)), b = sums((k) => (both(k) ? MMH[by[k]] : 0)); let g = null;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const k = r * N + c; if (z.g[k] < SPIT) continue; const y = r - dy, x = c - dx; if (y < 0 || x < 0 || y >= N || x >= N || n(y, x, 4) < 12) continue;
    const up = 16 * Math.log10(a(y, x, 4) / b(y, x, 4)) * fade; if (up < 4) continue; if (!g) g = Uint8Array.from(z.g); g[k] = Math.min(60, Math.round((z.g[k] + Math.min(25, up) * Math.min(1, z.g[k] / 18)) / 5) * 5); } // (in steps of five, as they come)
  return g;
}
const howHard = (rate) => (rate >= 50 ? 4 : rate >= 10 ? 3 : rate >= 2.5 ? 2 : 1); // mm an hour
const NAMES = { 2: 'Moderate rain', 3: 'Heavy rain', 4: 'Intense rain' };
function words(c) { // short: the card has one line
  const m = c.mins < 15 ? 'in about 10 min' : c.mins >= 75 ? 'in over an hour' : c.mins >= 55 ? 'in about an hour' : 'in about ' + Math.round(c.mins / 10) * 10 + ' min';
  return { title: (c.light ? 'Spitting' : NAMES[c.level] || 'Rain') + ' is coming', text: (c.gauge ? 'Raining in ' + c.where + ' now' : c.where ? 'Near ' + c.where : c.km + ' km ' + c.side) + ', here ' + m, soon: c.mins < 15 ? 10 : c.mins >= 75 ? 90 : c.mins >= 55 ? 60 : Math.round(c.mins / 10) * 10, heavy: c.level >= 3, light: !!c.light, bow: !!c.bow, side: c.side, km: c.km, speed: c.speed, near: !!c.where }; // soon: for the countdown on the card
}

// Drizzle that came and went without the radar seeing it, and then hard rain out of a broken-up patch a few km off that went nowhere in particular (the evening of 29 December 2026,
// while the hub said "No more on its way here").  Not for rain that is seen to move away. With rain close by, or a damp evening with rain about after a wet spell, it doesn't promise that it's dry. -> { about, recent } or null
function unsettled(g, age, recent, damp) {
  if (age > OLD) return null; const near = round(g, 0, 0, 22, LIGHT).share >= 0.08, some = round(g, 0, 0, 45, LIGHT).share >= 0.02;
  return near || (recent && some && (damp == null || damp >= 88)) ? { about: true, recent: !!recent, mins: 0 } : null;
}
const might = (x) => (x.about ? { title: x.recent ? 'Drizzle on and off' : 'Showers about', text: x.recent ? 'Still rain about, it may come back' : 'Rain close by, it may get here', was: 'maybe', soon: 0, heavy: false, light: true } : x.bow ? { title: x.light ? 'Might drizzle' : 'Might rain', text: 'Maybe here ' + (x.mins < 8 ? 'any minute' : 'in about ' + Math.round(x.mins / 10) * 10 + ' min'), was: 'maybe', soon: 0, heavy: false, light: !!x.light } : { title: 'Might drizzle', text: (x.where ? 'Faint rain near ' + x.where : 'Faint rain about') + ', maybe here within the hour', was: 'maybe', soon: 0, heavy: false, light: true });
// The card for that, with the time it stops: not put back for a few minutes' difference, nor at the very end.
function clearing(x, now, c) {
  let at = now + x.mins * 60000; if (c && c.was === 'clearing' && c.at && (Math.abs(at - c.at) < 5 * 60000 || (x.mins <= 10 && c.at < at))) at = c.at;
  return { title: 'Rain is stopping soon', text: 'Then dry for half an hour or more', was: 'clearing', soon: Math.max(5, Math.round(x.mins / 5) * 5), at, heavy: false, light: true, km: null, speed: null, near: false };
}

class RainWatch extends EventEmitter {
  // place(): { lat, lon } or null; gauge(): how hard it rains by the gauge of the weather station at home, in mm an hour, or null when it can't say; gauges: those of the towns round here (core/gauges.js); stopped(): the gauge at home says it's over (weather.rainStopped)
  constructor(place, gauge, gauges, stopped, damp, caughtHere) { super(); this.born = Date.now(); this.caughtHere = caughtHere || (() => null); // caughtHere(): what the gauge at home had in all, [{ t, total }] in mm
    this.damp = damp || (() => null); // damp(): how damp the air is at home, in %
    this.stopped = stopped || (() => null); this.place = place; this.gauge = gauge || (() => null); this.gauges = gauges || null; this.real = []; this.grids = new Map(); this.tiles = new Map(); this.lost = 0; this.last = null; this.most = 75; }
  on_() { return store.load().settings.rainWatch !== false; }
  db() { return this.box || store.load(); }
  view() { return this.last; }
  // The card on the home page: it stays while it rains or until it's swiped away, and goes by itself once the rain has passed (29 December 2026: "when it's past, I want it to go away"), so what it says is kept right. { id, title, text, was: coming, here or over }
  card(now) { const c = this.db().rainCard; return c && (now || Date.now()) - c.id < 24 * 3600000 ? c : null; }
  // "Each of those rain cards needs to be only on there for like 15 minutes, and then if another one pops up after that, whatever the latest one is, is only up there for 15 minutes" (2 January 2027).
  // since: when what the card says was news. Each screen takes it down SHOWN after that, or when it's swiped, and only news brings one back: a new spell, something it hasn't said in the last three quarters of an
  // hour, or rain that comes at least ten minutes sooner than it said.
  keep(c) { if (c && c.title && this.byBow) c.bow = true; // (their name goes with what is theirs)
    const was = this.db().rainCard, now = this.clock || Date.now();
    if (c && c.title) {
      const same = was && was.id === c.id && was.title, said = Object.assign({}, same || c.was === 'clearing' ? (was || {}).said : null), sooner = same && c.was === 'coming' && c.at && was.due && c.at < was.due - 10 * 60000, news = !same || sooner || (c.title !== was.title && !(now - said[c.title] < 45 * 60000));
      c.since = news ? now : was.since || was.id; c.due = news ? (c.was === 'coming' && c.at) || 0 : was.due || 0; if (!same || c.title !== was.title) said[c.title] = now; c.said = said;
    }
    this.db().rainCard = c; store.save(); }
  // No radar for a good while (it's down, or there's no internet), or nobody wants to be told any more: what the card says can't be checked, and an old warning is worse than none (2 January 2027).
  stale(now) {
    now = now || Date.now(); this.clock = now; const c = this.card(now), off = !this.on_(), seen = this.last ? this.last.at : this.born; if (!c || c.was === 'over' || (!off && now - seen < BLIND)) return false;
    const g = off ? null : this.gauge(), on = g === true || g > 0; let n = { title: off ? 'Rain warnings are off' : 'Can\'t see the rain now', text: off ? 'The bell on the rain map turns them on' : 'The radar isn\'t answering', was: 'over', soon: 0 };
    if (on) n = Object.assign({ was: 'here', soon: 0, heavy: false }, g === true || g < 1.2 ? { title: 'It\'s spitting', text: 'Just light rain at home', light: true } : { title: 'It\'s raining', text: 'By your own gauge', light: false });
    else if (!off && g === 0 && (c.was === 'here' || c.was === 'clearing')) n = { title: 'The rain has passed', text: 'Your own gauge is dry', was: 'over', soon: 0 };
    if (n.title === c.title && n.was === c.was) return false; const mind = this.db().rainMind; if (mind && n.was === 'over') { mind.over = now; mind.told = 0; }
    this.keep(Object.assign({}, c, { at: 0 }, n)); this.emit('card', this.card(now)); this.emit('next', this.next(now)); return true;
  }
  follow(l, now, fresh) {
    const c = this.db().rainCard; if (!c || c.was === 'over') return;
    let n = null;
    if (c.was === 'maybe' && !l.coming && !l.more && !l.felt) { // still only maybe, or it came to nothing
      if ((l.maybe || l.due || l.wet) && ((l.maybe || {}).about || now - c.id < 100 * 60000)) { this.lost = 0; if (l.maybe) { n = might(l.maybe); if (n.title === c.title) n.text = c.text; } }
      else if ((this.lost += fresh ? 2 : 1) >= 3) { n = /^Might/.test(c.title) ? { title: 'It stayed dry', text: 'The ' + (c.title === 'Might rain' ? 'rain' : 'drizzle') + ' didn\'t get here', was: 'over', soon: 0 } : { title: 'Clearing up', text: 'No rain close by any more', was: 'over', soon: 0 }; this.lost = 0; }
      if (n && n.title !== c.title) { this.keep(Object.assign({}, c, n)); this.emit('card', this.card(now)); }
      return;
    }
    // "Shouldn't the card say it's raining because it is raining? Well, it's spitting, so shouldn't it say it's spitting?" due: the gauge at home hasn't felt any yet, so there isn't much of it.
    // Rain that was here just now and is about to be again: that is one spell, not a new one on its way.
    const count = (x) => { // at: when it gets here. The card counts down to that by itself, so it isn't put back for a few minutes' difference, or at the very end.
      const w = words(x); let at = now + x.mins * 60000; if (c.was === 'coming' && c.at && c.title === w.title && (Math.abs(at - c.at) < 5 * 60000 || (x.mins <= 10 && c.at < at))) at = c.at; return Object.assign(w, { was: 'coming', at });
    }, hard = NAMES[l.level];
    if (l.more && (l.wet || l.due || l.gap) && l.more.mins <= 40) n = count(l.more);
    else if (l.clear && (l.wet || l.due) && (c.was === 'clearing' || l.clear.mins <= 32)) n = clearing(l.clear, now, c);
    else if (hard && (l.wet || l.due)) n = { title: hard, text: 'Over home now', was: 'here', soon: 0, heavy: l.level >= 3, light: false };
    else if (l.due || l.gap || (l.wet && l.spit)) n = { title: 'It\'s spitting', text: 'Just light rain at home', was: 'here', soon: 0, heavy: false, light: true };
    else if (l.wet) n = { title: 'It\'s raining', text: 'The rain has got here', was: 'here', soon: 0, heavy: false, light: false };
    else if (l.coming && (c.was === 'coming' || c.was === 'maybe' || l.coming.mins <= 30)) n = count(l.coming);
    else if (c.was === 'here' || c.was === 'clearing') n = c.was === 'here' && !l.fine && now - ((this.db().rainMind || {}).wet || 0) < 24 * 60000 ? null : { // the radar has gaps in drizzle too: one clear picture isn't the end of it
      title: 'The rain has passed', text: l.coming ? 'Fine for now, more in ' + (l.coming.mins > 55 ? 'an hour or so' : 'about ' + Math.round(l.coming.mins / 5) * 5 + ' min') : l.maybe || l.again ? 'But it may come back' : 'None on the radar for now', was: 'over', soon: 0 };
    else if (!l.due && (this.lost += fresh ? 2 : 1) >= 3) n = { title: 'The rain missed us', text: 'It\'s no longer heading here', was: 'over', soon: 0 }; // a new picture and one more look, or a quarter of an hour
    if (n && n.title === 'The rain missed us') { const mind = this.db().rainMind; if (mind) mind.missed = now; }
    if (l.wet || l.coming || l.due) this.lost = 0;
    if (n && (n.title !== c.title || n.text !== c.text || (n.at && n.at !== c.at))) { if (n.was === 'over') { const mind = this.db().rainMind; if (mind) { mind.over = now; mind.told = 0; } } this.keep(Object.assign({}, c, n)); this.emit('card', this.card(now)); }
  }
  // What the radar has at the moment: its times of the last two hours.
  async times(now) {
    if (!this.pics || now - this.pics.at > 60000) { const j = await net.getJson(API + '/public/weather-maps.json', { timeout: 15000 }), host = String(j.host || ''); this.pics = { at: now, host: /^https?:\/\/[\w.:-]+$/.test(host) ? host : '', frames: ((j.radar || {}).past || []).slice(-13).map((f) => ({ t: f.time * 1000, path: String(f.path) })).filter((f) => /^\/[\w/-]+$/.test(f.path)) }; }
    return this.pics;
  }
  // The radar allows a hundred requests a minute for the whole house: at most 75 of them here, the rest wait their turn.
  async calm() {
    const l = this.asks = this.asks || []; for (;;) { const now = Date.now(); while (l.length && now - l[0] > 60000) l.shift(); if (l.length < this.most) { l.push(now); return; } await new Promise((r) => setTimeout(r, 1000)); }
  }
  // One square of one picture: asked for once, kept as long as the picture is.
  part(f, x, y) {
    const key = f.path + '/' + x + '/' + y, had = this.tiles; if (had.has(key)) return had.get(key);
    const go = this.calm().then(() => net.request('GET', this.pics.host + f.path + '/' + TILE + '/' + ZOOM + '/' + x + '/' + y + '/2/0_0.png', { timeout: 20000, raw: true })).then((r) => { if (r.status !== 200 || r.body.length < 33 || r.body.readUInt32BE(0) !== 0x89504e47) throw new Error('The radar answered ' + r.status); return r.body; });
    had.set(key, go); go.catch(() => had.delete(key)); return go;
  }
  // Is what's on two pictures the same, to the byte? The middle of the country first: when there is rain on that, it settles it.
  async same(a, b) {
    let rain = false; const look = async (l) => { const p = await Promise.all(l.map(async ([x, y]) => [await this.part(a, x, y), await this.part(b, x, y)])); for (const [m, n] of p) { if (!m.equals(n)) return false; if (m.length > 2000) rain = true; } return true; };
    if (!await look([[63, 39], [62, 39], [62, 40]])) return false; if (rain) return true;
    return look(XS.flatMap((x) => YS.map((y) => [x, y])));
  }
  // The real pictures of the last hours, oldest first: each with the time it came. One that was there already when the hub started looking came some time before that, nobody knows when: not used, unless there is no other.
  async pull(now) {
    now = now || Date.now(); if (!API) throw new Error('No radar'); const p = await this.times(now); if (!p.host || !p.frames.length) throw new Error('The radar has no pictures');
    if (this.pulled === p) return this.real; if (this.pulling) return this.pulling;
    const go = async () => {
      const fresh = p.frames.filter((f) => !this.upTo || f.t > this.upTo.t);
      if (this.upTo && fresh.length === p.frames.length) { this.upTo = null; this.real = []; } // it was away for more than two hours
      for (const f of fresh) {
        const was = this.upTo; if (!was) this.start_ = { t: f.t, path: f.path, unsure: true };
        else if (!await this.same(was, f)) { const b = this.real[this.real.length - 1] || this.start_; this.real.push({ t: f.t, path: f.path, hourly: !!b && b.till - b.t >= 20 * 60000 }); }
        const cur = this.real[this.real.length - 1] || this.start_; cur.till = f.t; this.upTo = f;
        for (const k of this.tiles.keys()) if (!this.real.concat(this.start_ || [], f).some((x) => k.startsWith(x.path + '/')) && !p.frames.some((x) => x.t > f.t && k.startsWith(x.path + '/'))) this.tiles.delete(k);
      }
      while (this.real.length > 1 && now - this.real[0].t > KEEP) this.real.shift(); if (this.real.length) this.start_ = null; this.pulled = p; return this.real;
    };
    this.pulling = go(); try { return await this.pulling; } finally { this.pulling = null; }
  }
  // Those, or the one there was at the start.
  known() { return this.real.length ? this.real : this.start_ ? [this.start_] : []; }
  // When a picture was taken. The hourly ones are taken on the hour and come some twenty minutes later: MetService's own radar of 12:43 on 29 December 2026
  // fits the picture that came at 12:20 when that is moved on by three quarters of an hour.
  taken(f) { return !f.unsure && (f.till - f.t >= 20 * 60000 || f.hourly) && f.t % 3600000 <= 35 * 60000 ? f.t - f.t % 3600000 : f.t; }
  // For the live rain map (public/rainmap.js): the real pictures of the last hours, and how much rain there is about.
  // idle: nobody has touched the map for a while (then it costs next to nothing).
  // What it said the last time goes out at once, with the word that there is more to come (soon): "when I click on the live rain map, can you make it load quicker?" (2 January 2027). Everything it asks for, here or
  // there, goes on meanwhile, once for all screens.
  async map(now, idle) {
    const at = now || Date.now(), key = idle ? 'idle' : 'map', had = this.told; this.making_ = this.making_ || {};
    const go = this.making_[key] = this.making_[key] || this.map_(now, idle).then((o) => { this.told = { at, o }; return o; }).finally(() => { this.making_[key] = null; });
    let old = had && at - had.at < 60 * 60000 && at >= had.at ? had.o : null;
    if (!old && this.rainbow && this.rainbow.again) { const l = this.rainbow.again(at); if (l) old = { src: 'rainbow', bow: '', spots: [], frames: l, move: null, about: null, drift: null }; } // (the hub has just started: the pictures it kept)
    if (!old) return go; let late = null; const r = await Promise.race([go, new Promise((ok) => { late = setTimeout(ok, this.quick == null ? 120 : this.quick); })]).catch(() => null); clearTimeout(late); go.catch(() => {}); return r || Object.assign({}, old, { now: at, soon: true });
  }
  async map_(now, idle) {
    now = now || Date.now(); const bow = this.rainbow && this.rainbow.map ? this.rainbow.map(this.place(), now, idle) : null, had = this.rainbow && this.rainbow.made, spots = this.spots(now, idle), drift = require('./drift').get(now); let failed = null; await Promise.race([this.pull(now).catch((e) => { failed = e; }), ...(bow ? [bow.then((b) => (b && b.length > 1 ? new Promise((r) => setTimeout(r, 1500)) : new Promise(() => {})))] : [])]); const l = this.last && now - this.last.at < 20 * 60000 ? this.last : {};
    const out = { now, src: 'radar', bow: this.rainbow ? this.bowSays(now, l) : '', spots: await spots, frames: this.known().map((f) => ({ t: this.taken(f), id: f.t, path: f.path })), move: l.move || null, about: l.about == null ? null : l.about }, mine = out.frames[out.frames.length - 1];
    // Rainbow's own radar pictures, when it has them for here and they are newer than ours. They take a moment: the map asks again for them soon.
    if (bow) { let late = null; const first = await Promise.race([bow, new Promise((r) => { late = setTimeout(() => r('wait'), had ? 700 : this.patience || 5000); })]); clearTimeout(late); let b = first; if (b === 'wait') { out.soon = true; b = had || null; } // (what there is goes up at once)
      if (b && b.length > 1 && (!mine || b[b.length - 1].t > mine.t)) {
        // Ours go along as long as they aren't too old: where Rainbow leaves out light rain that ours have, the map shows it all the same (2 January 2027: a dry map, and light rain from Auckland to Tauranga on MetService's).
        if (mine && b[b.length - 1].t - mine.t < OLD) out.own = out.frames.slice(-2); out.frames = b; out.src = 'rainbow'; out.about = null; } }
    out.slow = !!(bow && this.rainbow.low && this.rainbow.low(now)); out.drift = await drift; if (failed && !out.frames.length) throw failed; return out; // (drift: what carries the rain along)
  }
  // Rainbow's line on the map. Not that it's dry for hours while there is rain about that it doesn't have.
  bowSays(now, l) { const t = this.rainbow.says(now); return /^(no rain|dry)/.test(t) && (l.blind || l.near >= 0.05 || l.wet || l.due || l.coming || this.gauge() > 0) ? '' : t; }
  // For the map: what the gauges on the ground say, at home and in the towns round it. dry: for how many minutes nothing fell, as far as is known.
  // -> [{ name, lat, lon, rate, dry, home }]
  async spots(now, idle) {
    const home = this.place(), out = []; if (!home || home.lat == null) return out;
    const dry = (pts) => { const l = pts || [], z = l[l.length - 1]; if (!z || now - z.t > 25 * 60000) return 0; let i = l.length - 1; while (i > 0 && l[i].total === l[i - 1].total) i--; return Math.round((z.t - l[i].t) / 60000); };
    // Did that much really fall there? Its own "rate" jumps up at a single tip, so it's held against what it caught between the last two looks.
    const firm = (g) => { const l = g.pts || [], z = l[l.length - 1], a = l.filter((p) => z.t - p.t >= 4 * 60000).pop(); return !!(g.rate > 0 && a && now - z.t < 20 * 60000 && z.t - a.t < 40 * 60000 && (z.total - a.total) * 3600000 / (z.t - a.t) >= g.rate * 0.4); };
    // And how hard it rained before (past), for the earlier pictures. "It stands at 11:35", when 39.6 mm an hour fell, and the map had light rain there: by half past twelve the gauge said next to nothing (3 January 2027).
    const past = (g) => { const p = require('./gauges').paces(g.pts, now, 32); return p && p.length ? { past: p } : {}; };
    const rate = this.gauge(), before = this.pastHere ? await Promise.race([Promise.resolve().then(() => this.pastHere(now)).catch(() => null), new Promise((r) => { setTimeout(r, 800).unref(); })]) : null; if (rate != null) out.push(Object.assign({ name: 'Home', lat: home.lat, lon: home.lon, rate: rate === true ? 1 : Math.round(rate * 10) / 10, dry: rate ? 0 : dry(this.caughtHere()), home: true }, before ? { past: before } : {}));
    // The towns are asked again after a quarter of an hour; with nobody at the map after half an hour, only those close by, and only with rain about.
    const was = this.towns && now - this.towns.at < (idle ? 30 : 14) * 60000 ? this.towns.l : null; if (was) return out.concat(was); if (!this.gauges || !this.gauges.spare() || (idle && !((this.last || {}).near >= 0.03))) return out;
    const k = Math.cos(home.lat * Math.PI / 180), near = TOWNS.map(([name, lat, lon]) => ({ name, lat, lon, km: Math.hypot((lon - home.lon) * k, lat - home.lat) * 111 })).filter((t) => t.km > 6 && t.km < 170).sort((a, b) => a.km - b.km), far = idle ? [] : near.filter((t, i) => i >= 8 && FAR.includes(t.name)); near.splice(8); near.push(...far); // (further off, in the rest of the Bay and up to Auckland, only the bigger places)
    // Not waited for long: the map asks again in a few minutes, and by then they are here. A gauge that says nothing any more isn't a dry one: it isn't there.
    const got = []; let late = null, all = false; await Promise.race([Promise.all(near.map(async (t) => { for (const g of await this.gauges.look([t], now)) got.push(g); })).then(() => { all = true; }), new Promise((r) => { late = setTimeout(r, 2500); })]); clearTimeout(late);
    const l = got.map((g) => Object.assign({ name: g.name, lat: g.lat, lon: g.lon, rate: Math.round(g.rate * 10) / 10, dry: g.rate ? 0 : dry(g.pts), firm: firm(g) }, past(g))); if (all) this.towns = { at: now, l }; return out.concat(l);
  }
  // Fetched before anybody looks, so that the map can play at once.
  async warm() {
    if (this.warming || !API) return; this.warming = true;
    try { await this.pull(); for (const f of this.known().slice().reverse()) for (const x of XS) for (const y of YS) await this.part(f, x, y); }
    catch (e) { /* at the next round */ } finally { this.warming = false; }
  }
  // One square of one of those pictures. Through the hub: every screen gets it from here, and the radar is asked for it once.
  async tile(t, x, y) { const f = this.known().find((p) => p.t === t); return f && this.pics && XS.includes(x) && YS.includes(y) ? this.part(f, x, y) : null; }
  async grid(f, home) {
    const key = home.lat + ',' + home.lon + f.path; if (!this.grids.has(key)) { const pics = {}; await Promise.all(tiles(home).map(async ([x, y]) => { if (XS.includes(x) && YS.includes(y)) pics[x + '/' + y] = png(await this.part(f, x, y)); })); this.grids.set(key, { g: grid(home, pics) }); } this.grids.get(key).t = this.taken(f);
    for (const k of this.grids.keys()) if (!this.known().some((p) => k.endsWith(p.path))) this.grids.delete(k); return this.grids.get(key);
  }
  // The same watch once more, silently, by the hourly radar alone: what the hub would have said without Rainbow's pictures. It keeps its own notes, shows nothing, and is there to compare with,
  // to know when there's rain about, and to go on with when Rainbow has nothing.
  shadow() {
    if (this.old) return this.old; const o = this.old = Object.create(this), up = this, m = this.rainbow.mem ? this.rainbow.mem() : {};
    Object.assign(o, { silent: true, box: (m.old = m.old || {}), lost: 0, last: null, seen: null, old: null, emit: () => false, pull: (n) => up.pull(n), times: (n) => up.times(n), known: () => up.known(), grid: (f, h) => up.grid(f, h) }); return o;
  }
  async check(now) {
    const home = this.place(); if (!API || !home || home.lat == null || !this.on_()) return null; now = now || Date.now(); this.clock = now; if (!this.silent) require('./drift').get(now, 1).catch(() => {}); // (so that it's here when somebody opens the map)
    const bow = this.rainbow ? await this.rainbow.look(home, now, !!this.last && now - this.last.at < 20 * 60000 && this.last.about < 0.3 && !this.last.wet && !this.last.due && !this.last.coming && !this.last.maybe && !(this.gauge() > 0)) : null; // Rainbow.ai's look at it (core/rainbow.js): null without a key
    // Its radar pictures, new every ten minutes: only asked for when there's rain about by any of the others.
    let shots = null, was0 = null, blind = false; // blind: there is light rain about that Rainbow doesn't have
    if (!this.silent && this.rainbow && this.rainbow.near) {
      const o = this.shadow(); o.said = null; try { await o.check(now); } catch (e) { o.last = null; } was0 = o.last && now - o.last.at < 12 * 60000 ? o.last : null;
      shots = await this.rainbow.near(home, now, !was0 || was0.about >= 0.3 || was0.wet || was0.due || !!(bow && bow.mins != null) || this.gauge() > 0);
      const z = shots && shots[shots.length - 1]; if (!z || shots.length < 2 || now - z.t > 32 * 60000 || (was0 && was0.picture >= z.t)) shots = null;
      else if (was0 && was0.about >= 2 && now - was0.picture < 80 * 60000 && !z.g.some((x) => x >= 15)) { shots = null; blind = true; } // nothing at all where the other has a lot of rain: something is wrong with it
      else if (was0 && now - was0.picture < OLD) {
        const f = this.known().slice(-1)[0], old = f && await this.grid(f, home), key = f && shots.map((s) => s.t).join() + f.path + JSON.stringify(was0.move || 0); if (f && (!this.mix || this.mix.key !== key)) { const ref = (this.rainbow.shots || shots).reduce((a, b) => (Math.abs(b.t - old.t) < Math.abs(a.t - old.t) ? b : a)); let low = false; const l = shots.map((s) => { const g = strong(s, old, was0.move, ref) || s.g, u = under({ t: s.t, g }, old, was0.move, ref); if (u) low = true; return { t: s.t, g: u || g }; }); this.mix = { key, low, l }; }
        if (f) { blind = this.mix.low; shots = this.mix.l; }
      }
    }
    this.byBow = !!shots; let list = [], top, born;
    if (shots) { list = shots; top = { path: 'rainbow ' + shots[shots.length - 1].t }; born = shots[shots.length - 1].t; }
    else {
      const p = await this.times(now), end = p.frames[p.frames.length - 1]; if (!end || now - end.t > 35 * 60000) return null; // an old picture says nothing about now
      await this.pull(now); let real = this.real.slice(-4); if (!real.length && this.start_ && !(await this.grid(this.start_, home)).g.some((x) => x)) real = [this.start_]; // (dry since the hub started: there's no telling how old that picture is, and it doesn't matter)
      top = real[real.length - 1]; if (!top) return this.last;
      for (const f of real) list.push(await this.grid(f, home)); const dry = !list[list.length - 1].g.some((x) => x >= 15);
      born = this.taken(top); if (!dry && now - born > OLD) return null; // (without any rain every picture is the same)
    }
    // The other stations round home (core/gauges.js): do they feel it? Theirs count for rain as long as they were asked a short while ago.
    let by = null; if (this.gauges && this.gauges.nearby && !this.silent) { try { by = await this.gauges.nearby(home, (this.own || (() => ({})))().id, now, !list[list.length - 1].g.every((x) => x < SPIT), (this.own || (() => ({})))()); } catch (e) { /* without them */ } } if (by && now - by.at > 20 * 60000) by = null;
    const fresh = this.seen !== top.path, l = look(home, list, (now - born) / 60000), mine = this.gauge(), wet = mine == null && by && by.n >= 2 && by.rate != null ? (by.wet >= 2 ? Math.max(0.3, by.rate) : by.dry >= 2 ? 0 : null) : mine, db = this.db(), mem = db.rainMind = Object.assign({ said: 0, wet: 0 }, db.rainMind); this.seen = top.path; if (mem.had == null) mem.had = mem.wet;
    this.shot = { g: list[list.length - 1].g, born, move: l.move || null };
    const wide = Math.cos(home.lat * Math.PI / 180) * 111.32, place = (t) => ({ x: (t.lon - home.lon) * wide, y: (home.lat - t.lat) * 110.95, pts: t.pts }), here = { x: 0, y: 0, pts: this.caughtHere() };
    if (wet > 0) { // the gauge at home knows best, also how much: "the hub says it's raining now when it's actually just spitting" (29 December 2026)
      const r = wet === true ? 1 : wet; mem.felt = now; l.wet = true; l.coming = null;
      // Its bucket tips a quarter of a millimetre at a time: a few tips close together look like rain and are still drizzle (the card changed to raining and "it's pretty much the same"). So "raining" takes the radar as well, or a good deal in the gauge.
      const real = r >= 2 || (r >= 1.2 && (l.mm || 0) >= 0.7); l.level = real ? howHard(r) : 0; l.spit = !real; if (l.more && l.more.level <= l.level) l.more = null;
    } else if (wet != null && l.wet) { // the gauge says 0 and the radar has rain here: drizzle, too fine for the gauge to feel. "It says stopped for now, dry at home, but it's actually still drizzling" (29 December 2026)
      l.wet = false; l.coming = null; l.due = true; if (now - (mem.felt || 0) < 24 * 3600000) l.level = 0; // (a gauge that works would have felt harder rain)
      // But not when the radar has had so much here for the last hour that the gauge must have tipped: then it doesn't get down here, and it's dry.
      if (now - (mem.felt || 0) < 14 * 24 * 3600000) { const move = l.move || { x: 0, y: 0 }, g = list[list.length - 1].g, k = ground(g, move, born, now, [here]); if (k && !k.fell && k.said >= DRYUP) l.ground = k;
        else if (this.gauges && l.move) { // or not in the towns round here either. In a spell of rain only when that is as good as sure; out of the blue what gets down must be enough to feel
          const all = await this.gauges.look(onTheWay(home, l.move), now), t = ground(g, move, born, now, all.map(place).concat(here)); l.asked = all.length;
          if (t && t.n >= 3 && (now - Math.max(mem.felt || 0, mem.shown || 0) < 3 * 3600000 ? !t.fell && t.said >= ALL : (l.mm || 0) * t.much < HERE)) l.ground = t; else l.down = !!t;
        }
        if (l.ground) { l.aloft = true; l.due = l.spit = false; l.clear = l.more = null; } }
    }
    // It has stopped: the gauge had a pace and is long overdue. What the radar still has is a trace that doesn't reach the ground (or a picture of an hour ago): only when there is
    // enough of it to have tipped the gauge by now does that count. From then on it takes clearly more than the trace there was: on 29 December 2026 it was dry with 0.11 mm an hour on
    // the radar, and an hour later it began to spit again with 0.16, on its way to 0.26. That is told beforehand too.
    const over = this.stopped(), mm = l.mm || 0;
    if (over) {
      const first = mem.fine !== over.at, anew = !first && mem.back === over.at; if (first) mem.thin = 0;
      if (anew) mem.thin = mm < 0.13 ? (mem.thin || 0) + 1 : 0; // spitting again since then, and thin once more: two looks in a row
      const low = first || anew ? mm : Math.min(mem.low || 0, mm), enough = Math.max(0.15, 1.4 * low);
      if (first ? mm < 0.4 || over.since * mm >= 30 : anew ? mem.thin > 1 : mm < Math.max(0.15, 1.4 * (mem.low || 0))) {
        mem.fine = over.at; mem.low = low; mem.back = mem.thin = 0; l.wet = l.due = l.spit = false; l.level = 0; l.clear = null; l.fine = true;
        l.coming = l.more || l.coming || again(home, l, list[list.length - 1].g, (now - born) / 60000, enough); l.more = null;
      } else if (!first) mem.back = over.at;
    }
    if (this.gauges && !l.wet && !l.due && l.move && (l.coming || l.upwind || l.maybe)) {
      const all = await this.gauges.look(onTheWay(home, l.move), now), had = mem.from || {}, from = {}; l.wetOn = all.some((g) => g.rate > 0 || (caught(g.pts, now - HOUR) || {}).mm > 0);
      for (const g of all) if (g.rate >= 0.2) { from[g.name] = had[g.name] || now; g.since = (now - from[g.name]) / 60000; }
      mem.from = from;
      settle(l, all, (now - born) / 60000); l.asked = all.length;
      l.ground = ground(list[list.length - 1].g, l.move, born, now, all.map(place).concat(here)) || l.ground;
      // The rain that is on its way counts for as much as gets down.
      if (l.ground) { for (const x of [l.coming, l.maybe, (l.coming || {}).behind]) if (x && !x.gauge && x.sure) x.sure *= l.ground.much; if (l.maybe && l.maybe.sure < MIGHT) l.maybe = null; }
    }
    // Both see it, about the same time: then drizzle that might get here is as good as certain.
    if (bow && l.maybe && !l.maybe.about && !l.coming && !l.wet && !l.due && bow.mins != null && Math.abs(bow.mins - l.maybe.mins) <= 25) { l.coming = Object.assign({}, l.maybe, { sure: Math.max(l.maybe.sure || 0, AGAIN), bow: true }); l.maybe = null; }
    // Only Rainbow's own look sees it: in two answers on end, for about the same time, and enough of it. A shower can come up where no picture had one yet. A quiet "might", no warning.
    if (bow) {
      if (bow.mins == null || !(bow.mm >= SURE)) mem.bow = null; else if (!mem.bow || mem.bow.at !== bow.at) { const t = now + bow.mins * 60000, b = mem.bow; mem.bow = { at: bow.at, t, twice: !!b && Math.abs(b.t - t) <= 20 * 60000 && bow.at - b.at < 25 * 60000 }; }
      l.again = bow.mins != null && bow.mins <= 60;
      if (mem.bow && mem.bow.twice && bow.mins <= 40 && !l.coming && !l.maybe && !l.wet && !l.due && !l.aloft && !l.fine && (!this.rainbow.trust || this.rainbow.trust())) l.maybe = { mins: bow.mins, level: bow.mm >= RAINS ? 1 : 0, light: bow.mm < RAINS, bow: true, sure: MIGHT };
    }
    // Rain that a gauge on the way really has, seen coming by the hourly radar: that counts, also when Rainbow sees none.
    if (shots && was0 && was0.coming && !l.coming && !l.wet && !l.due && !l.aloft && (was0.coming.gauge || (was0.gauges || []).some((g) => g.rate >= 0.2))) { l.coming = Object.assign({}, was0.coming); l.maybe = null; }
    const trace = now - mem.wet <= 3600000 && now - mem.had > 3600000; // next to nothing came over home a while ago: then only the real rain is news
    // Only what is as good as certain is told. A card that is up already is held on to a little longer.
    if (l.coming) { const card = db.rainCard, up = card && card.was === 'coming', need = up ? KEEPS : now - (mem.missed || 0) < 3 * 3600000 ? AGAIN : SURE, next = l.coming.behind; if (next && next.sure >= need && ((l.coming.sure || 0) < need || (trace && !l.coming.gauge))) l.coming = next; if (!((l.coming.sure || 0) >= need)) { if (l.coming.sure >= MIGHT) l.maybe = l.coming; l.coming = null; } }
    // Nothing is made of a trace before the gauges had their say: that takes them a quarter of an hour.
    const thin = !(wet > 0) && (l.due || (l.maybe && !l.coming)) && (l.mm || 0) < 0.5; if (!thin) mem.thinAt = 0; else if (!mem.thinAt) mem.thinAt = now;
    const wait = thin && l.asked > 1 && !l.ground && !l.down && now - mem.thinAt < 18 * 60000;
    if (!l.maybe && !l.coming && !l.aloft && !(l.ground && l.ground.much < 0.5) && (!l.move || l.upwind || l.speed < 6)) l.maybe = unsettled(list[list.length - 1].g, (now - born) / 60000, now - (mem.wet || 0) < 3 * 3600000, this.damp());
    if (bow && bow.dry && !blind && l.maybe && !l.coming) l.maybe = null; // a trace that only one of the two sees isn't worth a card. (A real warning it never takes back.)
    if (l.maybe && !l.coming && !(by && by.wet) && this.doubt(now)) { l.maybe = null; l.held = true; }
    // How much rain there is within 45 km just now, for the weather on the home page: it doesn't say dry with that round the house.
    if (now - born < OLD) { const h = l.move ? (now - born) / 3600000 : 0, g = list[list.length - 1].g, x = l.move ? -l.move.x * h : 0, y = l.move ? -l.move.y * h : 0; if (Math.hypot(x, y) < HALF - 50) Object.assign(l, { near: round(g, x, y, 45, SPIT).share, nearer: round(g, x, y, 45, RAIN).share }); }
    this.last = Object.assign({ at: now, picture: born, by: shots ? 'rainbow' : 'radar', blind }, l);
    // Once for each spell of rain, whichever way it comes from, some half an hour before: "all I need is like a 20-minute to half an hour warning before
    // rain is going to come to my address" (29 December 2026). It looks every five minutes, so it's told with about 30 to go. From an old picture
    // it's less sure, and a little sooner: the rain of that day came a quarter of an hour before the picture of noon had it.
    // What it said and when it last rained is kept, for when the hub starts again: at 2:17 that day, just updated, it said "coming" an hour after the rain had begun.
    const age = (now - born) / 60000; l.felt = wet > 0 || (!wait && (l.wet || l.due) && (l.mm || 0) >= (wet == null || now - (mem.felt || 0) < 3 * 3600000 || (bow && bow.mins === 0) || (by && by.wet) ? HERE : (by && by.dry >= 2) || this.doubt(now, NONE) ? Infinity : ALONE) && age < 75);
    if (!mem.wet) for (const back of [15, 30, 45]) { const b = age - back >= 0 && look(home, list, age - back); if (b && b.wet) { mem.wet = now - back * 60000; if ((b.mm || 0) >= HERE) mem.had = mem.wet; break; } }
    const had = mem.had; // when it last rained enough to speak of: a trace overhead that nobody feels isn't a spell of rain, and it kept the real one quiet for an hour (2 January 2027)
    if (!l.fine && l.coming && l.coming.mins <= 30 && now - had < 24 * 60000 && !(mem.over > mem.wet)) { l.gap = true; if (l.coming.level >= 1 && l.coming.level > (mem.level || 0)) l.more = l.coming; }
    if (l.wet || l.due) { if (now - mem.wet > 45 * 60000 || mem.over > mem.wet) mem.began = now; if (now - (mem.began || 0) < 10 * 60000) l.clear = null; } // first that it rains, then that it stops
    const sure = l.coming && l.coming.mins <= (now - born > 45 * 60000 ? 38 : 33);
    // After a fine spell the next rain is news again, however short that was.
    const spell = mem.over > mem.wet && mem.over > mem.said;
    if (sure && !l.gap && (!trace || l.coming.gauge || l.coming.real) && (spell || (now - mem.said > 2 * 3600000 && now - had > 3600000))) { mem.said = now; mem.told = l.coming.level || 0; mem.toldAt = now; const c = words(l.coming); c.bow = c.bow || this.byBow; c.at = now + l.coming.mins * 60000; this.keep(Object.assign({ id: now, was: 'coming' }, c)); this.emit('coming', Object.assign({ id: now, drops: true }, l.coming, c, { since: now })); } // (drops: with the sound of it, once for each spell)
    else if (l.more && l.more.mins <= 35 && (l.more.level > (mem.told || 0) || now - (mem.toldAt || 0) > 2 * 3600000)) { // harder rain behind the light rain: said once for each step up
      mem.told = l.more.level; mem.toldAt = now; const c = Object.assign({ id: now, was: 'coming', at: now + l.more.mins * 60000 }, words(l.more)); const first = now - mem.said > 2 * 3600000; if (first) mem.said = now; this.keep(c); this.emit('coming', Object.assign({}, l.more, c, first ? { drops: true } : {})); // (the first word of this spell: with the sound of it)
    } else if (l.clear && !l.more && (l.wet || l.due) && l.clear.mins <= 32 && (l.wet || l.felt || now - mem.had < 3600000) && (now - (mem.clearAt || 0) > 90 * 60000 || mem.began > mem.clearAt)) { // a card of its own, also when the one before was swiped away
      mem.clearAt = now; const c = Object.assign({ id: now }, clearing(l.clear, now)); this.keep(c); this.emit('coming', c);
    } else this.follow(l, now, fresh);
    if (l.wet || l.due) { mem.wet = now; mem.level = l.level || 0; if (l.wet || l.felt || (l.mm || 0) >= HERE) mem.had = now; } else if (now - mem.wet > 3600000) mem.told = 0;
    // It rains and nothing was said beforehand, because it wasn't certain: then the card comes when the gauge at home feels it, or the radar has a good bit right over home. Once for each spell; no pop-up.
    if (l.felt && (mem.over > Math.max(mem.shown || 0, mem.said || 0) || (now - (mem.shown || 0) > 3600000 && now - (mem.said || 0) > 2 * 3600000))) { const c = this.db().rainCard; if (!c || c.was === 'over') { this.keep({ id: now }); this.follow(l, now, fresh); if (!this.db().rainCard.title) this.keep(c); } }
    if (l.felt) mem.shown = now;
    // Drizzle that may get here: a quiet card, once in a while, and not over another one. Only with a second one that has it.
    const up = this.db().rainCard, backed = l.maybe && ((!this.gauges && !this.rainbow) || l.maybe.bow || l.wetOn || (by && by.wet) || (bow && bow.mins != null && bow.mins <= 60));
    if (backed && (l.maybe.bow || (l.maybe.sure || 0) >= CARD) && !wait && l.maybe.mins <= 45 && !l.wet && !l.due && !l.coming && (!up || up.was === 'over') && now - (mem.over || 0) > 4 * 60000 && (now - (mem.mightAt || 0) > 90 * 60000 || (mem.wet > mem.mightAt && mem.over > mem.mightAt))) { mem.mightAt = now; this.lost = 0; this.keep(Object.assign({ id: now }, might(l.maybe))); this.emit('card', this.card(now)); }
    this.said = !!(l.wet || l.due || l.more || (l.coming && l.coming.mins <= 45)); if (this.rainbow && !this.silent) this.rainbow.note(now, this.said, this.old ? this.old.said : null);
    // Why it says what it says, for the Rainfall page: so that can be looked at when it's wrong.
    const shown = this.db().rainCard, line = { at: now, said: shown && shown.was !== 'over' ? shown.title : shown && now - (mem.over || 0) < 60000 ? shown.title : 'Nothing', gauge: typeof wet === 'number' ? Math.round(wet * 10) / 10 : null, radar: l.mm == null ? null : Math.round(l.mm * 10) / 10, old: Math.round(age), down: l.ground ? Math.round(l.ground.much * 100) : undefined, by: shots ? 'rainbow' : undefined }, log = db.rainLog = db.rainLog || [], end1 = log[log.length - 1];
    if (!end1 || end1.said !== line.said || now - end1.at > 28 * 60000) { log.push(line); if (log.length > 40) log.splice(0, log.length - 40); }
    this.emit('next', this.next(now)); return this.last;
  }
  // For the lightning (core/lightning.js): how the rain goes, and the hardest of it within 20 km of a place x km east and y km south of home, in dBZ.
  goes(now) { const s = this.shot; return s && now - s.born < OLD ? s.move : null; }
  hardest(x, y, now) { const s = this.shot; if (!s || now - s.born > OLD) return 0; const h = s.move ? (now - s.born) / 3600000 : 0, px = x - (s.move ? s.move.x * h : 0), py = y - (s.move ? s.move.y * h : 0); return Math.hypot(px, py) > HALF - 20 ? 0 : round(s.g, px, py, 20, RAIN).top; }
  // What to expect, in a few words, for the weather on the home page and for Nova: what the card says when there is one, else Rainbow's look at the next four hours. { at, text }
  // sky(now): the chance of rain in the next hour or two by the forecasts alone (core/raincast.js), or null. Do they all but rule it out?
  doubt(now, than) { const p = this.sky ? this.sky(now) : null; return p != null && p < (than || DOUBT); }
  next(now) {
    now = now || Date.now(); const c = this.card(now), up = c && c.was !== 'over' && this.last && now - this.last.at < 20 * 60000 ? c : null, g = this.gauge(), out = (text) => ({ at: now, text });
    if (up) {
      if (up.was === 'here') return out(({ 'It\'s spitting': 'Spitting', 'It\'s raining': 'Raining' }[up.title] || up.title) + ' now'); if (up.was === 'clearing') return out('Stopping soon'); if (up.was === 'maybe') return out(up.title);
      const m = Math.round(((up.at || now) - now) / 60000); return out((up.title || '').replace(/ is coming$/, '') + (m < 4 ? ' any minute' : m >= 55 ? ' in an hour' : ' in ' + Math.max(5, Math.round(m / 5) * 5) + ' min'));
    }
    if (g > 0) return out(g === true || g >= 1.2 ? 'Raining now' : 'Spitting now');
    const b = this.rainbow && this.rainbow.now ? this.rainbow.now(now) : null, l = this.last && now - this.last.at < 20 * 60000 ? this.last : {}, by = l.move && l.speed >= 6 && !l.upwind && !l.coming && !l.maybe, about = !l.aloft && !l.fine && (l.nearer >= 0.06 ? (by ? 'Rain passing by' : 'Rain about') : l.near >= 0.12 ? (by ? 'Light rain passing by' : 'Light rain about') : ''), twice = ((this.db().rainMind || {}).bow || {}).twice; // (by: it's seen to go another way)
     if (!b) return out(about || ''); const m = b.mins;
    // Dry for hours only when nobody has any rain: not the radar round here, and not the forecasts for those hours either.
    // ("Might rain soon" takes two answers on end, as for the cards.)
    if (m == null) return out(about || (b.dry && !l.blind && !l.maybe && !l.coming && !l.due && !(this.outlook && this.outlook(now) >= 0.34) ? 'Dry for 3 h+' : '')); if (this.doubt(now)) return out(about || ''); if (m <= 45) return out(twice ? 'Might rain soon' : about || ''); return out(m < 75 ? 'Rain in an hour?' : 'Rain in ' + Math.round(m / 60) + ' hours?');
  }
  start() { const go = () => this.check().then(() => { this.error = null; }, (e) => { this.error = e.message; }).then(() => { this.stale(); return this.warm(); }); clearInterval(this.timer); setTimeout(go, 40000).unref(); this.timer = setInterval(go, 5 * 60000); this.timer.unref(); }
}

module.exports = { RainWatch, png, dbz, motion, look, under, strong, words, onTheWay, settle, ground, caught, tiles, grid, townNear, N, CELL, HALF, TILE, ZOOM };
