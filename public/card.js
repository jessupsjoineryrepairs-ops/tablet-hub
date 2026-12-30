// The control card that pops up when Nova changes a device: a dial for the heat pump's temperature, brightness for lights,
// volume for TVs and speakers, plus the other things you're likely to want (modes, colours, effects). It closes by itself
// after 10 seconds without a touch (the heat pump's after 20). Its widget on the home screen opens it too. Colours come from the hub's shared styles, so it follows the theme.
(function () {
  'use strict';
  var U = window.HubUI;
  if (!U) return;
  var esc = U.esc, state = U.state, act = U.act, slideSend = U.slideSend;
  function idle() { return (state.devices[cur] || {}).kind === 'climate' ? 20000 : 10000; }

  var card = document.createElement('div');
  card.className = 'ncard neon hidden'; card.innerHTML = U.menuFx() + '<div class="ncard-in"></div>'; // what moves behind it carries on while the words change
  document.body.appendChild(card);
  var box = card.lastChild;
  var ids = [], cur = null, timer = null, dragging = false, pressed = false, from = null;

  function has(d, c) { return d.caps && d.caps.indexOf(c) >= 0; }
  function poke() { // any touch keeps the card up for as long again
    clearTimeout(timer);
    timer = setTimeout(hide, idle()); card.style.setProperty('--idle', idle() + 'ms');
    var bar = card.querySelector('.ncard-bar i');
    if (bar) { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; }
  }
  function hide() { clearTimeout(timer); var empty = function () { box.innerHTML = ''; }; if (window.HubAway) HubAway.after(card, empty); else empty(); card.className = 'ncard neon hidden'; cur = null; from = null; }
  document.addEventListener('pointerdown', function (e) { // opened from its widget: a tap anywhere else closes it again
    if (from && !e.target.closest('.ncard') && !e.target.closest('[data-wid="' + from + '"]')) hide();
  }, true);

  // ---------- Dial ----------
  var START = 135, SWEEP = 270;
  function polar(a) { var r = a * Math.PI / 180; return [120 + 96 * Math.cos(r), 120 + 96 * Math.sin(r)]; }
  function arc(a0, a1) {
    var p0 = polar(a0), p1 = polar(a1);
    return 'M' + p0[0].toFixed(1) + ' ' + p0[1].toFixed(1) + ' A96 96 0 ' + ((a1 - a0) > 180 ? 1 : 0) + ' 1 ' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1);
  }
  function dialHtml(o) { // o: { min, max, value, big, small }
    var f = o.max > o.min ? Math.max(0, Math.min(1, (o.value - o.min) / (o.max - o.min))) : 0;
    var a = START + SWEEP * f, k = polar(a);
    return '<svg class="ndial" viewBox="0 0 240 240" data-min="' + o.min + '" data-max="' + o.max + '"><defs><linearGradient id="ndialG" x1="0" y1="1" x2=".8" y2="0"><stop class="g1"/><stop offset="1" class="g2"/></linearGradient></defs>' +
      '<path class="trk" d="' + arc(START, START + SWEEP) + '"/>' +
      (f > 0 ? '<path class="val" d="' + arc(START, a) + '"/>' : '') +
      '<circle class="knob" cx="' + k[0].toFixed(1) + '" cy="' + k[1].toFixed(1) + '" r="13"/>' +
      '<text x="120" y="128" class="big">' + esc(o.big) + '</text><text x="120" y="160" class="small">' + esc(o.small || '') + '</text></svg>';
  }
  function valueAt(svg, ev) {
    var r = svg.getBoundingClientRect(), x = ev.clientX - (r.left + r.width / 2), y = ev.clientY - (r.top + r.height / 2);
    var deg = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, rel = (deg - START + 360) % 360;
    if (rel > SWEEP) rel = rel > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP;
    var min = Number(svg.getAttribute('data-min')), max = Number(svg.getAttribute('data-max'));
    return min + (rel / SWEEP) * (max - min);
  }

  // ---------- The card ----------
  function render() {
    var d = state.devices[cur];
    if (!d) return hide();
    card.classList.toggle('warm', d.kind === 'climate');
    var s = d.state || {}, h = '';
    if (ids.length > 1) h += '<div class="ncard-tabs">' + ids.map(function (i) { var x = state.devices[i]; return x ? '<button data-ncard-tab="' + esc(i) + '" class="' + (i === cur ? 'sel' : '') + '">' + esc(x.name) + '</button>' : ''; }).join('') + '</div>';
    var heat = d.kind === 'climate';
    card.classList.toggle('all-off', (heat ? asked(d) : s).on === false);
    var art = window.HubArt, ic = art.line(heat ? 'i:heatpump' : d.kind === 'tv' ? '📺' : d.kind === 'speaker' ? '🔊' : '💡');
    h += U.menuHead(ic, d.name, heat && s.roomTemperature != null ? Math.round(s.roomTemperature * 10) / 10 + '° inside' : '', (!heat && has(d, 'onoff') ? '<button class="ncard-pw ' + (s.on ? 'on' : '') + '" data-ncard-power="' + (s.on ? '0' : '1') + '">' + (s.on ? 'On' : 'Off') + '</button>' : '') +
      '<button class="ncard-x" data-ncard-x aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>');
    if (d.kind === 'climate') {
      s = asked(d);
      var modes = (d.info && d.info.modes) || {}, m = modes[s.mode] || {}, temps = m.temps || [], unit = '°' + (s.temperatureUnit || 'C'), off = s.on === false;
      var min = temps.length ? temps[0] : 16, max = temps.length ? temps[temps.length - 1] : 30, t = s.targetTemperature != null ? s.targetTemperature : min;
      if (m.temps && !temps.length) h += '<div class="ncard-note">There is no temperature to set for ' + esc(m.name || 'this mode') + '.</div>';
      else h += '<div class="ncard-turn"><button data-ncard-step="-1" aria-label="Cooler">−</button><div class="ndial-wrap' + (off ? ' off' : '') + '" data-dial="temp" data-temps="' + esc(JSON.stringify(temps)) + '">' + dialHtml({ min: min, max: max, value: t, big: off ? 'Off' : t + unit, small: off ? 'Set to ' + t + unit : (m.name || s.modeName || s.mode || '') }) + '</div><button data-ncard-step="1" aria-label="Warmer">+</button></div>';
      h += '<div class="lq-btns"><button data-ncard-on="1" class="' + (off ? '' : 'sel') + '">On</button><button data-ncard-on="0" class="' + (off ? 'sel' : '') + '">Off</button></div>' +
        '<div class="ncard-lab">Mode</div><div class="ncard-chips even">' + Object.keys(modes).map(function (k) { return '<button data-ncard-mode="' + esc(k) + '" class="' + (!off && s.mode === k ? 'sel' : '') + '">' + esc(modes[k].name || k) + '</button>'; }).join('') + '</div>';
      if (m.fanLevels && m.fanLevels.length) h += '<div class="ncard-lab">Fan speed</div><div class="ncard-chips even fan">' + m.fanLevels.map(function (f) { return '<button data-ncard-fan="' + esc(f) + '" class="' + (s.fanLevel === f ? 'sel' : '') + '">' + esc(f.replace(/_/g, ' ')) + '</button>'; }).join('') + '</div>';
    } else if (has(d, 'brightness')) {
      var b = s.on === false ? 0 : (s.brightness || 50);
      if (held && held.id === cur && held.kind === 'brightness' && Date.now() < held.until) b = held.value; // what you just set, not the lamp's in-between readings
      h += '<div class="ndial-wrap" data-dial="brightness">' + dialHtml({ min: 1, max: 100, value: Math.max(1, b), big: (s.on === false && !(held && held.id === cur && Date.now() < held.until)) ? 'Off' : b + '%', small: 'Brightness' }) + '</div>';
      if (has(d, 'color')) h += '<div class="ncard-sw">' + U.COLORS.filter(function (c, i) { return i % 2 === 0; }).map(function (c) { return '<button style="background:' + c + '" data-ncard-color="' + c + '" class="' + (s.color === c ? 'sel' : '') + '" aria-label="' + c + '"></button>'; }).join('') + '</div>';
      if (has(d, 'effects') && s.effects && s.effects.length) h += '<div class="ncard-chips">' + s.effects.filter(function (e) { return e.id === s.effect || (!e.fold && !e.pick); }).map(function (e) { return '<button data-ncard-fx="' + esc(e.id) + '" class="' + (s.effect === e.id ? 'sel' : '') + '">' + esc(e.name) + '</button>'; }).join('') + '</div>';
    } else if (has(d, 'volume')) {
      var v = s.volume || 0;
      if (held && held.id === cur && held.kind === 'volume' && Date.now() < held.until) v = held.value;
      h += '<div class="ndial-wrap" data-dial="volume">' + dialHtml({ min: 0, max: 100, value: v, big: String(v), small: 'Volume' }) + '</div>';
      if (has(d, 'playpause')) h += '<div class="ncard-row"><button data-ncard-play="' + (s.playing ? 'pause' : 'play') + '">' + (s.playing ? 'Pause' : 'Play') + '</button>' + (has(d, 'next') ? '<button data-ncard-play="next">Next</button>' : '') + '</div>';
    }
    h += '<div class="ncard-bar"><i></i></div>';
    box.innerHTML = h;
  }

  // The heat pump answers through the internet: what was just asked for shows at once, and a few quick taps go as one.
  var want = null, chg = null;
  function asked(d) { return Object.assign({}, d.state, want && want.id === d.id && Date.now() < want.until ? want.set : null); }
  function ask(set) {
    var id = cur, now = Date.now();
    want = { id: id, until: now + 15000, set: Object.assign({}, want && want.id === id && now < want.until ? want.set : null, set) };
    if (chg && chg.id !== id) send();
    clearTimeout(chg && chg.t); chg = { id: id, set: Object.assign({}, chg && chg.set, set), t: setTimeout(send, 450) };
    render();
  }
  function send() {
    var c = chg, w = want; if (!c) return;
    clearTimeout(c.t); chg = null;
    act(c.id, 'climate', c.set).then(function () { if (w === want && w) w.until = Math.min(w.until, Date.now() + 2000); }, function () { if (w === want) want = null; if (cur) render(); });
  }

  function show(list, node, set) { // node: the widget it was opened from; tapped again, it closes. set: what Nova was just asked for, shown before the heat pump has answered ({}: it didn't work)
    var wid = node ? node.getAttribute('data-wid') : null;
    if (wid && from === wid && cur) return hide();
    ids = (list || []).filter(function (i) { return state.devices[i]; });
    if (!ids.length) return;
    cur = ids[0]; from = wid; lastPoke = Date.now();
    if (set) want = { id: cur, set: set, until: Date.now() + 8000 };
    card.className = 'ncard neon';
    card.removeAttribute('style'); render(); if (node) U.menuPlace(card, node); poke(); // from its widget: right above that; otherwise where it always comes up
  }
  // Follow the device while the card is up (it changes as the hub confirms), but never while a finger is on the dial.
  setInterval(function () { if (cur && !dragging && !pressed && !card.classList.contains('hidden')) { var y = box.scrollTop; render(); box.scrollTop = y; var bar = card.querySelector('.ncard-bar i'); if (bar) bar.style.animationDelay = '-' + Math.min(idle(), Date.now() - lastPoke) + 'ms'; } }, 900);
  var lastPoke = Date.now();
  ['pointerdown', 'pointermove', 'touchstart', 'input', 'click'].forEach(function (ev) { card.addEventListener(ev, function () { lastPoke = Date.now(); poke(); }, { passive: true }); });

  card.addEventListener('pointerdown', function () { pressed = true; }); // never redrawn under a finger: the tap would be lost
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { setTimeout(function () { pressed = false; }, 60); }); });

  // Dial dragging
  var drag = null, lastSend = 0, held = null;
  card.addEventListener('pointerdown', function (e) {
    var svg = e.target.closest && e.target.closest('.ndial');
    if (!svg) return;
    var wrap = svg.parentNode;
    drag = { svg: svg, kind: wrap.getAttribute('data-dial'), temps: JSON.parse(wrap.getAttribute('data-temps') || '[]') };
    dragging = true;
    try { svg.setPointerCapture(e.pointerId); } catch (er) {}
    move(e);
  });
  function snap(v, temps) { if (!temps.length) return Math.round(v); return temps.reduce(function (a, b) { return Math.abs(b - v) < Math.abs(a - v) ? b : a; }); }
  function move(e) {
    if (!drag) return;
    var raw = valueAt(drag.svg, e), v = drag.kind === 'temp' ? snap(raw, drag.temps) : Math.max(drag.kind === 'brightness' ? 1 : 0, Math.round(raw));
    var min = Number(drag.svg.getAttribute('data-min')), max = Number(drag.svg.getAttribute('data-max'));
    var f = (v - min) / (max - min), a = START + SWEEP * f, k = polar(a);
    var val = drag.svg.querySelector('.val');
    if (!val) { val = document.createElementNS('http://www.w3.org/2000/svg', 'path'); val.setAttribute('class', 'val'); drag.svg.insertBefore(val, drag.svg.querySelector('.knob')); }
    val.setAttribute('d', f > 0 ? arc(START, a) : '');
    var kn = drag.svg.querySelector('.knob'); kn.setAttribute('cx', k[0].toFixed(1)); kn.setAttribute('cy', k[1].toFixed(1));
    drag.svg.querySelector('.big').textContent = drag.kind === 'temp' ? v + '°' + ((state.devices[cur].state || {}).temperatureUnit || 'C') : drag.kind === 'brightness' ? v + '%' : String(v);
    drag.value = v;
    if (drag.kind !== 'temp' && Date.now() - lastSend > 120) { lastSend = Date.now(); slideSend(cur, drag.kind, v); }
  }
  card.addEventListener('pointermove', move);
  function end() {
    if (!drag) return;
    var d = drag; drag = null; dragging = false;
    if (d.value == null) return;
    if (d.kind === 'temp') ask({ on: true, targetTemperature: d.value }); // turning the dial also switches it on
    else {
      slideSend(cur, d.kind, d.value);
      // Lamps report in-between values while they fade, and can drop an overlapping command. Remember what was asked
      // for, show it, and make sure the lamp really ends up there (checked twice, resent only if it's off).
      var id = cur, kind = d.kind, want = d.value;
      held = { id: id, kind: kind, value: want, until: Date.now() + 7000 };
      [1600, 4200].forEach(function (ms) {
        setTimeout(function () {
          var dv = state.devices[id], got = dv && dv.state ? (kind === 'brightness' ? dv.state.brightness : dv.state.volume) : null;
          if (held && held.id === id && held.value === want && (got == null || Math.abs(got - want) > 3)) slideSend(id, kind, want);
        }, ms);
      });
    }
  }
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);

  card.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var d = state.devices[cur], s = (d && d.state) || {}, v;
    if (b.hasAttribute('data-ncard-x')) return hide();
    if ((v = b.getAttribute('data-ncard-tab'))) { cur = v; return render(); }
    if (b.hasAttribute('data-ncard-power')) return act(cur, 'toggle').catch(function () {});
    if (b.hasAttribute('data-ncard-step')) {
      s = asked(d);
      var modes = (d.info && d.info.modes) || {}, list = (modes[s.mode] || {}).temps || [], i = list.indexOf(s.targetTemperature), dir = Number(b.getAttribute('data-ncard-step'));
      return ask({ on: true, targetTemperature: list.length ? list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + dir))] : (s.targetTemperature || 21) + dir });
    }
    if ((v = b.getAttribute('data-ncard-on'))) return ask({ on: v === '1' });
    if ((v = b.getAttribute('data-ncard-mode'))) return ask({ on: true, mode: v });
    if ((v = b.getAttribute('data-ncard-fan'))) return ask({ on: true, fanLevel: v });
    if ((v = b.getAttribute('data-ncard-color'))) return act(cur, 'color', v);
    if ((v = b.getAttribute('data-ncard-fx'))) return act(cur, 'effect', v);
    if ((v = b.getAttribute('data-ncard-play'))) return act(cur, v);
  });

  window.HubCard = { show: show, hide: hide };
})();
