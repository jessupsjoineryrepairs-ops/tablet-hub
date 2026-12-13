/* Wall Tablet Hub dashboard. Plain JavaScript (ES2017) so it runs on older Android tablets. */
(function () {
  'use strict';

  var state = { devices: {}, rooms: [], settings: {}, scan: {}, room: 'All', openId: null, version: '', accounts: [], sheetMode: 'device', account: null, groupEdit: null };
  var $ = function (id) { return document.getElementById(id); };

  var ICONS = {
    light: 'M9 21h6v-1H9v1zm3-19a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2z',
    plug: 'M16 7V3h-2v4h-4V3H8v4a2 2 0 0 0-2 2v5.5L9.5 18v3h5v-3l3.5-3.5V9a2 2 0 0 0-2-2z',
    tv: 'M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5v2h8v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18v12z',
    speaker: 'M17 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm0 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z',
    camera: 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z',
    bridge: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 14a4 4 0 1 1 0-8 4 4 0 0 1 0 8z',
    internet: 'M12 21l3.6-4.8A6 6 0 0 0 12 15a6 6 0 0 0-3.6 1.2L12 21zm0-18C7.95 3 4.21 4.34 1.2 6.6L3 9a14.9 14.9 0 0 1 18 0l1.8-2.4A19.9 19.9 0 0 0 12 3zm0 6c-2.7 0-5.19.89-7.2 2.4l1.8 2.4A8.96 8.96 0 0 1 12 12c2.03 0 3.9.67 5.4 1.8l1.8-2.4A11.94 11.94 0 0 0 12 9z',
    security: 'M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z',
    unknown: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 17h-2v-2h2v2zm2.07-7.75-.9.92A3.4 3.4 0 0 0 13 15h-2v-.5a4 4 0 0 1 1.17-2.83l1.24-1.26A2 2 0 1 0 10 9H8a4 4 0 1 1 7.07 2.25z',
  };
  var COLORS = ['#ffb347', '#ffffff', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#ff2d92'];
  var REMOTE_LABELS = {
    KEY_POWER: 'Power', KEY_VOLUP: 'Vol +', KEY_VOLDOWN: 'Vol −', KEY_MUTE: 'Mute', KEY_CHUP: 'Ch +', KEY_CHDOWN: 'Ch −',
    KEY_HOME: 'Home', KEY_RETURN: 'Back', KEY_UP: '▲', KEY_DOWN: '▼', KEY_LEFT: '◀', KEY_RIGHT: '▶', KEY_ENTER: 'OK',
    KEY_PLAY: 'Play', KEY_PAUSE: 'Pause', KEY_SOURCE: 'Source',
    Power: 'Power', VolumeUp: 'Vol +', VolumeDown: 'Vol −', VolumeMute: 'Mute', Home: 'Home', Back: 'Back',
    Up: '▲', Down: '▼', Left: '◀', Right: '▶', Select: 'OK', Play: 'Play/Pause',
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function icon(kind) { return '<svg viewBox="0 0 24 24"><path d="' + (ICONS[kind] || ICONS.unknown) + '"/></svg>'; }
  function has(d, cap) { return d.caps && d.caps.indexOf(cap) >= 0; }

  // ---------- API ----------
  function api(method, url, body) {
    return fetch(url, { method: method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || j.ok === false) throw new Error(j.error || 'Something went wrong'); return j; }); });
  }
  function act(id, action, value) {
    var d = state.devices[id];
    // Show the change straight away; the server confirms a moment later.
    if (d && action === 'toggle') { d.state = Object.assign({}, d.state, { on: !d.state.on }); render(); }
    return api('POST', '/api/devices/' + encodeURIComponent(id) + '/action', { action: action, value: value })
      .catch(function (e) { toast(e.message, true); throw e; });
  }

  // ---------- Toast ----------
  var toastTimer;
  function toast(msg, bad) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast hidden'; }, bad ? 6000 : 3000);
  }

  // ---------- Clock and night dimming ----------
  var wakeUntil = 0;
  function minutes(hhmm) { var p = String(hhmm || '0:0').split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
  function tick() {
    var now = new Date();
    $('time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('date').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    var s = state.settings, level = Number(s.dimLevel || 0);
    var m = now.getHours() * 60 + now.getMinutes(), a = minutes(s.dimStart), b = minutes(s.dimEnd);
    var night = a <= b ? (m >= a && m < b) : (m >= a || m < b);
    var dim = $('dim');
    if (level > 0 && night && Date.now() > wakeUntil) { dim.className = 'dim'; dim.style.opacity = level; }
    else { dim.className = 'dim hidden'; }
  }
  $('dim').addEventListener('click', function () { wakeUntil = Date.now() + 2 * 60000; tick(); });

  // ---------- Rendering ----------
  function statusText(d) {
    if (d.needs === 'account') return 'Tap to log in again';
    if (d.needs === 'pair') return 'Tap to pair';
    if (d.needs === 'credentials') return 'Tap to set up';
    if (d.needs === 'update') return 'Needs a firmware update';
    if (!d.online) return d.error || 'Not responding';
    var s = d.state || {};
    if (d.kind === 'bridge') return s.lights != null ? s.lights + ' lights' : 'Connected';
    if (d.kind === 'camera') return s.battery != null ? 'Battery ' + s.battery + '%' : 'Camera';
    if (d.kind === 'internet') {
      if (!s.on) return 'Internet off';
      return s.paused ? 'Internet on for ' + (s.total - s.paused) + ' of ' + s.total : 'Internet on';
    }
    if (d.kind === 'security') return s.modeName || 'Unknown';
    if (d.kind === 'speaker' || (d.kind === 'tv' && has(d, 'volume'))) {
      var parts = [s.playing ? 'Playing' : 'Paused'];
      if (s.nowPlaying) parts = [s.nowPlaying];
      if (s.volume != null) parts.push('Vol ' + s.volume);
      return parts.join(' · ');
    }
    if (s.on) {
      var t = 'On';
      if (has(d, 'brightness') && s.brightness != null) t += ' · ' + s.brightness + '%';
      if (s.power != null) t += ' · ' + Math.round(s.power) + ' W';
      return t;
    }
    return s.on === false ? 'Off' : '';
  }

  function isOn(d) {
    if (d.kind === 'speaker') return !!(d.state && d.state.playing);
    return !!(d.state && d.state.on) && d.online;
  }

  function tileHtml(d) {
    if (d.kind === 'camera' && !d.needs) {
      return '<button class="tile camera" data-id="' + esc(d.id) + '">' +
        '<img data-cam="' + esc(d.id) + '" alt="" onerror="this.style.visibility=\'hidden\'" onload="this.style.visibility=\'visible\'">' +
        '<div class="cam-label">' + esc(d.name) + '</div></button>';
    }
    var cls = 'tile';
    if (isOn(d)) cls += ' on';
    if (!d.online) cls += ' offline';
    if (d.needs) cls += ' attention';
    var style = '';
    if (isOn(d) && d.state.color) style = ' style="background:' + tint(d.state.color) + '"';
    return '<button class="' + cls + '" data-id="' + esc(d.id) + '"' + style + '>' +
      '<div class="ic">' + icon(d.kind) + '</div>' +
      '<div class="name">' + esc(d.name) + '</div>' +
      '<div class="status">' + esc(statusText(d)) + '</div>' +
      '<span class="more" data-more="' + esc(d.id) + '">⋯</span></button>';
  }

  // Pale version of a light's colour, so the tile shows what colour it is.
  function tint(hex) {
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var mix = function (c) { return Math.round(c * 0.45 + 255 * 0.55); };
    return 'rgb(' + mix(r) + ',' + mix(g) + ',' + mix(b) + ')';
  }

  function visibleDevices() {
    return Object.keys(state.devices).map(function (k) { return state.devices[k]; })
      .filter(function (d) { return d.adapter !== 'unknown' && !d.hidden && !(d.kind === 'bridge' && !d.needs); });
  }

  function render() {
    var devs = visibleDevices();
    // Room tabs
    var used = {};
    devs.forEach(function (d) { if (d.room) used[d.room] = true; });
    var rooms = state.rooms.filter(function (r) { return used[r]; });
    Object.keys(used).forEach(function (r) { if (rooms.indexOf(r) < 0) rooms.push(r); });
    if (state.room !== 'All' && rooms.indexOf(state.room) < 0) state.room = 'All';
    $('roomTabs').innerHTML = rooms.length ? ['All'].concat(rooms).map(function (r) {
      return '<button data-room="' + esc(r) + '" class="' + (r === state.room ? 'active' : '') + '">' + esc(r) + '</button>';
    }).join('') : '';

    // Sections: one per room (or by type when "All" and no rooms are set)
    var groups = [];
    var shown = state.room === 'All' ? devs : devs.filter(function (d) { return d.room === state.room; });
    if (state.room === 'All' && rooms.length) {
      rooms.forEach(function (r) { groups.push({ title: r, items: shown.filter(function (d) { return d.room === r; }) }); });
      groups.push({ title: rooms.length ? 'No room yet' : '', items: shown.filter(function (d) { return !d.room; }) });
    } else if (state.room === 'All') {
      var byKind = [['Needs setting up', function (d) { return !!d.needs; }], ['Lights', function (d) { return d.kind === 'light'; }], ['Plugs', function (d) { return d.kind === 'plug'; }],
        ['TV and speakers', function (d) { return d.kind === 'tv' || d.kind === 'speaker'; }], ['Cameras and security', function (d) { return d.kind === 'camera' || d.kind === 'security'; }],
        ['Wi-Fi and internet', function (d) { return d.kind === 'internet'; }]];
      var taken = {};
      byKind.forEach(function (g) {
        var items = shown.filter(function (d) { return !taken[d.id] && g[1](d); });
        items.forEach(function (d) { taken[d.id] = 1; });
        groups.push({ title: g[0], items: items });
      });
      groups.push({ title: 'Other', items: shown.filter(function (d) { return !taken[d.id]; }) });
    } else {
      groups.push({ title: '', items: shown });
    }

    var html = groups.filter(function (g) { return g.items.length; }).map(function (g) {
      return '<div class="section">' + (g.title ? '<h2>' + esc(g.title) + '</h2>' : '') +
        '<div class="grid">' + g.items.map(tileHtml).join('') + '</div></div>';
    }).join('');
    if (!html) {
      html = state.scan.running
        ? '<div class="empty">Looking for devices on your Wi-Fi…<br>This takes about 20 seconds.</div>'
        : '<div class="empty">No devices found yet.<br>Make sure they are switched on and on the same Wi-Fi as this tablet,<br>then tap the scan button at the top.</div>';
    }
    $('main').innerHTML = html;
    loadCameraThumbs();
    renderOthers();
    if (state.openId) renderSheet();
  }

  function renderOthers() {
    var others = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.adapter === 'unknown'; });
    $('others').className = others.length ? 'others' : 'others hidden';
    $('othersCount').textContent = '(' + others.length + ')';
    others.sort(function (a, b) { return a.ip.split('.').pop() - b.ip.split('.').pop(); });
    $('othersList').innerHTML = others.map(function (d) {
      var i = d.info || {};
      return '<div class="item"><b>' + esc(d.name) + '</b> <span class="muted">' + esc(d.ip) +
        (i.guess && i.guess !== d.name ? ' · ' + esc(i.guess) : '') + '</span>' +
        (i.note ? '<div class="note">' + esc(i.note) + '</div>' : '') + '</div>';
    }).join('');
  }

  // Camera thumbnails refresh every 10 s (a big live view refreshes faster).
  var camStamp = {};
  function loadCameraThumbs() {
    var imgs = document.querySelectorAll('img[data-cam]');
    for (var i = 0; i < imgs.length; i++) {
      var id = imgs[i].getAttribute('data-cam');
      if (!camStamp[id] || Date.now() - camStamp[id] > 10000) camStamp[id] = Date.now();
      imgs[i].src = '/api/devices/' + encodeURIComponent(id) + '/snapshot?t=' + camStamp[id];
    }
  }
  setInterval(function () { camStamp = {}; loadCameraThumbs(); }, 10000);

  // ---------- Detail sheet ----------
  function openSheet(id) { state.sheetMode = 'device'; state.openId = id; renderSheet(true); $('sheet').className = 'sheet'; }
  function openAccount(name) {
    $('settings').className = 'sheet hidden';
    state.sheetMode = 'account'; state.account = { name: name, step: 'fields', message: '' }; state.openId = '_';
    renderSheet(true); $('sheet').className = 'sheet';
  }
  function openGroups() {
    $('settings').className = 'sheet hidden';
    state.sheetMode = 'groups'; state.groupEdit = null; state.openId = '_';
    renderSheet(true); $('sheet').className = 'sheet';
  }
  function launchApp(pkg) {
    // Fully Kiosk Browser can start apps directly; otherwise ask Android to open it.
    if (window.fully && window.fully.startApplication) { window.fully.startApplication(pkg); return; }
    location.href = 'intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=' + pkg + ';end';
  }
  function closeSheets() {
    state.openId = null; state.sheetMode = 'device';
    $('sheet').className = 'sheet hidden';
    $('settings').className = 'sheet hidden';
    clearInterval(liveTimer);
  }

  var liveTimer;
  function renderSheet(first) {
    var active0 = document.activeElement;
    var typing = active0 && $('sheetBody').contains(active0) && /INPUT|TEXTAREA|SELECT/.test(active0.tagName);
    if (state.sheetMode === 'account') { if (first) renderAccount(); return; } // never wipe what's being typed
    if (state.sheetMode === 'groups') { if (first || (!typing && !state.groupEdit)) renderGroups(); return; }
    var d = state.devices[state.openId];
    if (!d) { closeSheets(); return; }
    // Don't rebuild while someone is typing or dragging a slider.
    var active = document.activeElement;
    if (!first && active && $('sheetBody').contains(active) && /INPUT|TEXTAREA|SELECT/.test(active.tagName)) return;
    var s = d.state || {};
    var h = '<h2>' + esc(d.name) + '</h2><div class="sub">' + esc(d.brand) + (d.info && d.info.model ? ' · ' + esc(d.info.model) : '') + ' · ' + esc(statusText(d)) + '</div>';

    if (d.needs === 'account') {
      h += '<div class="help">The ' + esc(d.brand) + ' login has expired. Log in again to keep using it.</div>' +
        '<div class="row"><button class="btn primary big" data-act="relogin" data-val="' + esc(d.adapter) + '">Log in again</button></div>';
    } else if (d.needs === 'pair') {
      h += '<div class="help">' + esc(d.help || 'Pair this device to control it.') + '</div>' +
        '<div class="row"><button class="btn primary big" data-act="pair">Pair</button></div>';
    } else if (d.needs === 'credentials') {
      var fields = d.fields || [{ key: 'password', label: 'Password', type: 'password' }];
      h += '<div class="help">' + esc(d.help || 'This device needs a password.') + '</div>' +
        fields.map(function (f) {
          return '<label class="block">' + esc(f.label) + '<input data-field="' + esc(f.key) + '" type="' + esc(f.type || 'text') + '"' +
            (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + ' autocomplete="off" autocapitalize="off"></label>';
        }).join('') +
        '<div class="row"><button class="btn primary big" data-act="credentials">Connect</button></div>';
    } else if (d.needs === 'update') {
      h += '<div class="help">' + esc((d.info && d.info.note) || 'This device needs a firmware update in its own app.') + '</div>';
    } else {
      if (has(d, 'onoff')) {
        var net = d.kind === 'internet';
        h += '<div class="row"><button class="btn big ' + (s.on ? 'on' : '') + '" data-act="power" data-val="1">' + (net ? 'Internet on' : 'On') + '</button>' +
          '<button class="btn big ' + (s.on === false ? 'on' : '') + '" data-act="power" data-val="0">' + (net ? 'Internet off' : 'Off') + '</button></div>';
      }
      if (d.kind === 'internet') {
        var mem = (d.info && d.info.members) || [];
        h += '<h3>In this group</h3><div class="sub">' + (mem.length ? mem.map(esc).join(', ') : 'No devices yet') + '</div>' +
          (d.info && d.info.missing ? '<div class="sub">' + d.info.missing + ' device(s) are no longer on your Wi-Fi.</div>' : '') +
          '<div class="help">Internet off: the devices stay connected to your Wi-Fi but can\'t reach the internet. This uses eero\'s pause.</div>' +
          (d.id.indexOf('eerogroup-') === 0 ? '<div class="row"><button class="btn" data-act="editGroups">Edit groups</button></div>' : '');
      }
      if (has(d, 'mode') && d.info && d.info.modes) {
        h += '<h3>Security mode</h3><div class="list-buttons">' + Object.keys(d.info.modes).map(function (k) {
          return '<button data-act="mode" data-val="' + esc(k) + '" class="' + (s.mode === k ? 'sel' : '') + '">' + esc(d.info.modes[k]) + '</button>';
        }).join('') + '</div>';
      }
      if (has(d, 'brightness')) {
        h += '<h3>Brightness</h3><input type="range" min="1" max="100" value="' + (s.brightness || 50) + '" data-range="brightness">';
      }
      if (has(d, 'color')) {
        h += '<h3>Colour</h3><div class="swatches">' + COLORS.map(function (c) {
          return '<button style="background:' + c + '" data-act="color" data-val="' + c + '" class="' + (s.color === c ? 'sel' : '') + '" aria-label="' + c + '"></button>';
        }).join('') + '<input type="color" data-color value="' + (s.color || '#ffb347') + '"></div>';
      }
      if (has(d, 'effects') && s.effects && s.effects.length) {
        h += '<h3>Effects</h3><div class="list-buttons">' + s.effects.map(function (e) {
          return '<button data-act="effect" data-val="' + esc(e.id) + '" class="' + (s.effect === e.id ? 'sel' : '') + '">' + esc(e.name) + '</button>';
        }).join('') + '</div>';
      }
      if (has(d, 'playpause')) {
        h += '<h3>Playing</h3>' + (s.nowPlaying ? '<div class="sub">' + esc(s.nowPlaying) + '</div>' : '') +
          '<div class="row"><button class="btn big" data-act="' + (s.playing ? 'pause' : 'play') + '">' + (s.playing ? 'Pause' : 'Play') + '</button>' +
          (has(d, 'next') ? '<button class="btn big" data-act="next">Next</button>' : '') + '</div>';
      }
      if (has(d, 'volume')) {
        h += '<h3>Volume</h3><input type="range" min="0" max="100" value="' + (s.volume || 0) + '" data-range="volume">';
      }
      if (has(d, 'remote') && d.info && d.info.keys) {
        h += '<h3>Remote</h3><div class="remote">' + d.info.keys.map(function (k) {
          return '<button data-act="key" data-val="' + esc(k) + '">' + esc(REMOTE_LABELS[k] || k) + '</button>';
        }).join('') + '</div>';
      }
      if (d.kind === 'camera') {
        h += '<img class="cam-big" id="camBig" alt="Camera picture">';
        if (has(d, 'app')) {
          h += '<div class="sub" style="margin-top:10px">' + (s.lastMotion ? 'Last motion ' + new Date(s.lastMotion).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'No motion in the last 2 days') +
            (s.battery != null ? ' · Battery ' + s.battery + '%' : '') + '</div>' +
            '<div class="row"><button class="btn primary big" data-act="openApp" data-val="com.arlo.app">Open Arlo app for live video</button></div>';
        }
      }
      if (d.help && d.kind !== 'camera') h += '<div class="help">' + esc(d.help) + '</div>';
    }
    if (d.error) h += '<div class="error">' + esc(d.error) + '</div>';

    // Settings for every device
    h += '<h3>Name and room</h3><input id="renameInput" value="' + esc(d.name) + '">' +
      '<select id="roomSelect"><option value="">No room</option>' + state.rooms.map(function (r) {
        return '<option ' + (d.room === r ? 'selected' : '') + '>' + esc(r) + '</option>';
      }).join('') + '</select>' +
      '<div class="row"><button class="btn" data-act="saveName">Save name and room</button>' +
      '<button class="btn" data-act="hide">Hide from dashboard</button>' +
      '<button class="btn danger" data-act="forget">Forget</button></div>';
    var i = d.info || {};
    h += '<div class="info-table">' + [['Address', d.ip], ['Model', i.model], ['Firmware', i.firmware], ['MAC', i.mac], ['LEDs', i.leds], ['Stream', i.stream]]
      .filter(function (r) { return r[1] != null && r[1] !== ''; })
      .map(function (r) { return r[0] + ': <b>' + esc(r[1]) + '</b>'; }).join('<br>') + '</div>';

    $('sheetBody').innerHTML = h;
    if (d.kind === 'camera' && !d.needs) {
      var refreshCam = function () { var img = $('camBig'); if (img) img.src = '/api/devices/' + encodeURIComponent(d.id) + '/snapshot?t=' + Date.now(); };
      refreshCam();
      clearInterval(liveTimer);
      liveTimer = setInterval(refreshCam, has(d, 'app') ? 30000 : 2500);
    }
  }

  $('sheetBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var id = state.openId, a = b.getAttribute('data-act'), v = b.getAttribute('data-val');
    if (state.sheetMode === 'account') return accountClick(a, b);
    if (state.sheetMode === 'groups') return groupsClick(a, v, b);
    if (a === 'relogin') return openAccount(v);
    if (a === 'editGroups') return openGroups();
    if (a === 'openApp') return launchApp(v);
    if (a === 'power') return act(id, 'power', v === '1');
    if (a === 'saveName') {
      return act(id, 'rename', $('renameInput').value).then(function () { return act(id, 'room', $('roomSelect').value); })
        .then(function () { toast('Saved'); });
    }
    if (a === 'hide') return act(id, 'hide', true).then(function () { closeSheets(); toast('Hidden. Show it again in Settings.'); });
    if (a === 'forget') {
      if (!confirm('Forget this device? It will come back if it is found in the next scan.')) return;
      return act(id, 'forget').then(closeSheets);
    }
    if (a === 'credentials') {
      b.disabled = true; b.textContent = 'Connecting…';
      var cred = {};
      var inputs = $('sheetBody').querySelectorAll('[data-field]');
      for (var k = 0; k < inputs.length; k++) { if (inputs[k].value.trim()) cred[inputs[k].getAttribute('data-field')] = inputs[k].value.trim(); }
      return act(id, 'credentials', cred).then(function () { toast('Connected'); }, function () {}).then(function () { renderSheet(true); });
    }
    if (a === 'pair') {
      b.disabled = true; b.textContent = 'Pairing…';
      return act(id, 'pair').then(function () { toast('Paired'); closeSheets(); }, function () { renderSheet(true); });
    }
    act(id, a, v);
  });
  $('sheetBody').addEventListener('change', function (e) {
    var t = e.target;
    if (t.getAttribute('data-range')) { act(state.openId, t.getAttribute('data-range'), Number(t.value)); t.blur(); }
    if (t.hasAttribute('data-color')) { act(state.openId, 'color', t.value); t.blur(); }
  });

  // ---------- Accounts (eero, Arlo) ----------
  function accountInfo(name) { return state.accounts.filter(function (a) { return a.name === name; })[0]; }
  function renderAccount() {
    var f = state.account, a = accountInfo(f.name);
    if (!a) { closeSheets(); return; }
    var h = '<h2>Connect ' + esc(a.label) + '</h2>';
    if (a.help) h += '<div class="help">' + esc(a.help) + '</div>';
    if (f.step === 'code') {
      h += '<div class="help">' + esc(f.message) + '</div>' +
        '<label class="block">Code<input data-field="code" inputmode="numeric" autocomplete="one-time-code"></label>' +
        '<div class="row"><button class="btn primary big" data-act="accVerify">Confirm</button><button class="btn" data-act="accRestart">Start again</button></div>';
    } else {
      h += a.fields.map(function (x) {
        return '<label class="block">' + esc(x.label) + '<input data-field="' + esc(x.key) + '" type="' + esc(x.type || 'text') + '" autocomplete="off" autocapitalize="off"></label>';
      }).join('') + '<div class="row"><button class="btn primary big" data-act="accLogin">Continue</button></div>';
    }
    h += '<p class="muted small">Your login is used only on this tablet to talk to ' + esc(a.label) + '. Passwords are not saved.</p>';
    $('sheetBody').innerHTML = h;
  }
  function fieldValues() {
    var out = {}, inputs = $('sheetBody').querySelectorAll('[data-field]');
    for (var k = 0; k < inputs.length; k++) out[inputs[k].getAttribute('data-field')] = inputs[k].value.trim();
    return out;
  }
  function accountClick(a, b) {
    var f = state.account;
    if (a === 'accRestart') { f.step = 'fields'; return renderAccount(); }
    var busyText = b.textContent;
    b.disabled = true; b.textContent = 'Please wait…';
    var req = a === 'accLogin'
      ? api('POST', '/api/accounts/' + f.name + '/login', { fields: fieldValues() })
      : api('POST', '/api/accounts/' + f.name + '/verify', { code: fieldValues().code });
    req.then(function (r) {
      if (r.step === 'code') { f.step = 'code'; f.message = r.message; renderAccount(); return; }
      toast(r.warning ? 'Connected, but: ' + r.warning : 'Connected', !!r.warning);
      closeSheets();
      load();
    }, function (e) { toast(e.message, true); b.disabled = false; b.textContent = busyText; });
  }

  // ---------- Wi-Fi groups (eero) ----------
  function renderGroups() {
    var bridge = state.devices['eero-account'];
    var bs = (bridge && bridge.state) || {};
    var clients = bs.clients || [], groups = bs.groups || [];
    var h = '<h2>Wi-Fi groups</h2>';
    if (!bridge) { $('sheetBody').innerHTML = h + '<div class="help">Connect eero in Settings first.</div>'; return; }
    var g = state.groupEdit;
    if (!g) {
      h += '<div class="sub">Put devices in a group, then switch the whole group\'s internet on or off from its tile.</div>';
      h += groups.length ? groups.map(function (x) {
        return '<div class="row"><button class="btn" data-act="grpEdit" data-val="' + esc(x.id) + '">' + esc(x.name) + ' (' + x.macs.length + ')</button></div>';
      }).join('') : '<div class="help">No groups yet.</div>';
      h += '<div class="row"><button class="btn primary big" data-act="grpNew">New group</button></div>';
      if (!clients.length) h += '<div class="help">Loading your eero devices… (this can take a minute after connecting)</div>';
      $('sheetBody').innerHTML = h;
      return;
    }
    h += '<label class="block">Group name<input id="grpName" value="' + esc(g.name || '') + '" placeholder="e.g. Kids"></label>' +
      '<h3>Devices on your Wi-Fi</h3><div class="check-list">' + clients.map(function (c) {
        var on = g.macs.indexOf(c.mac) >= 0;
        return '<label><input type="checkbox" data-mac="' + esc(c.mac) + '"' + (on ? ' checked' : '') + '><span><b>' + esc(c.name) + '</b><br><span class="muted">' +
          esc([c.maker, c.connected ? 'connected' : 'not connected now', c.paused ? 'internet paused' : ''].filter(Boolean).join(' · ')) + '</span></span></label>';
      }).join('') + '</div>' +
      '<div class="row"><button class="btn primary big" data-act="grpSave">Save group</button><button class="btn" data-act="grpCancel">Cancel</button>' +
      (g.id ? '<button class="btn danger" data-act="grpDelete">Delete group</button>' : '') + '</div>';
    $('sheetBody').innerHTML = h;
  }
  function groupsClick(a, v) {
    var bs = (state.devices['eero-account'] || {}).state || {};
    if (a === 'grpNew') { state.groupEdit = { id: null, name: '', macs: [] }; return renderGroups(); }
    if (a === 'grpEdit') {
      var g = (bs.groups || []).filter(function (x) { return x.id === v; })[0];
      state.groupEdit = { id: g.id, name: g.name, macs: g.macs.slice() };
      return renderGroups();
    }
    if (a === 'grpCancel') { state.groupEdit = null; return renderGroups(); }
    if (a === 'grpDelete') {
      if (!confirm('Delete this group? The devices keep whatever internet setting they have now.')) return;
      return act('eero-account', 'deleteGroup', state.groupEdit.id).then(function () { state.groupEdit = null; renderGroups(); });
    }
    if (a === 'grpSave') {
      var macs = [], boxes = $('sheetBody').querySelectorAll('[data-mac]');
      for (var k = 0; k < boxes.length; k++) if (boxes[k].checked) macs.push(boxes[k].getAttribute('data-mac'));
      return act('eero-account', 'saveGroup', { id: state.groupEdit.id, name: $('grpName').value, macs: macs })
        .then(function () { toast('Group saved. Its tile is on the dashboard.'); state.groupEdit = null; renderGroups(); });
    }
  }

  // ---------- Tile taps (tap = on/off, ⋯ or long-press = details) ----------
  var pressTimer = null, longPressed = false;
  $('main').addEventListener('pointerdown', function (e) {
    var tile = e.target.closest('.tile');
    if (!tile) return;
    longPressed = false;
    pressTimer = setTimeout(function () { longPressed = true; openSheet(tile.getAttribute('data-id')); }, 550);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
    $('main').addEventListener(ev, function () { clearTimeout(pressTimer); });
  });
  $('main').addEventListener('contextmenu', function (e) { e.preventDefault(); });
  $('main').addEventListener('click', function (e) {
    var tile = e.target.closest('.tile');
    if (!tile || longPressed) return;
    var id = tile.getAttribute('data-id'), d = state.devices[id];
    if (e.target.closest('[data-more]') || d.needs || d.kind === 'camera' || d.kind === 'bridge') return openSheet(id);
    if (has(d, 'onoff')) return act(id, 'toggle');
    if (has(d, 'playpause')) return act(id, d.state.playing ? 'pause' : 'play');
    openSheet(id);
  });
  $('roomTabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-room]');
    if (b) { state.room = b.getAttribute('data-room'); render(); }
  });
  $('othersToggle').addEventListener('click', function () { $('othersList').classList.toggle('hidden'); });
  document.addEventListener('click', function (e) {
    if (e.target.hasAttribute('data-close') || e.target.classList.contains('sheet')) closeSheets();
  });

  // ---------- Scan ----------
  $('scanBtn').addEventListener('click', function () { api('POST', '/api/scan').catch(function (e) { toast(e.message, true); }); });
  function renderScan() {
    var s = state.scan || {};
    $('scanBtn').className = 'icon-btn' + (s.running ? ' spinning' : '');
    $('scanBar').className = 'scan-bar' + (s.running || (s.message && Date.now() - (s.lastScan || 0) < 8000) ? '' : ' hidden');
    $('scanFill').style.width = (s.running ? (s.progress || 3) : 100) + '%';
    $('scanText').textContent = s.message || '';
  }
  setInterval(renderScan, 2000);

  // ---------- Settings ----------
  $('settingsBtn').addEventListener('click', function () {
    var s = state.settings;
    $('dimStart').value = s.dimStart || '22:00';
    $('dimEnd').value = s.dimEnd || '07:00';
    $('dimLevel').value = String(s.dimLevel != null ? s.dimLevel : 0.75);
    $('scanEvery').value = String(s.scanEveryMinutes || 15);
    $('subnet').value = s.subnet || '';
    $('roomsText').value = state.rooms.join('\n');
    var sc = state.scan || {};
    $('netInfo').textContent = sc.localIp ? 'This tablet is ' + sc.localIp + '. Open http://' + sc.localIp + ':' + (location.port || 80) + ' on your phone to use the hub from there too.' : '';
    var hidden = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.hidden; });
    $('hiddenList').innerHTML = hidden.length ? hidden.map(function (d) {
      return '<div class="row"><button class="btn" data-unhide="' + esc(d.id) + '">Show ' + esc(d.name) + '</button></div>';
    }).join('') : 'None';
    $('versionInfo').textContent = 'Wall Tablet Hub ' + state.version;
    renderAccountsList();
    $('settings').className = 'sheet';
  });
  function renderAccountsList() {
    $('accountsList').innerHTML = state.accounts.map(function (a) {
      return '<div class="row"><b>' + esc(a.label) + '</b> <span class="muted">' + (a.connected ? 'connected' : 'not connected') + '</span><br>' +
        (a.connected
          ? '<button class="btn" data-acct-off="' + a.name + '">Disconnect</button>' + (a.name === 'eero' ? '<button class="btn primary" data-groups>Wi-Fi groups</button>' : '')
          : '<button class="btn primary" data-acct-on="' + a.name + '">Connect ' + esc(a.label) + '</button>') + '</div>';
    }).join('');
  }
  $('accountsList').addEventListener('click', function (e) {
    var on = e.target.closest('[data-acct-on]'), off = e.target.closest('[data-acct-off]'), grp = e.target.closest('[data-groups]');
    if (on) openAccount(on.getAttribute('data-acct-on'));
    if (grp) openGroups();
    if (off && confirm('Disconnect this account? Its tiles will be removed from the dashboard.')) {
      api('POST', '/api/accounts/' + off.getAttribute('data-acct-off') + '/disconnect').then(function () { load().then(renderAccountsList); });
    }
  });
  $('hiddenList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-unhide]');
    if (b) act(b.getAttribute('data-unhide'), 'hide', false).then(function () { b.parentNode.remove(); });
  });
  $('saveSettings').addEventListener('click', function () {
    api('POST', '/api/settings', {
      dimStart: $('dimStart').value, dimEnd: $('dimEnd').value, dimLevel: Number($('dimLevel').value),
      scanEveryMinutes: Number($('scanEvery').value), subnet: $('subnet').value.trim(),
      rooms: $('roomsText').value.split('\n'),
    }).then(function () { toast('Settings saved'); closeSheets(); }, function (e) { toast(e.message, true); });
  });
  $('updateBtn').addEventListener('click', function () {
    var b = $('updateBtn');
    b.disabled = true; b.textContent = 'Checking…';
    api('POST', '/api/update').then(function (r) {
      toast(r.changed ? 'Updated. Restarting…' : 'Already up to date');
      if (r.changed) setTimeout(function () { location.reload(); }, 15000);
    }, function (e) { toast(e.message, true); }).then(function () { b.disabled = false; b.textContent = 'Check for updates'; });
  });

  // ---------- Live updates ----------
  function load() {
    return fetch('/api/state').then(function (r) { return r.json(); }).then(function (s) {
      state.devices = {};
      s.devices.forEach(function (d) { state.devices[d.id] = d; });
      state.rooms = s.rooms; state.settings = s.settings; state.scan = s.scan; state.version = s.version; state.accounts = s.accounts || [];
      render(); renderScan(); tick();
    });
  }
  var renderQueued = false;
  function queueRender() { if (renderQueued) return; renderQueued = true; setTimeout(function () { renderQueued = false; render(); }, 120); }
  function connect() {
    var es = new EventSource('/api/events');
    es.addEventListener('device', function (e) { var d = JSON.parse(e.data); state.devices[d.id] = d; queueRender(); });
    es.addEventListener('remove', function (e) { delete state.devices[JSON.parse(e.data).id]; queueRender(); });
    es.addEventListener('scan', function (e) { state.scan = JSON.parse(e.data); renderScan(); if (!state.scan.running) queueRender(); });
    es.addEventListener('accounts', function (e) { state.accounts = JSON.parse(e.data); if ($('settings').className === 'sheet') renderAccountsList(); });
    es.addEventListener('settings', function (e) { var s = JSON.parse(e.data); state.settings = s.settings; state.rooms = s.rooms; queueRender(); tick(); });
    es.onopen = function () { load(); }; // catch up after the server restarts
  }

  load().catch(function () { setTimeout(load, 3000); });
  connect();
  setInterval(tick, 10000);
  // Reload once a day so the page never gets stale on the wall.
  setTimeout(function () { location.reload(); }, 24 * 3600 * 1000);
})();
