/* The family's notes on the home screen (kept by core/notes.js): a note is as big as its words need, a finger moves it, its edge makes it
   bigger or smaller, and the words always fit inside, centred. A love note turns into a heart; that is worked out here, from the words
   alone. A note can also be a photo taken on the tablet (selfie.js), framed, with its words underneath. The first half is plain sums (tested in test/notes.test.js), the second half draws them and follows the finger. */
(function (root) {
  'use strict';

  // ---------- Is it a love note? ----------
  // "Love to get milk" isn't. Wishes ("I'd love…", "love to…") are taken out first; after that some words settle it, and softer ones (a
  // heart, "darling") count only when the note isn't about a chore.
  var WISH = /\b(?:would|wou?ld'?ve|['’]d|i['’]?d|we['’]?d|you['’]?d|they['’]?d|he['’]?d|she['’]?d)\s+(?:all\s+|both\s+|really\s+|also\s+|just\s+|so\s+)*love\b[^.!?]*|\blove\s+(?:it|to|that|this|how|when|if)\b(?!\s+the moon)/gi;
  var SURE = new RegExp([
    '\\b(?:love|luv|adore|cherish)\\s+(?:you(?!r|\\s+to\\s+(?!the\\s+moon|bits|pieces|death|infinity))|ya|u)\\b', '\\bily(?:sm)?\\b', '(?:❤|♥|💕|💖|💗|💓|💞|💘|💝|😍|🥰)\\ufe0f?\\s*(?:you|u|ya)\\b',
    '\\b(?:i|we)\\s+(?:really\\s+|so\\s+|just\\s+)*love\\s+(?:my|our)\\s+(?:\\w+\\s+)?(?:wife|husband|partner|girlfriend|boyfriend|fianc\\S+|mum|mummy|mom|dad|daddy|nana?|grandma|grandad|poppa?|girls?|boys?|kids|family|babies|baby|daughters?|sons?)\\b',
    '\\bmiss(?:ing)?\\s+(?:you|u|ya)\\b(?!\\s+(?:turn|bus|appointment))', '\\b(?:lots|heaps|tons|loads) of love\\b', '\\b(?:all|with) (?:my |our |all my )?love\\b', '(?:^|[.!?,]\\s*)love,?\\s+from\\b', '\\blove of my life\\b', '\\bmy (?:one and only|true love|soul ?mate|valentine)\\b',
    '\\bin love with\\s+(?:you|u)\\b', '\\bhappy (?:valentine\\S*|(?:wedding )?anniversary)\\b', '\\b(?:marry me|be mine|xoxo\\w*|soul ?mates?|aroha ?nui|arohanui)\\b', '\\byou(?:\\s+a|[\'’])re (?:so |the most |my |simply |just )*(?:beautiful|gorgeous|sunshine|everything|world|my heart)\\b', '\\byou (?:look|looked) (?:so |absolutely )*(?:beautiful|gorgeous)\\b'
  ].join('|'), 'i');
  var SOFT = /❤|♥|💕|💖|💗|💓|💞|💘|💝|😘|😍|🥰|💋|💌|\b(?:darling|sweetheart|sweetie|babe|my love|hugs and kisses|kisses|cuddles|gorgeous)\b/i;
  var CHORE = /\b(?:get|buy|grab|pick(?:ing)? up|bring|take|put|feed|clean|wash|tidy|empty|unload|call|ring|text|pay|book|order|return|fix|remember|remind|don['’]?t forget|need|bins?|rubbish|recycling|dishes|dishwasher|washing|laundry|milk|bread|eggs|groceries|shopping|homework|dentist|doctor|appointment|school|bus|dinner is|leftovers|sale|on special)\b/i;
  function isLove(text) {
    var t = String(text || '').replace(WISH, ' ');
    return SURE.test(t) || (SOFT.test(t) && !CHORE.test(t));
  }

  // ---------- Fitting the words ----------
  var node = typeof module !== 'undefined' && module.exports, SH = node ? require('./noteshapes') : root.HubNoteShapes, PS = node ? require('./photoshape') : root.HubPhotoShape; // the plain note is 'note', the others are in there
  // The room for a line between y = a and y = b in a W by H note: its width, the same to both sides of the middle.
  function room(kind, W, H, a, b) {
    if (kind !== 'note') {
      var m = 1, reach = SH.all[kind].reach, i, from = Math.floor(a / H * 100), to = Math.ceil(b / H * 100);
      if (from < 0 || to > 100) return 0;
      for (i = from; i <= to; i++) m = Math.min(m, reach[i]);
      return Math.max(0, 2 * m * W - 2 * Math.max(8, W * 0.045));
    }
    var pad = Math.max(12, Math.min(34, Math.min(W, H) * 0.08));
    if (a < pad * 0.7 || b > H - pad * 0.7) return 0;
    return W - 2 * (a < 44 ? Math.max(pad, 50) : pad); // the top right corner is the ×
  }
  // Break the words into exactly n lines or fewer at letter size f, or null when they don't go in. widths: each word at size 1, space: a space.
  function breakUp(widths, space, f, wide) {
    var lines = [], i = 0, k;
    for (k = 0; k < wide.length && i < widths.length; k++) {
      var w = 0, from = i;
      while (i < widths.length && w + (i > from ? space : 0) + widths[i] <= wide[k] / f) { w += (i > from ? space : 0) + widths[i]; i++; }
      if (i === from) return null;
      lines.push([from, i]);
    }
    return i < widths.length ? null : lines;
  }
  var LINE = 1.2, LEAST = 15; // smaller letters than this can't be read from across the room
  // The biggest letters that let the words in: { f, lines: [[from, to]], top, by }. by: the small line under them ("Mum · 5 min ago"), width at size 1.
  function tryAt(widths, space, by, kind, W, H, f) {
    var bf = by ? Math.max(12, Math.min(19, f * 0.5)) : 0, bh = by ? bf * 1.5 : 0, lh = f * LINE, max = Math.min(widths.length, Math.floor((H - bh) / lh)), n, c, k;
    var mids = kind === 'note' ? [0.5] : [0, 0.03, -0.03, 0.06, -0.06, 0.09, -0.09].map(function (v) { return SH.all[kind].mid + v; });
    for (n = 1; n <= max; n++) for (c = 0; c < mids.length; c++) {
      var top = H * mids[c] - (n * lh + bh) / 2, wide = [];
      if (by && by * bf > room(kind, W, H, top + n * lh, top + n * lh + bh)) continue;
      for (k = 0; k < n; k++) wide.push(room(kind, W, H, top + k * lh, top + (k + 1) * lh));
      var l = breakUp(widths, space, f, wide); if (!l || l.length !== n) continue;
      // Lines of about the same length look better than a last line of one word: as narrow as they go without another line.
      for (var s = 0.6; s < 1; s += 0.05) { var e = breakUp(widths, space, f, wide.map(function (v) { return v * s; })); if (e && e.length === n) { l = e; break; } }
      return { f: f, lines: l, top: top, lh: lh, bf: bf, bh: bh };
    }
    return null;
  }
  function fit(m, kind, W, H, least) {
    var f = Math.min(150, H * 0.34), r;
    for (; f >= (least || 7); f *= 0.95) if ((r = tryAt(m.widths, m.space, m.by, kind, W, H, f))) return r;
    return null;
  }
  // The smallest note that shows its words in letters of size f; the whole board when it takes more than that.
  function size(m, kind, board, f) {
    var q = kind === 'note' ? 0 : SH.all[kind].ratio;
    for (var w = q ? 210 : 230; ; w *= 1.05) {
      var h = q ? w / q : Math.max(130, w / 1.55), full = false;
      if (q) { if (w >= board.w || h >= board.h) { full = true; w = Math.min(board.w, board.h * q); h = w / q; } }
      else { full = w >= board.w; w = Math.min(w, board.w); h = Math.min(h, board.h); }
      if (full || tryAt(m.widths, m.space, m.by, kind, w, h, f)) return { w: w, h: h, full: full };
    }
  }
  // A photo note W wide: the picture as wide as the frame lets it, the words under it, and all of it as high as that makes it. No higher than
  // max: then the picture loses its top and bottom. The same answer as fit(), with h (the note's height) and pic (where the picture goes).
  // look: a shape the photo is in (photoshape.js). It fills the width, and the words lie on a band (cap) over its foot; too high, and the shape gets smaller.
  function photoFit(m, ratio, W, max, look) {
    var o = SH.all[look], pad = o ? 0 : Math.max(8, Math.min(16, W * 0.03)), iw = W - 2 * pad, tw = W - 2 * (o ? 18 : Math.max(14, pad)), f, i, wide = m.widths.map(function () { return tw; }), lines = [];
    // Three lines at most if letters that can be read from across the room allow it; smaller still only when a long word doesn't go in.
    for (f = Math.max(15, Math.min(o ? 34 : 44, W * (o ? 0.07 : 0.075))); m.widths.length && f > 5; f *= 0.95) { lines = breakUp(m.widths, m.space, f, wide) || []; if (lines.length && (lines.length <= 3 || f <= LEAST)) break; }
    if (lines.length > 1) for (i = 0.6; i < 1; i += 0.05) { var e = breakUp(m.widths, m.space, f, wide.map(function () { return tw * i; })); if (e && e.length === lines.length) { lines = e; break; } }
    var bf = Math.min(Math.max(12, Math.min(18, f * 0.55)), m.by ? tw / m.by : 18), bh = bf * 1.5, lh = f * LINE, text = lines.length * lh + bh;
    if (o) {
      var most = m.by * bf, under = text + 11, up = 1 - PS.foot(look), hs = Math.max(50, Math.min(W / o.ratio, ((max || 1e9) - under) / up)), sw = hs * o.ratio;
      lines.forEach(function (l) { var x = (l[1] - l[0] - 1) * m.space, j; for (j = l[0]; j < l[1]; j++) x += m.widths[j]; most = Math.max(most, x * f); });
      var cw = Math.min(W, most + 56);
      return { f: f, lines: lines, top: hs * up + 6, lh: lh, bf: bf, bh: bh, h: Math.max(hs, hs * up + under), pic: { x: (W - sw) / 2, y: 0, w: sw, h: hs }, cap: { x: (W - cw) / 2, y: hs * up, w: cw, h: under }, cut: hs < W / o.ratio - 0.5 };
    }
    var gap = Math.max(5, pad * 0.7), full = iw / ratio, ph = Math.max(60, Math.min(full, (max || 1e9) - pad - gap - text - pad * 0.6));
    return { f: f, lines: lines, top: pad + ph + gap, lh: lh, bf: bf, bh: bh, h: pad + ph + gap + text + pad * 0.6, pic: { x: pad, y: pad, w: iw, h: ph }, cut: ph < full - 0.5 };
  }
  // The nearest size to W that shows the whole picture and all the words on this board.
  function photoSize(m, ratio, board, W, look) {
    var w = Math.max(150, Math.min(board.w, W)), v, r;
    for (v = w; v >= 150; v *= 0.98) { r = photoFit(m, ratio, v, 0, look); if (r.h <= board.h) return { w: v, h: r.h }; }
    for (v = w; v <= board.w; v *= 1.04) { r = photoFit(m, ratio, v, 0, look); if (r.h <= board.h) return { w: v, h: r.h }; } // a lot of words: wider, so that they take less height
    for (v = w; ; v = Math.min(board.w, v * 1.04)) { r = photoFit(m, ratio, v, board.h, look); if (r.h <= board.h || v === board.w) return { w: v, h: r.h }; }
  }
  // Where a note goes by itself: the place nearest to its start that covers nothing, or else the one that covers least. taken: [{ left, top, right, bottom, weight }].
  function spot(w, h, board, taken, start) {
    var best = null, x, y, i, X = Math.max(0, board.w - w), Y = Math.max(0, board.h - h), nx = Math.max(1, Math.ceil(X / 22)), ny = Math.max(1, Math.ceil(Y / 22));
    for (i = 0; i <= nx; i++) for (var j = 0; j <= ny; j++) {
      x = X * i / nx; y = Y * j / ny;
      var over = 0; taken.forEach(function (t) { var a = Math.min(x + w + 8, t.right) - Math.max(x - 8, t.left), b = Math.min(y + h + 8, t.bottom) - Math.max(y - 8, t.top); if (a > 0 && b > 0) over += a * b * (t.weight || 1); });
      var d = Math.abs(x - start.x) + Math.abs(y - start.y);
      if (!best || over < best.over || (over === best.over && d < best.d)) best = { x: x, y: y, over: over, d: d };
      if (!X) break;
    }
    return best;
  }
  var sums = { isLove: isLove, fit: fit, size: size, spot: spot, room: room, photoFit: photoFit, photoSize: photoSize };
  if (typeof module !== 'undefined' && module.exports) { module.exports = sums; return; }

  // ---------- On the screen ----------
  var U = root.HubUI, S = U.state, $ = U.$, esc = U.esc, layer = $('noteLayer'), row = $('homeNotes'), hold = null, noClick = 0, key = '', last = {};
  var pen = document.createElement('canvas').getContext('2d'), known = {}, penFont = '';
  function wide(t) {
    if (!penFont) { penFont = '600 100px ' + getComputedStyle(document.body).fontFamily; pen.font = penFont; }
    if (!(t in known)) known[t] = pen.measureText(t).width / 100 * 1.02;
    return known[t];
  }
  // A word too long for any line (a web address) is cut into pieces.
  function words(text) {
    var out = [];
    String(text).split(/\s+/).filter(Boolean).forEach(function (w) { var c = Array.from(w); if (c.length <= 18) return out.push({ t: w }); for (var i = 0; i < c.length; i += 14) out.push({ t: c.slice(i, i + 14).join('') }); });
    return out.map(function (w) { return w.t; });
  }
  function byline(n) { return (n.from ? n.from + ' · ' : '') + U.ago(n.at); }
  function measure(n) { var ws = words(n.text); return { words: ws, widths: ws.map(wide), space: wide('n n') - 2 * wide('n'), by: wide(byline(n)), said: byline(n) }; }
  function kindOf(n) { return n.photo ? 'photo' : SH.of(n.look) || (isLove(n.text) ? 'heart' : 'note'); }
  function photoIn(n) { return n.photo ? SH.all[n.look] : null; } // the shape a photo is in, if it is
  function board() { return { w: layer.clientWidth, h: layer.clientHeight }; }
  function shown() { return (S.notes || []).slice(0, 6); }

  // Its size on this screen: the one it was given by hand (more if new words need it), or the one its words need.
  function sizeOf(n, m, b, f) {
    var kind = kindOf(n);
    if (n.photo) return photoSize(m, n.ratio, b, n.size ? n.size.w / 100 * b.w : f * (9 + Math.min(5, m.words.length / 8)), n.look);
    if (!n.size) return size(m, kind, b, f);
    var w = Math.min(b.w, Math.max(100, n.size.w / 100 * b.w)), h = Math.min(b.h, Math.max(76, n.size.h / 100 * b.h)), i;
    for (i = 0; i < 60; i++) {
      if (kind !== 'note') { w = Math.min(w, h * SH.all[kind].ratio); h = w / SH.all[kind].ratio; }
      if (fit(m, kind, w, h, LEAST)) break;
      w = Math.min(b.w, w * 1.06); h = Math.min(b.h, h * 1.06);
    }
    return { w: w, h: h };
  }
  function lay(n, m, w, h, least) { return n.photo ? photoFit(m, n.ratio, w, h, n.look) : fit(m, kindOf(n), w, h, least); }
  // The pictures themselves are kept between redraws (every minute, for "5 min ago"), so they don't blink; one whose note is gone is let go.
  var pics = {};
  function hang(box) {
    Array.prototype.forEach.call(box.querySelectorAll('.note-pic'), function (e) {
      var name = e.getAttribute('data-pic'), i = pics[name], n = shown().filter(function (x) { return x.photo === name; })[0];
      if (!i) { i = pics[name] = new Image(); i.alt = ''; i.draggable = false; i.src = '/notephoto/' + name; i.onerror = function () { delete pics[name]; key = ''; }; }
      if (!n || !photoIn(n)) return e.appendChild(i);
      var c = document.createElement('canvas'), go = function () { if (c.isConnected) PS.paint(c, i, n.look, n.ratio, n.heads, e.clientWidth, e.clientHeight); }; e.appendChild(c);
      if (i.complete && i.naturalWidth) go(); else i.addEventListener('load', go, { once: true });
    });
    Object.keys(pics).forEach(function (k) { if (!shown().some(function (n) { return n.photo === k; })) { pics[k].onerror = null; pics[k].removeAttribute('src'); delete pics[k]; } });
  }
  function boxStyle(p) { return 'left:' + p.x.toFixed(1) + 'px;top:' + p.y.toFixed(1) + 'px;width:' + p.w.toFixed(1) + 'px;height:' + p.h.toFixed(1) + 'px'; }
  // The × and the mark to pull sit on the shape's own edge: p, shares of the shape, which is all of the note, or in a photo note the part with the photo.
  function onEdge(p, r, s) { var b = r && r.cap ? r.pic : { x: 0, y: 0, w: s.w, h: s.h }; return 'left:' + (b.x + p[0] * b.w).toFixed(1) + 'px;top:' + (b.y + p[1] * b.h).toFixed(1) + 'px'; }
  function gripAt(r) { return 'left:' + (r.cap.x + r.cap.w - 4).toFixed(1) + 'px;top:' + (r.cap.y + r.cap.h - 4).toFixed(1) + 'px'; } // in a photo note at the corner of its words
  // While it is being made bigger or smaller, its parts go along.
  function reshape(el, n, m, r, s) {
    el.querySelector('.note-t').innerHTML = linesHtml(m, r); if (!r.pic) return;
    var o = photoIn(n), set = function (q, css) { var e = el.querySelector(q); if (e) e.style.cssText = css; };
    set('.note-pic', boxStyle(r.pic)); if (o) { set('.nh', boxStyle(r.pic)); set('.note-cap', boxStyle(r.cap) + ';--nc:' + o.colours[0]); set('.note-x', onEdge(o.x, r, s)); set('.note-grip', gripAt(r)); }
  }
  function linesHtml(m, r) {
    if (!r) return '';
    return r.lines.map(function (l, i) { return '<div class="note-l" style="top:' + (r.top + i * r.lh).toFixed(1) + 'px;font-size:' + r.f.toFixed(1) + 'px;line-height:' + r.lh.toFixed(1) + 'px">' + esc(m.words.slice(l[0], l[1]).join(' ')) + '</div>'; }).join('') +
      '<div class="note-l note-by" style="top:' + (r.top + r.lines.length * r.lh).toFixed(1) + 'px;font-size:' + r.bf.toFixed(1) + 'px;line-height:' + r.bh.toFixed(1) + 'px">' + esc(m.said) + '</div>';
  }
  function shapeHtml(id, o, r) { // r: a photo is in it, so only its edge is drawn
    var c = o.colours;
    if (r) return '<svg class="nh" viewBox="' + o.box + '" aria-hidden="true" style="' + boxStyle(r.pic) + '"><path class="nh-in" d="' + o.d + '" fill="transparent"/><path class="nh-line" d="' + o.d + '" stroke="' + c[0] + '"/><path class="nh-edge" d="' + o.d + '"/></svg><u class="note-cap" style="' + boxStyle(r.cap) + ';--nc:' + c[0] + '"></u>';
    return '<svg class="nh" viewBox="' + o.box + '" aria-hidden="true"><defs><radialGradient id="nh' + esc(id) + '" cx=".3" cy=".2" r=".95"><stop offset="0" stop-color="' + c[0] + '" stop-opacity=".45"/><stop offset=".42" stop-color="' + c[1] + '" stop-opacity="0"/><stop offset="1" stop-color="' + c[2] + '"/></radialGradient></defs>' +
      '<path class="nh-in" d="' + o.d + '" fill="' + c[1] + '"/><path d="' + o.d + '" fill="url(#nh' + esc(id) + ')"/><path class="nh-line" d="' + o.d + '" stroke="' + c[0] + '"/><path class="nh-edge" d="' + o.d + '"/></svg>';
  }
  function noteHtml(n, m, r, s) {
    var o = n.photo ? photoIn(n) : SH.all[kindOf(n)], at = function (p) { return o ? ' style="' + (n.photo ? onEdge(p, r, s) : 'left:' + (p[0] * 100).toFixed(1) + '%;top:' + (p[1] * 100).toFixed(1) + '%') + '"' : ''; }, pic = n.photo ? '<div class="note-pic" data-pic="' + esc(n.photo) + '" style="' + boxStyle(r.pic) + '"></div>' : '';
    return '<div class="note ' + (o ? 'shape s-' + o.id : 'plain') + (n.photo ? ' framed' : '') + '" data-note="' + esc(n.id) + '" role="group" aria-label="' + esc((n.photo ? 'Photo. ' : '') + n.text) + '" style="width:' + s.w.toFixed(1) + 'px;height:' + s.h.toFixed(1) + 'px">' + (o ? (n.photo ? pic + shapeHtml(n.id, o, r) : shapeHtml(n.id, o)) : '<u class="nface"></u>' + pic) +
      '<div class="note-t">' + linesHtml(m, r) + '</div><svg class="note-grip"' + (o && n.photo ? ' style="' + gripAt(r) + '"' : at(o && o.pull)) + ' viewBox="0 0 20 20" aria-hidden="true"><path d="M18 6L6 18M18 12L12 18"/></svg><button class="note-x"' + at(o && o.x) + ' data-note-x="' + esc(n.id) + '" aria-label="' + (n.photo ? 'Take it down and delete the photo' : 'Take it down') + '">×</button></div>';
  }
  function put(el, x, y, s) { el.style.left = x.toFixed(1) + 'px'; el.style.top = y.toFixed(1) + 'px'; el.style.width = s.w.toFixed(1) + 'px'; el.style.height = s.h.toFixed(1) + 'px'; }
  // What notes that find their own place keep clear of.
  function things() {
    var a = layer.getBoundingClientRect(), out = [];
    [['#placedWidgets > *', 4], ['#homeWidgets > *', 4], ['#homeNotes .note-add', 4], ['#time', 1.5], ['#date', 1.5], ['#homeScenes button', 3], ['.home-right > .card:not(.hidden), .home-low .card:not(.hidden)', 1]].forEach(function (q) {
      Array.prototype.forEach.call(document.querySelectorAll('#pg-home ' + q[0]), function (e) { var r = e.getBoundingClientRect(); if (r.width && r.height) out.push({ left: Math.round(r.left - a.left), top: Math.round(r.top - a.top), right: Math.round(r.right - a.left), bottom: Math.round(r.bottom - a.top), weight: q[1] }); });
    });
    var c = U.corner && U.corner(); if (c) out.push({ left: Math.round(c.left - a.left), top: Math.round(c.top - a.top), right: Math.round(c.right - a.left), bottom: Math.round(c.bottom - a.top), weight: 4 }); // Settings and the volume
    return out;
  }
  function draw() {
    if (hold || !layer) return; // never redrawn under a finger
    var list = shown(), add = '<button class="note-add" data-note-add>+ Note</button>';
    if (!U.wFree()) { // a narrow screen: in a row, each as big as it needs
      if (layer.firstChild) layer.innerHTML = ''; key = '';
      var b1 = { w: Math.min(300, window.innerWidth - 40), h: 300 };
      return void (U.put(row, list.map(function (n) { var m = measure(n); if (n.photo) { var q = photoFit(m, n.ratio, Math.min(240, b1.w), 0, n.look); return noteHtml(n, m, q, { w: Math.min(240, b1.w), h: q.h }); } var kind = kindOf(n), s = size(m, kind, b1, 21), r = fit(m, kind, s.w, s.h, 13); while (!r && s.h < 900) { s.h *= 1.1; if (kind !== 'note') s.w *= 1.1; r = fit(m, kind, s.w, s.h, 13); } return noteHtml(n, m, r, s); }).join('') + add) && hang(row));
    }
    U.put(row, add);
    var b = board(); if (!b.w || S.page !== 'home') return;
    var solid = list.length ? things() : [], k = JSON.stringify([list, list.map(byline), b, solid]);
    if (k === key && layer.childElementCount === list.length) return;
    key = k; last = {};
    var out = list.map(function (n) { return { n: n, m: measure(n) }; }), taken = solid.slice();
    var block = function (o) { taken.push({ left: o.x, top: o.y, right: o.x + o.s.w, bottom: o.y + o.s.h, weight: 5 }); };
    out.forEach(function (o) { if (o.n.pos) { o.f = o.n.f || 40; o.s = sizeOf(o.n, o.m, b, o.f); o.x = o.n.pos.x / 100 * (b.w - o.s.w); o.y = o.n.pos.y / 100 * (b.h - o.s.h); block(o); } });
    // The others, oldest first so that a new one doesn't push them about: big letters if that covers nothing, else smaller ones, else over something (it can be dragged away, or pulled smaller).
    var date = $('date').getBoundingClientRect(), a = layer.getBoundingClientRect(), start = { x: Math.max(0, date.left - a.left), y: Math.max(0, date.bottom - a.top + 14) };
    out.slice().reverse().forEach(function (o) {
      if (o.n.pos) return;
      var p = null, tries = [40, 34, 28, 24], i;
      for (i = 0; i < tries.length; i++) { o.f = tries[i]; o.s = sizeOf(o.n, o.m, b, o.f); p = spot(o.s.w, o.s.h, b, taken, start); if (!p.over) break; }
      if (p.over) { o.f = 30; o.s = sizeOf(o.n, o.m, b, o.f); p = spot(o.s.w, o.s.h, b, taken, start); }
      o.x = p.x; o.y = p.y; block(o);
    });
    // The one touched last lies on top.
    out.sort(function (x, y) { return (x.n.top || x.n.at) - (y.n.top || y.n.at); });
    layer.innerHTML = out.map(function (o) { return noteHtml(o.n, o.m, lay(o.n, o.m, o.s.w, o.s.h), o.s); }).join(''); hang(layer);
    out.forEach(function (o, i) { put(layer.children[i], o.x, o.y, o.s); last[o.n.id] = { x: o.x, y: o.y, w: o.s.w, h: o.s.h, f: o.f }; });
  }
  function got(j) { S.notes = j.notes; draw(); }
  function oops(e) { key = ''; draw(); U.toast(e.message, true); }
  function share(p, b) { var f = function (v, free) { return free > 1 ? Math.round(Math.max(0, Math.min(1, v / free)) * 10000) / 100 : 0; }; return { x: f(p.x, b.w - p.w), y: f(p.y, b.h - p.h) }; }
  // Kept by the hub, as a share of the screen: the same place on a screen of another size, and never off the edge.
  function keep(id, sized) {
    var b = board(), places = shown().map(function (n) {
      var p = last[n.id]; if (!p || (n.id !== id && n.pos)) return null;
      var o = { id: n.id, pos: share(p, b), f: p.f }; if (n.id === id) o.top = true; // the others stay where they are too, instead of filling the gap
      if (n.id === id && sized) o.size = { w: Math.round(p.w / b.w * 10000) / 100, h: Math.round(p.h / b.h * 10000) / 100 };
      return o;
    }).filter(Boolean);
    (S.notes || []).forEach(function (n) { places.forEach(function (p) { if (p.id === n.id) { n.pos = p.pos; n.f = p.f; if (p.size) n.size = p.size; if (p.top) n.top = Date.now(); } }); });
    U.api('POST', '/api/notes/change', { places: places }).then(got, oops);
  }

  // Which edges a finger is on: within about a finger's width of the outline. A shape has its own (drawn, unseen) edge.
  function edges(el, x, y) {
    var r = el.getBoundingClientRect(), e = Math.min(30, r.width / 5, r.height / 4);
    return { l: x < r.left + e, r: x > r.right - e, t: y < r.top + e, b: y > r.bottom - e };
  }
  function onCorner(ev) { var c = ev.target.closest('.note-cap'), r = c && c.getBoundingClientRect(); return !!r && ev.clientX > r.right - 40 && ev.clientY > r.bottom - 34; }
  function down(ev) {
    if (hold || ev.button > 0 || ev.isPrimary === false) return;
    var el = ev.target.closest('.note'); if (!el || ev.target.closest('.note-x')) return;
    var id = el.getAttribute('data-note'), n = shown().filter(function (x) { return x.id === id; })[0], p = last[id]; if (!n || !p) return;
    var kind = kindOf(n), shaped = kind !== 'note', e = edges(el, ev.clientX, ev.clientY), pull = shaped && (!n.photo || photoIn(n)) ? !!ev.target.closest('.nh-edge, .note-grip') || onCorner(ev) : e.l || e.r || e.t || e.b, m = measure(n), f0 = lay(n, m, p.w, p.h);
    hold = { id: id, pid: ev.pointerId, el: el, n: n, m: m, kind: kind, shaped: shaped, e: e, pull: pull, x: ev.clientX, y: ev.clientY, p: { x: p.x, y: p.y, w: p.w, h: p.h, f: p.f }, b: board(), box: layer.getBoundingClientRect(), least: Math.min(LEAST, f0 ? f0.f * 0.99 : LEAST) };
    el.classList.add(pull ? 'pull' : 'held');
    try { el.setPointerCapture(ev.pointerId); } catch (x) {}
  }
  function move(ev) {
    var h = hold; if (!h || ev.pointerId !== h.pid) return;
    var dx = ev.clientX - h.x, dy = ev.clientY - h.y, p = h.p, b = h.b, q;
    if (!h.went && Math.abs(dx) < 9 && Math.abs(dy) < 9) return; // still a tap
    if (!h.went) { h.went = true; h.el.classList.add('drag'); layer.appendChild(h.el); try { h.el.setPointerCapture(h.pid); } catch (x) {} }
    ev.preventDefault();
    if (!h.pull) q = { x: p.x + dx, y: p.y + dy, w: p.w, h: p.h };
    else if (h.shaped) { // keeps its shape: it grows away from the side across from the finger
      var fx = h.x - h.box.left, fy = h.y - h.box.top, ox = 2 * p.x + p.w - fx, oy = 2 * p.y + p.h - fy, vx = fx - ox, vy = fy - oy;
      var k = Math.max(0.05, ((ev.clientX - h.box.left - ox) * vx + (ev.clientY - h.box.top - oy) * vy) / Math.max(1, vx * vx + vy * vy));
      k = Math.min(Math.max(k, 100 / p.w), b.w / p.w, b.h / p.h);
      if (h.n.photo) { var z = photoSize(h.m, h.n.ratio, b, p.w * k, h.n.look); q = { x: ox - (ox - p.x) * z.w / p.w, y: oy - (oy - p.y) * z.h / p.h, w: z.w, h: z.h }; } // the words take their own room under it
      else q = { x: ox - (ox - p.x) * k, y: oy - (oy - p.y) * k, w: p.w * k, h: p.h * k };
    } else {
      var L = h.e.l ? Math.max(0, Math.min(p.x + p.w - 110, p.x + dx)) : p.x, R = h.e.r ? Math.min(b.w, Math.max(p.x + 110, p.x + p.w + dx)) : p.x + p.w, T = h.e.t ? Math.max(0, Math.min(p.y + p.h - 80, p.y + dy)) : p.y, B = h.e.b ? Math.min(b.h, Math.max(p.y + 80, p.y + p.h + dy)) : p.y + p.h;
      q = { x: L, y: T, w: R - L, h: B - T };
    }
    if (h.pull) { var r = lay(h.n, h.m, q.w, q.h, h.least); if (!r) return; reshape(h.el, h.n, h.m, r, q); h.sized = true; } // no smaller than its words can be read
    q.x = Math.max(0, Math.min(b.w - q.w, q.x)); q.y = Math.max(0, Math.min(b.h - q.h, q.y));
    put(h.el, q.x, q.y, q); q.f = p.f; last[h.id] = q;
  }
  function up(ev) {
    var h = hold; if (!h || ev.pointerId !== h.pid) return;
    hold = null; h.el.classList.remove('pull', 'held', 'drag'); key = '';
    if (!h.went) { if (ev.type === 'pointercancel') draw(); return; } // a tap: the click that follows opens it
    noClick = Date.now() + 400;
    if (ev.type === 'pointercancel') { last[h.id] = h.p; return draw(); }
    keep(h.id, h.sized);
  }
  layer.addEventListener('pointerdown', down); document.addEventListener('pointermove', move, { passive: false }); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  layer.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); // the page, the menus and the apps must not swipe along
  layer.addEventListener('touchmove', function (e) { if (hold) e.preventDefault(); }, { passive: false }); layer.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // Write a note, or change one: the words, who it's from and its shape: a love note is a heart by itself, until one is picked. On the tablet
  // it can have a photo, taken here and now; then it is a framed photo, or one in a shape with everybody's head in it.
  function write(n) {
    var old = $('noteDlg'); if (old) old.leave();
    var d = document.createElement('div'), pick = n && SH.of(n.look) || '', refit = false, shot = null, quiet = 0, busy = false, src = null, heads = null, looking = null; d.id = 'noteDlg'; d.className = 'rv-menu';
    d.innerHTML = '<div class="card"><h3>' + (n ? 'Change the note' : 'Leave a note') + '</h3>' +
      '<div class="note-shot"><canvas role="img" aria-label="The photo"></canvas>' + (HubSelfie.can() ? '<div class="note-shot-do"><button class="btn" data-note-cam>Take another</button><button class="btn" data-note-nopic>Leave the photo out</button></div>' : '') + '</div>' +
      (HubSelfie.can() ? '<button class="btn note-cam" data-note-cam><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5h3.4L9 5h6l1.6 2.5H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/></svg>Add a photo</button>' : '') +
      '<textarea id="noteText" rows="4" maxlength="600"></textarea>' +
      '<input id="noteFrom" maxlength="30" placeholder="From (optional)" autocomplete="off"><div class="sub note-gone">The × on the note deletes the photo too.</div>' +
      '<div class="note-looks">' + ['note'].concat(SH.ids).map(function (id) { var o = SH.all[id]; return '<button data-note-look="' + id + '">' + (o ? '<svg viewBox="' + o.box + '"><path d="' + o.d + '" fill="' + o.colours[1] + '" stroke="' + o.colours[0] + '"/></svg>' : '<i></i>') + '<span>' + (o ? o.name : 'Note') + '</span></button>'; }).join('') + '</div>' +
      (n && n.size && !n.photo ? '<button class="btn" data-note-refit>Size it to the words again</button>' : '') +
      '<div class="row"><button class="btn primary" data-note-save>' + (n ? 'Save' : 'Put it up') + '</button> ' + (n ? '<button class="btn danger" data-note-down>' + (n.photo ? 'Delete note and photo' : 'Take it down') + '</button> ' : '') + '<button class="btn" data-note-cancel>Cancel</button></div></div>';
    document.body.appendChild(d);
    var box = $('noteText'), from = $('noteFrom'), pic = d.querySelector('.note-shot canvas');
    if (n) { box.value = n.text; from.value = n.from || ''; } else setTimeout(function () { if (!S.selfie) box.focus(); }, 50);
    var hasPhoto = function () { return !!shot || !!(n && n.photo); };
    var mark = function () { var now = pick || (!hasPhoto() && isLove(box.value) ? 'heart' : 'note'); Array.prototype.forEach.call(d.querySelectorAll('[data-note-look]'), function (e) { e.classList.toggle('sel', e.getAttribute('data-note-look') === now); }); };
    // How it will look: the whole photo, or the shape with the heads in it. They are looked for as soon as there is a photo, so that a shape fits at a tap.
    var preview = function () {
      if (!src) return; var o = SH.all[pick], q = shot ? shot.ratio : n.ratio, r = o ? o.ratio : q, w = Math.min(300, 250 * r);
      pic.style.width = w + 'px'; pic.style.height = w / r + 'px'; PS.paint(pic, src, pick, q, heads, w, w / r);
    };
    var seek = function (from, known) {
      src = from; heads = known || null; preview(); if (known) return (looking = null);
      var mine = looking = PS.find(from).then(function (l) { if (looking !== mine) return; heads = l; looking = null; preview(); }); 
    };
    // A photo that isn't up on the wall yet lives only here, and goes with this window; left standing for five minutes, the window closes by itself.
    var use = function (x) {
      if (shot) URL.revokeObjectURL(shot.url); shot = x; S.selfieKept = !!x; src = null; looking = null; heads = null;
      var has = hasPhoto(); d.classList.toggle('with-photo', has); d.classList.toggle('new-photo', !!x); d.querySelector('[data-note-look=note] span').textContent = has ? 'Whole' : 'Note';
      if (x) seek(x.canvas); else if (has) { var i = new Image(); i.onload = function () { if (!shot && d.isConnected) seek(i, n.heads); }; i.src = '/notephoto/' + n.photo; }
      box.placeholder = has ? 'Say something with it (optional)' : 'Gone to netball, back at 5'; box.rows = has ? 2 : 4; mark();
    };
    var watch = setInterval(function () { if (shot && !S.selfie && !busy && Date.now() - quiet > 300000) { d.leave(); U.toast('The photo wasn\'t put up, so it\'s gone.'); } }, 5000);
    d.leave = function () { clearInterval(watch); use(null); d.remove(); };
    ['pointerdown', 'keydown', 'input'].forEach(function (k) { d.addEventListener(k, function () { quiet = Date.now(); }, true); });
    box.addEventListener('input', mark); use(null);
    d.addEventListener('click', function (e) {
      var b;
      if ((e.target === d && !shot) || e.target.closest('[data-note-cancel]')) return d.leave(); // (a tap beside the window doesn't throw a photo away)
      if (e.target.closest('[data-note-cam]')) { box.blur(); from.blur(); PS.warm(); return HubSelfie.take(function (x) { if (!d.isConnected) return URL.revokeObjectURL(x.url); quiet = Date.now(); use(x); }); }
      if (e.target.closest('[data-note-nopic]')) return use(null);
      if ((b = e.target.closest('[data-note-look]'))) { pick = b.getAttribute('data-note-look'); mark(); return preview(); }
      if ((b = e.target.closest('[data-note-refit]'))) { refit = true; return b.remove(); }
      if (e.target.closest('[data-note-down]')) { d.leave(); return takeDown(n.id); }
      if (!e.target.closest('[data-note-save]') || busy) return;
      var body = { text: box.value, from: from.value, look: pick }; if (n) { body.id = n.id; if (refit) body.size = null; }
      busy = true; (looking || Promise.resolve()).then(function () { if (hasPhoto() && heads) body.heads = heads; return shot ? sendPhoto(body, shot) : U.api('POST', n ? '/api/notes/change' : '/api/notes', body); }).then(function (j) {
        got(j); d.leave();
        var told = false; try { told = localStorage.getItem('hubNoteTip'); localStorage.setItem('hubNoteTip', '1'); } catch (x) {}
        if (!told && U.wFree()) U.toast('Drag the note to move it, pull its edge to resize it, tap it to change it.');
      }, function (x) { busy = false; U.toast(x.message, true); });
    });
  }
  function sendPhoto(body, shot) {
    body.ratio = Math.round(shot.ratio * 1000) / 1000;
    return fetch('/api/notes/photo', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Note': encodeURIComponent(JSON.stringify(body)) }, body: shot.blob })
      .then(function (r) { return r.json(); }, function () { throw new Error('The hub didn\'t answer. Try again.'); }).then(function (j) { if (!j.ok) throw new Error(j.error || 'That didn\'t work'); return j; });
  }
  function takeDown(id) { var had = shown().some(function (n) { return n.id === id && n.photo; }); return U.api('POST', '/api/notes/remove', { id: id }).then(function (j) { got(j); if (had) U.toast('Note closed and its photo deleted.'); }, oops); }
  document.addEventListener('click', function (e) {
    var b;
    if (e.target.closest('[data-note-add]')) return write();
    if ((b = e.target.closest('[data-note-x]'))) return void takeDown(b.getAttribute('data-note-x'));
    if ((b = e.target.closest('.note[data-note]')) && Date.now() > noClick) { var n = shown().filter(function (x) { return x.id === b.getAttribute('data-note'); })[0]; if (n) write(n); }
  });
  root.HubNotes = { draw: draw };
  draw();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { known = {}; penFont = ''; key = ''; draw(); });
})(typeof window !== 'undefined' ? window : globalThis);
