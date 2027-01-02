'use strict';
// Designs made for Nanoleaf panels, painted onto the panels as they really hang (core/panels.js).
// A painted design gives each panel its own list of frames [colour, time]: fade to that colour over so many tenths of a second, round and round.
// Each one also has a `move`: Nanoleaf's own movement in the same colours, for panels that won't take the painted one.
const { roles } = require('./panels');
const wreaths = require('./wreaths');
const { hsvToRgb, rgbToHex, hexToRgb } = require('./color');
const myfx = require('./myfx'), effects = require('../public/effects.js');

// Nanoleaf's movements. transTime: from one colour to the next, delayTime: how long it stays (tenths of a second).
const MOVES = {
  random: { id: 'ba632d3e-9c2b-4413-a965-510c839b3f71', name: 'Random' }, flow: { id: '027842e4-e1d6-4a4c-a731-be74a1ebd4cf', name: 'Flow' },
  wheel: { id: '6970681a-20b5-4c5e-8813-bdaebc4ee4fa', name: 'Wheel' }, highlight: { id: '70b7c636-6bf8-491f-89c1-f4103508d642', name: 'Highlight' },
  fade: { id: 'b3fd723a-aae8-4c99-bf2b-087159e0ef53', name: 'Fade' }, explode: { id: '713518c1-d560-47db-8991-de780af71d1e', name: 'Explode' },
};
const moveName = (uuid) => { const m = Object.values(MOVES).find((x) => x.id === String(uuid || '').toLowerCase()); return m ? m.name : null; };

const TAU = Math.PI * 2;
const mix = (a, b, t) => { t = Math.max(0, Math.min(1, t)); return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)); };
const dim = (c, v) => mix([0, 0, 0], c, v);
const hsv = (h, s, v) => { const c = hsvToRgb(((h % 360) + 360) % 360, s, v == null ? 1 : v); return [c.r, c.g, c.b].map(Math.round); };
const wave = (u) => 0.5 + 0.5 * Math.sin(TAU * u);
const ramp = (list, t) => { const n = Math.max(0, Math.min(0.9999, t)) * (list.length - 1), i = Math.floor(n); return mix(list[i], list[i + 1], n - i); };
// The same "random" numbers every time, so a design looks the same whenever it's picked.
const dice = (seed) => { let s = (seed * 7919 + 13) % 233280; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; };

// Frames from colours looked at n times during one round; long stretches of one colour become one frame.
function tidy(list) {
  const out = [];
  for (const [c, t] of list) {
    const a = out[out.length - 1], b = out[out.length - 2];
    if (a && b && String(a[0]) === String(c) && String(b[0]) === String(c)) a[1] += t; else out.push([c, t]);
  }
  return out;
}
const film = (n, t, colour) => (p, all) => tidy(Array.from({ length: n }, (_, i) => [colour(p, i / n, i, all), t]));

// Without rings: from panel to panel along the longest way through them that visits none twice, starting on the left.
function chain(all) {
  const gap = (a, b) => Math.hypot(a.px - b.px, a.py - b.py), D = Math.min(...all.map((a) => Math.min(...all.filter((b) => b !== a).map((b) => gap(a, b)), Infinity)));
  const next = new Map(all.map((a) => [a, all.filter((b) => b !== a && gap(a, b) < D * 1.3).sort((p, q) => p.px - q.px)])), ends = all.slice().sort((a, b) => next.get(a).length - next.get(b).length || a.px - b.px);
  let best = [], tries = 0;
  const walk = (way) => { if (way.length > best.length) best = way.slice(); if (best.length === all.length || ++tries > 20000) return; for (const p of next.get(way[way.length - 1])) if (!way.includes(p)) { way.push(p); walk(way); way.pop(); } };
  for (const p of ends) { walk([p]); if (best.length === all.length) break; }
  if (best.length < all.length * 0.5) best = all.slice().sort((a, b) => a.px - b.px || a.py - b.py); // panels far apart
  if (best[0].px > best[best.length - 1].px) best.reverse();
  return best.map((p) => p.id);
}

// The way a comet flies: round each outer ring, over the links, through the middle ring to the next one.
function route(all) {
  if (!all.length || all[0].rings < 2) return chain(all);
  const gap = (a, b) => Math.hypot(a.px - b.px, a.py - b.py), leaf = (r) => all.filter((p) => p.role === 'leaf' && p.ring === r).sort((a, b) => a.k - b.k);
  const hub = leaf(all[0].hub), outer = Array.from({ length: all[0].rings }, (_, r) => r).filter((r) => r !== all[0].hub);
  const near = (list, p) => list.reduce((m, q) => (gap(q, p) < gap(m, p) ? q : m)), out = [];
  const links = new Map(outer.map((r) => [r, []]));
  for (const p of all.filter((q) => q.role === 'link')) links.get(outer.reduce((m, r) => (gap(near(leaf(r), p), p) < gap(near(leaf(m), p), p) ? r : m))).push(p);
  const door = (r) => { // the ring's own way out, the links from there, and where they reach the middle ring
    const ls = links.get(r), from = ls.length ? ls : hub, exit = leaf(r).reduce((m, q) => (gap(near(from, q), q) < gap(near(from, m), m) ? q : m));
    const over = ls.slice().sort((a, b) => gap(a, exit) - gap(b, exit));
    return { exit, over, enter: near(hub, over[over.length - 1] || exit) };
  };
  outer.forEach((r, i) => {
    const d = door(r), next = door(outer[(i + 1) % outer.length]), ring = leaf(r), at = ring.indexOf(d.exit), n = hub.length;
    for (let j = 1; j <= ring.length; j++) out.push(ring[(at + j) % ring.length]);
    out.push(...d.over);
    const a = hub.indexOf(d.enter), b = hub.indexOf(next.enter), cw = (b - a + n) % n, step = cw <= n - cw ? 1 : -1;
    for (let k = a; ; k = (k + step + n) % n) { out.push(hub[k]); if (k === b) break; }
    out.push(...next.over.slice().reverse(), next.exit);
  });
  return out.map((p) => p.id);
}

const PLANET = [[20, 90, 255], [255, 80, 10], [0, 220, 150], [170, 40, 255]], PETAL = [[255, 40, 130], [40, 120, 255], [255, 170, 0], [255, 60, 40]];
// A petal: they open one after the other, stay a while and all close together.
const open = (u, k) => (u < 0.85 ? Math.max(0, Math.min(1, (u - k * 0.07) / 0.08)) : (1 - u) / 0.15);
const XMAS = [[255, 0, 0], [0, 190, 40], [255, 140, 0]], SNOW = [255, 255, 255], FAINT = [34, 34, 36];
const NIGHT = [4, 8, 34], WHITE = [255, 225, 190];

// One colour for each ring, with the sun going round it.
const planets = (list) => film(12, 7, (p, u) => {
  if (p.role === 'link') return dim(WHITE, 0.08 + 0.7 * Math.pow(wave(u + p.i * 0.37), 4));
  const c = list[p.ring % 4];
  if (p.role === 'candle') return mix(c, WHITE, 0.45);
  return dim(c, 0.07 + 0.93 * Math.pow(wave(p.k / 6 - p.spin * u * (p.ring % 2 ? 2 : 1) + 0.25), 1.6));
});

