// A light schedule on one page: 1 which lights, 2 what each of them shows and how bright, 3 when it goes on and off, 4 its name. Tried on the real lights
// while it's being made. The hub keeps it as a scene with its times (core/lightplan.js).
(function () {
  'use strict';
  var U = window.HubUI, $ = U.$, esc = U.esc, state = U.state;
  var M = null; // the one on the screen: { id, schedule, name, looks: { device id: { off, bright, effect, color } }, order, sel, timed, on, off, days, show, other, trying, back }

  function lights() {
    var rooms = state.rooms || [], at = function (d) { var i = rooms.indexOf(d.room); return i < 0 ? 999 : i; };
    return Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.kind === 'light' && (!d.needs || (M && M.looks[d.id])) && (!d.hidden || (M && M.looks[d.id])); })
      .sort(function (a, b) { return at(a) - at(b) || (a.name || '').localeCompare(b.name || ''); });
  }
  function dev(id) { return state.devices[id]; }
  function fxOf(d) { return ((d || {}).state || {}).effects || []; }
  function fxNamed(d, id) { return fxOf(d).filter(function (e) { return e.id === id; })[0] || (M && M.made && M.made[id]) || undefined; } // (made: what "Same for all" found, until the light's own list has it)
  function picked() { return lights().filter(function (d) { return M.looks[d.id]; }); }

  // What a light starts with: what it shows now, else warm white.
  function start(d) {
    var s = d.state || {}, o = { bright: Math.max(5, Math.round(s.brightness || 80)) };
    if (s.effect && fxNamed(d, s.effect)) o.effect = s.effect; else if (U.has(d, 'color')) o.color = /^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color : '#ffb347';
    return o;
  }
  function fromSteps(steps) {
    var looks = {};
    steps.forEach(function (x) {
      var d = dev(x.deviceId); if (!d || d.kind !== 'light') return;
      var l = looks[d.id] = looks[d.id] || { bright: null };
      if (x.action === 'power') { if (x.value) delete l.off; else l.off = true; } else if (x.action === 'brightness') l.bright = Number(x.value);
      else if (x.action === 'effect') { l.effect = x.value; delete l.color; } else if (x.action === 'color') { l.color = x.value; delete l.effect; }
    });
    return looks;
  }
  function anyLight(steps) { return (steps || []).some(function (x) { return (dev(x.deviceId) || {}).kind === 'light'; }); }

  // o: { scene: one to change, schedule: an old light schedule that becomes one of these, back: where to go afterwards }
  function open(o) {
    o = o || {};
    var s = o.scene, x = o.schedule, t = s ? U.sceneTimes(s) : {}, live = function (y) { return y && y.enabled ? y.time : ''; }, steps = s ? s.actions : x ? x.steps : [], when = (live(t.on) && t.on) || (live(t.off) && t.off);
    M = { id: s ? s.id : null, schedule: x ? x.id : null, name: s ? s.name : x ? x.name : '', looks: {}, on: s ? live(t.on) : x ? x.time : '18:00', off: s ? live(t.off) : x ? '' : '23:00', days: (when || x || { days: [0, 1, 2, 3, 4, 5, 6] }).days.slice(),
      show: s && s.show ? !s.show.off : undefined, parts: s && s.show ? s.show.parts : null, lab: {}, filter: 'All', pal: false, other: steps.filter(function (y) { return (dev(y.deviceId) || { kind: 'light' }).kind !== 'light'; }), back: o.back };
    M.looks = fromSteps(steps); M.timed = !s || !!(M.on || M.off);
    if (!M.timed) { M.on = '18:00'; M.off = '23:00'; }
    M.sel = (picked()[0] || {}).id || null;
    state.sheetMode = 'plan'; state.openId = '_'; $('settings').className = 'sheet hidden'; $('sheet').className = 'sheet lsch-sheet';
    draw(); M.was = snap(); clearInterval(M.timer); M.timer = setInterval(function () { if (M && (state.sheetMode !== 'plan' || /hidden/.test($('sheet').className))) leave(); }, 300);
  }
  function body() {
    return { id: M.id, schedule: M.schedule, name: M.name.trim(), lights: picked().map(function (d) { var l = M.looks[d.id]; return { id: d.id, off: !!l.off, bright: l.bright, effect: l.effect, color: l.color }; }),
      on: M.timed ? M.on : '', off: M.timed ? M.off : '', days: M.days, show: M.show };
  }
  function snap() { return JSON.stringify(body()); }
  function leave() { if (!M) return; var was = M; M = null; clearInterval(was.timer); clearTimeout(was.t); if (was.sent && !was.saved) U.api('POST', '/api/lightplan/try', {}).catch(function () {}); }

  // ---- What it looks like ----
  function dot(l, d) {
    if (l.off) return 'background:#23233c';
    if (l.effect) { var cs = ((fxNamed(d, l.effect) || {}).colors || []).slice(0, 6); return cs.length > 1 ? 'background:linear-gradient(135deg,' + cs.map(esc).join(',') + ')' : 'background:' + esc(cs[0] || '#8a7bff'); }
    return 'background:' + esc(l.color || '#ffd6a0');
  }
  function words(l, d) {
    if (l.off) return 'Stays off';
    var e = l.effect && fxNamed(d, l.effect);
    return [l.effect ? (e ? e.name : 'An effect it doesn\'t have any more') : l.color ? 'Colour' : 'On', l.bright && U.has(d, 'brightness') ? l.bright + '%' : ''].filter(Boolean).join(' · ');
  }
  function rowsHtml() {
    var room = null;
    return lights().map(function (d) {
      var l = M.looks[d.id], r = d.room || 'No room yet', h = r !== room ? '<h4>' + esc(r) + '</h4>' : ''; room = r;
      return h + '<div class="lsch-row' + (l ? ' on' : '') + (M.sel === d.id && l ? ' sel' : '') + '" data-row="' + esc(d.id) + '"><button class="lsch-tick" data-pl="tick" data-v="' + esc(d.id) + '" aria-label="' + (l ? 'Take out ' : 'Pick ') + esc(d.name) + '">' + (l ? '✓' : '') + '</button>' +
        '<button class="lsch-name" data-pl="light" data-v="' + esc(d.id) + '"><b>' + esc(d.name) + '</b><small>' + (l ? esc(words(l, d)) : d.online ? 'Tap to add' : 'Not answering right now') + '</small></button>' + (l ? '<i style="' + dot(l, d) + '"></i>' : '') + '</div>';
    }).join('') || '<p class="muted">There are no lights in the hub yet.</p>';
  }
  function editHtml() {
    var d = dev(M.sel), l = d && M.looks[d.id];
    if (!l) return '<div class="lsch-empty"><b>Tap the lights you want in it.</b><span>Then choose what each one shows: an effect or a colour, and how bright.</span></div>';
    var can = U.has(d, 'color'), hs = U.hexHS(l.color || '#ffb347'), k = U.knobPos(hs.h, hs.s), many = picked().length > 1;
    return '<div class="lsch-top"><b>' + esc(d.name) + '</b>' + (l.off ? '' : (U.has(d, 'brightness') ? '<div class="mk-speed lsch-bri"><span>Brightness</span><input type="range" id="plBri" min="1" max="100" step="1" aria-label="Brightness" value="' + (l.bright || 100) + '" style="--p:' + (l.bright || 100) + '%"><b>' + (l.bright ? l.bright + '%' : 'as it is') + '</b></div>' : '')) + '<span class="sc-pw"><button data-pl="pw" data-v="on" class="' + (l.off ? '' : 'sel') + '">On</button><button data-pl="pw" data-v="off" class="' + (l.off ? 'sel' : '') + '">Stays off</button></span>' +
      (many ? '<button class="btn" data-pl="same">Same for all ' + picked().length + '</button>' : '') + '</div>' +
      (l.off ? '<p class="muted">This light is switched off when the others come on.</p>' :
        (!can ? '' : !fxOf(d).length ? '<div class="lsch-pal">' + palette(l, k, hs) + '</div>' :
          '<div class="lsch-bar"><button class="lsch-cb' + (M.pal ? ' sel' : '') + '" data-pl="pal"><i style="background:' + esc(l.color || RAINBOW) + '"></i>Colour<em>' + (M.pal ? '✕' : '') + '</em></button><div class="lx-chips">' + (M.pal ? '' : chipsHtml(d)) + '</div></div>' +
          (M.pal ? '<div class="lsch-pal">' + palette(l, k, hs) + '</div>' : '<div class="lsch-fx"><div class="fx-all">' + fxHtml(d, l) + '</div></div>')));
  }
  var RAINBOW = 'conic-gradient(#ff3b3b,#ffd23b,#3bff6c,#3bd8ff,#5b4dff,#ff3bd0,#ff3b3b)';
  function palette(l, k, hs) {
    return '<div class="cwheel" data-plwheel><div class="cknob" style="left:' + k[0] + '%;top:' + k[1] + '%;background:' + U.hsHex(hs.h, hs.s) + '"></div></div><div class="swatches quick">' +
      U.COLORS.map(function (c) { return '<button data-pl="col" data-v="' + c + '" style="background:' + c + ';--c:' + c + '" class="' + (l.color === c ? 'sel' : '') + '" aria-label="' + c + '"></button>'; }).join('') + '</div>';
  }
  // The effects, in the same groups as in the Effect Lab. The hub is asked once for each light how they are sorted.
  function groupsOf(d) {
    var r = M.lab[d.id]; if (!r) {
      var me = M; M.lab[d.id] = { wait: true };
      U.api('GET', '/api/effects/lab?device=' + encodeURIComponent(d.id)).then(function (x) { me.lab[d.id] = x; }, function () { me.lab[d.id] = { list: null }; }).then(function () { if (M === me && M.sel === d.id && !M.pal && M.looks[d.id] && !M.looks[d.id].off) paint(true); });
      return null;
    }
    if (r.wait) return null;
    if (!r.list) return [['Effects', fxOf(d)]]; // it didn't say: all of them in one list
    var now = r.list.filter(function (x) { return (x.fold || x.pick) && x.id === (M.looks[d.id] || {}).effect; }), playing = r.list.filter(function (x) { return x.pick && x.id === (d.state || {}).effect && now.indexOf(x) < 0; }); // (what it has already, also when that isn't in the short list; and what the light plays now, in the colours that were chosen for it)
    return (now.length ? [['In this schedule', now]] : []).concat(playing.length ? [['Playing now', playing]] : [], window.HubLights.sorted(r.list, r.loved || [], r.kind, r.kind === 'panels' ? d.id : (d.info || {}).strip ? 'strips' : 'others')).filter(function (g) { return g[1].length; });
  }
  function filterOf(gs) { return gs.some(function (g) { return g[0] === M.filter; }) ? M.filter : 'All'; }
  function chipsHtml(d) {
    var gs = groupsOf(d); if (!gs || gs.length < 2) return ''; var f = filterOf(gs);
    return ['All'].concat(gs.map(function (g) { return g[0]; })).map(function (n) { return '<button data-pl="filter" data-v="' + esc(n) + '" class="' + (n === f ? 'sel' : '') + '">' + (n === 'Favourites' ? '♥ ' : '') + esc(n) + '</button>'; }).join('');
  }
  function fxHtml(d, l) {
    var gs = groupsOf(d); if (!gs) return '<p class="muted">One moment…</p>'; var f = filterOf(gs);
    return gs.filter(function (g) { return f === 'All' ? g[0] !== 'Favourites' && g[0] !== 'New' : g[0] === f; }).map(function (g) {
      return '<div class="fx-group"><h4>' + esc(g[0]) + ' <em>' + g[1].length + '</em></h4><div class="' + (M.lab[d.id].list ? 'lsch-mov' : 'fx-grid') + '">' + g[1].map(function (x) { return M.lab[d.id].list ? '<button class="lx-card' + (l.effect === x.id ? ' sel' : '') + '" data-act="effect" data-val="' + esc(x.id) + '"><canvas data-fx="' + esc(x.id) + '"></canvas><b>' + esc(x.name) + '</b></button>' : U.fxTile(d, fxNamed(d, x.id) || x, l.effect === x.id, true); }).join('') + '</div></div>';
    }).join('');
  }
  function whenSays() {
    if (!M.timed) return 'It comes on when you tap it, or say "Hey ' + esc(U.wakeName()) + ', turn on ' + esc(M.name.trim() || 'Evening lights') + '".';
    if (!M.on && !M.off) return 'Pick a time for it to go on.';
    var night = M.on && M.off && M.off <= M.on;
    return [M.on ? 'On at ' + U.clock12(M.on) : '', M.off ? (M.on ? 'off' : 'Off') + ' at ' + U.clock12(M.off) + (night ? ' the next day' : '') : 'and stays on until you switch it off'].filter(Boolean).join(', ') + ' · ' + (M.days.length ? U.daysText(M) : 'just once');
  }
  function draw() {
    $('sheetBody').innerHTML = '<h2>' + (M.id ? 'Change ' + esc(M.name) : 'New light schedule') + '</h2><div class="lsch"><div class="lsch-l"><h3><em>1</em>Which lights</h3><div id="plRows"></div></div>' +
      '<div class="lsch-r"><h3><em>2</em>What each one shows</h3><div id="plEd"></div></div></div>' +
      '<div class="lsch-when"><h3><em>3</em>When</h3><div class="lsch-how"><button data-pl="timed" data-v="1">At set times</button><button data-pl="timed" data-v="">Only when I tap it</button></div>' +
      '<div class="lsch-times"><label>On <input type="time" id="plOn" value="' + esc(M.on) + '"></label><label>Off <input type="time" id="plOff" value="' + esc(M.off) + '"></label>' + U.daysHtml(M.days).replace(/data-act="schDay"/g, 'data-pl="day"').replace(/data-val=/g, 'data-v=') + '</div><div class="sub" id="plSay"></div>' +
      (M.parts ? '<label class="check-inline"><input type="checkbox" id="plTurns"> Don\'t stay on what I picked, but change through the evening: ' + M.parts.map(function (p) { return esc(p.name); }).join(', then ') + '</label>' : '') +
      (M.other.length ? '<div class="sub">It also does this, which stays as it is: ' + esc(M.other.map(U.stepText).join(', ')) + '</div>' : '') + '</div>' +
      '<div class="mk-save lsch-save"><b><em>4</em>Name it</b><input id="plName" maxlength="36" placeholder="e.g. Evening lights" autocomplete="off" value="' + esc(M.name) + '"><button class="btn" data-pl="try"></button><button class="btn primary big" data-pl="save">Save</button>' + (M.id ? '<button class="btn danger" data-pl="delete">Delete</button>' : '') + '</div>';
    paint(true);
  }
  // all: the right side too. Otherwise that stays as it is, with its list of effects where it was scrolled to.
  function paint(all) {
    var ed = $('plEd'), row, b = $('sheetBody');
    if (all) {
      if (ed.parentNode.className !== 'lsch-r') document.querySelector('.lsch-r').appendChild(ed);
      ed.innerHTML = editHtml(); var on = ed.querySelector('.fx-all .sel'), box = ed.querySelector('.fx-all'); if (on && box) box.scrollTop = Math.max(0, on.getBoundingClientRect().top - box.getBoundingClientRect().top - 60);
      $('plRows').innerHTML = rowsHtml();
      var d = dev(M.sel), r = d && M.lab[d.id]; if (r && r.list && box) (function (me) { window.HubLab.gallery(box, r, d, function () { return M === me && state.sheetMode === 'plan' && document.body.contains(box); }); })(M);
      if (window.innerWidth <= 900 && M.sel && (row = b.querySelector('.lsch-row.sel'))) row.parentNode.insertBefore(ed, row.nextSibling); // a phone shows it right under the light
    } else {
      lights().forEach(function (d) { var r = b.querySelector('[data-row="' + d.id + '"]'), l = M.looks[d.id]; if (!r || !l) return; r.querySelector('small').textContent = words(l, d); var i = r.querySelector('i'); if (i) i.setAttribute('style', dot(l, d)); });
      var me = M.looks[M.sel] || {}, hs = U.hexHS(me.color || '#ffb347'), k = U.knobPos(hs.h, hs.s), kn = ed.querySelector('.cknob');
      [].forEach.call(ed.querySelectorAll('[data-act="effect"]'), function (x) { x.classList.toggle('sel', x.getAttribute('data-val') === me.effect); });
      [].forEach.call(ed.querySelectorAll('[data-pl="col"]'), function (x) { x.classList.toggle('sel', x.getAttribute('data-v') === me.color); });
      var sw = ed.querySelector('.lsch-cb i'); if (sw) sw.style.background = me.color || RAINBOW;
      if (kn && me.color) { kn.style.left = k[0] + '%'; kn.style.top = k[1] + '%'; kn.style.background = U.hsHex(hs.h, hs.s); }
    }
    [].forEach.call(b.querySelectorAll('[data-pl="timed"]'), function (x) { x.className = !!x.getAttribute('data-v') === M.timed ? 'sel' : ''; });
    b.querySelector('.lsch-times').className = 'lsch-times' + (M.timed ? '' : ' hidden');
    $('plSay').innerHTML = whenSays();
    if ($('plTurns')) $('plTurns').checked = !!M.show;
    var t = b.querySelector('[data-pl="try"]'); t.textContent = M.trying ? 'Stop trying' : 'Try it now'; t.className = 'btn' + (M.trying ? ' on' : '');
    if (M.trying) { clearTimeout(M.t); M.t = setTimeout(push, 300); }
  }
  function push() {
    var me = M; if (!me || !me.trying) return;
    if (me.busy) { me.again = true; return; }
    var now = body().lights, key = JSON.stringify(now); if (key === me.key) return;
    me.busy = true; me.sent = true; me.key = key;
    U.api('POST', '/api/lightplan/try', { lights: now }).then(function (r) { if (r.failed && r.failed.length) U.toast(r.failed.join('. '), true); }, function (e) { U.toast(e.message, true); }).then(function () {
      me.busy = false;
      if (M !== me || !me.trying) { if (!me.saved) U.api('POST', '/api/lightplan/try', {}).catch(function () {}); return; } // closed or stopped meanwhile
      if (me.again) { me.again = false; push(); }
    });
  }
  // The same look on every light that's picked: the brightness, and the colour or the effect. One that doesn't have that effect gets its own that is nearest (core/match.js).
  function same() {
    var me = M, sel = M.sel, from = Object.assign({}, M.looks[sel]), rest = picked().filter(function (d) { return d.id !== sel; }), ask = [];
    rest.forEach(function (d) {
      var l = M.looks[d.id]; if (from.off) { l.off = true; return; }
      delete l.off; if (from.bright && U.has(d, 'brightness')) l.bright = from.bright;
      if (!U.has(d, 'color')) return;
      if (from.effect) ask.push(d.id); else if (from.color) { l.color = from.color; delete l.effect; }
    });
    M.show = M.parts ? false : undefined;
    var all = (rest.length === 1 ? 'Both' : 'All ' + (rest.length + 1)) + ' lights are the same now.';
    if (!ask.length) { paint(); return U.toast(all); }
    if (M.asking) return; M.asking = true;
    U.api('POST', '/api/effects/same', { from: sel, effect: from.effect, to: ask }).then(function (r) {
      me.asking = false; if (M !== me) return;
      var near = [], without = []; me.made = me.made || {};
      ask.forEach(function (id) {
        var l = me.looks[id], x = r.lights[id], n = (dev(id) || {}).name; if (!l) return; // (taken out meanwhile)
        if (!x) { without.push(n); return; }
        me.made[x.id] = x; l.effect = x.id; delete l.color; if (!x.same) near.push([n, x.name.replace(' · same colours', '')]);
        if (me.lab[id] && me.lab[id].list && !me.lab[id].list.some(function (y) { return y.id === x.id; })) delete me.lab[id]; // its list is asked for again, with this one in it
      });
      paint();
      if (without.length) return U.toast('That effect isn\'t there any more, so ' + without.join(' and ') + (without.length > 1 ? ' stay as they were.' : ' stays as it was.') + ' Pick another one and try again.', true);
      U.toast(!near.length ? all : near.length < 3 ? near.map(function (x) { return x[0] + ' plays ' + x[1]; }).join(' and ') + ', the closest ' + (near.length > 1 ? 'they have.' : 'it has.') : 'Done. ' + near.length + ' of them play the closest effect they have.');
    }, function (e) { me.asking = false; if (M === me) { paint(); U.toast(e.message, true); } });
  }
  function look(o) { // a colour or an effect for the light that's open
    var l = M.looks[M.sel]; if (!l) return;
    delete l.effect; delete l.color; if (o.effect) l.effect = o.effect; else l.color = o.color;
    if (M.parts) M.show = false; // another look than the ones that take turns
    paint();
  }
  function done(me) { leave(); if (me.back) me.back(); else U.openSettings('schedules'); }

  $('sheetBody').addEventListener('click', function (ev) {
    if (!M || state.sheetMode !== 'plan') return;
    var fx = ev.target.closest('#plEd [data-act]'), b = ev.target.closest('[data-pl]'), d, l;
    if (fx) { if (fx.getAttribute('data-act') === 'effect') look({ effect: fx.getAttribute('data-val') }); return; }
    if (!b) return;
    var a = b.getAttribute('data-pl'), v = b.getAttribute('data-v');
    if (a === 'light' || a === 'tick') {
      d = dev(v); if (!d) return;
      if (a === 'tick' && M.looks[v]) { delete M.looks[v]; if (M.sel === v) M.sel = (picked()[0] || {}).id || null; return paint(true); }
      if (!M.looks[v]) M.looks[v] = start(d);
      if (M.sel !== v) { M.pal = false; M.filter = 'All'; } M.sel = v; return paint(true);
    }
    l = M.looks[M.sel];
    if (a === 'pw') { if (v === 'off') l.off = true; else { delete l.off; if (!l.bright && !l.effect && !l.color) M.looks[M.sel] = start(dev(M.sel)); } return paint(true); }
    if (a === 'col') return look({ color: v });
    if (a === 'pal') { M.pal = !M.pal; return paint(true); }
    if (a === 'filter') { var x0 = b.parentNode.scrollLeft; M.filter = v; paint(true); $('plEd').querySelector('.lx-chips').scrollLeft = x0; $('plEd').querySelector('.fx-all').scrollTop = 0; return; }
    if (a === 'same') return same();
    if (a === 'timed') { M.timed = !!v; return paint(); }
    if (a === 'day') { var n = Number(v), i = M.days.indexOf(n); if (i >= 0) M.days.splice(i, 1); else M.days.push(n); M.days.sort(); b.classList.toggle('sel', i < 0); return paint(); }
    if (a === 'try') {
      if (!picked().length) return U.toast('Tap at least one light first', true);
      M.trying = !M.trying; M.key = null;
      if (!M.trying) { M.sent = false; U.api('POST', '/api/lightplan/try', {}).catch(function () {}); }
      return paint();
    }
    if (a === 'save') return save(b);
    if (a === 'delete') {
      if (!confirm('Delete "' + M.name + '"? Its times go too.')) return;
      var me = M, sc = state.automation.scenes.filter(function (s) { return s.id === me.id; })[0], its = sc && U.sceneOffOf(sc), del = function (id) { return U.api('POST', '/api/scenes/' + encodeURIComponent(id) + '/delete'); };
      (its ? del(its.id) : Promise.resolve()).then(function () { return del(me.id); }).then(function () { U.toast('Deleted'); done(me); }, function (e) { U.toast(e.message, true); });
    }
  });
  function save(b) {
    var me = M, say = function (m, el) { U.toast(m, true); if (el) el.focus(); };
    if (!picked().length) return say('Tap at least one light first');
    if (M.timed && !M.on && !M.off) return say('Pick a time for it to go on', $('plOn'));
    if (!M.name.trim()) return say('Give it a name first', $('plName'));
    b.disabled = true; clearTimeout(M.t); me.trying = false;
    U.api('POST', '/api/lightplan', body()).then(function (r) {
      me.saved = true;
      U.toast(r.live ? 'Saved. It\'s on now' + (me.timed && me.off ? ', until ' + U.clock12(me.off) : '') + '.' : 'Saved. ' + (me.timed ? (me.on ? 'It comes on at ' + U.clock12(me.on) : 'It goes off at ' + U.clock12(me.off)) + '.' : 'Tap On to use it.') + (r.over && r.over.length ? ' It goes before ' + r.over.slice(0, 2).join(' and ') + ' on the lights they share.' : '')); done(me);
    }, function (e) { b.disabled = false; U.toast(e.message, true); });
  }
  $('sheetBody').addEventListener('input', function (ev) {
    if (!M || state.sheetMode !== 'plan') return;
    var t = ev.target, v = t.value;
    if (t.id === 'plBri') { M.looks[M.sel].bright = Number(v); t.style.setProperty('--p', v + '%'); t.parentNode.querySelector('b').textContent = v + '%'; paint(); }
    if (t.id === 'plOn') { M.on = v; paint(); }
    if (t.id === 'plOff') { M.off = v; paint(); }
    if (t.id === 'plName') { M.name = v; $('plSay').innerHTML = whenSays(); }
    if (t.id === 'plTurns') { M.show = t.checked; }
  });
  var hold = null;
  function touch(ev) { if (!M || !hold) return; var p = U.wheelPoint(ev, hold); look({ color: U.hsHex(p.h, p.s) }); }
  $('sheetBody').addEventListener('pointerdown', function (ev) {
    var w = M && ev.target.closest('[data-plwheel]'); if (!w) return;
    hold = w; try { w.setPointerCapture(ev.pointerId); } catch (x) {}
    touch(ev); ev.preventDefault();
  });
  $('sheetBody').addEventListener('pointermove', touch);
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { hold = null; }); });

  window.HubPlan = { open: open, anyLight: anyLight, changed: function () { return !!M && !M.saved && snap() !== M.was; } };
})();
