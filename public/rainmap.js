// The live rain map: the rain of the last hours moving over New Zealand up to now, with a play button. Weather → Live maps → Rain.
// The radar pictures are RainViewer's: a real new one about once an hour (see core/radar.js). Between two of them the rain glides from one to the other; from the
// last one on it's carried along the way it was going, up to now, and the time below says so. The land is the hub's own (public/globe); close by there are streets (OpenStreetMap).
// The wind is drawn on the same map (mount with 'wind'): from now to two days ahead, hour melting into hour, with streaks that go with it and never start over.
// Windy's map, which was here first, hops from hour to hour on a tablet: "it sort of stops and starts" (29 December 2026).
// Drawn by the graphics chip: how hard it rains is a smooth field, coloured like a weather service does, with the coast on top of it.
(function () {
  'use strict';
  var RAD = Math.PI / 180, W0 = 165.5, E0 = 179.9, merc = function (lat) { return Math.log(Math.tan((45 + lat / 2) * RAD)) / RAD; }, MN = merc(-33.6), MS = merc(-47.9); // what that picture of the land shows
  var ZOOM = 6, SIDE = 512, N = Math.pow(2, ZOOM), LOOP = 9000, REST = 1500, AHEAD = 100 * 60000, BAR = 76, made = {}, raw = {}, ways = {}, now = null; // LOOP: how long playing it takes; made: the pictures of the rain that are here already; raw: Rainbow's and the hourly ones, before they are put together
  // The whole map is 1 wide and TALL high; in this every place is a number.
  var TALL = (MN - MS) / (E0 - W0);
  function spot(lat, lon) { return [(lon - W0) / (E0 - W0), (MN - merc(lat)) / (E0 - W0)]; }
  function tileAt(x, y, n) { n = n || N; return [(x / n * 360 - 180 - W0) / (E0 - W0), (MN - (180 - y / n * 360)) / (E0 - W0), 360 / n / (E0 - W0)]; } // a square of the radar: left, top, how wide
  var TILES = (function () { var l = []; for (var x = Math.floor((W0 + 180) / 360 * N); x <= Math.floor((E0 + 180) / 360 * N); x++) for (var y = Math.floor((180 - MN) / 360 * N); y <= Math.floor((180 - MS) / 360 * N); y++) l.push([x, y]); return l; })();
  // Name, where, and from how close by it's shown (0: always).
  var TOWNS = [['Auckland', -36.86, 174.76, 0], ['Wellington', -41.29, 174.78, 0], ['Christchurch', -43.53, 172.64, 0], ['Dunedin', -45.87, 170.5, 0], ['Tauranga', -37.69, 176.17, 0], ['Queenstown', -45.03, 168.66, 0], ['Hamilton', -37.79, 175.28, 0.5], ['Napier', -39.49, 176.9, 0.3], ['New Plymouth', -39.06, 174.08, 0.3], ['Gisborne', -38.66, 178.02, 0.4], ['Whangārei', -35.73, 174.32, 0.3], ['Palmerston North', -40.36, 175.61, 0.4],
    ['Nelson', -41.27, 173.28, 0.3], ['Greymouth', -42.45, 171.21, 0.3], ['Invercargill', -46.41, 168.35, 0.3], ['Timaru', -44.4, 171.25, 0.4], ['Kaikōura', -42.4, 173.68, 0.5], ['Blenheim', -41.51, 173.95, 0.6], ['Westport', -41.75, 171.6, 0.6], ['Wānaka', -44.7, 169.13, 0.7], ['Te Anau', -45.41, 167.72, 0.6], ['Oamaru', -45.1, 170.97, 0.7], ['Kaitaia', -35.11, 173.26, 0.6], ['Whanganui', -39.93, 175.05, 0.7], ['Masterton', -40.95, 175.66, 0.7],
    ['Rotorua', -38.14, 176.25, 1.3], ['Taupō', -38.69, 176.07, 0.8], ['Whakatāne', -37.95, 176.99, 1.6], ['Matamata', -37.81, 175.77, 2.2], ['Thames', -37.14, 175.54, 1.8], ['Whitianga', -36.83, 175.7, 2], ['Whangamatā', -37.21, 175.87, 2.4], ['Katikati', -37.55, 175.92, 3], ['Te Puke', -37.785, 176.325, 3.6], ['Tokoroa', -38.22, 175.87, 2.4], ['Ōpōtiki', -38.0, 177.29, 2]];
  function hm(t) { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([ap])\.?m\.?/i, function (x, y) { return ' ' + y.toLowerCase() + 'm'; }); }

  // ---- How hard it rains, out of the colours of the radar pictures (RainViewer's "Universal Blue"): in dBZ, what a radar measures. ----
  // One for each dBZ, from 0 up: RainViewer's own table (https://www.rainviewer.com/files/rainviewer_api_colors_table.csv). Until 2 January 2027 every one of them was taken for 5 dBZ less than it is, and that is half the rain.
  var STOPS = '827b69 857d6a 88806c 8b826d 8e856f 928871 9e9375 aa9e79 b6a97e c2b482 cec087 d2c48b d6c88f dacc93 ded097 88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 00699c 006295 005b8e 005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff ff9fff ff95ff ff8bff ff81ff ff77ff ff6cff ff62ff ff58ff ff4eff'.split(' ').map(function (c) { return parseInt(c, 16); }), known = {};
  function dbz(r, g, b) { // the one it's nearest to; from 15, as the lighter ones are told by how solid they are
    var key = r << 16 | g << 8 | b, best = 15, far = 1e9; if (known[key] !== undefined) return known[key];
    for (var i = 5; i < STOPS.length; i++) { var c = STOPS[i], d = Math.pow(r - (c >> 16), 2) + Math.pow(g - (c >> 8 & 255), 2) + Math.pow(b - (c & 255), 2); if (d < far) { far = d; best = i; } }
    return (known[key] = best);
  }
  // Pixels -> one byte each (dBZ times 3), a little softened: the radar's own dots are a kilometre wide.
  // code: Rainbow's pictures come as plain numbers: 32 more than the dBZ (and 128 more when it's snow).
  function field(px, w, h, code, soft) {
    var a = new Uint8Array(w * h), b = new Uint8Array(w * h), i, x, y; for (i = 0; i < a.length; i++) {
      var al = px[i * 4 + 3], v = al < 90 ? 0 : code ? Math.min(80, Math.max(0, (px[i * 4] & 127) - 32)) : al < 196 ? 5 + Math.max(0, Math.min(1, (al - 100) / 90)) * 9 : dbz(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
      // (half see-through, in the colour of dust: the lightest rain, the more solid the more of it. What MetService's own radar has in yellow. Its thinnest was once taken for the green of steady rain:
      // that gave every patch of it a green rim, 2 January 2027.)
      a[i] = v * 3;
    }
    for (var n = soft || 1; n; n--) {
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; b[i] = (a[x ? i - 1 : i] + 2 * a[i] + a[x < w - 1 ? i + 1 : i]) >> 2; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; a[i] = (b[y ? i - w : i] + 2 * b[i] + b[y < h - 1 ? i + w : i]) >> 2; }
    }
    return a;
  }
  // Which way the rain went from one picture to the next, for each part of the map by itself: rain can go one way in the north and another in the south.
  // -> how far, in shares of the map's width and height, for COLS x ROWS parts; looked for in squares of three dots (some 3 km).
  var COLS = 9, ROWS = 12;
  function small(m) { if (m.s) return m.s; var w = Math.floor(m.w / 3), h = Math.floor(m.h / 3), a = new Uint8Array(w * h); for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var i = y * 3 * m.w + x * 3; var v = (m.px[i] + m.px[i + 2] + m.px[i + m.w + 1] * 2 + m.px[i + 2 * m.w] + m.px[i + 2 * m.w + 2]) / 6; a[y * w + x] = Math.max(0, Math.min(150, v - 18)); } return (m.s = { w: w, h: h, a: a }); }
  function best(A, B, wet, mx, my, r, many) { // the shift at which B looks most like A, a little rather the one it was expected at
    if (wet.length < 40) return null; var step = Math.max(1, Math.floor(wet.length / many)), sc = {}, top = null, w = A.w, h = A.h, dear = 0.0015 * Math.min(1, 49 / (r * r)), hop = r > 10 ? 3 : 1;
    function look(dx, dy) { if (sc[dx + ',' + dy] !== undefined) return;
      var off = 0, all = 0; for (var i = 0; i < wet.length; i += step) { var n = wet[i], x = n % w + dx, y = Math.floor(n / w) + dy, b = x >= 0 && y >= 0 && x < w && y < h ? B.a[y * w + x] : 0; off += Math.abs(A.a[n] - b); all += A.a[n]; }
      var e = sc[dx + ',' + dy] = off / all + dear * ((dx - mx) * (dx - mx) + (dy - my) * (dy - my)); if (!top || e < top.e) top = { e: e, x: dx, y: dy };
    }
    for (var gy = my - r; gy <= my + r; gy += hop) for (var gx = mx - r; gx <= mx + r; gx += hop) look(gx, gy);
    if (hop > 1) for (var t = top, qy = t.y - 3; qy <= t.y + 3; qy++) for (var qx = t.x - 3; qx <= t.x + 3; qx++) look(qx, qy); // a wide search: first every third spot, then round the best
    var fine = function (l, m, q) { var d = l - 2 * m + q; return d > 1e-6 && l < 9 && q < 9 ? Math.max(-0.5, Math.min(0.5, (l - q) / (2 * d))) : 0; }, at = function (x, y) { var v = sc[(top.x + x) + ',' + (top.y + y)]; return v === undefined ? 9 : v; };
    return top.e > 0.95 ? null : { x: top.x + fine(at(-1, 0), top.e, at(1, 0)), y: top.y + fine(at(0, -1), top.e, at(0, 1)) };
  }
  // drift: how the wind goes up where the rain is ({ lats, lons, u, v } in km/h). Rain that hangs on the hills, and the radar's own blind spots, are at the same place in both pictures: looked for
  // all over, "it didn't move" fits best then, and all the rain stood still while the time went on (2 January 2027). So it's looked for round where the wind would have taken it. Where the pictures
  // are no help, the wind it is. Without that wind it's looked for all over, as before; .sure says whether it is known at all.
  function blown(d, lat, lon) { // the wind at a place
    var r = Math.max(0, Math.min(d.lats.length - 1.001, (d.lats[0] - lat) / (d.lats[0] - d.lats[1]))), c = Math.max(0, Math.min(d.lons.length - 1.001, (lon - d.lons[0]) / (d.lons[1] - d.lons[0]))), j = Math.floor(r), i = Math.floor(c), q = r - j, p = c - i, n = d.lons.length, o = j * n + i;
    return [d.u, d.v].map(function (a) { return (a[o] * (1 - p) + a[o + 1] * p) * (1 - q) + (a[o + n] * (1 - p) + a[o + n + 1] * p) * q; });
  }
  function drifted(d, hours) { // how far that is for each part of the map, in shares of its width and height
    var out = [], y, x; for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) { var lat = Math.atan(Math.exp((MN - (y + 0.5) / ROWS * (MN - MS)) * RAD)) * 2 / RAD - 90, lon = W0 + (x + 0.5) / COLS * (E0 - W0), b = blown(d, lat, lon), km = (E0 - W0) * 111.32 * Math.cos(lat * RAD); out.push([b[0] * hours / km, -b[1] * hours / km / TALL]); }
    out.sure = true; return out;
  }
  // Is that the rain going along with the wind, or something that hangs about? (x, y: what was found; u, v: what the wind says) In a light wind it may be anything.
  function along(x, y, u, v) { var w = u * u + v * v, k = w ? (x * u + y * v) / w : 1; return w < 2.25 || (k > 0.6 && k < 1.7 && Math.abs(x * v - y * u) / w < 0.7); }
  function flow(ma, mb, steps, drift) { // steps: how many times ten minutes lie between them
    var A = small(ma), B = small(mb), w = A.w, h = A.h, all = [], i, x, y; for (i = 0; i < A.a.length; i++) if (A.a[i]) all.push(i);
    var D = drift ? drifted(drift, steps / 6) : null, mean = function (n) { var s = 0; D.forEach(function (v) { s += v[n]; }); return s / D.length; }, R = 26, found = null, off = [0, 0], r = D ? Math.min(8, 2 + Math.round(steps * 0.6)) : 0;
    if (D) { // how much it differs from the wind, by all of the map at once; then each part by itself, close to that
      var mx = Math.round(mean(0) * w), my = Math.round(mean(1) * h); found = best(A, B, all, mx, my, r, 900); if (found && !along(found.x, found.y, mx, my)) found = null; if (found) off = [(found.x - mx) / w, (found.y - my) / h];
    } else found = best(A, B, all, 0, 0, Math.min(36, 7 + 5 * Math.max(0, steps - 1)), 900);
    var g = found || { x: 0, y: 0 }, part = [], out = [], base = function (n) { return D ? [(D[n][0] + off[0]) * w, (D[n][1] + off[1]) * h] : [g.x, g.y]; };
    for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) { var cx = (x + 0.5) / COLS * w, cy = (y + 0.5) / ROWS * h, e = base(y * COLS + x), one = best(A, B, all.filter(function (n) { return Math.abs(n % w - cx) < R && Math.abs(Math.floor(n / w) - cy) < R; }), Math.round(e[0]), Math.round(e[1]), D ? Math.max(2, r >> 1) : 5, 300); part.push(one && (!D || along(one.x, one.y, D[y * COLS + x][0] * w, D[y * COLS + x][1] * h)) ? one : null); }
    for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) { // each a bit like its neighbours; where it's dry like the whole, or the wind
      var z = base(y * COLS + x), own = D ? 1.5 : 0.5, sx = z[0] * own, sy = z[1] * own, n = own; for (var j = -1; j <= 1; j++) for (i = -1; i <= 1; i++) { var q = x + i >= 0 && x + i < COLS && y + j >= 0 && y + j < ROWS && part[(y + j) * COLS + x + i], k = i || j ? 0.5 : 3; if (q) { sx += q.x * k; sy += q.y * k; n += k; } } out.push([sx / n / w, sy / n / h]);
    }
    out.sure = !!D || !!found && Math.hypot(found.x, found.y) >= steps * 0.5; return out; // (no wind known, and it seems to hang still: then nobody knows)
  }
  // The same, worked out once for two pictures. For one alone (A is B): where the wind takes it in an hour.
  function way(A, B, steps, drift) { var key = A + '>' + B; if (!ways[key] || (drift && !ways[key].wind)) { ways[key] = A === B ? (drift ? drifted(drift, 1) : []) : flow(made[A], made[B], steps, drift); ways[key].wind = !!drift; } return ways[key]; }
  // ---- What Rainbow's pictures leave out ----
  // On 2 January 2027 at 11:50 MetService's radar had light rain from Auckland to Tauranga, and Rainbow's not a drop of it. The hourly radar had it too. So where that one has rain and Rainbow
  // has next to none, its rain is laid under Rainbow's, moved on along the way it was going. Where Rainbow does have it, only Rainbow's counts: that is the newer one.
  // How much a dry gauge has to say: only as much as should have fallen in it by now. 0 nothing, 1 all of it. On 2 January 2027 a band of rain came over the Kaimais at 85 km an hour, and the gauges
  // there, dry for an hour because it had only just got there, wiped it off the map: one dot in eight of it was left round them, and nearly half of it elsewhere.
  // p: a picture ({ t, px, w, h }); v: how far the rain goes in `span` ms, for each part of the map; x, y: where the gauge is, in dots; at: now; dry: for how many minutes nothing fell
  function heard(p, v, span, x, y, at, dry) {
    var c = Math.max(0, Math.min(COLS - 1, Math.floor(x / p.w * COLS))), e = Math.max(0, Math.min(ROWS - 1, Math.floor(y / p.h * ROWS))), go = v && v[e * COLS + c] || [0, 0], mm = 0, min = 0;
    for (var m = 2; m < Math.min(60, dry); m += 5) { var f = (at - m * 60000 - p.t) / span, X = Math.round(x - go[0] * f * p.w), Y = Math.round(y - go[1] * f * p.h), b = X >= 0 && Y >= 0 && X < p.w && Y < p.h ? p.px[Y * p.w + X] / 3 : 0; if (b >= 5) { min += 5; mm += MMS[Math.round(b * 3)] / 12; } }
    return Math.max(0, Math.min(1, Math.max((mm - 0.1) / 0.25, (min - 15) / 30)));
  }
  var MMS = []; for (var mmi = 0; mmi < 256; mmi++) MMS.push(mmi < 15 ? 0 : Math.pow(Math.pow(10, mmi / 30) / 200, 0.625)); // mm an hour for each step of a picture (Marshall and Palmer's sum)
  var CUT = 8; // looked at in squares of so many dots (some 8 km)
  // So it has the time of each picture, and not its own: three pictures with the very same rain under them look like rain that stands still (2 January 2027). Before the last hourly picture the one
  // before it melts into it. drift: the wind that carries it. When nobody knows which way it goes, .still says so.
  // It's old rain, and it must look it. Held against MetService's own radar of 5:13 and 5:43 pm that day: half an hour later thick light rain was still there about three times in four, loose specks
  // one time in two or less, and the map had painted all of it as one firm sheet over the Kaimais and Matamata, with every gauge under it at nothing. So specks count for little, the older it is by
  // the time of a picture the fainter it gets (never gone: it may well be drizzle), and round gauges that stay dry fainter still.
  // spots: what the gauges say at the time `at` (see core/radar.js).
  function beneath(l, A, B, done, drift, spots, at) { // (done: then it's worked out bit by bit, so that a finger on the screen isn't kept waiting)
    var w = B.w, h = B.h, W = Math.ceil(w / CUT), H = Math.ceil(h / CUT), go = null, span = 3600000, KA = null, KB = null, UP = null, got = [], older = A && A.t < B.t && l.some(function (f) { return f.t < B.t - 300000; });
    function count(px, from, R) { var a = new Float32Array(W * H); for (var y = 0; y < h; y += 2) for (var x = 0, r = y * w, q = (y / CUT | 0) * W; x < w; x += 2) if (px[r + x] >= from) a[q + (x / CUT | 0)]++; return around(a, R); }
    function around(a, R) { var b = new Float32Array(W * H), c = new Float32Array(W * H), x, y, i, n; for (y = 0; y < H; y++) for (x = 0; x < W; x++) { n = 0; for (i = Math.max(0, x - R); i <= Math.min(W - 1, x + R); i++) n += a[y * W + i]; b[y * W + x] = n; } for (x = 0; x < W; x++) for (y = 0; y < H; y++) { n = 0; for (i = Math.max(0, y - R); i <= Math.min(H - 1, y + R); i++) n += b[i * W + x]; c[y * W + x] = n; } return c; }
    // Lays a picture, as it must be (or have been) so much later or earlier, on another one: the most of the two counts.
    function lay(px, t, o) {
      var f = go ? Math.max(-1.5, Math.min(2, t / span)) : 0, wet = new Uint8Array(W * H), x, y, i, j; for (y = 0; y < h; y++) for (x = 0, i = y * w, j = (y / CUT | 0) * W; x < w; x++) if (px[i + x]) wet[j + (x / CUT | 0)] = 1;
      for (var y0 = 0; y0 < h; y0 += CUT) for (var x0 = 0; x0 < w; x0 += CUT) {
        var dx = 0, dy = 0; if (f) { var u = Math.max(0, Math.min(COLS - 1.001, (x0 + CUT / 2) / w * COLS - 0.5)), v = Math.max(0, Math.min(ROWS - 1.001, (y0 + CUT / 2) / h * ROWS - 0.5)), p, q, n; i = Math.floor(u); j = Math.floor(v); p = u - i; q = v - j; n = j * COLS + i;
          dx = Math.round(((go[n][0] * (1 - p) + go[n + 1][0] * p) * (1 - q) + (go[n + COLS][0] * (1 - p) + go[n + COLS + 1][0] * p) * q) * f * w); dy = Math.round(((go[n][1] * (1 - p) + go[n + 1][1] * p) * (1 - q) + (go[n + COLS][1] * (1 - p) + go[n + COLS + 1][1] * p) * q) * f * h); }
        var l0 = Math.max(x0, dx), l1 = Math.min(w, x0 + CUT, w + dx), m0 = Math.max(y0, dy), m1 = Math.min(h, y0 + CUT, h + dy); if (l0 >= l1 || m0 >= m1) continue;
        var bx = (l0 - dx) / CUT | 0, ex = (l1 - 1 - dx) / CUT | 0, by = ((m0 - dy) / CUT | 0) * W, ey = ((m1 - 1 - dy) / CUT | 0) * W; if (!wet[by + bx] && !wet[by + ex] && !wet[ey + bx] && !wet[ey + ex]) continue;
        for (y = m0; y < m1; y++) { var to = y * w, from = (y - dy) * w - dx; for (x = l0; x < l1; x++) if (px[from + x] > o[to + x]) o[to + x] = px[from + x]; }
      }
      return o;
    }
    function missing(P) { // -> what of this picture Rainbow hasn't got, or null
      var any = false, K = new Uint8Array(w * h), near = l.reduce(function (a, b) { return Math.abs(b.t - P.t) < Math.abs(a.t - P.t) ? b : a; });
      // How much of it is missing, by the one of Rainbow's that is nearest in time: 1 all, 0 nothing. (Looked for a little wider there: the two never have it in quite the same spot. Not much wider, or a big band in the west makes up for a narrow one over the Kaimais that isn't there, 2 January 2027.) Apart, and wider, for the harder rain: that isn't drawn twice when only the light rain round it is missing.
      var was = lay(near.px, P.t - near.t, new Uint8Array(w * h)), dens = count(P.px, 18, 0), miss = [[18, 15, 1, 2], [42, 36, 2, 4]].map(function (z) { var a = count(P.px, z[0], z[2]), b = count(was, z[1], z[3]), m = new Float32Array(W * H); for (var i = 0; i < m.length; i++) if (a[i]) { m[i] = 1 - Math.max(0, Math.min(1, (b[i] / a[i] - 0.3) / 0.3)); if (m[i]) any = true; } return m; });
      if (any) for (var y0 = 0; y0 < h; y0 += 2) for (var x0 = 0; x0 < w; x0 += 2) { // (in steps of two dots: from square to square it changes little by little)
        var n = y0 * w + x0, px = P.px, last = x0 + 1 < w, low = y0 + 1 < h; if (!(px[n] || (last && px[n + 1]) || (low && (px[n + w] || (last && px[n + w + 1]))))) continue;
        var cx = Math.max(0, Math.min(W - 1.001, (x0 + 1) / CUT - 0.5)), cy = Math.max(0, Math.min(H - 1.001, (y0 + 1) / CUT - 0.5)), i = cx | 0, j = cy | 0, p = cx - i, q = cy - j, c = j * W + i, a = miss[0], e = miss[1];
        var light = Math.min(1, ((a[c] * (1 - p) + a[c + 1] * p) * (1 - q) + (a[c + W] * (1 - p) + a[c + W + 1] * p) * q) * 1.5) * Math.max(0, Math.min(1, (((dens[c] * (1 - p) + dens[c + 1] * p) * (1 - q) + (dens[c + W] * (1 - p) + dens[c + W + 1] * p) * q) * 4 / CUT / CUT - 0.15) / 0.35)), hard = (e[c] * (1 - p) + e[c + 1] * p) * (1 - q) + (e[c + W] * (1 - p) + e[c + W + 1] * p) * q; if (!light) continue;
        for (var k = 0; k < 4; k++) { if ((k & 1 && !last) || (k & 2 && !low)) continue; var s = n + (k & 1) + (k & 2 ? w : 0), v = px[s]; K[s] = (v > 36 ? 36 + (v - 36) * hard : v) * light; }
      }
      return any ? K : null;
    }
    // How much stronger the hourly radar has the rain that both have, by how many mm of it there are at the same time, in squares of some 8 km and the ones beside them. That evening MetService's radar had heavy rain off Raglan, and Rainbow's
    // picture the whole of the west in one and the same light blue. Where it's rain and how it's shaped is Rainbow's word, the newer one; how hard it is, the radar's, moved along with the rain. Never weaker.
    function lift(P) {
      var near = l.reduce(function (a, b) { return Math.abs(b.t - P.t) < Math.abs(a.t - P.t) ? b : a; }); if (Math.abs(near.t - P.t) > 1500000) return null; var was = lay(near.px, P.t - near.t, new Uint8Array(w * h)), a = new Float32Array(W * H), b = new Float32Array(W * H), n = new Float32Array(W * H), any = false;
      for (var y = 0; y < h; y += 2) for (var x = 0, i = y * w, q = (y / CUT | 0) * W; x < w; x += 2) { var u = P.px[i + x], v = was[i + x]; if (u >= 18 && v >= 18) { var c = q + (x / CUT | 0); a[c] += MMS[u]; b[c] += MMS[v]; n[c]++; } }
      var mid = function (x) { var y = around(x, 1); for (var i = 0; i < y.length; i++) y[i] += 4 * x[i]; return y; }; a = mid(a); b = mid(b); n = mid(n); for (var j = 0; j < n.length; j++) { var d = n[j] >= 16 ? 48 * Math.log(a[j] / b[j]) / Math.LN10 : 0; a[j] = d > 9 ? Math.min(75, d) : 0; if (a[j]) any = true; } return any ? a : null; // (less than 3 dBZ is nothing)
    }
    function stronger(f, o) { // the rain of this picture, as hard as that says
      if (!UP) return false; var far = Math.abs(f.t - B.t), much = Math.max(0, 1 - Math.max(0, far - 4500000) / 5400000), t = go ? Math.max(-1.5, Math.min(2, (f.t - B.t) / span)) : 0, hit = false; if (!much) return false;
      for (var y0 = 0; y0 < h; y0 += 2) for (var x0 = 0; x0 < w; x0 += 2) { var i = y0 * w + x0; if (!(f.px[i] || (x0 + 1 < w && f.px[i + 1]) || (y0 + 1 < h && f.px[i + w]))) continue;
        var v = go ? go[Math.min(ROWS - 1, y0 / h * ROWS | 0) * COLS + Math.min(COLS - 1, x0 / w * COLS | 0)] : [0, 0], cx = Math.max(0, Math.min(W - 1.001, (x0 + 1 - v[0] * t * w) / CUT - 0.5)), cy = Math.max(0, Math.min(H - 1.001, (y0 + 1 - v[1] * t * h) / CUT - 0.5)), q = cx | 0, j = cy | 0, p = cx - q, e = cy - j, c = j * W + q, up = ((UP[c] * (1 - p) + UP[c + 1] * p) * (1 - e) + (UP[c + W] * (1 - p) + UP[c + W + 1] * p) * e) * much; if (up < 1) continue; hit = true;
        for (var k = 0; k < 4; k++) { var X = x0 + (k & 1), Y = y0 + (k >> 1), g = X < w && Y < h ? f.px[Y * w + X] : 0; if (g) o[Y * w + X] = Math.min(225, g + up * Math.min(1, g / 54)); } } // (the thin edge of it stays thin)
      return hit;
    }
    // Older than it seems: fainter. K: the light rain, as it lies under a picture of the time t; from: when it was seen.
    function faint(K, t, from) {
      var age = Math.max(0.3, Math.pow(0.75, Math.abs(t - from) / 1800000)) /* three in four of it is still there after half an hour */, dry = at && at - t < 1800000 ? (spots || []).filter(function (s) { return !s.rate; }).map(function (s) { var p = spot(s.lat, s.lon); var k = heard(B, go, span, p[0] * w, p[1] * w, at, s.dry || 0); return [p[0] * w, p[1] * w, (s.dry >= 45 ? 0.7 : s.dry >= 15 ? 0.45 : 0.25) * k, (s.dry >= 45 ? 5 : 1) * k]; }) : [], r = Math.pow(12 * KM * w, 2);
      for (var y0 = 0; y0 < h; y0 += 4) for (var x0 = 0; x0 < w; x0 += 4) {
        var g = age, low = 15; dry.forEach(function (d) { var e = (Math.pow(x0 + 2 - d[0], 2) + Math.pow(y0 + 2 - d[1], 2)) / r; if (e < 4) { e = Math.exp(-e); g *= 1 - d[2] * e; low = Math.min(low, 15 - d[3] * e); } });
        for (var y = y0; y < Math.min(h, y0 + 4); y++) for (var x = x0, i = y * w + x0; x < Math.min(w, x0 + 4); x++, i++) if (K[i] > low) K[i] = low + (K[i] - low) * g;
      } return K;
    }
    var jobs = [function () { if (A && A.t < B.t) { go = flow(A, B, Math.max(1, Math.round((B.t - A.t) / 600000)), drift); span = B.t - A.t; } else if (drift) go = drifted(drift, 1); }, function () { KB = missing(B); }, function () { if (older) KA = missing(A); }, function () { UP = lift(B); }].concat(l.map(function (f) { return function () {
      var a = KA ? Math.max(0, Math.min(1, (B.t - f.t) / span)) : 0, o = new Uint8Array(f.px), up = stronger(f, o); if (!KB && !(a && KA)) return void got.push(up ? { t: f.t, w: w, h: h, px: o, up: up } : f);
      var p = a ? faint(lay(KA, f.t - A.t, new Uint8Array(w * h)), f.t, A.t) : null, q = KB ? faint(lay(KB, f.t - B.t, new Uint8Array(w * h)), f.t, B.t) : null; for (var i = 0; i < o.length; i++) { var v = (p ? p[i] * a : 0) + (q ? q[i] * (1 - a) : 0); if (v > o[i]) o[i] = v; }
      got.push({ t: f.t, w: w, h: h, px: o, still: !(go && go.sure), up: up });
    }; }));
    if (!done) { jobs.forEach(function (x) { x(); }); return got; }
    (function next() { if (!jobs.length) return done(got); jobs.shift()(); setTimeout(next, 15); })();
  }
  // What the gauges measure, on the pictures of about now. Where one measures harder rain than the map has, the rain round it is that hard too: little by little less up to some 25 km off, at most 12 dBZ up,
  // and close to it, for a few km, just as hard as it says. On 2 January 2027 at 11:34 pm the gauge at home said 39.6 mm an hour, MetService had its very heavy rain there, and the map light rain: a picture was
  // done once, with what the gauges said at that moment, and 12 dBZ on top of light rain doesn't make heavy rain. So this is done apart, again each time they say something else.
  // What fell in it in the last ten minutes has gone on since, the way the rain goes: so it isn't a round spot but a streak, from the gauge to where that rain is by now, a little less hard at the far end.
  // p: a picture; go: the way the rain goes in `span` ms; spots: see core/radar.js (firm: it isn't one tip that makes it look hard); at: now. -> the picture with that in it, or the same one
  var CORE = 0.48; // how many dBZ less, for each km off, squared: 12 less at 5 km
  function felt(p, go, span, spots, at) {
    var w = p.w, h = p.h, o = null, now_ = at;
    (spots || []).forEach(function (s) {
      var at = s.t || now_, much = Math.min(1, (1800000 - Math.abs(at - p.t)) / 900000); if (!(s.rate >= 0.5) || !(much > 0)) return; var c = spot(s.lat, s.lon), v = go && go.length ? go[Math.max(0, Math.min(ROWS - 1, c[1] / TALL * ROWS | 0)) * COLS + Math.max(0, Math.min(COLS - 1, c[0] * COLS | 0))] : [0, 0], f = Math.max(-1.5, Math.min(1.5, (p.t - at) / span)), X = Math.round(c[0] * w + v[0] * f * w), Y = Math.round(c[1] * w + v[1] * f * h), R = Math.round(25 * KM * w), px = o || p.px, x, y, i, d, n = 0, wet = 0, mm = 0;
      for (y = Y - 5; y <= Y + 5; y++) for (x = X - 5; x <= X + 5; x++) if (x >= 0 && y >= 0 && x < w && y < h) { n++; if (px[y * w + x] >= 15) { wet++; mm += MMS[px[y * w + x]]; } }
      var some = wet >= n * 0.5 && n; if (!some && !(s.home && s.rate >= 1)) return; mm = some ? mm / wet : 0; if (some && s.rate < mm * 1.4) return; // (no rain on the map at all: only the gauge at home is believed by itself)
      if (!o) o = new Uint8Array(p.px); var hard = Math.min(150, 30 * Math.log(200 * Math.pow(s.rate, 1.6)) / Math.LN10), full = some ? 48 * Math.log(s.rate / mm) / Math.LN10 : 999, up = some ? Math.min(36, full) * much : 0, r2 = Math.pow(12 * KM * w, 2), km2 = Math.pow(KM * w, 2), top = s.home || s.firm || full <= 36 ? hard : 0, gx = s.home || s.firm ? v[0] * 600000 / span * w : 0, gy = s.home || s.firm ? v[1] * 600000 / span * h : 0, gg = gx * gx + gy * gy;
      for (y = Math.max(0, Y - R); y <= Math.min(h - 1, Y + R); y++) for (x = Math.max(0, X - R); x <= Math.min(w - 1, X + R); x++) { i = y * w + x; d = (x - X) * (x - X) + (y - Y) * (y - Y); var was = o[i], to = was && up ? Math.min(225, was + up * Math.exp(-d / r2) * Math.min(1, was / 45)) : was, e = gg > 1 ? Math.max(0, Math.min(1, ((x - X) * gx + (y - Y) * gy) / gg)) : 0, near = top - 9 * e - 3 * CORE * (Math.pow(x - X - e * gx, 2) + Math.pow(y - Y - e * gy, 2)) / km2; if ((was || !some) && near > 15 && near > to) to += (near - to) * much; o[i] = to; }
    }); return o ? { t: p.t, w: w, h: h, px: o, still: p.still, up: p.up } : p;
  }
  // What a gauge said at the time of a picture: what it measured then, if that's known, and else, for a picture of about now, what it says now.
  function atThat(s, t, at) {
    if (!s.past || Math.abs(at - t) < 480000) return s; var n = s.past.reduce(function (a, b) { return !a || Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a; }, null); if (!n || Math.abs(n[0] - t) > 300000) return null;
    return { name: s.name, lat: s.lat, lon: s.lon, rate: n[1], home: s.home, firm: true, t: n[0] };
  }
  // The same as a few letters: another picture only when it makes a difference to see.
  function says(spots) { return (spots || []).filter(function (s) { return s.rate >= 0.5; }).map(function (s) { return s.name + Math.round(Math.log(s.rate) * 3) + (s.firm ? '!' : ''); }).join(); }
  // o: what was cooked, without the gauges -> the same with them
  function gauge(o, spots, at) {
    var z = o.frames[o.frames.length - 1], A = z && (lead(o.frames) || z), go = z && o.ways[A.path + '>' + z.path], names = {}, out = {}; Object.keys(o).forEach(function (k) { out[k] = o[k]; }); if (!z || !(spots || []).length) return out;
    out.pics = {}; out.ways = {}; out.frames = o.frames.map(function (f) { var was = o.pics[f.path], then = spots.map(function (s) { return atThat(s, f.t, at); }).filter(Boolean), p = felt(was, go, A === z ? 3600000 : z.t - A.t, then, at), path = p === was ? f.path : f.path + ' = ' + says(then) + ' ' + (then.some(function (s) { return !s.t; }) ? Math.round((at - f.t) / 300000) : ''); names[f.path] = path; out.pics[path] = p; return { t: f.t, id: f.id, path: path }; });
    Object.keys(o.ways).forEach(function (k) { var q = k.split('>'); out.ways[names[q[0]] + '>' + names[q[1]]] = o.ways[k]; }); return out;
  }
  // One picture of the rain, put together from its squares -> a promise of { t, w, h, px }.
  function grab(url) { // one square
    return new Promise(function (ok, no) {
      var late = setTimeout(function () { no(new Error('late')); }, 75000), end = function (i) { clearTimeout(late); ok(i); }, bad = function (e) { clearTimeout(late); no(e); };
      if (typeof document === 'undefined') return void fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(createImageBitmap).then(end, bad);
      var img = new Image(); img.onload = function () { end(img); }; img.onerror = bad; img.src = url;
    });
  }
  function getRain(f) {
    var k = N / 360 * (E0 - W0) * SIDE, W = Math.round(k), H = Math.round(k * TALL), list = TILES.map(function (t) { return ['/api/weather/radar/tile/' + f.id + '/' + t[0] + '/' + t[1] + '.png', tileAt(t[0], t[1])]; });
    if (f.bow) list = [[5, 30, 19], [5, 31, 19], [5, 30, 20], [5, 31, 20]].concat(f.z7 || []).map(function (t) { return ['/api/weather/rainbow/tile/' + f.id + '/' + t[0] + '/' + t[1] + '/' + t[2] + '.png', tileAt(t[1], t[2], Math.pow(2, t[0])), t[0]]; }); // Rainbow's: the whole country, and finer round home
    return Promise.all(list.map(function (t) { return grab(t[0]); })).then(function (pics) {
      var c; if (typeof document === 'undefined') c = new OffscreenCanvas(W, H); else { c = document.createElement('canvas'); c.width = W; c.height = H; } var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = false;
      list.forEach(function (t, i) { var at = t[1], x = Math.round(at[0] * W), y = Math.round(at[1] * W), e = Math.round((at[0] + at[2]) * W) - x, d = Math.round((at[1] + at[2]) * W) - y; if (t[2] === 7) g.clearRect(x, y, e, d); g.drawImage(pics[i], x, y, e, d); if (pics[i].close) pics[i].close(); });
      return { t: f.t, w: W, h: H, px: field(g.getImageData(0, 0, W, H).data, W, H, f.bow === 'dbz_u8', f.bow ? 3 : 1) };
    });
  }
  function steps(a, b) { return Math.max(1, Math.round((b.t - a.t) / 600000)); }
  // The way the rain goes after the last picture: from the one at least half an hour before it, or else the one before it.
  function lead(l) { var z = l[l.length - 1]; for (var i = l.length - 2; i > 0; i--) if (z.t - l[i].t >= 1700000) break; return i >= 0 ? l[i] : null; }
  // ---- Everything that takes a while, beside the page ----
  // "Can you make it load quicker, and just running real smooth?" (2 January 2027). Fetching the pictures, putting them together and working out which way the rain goes is done by a worker: this same file,
  // started a second time. So nothing holds up a finger on the map, or the playing, also when a new picture comes in. A browser that can't do that does it on the page, bit by bit.
  // j: what the hub says there is; have: the pictures the page has already; say(what, data): 'first' the newest picture as soon as it is there, when the page has none yet; 'all' the lot.
  function cook(j, have, say) {
    var l = j.frames || [], own = j.src === 'rainbow' && j.own || [], tag = own.length ? ' + ' + own[own.length - 1].id + (j.drift ? '' : ' ?') : '', apart = typeof document === 'undefined';
    Object.keys(raw).forEach(function (p) { if (!l.concat(own).some(function (f) { return f.path === p; })) delete raw[p]; });
    var todo = l.slice().reverse(), bad = 0, newest = l[l.length - 1]; if (own.length) todo.splice.apply(todo, [1, 0].concat(own.slice().reverse()));
    var get = function (f) { return raw[f.path] ? Promise.resolve() : getRain(f).then(function (p) { raw[f.path] = p; if (f === newest && !have.length) say('first', { f: { t: f.t, id: f.id, path: f.path }, pic: p }); }, function () { bad++; }); };
    var line = function () { var f = todo.shift(); return f ? get(f).then(line) : null; }, late = new Promise(function (ok) { setTimeout(ok, 12000); });
    return Promise.race([Promise.all([line(), line(), line()]), late]).then(function () {
      var here = l.filter(function (f) { return raw[f.path]; }), under = own.length && own.every(function (f) { return raw[f.path]; }), o = { frames: [], pics: {}, ways: {}, bad: bad, missing: here.length < l.length || (own.length && !under), laid: false, still: false }; if (!here.length) return say('all', o);
      var put = function (pics) {
        o.frames = here.map(function (f, i) { var path = f.path + (under ? tag : ''), p = pics[i]; if (p.still != null) o.laid = true; if (p.still) o.still = true; if (p.up) o.up = true; o.pics[path] = p; return { t: f.t, id: f.id, path: path }; });
        var z = o.frames[o.frames.length - 1], pairs = o.frames.slice(1).map(function (f, i) { return [o.frames[i], f]; }).concat([[lead(o.frames) || z, z]]).reverse();
        (function next() {
          var q = pairs.shift(); if (!q) { kept = o; even(o); return say('all', gauge(o, j.spots, j.now || Date.now())); } var key = q[0].path + '>' + q[1].path;
          if (!o.ways[key]) { var old = ways[key] || (kept && kept.ways[key]), w = old && (old.wind || !j.drift) ? old : q[0] === q[1] ? (j.drift ? drifted(j.drift, 1) : []) : flow(o.pics[q[0].path], o.pics[q[1].path], steps(q[0], q[1]), j.drift); w.wind = !!j.drift; o.ways[key] = w; } if (apart) next(); else setTimeout(next, 30);
        })();
      };
      if (!under) return put(here.map(function (f) { return raw[f.path]; }));
      if (here.every(function (f) { return kept && kept.pics[f.path + tag]; })) return put(here.map(function (f) { return kept.pics[f.path + tag]; }));
      var A = own.length > 1 ? raw[own[own.length - 2].path] : null, B = raw[own[own.length - 1].path], rs = here.map(function (f) { return raw[f.path]; });
      if (apart) put(beneath(rs, A, B, null, j.drift, j.spots, j.now)); else beneath(rs, A, B, put, j.drift, j.spots, j.now);
    });
  }
  // One steady speed: worked out from each two pictures by themselves it was a little different every time, and the rain gave a tug at each new one. So two thirds of it is that of all of them together.
  function even(o) {
    var l = o.frames, list = []; for (var i = 0; i < l.length; i++) for (var j = i; j < l.length; j++) { var w = o.ways[l[i].path + '>' + l[j].path]; if (w && w.length) list.push({ w: w, own: w.own || (w.own = w.map(function (v) { return v.slice(); })), n: i === j ? 6 : steps(l[i], l[j]), next: j === i + 1 }); }
    var of = list.filter(function (x) { return x.next; }); if (of.length < 2) return;
    list.forEach(function (x) { for (var p = 0; p < x.w.length; p++) for (var k = 0; k < 2; k++) { var all = 0; of.forEach(function (y) { all += y.own[p][k] / y.n; }); x.w[p][k] = (0.35 * x.own[p][k] / x.n + 0.65 * all / of.length) * x.n; } });
  }
  var kept = null, hand = null, asks = {}, asked_ = 0, rests = 0, ME = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '', shown = null; // kept: what was cooked last; hand: the worker; shown: what the map had on when it was closed: up at once the next time
  function kitchen(j, have, say) {
    clearTimeout(rests); if (hand == null) { try { if (!ME || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined' || !new OffscreenCanvas(1, 1).getContext('2d')) throw new Error('no'); hand = new Worker(ME); hand.onmessage = function (e) { var d = e.data, q = asks[d.id]; if (!q) return; if (d.what === 'all') delete asks[d.id]; if (d.what === 'no') { delete asks[d.id]; return void cook(q.j, q.have, q.say); } q.say(d.what, d.o); };
      hand.onerror = function () { hand = false; Object.keys(asks).forEach(function (id) { var q = asks[id]; delete asks[id]; cook(q.j, q.have, q.say); }); }; } catch (e) { hand = false; } }
    if (!hand) return void cook(j, have, say); var id = ++asked_; asks[id] = { j: j, have: have, say: say }; hand.postMessage({ id: id, j: j, have: have });
  }
  // Nobody at the map for five minutes: the worker and its pictures go (a small tablet).
  function rested() { clearTimeout(rests); rests = setTimeout(function () { if (hand) { hand.terminate(); hand = null; asks = {}; } raw = {}; kept = null; }, 300000); }

  // ---- The drawing ----
  // How the rain is coloured: [dBZ, red, green, blue, how solid]. Also the little scale on the map.
  // MetService's colours, at the strengths where MetService has them (the scale on their own radar pictures): yellow to 16, orange to 20, blue to 30, light blue to 40, red to 45, purple to 50, then white and green.
  // "The Met Service one looks like it's quite heavy right around that whole band ... there's blue, like real wide, and on my one it was just some little bits of blue in the middle" (2 January 2027). It had its own
  // colours until then, and light rain was a pale blue veil: blue wasn't the same rain on the two.
  var SHADES = [[3, 122, 120, 8, 0], [5, 138, 136, 8, 0.34], [8, 176, 174, 12, 0.58], [12, 226, 222, 18, 0.74], [15.5, 255, 246, 22, 0.84], [18, 255, 200, 8, 0.88], [19.8, 255, 152, 0, 0.9], [20.2, 24, 62, 190, 0.9], [25, 28, 84, 232, 0.92], [29.8, 44, 116, 255, 0.93], [30.2, 26, 158, 204, 0.93], [34, 56, 206, 228, 0.94], [39.8, 132, 246, 248, 0.95],
    [40.2, 168, 14, 20, 0.96], [44.8, 246, 30, 24, 0.97], [45.2, 112, 22, 176, 0.97], [49.8, 176, 74, 255, 0.97], [50.2, 206, 206, 214, 0.97], [54.8, 255, 255, 255, 0.97], [55.2, 20, 140, 20, 0.97], [60, 60, 240, 40, 0.97], [60.5, 236, 30, 230, 0.97]];
  // And the wind: [km/h, red, green, blue, how solid].
  var BLOWS = [[0, 70, 98, 190, 0.42], [8, 62, 128, 214, 0.5], [16, 42, 164, 186, 0.56], [25, 60, 182, 104, 0.6], [35, 170, 196, 60, 0.64], [46, 238, 178, 52, 0.68], [58, 238, 112, 50, 0.72], [72, 218, 52, 78, 0.76], [90, 172, 52, 178, 0.8], [115, 236, 190, 246, 0.84]], WTOP = 115;
  // One hour of the wind on the map -> made[path]: how hard it blows as a picture for the graphics chip, and which way for the streaks.
  var WX = 48, WY = 66;
  function gust(j, h, path) {
    var u = j.u[h], v = j.v[h], cols = j.lons.length, rows = j.lats.length, px = new Uint8Array(WX * WY), U = new Float32Array(WX * WY), V = new Float32Array(WX * WY);
    var cub = function (a, b, c, d, f) { return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }, lim = function (n, m) { return Math.max(0, Math.min(m - 1, n)); };
    for (var y = 0; y < WY; y++) {
      var m = MN - (y + 0.5) / WY * (MN - MS), lat = (Math.atan(Math.exp(m * RAD)) * 2 / RAD) - 90, r = Math.max(0, Math.min(rows - 1.001, (j.lats[0] - lat) / (j.lats[0] - j.lats[rows - 1]) * (rows - 1))), r0 = Math.floor(r), rf = r - r0;
      for (var x = 0; x < WX; x++) {
        var c = Math.max(0, Math.min(cols - 1.001, W0 + (x + 0.5) / WX * (E0 - W0) - j.lons[0])), c0 = Math.floor(c), cf = c - c0, i = y * WX + x, two = [u, v].map(function (a) { var l = []; for (var k = -1; k < 3; k++) { var o = lim(r0 + k, rows) * cols; l.push(cub(a[o + lim(c0 - 1, cols)], a[o + c0], a[o + lim(c0 + 1, cols)], a[o + lim(c0 + 2, cols)], cf)); } return cub(l[0], l[1], l[2], l[3], rf); });
        U[i] = two[0]; V[i] = two[1]; px[i] = Math.min(240, Math.hypot(two[0], two[1]) / WTOP * 240);
      }
    }
    return (made[path] = { w: WX, h: WY, px: px, u: U, v: V });
  }
  // The wind at a spot of the map, f of the way from A to B: [to the east, to the north] in km/h.
  function blows(A, B, f, x, y) {
    var a = Math.max(0, Math.min(WX - 1.001, x * WX - 0.5)), b = Math.max(0, Math.min(WY - 1.001, y / TALL * WY - 0.5)), i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, n = j * WX + i, w0 = (1 - p) * (1 - q), w1 = p * (1 - q), w2 = (1 - p) * q, w3 = p * q;
    var g = function (l) { return l[n] * w0 + l[n + 1] * w1 + l[n + WX] * w2 + l[n + WX + 1] * w3; }; return [g(A.u) * (1 - f) + g(B.u) * f, g(A.v) * (1 - f) + g(B.v) * f];
  }
  function shade(v, SH) { SH = SH || SHADES; for (var i = 0; i < SH.length - 1; i++) if (v < SH[i + 1][0]) break; if (i > SH.length - 2) return SH[SH.length - 1].slice(1); var a = SH[i], b = SH[i + 1], f = Math.max(0, (v - a[0]) / (b[0] - a[0])); return [1, 2, 3, 4].map(function (n) { return a[n] + (b[n] - a[n]) * f; }); }
  function inset(w, e, n, s) { return [(w - W0) / (E0 - W0), (MN - merc(n)) / (MN - MS), (e - w) / (E0 - W0), (merc(n) - merc(s)) / (MN - MS)]; }
  var NI = inset(172.3, 178.9, -34.2, -41.9), BAY = inset(175.5, 176.9, -37.15, -38.25); // the finer pictures: the North Island, and round the Bay of Plenty (as in globe.js)
  var VS = 'attribute vec2 a;varying vec2 u,w;uniform vec4 V;uniform float flip;void main(){vec2 p=a*.5+.5;u=V.xy+p*V.zw;w=p;gl_Position=vec4(a.x,a.y*flip,0.,1.);}';
  // Drawn in three goes, so that playing it is little work (2 January 2027, on the wall tablet: "still a little bit glitchy"). The land with its hills and coast only when the map itself moves. The rain, which is
  // the heavy part, as a small picture: it's smooth, so at two fifths of the size nobody sees it. And those two laid over each other, which takes no more than a few looks at a picture for every dot.
  var START = ['#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif', 'varying vec2 u;'].join('\n'), SMALL = 0.4;
  var LAND = [START, 'uniform sampler2D land,form,ni,bay;uniform vec4 G,Q;uniform float dot1,fine,part;',
    'void main(){vec2 e=smoothstep(vec2(0.),vec2(.035),u)*(1.-smoothstep(vec2(.965),vec2(1.),u));float in1=e.x*e.y;vec3 f=texture2D(form,u).rgb,c0=texture2D(land,u).rgb;vec2 px=vec2(dot1,0.),py=vec2(0.,dot1*WIDER),bq=(u-G.xy)/G.zw,bd=abs(bq-.5)*2.,nq=(u-Q.xy)/Q.zw,nd=abs(nq-.5)*2.;',
    ' float mx=texture2D(form,u+px).b,my=texture2D(form,u+py).b,m=f.b;if(fine>1.5&&max(bd.x,bd.y)<.985){f=texture2D(bay,bq).rgb;m=f.b;mx=texture2D(bay,bq+px/G.zw).b;my=texture2D(bay,bq+py/G.zw).b;}',
    ' else if(fine>.5&&max(nd.x,nd.y)<.985){f=texture2D(ni,nq).rgb;m=f.b;mx=texture2D(ni,nq+px/Q.zw).b;my=texture2D(ni,nq+py/Q.zw).b;}',
    // the land in slate, with its hills lit from the north-west; the sea by how deep it is
    ' float ld=smoothstep(.3,.7,m);vec3 n=normalize(vec3(f.rg*2.-1.,max(f.b*2.-1.,.2)));float hill=dot(n,normalize(vec3(-.55,.55,.63)))-.63,deep=dot(c0,vec3(.2,.5,.3));',
    ' vec3 c=mix(mix(vec3(.030,.052,.105),vec3(.075,.135,.215),smoothstep(.08,.62,deep)),vec3(.205,.225,.255)+vec3(.02,.03,.0)*(c0.g-c0.r)*3.+hill*.34,ld);c=mix(vec3(.045,.080,.145),c,in1);',
    ' float sl=length(vec2(mx-m,my-m)),co=(1.-smoothstep(.5,1.5,abs(m-.5)/max(sl,.0001)))*smoothstep(.03,.12,sl);',
    // part 1: how the hills light up the rain on them, the coast, and where the map ends
    ' gl_FragColor=part>.5?vec4(hill*ld*.5+.5,co*.62*in1,in1,1.):vec4(c,1.);}'].join('\n').replace('WIDER', (1 / TALL).toFixed(6));
  var RAINS = [START, 'uniform sampler2D A,B,wind;uniform vec2 T,go2;uniform vec4 D[9];uniform float mixing;',
    // smooth in every direction, also far zoomed in (a cubic spline over the radar's dots)
    'float cub(sampler2D s,vec2 p){vec2 c=p*T-.5,i=floor(c),f=c-i,g=1.-f,w0=g*g*g/6.,w1=2./3.-.5*f*f*(2.-f),w2=2./3.-.5*g*g*(2.-g),w3=f*f*f/6.,a=w0+w1,b=w2+w3,x=(i-.5+w1/a)/T,y=(i+1.5+w3/b)/T;',
    ' return a.y*(a.x*texture2D(s,x).r+b.x*texture2D(s,vec2(y.x,x.y)).r)+b.y*(a.x*texture2D(s,vec2(x.x,y.y)).r+b.x*texture2D(s,y).r);}',
    'vec2 oa,ob;float quick(vec2 p){return mix(texture2D(A,p-oa).r,texture2D(B,p-ob).r,mixing);}',
    // go2: how far A and B are moved along the way the rain goes, in times what it goes from one picture to the next
    'void main(){vec2 go=(texture2D(wind,u).ra*255.-128.)/127.*.12;oa=go*go2.x;ob=go*go2.y;float v=mix(cub(A,u-oa),cub(B,u-ob),mixing);vec2 st=1.6/T;float gx=quick(u+vec2(st.x,0.))-quick(u-vec2(st.x,0.)),gy=quick(u+vec2(0.,st.y))-quick(u-vec2(0.,st.y));',
    // D: gauges that stay dry (where; how wide; how much): the rain that was only worked out to be there by now is thin round those, unless it is hard rain. Then
    // its shadow on the land, and light on the side of the heavier rain that faces it: that gives it depth
    ' float sh=smoothstep(.11,.17,quick(u+vec2(-2.,-3.)/T)),up=1.;for(int i=0;i<9;i++){vec2 dd=(u-D[i].xy)*vec2(1.,TALLER);up*=1.-D[i].w*exp(-dot(dd,dd)*D[i].z);}up=mix(up,1.,smoothstep(32.,42.,v*85.));',
    ' gl_FragColor=vec4(v,clamp((gx+gy)*1.5,-.30,.30)/.6+.5,sh*up,up);}'].join('\n').replace('TALLER', TALL.toFixed(6));
  var BOTH = [START, 'varying vec2 w;uniform sampler2D ground,more,rain,ramp;uniform float has,streets,show;',
    'void main(){vec3 c=texture2D(ground,w).rgb,h=texture2D(more,w).rgb;vec4 r=vec4(0.);vec3 rc=vec3(0.);if(has>.5){vec4 q=texture2D(rain,w);c*=1.-q.b*.20*h.b*show;r=texture2D(ramp,vec2(clamp(q.r*255./3./80.,0.,1.),.5));r.a*=h.b*q.a*show;float li=(q.g-.5)*.6;rc=r.rgb*(1.+li)+max(li,0.)*.10;',
    // close by the streets lie under this: then only the rain is drawn, thin enough to read them
    ' rc*=1.+(h.r-.5)*.60*(1.-streets);c=mix(c,rc,r.a);}c=mix(c,vec3(.93,.96,1.),h.g);gl_FragColor=mix(vec4(c,1.),vec4(rc,1.)*r.a*.55,streets);}'].join('\n');
  // The dry gauges for the graphics chip: a patch of some nine kilometres round each. A gauge takes a while to notice drizzle, so an hour without a drop counts for more than a quarter of one.
  var KM = 1 / ((E0 - W0) * 111.32 * Math.cos(37.7 * RAD));
  function dryAt(spots, sure) {
    var a = new Float32Array(36), wide = 1 / Math.pow(9 * KM, 2); (spots || []).filter(function (s) { return !s.rate && s.dry >= 15 && s.heard !== 0; }).slice(0, 9).forEach(function (s, i) { var p = spot(s.lat, s.lon); a[i * 4] = p[0]; a[i * 4 + 1] = p[1] / TALL; a[i * 4 + 2] = wide; a[i * 4 + 3] = (sure == null ? 1 : sure) * Math.min(0.92, 0.5 + (s.dry - 15) / 45 * 0.42) * (s.heard == null ? 1 : s.heard); }); return a;
  }
  // What a gauge says, in a few letters. When it isn't known yet for how long nothing fell: just that.
  function fell(s) { return s.rate > 0 ? (s.rate < 0.1 ? '0.1' : s.rate) + ' mm/h' : s.dry >= 15 ? 'dry' : '0 mm/h'; }
  function screen(cv, redraw, windy) {
    var gl = cv.getContext('webgl', { antialias: false, alpha: true, powerPreference: 'high-performance' }); if (!gl) return null;
    var texs = {}, count = 0, niHere = false, bayAsked = false, bayHere = false, NAMES = ['land', 'form', 'ni', 'bay', 'A', 'B', 'ramp', 'wind'], now_ = null, before = '';
    function make(fs) { // one of the three goes
      var p = gl.createProgram(), o = { p: p, U: {} }; [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) { var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('rain map: ' + gl.getShaderInfoLog(s)); gl.attachShader(p, s); });
      gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null; gl.useProgram(p);
      NAMES.concat(['V', 'flip', 'G', 'Q', 'T', 'go2', 'D', 'mixing', 'has', 'dot1', 'fine', 'streets', 'part', 'show', 'ground', 'more', 'rain']).forEach(function (n) { o.U[n] = gl.getUniformLocation(p, n); }); NAMES.forEach(function (n, i) { if (o.U[n]) gl.uniform1i(o.U[n], i); }); return o;
    }
    function use(o, flip) { if (now_ !== o) { now_ = o; gl.useProgram(o.p); } gl.uniform1f(o.U.flip, flip); return o.U; }
    var LA = make(LAND), RA = make(RAINS), BO = make(BOTH); if (!LA || !RA || !BO) return null; now_ = BO;
    gl.uniform1i(BO.U.ground, 0); gl.uniform1i(BO.U.more, 1); gl.uniform1i(BO.U.rain, 2); use(LA, 1); gl.uniform4f(LA.U.G, BAY[0], BAY[1], BAY[2], BAY[3]); gl.uniform4f(LA.U.Q, NI[0], NI[1], NI[2], NI[3]);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    var maps = [], outs = {}; // maps: the pictures of the land, for the units 0 to 3; outs: what is drawn into
    function bind(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
    function into(name, w, h) { // a picture to draw in, of that size
      var o = outs[name]; if (!o) o = outs[name] = { t: tex(7, false), f: gl.createFramebuffer() }; gl.bindFramebuffer(gl.FRAMEBUFFER, o.f);
      if (o.w !== w || o.h !== h) { o.w = w; o.h = h; bind(7, o.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0); } gl.viewport(0, 0, w, h);
    }
    function tex(unit, mip) { var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(function (x) { gl.texParameteri(gl.TEXTURE_2D, x[0], x[1]); }); return t; }
    function picture(unit, name, got) { var t = maps[unit] = tex(unit, false); before = ''; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([20, 34, 60])); var put = function (img) { if (gl.isContextLost()) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (got) got(); before = ''; redraw(); if (img.close) img.close(); }, plain = function () { var img = new Image(); img.onload = function () { put(img); }; img.src = '/globe/' + name; };
      if (typeof createImageBitmap === 'undefined' || typeof fetch === 'undefined') return plain(); fetch('/globe/' + name).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(createImageBitmap).then(put).catch(plain); }
    picture(0, 'nz-land.jpg'); picture(1, 'nz-form.jpg'); picture(2, 'ni-form.jpg', function () { niHere = true; }); maps[3] = tex(3, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3)); tex(6, false);
    var rm = new Uint8Array(1024); for (var i = 0; i < 256; i++) { var q = windy ? shade((i + 0.5) / 256 * WTOP, BLOWS) : shade((i + 0.5) / 256 * 80); rm[i * 4] = q[0]; rm[i * 4 + 1] = q[1]; rm[i * 4 + 2] = q[2]; rm[i * 4 + 3] = q[3] * 255; } gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rm);
    var way_ = tex(7, false), blown = '';
    function wind(A, B, steps, drift) {
      var key = A + '>' + B + !!drift; if (key === blown) return; blown = key; var f = way(A, B, steps, drift), b = new Uint8Array(COLS * ROWS * 2); for (var i = 0; i < COLS * ROWS; i++) { b[i * 2] = 128 + Math.round(Math.max(-1, Math.min(1, (f[i] ? f[i][0] : 0) / 0.12)) * 127); b[i * 2 + 1] = 128 + Math.round(Math.max(-1, Math.min(1, (f[i] ? f[i][1] : 0) / 0.12)) * 127); }
      bind(7, way_); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, COLS, ROWS, 0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, b); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }
    function rain(unit, path) {
      if (!texs[path]) { var m = made[path]; texs[path] = tex(unit, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, m.w, m.h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, m.px); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); count++; if (count > 6) Object.keys(texs).forEach(function (k) { if (!made[k]) { gl.deleteTexture(texs[k]); delete texs[k]; count--; } }); }
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texs[path]);
    }
    return {
      // l, t, s: where the map is on the canvas and how wide; st: how much of the land gives way to the streets under it.
      // q: { A, B: two pictures of the rain, mix: how much of B; from, to: the two pictures the way it goes is taken from, steps times ten minutes apart; a, b: how far along that way A and B are moved }
      // show: 0 to 1, for when it starts over: the rain goes and comes back, instead of jumping
      draw: function (l, t, s, st, q, show) {
        if (gl.isContextLost()) return; var h = s * TALL, w = cv.width, e = cv.height, U; if (!bayAsked && s > 5600) { bayAsked = true; picture(3, 'bay-form.jpg', function () { bayHere = true; }); }
        var view = function (U) { gl.uniform4f(U.V, -l / s, -t / h, w / s, e / h); }, go = function () { gl.drawArrays(gl.TRIANGLES, 0, 3); }, key = [l, t, s, w, e, bayHere, niHere].join();
        if (key !== before) { U = use(LA, 1); view(U); gl.uniform1f(U.dot1, 1 / s); gl.uniform1f(U.fine, bayHere ? 2 : niHere ? 1 : 0); ['ground', 'more'].forEach(function (n, k) { into(n, w, e); for (var i = 0; i < 4; i++) bind(i, maps[i]); gl.uniform1f(U.part, k); go(); }); before = key; }
        if (q) {
          into('rain', Math.ceil(w * SMALL), Math.ceil(e * SMALL)); U = use(RA, 1); view(U); rain(4, q.A); rain(5, q.B); wind(q.from, q.to, q.steps, q.drift); bind(7, way_); gl.uniform1f(U.mixing, q.mix); gl.uniform2f(U.go2, q.a, q.b); gl.uniform4fv(U.D, dryAt(q.dry, q.sure)); gl.uniform2f(U.T, made[q.A].w, made[q.A].h); go();
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, e); bind(0, outs.ground.t); bind(1, outs.more.t); bind(2, q ? outs.rain.t : maps[2]); bind(7, way_); U = use(BO, -1); view(U); gl.uniform1f(U.has, q ? 1 : 0); gl.uniform1f(U.streets, st); gl.uniform1f(U.show, show == null ? 1 : show); go();
      },
      end: function () { var x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    };
  }

  // ---- The streets, from OpenStreetMap, as on the bike's map: only when somebody looks that close by. ----
  function roads(cv, changed) {
    var g = cv.getContext('2d'), had = {}, order = [], last = '', lvl = 0, since = 0, wait = 0;
    function get(z, x, y, ask) {
      var key = z + '/' + x + '/' + y, i = had[key]; if (i) return i.ok ? i : null; if (!ask) return null;
      i = had[key] = new Image(); order.push(key); if (order.length > 160) delete had[order.shift()]; i.referrerPolicy = 'strict-origin-when-cross-origin';
      i.onload = function () { i.ok = true; last = ''; changed(); }; i.onerror = function () { setTimeout(function () { delete had[key]; }, 15000); }; i.src = 'https://tile.openstreetmap.org/' + key + '.png'; return null;
    }
    return { // -> how much of what's in sight is there, 0 to 1
      share: 0,
      draw: function (left, top, wide, d, busy) { // where the map is on the canvas, and how wide
        var z = Math.log(wide / d / (E0 - W0) * 360 / 256) / Math.LN2, L = Math.max(10, Math.min(18, Math.round(z + (d > 1.2 ? 0.5 : 0)))), n = Math.pow(2, L), one = wide * 360 / n / (E0 - W0), x0 = left - (W0 + 180) * wide / (E0 - W0), y0 = top - (180 - MN) * wide / (E0 - W0), t = Date.now(), key = [L, left, top, wide, cv.width].join();
        if (L !== lvl) { lvl = L; since = t; } if (busy) since = t; var ask = t - since > 200; if (!ask) { clearTimeout(wait); wait = setTimeout(function () { last = ''; changed(); }, 230); } // not every size it only zooms past
        if (key === last) return this.share; last = key; g.fillStyle = '#f2efe9'; g.fillRect(0, 0, cv.width, cv.height); var all = 0, there = 0;
        for (var y = Math.floor(-y0 / one); y * one + y0 < cv.height; y++) for (var x = Math.floor(-x0 / one); x * one + x0 < cv.width; x++) {
          all++; for (var up = 0; up < 5 && L - up >= 10; up++) { var f = Math.pow(2, up), i = get(L - up, Math.floor(x / f), Math.floor(y / f), ask && !up); if (!i) continue; var p = 256 / f, a = Math.floor(x * one + x0), b = Math.floor(y * one + y0); g.drawImage(i, (x % f) * p, (y % f) * p, p, p, a, b, Math.ceil((x + 1) * one + x0) - a, Math.ceil((y + 1) * one + y0) - b); there++; break; }
        }
        return (this.share = all ? there / all : 0);
      },
      end: function () { clearTimeout(wait); }
    };
  }

  // The streaks: little lines that go with the wind, each living a few seconds. They only ever look which way it blows just now, so nothing makes them start over.
  function streaks(cv) {
    var g = cv.getContext('2d'), l = [], last = '';
    return {
      // left, top, wide: where the map is on the canvas (dots of the screen); wind(x, y): at a spot of the map
      draw: function (W, H, D, left, top, wide, dt, wind) {
        var key = [left, top, wide].map(Math.round).join(), want = Math.round(Math.min(900, W * H / 800)); if (key !== last) { last = key; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); }
        g.setTransform(D, 0, 0, D, 0, 0); g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,' + (1 - Math.pow(0.905, dt / 33)).toFixed(3) + ')'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
        while (l.length < want) l.push({ x: Math.random() * W, y: Math.random() * H, left: Math.random() * 4000 }); if (l.length > want) l.length = want;
        g.lineCap = 'round'; var soft = new Path2D(), firm = new Path2D(), sec = Math.min(dt, 80) / 1000;
        for (var i = 0; i < l.length; i++) {
          var p = l[i]; p.left -= dt; if (p.left < 0 || p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > H + 20) { p.x = Math.random() * W; p.y = Math.random() * H; p.left = 1800 + Math.random() * 3200; }
          var mx = (p.x - left) / wide, my = (p.y - top) / wide; if (mx < 0.02 || my < 0.02 || mx > 0.98 || my > TALL - 0.02) { p.left = 0; continue; }
          var w = wind(mx, my), v = Math.hypot(w[0], w[1]), go = v < 0.5 ? 0 : (14 + v * 2.3) * sec / v, x = p.x + w[0] * go, y = p.y - w[1] * go, to = v < 14 ? soft : firm; to.moveTo(p.x, p.y); to.lineTo(x, y); p.x = x; p.y = y;
        }
        g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.2; g.stroke(soft); g.strokeStyle = 'rgba(255,255,255,.88)'; g.lineWidth = 1.7; g.stroke(firm);
      }
    };
  }

  function mount(box, home, kind, without) { // without: what to do when there is no wind to be had
    var windy = kind === 'wind', DAYS = 40000; // DAYS: how long the two days of wind take
    if (now) now.end();
    home = home && home.lat != null && home.lat < -34 && home.lat > -47.5 && home.lon > W0 && home.lon < E0 ? home : { lat: -37.69, lon: 176.17 };
    box.innerHTML = '<canvas class="rm-roads"></canvas><canvas class="rm-rain"></canvas>' + (windy ? '<canvas class="rm-wind"></canvas>' : '') + '<canvas class="rm-top"></canvas><div class="rm-say">' + (windy ? 'Getting the wind…' : 'Getting the rain…') + '</div><div class="rm-z"><button data-z="1" aria-label="Closer">+</button><button data-z="-1" aria-label="Further off">−</button><button data-go="nz" aria-label="All of New Zealand">NZ</button><button data-go="home" aria-label="Home"><svg viewBox="0 0 24 24"><path d="M12 3.500 3 11.200h2.600V20h4.900v-5.400h3V20h4.900v-8.800H21z"/></svg></button>' + (windy ? '' : '<button id="rainBell" data-rainwatch="" aria-label="Tell me when rain is coming"><svg viewBox="0 0 24 24"><path d="M12 22a2.300 2.300 0 0 0 2.300-2.300H9.700A2.300 2.300 0 0 0 12 22zm6.800-6.300V11a6.800 6.800 0 0 0-5.400-6.700v-.6a1.400 1.400 0 0 0-2.800 0v.6A6.800 6.800 0 0 0 5.200 11v4.700l-1.700 1.700v.9h17v-.9z"/></svg></button>') + '</div><div class="rm-osm">' + (windy ? 'Wind: Open-Meteo.com' : 'Radar: RainViewer · Gauges: Weather Underground') + '<span> · © OpenStreetMap contributors</span></div>' +
      (windy ? '' : '<div class="rm-bow" style="display:none"><b></b><span></span><span></span><small>Powered by <a href="https://rainbow.ai" target="_blank" rel="noopener">Rainbow.ai</a></small></div>') +
      '<div class="rm-key"><span>' + (windy ? 'Calm' : 'Light') + '</span><i style="background:linear-gradient(90deg,' + (windy ? [0, 8, 16, 25, 35, 46, 58, 72, 90] : [8, 15.5, 19.8, 20.2, 29.8, 30.2, 39.8, 40.2, 44.8, 45.2, 49.8]).map(function (v) { return 'rgb(' + shade(v, windy && BLOWS).slice(0, 3).map(Math.round).join() + ')' + (windy ? '' : ' ' + Math.round((v - 8) / 41.8 * 100) + '%'); }).join() + ')"></i><span>' + (windy ? 'Gale' : 'Heavy') + '</span></div>' +
      '<div class="rm-bar"><button class="rm-play" aria-label="Play or pause"></button><input type="range" min="0" max="1000" value="0" aria-label="Time"><b></b></div>';
    var under = box.querySelector('.rm-rain'), low = box.querySelector('.rm-roads'), osm = box.querySelector('.rm-osm span'), ground = roads(low, function () { dirty = true; }), cv = box.querySelector('.rm-top'), g = cv.getContext('2d'), gl = screen(under, function () { dirty = true; }, windy), air = windy && box.querySelector('.rm-wind'), lines = windy && streaks(air), blow = null, say = box.querySelector('.rm-say'), play = box.querySelector('.rm-play'), bar = box.querySelector('input'), time = box.querySelector('.rm-bar b');
    var on = true, going = true, held = 0, pos = 0, first = 2600, touched = Date.now(), aged = 0, dip = 0, show = 1, slid = -1, inked = '', pace = 12, slow = 0, full = false, rest = 0, was = 0, frames = [], info = null, gauged = 0, waited = 0, lit = [css('--rm-a', '#6d5ef0'), css('--rm-b', '#b9b0ff')], k = 0, mid = spot(home.lat, home.lon), at = mid.slice(), raf = 0, soon = 0, W = 0, H = 0, D = 1, dirty = true, label = '', st = 0, aim = null, skew = 0, FAR = (E0 - W0) / 360 * 256 * Math.pow(2, 16.5);
    function css(n, or) { return (getComputedStyle(box).getPropertyValue(n) || '').trim() || or; }
    function icon() { play.innerHTML = going ? '<svg viewBox="0 0 24 24"><path d="M7 5h3.600v14H7zM13.400 5H17v14h-3.600z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'; }
    function least() { return Math.min(W, (H - BAR) / TALL); } // all of the country, above the bar with the play button
    function keep() { k = Math.max(least(), Math.min(FAR, k)); [[W, 1], [H, TALL]].forEach(function (x, i) { var half = x[0] / 2 / k; at[i] = half * 2 >= x[1] + (i ? BAR / k : 0) - 1e-6 ? x[1] / 2 + (i ? BAR / 2 / k : 0) : Math.max(half, Math.min(x[1] + (i ? BAR / k : 0) - half, at[i])); }); dirty = true; }
    function size() { var w = box.clientWidth, h = box.clientHeight; if (!w || !h || (w === W && h === H)) return; W = w; H = h; D = Math.min(1.5, window.devicePixelRatio || 1); cv.width = Math.round(W * D); cv.height = Math.round(H * D); var d = Math.min(1.25, D); under.width = Math.round(W * d); under.height = Math.round(H * d); low.width = cv.width; low.height = cv.height; if (air) { air.width = cv.width; air.height = cv.height; } if (!k) k = near(); keep(); }
    function near() { return Math.min(W, H) * 5.9; }
    function fly(to, spot) { aim = { k: Math.max(least(), Math.min(FAR, to)), at: spot }; }
    function zoom(by, x, y) { var o = k, dx = (x == null ? 0 : x - W / 2), dy = (y == null ? 0 : y - H / 2); k *= by; k = Math.max(least(), Math.min(FAR, k)); at[0] += dx / o - dx / k; at[1] += dy / o - dy / k; keep(); }
    function got() { return frames.filter(function (f) { return made[f.path]; }); }
    // Is it known which way it goes after the last picture? If not it stays put, and then the time says whose picture that is.
    function sure(l) { var z = l[l.length - 1], o = lead(l) || z, w = ways[o.path + '>' + z.path]; return o === z ? !!(info || {}).drift : !w || w.sure !== false; }
    // What each dry gauge has to say about the newest picture, moved on to now (heard). Worked out once for each.
    function heed(z, from) {
      var l = (info || {}).spots || [], p = made[z.path]; l.forEach(function (s) { if (s.heard != null || s.rate || !p) return; var q = spot(s.lat, s.lon); s.heard = heard({ t: z.t, px: p.px, w: p.w, h: p.h }, way(from.path, z.path, steps(from, z), info.drift), from === z ? 3600000 : z.t - from.t, q[0] * p.w, q[1] * p.w, Date.now() + skew, s.dry || 0); }); return l;
    }
    function till(l) { var z = l[l.length - 1]; return l.length < 2 && !(info || {}).drift ? z.t : Math.max(z.t, Math.min(Date.now() + skew, z.t + AHEAD)); }
    // From one radar picture to the next: both move along the way the rain went between them, while the one melts into the other. So the rain glides instead of hopping, and grows and shrinks on the way. After the last one that one moves on.
    function draw() {
      var ready = got(), d = under.width / W, l = 0.5 * W - at[0] * k, t = 0.5 * H - at[1] * k, q = null, z = Math.log(k / (E0 - W0) * 360 / 256) / Math.LN2, want = 0;
      if (z > 9.9) { var here = ground.draw(l * D, t * D, k * D, D, !!aim); want = here > (st ? 0 : 0.6) ? Math.max(0, Math.min(1, (z - 10.2) / 0.7)) : 0; }
      if (Math.abs(want - st) > 0.01) { st += (want - st) * 0.3; dirty = true; } else st = want;
      low.style.visibility = st > 0 ? 'visible' : 'hidden'; osm.style.display = st > 0 ? '' : 'none';
      if (windy && ready.length > 1) {
        var h0 = Math.min(Math.max(ready[0].t, Date.now() + skew), ready[1].t), hz = ready[ready.length - 1].t, at0 = h0 + (hz - h0) * pos, n = 0; while (n < ready.length - 2 && ready[n + 1].t <= at0) n++;
        var pa = ready[n].path, pb = ready[n + 1].path, mixed = Math.max(0, Math.min(1, (at0 - ready[n].t) / (ready[n + 1].t - ready[n].t))), day = new Date(at0), today = new Date(Date.now() + skew), later = Math.round((at0 - today) / 3600000);
        blow = function (x, y) { return blows(made[pa], made[pb], mixed, x, y); }; q = { A: pa, B: pb, mix: mixed, from: pa, to: pa, steps: 1, a: 0, b: 0 };
        var word = (later < 1 ? 'Now' : (day.getDate() === today.getDate() ? '' : day.toLocaleDateString([], { weekday: 'short' }) + ' ') + hm(Math.floor(at0 / 3600000) * 3600000).replace(':00', '')) + '<small>' + (later < 1 ? 'wind' : 'in ' + later + (later === 1 ? ' hour' : ' hours')) + '</small>'; if (word !== label) time.innerHTML = label = word;
      } else if (!windy && ready.length) {
        var a = ready[0].t, last = ready[ready.length - 1], end = till(ready), i = 0; if (first > 0) pos = end > a ? (last.t - a) / (end - a) : 1; var when = a + (end - a) * pos, A, B, f; while (i < ready.length - 2 && ready[i + 1].t <= when) i++;
        if (when > last.t || ready.length < 2) { A = lead(ready) || last; f = (when - last.t) / (A === last ? 3600000 : last.t - A.t); q = { A: last.path, B: last.path, mix: 0, from: A.path, to: last.path, steps: steps(A, last), a: f, b: f, dry: heed(last, A), sure: Math.max(0, Math.min(1, (when - last.t) / Math.max(60000, end - last.t))) }; }
        else { A = ready[i]; B = ready[i + 1]; f = Math.max(0, Math.min(1, (when - A.t) / (B.t - A.t))); q = { A: A.path, B: B.path, mix: f, from: A.path, to: B.path, steps: steps(A, B), a: f, b: f - 1 }; }
        var ago = Math.round((Date.now() + skew - when) / 60000), at5 = going && !held && when <= last.t ? Math.round(when / 300000) * 300000 : when, old5 = at5 === when ? ago : Math.round(ago / 5) * 5, txt = (ago < 2 ? 'Now' : hm(at5)) + '<small>' + (when > last.t + 60000 ? (sure(ready) ? 'estimate' : 'picture of ' + hm(last.t).replace(/ .m$/, '')) : ago < 2 ? 'radar' : (old5 >= 60 ? Math.floor(old5 / 60) + ' h ' : '') + old5 % 60 + ' min ago') + '</small>'; if (txt !== label) time.innerHTML = label = txt; q.drift = info && info.drift; gauged = Math.max(0, Math.min(1, 1.6 - ago / 25));
      }
      gl.draw(l * d, t * d, k * d, st, q, show);
      // The names, home and the gauges only when something about them changes: writing them out again for every picture was a good part of the work.
      var tag = [at[0], at[1], k, W, H, D, st > 0.5, windy ? Math.round(pos * 400) : Math.round(gauged * 12), frames.length && frames[frames.length - 1].path, windy || !info ? '' : (info.spots || []).map(function (s) { return s.name + s.rate; }).join()].join(); if (tag === inked) return; inked = tag;
      g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); g.textBaseline = 'middle'; g.lineJoin = 'round';
      var close = k / 2.18 / Math.max(W, 700); g.font = '600 14px Inter, system-ui, sans-serif'; g.lineWidth = 3; g.strokeStyle = 'rgba(6,10,24,.55)'; g.shadowColor = 'rgba(0,0,0,.7)';
      var spots = !windy && gauged > 0 && info && info.spots || [], told = close > 1.25 ? spots.filter(function (s) { return !s.home; }) : [], took = [];
      TOWNS.forEach(function (n) { if (close < n[3] * 0.98 || st > 0.5 || (close > 1.25 && !windy && dryTown(n))) return; if (gauged > 0.5 && (told.some(function (s) { return s.name === n[0] && s.rate > 0; }) || (told.some(function (s) { return s.rate > 0 && s.name === n[0]; }) && Math.hypot(spot(n[1], n[2])[0] - mid[0], spot(n[1], n[2])[1] - mid[1]) * k < 12))) return; var p = spot(n[1], n[2]), x = W / 2 + (p[0] - at[0]) * k, y = H / 2 + (p[1] - at[1]) * k; if (x < -90 || y < -10 || x > W + 10 || y > H + 10) return; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fill(); var o = Math.hypot(p[0] - mid[0], p[1] - mid[1]) * k < 12 ? 15 : 8; g.shadowBlur = 5; g.strokeText(n[0], x + o, y); g.shadowBlur = 0; g.fillText(n[0], x + o, y); });
      var hx = W / 2 + (mid[0] - at[0]) * k, hy = H / 2 + (mid[1] - at[1]) * k; g.fillStyle = '#ff5a4f'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(hx, hy, 7, 0, 7); g.fill(); g.stroke(); // home
      // What really falls, by the gauges on the ground. Only for now: they say nothing about the hours before. A number only where it rains: "it sort of blocks where the rain's coming, can you make them transparent?"
      // (2 January 2027). "If there's no rain in that town don't have it on there": then the town isn't on the map at all. The label is small, and the rain shows through it.
      if (spots.length) { g.globalAlpha = gauged;
      spots.filter(function (s) { return s.rate > 0 && (s.home || told.indexOf(s) >= 0); }).sort(function (a, b) { return (b.home ? 1 : 0) - (a.home ? 1 : 0); }).forEach(function (s) {
        var p = spot(s.lat, s.lon), x = W / 2 + (p[0] - at[0]) * k, y = H / 2 + (p[1] - at[1]) * k, a = s.home ? '' : s.name, b = fell(s); g.font = '600 13px Inter, system-ui, sans-serif'; var wa = a ? g.measureText(a).width + 6 : 0; g.font = '800 13px Inter, system-ui, sans-serif'; var w = wa + g.measureText(b).width + 18, bx = x - w / 2, by = y - (s.home ? 36 : 29);
        var full = function () { return took.some(function (o) { return bx < o[0] + o[2] + 3 && bx + w + 3 > o[0] && Math.abs(by - o[1]) < 25; }) || (!s.home && bx < hx + 11 && bx + w > hx - 11 && by < hy + 11 && by + 22 > hy - 11); };
        if (x < -w || y < -10 || x > W + w || y > H + 40) return; if (full()) { by = y + 8; if (full()) return; } took.push([bx, by, w]);
        if (!s.home) { g.fillStyle = '#7fd0ff'; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill(); }
        g.beginPath(); if (g.roundRect) g.roundRect(bx, by, w, 22, 11); else g.rect(bx, by, w, 22); g.shadowBlur = 0; g.fillStyle = 'rgba(10,11,20,.38)'; g.fill(); g.strokeStyle = 'rgba(127,208,255,.75)'; g.lineWidth = 1.2; g.stroke();
        g.shadowBlur = 4; g.lineWidth = 2.5; g.strokeStyle = 'rgba(6,10,24,.6)'; g.font = '600 13px Inter, system-ui, sans-serif'; if (a) { g.strokeText(a, bx + 9, by + 12); g.fillStyle = '#fff'; g.fillText(a, bx + 9, by + 12); } g.font = '800 13px Inter, system-ui, sans-serif'; g.strokeText(b, bx + 9 + wa, by + 12); g.fillStyle = '#9adcff'; g.fillText(b, bx + 9 + wa, by + 12);
      }); g.globalAlpha = 1; g.shadowColor = 'rgba(0,0,0,.7)'; }
      if (blow) { // how hard it blows there, and an arrow that goes with it
        var b = blow(mid[0], mid[1]), much = Math.round(Math.hypot(b[0], b[1])) + ' km/h', turn = Math.atan2(-b[1], b[0]); g.font = '700 16px Inter, system-ui, sans-serif'; var wide = g.measureText('00 km/h').width + 46, bx = hx - wide / 2, by = hy - 48;
        g.fillStyle = 'rgba(8,12,32,.86)'; g.beginPath(); if (g.roundRect) g.roundRect(bx, by, wide, 32, 16); else g.rect(bx, by, wide, 32); g.fill(); g.fillStyle = '#fff'; g.fillText(much, bx + 34, by + 17);
        g.save(); g.translate(bx + 19, by + 16); g.rotate(turn); g.fillStyle = '#7fd0ff'; g.beginPath(); g.moveTo(9, 0); g.lineTo(-6, -6.5); g.lineTo(-3, 0); g.lineTo(-6, 6.5); g.closePath(); g.fill(); g.restore();
      }
    }
    function again() { dip = 1; } // from the end to the start: the rain goes, it starts over, the rain comes back
    function slide() { var v = Math.round(pos * 400) / 4; if (v === slid) return; slid = v; bar.value = Math.round(v * 10); bar.style.setProperty('--p', v + '%'); } // (a quarter of a percent is less than two dots)
    function tick(t) {
      if (!on) return; if (!document.body.contains(box)) return end();
      raf = requestAnimationFrame(tick); if (document.hidden || t - was < pace) return;
      var dt = Math.min(200, t - was); was = t; if (pace < 30 && dirty) { if ((slow = Math.max(0, slow + (dt > 24 ? 1 : -0.5))) > 25) pace = 30; } size(); // (every frame; every second one on a screen that can't keep up)
      if (!W) return;
      if (aim) { // gliding to where a button said
        var part = 1 - Math.exp(-dt / 170), o = k; k *= Math.pow(aim.k / k, part); if (aim.at) { var u = Math.abs(aim.k - o) < 1e-6 * o ? part : Math.max(0, Math.min(1, (1 / o - 1 / k) / (1 / o - 1 / aim.k))); at[0] += (aim.at[0] - at[0]) * u; at[1] += (aim.at[1] - at[1]) * u; } if (Math.abs(Math.log(aim.k / k)) < 0.004) { k = aim.k; if (aim.at && (Math.hypot(aim.at[0] - at[0], aim.at[1] - at[1]) * k < 1.5 || aim.k <= least())) at = aim.at.slice(); if (!aim.at || at[0] === aim.at[0]) aim = null; } keep();
      }
      var many = got().length;
      if (held && t - held > 1500) held = 0; // (not every finger that leaves the slider says so)
      // It opens on the newest picture there is, for a moment, and then plays from the start up to now. Once in a while it says again how old that picture is.
      if (dip > 0) { var half = dip > 0.5; dip = Math.max(0, dip - dt / 560); if (held || !going) dip = 0; else if (half && dip <= 0.5) { pos = 0; first = 0; rest = 0; } show = dip ? Math.abs(dip * 2 - 1) : 1; dirty = true; }
      if (first > 0 && !windy && !dip) { if (full && !held && going) { first -= dt; if (first <= 0) { first = 1; again(); } } slide(); }
      if (t - aged > 20000 && info && !windy) { aged = t; source(info); }
      if (going && !held && many && full && (windy || first <= 0)) {
        if (dip) { /* starting over */ } else if (rest > 0) { rest -= dt; if (rest <= 0) again(); } else { pos += dt / (windy ? DAYS : LOOP); if (pos >= 1) { pos = 1; rest = REST; } }
        dirty = true;
      }
      if (dirty) { dirty = false; slide(); draw(); }
      if (blow) { air.style.opacity = 1 - 0.55 * st; lines.draw(W, H, D, 0.5 * W - at[0] * k, 0.5 * H - at[1] * k, k, dt, blow); }
    }
    function said() {
      if (windy) { say.style.display = got().length ? 'none' : ''; return; }
      var have = got().length, s = !have ? 'Getting the rain…' : full && frames.length < 2 && !info.drift ? 'Only one radar picture so far: it moves after the next one' : info.about != null && info.about < 0.3 ? 'Hardly any rain about just now' : ''; say.textContent = s; say.style.display = s ? '' : 'none';
    }
    function load() {
      clearTimeout(soon); if (!on) return;
      if (windy) return void fetch('/api/weather/wind/map').then(function (r) { return r.json(); }).then(function (j) {
        if (!on) return; if (j.error || !(j.t || []).length) throw new Error(j.error || 'none'); skew = (j.now || Date.now()) - Date.now();
        var l = j.t.map(function (t, h) { return { t: t, h: h, path: 'wind ' + j.at + ' ' + t }; }).filter(function (f) { return f.t > j.now - 3600000; }), n = 0;
        (function more() { // a few hours at a time: a finger on the map isn't kept waiting
          if (!on) return; for (var i = 0; i < 6 && n < l.length; i++, n++) if (!made[l[n].path]) gust(j, l[n].h, l[n].path); if (n < l.length) return setTimeout(more, 15);
          frames = l; Object.keys(made).forEach(function (p) { if (p.indexOf('wind ') === 0 && !l.some(function (f) { return f.path === p; })) delete made[p]; }); full = true; dirty = true; said(); soon = setTimeout(load, 1800000);
        })();
      }).catch(function () { if (!on) return; if (!got().length && without) { end(); return without(); } if (!got().length) { say.style.display = ''; say.textContent = 'The wind can\'t be reached just now. Trying again…'; } soon = setTimeout(load, 61000); });
      // Every minute: the hub only asks for a picture when there is a new one. Nobody touched the map for a quarter of an hour: then it says so (idle), and a new one comes less often; the first touch fetches the newest.
      if (document.hidden) { soon = setTimeout(load, 5000); return; } var idle = Date.now() - touched > 900000;
      fetch('/api/weather/radar/map' + (idle ? '?idle=1' : '')).then(function (r) { return r.json(); }).then(function (j) {
        if (!on) return; if (j.error || !(j.frames || []).length) throw new Error(j.error || 'none'); skew = (j.now || Date.now()) - Date.now(); info = info || j; info.spots = j.spots; dirty = true;
        kitchen(j, got().map(function (f) { return f.path; }), function (what, o) {
          if (!on) return; if (what === 'first') { if (got().length) return; made[o.f.path] = o.pic; frames = [o.f]; info = j; source(j); dirty = true; return said(); }
          if (o.frames.length) swap(j, o); else if (!got().length) lost(); clearTimeout(soon); soon = setTimeout(load, o.bad ? 15000 : (j.soon || o.missing) && waited++ < 6 ? 1200 : 60000); if (!j.soon) waited = 0;
        });
      }).catch(function () { if (!on) return; if (!got().length) lost(); clearTimeout(soon); soon = setTimeout(load, 20000); });
    }
    // The new lot in place of the old one, all at once: the time that is on the map stays the same, so that nothing jumps.
    function swap(j, o) {
      var old = got(), a = old.length && old[0].t, end = old.length && till(old), when = full && first <= 0 && end > a ? a + (end - a) * pos : 0, same = full && old.length === o.frames.length && old.every(function (f, i) { return f.path === o.frames[i].path; });
      j.laid = o.laid; j.still = o.still; j.up = o.up; (j.spots || []).forEach(function (s) { s.heard = null; }); info = j; source(j); if (same) { dirty = true; return said(); }
      o.frames.forEach(function (f) { made[f.path] = made[f.path] || o.pics[f.path]; }); frames = o.frames; Object.keys(made).forEach(function (p) { if (!frames.some(function (f) { return f.path === p; })) delete made[p]; }); ways = o.ways; // no older ones kept: a small tablet
      full = frames.length > 1 || !!j.drift; if (when) { a = frames[0].t; end = till(frames); if (end > a) pos = Math.max(0, Math.min(1, (when - a) / (end - a))); } shown = { at: Date.now(), info: j, frames: frames, ways: ways }; dirty = true; said();
    }
    // Whose picture it is and from when; and what Rainbow says for home. Their name goes with whatever is theirs.
    function source(j) {
      var bw = box.querySelector('.rm-bow'), z = j.frames[j.frames.length - 1], theirs = j.src === 'rainbow', at = z ? hm(z.t) : '', old = z ? Math.max(0, Math.round((Date.now() + skew - z.t) / 60000)) : 0; bw.style.display = ''; if (z) at += ', ' + (old < 1 ? 'just now' : old < 60 ? old + ' min old' : Math.floor(old / 60) + ' h ' + old % 60 + ' min old');
      bw.querySelector('b').textContent = theirs ? 'Rainbow radar, ' + at : 'Hourly radar, ' + at; bw.querySelector('span').textContent = j.bow ? j.bow.charAt(0).toUpperCase() + j.bow.slice(1) : ''; bw.querySelectorAll('span')[1].textContent = j.laid ? 'Faint rain: older radar, ' + hm(j.own[j.own.length - 1].t) + (j.still ? ', not moving' : '') : j.up ? 'Strength from ' + hm(j.own[j.own.length - 1].t) + ' radar' : !theirs && full && !sure(got()) ? 'Can\'t tell yet which way it goes' : ''; if (j.slow) bw.querySelectorAll('span')[1].textContent += (bw.querySelectorAll('span')[1].textContent ? '. ' : '') + 'New every 20 min, to save free checks'; bw.querySelector('small').style.display = theirs || j.bow ? '' : 'none';
      box.querySelector('.rm-osm').firstChild.textContent = (theirs ? 'Radar: Rainbow.ai' + ((j.own || []).length ? ', RainViewer' : '') : 'Radar: RainViewer') + ' · Gauges: Weather Underground';
    }
    // Close by, a town is only on the map when it rains there: by its gauge, or when that says nothing, by the newest picture. (From far off the names stay: they say where you are.)
    function dryTown(n) {
      var s = (info && info.spots || []).filter(function (x) { return x.name === n[0]; })[0], l = got(), z = l.length && made[l[l.length - 1].path], p = spot(n[1], n[2]); if (s) return !(s.rate > 0); if (!z) return true;
      for (var y = -4; y <= 4; y += 2) for (var x = -4; x <= 4; x += 2) if (z.px[(Math.round(p[1] * z.w) + y) * z.w + Math.round(p[0] * z.w) + x] >= 18) return false; return true;
    }
    function lost() { say.style.display = ''; say.textContent = 'The rain radar can\'t be reached just now. Trying again…'; }
    function end() { on = false; if (!windy) rested(); cancelAnimationFrame(raf); clearTimeout(soon); ground.end(); if (gl) gl.end(); if (now && now.end === end) now = null; }
    ['touchstart', 'touchmove', 'pointerdown', 'mousedown'].forEach(function (e) { box.addEventListener(e, function (x) { x.stopPropagation(); var away = Date.now() - touched > 900000; touched = Date.now(); if (away && !windy && on) load(); }, { passive: true }); }); // a finger here moves the map, not the window
    play.onclick = function () { first = 0; going = !going; held = 0; if (going && pos >= 1) { pos = 0; rest = 0; } icon(); };
    bar.oninput = function () { first = 0; held = performance.now(); pos = bar.value / 1000; slid = -1; rest = 0; dirty = true; }; bar.onchange = function () { held = 0; rest = pos >= 1 ? REST : 0; };
    // From far off, closer means closer to home.
    box.querySelector('.rm-z').onclick = function (e) { var b = e.target.closest('[data-z]'), h = e.target.closest('[data-go]'); if (b) { var c = aim ? aim.k : k, up = b.getAttribute('data-z') > 0; fly(c * (up ? 2 : 0.5), up && c < near() * 0.9 ? mid.slice() : aim && aim.at); } else if (h) { if (h.getAttribute('data-go') === 'nz') fly(least(), [0.5, TALL / 2]); else fly(k > near() * 1.5 || k < near() * 0.8 ? near() : (E0 - W0) / 360 * 256 * Math.pow(2, 14), mid.slice()); } };
    var fingers = {};
    cv.onpointerdown = function (e) { aim = null; fingers[e.pointerId] = [e.offsetX, e.offsetY]; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } };
    cv.onpointermove = function (e) {
      var f = fingers[e.pointerId], ids = Object.keys(fingers); if (!f) return; var o = f.slice(), x = e.offsetX, y = e.offsetY; f[0] = x; f[1] = y;
      if (ids.length === 1) { at[0] -= (x - o[0]) / k; at[1] -= (y - o[1]) / k; return keep(); }
      var q = fingers[ids.filter(function (i) { return i !== String(e.pointerId); })[0]], a = Math.max(20, Math.hypot(o[0] - q[0], o[1] - q[1])), b = Math.max(20, Math.hypot(x - q[0], y - q[1]));
      at[0] -= (x - o[0]) / 2 / k; at[1] -= (y - o[1]) / 2 / k; zoom(b / a, (x + q[0]) / 2, (y + q[1]) / 2);
    };
    cv.onpointerup = cv.onpointercancel = function (e) { delete fingers[e.pointerId]; };
    cv.addEventListener('wheel', function (e) { e.preventDefault(); aim = null; zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
    now = { end: end, look: function () { return { pos: pos, going: going, ready: got().length, all: frames.length, full: full, k: k, at: at.slice(), least: least(), streets: st }; } };
    icon(); if (!gl && windy && without) { end(); return without(); } if (!gl) { say.textContent = 'This screen can\'t draw the rain map.'; return; }
    if (!windy && shown && Date.now() - shown.at < 3600000 && shown.frames.every(function (f) { return made[f.path]; })) { info = shown.info; frames = shown.frames; ways = shown.ways; full = true; source(info); said(); } // what it had on the last time, with how old it is; the newest comes in over it
    load(); raf = requestAnimationFrame(tick);
  }
  if (typeof document === 'undefined' && typeof WorkerGlobalScope !== 'undefined') { // this is the worker
    var queue = Promise.resolve(); self.onmessage = function (e) { var d = e.data, tell = function (what, o) { if (o && o.pics) { var p = {}; Object.keys(o.pics).forEach(function (k) { var x = o.pics[k]; if (d.have.indexOf(k) < 0) p[k] = { t: x.t, w: x.w, h: x.h, px: x.px }; }); o = Object.assign({}, o, { pics: p, ways: Object.keys(o.ways).reduce(function (a, k) { a[k] = o.ways[k]; return a; }, {}) }); } else if (o && o.pic) o = { f: o.f, pic: { t: o.pic.t, w: o.pic.w, h: o.pic.h, px: o.pic.px } }; self.postMessage({ id: d.id, what: what, o: o }); };
      queue = queue.then(function () { return cook(d.j, d.have, tell); }).catch(function () { self.postMessage({ id: d.id, what: 'no' }); }); };
    return;
  }
  window.HubRain = { mount: mount, dryAt: dryAt, fell: fell, heard: heard, even: even, shade: shade, flow: flow, beneath: beneath, gauge: gauge, field: field, wind: function (j, h, x, y) { var m = gust(j, h, 'test'); delete made.test; return blows(m, m, 0, x, y); }, spot: spot, look: function () { return now && now.look(); } };
})();