const PAINTED = {
  planets: { name: 'Spinning Planets', about: 'Four planets, sunlight going round each', at: 0.1, move: 'wheel', colours: ['#145aff', '#ff500a', '#00dc96', '#aa28ff'],
    paint: planets(PLANET) },
  clockwork: { name: 'Clockwork', about: 'Brass cogs that tick and turn each other', at: 0.3, move: 'random', colours: ['#ff9614', '#8c3c08', '#00b4a0', '#ffe1be'],
    paint: (p) => tidy([].concat(...Array.from({ length: 6 }, (_, i) => {
      let c;
      if (p.role === 'link') c = i % 2 ? [0, 60, 55] : [0, 190, 165];
      else if (p.role === 'candle') c = i % 2 ? [255, 150, 20] : WHITE;
      else { const behind = ((p.spin * (i - p.k)) % 6 + 6) % 6; c = [[255, 185, 60], [255, 110, 10], [140, 50, 5], [70, 22, 3], [70, 22, 3], [140, 50, 5]][behind]; }
      return [[c, 2], [c, 8]];
    }))) },
  fireflies: { name: 'Fireflies', about: 'A dark garden, little warm glows here and there', at: 0.42, move: 'highlight', colours: ['#03200c', '#c8ff28', '#ffbe28'],
    paint: (p) => {
      const r = dice(p.id + 3), base = dim([4, 60, 22], 0.35 + r() * 0.4), glow = r() < 0.5 ? [200, 255, 40] : [255, 180, 30], out = [], first = 1 + Math.floor(r() * 72), second = 1 + Math.floor(r() * 72);
      for (const wait of [first, second]) out.push([base, wait], [glow, 14], [dim(glow, 0.75), 6], [base, 26]);
      return out.concat([[base, 240 - first - second - 92]]);
    } },
  lava: { name: 'Lava Lamp', about: 'Big soft blobs rising and sinking', at: 0.15, move: 'flow', colours: ['#28003c', '#c8005a', '#ff500a', '#ffc828'],
    paint: film(16, 14, (p, u) => {
      let v = 0;
      [[-0.75, 0, 1], [-0.1, 0.4, 1], [0.35, 0.75, 1], [0.8, 0.2, 1], [0.05, 0.9, 1]].forEach(([x, f]) => {
        const bx = x + 0.12 * Math.sin(TAU * (u + f * 2)), by = Math.cos(TAU * (u + f)) * 1.05;
        v += Math.exp(-(Math.pow(p.x - bx, 2) * 7 + Math.pow(p.y - by, 2) * 3));
      });
      return ramp([[36, 0, 60], [110, 0, 80], [210, 0, 70], [255, 80, 5], [255, 200, 40]], v * 0.85);
    }) },
  waves: { name: 'Rolling Waves', about: 'Swells rolling across with white tops', at: 0.05, move: 'flow', colours: ['#00125a', '#0064ff', '#00d2dc', '#e6ffff'],
    paint: film(14, 8, (p, u) => ramp([[0, 14, 80], [0, 40, 160], [0, 110, 255], [0, 200, 220], [225, 255, 255]], Math.pow(wave(p.x * 0.75 + p.y * 0.22 - u * 2), 1.9))) },
  campfire: { name: 'Campfire', about: 'Hot at the bottom, embers at the top', at: 0.5, move: 'random', colours: ['#ffc828', '#ff6400', '#c81400', '#3c0400'],
    paint: (p) => { const r = dice(p.id); return Array.from({ length: 14 }, () => [ramp([[30, 2, 0], [120, 8, 0], [220, 30, 0], [255, 95, 0], [255, 190, 40]], 0.52 - p.y * 0.42 + (r() - 0.5) * 0.5), 3 + Math.floor(r() * 5)]); } },
  arctic: { name: 'Arctic Sky', about: 'Green and violet curtains drifting over', at: 0.2, move: 'flow', colours: ['#00ff78', '#00c8c8', '#6432ff', '#be28dc'],
    paint: film(14, 15, (p, u) => {
      const a = wave(p.x * 0.7 + u), b = wave(p.x * 1.5 - u + 0.3 + p.y * 0.2);
      return hsv(125 + 45 * b + 110 * Math.pow((p.y + 1) / 2, 1.6), 0.95, 0.18 + 0.82 * Math.pow(a * 0.65 + b * 0.35, 1.2));
    }) },
  thunder: { name: 'Thunderstorm', about: 'Dark clouds, lightning jumping between the rings', at: 46 / 248, move: 'highlight', colours: ['#0a1446', '#28468c', '#dce6ff'],
    paint: (p) => {
      const r = dice(p.id), cloud = () => mix([5, 10, 45], [34, 60, 130], r()), out = [], flash = [225, 235, 255];
      const strikes = [[0, 3], [2, 1], [1, 0], [3, 2]]; // which rings each strike lights: fully, then the echo
      for (const [hit, echo] of strikes) {
        const c = cloud(), hot = p.ring === hit, soft = p.ring === echo;
        out.push([c, 45], hot ? [flash, 1] : [c, 1], [hot ? [60, 80, 170] : soft ? [120, 140, 220] : c, 1], hot ? [flash, 1] : [c, 1], [cloud(), 14]);
      }
      return tidy(out);
    } },
  comet: { name: 'Comet Trail', about: 'One comet flying round every ring in turn', at: 0.2, move: 'wheel', colours: ['#e6ffff', '#28a0ff', '#1428aa', '#02031a'],
    paint: (p, all) => {
      const way = all.way || (all.way = route(all)), n = way.length, tail = [[235, 250, 255], [70, 180, 255], [25, 90, 235], [15, 40, 150], [8, 16, 70]], dark = p.role === 'candle' ? [20, 24, 60] : [2, 3, 20];
      return tidy(way.map((_, i) => { for (let b = 0; b < tail.length; b++) if (way[(i - b + n) % n] === p.id) return [tail[b], 2]; return [dark, 2]; }));
    } },
  pulse: { name: 'Beating Heart', about: 'A slow heartbeat spreading from the middle', at: 0.2, move: 'explode', colours: ['#ff0a28', '#8c0014', '#1e0004'],
    paint: (p) => { const d = 1 + Math.round(Math.hypot(p.x, p.y) * 7), low = [38, 0, 6]; return [[low, d], [[255, 8, 40], 2], [[95, 0, 14], 4], [[255, 30, 70], 2], [low, 12], [low, 26 - d - 2]]; } },
  wheels: { name: 'Rainbow Wheels', about: 'Four rainbows turning against each other', at: 0, move: 'wheel', colours: ['#ff0000', '#ffc800', '#00ff50', '#00b4ff', '#8c28ff'],
    paint: film(12, 9, (p, u) => (p.role === 'candle' ? WHITE : p.role === 'link' ? hsv(360 * u + p.i * 40, 1, 0.8) : hsv(360 * (p.k / 6 - p.spin * u) + p.ring * 45, 1))) },
  garden: { name: 'Flower Garden', about: 'Four flowers opening petal by petal', at: 0.1, move: 'random', colours: ['#ff2882', '#2878ff', '#ffaa00', '#ff3c28', '#14c83c'],
    paint: film(18, 5, (p, u) => (p.role === 'candle' ? mix([255, 190, 30], WHITE, wave(u)) : p.role === 'link' ? dim([15, 210, 60], 0.45 + 0.5 * wave(u + p.i * 0.2))
      : mix(dim(PETAL[p.ring % 4], 0.32), mix(PETAL[p.ring % 4], [255, 255, 255], 0.12), open((u + p.ring * 0.25) % 1, p.k)))) },
  neon: { name: 'Neon City', about: 'Pink over blue, a bright line sweeping up', at: 0.35, move: 'flow', colours: ['#ff0096', '#9600ff', '#00d2ff'],
    paint: film(14, 8, (p, u) => {
      const c = ramp([[0, 210, 255], [120, 20, 255], [255, 0, 150]], (p.y + 1) / 2), at = -1.4 + 2.8 * u, d = Math.abs(p.y - at);
      return mix(dim(c, 0.5), mix(c, [255, 255, 255], 0.35), Math.max(0, 1 - d / 0.45));
    }) },
  days: { name: 'Day to Night', about: 'Sunrise, blue sky, sunset, then stars', at: 0.62, move: 'fade', colours: ['#ff7828', '#1e96ff', '#ff280a', '#0a1450'],
    paint: (p) => {
      const h = (p.y + 1) / 2, r = dice(p.id), star = r() < 0.22, out = [];
      const pics = p.role === 'candle' ? [[255, 140, 30], [255, 225, 90], [255, 70, 0], [215, 225, 255]]
        : [ramp([[255, 130, 20], [255, 60, 70], [90, 40, 150]], h), ramp([[120, 210, 255], [30, 150, 255], [0, 90, 255]], h), ramp([[255, 110, 0], [255, 25, 10], [110, 0, 120]], h), star ? [150, 170, 255] : ramp([[12, 18, 90], NIGHT], h)];
      for (const c of pics) out.push([c, 45], [c, 30]);
      return out;
    } },
  // These move in other ways than fading: they fall, burst, bounce, topple, chase, fill up and jump.
  bulbs: { name: 'Christmas Bulbs', about: 'Red, green and gold hopping round, no fading', how: 'Jumps', at: 0.1, move: 'random', colours: ['#ff0000', '#00be28', '#ff8c00'],
    paint: (p) => { const set = [[255, 0, 0], [0, 190, 40], [255, 140, 0]], out = []; for (let i = 0; i < 3; i++) { const c = p.role === 'candle' ? (i % 3 ? [255, 175, 85] : [255, 235, 200]) : set[(p.k + (p.role === 'link' ? p.i : p.ring) + 3 * 6 - p.spin * i) % 3]; out.push([c, 1], [c, 9]); } return out; } },
  xplanets: { name: 'Christmas Planets', about: 'Red, green, gold and white going round, over a faint white', how: 'Spins', at: 0.1, move: 'wheel', colours: ['#ff0000', '#ffffff', '#00be28', '#ff8c00'],
    paint: film(12, 7, (p, u) => {
      if (p.role === 'candle') return SNOW;
      if (p.role === 'link') return mix(FAINT, SNOW, 0.7 * Math.pow(wave(u + p.i * 0.37), 4));
      return mix(FAINT, XMAS[p.ring % 4] || SNOW, Math.pow(wave(p.k / 6 - p.spin * u * (p.ring % 2 ? 2 : 1) + 0.25), 1.6)); // a faint white where it isn't
    }) },
  candy: { name: 'Candy Canes', about: 'Red and white stripes drifting slowly across', how: 'Drifts', at: 0.05, move: 'flow', colours: ['#ff0000', '#ffffff', '#ff0000', '#ffffff'],
    paint: film(16, 16, (p, u) => (p.role === 'candle' ? XMAS[1] : mix(XMAS[0], SNOW, 0.5 + 1.3 * Math.sin(TAU * (p.x * 1.05 + p.y * 0.6 - u))))) },
  snowfall: { name: 'Snowfall', about: 'Snowflakes falling past warm windows', how: 'Falls', at: 0.42, move: 'highlight', colours: ['#02082c', '#ffffff', '#8cbeff', '#ff9628'],
    paint: film(40, 8, (p, u, i) => {
      if (p.role === 'candle') return [255, 150, 40];
      const r = dice(Math.round((p.x + 1) * 4) + 5), base = p.y < -0.7 ? [70, 95, 160] : [2, 8, 44], first = Math.floor(r() * 20), fall = Math.round((1 - p.y) * 7);
      return [[255, 255, 255], [190, 215, 255], [90, 130, 220], [30, 55, 130]][Math.min(...[first, first + 17 + Math.floor(r() * 7)].map((s) => (i - s - fall + 120) % 40))] || base;
    }) },
  fireworks: { name: 'Fireworks', about: 'A rocket up, then a burst, ring after ring', how: 'Bursts', at: 0.115, move: 'explode', colours: ['#ff1e3c', '#28ff5a', '#ffb41e', '#5a78ff', '#05061c'],
    paint: film(64, 2, (p, u, i) => {
      const sky = [5, 6, 28], turn = [0, 2, 1, 3].indexOf(p.ring % 4), t = (i - turn * 16 + 64) % 64, c = [[255, 30, 60], [40, 255, 90], [255, 180, 30], [90, 120, 255]][p.ring % 4], r = dice(p.id);
      if (p.role === 'link') return t === 2 ? [255, 190, 90] : t === 3 ? [120, 60, 10] : sky;
      if (p.role === 'candle') return t === 5 ? [255, 255, 255] : t === 6 ? [255, 230, 170] : t === 7 ? dim(c, 0.4) : sky;
      if (p.k === 3 && (t === 3 || t === 4)) return t === 3 ? [255, 190, 90] : [120, 60, 10]; // the rocket goes in at the bottom
      if (t < 6 || t > 13) return sky;
      if (t === 6) return mix(c, [255, 255, 255], 0.5);
      if (t < 9) return c;
      return r() * 5 > t - 9 ? (t % 2 === p.k % 2 ? [255, 205, 110] : dim(c, 0.35)) : mix(sky, c, Math.max(0, 0.3 - (t - 9) * 0.08)); // crackling out
    }) },
  radar: { name: 'Radar', about: 'A green beam sweeping round the whole wall', how: 'Sweeps round', at: 0.3, move: 'wheel', colours: ['#00ff5a', '#00641e', '#00160a', '#ff7800'],
    paint: film(24, 2, (p, u) => {
      const since = (((u - Math.atan2(p.px, p.py) / TAU) % 1) + 1) % 1, blip = [4, 13, 22].includes(p.i);
      return since < 1 / 24 ? [170, 255, 190] : blip && since < 0.6 ? mix([255, 110, 0], [60, 20, 0], since / 0.6) : mix([0, 255, 90], [0, 22, 10], since * 2.6);
    }) },
  pingpong: { name: 'Ping Pong', about: 'A bright bar bouncing side to side, a new colour each time', how: 'Bounces', at: 0.13, move: 'flow', colours: ['#ff0078', '#00c8ff', '#ffb400', '#50ff28'],
    paint: film(48, 2, (p, u, i) => {
      const c = [[255, 0, 120], [0, 200, 255], [255, 180, 0], [80, 255, 40]], pass = Math.floor(i / 12);
      for (const j of [pass, pass + 3]) { const side = Math.min(11, Math.floor((p.x + 1) * 6)), ago = i - pass * 12 + (j === pass ? 0 : 12) - (j % 2 ? 11 - side : side); if (ago >= 0 && ago < 3) return dim(c[j % 4], [1, 0.5, 0.18][ago]); }
      return [6, 5, 24];
    }) },
  dominoes: { name: 'Dominoes', about: 'Panels flip to a new colour one after the other', how: 'Topples', at: 0.09, move: 'random', colours: ['#ff005a', '#ff9600', '#00c878', '#3c3cff'],
    paint: (p, all) => {
      const c = [[255, 0, 90], [255, 150, 0], [0, 200, 120], [60, 60, 255]], way = all.way || (all.way = route(all)), n = 1 + all.map((q) => way.indexOf(q.id)).filter((x) => x >= 0 && x < way.indexOf(p.id)).length, long = all.length + 14, out = [[c[3], n]];
      c.forEach((x, i) => out.push([[255, 255, 255], 1], [x, 2], [x, long - 3 - (i === 3 ? n : 0)]));
      return out;
    } },
  catmouse: { name: 'Cat and Mouse', about: 'An orange cat after a white mouse, round every ring', how: 'Chases', at: 0.2, move: 'wheel', colours: ['#ffffff', '#ff6e00', '#b43200', '#06142a'],
    paint: (p, all) => {
      const way = all.way || (all.way = route(all)), n = way.length, base = p.role === 'candle' ? [60, 30, 90] : [4, 14, 34], at = (i, b) => way[(i - b + n) % n] === p.id;
      return tidy(way.map((_, i) => [at(i, 0) ? [255, 255, 255] : at(i, 4) ? [255, 110, 0] : at(i, 5) ? [180, 50, 0] : base, 2]));
    } },
  glass: { name: 'Fill the Glass', about: 'Fills up from the bottom, then drains away', how: 'Fills up', at: 0.33, move: 'flow', colours: ['#ff1e3c', '#ff8200', '#ffdc32', '#0a0616'],
    paint: film(56, 2, (p, u, i) => {
      const h = (p.y + 1) / 2, up = 1 + Math.round(h * 30), down = 42 + Math.round((1 - h) * 9);
      return i < up || i >= down ? [10, 6, 22] : i === up ? [255, 250, 220] : ramp([[255, 20, 60], [255, 120, 0], [255, 215, 45]], h);
    }) },
  disco: { name: 'Disco Floor', about: 'Every panel jumps to a new colour on the beat', how: 'Jumps', at: 0.1, move: 'random', colours: ['#ff0078', '#00c8ff', '#ffc800', '#7800ff', '#00e664'],
    paint: (p) => { const c = [[255, 0, 120], [0, 200, 255], [255, 200, 0], [120, 0, 255], [0, 230, 100]], r = dice(p.id + 9), out = []; let k = Math.floor(r() * 5); for (let i = 0; i < 10; i++) { k = (k + 1 + Math.floor(r() * 4)) % 5; out.push([c[k], 1], [c[k], 6]); } return out; } },
};

