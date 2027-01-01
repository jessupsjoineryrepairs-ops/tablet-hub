// Zooming into a live camera: pinch, tap twice, the wheel, or + and −. One finger moves the picture around once it's zoomed in.
// Only what's on the screen is made bigger (a transform, which costs the tablet next to nothing): the camera and its video go on as they were.
(function () {
  'use strict';
  var MOST = 8;
  // host: what takes the fingers; box: what holds the picture; bar: where + and − go, if anywhere
  function make(host, box, bar) {
    var k = 1, x = 0, y = 0, g = null, tap = null, mouse = null, moved = false, btns = null;
    function size() { // the picture itself, without the black beside it
      var W = box.clientWidth || 1, H = box.clientHeight || 1, w = 0, h = 0;
      [].forEach.call(box.querySelectorAll('video,img'), function (p) { var a = p.videoWidth || p.naturalWidth, b = p.videoHeight || p.naturalHeight; if (a && b && p.style.display !== 'none') { w = a; h = b; } });
      var s = w ? Math.min(W / w, H / h) : 0; return { W: W, H: H, w: w ? w * s : W, h: h ? h * s : H };
    }
    function show(soft) {
      if (k < 1.02) { k = 1; x = y = 0; }
      var s = size(), mx = Math.max(0, (s.w * k - s.W) / 2), my = Math.max(0, (s.h * k - s.H) / 2);
      x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
      box.style.transition = soft ? 'transform .22s ease-out' : 'none';
      box.style.transform = k === 1 ? '' : 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + k.toFixed(3) + ')';
      box.classList.toggle('zoomed', k > 1);
      if (btns) { btns.now.textContent = (Math.round(k * 10) / 10) + '×'; btns.out.disabled = k === 1; btns.inn.disabled = k === MOST; }
    }
    // to: how big; the spot at (px, py) on the screen stays under the finger
    function to(want, px, py, soft) {
      var r = host.getBoundingClientRect(), cx = px - r.left - r.width / 2, cy = py - r.top - r.height / 2, n = Math.max(1, Math.min(MOST, want));
      x = cx - (cx - x) * n / k; y = cy - (cy - y) * n / k; k = n; show(soft);
    }
    function mid(factor) { var r = host.getBoundingClientRect(); to(k * factor, r.left + r.width / 2, r.top + r.height / 2, true); }
    function twice(px, py) { if (k > 1) { k = 1; show(true); } else to(2.5, px, py, true); }
    function two(t) { return { d: Math.max(20, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)), x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }; }
    // The fingers as they are now. Also given from outside, for a pinch that began on the page with all the cameras.
    function start(t) { g = t.length > 1 ? two(t) : t.length ? { x: t[0].clientX, y: t[0].clientY } : null; }
    function move(t) {
      if (!g || !t.length) return start(t);
      if (t.length > 1) { var n = two(t); if (!g.d) { g = n; return; } x += n.x - g.x; y += n.y - g.y; to(k * n.d / g.d, n.x, n.y); g = n; return; }
      if (g.d) return start(t); // one finger lifted: go on from here
      if (k > 1) { x += t[0].clientX - g.x; y += t[0].clientY - g.y; show(); } g = { x: t[0].clientX, y: t[0].clientY };
    }
    function button(e) { return e.target.closest && e.target.closest('button,a,input,.cam-turn'); }
    var mine = false;
    host.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1) { mine = !button(e); tap = mine ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now(), was: tap && tap.done ? tap : null } : null; } else tap = null;
      if (!mine) return;
      if (k > 1 || e.touches.length > 1) e.stopPropagation(); // the menu mustn't slide in from the side meanwhile
      start(e.touches);
    }, { passive: true });
    host.addEventListener('touchmove', function (e) {
      if (!mine) return; if (tap && Math.hypot(e.touches[0].clientX - tap.x, e.touches[0].clientY - tap.y) > 14) tap = null;
      if (k > 1 || e.touches.length > 1) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }
      move(e.touches);
    }, { passive: false });
    host.addEventListener('touchend', function (e) {
      if (!mine) return; start(e.touches); if (e.touches.length || !tap) return;
      var w = tap.was, near = w && Date.now() - w.at < 450 && Math.hypot(w.x - tap.x, w.y - tap.y) < 45;
      if (Date.now() - tap.at > 300) { tap = null; return; }
      if (near) { twice(tap.x, tap.y); tap = null; if (e.cancelable) e.preventDefault(); } else tap = { x: tap.x, y: tap.y, at: tap.at, done: true };
    });
    host.addEventListener('touchcancel', function () { g = tap = null; });
    // A mouse, on the Mac: the wheel (or two fingers on its pad), dragging, clicking twice.
    host.addEventListener('wheel', function (e) { e.preventDefault(); to(k * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.02 : 0.005)), e.clientX, e.clientY); }, { passive: false });
    host.addEventListener('mousedown', function (e) { if (k > 1 && !e.button && !button(e)) { mouse = { x: e.clientX, y: e.clientY }; e.preventDefault(); } });
    window.addEventListener('mousemove', function (e) { if (!mouse) return; x += e.clientX - mouse.x; y += e.clientY - mouse.y; mouse = { x: e.clientX, y: e.clientY }; show(); });
    window.addEventListener('mouseup', function () { mouse = null; });
    host.addEventListener('dblclick', function (e) { if (!button(e)) twice(e.clientX, e.clientY); });
    window.addEventListener('resize', function () { if (k > 1) show(); });
    if (bar) {
      var el = document.createElement('div'); el.className = 'cam-zoom';
      el.innerHTML = '<button aria-label="Zoom in">+</button><button aria-label="Show the whole picture">1×</button><button aria-label="Zoom out">−</button>'; bar.appendChild(el);
      btns = { inn: el.children[0], now: el.children[1], out: el.children[2] };
      btns.inn.onclick = function () { mid(1.5); }; btns.out.onclick = function () { mid(1 / 1.5); }; btns.now.onclick = function () { k = 1; show(true); };
    }
    show();
    return { twice: twice, reset: function () { k = 1; g = tap = mouse = null; show(); }, start: start, move: move, at: function () { return { k: k, x: x, y: y }; } };
  }
  var $ = function (id) { return document.getElementById(id); }, full = make($('camFull'), $('camFullBox'), $('camFull')), bell = make($('doorbell'), $('doorbellBox'), null);

  // Two fingers spread on a camera on the page with all of them: it opens full screen, already zooming.
  var from = null, on = false, wall = $('camWall');
  wall.addEventListener('touchstart', function (e) {
    var t = e.touches, a = t.length === 2 && e.target.closest('[data-wall]'); from = null; if (t.length < 2) on = false; if (a) from = { id: a.getAttribute('data-wall'), d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) };
  }, { passive: true });
  wall.addEventListener('touchmove', function (e) {
    if (e.touches.length < 2 && !on) return; if (e.cancelable) e.preventDefault();
    if (on) return full.move(e.touches);
    if (!from || Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY) < from.d + 24) return;
    var id = from.id; from = null; on = true; window.HubUI.camFull(id); full.start(e.touches);
  }, { passive: false });
  wall.addEventListener('touchend', function (e) { if (on) full.start(e.touches); if (!e.touches.length) on = false; });
  window.HubZoom = { full: full, bell: bell, make: make };
})();
