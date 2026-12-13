/* Wall Tablet Hub dashboard. Plain JavaScript (ES2017) so it runs on older Android tablets. */
(function () {
  'use strict';

  var state = { devices: {}, rooms: [], settings: {}, scan: {}, room: 'All', openId: null, version: '', accounts: [], sheetMode: 'device', account: null, groupEdit: null,
    automation: { scenes: [], schedules: [] }, assistant: {}, autoEdit: null };
  var $ = function (id) { return document.getElementById(id); };

  var ICONS = {
    light: 'M9 21h6v-1H9v1zm3-19a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2z',
    plug: 'M16 7V3h-2v4h-4V3H8v4a2 2 0 0 0-2 2v5.5L9.5 18v3h5v-3l3.5-3.5V9a2 2 0 0 0-2-2z',
    tv: 'M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5v2h8v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18v12z',
    speaker: 'M17 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm0 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z',
    camera: 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z',
    bridge: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 14a4 4 0 1 1 0-8 4 4 0 0 1 0 8z',
    internet: 'M12 21l3.6-4.8A6 6 0 0 0 12 15a6 6 0 0 0-3.6 1.2L12 21zm0-18C7.95 3 4.21 4.34 1.2 6.6L3 9a14.9 14.9 0 0 1 18 0l1.8-2.4A19.9 19.9 0 0 0 12 3zm0 6c-2.7 0-5.19.89-7.2 2.4l1.8 2.4A8.96 8.96 0 0 1 12 12c2.03 0 3.9.67 5.4 1.8l1.8-2.4A11.94 11.94 0 0 0 12 9z',
    climate: 'M15 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0zm-3 7a3 3 0 0 1-1.5-5.6V5a1.5 1.5 0 0 1 3 0v9.4A3 3 0 0 1 12 20z',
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
    if (d.kind === 'climate') {
      var room = s.roomTemperature != null ? 'Room ' + Math.round(s.roomTemperature * 10) / 10 + '°' : '';
      if (!s.on) return 'Off' + (room ? ' · ' + room : '');
      return (s.modeName || 'On') + (s.targetTemperature != null ? ' ' + s.targetTemperature + '°' : '') + (room ? ' · ' + room : '');
    }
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
        ['Heating and cooling', function (d) { return d.kind === 'climate'; }],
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
    $('chat').className = 'sheet hidden';
    clearInterval(liveTimer);
  }

  var liveTimer;
  function renderSheet(first) {
    var active0 = document.activeElement;
    var typing = active0 && $('sheetBody').contains(active0) && /INPUT|TEXTAREA|SELECT/.test(active0.tagName);
    if (state.sheetMode === 'account') { if (first) renderAccount(); return; } // never wipe what's being typed
    if (state.sheetMode === 'groups') { if (first || (!typing && !state.groupEdit)) renderGroups(); return; }
    if (state.sheetMode === 'automation') { if (first || (!typing && !state.autoEdit)) renderAutomation(); return; }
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
      if (d.kind === 'climate') h += climateHtml(d);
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
    if (state.sheetMode === 'automation') return automationClick(a, v, b);
    if (a === 'relogin') return openAccount(v);
    if (a === 'editGroups') return openGroups();
    if (a === 'openApp') return launchApp(v);
    if (a === 'power') return act(id, 'power', v === '1');
    if (a.indexOf('clm') === 0) return climateClick(id, a, v);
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
    renderAssistantSettings();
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

  // ---------- Heat pump (Sensibo) ----------
  function climateHtml(d) {
    var s = d.state || {}, modes = (d.info && d.info.modes) || {}, cur = modes[s.mode] || {};
    var unit = '°' + (s.temperatureUnit || 'C');
    var h = '<div class="sub">' + [s.roomTemperature != null ? 'Room ' + s.roomTemperature + unit : '', s.humidity != null ? 'Humidity ' + Math.round(s.humidity) + '%' : '']
      .filter(Boolean).join(' · ') + '</div>';
    h += '<h3>Mode</h3><div class="chips">' + Object.keys(modes).map(function (m) {
      return '<button data-act="clmMode" data-val="' + esc(m) + '" class="' + (s.on && s.mode === m ? 'sel' : '') + '">' + esc(modes[m].name || m) + '</button>';
    }).join('') + '</div>';
    if (cur.temps && cur.temps.length) {
      h += '<h3>Temperature</h3><div class="temp-row"><button class="btn big" data-act="clmTemp" data-val="-1">−</button>' +
        '<span class="temp-big">' + (s.targetTemperature != null ? s.targetTemperature : '–') + unit + '</span>' +
        '<button class="btn big" data-act="clmTemp" data-val="1">+</button></div>';
    }
    if (cur.fanLevels && cur.fanLevels.length) {
      h += '<h3>Fan</h3><div class="chips">' + cur.fanLevels.map(function (f) {
        return '<button data-act="clmFan" data-val="' + esc(f) + '" class="' + (s.fanLevel === f ? 'sel' : '') + '">' + esc(f) + '</button>';
      }).join('') + '</div>';
    }
    if (cur.swing && cur.swing.length) {
      h += '<h3>Swing</h3><div class="chips">' + cur.swing.map(function (f) {
        return '<button data-act="clmSwing" data-val="' + esc(f) + '" class="' + (s.swing === f ? 'sel' : '') + '">' + esc(swingName(f)) + '</button>';
      }).join('') + '</div>';
    }
    h += '<h3>Timer</h3>' + (s.timer ? '<div class="sub">Turns ' + (s.timer.on ? 'on' : 'off') + ' at ' + new Date(s.timer.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '</div>' : '') +
      '<div class="chips">' + [[30, '30 min'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours']].map(function (t) {
        return '<button data-act="clmTimer" data-val="' + t[0] + '">Off in ' + t[1] + '</button>';
      }).join('') + (s.timer ? '<button data-act="clmTimerCancel">Cancel timer</button>' : '') + '</div>';
    return h;
  }
  function swingName(f) {
    var names = { stopped: 'Off', rangeFull: 'Full', fixedTop: 'Top', fixedBottom: 'Bottom', fixedMiddle: 'Middle', fixedMiddleTop: 'Middle top', fixedMiddleBottom: 'Middle bottom', horizontal: 'Side to side', both: 'Both ways' };
    return names[f] || f;
  }
  function climateClick(id, a, v) {
    var d = state.devices[id], s = d.state || {}, cur = ((d.info && d.info.modes) || {})[s.mode] || {};
    if (a === 'clmMode') return act(id, 'climate', { on: true, mode: v });
    if (a === 'clmFan') return act(id, 'climate', { fanLevel: v });
    if (a === 'clmSwing') return act(id, 'climate', { swing: v });
    if (a === 'clmTimer') return act(id, 'timer', { minutes: Number(v), on: false }).then(function () { toast('Timer set'); });
    if (a === 'clmTimerCancel') return act(id, 'timer', { cancel: true });
    if (a === 'clmTemp') {
      var list = cur.temps || [], i = list.indexOf(s.targetTemperature);
      var next = i < 0 ? s.targetTemperature + Number(v) : list[Math.max(0, Math.min(list.length - 1, i + Number(v)))];
      if (next == null || next === s.targetTemperature) return;
      s.targetTemperature = next; renderSheet(true); // show the new number straight away
      return act(id, 'climate', { targetTemperature: next });
    }
  }

  // ---------- Scenes bar ----------
  function renderScenesBar() {
    var sc = state.automation.scenes || [];
    $('scenesBar').innerHTML = sc.map(function (x) {
      return '<button data-scene="' + esc(x.id) + '">' + esc(x.name) + '</button>';
    }).join('') + '<button class="add" data-scenes-edit>' + (sc.length ? '＋' : '＋ Scenes and schedules') + '</button>';
  }
  $('scenesBar').addEventListener('click', function (e) {
    var b = e.target.closest('[data-scene]');
    if (b) {
      b.classList.add('running');
      return api('POST', '/api/scenes/' + encodeURIComponent(b.getAttribute('data-scene')) + '/run').then(function (r) {
        toast(r.failed && r.failed.length ? r.scene + ': ' + r.failed.map(function (f) { return f.device + ' didn\'t respond'; }).join(', ') : r.scene, r.failed && r.failed.length);
      }, function (er) { toast(er.message, true); }).then(function () { b.classList.remove('running'); });
    }
    if (e.target.closest('[data-scenes-edit]')) openAutomation();
  });

  // ---------- Scenes and schedules editor ----------
  var DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
  function openAutomation() { state.sheetMode = 'automation'; state.autoEdit = null; renderAutomation(); $('settings').className = 'sheet hidden'; $('sheet').className = 'sheet'; }
  function devName(id) { var d = state.devices[id]; return d ? d.name : 'a removed device'; }
  function stepText(st) {
    var v = st.value, a = st.action;
    if (a === 'power') return devName(st.deviceId) + ' ' + (v ? 'on' : 'off');
    if (a === 'climate' && v) return devName(st.deviceId) + ' ' + (v.on === false ? 'off' : [v.mode, v.targetTemperature != null ? v.targetTemperature + '°' : '', v.fanLevel ? 'fan ' + v.fanLevel : ''].filter(Boolean).join(' '));
    if (a === 'timer' && v) return devName(st.deviceId) + (v.cancel ? ' timer cancelled' : ' off in ' + v.minutes + ' min');
    if (a === 'effect') {
      var d = state.devices[st.deviceId], effs = (d && d.state && d.state.effects) || [];
      var e = effs.filter(function (x) { return String(x.id) === String(v); })[0];
      return devName(st.deviceId) + ' effect ' + (e ? e.name : v);
    }
    return devName(st.deviceId) + ' ' + a + (v != null && typeof v !== 'object' ? ' ' + v + (a === 'brightness' || a === 'volume' ? '%' : '') : '');
  }
  function schedWhen(x) {
    var d = x.days || [];
    var days = !d.length ? 'Once' : d.length === 7 ? 'Every day' : d.join() === '1,2,3,4,5' ? 'Weekdays' : d.join() === '0,6' ? 'Weekends'
      : DAYS.filter(function (k) { return d.indexOf(k[0]) >= 0; }).map(function (k) { return k[1]; }).join(' ');
    return days + ' at ' + x.time;
  }
  function schedWhat(x) {
    if (x.sceneId) { var sc = state.automation.scenes.filter(function (s) { return s.id === x.sceneId; })[0]; return sc ? 'Scene: ' + sc.name : 'A deleted scene'; }
    return x.step ? stepText(x.step) : '';
  }
  function controllable() {
    return visibleDevices().filter(function (d) { return !d.needs && d.kind !== 'camera' && d.kind !== 'bridge'; });
  }
  function renderAutomation() {
    var A = state.automation, e = state.autoEdit, h;
    if (e && e.type === 'scene') {
      h = '<h2>' + (e.id ? 'Edit scene' : 'New scene') + '</h2>' +
        '<div class="help">Set your devices the way you want them (lights, colours, effects, heat pump…), then tick them here and save. The scene remembers exactly how they are now.</div>' +
        '<label class="block">Scene name<input id="scName" value="' + esc(e.name || '') + '" placeholder="e.g. Movie night"></label>';
      if (e.steps && e.steps.length) h += '<div class="sub" style="margin-top:10px">Saved now: ' + e.steps.map(stepText).map(esc).join(', ') + '</div>';
      h += '<h3>Devices in this scene</h3><div class="check-list">' + controllable().map(function (d) {
        return '<label><input type="checkbox" data-dev="' + esc(d.id) + '"' + (e.devs.indexOf(d.id) >= 0 ? ' checked' : '') + '><span><b>' + esc(d.name) + '</b><br><span class="muted">' + esc(statusText(d)) + '</span></span></label>';
      }).join('') + '</div>' +
        '<div class="row"><button class="btn primary big" data-act="scSave">Save how they are now</button><button class="btn" data-act="autoBack">Cancel</button>' +
        (e.id ? '<button class="btn danger" data-act="scDelete">Delete scene</button>' : '') + '</div>';
    } else if (e && e.type === 'schedule') {
      var opts = '<optgroup label="Scenes">' + A.scenes.map(function (s) { return '<option value="scene:' + esc(s.id) + '">' + esc(s.name) + '</option>'; }).join('') + '</optgroup>';
      opts += '<optgroup label="Devices">' + controllable().filter(function (d) { return has(d, 'onoff'); }).map(function (d) {
        return '<option value="on:' + esc(d.id) + '">' + esc(d.name) + ' on</option><option value="off:' + esc(d.id) + '">' + esc(d.name) + ' off</option>';
      }).join('') + '</optgroup>';
      if (e.keepStep) opts = '<option value="keep">' + esc(stepText(e.keepStep)) + ' (as set by the assistant)</option>' + opts;
      h = '<h2>' + (e.id ? 'Edit schedule' : 'New schedule') + '</h2>' +
        '<label class="block">Name<input id="schName" value="' + esc(e.name || '') + '" placeholder="e.g. Warm up before work"></label>' +
        '<div class="field-grid"><label>Time<input id="schTime" type="time" value="' + esc(e.time || '07:00') + '"></label>' +
        '<label>What to do<select id="schWhat">' + opts + '</select></label></div>' +
        '<h3>Days</h3><div class="chips" id="schDays">' + DAYS.map(function (k) {
          return '<button data-act="schDay" data-val="' + k[0] + '" class="' + (e.days.indexOf(k[0]) >= 0 ? 'sel' : '') + '">' + k[1] + '</button>';
        }).join('') + '</div><div class="sub">No days ticked = just once, at the next ' + esc(e.time || 'time') + '.</div>' +
        '<div class="row"><button class="btn primary big" data-act="schSave">Save schedule</button><button class="btn" data-act="autoBack">Cancel</button>' +
        (e.id ? '<button class="btn danger" data-act="schDelete">Delete schedule</button>' : '') + '</div>';
      $('sheetBody').innerHTML = h;
      $('schWhat').value = e.what || ($('schWhat').options[0] ? $('schWhat').options[0].value : '');
      return;
    } else {
      h = '<h2>Scenes and schedules</h2><div class="sub">You can also just ask the assistant, e.g. "every weekday at 6:30 put the heat pump on heat 21".</div>' +
        '<h3>Scenes</h3>' + (A.scenes.length ? A.scenes.map(function (s) {
          return '<div class="auto-item"><div><b>' + esc(s.name) + '</b><div class="muted small">' + esc(s.actions.map(stepText).join(', ')) + '</div></div>' +
            '<div><button class="btn" data-act="scRun" data-val="' + esc(s.id) + '">Run</button><button class="btn" data-act="scEdit" data-val="' + esc(s.id) + '">Edit</button></div></div>';
        }).join('') : '<div class="help">No scenes yet.</div>') +
        '<div class="row"><button class="btn primary" data-act="scNew">New scene</button></div>' +
        '<h3>Schedules</h3>' + (A.schedules.length ? A.schedules.map(function (x) {
          return '<div class="auto-item' + (x.enabled ? '' : ' off') + '"><div><b>' + esc(x.name) + '</b><div class="muted small">' + esc(schedWhen(x) + ' · ' + schedWhat(x)) +
            (x.lastResult && x.lastResult !== 'ok' ? ' · <span class="warn">last time: ' + esc(x.lastResult) + '</span>' : '') + '</div></div>' +
            '<div><button class="btn ' + (x.enabled ? 'on' : '') + '" data-act="schToggle" data-val="' + esc(x.id) + '">' + (x.enabled ? 'On' : 'Off') + '</button>' +
            '<button class="btn" data-act="schEdit" data-val="' + esc(x.id) + '">Edit</button></div></div>';
        }).join('') : '<div class="help">No schedules yet.</div>') +
        '<div class="row"><button class="btn primary" data-act="schNew">New schedule</button></div>';
    }
    $('sheetBody').innerHTML = h;
  }
  function automationClick(a, v, b) {
    var A = state.automation, e = state.autoEdit;
    var done = function (msg) { return function () { if (msg) toast(msg); state.autoEdit = null; renderAutomation(); }; };
    var fail = function (er) { toast(er.message, true); };
    if (a === 'autoBack') { state.autoEdit = null; return renderAutomation(); }
    if (a === 'scNew') { state.autoEdit = { type: 'scene', devs: [], steps: [] }; return renderAutomation(); }
    if (a === 'scEdit') {
      var sc = A.scenes.filter(function (x) { return x.id === v; })[0];
      var devs = []; sc.actions.forEach(function (st) { if (devs.indexOf(st.deviceId) < 0) devs.push(st.deviceId); });
      state.autoEdit = { type: 'scene', id: sc.id, name: sc.name, devs: devs, steps: sc.actions };
      return renderAutomation();
    }
    if (a === 'scRun') return api('POST', '/api/scenes/' + encodeURIComponent(v) + '/run').then(function (r) { toast(r.scene, r.failed && r.failed.length); }, fail);
    if (a === 'scSave') {
      var ids = [], boxes = $('sheetBody').querySelectorAll('[data-dev]');
      for (var k = 0; k < boxes.length; k++) if (boxes[k].checked) ids.push(boxes[k].getAttribute('data-dev'));
      return api('POST', '/api/scenes', { id: e.id, name: $('scName').value, deviceIds: ids }).then(done('Scene saved'), fail);
    }
    if (a === 'scDelete') {
      if (!confirm('Delete this scene? Schedules that run it are deleted too.')) return;
      return api('POST', '/api/scenes/' + encodeURIComponent(e.id) + '/delete').then(done('Scene deleted'), fail);
    }
    if (a === 'schNew') { state.autoEdit = { type: 'schedule', days: [1, 2, 3, 4, 5], time: '07:00' }; return renderAutomation(); }
    if (a === 'schEdit') {
      var x = A.schedules.filter(function (y) { return y.id === v; })[0];
      var what = x.sceneId ? 'scene:' + x.sceneId : (x.step && x.step.action === 'power' ? (x.step.value ? 'on:' : 'off:') + x.step.deviceId : 'keep');
      state.autoEdit = { type: 'schedule', id: x.id, name: x.name, time: x.time, days: x.days.slice(), what: what, keepStep: what === 'keep' ? x.step : null, enabled: x.enabled };
      return renderAutomation();
    }
    if (a === 'schDay') {
      var n = Number(v), i = e.days.indexOf(n);
      if (i >= 0) e.days.splice(i, 1); else e.days.push(n);
      b.classList.toggle('sel');
      return;
    }
    if (a === 'schToggle') {
      var s2 = A.schedules.filter(function (y) { return y.id === v; })[0];
      return api('POST', '/api/schedules/' + encodeURIComponent(v) + '/enabled', { enabled: !s2.enabled }).catch(fail);
    }
    if (a === 'schSave') {
      var w = $('schWhat').value, body = { id: e.id, name: $('schName').value, time: $('schTime').value, days: e.days, enabled: true };
      if (!w) return toast('Make a scene first, or choose a device', true);
      if (w === 'keep') body.step = e.keepStep;
      else if (w.indexOf('scene:') === 0) body.sceneId = w.slice(6);
      else body.step = { deviceId: w.slice(w.indexOf(':') + 1), action: 'power', value: w.indexOf('on:') === 0 };
      return api('POST', '/api/schedules', body).then(done('Schedule saved'), fail);
    }
    if (a === 'schDelete') {
      if (!confirm('Delete this schedule?')) return;
      return api('POST', '/api/schedules/' + encodeURIComponent(e.id) + '/delete').then(done('Schedule deleted'), fail);
    }
  }

  // ---------- Talk to your home ----------
  var convId = (function () {
    try { var c = localStorage.getItem('hubConv'); if (!c) { c = 'c' + Math.random().toString(36).slice(2, 10); localStorage.setItem('hubConv', c); } return c; } catch (e) { return 'tablet'; }
  })();
  var chatLog = [], chatBusy = false, chatConfirm = null;
  function openChat() {
    $('chat').className = 'sheet';
    renderChat();
    if (state.assistant.configured) setTimeout(function () { $('chatInput').focus(); }, 50);
  }
  function renderChat() {
    var h = '';
    if (!state.assistant.configured) {
      h = '<div class="help">To talk to the hub, add a Claude API key in Settings → Assistant.</div>';
    } else if (!chatLog.length) {
      h = '<div class="muted chat-hint">Try: "Turn on the Twinkly with a rainbow effect", "Heat pump on heat, 21 degrees", "Every weekday at 6:30 turn the heat pump on", "Save the lounge lights as Movie night", "Turn the internet off for the kids at 9pm".</div>';
    }
    h += chatLog.map(function (m) {
      return '<div class="msg ' + m.who + (m.bad ? ' bad' : '') + '">' + esc(m.text) +
        (m.done && m.done.length ? '<div class="done">' + m.done.map(function (x) { return '✓ ' + esc(x); }).join('<br>') + '</div>' : '') + '</div>';
    }).join('');
    if (chatBusy) h += '<div class="msg hub typing">…</div>';
    $('chatLog').innerHTML = h;
    $('chatLog').scrollTop = $('chatLog').scrollHeight;
    if (chatConfirm) {
      $('chatConfirm').innerHTML = '<div>' + esc(chatConfirm) + '</div><div class="row"><button class="btn primary big" data-yes="1">Yes</button><button class="btn big" data-yes="0">No</button></div>';
      $('chatConfirm').className = 'chat-confirm';
    } else $('chatConfirm').className = 'chat-confirm hidden';
    $('chatSend').disabled = chatBusy;
  }
  function speak(text) {
    if (!text || !state.assistant.speak) return;
    try {
      if (window.fully && window.fully.textToSpeech) return window.fully.textToSpeech(text);
      if (window.speechSynthesis) { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(text)); }
    } catch (e) {}
  }
  function handleReply(r) {
    chatBusy = false;
    if (r.reply || (r.done && r.done.length)) chatLog.push({ who: 'hub', text: r.reply || '', done: r.done });
    chatConfirm = r.confirm ? r.confirm.question : null;
    renderChat();
    speak(r.confirm ? r.confirm.question : r.reply);
  }
  function chatFail(e) { chatBusy = false; chatLog.push({ who: 'hub', text: e.message, bad: true }); renderChat(); }
  function sendChat(text) {
    text = String(text || '').trim();
    if (!text || chatBusy) return;
    if (!state.assistant.configured) return toast('Add a Claude API key in Settings first', true);
    chatLog.push({ who: 'me', text: text });
    if (chatLog.length > 40) chatLog = chatLog.slice(-40);
    chatBusy = true; chatConfirm = null;
    $('chatInput').value = '';
    renderChat();
    api('POST', '/api/assistant/chat', { conv: convId, text: text }).then(handleReply, chatFail);
  }
  $('chatBtn').addEventListener('click', openChat);
  $('chatSend').addEventListener('click', function () { sendChat($('chatInput').value); });
  $('chatInput').addEventListener('keydown', function (e) { if (e.keyCode === 13) sendChat($('chatInput').value); });
  $('chatConfirm').addEventListener('click', function (e) {
    var b = e.target.closest('[data-yes]');
    if (!b || chatBusy) return;
    var yes = b.getAttribute('data-yes') === '1';
    chatLog.push({ who: 'me', text: yes ? 'Yes' : 'No' });
    chatBusy = true; chatConfirm = null; renderChat();
    api('POST', '/api/assistant/confirm', { conv: convId, yes: yes }).then(handleReply, chatFail);
  });
  // Microphone: uses the browser's speech recognition where there is one (Chrome);
  // otherwise the keyboard's own microphone key works in the text box.
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition, rec = null;
  $('micBtn').addEventListener('click', function () {
    if (!state.assistant.configured) return toast('Add a Claude API key in Settings first', true);
    if (!Recognition) { $('chatInput').focus(); return toast('Tap the microphone on the keyboard to speak'); }
    if (rec) { rec.stop(); return; }
    rec = new Recognition();
    rec.lang = navigator.language || 'en-GB';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    var finalText = '';
    $('micBtn').classList.add('listening');
    rec.onresult = function (ev) {
      var t = '';
      for (var i = 0; i < ev.results.length; i++) { t += ev.results[i][0].transcript; if (ev.results[i].isFinal) finalText = t; }
      $('chatInput').value = t;
    };
    rec.onerror = function (ev) { if (ev.error === 'not-allowed') toast('Allow the microphone for this page, or use the keyboard\'s microphone', true); };
    rec.onend = function () {
      $('micBtn').classList.remove('listening'); rec = null;
      var t = finalText || $('chatInput').value;
      if (t.trim()) sendChat(t);
    };
    try { rec.start(); } catch (e) { rec = null; $('micBtn').classList.remove('listening'); $('chatInput').focus(); }
  });

  // ---------- Assistant settings ----------
  function renderAssistantSettings() {
    $('aiStatus').textContent = state.assistant.configured ? '(saved — leave empty to keep it)' : '(not set)';
    $('aiKey').value = '';
    $('aiSpeak').checked = state.assistant.speak !== false;
  }
  $('aiSave').addEventListener('click', function () {
    var body = { speak: $('aiSpeak').checked };
    if ($('aiKey').value.trim()) body.apiKey = $('aiKey').value.trim();
    api('POST', '/api/assistant/settings', body).then(function (r) {
      state.assistant = { configured: r.configured, model: r.model, speak: r.speak };
      renderAssistantSettings();
      toast('Assistant settings saved');
    }, function (e) { toast(e.message, true); });
  });
  $('autoBtn').addEventListener('click', openAutomation);

  // ---------- Live updates ----------
  function load() {
    return fetch('/api/state').then(function (r) { return r.json(); }).then(function (s) {
      state.devices = {};
      s.devices.forEach(function (d) { state.devices[d.id] = d; });
      state.rooms = s.rooms; state.settings = s.settings; state.scan = s.scan; state.version = s.version; state.accounts = s.accounts || [];
      state.automation = s.automation || { scenes: [], schedules: [] }; state.assistant = s.assistant || {};
      render(); renderScenesBar(); renderScan(); tick();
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
    es.addEventListener('automation', function (e) {
      state.automation = JSON.parse(e.data); renderScenesBar();
      if (state.sheetMode === 'automation' && $('sheet').className === 'sheet' && !state.autoEdit) renderAutomation();
    });
    es.addEventListener('assistant', function (e) { state.assistant = JSON.parse(e.data); });
    es.onopen = function () { load(); }; // catch up after the server restarts
  }

  load().catch(function () { setTimeout(load, 3000); });
  connect();
  setInterval(tick, 10000);
  // Reload once a day so the page never gets stale on the wall.
  setTimeout(function () { location.reload(); }, 24 * 3600 * 1000);
})();
