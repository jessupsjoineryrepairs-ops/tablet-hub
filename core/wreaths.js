'use strict';
// "Christmas wreaths": a slow Christmas design for Nanoleaf panels, painted onto the panels as they really hang.
// Rings of six hexagons become wreaths, small panels inside a ring are the candle in its middle, small panels between rings are the
// fairy lights joining them. Every panel fades slowly through four pictures; the change drifts round each wreath and on to the next one.

const NAME = 'Hub Christmas wreaths';
const GREEN = [0, 170, 35], PINE = [0, 95, 25], RED = [255, 0, 0], RUBY = [190, 0, 8], GOLD = [255, 120, 0], CREAM = [255, 175, 85];
const FADE = 80, HOLD = 60; // tenths of a second
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Which part each panel plays: { id, ring, k (place round the ring), role: 'leaf' | 'candle' | 'link' }
function roles(positions) {
  const all = (positions || []).filter((p) => p && p.panelId > 0 && Number.isFinite(p.x) && Number.isFinite(p.y)); // 0 = the controller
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
  rings.forEach((c, ring) => {
    hex.filter((h) => !out.has(h.panelId) && far(h, c) < D * 1.2)
      .map((h) => ({ h, a: (Math.atan2(h.x - c.x, h.y - c.y) + 2 * Math.PI + 0.26) % (2 * Math.PI) })).sort((p, q) => p.a - q.a) // clockwise from the top
      .forEach(({ h }, k) => out.set(h.panelId, { id: h.panelId, ring, k, role: 'leaf' }));
  });
  all.filter((p) => !out.has(p.panelId)).sort((a, b) => a.x - b.x || a.y - b.y).forEach((p, i) => {
    let ring = 0;
    rings.forEach((c, n) => { if (far(c, p) < far(rings[ring], p)) ring = n; });
    if (!rings.length) out.set(p.panelId, { id: p.panelId, ring: i % 4, k: i % 6, role: 'leaf' }); // another shape altogether: the same colours, side by side
    else if (p.shapeType === 7) out.set(p.panelId, { id: p.panelId, ring, k: i % 6, role: 'leaf' });
    else out.set(p.panelId, { id: p.panelId, ring, k: 0, role: far(rings[ring], p) < D * 0.75 ? 'candle' : 'link' });
  });
  return Array.from(out.values());
}

// The four pictures.
function colours(p) {
  if (p.role === 'candle') return [CREAM, RED, GOLD, GOLD];
  if (p.role === 'link') return [GOLD, RUBY, GREEN, CREAM];
  return [
    p.k % 3 === 0 ? RED : p.k % 3 === 1 ? GREEN : PINE, // green wreaths with two red berries
    p.k % 2 ? CREAM : GOLD, // candlelight
    p.k % 2 ? CREAM : RED, // candy canes
    p.ring % 2 ? (p.k % 2 ? GREEN : PINE) : (p.k % 2 ? RED : RUBY), // red wreaths and green ones side by side
  ];
}
const isRed = (c) => c === RED || c === RUBY, isGreen = (c) => c === GREEN || c === PINE;

function frames(p) {
  const pics = colours(p), wait = Math.min(HOLD - 5, 1 + p.k * 5 + (p.ring % 4) * 8), out = [[pics[0], wait]];
  for (let i = 1; i <= pics.length; i++) {
    const from = pics[i - 1], to = pics[i % pics.length];
    // Red straight to green goes through a muddy brown: by way of gold instead.
    if ((isRed(from) && isGreen(to)) || (isGreen(from) && isRed(to))) out.push([GOLD, FADE / 2], [to, FADE / 2]);
    else out.push([to, FADE]);
    out.push([to, i === pics.length ? HOLD - wait : HOLD]);
  }
  return out;
}

// What the Nanoleaf is sent: "panels; for each: id, frames, then R G B W time (tenths of a second)".
function animation(positions) {
  const list = roles(positions);
  if (!list.length) return null;
  const data = [list.length];
  for (const p of list) { const f = frames(p); data.push(p.id, f.length); for (const [c, t] of f) data.push(c[0], c[1], c[2], 0, t); }
  return { animName: NAME, animType: 'custom', animData: data.join(' '), loop: true, palette: [] };
}

module.exports = { NAME, roles, frames, animation };
