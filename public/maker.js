// The maker of the Effect Lab: building an effect of your own. Four pages: ideas (fresh mixes to start from), movement, colours, and extras (something on
// top, hard edges, a mirror). Or painted by hand: one picture, or several after each other. What is being made shows on the real lights at the same time.
// effects.js says how a movement looks; the hub keeps what is saved (core/myfx.js). The Lab itself, and how pictures move on the screen: lights.js.
(function () {
  'use strict';
  var U = window.HubUI, E = window.HubEffects, G = window.HubGlow, S = window.HubLab, $ = U.$, esc = U.esc, state = U.state, ICON = S.ICON;
  var dev = S.dev, allOf = S.allOf, isStrip = S.isStrip, kindOf = S.kindOf, kindName = S.kindName, clock = S.clock;
  // Ready-made sets of colours, and what they're good for in an idea: c calm, n nature, l lively, s sparkle, x Christmas.
  var SETS = [
    ['Christmas', ['#ff0000', '#00c81e', '#ff8c00', '#ffffff'], 'x'], ['Snow and pine', ['#ffffff', '#0a7828', '#bee6ff', '#00c850'], 'x'], ['Candy cane', ['#ff0000', '#ffffff'], 'x'],
    ['Santa', ['#ff0000', '#ffffff', '#ffb400'], 'x'], ['Rainbow', ['#ff0000', '#ff9600', '#ffe600', '#00d23c', '#0078ff', '#9600ff'], 'l'], ['Sunset', ['#ff3c00', '#ff9600', '#ff2878', '#8c28c8'], 'cn'],
    ['Sunrise', ['#ff2850', '#ff7828', '#ffc83c', '#fff0c8'], 'c'], ['Savannah', ['#ffb400', '#ff6400', '#b42800', '#7a1e3c'], 'n'], ['Beach', ['#00c8dc', '#ffe6a0', '#ff965a', '#0082c8'], 'c'],
    ['Ocean', ['#0028c8', '#0096ff', '#00dcc8', '#bef0ff'], 'cns'], ['Tropical', ['#00dc96', '#ffdc00', '#ff3c78', '#00a0ff'], 'nl'], ['Forest', ['#0a5a14', '#3cc828', '#c8dc28', '#00785a'], 'n'],
    ['Northern lights', ['#00ff82', '#00c8b4', '#5028ff', '#b400c8'], 'cns'], ['Fire', ['#ff1e00', '#ff6e00', '#ffb428'], 'nl'], ['Candlelight', ['#ff8c28', '#ffaa46', '#ff6e14'], 'c'],
    ['Ice', ['#0a3cff', '#64beff', '#ffffff'], 'nsx'], ['Galaxy', ['#1e00a0', '#7800ff', '#ff28b4', '#0050ff'], 'cls'], ['Lavender', ['#9664ff', '#c8a0ff', '#ff96dc'], 'c'],
    ['Candy', ['#ff4696', '#ffffff', '#78dcff', '#c896ff'], 'l'], ['Unicorn', ['#ff78c8', '#a078ff', '#5ad2ff', '#fff08c'], 's'], ['Bubblegum', ['#ff50a0', '#ff96c8', '#6ee6ff'], 'l'],
    ['Neon', ['#ff00c8', '#00ffdc', '#aaff00', '#7800ff'], 'l'], ['Party', ['#ff0078', '#00c8ff', '#ffc800', '#7800ff', '#00e664'], 'l'], ['Gaming', ['#ff0032', '#7800ff', '#0050ff'], 'l'],
    ['Kiwi', ['#78c800', '#c8f03c', '#5a3200', '#f0ffc8'], 'n'], ['Pōhutukawa', ['#ff0a28', '#c80014', '#0a7832', '#ffd200'], 'nx'], ['Lemon and lime', ['#fff000', '#a0ff00', '#32d200'], 'l'],
    ['Romance', ['#ff0040', '#ff5a8c', '#b4003c'], 'c'], ['Halloween', ['#ff6400', '#7800c8', '#32dc00'], 'l'],
    ['Lagoon', ['#003cff', '#00a0dc', '#00f0be'], 'cn'], ['Molten', ['#8c0000', '#ff2800', '#ff8c00', '#ffdc46'], 'nl'], ['Velvet', ['#ff6400', '#ff0064', '#7800dc'], 'cl'], ['Midnight', ['#0a1e96', '#3c14b4', '#0064c8'], 'cs'],
    ['Emerald', ['#00c864', '#00a08c', '#64f050'], 'ns'], ['Ruby', ['#ff0032', '#be0050', '#ff503c'], 'cl'], ['Gold', ['#ffaa14', '#ff7800', '#ffcd50'], 'csx'], ['Cyberpunk', ['#ff0096', '#00e6ff', '#ffe600'], 'l'],
    ['Retro', ['#ff5a3c', '#ffb428', '#00b4aa', '#c83c78'], 'l'], ['Peacock', ['#0050c8', '#00b4a0', '#7828d2', '#50dc3c'], 'nl'], ['Cherry blossom', ['#ff78aa', '#ffbed2', '#ff5082', '#c8ff96'], 'n'],
    ['Aqua', ['#00ffc8', '#00c8ff', '#0082ff'], 'cns'], ['Goodnight', ['#c84600', '#a01e00', '#6e143c'], 'c'], ['All Blacks', ['#ffffff', '#101018', '#c8d2e6'], ''], ['Watermelon', ['#ff2850', '#ff6e82', '#1eb43c', '#8cf05a'], 'l']];
  // What an idea is mixed from. speed: from, to; top: how often something lies on it, and what.
  var MIX = { Calm: { is: 'c', speed: [-2, 1], often: 0.3, tops: ['breathe', 'wave', 'star'] }, Nature: { is: 'n', speed: [3, 5], often: 0.35, tops: ['star', 'wave', 'sparkle'] }, Lively: { is: 'l', speed: [5, 8], often: 0.35, tops: ['sparkle', 'beat', 'wave'] },
    Sparkle: { is: 's', speed: [3, 5], often: 1, tops: ['sparkle', 'star'] }, Christmas: { is: 'x', speed: [3, 5], often: 0.5, tops: ['snow', 'sparkle', 'star'] } };
  var WORDS = { Width: ['Narrow', 'Wide'], Tail: ['Short', 'Long'], Length: ['Short', 'Long'], 'How many': ['Few', 'Many'], Size: ['Small', 'Big'], Gap: ['Small', 'Big'] };
  var AFTER = { still: 'Stand still', turn: 'Go round', shimmer: 'Shimmer', breathe: 'Breathe', run: 'Run along' };
  var TOP_COLORS = ['#ffffff', '#8cd2ff', '#ffc83c', '#ff8c00', '#ff1e3c', '#ff28b4', '#8c32ff', '#0064ff', '#00e6c8', '#00e650'];
  var TABS = [['ideas', 'Ideas'], ['move', 'Movement'], ['cols', 'Colours'], ['more', 'Extras']], NINE = 11; // (that many ideas and the button for new ones fill the page)
  var M = null; // the one being made
  function set(m) { M = S.maker = m; }

  function any(l) { return l[Math.floor(Math.random() * l.length)]; }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function phone() { return window.matchMedia('(max-width: 900px)').matches; }
  function painting() { return M.e.move === 'paint'; }
  function several() { return painting() && (M.e.shots || []).length > 0; }
  // What the open page is made for: another movement can have other extras.
  function madeFor() { return M.tab + (M.tab === 'more' ? M.e.move + E.topsFor(eff()).length : ''); }
  function moves() { return E.movesFor(M.kind, M.layout).filter(function (m) { return !M.lamp || !m.along; }); } // (a bulb has nothing to run along)
  function moveNow() { return moves().filter(function (x) { return x.id === M.e.move; })[0] || moves()[0]; }
  function lights() { return allOf(M.kind).filter(function (d) { return d.online; }); }
  function strips() { var l = allOf('strip'), t = l.filter(isStrip); return t.length ? t : l; }

  // The recipe as it will be kept.
  function eff() { var e = M.e; return { for: M.kind, name: e.name, move: e.move, colors: e.colors, bright: e.bright, speed: e.speed, size: e.size, glow: e.glow, then: e.then, back: !!e.back, panels: e.panels || {}, shots: e.shots, crisp: !!e.crisp, mirror: !!e.mirror, turns: !!e.turns, top: e.top || '', topColor: e.topColor, topMuch: e.topMuch }; }
  // The one to show now: with several painted pictures, while they aren't playing, only the one being painted.
  function seen() { var e = eff(); if (several() && !M.playing) { e.panels = map(); e.shots = []; e.then = 'still'; } return e; }
  // The picture that is being painted.
  function map() { return (M.shot ? M.e.shots[M.shot - 1] : M.e.panels) || {}; }
  function setMap(x) { if (M.shot) M.e.shots[M.shot - 1] = x; else M.e.panels = x; }

  // ---- Undo ----
  function kept() { return JSON.stringify(M.e, function (k, v) { return k === 'name' || k === 'id' ? undefined : v; }); }
  // It was changed: what it was before can come back. What one finger does without stopping belongs together.
  function note() {
    var now = kept(); if (now === M.now) return;
    if (Date.now() - M.noted > 700) { M.past.push(M.now); if (M.past.length > 100) M.past.shift(); }
    M.future = []; M.noted = Date.now(); M.now = now;
  }
  function undo(from, to) {
    if (!M[from].length) return;
    var name = M.e.name; M[to].push(M.now); M.now = M[from].pop(); M.e = JSON.parse(M.now); M.e.name = name; M.noted = 0;
    M.sel = Math.min(M.sel, M.e.colors.length - 1); M.shot = Math.min(M.shot, (M.e.shots || []).length); paint(); show();
  }
  function changed() { note(); paint(); show(); }

  // o: { id: one of ours to change, like: a recipe to start from (name: whose), device: the light it's for, kind: for which lights when there's none, on: the
  //      strips to show it on, check: see first whether that strip can show colours along it, play: the effect to start once that's known, back: where to go afterwards }
  function make(o) {
    o = o || {}; if (M) leave();
    S.closeLab(); var home = o.back === S.lab, d = o.device && state.devices[o.device];
    U.api('GET', '/api/effects').then(function (r) {
      var old = o.id && r.effects.filter(function (x) { return x.id === o.id; })[0], from = old || o.like, kind = old ? old.for : o.like ? o.like.for : d ? kindOf(d) : o.kind || 'strip', xmas = new Date().getMonth() === 11;
      set({ kind: kind, id: old ? old.id : null, sel: 0, shot: 0, playing: true, on: [], can: [], cards: [], tops: {}, past: [], future: [], noted: 0, back: o.back, play: o.play, plays: o.play ? o.on || [o.device] : null, asking: !!o.check, tab: from ? 'move' : 'ideas', mood: 'Anything', show: 'All',
        names: r.effects.filter(function (x) { return x.for === kind && x !== old; }).map(function (x) { return x.name.toLowerCase(); }), ours: r.effects.filter(function (x) { return x.move !== 'paint'; }), named: old ? old.name : '',
        e: from ? Object.assign(copy(from), old ? {} : { name: '', id: undefined }) : { name: '', move: '', colors: SETS[xmas ? 0 : 5][1].slice(0, 4), speed: 5 } });
      M.from = o.like ? o.name : null; var e = M.e;
      e.bright = e.colors.map(function (c, i) { return (e.bright || [])[i] || 100; }); e.size = e.size || 3; e.glow = e.glow || 0; e.then = e.then || 'still'; e.topMuch = e.topMuch || 3; e.topColor = e.topColor || '#ffffff'; e.top = e.top || '';
      // A painted one belongs to the Nanoleaf whose panels it was painted on.
      if (old && old.move === 'paint' && kind === 'panels') d = allOf(kind).filter(function (x) { return ((x.state || {}).effects || []).some(function (f) { return f.id === old.id; }); })[0] || d;
      if (!d || kindOf(d) !== kind) d = (o.on || []).map(dev).filter(function (x) { return x.id; })[0] || (kind === 'strip' ? strips()[0] : null) || lights()[0] || allOf(kind)[0];
      M.first = d ? d.id : null;
      M.lamp = kind === 'strip' && !!d && !isStrip(d) && !(d.info || {}).strip;
      M.one = kind === 'strip' && !!d && (d.state || {}).along === 'none'; // it shows one colour at a time
      M.can = kind === 'strip' && o.on && o.on.length ? o.on.slice() : M.first ? [M.first] : [];
      M.on = M.can.filter(function (x) { return dev(x).online; }); // what the picture shows is what the light plays, from the first moment
      if (M.first && !M.on.length) U.toast(dev(M.first).name + ' isn\'t answering, so it only shows on this screen.', true);
      return kind === 'panels' ? panels(M.first) : null;
    }).then(function () {
      if (!M) return;
      if (M.kind === 'panels' && !M.board) { set(null); if (home) S.lab(); return U.toast('The Nanoleaf isn\'t answering right now, so its panels can\'t be drawn. Try again in a moment.', true); }
      if (!moves().some(function (m) { return m.id === M.e.move; })) { if (M.tab === 'ideas') { mix(); M.ideas.sort(function (a, b) { return dull(a) - dull(b); }); take(M.ideas[0]); } else M.e.move = moves().filter(function (m) { return m.id !== 'paint'; })[0].id; }
      if (o.quick && o.quick !== 1 && !M.id) M.e.speed = asQuick(eff(), o.quick);
      M.was = M.now = kept();
      state.sheetMode = 'maker'; S.open('mk-sheet' + (M.asking ? ' asking' : ''));
      draw(); S.run();
      if (o.check && M.first) { M.on = [M.first]; M.check = { id: M.first, way: null }; paint(); } else if (M.on.length) show();
    }).catch(function (e) { set(null); U.toast(e.message, true); if (home) S.lab(); });
  }
  // Its speed was changed on the light: the step of the Speed slider here that comes closest.
  function asQuick(e, k) {
    var long = function (s) { var x = Object.assign({}, e, { speed: s }), r = M.board ? G.player({ like: x }, { places: M.places }).round : (E.along(x) || {}).step || E.single(x).every; return r || 1; }, want = long(e.speed) / k, best = e.speed, s;
    for (s = E.SLOWEST; s <= 10; s++) if (Math.abs(Math.log(long(s) / want)) < Math.abs(Math.log(long(best) / want))) best = s;
    return best;
  }
  // The panels of one Nanoleaf, to draw it on.
  function panels(id) { var me = M; return U.api('GET', '/api/effects?device=' + encodeURIComponent(id || '')).then(function (r) { me.board = r.svg ? G.board(r.svg) : null; me.places = r.places || []; me.layout = r.layout; }); }
  // A name to save it by when nobody gives one: the colours, then the movement.
  function setNow() { var key = M.e.colors.join(); return SETS.filter(function (s) { return s[1].join() === key; })[0]; }
  function suggest() {
    var s = setNow(), m = moveNow(), n = M.from ? 'My ' + M.from : (s ? s[0] : 'My') + ' ' + (m.id === 'paint' ? 'painting' : m.name.toLowerCase()), k = 2, out = n.slice(0, 27);
    while (M.names.indexOf(out.toLowerCase()) >= 0) out = n.slice(0, 27) + ' ' + k++;
    return out;
  }

  // ---- Ideas ----
  function pale(s) { return s[1].some(function (c) { return U.hexHS(c).s < 0.5; }); }
  function idea(mood, moved, set) { // moved, set: what others on the page have already
    var kind = mood === 'Anything' ? any(['Calm', 'Nature', 'Lively', 'Sparkle']) : mood, how = MIX[kind], e, m, s, l, on = M.kind === 'panels', t;
    l = moves().filter(function (x) { return x.id !== 'paint' && (on || x.along || M.lamp || M.one || Math.random() < 0.35) && (kind === 'Christmas' ? x.feel !== 'nature' : x.feel === kind.toLowerCase() || (kind === 'Sparkle' && x.feel === 'calm')); });
    m = any(l.filter(function (x) { return moved.indexOf(x.id) < 0; })) || any(l) || any(moves().filter(function (x) { return x.id !== 'paint'; }));
    l = SETS.filter(function (x) { return x[2].indexOf(how.is) >= 0 && (on || kind === 'Christmas' || !pale(x)); }); s = any(l.filter(function (x) { return set.indexOf(x[0]) < 0; })) || any(l); // (pale colours don't do much on a strip)
    e = { for: M.kind, move: m.id, colors: s[1].slice(), speed: how.speed[0] + Math.floor(Math.random() * (how.speed[1] - how.speed[0] + 1)), size: Math.max(m.from || 1, any([2, 3, 3, 4])), glow: m.dark && Math.random() < 0.3 ? 10 : 0, then: 'still', back: !!m.way && Math.random() < 0.4,
      crisp: !!m.melts && kind === 'Lively' && Math.random() < 0.4, mirror: M.layout === 'row' && !m.on && Math.random() < 0.3, turns: M.layout === 'rings' && !m.on && Math.random() < 0.25, topMuch: any([2, 3]), topColor: s[0] === 'Fire' || s[0] === 'Molten' || (kind === 'Christmas' && Math.random() < 0.3) ? '#ffc83c' : '#ffffff', top: '' };
    e.bright = e.colors.map(function () { return 100; });
    if (Math.random() < how.often && !(kind === 'Sparkle' && m.feel === 'sparkle')) { t = any(E.topsFor(e).filter(function (x) { return how.tops.indexOf(x.id) >= 0; })); if (t) e.top = t.id; }
    return { name: s[0] + ' ' + m.name.toLowerCase(), more: e.top ? 'with ' + { sparkle: 'sparkles', star: 'shooting stars', wave: 'a wave of light', snow: 'snowflakes', storm: 'lightning', beat: 'a heartbeat', breathe: 'slow breathing' }[e.top] : '', move: m.id, set: s[0], e: e };
  }
  function dull(x) { return (moves().filter(function (m) { return m.id === x.move; })[0] || {}).dark ? 1 : 0; } // (mostly dark: not the first thing to see)
  function mix() { var l = [], x; while (l.length < NINE) { x = idea(M.mood, l.map(function (y) { return y.move; }), l.map(function (y) { return y.set; })); l.push(x); } M.ideas = l; }
  function take(x) { var name = M.e.name; M.e = copy(x.e); M.e.name = name; M.sel = 0; M.shot = 0; M.from = null; }

  // ---- The window ----
  function row(cls, id, title, a, b, min, max, step) { return '<label class="mk-slide ' + cls + '"><b>' + title + '</b><span>' + a + '</span><input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '"><span>' + b + '</span></label>'; }
  function fine(all) { // on a phone the page Extras has all but the speed
    return (all !== 'rest' ? row('fast', 'mkSpeed', 'Speed', 'Calm', 'Fast', E.SLOWEST, 10, 1) : '') + (all === 'speed' ? '' : row('size', 'mkSize', 'Size', '', '', 1, 5, 1) + row('dark', 'mkGlow', 'Dark parts', 'Black', 'Glowing', 0, 60, 5) +
      '<div class="mk-slide way"><b>Direction</b><button class="btn" data-mk="back">' + ICON.turn + 'Other way round</button></div><div class="mk-slide then"><b>After that</b><div class="mk-seg"></div></div>');
  }
  function draw() {
    var names = M.can.map(function (x) { return dev(x).name; }).filter(Boolean), whose = M.kind === 'panels' ? names[0] || 'Nanoleaf' : M.lamp ? 'For your lights' : 'For all your ' + kindName('strip') + 's'; M.phone = phone();
    $('sheetBody').innerHTML = '<div class="lx mk ' + M.kind + '"><div class="lx-top"><button class="mk-out" data-mk="out" aria-label="Back">‹</button>' +
      (M.asking ? '<h2>One quick check, just this once</h2>' : '<div class="mk-title"><label>' + '<input id="mkName" maxlength="30" autocomplete="off" aria-label="Name" value="' + esc(M.e.name) + '">' + ICON.pen + '</label><small>' + esc(whose) + '</small></div>' +
        (M.id ? '<button class="mk-bin" data-mk="delete" aria-label="Delete it">' + ICON.bin + '</button>' : '') + '<button class="mk-wall" data-mk="wall" aria-label="Show it on the lights">' + ICON.bulb + '<span></span><i></i></button><button class="btn primary big" data-mk="save">Save</button>') + '</div>' +
      '<div class="lx-main"><div class="lx-show"><div class="lx-stage"><canvas></canvas><button class="mk-dice" data-mk="dice" aria-label="Surprise me">' + ICON.dice + '</button>' +
      '<div class="mk-undo"><button data-mk="undo" aria-label="Undo">' + ICON.undo + '</button><button data-mk="redo" aria-label="Do it again">' + ICON.redo + '</button></div></div>' +
      '<p class="mk-tell"></p><div class="mk-cols" id="mkCols"></div><div id="mkPaint"></div><div class="mk-fine">' + fine(M.phone ? 'speed' : 'all') + '</div></div>' +
      '<div class="mk-side"><div class="mk-tabs">' + TABS.map(function (t) { return '<button data-mk="tab" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div class="mk-page"></div></div></div><div id="mkCheck"></div></div>';
    M.box = $('sheetBody').querySelector('.mk'); M.stage = M.box.querySelector('.lx-stage canvas'); M.draw = drawMaker; M.key = null; M.thumbs = {};
    M.box.querySelector('.mk-page').addEventListener('scroll', function (e) { if (M) M.tops[M.tab] = e.target.scrollTop; });
    page(true);
  }
  // A card with a moving picture. like: what's on it.
  function card(act, v, name, like, small, cls) { M.cards.push({ like: like, act: act, v: String(v), see: false }); return '<button class="lx-card' + (cls || '') + '" data-mk="' + act + '" data-v="' + esc(v) + '"><canvas></canvas><b>' + esc(name) + '</b>' + (small ? '<small>' + esc(small) + '</small>' : '') + '</button>'; }
  function chips(act, l, sel) { return '<div class="mk-chips">' + l.map(function (n) { return '<button data-mk="' + act + '" data-v="' + esc(n) + '" class="' + (n === sel ? 'sel' : '') + '">' + esc(n) + '</button>'; }).join('') + '</div>'; }
  var PAGES = {
    ideas: function () {
      if (!M.ideas) mix(); var xmas = new Date().getMonth() === 11, l = ['Anything', 'Calm', 'Nature', 'Lively', 'Sparkle']; l.splice(xmas ? 1 : 5, 0, 'Christmas');
      return chips('mood', l, M.mood) + '<div class="lx-grid"><button class="lx-card new" data-mk="mix"><i>' + ICON.dice + '</i><b>Mix new ones</b></button>' + M.ideas.map(function (x, i) { return card('idea', i, x.name, function () { return x.e; }, x.more); }).join('') + '</div>';
    },
    move: function () {
      var nano = M.kind === 'panels', list = moves().filter(function (m) { return m.id !== 'paint'; }), mine = M.layout === 'rings' ? 'For your rings' : 'For your zigzag', like = function (m) { return function () { return { for: M.kind, move: m.id, colors: M.e.colors, bright: M.e.bright, speed: 5, size: 3 }; }; };
      var feel = function (f) { return list.filter(function (m) { return m.feel === f; }); }, groups = (nano ? [[mine, list.filter(function (m) { return m.on; })]] : M.lamp ? [] : [['Runs along', list.filter(function (m) { return m.along; })], ['All at once', list.filter(function (m) { return !m.along; })]]);
      var rest = function (f) { return nano ? feel(f).filter(function (m) { return !m.on; }) : feel(f); }, feels = [['Calm', 'calm'], ['Nature', 'nature'], ['Lively', 'lively'], ['Sparkle', 'sparkle']], all = M.show === 'All', shown;
      shown = all ? (nano || M.lamp ? groups.concat(feels.map(function (f) { return [f[0], rest(f[1])]; })) : groups) : groups.concat(feels.map(function (f) { return [f[0], feel(f[1])]; })).filter(function (g) { return g[0] === M.show; });
      return chips('show', ['All'].concat(groups.map(function (g) { return g[0]; }), ['Calm', 'Nature', 'Lively', 'Sparkle']), M.show) + '<div class="lx-grid">' + (all && !M.lamp ? '<button class="mk-brush" data-mk="move" data-v="paint">' + ICON.brush + '<span><b>Paint it yourself</b><small>' + (nano ? 'Colour every panel with your finger, in one picture or more' : 'Colour every part of the strip with your finger, in one picture or more') + '</small></span></button>' : '') +
        shown.map(function (g) { return g[1].length ? (all ? '<h4>' + g[0] + '</h4>' : '') + g[1].map(function (m) { return card('move', m.id, m.name, like(m)); }).join('') : ''; }).join('') + '</div>';
    },
    cols: function () {
      var ours = M.ours.filter(function (x, i) { return !SETS.some(function (s) { return s[1].join() === x.colors.join(); }) && M.ours.findIndex(function (y) { return y.colors.join() === x.colors.join(); }) === i; }).slice(0, 8); M.sets = ours.map(function (x) { return [x.name, x.colors, '', x.bright]; }).concat(SETS);
      return '<div class="mk-pick"><div class="cwheel" data-mkwheel><div class="cknob"></div></div><div><div class="swatches quick">' + U.COLORS.map(function (c) { return '<button data-mk="quick" data-v="' + c + '" style="background:' + c + ';--c:' + c + '" aria-label="' + c + '"></button>'; }).join('') + '</div>' +
        '<label class="mk-slide bri"><b>How bright this colour is</b><input type="range" id="mkBri" min="5" max="100" step="5"><span></span></label></div></div>' +
        '<h4>Goes well with it</h4><div class="mk-sets five" id="mkGoes"></div><div class="mk-two"><button class="btn" data-mk="shuffle">' + ICON.shuffle + 'Mix up the order</button><label class="btn">' + ICON.photo + 'Colours from a photo<input type="file" id="mkPhoto" accept="image/*"></label></div>' +
        '<h4>Ready-made sets</h4><div class="mk-sets">' + M.sets.map(function (s, i) { return swatch('set', i, s); }).join('') + '</div>';
    },
    more: function () {
      var e = eff(), m = moveNow(), tops = E.topsFor(e), like = function (top) { return function () { var x = copy(eff()); x.top = top; return x; }; }, out = M.phone ? '<div class="mk-fine">' + fine('rest') + '</div>' : '', seg = function (key, title, l) { return '<h4>' + title + '</h4><div class="mk-seg" data-seg="' + key + '">' + l.map(function (x) { return '<button data-mk="' + key + '" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>'; };
      if (tops.length) out += '<h4>Something on top of it</h4><div class="lx-grid">' + card('top', '', 'Nothing', like('')) + tops.map(function (t) { return card('top', t.id, t.name, like(t.id)); }).join('') + '</div><div class="mk-on"></div>';
      if (m.melts) out += seg('crisp', 'Where two colours meet', [['', 'They melt'], ['1', 'Hard edges']]);
      if (M.layout === 'rings' && m.id !== 'paint') out += seg('turns', 'The rings', [['', 'All together'], ['1', 'One after the other']]);
      if (M.layout === 'row' && m.id !== 'paint') out += seg('mirror', 'The two halves', [['', 'One long line'], ['1', 'A mirror']]);
      if (M.id && M.phone) out += '<button class="btn danger mk-del" data-mk="delete">' + ICON.bin + 'Delete this effect</button>';
      return out || '<p class="lx-wait">There\'s nothing to add to this one. Pick another movement for more.</p>';
    }
  };
  function swatch(act, v, s) { return '<button data-mk="' + act + '" data-v="' + v + '"><i>' + s[1].map(function (c, i) { return '<u style="background:' + (s[3] && s[3][i] < 100 ? E.hex(E.dim(E.rgb(c), s[3][i] / 100)) : c) + '"></u>'; }).join('') + '</i><b>' + esc(s[0]) + '</b></button>'; }
  // The page of a tab, made anew. first: begin where the chosen one is in sight.
  function page(first) {
    var box = M.box.querySelector('.mk-page'); M.cards = []; box.innerHTML = PAGES[M.tab](); M.built = madeFor();
    [].forEach.call(box.querySelectorAll('.lx-card canvas'), function (c, i) { M.cards[i].el = c; M.cards[i].b = c.parentNode; });
    M.cardKey = null; S.watch(M, function (c) { if (!c.play || c.key !== M.cardKey) sample(c); }); paint(); S.run();
    box.scrollTop = first ? 0 : M.tops[M.tab] || 0; if (first && M.tab !== 'more') toChosen();
  }
  function toChosen() { var box = M.box.querySelector('.mk-page'), sel = box.querySelector('.lx-card.sel'); if (sel) box.scrollTop = Math.max(0, sel.offsetTop - box.clientHeight / 2 + sel.offsetHeight / 2); }
  function sample(c) { c.key = M.cardKey; c.drawn = false; c.play = G.player({ like: c.like() }, { places: M.board ? M.places : null, one: M.lamp }); }

  // What everything shows now, without touching the name being typed.
  function paint() {
    var e = M.e, b = M.box, m = moveNow(), on = painting(), many = several(), all = function (s, fn) { [].forEach.call(b.querySelectorAll(s), fn); };
    if (M.built !== madeFor()) return page();
    b.className = 'lx mk ' + M.kind + ' at-' + M.tab + (on ? ' painting' : '') + (many ? ' many' : '');
    b.querySelector('.mk-tell').innerHTML = '<b>' + esc(m.name) + '</b> ' + esc(on ? (M.kind === 'panels' ? 'Pick a colour, then tap the panels, or slide over them.' : 'Pick a colour, then tap the lights round the TV, or slide along them.') : m.about + '.');
    $('mkCols').innerHTML = e.colors.map(function (c, i) { return '<span class="' + (i === M.sel ? 'sel' : '') + '"><button data-mk="col" data-v="' + i + '" style="background:' + E.hex(E.dim(E.rgb(c), 0.25 + 0.75 * e.bright[i] / 100)) + '" aria-label="Colour ' + (i + 1) + '"></button>' + (i === M.sel && e.colors.length > 1 ? '<button class="x" data-mk="less" aria-label="Take this colour out">×</button>' : '') + '</span>'; }).join('') +
      (e.colors.length < E.MAX ? '<span><button class="add" data-mk="more" aria-label="Add a colour">+</button></span>' : '');
    tools(on, many); tune(b, e, m, on, many);
    all('[data-mk="tab"]', function (x) { x.className = x.getAttribute('data-v') === M.tab ? 'sel' : ''; });
    b.querySelector('[data-mk="undo"]').disabled = !M.past.length; b.querySelector('[data-mk="redo"]').disabled = !M.future.length;
    var wall = b.querySelector('.mk-wall'); if (wall) wall.className = 'mk-wall' + (M.on.length ? ' on' : ''); if (wall) wall.querySelector('span').textContent = M.kind === 'panels' ? 'On the wall' : M.lamp ? 'On the light' : 'On the ' + (M.can.length > 1 ? 'strips' : 'strip');
    if ($('mkName')) $('mkName').placeholder = suggest(); $('mkCheck').innerHTML = M.ask ? askSave() : checkHtml();
    // The page that is open.
    if (M.tab === 'cols') {
      var hs = U.hexHS(e.colors[M.sel]), k = U.knobPos(hs.h, hs.s), knob = b.querySelector('.cknob'), key = e.colors.join(), bright = e.bright.join(); knob.style.left = k[0] + '%'; knob.style.top = k[1] + '%'; knob.style.background = e.colors[M.sel];
      slider('mkBri', e.bright[M.sel], (e.bright[M.sel] - 5) / 95 * 100); b.querySelector('.bri span').textContent = e.bright[M.sel] + '%';
      if (!(hold && hold.wheel) || !M.goes) M.goes = goes(e.colors[M.sel]); $('mkGoes').innerHTML = M.goes.map(function (s, i) { return swatch('goes', i, s); }).join('');
      all('[data-mk="set"]', function (x) { var s = M.sets[x.getAttribute('data-v')]; x.className = s[1].join() === key && (s[3] || []).every(function (v, i) { return v === e.bright[i]; }) ? 'sel' : ''; });
      all('[data-mk="goes"]', function (x) { var s = M.goes[x.getAttribute('data-v')]; x.className = s[1].join() === key && (s[3] || s[1].map(function () { return 100; })).join() === bright ? 'sel' : ''; });
    }
    all('[data-mk="move"]', function (x) { x.classList.toggle('sel', x.getAttribute('data-v') === e.move); });
    if (M.tab === 'ideas') M.cards.forEach(function (c) { var x = copy(M.ideas[c.v].e); c.b.classList.toggle('sel', Object.keys(x).every(function (n) { return JSON.stringify(x[n]) === JSON.stringify(e[n]) || n === 'for'; })); });
    if (M.tab === 'more') {
      var top = E.topOf(eff()), box = b.querySelector('.mk-on'); all('[data-mk="top"]', function (x) { x.classList.toggle('sel', x.getAttribute('data-v') === (top ? top.id : '')); });
      all('[data-seg]', function (x) { var on = e[x.getAttribute('data-seg')] ? '1' : ''; [].forEach.call(x.children, function (y) { y.className = y.getAttribute('data-v') === on ? 'sel' : ''; }); });
      if (box) { // how much of it, and its colour (left alone while a finger is on the slider)
        var is = top ? top.id : ''; if (box.getAttribute('data-is') !== is) { box.setAttribute('data-is', is); box.innerHTML = !top ? '' : row('much', 'mkMuch', top.plain ? 'How strong' : 'How much', top.plain ? 'A little' : 'Few', top.plain ? 'A lot' : 'Many', 1, 5, 1) + (top.plain ? '' : '<div class="mk-slide its"><b>Its colour</b><div class="mk-dots">' + TOP_COLORS.map(function (c) { return '<button data-mk="topcol" data-v="' + c + '" style="background:' + c + '" aria-label="' + c + '"></button>'; }).join('') + '</div></div>'); }
        if (top) { slider('mkMuch', e.topMuch, (e.topMuch - 1) / 4 * 100); all('[data-mk="topcol"]', function (x) { x.className = x.getAttribute('data-v') === e.topColor ? 'sel' : ''; }); }
      }
    }
    // The small pictures follow what is chosen: those in sight now, the rest when they come into it.
    var fresh = JSON.stringify(M.tab === 'move' ? [e.colors, e.bright] : M.tab === 'more' ? Object.assign(eff(), { top: '', name: '' }) : M.tab); if (M.cardKey !== fresh) { M.cardKey = fresh; M.cards.forEach(function (c) { if (c.see) sample(c); }); }
  }
  function slider(id, v, p) { var x = $(id); if (!x) return; if (document.activeElement !== x || Number(x.value) !== Number(v)) x.value = v; x.style.setProperty('--p', p + '%'); }
  function tune(b, e, m, on, many) {
    var off = function (cls, no) { [].forEach.call(b.querySelectorAll('.mk-slide.' + cls), function (x) { x.classList.toggle('mk-no', !!no); }); }, low = m.from || 1, wide = Math.max(low, e.size), w = WORDS[m.dial] || ['', ''], x;
    slider('mkSpeed', e.speed, (e.speed - E.SLOWEST) / (10 - E.SLOWEST) * 100); if ((x = $('mkSize'))) { x.min = low; slider('mkSize', wide, (wide - low) / (5 - low) * 100); } slider('mkGlow', e.glow, e.glow / 60 * 100);
    off('fast', on ? !many && (e.then === 'still' || !e.then) : m.still); off('size', !m.dial); off('dark', !m.dark); off('way', on ? many || (e.then !== 'turn' && e.then !== 'run') : !m.way); off('then', !m.then || many);
    if (m.dial && (x = b.querySelector('.size'))) { x.querySelector('b').textContent = m.dial; x = x.querySelectorAll('span'); x[0].textContent = w[0]; x[1].textContent = w[1]; }
    if (m.then && (x = b.querySelector('.then .mk-seg'))) x.innerHTML = m.then.map(function (t) { return '<button data-mk="then" data-v="' + t + '" class="' + (t === e.then ? 'sel' : '') + '">' + AFTER[t] + '</button>'; }).join('');
    if ((x = b.querySelector('[data-mk="back"]'))) x.classList.toggle('on', !!e.back);
  }
  // Painting: what the brush can do, and the pictures that come one after the other.
  function tools(on, many) {
    var box = $('mkPaint'), n = 1 + (M.e.shots || []).length, i, html = '';
    if (!on) { if (box.innerHTML) box.innerHTML = ''; return; }
    for (i = 0; i < n; i++) html += '<span class="' + (i === M.shot && !(many && M.playing) ? 'sel' : '') + '"><button class="shot" data-mk="shot" data-v="' + i + '" aria-label="Picture ' + (i + 1) + '"><canvas></canvas><em>' + (i + 1) + '</em></button>' + (many && i === M.shot && !M.playing ? '<button class="x" data-mk="unshot" aria-label="Take this picture out">×</button>' : '') + '</span>';
    box.innerHTML = '<div class="mk-tools"><button class="btn" data-mk="fill">Fill all</button><button class="btn" data-mk="clear">Clear</button>' + (M.kind === 'strip' ? '<button class="btn" data-mk="flip">Flip</button>' : '') + (many ? '<div class="mk-seg"><button data-mk="crisp" data-v="" class="' + (M.e.crisp ? '' : 'sel') + '">Melt</button><button data-mk="crisp" data-v="1" class="' + (M.e.crisp ? 'sel' : '') + '">Hop</button></div>' : '') + '</div>' +
      '<div class="mk-shots">' + (many ? '<button class="mk-go' + (M.playing ? ' on' : '') + '" data-mk="playing" aria-label="' + (M.playing ? 'Stop' : 'Play') + '">' + (M.playing ? ICON.stop : ICON.play) + '</button>' : '') + html + (n < E.SHOTS ? '<button class="add" data-mk="addshot">+<small>' + (many ? '' : 'Add a picture') + '</small></button>' : '') + '</div>';
    [].forEach.call(box.querySelectorAll('.shot canvas'), function (c, k) { var x = Object.assign(eff(), { panels: k ? M.e.shots[k - 1] : M.e.panels || {}, shots: [], then: 'still', top: '' }), cols = G.player({ like: x }, { places: M.board ? M.places : null }).at(0); G.size(c, 1.5); if (M.board) G.wall(c, M.board, cols, { room: 0.96 }); else G.strip(c, cols); });
  }
  function drawMaker() {
    if (M.phone !== phone()) { M.phone = !M.phone; return draw(); } // turned, or made wider
    stay();
    var now = M.check && M.check.way ? RGB : seen(), key = JSON.stringify(now) + oneNow(now);
    if (M.key !== key) {
      var was = M.player, p = M.player = G.player({ like: now }, { places: M.board ? M.places : null, one: oneNow(now) }), c = clock(); M.key = key; if (!M.from0) M.from0 = c;
      if (was && was.round && p.round && was.round !== p.round) M.from0 = c - (c - M.from0) % was.round / was.round * p.round; // faster or slower: from the same step (core/nanostream.js does the same)
    }
    if (M.wall && key.indexOf(M.wall.key) === 0) { M.from0 = M.wall.since; M.wall = null; } // when the panels on the wall began with this one
    S.drawBig(M.stage, M, M.player.at(Math.max(0, clock() - M.from0 - (M.player.lead || 0))), { tap: now.move === 'paint' });
  }

  // ---- Colours ----
  // What goes well with a colour.
  function goes(c) {
    var x = U.hexHS(c), s = Math.max(x.s, 0.85), at = function (d) { return U.hsHex((x.h + d + 360) % 360, s); };
    if (x.s < 0.15) return [['Ice', [c, '#64beff', '#0a3cff']], ['Gold', [c, '#ffaa14', '#ff7800']], ['Red', [c, '#ff0000']], ['Green', [c, '#00e08a', '#00a040']], ['Rose', [c, '#ff2d92', '#ff0040']]];
    return [['Neighbours', [at(-32), at(0), at(28), at(55)]], ['Opposites', [at(0), at(180), at(14), at(194)]], ['Three-way', [at(0), at(120), at(240)]], ['Four-way', [at(0), at(90), at(180), at(270)]], ['Light and dark', [at(0), at(9), at(0), at(-9)], '', [100, 50, 15, 75]]];
  }
  // The colours of a photo that would look good on lights: its strongest ones, as full as they go, from the top of the picture to the bottom.
  function fromPhoto(file) {
    var me = M, url = URL.createObjectURL(file), img = new Image(), end = function () { URL.revokeObjectURL(url); };
    img.onerror = function () { end(); U.toast('That picture can\'t be opened. Try another one.', true); };
    img.onload = function () {
      end(); if (M !== me) return;
      var N = 60, c = document.createElement('canvas'), g = c.getContext('2d'), bins = [], light = 0, i, d, out; c.width = c.height = N; g.drawImage(img, 0, 0, N, N); d = g.getImageData(0, 0, N, N).data;
      for (i = 0; i < 24; i++) bins.push({ n: 0, h: 0, s: 0, y: 0 });
      for (i = 0; i < N * N; i++) { var p = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], x = U.hexHS(E.hex(p)), v = Math.max(p[0], p[1], p[2]) / 255, w = x.s * x.s * v, b = bins[Math.floor(x.h / 15) % 24]; if (x.s < 0.18) { if (v > 0.75) light++; continue; } if (v < 0.12) continue; b.n += w; b.h += x.h * w; b.s += x.s * w; b.y += Math.floor(i / N) * w; }
      out = bins.map(function (b, k) { return { k: k, n: b.n, h: b.h / b.n, s: b.s / b.n, y: b.y / b.n }; }).filter(function (b) { return b.n > 0; }).sort(function (a, b) { return b.n - a.n; });
      out = out.filter(function (b, k) { return b.n > out[0].n * 0.05 && !out.slice(0, k).some(function (a) { var q = Math.abs(a.k - b.k); return Math.min(q, 24 - q) < 2; }); }).slice(0, 5).sort(function (a, b) { return a.y - b.y; }).map(function (b) { return U.hsHex(b.h, Math.min(1, b.s * 1.2 + 0.25)); });
      if (light > N * N * 0.3 || !out.length) out.push('#ffffff'); if (out.length < 2) out.push(out[0] === '#ffffff' ? '#8cd2ff' : U.hsHex((U.hexHS(out[0]).h + 25) % 360, 1));
      M.noted = 0; colours(out);
    };
    img.src = url;
  }
  function colours(l, bright) { M.e.colors = l.slice(0, E.MAX); M.e.bright = M.e.colors.map(function (c, i) { return (bright || [])[i] || 100; }); M.sel = 0; changed(); }

  // ---- Can this strip show different colours along it? Nobody but the person looking at it can tell. The hub has three ways (adapters/tapo-along.js). ----
  var WAYS = ['a', 'b', 'c'], RGB = { for: 'strip', name: 'Test', move: 'blocks', colors: ['#ff0000', '#00ff00', '#0000ff'], bright: [100, 100, 100], speed: 6 };
  // Has nobody said yet what this strip shows? With an effect: is it one that would run along it?
  function asks(d, fx) { return isStrip(d) && d.online && !(d.state || {}).along && (fx === undefined || /^tapo:/.test(fx) || (/^my:/.test(fx) && ((d.state || {}).effects || []).some(function (e) { return e.id === fx && e.along; }))); }
  function unsure() { return M.on.map(dev).filter(function (d) { return isStrip(d) && !(d.state || {}).along; })[0]; }
  function checkHtml() {
    if (M.kind !== 'strip') return '';
    var c = M.check, d = c ? state.devices[c.id] : null, no;
    if (c && !c.way) return '<div class="mk-ask"><b>Can ' + esc(d.name) + ' show different colours along it?</b><span>Only you can see that. Look at the strip, then tap start.</span><button class="btn primary" data-mk="check" data-v="a">Start</button><button class="btn" data-mk="nocheck">Not now</button></div>';
    if (c) return '<div class="mk-ask"><b>Look at ' + esc(d.name) + ' now. Try ' + (WAYS.indexOf(c.way) + 1) + ' of 3</b><span>Do you see red, green and blue next to each other? Give it a few seconds.</span><button class="btn primary" data-mk="saw" data-v="yes">Yes, and they move</button><button class="btn" data-mk="saw" data-v="still">Yes, but they stand still</button><button class="btn" data-mk="saw" data-v="no">No, one colour</button></div>';
    if (!moveNow().along || M.hushed) return '';
    if ((d = unsure())) return '<div class="mk-ask small"><span>Can ' + esc(d.name) + ' show different colours along it? A quick check, once.</span><button class="btn primary" data-mk="ask" data-v="' + esc(d.id) + '">Check it</button><button class="btn" data-mk="hushed" aria-label="Not now">×</button></div>';
    no = M.on.map(dev).filter(function (x) { return x.id && (x.adapter !== 'tapo' || (x.state || {}).along === 'none'); })[0];
    return no ? '<div class="mk-ask small"><span>' + esc(no.name) + ' shows one colour at a time, so there the colours come one after the other.</span>' + (isStrip(no) ? '<button class="btn" data-mk="ask" data-v="' + esc(no.id) + '">Check again</button>' : '') + '<button class="btn" data-mk="hushed" aria-label="Close">×</button></div>' : '';
  }
  function setWay(id, way) { var d = state.devices[id]; if (d) d.state = Object.assign({}, d.state, { along: way || null }); return U.act(id, 'along', way || ''); }
  function tryWay(way) {
    var c = M.check, me = M; c.way = way; paint();
    setWay(c.id, way).then(function () { me.sent = true; return U.api('POST', '/api/effects/try', { effect: RGB, deviceIds: [c.id] }); }).catch(function (e) { U.toast(e.message, true); });
  }
  function saw(what) {
    var c = M.check, i = WAYS.indexOf(c.way), end = function (way, said) {
      var model = (dev(c.id).info || {}).model, same = allOf('strip').filter(function (d) { return isStrip(d) && ((d.info || {}).model === model || d.id === c.id); }); // the same model does the same
      M.check = null; paint();
      // (the others of that model may be playing one that can run along them now)
      Promise.all(same.map(function (d) { var fx = (d.state || {}).effect; return setWay(d.id, way).then(function () { return way !== 'none' && d.id !== c.id && (d.state || {}).on && /^(tapo|my):/.test(fx || '') ? U.act(d.id, 'effect', fx).catch(function () {}) : null; }); }))
        .then(function () { U.toast(said); if (!M) return; if (M.asking) { var me = M; leave(); return me.back ? me.back() : U.closeSheets(); } paint(); push(); }, function (e) { U.toast(e.message, true); });
    };
    if (what === 'yes') return end(c.way, 'Good. Effects can run along it from now on.');
    if (what === 'still' && !c.still) c.still = c.way;
    if (i < WAYS.length - 1) return tryWay(WAYS[i + 1]);
    end(c.still || 'none', c.still ? 'Then it shows colours along it, but they stand still.' : 'Then this strip shows one colour at a time. Everything under "All at once" is for it.');
  }

  function leave() { if (!M) return; var was = M; set(null); if (was.check && was.check.way) setWay(was.check.id, ''); // not answered: asked again next time
    hush(was); if (was.eye) was.eye.disconnect();
    var off = was.sent && !was.saved ? U.api('POST', '/api/effects/try', {}).catch(function () {}) : Promise.resolve();
    if (was.play) off.then(function () { return Promise.all((was.plays && was.plays.length ? was.plays : [was.first]).map(function (id) { return U.act(id, 'effect', was.play); })); }).catch(function () {}); } // the one that was tapped

  // On the real lights at once. While a finger is still moving, every so often (a Nanoleaf is painted, a strip has to begin anew each time), and always ending
  // with how it is now.
  var PACE = { panels: 90, strip: 300 };
  function show() {
    if (!M || (!M.on.length && !M.sent)) return;
    if (M.busy) { M.again = true; return; }
    if (M.t) return;
    var ms = (M.at || 0) + PACE[M.kind] - Date.now(); if (ms <= 0) return push();
    M.t = setTimeout(push, ms);
  }
  // The strip shown on has one colour at a time: then so does the picture. (Painted by hand: the picture is what is painted on.)
  function oneNow(e) { var d = dev(M.on[0] || M.first), way = (d.state || {}).along; return M.kind === 'strip' && e.move !== 'paint' && !(M.check && M.check.way) && (M.lamp || (!!d.id && (!isStrip(d) || !way || way === 'none'))); }
  // Something else came on that light while it is being worked on (a schedule, another screen), or it dropped out: it gets this one again. Not when it was
  // switched off, or when nobody has touched anything here for a few minutes: then nobody is looking at it. And the hub hears that this is still open.
  function stay() {
    var t = Date.now(), me = M; if (t - (me.stayed || 0) < 1000) return; me.stayed = t;
    if (me.busy || me.t || me.check || me.asking || !me.sent || !me.on.length) return;
    if (t - (me.kept || me.at) > 120000) { me.kept = t; U.api('POST', '/api/effects/try', { keep: true }).catch(function () {}); }
    var lost = me.on.map(dev).filter(function (d) { var s = d.state || {}; return d.id && d.online && s.on && s.effect !== 'my:try'; }).length;
    if (!lost) { me.lost = 0; return; }
    if (t - (me.touched || me.at) > 180000) return;
    me.lost = (me.lost || 0) + 1; if (me.lost > 1) { me.lost = -4; push(); } // (two looks in a row, and then not again for a few seconds)
  }
  function hush(me) { clearTimeout(me.t); me.t = 0; }
  function blank(e) { return e.move === 'paint' && ![e.panels].concat(e.shots || []).some(function (x) { return Object.keys(x || {}).length; }); }
  function push() {
    var me = M; if (!me) return; hush(me); if (me.check) return;
    if (me.busy) { me.again = true; return; }
    var now = seen(), sent = JSON.stringify(now), dark = blank(now); if (dark) { now = copy(now); (M.kind === 'panels' ? M.places.map(function (p) { return p.id; }) : [0]).slice(0, 1).forEach(function (k) { now.panels[k] = '#000000'; }); } // nothing on it yet: all dark on the wall too
    me.busy = true; me.sent = true; me.at = Date.now();
    U.api('POST', '/api/effects/try', { effect: now, deviceIds: me.on }).then(function (r) { if (r.since || r.began) me.wall = { key: sent, since: (r.since || r.began) / 1000 }; return r.failed && r.failed.length ? r.failed.join('. ') : ''; }, function (e) { return dark ? '' : e.message; }).then(function (said) {
      me.busy = false;
      if (M !== me) { if (!me.saved) U.api('POST', '/api/effects/try', {}).catch(function () {}); return; } // closed meanwhile
      me.fails = said ? (me.fails || 0) + 1 : 0; // (once is nothing: it is asked again before anybody is told)
      if (said && me.fails > 1 && said !== me.told) U.toast(said, true); if (!said || me.fails > 1) me.told = said;
      if (said && me.fails < 5 && !me.again && !me.t) me.t = setTimeout(push, me.fails * 700);
      if (me.again) { me.again = false; show(); }
    });
  }
  function dirty() { return !!M && !M.saved && !M.asking && (kept() !== M.was || (!!M.id && M.e.name !== M.named)); }

  // ---- Saving ----
  function askSave() { return '<div class="mk-ask"><b>Change "' + esc(M.named) + '", or keep it and save this as another one?</b><button class="btn primary" data-mk="saveold">Change it</button><button class="btn" data-mk="savenew">Save as another one</button><button class="btn" data-mk="nosave">Not yet</button></div>'; }
  function save(b, asNew) {
    if (blank(eff())) return U.toast(M.kind === 'panels' ? 'Tap the panels to colour them first.' : 'Tap the strip in the picture to colour it first.', true);
    M.e.name = $('mkName').value.trim() || suggest();
    if (asNew && M.e.name.toLowerCase() === M.named.toLowerCase()) { var n = 2, base = M.named.slice(0, 27); while (M.names.indexOf((base + ' ' + n).toLowerCase()) >= 0) n++; M.e.name = base + ' ' + n; }
    var me = M, body = eff(); if (M.id && !asNew) body.id = M.id;
    if (b) b.disabled = true; hush(M);
    U.api('POST', '/api/effects', body).then(function (r) { me.saved = true; U.toast('Saved. "' + r.effect.name + '" is in the effects of ' + (me.kind === 'panels' ? 'your Nanoleaf' : me.lamp ? 'your lights' : 'all your ' + kindName('strip') + 's') + ' now.'); done(me, r.effect); }, function (e) { if (b) b.disabled = false; if (M === me) { M.ask = false; paint(); } U.toast(e.message, true); });
  }
  function done(me, e) { set(null); if (me.eye) me.eye.disconnect(); if (me.back) me.back(me.back === S.lab ? undefined : e); else U.closeSheets(); }

  var ACT = {
    out: function () { if (dirty() && !confirm('Go back without saving?')) return; var was = M; leave(); return was.back ? was.back() : U.closeSheets(); },
    tab: function (v) { if (v === M.tab) return; M.tab = v; page(M.tops[v] === undefined); },
    undo: function () { undo('past', 'future'); }, redo: function () { undo('future', 'past'); },
    // Ideas
    mood: function (v) { M.mood = v; mix(); M.tops.ideas = 0; page(); }, mix: function () { mix(); M.tops.ideas = 0; page(); },
    idea: function (v) { take(M.ideas[v]); changed(); },
    dice: function () { var x = idea('Anything', [M.e.move], []); if (!M.lamp && unsure() && moves().some(function (m) { return !m.along; })) for (var i = 0; i < 30 && E.along(x.e); i++) x = idea('Anything', [M.e.move], []); take(x); changed(); toChosen(); },
    // Movement
    show: function (v) { M.show = v; M.tops.move = 0; page(); },
    move: function (v) { M.e.move = v; M.from = null; if (v !== 'paint') return changed(); M.e.panels = M.e.panels || {}; M.shot = 0; M.playing = false; note(); M.tab = 'cols'; page(true); show(); }, // (its colours are what is needed next)
    then: function (v) { M.e.then = v; changed(); }, back: function () { M.e.back = !M.e.back; changed(); },
    // Colours
    col: function (v) { if (hold && hold.moved) return; M.sel = Number(v); if (!painting() && M.tab !== 'cols') { M.tab = 'cols'; return page(); } paint(); },
    more: function () { var e = M.e; e.colors.push(U.COLORS[(e.colors.length * 5 + 4) % U.COLORS.length]); e.bright.push(100); M.sel = e.colors.length - 1; if (M.tab !== 'cols') { note(); M.tab = 'cols'; page(); } changed(); },
    less: function () { M.e.colors.splice(M.sel, 1); M.e.bright.splice(M.sel, 1); M.sel = Math.max(0, M.sel - 1); changed(); },
    quick: function (v) { M.e.colors[M.sel] = v; changed(); },
    set: function (v) { colours(M.sets[v][1], M.sets[v][3]); }, goes: function (v) { colours(M.goes[v][1], M.goes[v][3]); },
    shuffle: function () { var e = M.e, l = e.colors.map(function (c, i) { return [c, e.bright[i]]; }), was = e.colors.join(), n = 0, i, j, t; if (l.length < 2) return U.toast('Add another colour first.', true); do { for (i = l.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); t = l[i]; l[i] = l[j]; l[j] = t; } } while (l.map(function (x) { return x[0]; }).join() === was && n++ < 20); e.colors = l.map(function (x) { return x[0]; }); e.bright = l.map(function (x) { return x[1]; }); changed(); },
    // Extras
    top: function (v) { M.e.top = v; changed(); if (v) { var b = M.box.querySelector('.mk-on'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); } }, topcol: function (v) { M.e.topColor = v; changed(); },
    crisp: function (v) { M.e.crisp = !!v; changed(); }, turns: function (v) { M.e.turns = !!v; changed(); }, mirror: function (v) { M.e.mirror = !!v; changed(); },
    // Painting
    fill: function () { var x = {}; (M.kind === 'panels' ? M.places.map(function (p) { return p.id; }) : parts()).forEach(function (k) { x[k] = brush(); }); setMap(x); M.playing = false; changed(); },
    clear: function () { setMap({}); M.playing = false; changed(); },
    flip: function () { var old = map(), x = {}; parts().forEach(function (k) { if (old[k]) x[E.PARTS - 1 - k] = old[k]; }); setMap(x); M.playing = false; changed(); },
    shot: function (v) { M.shot = Number(v); M.playing = false; paint(); show(); }, playing: function () { M.playing = !M.playing; paint(); show(); },
    addshot: function () { var l = M.e.shots = M.e.shots || []; l.splice(M.shot, 0, copy(map())); M.shot++; M.playing = false; changed(); var b = M.box.querySelector('.mk-shots'); b.scrollLeft = b.scrollWidth; }, // as a copy, to change what should be different
    unshot: function () { var l = M.e.shots; if (M.shot) l.splice(M.shot - 1, 1); else M.e.panels = l.shift(); M.shot = Math.max(0, M.shot - 1); changed(); },
    wall: function () {
      var can = M.can.filter(function (x) { return dev(x).online; }); if (!M.on.length && !can.length) can = strips().filter(function (d) { return M.kind === 'strip' && d.online && (d.state || {}).on; }).map(function (d) { return d.id; });
      if (!M.on.length && !can.length) return U.toast(M.kind === 'strip' ? 'None of your strips are on. Switch one on first.' : 'It isn\'t answering right now.', true);
      M.on = M.on.length ? [] : can; paint(); push(); if (M.phone) U.toast(M.on.length ? 'It shows on the lights now.' : 'Only on this screen now.');
    },
    ask: function (v) { M.check = { id: v, way: null }; paint(); }, check: function () { tryWay('a'); }, saw: saw, hushed: function () { M.hushed = true; paint(); },
    nocheck: function () { var asked = M; M.check = null; if (!asked.asking) return changed(); leave(); return asked.back ? asked.back() : U.closeSheets(); },
    save: function (v, b) { if (M.id && kept() !== M.was) { M.ask = true; return paint(); } save(b); }, saveold: function (v, b) { save(b); }, savenew: function (v, b) { save(b, true); }, nosave: function () { M.ask = false; paint(); },
    delete: function () {
      if (!confirm('Delete this effect? A scene that uses it shows its first colour instead.')) return;
      var me = M; U.api('POST', '/api/effects/delete', { id: M.id }).then(function () { me.saved = true; U.toast('Deleted'); done(me, null); }, function (x) { U.toast(x.message, true); });
    }
  };
  $('sheetBody').addEventListener('click', function (ev) {
    var b = M && M.box && ev.target.closest('[data-mk]'), a = b && b.getAttribute('data-mk'); if (!b || !ACT[a]) return;
    M.noted = 0; M.touched = Date.now(); if (M.ask && !/^(save|saveold|savenew|nosave)$/.test(a)) M.ask = false;
    ACT[a](b.getAttribute('data-v'), b);
  });
  $('sheetBody').addEventListener('input', function (ev) {
    if (!M || !M.box) return;
    M.touched = Date.now(); var t = ev.target, v = Number(t.value), to = { mkSpeed: 'speed', mkSize: 'size', mkGlow: 'glow', mkMuch: 'topMuch' }[t.id];
    if (to) { M.e[to] = v; t.style.setProperty('--p', (v - t.min) / (t.max - t.min) * 100 + '%'); note(); show(); }
    if (t.id === 'mkBri') { M.e.bright[M.sel] = v; t.style.setProperty('--p', (v - 5) / 95 * 100 + '%'); M.box.querySelector('.bri span').textContent = v + '%'; note(); show(); }
    if (t.id === 'mkName') M.e.name = t.value;
  });
  $('sheetBody').addEventListener('change', function (ev) { var t = ev.target; if (!M || !M.box) return; if (t.id === 'mkPhoto') { if (t.files && t.files[0]) fromPhoto(t.files[0]); t.value = ''; } else if (/^mk(Bri|Speed|Size|Glow|Much)$/.test(t.id)) { M.noted = 0; paint(); } });

  // The colour wheel, putting the colours in another order, and painting the panels or the strip in the picture with a finger.
  var hold = null;
  function parts() { var l = []; for (var i = 0; i < E.PARTS; i++) l.push(i); return l; }
  function brush() { return E.hex(E.dim(E.rgb(M.e.colors[M.sel]), M.e.bright[M.sel] / 100)); } // with how bright that colour is
  function touch(ev) {
    if (!M || !hold) return;
    if (hold.wheel) { var p = U.wheelPoint(ev, hold.wheel); M.e.colors[M.sel] = U.hsHex(p.h, p.s); return changed(); }
    if (hold.dot !== undefined) return drag(ev);
    var r = M.stage.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * M.stage.width, y = (ev.clientY - r.top) / r.height * M.stage.height, at = M.board ? G.hit(M.stage, M.board, 0.9, x, y) : G.part(M.stage, x, y);
    if (at < 0) return; if (M.board) at = M.places[at].id;
    if (hold.last === at) return;
    var c = brush(), l = map(); if (hold.off === undefined) hold.off = l[at] === c; // tapped again: dark
    if (M.shot) M.e.shots[M.shot - 1] = l; else M.e.panels = l;
    hold.last = at; if (hold.off) delete l[at]; else l[at] = c;
    M.playing = false; note(); show();
  }
  // A colour is dragged to another place among the others.
  function drag(ev) {
    if (!hold.moved && Math.abs(ev.clientX - hold.x) + Math.abs(ev.clientY - hold.y) < 14) return;
    if (!hold.moved) { hold.moved = true; M.noted = 0; try { $('mkCols').setPointerCapture(ev.pointerId); } catch (x) {} }
    var best = -1, near = 1e9; [].forEach.call($('mkCols').querySelectorAll('[data-mk="col"]'), function (b, i) { var r = b.getBoundingClientRect(), d = Math.hypot(ev.clientX - r.left - r.width / 2, ev.clientY - r.top - r.height / 2); if (d < near) { near = d; best = i; } });
    if (best < 0 || best === hold.dot) return;
    [M.e.colors, M.e.bright].forEach(function (l) { l.splice(best, 0, l.splice(hold.dot, 1)[0]); }); M.sel = hold.dot = best; changed();
  }
  $('sheetBody').addEventListener('pointerdown', function (ev) {
    if (!M || !M.box) return;
    var w = ev.target.closest('[data-mkwheel]'), t = !w && painting() && !M.check && ev.target === M.stage, c = !w && !t && ev.target.closest('.mk-cols [data-mk="col"]');
    hold = null; if (c) { hold = { dot: Number(c.getAttribute('data-v')), x: ev.clientX, y: ev.clientY }; return; }
    if (!w && !t) return;
    hold = { wheel: w }; M.noted = 0; try { (w || M.stage).setPointerCapture(ev.pointerId); } catch (x) {}
    touch(ev); ev.preventDefault();
  });
  $('sheetBody').addEventListener('pointermove', touch);
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { var h = hold; if (!h) return; if (h.moved) setTimeout(function () { if (hold === h) hold = null; }, 60); else hold = null; if (M && M.box && !M.check && (h.wheel || h.last !== undefined)) paint(); }); }); // (a dot that was dragged isn't tapped as well)

  S.leave = leave;
  window.HubLights = { make: make, asks: asks, kindName: kindName, allOf: allOf, lab: S.lab, sorted: S.sorted, changed: dirty };
})();
