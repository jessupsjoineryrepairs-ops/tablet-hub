'use strict';
// Designs made for Nanoleaf panels, painted onto the panels as they really hang (core/panels.js), and a few that use Nanoleaf's own movements.
// A painted design gives each panel its own list of frames [colour, time]: fade to that colour over so many tenths of a second, round and round.
// Each one also has a `move`: Nanoleaf's own movement in the same colours, for panels that won't take the painted one.
const { roles } = require('./panels');
const wreaths = require('./wreaths');
const { hsvToRgb, rgbToHex, hexToRgb } = require('./color');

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

// The way a comet flies: round each outer ring, over the links, through the middle ring to the next one.
function route(all) {
  if (!all.length || all[0].rings < 2) return all.slice().sort((a, b) => a.px - b.px || a.py - b.py).map((p) => p.id);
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

// These are Nanoleaf's own movements, with colours of the hub's.
const MOVING = {
  kaleidoscope: { name: 'Kaleidoscope', about: 'Jewel colours bursting out from the middle', move: 'explode', trans: 14, wait: 3, colours: ['#ff0050', '#ff8c00', '#00dc78', '#00aaff', '#7800ff', '#ff00c8'] },
  silk: { name: 'Silk', about: 'Teal melting into violet, very smooth', move: 'flow', trans: 28, wait: 0, colours: ['#00c8b4', '#0078ff', '#5a1eff', '#be14dc', '#5a1eff', '#0078ff'] },
  galaxy: { name: 'Galaxy', about: 'Deep blue space, stars coming and going', move: 'highlight', trans: 12, wait: 6, main: 78, colours: ['#0a0a5a', '#aabeff', '#ff50c8', '#6e28ff', '#ffe6b4'] },
  candy: { name: 'Candy Swirl', about: 'Pink, peach and mint going round', move: 'wheel', trans: 16, wait: 0, colours: ['#ff4696', '#ff8c5a', '#ffd25a', '#5ae6aa', '#5ab4ff', '#b478ff'] },
};

const LIST = [{ key: 'wreaths', id: wreaths.NAME, name: 'Christmas wreaths', about: 'Four wreaths, softly changing', kind: 'Painted', colours: ['#ff0000', '#00aa23', '#ff7800', '#00aa23'] }]
  .concat(Object.keys(PAINTED).map((k) => ({ key: k, id: 'Hub ' + PAINTED[k].name, name: PAINTED[k].name, about: PAINTED[k].about, kind: PAINTED[k].how || 'Painted', colours: PAINTED[k].colours })))
  .concat(Object.keys(MOVING).map((k) => ({ key: k, id: 'Hub ' + MOVING[k].name, name: MOVING[k].name, about: MOVING[k].about, kind: MOVES[MOVING[k].move].name, colours: MOVING[k].colours })));
const byId = (id) => LIST.find((d) => d.id === String(id)) || null;

const toHsb = (hex) => { const c = hexToRgb(hex), max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b), d = max - min;
  const h = !d ? 0 : max === c.r ? ((c.g - c.b) / d + 6) % 6 : max === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4;
  return { hue: Math.round(h * 60) % 360, saturation: max ? Math.round(d / max * 100) : 0, brightness: Math.round(max / 2.55) }; };
// One of Nanoleaf's own movements, written the way it wants it.
function moving(d, o) {
  const m = o.move, opts = [['transTime', o.trans || 40]];
  if (m !== 'wheel') opts.push(['delayTime', o.wait || 0]);
  if (m !== 'random' && m !== 'highlight') opts.push(['loop', true]);
  if (m === 'flow' || m === 'wheel') opts.push(['linDirection', 'right']);
  if (m === 'highlight') opts.push(['mainColorProb', o.main || 80]);
  return { version: '2.0', animName: d.id, animType: 'plugin', colorType: 'HSB', pluginType: 'color', pluginUuid: MOVES[m].id,
    pluginOptions: opts.map(([name, value]) => ({ name, value })), palette: d.colours.map((c) => Object.assign(toHsb(c), { probability: 0 })), hasOverlay: false };
}

const framesOf = (d, all) => (d.key === 'wreaths' ? all.map((p) => wreaths.frames(p)) : PAINTED[d.key] ? all.map((p) => PAINTED[d.key].paint(p, all)) : null);
// The ways to put a design on a Nanoleaf, best first: [name, what to send]. Models and firmwares differ in what they take, and one with 50 saved
// effects answers a bare "400" to every new one, so: saved, then only shown (nothing is stored), and the hub painting it live ('live', core/nanostream.js).
// Last, Nanoleaf's own movement in the same colours.
function writes(id, positions, orientation) {
  const d = byId(id), all = roles(positions, orientation), out = [];
  if (!d || !all.length) return [];
  const f = framesOf(d, all);
  const both = (what, w) => {
    const plain = Object.assign({}, w, { version: '1.0' }); delete plain.hasOverlay;
    out.push(['saved ' + what, Object.assign({ command: 'add' }, w)], ['saved ' + what + ' 1', Object.assign({ command: 'add' }, plain)]);
    out.push(['shown ' + what, Object.assign({ command: 'display' }, w)], ['shown ' + what + ' 1', Object.assign({ command: 'display' }, plain)]);
  };
  if (f) {
    both('design', { version: '2.0', animName: d.id, animType: 'custom', colorType: 'HSB', animData: [all.length].concat(...all.map((p, i) => [p.id, f[i].length].concat(...f[i].map(([c, t]) => [c[0], c[1], c[2], 0, t])))).join(' '), loop: true, palette: [], hasOverlay: false });
    out.push(['live', { command: 'display', animType: 'extControl', extControlVersion: 'v2' }]);
  }
  both('movement', moving(d, MOVING[d.key] || { move: (PAINTED[d.key] || { move: 'highlight' }).move }));
  return out;
}
// The same design for painting live: every panel's frames.
function live(id, positions, orientation) {
  const d = byId(id), all = roles(positions, orientation), f = d && all.length ? framesOf(d, all) : null;
  return f ? all.map((p, i) => ({ id: p.id, frames: f[i] })) : null;
}

const colourAt = (frames, t) => { let was = frames[frames.length - 1][0]; for (const [c, n] of frames) { if (t < n) return mix(was, c, t / n); t -= n; was = c; } return was; };
// A still picture of a design on the panels.
function picture(id, positions, orientation) {
  const d = byId(id), all = roles(positions, orientation);
  if (!d || !all.length) return null;
  const f = framesOf(d, all), pal = d.colours.map((h) => { const c = hexToRgb(h); return [c.r, c.g, c.b]; }), n = pal.length;
  const at = (PAINTED[d.key] || { at: 0.01 }).at, m = (MOVING[d.key] || {}).move;
  const col = (p, i) => {
    if (f) return colourAt(f[i], at * f[i].reduce((a, x) => a + x[1], 0));
    if (m === 'highlight') { const r = dice(p.id); r(); return r() < 0.62 ? pal[0] : pal[1 + Math.floor(r() * (n - 1))]; }
    return ramp(pal, m === 'explode' ? Math.min(1, Math.hypot(p.x, p.y)) : (p.x + 1) / 2);
  };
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

module.exports = { LIST, MOVES, byId, moveName, writes, live, picture, framesOf, colourAt, route };
