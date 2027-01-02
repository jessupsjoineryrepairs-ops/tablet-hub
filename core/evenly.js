'use strict';
// "The video has to be smooth too." (1 January 2027) A camera on the Wi-Fi puts the time on its pictures when it gets round to sending them: 40 ms after the last one, then 95, then 60. Played back like
// that, a car goes past in little jerks. So the times in the film are made even again: every picture as long as the next. The pictures themselves aren't touched, nothing is made again, and it takes
// a moment: only the small table of times in the film's head is written over (in the same place, and never longer than it was). A real gap, where the camera stood still, stays one.
const fs = require('fs');

function* boxes(b, from, to) { for (let i = from; i + 8 <= to;) { const n = b.readUInt32BE(i); if (n < 8 || i + n > to) return; yield { type: b.toString('latin1', i + 4, i + 8), at: i, from: i + 8, to: i + n }; i += n; } }
function find(b, path, from, to) { let l = [{ from, to }]; for (const p of path) l = l.flatMap((x) => [...boxes(b, x.from, x.to)].filter((y) => y.type === p)); return l; }

// [[how many, how long], ...] -> the same, evened; or null when there is nothing to do. (most: how many rows there may be)
// "Make sure the playback is correct as well and not laggy" (2 January 2027). All of it used to get the same step: where a camera had slowed down for the dark, or the Wi-Fi had stood still for a second, the rest of
// the film ran too quickly or too slowly for it, and a second's wait came out as a picture that stands still and then ten that rush past. So now: what came late, all at once, goes back to when it was taken; and the
// steps are even for as long as that stays within two pictures of the truth. How long it is altogether never changes.
function even(runs, most) {
  const d = []; for (const [n, t] of runs) { if (n > 200000 || d.length > 200000) return null; for (let i = 0; i < n; i++) d.push(t); } if (d.length < 8) return null;
  const body = d.slice(0, -1), n = body.length, half = (l) => l.sort((a, b) => a - b)[l.length >> 1], mid = half(body.slice()); if (!mid) return null; // (the last one has no next one: how long it is was only a guess)
  if (body.filter((t) => Math.abs(t - mid) > mid * 0.12).length <= n * 0.03) return null;
  const at = [0]; for (const t of body) at.push(at[at.length - 1] + t); const step = []; for (let i = 0; i < n; i += 16) { const l = body.slice(Math.max(0, i - 24), i + 40), near = half(l.slice()) || mid, mean = (x) => x.reduce((a, t) => a + t, 0) / x.length, m = Math.min(mean(l), mean(l.filter((t) => t > near * 0.2 && t < near * 3))) * 0.95; for (let k = i; k < Math.min(n, i + 16); k++) step.push(m); } // (its usual step thereabouts)
  const real = at.slice(); for (let i = n - 1; i >= 0; i--) real[i] = Math.min(at[i], real[i + 1] - step[i]); // (a picture was taken at least a step before the next one, however late both came in)
  real[0] = 0; for (let i = 1; i < n; i++) real[i] = Math.round(Math.max(real[i], real[i - 1] + Math.min(step[i - 1] * 0.85, (at[n] - real[i - 1]) / (n - i + 1))));
  const draw = (most) => { // as few straight lines as will do
    const knots = [0], todo = [[0, n]]; while (todo.length) { const [a, z] = todo.pop(); let far = most, k = 0; for (let i = a + 1; i < z; i++) { const off = Math.abs(real[i] - real[a] - (real[z] - real[a]) * (i - a) / (z - a)); if (off > far) { far = off; k = i; } } if (k) todo.push([k, z], [a, k]); else knots.push(z); }
    const out = [], put = (c, t) => { if (!c) return; const o = out[out.length - 1]; if (o && o[1] === t) o[0] += c; else out.push([c, t]); };
    for (let i = 1; i < knots.length; i++) { const c = knots[i] - knots[i - 1], sum = real[knots[i]] - real[knots[i - 1]], each = Math.floor(sum / c), more = sum - each * c; put(more, each + 1); put(c - more, each); } put(1, d[n]); return out;
  };
  for (let m = 2; m < 1000; m *= 2) { const l = draw(mid * m); if (!most || l.length <= most) return l; } return null;
}
// Is this film's table of times uneven? Then it's put right. Gives back whether anything was changed.
function evenly(file) {
  const f = fs.openSync(file, 'r+');
  try {
    const h = Buffer.alloc(16), size = fs.fstatSync(f).size; let at = 0, moov = null;
    for (let i = 0; i < 12 && at + 8 <= size; i++) { fs.readSync(f, h, 0, 16, at); let n = h.readUInt32BE(0); if (n === 1) n = Number(h.readBigUInt64BE(8)); if (n < 8) break; if (h.toString('latin1', 4, 8) === 'moov') { if (n > 2e7) return false; moov = Buffer.alloc(n); fs.readSync(f, moov, 0, n, at); break; } at += n; } if (!moov) return false;
    for (const t of find(moov, ['trak'], 8, moov.length)) {
      const hd = find(moov, ['mdia', 'hdlr'], t.from, t.to)[0]; if (!hd || moov.toString('latin1', hd.from + 8, hd.from + 12) !== 'vide') continue;
      const s = find(moov, ['mdia', 'minf', 'stbl', 'stts'], t.from, t.to)[0]; if (!s || find(moov, ['mdia', 'minf', 'stbl', 'ctts'], t.from, t.to)[0]) return false; // (pictures that aren't shown in the order they come in: left as it is)
      const n = moov.readUInt32BE(s.from + 4), runs = []; if (s.from + 8 + n * 8 > s.to) return false; for (let i = 0; i < n; i++) runs.push([moov.readUInt32BE(s.from + 8 + i * 8), moov.readUInt32BE(s.from + 12 + i * 8)]);
      const l = even(runs, n); if (!l) return false; const b = Buffer.alloc(s.to - s.at); b.writeUInt32BE(16 + l.length * 8, 0); b.write('stts', 4, 'latin1'); b.writeUInt32BE(l.length, 12); l.forEach(([c, d], i) => { b.writeUInt32BE(c, 16 + i * 8); b.writeUInt32BE(d, 20 + i * 8); });
      const rest = b.length - 16 - l.length * 8; if (rest) { b.writeUInt32BE(rest, b.length - rest); b.write('free', b.length - rest + 4, 'latin1'); } fs.writeSync(f, b, 0, b.length, at + s.at); return true;
    }
    return false;
  } finally { fs.closeSync(f); }
}
// The parts of a film that say what is in it: its head, and what comes in pieces after it ("fragments": [the kind, its bytes], ...; only the small tables, not the pictures).
function parts(file, kinds, most) {
  const f = fs.openSync(file, 'r'), out = []; try { const h = Buffer.alloc(16), size = fs.fstatSync(f).size; let at = 0; for (let i = 0; i < 4000 && out.length < most && at + 8 <= size; i++) { fs.readSync(f, h, 0, 16, at); let n = h.readUInt32BE(0); const type = h.toString('latin1', 4, 8); if (n === 1) n = Number(h.readBigUInt64BE(8)); else if (n === 0) n = size - at; if (n < 8) break; if (kinds.includes(type)) { if (n > 2e7) return out; const m = Buffer.alloc(n); fs.readSync(f, m, 0, n, at); out.push([type, m]); } at += n; } return out; } finally { fs.closeSync(f); }
}
// "When I turn on sound there's nothing", and "microphones are on for garage but no audio" (2 January 2027). Which sort of sound is in this film ('mp4a', 'Opus', ...)? '' when there is none, and null when it
// can't be told. A film that came in pieces has empty tables in its head: then it's in the pieces whether there is any.
function sound(file) {
  const head = parts(file, ['moov'], 1)[0]; if (!head) return null; const m = head[1]; let sure = true, late = null;
  for (const t of find(m, ['trak'], 8, m.length)) {
    const hd = find(m, ['mdia', 'hdlr'], t.from, t.to)[0]; if (!hd || m.toString('latin1', hd.from + 8, hd.from + 12) !== 'soun') continue; const d = find(m, ['mdia', 'minf', 'stbl', 'stsd'], t.from, t.to)[0], z = find(m, ['mdia', 'minf', 'stbl', 'stsz'], t.from, t.to)[0]; if (!d || d.from + 16 > d.to) { sure = false; continue; }
    const kind = m.toString('latin1', d.from + 12, d.from + 16); if (!z || z.from + 12 > z.to || m.readUInt32BE(z.from + 8)) return kind; if (!pieces(m)) continue;
    const th = find(m, ['tkhd'], t.from, t.to)[0], id = th && m.readUInt32BE(th.from + (m[th.from] ? 20 : 12)); if (!late) late = parts(file, ['moof'], 12); // (the sound can start a piece later than the pictures)
    for (const [, p] of late) for (const r of find(p, ['moof', 'traf'], 0, p.length)) { const a = find(p, ['tfhd'], r.from, r.to)[0]; if (a && p.readUInt32BE(a.from + 4) === id && find(p, ['trun'], r.from, r.to).some((u) => p.readUInt32BE(u.from + 4) > 0)) return kind; }
  }
  return sure ? '' : null;
}
// Did it come in pieces? Those can't be wound to and fro quickly.
const pieces = (m) => !!find(m, ['mvex'], 8, m.length)[0];
const inPieces = (file) => { const h = parts(file, ['moov'], 1)[0]; return !!h && pieces(h[1]); };
module.exports = { even, evenly, sound, inPieces };
