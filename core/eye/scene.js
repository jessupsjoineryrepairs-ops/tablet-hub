'use strict';
// What moved in a recording, and what went past a camera: worked out on the tablet itself from what its own eye sees (run.js). This runs in the eye's own process.
const { spawn } = require('child_process'), { shifted, W, H } = require('../shifted'), garden = require('./garden'), { animals, large } = require('./animal'), pet = require('./which'); // (large, and nobody with it: that may be an insect in front of the lens, see animal.js)

// Some Arlos keep a wide picture squeezed into a square, and say how wide it has to be shown. First that, then: otherwise everybody is half as wide as they are, and a small picture over the film doesn't fit it.
const SQUARE = 'scale=trunc(iw*sar/2)*2:ih,setsar=1,';
// ---- Pictures as plain numbers ----
function ppm(b) { const m = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(b.toString('latin1', 0, 40)); if (!m) throw new Error('No picture there'); const w = Number(m[1]), h = Number(m[2]), px = b.subarray(m[0].length, m[0].length + w * h * 3); if (px.length < w * h * 3) throw new Error('No picture there'); return { px, w, h }; }
function ff(args, input) {
  return new Promise((ok, no) => {
    const p = spawn(process.env.HUB_FFMPEG || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '2'].concat(args, ['-frames:v', '1', '-vf', SQUARE + 'scale=w=-2:h=min(1080\\,ih)', '-f', 'image2pipe', '-c:v', 'ppm', 'pipe:1']), { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'ignore'] }), l = [], t = setTimeout(() => p.kill('SIGKILL'), 20000);
    try { require('os').setPriority(p.pid, 10); } catch (e) { /* not allowed here: fine */ } if (input) { p.stdin.on('error', () => {}); p.stdin.end(input); } p.stdout.on('data', (d) => l.push(d)); p.on('error', (e) => { clearTimeout(t); no(e); }); p.on('close', () => { clearTimeout(t); try { ok(ppm(Buffer.concat(l))); } catch (e) { no(e); } });
  });
}
const frame = (file, t) => ff(['-ss', Math.max(0, t).toFixed(2), '-i', file]), jpeg = (b) => ff(['-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0'], b);

// ---- Where to look ---- Small things far away are only recognised close up: so a square round what moved, and the whole picture in a few squares side by side.
function around(v, w, h) { const side = Math.min(Math.max(w, h), Math.max(300, v.w * w * 1.15, v.h * h * 1.15)), c = (v.x + v.w / 2) * w, d = (v.y + v.h / 2) * h, fit = (a, all) => (side >= all ? (all - side) / 2 : Math.max(0, Math.min(all - side, a - side / 2))); return { x: fit(c, w), y: fit(d, h), side }; }
function tiles(w, h) { const side = Math.min(w, h), long = Math.max(w, h), n = long < side * 1.15 ? 1 : Math.ceil((long / side - 0.15) * 1.3), out = []; for (let i = 0; i < n; i++) { const a = n === 1 ? (long - side) / 2 : (long - side) * i / (n - 1); out.push(w >= h ? { x: a, y: 0, side } : { x: 0, y: a, side }); } return out; }
const small = (p) => { const g = new Uint8Array(W * H); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const o = (Math.floor((y + 0.5) * p.h / H) * p.w + Math.floor((x + 0.5) * p.w / W)) * 3; g[i] = (p.px[o] * 3 + p.px[o + 1] * 6 + p.px[o + 2]) / 10; } return g; };

