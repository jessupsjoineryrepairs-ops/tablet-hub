/* The family's notes on the home screen (kept by core/notes.js): a note is as big as its words need, a finger moves it, its edge makes it
   bigger or smaller, and the words always fit inside, centred. A love note turns into a red heart; that is worked out here, from the words
   alone. The first half is plain sums (tested in test/notes.test.js), the second half draws them and follows the finger. */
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
  // The heart, in a box from 1,-1 to 99,96: two half circles on top, two curves down to the point.
  var HEART = 'M50 94C20 70 3 52 3 30A24 24 0 0 1 50 20A24 24 0 0 1 97 30C97 52 80 70 50 94Z', HB = { x: 1, y: -1, w: 98, h: 97 };
  // How far the heart reaches to each side of its middle, at every hundredth of its height (0 above the dip, where the middle is open).
  var REACH = (function () {
    var out = [], i, y, r = 24.03;
    for (i = 0; i <= 100; i++) {
      y = HB.y + HB.h * i / 100;
      if (y < 21 || y > 94) { out.push(0); continue; }
      if (y <= 30) { out.push((50 - (26.5 - Math.sqrt(Math.max(0, r * r - (y - 25) * (y - 25))))) / HB.w); continue; }
      var a = 0, b = 1, t, k; // along the curve from the point (0) up to the side (1): y falls all the way
      for (k = 0; k < 24; k++) { t = (a + b) / 2; if (94 * (1 - t) * (1 - t) * (1 - t) + 210 * t * (1 - t) * (1 - t) + 156 * t * t * (1 - t) + 30 * t * t * t > y) a = t; else b = t; }
      t = (a + b) / 2; out.push((50 - (50 * (1 - t) * (1 - t) * (1 - t) + 60 * t * (1 - t) * (1 - t) + 9 * t * t * (1 - t) + 3 * t * t * t)) / HB.w);
    }
    return out;
  })();
  // The room for a line between y = a and y = b in a W by H note: its width, the same to both sides of the middle.
  function room(kind, W, H, a, b) {
    if (kind === 'heart') {
      var m = 1, i, from = Math.floor(a / H * 100), to = Math.ceil(b / H * 100);
      if (from < 0 || to > 100) return 0;
      for (i = from; i <= to; i++) m = Math.min(m, REACH[i]);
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
  var LINE = 1.2;
  // The biggest letters that let the words in: { f, lines: [[from, to]], top, by }. by: the small line under them ("Mum · 5 min ago"), width at size 1.
  function tryAt(widths, space, by, kind, W, H, f) {
    var bf = by ? Math.max(12, Math.min(19, f * 0.5)) : 0, bh = by ? bf * 1.5 : 0, lh = f * LINE, max = Math.min(widths.length, Math.floor((H - bh) / lh)), n, c, k;
    var mids = kind === 'heart' ? [0.47, 0.44, 0.5, 0.41, 0.53] : [0.5];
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
    for (var w = kind === 'heart' ? 210 : 230; ; w *= 1.05) {
      var h = kind === 'heart' ? w * HB.h / HB.w : Math.max(130, w / 1.55), full = false;
      if (kind === 'heart') { if (w >= board.w || h >= board.h) { full = true; w = Math.min(board.w, board.h * HB.w / HB.h); h = w * HB.h / HB.w; } }
      else { full = w >= board.w; w = Math.min(w, board.w); h = Math.min(h, board.h); }
      if (full || tryAt(m.widths, m.space, m.by, kind, w, h, f)) return { w: w, h: h, full: full };
    }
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
  var sums = { isLove: isLove, fit: fit, size: size, spot: spot, room: room, HEART_SHAPE: HB.w / HB.h };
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
  function look(n) { return n.look || (isLove(n.text) ? 'red' : 'note'); }
  function kindOf(n) { return look(n) === 'note' ? 'note' : 'heart'; }
  function board() { return { w: layer.clientWidth, h: layer.clientHeight }; }
  function shown() { return (S.notes || []).slice(0, 6); }
  var LEAST = 15; // smaller letters than this can't be read from across the room

  // Its size on this screen: the one it was given by hand (more if new words need it), or the one its words need.
  function sizeOf(n, m, b, f) {
    var kind = kindOf(n);
    if (!n.size) return size(m, kind, b, f);
    var w = Math.min(b.w, Math.max(100, n.size.w / 100 * b.w)), h = Math.min(b.h, Math.max(76, n.size.h / 100 * b.h)), i;
    for (i = 0; i < 60; i++) {
      if (kind === 'heart') { w = Math.min(w, h * HB.w / HB.h); h = w * HB.h / HB.w; }
      if (fit(m, kind, w, h, LEAST)) break;
      w = Math.min(b.w, w * 1.06); h = Math.min(b.h, h * 1.06);
    }
    return { w: w, h: h };
  }
  function linesHtml(m, r) {
    if (!r) return '';
    return r.lines.map(function (l, i) { return '<div class="note-l" style="top:' + (r.top + i * r.lh).toFixed(1) + 'px;font-size:' + r.f.toFixed(1) + 'px;line-height:' + r.lh.toFixed(1) + 'px">' + esc(m.words.slice(l[0], l[1]).join(' ')) + '</div>'; }).join('') +
      '<div class="note-l note-by" style="top:' + (r.top + r.lines.length * r.lh).toFixed(1) + 'px;font-size:' + r.bf.toFixed(1) + 'px;line-height:' + r.bh.toFixed(1) + 'px">' + esc(m.said) + '</div>';
  }
  function heartHtml(n) {
    var id = 'nh' + esc(n.id), c = look(n) === 'pink' ? ['#ffb3d9', '#f0459a', '#a3165f'] : ['#ff6f86', '#e0203f', '#860c26'];
    return '<svg class="nh" viewBox="' + [HB.x, HB.y, HB.w, HB.h].join(' ') + '" aria-hidden="true"><defs><radialGradient id="' + id + '" cx=".3" cy=".2" r=".95"><stop offset="0" stop-color="' + c[0] + '"/><stop offset=".42" stop-color="' + c[1] + '"/><stop offset="1" stop-color="' + c[2] + '"/></radialGradient></defs>' +
      '<path class="nh-in" d="' + HEART + '" fill="url(#' + id + ')"/><path class="nh-line" d="' + HEART + '" stroke="' + c[0] + '"/><path class="nh-edge" d="' + HEART + '"/></svg>';
  }
  function noteHtml(n, m, r, s) {
    var kind = kindOf(n);
    return '<div class="note ' + (kind === 'heart' ? 'heart l-' + look(n) : 'plain') + '" data-note="' + esc(n.id) + '" role="group" aria-label="' + esc(n.text) + '" style="width:' + s.w.toFixed(1) + 'px;height:' + s.h.toFixed(1) + 'px">' + (kind === 'heart' ? heartHtml(n) : '<u class="nface"></u>') +
      '<div class="note-t">' + linesHtml(m, r) + '</div><svg class="note-grip" viewBox="0 0 20 20" aria-hidden="true"><path d="M18 6L6 18M18 12L12 18"/></svg><button class="note-x" data-note-x="' + esc(n.id) + '" aria-label="Take it down">×</button></div>';
  }
  function put(el, x, y, s) { el.style.left = x.toFixed(1) + 'px'; el.style.top = y.toFixed(1) + 'px'; el.style.width = s.w.toFixed(1) + 'px'; el.style.height = s.h.toFixed(1) + 'px'; }
  // What notes that find their own place keep clear of.
  function things() {
    var a = layer.getBoundingClientRect(), out = [];
    [['#placedWidgets > *', 4], ['#homeWidgets > *', 4], ['#homeNotes .note-add', 4], ['#time', 1.5], ['#date', 1.5], ['#homeScenes button', 3], ['.home-right > .card:not(.hidden), .home-low .card:not(.hidden)', 1]].forEach(function (q) {
      Array.prototype.forEach.call(document.querySelectorAll('#pg-home ' + q[0]), function (e) { var r = e.getBoundingClientRect(); if (r.width && r.height) out.push({ left: Math.round(r.left - a.left), top: Math.round(r.top - a.top), right: Math.round(r.right - a.left), bottom: Math.round(r.bottom - a.top), weight: q[1] }); });
    });
    return out;
  }
  function draw() {
    if (hold || !layer) return; // never redrawn under a finger
    var list = shown(), add = '<button class="note-add" data-note-add>+ Note</button>';
    if (!U.wFree()) { // a narrow screen: in a row, each as big as it needs
      if (layer.firstChild) layer.innerHTML = ''; key = '';
      var b1 = { w: Math.min(300, window.innerWidth - 40), h: 300 };
      return void U.put(row, list.map(function (n) { var m = measure(n), kind = kindOf(n), s = size(m, kind, b1, 21), r = fit(m, kind, s.w, s.h, 13); while (!r && s.h < 900) { s.h *= 1.1; if (kind === 'heart') s.w *= 1.1; r = fit(m, kind, s.w, s.h, 13); } return noteHtml(n, m, r, s); }).join('') + add);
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
    layer.innerHTML = out.map(function (o) { return noteHtml(o.n, o.m, fit(o.m, kindOf(o.n), o.s.w, o.s.h), o.s); }).join('');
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

  // Which edges a finger is on: within about a finger's width of the outline. The heart has its own (drawn, unseen) edge.
  function edges(el, x, y) {
    var r = el.getBoundingClientRect(), e = Math.min(30, r.width / 5, r.height / 4);
    return { l: x < r.left + e, r: x > r.right - e, t: y < r.top + e, b: y > r.bottom - e };
  }
  function down(ev) {
    if (hold || ev.button > 0 || ev.isPrimary === false) return;
    var el = ev.target.closest('.note'); if (!el || ev.target.closest('.note-x')) return;
    var id = el.getAttribute('data-note'), n = shown().filter(function (x) { return x.id === id; })[0], p = last[id]; if (!n || !p) return;
    var heart = kindOf(n) === 'heart', e = edges(el, ev.clientX, ev.clientY), pull = heart ? !!ev.target.closest('.nh-edge, .note-grip') : e.l || e.r || e.t || e.b, m = measure(n), f0 = fit(m, kindOf(n), p.w, p.h);
    hold = { id: id, pid: ev.pointerId, el: el, n: n, m: m, heart: heart, e: e, pull: pull, x: ev.clientX, y: ev.clientY, p: { x: p.x, y: p.y, w: p.w, h: p.h, f: p.f }, b: board(), box: layer.getBoundingClientRect(), least: Math.min(LEAST, f0 ? f0.f * 0.99 : LEAST) };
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
    else if (h.heart) { // keeps its shape: it grows away from the side across from the finger
      var fx = h.x - h.box.left, fy = h.y - h.box.top, ox = 2 * p.x + p.w - fx, oy = 2 * p.y + p.h - fy, vx = fx - ox, vy = fy - oy;
      var k = Math.max(0.05, ((ev.clientX - h.box.left - ox) * vx + (ev.clientY - h.box.top - oy) * vy) / Math.max(1, vx * vx + vy * vy));
      k = Math.min(Math.max(k, 100 / p.w), b.w / p.w, b.h / p.h);
      q = { x: ox - (ox - p.x) * k, y: oy - (oy - p.y) * k, w: p.w * k, h: p.h * k };
    } else {
      var L = h.e.l ? Math.max(0, Math.min(p.x + p.w - 110, p.x + dx)) : p.x, R = h.e.r ? Math.min(b.w, Math.max(p.x + 110, p.x + p.w + dx)) : p.x + p.w, T = h.e.t ? Math.max(0, Math.min(p.y + p.h - 80, p.y + dy)) : p.y, B = h.e.b ? Math.min(b.h, Math.max(p.y + 80, p.y + p.h + dy)) : p.y + p.h;
      q = { x: L, y: T, w: R - L, h: B - T };
    }
    if (h.pull) { var r = fit(h.m, h.heart ? 'heart' : 'note', q.w, q.h, h.least); if (!r) return; h.el.querySelector('.note-t').innerHTML = linesHtml(h.m, r); h.sized = true; } // no smaller than its words can be read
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

  // Write a note, or change one: the words, who it's from and how it looks. The look follows the words until one is picked.
  function write(n) {
    var old = $('noteDlg'); if (old) old.remove();
    var d = document.createElement('div'), pick = n && n.look || '', refit = false; d.id = 'noteDlg'; d.className = 'rv-menu';
    d.innerHTML = '<div class="card"><h3>' + (n ? 'Change the note' : 'Leave a note') + '</h3><textarea id="noteText" rows="4" maxlength="600" placeholder="Gone to netball, back at 5"></textarea>' +
      '<input id="noteFrom" maxlength="30" placeholder="From (optional)" autocomplete="off">' +
      '<div class="note-looks">' + [['note', 'Note'], ['red', 'Red heart'], ['pink', 'Pink heart']].map(function (l) { return '<button data-note-look="' + l[0] + '"><i class="nl-' + l[0] + '">' + (l[0] === 'note' ? '' : '<svg viewBox="0 0 100 97"><path d="' + HEART + '"/></svg>') + '</i>' + l[1] + '</button>'; }).join('') + '</div>' +
      (n && n.size ? '<button class="btn" data-note-refit>Size it to the words again</button>' : '') +
      '<div class="row"><button class="btn primary" data-note-save>' + (n ? 'Save' : 'Put it up') + '</button> ' + (n ? '<button class="btn danger" data-note-down>Take it down</button> ' : '') + '<button class="btn" data-note-cancel>Cancel</button></div></div>';
    document.body.appendChild(d);
    var box = $('noteText'), from = $('noteFrom');
    if (n) { box.value = n.text; from.value = n.from || ''; } else setTimeout(function () { box.focus(); }, 50);
    var mark = function () { var now = pick || (isLove(box.value) ? 'red' : 'note'); Array.prototype.forEach.call(d.querySelectorAll('[data-note-look]'), function (e) { e.classList.toggle('sel', e.getAttribute('data-note-look') === now); }); };
    box.addEventListener('input', mark); mark();
    d.addEventListener('click', function (e) {
      var b;
      if (e.target === d || e.target.closest('[data-note-cancel]')) return d.remove();
      if ((b = e.target.closest('[data-note-look]'))) { pick = b.getAttribute('data-note-look'); return mark(); }
      if ((b = e.target.closest('[data-note-refit]'))) { refit = true; return b.remove(); }
      if (e.target.closest('[data-note-down]')) { d.remove(); return takeDown(n.id); }
      if (!e.target.closest('[data-note-save]')) return;
      var body = { text: box.value, from: from.value, look: pick }; if (n) { body.id = n.id; if (refit) body.size = null; }
      U.api('POST', n ? '/api/notes/change' : '/api/notes', body).then(function (j) {
        got(j); d.remove();
        var told = false; try { told = localStorage.getItem('hubNoteTip'); localStorage.setItem('hubNoteTip', '1'); } catch (x) {}
        if (!told && U.wFree()) U.toast('Drag the note to move it, pull its edge to resize it, tap it to change it.');
      }, function (x) { U.toast(x.message, true); });
    });
  }
  function takeDown(id) { return U.api('POST', '/api/notes/remove', { id: id }).then(got, oops); }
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
