/* Closing a window: it shrinks and curves away into what it was opened from, as on a new Mac ("when I close out of something ... can it look like it's
   minimised", 30 December 2026). Without one (Nova opened it, or it's gone) it goes into the edge of the screen.
   The window really is closed at once: its class says hidden, or it is off the page, and taps go through it. Only its picture stays for a third of a second.
   So nothing that closes a window has to know about this; it is seen from outside. Opened again meanwhile, it is simply there.
   Only windows do this. The pages you swipe between just slide, home from the cameras as well ("make that like normal ... quite slow and funny", 2 January 2027).
   Moved by the graphics chip alone (transform and opacity): nothing is laid out again on the way. Off where the device asks for less motion. */
(function (root) {
  'use strict';
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function ease(t) { return 0.5 - Math.cos(Math.PI * clamp(t, 0, 1)) / 2; } // (it sets off at once and nowhere hurries: "smooth as", 31 December 2026)
  // Where the four corners are at t (0 to 1), as [left top, right top, right bottom, left bottom]. The side nearest the goal gets there first and pulls
  // the rest in behind it. r: the window { left, top, width, height }; to: { x, y, w } the middle of the goal and how wide the window ends up.
  function quad(r, to, t) {
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2, dx = to.x - cx, dy = to.y - cy, up = Math.abs(dy) >= r.height / 2 || Math.abs(dx) < r.width / 2; // leaves by its top or bottom, unless the goal is right beside it
    var first = ease(t / 0.72), last = ease((t - 0.2) / 0.8), mix = function (a, b, s) { return a + (b - a) * s; }, thin = Math.max(6, to.w * 0.35);
    var a = (up ? dy < 0 : dx < 0) ? first : last, b = a === first ? last : first; // a: the top (or left) side, b: the other
    if (up) {
      var at = mix(r.top, to.y - thin / 2, a), ab = mix(r.top + r.height, to.y + thin / 2, b), ax = mix(cx, to.x, a), bx = mix(cx, to.x, b), aw = mix(r.width, to.w, a) / 2, bw = mix(r.width, to.w, b) / 2;
      return [[ax - aw, at], [ax + aw, at], [bx + bw, ab], [bx - bw, ab]];
    }
    var al = mix(r.left, to.x - thin / 2, a), br = mix(r.left + r.width, to.x + thin / 2, b), ay = mix(cy, to.y, a), by = mix(cy, to.y, b), ah = mix(r.height, to.w, a) / 2, bh = mix(r.height, to.w, b) / 2;
    return [[al, ay - ah], [br, by - bh], [br, by + bh], [al, ay + ah]];
  }
  // The matrix that puts a w by h box, its corner at 0, 0, onto those four corners.
  function matrix(w, h, q) {
    var x0 = q[0][0], y0 = q[0][1], x1 = q[1][0], y1 = q[1][1], x2 = q[2][0], y2 = q[2][1], x3 = q[3][0], y3 = q[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1 || 1e-6;
    var g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
    return [(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1];
  }
  // The end of the way: the middle of what it came from, or, off the screen or without one, the nearest edge.
  function goal(o, wide, high) {
    if (!o) return { x: wide / 2, y: high - 6, w: 90 };
    var x = o.left + o.width / 2, y = o.top + o.height / 2;
    return { x: clamp(x, 6, wide - 6), y: clamp(y, 6, high - 6), w: clamp(Math.min(o.width, o.height) * 0.8, 24, 110) };
  }
  // The browser finds its own way from one worked-out moment to the next, and with a picture that leans that isn't the straight one: with 16 of them it was up to 20 dots
  // beside where it should be, and back, sixteen times on the way ("a little bit glitchy", 31 December 2026). This many, and it is always within half a dot.
  var STEPS = 120;
  if (typeof module !== 'undefined' && module.exports) { module.exports = { quad: quad, matrix: matrix, goal: goal, STEPS: STEPS }; return; }

  var $ = function (id) { return document.getElementById(id); };
  // What moves (in), what fades behind it (back), and for the panels at the side the edge they live in.
  var IN = [['.sheet', '.sheet-card'], ['.menu.lights', '.lights-card', '.menu-back'], ['.menu', '.menu-card', '.menu-back'], ['.drawer', '.drawer-card', '.drawer-back'], ['.netinfo-bg', '.netinfo'], ['.rv-menu', '.card']];
  var SIDE = { menu: function (w, h) { return { left: 0, top: h / 2 - 45, width: 10, height: 90 }; }, lights: function (w, h) { return { left: w - 10, top: h / 2 - 45, width: 10, height: 90 }; } };
  var OFF_PAGE = '.netinfo-bg, .rv-menu, .vol-pop, .selfie'; // windows that are taken off the page when they close
  var wins = ['sheet', 'settings', 'chat', 'pinPad', 'wPop', 'cPop', 'menu', 'lights', 'camFull', 'timerFull', 'timerDone', 'doorbell'].map($).concat([].slice.call(document.querySelectorAll('.ncard, .drawer, .app-view'))).filter(Boolean);
  var pages = [].slice.call(document.querySelectorAll('#pages > .page')), last = null, live = new Map(), waiting = new Map(), swap = false;
  function still() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || document.hidden || !document.body.animate; }
  function gone(c) { return /(^|\s)hidden(\s|$)/.test(c || ''); }
  function hostOf(n) { for (; n && n !== document.body; n = n.parentNode) if (wins.indexOf(n) >= 0 || pages.indexOf(n) >= 0 || (n.matches && n.matches(OFF_PAGE))) return n; return null; }

  // What was touched last: a window that opens now came from there.
  document.addEventListener('pointerdown', function (e) {
    var n = e.target.closest && (e.target.closest('[data-wid], button, [role=button], [data-go], .card, .tile, .note, .drawer-grip, .menu-grip') || e.target), r = n && n.getBoundingClientRect(); if (!r) return;
    if (r.width > innerWidth * 0.6 && r.height > innerHeight * 0.4) r = { left: e.clientX - 30, top: e.clientY - 30, width: 60, height: 60 }; // the page itself
    last = { el: n, wid: n.getAttribute('data-wid'), box: { left: r.left, top: r.top, width: r.width, height: r.height }, host: hostOf(n), at: Date.now() };
  }, true);
  document.addEventListener('scroll', function (e) { if (e.target.nodeType === 1) e.target.wasAt = e.target.scrollTop; }, { capture: true, passive: true });
  function opened(w) {
    var o = last && Date.now() - last.at < 2500 && !w.classList.contains('drawer') ? last : null; // (the app drawer comes up from the bottom with a swipe that can start on anything)
    if (o && o.host && o.host !== w && pages.indexOf(o.host) < 0 && !shows(o.host)) o = o.host.cameFrom || null; // from a tile in the app drawer, which has gone: where that came from
    if (o && o.host === w) return; // something in itself: it was only drawn again
    w.cameFrom = o;
  }
  function shows(w) { return w.isConnected && !gone(w.className); }
  function originBox(w) {
    if (!w.cameFrom && SIDE[w.id]) return SIDE[w.id](innerWidth, innerHeight);
    if (w.id === 'timerFull' && shows($('timerDock'))) return $('timerDock').getBoundingClientRect();
    var o = w.cameFrom; if (!o) return null;
    var n = o.el.isConnected ? o.el : o.wid ? document.querySelector('.wdg[data-wid="' + o.wid + '"]') : null, r = n && n.getBoundingClientRect(); // a widget is drawn again now and then
    return r && r.width ? r : o.host && !shows(o.host) ? null : o.box;
  }

  function finish(w) {
    var a = live.get(w), f = waiting.get(w); if (!a) return; live.delete(w); waiting.delete(w);
    a.anims.forEach(function (x) { x.cancel(); }); w.style.removeProperty('display'); w.removeAttribute('data-away'); bright(w, a);
    if (a.off) w.remove(); else if (w.className === a.dressed) w.className = a.bare;
    seen.takeRecords(); if (f) f();
  }
  function stop(w) { var a = live.get(w); if (!a) return; live.delete(w); waiting.delete(w); a.anims.forEach(function (x) { x.cancel(); }); w.style.removeProperty('display'); w.removeAttribute('data-away'); bright(w, a); }
  // The dark behind a window fades as a sheet of its own, which costs nothing. (Its colour itself changing was painted anew, all over the screen, for every picture.)
  function dark(w) {
    var c = getComputedStyle(w), d = document.createElement('div'); d.setAttribute('aria-hidden', 'true');
    d.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;margin:0;'; d.style.background = c.background; w.insertBefore(d, w.firstChild); w.style.setProperty('background', 'none', 'important'); return d;
  }
  function bright(w, a) { a.one.style.removeProperty('transform-origin'); if (a.dark) { a.dark.remove(); w.style.removeProperty('background'); } }
  function away(w, was, off) {
    var now = w.className, part = IN.filter(function (x) { return w.matches(x[0]); })[0];
    w.className = was; // measured as it was: some looks go with their class
    var show = getComputedStyle(w).display, one = (part && w.querySelector(part[1])) || w, back = part && part[2] && w.querySelector(part[2]), r = one.getBoundingClientRect(), look = getComputedStyle(one).transform, shift = /^matrix\(/.test(look) ? look.slice(7, -1).split(',').map(Number) : [1, 0, 0, 1, 0, 0];
    var f = document.activeElement; if (f && w.contains(f) && f.blur) f.blur(); // the phone's keyboard goes at once
    if (show === 'none' || r.width < 20 || r.height < 20) { w.className = now; return false; }
    var dressed = off ? was : was + ' hidden'; w.className = dressed; w.style.setProperty('display', show, 'important'); w.setAttribute('data-away', '');
    var x0 = r.left - shift[4], y0 = r.top - shift[5], to = goal(originBox(w), innerWidth, innerHeight), frames = [], ms = Math.round(clamp(300 + Math.hypot(to.x - r.left - r.width / 2, to.y - r.top - r.height / 2) * 0.13, 340, 450));
    for (var i = 0; i <= STEPS; i++) {
      var t = i / STEPS, q = quad(r, to, t).map(function (p) { return [p[0] - x0, p[1] - y0]; });
      frames.push({ transform: 'matrix3d(' + matrix(r.width, r.height, q).map(function (v) { return +v.toFixed(7); }).join(',') + ')', opacity: t < 0.8 ? 1 : Math.max(0, 1 - (t - 0.8) / 0.2) });
    }
    one.style.setProperty('transform-origin', '0 0', 'important');
    var sheet = !back && one !== w ? dark(w) : null, anims = [one.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' })];
    if (back || sheet) anims.push((back || sheet).animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms * 0.7, fill: 'forwards' }));
    live.set(w, { anims: anims, bare: now, dressed: dressed, off: off, dark: sheet, one: one });
    anims[0].onfinish = function () { finish(w); }; setTimeout(function () { if (live.get(w) && live.get(w).anims === anims) finish(w); }, ms + 250); // also when the screen went dark on the way
    return true;
  }

  function look(list) {
    var was = new Map(), left = [], came = swap; swap = false;
    list.forEach(function (m) {
      if (m.type === 'attributes') { if (!was.has(m.target)) was.set(m.target, m.oldValue || ''); return; }
      [].forEach.call(m.addedNodes, function (n) { if (n.matches && n.matches(OFF_PAGE)) { opened(n); came = true; } });
      [].forEach.call(m.removedNodes, function (n) { if (n.matches && n.matches(OFF_PAGE) && !live.has(n) && !n.isConnected) left.push(n); else if (live.has(n) && !n.isConnected) stop(n); });
    });
    was.forEach(function (old, w) { if (!gone(w.className)) waiting.delete(w); if (gone(old) && !gone(w.className)) { stop(w); came = true; opened(w); } });
    was.forEach(function (old, w) {
      if (gone(old) || !gone(w.className) || live.has(w)) return;
      if (came || still() || w.id === 'timerDone' || w.id === 'doorbell' || !away(w, old)) { var f = waiting.get(w); waiting.delete(w); if (f) f(); }
    });
    if (!came && !still()) left.forEach(function (n) {
      if (n.id) n.classList.add('was-' + n.id); n.removeAttribute('id'); [].forEach.call(n.querySelectorAll('[id]'), function (x) { x.removeAttribute('id'); }); // whoever looks for them gets the next one
      document.body.appendChild(n); [].forEach.call(n.querySelectorAll('*'), function (x) { if (x.wasAt) x.scrollTop = x.wasAt; });
      if (!away(n, n.className, true)) n.remove();
    });
    seen.takeRecords();
  }
  var seen = new MutationObserver(look);
  wins.forEach(function (w) { seen.observe(w, { attributes: true, attributeFilter: ['class'], attributeOldValue: true }); });
  seen.observe(document.body, { childList: true });
  // For a window that is emptied when it closes: do that once its picture has gone. Opened again before that, it has been filled anew, and it isn't done.
  // Another tab of the same app isn't a window that closes: swap() just before, and the one simply takes the place of the other.
  root.HubAway = { swap: function () { swap = true; setTimeout(function () { swap = false; }, 0); }, after: function (w, fn) { if (live.has(w) || (shows(w) && !still())) waiting.set(w, fn); else fn(); } };
})(typeof window !== 'undefined' ? window : this);