// ---- What colour is it? ---- The side of it below the windows. Gives back its name (none in the dark, where a camera sees only grey), and how much of it is black or nearly,
// how light it is compared with the whole picture (1: the same), and how strong its colour is.
function colour(p, d) {
  const n = {}, x0 = Math.max(0, Math.floor((d.x + d.w * 0.16) * p.w)), x1 = Math.min(p.w, Math.ceil((d.x + d.w * 0.84) * p.w)), y0 = Math.max(0, Math.floor((d.y + d.h * 0.38) * p.h)), y1 = Math.min(p.h, Math.ceil((d.y + d.h * 0.74) * p.h)), sx = Math.max(1, Math.round((x1 - x0) / 60)), sy = Math.max(1, Math.round((y1 - y0) / 30)); const lum = (o) => (p.px[o] * 3 + p.px[o + 1] * 6 + p.px[o + 2]) / 10, half = (l) => (l.sort((a, b) => a - b)[l.length >> 1] || 1), here = [], sat = []; let all = 0, dark = 0;
  for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) {
    const o = (y * p.w + x) * 3, r = p.px[o], g = p.px[o + 1], b = p.px[o + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b), s = hi ? (hi - lo) / hi : 0; all++; here.push(lum(o)); sat.push(s); if (hi < 118 && hi - lo < 50) dark++;
    let h = hi === lo ? 0 : hi === r ? ((g - b) / (hi - lo) + 6) % 6 : hi === g ? (b - r) / (hi - lo) + 2 : (r - g) / (hi - lo) + 4; h *= 60;
    const k = hi < 75 || (hi < 110 && s < 0.35) ? 'black' : s < 0.2 ? (hi > 178 ? 'white' : 'grey') : h < 18 || h > 335 ? 'red' : h < 42 ? 'orange' : h < 68 ? 'yellow' : h < 165 ? 'green' : h < 262 ? 'blue' : 'purple'; n[k] = (n[k] || 0) + 1;
  }
  const whole = []; let grey = 0; for (let o = 0; o < p.w * p.h * 3; o += 3 * 97) { whole.push(lum(o)); if (Math.max(p.px[o], p.px[o + 1], p.px[o + 2]) - Math.min(p.px[o], p.px[o + 1], p.px[o + 2]) < 12) grey++; } // (all of it grey: a camera in the dark)
  const top = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; return { name: !all || grey > whole.length * 0.95 ? '' : n[top] > all * 0.34 ? top : '', dark: all ? dark / all : 1, light: here.length ? half(here) / half(whole) : 0, strong: half(sat) };
}