const LIST = [{ key: 'wreaths', id: wreaths.NAME, name: 'Christmas wreaths', about: 'Four wreaths, softly changing', kind: 'Painted', colours: ['#ff0000', '#00aa23', '#ff7800', '#00aa23'] }]
  .concat(Object.keys(PAINTED).map((k) => ({ key: k, id: 'Hub ' + PAINTED[k].name, name: PAINTED[k].name, about: PAINTED[k].about, kind: PAINTED[k].how || 'Painted', colours: PAINTED[k].colours })));
// Built by the people here (core/myfx.js): the same way in as a design of the hub's.
const MINE = { veil: 'flow', hammock: 'flow', lull: 'flow', ripple: 'explode', horizon: 'fade', cinders: 'random', night: 'highlight', moon: 'flow', atom: 'wheel', kaleido: 'random', wash: 'wheel', spiral: 'wheel', beam: 'wheel', roulette: 'wheel', eq: 'explode', pendulum: 'flow', juggle: 'flow', slide: 'flow', twist: 'random', wings: 'explode', beat: 'explode', piano: 'highlight', zip: 'random', cross: 'explode',
  glow: 'fade', silk: 'flow', candle: 'random', aurora: 'flow', sea: 'flow', lava: 'flow', drops: 'highlight', meteor: 'highlight', glowfly: 'highlight', shock: 'explode', marquee: 'random', glitter: 'highlight',
  clock: 'wheel', prop: 'wheel', eyes: 'random', mirror: 'explode', pairs: 'flow', worm: 'flow', bands: 'fade', clouds: 'flow', flag: 'flow', spots: 'random', zoom: 'explode', waterfall: 'flow', bubbles: 'highlight', sun: 'flow', slosh: 'flow', mirrorball: 'highlight', traffic: 'flow', brush: 'random', blinds: 'flow', tug: 'flow', solar: 'wheel', siren: 'random', glitch: 'random', stream: 'flow', candles: 'random', countdown: 'explode',
  blocks: 'random', munch: 'wheel', dice: 'random', crackle: 'explode', sling: 'wheel', frog: 'flow', sabre: 'flow', rally: 'flow', slant: 'flow', sides: 'random', tide: 'flow', confetti: 'random', orbit: 'wheel', halves: 'wheel', pass: 'flow', bloom: 'explode', fairy: 'highlight', bounce: 'flow', meet: 'explode', open: 'explode', flip: 'random', rows: 'flow', stack: 'flow', fade: 'fade', flow: 'flow', rise: 'flow', spin: 'wheel', wheel: 'wheel', burst: 'explode', chase: 'wheel', snake: 'wheel', wipe: 'flow', fill: 'flow', scan: 'flow', swap: 'random', breathe: 'fade', heart: 'fade', sparkle: 'highlight', fall: 'highlight', rocket: 'explode', storm: 'highlight', flicker: 'random', jump: 'random', paint: 'fade' };
// One of the painted ones in other colours (core/choices.js): the same picture, every colour of it another.
const again = (e) => { const d = byId(e.of); return d && !d.mine ? Object.assign({}, d, { id: e.id, name: e.name, colours: e.chosen || d.colours, other: e.chosen && effects.recolour(d.colours, e.chosen) }) : null; };
const own = (e) => e && e.film ? again(e) : e && e.for === 'panels' && { id: e.id, name: e.name, about: '', kind: myfx.move(e), colours: myfx.colours(e), mine: e };
// For panels that don't make rings, such as nine triangles in a zigzag: made with the same movements as people build theirs (public/effects.js).
const zz = (name, about, move, colors, speed, back) => ({ key: 'zz', id: 'Hub ' + name, name, about, kind: effects.moveOf({ for: 'panels', move }).name, colours: colors, mine: { for: 'panels', move, colors, speed, back } });
// The newer ones: which mood they are for, and what else is set (size, glow, back).
const nw = (mood, name, about, move, colors, speed, o) => { const d = zz(name, about, move, colors, speed); Object.assign(d.mine, o); return Object.assign(d, { mood }); };
const newOn = (day, list) => list.map((d) => Object.assign(d, { since: day })); // the Lab shows them as new for a while
// These four were Nanoleaf's own movements until 26 December 2026, and the picture of them a guess. Now the hub paints them as well: the picture is what plays.
LIST.push(zz('Kaleidoscope', 'Jewel colours bursting out from the middle', 'burst', ['#ff0050', '#ff8c00', '#00dc78', '#00aaff', '#7800ff', '#ff00c8'], 5), zz('Silk', 'Teal melting into violet, very smooth', 'silk', ['#00c8b4', '#0078ff', '#5a1eff', '#be14dc'], 1),
  zz('Galaxy', 'Deep blue space, stars coming and going', 'glitter', ['#1414a0', '#6e28ff', '#c832c8'], 2), zz('Candy Swirl', 'Pink, peach and mint going round', 'spin', ['#ff2882', '#ff6e28', '#ffc81e', '#1ee68c', '#288cff', '#a03cff'], 2));
