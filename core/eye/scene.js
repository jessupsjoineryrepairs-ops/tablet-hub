'use strict';
// What moved in a recording, and what went past a camera: worked out on the tablet itself from what its own eye sees (run.js). This runs in the eye's own process.
const { spawn } = require('child_process'), { shifted, W, H } = require('../shifted');

// ---- Pictures as plain numbers ----
function ppm(b) { const m = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(b.toString('latin1', 0, 40)); if (!m) throw new Error('No picture there'); const w = Number(m[1]), h = Number(m[2]), px = b.subarray(m[0].length, m[0].length + w * h * 3); if (px.length < w * h * 3) throw new Error('No picture there'); return { px, w, h }; }
function ff(args, input) {
  return new Promise((ok, no) => {
    const p = spawn(process.env.HUB_FFMPEG || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '2'].concat(args, ['-frames:v', '1', '-vf', 'scale=w=-2:h=min(1080\\,ih)', '-f', 'image2pipe', '-c:v', 'ppm', 'pipe:1']), { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'ignore'] }), l = [], t = setTimeout(() => p.kill('SIGKILL'), 20000);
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

const CARS = ['car', 'truck'], PETS = ['dog', 'cat', 'horse', 'sheep'], sortOf = (d) => (d.is === 'bike' ? 'person' : CARS.includes(d.is) ? d.is : PETS.includes(d.is) ? 'animal' : d.is);
const mid = (d) => [d.x + d.w / 2, d.y + d.h / 2], within = (d, v, m) => { const [x, y] = mid(d); return x > v.x - m && x < v.x + v.w + m && y > v.y - m && y < v.y + v.h + m; };
// shots: [{ t, l: what was seen, views: where something moved just then, turn(o): how far the whole picture went between it and another }] -> what really moved. A car that is in the same place twice is
// parked, whatever moves in front of it; a person counts as well when they stand there.
function movers(shots) {
  const out = []; shots.forEach((s, n) => { for (const d of s.l) {
    const car = CARS.includes(d.is), near = s.views.some((v) => within(d, v, 0.01) && d.w < v.w * 2.2); let still = 0, moved = 0;
    shots.forEach((o, m) => { if (m === n || Math.abs(o.t - s.t) < 0.3) return; const g = s.turn ? s.turn(o) : { x: 0, y: 0 }; if (!g) return; const lim = Math.max(g.x || g.y ? 0.03 : 0.012, d.w * 0.07), same = o.l.filter((e) => e.is === d.is || (CARS.includes(e.is) && car)), go = same.map((e) => Math.max(Math.abs(e.x - d.x - g.x), Math.abs(e.x + e.w - d.x - d.w - g.x), Math.abs(e.y - d.y - g.y), Math.abs(e.y + e.h - d.y - d.h - g.y))); if (go.some((x) => x < lim)) still++; else if (go.some((x) => x < 0.5)) moved++; });
    if (car ? still || !(near || (moved && d.sure > 0.55)) || (!moved && d.sure < 0.5) : d.is === 'person' ? !(near || (moved && d.sure > 0.5) || d.sure > 0.7) : still || !(near || moved) || d.sure < 0.5) continue; out.push(Object.assign({ shot: n, near }, d));
  } });
  return out.filter((d) => !(PETS.includes(d.is) && out.some((p) => p.shot === d.shot && p.is === 'person' && within(d, p, 0) && d.h > p.h * 0.6))); // (somebody who bends down isn't a dog)
}
// In a few words, for the list: "White car", "2 people and a dog".
function words(l, shots, dim) {
  const by = {}; for (const d of l) { const k = d.is === 'bike' ? 'person' : d.is, n = by[k] = by[k] || {}; if (d.is !== 'bike') (n[d.shot] = n[d.shot] || []).push(d); else n.bike = 1; } const out = [];
  for (const k of ['person', 'truck', 'car', 'dog', 'cat', 'horse', 'sheep']) { const n = by[k]; if (!n) continue; const bike = n.bike; delete n.bike; const some = Object.values(n).sort((a, b) => b.length - a.length)[0] || [], most = Math.max(1, some.length);
    if (k === 'truck' && by.car && l.filter((d) => d.is === 'car').length > l.filter((d) => d.is === 'truck').length) continue; if (k === 'car' && by.truck && out.some((t) => /truck/.test(t))) continue; // (the same one, taken for a car in one picture and a truck in the next)
    const big = l.filter((d) => d.is === k).sort((a, b) => b.w * b.h - a.w * a.h)[0], c = big && CARS.includes(k) && !dim && most === 1 ? colour(shots[big.shot].pic, big).name : ''; out.push(k === 'person' ? (most > 1 ? most + ' people' : 'person') + (bike ? (most > 1 ? ' on bikes' : ' on a bike') : '') : most > 1 ? most + ' ' + (k === 'sheep' ? k : k + 's') : (c ? c + ' ' : '') + k); }
  const t = out.map((x, i) => (i && !/^\d/.test(x) ? (/^[aeiou]/.test(x) ? 'an ' : 'a ') + x : x)); return t.length > 1 ? t.slice(0, -1).join(', ') + ' and ' + t[t.length - 1] : t[0] || '';
}
// A recording: views are the places and moments something moved ({ t, x, y, w, h }, in shares of the picture). Gives back { kinds, what, l }.
async function recording(look, { file, views, len, dim }) {
  const at = [], put = (t) => { const o = at.find((x) => Math.abs(x.t - t) < 0.12); if (o) return o; const n = { t, views: [] }; at.push(n); return n; }, end = Math.max(0.1, len - 0.3); for (const v of views) put(Math.max(0, Math.min(end, v.t))).views.push(v);
  const m = views[views.length >> 1] || { t: len / 2 }, first = put(Math.max(0, Math.min(end, m.t))), other = at.filter((x) => Math.abs(x.t - first.t) > 0.8).sort((a, b) => Math.abs(b.t - first.t) - Math.abs(a.t - first.t))[0] || put(m.t > len / 2 ? len * 0.25 : len * 0.8); first.all = other.all = true;
  const shots = []; for (const s of at.sort((a, b) => a.t - b.t)) { let pic; try { pic = await frame(file, s.t); } catch (e) { continue; } const sq = s.views.filter((v) => v.w < 0.9).map((v) => around(v, pic.w, pic.h)).concat(s.all ? tiles(pic.w, pic.h) : []); if (!sq.length) continue; shots.push(Object.assign(s, { pic, grey: small(pic), l: await look(pic, sq) })); } if (!shots.length) throw new Error('No picture there');
  const turned = new Map(), turn = (a) => (b) => { const k = shots.indexOf(a) * 99 + shots.indexOf(b); if (!turned.has(k)) turned.set(k, moved(a.grey, b.grey)); return turned.get(k); }; for (const s of shots) s.turn = turn(s);
  const l = movers(shots), kinds = [...new Set(l.map(sortOf))]; if (kinds.includes('car') && kinds.includes('truck')) kinds.splice(kinds.indexOf(l.filter((d) => d.is === 'truck').length * 2 > l.filter((d) => d.is === 'car').length ? 'car' : 'truck'), 1);
  const say = words(l, shots, dim); const sure = {}; for (const d of l) { const k = sortOf(d); if (kinds.includes(k) || CARS.includes(k)) sure[kinds.includes(k) ? k : kinds.find((y) => CARS.includes(y))] = Math.max(sure[kinds.includes(k) ? k : kinds.find((y) => CARS.includes(y))] || 0, Math.round(d.sure * 100) / 100); } return { kinds, sure, what: say ? say[0].toUpperCase() + say.slice(1) : '', l };
}
// The camera itself turned between two pictures? Mostly it didn't: then that is quickly seen, and there is nothing to work out.
function moved(a, b) { let s = 0, n = 0; for (let i = 0; i < a.length; i++) s += b[i] - a[i]; s = Math.max(-25, Math.min(25, s / a.length)); for (let i = 0; i < a.length; i++) if (Math.abs(b[i] - a[i] - s) < 9) n++; return n > a.length * 0.7 ? { x: 0, y: 0 } : shifted(a, b); }
// Sharp pictures of something that went past, close up.
async function vehicles(look, { pics, dim, wide }) {
  const out = []; for (let n = 0; n < pics.length && n < 3; n++) { const p = await jpeg(Buffer.from(pics[n])), long = Math.max(p.w, p.h), side = Math.min(p.w, p.h), at = (s) => ({ x: (p.w - s) / 2, y: (p.h - s) / 2, side: s }); let l = (await look(p, (wide ? tiles(p.w, p.h) : []).concat(at(long)), 0.22)).filter((d) => CARS.includes(d.is)); if (!l.length && !wide && long > side * 1.2) l = (await look(p, [at(side)], 0.22)).filter((d) => CARS.includes(d.is));
    for (const d of l) { const c = colour(p, d), k = (v) => Math.round(Math.max(0, Math.min(1, v)) * 1000); out.push({ n, body: d.is, sure: Math.round(d.sure * 100), box: [k(d.y), k(d.x), k(d.y + d.h), k(d.x + d.w)], colour: dim ? '' : c.name, dark: c.dark, light: c.light, strong: c.strong }); } } return out;
}
module.exports = { recording, vehicles, movers, words, colour, around, tiles, moved, ppm, jpeg, frame };
