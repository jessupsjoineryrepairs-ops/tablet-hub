// Lights: the two effect makers. For Nanoleaf: colours, how they move over the panels, on a picture of the real panels that moves as they will, or
// painted by hand. For Tapo strips: colours each with their own brightness, and how one follows the other. Both show it on the real lights while it's
// being built. effects.js says how a movement looks; the hub keeps what is saved (core/myfx.js) and offers it on the lights it was made for.
(function () {
  'use strict';
  var U = window.HubUI, E = window.HubEffects, $ = U.$, esc = U.esc, state = U.state;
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
    ['Romance', ['#ff0040', '#ff5a8c', '#b4003c']], ['Halloween', ['#ff6400', '#7800c8', '#32dc00']]];
  var M = null; // the one being built: { kind: 'panels' | 'strip', e, id, sel, on: [device ids], svg, places, back }

  function kindOf(d) { return (d.state || {}).fxKind || 'strip'; }
  function kindName(kind) { return kind === 'panels' ? 'Nanoleaf' : allOf(kind).some(function (d) { return d.adapter === 'tapo'; }) ? 'Tapo strip' : 'light strip'; }
  function lights() { return allOf(M.kind).filter(function (d) { return d.online; }); }
  function allOf(kind) { return Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.kind === 'light' && !d.needs && !d.hidden && U.has(d, 'color') && kindOf(d) === kind; }).sort(function (a, b) { return isStrip(b) - isStrip(a) || (a.room || '').localeCompare(b.room || '') || a.name.localeCompare(b.name); }); }
  // An effect for strips is for all of them, so there's nothing to choose. From Settings it can be shown on every strip that's on; from a strip's own page, on that one.
  function strips() { var l = allOf('strip'), t = l.filter(isStrip); return t.length ? t : l; }
  function showOn() { return (M.all ? strips() : [state.devices[M.first]]).filter(function (d) { return d && d.online && (!M.all || (d.state || {}).on); }).map(function (d) { return d.id; }); }
  function eff() { var e = M.e; return { for: M.kind, name: e.name, move: e.move, colors: e.colors, bright: e.bright, speed: e.speed, back: !!e.back, panels: e.panels || {} }; }
  function moves() { return E.movesFor(M.kind, M.layout); }

  function alongs(m) { return !!(m.along || m.on); } // the first group: along a strip, or made for how these panels hang
  function moveNow() { return moves().filter(function (x) { return x.id === M.e.move; })[0] || moves()[0]; }

  // o: { id: one of ours to change, device: a light to show it on, kind: for which lights when there's neither, check: see first whether that strip can
  //      show colours along it, play: the effect to start once that's known, back: where to go afterwards }
  function make(o) {
    o = o || {};
    var d = o.device && state.devices[o.device];
    U.api('GET', '/api/effects').then(function (r) {
      var old = o.id && r.effects.filter(function (x) { return x.id === o.id; })[0], kind = old ? old.for : d ? kindOf(d) : o.kind || 'strip';
      M = { kind: kind, all: kind === 'strip' && !o.device, id: old ? old.id : null, sel: 0, on: [], back: o.back, play: o.play, asking: !!o.check, t0: Date.now(), e: old ? JSON.parse(JSON.stringify(old)) : { name: '', move: '', colors: SETS[0][1].slice(0, 3), speed: 5 } };
      M.e.bright = M.e.colors.map(function (c, i) { return (M.e.bright || [])[i] || 100; });
      // A painted one belongs to the Nanoleaf whose panels it was painted on.
      if (old && old.move === 'paint') d = allOf(kind).filter(function (x) { return ((x.state || {}).effects || []).some(function (e) { return e.id === old.id; }); })[0] || d;
      if (!d || kindOf(d) !== kind) d = lights()[0] || allOf(kind)[0];
      if (d && d.online && (o.device || o.id) && !M.all) M.on = [d.id];
      M.first = d ? d.id : null;
      return kind === 'panels' ? panels(M.first) : null;
    }).then(function () {
      if (M.kind === 'panels' && !M.svg) { M = null; return U.toast('The Nanoleaf isn\'t answering right now, so its panels can\'t be drawn. Try again in a moment.', true); }
      if (!M.e.move) M.e.move = moves().filter(function (m) { return m.id !== 'paint'; })[0].id; // (there's nothing to see of that until something is painted)
      M.was = JSON.stringify(M.e);
      state.sheetMode = 'maker'; state.openId = '_'; $('settings').className = 'sheet hidden'; $('sheet').className = 'sheet mk-sheet' + (M.asking ? ' asking' : '');
      draw(); clearInterval(M.timer); M.timer = setInterval(tick, M.kind === 'panels' ? 40 : 90);
      if (o.check && M.first) { M.on = [M.first]; M.e.move = 'run'; M.check = { id: M.first, way: null }; paint(); } else if (M.on.length) show();
    }, function (e) { M = null; U.toast(e.message, true); });
  }
  // The panels of one Nanoleaf, to draw it on.
  function panels(id) { var me = M; return U.api('GET', '/api/effects?device=' + encodeURIComponent(id || '')).then(function (r) { me.svg = r.svg; me.places = r.places || []; me.pic = id; me.layout = r.layout; }); }
  function around() { // the lights of a strip behind a TV: up on the left, over the top, down on the right
    var out = '', at = function (x, y) { out += '<i style="left:' + x.toFixed(1) + '%;top:' + y.toFixed(1) + '%"></i>'; }, i;
    for (i = 0; i < 8; i++) at(20, 80 - i * 8);
    for (i = 0; i < 16; i++) at(20 + (i + 0.5) * 60 / 16, 18);
    for (i = 0; i < 8; i++) at(80, 24 + i * 8);
    return out;
  }
  function draw() {
    var nano = M.kind === 'panels', chip = function (m) { return '<button data-mk="move" data-v="' + m.id + '">' + m.name + '</button>'; }, list = moves();
    $('sheetBody').innerHTML = '<h2>' + (M.asking ? 'One quick check, just this once' : (M.id ? 'Change your ' : 'New ') + kindName(M.kind) + ' effect') + '</h2><div class="mk ' + M.kind + '"><div class="mk-left">' +
      (nano ? '<div class="mk-panels">' + M.svg + '</div>' : '<div class="mk-tv">' + around() + '<b></b></div>') +
      '<div id="mkPaint"></div><div id="mkFast"><h3><em>3</em>How fast</h3><div class="mk-speed"><span>Slow</span><input type="range" id="mkSpeed" min="1" max="10" step="1" aria-label="Speed"><span>Fast</span><button class="btn" data-mk="back">Other way round</button></div></div>' +
      '<div class="mk-on"><b>' + (nano ? 'See it on the real panels while you make it' : 'This will be in the effects of all your ' + kindName('strip') + 's') + '</b><div class="chips" id="mkOn"></div><small id="mkSaid"></small></div></div>' +
      '<div class="mk-right"><h3><em>1</em>Colours</h3><div class="mk-cols" id="mkCols"></div><div class="mk-pick"><div class="cwheel" data-mkwheel><div class="cknob"></div></div><div><div class="swatches quick">' +
      U.COLORS.map(function (c) { return '<button data-mk="quick" data-v="' + c + '" style="background:' + c + ';--c:' + c + '" aria-label="' + c + '"></button>'; }).join('') + '</div><div class="mk-sets">' +
      SETS.map(function (s, i) { return '<button data-mk="set" data-v="' + i + '"><i style="background:linear-gradient(90deg,' + s[1].join(',') + ')"></i>' + s[0] + '</button>'; }).join('') + '</div></div></div>' +
      (nano ? '' : '<div class="mk-speed mk-bri"><span>How bright this colour is</span><input type="range" id="mkBri" min="5" max="100" step="5" aria-label="How bright this colour is"><b></b></div>') +
      '<h3><em>2</em>How it moves</h3>' + ('<div class="mk-two"><div><small>' + (!nano ? 'Different colours along the strip' : M.layout === 'rings' ? 'Made for your rings' : 'Made for your zigzag') + '</small><div class="mk-moves">' + list.filter(alongs).map(chip).join('') + '</div></div><div><small>' + (nano ? 'For any Nanoleaf' : 'The whole strip at once') + '</small><div class="mk-moves">' + list.filter(function (m) { return !alongs(m); }).map(chip).join('') + '</div></div></div>') +
      '<div class="sub" id="mkAbout"></div><div id="mkCheck"></div>' +
      '</div></div><div class="mk-save"><b><em>4</em>Name it</b><input id="mkName" maxlength="30" placeholder="e.g. Movie night" autocomplete="off" value="' + esc(M.e.name) + '"><button class="btn primary big" data-mk="save">Save</button>' + (M.id ? '<button class="btn danger" data-mk="delete">Delete</button>' : '') + '</div>';
    paint();
  }
  // What the buttons show, without touching the name being typed.
  function paint() {
    var e = M.e, b = $('sheetBody'), hs = U.hexHS(e.colors[M.sel]), k = U.knobPos(hs.h, hs.s), knob = b.querySelector('.cknob'), m = moveNow(), way = b.querySelector('[data-mk="back"]'), bri = $('mkBri');
    $('mkCols').innerHTML = e.colors.map(function (c, i) { return '<span class="' + (i === M.sel ? 'sel' : '') + '"><button data-mk="col" data-v="' + i + '" style="background:' + c + '" aria-label="Colour ' + (i + 1) + '"></button>' + (i === M.sel && e.colors.length > 1 ? '<button class="x" data-mk="less" aria-label="Take this colour out">×</button>' : '') + '</span>'; }).join('') +
      (e.colors.length < E.MAX ? '<span><button class="add" data-mk="more" aria-label="Add a colour">+</button></span>' : '');
    knob.style.left = k[0] + '%'; knob.style.top = k[1] + '%'; knob.style.background = e.colors[M.sel];
    [].forEach.call(b.querySelectorAll('[data-mk="move"]'), function (x) { x.className = x.getAttribute('data-v') === e.move ? 'sel' : ''; });
    $('mkAbout').textContent = m.about + '.';
    $('mkPaint').innerHTML = e.move !== 'paint' ? '' : '<span>' + (M.kind === 'panels' ? 'Pick a colour, then tap the panels here, or slide over them.' : 'Pick a colour, then tap the lights here, or slide along them. A strip has ' + E.PARTS + ' parts, and each can have its own colour.') + '</span><button class="btn" data-mk="fill">All in this colour</button><button class="btn" data-mk="clear">Clear</button>' + (M.kind === 'strip' ? '<button class="btn" data-mk="flip">Swap the ends</button>' : '');
    if (bri) { bri.value = e.bright[M.sel]; bri.style.setProperty('--p', e.bright[M.sel] + '%'); bri.parentNode.querySelector('b').textContent = e.bright[M.sel] + '%'; }
    $('mkFast').className = e.move === 'paint' ? 'hidden' : m.still ? 'mk-off' : '';
    $('mkSpeed').value = e.speed; $('mkSpeed').style.setProperty('--p', (e.speed - 1) / 9 * 100 + '%');
    way.className = 'btn' + (e.back ? ' on' : '') + (m.way ? '' : ' mk-off');
    if (M.kind === 'strip') $('mkOn').innerHTML = '<button data-mk="show" class="' + (M.on.length ? 'sel' : '') + '">' + (M.on.length ? 'Stop showing it on ' : 'Show it on ') + (M.all ? 'my strips' : esc((state.devices[M.first] || {}).name || 'the strip')) + '</button>';
    else $('mkOn').innerHTML = lights().map(function (d) { return '<button data-mk="on" data-v="' + esc(d.id) + '" class="' + (M.on.indexOf(d.id) >= 0 ? 'sel' : '') + '">' + esc(d.name) + (allOf(M.kind).some(function (x) { return x !== d && x.name === d.name; }) && d.room ? ' · ' + esc(d.room) : '') + '</button>'; }).join('') || '<span class="muted">None of them are answering right now.</span>';
    var pic = b.querySelector('.mk-panels, .mk-tv'); pic.classList.toggle('tap', e.move === 'paint');
    $('mkCheck').innerHTML = checkHtml();
  }

  // ---- Can this strip show different colours along it? Nobody but the person looking at it can tell. The hub has three ways (adapters/tapo-along.js). ----
  var WAYS = ['a', 'b', 'c'], RGB = { for: 'strip', name: 'Test', move: 'blocks', colors: ['#ff0000', '#00ff00', '#0000ff'], bright: [100, 100, 100], speed: 6 };
  function isStrip(d) { return !!d && d.adapter === 'tapo' && !!(d.info || {}).strip; }
  // Has nobody said yet what this strip shows? With an effect: is it one that would run along it?
  function asks(d, fx) { return isStrip(d) && d.online && !(d.state || {}).along && (fx === undefined || /^tapo:/.test(fx) || (/^my:/.test(fx) && ((d.state || {}).effects || []).some(function (e) { return e.id === fx && e.along; }))); }
  function unsure() { return M.on.map(function (id) { return state.devices[id]; }).filter(function (d) { return isStrip(d) && !(d.state || {}).along; })[0]; }
  function checkHtml() {
    if (M.kind !== 'strip') return '';
    var c = M.check, d = c ? state.devices[c.id] : null, no;
    if (c && !c.way) return '<div class="mk-ask"><b>Can ' + esc(d.name) + ' show different colours along it?</b><span>Only you can see that. Look at the strip, then tap start.</span><button class="btn primary" data-mk="check" data-v="a">Start</button><button class="btn" data-mk="nocheck">Not now</button></div>';
    if (c) return '<div class="mk-ask"><b>Look at ' + esc(d.name) + ' now. Try ' + (WAYS.indexOf(c.way) + 1) + ' of 3</b><span>Do you see red, green and blue next to each other? Give it a few seconds.</span><button class="btn primary" data-mk="saw" data-v="yes">Yes, and they move</button><button class="btn" data-mk="saw" data-v="still">Yes, but they stand still</button><button class="btn" data-mk="saw" data-v="no">No, one colour</button></div>';
    if (!moveNow().along) return '';
    if ((d = unsure())) return '<div class="mk-ask"><b>Can ' + esc(d.name) + ' show different colours along it?</b><span>A quick check, once: you look at the strip and say what you see.</span><button class="btn primary" data-mk="ask" data-v="' + esc(d.id) + '">Check it</button></div>';
    no = M.on.map(function (id) { return state.devices[id]; }).filter(function (x) { return x && (x.adapter !== 'tapo' || (x.state || {}).along === 'none'); })[0];
    return no ? '<div class="mk-ask"><span>' + esc(no.name) + ' shows one colour at a time, so there the colours come one after the other.</span>' + (isStrip(no) ? '<button class="btn" data-mk="ask" data-v="' + esc(no.id) + '">Check again</button>' : '') + '</div>' : '';
  }
  function setWay(id, way) { var d = state.devices[id]; if (d) d.state = Object.assign({}, d.state, { along: way || null }); return U.act(id, 'along', way || ''); }
  function tryWay(way) {
    var c = M.check, me = M; c.way = way; paint();
    setWay(c.id, way).then(function () { me.sent = true; return U.api('POST', '/api/effects/try', { effect: RGB, deviceIds: [c.id] }); }).catch(function (e) { U.toast(e.message, true); });
  }
  function saw(what) {
    var c = M.check, i = WAYS.indexOf(c.way), end = function (way, said) {
      var model = ((state.devices[c.id] || {}).info || {}).model, same = allOf('strip').filter(function (d) { return isStrip(d) && ((d.info || {}).model === model || d.id === c.id); }); // the same model does the same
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

  function tick() {
    if (!M) return;
    if (state.sheetMode !== 'maker' || /hidden/.test($('sheet').className)) return leave(); // closed, or something else came up in its place
    if (document.hidden) return;
    var t = (Date.now() - M.t0) / 1000, now = M.check && M.check.way ? RGB : eff(), key = JSON.stringify(now), i;
    if (M.key !== key) { M.key = key; M.next = 0; if (M.kind === 'panels') M.plan = E.plan(now); else { M.row = E.along(now); M.one = E.single(now); } }
    if (M.kind === 'strip') {
      if (!M.row && M.next && Date.now() < M.next) return;
      var c = M.row ? null : M.one.at(t, M.n || 0), dots = document.querySelectorAll('.mk-tv i'), list = M.row ? E.strand(M.row, dots.length, t).map(E.hex) : null; M.n = (M.n || 0) + 1; M.next = Date.now() + M.one.every;
      for (i = 0; i < dots.length; i++) { var x = list ? list[i] : c.color; dots[i].style.background = x; dots[i].style.color = x; dots[i].style.opacity = list ? 1 : 0.08 + 0.92 * c.level / 100; }
      return;
    }
    var polys = document.querySelectorAll('.mk-panels polygon');
    for (i = 0; i < polys.length && i < M.places.length; i++) polys[i].setAttribute('fill', E.hex(E.colour(M.plan, M.places[i], t)));
  }
  function leave() { if (!M) return; var was = M; M = null; if (was.check && was.check.way) setWay(was.check.id, ''); // not answered: asked again next time
    clearInterval(was.timer); clearTimeout(was.t);
    var off = was.sent && !was.saved ? U.api('POST', '/api/effects/try', {}).catch(function () {}) : Promise.resolve();
    if (was.play) off.then(function () { return U.act(was.first, 'effect', was.play); }).catch(function () {}); } // the one that was tapped

  // On the real lights, a moment after the last change, one at a time.
  function show() { if (!M || (!M.on.length && !M.sent)) return; clearTimeout(M.t); M.t = setTimeout(push, 350); }
  function push() {
    var me = M; if (!me || me.check) return;
    if (me.busy) { me.again = true; return; }
    me.busy = true; me.sent = true;
    U.api('POST', '/api/effects/try', { effect: eff(), deviceIds: me.on }).then(function (r) { return r.failed && r.failed.length ? r.failed.join('. ') : ''; }, function (e) { return me.e.move === 'paint' && !Object.keys(me.e.panels || {}).length ? '' : e.message; }).then(function (said) {
      me.busy = false;
      if (M !== me) { if (!me.saved) U.api('POST', '/api/effects/try', {}).catch(function () {}); return; } // closed meanwhile
      if ($('mkSaid')) $('mkSaid').textContent = said;
      if (me.again) { me.again = false; push(); }
    });
  }
  function changed() { paint(); show(); }

  function save(b) {
    M.e.name = $('mkName').value.trim();
    if (!M.e.name) { U.toast('Give it a name first', true); return $('mkName').focus(); }
    var me = M, body = eff(); if (M.id) body.id = M.id; if (M.all) body.putBack = true; // made for all of them: the strips go on with what they were playing
    b.disabled = true; clearTimeout(M.t);
    U.api('POST', '/api/effects', body).then(function (r) { me.saved = true; U.toast('Saved. "' + r.effect.name + '" is in the effects of ' + (me.kind === 'panels' ? 'your Nanoleaf' : 'all your ' + kindName('strip') + 's') + ' now.'); done(me, r.effect); }, function (e) { b.disabled = false; U.toast(e.message, true); });
  }
  function done(me, e) { M = null; clearInterval(me.timer); if (me.back) me.back(e); else U.closeSheets(); }

  $('sheetBody').addEventListener('click', function (ev) {
    var b = M && ev.target.closest('[data-mk]'); if (!b) return;
    var a = b.getAttribute('data-mk'), v = b.getAttribute('data-v'), e = M.e;
    if (a === 'col') { M.sel = Number(v); return paint(); }
    if (a === 'more') { e.colors.push(U.COLORS[(e.colors.length + 2) % U.COLORS.length]); e.bright.push(100); M.sel = e.colors.length - 1; return changed(); }
    if (a === 'less') { e.colors.splice(M.sel, 1); e.bright.splice(M.sel, 1); M.sel = Math.max(0, M.sel - 1); return changed(); }
    if (a === 'quick') { e.colors[M.sel] = v; return changed(); }
    if (a === 'set') { e.colors = SETS[v][1].slice(); e.bright = e.colors.map(function () { return 100; }); M.sel = 0; return changed(); }
    if (a === 'move') { e.move = v; if (v === 'paint' && !e.panels) e.panels = {}; return changed(); }
    if (a === 'fill') { e.panels = {}; (M.kind === 'panels' ? M.places.map(function (p) { return p.id; }) : parts()).forEach(function (k) { e.panels[k] = brush(); }); return changed(); }
    if (a === 'clear') { e.panels = {}; return changed(); }
    if (a === 'flip') { var old = e.panels; e.panels = {}; parts().forEach(function (k) { if (old[k]) e.panels[E.PARTS - 1 - k] = old[k]; }); return changed(); }
    if (a === 'back') { e.back = !e.back; return changed(); }
    if (a === 'show') {
      if (!M.on.length && !showOn().length) return U.toast(M.all ? 'None of your strips are on. Switch one on first.' : 'It isn\'t answering right now.', true);
      M.on = M.on.length ? [] : showOn(); clearTimeout(M.t); paint(); return push();
    }
    if (a === 'on') {
      var i = M.on.indexOf(v), go = function () { paint(); if (M.on.length || M.sent) { clearTimeout(M.t); push(); } };
      if (i < 0) M.on.push(v); else M.on.splice(i, 1);
      if (i >= 0 || M.kind !== 'panels' || M.pic === v) return go();
      if (e.move === 'paint') { M.on = [v]; e.panels = {}; } // other panels: painted anew
      return panels(v).then(function () { if (!M) return; if (!moves().some(function (m) { return m.id === e.move; })) e.move = moves()[0].id; M.on = [v]; draw(); go(); }, function (x) { U.toast(x.message, true); }); // the picture shows the one picked last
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
    if (!M) return;
    if (ev.target.id === 'mkSpeed') { M.e.speed = Number(ev.target.value); ev.target.style.setProperty('--p', (M.e.speed - 1) / 9 * 100 + '%'); show(); }
    if (ev.target.id === 'mkBri') { M.e.bright[M.sel] = Number(ev.target.value); ev.target.style.setProperty('--p', ev.target.value + '%'); ev.target.parentNode.querySelector('b').textContent = ev.target.value + '%'; show(); }
    if (ev.target.id === 'mkName') M.e.name = ev.target.value;
  });
  // The colour wheel, and painting the panels in the picture with a finger.
  var hold = null;
  function parts() { var l = []; for (var i = 0; i < E.PARTS; i++) l.push(i); return l; }
  function brush() { var c = M.e.colors[M.sel]; return M.kind === 'strip' ? E.hex(E.dim(E.rgb(c), M.e.bright[M.sel] / 100)) : c; } // on a strip with how bright that colour is
  function nearest(ev) { // the part of the strip under the finger: near it is good enough, the lights are small
    var best = null, d = 44; [].forEach.call(document.querySelectorAll('.mk-tv i'), function (x, i, all) { var r = x.getBoundingClientRect(), far = Math.hypot(r.left + r.width / 2 - ev.clientX, r.top + r.height / 2 - ev.clientY); if (far < d) { d = far; best = { id: Math.floor(i / all.length * E.PARTS) }; } });
    return best;
  }
  function touch(ev) {
    if (!M || !hold) return;
    if (hold.wheel) { var p = U.wheelPoint(ev, hold.wheel); M.e.colors[M.sel] = U.hsHex(p.h, p.s); return changed(); }
    var at = M.kind === 'strip' ? nearest(ev) : M.places[[].slice.call(document.querySelectorAll('.mk-panels polygon')).indexOf(document.elementFromPoint(ev.clientX, ev.clientY))];
    if (!at || hold.last === at.id) return;
    var c = brush(), map = M.e.panels; if (hold.off === undefined) hold.off = map[at.id] === c; // tapped again: dark
    hold.last = at.id; if (hold.off) delete map[at.id]; else map[at.id] = c;
    show();
  }
  $('sheetBody').addEventListener('pointerdown', function (ev) {
    if (!M) return;
    var w = ev.target.closest('[data-mkwheel]'), t = !w && M.e.move === 'paint' && ev.target.closest('.mk-panels, .mk-tv');
    if (!w && !t) return;
    hold = { wheel: w }; try { (w || t).setPointerCapture(ev.pointerId); } catch (x) {}
    touch(ev); ev.preventDefault();
  });
  $('sheetBody').addEventListener('pointermove', touch);
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { hold = null; }); });

  // ---- Menu → Effect Lab ----
  function labHtml() {
    var card = function (kind, title, how) {
      var all = allOf(kind), mine = {}, list = [];
      if (all.some(isStrip)) all = all.filter(isStrip); // the other lights of one colour get to it from their own page
      if (!all.length) return '';
      all.forEach(function (d) { ((d.state || {}).effects || []).forEach(function (e) { if (e.by === 'me' && !mine[e.id]) { mine[e.id] = 1; list.push({ e: e, d: d }); } }); });
      return '<div class="lab ' + kind + '"><h3>' + title + '</h3><ul>' + how.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul><h4>Make a new one</h4><div class="chips">' +
        (kind === 'strip' ? '<button data-lab="">+ New ' + kindName('strip') + ' effect</button>' : all.map(function (d) { return '<button data-lab="' + esc(d.id) + '"' + (d.online ? '' : ' disabled') + '>+ ' + esc(d.name) + (d.room ? '<small>' + esc(d.room) + '</small>' : '') + '</button>'; }).join('')) + '</div>' +
        '<h4>Yours' + (list.length ? ' <em>' + list.length + '</em>' : '') + '</h4>' + (list.length ? '<div class="fx-grid">' + list.map(function (x) {
          return '<button data-lab-fx="' + esc(x.e.id) + '">' + (kind === 'panels' ? '<img alt="" loading="lazy" src="/api/devices/' + encodeURIComponent(x.d.id) + '/effect.svg?v=' + encodeURIComponent((x.e.move + (x.e.colors || []).join('')).replace(/#/g, '')) + '&id=' + encodeURIComponent(x.e.id) + '">' : '<i style="background:linear-gradient(90deg,' + (x.e.colors || []).concat(x.e.colors || []).slice(0, Math.max(2, (x.e.colors || []).length)).join(',') + ')"></i>') + '<b>' + esc(x.e.name) + '</b><small>' + esc(x.e.move) + ' · tap to change</small></button>';
        }).join('') + '</div>' : '<p class="muted">None yet. The ones you save show up here, and in the effects of ' + (kind === 'strip' ? 'all your strips' : 'those lights') + '.</p>') + '</div>';
    };
    return '<h2>Effect Lab</h2><div class="labs">' +
      card('panels', 'Nanoleaf', ['Every panel has its own colour.', 'Pick your colours, then how they move from panel to panel. Each Nanoleaf also has movements made for how it hangs: rings that turn, or lights that run along a zigzag.', 'Or choose "Paint it" and tap each panel to colour it yourself.', 'Watch it on the wall while you make it. Give it a name and save it.']) +
      card('strip', kindName('strip') === 'Tapo strip' ? 'Tapo strips' : 'Light strips', ['Pick your colours, and how bright each one is.', '"Along the strip": different colours next to each other that run along it. The first time, the hub asks you to look at the strip and say what you see.', '"The whole strip at once": all of it changes together, like a heartbeat, a flicker or lightning.', 'Give it a name and save it. Then it\'s in the effects of every strip.']) + '</div>';
  }
  function lab() { state.sheetMode = 'lab'; state.openId = '_'; $('settings').className = 'sheet hidden'; $('sheetBody').innerHTML = labHtml(); $('sheet').className = 'sheet lab-sheet'; $('sheetBody').scrollTop = 0; }
  $('sheetBody').addEventListener('click', function (ev) {
    if (state.sheetMode !== 'lab') return;
    var n = ev.target.closest('[data-lab]'), x = ev.target.closest('[data-lab-fx]');
    if (n) return make({ device: n.getAttribute('data-lab') || null, kind: 'strip', back: lab });
    if (x) make({ id: x.getAttribute('data-lab-fx'), back: lab });
  });

  window.HubLights = { make: make, asks: asks, kindName: kindName, allOf: allOf, lab: lab, changed: function () { return !!M && !M.saved && !M.asking && JSON.stringify(M.e) !== M.was; } };
})();