const SHAPES = [
  nw('Lively', 'Cosmic Atoms', 'Two lights race round every ring, and the middle sparks when they pass', 'atom', ['#00d2ff', '#ff2878', '#7800ff', '#ffb400'], 6),
  nw('Calm', 'Jewel Stars', 'Every ring a star that folds from ruby into gold, emerald and violet', 'kaleido', ['#ff0046', '#ffaa00', '#00c896', '#5028ff'], 1),
  nw('Lively', 'Spin Cycle', 'The rings turn one way, slow down, and turn back', 'wash', ['#0050ff', '#00c8ff', '#ffffff', '#00e6aa'], 5),
  nw('Nature', 'Whirlpool', 'Deep blue water spiralling into the middle', 'spiral', ['#001e96', '#0078ff', '#00dcc8', '#c8ffff'], 4),
  nw('Calm', 'Harbour Light', 'A warm beam sweeping round the bay', 'beam', ['#ffb450', '#1464ff'], 0, { glow: 30, size: 5 }),
  nw('Party', 'Casino Night', 'A light races round each ring, stops, and the winner blinks', 'roulette', ['#ff0028', '#ffb400', '#00c85a', '#7800ff'], 5),
  nw('Party', 'Stereo', 'Green, yellow and red bars jumping to a beat', 'eq', ['#00e65a', '#c8ff00', '#ff9600', '#ff0028'], 6),
  nw('Nature', 'Aurora Borealis', 'Tall green curtains with violet tops, waving', 'aurora', ['#00ff78', '#00dcb4', '#3c50ff', '#b41eff'], 3),
  nw('Nature', 'Pacific', 'Long swells rolling in, bright on top', 'sea', ['#001e78', '#0064dc', '#00c8d2', '#8cffff'], 4),
  nw('Nature', 'Molten', 'Glowing lava, rising and sinking', 'lava', ['#8c0000', '#ff2800', '#ff8c00', '#ffdc46'], 3),
  nw('Calm', 'Jellyfish Bay', 'Soft pink and violet shapes floating in deep water', 'lava', ['#001450', '#0064c8', '#a03cff', '#ff78dc'], 0, { glow: 25 }),
  nw('Nature', 'Summer Rain', 'Drops land all over, and rings run out from each one', 'drops', ['#0a3cb4', '#00b4ff', '#78e6ff', '#ffffff'], 5),
  nw('Nature', 'Meteor Night', 'White and gold stars shooting over a night sky', 'meteor', ['#1e14a0', '#ffffff', '#a0c8ff', '#ffc878'], 6),
  nw('Nature', 'Firefly Meadow', 'Little yellow-green lights floating over the grass', 'glowfly', ['#0a5028', '#d2ff32', '#ffc83c', '#78ff64'], 3),
  nw('Party', 'Supernova', 'A flash in the middle and a wave of colour rushing out', 'shock', ['#ff2878', '#ff9600', '#5a28ff', '#00c8ff'], 6),
  nw('Party', 'Showtime', 'Gold and red bulbs running like a theatre sign', 'marquee', ['#ffb43c', '#ff0028', '#ffffff'], 6),
  nw('Calm', 'Velvet', 'Orange, raspberry and purple swirling, very smooth', 'silk', ['#ff6400', '#ff0064', '#7800dc', '#ff2828'], 1),
  nw('Calm', 'Soft Sunset', 'A sunset over the whole wall, gently breathing', 'glow', ['#ffaa32', '#ff5a1e', '#ff2864', '#a028c8'], 1),
  nw('Calm', 'Candlelight', 'Four candles, quiet and warm', 'candle', ['#ff7814', '#ffa53c', '#ff5a00'], 2),
  nw('Calm', 'Diamond Dust', 'Midnight blue with bright glints all over', 'glitter', ['#0a32c8', '#00a0ff', '#6e28ff'], 2),
  nw('Party', 'Champagne', 'Gold and amber, sparkling', 'glitter', ['#ff8c1e', '#ffaa3c', '#ff6428'], 5, { size: 4 }),
  nw('Nature', 'Milky Way', 'Violet and pink arms turning slowly round the middle', 'spiral', ['#1e0a78', '#7800ff', '#ff3cb4', '#0050ff'], 3),
  nw('Christmas', 'Christmas Stars', 'Red, green and gold stars folding into each other', 'kaleido', ['#ff0000', '#00b432', '#ff9b14', '#00b432'], 3),
  nw('Christmas', 'Snow Globe', 'Big soft flakes drifting through a blue night', 'glowfly', ['#143cb4', '#ffffff', '#bee6ff'], 3, { size: 4 }),
  nw('Christmas', 'Pōhutukawa', 'Red flowers with gold in the middle, opening ring by ring', 'bloom', ['#ff0a1e', '#ffaa14', '#d2001e'], 4, { glow: 8 }),
  nw('Christmas', 'Sleigh Bells', 'Gold and red lights racing round the rings', 'atom', ['#ff0000', '#ffb428', '#00b432', '#ffffff'], 5),
  // 26 December 2026
  ...newOn('2026-12-26', [
    nw('New Year', 'New Year Countdown', 'The wall counts down from ten, then it goes off', 'countdown', ['#ffb400', '#ff0078', '#00c8ff', '#7800ff', '#00e664'], 5),
    nw('New Year', 'Midnight Fireworks', 'A spark in the middle, and a whole ring bursts open', 'crackle', ['#ffb400', '#ff0050', '#00b4ff', '#8c32ff', '#00dc78'], 6),
    nw('New Year', 'Gold Rush', 'Rich gold drifting by, glittering all over', 'silk', ['#ff9600', '#ffb428', '#ff6400'], 4, { top: 'sparkle', topMuch: 5 }),
    nw('New Year', 'Times Square', 'Blue and violet with golden shooting stars over it', 'marquee', ['#0050ff', '#7800ff', '#00b4ff'], 5, { top: 'star', topMuch: 4, topColor: '#ffc83c', glow: 15 }),
    nw('New Year', 'Auld Lang Syne', 'Midnight blue and gold: the rings turn one way, slow down, and turn back', 'wash', ['#0a28b4', '#ffaa14', '#3c14b4', '#ffb428'], 3, { crisp: true, top: 'star', topMuch: 2, topColor: '#ffc83c' }),
    nw('New Year', 'Grand Finale', 'Wave after wave of colour, with stars flying over', 'shock', ['#ff0050', '#ffb400', '#00b4ff', '#8c32ff'], 7, { top: 'star', topMuch: 4, topColor: '#ffc83c' }),
    nw('Calm', 'Off to Sleep', 'Only deep reds and embers, breathing slowly. No blue, so it\'s easy to sleep', 'fade', ['#8c1e00', '#6e0a14', '#a03c00'], -1, { top: 'breathe', topMuch: 2 }),
    nw('Calm', 'Two Hearts', 'Two slow, soft beats and a rest, red then pink', 'heart', ['#ff0014', '#ff3c8c'], -1, { glow: 35 }),
    nw('Calm', 'Night Clouds', 'Violet and blue patches drifting over a dark sky', 'clouds', ['#1428a0', '#5078ff', '#a03cff'], 4),
    nw('Calm', 'Moon River', 'Deep blues swirling, and now and then a falling star', 'silk', ['#001e96', '#3c3cff', '#0096c8'], 0, { top: 'star', topMuch: 1, topColor: '#78aaff' }),
    nw('Calm', 'Rainbow Wall', 'Every colour side by side, slowly breathing', 'bands', ['#ff0000', '#ff8200', '#ffe600', '#00c83c', '#0064ff', '#8c00ff'], -1, { top: 'breathe', topMuch: 2 }),
    nw('Calm', 'Theatre Night', 'Red, gold and violet spotlights gliding over the wall', 'spots', ['#ff0046', '#ffb400', '#5a00ff'], 1, { glow: 25, size: 4 }),
    nw('Calm', 'Silver Fern', 'Black and white drifting by, with a silver star', 'flow', ['#ffffff', '#101018', '#c8d2e6'], 1, { top: 'star', topMuch: 1, topColor: '#aab9d2' }),
    nw('Nature', 'Sunrise to Sunset', 'The sun comes up, crosses the wall and goes down, and the stars come out', 'sun', ['#0a1478', '#ff3c14', '#ff4678', '#1e8cff', '#ffb41e'], 4),
    nw('Nature', 'Huka Falls', 'Blue water pouring down, foaming at the bottom', 'waterfall', ['#0032c8', '#0096ff', '#00e6dc'], 6),
    nw('Nature', 'Deep Dive', 'Bubbles rising through dark water', 'bubbles', ['#0028aa', '#00b4ff', '#00ffd2', '#3c8cff'], 5, { glow: 6 }),
    nw('Nature', 'Rock Pool', 'Water tipping from side to side', 'slosh', ['#0046c8', '#00b4dc', '#00f0aa'], 5),
    nw('Nature', 'Storm at Sea', 'Dark waves, and lightning over them', 'sea', ['#001450', '#003ca0', '#0082c8'], 5, { top: 'storm', topMuch: 3 }),
    nw('Nature', 'Volcano', 'Glowing lava with sparks flying', 'lava', ['#500000', '#ff1e00', '#ff7800'], 4, { top: 'sparkle', topMuch: 4, topColor: '#ffc83c' }),
    nw('Nature', 'Kiwi Summer', 'Sea, sand and sunset changing places, with a wave of light', 'swap', ['#00c8b4', '#ffb400', '#ff5a50', '#0096ff'], 3, { top: 'wave', topMuch: 3 }),
    nw('Lively', 'Hyperspace', 'Blue and violet light rushing at you from the middle', 'zoom', ['#0050ff', '#00dcff', '#9600ff'], 7),
    nw('Lively', 'Dot Eater', 'A hungry light goes round every ring and eats the dots', 'munch', ['#ffdc00', '#ff78b4', '#00c8ff', '#ff5000'], 6),
    nw('Lively', 'Lucky Dice', 'Every ring rolls a number and shows it', 'dice', ['#ff0028', '#ffb400', '#00c85a', '#0078ff'], 5),
    nw('Lively', 'Slingshot', 'Comets swinging from ring to ring over the whole wall', 'sling', ['#00c8ff', '#ff0096', '#ffb400', '#00e664'], 6, { size: 4, glow: 8 }),
    nw('Lively', 'Tug of War', 'Red and blue push each other back and forth until one wins', 'tug', ['#ff0028', '#0046ff'], 5),
    nw('Lively', 'Paint the Wall', 'One light wanders about and paints the wall in colour after colour', 'brush', ['#ff0078', '#ffaa00', '#00c8a0', '#5a32ff'], 5),
    nw('Lively', 'Solar System', 'Planets circling a golden sun, the far ones slowly', 'solar', ['#ffaa14', '#ff5a28', '#0096ff', '#00d2a0', '#b450ff'], 4),
    nw('Lively', 'Window Blinds', 'Strips of the next colour sliding open', 'blinds', ['#ff5000', '#ff0078', '#7800ff', '#0078ff'], 4),
    nw('Lively', 'Code Rain', 'Green streams with bright heads running down', 'stream', ['#00ff46', '#00b428'], 6),
    nw('Lively', 'Rush Hour', 'Red lights going, white lights coming', 'traffic', ['#ff1400', '#ffffff'], 6),
    nw('Party', 'Mirror Ball', 'Little spots of light sweeping round the wall', 'mirrorball', ['#3c0082', '#ff28b4', '#00c8ff', '#ffc800'], 6),
    nw('Party', 'Block Party', 'Blocks drop and pile up until the wall is full', 'blocks', ['#ff0032', '#ffc800', '#00c8ff', '#7800ff', '#00dc50'], 6),
    nw('Party', 'Glitch', 'A picture that jumps and breaks up, like a game gone wrong', 'glitch', ['#7800ff', '#00ffe6', '#ff0096'], 5),
    nw('Party', 'Birthday Candles', 'Lit one by one, and then blown out', 'candles', ['#ff9628', '#ff6e14', '#ffb450'], 5),
    nw('Party', 'Blue Lights', 'Red and blue flashing in turn, like an emergency', 'siren', ['#ff0000', '#0028ff'], 4),
    nw('Party', 'Rainbow Relay', 'Every ring spins the rainbow, one after the other', 'spin', ['#ff0000', '#ff9600', '#ffe600', '#00d23c', '#0078ff', '#9600ff'], 7, { crisp: true, turns: true }),
    nw('Christmas', 'Tree Lights', 'Fir green rings with little golden lights', 'pass', ['#006414', '#00821e', '#005a1e'], 3, { top: 'sparkle', topMuch: 5, topColor: '#ffbe32' }),
    nw('Christmas', 'White Christmas', 'Blue winter light, and snow falling over it', 'rise', ['#0a28b4', '#0078ff', '#3c50dc'], 2, { top: 'snow', topMuch: 4 }),
    nw('Christmas', 'Santa Slingshot', 'Red, green and gold comets swinging from ring to ring', 'sling', ['#ff0000', '#00c832', '#ffb400', '#00c832'], 5, { size: 4, glow: 8 }),
    nw('Christmas', 'Peppermint', 'Red and white with sharp edges, going round', 'spin', ['#ff0000', '#ffffff'], 5, { crisp: true }),
    nw('Christmas', 'Present Stack', 'Presents drop from the top and pile up', 'blocks', ['#ff0000', '#00b428', '#ffb400', '#ffffff'], 5),
  ]),
  // 27 December 2026: a lot calmer, and some more of everything
  ...newOn('2026-12-27', [
    nw('Calm', 'Still Water', 'Soft rings of blue widening very slowly, like on a pond', 'ripple', ['#0032b4', '#0082dc', '#00b4b4'], 1),
    nw('Calm', 'Evening Sky', 'Orange low down, violet on top, hardly moving', 'horizon', ['#2814a0', '#a01ea0', '#ff3c50', '#ff8c1e'], 5),
    nw('Calm', 'Last Embers', 'What is left of the fire, glowing up here and there', 'cinders', ['#6e0a00', '#c82800', '#ff6e14'], 2),
    nw('Calm', 'Starry Night', 'A deep blue sky where a star comes up now and then', 'night', ['#0a1eaa', '#78aaff', '#b48cff', '#ffc878'], 4),
    nw('Calm', 'Full Moon', 'One big soft light sailing slowly over a blue night', 'moon', ['#0a148c', '#3c28b4', '#a0c8ff'], 4),
    nw('Calm', 'Lullaby', 'One long breath of violet and blue going over the wall', 'lull', ['#3c1eb4', '#8232dc', '#1e50c8'], 2),
    nw('Calm', 'Lavender Haze', 'Lilac and plum clouds that hardly move', 'clouds', ['#50289b', '#b45aff', '#ff64c8'], 3, { size: 4 }),
    nw('Calm', 'Slow Lagoon', 'Turquoise, green and blue swirling in slow motion', 'silk', ['#0050c8', '#00a0c8', '#00c896', '#0078dc'], 1, { size: 4 }),
    nw('Calm', 'Warm Hug', 'Amber and rose glowing up and down, one ring at a time', 'glow', ['#ff8c1e', '#ff5028', '#ff3c78'], 1),
    nw('Calm', 'Forest Bath', 'Moss, fern and pine, like light through the trees', 'silk', ['#00641e', '#28a03c', '#82b400', '#007850'], 0),
    nw('Calm', 'Yoga', 'In, and out. All of it breathes with you, about six times a minute', 'fade', ['#00a08c', '#1e64c8', '#7832c8'], -1, { top: 'breathe', topMuch: 3 }),
    nw('Calm', 'Reading Corner', 'Steady warm amber that lives a little', 'glow', ['#ff9628', '#ff7814', '#ffaa46'], 0),
    nw('Calm', 'Slow Lotus', 'Pink petals opening ring by ring, and closing again', 'bloom', ['#ff50a0', '#aa3cff', '#ff8c50'], 0, { glow: 35 }),
    nw('Calm', 'Deep Sleep', 'The darkest reds, barely glowing. For all night long', 'cinders', ['#3c0500', '#640a00', '#500a14'], 2),
    nw('Nature', 'Kelp Forest', 'Green light swaying far below the waves', 'aurora', ['#00783c', '#00b482', '#0064a0'], 1, { glow: 15, size: 4 }),
    nw('Nature', 'Autumn Leaves', 'Gold, orange and red leaves drifting down', 'rise', ['#ff9600', '#ff5000', '#c81400', '#ffc800'], 2, { back: true }),
    nw('Nature', 'Blue Hour', 'The sky just after sunset, with a star that falls now and then', 'horizon', ['#0a1482', '#1e3cc8', '#7832c8', '#ff5a78'], 1, { top: 'star', topMuch: 1 }),
    nw('Nature', 'Tidal Pools', 'Turquoise water tipping gently, with purple underneath', 'slosh', ['#5a1eb4', '#0082dc', '#00dcb4'], 2, { glow: 15 }),
    nw('Lively', 'Lava Falls', 'Red-hot streams running down the wall', 'waterfall', ['#780000', '#ff2800', '#ff9600'], 4),
    nw('Lively', 'Gem Machine', 'Emerald, sapphire and amethyst stars, folding quickly', 'kaleido', ['#00c864', '#0050ff', '#a01eff', '#00d2dc'], 6),
    nw('Lively', 'Space Race', 'Pink and turquoise comets swinging from ring to ring', 'sling', ['#ff1e96', '#00e6d2', '#ffaa00'], 7),
    nw('Party', 'Neon Jungle', 'Lime, pink and violet rushing out from the middle', 'zoom', ['#78ff00', '#ff0096', '#7800ff'], 6),
    nw('Party', 'Candy Factory', 'Pink, yellow and turquoise blocks dropping and piling up', 'blocks', ['#ff288c', '#ffd200', '#00d2dc', '#8c32ff'], 7),
  ]),
  // 30 December 2026: "make some more effects, but make some more calm ones"
  ...newOn('2026-12-30', [
    nw('Calm', 'Silk Veils', 'Two thin veils of rose and violet sliding past each other', 'veil', ['#5a1eb4', '#c83cc8', '#ff6e96'], 3),
    nw('Calm', 'Mountain Mist', 'Pale blue and grey-green mist, drifting over the hills', 'veil', ['#144678', '#3c8ca0', '#96c8c8'], 2, { size: 4 }),
    nw('Calm', 'Hammock', 'Warm sand and turquoise, swaying gently from side to side', 'hammock', ['#ffa03c', '#ffc878', '#00b4aa'], 3),
    nw('Calm', 'Slow Tide', 'Deep sea colours rocking to and fro', 'hammock', ['#0a2896', '#0078c8', '#00c8b4'], 2),
    nw('Calm', 'Honey and Cream', 'Golden light melting slowly, for the evening', 'silk', ['#ff8c14', '#ffb450', '#ffd296'], 0, { size: 4 }),
    nw('Calm', 'Wisteria', 'Lilac and soft blue breathing, one ring at a time', 'glow', ['#6e3cdc', '#aa78ff', '#5078ff'], 1),
    nw('Calm', 'Driftwood Fire', 'A low beach fire with a little blue and green in it', 'cinders', ['#821400', '#ff5a14', '#008c78'], 3),
    nw('Calm', 'Rain on the Lake', 'Very soft rings of grey-blue, widening from the middle', 'ripple', ['#28468c', '#4682b4', '#5a5aaa'], 2),
    nw('Calm', 'Matariki', 'A dark winter sky, and small stars coming up one by one', 'night', ['#141464', '#c8dcff', '#8cb4ff', '#ffe6b4'], 4, { size: 4 }),
    nw('Nature', 'Tūī Song', 'Deep green and blue with a glint of violet, like feathers in the sun', 'silk', ['#003c50', '#007878', '#1450a0', '#7828b4'], 3, { top: 'sparkle', topMuch: 1, topColor: '#96ffe6' }),
    nw('Nature', 'Golden Bay', 'Low sun over the water, with a slow wave of light', 'horizon', ['#0064a0', '#00a0b4', '#ffb43c', '#ff6e28'], 3, { top: 'wave', topMuch: 1, topColor: '#ffdca0' }),
    nw('Lively', 'Sherbet', 'Lemon, raspberry and lime fizzing by', 'glitter', ['#ffdc00', '#ff3282', '#78e600'], 5, { size: 4 }),
  ]),
];
const TRIANGLES = [
  zz('Zigzag', 'A bright snake follows the zigzag', 'snake', ['#ff2878', '#ff8c00', '#ffd200', '#00b4ff'], 6),
  zz('Savannah Sunset', 'Gold, orange and dusty red drifting by, like under the lion', 'flow', ['#ffb400', '#ff6400', '#c81e00', '#780a3c'], 1),
  zz('Lion\'s Mane', 'Amber and rust running through the panels', 'spin', ['#ffaa1e', '#ff6e00', '#a02800', '#ff8c14'], 4),
  zz('Goodnight', 'Dim and warm, slowly breathing', 'breathe', ['#6e2300', '#5a1400'], 0),
  zz('Shooting Star', 'A white-blue star with a tail, over and over', 'chase', ['#a0d2ff', '#c896ff'], 7),
  zz('Falling Dominoes', 'Each colour tips over the last one', 'wipe', ['#ff0050', '#ffb400', '#00c88c', '#3c3cff'], 6),
  zz('Stained Glass', 'Ruby, emerald, sapphire and gold, changing places', 'swap', ['#e6001e', '#00a03c', '#0032ff', '#ffaa00'], 1),
  zz('Northern Ribbon', 'A green and violet ribbon of light', 'flow', ['#00ff82', '#00b4a0', '#1e3cff', '#a01eff'], 1, true),
  zz('Night Rider', 'A red beam from side to side', 'scan', ['#ff0000'], 7),
  zz('Party Rockets', 'Bursts in every colour', 'rocket', ['#ff2850', '#ffc800', '#28dcff', '#b43cff'], 6),
  zz('Storm at Night', 'Dark blue clouds and sudden flashes', 'storm', ['#0a28b4', '#ffffff', '#a0c8ff'], 6),
  zz('Christmas Zigzag', 'Red, green and gold, one after the other', 'wipe', ['#ff0000', '#00b41e', '#ffa000'], 4),
  zz('Candy Stripes', 'Red and white going round', 'spin', ['#ff0000', '#ffffff', '#ff0000', '#ffffff'], 4),
  zz('Pick up Sticks', 'The panels light up one by one, then go out', 'fill', ['#00d2ff', '#ff50b4', '#ffdc00'], 6),
  zz('Love Beat', 'Two beats and a rest, red then pink', 'heart', ['#ff0014', '#ff3c8c'], 5),
  zz('Crash and Flash', 'Two lights race in from both ends and meet', 'meet', ['#00b4ff', '#ff3c00'], 7),
  zz('Up and Down', 'The triangles pointing up and down take turns', 'flip', ['#ff0078', '#00d2ff', '#ffc800'], 5),
  zz('Two Lanes', 'The top row runs one way, the bottom row the other', 'rows', ['#ff0050', '#ff9600', '#7800ff'], 4),
  zz('Brick by Brick', 'Colours slide in and pile up', 'stack', ['#ff2828', '#ffbe00', '#1ec850', '#2878ff'], 7),
  zz('Curtain Up', 'Each colour opens from the middle', 'open', ['#c80028', '#ffb400', '#5a00c8'], 5),
  zz('Ball Game', 'A ball of light runs down the zigzag and back', 'bounce', ['#c8ff00', '#ff5000'], 7),
  zz('Sea Breeze', 'Blues and turquoise rolling through', 'spin', ['#0032c8', '#0096ff', '#00dcc8', '#0064ff'], 1),
  nw('Calm', 'Slow Pendulum', 'A warm light swinging from end to end', 'pendulum', ['#ffa03c', '#ff5a1e'], 2, { glow: 25, size: 5 }),
  nw('Lively', 'Juggling Act', 'Three balls of light weaving in and out', 'juggle', ['#ff0064', '#00c8ff', '#ffd200'], 5),
  nw('Lively', 'Water Slide', 'Shoots down the zigzag and splashes at the bottom', 'slide', ['#0096ff', '#00e6c8', '#6e78ff'], 6),
  nw('Lively', 'Candy Twist', 'Two ribbons of pink winding round each other', 'twist', ['#ff1464', '#ffb4dc', '#ff50a0'], 4),
  nw('Calm', 'Butterfly', 'Orange and violet wings, opening and folding', 'wings', ['#ff8c00', '#ff3c78', '#8c28ff'], 2, { glow: 20 }),
  nw('Party', 'Bass Drop', 'Jumps out from the middle on every beat', 'beat', ['#00ff78', '#ffe600', '#ff1e00'], 7),
  nw('Calm', 'Night Piano', 'A quiet tune, every key its own colour', 'piano', ['#5a78ff', '#a050ff', '#ff64b4', '#ff9650'], 2, { glow: 25 }),
  nw('Lively', 'Zip Up', 'The triangles close like a zip, there and back', 'zip', ['#ff0050', '#00b4ff', '#ffc800'], 6),
  nw('Party', 'Light Sabres', 'Blue and red race in from both ends and clash', 'cross', ['#00a0ff', '#ff0014'], 6),
  nw('Calm', 'Bedtime Glow', 'Dim ember colours, hardly moving', 'glow', ['#c84600', '#a01e00', '#6e143c'], 2),
  nw('Calm', 'Silk Sheets', 'Violet, plum and blue swirling, very smooth', 'silk', ['#3c14c8', '#8c28dc', '#dc3ca0', '#2850ff'], 0),
  nw('Nature', 'Northern Night', 'Green and violet curtains waving along', 'aurora', ['#00ff8c', '#00c8c8', '#5a32ff', '#c828dc'], 3),
  nw('Nature', 'Blue Lagoon', 'Waves rolling over each other, bright on top', 'sea', ['#001e82', '#0078e6', '#00d2be', '#b4ffff'], 4),
  nw('Calm', 'Candle Row', 'Nine candles, quiet and warm', 'candle', ['#ff7814', '#ffa53c', '#ff5a0a'], 2),
  nw('Nature', 'Rain on the Roof', 'Drops landing here and there in the dark', 'drops', ['#143cb4', '#3c96ff', '#96dcff'], 5),
  nw('Nature', 'Wish upon a Star', 'A white star shoots down over a night sky', 'meteor', ['#1e14a0', '#ffffff', '#b4c8ff'], 5),
  nw('Nature', 'Glowworm Cave', 'Tiny blue-green lights in the dark, coming and going', 'glowfly', ['#003c3c', '#00ffc8', '#50c8ff', '#96ffe6'], 2),
  nw('Lively', 'Heart Burst', 'Pink and red bursting out from the middle', 'shock', ['#ff0a3c', '#ff4696', '#ff1e78'], 5),
  nw('Party', 'Stage Lights', 'Every third one lit, running on and on', 'marquee', ['#ffaa32', '#ff3278', '#3cb4ff'], 6),
  nw('Calm', 'Stardust', 'Violet and blue drifting by, with bright glints', 'glitter', ['#281eb4', '#6e3cdc', '#2864ff'], 2),
  nw('Christmas', 'Christmas Twist', 'A red and a green ribbon winding round each other', 'twist', ['#ff0000', '#00b432'], 4),
  nw('Christmas', 'Jingle Bells', 'A tune in red, green, gold and white', 'piano', ['#ff0000', '#00c832', '#ffaa00', '#ffffff'], 6, { glow: 6 }),
  nw('Christmas', 'Snow Flurry', 'Soft white flakes drifting through a blue night', 'glowfly', ['#143cb4', '#ffffff', '#bee6ff'], 3),
  // 26 December 2026
  ...newOn('2026-12-26', [
    nw('New Year', 'Ten Nine Eight', 'Counts down one triangle at a time, then it goes off', 'countdown', ['#ffb400', '#ff0078', '#00c8ff', '#7800ff', '#00e664'], 5),
    nw('New Year', 'Sparkler', 'A burning spark runs along, throwing glints', 'chase', ['#ffaa28', '#ff7800'], 6, { size: 5, top: 'sparkle', topMuch: 4, topColor: '#ffd28c' }),
    nw('New Year', 'Champagne Pop', 'Pop! Gold bursting out from the middle', 'shock', ['#ffaa1e', '#ff7800', '#ffbe32'], 5, { glow: 8, top: 'sparkle', topMuch: 2, topColor: '#ffd28c' }),
    nw('New Year', 'Sky Rockets', 'Bursts of colour, and stars flying past', 'rocket', ['#ff0050', '#00b4ff', '#ffb400', '#8c32ff'], 6, { top: 'star', topMuch: 3, topColor: '#ffc83c' }),
    nw('New Year', 'Midnight Gold', 'A gold ribbon and a blue one winding round each other', 'twist', ['#ffaa14', '#0a32dc'], 4, { top: 'sparkle', topMuch: 2, topColor: '#ffc83c' }),
    nw('New Year', 'Party Streamers', 'Streamers of every colour flying by', 'slant', ['#ff0050', '#ffb400', '#00c85a', '#00a0ff', '#a032ff'], 7, { crisp: true }),
    nw('Calm', 'Cloud Nine', 'Violet and pink clouds over a dark blue sky', 'clouds', ['#28148c', '#c83cff', '#5a78ff'], 3),
    nw('Calm', 'Lights Down Low', 'Warm red and violet spots, gliding slowly', 'spots', ['#ff6414', '#ff2864', '#7814c8'], 0, { glow: 25, size: 4 }),
    nw('Calm', 'Sleepy Waves', 'Dark blue water, rocking from side to side', 'slosh', ['#001e82', '#0064c8', '#00a0b4'], 0, { glow: 25 }),
    nw('Calm', 'Night Night', 'Only deep reds and embers, breathing slowly. No blue, so it\'s easy to sleep', 'fade', ['#8c1e00', '#6e0a14', '#a03c00'], -1, { top: 'breathe', topMuch: 2 }),
    nw('Calm', 'Still Rainbow', 'Every colour side by side, standing still', 'bands', ['#ff0000', '#ff8200', '#ffe600', '#00c83c', '#0064ff', '#8c00ff'], 1),
    nw('Calm', 'Mirror Lake', 'Both halves the same, blue into turquoise', 'flow', ['#0032c8', '#0096ff', '#00dcc8'], 1, { mirror: true }),
    nw('Nature', 'Wake Up Slowly', 'The sun comes up over the bed and crosses the wall', 'sun', ['#0a1478', '#ff3c14', '#ff4678', '#1e8cff', '#ffb41e'], 2),
    nw('Nature', 'Little Waterfall', 'Water running down from the top row to the bottom one', 'waterfall', ['#0032c8', '#0096ff', '#00e6dc'], 5),
    nw('Nature', 'Bubble Bath', 'Pink and blue bubbles, rising and popping', 'bubbles', ['#1e1eaa', '#ff50b4', '#50b4ff', '#a064ff'], 4, { glow: 6 }),
    nw('Nature', 'Rolling Thunder', 'Dark blue clouds rolling by, and lightning', 'flow', ['#0a1e8c', '#28147d', '#003c78'], 3, { top: 'storm', topMuch: 3 }),
    nw('Nature', 'Stars over the Bay', 'Northern lights with shooting stars', 'aurora', ['#00ff8c', '#00b4c8', '#5a32ff'], 3, { top: 'star', topMuch: 3 }),
    nw('Nature', 'Beach Holiday', 'Turquoise, sand and coral, with a wave rolling over', 'flow', ['#00c8dc', '#ffb428', '#ff5a50', '#0082ff'], 3, { top: 'wave', topMuch: 3 }),
    nw('Lively', 'Frog Hop', 'A light hops along and splashes where it lands', 'frog', ['#50dc00', '#00c8b4', '#ffc800'], 6, { glow: 10 }),
    nw('Lively', 'Energy Blades', 'A blade of light shoots out, hums, and slides back in', 'sabre', ['#0046ff', '#ff0014', '#00e632'], 5),
    nw('Lively', 'Table Tennis', 'Faster and faster, until somebody misses', 'rally', ['#ffffff', '#ff3c00', '#0078ff'], 5),
    nw('Lively', 'Arm Wrestle', 'Orange and blue push each other back and forth', 'tug', ['#ff5000', '#0078ff'], 5),
    nw('Lively', 'Warp Speed', 'Light rushing out from the middle', 'zoom', ['#0050ff', '#00dcff', '#9600ff'], 7),
    nw('Lively', 'Paint Roller', 'One light paints the triangles in colour after colour', 'brush', ['#ff0078', '#ffaa00', '#00c8a0', '#5a32ff'], 5),
    nw('Lively', 'Black and White', 'Black and white with sharp edges, running along', 'flow', ['#ffffff', '#08080c'], 5, { crisp: true }),
    nw('Lively', 'Hard Candy', 'Pink, yellow and blue with sharp edges, running along', 'flow', ['#ff0078', '#ffdc00', '#00c8ff'], 6, { crisp: true }),
    nw('Lively', 'Motorway', 'Red lights one way, white lights the other', 'traffic', ['#ff1400', '#ffffff'], 6),
    nw('Lively', 'Secret Code', 'Green light running down with bright heads', 'stream', ['#00ff46', '#00b428'], 6),
    nw('Party', 'Disco Night', 'Little spots of light sweeping by, like from a mirror ball', 'mirrorball', ['#3c0082', '#ff28b4', '#00c8ff', '#ffc800'], 6),
    nw('Party', 'Broken Game', 'A picture that jumps and breaks up', 'glitch', ['#7800ff', '#00ffe6', '#ff0096'], 5),
    nw('Party', 'Police Chase', 'Red and blue, flashing in turn', 'siren', ['#ff0000', '#0028ff'], 4),
    nw('Party', 'Make a Wish', 'Nine birthday candles, lit one by one and blown out', 'candles', ['#ff9628', '#ff6e14', '#ffb450'], 5),
    nw('Christmas', 'Christmas Bunting', 'Red, green, gold and blue side by side, twinkling', 'bands', ['#ff0000', '#00b41e', '#ffaa00', '#0050ff'], 3, { crisp: true, top: 'sparkle', topMuch: 3 }),
    nw('Christmas', 'Snowy Night', 'Blue winter light, and snow falling', 'flow', ['#0a28b4', '#0064dc', '#3c3cc8'], 2, { top: 'snow', topMuch: 4 }),
    nw('Christmas', 'Reindeer Hop', 'Red, gold and green, hopping along', 'frog', ['#ff0000', '#ffb43c', '#00c832'], 6, { glow: 10 }),
    nw('Christmas', 'Candy Roll', 'Red and white stripes with sharp edges', 'flow', ['#ff0000', '#ffffff'], 5, { crisp: true }),
  ]),
  // 27 December 2026: a lot calmer, and some more of everything
  ...newOn('2026-12-27', [
    nw('Calm', 'Counting Sheep', 'One long breath of soft violet, from end to end', 'lull', ['#3c1ea0', '#7832c8', '#2846be'], 2),
    nw('Calm', 'Pond at Dusk', 'Soft rings of blue and plum widening very slowly', 'ripple', ['#143caa', '#5a32be', '#0078aa'], 1),
    nw('Calm', 'Dusk over the Bed', 'Orange into rose into violet, hardly moving', 'horizon', ['#ff821e', '#ff3c50', '#a01ea0', '#2814a0'], 4),
    nw('Calm', 'Dying Fire', 'The last embers, glowing up one by one', 'cinders', ['#6e0a00', '#be2300', '#ff6414'], 2),
    nw('Calm', 'Night Sky', 'Deep blue, and now and then a star that comes up slowly', 'night', ['#0a1ea0', '#78aaff', '#b48cff'], 3, { size: 4 }),
    nw('Calm', 'Moonbeam', 'One soft light sailing from side to side in a blue room', 'moon', ['#0a148c', '#3c28b4', '#a0c8ff'], 4),
    nw('Calm', 'Pillow Talk', 'Rose and amber glowing up and down, very slowly', 'glow', ['#ff6432', '#ff3c64', '#c83282'], 1),
    nw('Calm', 'Slow Silk', 'Midnight blue, teal and violet in slow motion', 'silk', ['#0a28a0', '#007896', '#5a28be', '#1450c8'], 0, { size: 4 }),
    nw('Calm', 'Lavender Dream', 'Lilac clouds that hardly move', 'clouds', ['#46288c', '#aa5aff', '#e65ab4'], 2, { size: 4 }),
    nw('Calm', 'Breathe with Me', 'In, and out. All of it breathes with you, about six times a minute', 'fade', ['#00968c', '#1e5abe', '#6e32be'], -1, { top: 'breathe', topMuch: 3 }),
    nw('Calm', 'Book Light', 'Steady warm amber, easy to read by', 'glow', ['#ff9628', '#ff7814', '#ffaa46'], -1),
    nw('Calm', 'Rose Garden', 'Rose, coral and wine folding open and closed', 'wings', ['#ff325a', '#ff7850', '#aa1450'], 0, { glow: 40 }),
    nw('Calm', 'Forest Floor', 'Moss and fern, like light through the leaves', 'silk', ['#00641e', '#28963c', '#78aa00', '#00785a'], 0),
    nw('Calm', 'All Night Long', 'The darkest reds, barely glowing', 'cinders', ['#3c0500', '#640a00', '#500a14'], 2),
    nw('Nature', 'Milford Sound', 'Dark green and blue, with rain running down', 'waterfall', ['#00503c', '#0078a0', '#00b48c'], 2),
    nw('Nature', 'Autumn Walk', 'Gold, orange and red leaves drifting by', 'flow', ['#ff9600', '#ff5000', '#c81400', '#ffc800'], 2),
    nw('Nature', 'Harbour at Night', 'Dark water with a light swinging over it', 'moon', ['#00286e', '#005096', '#ffa03c'], 2),
    nw('Nature', 'Coral Garden', 'Coral and turquoise swaying together', 'aurora', ['#ff5a50', '#ff8c3c', '#00c8c8'], 2, { glow: 20 }),
    nw('Lively', 'Hot Lava', 'Red-hot blobs, melting together', 'lava', ['#8c0000', '#ff2800', '#ffa000'], 5),
    nw('Lively', 'Ribbon Dance', 'A turquoise ribbon and a pink one winding round each other', 'twist', ['#00dcc8', '#ff3296'], 6),
    nw('Lively', 'Pinball', 'A pink ball that never stops', 'bounce', ['#ff1e96', '#00c8ff', '#ffc800'], 8),
    nw('Party', 'Neon Sign', 'Pink, turquoise and yellow, running round and round', 'marquee', ['#ff1496', '#00e6dc', '#ffd200'], 6),
    nw('Party', 'Popping Candy', 'Little bursts of every colour', 'rocket', ['#ff3c96', '#78ff00', '#00c8ff', '#ffb400'], 8),
  ]),
  // 30 December 2026: "make some more effects, but make some more calm ones"
  ...newOn('2026-12-30', [
    nw('Calm', 'Thin Veils', 'Rose and violet sliding past each other, very softly', 'veil', ['#5a1eb4', '#c83cc8', '#ff6e96'], 2),
    nw('Calm', 'Morning Mist', 'Pale blue and green mist, drifting by', 'veil', ['#144678', '#3c8ca0', '#96c8c8'], 1),
    nw('Calm', 'Garden Hammock', 'Warm sand and turquoise, swaying from side to side', 'hammock', ['#ffa03c', '#ffc878', '#00b4aa'], 2),
    nw('Calm', 'Rocking Boat', 'Deep sea colours rocking to and fro', 'hammock', ['#0a2896', '#0078c8', '#00c8b4'], 1),
    nw('Calm', 'Warm Honey', 'Golden light melting slowly, for the evening', 'silk', ['#ff8c14', '#ffb450', '#ffd296'], 0, { size: 4 }),
    nw('Calm', 'Lilac Breeze', 'Lilac and soft blue, every triangle breathing in its own time', 'glow', ['#6e3cdc', '#aa78ff', '#5078ff'], 1),
    nw('Calm', 'Beach Fire', 'A low fire with a little blue and green in it', 'cinders', ['#821400', '#ff5a14', '#008c78'], 3),
    nw('Calm', 'Soft Rain', 'Rings of grey-blue, widening from the middle', 'ripple', ['#28468c', '#4682b4', '#5a5aaa'], 1),
    nw('Calm', 'Winter Stars', 'A dark sky, and small stars coming up one by one', 'night', ['#141464', '#c8dcff', '#8cb4ff', '#ffe6b4'], 3, { size: 5 }),
    nw('Nature', 'Bush Walk', 'Deep green and blue, with a glint of light now and then', 'silk', ['#003c50', '#00783c', '#1450a0', '#5a8c00'], 2, { top: 'sparkle', topMuch: 1, topColor: '#c8ffb4' }),
    nw('Nature', 'Evening Tide', 'Low sun on the water, with a slow wave of light', 'horizon', ['#0064a0', '#00a0b4', '#ffb43c', '#ff6e28'], 3, { top: 'wave', topMuch: 1, topColor: '#ffdca0' }),
    nw('Lively', 'Fizzy Lemonade', 'Lemon, raspberry and lime fizzing by', 'glitter', ['#ffdc00', '#ff3282', '#78e600'], 5, { size: 4 }),
  ]),
];
// What each of the older ones is for.
const MOOD = {
  Calm: ['Silk', 'Galaxy', 'Lava Lamp', 'Stained Glass', 'Goodnight', 'Day to Night', 'Northern Ribbon', 'Sea Breeze', 'Fireflies', 'Savannah Sunset', 'Candy Swirl'],
  Nature: ['Rolling Waves', 'Campfire', 'Arctic Sky', 'Thunderstorm', 'Flower Garden', 'Comet Trail', 'Lion\'s Mane', 'Shooting Star', 'Storm at Night'],
  Party: ['Neon City', 'Fireworks', 'Disco Floor', 'Party Rockets', 'Night Rider', 'Crash and Flash', 'Ping Pong', 'Rainbow Wheels'],
  Christmas: ['Christmas wreaths', 'Christmas Bulbs', 'Christmas Planets', 'Candy Canes', 'Snowfall', 'Christmas Zigzag', 'Candy Stripes'],
};
const moodOf = (d) => d.mood || Object.keys(MOOD).find((m) => MOOD[m].includes(d.name)) || 'Lively';
// What doesn't come out without rings.
const RINGS = ['Christmas wreaths', 'Spinning Planets', 'Christmas Planets', 'Clockwork', 'Rainbow Wheels', 'Candy Swirl', 'Flower Garden', 'Galaxy', 'Radar', 'Kaleidoscope', 'Christmas Bulbs', 'Fill the Glass'];
const offered = (positions, orientation) => { const p = places(positions, orientation); return p.length && !p[0].rings ? TRIANGLES.concat(LIST.filter((d) => !RINGS.includes(d.name))) : p.length ? SHAPES.concat(LIST) : LIST; };
const layout = (positions, orientation) => { const p = places(positions, orientation); return p.length && p[0].rings ? 'rings' : 'row'; };
const byId = (id) => LIST.find((d) => d.id === String(id)) || TRIANGLES.find((d) => d.id === String(id)) || SHAPES.find((d) => d.id === String(id)) || own(myfx.get(id)) || null;
// The panels, each knowing when a chase comes past it. Worked out once for a wall (finding out which way up it hangs takes a tablet a while), and not to be
// changed by whoever gets them.
const walls = new Map();
function places(positions, orientation) {
  const key = (positions || []).map((p) => (p ? [p.panelId, p.x, p.y, p.shapeType].join() : '')).join(' ') + '|' + (Number(orientation) || 0);
  if (!walls.has(key)) { if (walls.size > 7) walls.clear(); walls.set(key, placesOf(positions, orientation)); }
  return walls.get(key);
}
function placesOf(positions, orientation) {
  const all = roles(positions, orientation), way = all.length ? route(all) : [], on = all.filter((p) => way.includes(p.id));
  // From the middle of the wall, counted in panels: how far across and up each one hangs, and how far the outermost do.
  const hex = all.filter((p) => p.type === 7), like = hex.length > 1 ? hex : all, gap = Math.min(...like.map((a) => Math.min(...like.filter((b) => b !== a).map((b) => Math.hypot(a.px - b.px, a.py - b.py)))), Infinity), D = Number.isFinite(gap) && gap > 0 ? gap : 100;
  const ex = Math.max(1, ...all.map((p) => Math.abs(p.px) / D)), ey = Math.max(0.5, ...all.map((p) => Math.abs(p.py) / D));
  all.forEach((p) => Object.assign(p, { gx: p.px / D, gy: p.py / D, ex, ey }));
  const near = (p) => on.reduce((m, q) => (Math.hypot(q.px - p.px, q.py - p.py) < Math.hypot(m.px - p.px, m.py - p.py) ? q : m), on[0]);
  all.forEach((p) => { const id = way.includes(p.id) || !on.length ? p.id : near(p).id; p.at = way.map((x, i) => (x === id ? i : -1)).filter((i) => i >= 0); p.n = way.length || 1; const n = p.at[0] || 0; p.turn = p.rings ? (p.role === 'link' ? 0 : p.role === 'candle' ? 0.5 : p.k / 6) : n / p.n; p.odd = p.rings && p.role === 'leaf' ? p.k % 2 : p.rings ? 0 : n % 2; });
  return all;
}

