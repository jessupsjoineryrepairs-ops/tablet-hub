/* Where a widget on the home page lands when it is moved ("snap to grid so they're always in the proper distance away from each other", 2 January 2027).
   The grid begins at the widgets that are there: each has places around it as big as the one being moved, GAP apart, in line with its edges or its middle.
   So widgets of every size fit it, and it goes along with a layout that was put there by hand: nothing moves but the one that is moved. */
(function (root) {
  'use strict';
  var GAP = 12, SLACK = 0.75; // the space between widgets everywhere on the home page (.widgets in style.css); SLACK: places are kept in hundredths of a percent
  function near(list, v, n) { // the lines nearest to v, each once
    return list.sort(function (a, b) { return Math.abs(a - v) - Math.abs(b - v); }).filter(function (x, i, l) { for (var k = 0; k < i; k++) if (Math.abs(l[k] - x) < 0.5) return false; return true; }).slice(0, n);
  }
  // Lines along one side of a thing from a to b, for something as long as size: in line with it, and then one place after another on both sides of it.
  function lines(a, b, size, from, to) {
    var l = [a, b - size, (a + b - size) / 2], step = size + GAP, v;
    for (v = b + GAP; v <= to - size + SLACK; v += step) l.push(v);
    for (v = a - GAP - size; v >= from - SLACK; v -= step) l.push(v);
    return l;
  }
  function apart(t, x, y, w, h) { return Math.max(t.left - x - w, x - t.right, t.top - y - h, y - t.bottom); }
  // at: { x, y, w, h } where it is held; others: the other widgets; solid: what it must not cover either; area: all as { left, top, right, bottom }. Null: no room at all.
  function land(at, others, solid, area) {
    var w = at.w, h = at.h, all = others.concat(solid), best = null, X = { from: area.left, to: area.right }, Y = { from: area.top, to: area.bottom };
    var from = others.map(function (t) { return { t: t, far: Math.max(0, apart(t, at.x, at.y, w, h)) }; }).sort(function (a, b) { return a.far - b.far; });
    var tries = from.map(function (o) { return { x: near(lines(o.t.left, o.t.right, w, X.from, X.to), at.x, 7), y: near(lines(o.t.top, o.t.bottom, h, Y.from, Y.to), at.y, 7), more: o.far * 0.15 }; });
    from.slice(0, 4).forEach(function (o, i) { from.slice(0, 4).forEach(function (p, k) { if (i !== k) tries.push({ x: tries[i].x.slice(0, 3), y: tries[k].y.slice(0, 3), more: 8 + Math.max(o.far, p.far) * 0.15 }); }); }); // in line with one, under another
    var edge = function (size, a, b) { var l = [], v; for (v = a; v <= b - size; v += size + GAP) l.push(v); for (v = b - size; v >= a; v -= size + GAP) l.push(v); return l; };
    tries.push({ x: edge(w, X.from, X.to), y: edge(h, Y.from, Y.to), more: others.length ? 60 : 0 }); // the first one, and when there is no room near the others
    tries.forEach(function (o) { o.x.forEach(function (x) { o.y.forEach(function (y) {
      if (x < X.from - SLACK || y < Y.from - SLACK || x + w > X.to + SLACK || y + h > Y.to + SLACK) return;
      var cost = Math.hypot(x - at.x, y - at.y) + o.more; if (best && cost - 20 >= best.cost) return;
      for (var i = 0; i < all.length; i++) {
        var t = all[i], g = apart(t, x, y, w, h); if (g < GAP - SLACK) return;
        if (i >= others.length || !((x < t.right && x + w > t.left) || (y < t.bottom && y + h > t.top))) continue; // (only what it stands right across from)
        if (g < GAP + SLACK) cost -= 5; else if (g < GAP + 48) cost += 14; // just beside it, or a gap that looks like a mistake
      }
      if (!best || cost < best.cost) best = { x: x, y: y, cost: cost };
    }); }); });
    return best && { x: Math.max(X.from, Math.min(X.to - w, best.x)), y: Math.max(Y.from, Math.min(Y.to - h, best.y)) };
  }
  var api = { land: land, GAP: GAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HubSnap = api;
})(typeof window !== 'undefined' ? window : this);
