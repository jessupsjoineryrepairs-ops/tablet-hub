// The Effect Lab: all the effects of a light as moving pictures, to play with a tap. Nanoleaf panels are drawn as they hang, a Tapo strip as it lights the
// wall it hangs on (glow.js). core/lab.js says what a light can play. Making your own: maker.js, which uses the pictures and the small helpers from here.
(function () {
  'use strict';
  var U = window.HubUI, E = window.HubEffects, G = window.HubGlow, $ = U.$, esc = U.esc, state = U.state;
  var MOODS = ['Calm', 'Nature', 'Lively', 'Party', 'Christmas', 'New Year'];
  // What time of the year it is: those come first then. (Outside their time, "Surprise me" leaves them out.)
  function season() { var d = new Date(), m = d.getMonth(), day = d.getDate(); return (m === 11 && day > 25) || (m === 0 && day < 3) ? ['New Year', 'Christmas'] : m === 11 ? ['Christmas', 'New Year'] : []; }
  function moods() { var s = season(); return s.concat(MOODS.filter(function (x) { return s.indexOf(x) < 0; })); }
  var ICON = {
    rings: '<svg viewBox="0 0 24 24"><path d="M12 2l5 2.9v5.7L12 13.5 7 10.6V4.9z"/><path d="M6.5 12.4l4.7 2.7v5.4L6.5 23.2 1.8 20.5v-5.4z" opacity=".65"/><path d="M17.5 12.4l4.7 2.7v5.4l-4.7 2.7-4.7-2.7v-5.4z" opacity=".4"/></svg>',
    row: '<svg viewBox="0 0 24 24"><path d="M1 19L7 8l6 11z"/><path d="M8.6 7h11.6l-5.8 10.6z" opacity=".55"/></svg>',
    strip: '<svg viewBox="0 0 24 24"><rect x="1.5" y="9" width="21" height="6" rx="3" opacity=".35"/><circle cx="6" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18" cy="12" r="1.9"/></svg>',
    bulb: '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/><rect x="8.5" y="18.5" width="7" height="3" rx="1.5" opacity=".6"/></svg>',
    all: '<svg viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="8.5" height="8.5" rx="2.6"/><rect x="13" y="2.5" width="8.5" height="8.5" rx="2.6" opacity=".6"/><rect x="2.5" y="13" width="8.5" height="8.5" rx="2.6" opacity=".6"/><rect x="13" y="13" width="8.5" height="8.5" rx="2.6" opacity=".35"/></svg>',
    dice: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="8.5" r="1.6"/><circle cx="15.5" cy="15.5" r="1.6"/><circle cx="12" cy="12" r="1.6"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M12 20.5C5.5 15.7 3 12.6 3 9a4.7 4.7 0 0 1 9-2 4.7 4.7 0 0 1 9 2c0 3.6-2.5 6.7-9 11.5z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3v8"/><path d="M6.8 6.8a7.4 7.4 0 1 0 10.4 0"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.5 19z"/></svg>',
    brush: '<svg viewBox="0 0 24 24"><path d="M20.7 3.3a2 2 0 0 0-2.8 0L9 12.2l2.8 2.8 8.9-8.9a2 2 0 0 0 0-2.8z"/><path d="M7.7 13.6c-2.2 0-3.4 1.5-3.6 3.4-.1 1.3-.8 2-1.9 2.5C4 21.6 10.7 21.7 11 16.9z" opacity=".6"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 4.5L4 9l4.5 4.5"/><path d="M4 9h9.5a5.5 5.5 0 0 1 0 11H9"/></svg>',
    redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 4.5L20 9l-4.5 4.5"/><path d="M20 9h-9.5a5.5 5.5 0 0 0 0 11H15"/></svg>',
    bin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3.5c5 0 5 10 10 10H20l-2.5-2.5M20 17l-2.5 2.5"/><path d="M3 17h3.5c1.6 0 2.7-1 3.6-2.3M12.9 9.3C13.8 8 14.9 7 16.5 7H20l-2.5-2.5M20 7l-2.5 2.5"/></svg>',
    photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l5-4.5 3 2.5 4-4 4.5 4.5"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.9l11-6.8a1 1 0 0 0 0-1.8l-11-6.8a1 1 0 0 0-1.5.9z"/></svg>', stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
    turn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3.5-3.5"/><path d="M20 16H7l3.5 3.5"/></svg>'
  };
  var S = { maker: null }; // shared with maker.js; maker: the effect being made
  var L = null; // the Lab: which light, what it can play, and the pictures

  // ---- Which lights ----
  function kindOf(d) { return (d.state || {}).fxKind || 'strip'; }
  function kindName(kind) { return kind === 'panels' ? 'Nanoleaf' : allOf(kind).some(function (d) { return d.adapter === 'tapo'; }) ? 'Tapo strip' : 'light strip'; }
  function allOf(kind) { return Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.kind === 'light' && !d.needs && !d.hidden && U.has(d, 'color') && kindOf(d) === kind; }).sort(function (a, b) { return isStrip(b) - isStrip(a) || (a.room || '').localeCompare(b.room || '') || a.name.localeCompare(b.name); }); }
  function isStrip(d) { return !!d && d.adapter === 'tapo' && !!(d.info || {}).strip; }
  function dev(id) { return state.devices[id] || {}; }
  function open(cls) { $('settings').className = 'sheet hidden'; $('sheet').className = 'sheet studio ' + cls; state.openId = '_'; }
  function shut(mode, cls) { return state.sheetMode !== mode || $('sheet').className.indexOf(cls) < 0; } // closed, or something else came up in its place

  // Pictures that move, as long as their window is open: the big one as often as the screen shows a new picture (up to about sixty times a second), the small
  // ones half as often, and only those in sight. When the screen can't keep up (lag: how long it takes from one picture to the next) it goes a step down:
  // a big picture that is a little less sharp costs a lot less. Drawing never takes more than a few thousandths of a second, so a tap is answered at once.
  var STEPS = [{ sharp: 1.75, big: 13, few: 30 }, { sharp: 1.25, big: 13, few: 45 }, { sharp: 1, big: 30, few: 70 }], loop = { on: false, big: 0, turn: 0, last: 0, lag: 16, step: 0, since: 0, moved: -999, was: 0, pace: 16 };
  // While something scrolls nothing is redrawn: moving the page is all the screen has to do then ("make sure it's the best scrolling it can be", 30 December 2026). Only what is about
  // to come into sight gets its picture, a little at a time, and once the page stands still they all move on.
  document.addEventListener('scroll', function () { loop.moved = performance.now(); }, { capture: true, passive: true });
  function run() { if (!loop.on) { loop.on = true; loop.first = performance.now(); loop.last = 0; loop.lag = 16; loop.since = 0; loop.step = Math.max(0, loop.step - 1); requestAnimationFrame(beat); } } // (each time it opens, one step up is tried again)
  function clock() { return (Date.now() + (state.skew || 0)) / 1000; } // the hub's
  function beat(now) {
    var M = S.maker, me = M || S.guest || L; if (!me || !me.draw) { loop.on = false; return; }
    if (me === S.guest && !me.up()) { if (me.eye) me.eye.disconnect(); S.guest = null; requestAnimationFrame(beat); return; } // (the Lab may have opened in its place)
    if (M ? shut('maker', 'mk-sheet') : me !== S.guest && shut('lab', 'lab-sheet')) { loop.on = false; return M ? S.leave() : close(); }
    requestAnimationFrame(beat);
    var t = Date.now() / 1000 % 86400, began = performance.now(), l = me.cards, n = l.length, some = 0, i, c, spent = function () { return performance.now() - began; };
    if (now - loop.moved < 140) { // scrolling: what comes into sight has its picture first, then those in sight move on, as many as there is time for
      if (loop.was) loop.pace += (Math.min(120, now - loop.was) - loop.pace) * 0.1; loop.was = now; loop.last = 0; var room = loop.pace > 40 ? 2 : loop.pace > 24 ? 4 : 6;
      for (i = 0; i < n && spent() < room; i++) if ((c = l[i]).see && c.play && !c.drawn) { paintCard(me, c, t); c.at = now; }
      for (i = 0; i < n && spent() < room; i++) { c = l[loop.turn = (loop.turn + 1) % n]; if (c.see && c.play && !c.play.still && now - c.at > 60) { paintCard(me, c, t); c.at = now; } }
      for (i = 0; i < n && spent() < 2; i++) if ((c = l[i]).near && c.play && !c.drawn) { paintCard(me, c, t); c.at = now; }
      return;
    } loop.was = 0;
    if (loop.last) loop.lag += (Math.min(120, now - loop.last) - loop.lag) * 0.05; loop.last = now;
    if (loop.lag > 25 && loop.step < STEPS.length - 1 && now - loop.since > 1500) { loop.step++; loop.since = now; loop.lag = 16; } else if (!loop.since) loop.since = now;
    var how = STEPS[loop.step]; if (now - loop.big > (me.away ? 250 : how.big)) { loop.big = now; me.draw(); }
    for (i = 0; i < n && spent() < (now - loop.first < 400 ? 6 : 12); i++) if ((c = l[i]).near && c.play && !c.drawn) { paintCard(me, c, t); c.at = now; some++; } // (nearly) in sight: first
    for (i = 0; i < n && (!some || spent() < 8); i++) { c = l[loop.turn = (loop.turn + 1) % n]; if (c.see && c.play && !c.play.still && now - c.at > how.few) { paintCard(me, c, t); c.at = now; some++; } }
  }
  function paintCard(me, c, t) {
    var now = window.innerWidth + 'x' + window.innerHeight; if (c.fits !== now || c.el.width < 9) {
      // Measuring one makes the browser lay out the whole page, and giving it its size undoes that again. So all that are about to be seen are measured in one go, before the first gets its size.
      if (c.told !== now) me.cards.forEach(function (x) { if (x === c || (x.near && x.told !== now)) { x.wide = x.el.clientWidth; x.high = x.el.clientHeight; x.told = x.wide > 8 ? now : null; } });
      G.size(c.el, 1.5, c.wide, c.high); if (c.el.width > 8) c.fits = now; } c.drawn = true;
    var cols = c.play.at(t); if (c.own) me = c; if (me.board) G.wall(c.el, me.board, cols, { room: 0.96 }); else if (me.lamp) G.lamp(c.el, cols[0]); else G.strip(c.el, cols);
  }
  // Watches which small pictures are in sight, and which are near it (those are made ready). The others are hidden: each moving picture is a layer of its own for the browser, and with 130 of those scrolling stuttered. meet: called when one comes near.
  function watch(me, meet) {
    if (me.eye) me.eye.disconnect();
    var of = function (x) { return x.target.labCard; }, box = me.cards.length && scroller(me.cards[0].el), seen = new IntersectionObserver(function (l) { l.forEach(function (x) { if (of(x)) of(x).see = x.isIntersecting; }); }), near = new IntersectionObserver(function (l) { l.forEach(function (x) { var c = of(x); if (!c) return; c.near = x.isIntersecting; c.el.style.visibility = c.near ? '' : 'hidden'; if (c.near) meet(c); }); }, { root: box || null, rootMargin: '500px 0px' });
    me.eye = { disconnect: function () { seen.disconnect(); near.disconnect(); } };
    me.cards.forEach(function (c) { c.el.labCard = c; seen.observe(c.el); near.observe(c.el); });
  }
  function scroller(el) { while ((el = el.parentElement)) if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el; return null; }
  function drawBig(c, me, cols, o) { if (!c) return; var t = performance.now(), k = STEPS[loop.step].sharp; if (c.sharp !== k || t - (c.sized || -999) > 400) { G.size(c, k); c.sharp = k; c.sized = t; } // (measuring it for every picture made the browser lay out the page sixty times a second)
    if (me.board) G.wall(c, me.board, cols, Object.assign({ big: true, room: 0.9 }, o)); else if (me.lamp) G.lamp(c, cols[0], o.v); else G.strip(c, cols, o.v, { big: true, tap: o.tap }); }

  // ================= The Lab =================
  // The lights to choose from: each Nanoleaf, all Tapo strips together, and the other lights that can have a colour.
  function tabs() {
    var out = allOf('panels').map(function (d) { return { key: d.id, ids: [d.id], name: d.name, room: d.room, icon: 'rings', kind: 'panels', off: !d.online }; }), all = allOf('strip'), s = all.filter(isStrip), o = all.filter(function (d) { return !isStrip(d); });
    if (s.length) out.push({ key: 'strips', ids: s.map(id), name: s.length > 1 ? 'Tapo strips' : s[0].name, room: s.length > 1 ? s.length + ' strips' : s[0].room, icon: 'strip', kind: 'strip' });
    if (o.length) out.push({ key: 'others', ids: o.map(id), name: s.length || out.length ? 'Other lights' : 'Lights', room: o.length + (o.length === 1 ? ' light' : ' lights'), icon: 'bulb', kind: 'strip' });
    var every = [].concat.apply([], out.map(function (x) { return x.ids; })).filter(function (k) { return dev(k).adapter !== 'twinkly'; }); // (a tree has better ones of its own)
    if (out.length > 1 && every.length > 1) out.unshift({ key: 'all', ids: every, name: 'All lights', room: 'Together', icon: 'all', kind: 'all' });
    return out;
  }
  function together() { return L.tab.key === 'all'; }
  function id(d) { return d.id; }
  function pref(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('hubLab') || '{}')[k]; var o = JSON.parse(localStorage.getItem('hubLab') || '{}'); o[k] = v; localStorage.setItem('hubLab', JSON.stringify(o)); } catch (e) { return undefined; } }

  // device: open it on this light (otherwise the one from last time)
  // o: { id: the effect whose colours and speed are to be chosen, back: where to go after that }
  function lab(device, o) {
    if (S.maker) S.leave();
    var all = tabs(), was = o && o.tab || L && L.tab && L.tab.key, want = typeof device === 'string' ? device : null, tab = all.filter(function (x) { return want ? x.key !== 'all' && x.ids.indexOf(want) >= 0 : x.key === (was || pref('tab')); })[0] || all.filter(function (x) { return !x.off; })[0] || all[0];
    if (!tab) return U.toast('There are no lights with colours yet.', true);
    var keep = L && L.tab && L.tab.key === tab.key ? { filter: L.filter, top: L.top, on: L.on } : {};
    L = { tab: tab, cards: [], filter: keep.filter || 'All', top: keep.top || 0, on: keep.on || null, list: [], open: o && o.id, back: o && o.back, edit: o && o.list };
    if (want && tab.kind === 'strip') L.on = [want];
    state.sheetMode = 'lab'; open('lab-sheet'); pref('tab', tab.key);
    choose(); frame(); load();
  }
  // Which strips a tap plays on: those that are on, or else the ones from last time. Nothing is switched on that nobody asked for.
  function choose() {
    var ids = L.tab.ids.filter(function (x) { return dev(x).online; }), on = ids.filter(function (x) { return (dev(x).state || {}).on; }), last = (pref(together() ? 'onAll' : 'on') || []).filter(function (x) { return ids.indexOf(x) >= 0; });
    L.on = (L.on || []).filter(function (x) { return ids.indexOf(x) >= 0; });
    if (!L.on.length) L.on = on.length ? on : last.length ? last : ids.length === 1 ? ids : [];
  }
  function first() { return L.on[0] || L.tab.ids[0]; }
  function load() {
    var me = L; if (dev(L.tab.ids[0]).online === false && L.tab.kind === 'panels') { L.said = dev(L.tab.ids[0]).name + ' isn\'t answering right now. It may be switched off at the wall.'; }
    if (together()) return S.all.load(me, function () { if (L !== me) return; grid(); me.sig = null; change(); run(); }).catch(function (e) { if (L !== me) return; me.said = e.message; grid(); });
    U.api('GET', '/api/effects/lab?device=' + encodeURIComponent(first())).then(function (r) {
      if (L !== me) return;
      me.places = r.places; me.board = r.svg ? G.board(r.svg) : null; me.layout = r.layout; me.list = r.list; me.loved = r.loved || []; me.lamp = r.kind === 'strip' && me.tab.key === 'others'; me.o = { places: r.kind === 'panels' ? r.places : null, one: r.one };
      if (r.kind === 'panels') { var b = $('sheetBody').querySelector('.lx-tabs .sel svg'); if (b && r.layout === 'row') b.outerHTML = ICON.row; }
      grid(); me.sig = null; if (me.open) { var x = find(me.open); me.open = null; if (x) choices(x); else me.box.classList.remove('choosing'); } change(); run();
    }, function (e) { if (L !== me) return; me.said = e.message; me.open = null; me.box.classList.remove('choosing'); grid(); });
  }
  function change() { var p = L.edit && S.lists.get(L.edit); L.edit = null; if (p) S.lists.edit(L, p); } // (a playlist that is changed from another tab)
  function frame() {
    var all = tabs();
    $('sheetBody').innerHTML = '<div class="lx' + (L.open ? ' choosing' : '') + '"><div class="lx-top"><button class="mk-out" data-lx="unpick" aria-label="Back">‹</button><h2>Effect Lab</h2><div class="lx-tabs">' + all.map(function (x) {
      return '<button data-lx="tab" data-v="' + esc(x.key) + '" class="' + (x.key === L.tab.key ? 'sel' : '') + (x.off ? ' off' : '') + '">' + ICON[x.kind === 'panels' && (dev(x.ids[0]).info || {}).model === 'NL22' ? 'row' : x.icon] + '<span><b>' + esc(x.name) + '</b>' + (x.room ? '<small>' + esc(x.room) + '</small>' : '') + '</span></button>';
    }).join('') + '</div></div><div class="lx-main"><div class="lx-show"><div class="lx-stage' + (together() ? ' many' : '') + '">' + (together() ? S.all.tiles(L) : '<canvas></canvas>') + '<button class="lx-pow" data-lx="power" aria-label="On or off">' + ICON.power + '</button><span class="lx-tag"></span></div><div class="lx-now"></div><div class="lx-set"></div></div>' +
      '<div class="lx-pick"><div class="lx-chips"></div><div class="lx-grid"><p class="lx-wait">One moment…</p></div></div><div class="lx-cols"></div></div><div class="lx-mini"></div></div>';
    var sel = $('sheetBody').querySelector('.lx-tabs .sel'); if (sel) sel.parentNode.scrollLeft = Math.max(0, sel.offsetLeft - 16);
    L.box = $('sheetBody').querySelector('.lx'); L.stage = L.box.querySelector('.lx-stage canvas'); L.draw = drawLab;
    L.box.addEventListener('scroll', function (e) { if (L && !L.pre && /lx-(grid|main)/.test(e.target.className)) { L.top = e.target.scrollTop; L.away = L.top > 420 && /lx-main/.test(e.target.className); L.box.classList.toggle('deep', L.top > 330); } }, true); // (on a phone all of it scrolls)
  }
  function groups() { return sorted(L.list, L.loved, L.tab.kind, L.tab.key).filter(function (g) { return g[1].length || (g[0] === 'Yours' && !together()); }); }
  // [[name, effects]]: the way the Lab puts them in groups, for a light schedule too. key: 'others' for a lamp (it has only those that show one colour at a time), 'strips' for a strip.
  function sorted(list, loved, kind, key) {
    var all = list, lamp = key === 'others', shelves = kind === 'strip' && list.some(function (x) { return x.shelf; }), by = function (f) { return list.filter(f); };
    list = all.filter(function (x) { return !x.fold && !x.pick; }); // (left out of a strip's short list, or one that was chosen in other colours: only among the favourites)
    var hearts = ['Favourites', all.filter(function (x) { return loved.indexOf(x.id) >= 0; })];
    if (shelves) return [hearts, ['Yours', by(function (x) { return x.by === 'me'; })]].concat(['Calm', 'Nature', 'Lively', 'Party'].map(function (m) { return [m, by(function (x) { return x.shelf === m; }).sort(function (a, b) { return a.rank - b.rank; })]; }), [['All at once', by(function (x) { return x.by === 'simple'; }).sort(function (a, b) { return (a.rank || 99) - (b.rank || 99); })], ['Tapo\'s own', by(function (x) { return x.by === 'own'; })]]);
    return [['New', by(function (x) { return x.fresh; }).sort(function (a, b) { return a.fresh < b.fresh ? 1 : a.fresh > b.fresh ? -1 : 0; })], hearts, ['Yours', by(function (x) { return x.by === 'me'; })]].concat(moods().map(function (m) { return [m, by(function (x) { return x.mood === m && (lamp || x.by !== 'simple'); })]; }),
      [[kind === 'panels' ? 'Nanoleaf\'s own' : key === 'strips' ? 'Tapo\'s own' : 'Built in', by(function (x) { return x.by === 'own'; })], ['All at once', by(function (x) { return x.by === 'simple' && !(lamp && x.mood); })]]);
  }
  function grid() {
    var gs = groups(), box = L.box.querySelector('.lx-grid'), chips = L.box.querySelector('.lx-chips'); L.cards = [];
    if (L.filter !== 'All' && (L.filter !== 'Playlists' || L.mk) && !gs.some(function (g) { return g[0] === L.filter; })) L.filter = 'All';
    chips.innerHTML = (L.mk ? ['All'] : ['All', 'Playlists']).concat(gs.map(function (g) { return g[0]; })).map(function (n) { return '<button data-lx="filter" data-v="' + esc(n) + '" class="' + (n === L.filter ? 'sel' : '') + '">' + (n === 'Favourites' ? '♥ ' : '') + esc(n) + '</button>'; }).join('');
    var card = function (x) { return together() ? S.all.card(L, x) : '<button class="lx-card" data-lx="play" data-v="' + esc(x.id) + '"><canvas></canvas><b>' + esc(x.name) + '</b></button>'; }, make = L.mk ? '' : '<button class="lx-card new" data-lx="new"><i>+</i><b>Make your own</b></button>';
    var show = L.filter === 'All' ? gs.filter(function (g) { return g[0] !== 'Favourites' && g[0] !== 'New' && g[1].length; }) : gs.filter(function (g) { return g[0] === L.filter; });
    box.innerHTML = (L.said ? '<p class="lx-wait">' + esc(L.said) + '</p>' : '') + (L.list.length ? show.map(function (g) { return '<h4>' + esc(g[0]) + '</h4>' + (g[0] === 'Yours' ? make : '') + g[1].map(card).join(''); }).join('') : '');
    box.classList.toggle('wide', together()); if (L.filter === 'Playlists' && L.list.length) { box.innerHTML = S.lists.html(L); S.lists.pics(L, box); } else if (L.mk) S.lists.marks(L);
    if (L.filter === 'Playlists') { /* (they have their pictures) */ } else if (together()) S.all.cards(L, box); else [].forEach.call(box.querySelectorAll('.lx-card[data-v]'), function (b) { var x = find(b.getAttribute('data-v')); L.cards.push({ el: b.querySelector('canvas'), x: x, see: false }); });
    watch(L, meet); L.sig = null; if (!L.pre) goBack(); run();
    if (!L.ahead && !together() && L.filter !== 'Playlists') { L.ahead = true; L.cards.forEach(function (c) { if (c.x.film && !c.x.films) fetchFilm(L, c.x, function () {}, c.id, true); }); } // the others while there is nothing to do, so they are there before you are
  }
  S.sorted = sorted;
  function find(v) { return L.list.filter(function (x) { return x.id === v; })[0] || null; }
  // Its picture is about to be seen: painted ones first need their frames from the hub, one at a time.
  function meet(c) { meetIn(L, c); }
  function meetIn(me, c) {
    var got = function () { c.play = G.quick(G.player(c.x, c.o || me.o), c.x.films ? 1 : paceOf(c.x.tempo)); if (c.play.still && !c.own) c.el.parentNode.classList.add('stands'); wornBy(me, c); }; // (one that is made to stand still says so)
    if (c.play) return; if (!c.x.film || c.x.films) return got(); if (!c.asked) { c.asked = true; fetchFilm(me, c.x, got, c.id); }
  }
  // The one that plays in other colours or at another speed: its picture has those as well, for as long as it does ("make sure that they're all playing what the effect actually shows on the
  // hub", 2 January 2027). me.wear: { id: whose picture, colors: none = as it was made, speed }
  function wornBy(me, c) {
    var w = me.wear, x = c.x, key = w && w.id === x.id && (w.colors || (w.speed || 50) !== (x.tempo || 50)) ? JSON.stringify([w.colors, w.speed]) : ''; if (!c.play || (c.worn || '') === key) return;
    if (!c.worn) c.plain = c.play; c.play = key ? dress(x, c.o || me.o, { set: w.colors && ['', w.colors], speed: w.speed || 50 }) : c.plain; c.worn = key; c.drawn = false;
  }
  function wear(me, w) { me.wear = w; me.cards.forEach(function (c) { wornBy(me, c); }); }
  // The frames of painted ones come from the hub, two at a time: what was asked for last goes first, as that is what is in sight now. ahead: only when there is nothing else to get.
  function fetchFilm(me, x, then, id, ahead) { // id: the light it's for, when they're not all the same
    var w = { me: me, x: x, then: then, id: id, ahead: ahead }; me.line = me.line || { wait: [], ahead: [], busy: 0 }; if (ahead) me.line.ahead.push(w); else me.line.wait.push(w); nextFilm(me.line);
  }
  function nextFilm(q) {
    var w, me, x, id, done; if (q.busy > 1) return; w = q.wait.pop() || (q.busy ? null : q.ahead.shift()); if (!w) return; x = w.x; id = w.id; me = w.me;
    if (x.films) { w.then(); return nextFilm(q); } if (L !== me && S.guest !== me) return nextFilm(q); // (that page is gone)
    q.busy++; done = function () { q.busy--; w.then(); nextFilm(q); };
    U.api('GET', '/api/effects/film?device=' + encodeURIComponent(id || me.tab.ids[0]) + '&id=' + encodeURIComponent(x.id)).then(function (r) { x.films = r.films; x.at = paceOf(x.id === (dev(id || me.tab.ids[0]).state || {}).effect && !id ? (dev(me.tab.ids[0]).state || {}).tempo : x.tempo); done(); }, function () { if (!x.films && !w.ahead) x.film = false; done(); }); nextFilm(q);
  }
  // The same moving pictures on another page (plan.js, and a light's effects in app.js): every canvas in the box with an effect's name on it (data-fx). r: what the hub said about this light's
  // effects, up: is that page still there? When a page is only written anew, the pictures it had are put back, so they don't blink.
  function gallery(box, r, d, up, worn) { // worn: gives what it plays now, as in wornBy
    var was = S.guest, me = { cards: [], board: r.svg ? G.board(r.svg) : null, lamp: r.kind === 'strip' && !isStrip(d), o: { places: r.kind === 'panels' ? r.places : null, one: r.one }, tab: { ids: [d.id] }, draw: function () {}, up: up, r: r }, had = {};
    if (was && was.r === r) was.cards.forEach(function (c) { had[c.x.id] = c; });
    if (was && was.eye) was.eye.disconnect(); if (was) me.line = was.line; S.guest = me;
    [].forEach.call(box.querySelectorAll('canvas[data-fx]'), function (c) { var x = r.list.filter(function (y) { return y.id === c.getAttribute('data-fx'); })[0], k = had[c.getAttribute('data-fx')]; if (!x) return; delete had[x.id];
      if (k) { c.parentNode.replaceChild(k.el, c); me.cards.push({ el: k.el, x: x, play: k.play, plain: k.plain, worn: k.worn, see: false }); } else me.cards.push({ el: c, x: x, see: false }); });
    if (worn) { me.wear = worn(); me.draw = function () { var t = performance.now(); if (t - (me.looked || 0) < 200) return; me.looked = t; wear(me, worn()); }; me.cards.forEach(function (c) { wornBy(me, c); }); }
    watch(me, function (c) { meetIn(me, c); }); run();
  }
  // What it plays now, or was just told to. While a playlist is made: the one that was tapped last (L.mk.see), which is only shown here.
  function current() {
    if (L.mk && L.mk.see) return { id: L.mk.see, since: 0, on: true, color: null, bri: 100, online: true };
    if (together()) return S.all.current(L);
    var d = dev(first()), s = d.state || {};
    if (L.want && (s.effect === L.want.id || Date.now() - L.want.at > 9000)) L.want = null;
    return { id: L.want ? L.want.id : s.on ? s.effect : null, since: L.want && s.effect !== L.want.id ? 0 : s.since, on: L.want ? true : !!s.on, color: s.color || s.white || (s.on ? '#ffd2a0' : null), bri: s.brightness, online: d.online !== false };
  }
  // The speed it was given on that light (core/tempo.js): the picture goes as fast.
  function paceOf(n) { return n == null || Math.abs(n - 50) <= 3 ? 1 : Math.pow(3, (n - 50) / 50); }
  function tempoOf() { var y = L.mk && L.mk.see; if (y && !together() && (dev(first()).state || {}).effect !== y) return paceOf((find(y) || {}).tempo); return together() ? 1 : paceOf((dev(first()).state || {}).tempo); }
  function drawLab() {
    if (L.pre) return drawPre();
    var c = current(), x = c.id && find(c.id); if (!x && L.o && /^my:p/.test(c.id || '') && L.asked !== c.id) { L.asked = c.id; load(); } // (one that was just chosen in other colours: the list learns it, so that it has a name and a picture)
    var sig = JSON.stringify([c.id, tempoOf(), c.on, !x && c.color, L.on, c.online, L.loved, (S.lists.running(L) || {}).name, !!(L.mk && L.mk.see), !!L.want, ((dev(first()) || {}).state || {}).how]);
    if (sig !== L.sig) { L.sig = sig; now(c, x); }
    if (!together() && (!L.play || !L.o)) return;
    var v = c.on ? 0.35 + 0.65 * (c.bri == null ? 100 : c.bri) / 100 : 0.12, range = L.box.querySelector('.lx-bri input'); if (range && c.on && !L.sliding && c.bri != null && Number(range.value) !== c.bri) { range.value = c.bri; range.style.setProperty('--p', c.bri + '%'); }
    if (together()) return S.all.draw(L);
    // The panels as they are on the wall this very moment, once the hub has said when it began.
    if (L.is !== c.id) { L.is = c.id; L.from = clock(); }
    drawBig(L.stage, L, L.play.at(Math.max(0, clock() - (c.since ? c.since / 1000 : L.from) - (L.play.lead || 0))), { v: v });
  }
  function now(c, x) {
    var tile = x && x.pick && !L.cards.some(function (y) { return y.x && y.x.id === c.id; }) ? x.pick : c.id; // (in other colours: the one it was made from)
    if (!together()) wear(L, c.on && x && !(L.mk && L.mk.see) ? { id: tile, colors: tile === c.id ? null : x.chosen, speed: (dev(first()).state || {}).tempo } : null);
    var box = L.box, love = x && L.loved.indexOf(x.id) >= 0, many = L.tab.ids.length > 1 && !together(), look;
    [].forEach.call(box.querySelectorAll('.lx-card[data-v]'), function (b) { b.classList.toggle('sel', b.getAttribute('data-v') === tile); });
    box.querySelector('.lx-pow').classList.toggle('on', c.on); box.querySelector('.lx-tag').textContent = L.mk && L.mk.see ? 'Preview' : !c.online ? 'Not answering' : L.want ? 'Starting…' : c.on ? (S.lists.running(L) ? 'Playlist: ' + S.lists.running(L).name : 'Playing now') : 'Off'; box.querySelector('.lx-tag').className = 'lx-tag' + (c.on && c.online && !L.want ? ' on' : '');
    if (L.o) { look = x || { still: E.rgb(c.color || '#1a1a28') }; if (x && x.films && x.at !== tempoOf()) x.films = null; L.play = x && x.films ? G.player(look, L.o) : G.quick(G.player(look, L.o), tempoOf()); if (x && x.film && !x.films) (function (me) { fetchFilm(me, x, function () { me.sig = null; }); })(L); }
    var heart = x ? '<button class="lx-love' + (love ? ' on' : '') + '" data-lx="love" aria-label="' + (love ? 'Not a favourite any more' : 'Make it a favourite') + '">' + ICON.heart + '</button>' : '';
    if (!L.mk) box.querySelector('.lx-mini').innerHTML = x ? '<b>' + esc(x.name) + '</b>' + heart + (canChoose(x) ? '<button class="lx-love" data-lx="tune" aria-label="Colours and speed">' + ICON.brush + '</button>' : x.like ? '<button class="lx-love" data-lx="edit" aria-label="' + (x.by === 'me' ? 'Change it' : 'Make my own version') + '">' + ICON.pen + '</button>' : '') : '';
    box.querySelector('.lx-now').innerHTML = '<div class="lx-name"><h3>' + esc(x ? x.name : together() ? (c.on ? 'Each plays its own' : 'All off') : c.on ? (c.id ? 'An effect from another app' : 'One plain colour') : 'Off') + '</h3>' + heart + '</div>' +
      '<p>' + esc(x ? x.about || (x.like && (E.moveOf(x.like) || {}).about) || 'Tap another to change it.' : together() ? 'Tap the lights you want, then a theme.' : 'Tap one of the pictures to play it.') + '</p>' + (!together() && ((dev(first()) || {}).state || {}).how ? '<p class="lx-how">' + esc(dev(first()).state.how) + '</p>' : '') +
      '<label class="lx-bri"><span>Brightness</span><input type="range" min="1" max="100" value="' + (c.bri || 100) + '" style="--p:' + (c.bri || 100) + '%" data-lx-bri></label>' +
      (many ? '<div class="lx-on"><span>Play on</span>' + L.tab.ids.map(function (k) { return '<button data-lx="on" data-v="' + esc(k) + '" class="' + (L.on.indexOf(k) >= 0 ? 'sel' : '') + '"' + (dev(k).online ? '' : ' disabled') + '>' + esc(dev(k).name) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="lx-acts">' + (x && canChoose(x) ? '<button class="btn" data-lx="tune">' + ICON.brush + 'Colours and speed</button>' : x && x.like ? '<button class="btn" data-lx="edit">' + ICON.pen + 'Change it</button>' : '') + '<button class="btn" data-lx="dice">' + ICON.dice + 'Surprise me</button>' + (together() ? '' : '<button class="btn primary" data-lx="new">' + ICON.plus + 'Make your own</button>') + '</div>';
  }
  function play(x) {
    if (together()) { S.all.play(L, x); return drawLab(); }
    var ids = L.on.filter(function (k) { var l = (dev(k).state || {}).effects; return dev(k).online && (!l || l.some(function (e) { return e.id === x.id; })); }), ask;
    if (!ids.length) { var on = L.box.querySelector('.lx-on'); if (on) { on.classList.remove('nudge'); void on.offsetWidth; on.classList.add('nudge'); } return U.toast(L.tab.ids.length > 1 ? 'First tap which of them it should play on.' : 'It isn\'t answering right now.', true); }
    ask = ids.map(dev).filter(function (d) { return HubLights.asks(d, x.id); })[0];
    if (ask) return HubLights.make({ device: ask.id, check: true, play: x.id, on: ids, back: lab });
    L.want = { id: x.id, at: Date.now() }; L.sig = null; pref('on', L.tab.kind === 'strip' ? ids : pref('on') || []);
    drawLab(); // at once
    ids.forEach(function (k) { var me = L; U.act(k, 'effect', x.id).catch(function () { if (L === me && me.want && me.want.id === x.id) { me.want = null; me.sig = null; } }); });
  }

  // ---- "Colours and speed" of the effect that plays ----
  // "I want to be able to choose that effect and then have a choice to change the colours, the colour schemes of that effect, and then the speed of it, and then it just plays on my lights"
  // (30 December 2026). It came between the tap and the lights then, and that same day: "I don't want that. Whatever I press is what plays." So a tap plays at once, and this is a button of its own. L.pre: { x: the effect, set: the scheme (null: as it was made), speed: 1-100, show: which schemes }
  function xmas() { var d = new Date(); return d.getMonth() === 11 && d.getDate() < 27; }
  function parted(x) { return x.parts ? Object.keys(x.parts).map(function (k) { return x.parts[k]; }) : [x]; }
  function canColour(x) { return parted(x).some(function (p) { return p.tint || p.from; }); }
  function canChoose(x) { return canColour(x) || (!!L.tab && L.tab.kind === 'panels'); } // (one of a Nanoleaf's own: only its speed)
  function setsOf(b) { return (b.own || []).map(function (o) { return [o[0], o[1], 'own']; }).concat(HubSchemes.LIST.filter(function (z) { return xmas() || z[2] !== 'x'; }), xmas() ? [] : HubSchemes.LIST.filter(function (z) { return z[2] === 'x'; })); }
  function madeOf(x) { var lit = (x.colors || []).filter(function (c) { return Math.max.apply(null, E.rgb(c)) > 90; }); return lit.length ? lit.slice(0, 6) : ['#8b7cff', '#ff4d9d', '#ffb347']; }
  function choices(x) {
    var is = current().id === x.id && !together() ? (dev(first()).state || {}).tempo : null, b = x.pick && find(x.pick) || x, s = x.chosen && HubSchemes.find(x.chosen), speed = is || x.tempo || 50;
    L.pre = { x: b, was: x, set: x.chosen ? s || [x.name.split(' · ')[1] || 'My colours', x.chosen] : null, speed: speed, from: speed, show: 'All' }; L.shown = null;
    if (!L.pre.sets) L.pre.sets = setsOf(b); // (the Christmas ones go last when it's over)
    L.box.classList.add('choosing'); L.box.classList.remove('deep'); L.away = false; setHtml(); schemes(); L.box.querySelector('.lx-main').scrollTop = 0; run();
  }
  function setHtml() {
    var p = L.pre, many = L.tab.ids.length > 1 && !together();
    L.box.querySelector('.lx-set').innerHTML = '<h3>' + esc(p.x.name) + '</h3><p>' + esc(p.x.about || '') + '</p>' +
      '<label class="lx-bri lx-tempo"><span>Speed</span><small>Slower</small><input type="range" min="1" max="100" value="' + p.speed + '" style="--p:' + p.speed + '%" data-lx-tempo><small>Faster</small></label>' +
      (many ? '<div class="lx-on"><span>Play on</span>' + L.tab.ids.map(function (k) { return '<button data-lx="on" data-v="' + esc(k) + '" class="' + (L.on.indexOf(k) >= 0 ? 'sel' : '') + '"' + (dev(k).online ? '' : ' disabled') + '>' + esc(dev(k).name) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="lx-acts"><button class="btn primary big" data-lx="go">Done</button>' + (together() || !p.x.like ? '' : '<button class="btn" data-lx="more">' + ICON.pen + 'Change more</button>') + '</div>';
  }
  function schemes() {
    var p = L.pre, box = L.box.querySelector('.lx-cols'), own = p.x.own && p.x.own.length, top = box.querySelector('.lx-sch'), at = top ? top.scrollTop : 0;
    if (!canColour(p.x)) { box.innerHTML = '<div class="lx-sch"><p class="lx-wait">This one was made in the Nanoleaf app, so its colours can only be changed there. You can still choose how fast it goes.</p></div>'; return; }
    var names = ['All'].concat(HubSchemes.GROUPS.map(function (g) { return g[0]; }), own ? ['Made for it'] : []), test = (HubSchemes.GROUPS.filter(function (g) { return g[0] === p.show; })[0] || [])[1], key = p.set && p.set[1].join(), done = false;
    var one = function (s, i) { var sel = !done && key === s[1].join(); if (sel) done = true; return HubSchemes.tile('data-lx="scheme" data-v="' + i + '"', s, sel ? 'sel' : ''); }, all = p.sets.map(function (s, i) { return [s, i]; }), of = function (f) { return all.filter(f).map(function (z) { return one(z[0], z[1]); }).join(''); }, ready = function (z) { return z[0][2] !== 'own'; }, mine = function (z) { return z[0][2] === 'own'; };
    var made = madeOf(p.x), list = p.show === 'Made for it' ? of(mine) : p.show !== 'All' ? of(function (z) { return ready(z) && test.test(z[0][2]); }) : of(ready) + (own ? '<h4>Made for this effect</h4>' + of(mine) : '');
    box.innerHTML = '<div class="lx-chips">' + names.map(function (n) { return '<button data-lx="schemes" data-v="' + n + '" class="' + (n === p.show ? 'sel' : '') + '">' + n + '</button>'; }).join('') + '</div><div class="lx-sch">' +
      (p.set && !done && p.show === 'All' ? HubSchemes.tile('data-lx="scheme" data-v="now"', p.set, 'sel') : '') + (p.show === 'All' ? HubSchemes.tile('data-lx="scheme" data-v=""', ['As it was made', made], p.set ? '' : 'sel') : '') + list + '</div>';
    box.querySelector('.lx-sch').scrollTop = at; HubSchemes.paint(box);
  }
  // How it looks like that. x: what the hub said of it, or its part on one kind of light
  function dress(x, o, q) { // q: these colours and this speed, instead of those that are being chosen
    var p = q || L.pre || { speed: x.tempo || 50 }, set = p.set && p.set[1], k = paceOf(p.speed), f;
    if (x.films) { f = set && x.from ? E.recolour(x.from, set) : null; return G.quick(G.player({ films: f ? x.films.map(function (l) { return l.map(function (c) { return [f(c[0]), c[1]]; }); }) : x.films }, o), k / (x.at || 1)); }
    return G.quick(G.player(set && x.tint ? { like: E.tint(x.tint === true ? x.like : x.tint, set) } : x, o), k);
  }
  function drawPre() {
    // "Playing now" only once the light has taken it: it said so on top of an error (2 January 2027).
    var p = L.pre, tag = L.box.querySelector('.lx-tag'), says = p.is || (L.want && current().id ? 'Starting…' : 'Playing now'); if (tag.textContent !== says) { tag.textContent = says; tag.className = 'lx-tag' + (says === 'Playing now' ? ' on' : ''); }
    if (together()) return S.all.draw(L);
    var key = JSON.stringify([p.x.id, p.set && p.set[1], p.speed, !!p.x.films, p.x.at]); if (!L.o) return;
    if (p.key !== key) { p.key = key; p.play = dress(p.x, L.o); p.began = p.began || clock(); if (p.x.film && !p.x.films) fetchFilm(L, p.x, function () {}); }
    drawBig(L.stage, L, p.play.at(clock() - p.began), { v: 1 });
  }
  function unpick() { L.pre = null; L.sig = null; L.box.classList.remove('choosing'); L.box.querySelector('.lx-cols').innerHTML = L.box.querySelector('.lx-set').innerHTML = ''; goBack(); }
  // To where the list was before ("I want to be in the last place I was").
  function goBack() { L.box.querySelector('.lx-grid').scrollTop = L.box.querySelector('.lx-main').scrollTop = L.top; }
  function done() { var back = L.back; if (!back) return unpick(); close(); L = null; back(); }
  var CHOOSE = {
    unpick: function () { if (L.mk) S.lists.back(L); else if (L.pre) done(); }, tune: function () { var x = find(current().id); if (x) choices(x); },
    schemes: function (v) { L.pre.show = v; var s = L.box.querySelector('.lx-sch'); if (s) s.scrollTop = 0; schemes(); },
    scheme: function (v, b) { if (v === 'now') return; L.pre.set = v === '' ? null : L.pre.sets[Number(v)]; [].forEach.call(L.box.querySelectorAll('.lx-sch .sch'), function (x) { x.classList.toggle('sel', x === b); }); live(); },
    more: function () { var p = L.pre, x = p.x, like = p.set && x.tint ? E.tint(x.tint === true ? x.like : x.tint, p.set[1]) : p.set && x.from ? Object.assign({}, x.like, { colors: p.set[1] }) : x.like, back = L.back; HubLights.make(x.by === 'me' && !p.set && p.speed === p.from ? { id: x.id, device: first(), on: L.on, back: back || lab } : { like: like, name: x.name, device: first(), on: L.on, quick: paceOf(p.speed), back: back || lab }); },
    go: function () { if (L.pre.late) { clearTimeout(L.pre.late); send(L.pre); } done(); }
  };
  // Whatever is pressed is what plays: other colours or another speed go to the lights as they are picked. (A slider or a few taps in a hurry: only the last.)
  function live() { var p = L.pre; clearTimeout(p.late); p.late = setTimeout(function () { if (L && L.pre === p) send(p); }, 220); }
  function send(p) {
    var x = p.x, all = together(), me = L, ids = all ? S.all.chosen(L) : L.on.filter(function (k) { var l = (dev(k).state || {}).effects; return dev(k).online && (!l || l.some(function (e) { return e.id === x.id; })); }), body; p.late = 0;
    if (!ids.length) { var on = L.box.querySelector(all ? '.lx-lights' : '.lx-set .lx-on'); if (on) { on.classList.remove('nudge'); void on.offsetWidth; on.classList.add('nudge'); } return U.toast(L.tab.ids.length > 1 ? 'First tap which of them it should play on.' : 'It isn\'t answering right now.', true); }
    body = { items: ids.map(function (k) { return { device: k, id: all ? x.parts[L.kinds[k].kind].id : x.id }; }), colors: p.set ? p.set[1] : undefined, scheme: p.set ? p.set[0] : undefined, speed: all && p.speed === p.from ? undefined : p.speed };
    if (!all) pref('on', L.tab.kind === 'strip' ? ids : pref('on') || []);
    var turn = p.turn = (p.turn || 0) + 1, is = function (t) { if (p.turn === turn) p.is = t; }; is('Starting…');
    U.api('POST', '/api/effects/play', body).then(function (r) { is('Playing now'); if (r.failed && r.failed.length) U.toast(r.failed.join('. '), true); if (all && L === me) { L.want = null; L.sig = null; } }, function (e) { is('Not playing'); U.toast(e.message, true); });
  }

  function close() { if (!L) return; if (L.eye) L.eye.disconnect(); L.eye = null; L.draw = null; L.cards = []; }

  $('sheetBody').addEventListener('click', function (ev) {
    var b = state.sheetMode === 'lab' && L && ev.target.closest('[data-lx]'); if (!b) return;
    var a = b.getAttribute('data-lx'), v = b.getAttribute('data-v'), d = dev(first()), x, i;
    if (a === 'tab') { if (v !== L.tab.key) { pref('tab', v); close(); L = null; lab(); } return; }
    if (a === 'filter') { L.filter = v; L.top = 0; return grid(); }
    if (a === 'play') return (x = find(v)) && (L.mk ? S.lists.tap(L, x) : play(x));
    if (/^pl-/.test(a)) return S.lists.click(L, a, v);
    if (CHOOSE[a]) return CHOOSE[a](v, b);
    if (a === 'dice') { var from = L.list.filter(function (y) { return y.id !== current().id && !y.fold && !y.pick && (L.filter === 'All' ? (y.by !== 'simple' || L.tab.key === 'others') && (!/Christ|New Y/.test(y.mood) || season().indexOf(y.mood) >= 0) : L.cards.some(function (c) { return c.x === y; })); }); return from.length ? play(from[Math.floor(Math.random() * from.length)]) : undefined; }
    if (a === 'power') { L.want = null; var on = together() ? !L.on.some(S.all.lit) : !(d.state || {}).on; return (L.on.length ? L.on : [first()]).forEach(function (k) { U.act(k, 'power', on).catch(function () {}); }); }
    if (a === 'on') { i = L.on.indexOf(v); var was = first(); if (i < 0) L.on.push(v); else L.on.splice(i, 1); L.want = null; L.sig = null; if (L.mk) S.lists.form(L); if (L.pre) { setHtml(); if (i < 0) live(); } pref(together() ? 'onAll' : 'on', L.on); return L.tab.key === 'others' && first() !== was ? load() : undefined; } // (each brand has its own list)
    if (a === 'love') { x = find(current().id); if (!x) return; var me = L; return U.api('POST', '/api/effects/love', { id: x.id, on: L.loved.indexOf(x.id) < 0 }).then(function (r) { if (L !== me) return; me.loved = r.loved; grid(); }, function (e) { U.toast(e.message, true); }); }
    if (a === 'new') return HubLights.make({ device: L.tab.kind === 'panels' ? L.tab.ids[0] : null, kind: L.tab.kind, on: L.tab.kind === 'strip' ? L.on : null, back: lab });
    if (a === 'edit') { x = find(current().id); if (x) HubLights.make(x.by === 'me' ? { id: x.id, device: first(), on: L.on, back: lab } : { like: x.like, name: x.name, device: first(), on: L.on, quick: tempoOf(), back: lab }); }
  });
  $('sheetBody').addEventListener('input', function (ev) {
    if (state.sheetMode === 'lab' && L && L.pre && ev.target.hasAttribute('data-lx-tempo')) { L.pre.speed = Number(ev.target.value); if (Math.abs(L.pre.speed - 50) <= 3) L.pre.speed = 50; ev.target.style.setProperty('--p', ev.target.value + '%'); live(); return; }
    if (state.sheetMode !== 'lab' || !L || !ev.target.hasAttribute('data-lx-bri')) return;
    var v = Number(ev.target.value); ev.target.style.setProperty('--p', v + '%'); clearTimeout(L.sliding); (function (me) { me.sliding = setTimeout(function () { me.sliding = 0; }, 2500); })(L);
    (together() ? L.on.filter(S.all.lit) : L.on.length ? L.on : [first()]).forEach(function (k) { U.slideSend(k, 'brightness', v); });
  });

  window.HubLab = Object.assign(S, { gallery: gallery, ICON: ICON, dev: dev, allOf: allOf, isStrip: isStrip, kindOf: kindOf, kindName: kindName, clock: clock, open: open, run: run, watch: watch, drawBig: drawBig, lab: lab, closeLab: close, dress: dress, canColour: canColour, sets: setsOf, made: madeOf, grid: grid, lab_: function () { return L; } });
})();