// What the screen needs to know of a panel to move the colours over it itself.
const placed = (p) => { const o = {}, r = (v) => Math.round(v * 1000) / 1000; for (const k of ['id', 'ring', 'k', 'spin', 'role', 'i', 'at', 'n', 'odd', 'rings']) o[k] = p[k]; for (const k of ['x', 'y', 'gx', 'gy', 'ex', 'ey', 'turn']) o[k] = r(p[k]); return o; };

const toHsb = (hex) => { const c = hexToRgb(hex), max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b), d = max - min;
  const h = !d ? 0 : max === c.r ? ((c.g - c.b) / d + 6) % 6 : max === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4;
  return { hue: Math.round(h * 60) % 360, saturation: max ? Math.round(d / max * 100) : 0, brightness: Math.round(max / 2.55) }; };
// One of Nanoleaf's own movements, written the way it wants it.
function moving(d, o, k) {
  const m = o.move, opts = [['transTime', Math.max(5, Math.min(600, Math.round((o.trans || 40) / (k || 1))))]];
  if (m !== 'wheel') opts.push(['delayTime', o.wait || 0]);
  if (m !== 'random' && m !== 'highlight') opts.push(['loop', true]);
  if (m === 'flow' || m === 'wheel') opts.push(['linDirection', 'right']);
  if (m === 'highlight') opts.push(['mainColorProb', o.main || 80]);
  return { version: '2.0', animName: d.id, animType: 'plugin', colorType: 'HSB', pluginType: 'color', pluginUuid: MOVES[m].id,
    pluginOptions: opts.map(([name, value]) => ({ name, value })), palette: d.colours.map((c) => Object.assign(toHsb(c), { probability: 0 })), hasOverlay: false };
}

