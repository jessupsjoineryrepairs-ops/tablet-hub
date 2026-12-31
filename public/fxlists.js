// Playlists in the Effect Lab (lights.js, core/lightlists.js): effects one after the other, all for the same time, and other lights in the room can go along. Making one: tap the pictures in the order they should play.
(function () {
  'use strict';
  var S = window.HubLab, U = window.HubUI, esc = U.esc, state = U.state, dev = S.dev, TIMES = [[30, '30 sec'], [60, '1 min'], [300, '5 min'], [600, '10 min'], [1800, '30 min']], draft = null;
  function all() { return state.lightLists || []; }
  function get(id) { return all().filter(function (p) { return p.id === id; })[0] || null; }
  function time(s) { return s % 60 ? s + ' sec' : s / 60 + ' min'; }
  function hours(a) { return U.clock12(a.on) + (a.off ? ' to ' + U.clock12(a.off) : '') + ', ' + (a.days.length === 7 ? 'every day' : U.daysText(a).replace(/^Week/, 'week')); }
  function names(ids) { var l = ids.map(function (id) { return dev(id).name; }).filter(Boolean); return l.length > 3 ? l.length + ' lights' : l.join(', '); }
  // The strips that go along with it: calmer or livelier, sooner or later, by the eye of whoever stands there. ("Way too flashy for what the Shapes are doing", "still not in sync", 31 December 2026.)
  function stepping(p) { return p && p.on ? (p.follow || []).map(dev).filter(function (d) { return /^with:/.test((d.state || {}).effect || '') && d.state.step; }) : []; }
  function steps(p) {
    var l = stepping(p); if (!l.length) return ''; var s = l[0].state.step, b = function (v, t, on) { return '<button data-lx="pl-step" data-v="' + esc(p.id + '|' + v) + '"' + (on ? ' class="sel"' : '') + '>' + t + '</button>'; };
    return '<div class="fl-step"><div class="lx-on"><span>Strips move</span>' + b('calm', 'Calmer', s.move === 'calm') + b('normal', 'Normal', s.move === 'normal') + b('lively', 'Livelier', s.move === 'lively') + '</div>' +
      '<div class="lx-on"><span>Strips are</span>' + b('late', 'Too late') + b('early', 'Too early') + (s.late ? b('zero', 'Start again') + '<em>' + Math.abs(s.late) / 1000 + ' sec ' + (s.late > 0 ? 'sooner' : 'later') + '</em>' : '') + '</div></div>';
  }
  function restep(v) {
    var i = v.lastIndexOf('|'), l = stepping(get(v.slice(0, i))), w = v.slice(i + 1), o = w === 'late' ? { late: 1 } : w === 'early' ? { late: -1 } : w === 'zero' ? { late: 0 } : { move: w };
    Promise.all(l.map(function (d) { return U.api('POST', '/api/devices/' + encodeURIComponent(d.id) + '/action', { action: 'step', value: o }).then(function (r) { var x = state.devices[d.id]; if (x && r.step) x.state = Object.assign({}, x.state, { step: r.step }); }); })).then(fresh, function (e) { U.toast(e.message, true); });
  }
  // The one that plays on the lights that are looked at.
  function running(L) { return all().filter(function (p) { return p.on && p.on.devices.some(function (id) { return L.on.indexOf(id) >= 0; }); })[0] || null; }
  function item(L, x) { return L.list.filter(function (y) { return y.id === x.id; })[0]; }

  function html(L) {
    var mine = all().filter(function (p) { return p.tab === L.tab.key; }), rest = all().filter(function (p) { return p.tab !== L.tab.key; });
    var row = function (p) {
      var now = p.on && p.items[p.on.item], pics = p.tab === L.tab.key ? p.items.filter(function (x) { return item(L, x); }).slice(0, 4) : [];
      return '<div class="fl' + (p.on ? ' on' : '') + '"><div class="fl-pics n' + pics.length + '">' + (pics.length ? pics.map(function (x) { return '<canvas data-pl="' + esc(x.id) + '"></canvas>'; }).join('') : S.ICON.play) + '</div>' +
        '<div class="fl-txt"><b>' + esc(p.name) + '</b><span>' + (now ? 'Playing ' + esc(now.name) + ', ' + (p.on.item + 1) + ' of ' + p.items.length : p.items.length + ' effects, ' + time(p.seconds) + ' each') + '</span><span>' + esc(names(p.devices.concat(p.follow || []))) + '</span>' + (p.at ? '<span>' + esc(hours(p.at)) + '</span>' : '') + (p.on && (p.on.wont || []).length ? '<span class="fl-wont">Would not start: ' + esc(p.on.wont.join(', ')) + '</span>' : '') + '</div>' +
        '<div class="fl-acts"><button class="btn' + (p.on ? '' : ' primary') + '" data-lx="pl-' + (p.on ? 'stop' : 'play') + '" data-v="' + esc(p.id) + '">' + (p.on ? S.ICON.stop + 'Stop' : S.ICON.play + 'Play') + '</button>' + (p.on ? '<button class="btn" data-lx="pl-next" data-v="' + esc(p.id) + '">Next</button>' : '') +
        '<button class="btn" data-lx="pl-edit" data-v="' + esc(p.id) + '" aria-label="Change it">' + S.ICON.pen + '</button></div>' + steps(p) + '</div>';
    };
    return '<button class="fl fl-new" data-lx="pl-new"><i>+</i><b>New playlist</b><span>Pick a few effects and they play one after the other</span></button>' + mine.concat(rest).map(row).join('');
  }
  // Their little pictures move like the others.
  function pics(L, box) {
    [].forEach.call(box.querySelectorAll('canvas[data-pl]'), function (c) {
      var x = item(L, { id: c.getAttribute('data-pl') }), l, k; if (L.tab.key !== 'all') return L.cards.push({ el: c, x: x, see: false });
      k = ['rings', 'row', 'strip', 'lamp'].filter(function (z) { return L.first[z]; })[0]; l = L.first[k]; L.cards.push({ el: c, x: x.parts[k], see: false, own: true, id: l.id, board: l.board, lamp: l.lamp, o: l.o });
    });
  }

  // ---- Making or changing one. L.mk: the playlist as it is so far ----
  function edit(L, p) {
    var n = 1; while (all().some(function (x) { return x.name === 'Playlist ' + n; })) n++;
    L.mk = p ? { id: p.id, name: p.name, items: p.items.slice(), follow: (p.follow || []).slice(), seconds: p.seconds, mixed: p.mixed, at: p.at ? { on: p.at.on, off: p.at.off, days: p.at.days.slice() } : null, was: !!p.on } : draft && draft.tab === L.tab.key ? draft : { name: 'Playlist ' + n, items: [], follow: along(L).filter(function (id) { return dev(id).room === dev(L.on[0] || L.tab.ids[0]).room; }), seconds: 300, mixed: false }; L.mk.tab = L.tab.key; if (!p) draft = L.mk;
    if (p) { var on = p.devices.filter(function (id) { return L.tab.ids.indexOf(id) >= 0 && dev(id).online; }); if (on.length) L.on = on; }
    L.filter = 'All'; L.top = 0; L.box.classList.add('listing'); L.box.classList.remove('deep'); form(L); L.mk.first = p && print(L); S.grid();
  }
  function print(L) { var m = L.mk; return JSON.stringify([m.name, m.items, m.follow, m.seconds, !!m.mixed, m.at, L.on]); }
  // Lights that can go along with these: those in the same room first, then the other strips.
  function along(L) {
    if (L.tab.key === 'all') return []; var room = dev(L.on[0] || L.tab.ids[0]).room, here = function (id) { return dev(id).room === room; };
    return S.allOf('panels').concat(S.allOf('strip')).filter(function (d) { return L.tab.ids.indexOf(d.id) < 0 && d.adapter !== 'twinkly' && (here(d.id) || S.isStrip(d)); }).map(function (d) { return d.id; }).sort(function (a, b) { return here(b) - here(a); });
  }
  function form(L) {
    var m = L.mk, goes = along(L), rooms = [], many = L.tab.ids.length > 1, same = function (l) { return l.length === L.on.length && l.every(function (id) { return L.on.indexOf(id) >= 0; }); };
    L.tab.ids.forEach(function (id) { var r = dev(id).room; if (r && dev(id).online && rooms.indexOf(r) < 0) rooms.push(r); });
    var pick = function (a, l, is) { return l.map(function (x) { return '<button data-lx="' + a + '" data-v="' + esc(x[0]) + '" class="' + (is(x[0]) ? 'sel' : '') + '">' + esc(x[1]) + '</button>'; }).join(''); };
    var on = !many ? '' : '<div class="lx-on"><span>Play on</span>' + (L.tab.key === 'all' ? pick('pl-room', rooms.map(function (r) { return [r, r]; }), function (r) { return same(inRoom(L, r)); }) : pick('on', L.tab.ids.filter(function (id) { return dev(id).online; }).map(function (id) { return [id, dev(id).name]; }), function (id) { return L.on.indexOf(id) >= 0; })) + '</div>';
    L.box.querySelector('.lx-set').innerHTML = '<label class="fl-name"><input type="text" maxlength="40" value="' + esc(m.name) + '" data-pl-name aria-label="Name of the playlist"></label><p class="fl-many">' + said(m) + '</p>' + on +
      (goes.length ? '<div class="lx-on"><span>Matched on</span>' + pick('pl-go2', goes.map(function (id) { return [id, dev(id).name]; }), function (id) { return m.follow.indexOf(id) >= 0; }) + '</div>' : '') +
      '<div class="lx-on"><span>Each for</span>' + pick('pl-sec', TIMES.some(function (t) { return t[0] === m.seconds; }) ? TIMES : TIMES.concat([[m.seconds, time(m.seconds)]]), function (x) { return x === m.seconds; }) + '</div>' +
      '<div class="lx-on"><span>Order</span>' + pick('pl-mix', [['', 'As I tap them'], ['1', 'Mixed up']], function (x) { return !!x === m.mixed; }) + '</div>' +
      '<div class="lx-on"><span>Plays</span>' + pick('pl-when', [['', 'When I tap play'], ['1', 'At set times']], function (x) { return !!x === !!m.at; }) + '</div>' +
      (m.at ? '<div class="lx-on fl-at"><label>Start <input type="time" value="' + esc(m.at.on) + '" data-pl-at="on"></label><label>Stop <input type="time" value="' + esc(m.at.off) + '" data-pl-at="off"></label></div><div class="lx-on fl-days">' + pick('pl-day', [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']], function (x) { return m.at.days.indexOf(x) >= 0; }) + '</div>' : '') +
      '<div class="lx-acts">' + (m.at ? '<button class="btn primary big" data-lx="pl-keep">Save</button><button class="btn" data-lx="pl-go">' + S.ICON.play + 'Play now</button>' : '<button class="btn primary big" data-lx="pl-go">' + S.ICON.play + 'Save and play</button>') + (m.id ? '<button class="btn danger" data-lx="pl-del">' + S.ICON.bin + 'Delete</button>' : '') + '</div>';
  }
  function said(m) { return m.items.length ? m.items.length + (m.items.length === 1 ? ' effect' : ' effects') + ' picked. Tap one again to take it out.' : 'Tap the pictures you want in it. Your lights stay as they are until it plays.'; }
  function inRoom(L, r) { return L.tab.ids.filter(function (id) { return dev(id).room === r && dev(id).online; }); }
  function marks(L) {
    [].forEach.call(L.box.querySelectorAll('.lx-grid .lx-card[data-v]'), function (b) { var v = b.getAttribute('data-v'), n = -1; L.mk.items.forEach(function (x, i) { if (x.id === v) n = i; }); b.classList.toggle('in', n >= 0); if (n >= 0) b.setAttribute('data-n', n + 1); });
    var p = L.box.querySelector('.fl-many'); if (p) p.textContent = said(L.mk); L.box.querySelector('.lx-mini').innerHTML = '<b>' + L.mk.items.length + ' picked</b><button class="btn primary" data-lx="pl-' + (L.mk.at ? 'keep">Save' : 'go">Save and play') + '</button>';
  }
  // Tapped: in it, and it's shown on the screen only. ("When I'm making a playlist I didn't want the lights to turn on when clicking an effect", 30 December 2026.) Tapped again: out of it.
  function tap(L, x) {
    var m = L.mk, i = m.items.map(function (y) { return y.id; }).indexOf(x.id); if (i >= 0) m.items.splice(i, 1); else m.items.push({ id: x.id, name: x.name });
    if (i < 0) m.see = x.id; marks(L);
  }
  function leave(L) { L.mk = null; L.box.classList.remove('listing'); L.box.querySelector('.lx-set').innerHTML = ''; L.filter = 'Playlists'; L.top = 0; L.sig = null; S.grid(); }
  function save(L, play) {
    var m = L.mk, body = { id: m.id, name: m.name, tab: L.tab.key, items: m.items, devices: L.on, follow: m.follow, seconds: m.seconds, mixed: m.mixed, at: m.at, play: play || m.was };
    return U.api('POST', '/api/lightlists', body).then(function (r) { if (draft === m) draft = null; state.lightLists = r.lists; if (r.failed && r.failed.length) U.toast(r.failed.join('. '), true); if (S.lab_() === L && L.mk === m) leave(L); }, function (e) { U.toast(e.message, true); });
  }
  function tell(id, what) { U.api('POST', '/api/lightlists/' + encodeURIComponent(id) + '/' + what, {}).then(function (r) { state.lightLists = r.lists; fresh(); if (r.failed && r.failed.length) U.toast(r.failed.join('. '), true); }, function (e) { U.toast(e.message, true); }); }
  // Going back keeps what was picked, as long as it is something.
  function back(L) { if (L.mk.id && L.mk.first === print(L)) leave(L); else if (L.mk.items.length > 1 && L.on.length) save(L, false); else leave(L); }
  function click(L, a, v) {
    a = a.slice(3); var m = L.mk, p = v && get(v);
    if (a === 'new') return edit(L, null);
    if (a === 'edit') { if (!p) return; if (p.tab === L.tab.key) return edit(L, p); return S.lab(null, { tab: p.tab, list: p.id }); }
    if (a === 'step') return restep(v);
    if (a === 'play' || a === 'stop' || a === 'next') return tell(v, a);
    if (!m) return;
    if (a === 'go' || a === 'keep') return save(L, a === 'go');
    if (a === 'del') { if (!m.sure) { m.sure = true; L.box.querySelector('[data-lx=pl-del]').lastChild.textContent = 'Really delete?'; return; } return U.api('POST', '/api/lightlists/' + encodeURIComponent(m.id) + '/delete', {}).then(function (r) { state.lightLists = r.lists; if (S.lab_() === L) leave(L); }, function (e) { U.toast(e.message, true); }); }
    if (a === 'go2') { var k = m.follow.indexOf(v); if (k >= 0) m.follow.splice(k, 1); else m.follow.push(v); } else if (a === 'sec') m.seconds = Number(v); else if (a === 'mix') m.mixed = !!v; else if (a === 'when') m.at = v ? m.at || { on: '18:00', off: '22:00', days: [0, 1, 2, 3, 4, 5, 6] } : null; else if (a === 'day') { var d = m.at.days.indexOf(Number(v)); if (d >= 0) m.at.days.splice(d, 1); else m.at.days.push(Number(v)); m.at.days.sort(); } else if (a === 'room') { L.on = inRoom(L, v); L.sig = null; } form(L); marks(L);
  }
  function fresh() { var L = S.lab_(); if (!L || !L.box) return; L.sig = null; if (L.filter === 'Playlists' && !L.mk && L.list.length) S.grid(); }
  document.getElementById('sheetBody').addEventListener('input', function (e) { var L = S.lab_(); if (L && L.mk && e.target.hasAttribute('data-pl-name')) L.mk.name = e.target.value; else if (L && L.mk && L.mk.at && e.target.hasAttribute('data-pl-at')) L.mk.at[e.target.getAttribute('data-pl-at')] = e.target.value; });
  U.on('lightLists', function (l) { state.lightLists = l; fresh(); });
  S.lists = { html: html, pics: pics, edit: edit, get: get, form: form, marks: marks, tap: tap, back: back, click: click, running: running };
})();
