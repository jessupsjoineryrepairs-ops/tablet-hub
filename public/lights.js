// The Effect Lab: all the effects of a light as moving pictures, to play with a tap (lab), and the maker for your own (make). Nanoleaf panels are drawn as
// they hang, a Tapo strip as it lights the wall behind a TV (glow.js). What is being made shows on the real lights at the same time. effects.js says how a
// movement looks; the hub keeps what is saved (core/myfx.js) and offers it on the lights it was made for; core/lab.js says what a light can play.
(function () {
  'use strict';
  var U = window.HubUI, E = window.HubEffects, G = window.HubGlow, $ = U.$, esc = U.esc, state = U.state;
  // Ready-made sets of colours.
  var SETS = [
    ['Christmas', ['#ff0000', '#00c81e', '#ff8c00', '#ffffff']], ['Snow and pine', ['#ffffff', '#0a7828', '#bee6ff', '#00c850']], ['Candy cane', ['#ff0000', '#ffffff']],
    ['Santa', ['#ff0000', '#ffffff', '#ffb400']], ['Rainbow', ['#ff0000', '#ff9600', '#ffe600', '#00d23c', '#0078ff', '#9600ff']], ['Sunset', ['#ff3c00', '#ff9600', '#ff2878', '#8c28c8']],
    ['Sunrise', ['#ff2850', '#ff7828', '#ffc83c', '#fff0c8']], ['Savannah', ['#ffb400', '#ff6400', '#b42800', '#7a1e3c']], ['Beach', ['#00c8dc', '#ffe6a0', '#ff965a', '#0082c8']],
    ['Ocean', ['#0028c8', '#0096ff', '#00dcc8', '#bef0ff']], ['Tropical', ['#00dc96', '#ffdc00', '#ff3c78', '#00a0ff']], ['Forest', ['#0a5a14', '#3cc828', '#c8dc28', '#00785a']],
    ['Northern lights', ['#00ff82', '#00c8b4', '#5028ff', '#b400c8']], ['Fire', ['#ff1e00', '#ff6e00', '#ffb428']], ['Candlelight', ['#ff8c28', '#ffaa46', '#ff6e14']],
    ['Ice', ['#0a3cff', '#64beff', '#ffffff']], ['Galaxy', ['#1e00a0', '#7800ff', '#ff28b4', '#0050ff']], ['Lavender', ['#9664ff', '#c8a0ff', '#ff96dc']],
    ['Candy', ['#ff4696', '#ffffff', '#78dcff', '#c896ff']], ['Unicorn', ['#ff78c8', '#a078ff', '#5ad2ff', '#fff08c']], ['Bubblegum', ['#ff50a0', '#ff96c8', '#6ee6ff']],
    ['Neon', ['#ff00c8', '#00ffdc', '#aaff00', '#7800ff']], ['Party', ['#ff0078', '#00c8ff', '#ffc800', '#7800ff', '#00e664']], ['Gaming', ['#ff0032', '#7800ff', '#0050ff']],
    ['Kiwi', ['#78c800', '#c8f03c', '#5a3200', '#f0ffc8']], ['Pōhutukawa', ['#ff0a28', '#c80014', '#0a7832', '#ffd200']], ['Lemon and lime', ['#fff000', '#a0ff00', '#32d200']],
    ['Romance', ['#ff0040', '#ff5a8c', '#b4003c']], ['Halloween', ['#ff6400', '#7800c8', '#32dc00']],
    ['Lagoon', ['#003cff', '#00a0dc', '#00f0be']], ['Molten', ['#8c0000', '#ff2800', '#ff8c00', '#ffdc46']], ['Velvet', ['#ff6400', '#ff0064', '#7800dc']], ['Midnight', ['#0a1e96', '#3c14b4', '#0064c8']],
    ['Emerald', ['#00c864', '#00a08c', '#64f050']], ['Ruby', ['#ff0032', '#be0050', '#ff503c']], ['Gold', ['#ffaa14', '#ff7800', '#ffcd50']], ['Cyberpunk', ['#ff0096', '#00e6ff', '#ffe600']],
    ['Retro', ['#ff5a3c', '#ffb428', '#00b4aa', '#c83c78']], ['Peacock', ['#0050c8', '#00b4a0', '#7828d2', '#50dc3c']], ['Cherry blossom', ['#ff78aa', '#ffbed2', '#ff5082', '#c8ff96']],
    ['Aqua', ['#00ffc8', '#00c8ff', '#0082ff']], ['Goodnight', ['#c84600', '#a01e00', '#6e143c']], ['All Blacks', ['#ffffff', '#101018', '#c8d2e6']], ['Watermelon', ['#ff2850', '#ff6e82', '#1eb43c', '#8cf05a']]];
  var MOODS = ['Calm', 'Nature', 'Lively', 'Party', 'Christmas'];
  var ICON = {
    rings: '<svg viewBox="0 0 24 24"><path d="M12 2l5 2.9v5.7L12 13.5 7 10.6V4.9z"/><path d="M6.5 12.4l4.7 2.7v5.4L6.5 23.2 1.8 20.5v-5.4z" opacity=".65"/><path d="M17.5 12.4l4.7 2.7v5.4l-4.7 2.7-4.7-2.7v-5.4z" opacity=".4"/></svg>',
    row: '<svg viewBox="0 0 24 24"><path d="M1 19L7 8l6 11z"/><path d="M8.6 7h11.6l-5.8 10.6z" opacity=".55"/></svg>',
    strip: '<svg viewBox="0 0 24 24"><rect x="1.5" y="9" width="21" height="6" rx="3" opacity=".35"/><circle cx="6" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18" cy="12" r="1.9"/></svg>',
    bulb: '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/><rect x="8.5" y="18.5" width="7" height="3" rx="1.5" opacity=".6"/></svg>',
    dice: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="8.5" r="1.6"/><circle cx="15.5" cy="15.5" r="1.6"/><circle cx="12" cy="12" r="1.6"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M12 20.5C5.5 15.7 3 12.6 3 9a4.7 4.7 0 0 1 9-2 4.7 4.7 0 0 1 9 2c0 3.6-2.5 6.7-9 11.5z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3v8"/><path d="M6.8 6.8a7.4 7.4 0 1 0 10.4 0"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.500 19z"/></svg>',
    brush: '<svg viewBox="0 0 24 24"><path d="M20.7 3.3a2 2 0 0 0-2.8 0L9 12.200l2.800 2.800 8.900-8.900a2 2 0 0 0 0-2.800z"/><path d="M7.700 13.600c-2.200 0-3.400 1.500-3.600 3.400-.1 1.300-.8 2-1.900 2.500C4 21.600 10.700 21.700 11 16.900z" opacity=".6"/></svg>',
    turn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3.500-3.500"/><path d="M20 16H7l3.500 3.500"/></svg>'
  };
  var M = null; // the one being made
  var L = null; // the Lab: which light, what it can play, and the pictures

  // ---- Which lights ----
  function kindOf(d) { return (d.state || {}).fxKind || 'strip'; }
  function kindName(kind) { return kind === 'panels' ? 'Nanoleaf' : allOf(kind).some(function (d) { return d.adapter === 'tapo'; }) ? 'Tapo strip' : 'light strip'; }
  function allOf(kind) { return Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.kind === 'light' && !d.needs && !d.hidden && U.has(d, 'color') && kindOf(d) === kind; }).sort(function (a, b) { return isStrip(b) - isStrip(a) || (a.room || '').localeCompare(b.room || '') || a.name.localeCompare(b.name); }); }
  function isStrip(d) { return !!d && d.adapter === 'tapo' && !!(d.info || {}).strip; }
  function lights() { return allOf(M.kind).filter(function (d) { return d.online; }); }
  function strips() { var l = allOf('strip'), t = l.filter(isStrip); return t.length ? t : l; }
  function dev(id) { return state.devices[id] || {}; }
  function open(cls) { $('settings').className = 'sheet hidden'; $('sheet').className = 'sheet studio ' + cls; state.openId = '_'; }
  function shut(mode, cls) { return state.sheetMode !== mode || $('sheet').className.indexOf(cls) < 0; } // closed, or something else came up in its place

  // Pictures that move, as long as their window is open: the big one as often as the screen shows a new picture (up to about sixty times a second), the small
  // ones half as often, and only those in sight. When the screen can't keep up (lag: how long it takes from one picture to the next) it goes a step down:
  // a big picture that is a little less sharp costs a lot less. Drawing never takes more than a few thousandths of a second, so a tap is answered at once.
  var STEPS = [{ sharp: 1.75, big: 13, few: 30 }, { sharp: 1.25, big: 13, few: 45 }, { sharp: 1, big: 30, few: 70 }], loop = { on: false, big: 0, turn: 0, last: 0, lag: 16, step: 0, since: 0 };
  function run() { if (!loop.on) { loop.on = true; loop.last = 0; loop.lag = 16; loop.since = 0; loop.step = Math.max(0, loop.step - 1); requestAnimationFrame(beat); } } // (each time it opens, one step up is tried again)
  function clock() { return (Date.now() + (state.skew || 0)) / 1000; } // the hub's
  function beat(now) {
    var me = M || L; if (!me || !me.draw) { loop.on = false; return; }
    if (M ? shut('maker', 'mk-sheet') : shut('lab', 'lab-sheet')) { loop.on = false; return M ? leave() : close(); }
    requestAnimationFrame(beat);
    var t = Date.now() / 1000 % 86400, began = performance.now(), l = me.cards, n = l.length, some = 0, i, c, spent = function () { return performance.now() - began; };
    if (loop.last) loop.lag += (Math.min(120, now - loop.last) - loop.lag) * 0.05; loop.last = now;
    if (loop.lag > 25 && loop.step < STEPS.length - 1 && now - loop.since > 1500) { loop.step++; loop.since = now; loop.lag = 16; } else if (!loop.since) loop.since = now;
    var how = STEPS[loop.step]; if (now - loop.big > how.big) { loop.big = now; me.draw(); }
    for (i = 0; i < n && spent() < 12; i++) if ((c = l[i]).see && c.play && !c.drawn) { paintCard(me, c, t); c.at = now; some++; } // just came into sight: first
    for (i = 0; i < n && (!some || spent() < 8); i++) { c = l[loop.turn = (loop.turn + 1) % n]; if (c.see && c.play && !c.play.still && now - c.at > how.few) { paintCard(me, c, t); c.at = now; some++; } }
  }
  function paintCard(me, c, t) {
    G.size(c.el, 1.5); c.drawn = true;
    var cols = c.play.at(t); if (me.board) G.wall(c.el, me.board, cols, { room: 0.96 }); else if (me.lamp) G.lamp(c.el, cols[0]); else G.strip(c.el, cols);
  }
  // Watches which small pictures are in sight. meet: called when one comes into it.
  function watch(me, meet) {
    if (me.eye) me.eye.disconnect();
    me.eye = new IntersectionObserver(function (l) { l.forEach(function (x) { var c = me.cards.filter(function (k) { return k.el === x.target; })[0]; if (!c) return; c.see = x.isIntersecting; if (c.see) meet(c); }); });
    me.cards.forEach(function (c) { me.eye.observe(c.el); });
  }
  function drawBig(c, me, cols, o) { if (!c) return; G.size(c, STEPS[loop.step].sharp); if (me.board) G.wall(c, me.board, cols, Object.assign({ big: true, room: 0.9 }, o)); else if (me.lamp) G.lamp(c, cols[0], o.v); else G.tv(c, cols, o); }

  // ================= The Lab =================
  // The lights to choose from: each Nanoleaf, all Tapo strips together, and the other lights that can have a colour.
  function tabs() {
    var out = allOf('panels').map(function (d) { return { key: d.id, ids: [d.id], name: d.name, room: d.room, icon: 'rings', kind: 'panels', off: !d.online }; }), all = allOf('strip'), s = all.filter(isStrip), o = all.filter(function (d) { return !isStrip(d); });
    if (s.length) out.push({ key: 'strips', ids: s.map(id), name: s.length > 1 ? 'Tapo strips' : s[0].name, room: s.length > 1 ? s.length + ' strips' : s[0].room, icon: 'strip', kind: 'strip' });
    if (o.length) out.push({ key: 'others', ids: o.map(id), name: s.length || out.length ? 'Other lights' : 'Lights', room: o.length + (o.length === 1 ? ' light' : ' lights'), icon: 'bulb', kind: 'strip' });
    return out;
  }
  function id(d) { return d.id; }
  function pref(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('hubLab') || '{}')[k]; var o = JSON.parse(localStorage.getItem('hubLab') || '{}'); o[k] = v; localStorage.setItem('hubLab', JSON.stringify(o)); } catch (e) { return undefined; } }

  // device: open it on this light (otherwise the one from last time)
  function lab(device) {
    if (M) leave();
    var all = tabs(), was = L && L.tab && L.tab.key, want = typeof device === 'string' ? device : null, tab = all.filter(function (x) { return want ? x.ids.indexOf(want) >= 0 : x.key === (was || pref('tab')); })[0] || all.filter(function (x) { return !x.off; })[0] || all[0];
    if (!tab) return U.toast('There are no lights with colours yet.', true);
    var keep = L && L.tab && L.tab.key === tab.key ? { filter: L.filter, top: L.top, on: L.on } : {};
    L = { tab: tab, cards: [], filter: keep.filter || 'All', top: keep.top || 0, on: keep.on || null, list: [] };
    if (want && tab.kind === 'strip') L.on = [want];
    state.sheetMode = 'lab'; open('lab-sheet'); pref('tab', tab.key);
    choose(); frame(); load();
  }
  // Which strips a tap plays on: those that are on, or else the ones from last time. Nothing is switched on that nobody asked for.
  function choose() {
    var ids = L.tab.ids.filter(function (x) { return dev(x).online; }), on = ids.filter(function (x) { return (dev(x).state || {}).on; }), last = (pref('on') || []).filter(function (x) { return ids.indexOf(x) >= 0; });
    L.on = (L.on || []).filter(function (x) { return ids.indexOf(x) >= 0; });
    if (!L.on.length) L.on = on.length ? on : last.length ? last : ids.length === 1 ? ids : [];
  }
  function first() { return L.on[0] || L.tab.ids[0]; }
  function load() {
    var me = L; if (dev(L.tab.ids[0]).online === false && L.tab.kind === 'panels') { L.said = dev(L.tab.ids[0]).name + ' isn\'t answering right now. It may be switched off at the wall.'; }
    U.api('GET', '/api/effects/lab?device=' + encodeURIComponent(first())).then(function (r) {
      if (L !== me) return;
      me.places = r.places; me.board = r.svg ? G.board(r.svg) : null; me.layout = r.layout; me.list = r.list; me.loved = r.loved || []; me.lamp = r.kind === 'strip' && me.tab.key === 'others'; me.o = { places: r.kind === 'panels' ? r.places : null, one: r.one };
      if (r.kind === 'panels') { var b = $('sheetBody').querySelector('.lx-tabs .sel svg'); if (b && r.layout === 'row') b.outerHTML = ICON.row; }
      grid(); me.sig = null; run();
    }, function (e) { if (L !== me) return; me.said = e.message; grid(); });
  }
  function frame() {
    var all = tabs();
    $('sheetBody').innerHTML = '<div class="lx"><div class="lx-top"><h2>Effect Lab</h2><div class="lx-tabs">' + all.map(function (x) {
      return '<button data-lx="tab" data-v="' + esc(x.key) + '" class="' + (x.key === L.tab.key ? 'sel' : '') + (x.off ? ' off' : '') + '">' + ICON[x.kind === 'panels' && (dev(x.ids[0]).info || {}).model === 'NL22' ? 'row' : x.icon] + '<span><b>' + esc(x.name) + '</b>' + (x.room ? '<small>' + esc(x.room) + '</small>' : '') + '</span></button>';
    }).join('') + '</div></div><div class="lx-main"><div class="lx-show"><div class="lx-stage"><canvas></canvas><button class="lx-pow" data-lx="power" aria-label="On or off">' + ICON.power + '</button><span class="lx-tag"></span></div><div class="lx-now"></div></div>' +
      '<div class="lx-pick"><div class="lx-chips"></div><div class="lx-grid"><p class="lx-wait">One moment…</p></div></div></div><div class="lx-mini"></div></div>';
    var sel = $('sheetBody').querySelector('.lx-tabs .sel'); if (sel) sel.parentNode.scrollLeft = Math.max(0, sel.offsetLeft - 16);
    L.box = $('sheetBody').querySelector('.lx'); L.stage = L.box.querySelector('.lx-stage canvas'); L.draw = drawLab;
    L.box.addEventListener('scroll', function (e) { if (L && /lx-(grid|main)/.test(e.target.className)) { L.top = e.target.scrollTop; L.box.classList.toggle('deep', L.top > 330); } }, true); // (on a phone all of it scrolls)
  }
  function groups() {
    var by = function (f) { return L.list.filter(f); }, kind = L.tab.kind, xmas = new Date().getMonth() === 11, moods = xmas ? ['Christmas'].concat(MOODS.slice(0, 4)) : MOODS;
    return [['Favourites', by(function (x) { return L.loved.indexOf(x.id) >= 0; })], ['Yours', by(function (x) { return x.by === 'me'; })]].concat(moods.map(function (m) { return [m, by(function (x) { return x.mood === m; })]; }),
      [[kind === 'panels' ? 'Nanoleaf\'s own' : L.tab.key === 'strips' ? 'Tapo\'s own' : 'Built in', by(function (x) { return x.by === 'own'; })], ['Simple', by(function (x) { return x.by === 'simple'; })]]).filter(function (g) { return g[1].length || g[0] === 'Yours'; });
  }
  function grid() {
    var gs = groups(), box = L.box.querySelector('.lx-grid'), chips = L.box.querySelector('.lx-chips'); L.cards = [];
    if (L.filter !== 'All' && !gs.some(function (g) { return g[0] === L.filter; })) L.filter = 'All';
    chips.innerHTML = ['All'].concat(gs.map(function (g) { return g[0]; })).map(function (n) { return '<button data-lx="filter" data-v="' + esc(n) + '" class="' + (n === L.filter ? 'sel' : '') + '">' + (n === 'Favourites' ? '♥ ' : '') + esc(n) + '</button>'; }).join('');
    var card = function (x) { return '<button class="lx-card" data-lx="play" data-v="' + esc(x.id) + '"><canvas></canvas><b>' + esc(x.name) + '</b></button>'; }, make = '<button class="lx-card new" data-lx="new"><i>+</i><b>Make your own</b></button>';
    var show = L.filter === 'All' ? gs.filter(function (g) { return g[0] !== 'Favourites'; }) : gs.filter(function (g) { return g[0] === L.filter; });
    box.innerHTML = (L.said ? '<p class="lx-wait">' + esc(L.said) + '</p>' : '') + (L.list.length ? show.map(function (g) { return '<h4>' + esc(g[0]) + '</h4>' + (g[0] === 'Yours' ? make : '') + g[1].map(card).join(''); }).join('') : '');
    [].forEach.call(box.querySelectorAll('.lx-card[data-v]'), function (b) { var x = find(b.getAttribute('data-v')); L.cards.push({ el: b.querySelector('canvas'), x: x, see: false }); });
    watch(L, meet); L.sig = null; box.scrollTop = L.top; L.box.querySelector('.lx-main').scrollTop = L.top; run();
  }
  function find(v) { return L.list.filter(function (x) { return x.id === v; })[0] || null; }
  // Its picture is about to be seen: painted ones first need their frames from the hub, one at a time.
  function meet(c) { if (c.play) return; if (!c.x.film || c.x.films) { c.play = G.player(c.x, L.o); return; } if (!c.asked) { c.asked = true; fetchFilm(L, c.x, function () { c.play = G.player(c.x, me.o); }); } var me = L; }
  function fetchFilm(me, x, then) {
    me.line = (me.line || Promise.resolve()).then(function () {
      if (L !== me || x.films) return x.films && then();
      return U.api('GET', '/api/effects/film?device=' + encodeURIComponent(me.tab.ids[0]) + '&id=' + encodeURIComponent(x.id)).then(function (r) { x.films = r.films; then(); }, function () { x.film = false; then(); });
    });
  }
  // What it plays now, or was just told to.
  function current() {
    var d = dev(first()), s = d.state || {};
    if (L.want && (s.effect === L.want.id || Date.now() - L.want.at > 9000)) L.want = null;
    return { id: L.want ? L.want.id : s.on ? s.effect : null, since: L.want && s.effect !== L.want.id ? 0 : s.since, on: L.want ? true : !!s.on, color: s.color || s.white || (s.on ? '#ffd2a0' : null), bri: s.brightness, online: d.online !== false };
  }
  function drawLab() {
    var c = current(), x = c.id && find(c.id), sig = JSON.stringify([c.id, c.on, !x && c.color, L.on, c.online, L.loved]);
    if (sig !== L.sig) { L.sig = sig; now(c, x); }
    if (!L.play || !L.o) return;
    var v = c.on ? 0.35 + 0.65 * (c.bri == null ? 100 : c.bri) / 100 : 0.12, range = L.box.querySelector('.lx-bri input'); if (range && c.on && !L.sliding && c.bri != null && Number(range.value) !== c.bri) { range.value = c.bri; range.style.setProperty('--p', c.bri + '%'); }
    // The panels as they are on the wall this very moment, once the hub has said when it began.
    if (L.is !== c.id) { L.is = c.id; L.from = clock(); }
    drawBig(L.stage, L, L.play.at(Math.max(0, clock() - (c.since ? c.since / 1000 : L.from) - (L.play.lead || 0))), { v: v });
  }
  function now(c, x) {
    var box = L.box, love = x && L.loved.indexOf(x.id) >= 0, many = L.tab.ids.length > 1, look;
    [].forEach.call(box.querySelectorAll('.lx-card[data-v]'), function (b) { b.classList.toggle('sel', b.getAttribute('data-v') === c.id); });
    box.querySelector('.lx-pow').classList.toggle('on', c.on); box.querySelector('.lx-tag').textContent = !c.online ? 'Not answering' : c.on ? 'Playing now' : 'Off'; box.querySelector('.lx-tag').className = 'lx-tag' + (c.on && c.online ? ' on' : '');
    if (L.o) { look = x || { still: E.rgb(c.color || '#1a1a28') }; L.play = G.player(look, L.o); if (x && x.film && !x.films) (function (me) { fetchFilm(me, x, function () { me.sig = null; }); })(L); }
    var heart = x ? '<button class="lx-love' + (love ? ' on' : '') + '" data-lx="love" aria-label="' + (love ? 'Not a favourite any more' : 'Make it a favourite') + '">' + ICON.heart + '</button>' : '';
    box.querySelector('.lx-mini').innerHTML = x ? '<b>' + esc(x.name) + '</b>' + heart + (x.like ? '<button class="lx-love" data-lx="edit" aria-label="' + (x.by === 'me' ? 'Change it' : 'Make my own version') + '">' + ICON.pen + '</button>' : '') : '';
    box.querySelector('.lx-now').innerHTML = '<div class="lx-name"><h3>' + esc(x ? x.name : c.on ? (c.id ? 'An effect from another app' : 'One plain colour') : 'Off') + '</h3>' + heart + '</div>' +
      '<p>' + esc(x ? x.about || (x.like && (E.moveOf(x.like) || {}).about) || 'Tap another to change it.' : 'Tap one of the pictures to play it.') + '</p>' +
      '<label class="lx-bri"><span>Brightness</span><input type="range" min="1" max="100" value="' + (c.bri || 100) + '" style="--p:' + (c.bri || 100) + '%" data-lx-bri></label>' +
      (many ? '<div class="lx-on"><span>Play on</span>' + L.tab.ids.map(function (k) { return '<button data-lx="on" data-v="' + esc(k) + '" class="' + (L.on.indexOf(k) >= 0 ? 'sel' : '') + '"' + (dev(k).online ? '' : ' disabled') + '>' + esc(dev(k).name) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="lx-acts">' + (x && x.like ? '<button class="btn" data-lx="edit">' + ICON.pen + (x.by === 'me' ? 'Change it' : 'Make my own version') + '</button>' : '') + '<button class="btn" data-lx="dice">' + ICON.dice + 'Surprise me</button></div>';
  }
  function play(x) {
    var ids = L.on.filter(function (k) { var l = (dev(k).state || {}).effects; return dev(k).online && (!l || l.some(function (e) { return e.id === x.id; })); }), ask;
    if (!ids.length) { var on = L.box.querySelector('.lx-on'); if (on) { on.classList.remove('nudge'); void on.offsetWidth; on.classList.add('nudge'); } return U.toast(L.tab.ids.length > 1 ? 'First tap which of them it should play on.' : 'It isn\'t answering right now.', true); }
    ask = ids.map(dev).filter(function (d) { return asks(d, x.id); })[0];
    if (ask) return make({ device: ask.id, check: true, play: x.id, on: ids, back: lab });
    L.want = { id: x.id, at: Date.now() }; L.sig = null; pref('on', L.tab.kind === 'strip' ? ids : pref('on') || []);
    drawLab(); // at once
    ids.forEach(function (k) { var me = L; U.act(k, 'effect', x.id).catch(function () { if (L === me && me.want && me.want.id === x.id) { me.want = null; me.sig = null; } }); });
  }
  function close() { if (!L) return; if (L.eye) L.eye.disconnect(); L.eye = null; L.draw = null; L.cards = []; }

  $('sheetBody').addEventListener('click', function (ev) {
    var b = state.sheetMode === 'lab' && L && ev.target.closest('[data-lx]'); if (!b) return;
    var a = b.getAttribute('data-lx'), v = b.getAttribute('data-v'), d = dev(first()), x, i;
    if (a === 'tab') { if (v !== L.tab.key) { pref('tab', v); close(); L = null; lab(); } return; }
    if (a === 'filter') { L.filter = v; L.top = 0; return grid(); }
    if (a === 'play') return (x = find(v)) && play(x);
    if (a === 'dice') { var from = L.list.filter(function (y) { return y.id !== current().id && (L.filter === 'All' ? y.by !== 'simple' && (y.mood !== 'Christmas' || new Date().getMonth() === 11) : L.cards.some(function (c) { return c.x === y; })); }); return from.length ? play(from[Math.floor(Math.random() * from.length)]) : undefined; }
    if (a === 'power') { L.want = null; var on = !(d.state || {}).on; return (L.on.length ? L.on : [first()]).forEach(function (k) { U.act(k, 'power', on).catch(function () {}); }); }
    if (a === 'on') { i = L.on.indexOf(v); var was = first(); if (i < 0) L.on.push(v); else L.on.splice(i, 1); L.want = null; L.sig = null; pref('on', L.on); return L.tab.key === 'others' && first() !== was ? load() : undefined; } // (each brand has its own list)
    if (a === 'love') { x = find(current().id); if (!x) return; var me = L; return U.api('POST', '/api/effects/love', { id: x.id, on: L.loved.indexOf(x.id) < 0 }).then(function (r) { if (L !== me) return; me.loved = r.loved; grid(); }, function (e) { U.toast(e.message, true); }); }
    if (a === 'new') return make({ device: L.tab.kind === 'panels' ? L.tab.ids[0] : null, kind: L.tab.kind, on: L.tab.kind === 'strip' ? L.on : null, back: lab });
    if (a === 'edit') { x = find(current().id); if (x) make(x.by === 'me' ? { id: x.id, device: first(), on: L.on, back: lab } : { like: x.like, name: x.name, device: first(), on: L.on, back: lab }); }
  });
  $('sheetBody').addEventListener('input', function (ev) {
    if (state.sheetMode !== 'lab' || !L || !ev.target.hasAttribute('data-lx-bri')) return;
    var v = Number(ev.target.value); ev.target.style.setProperty('--p', v + '%'); clearTimeout(L.sliding); (function (me) { me.sliding = setTimeout(function () { me.sliding = 0; }, 2500); })(L);
    (L.on.length ? L.on : [first()]).forEach(function (k) { U.slideSend(k, 'brightness', v); });
  });

  // ================= The maker =================
  function eff() { var e = M.e; return { for: M.kind, name: e.name, move: e.move, colors: e.colors, bright: e.bright, speed: e.speed, size: e.size, glow: e.glow, then: e.then, back: !!e.back, panels: e.panels || {} }; }
  function moves() { return E.movesFor(M.kind, M.layout); }
  function moveNow() { return moves().filter(function (x) { return x.id === M.e.move; })[0] || moves()[0]; }

  // o: { id: one of ours to change, like: a recipe to start from (name: whose), device: the light it's for, kind: for which lights when there's none, on: the
  //      strips to show it on, check: see first whether that strip can show colours along it, play: the effect to start once that's known, back: where to go afterwards }
  function make(o) {
    o = o || {}; if (M) leave();
    close(); var home = o.back === lab;
    var d = o.device && state.devices[o.device];
    U.api('GET', '/api/effects').then(function (r) {
      var old = o.id && r.effects.filter(function (x) { return x.id === o.id; })[0], from = old || o.like, kind = old ? old.for : o.like ? o.like.for : d ? kindOf(d) : o.kind || 'strip';
      M = { kind: kind, id: old ? old.id : null, sel: 0, on: [], can: [], cards: [], back: o.back, play: o.play, plays: o.play ? o.on || [o.device] : null, asking: !!o.check, tab: 'move', names: r.effects.filter(function (x) { return x.for === kind && x !== old; }).map(function (x) { return x.name.toLowerCase(); }),
        e: from ? Object.assign(JSON.parse(JSON.stringify(from)), old ? {} : { name: '', id: undefined }) : { name: '', move: '', colors: SETS[new Date().getMonth() === 11 ? 0 : 5][1].slice(0, 4), speed: 5 } };
      M.from = o.like ? o.name : null;
      M.e.bright = M.e.colors.map(function (c, i) { return (M.e.bright || [])[i] || 100; }); M.e.size = M.e.size || 3; M.e.glow = M.e.glow || 0; M.e.then = M.e.then || 'still';
      // A painted one belongs to the Nanoleaf whose panels it was painted on.
      if (old && old.move === 'paint' && kind === 'panels') d = allOf(kind).filter(function (x) { return ((x.state || {}).effects || []).some(function (e) { return e.id === old.id; }); })[0] || d;
      if (!d || kindOf(d) !== kind) d = (o.on || []).map(dev).filter(function (x) { return x.id; })[0] || (kind === 'strip' ? strips()[0] : null) || lights()[0] || allOf(kind)[0];
      M.first = d ? d.id : null;
      M.lamp = kind === 'strip' && !!d && !isStrip(d) && !(d.info || {}).strip;
      M.can = kind === 'strip' && o.on && o.on.length ? o.on.slice() : M.first ? [M.first] : [];
      if (o.device || (o.on && o.on.length)) M.on = M.can.filter(function (x) { return dev(x).online; });
      return kind === 'panels' ? panels(M.first) : null;
    }).then(function () {
      if (!M) return;
      if (M.kind === 'panels' && !M.board) { M = null; if (home) lab(); return U.toast('The Nanoleaf isn\'t answering right now, so its panels can\'t be drawn. Try again in a moment.', true); }
      if (!M.e.move || !moves().some(function (m) { return m.id === M.e.move; })) M.e.move = moves().filter(function (m) { return m.id !== 'paint'; })[0].id; // (there's nothing to see of that until something is painted)
      M.was = JSON.stringify(M.e);
      state.sheetMode = 'maker'; open('mk-sheet' + (M.asking ? ' asking' : ''));
      draw(); run();
      if (o.check && M.first) { M.on = [M.first]; M.check = { id: M.first, way: null }; paint(); } else if (M.on.length) show();
    }).catch(function (e) { M = null; U.toast(e.message, true); if (home) lab(); });
  }
  // The panels of one Nanoleaf, to draw it on.
  function panels(id) { var me = M; return U.api('GET', '/api/effects?device=' + encodeURIComponent(id || '')).then(function (r) { me.board = r.svg ? G.board(r.svg) : null; me.places = r.places || []; me.layout = r.layout; }); }
  // A name to save it by when nobody gives one: the colours, then the movement.
  function suggest() {
    var key = M.e.colors.join(), set = SETS.filter(function (s) { return s[1].join() === key; })[0], m = moveNow(), n = M.from ? 'My ' + M.from : (set ? set[0] : 'My') + ' ' + (m.id === 'paint' ? 'painting' : m.name.toLowerCase()), k = 2, out = n.slice(0, 27);
    while (M.names.indexOf(out.toLowerCase()) >= 0) out = n.slice(0, 27) + ' ' + k++;
    return out;
  }

  var WORDS = { Width: ['Narrow', 'Wide'], Tail: ['Short', 'Long'], Length: ['Short', 'Long'], 'How many': ['Few', 'Many'], Size: ['Small', 'Big'], Gap: ['Small', 'Big'] };
  var AFTER = { still: 'Stand still', turn: 'Go round', shimmer: 'Shimmer', breathe: 'Breathe', run: 'Run along' };
  function draw() {
    var nano = M.kind === 'panels', list = moves(), names = M.can.map(function (x) { return dev(x).name; }).filter(Boolean), slide = function (cls, id, title, a, b, min, max, step) { return '<label class="mk-slide ' + cls + '"><b>' + title + '</b><span>' + a + '</span><input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '"><span>' + b + '</span></label>'; };
    var cards = function (title, l) { return l.length ? '<h4>' + title + '</h4>' + l.map(function (m) { return '<button class="lx-card" data-mk="move" data-v="' + m.id + '"><canvas></canvas><b>' + m.name + '</b></button>'; }).join('') : ''; }, of = function (g) { return list.filter(function (m) { return m.group === g; }); };
    $('sheetBody').innerHTML = '<div class="lx mk ' + M.kind + '"><div class="lx-top"><button class="mk-out" data-mk="out" aria-label="Back">‹</button><h2>' + (M.asking ? 'One quick check, just this once' : M.id ? 'Change your effect' : 'Make your own') + '<small>' + esc(nano ? names[0] || 'Nanoleaf' : 'For all your ' + kindName('strip') + 's') + '</small></h2><button class="mk-wall" data-mk="wall"><span></span><i></i></button></div>' +
      '<div class="lx-main"><div class="lx-show"><div class="lx-stage"><canvas></canvas><button class="mk-dice" data-mk="dice" aria-label="Surprise me">' + ICON.dice + '</button></div>' +
      '<div class="mk-tell"><h3></h3><p></p></div><div class="mk-cols" id="mkCols"></div><div id="mkPaint"></div></div>' +
      '<div class="mk-fine">' + slide('fast', 'mkSpeed', 'Speed', 'Slow', 'Fast', 1, 10, 1) + slide('size', 'mkSize', 'Size', '', '', 1, 5, 1) + slide('dark', 'mkGlow', 'Dark parts', 'Black', 'Glowing', 0, 60, 5) +
      '<div class="mk-slide way"><b>Direction</b><button class="btn" data-mk="back">' + ICON.turn + 'Other way round</button></div><div class="mk-slide then"><b>After that</b><div class="mk-seg"></div></div></div>' +
      '<div class="mk-side"><div class="mk-tabs"><button data-mk="tab" data-v="move">Movement</button><button data-mk="tab" data-v="cols">Colours</button><button data-mk="tab" data-v="fine">Fine-tune</button></div>' +
      '<div class="mk-page" data-page="move"><div class="lx-grid"><button class="mk-brush" data-mk="move" data-v="paint">' + ICON.brush + '<span><b>Paint it yourself</b><small>' + (nano ? 'Colour every panel with your finger' : 'Colour every part of the strip with your finger') + '</small></span></button>' +
      (nano ? cards(M.layout === 'rings' ? 'Made for your rings' : 'Made for your zigzag', list.filter(function (m) { return m.on; })) + cards('Calm', of('calm')) + cards('Nature', of('nature')) + cards('Lively', of('lively')) + cards('Sparkle', of('sparkle'))
        : cards('Runs along the strip', list.filter(function (m) { return m.along && m.id !== 'paint'; })) + cards('The whole strip at once', list.filter(function (m) { return !m.along; }))) + '</div></div>' +
      '<div class="mk-page" data-page="cols"><div class="mk-pick"><div class="cwheel" data-mkwheel><div class="cknob"></div></div><div><div class="swatches quick">' + U.COLORS.map(function (c) { return '<button data-mk="quick" data-v="' + c + '" style="background:' + c + ';--c:' + c + '" aria-label="' + c + '"></button>'; }).join('') + '</div>' +
      '<label class="mk-slide bri"><b>How bright this colour is</b><input type="range" id="mkBri" min="5" max="100" step="5"><span></span></label></div></div>' +
      '<h4>Ready-made sets</h4><div class="mk-sets">' + SETS.map(function (s, i) { return '<button data-mk="set" data-v="' + i + '"><i>' + s[1].map(function (c) { return '<u style="background:' + c + '"></u>'; }).join('') + '</i><b>' + s[0] + '</b></button>'; }).join('') + '</div></div></div></div>' +
      '<div class="mk-save"><input id="mkName" maxlength="30" autocomplete="off" aria-label="Name" value="' + esc(M.e.name) + '">' + (M.id ? '<button class="btn danger" data-mk="delete">Delete</button>' : '') + '<button class="btn primary big" data-mk="save">Save</button></div><div id="mkCheck"></div></div>';
    M.box = $('sheetBody').querySelector('.mk'); M.stage = M.box.querySelector('.lx-stage canvas'); M.draw = drawMaker; M.cards = []; M.key = null;
    [].forEach.call(M.box.querySelectorAll('.mk-side .lx-card'), function (b) { M.cards.push({ el: b.querySelector('canvas'), move: b.getAttribute('data-v'), see: false }); });
    watch(M, function (c) { if (!c.play || c.key !== M.cardKey) sample(c); });
    paint(true);
  }
  // A small picture of a movement in the colours chosen now.
  function sample(c) { var e = M.e; c.key = M.cardKey; c.drawn = false; c.play = G.player({ like: { for: M.kind, move: c.move, colors: e.colors, bright: e.bright, speed: 5, size: 3 } }, { places: M.board ? M.places : null }); }
  // What the buttons show, without touching the name being typed.
  function paint(first) {
    var e = M.e, b = M.box, m = moveNow(), painting = e.move === 'paint', hs = U.hexHS(e.colors[M.sel]), k = U.knobPos(hs.h, hs.s), knob = b.querySelector('.cknob'), set = function (id, v, p) { var x = $(id); x.value = v; x.style.setProperty('--p', p + '%'); }, w = WORDS[m.dial] || ['', ''], off = function (cls, no) { b.querySelector('.mk-slide.' + cls).classList.toggle('mk-no', !!no); }, stays = m.still && !(painting && e.then !== 'still');
    b.className = 'lx mk ' + M.kind + ' at-' + M.tab + (painting ? ' painting' : '');
    b.querySelector('.mk-tell h3').textContent = m.name; b.querySelector('.mk-tell p').textContent = painting ? (M.kind === 'panels' ? 'Pick a colour, then tap the panels, or slide over them.' : 'Pick a colour, then tap the lights round the TV, or slide along them.') : m.about + '.';
    $('mkCols').innerHTML = e.colors.map(function (c, i) { return '<span class="' + (i === M.sel ? 'sel' : '') + '"><button data-mk="col" data-v="' + i + '" style="background:' + c + '" aria-label="Colour ' + (i + 1) + '"></button>' + (i === M.sel && e.colors.length > 1 ? '<button class="x" data-mk="less" aria-label="Take this colour out">×</button>' : '') + '</span>'; }).join('') +
      (e.colors.length < E.MAX ? '<span><button class="add" data-mk="more" aria-label="Add a colour">+</button></span>' : '');
    $('mkPaint').innerHTML = !painting ? '' : '<button class="btn" data-mk="fill">All in this colour</button><button class="btn" data-mk="clear">Clear</button>' + (M.kind === 'strip' ? '<button class="btn" data-mk="flip">Swap the ends</button>' : '');
    knob.style.left = k[0] + '%'; knob.style.top = k[1] + '%'; knob.style.background = e.colors[M.sel];
    [].forEach.call(b.querySelectorAll('[data-mk="move"]'), function (x) { x.classList.toggle('sel', x.getAttribute('data-v') === e.move); });
    [].forEach.call(b.querySelectorAll('[data-mk="tab"]'), function (x) { x.className = x.getAttribute('data-v') === M.tab ? 'sel' : ''; });
    [].forEach.call(b.querySelectorAll('[data-mk="set"]'), function (x) { x.className = SETS[x.getAttribute('data-v')][1].join() === e.colors.join() ? 'sel' : ''; });
    set('mkSpeed', e.speed, (e.speed - 1) / 9 * 100); var low = m.from || 1, wide = Math.max(low, e.size); b.querySelector('#mkSize').min = low; set('mkSize', wide, (wide - low) / (5 - low) * 100); set('mkGlow', e.glow, e.glow / 60 * 100); set('mkBri', e.bright[M.sel], (e.bright[M.sel] - 5) / 95 * 100); b.querySelector('.bri span').textContent = e.bright[M.sel] + '%';
    off('fast', stays); off('size', !m.dial); off('dark', !m.dark); off('way', painting ? e.then !== 'turn' && e.then !== 'run' : !m.way); off('then', !m.then);
    if (m.dial) { b.querySelector('.size b').textContent = m.dial; var s = b.querySelectorAll('.size span'); s[0].textContent = w[0]; s[1].textContent = w[1]; }
    if (m.then) b.querySelector('.mk-seg').innerHTML = m.then.map(function (t) { return '<button data-mk="then" data-v="' + t + '" class="' + (t === e.then ? 'sel' : '') + '">' + AFTER[t] + '</button>'; }).join('');
    b.querySelector('[data-mk="back"]').classList.toggle('on', !!e.back);
    var wallBtn = b.querySelector('.mk-wall'); wallBtn.className = 'mk-wall' + (M.on.length ? ' on' : ''); wallBtn.querySelector('span').textContent = M.kind === 'panels' ? 'On the wall' : M.lamp ? 'On the light' : 'On the ' + (M.can.length > 1 ? 'strips' : 'strip');
    $('mkName').placeholder = suggest(); $('mkCheck').innerHTML = checkHtml();
    // The small pictures follow the colours: those in sight now, the rest when they come into it.
    var key = JSON.stringify([e.colors, e.bright]); if (M.cardKey !== key) { M.cardKey = key; M.cards.forEach(function (c) { if (c.see) sample(c); }); }
    if (first && M.tab === 'move') { var sel = b.querySelector('.mk-side .lx-card.sel'), page = b.querySelector('.mk-page[data-page="move"]'); if (sel) page.scrollTop = Math.max(0, sel.offsetTop - page.clientHeight / 2); }
  }
  function drawMaker() {
    var now = M.check && M.check.way ? RGB : eff(), key = JSON.stringify(now);
    if (M.key !== key) {
      var was = M.player, p = M.player = G.player({ like: now }, { places: M.board ? M.places : null }), c = clock(); M.key = key; if (!M.from0) M.from0 = c;
      if (was && was.round && p.round && was.round !== p.round) M.from0 = c - (c - M.from0) % was.round / was.round * p.round; // faster or slower: from the same step (core/nanostream.js does the same)
    }
    if (M.wall && M.wall.key === key) { M.from0 = M.wall.since; M.wall = null; } // when the panels on the wall began with this one
    drawBig(M.stage, M, M.player.at(Math.max(0, clock() - M.from0 - (M.player.lead || 0))), { tap: now.move === 'paint' });
  }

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
    if (!moveNow().along) return '';
    if ((d = unsure())) return '<div class="mk-ask"><b>Can ' + esc(d.name) + ' show different colours along it?</b><span>A quick check, once: you look at the strip and say what you see.</span><button class="btn primary" data-mk="ask" data-v="' + esc(d.id) + '">Check it</button></div>';
    no = M.on.map(dev).filter(function (x) { return x.id && (x.adapter !== 'tapo' || (x.state || {}).along === 'none'); })[0];
    return no ? '<div class="mk-ask"><span>' + esc(no.name) + ' shows one colour at a time, so there the colours come one after the other.</span>' + (isStrip(no) ? '<button class="btn" data-mk="ask" data-v="' + esc(no.id) + '">Check again</button>' : '') + '</div>' : '';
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
    end(c.still || 'none', c.still ? 'Then it shows colours along it, but they stand still.' : 'Then this strip shows one colour at a time. Everything under "The whole strip at once" is for it.');
  }

  function leave() { if (!M) return; var was = M; M = null; if (was.check && was.check.way) setWay(was.check.id, ''); // not answered: asked again next time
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
  function hush(me) { clearTimeout(me.t); me.t = 0; }
  function push() {
    var me = M; if (!me) return; hush(me); if (me.check) return;
    if (me.busy) { me.again = true; return; }
    me.busy = true; me.sent = true; me.at = Date.now(); var now = eff(), sent = JSON.stringify(now);
    U.api('POST', '/api/effects/try', { effect: now, deviceIds: me.on }).then(function (r) { if (r.since) me.wall = { key: sent, since: r.since / 1000 }; return r.failed && r.failed.length ? r.failed.join('. ') : ''; }, function (e) { return me.e.move === 'paint' && !Object.keys(me.e.panels || {}).length ? '' : e.message; }).then(function (said) {
      me.busy = false;
      if (M !== me) { if (!me.saved) U.api('POST', '/api/effects/try', {}).catch(function () {}); return; } // closed meanwhile
      if (said && said !== me.told) U.toast(said, true); me.told = said;
      if (me.again) { me.again = false; show(); }
    });
  }
  function changed() { paint(); show(); }
  function dirty() { return !!M && !M.saved && !M.asking && JSON.stringify(M.e) !== M.was; }

  function save(b) {
    M.e.name = $('mkName').value.trim() || suggest();
    var me = M, body = eff(); if (M.id) body.id = M.id;
    b.disabled = true; hush(M);
    U.api('POST', '/api/effects', body).then(function (r) { me.saved = true; U.toast('Saved. "' + r.effect.name + '" is in the effects of ' + (me.kind === 'panels' ? 'your Nanoleaf' : 'all your ' + kindName('strip') + 's') + ' now.'); done(me, r.effect); }, function (e) { b.disabled = false; U.toast(e.message, true); });
  }
  function done(me, e) { M = null; if (me.eye) me.eye.disconnect(); if (me.back) me.back(me.back === lab ? undefined : e); else U.closeSheets(); }

  $('sheetBody').addEventListener('click', function (ev) {
    var b = M && M.box && ev.target.closest('[data-mk]'); if (!b) return;
    var a = b.getAttribute('data-mk'), v = b.getAttribute('data-v'), e = M.e;
    if (a === 'out') { if (dirty() && !confirm('Go back without saving?')) return; var was = M; leave(); return was.back ? was.back() : U.closeSheets(); }
    if (a === 'tab') { M.tab = v; return paint(); }
    if (a === 'col') { if (M.sel === Number(v) && M.tab === 'cols' && e.move !== 'paint') return; M.sel = Number(v); if (e.move !== 'paint') M.tab = 'cols'; return paint(); }
    if (a === 'more') { e.colors.push(U.COLORS[(e.colors.length * 5 + 4) % U.COLORS.length]); e.bright.push(100); M.sel = e.colors.length - 1; M.tab = 'cols'; return changed(); }
    if (a === 'less') { e.colors.splice(M.sel, 1); e.bright.splice(M.sel, 1); M.sel = Math.max(0, M.sel - 1); return changed(); }
    if (a === 'quick') { e.colors[M.sel] = v; return changed(); }
    if (a === 'set') { e.colors = SETS[v][1].slice(); e.bright = e.colors.map(function () { return 100; }); M.sel = 0; return changed(); }
    if (a === 'move') { e.move = v; if (v === 'paint' && !e.panels) e.panels = {}; return changed(); }
    if (a === 'then') { e.then = v; return changed(); }
    if (a === 'dice') {
      var l = moves().filter(function (m) { return m.id !== 'paint' && m.id !== e.move && (M.kind === 'panels' || m.along || (M.on.length && !unsure() && dev(M.on[0]).adapter !== 'tapo')); }), any = function (x) { return x[Math.floor(Math.random() * x.length)]; };
      e.move = any(l).id; e.colors = any(SETS)[1].slice(); e.bright = e.colors.map(function () { return 100; }); e.speed = 3 + Math.floor(Math.random() * 5); e.size = 2 + Math.floor(Math.random() * 3); e.back = Math.random() < 0.3; e.glow = Math.random() < 0.3 ? 10 : 0; M.sel = 0;
      changed(); var sel = M.box.querySelector('.mk-side .lx-card.sel'), page = sel && sel.closest('.mk-page'); if (sel) page.scrollTop = Math.max(0, sel.offsetTop - page.clientHeight / 2); return;
    }
    if (a === 'fill') { e.panels = {}; (M.kind === 'panels' ? M.places.map(function (p) { return p.id; }) : parts()).forEach(function (k) { e.panels[k] = brush(); }); return changed(); }
    if (a === 'clear') { e.panels = {}; return changed(); }
    if (a === 'flip') { var old = e.panels; e.panels = {}; parts().forEach(function (k) { if (old[k]) e.panels[E.PARTS - 1 - k] = old[k]; }); return changed(); }
    if (a === 'back') { e.back = !e.back; return changed(); }
    if (a === 'wall') {
      var can = M.can.filter(function (x) { return dev(x).online; }); if (!M.on.length && !can.length) can = strips().filter(function (d) { return M.kind === 'strip' && d.online && (d.state || {}).on; }).map(id);
      if (!M.on.length && !can.length) return U.toast(M.kind === 'strip' ? 'None of your strips are on. Switch one on first.' : 'It isn\'t answering right now.', true);
      M.on = M.on.length ? [] : can; paint(); return push();
    }
    if (a === 'ask') { M.check = { id: v, way: null }; return paint(); }
    if (a === 'check') return tryWay('a');
    if (a === 'nocheck') { var asked = M; M.check = null; if (!asked.asking) return changed(); leave(); return asked.back ? asked.back() : U.closeSheets(); }
    if (a === 'saw') return saw(v);
    if (a === 'save') return save(b);
    if (a === 'delete') {
      if (!confirm('Delete this effect? A scene that uses it shows its first colour instead.')) return;
      var me = M; U.api('POST', '/api/effects/delete', { id: M.id }).then(function () { me.saved = true; U.toast('Deleted'); done(me, null); }, function (x) { U.toast(x.message, true); });
    }
  });
  $('sheetBody').addEventListener('input', function (ev) {
    if (!M || !M.box) return;
    var t = ev.target, v = Number(t.value), to = { mkSpeed: 'speed', mkSize: 'size', mkGlow: 'glow' }[t.id];
    if (to) { M.e[to] = v; t.style.setProperty('--p', (v - t.min) / (t.max - t.min) * 100 + '%'); show(); }
    if (t.id === 'mkBri') { M.e.bright[M.sel] = v; t.style.setProperty('--p', (v - 5) / 95 * 100 + '%'); M.box.querySelector('.bri span').textContent = v + '%'; show(); }
    if (t.id === 'mkName') M.e.name = t.value;
  });
  $('sheetBody').addEventListener('change', function (ev) { if (M && M.box && ev.target.id === 'mkBri') paint(); });
  // The colour wheel, and painting the panels or the strip in the picture with a finger.
  var hold = null;
  function parts() { var l = []; for (var i = 0; i < E.PARTS; i++) l.push(i); return l; }
  function brush() { return E.hex(E.dim(E.rgb(M.e.colors[M.sel]), M.e.bright[M.sel] / 100)); } // with how bright that colour is
  function touch(ev) {
    if (!M || !hold) return;
    if (hold.wheel) { var p = U.wheelPoint(ev, hold.wheel); M.e.colors[M.sel] = U.hsHex(p.h, p.s); return changed(); }
    var r = M.stage.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * M.stage.width, y = (ev.clientY - r.top) / r.height * M.stage.height, at = M.board ? G.hit(M.stage, M.board, 0.9, x, y) : G.part(M.stage, x, y);
    if (at < 0) return; if (M.board) at = M.places[at].id;
    if (hold.last === at) return;
    var c = brush(), map = M.e.panels; if (hold.off === undefined) hold.off = map[at] === c; // tapped again: dark
    hold.last = at; if (hold.off) delete map[at]; else map[at] = c;
    show();
  }
  $('sheetBody').addEventListener('pointerdown', function (ev) {
    if (!M || !M.box) return;
    var w = ev.target.closest('[data-mkwheel]'), t = !w && M.e.move === 'paint' && !M.check && ev.target === M.stage;
    if (!w && !t) return;
    hold = { wheel: w }; try { (w || M.stage).setPointerCapture(ev.pointerId); } catch (x) {}
    touch(ev); ev.preventDefault();
  });
  $('sheetBody').addEventListener('pointermove', touch);
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { hold = null; }); });

  window.HubLights = { make: make, asks: asks, kindName: kindName, allOf: allOf, lab: lab, changed: dirty };
})();
