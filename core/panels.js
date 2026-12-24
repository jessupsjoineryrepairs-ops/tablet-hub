'use strict';
// How Nanoleaf panels hang: which way is up, the rings of six hexagons, and what each panel is in them.

// The living room's Shapes the right way up, from the map in the Nanoleaf app: middles of the hexagons, then of the small triangles.
const MAP = [[382, 608], [480, 548], [477, 432], [378, 378], [279, 436], [280, 552], [746, 658], [844, 598], [843, 483], [741, 429], [644, 488], [645, 603], [608, 316], [706, 258], [705, 142], [604, 88], [506, 147], [508, 261], [970, 254], [1068, 195], [1066, 80], [966, 24], [867, 82], [870, 198],
  [382, 530], [776, 524], [608, 164], [938, 160], [444, 339], [446, 302], [678, 392], [676, 352], [776, 222], [806, 237]];
const HEXES = 24;
// The bedroom's nine Light Panels, a zigzag of triangles, from a photo: left to right.
const ZIGZAG = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]];
const TRI = (p) => p.shapeType === 0 || p.shapeType === 8;
const KNOWN = [{ map: MAP, fits: (all) => all.filter((p) => p.shapeType === 7).length === HEXES }, { map: ZIGZAG, fits: (all) => all.every(TRI) }];
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (list) => ({ x: list.reduce((n, p) => n + p.x, 0) / list.length, y: list.reduce((n, p) => n + p.y, 0) / list.length });
const turn = (list, deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), m = middle(list); return list.map((p) => ({ ...p, x: (p.x - m.x) * c - (p.y - m.y) * s, y: (p.x - m.x) * s + (p.y - m.y) * c })); };

// The panels don't say which way up they were hung. These ones are known, so turn them until they fit the map; others follow the direction
// set in the Nanoleaf app. That one is counted anticlockwise, so they are turned back by it.
function upright(positions, orientation) {
  const all = (positions || []).filter((p) => p && p.panelId > 0 && p.shapeType !== 1 && Number.isFinite(p.x) && Number.isFinite(p.y)) // 0 = the controller, 1 = the Rhythm module
    .map((p) => (p.shapeType == null ? { ...p, shapeType: 0 } : p)); // the first ones, all triangles, don't say
  if (!all.length) return [];
  for (const known of KNOWN) {
    if (all.length !== known.map.length || !known.fits(all)) continue;
    const map = known.map.map((p) => ({ x: p[0], y: p[1] })), m = middle(map);
    map.forEach((p) => { p.x -= m.x; p.y -= m.y; });
    let best = null;
    for (let deg = 0; deg < 360; deg += 2) {
      const t = turn(all, deg), miss = t.reduce((n, p) => n + Math.min(...map.map((q) => far(p, q))), 0) / t.length;
      if (!best || miss < best.miss) best = { miss, t };
    }
    if (best.miss < 25) return best.t;
  }
  return turn(all, -(Number(orientation) || 0));
}

// Each panel: { id, type, x, y (-1 to 1, up is +), ring, k (place round the ring, clockwise from the top), role: 'leaf' | 'candle' | 'link', spin, near }
//   candle = a small panel inside a ring, link = one between two rings. spin: neighbouring rings are 1 and -1, like cogs.
function roles(positions, orientation) {
  const all = upright(positions, orientation);
  if (!all.length) return [];
  const hex = all.filter((p) => p.shapeType === 7), out = new Map(), rings = [];
  let D = Infinity;
  hex.forEach((a, i) => hex.slice(i + 1).forEach((b) => { D = Math.min(D, far(a, b)); }));
  // The middle of a ring lies halfway between two hexagons opposite each other, has no hexagon on it and at least five around it.
  hex.forEach((a, i) => hex.slice(i + 1).forEach((b) => {
    if (Math.abs(far(a, b) - 2 * D) > D * 0.2) return;
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (rings.some((r) => far(r, c) < D * 0.5) || hex.some((h) => far(h, c) < D * 0.5)) return;
    if (hex.filter((h) => Math.abs(far(h, c) - D) < D * 0.2).length >= 5) rings.push(c);
  }));
  rings.sort((a, b) => a.x - b.x || a.y - b.y);
  // The ring the others hang on turns the other way.
  const reach = rings.map((r) => rings.reduce((n, q) => n + far(r, q), 0)), hub = reach.indexOf(Math.min(...reach));
  const put = (p, o) => out.set(p.panelId, Object.assign({ id: p.panelId, type: p.shapeType, px: p.x, py: p.y }, o));
  rings.forEach((c, ring) => {
    hex.filter((h) => !out.has(h.panelId) && far(h, c) < D * 1.2)
      .map((h) => ({ h, a: (Math.atan2(h.x - c.x, h.y - c.y) + 2 * Math.PI + 0.26) % (2 * Math.PI) })).sort((p, q) => p.a - q.a)
      .forEach(({ h }, k) => put(h, { ring, k, role: 'leaf' }));
  });
  all.filter((p) => !out.has(p.panelId)).sort((a, b) => a.x - b.x || a.y - b.y).forEach((p, i) => {
    let ring = 0;
    rings.forEach((c, n) => { if (far(c, p) < far(rings[ring], p)) ring = n; });
    if (!rings.length) put(p, { ring: i % 4, k: i % 6, role: 'leaf' }); // another shape altogether: the same colours, side by side
    else if (p.shapeType === 7) put(p, { ring, k: i % 6, role: 'leaf' });
    else put(p, { ring, k: 0, role: far(rings[ring], p) < D * 0.75 ? 'candle' : 'link' });
  });
  const list = Array.from(out.values()), size = Math.max(1, ...list.map((p) => Math.max(Math.abs(p.px), Math.abs(p.py))));
  const tall = Math.max(1, ...list.map((p) => Math.abs(p.py)));
  list.forEach((p, i) => Object.assign(p, { i, x: p.px / size, y: p.py / tall, hub, rings: rings.length, spin: p.ring === hub ? -1 : 1 }));
  return list;
}

module.exports = { MAP, ZIGZAG, HEXES, roles, upright };
