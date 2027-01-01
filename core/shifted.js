'use strict';
const W = 160, H = 90, CW = W / 2, CH = H / 2; // the small grey picture that movement is looked for in (core/lookout.js), and its blocks of two by two
// How far the whole picture went between two of the small grey ones, when the camera itself turned: { x, y } as shares of the picture, or null when they have too little in common.
function shifted(a, b) {
  const w = CW, h = CH, small = (f) => { const o = new Int16Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * W + x * 2; o[y * w + x] = (f[i] + f[i + 1] + f[i + W] + f[i + W + 1]) >> 2; } return o; }, p = small(a), q = small(b); let best = null, sp = 0; for (let i = 0; i < p.length; i++) sp += p[i]; const lim = Math.max(6, sp / p.length * 0.07);
  for (let dy = -14; dy <= 14; dy++) for (let dx = -44; dx <= 44; dx++) {
    let n = 0, ok = 0, mid = 0; const x0 = Math.max(0, -dx), x1 = Math.min(w, w - dx), y0 = Math.max(0, -dy), y1 = Math.min(h, h - dy); for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { n++; mid += q[(y + dy) * w + x + dx] - p[y * w + x]; }
    mid = Math.max(-25, Math.min(25, Math.round(mid / n))); n = 0; // (it may have become a little lighter or darker)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x += 2) { n++; if (Math.abs(q[(y + dy) * w + x + dx] - p[y * w + x] - mid) < lim) ok++; }
    const s = ok / n - (Math.abs(dx) + Math.abs(dy)) * 0.0004; if (!best || s > best.s) best = { s, x: dx / w, y: dy / h };
  }
  return best.s > 0.5 ? { x: best.x, y: best.y } : null;
}
module.exports = { shifted, W, H };