const SURE = 0.75, SLIM = 0.42, CARS = ['car', 'truck'], PETS = ['dog', 'cat', 'horse', 'sheep', 'pet'], sortOf = (d) => (d.is === 'bike' || d.is === 'board' ? 'bike' : CARS.includes(d.is) ? d.is : PETS.includes(d.is) ? 'animal' : d.is);
const mid = (d) => [d.x + d.w / 2, d.y + d.h / 2], within = (d, v, m) => { const [x, y] = mid(d); return x > v.x - m && x < v.x + v.w + m && y > v.y - m && y < v.y + v.h + m; };
// How much of that place shows the same in both pictures (0 to 1)? Looked at in six by six parts, by what is drawn there and not by how light it is (an Arlo makes everything darker when somebody in white comes near).
// null: nothing there to go by. What is drawn round a large van near the camera jumps about, the van doesn't.
function alike(a, b, d, g) {
  const N = 6, M = 5, sx = b.w * g.x, sy = b.h * g.y, x0 = Math.max(0.005, d.x), x1 = Math.min(0.995, d.x + d.w), y0 = Math.max(0.005, d.y), y1 = Math.min(0.995, d.y + d.h), dot = (p, x, y) => { let n = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const o = (Math.max(0, Math.min(p.h - 1, y + j * 2)) * p.w + Math.max(0, Math.min(p.w - 1, x + i * 2))) * 3; n += p.px[o] * 3 + p.px[o + 1] * 6 + p.px[o + 2]; } return n / 90; };
  if (x1 - x0 < 0.02 || y1 - y0 < 0.02) return null; const at = (p, dx, dy) => { const l = []; for (let j = 0; j < N * M; j++) for (let i = 0; i < N * M; i++) l.push(dot(p, Math.round((x0 + (x1 - x0) * (i + 0.5) / (N * M)) * p.w + dx), Math.round((y0 + (y1 - y0) * (j + 0.5) / (N * M)) * p.h + dy))); return l; }, A = at(a, 0, 0), B = at(b, sx, sy); let same = 0, rough = 0;
  for (let n = 0; n < N * N; n++) {
    let ma = 0, mb = 0, ab = 0, aa = 0, bb = 0; const l = []; for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const k = (Math.floor(n / N) * M + j) * N * M + (n % N) * M + i; l.push(k); ma += A[k] / M / M; mb += B[k] / M / M; } for (const k of l) { ab += (A[k] - ma) * (B[k] - mb); aa += (A[k] - ma) ** 2; bb += (B[k] - mb) ** 2; }
    if (aa < 25 * 30 && bb < 25 * 30) continue; rough++; if (ab > 0.75 * Math.sqrt(aa * bb)) same++; // (a bonnet or a wall is the same everywhere: that says nothing)
  }
  return rough >= 4 ? same / rough : null;
}
const stays = (a, b, d, g) => alike(a, b, d, g) >= 0.45;
// "These cars are not moving" (2 January 2027). People who walked close past a parked van hid half of it, and it counted as one that drives. So a car only counts when it's seen to go: it moves along, or its place is
// empty at another moment: something else to be seen there, no car, and nobody who stands in front of it.
const over = (d, e) => { const w = Math.min(d.x + d.w, e.x + e.w) - Math.max(d.x, e.x), h = Math.min(d.y + d.h, e.y + e.h) - Math.max(d.y, e.y); return w > 0 && h > 0 ? w * h / (d.w * d.h) : 0; };
function drives(d, s, o, g, lim, cars) {
  const like = s.pic && o.pic ? alike(s.pic, o.pic, d, g) : null, at = Object.assign({}, d, { x: d.x + g.x, y: d.y + g.y }); if (like !== null && like >= 0.3 && !(s.bare && s.bare(d, o))) return false;
  const along = (e) => { const l = e.x - at.x, r = l + e.w - d.w, t = e.y - at.y, b = t + e.h - d.h, go = (p, q) => p * q > 0 && Math.min(Math.abs(p), Math.abs(q)) > lim; return Math.max(e.w, d.w) < Math.min(e.w, d.w) * 1.8 && (go(l, r) || go(t, b)) && over(at, e) < 0.6; };
  if (cars.some(along)) return true; return like !== null && !cars.some((e) => over(at, e) > 0.25 || over(e, at) > 0.5) && !o.l.some((e) => !CARS.includes(e.is) && over(at, e) > 0.12);
}
// Is it the same one in the same place? Somebody who walks in front of it hides a part of it, so two sides of it will do (not one that is cut off by the edge of the picture).
function stands(d, e, g, lim) {
  const a = { l: d.x + g.x, r: d.x + d.w + g.x, t: d.y + g.y, b: d.y + d.h + g.y }, c = { l: e.x, r: e.x + e.w, t: e.y, b: e.y + e.h }, same = (k) => Math.abs(a[k] - c[k]) < lim && a[k] > 0.01 && a[k] < 0.99;
  const w = Math.min(a.r, c.r) - Math.max(a.l, c.l), h = Math.min(a.b, c.b) - Math.max(a.t, c.t); return (same('l') || same('r')) && (same('t') || same('b')) && w > 0 && h > 0 && w * h > Math.min(d.w * d.h, e.w * e.h) * 0.7 && Math.max(d.w, e.w) < Math.min(d.w, e.w) * 2;
}
// A van that goes by on a lawn or a road, and the same lawn without it: that can look alike enough to take it for parked (2 January 2027). So where it isn't plain, the place is looked at closely in the other picture:
// no vehicle to be seen there at all, and it has gone. Gives back (d, o) -> true when the place of d is empty in the picture o.
async function emptied(look, shots) {
  const got = new Map(); let n = 0;
  for (const s of shots) for (const d of s.l) { if (!CARS.includes(d.is)) continue; for (const o of shots) {
    if (o === s || Math.abs(o.t - s.t) < 0.3 || n >= 12) continue; const g = s.turn(o); if (!g) continue; if (o.l.some((e) => CARS.includes(e.is) && stands(d, e, g, Math.max(g.x || g.y ? 0.03 : 0.012, d.w * 0.07)))) continue; const like = alike(s.pic, o.pic, d, g); if (like === null || like < 0.3 || like >= 0.8) continue;
    const at = Object.assign({}, d, { x: d.x + g.x, y: d.y + g.y }), p = o.pic, sq = [1.25, 1.8].map((q) => { const side = Math.max(260, at.w * p.w * q, at.h * p.h * q); return { x: (at.x + at.w / 2) * p.w - side / 2, y: (at.y + at.h / 2) * p.h - side / 2, side }; }); n++;
    got.set(s.t + '|' + o.t + '|' + d.x + '|' + d.y, !(await look(p, sq, 0.12)).some((e) => (CARS.includes(e.is) && (over(at, e) > 0.25 || over(e, at) > 0.5)) || (e.is === 'person' && e.sure > 0.4 && over(at, e) > 0.12)));
  } } return (s) => (d, o) => !!got.get(s.t + '|' + o.t + '|' + d.x + '|' + d.y);
}
// shots: [{ t, l: what was seen, views: where something moved just then, turn(o): how far the whole picture went between it and another }] -> what really moved. A car that is in the same place twice is
// parked, whatever moves in front of it, and so is one that isn't seen to go; a person counts as well when they stand there. A faint bike counts with somebody on it, or when it's seen in two places.
function movers(shots) {
  const out = []; shots.forEach((s, n) => { for (const d of s.l) {
    if (d.is === 'bike' && ((d.sure < 0.6 && !s.l.some((e) => e.is === 'person' && over(e, d) > 0.1) && !shots.some((o) => o !== s && o.l.some((e) => e.is === 'bike' && e.sure >= 0.4 && over(d, e) < 0.5))) || s.l.some((e) => CARS.includes(e.is) && e.sure > d.sure && over(d, e) > 0.6 && over(e, d) > 0.6))) continue; const car = CARS.includes(d.is), near = s.views.some((v) => within(d, v, 0.01) && d.w < v.w * 2.2); let still = 0, moved = 0, gone = 0;
    shots.forEach((o, m) => { if (m === n || Math.abs(o.t - s.t) < 0.3) return; const g = s.turn ? s.turn(o) : { x: 0, y: 0 }; if (!g) return; const lim = Math.max(g.x || g.y ? 0.03 : 0.012, d.w * 0.07), same = o.l.filter((e) => e.is === d.is || (CARS.includes(e.is) && car)); if (car && (same.some((e) => stands(d, e, g, lim)) || (s.pic && o.pic && stays(s.pic, o.pic, d, g) && !(s.bare && s.bare(d, o))))) { still++; return; } if (car && drives(d, s, o, g, lim, same)) gone++; const go = same.map((e) => Math.max(Math.abs(e.x - d.x - g.x), Math.abs(e.x + e.w - d.x - d.w - g.x), Math.abs(e.y - d.y - g.y), Math.abs(e.y + e.h - d.y - d.h - g.y))); if (go.some((x) => x < lim)) still++; else if (go.some((x) => x < 0.5)) moved++; });
    if (car && (still || !gone)) out.parked = true;
    if (car ? still || !gone || d.sure < (moved ? 0.4 : 0.5) : d.is === 'person' ? !(near || (moved && d.sure > 0.5) || d.sure > 0.7) : still || !(near || moved) || d.sure < 0.5) continue; out.push(Object.assign({ shot: n, at: s.t, near }, d));
  } });
  const all = out; const l = out.filter((d) => !(PETS.includes(d.is) && out.some((p) => p.shot === d.shot && p.is === 'person' && within(d, p, 0) && d.h > p.h * 0.6))); l.parked = !!all.parked && !l.some((d) => CARS.includes(d.is)); return l; // (somebody who bends down isn't a dog)
}
// In a few words, for the list: "White car", "2 people and a dog".
function words(l, shots, dim, ride) { const name = (k) => (k === 'pet' ? 'animal' : k);
  const by = {}; for (const d of l) { const k = d.is === 'bike' ? 'person' : d.is, n = by[k] = by[k] || {}; if (d.is !== 'bike') (n[d.shot] = n[d.shot] || []).push(d); else n.bike = 1; } if (ride && by.person && !by.person.bike) by.person.bike = 2; const out = [];
  for (const k of ['person', 'truck', 'car', 'dog', 'cat', 'horse', 'sheep', 'pet']) { const n = by[k]; if (!n) continue; const bike = n.bike; delete n.bike; const some = Object.values(n).sort((a, b) => b.length - a.length)[0] || [], most = Math.max(1, some.length);
    if (k === 'truck' && by.car && l.filter((d) => d.is === 'car').length > l.filter((d) => d.is === 'truck').length) continue; if (k === 'car' && by.truck && out.some((t) => /truck/.test(t))) continue; // (the same one, taken for a car in one picture and a truck in the next)
    const big = l.filter((d) => d.is === k).sort((a, b) => b.w * b.h - a.w * a.h)[0], c = big && CARS.includes(k) && !dim && most === 1 ? colour(shots[big.shot].pic, big).name : ''; out.push(k === 'person' ? (most > 1 ? most + ' people' : 'person') + (bike ? (most > 1 ? ' on bikes' : ' on a bike') + (bike > 1 ? ' or scooter' + (most > 1 ? 's' : '') : '') : '') : most > 1 ? most + ' ' + (k === 'sheep' ? k : name(k) + 's') : (c ? c + ' ' : '') + name(k)); }
  const t = out.map((x, i) => (i && !/^\d/.test(x) ? (/^[aeiou]/.test(x) ? 'an ' : 'a ') + x : x)); return t.length > 1 ? t.slice(0, -1).join(', ') + ' and ' + t[t.length - 1] : t[0] || '';
}
const size = (d) => Math.max(0.0001, (Math.min(1, d.x + d.w) - Math.max(0, d.x)) * (Math.min(1, d.y + d.h) - Math.max(0, d.y)));
// A recording: views are the places and moments something moved ({ t, x, y, w, h }, in shares of the picture). Gives back { kinds, what, l }.
// all: look through the whole of it as well. An Arlo only starts when somebody is there already: when they stand at the door the whole time, nothing seems to move but the door behind them
// ("we walked past the doorbell a lot tonight and there's none", 1 January 2027).
// others: recordings of that camera at other hours, to tell the garden from people (core/eye/garden.js; only for a camera outside).
async function recording(look, { file, views, len, dim, all, others, early, spots }) {
  const at = [], put = (t) => { const o = at.find((x) => Math.abs(x.t - t) < 0.12); if (o) return o; const n = { t, views: [] }; at.push(n); return n; }, end = Math.max(0.1, len - 0.3); for (const v of views) put(Math.max(0, Math.min(end, v.t))).views.push(v);
  const m = views[views.length >> 1] || { t: len / 2 }, first = put(Math.max(0, Math.min(end, m.t))), other = at.filter((x) => Math.abs(x.t - first.t) > 0.8).sort((a, b) => Math.abs(b.t - first.t) - Math.abs(a.t - first.t))[0] || put(m.t > len / 2 ? len * 0.25 : len * 0.8); first.all = other.all = true; if (all) for (let i = 0, n = Math.max(3, Math.min(6, Math.round(len / 4))); i < n; i++) { const t = end * (i + 0.5) / n, near = at.find((x) => Math.abs(x.t - t) < 0.8); (near || put(t)).all = true; }
  const shots = []; for (const s of at.sort((a, b) => a.t - b.t)) { let pic; try { pic = await frame(file, s.t); } catch (e) { continue; } const sq = s.views.filter((v) => v.w < 0.9).map((v) => around(v, pic.w, pic.h)).concat(s.all ? tiles(pic.w, pic.h) : []); if (!sq.length) continue; const l = await look(pic, sq, undefined, true); shots.push(Object.assign(s, { pic, grey: small(pic), l: l.filter((d) => d.is !== 'pet'), pets: l.filter((d) => d.is === 'pet') })); } if (!shots.length) throw new Error('No picture there');
  const turned = new Map(), turn = (a) => (b) => { const k = shots.indexOf(a) * 99 + shots.indexOf(b); if (!turned.has(k)) turned.set(k, moved(a.grey, b.grey)); return turned.get(k); }; for (const s of shots) s.turn = turn(s); const bare = await emptied(look, shots); for (const s of shots) s.bare = bare(s);
  const was = movers(shots), some = await real(look, file, shots, was.filter((d) => !(PETS.includes(d.is) && large(d) && unsure(d)) || was.some((p) => p.is === 'person' && p.sure >= 0.8)), len); if (!some.some((d) => PETS.includes(d.is))) some.push(...await animals({ around, frame }, look, file, shots, len)); const g = others && some.length ? await garden.weed({ frame, alike, moved, small }, look, file, shots, some, len, others, { early, spots }) : { l: some, bush: [] }, l = g.l, ride = await riding(look, shots, l), kinds = [...new Set(l.filter((d) => d.is !== 'board').map(sortOf))]; if (ride && !kinds.includes('bike')) kinds.push('bike'); if (kinds.includes('bike') && !kinds.includes('person')) kinds.push('person'); if (kinds.includes('car') && kinds.includes('truck')) kinds.splice(kinds.indexOf(l.filter((d) => d.is === 'truck').length * 2 > l.filter((d) => d.is === 'car').length ? 'car' : 'truck'), 1);
  const beasts = l.filter((d) => PETS.includes(d.is)), tell = beasts.length ? await pet.which(look, shots.map((s) => s.pic), beasts) : undefined, is = pet.sort(tell); // (one animal, whatever it was taken for from one picture to the next: not "a dog and a sheep")
  const say = words(l.filter((d) => d.is !== 'board').map((d) => (PETS.includes(d.is) ? Object.assign({}, d, { is }) : d)), shots, dim, ride); const sure = ride ? { bike: Math.round(ride * 100) / 100 } : {}; for (const d of l) { const k = sortOf(d); if (kinds.includes(k) || CARS.includes(k)) sure[kinds.includes(k) ? k : kinds.find((y) => CARS.includes(y))] = Math.max(sure[kinds.includes(k) ? k : kinds.find((y) => CARS.includes(y))] || 0, Math.round(d.sure * 100) / 100); } // Where it's to be seen best: for the picture in the list.
  const main = ['person', 'bike', 'animal', 'car', 'truck'].find((k) => l.some((d) => sortOf(d) === k)), top = l.filter((d) => sortOf(d) === main).sort((a, b) => b.sure * Math.sqrt(size(b)) - a.sure * Math.sqrt(size(a)))[0]; return { kinds, sure, at: top && { is: main, t: shots[top.shot].t, x: Math.max(0, top.x), y: Math.max(0, top.y), w: Math.min(1, top.x + top.w) - Math.max(0, top.x), h: Math.min(1, top.y + top.h) - Math.max(0, top.y) }, what: say ? say[0].toUpperCase() + say.slice(1) : '', l, tell, parked: was.parked, doubt: some.length < was.length || !!g.unsure, bush: g.bush.length ? g.bush : undefined, unsure: g.unsure || undefined };
}
// "I want them to be on the hub as soon as possible" (2 January 2027). Going through all of a recording takes a tablet half a minute and more. Who is plain to see is known after a picture or two: that is enough for the
// list, and the rest is found out after that. views: where and when something moved, when that is known; else whole pictures, from the beginning (an Arlo starts when somebody is there).
// Somebody or an animal: plain to see, or seen twice in the same size at another place. A car: only when it's seen to go.
async function peek(look, { file, views, len, spots }) {
  const end = Math.max(0.1, len - 0.3), at = (views && views.length ? views.slice(0, 3) : [0.5, 2.2, len * 0.45, len * 0.75].filter((t, i, l) => t < end && (!i || t > l[i - 1] + 0.8)).map((t) => ({ t }))), shots = [], wide = (d) => d.w * shots[d.shot].pic.w / (d.h * shots[d.shot].pic.h);
  for (const v of at) {
    let pic; try { pic = await frame(file, Math.max(0, Math.min(end, v.t))); } catch (e) { continue; } const part = v.w && v.w < 0.9, l = await look(pic, part ? [around(v, pic.w, pic.h)] : tiles(pic.w, pic.h), undefined, true), me = { t: v.t, pic, l }; shots.push(me);
    const all = shots.flatMap((s, n) => s.l.map((d) => Object.assign({ shot: n }, d))), far = (d, e) => Math.hypot(e.x + e.w / 2 - d.x - d.w / 2, e.y + e.h / 2 - d.y - d.h / 2), like = (d, e) => e.shot !== d.shot && sortOf(e) === sortOf(d) && Math.abs(Math.log(e.h / d.h)) < 0.3 && Math.abs(Math.log(e.w / d.w)) < 0.45;
    const goes = (d, least, way) => all.some((e) => like(d, e) && e.sure >= least && far(d, e) > (way || 0.06)), left = (d, e) => !shots[e.shot].l.some((o) => CARS.includes(o.is) && (over(d, o) > 0.25 || over(o, d) > 0.5)) && !stays(shots[d.shot].pic, shots[e.shot].pic, d, { x: 0, y: 0 });
    const good = all.filter((d) => { const k = sortOf(d); if (k === 'person') return (d.sure >= 0.8 && !unsure(d, wide(d)) && !garden.known(spots, d)) || (d.sure >= 0.6 && goes(d, 0.55)); if (k === 'animal') return d.sure >= 0.9 || (d.sure >= 0.72 && goes(d, 0.6, 0.1)); return CARS.includes(k) && d.sure >= 0.6 && all.some((e) => e.shot !== d.shot && CARS.includes(e.is) && e.sure >= 0.6 && Math.abs(Math.log(e.h / d.h)) < 0.3 && far(d, e) > 0.15 && left(d, e) && left(e, d)); });
    if (good.length) { const top = good.sort((a, b) => b.sure * Math.sqrt(size(b)) - a.sure * Math.sqrt(size(a)))[0], kinds = [...new Set(good.map(sortOf))].filter((k, i, q) => !(k === 'car' && q.includes('truck'))); return { kinds, at: { t: shots[top.shot].t, x: Math.max(0, top.x), y: Math.max(0, top.y), w: Math.min(1, top.x + top.w) - Math.max(0, top.x), h: Math.min(1, top.y + top.h) - Math.max(0, top.y) } }; }
  } return { kinds: [] };
}
// Where could somebody else have seen a person here, when this eye saw nobody? The places that look a little like one, at four moments, the likeliest first: [{ t, x, y, w, h, sure, n: at how many of the moments }]
async function faint(look, { file, len }) {
  const l = []; for (const k of [0.1, 0.35, 0.6, 0.85]) { const t = Math.max(0, len * k); let pic; try { pic = await frame(file, t); } catch (e) { continue; } for (const d of await look(pic, tiles(pic.w, pic.h), 0.12)) { if (d.is !== 'person' || d.w * d.h > 0.4) continue; const s = l.find((e) => over(e, d) > 0.5 && over(d, e) > 0.5); if (s) { if (s.t !== t) s.n++; if (d.sure > s.sure) Object.assign(s, { t, x: d.x, y: d.y, w: d.w, h: d.h, sure: d.sure }); } else l.push({ t, x: d.x, y: d.y, w: d.w, h: d.h, sure: d.sure, n: 1 }); } }
  return l.sort((a, b) => b.sure * b.n - a.sure * a.n).slice(0, 4);
}
// "Front lawn picked up a bug and classed it as a person, can you filter out the bugs" (1 January 2027). A moth in front of the lens or a spider on it can have the shape of somebody in one picture. Somebody
// real is still there a moment before and after, in the same shape: so when it isn't sure, it looks again just there. Gives back the ones that are real.
// (Tried with a hundred real insects cut out of photos and put in front of a lens, and a hundred people: somebody is slim and upright, or plain to see every time; an insect is broad, and there one moment and gone
// the next. "wide" is the width in heights; "two" how sure it was at the two best of the other looks.)
const unsure = (d, wide) => (PETS.includes(d.is) ? d.sure < 0.9 : d.is === 'person' ? d.sure < (wide < SLIM ? 0.7 : 0.9) : false), edge = (d) => d.x < 0.01 || d.x + d.w > 0.99 || d.y + d.h > 0.99;
const holds = (d, wide, two) => (PETS.includes(d.is) ? two >= 0.6 : wide < SLIM ? two >= 0.4 : edge(d) ? two >= 0.5 && d.sure + 2 * two >= 1.6 : d.sure + 2 * two >= 1.89);
// Somebody who runs or rides is out of that place half a second later: people on a bike were thrown away with the insects (2 January 2027). But they were seen somewhere else, just as large, in another picture: that counts
// as a look. The surest of each of the other pictures.
function others(l, d) { const by = new Map(); for (const e of l) if (e.shot !== d.shot && sortOf(e) === sortOf(d) && Math.abs(Math.log(e.h / d.h)) < 0.3 && Math.abs(Math.log(e.w / d.w)) < 0.45) by.set(e.shot, Math.max(by.get(e.shot) || 0, e.sure)); return [...by.values()]; }
async function real(look, file, shots, l, len) {
  const out = [], good = new Set(), wide = (d) => d.w * shots[d.shot].pic.w / (d.h * shots[d.shot].pic.h), tried = {}; for (const d of l) if (!unsure(d, wide(d))) good.add(sortOf(d));
  for (const d of l.slice().sort((a, b) => b.sure - a.sure)) {
    if (good.has(sortOf(d))) { out.push(d); continue; } tried[sortOf(d)] = (tried[sortOf(d)] || 0) + 1; if (tried[sortOf(d)] > 4) continue; const s = shots[d.shot], seen = others(l, d);
    for (const dt of [-0.35, 0.35, -0.7, 0.7]) {
      const t = s.t + dt; if (t < 0 || t > len - 0.2) continue; let p; try { p = await frame(file, t); } catch (e) { continue; } const side = Math.min(Math.max(p.w, p.h), Math.max(260, d.h * p.h * 1.7, d.w * p.w * 1.7)), x = (d.x + d.w / 2) * p.w - side / 2, y = (d.y + d.h / 2) * p.h - side / 2;
      const same = (await look(p, [{ x, y, side }], 0.2)).filter((e) => sortOf(e) === sortOf(d) && Math.abs(Math.log(e.h / d.h)) < 0.5).sort((a, b) => b.sure - a.sure)[0]; seen.push(same ? same.sure : 0);
    }
    seen.sort((a, b) => b - a); const two = ((seen[0] || 0) + (seen[1] || 0)) / 2; d.again = two;
    if (holds(d, wide(d), two)) { good.add(sortOf(d)); out.push(d); }
  }
  return l.filter((d) => out.includes(d));
}
// "Can I have a scooter and motorbike group too" (1 January 2027). Under somebody's feet: wheels? A scooter is thin, so it's looked at from close by, and it has to be there in two pictures (or to be plain).
// (Shoes and their shadow look like a board as well, but a very flat one.)
// Gives back how sure it is, or 0.
async function riding(look, shots, l) {
  const at = []; for (const d of l.filter((x) => x.is === 'person').sort((a, b) => b.w * b.h - a.w * a.h)) if (at.filter((x) => x.shot === d.shot).length < 2 && at.length < 6) at.push(d); const seen = new Map();
  for (const d of at) {
    const p = shots[d.shot].pic, side = Math.max(160, d.h * p.h * 1.5), low = d.y + d.h; for (const e of await look(p, [{ x: (d.x + d.w / 2) * p.w - side / 2, y: (d.y + d.h * 0.6) * p.h - side / 2, side }], 0.22)) {
      if (e.is !== 'bike' && e.is !== 'board') continue; const x = e.x + e.w / 2, b = e.y + e.h; if (x < d.x - d.w * 0.3 || x > d.x + d.w * 1.3 || Math.abs(b - low) > d.h * 0.2 || e.h > d.h * 0.9 || e.h < d.h * 0.25 || e.w > Math.max(d.w * 2.6, d.h * p.h / p.w * 1.3)) continue; seen.set(d.shot, Math.max(seen.get(d.shot) || 0, e.sure)); } }
  const s = [...seen.values()].sort((a, b) => b - a); return s[0] >= 0.5 || (s.length > 1 && s[1] >= 0.3) ? s[0] : 0;
}
// The camera itself turned between two pictures? Mostly it didn't: then that is quickly seen, and there is nothing to work out.
function moved(a, b) { let s = 0, n = 0; for (let i = 0; i < a.length; i++) s += b[i] - a[i]; s = Math.max(-25, Math.min(25, s / a.length)); for (let i = 0; i < a.length; i++) if (Math.abs(b[i] - a[i] - s) < 9) n++; return n > a.length * 0.7 ? { x: 0, y: 0 } : shifted(a, b); }
// Sharp pictures of something that went past, close up.
async function vehicles(look, { pics, dim, wide }) {
  const out = []; for (let n = 0; n < pics.length && n < 3; n++) { const p = await jpeg(Buffer.from(pics[n])), long = Math.max(p.w, p.h), side = Math.min(p.w, p.h), at = (s) => ({ x: (p.w - s) / 2, y: (p.h - s) / 2, side: s }); let l = (await look(p, (wide ? tiles(p.w, p.h) : []).concat(at(long)), 0.22)).filter((d) => CARS.includes(d.is)); if (!l.length && !wide && long > side * 1.2) l = (await look(p, [at(side)], 0.22)).filter((d) => CARS.includes(d.is));
    for (const d of l) { const c = colour(p, d), k = (v) => Math.round(Math.max(0, Math.min(1, v)) * 1000); out.push({ n, body: d.is, sure: Math.round(d.sure * 100), box: [k(d.y), k(d.x), k(d.y + d.h), k(d.x + d.w)], colour: dim ? '' : c.name, dark: c.dark, light: c.light, strong: c.strong }); } } return out;
}
// Is the animal in a recording that was sorted before a dog or a cat?
const which = async (look, { file, at, len }) => ({ tell: await pet.again({ frame, tiles }, look, file, at, len) });
module.exports = { SQUARE, peek, faint, which, unsure, holds, others, riding, stays, alike, recording, vehicles, movers, emptied, words, colour, around, tiles, moved, ppm, jpeg, frame, stands: (look, a) => garden.stands({ frame, alike, moved, small }, look, a) };
