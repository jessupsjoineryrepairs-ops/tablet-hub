// The light bedroom screen (/bedroom): a clock, photos, one room's lights, heat pump and fan, scenes and the weather, black at night.
// It is a page of its own rather than the main screen with parts hidden, so an old tablet never loads the rest.
// Plain old-style JavaScript, for old versions of Chrome. This screen's own choices are kept in the browser (localStorage).
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var S = { devices: {}, scenes: [], rooms: [], settings: {}, weather: null, build: null };
  var DIM = { black: 0, faint: 0.28, soft: 0.5 }; // how bright the night clock is
  function get(k, d) { try { var v = localStorage.getItem('bed.' + k); return v == null ? d : v; } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem('bed.' + k, v); } catch (e) { /* private mode: just not remembered */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function has(d, c) { return d.caps.indexOf(c) >= 0; }
  function put(id, html) { var el = $(id); if (el._h !== html) { el._h = html; el.innerHTML = html; } } // only redraw what changed
  function show(id, on) { $(id).classList.toggle('hidden', !on); }

  var msgT = null;
  function msg(t, ok) { $('msg').textContent = t; $('msg').className = ok ? 'ok' : ''; clearTimeout(msgT); msgT = setTimeout(function () { show('msg', false); }, ok ? 2500 : 5000); }

  function api(method, url, body) {
    return fetch(url, { method: method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) {
        if (r.ok) return j;
        throw new Error(j.locked ? 'That one needs the PIN: use the main tablet' : j.error || 'That didn\'t work');
      }); }, function () { throw new Error('Can\'t reach the main hub'); });
  }

  // ---------- Which room ----------
  function allRooms() {
    var out = S.rooms.slice();
    Object.keys(S.devices).forEach(function (k) { var r = S.devices[k].room; if (r && out.indexOf(r) < 0) out.push(r); });
    return out;
  }
  function room() {
    var r = get('room', ''), list = allRooms();
    if (r && list.indexOf(r) >= 0) return r;
    var beds = list.filter(function (x) { return /bed/i.test(x); });
    return beds.filter(function (x) { return inRoom(x).length; })[0] || beds[0] || list[0] || '';
  }
  function inRoom(r) {
    var order = ['light', 'climate', 'fan'];
    return Object.keys(S.devices).map(function (k) { return S.devices[k]; }).filter(function (d) { return d.room === r; })
      .sort(function (a, b) { return order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name); });
  }

  // What this screen shows: the room's own things and, if the room has no heat pump or fan, the only one in the house
  // (the Dyson lives in another room but is wanted here too).
  function shown(r) {
    var own = inRoom(r), all = Object.keys(S.devices).map(function (k) { return S.devices[k]; });
    ['climate', 'fan'].forEach(function (kind) {
      var same = all.filter(function (d) { return d.kind === kind; });
      if (same.length === 1 && same[0].room !== r) own.push(same[0]);
    });
    return own;
  }

  // ---------- Drawing ----------
  function isOn(d) { return d.online && !!d.state.on; }
  function status(d) {
    var s = d.state;
    if (d.needs) return 'Set this up on the main tablet';
    if (!d.online) return 'Not responding';
    if (d.kind === 'climate') return (s.on ? s.modeName || 'On' : 'Off') + (s.roomTemperature != null ? ' · Room ' + Math.round(s.roomTemperature * 10) / 10 + '°' : '');
    if (!s.on) return 'Off';
    if (has(d, 'brightness') && s.brightness != null) return 'On · ' + s.brightness + '%';
    if (d.kind === 'fan') return 'On' + (s.auto ? ' · Auto' : s.speed != null ? ' · Speed ' + s.speed : '');
    return 'On';
  }
  function devHtml(d) {
    var on = isOn(d), s = d.state, can = !d.needs && has(d, 'onoff'), away = d.room && d.room !== room() ? ' · ' + d.room : '', id = esc(d.id);
    var h = '<div class="dev' + (on ? ' on' : '') + (d.online && !d.needs ? '' : ' off-line') + '"><button class="tap"' + (can ? ' data-tap="' + id + '" aria-pressed="' + on + '"' : ' disabled') + '><span class="nm"><b>' + esc(d.name) + '</b><small>' + esc(status(d) + away) + '</small></span>' + (can ? '<span class="sw"><i></i></span>' : '') + '</button>';
    if (on && has(d, 'brightness')) h += '<input type="range" min="1" max="100" value="' + (s.brightness || 1) + '" data-bri="' + id + '" aria-label="Brightness of ' + esc(d.name) + '">';
    if (on && d.kind === 'climate' && s.targetTemperature != null) h += '<div class="temp"><button data-temp="-1" data-id="' + id + '" aria-label="Cooler">−</button><b>' + s.targetTemperature + '°</b><button data-temp="1" data-id="' + id + '" aria-label="Warmer">+</button></div>';
    return h + '</div>';
  }
  var sliding = 0, drawT = null; // while a finger is on a slider, don't redraw underneath it
  function draw() { if (!drawT) drawT = setTimeout(function () { drawT = null; drawNow(); }, 150); }
  function drawNow() {
    if (Date.now() < sliding) { drawT = setTimeout(function () { drawT = null; drawNow(); }, 500); return; }
    var r = room(), devs = shown(r), w = S.weather;
    put('roomBtn', esc(r || 'Choose a room') + '<span>Change room</span>');
    put('devs', devs.map(devHtml).join('') || '<div class="empty">No lights, heat pump or fan in this room yet. On the main tablet, open a device\'s settings and set its room to ' + esc(r || 'the bedroom') + '.</div>');
    // Scenes that touch this room come first.
    var ids = devs.map(function (d) { return d.id; });
    var mine = function (s) { return s.devices.some(function (x) { return ids.indexOf(x) >= 0; }) ? 0 : 1; };
    put('scenes', S.scenes.slice().sort(function (a, b) { return mine(a) - mine(b); }).map(function (s) { return '<button data-scene="' + esc(s.id) + '">' + esc(s.name) + '</button>'; }).join(''));
    show('allOff', devs.some(function (d) { return d.kind === 'light'; }));
    var hl = [];
    if (w && w.high != null) hl.push('High ' + Math.round(w.high) + '°');
    if (w && w.low != null) hl.push('Low ' + Math.round(w.low) + '°');
    if (w && w.rainChance != null) hl.push(w.rainChance + '% rain');
    put('wx', w ? '<b>' + (w.temp != null ? Math.round(w.temp) + '°' : '–') + '</b><div>' + esc(w.text || '') + '</div><div>' + hl.join(' · ') + '</div>' : '');
  }

  // ---------- Photos ----------
  // The hub hands over one photo at a time. The next is fetched and unpacked before it takes the old one's place, and at night
  // there is none at all, so the tablet never holds more than two.
  var photoAt = 0, photoBusy = false;
  function photosOn() { return get('photos', 'on') !== 'off'; }
  function noPhoto() { photoAt = 0; if ($('photo').firstChild) $('photo').innerHTML = ''; }
  function photoTick(rest) {
    if (!photosOn()) document.body.classList.remove('pics');
    if (rest || !photosOn()) return noPhoto();
    if (photoBusy || document.hidden || Date.now() < photoAt) return;
    photoBusy = true; photoAt = Date.now() + 30000;
    var done = function () { photoBusy = false; };
    api('GET', '/api/lite/photo').then(function (j) {
      photoAt = Date.now() + j.seconds * 1000;
      if (!j.photo) { document.body.classList.remove('pics'); return noPhoto(); }
      return new Promise(function (ok) {
        var img = new Image();
        img.onerror = ok; // that one won't load: the photo showing stays until the next
        img.onload = function () {
          var go = function () {
            ok(); if (!photoAt || !photosOn()) return; // it went dark, or photos were switched off, while this one was on its way
            var box = $('photo'); box.innerHTML = ''; box.appendChild(img); document.body.classList.add('pics');
          };
          if (img.decode) img.decode().then(go, go); else go();
        };
        img.alt = ''; img.src = j.photo;
      });
    }).then(done, done);
  }

  // ---------- Clock and night dimming ----------
  function mins(t) { var p = String(t).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
  function from() { return get('from', S.settings.dimStart || '22:00'); }
  function to() { return get('to', S.settings.dimEnd || '07:00'); }
  function isNight(now) {
    if (get('dim', 'faint') === 'off') return false;
    var m = now.getHours() * 60 + now.getMinutes(), a = mins(from()), b = mins(to());
    return a <= b ? (m >= a && m < b) : (m >= a || m < b);
  }
  var awakeUntil = 0, forced = 0; // forced = "Dim now" was pressed: dark until a touch, or until the night ends (it used to stay dark all morning)
  function nightEnd() { var d = new Date(), e = mins(to()); d.setHours(Math.floor(e / 60), e % 60, 0, 0); if (d <= new Date()) d.setDate(d.getDate() + 1); return d.getTime(); }
  function tick() {
    var now = new Date(), h = now.getHours(), t = (h % 12 || 12) + ':' + ('0' + now.getMinutes()).slice(-2);
    put('time', t + '<small>' + (h < 12 ? 'AM' : 'PM') + '</small>');
    put('date', esc(now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })));
    put('nightTime', t);
    var night = isNight(now), awake = Date.now() < awakeUntil;
    var dark = Date.now() < forced || (night && !awake);
    var lvl = DIM[get('dim', 'faint')]; $('nightTime').style.opacity = lvl == null ? DIM.faint : lvl;
    if (dark && $('night').classList.contains('hidden')) show('panel', false);
    show('night', dark);
    show('shade', night && !dark);
    photoTick(night || dark);
  }
  // Swallow the tap that wakes the screen, so it can't switch a light on by accident.
  $('night').addEventListener('click', function (e) { e.stopPropagation(); forced = 0; awakeUntil = Date.now() + 30000; tick(); fullScreen(); });
  document.addEventListener('pointerdown', function () { if (Date.now() < awakeUntil) awakeUntil = Date.now() + 30000; }, true);
  $('dimNow').addEventListener('click', function () { forced = nightEnd(); awakeUntil = 0; tick(); });

  // Full screen comes back on the next touch (Chrome only allows it after one). Keeping the screen on from the page needs a
  // secure address, so the steps also use Android's "Stay awake".
  function fullScreen() {
    var el = document.documentElement;
    if (window.matchMedia('(display-mode: browser)').matches && !document.fullscreenElement && el.requestFullscreen) { try { var p = el.requestFullscreen({ navigationUI: 'hide' }); if (p) p.catch(function () {}); } catch (e) { /* not allowed */ } }
  }
  document.addEventListener('click', fullScreen);
  var lock = null;
  function keepAwake() {
    if (!navigator.wakeLock || document.hidden || lock) return;
    navigator.wakeLock.request('screen').then(function (l) { lock = l; l.addEventListener('release', function () { lock = null; }); }, function () {});
  }

  // ---------- Buttons ----------
  function act(id, action, value) { return api('POST', '/api/devices/' + encodeURIComponent(id) + '/action', { action: action, value: value }); }
  function fail(e) { msg(e.message); load(); } // show things as they really are again
  $('devs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tap]'), d;
    if (b) {
      d = S.devices[b.getAttribute('data-tap')]; if (!d) return;
      var on = !d.state.on; d.state.on = on; drawNow();
      return void act(d.id, 'power', on).catch(fail);
    }
    if ((b = e.target.closest('[data-temp]'))) {
      d = S.devices[b.getAttribute('data-id')]; if (!d) return;
      var step = Number(b.getAttribute('data-temp')), l = d.temps || [], i = l.indexOf(d.state.targetTemperature);
      var next = i < 0 ? d.state.targetTemperature + step : l[Math.max(0, Math.min(l.length - 1, i + step))];
      if (next === d.state.targetTemperature) return;
      d.state.targetTemperature = next; drawNow();
      act(d.id, 'climate', { targetTemperature: next }).catch(fail);
    }
  });
  $('devs').addEventListener('input', function () { sliding = Date.now() + 1500; if (Date.now() < awakeUntil) awakeUntil = Date.now() + 30000; });
  $('devs').addEventListener('change', function (e) {
    var id = e.target.getAttribute('data-bri'), d = id && S.devices[id]; if (!d) return;
    sliding = 0; d.state.brightness = Number(e.target.value); drawNow();
    act(id, 'brightness', d.state.brightness).catch(fail);
  });
  $('scenes').addEventListener('click', function (e) {
    var b = e.target.closest('[data-scene]'); if (!b) return;
    b.classList.add('busy');
    api('POST', '/api/scenes/' + encodeURIComponent(b.getAttribute('data-scene')) + '/run').then(function (r) {
      var f = r.failed || [];
      if (f.length) msg(f.map(function (x) { return x.device; }).join(', ') + ' didn\'t respond'); else msg(r.scene, true);
    }).catch(fail).then(function () { b.classList.remove('busy'); });
  });
  $('allOff').addEventListener('click', function () {
    inRoom(room()).forEach(function (d) { if (d.kind === 'light' && d.state.on && !d.needs) { d.state.on = false; act(d.id, 'power', false).catch(fail); } });
    drawNow();
  });

  // ---------- Settings (for this screen only) ----------
  function pick(key, val, label, cur) { return '<button data-set="' + key + '" data-val="' + esc(val) + '" class="' + (val === cur ? 'sel' : '') + '">' + esc(label) + '</button>'; }
  function times(key, cur) {
    var h = '', list = [], i;
    for (i = 0; i < 48; i++) list.push(('0' + Math.floor(i / 2)).slice(-2) + (i % 2 ? ':30' : ':00'));
    if (list.indexOf(cur) < 0) list.push(cur);
    list.sort().forEach(function (t) { var H = +t.slice(0, 2); h += '<option value="' + esc(t) + '"' + (t === cur ? ' selected' : '') + '>' + (H % 12 || 12) + esc(t.slice(2)) + (H < 12 ? ' am' : ' pm') + '</option>'; });
    return '<select data-time="' + key + '" aria-label="' + (key === 'from' ? 'Dim from' : 'Dim until') + '">' + h + '</select>';
  }
  function panel() {
    var r = room(), dim = get('dim', 'faint');
    $('panel').innerHTML = '<h1>This screen</h1><h2>Room</h2>' + allRooms().map(function (x) { return pick('room', x, x, r); }).join('') +
      '<h2>Photos</h2>' + pick('photos', 'on', 'On', photosOn() ? 'on' : 'off') + pick('photos', 'off', 'Off', photosOn() ? 'on' : 'off') +
      '<h2>Clock at night</h2>' + pick('dim', 'black', 'Hidden, all black', dim) + pick('dim', 'faint', 'Faint', dim) + pick('dim', 'soft', 'Brighter', dim) + pick('dim', 'off', 'Don\'t dim', dim) +
      '<h2>Dim from and until</h2>' + times('from', from()) + times('to', to()) + '<div style="margin-top:28px"><button data-close class="sel">Done</button></div>';
    show('panel', true);
  }
  $('setBtn').addEventListener('click', panel);
  $('roomBtn').addEventListener('click', panel);
  $('panel').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-close')) return show('panel', false);
    set(b.getAttribute('data-set'), b.getAttribute('data-val')); panel(); drawNow();
    // Leave time to finish here if the change means it is now night.
    awakeUntil = Date.now() + 30000; tick();
  });
  $('panel').addEventListener('change', function (e) { var k = e.target.getAttribute('data-time'); if (k) { set(k, e.target.value); awakeUntil = Date.now() + 30000; tick(); } });

  // ---------- Talking to the main hub ----------
  var es = null, lost = false;
  // Only reload when the hub answers, or the tablet would be left on Chrome's error page.
  function reload() { fetch('/bedroom', { cache: 'no-store' }).then(function (r) { if (r.ok) location.reload(); }, function () {}); }
  function isLost(v) { if (lost && !v) connect(); lost = v; show('lost', v); }
  function load() {
    return api('GET', '/api/lite').then(function (j) {
      if (S.build && j.build !== S.build) return reload();
      S.build = j.build; S.rooms = j.rooms || []; S.settings = j.settings || {}; S.scenes = j.scenes || []; S.weather = j.weather;
      S.devices = {}; j.devices.forEach(function (d) { S.devices[d.id] = d; });
      isLost(false); draw(); tick();
      if (es && es.readyState === 2) connect(); // the browser gives up for good if the hub answered with an error while restarting
    }).catch(function () { isLost(true); });
  }
  function connect() {
    if (es) es.close();
    es = new EventSource('/api/events?lite=1');
    es.onerror = function () { setTimeout(function () { if (!lost) load(); }, 4000); };
    function on(n, f) { es.addEventListener(n, function (e) { f(JSON.parse(e.data)); }); }
    on('hello', function () { load(); }); // also after the hub restarts: catch up, and reload if the page itself changed
    on('device', function (d) { S.devices[d.id] = d; draw(); });
    on('remove', function (d) { delete S.devices[d.id]; draw(); });
    on('scenes', function (l) { S.scenes = l; draw(); });
    on('weather', function (w) { S.weather = w; draw(); });
    on('settings', function (s) { S.settings = s.settings; S.rooms = s.rooms; draw(); tick(); });
  }
  connect(); keepAwake(); tick();
  setInterval(tick, 5000);
  setInterval(function () { if (lost) load(); }, 10000);
  setInterval(function () { load(); keepAwake(); }, 5 * 60000); // a safety net if the live connection went quiet
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { load(); keepAwake(); tick(); } });
  // A fresh page every day around 4 am hands the browser's memory back.
  var born = Date.now();
  setInterval(function () { if (new Date().getHours() === 4 && Date.now() - born > 2 * 3600000) reload(); }, 10 * 60000);
})();