// The painted calm ones, so many times slower than they were painted.
const EASY = { fireflies: 2, lava: 2, days: 2 }, slower = (f, k) => (k ? f.map((l) => l.map(([c, t]) => [c, t * k])) : f);
const framesOf = (d, all, k) => quicker(slower(filmOf(d, all), EASY[d.key]), k);
// k times as fast (core/tempo.js). Counted from the start of the round, so the panels stay in step; one that comes too soon after the one before is left out.
function quicker(film, k) {
  if (!film || !k || k === 1) return film;
  return film.map((l) => { let sum = 0, at = 0; const out = []; for (const [c, t] of l) { sum += t; const n = Math.max(1, Math.round(sum / k)); if (n > at) { out.push([c, n - at]); at = n; } } return out; });
}
const filmOf = (d, all) => (d.other ? filmOf(Object.assign({}, d, { other: null }), all).map((l) => l.map(([c, t]) => [d.other(c), t])) : d.mine ? effects.frames(d.mine, all) : d.key === 'wreaths' ? all.map((p) => wreaths.frames(p)) : all.map((p) => PAINTED[d.key].paint(p, all)));
// The ways to put a design on a Nanoleaf, best first: [name, what to send]. Models and firmwares differ in what they take, and one with 50 saved
// effects answers a bare "400" to every new one, so: saved, then only shown (nothing is stored), and the hub painting it live ('live', core/nanostream.js).
// Last, Nanoleaf's own movement in the same colours. from: which step of it to begin with, in tenths of a second. k: how many times as fast.
function writes(id, positions, orientation, from, k, loose) {
  const d = byId(id), all = places(positions, orientation), out = [];
  if (!d || !all.length) return [];
  let f = framesOf(d, all, k); if (f) f = f.map((x) => thin(x, loose || 4)); if (f && from) f = f.map((x) => since(x, from));
  const both = (what, w) => {
    const plain = Object.assign({}, w, { version: '1.0' }); delete plain.hasOverlay;
    // (someone's own effect stays on the hub: nothing with a made-up name is left behind in the Nanoleaf app)
    if (!myfx.is(d.id)) out.push(['saved ' + what, Object.assign({ command: 'add' }, w)], ['saved ' + what + ' 1', Object.assign({ command: 'add' }, plain)]);
    out.push(['shown ' + what, Object.assign({ command: 'display' }, w)], ['shown ' + what + ' 1', Object.assign({ command: 'display' }, plain)]);
  };
  if (f) {
    both('design', { version: '2.0', animName: d.id, animType: 'custom', colorType: 'HSB', animData: [all.length].concat(...all.map((p, i) => [p.id, f[i].length].concat(...f[i].map(([c, t]) => [c[0], c[1], c[2], 0, t])))).join(' '), loop: true, palette: [], hasOverlay: false });
    out.push(['live', { command: 'display', animType: 'extControl', extControlVersion: 'v2' }]);
  }
  both('movement', moving(d, (d.mine ? { move: MINE[d.mine.move], trans: Math.max(5, Math.round(66 - d.mine.speed * 6)) } : { move: (PAINTED[d.key] || { move: 'highlight' }).move }), k));
  return out;
}
// The same movement in fewer steps, for panels that run it themselves: a step that lies on the way from the one before to the one after says nothing new. loose: how far off a colour may
// be (0-255). Half of them go without anybody seeing it, and that is half as much for a slow controller to read and to pass on to its panels ("still glitchy and laggy", 2 January 2027).
function thin(frames, loose) {
  const n = frames.length; if (n < 3) return frames;
  const P = [[0, frames[n - 1][0]]], keep = new Set([0, n]); let t = 0; for (const [c, d] of frames) P.push([t += d, c]);
  const go = (a, b) => {
    let worst = loose, at = 0; const [ta, ca] = P[a], [tb, cb] = P[b];
    for (let i = a + 1; i < b; i++) { const k = (P[i][0] - ta) / (tb - ta); for (let j = 0; j < 3; j++) { const e = Math.abs(P[i][1][j] - ca[j] - (cb[j] - ca[j]) * k); if (e > worst) { worst = e; at = i; } } }
    if (at) { keep.add(at); go(a, at); go(at, b); }
  };
  go(0, n); const l = [...keep].sort((a, b) => a - b); return l.slice(1).map((i, k) => [P[i][1], P[i][0] - P[l[k]][0]]);
}
// The same round, begun so many tenths of a second further on.
function since(frames, from) {
  const long = frames.reduce((n, x) => n + x[1], 0); let t = from % long, i = 0;
  while (t >= frames[i][1]) t -= frames[i++][1];
  if (!t) return frames.slice(i).concat(frames.slice(0, i));
  const was = frames[(i || frames.length) - 1][0], [c, n] = frames[i];
  return [[c, n - t]].concat(frames.slice(i + 1), frames.slice(0, i), [[mix(was, c, t / n), t]]);
}
// The same design for painting live: every panel's frames.
function live(id, positions, orientation, k) {
  const d = byId(id), all = places(positions, orientation), f = d && all.length ? framesOf(d, all, k) : null;
  return f ? all.map((p, i) => ({ id: p.id, frames: f[i] })) : null;
}

