// "All lights" in the Effect Lab (lights.js): every light as a small moving picture of what it plays, and themes that all of them play together, each in its own way.
(function () {
  'use strict';
  var S = window.HubLab, U = window.HubUI, G = window.HubGlow, E = window.HubEffects, esc = U.esc, dev = S.dev, KINDS = ['rings', 'row', 'strip', 'lamp'];
  function lit(id) { var d = dev(id); return d.online !== false && !!(d.state || {}).on; }
  function chosen(L) { return L.on.filter(function (id) { return dev(id).online && L.kinds && L.kinds[id]; }); }
  function theme(L, id) { return L.list.filter(function (x) { return x.id === id; })[0] || null; }

  function tiles(L) {
    return '<div class="lx-lights">' + L.tab.ids.map(function (id) { var d = dev(id); return '<button data-lx="on" data-v="' + esc(id) + '"' + (d.online ? '' : ' disabled') + '><canvas></canvas><b>' + esc(d.name) + '</b></button>'; }).join('') + '</div>';
  }
  function load(L, then) {
    return U.api('GET', '/api/effects/themes').then(function (r) {
      L.kinds = {}; L.first = {}; L.seen = {}; L.list = r.list; L.loved = r.loved || [];
      r.lights.forEach(function (l) { l.board = l.svg ? G.board(l.svg) : null; l.lamp = l.kind === 'lamp'; l.o = { places: l.places || null, one: l.one }; L.kinds[l.id] = l; if (!L.first[l.kind]) L.first[l.kind] = l; });
      then();
    });
  }
  // A theme's card: how it looks on each kind of light there is here (a lamp only when there is room for it).
  function card(L, x) {
    var has = KINDS.filter(function (k) { return L.first[k]; }).slice(0, 3);
    return '<button class="lx-card all n' + has.length + '" data-lx="play" data-v="' + esc(x.id) + '"><span>' + has.map(function (k) { return '<canvas data-k="' + k + '"></canvas>'; }).join('') + '</span><b>' + esc(x.name) + '</b></button>';
  }
  function cards(L, box) {
    [].forEach.call(box.querySelectorAll('.lx-card.all canvas'), function (c) {
      var k = c.getAttribute('data-k'), l = L.first[k], x = theme(L, c.parentNode.parentNode.getAttribute('data-v')); L.cards.push({ el: c, x: x.parts[k], see: false, own: true, id: l.id, board: l.board, lamp: l.lamp, o: l.o });
    });
  }
  // The theme they all play, if it's one, and how bright they are.
  function current(L) {
    if (L.mk && L.mk.see) return { id: L.mk.see, on: true, color: null, bri: 100, online: true };
    if (L.want && (Date.now() - L.want.at > 9000 || plays(L, theme(L, L.want.id)))) L.want = null;
    var on = chosen(L).filter(lit), bri = on.map(function (id) { return dev(id).state.brightness; }).filter(function (b) { return b != null; }), x = L.want ? null : L.list.filter(function (y) { return plays(L, y); })[0];
    return { id: L.want ? L.want.id : x ? x.id : null, on: !!(L.want || on.length), color: null, bri: bri.length ? Math.round(bri.reduce(function (a, b) { return a + b; }, 0) / bri.length) : null, online: true };
  }
  function plays(L, x) { var on = x ? chosen(L).filter(lit) : []; return !!on.length && on.every(function (id) { var s = dev(id).state || {}, want = x.parts[L.kinds[id].kind].id; return s.effect === want || (/^my:p/.test(s.effect || '') && (s.effects || []).some(function (e) { return e.id === s.effect && e.pick === want; })); }); } // (in other colours it's still that one)
  // What one light shows now: { key, play, since }
  function showing(L, id) {
    var l = L.kinds[id], d = dev(id), s = d.state || {}, P = L.pre && L.on.indexOf(id) >= 0 ? L.pre || (L.mk && L.mk.see && theme(L, L.mk.see) ? { x: theme(L, L.mk.see) } : null) : null; if (P) return before(L, l, P);
    var w = L.want && L.want.on.indexOf(id) >= 0 && theme(L, L.want.id), eff = w ? w.parts[l.kind].id : lit(id) ? s.effect : null, key = JSON.stringify([w || lit(id), eff, eff ? s.palette && !w : s.color || s.white]), h = L.seen[id];
    if (h && h.key === key) return h;
    h = L.seen[id] = { key: key, play: null, eff: eff, from: S.clock() };
    var of = function (x) { h.play = G.player(x, l.o); }, part = eff && L.list.map(function (y) { return y.parts[l.kind]; }).filter(function (p) { return p.id === eff; })[0];
    if (!w && !lit(id)) of({ still: [40, 40, 56] }); else if (part && !part.film) of(part); else {
      of({ still: E.rgb(s.color || s.white || (s.palette || [])[0] || '#ffd2a0') });
      if (eff) U.api('GET', '/api/devices/' + encodeURIComponent(id) + '/film').then(function (r) { var f = r.film; if (f && L.seen[id] === h) of({ films: f.films, run: f.run, one: f.one }); }, function () {});
    }
    return h;
  }
  // While its colours and speed are chosen (lights.js): how it will look on this one.
  function before(L, l, P) {
    var x = P.x.parts[l.kind], key = JSON.stringify(['pre', x.id, P.set && P.set[1], P.speed, !!x.films]), h = L.seen[l.id]; if (h && h.key === key) return h;
    if (x.film && !x.films && !x.asked) { x.asked = true; U.api('GET', '/api/effects/film?device=' + encodeURIComponent(l.id) + '&id=' + encodeURIComponent(x.id)).then(function (r) { x.films = r.films; x.at = 1; }, function () { x.film = false; }); }
    return (L.seen[l.id] = { key: key, play: S.dress(x, l.o), from: h && h.pre ? h.from : S.clock(), pre: true });
  }
  function draw(L) {
    if (!L.kinds) return;
    var all = L.box.querySelectorAll('.lx-lights button'), i; L.odd = !L.odd; // half of them at a time
    for (i = L.odd ? 1 : 0; i < all.length; i += 2) {
      var b = all[i], id = b.getAttribute('data-v'), l = L.kinds[id], d = dev(id), s = d.state || {}; b.classList.toggle('sel', L.on.indexOf(id) >= 0); b.disabled = !d.online; if (!l) continue;
      var h = showing(L, id), on = h.pre || L.want && L.want.on.indexOf(id) >= 0 || lit(id), v = h.pre ? 1 : on ? 0.4 + 0.6 * (s.brightness == null ? 100 : s.brightness) / 100 : 0.15, c = b.firstChild, cols = h.play.at(Math.max(0, S.clock() - (s.since && s.effect === h.eff ? s.since / 1000 : h.from) - (h.play.lead || 0)));
      G.size(c, 1.25); if (l.board) G.wall(c, l.board, cols, { room: 0.92, v: v }); else if (l.lamp) G.lamp(c, cols[0], v); else G.strip(c, cols, v);
    }
  }
  function play(L, x) {
    var ids = chosen(L); if (!ids.length) { var box = L.box.querySelector('.lx-lights'); box.classList.remove('nudge'); void box.offsetWidth; box.classList.add('nudge'); return U.toast('First tap the lights that should play it.', true); }
    var want = L.want = { id: x.id, at: Date.now(), on: ids }; L.sig = null;
    ids.forEach(function (id) { U.act(id, 'effect', x.parts[L.kinds[id].kind].id).catch(function () { want.on = want.on.filter(function (k) { return k !== id; }); if (!want.on.length && L.want === want) L.want = null; L.sig = null; }); });
  }
  S.all = { tiles: tiles, load: load, card: card, cards: cards, current: current, draw: draw, play: play, lit: lit, chosen: chosen };
})();