const colourAt = (frames, t) => { let was = frames[frames.length - 1][0]; for (const [c, n] of frames) { if (t < n) return mix(was, c, t / n); t -= n; was = c; } return was; };
// A still picture of a design on the panels.
// The moment of a film that shows best what it is: bright, in many colours.
function best(film) {
  let at = 0.12, top = 0;
  for (let i = 0; i < 24; i++) {
    const cs = film.map((f) => colourAt(f, i / 24 * f.reduce((a, x) => a + x[1], 0))), score = cs.reduce((a, c) => a + Math.max(...c), 0) / cs.length / 255 + new Set(cs.map((c) => c.map((v) => Math.round(v / 64)).join())).size / 6;
    if (score > top) { top = score; at = i / 24; }
  }
  return at;
}
function picture(id, positions, orientation) {
  const d = byId(id), all = places(positions, orientation);
  if (!d || !all.length) return null;
  const f = framesOf(d, all);
  const at = d.mine ? best(f) : (PAINTED[d.key] || { at: 0.01 }).at;
  return draw(all, (p, i) => colourAt(f[i], at * f[i].reduce((a, x) => a + x[1], 0)));
}
// The panels as they hang, each in the colour asked for.
function draw(all, col) {
  const xs = all.map((p) => p.px), ys = all.map((p) => p.py), pad = 80, x0 = Math.min(...xs) - pad, y1 = Math.max(...ys) + pad, w = Math.max(...xs) + pad - x0, h = y1 - Math.min(...ys) + pad;
  const poly = (p, r, k, a0) => Array.from({ length: k }, (_, j) => { const a = a0 + j * TAU / k; return (p.px - x0 + r * Math.cos(a)).toFixed(0) + ',' + (y1 - p.py - r * Math.sin(a)).toFixed(0); }).join(' ');
  const shape = (p) => {
    if (p.type === 7) return poly(p, 63, 6, 0);
    if (![0, 8, 9].includes(p.type)) return poly(p, 46, 4, Math.PI / 4);
    // A triangle points up when what it touches is below it or up to its sides.
    const q = all.filter((x) => x !== p).reduce((b, x) => (Math.hypot(x.px - p.px, x.py - p.py) < Math.hypot(b.px - p.px, b.py - p.py) ? x : b), all[p === all[0] ? 1 : 0] || p);
    const a = Math.atan2(q.py - p.py, q.px - p.px), up = Math.cos(3 * (a + Math.PI / 2)) > 0;
    return poly(p, p.type === 9 ? 36 : 74, 3, up ? Math.PI / 2 : -Math.PI / 2);
  };
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w.toFixed(0) + ' ' + h.toFixed(0) + '">' + all.map((p, i) => { const c = col(p, i); return '<polygon points="' + shape(p) + '" fill="' + rgbToHex(c[0], c[1], c[2]) + '" stroke="#0b0b14" stroke-width="5"/>'; }).join('') + '</svg>';
}
// The same with every panel dark, in the order of places(): the effect maker colours them itself, over and over.
const canvas = (all) => (all.length ? draw(all, () => [18, 18, 30]) : null);

// One of Nanoleaf's own movements, by its number.
const moveKey = (uuid) => Object.keys(MOVES).find((k) => MOVES[k].id === String(uuid || '').toLowerCase()) || null;
// Painted panel by panel, not made with a recipe?
const painted = (d) => !d.mine;
module.exports = { placed, painted, moveKey, moodOf, LIST, SHAPES, TRIANGLES, offered, layout, MOVES, byId, thin, places, canvas, moveName, writes, since, live, quicker, picture, framesOf, colourAt, route };
