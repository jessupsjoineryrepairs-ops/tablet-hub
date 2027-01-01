// App drawer: swipe up from the little handle near the bottom (or tap it) for the apps and tools.
// The very bottom edge is left alone so Android's own swipe (leave the hub / unpin it) still works.
// Other parts of the hub can add or replace tiles with window.HubApps.register(id, { title, icon, open }).
(function () {
  'use strict';
  var HOME_DEFAULT_URL = { youtube: 'https://m.youtube.com', spotify: 'https://open.spotify.com', gemini: 'https://gemini.google.com', google: 'https://www.google.com', metservice: 'https://www.metservice.com', netflix: 'https://www.netflix.com', maps: 'https://www.google.com/maps', bikes: 'https://www.google.com/android/find' };
  var PACKAGES = { youtube: 'com.google.android.youtube', spotify: 'com.spotify.music', gemini: 'com.google.android.apps.bard', google: 'com.google.android.googlequicksearchbox', netflix: 'com.netflix.mediaclient', maps: 'com.google.android.apps.mapslite', metservice: 'com.metservice.kryten', family: 'com.google.android.apps.maps', bikes: 'com.google.android.apps.adm' }; // Maps Go (light) first; the hub tries full Maps if that's what is installed
  var registry = {};
  var order = ['cameras', 'family', 'bikes', 'youtube', 'spotify', 'gemini', 'google', 'maps', 'metservice', 'netflix', 'calc', 'timer', 'notes', 'convert', 'clock', 'light'];
  var BUILTIN = {
    cameras: { title: 'Cam Feed', icon: '▶', logo: '/cameras.svg', color: '#5b43dd', open: function () { close(); if (window.HubNights) window.HubNights.tab('rec'); } }, // (the app with its four tabs, at the recordings; the page you swipe to is just the cameras)
    // Tiles stay inside the hub where they can: YouTube and Music open the hub's own pages, Google and Maps open inside the
    // hub when Google allows it. Netflix (and anything a site won't let be shown in a page) opens the real Android app.
    youtube: { site: 'youtube', title: 'YouTube', icon: '▶', logo: '/youtube.svg', color: '#e53935', open: function () { close(); if (site('youtube')) return; var here = function () { if (!hubPage('youtube')) launch('youtube'); }; if (onTablet()) nativeLaunch('youtube'); else here(); } },
    spotify: { site: 'spotify', title: 'Spotify', icon: '♫', logo: '/spotify.svg', color: '#1db954', open: function () { close(); nativeLaunch('spotify'); } },
    gemini: { site: 'gemini', title: 'Gemini', icon: '✦', color: '#3b6df0', open: function () { close(); nativeLaunch('gemini'); } },
    google: { site: 'google', title: 'Google', icon: 'G', logo: '/google.svg', color: '#4285f4', open: function () { close(); if (site('google')) return; if (android) frame('Google', 'https://www.google.com/webhp?igu=1'); else nativeLaunch('google'); } },
    maps: { site: 'maps', title: 'Maps', icon: '⌖', logo: '/maps.svg', color: '#34a853', open: function () { mapsInHub(); } },
    metservice: { site: 'metservice', title: 'MetService', icon: '☁', color: '#0072bc', open: function () { launch('metservice'); } },
    netflix: { site: 'netflix', title: 'Netflix', icon: 'N', color: '#e50914', open: function () { launch('netflix'); } },
    family: { title: 'Family', icon: '📍', color: '#1a9e6b', open: function () { familyMap(); } },
    bikes: { title: 'Kids\' bikes', app: 'Find Hub', icon: '🚲', color: '#d7ecff', open: function () { bikeTags(); } },
    calc: { title: 'Calculator', icon: '＝', color: '#546e7a', open: function () { app('Calculator', calcHtml(), calcInit); } },
    timer: { title: 'Timer', icon: '⏱', color: '#6d5ef0', open: function () { app('Timer', timerHtml(), timerInit); } },
    notes: { title: 'Notes', icon: '✎', color: '#fbc02d', open: function () { app('Notes', notesHtml(), notesInit); } },
    convert: { title: 'Converter', icon: '⇄', color: '#8e24aa', open: function () { app('Unit converter', convHtml(), convInit); } },
    clock: { title: 'Big clock', icon: '◷', color: '#3949ab', open: function () { app('', clockHtml(), clockInit, 'clock'); } },
    light: { title: 'Screen light', icon: '☀', color: '#9e9e9e', open: function () { app('', '<div class="app-light"></div>', null, 'light'); } },
  };

  // In the Home app (android/app) the real websites open in a window on top of the hub, also while the tablet is pinned.
  // Chrome on a big tablet calls itself a Linux computer: the hub's own address with a touch screen is the tablet all the same.
  var android = /Android/i.test(navigator.userAgent) || (onTablet() && navigator.maxTouchPoints > 0 && /Linux/i.test(navigator.userAgent));
  var SITES = {
    youtube: ['YouTube', android ? 'https://m.youtube.com/' : 'https://www.youtube.com/'], spotify: ['Spotify', 'https://open.spotify.com/'], gemini: ['Gemini', 'https://gemini.google.com/'], google: ['Google', 'https://www.google.com/'],
    maps: ['Maps', 'https://www.google.com/maps'], metservice: ['MetService', 'https://www.metservice.com/'], netflix: ['Netflix', 'https://www.netflix.com/'],
    family: ['Family map', 'https://www.google.com/maps'],
  };
  // The installed app itself, opened by the Home app (or its Play Store page). False: this isn't the Home app, or an older one.
  // Spotify's and Netflix's websites won't play in a page on a tablet and Gemini needs the microphone, so for those it is always the app.
  function realApp(id, play) {
    var pkg = PACKAGES[id], how; if (!/^(spotify|netflix|gemini)$/.test(id)) return false;
    try { if (!window.HubApp || !window.HubApp.openApp) return false; how = window.HubApp.openApp(pkg, play || ''); } catch (e) { return false; }
    close();
    var name = SITES[id][0];
    if (how === 'missing' && window.HubUI) window.HubUI.toast(name + ' isn\'t on this tablet yet. Tap Install in the Play Store.');
    if (how === 'pinned') app(name, '<div class="app-center offer"><h2>The tablet is pinned</h2><p>Android opens no other app while it is. Unpin it, then open ' + esc(name) + ' again.</p><p class="sub">With the hub as this tablet\'s home screen you don\'t need to pin it: the Home button always comes back here. Settings → More → Home app.</p></div>');
    return true;
  }
  function homeApp() { try { return !!(window.HubApp && window.HubApp.openSite); } catch (e) { return false; } }
  function site(id, url, play) {
    if (!SITES[id]) return false;
    if (!homeApp()) {
      if (android) return false;
      // A computer: the real site in its own window over the hub. Blocked (or not asked for by a click)? The hub's own page.
      var w = Math.min(1200, screen.availWidth - 80), h = Math.min(800, screen.availHeight - 80);
      var win = window.open(url || SITES[id][1], 'hub_' + id, 'popup,width=' + w + ',height=' + h + ',left=' + Math.round((screen.availWidth - w) / 2) + ',top=' + Math.round((screen.availHeight - h) / 2));
      if (win) { close(); win.focus(); }
      return !!win;
    }
    close();
    if (window.HubHand) HubHand.covered(); // its window goes over the hub
    window.HubApp.openSite(id, SITES[id][0], url || SITES[id][1], !!play);
    return true;
  }
  // Where everyone is: Google Maps' own location sharing, so the phones need nothing from us. It opens in the Maps app:
  // Google refuses to sign anyone in on a page inside another app. A computer gets the website. The first time it says what to set up.
  function familyMap(help) {
    close();
    var go = function () {
      if (!android) { if (!site('family')) nativeLaunch('family'); return; }
      if (onTablet() && !homeApp()) return nativeLaunch('family');
      window.top.location.href = 'intent://' + LINKS.family + '#Intent;scheme=https;package=' + PACKAGES.family + ';end';
      if (onTablet()) mapsMissing();
    };
    var seen = false; try { seen = localStorage.getItem('hubFamily') === '1'; } catch (e) {}
    if (seen && !help) return go();
    app('Family map', '<div class="app-center offer"><h2>See where everyone is</h2><p>Google Maps does the tracking, so it is the same live map you get on your phone.</p>' +
      '<ol><li>On each phone: open <b>Google Maps</b>, tap the picture at the top right, then <b>Location sharing</b> → <b>Share location</b>. Choose <b>Until you turn this off</b>, and share with the Google account that is on this tablet.</li>' +
      '<li>If the phone asks, allow location <b>Always</b> (iPhone) or <b>All the time</b> (Android).</li><li>Here: tap <b>Open the map</b>. In Google Maps, tap the picture at the top right (sign in there if it asks), then <b>Location sharing</b>.</li></ol>' +
      '<p class="sub">A phone that uses the same Google account as this tablet doesn\'t show up here: that would be sharing with itself. Anyone using this screen can see the map.</p><div class="offer-btns"><button class="btn primary big" id="famGo">Open the map</button></div></div>', function (body) {
      body.querySelector('#famGo').onclick = function () { try { localStorage.setItem('hubFamily', '1'); } catch (e) {} closeApp(); go(); };
    });
  }
  // The tags on the bikes and scooters: only Google's own Find Hub app can show where they are, so this opens it. Press and hold the tile to call it something else.
  // In the Home app a tap may open any app straight away, by the name of its first screen (Find Hub has had two); the hub starting it from behind is what Android may refuse.
  // Once the hub knows where the tag has been, it's the hub's own map with a line of it (bike.js).
  function bikeTags() {
    close(); if (!window.HubBike) return findHub();
    fetch('/api/bike/trail?from=0&to=0').then(function (r) { return r.json(); }).then(function (r) { if (!r.last) return findHub(); app(bikeName(), '', function (body) { cleanup = window.HubBike.mount(body, bikeName()); }, 'bike'); }, findHub);
  }
  function findHub() {
    close(); if (!android || (onTablet() && !homeApp())) return nativeLaunch('bikes');
    if (!homeApp()) { window.top.location.href = intentUrl('bikes'); return; }
    var names = ['.MainActivity', '.activities.MainActivity'], go = function () {
      if (document.hidden || !document.hasFocus() || view.className !== 'app-view hidden') return;
      var n = names.shift(); if (!n) return nativeLaunch('bikes');
      window.top.location.href = 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;launchFlags=0x10000000;component=' + PACKAGES.bikes + '/' + PACKAGES.bikes + n + ';end';
      setTimeout(go, 1500);
    };
    go();
  }
  function bikeName() { var U = window.HubUI; return (U && U.state && U.state.settings && U.state.settings.bikeName) || 'Kids\' bikes'; }
  function bikeRename() {
    close();
    app('Name this button', '<div class="app-center offer"><p>What should it be called?</p><p><input id="bikeIn" maxlength="24" autocomplete="off" value="' + esc(bikeName()) + '"></p><div class="offer-btns"><button class="btn primary big" id="bikeSave">Save</button></div></div>', function (body) {
      body.querySelector('#bikeSave').onclick = function () {
        var v = body.querySelector('#bikeIn').value.trim(); if (!v) return;
        fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bikeName: v }) }).then(function (r) { if (!r.ok) throw new Error('no'); if (window.HubUI) window.HubUI.state.settings.bikeName = v; closeApp(); open(); })
          .catch(function () { if (window.HubUI) window.HubUI.toast('That wasn\'t saved. Try again.', true); });
      };
    });
  }
  // Still looking at the hub a moment later: the full Maps app isn't there, or Android is holding on to this screen.
  function mapsMissing() {
    setTimeout(function () {
      if (document.hidden || !document.hasFocus() || view.className !== 'app-view hidden') return;
      app('Family map', '<div class="app-center offer"><h2>Google Maps didn\'t open</h2><p>The family map needs the full <b>Google Maps</b> app on this tablet (Maps Go can\'t show people). If the tablet is pinned, unpin it first.</p>' +
        '<div class="offer-btns"><button class="btn primary big" id="famGet">Get Google Maps</button></div></div>', function (body) {
        body.querySelector('#famGet').onclick = function () { closeApp(); window.top.location.href = 'intent://details?id=' + PACKAGES.family + '#Intent;scheme=market;package=com.android.vending;end'; };
      });
    }, 2500);
  }
  function onTablet() { return /^(localhost|127\.0\.0\.1)$/.test(location.hostname); }
  window.addEventListener('load', function () {
    if (!onTablet()) return;
    fetch('/api/media/windows', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: homeApp() }) }).catch(function () {});
    try {
      if (!homeApp()) {
        var mine = {}; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^hub/.test(k) && k !== 'hubFs') mine[k] = localStorage.getItem(k); }
        fetch('/api/screen-choices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: mine }) }).catch(function () {});
      } else if (!localStorage.getItem('hubMoved')) {
        fetch('/api/screen-choices').then(function (r) { return r.json(); }).then(function (j) {
          var c = j.choices || {}, n = Object.keys(c); n.forEach(function (k) { localStorage.setItem(k, c[k]); });
          localStorage.setItem('hubMoved', '1'); if (n.length) location.reload();
        }).catch(function () {});
      }
    } catch (e) { /* storage off */ }
    if (homeApp()) setTimeout(function () { (window.HubApp.openApp ? ['youtube'] : ['youtube', 'spotify']).forEach(function (id) { window.HubApp.preloadSite(id, SITES[id][1]); }); }, 12000); // ready before the first tap
  });
  // Android may not let the hub open its installer: the same file through Chrome.
  // Inside the Home app an ordinary link opens in the hub's own window, which can't download: this one starts Chrome itself.
  var FILE = 'github.com/jessupsjoineryrepairs-ops/tablet-hub/releases/download/phone-app/hub-tablet.apk';
  var APK = '<br><b>Nothing opened?</b> <a ' + (homeApp() ? 'href="intent://' + FILE + '#Intent;scheme=https;action=android.intent.action.VIEW;package=com.android.chrome;end"' : 'href="https://' + FILE + '" target="_blank" rel="noopener"') +
    ' style="color:inherit;font-weight:700">Download it in Chrome instead</a>, then tap Open when it has finished.';
  // Still in Chrome on the tablet: a one-off install brings the real thing.
  function offerApp(id, simple) {
    app(SITES[id][0], '<div class="app-center offer"><h2>Get the real ' + SITES[id][0] + ' here</h2><p>While the tablet is pinned to the hub, Android won\'t open other apps. The hub\'s own Home app gets round that: it becomes the tablet\'s home screen, so you don\'t need to pin it. Apps open with one tap, and the Home button always comes back to the hub. You only install it once.</p>' +
      '<ol><li>Unpin the hub first, so Android can show its installer.</li><li>Tap <b>Install the Home app</b>, then <b>Install</b>. It comes from your hub\'s own download page, not the Play Store, so Android may ask you to allow it first.</li><li>Open the new app called <b>Home</b>, go to <b>Settings → More → Home app</b> and tap <b>Make it the home screen</b>.</li></ol>' +
      '<p id="offerSay" class="sub"></p><div class="offer-btns"><button class="btn primary big" id="offerGo">Install the Home app</button><button class="btn big" id="offerNo">Not now</button></div></div>', function (body) {
      var say = body.querySelector('#offerSay'), go = body.querySelector('#offerGo');
      var ask = function (m) { return fetch('/api/hubapp/install', m === 'POST' ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}).then(function (r) { return r.json(); }); };
      go.onclick = function () {
        go.disabled = true;
        var left = 60, step = function (r) { say.innerHTML = esc(r.message || '') + (r.state === 'working' ? '' : ' ' + APK); if (r.state === 'working' && --left > 0) setTimeout(function () { ask().then(step, bad); }, 1500); else go.disabled = false; };
        var bad = function () { say.textContent = 'The hub did not answer. Try again in a minute.'; go.disabled = false; };
        ask('POST').then(step, bad);
      };
      body.querySelector('#offerNo').onclick = function () { closeApp(); simple(); };
    });
  }

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function hubPage(name) {
    var U = window.HubUI;
    if (!U || !U.go || !document.getElementById('pg-' + name)) return false;
    try { U.go(name); return true; } catch (e) { return false; }
  }

  // Open the real Android app, not a web page. Order: the kiosk browser's own launcher, then the hub (which starts the app
  // from Termux), then an Android link that opens the app or its Play Store page. Only a computer's browser gets the website.
  var PLAY = function (pkg) { return 'https://play.google.com/store/apps/details?id=' + pkg; };
  var LINKS = { maps: 'www.google.com/maps', youtube: 'www.youtube.com', spotify: 'open.spotify.com', gemini: 'gemini.google.com', netflix: 'www.netflix.com', google: 'www.google.com', metservice: 'www.metservice.com', family: 'www.google.com/maps', bikes: 'www.google.com/android/find' };
  function intentUrl(id) {
    var pkg = PACKAGES[id];
    return 'intent://' + LINKS[id] + '#Intent;scheme=https;package=' + pkg + ';S.browser_fallback_url=' + encodeURIComponent(PLAY(pkg)) + ';end';
  }
  // Tiles whose website allows it open inside the hub, with a Back button to Home; the rest start the real app.
  // (YouTube, Netflix and Spotify forbid being framed, so they can only be the real apps.)
  var SITE_ID = { youtube: 1, spotify: 1, google: 1, maps: 1, metservice: 1, netflix: 1 };
  var known = {}; // asked ahead of time, so a tap opens at once
  function launch(id) {
    close();
    if (site(id)) return;
    if (known[id]) return known[id].frame ? frame(BUILTIN[id].title, known[id].url) : nativeLaunch(id);
    if (!SITE_ID[id] || !android) return nativeLaunch(id);
    fetch('/api/app/frameable?id=' + encodeURIComponent(id)).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.frame) return frame(BUILTIN[id].title, j.url);
      nativeLaunch(id);
    }).catch(function () { nativeLaunch(id); });
  }
  function ahead() {
    if (!android) return;
    ['metservice'].forEach(function (id) { fetch('/api/app/frameable?id=' + id).then(function (r) { return r.json(); }).then(function (j) { if (j && j.ok) known[id] = j; }).catch(function () {}); });
    if (document.querySelector('link[rel=preconnect]')) return;
    ['https://www.google.com', 'https://maps.google.com', 'https://www.youtube.com', 'https://i.ytimg.com'].forEach(function (u) { var l = el('link'); l.rel = 'preconnect'; l.href = u; document.head.appendChild(l); });
  }
  window.addEventListener('load', function () { setTimeout(ahead, 4000); setInterval(ahead, 3600000); });
  function frame(title, url) {
    app(title, '<iframe class="app-frame" src="' + esc(url) + '" allow="geolocation; fullscreen; autoplay" referrerpolicy="no-referrer"></iframe>', null, 'web');
    var bar = view.querySelector('.app-bar');
    if (bar) bar.querySelector('.app-close').textContent = '✕ Close';
  }
  // Google Maps inside the hub: Google's embeddable map with a search box.
  function mapsInHub() {
    close();
    if (site('maps')) return;
    var q = (function () { try { return localStorage.getItem('hubMapsQ') || ''; } catch (e) { return ''; } })() || 'New Zealand';
    var src = function (x) { return 'https://maps.google.com/maps?output=embed&q=' + encodeURIComponent(x); };
    app('Maps', '<div class="maps-bar"><input id="mapsQ" placeholder="Search a place or address" value="' + esc(q) + '" enterkeyhint="search" autocomplete="off">' +
      '<button class="btn" data-maps-go>Show</button><button class="btn" data-maps-app>Directions in the Maps app</button></div>' +
      '<iframe class="app-frame maps-frame" id="mapsFrame" src="' + esc(src(q)) + '" allow="geolocation; fullscreen" referrerpolicy="no-referrer-when-downgrade"></iframe>', function () {
      var go = function () { var v = document.getElementById('mapsQ').value.trim(); if (!v) return; try { localStorage.setItem('hubMapsQ', v); } catch (e) {} document.getElementById('mapsFrame').src = src(v); };
      view.querySelector('[data-maps-go]').onclick = go;
      document.getElementById('mapsQ').onkeydown = function (e) { if (e.key === 'Enter') go(); };
      view.querySelector('[data-maps-app]').onclick = function () { nativeLaunch('maps'); };
    }, 'web');
    var bar = view.querySelector('.app-bar');
    if (bar) bar.querySelector('.app-close').textContent = '✕ Close';
  }
  // Not installed: its Play Store page, opened by the hub itself. (A page opened from here, after asking the hub, counts as a pop-up and Chrome blocks it.)
  function toStore(id, pkg) {
    var name = BUILTIN[id] ? BUILTIN[id].app || BUILTIN[id].title : 'That app', link = 'intent://details?id=' + pkg + '#Intent;scheme=market;package=com.android.vending;end', say = function () { if (window.HubUI) window.HubUI.toast(id === 'bikes' ? 'The hub couldn\'t open ' + name + ' by itself. Tap Open in the Play Store.' : name + ' isn\'t on this tablet yet. Tap Install in the Play Store.'); };
    fetch('/api/app/launch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id, store: true }) }).then(function (r) { return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error('no'); say(); sureItOpened(id, link); }).catch(function () { window.top.location.href = link; });
  }
  // Android can refuse without a word to let the hub open an app. Still looking at the hub a moment later? Then one tap that opens it from here.
  function sureItOpened(id, link) {
    setTimeout(function () {
      if (document.hidden || !window.top.document.hasFocus() || view.className !== 'app-view hidden') return;
      var name = BUILTIN[id] ? BUILTIN[id].app || BUILTIN[id].title : 'the app';
      app(name, '<div class="app-center offer"><h2>Open ' + esc(name) + '</h2><p>Android didn\'t let the hub open it by itself.</p><div class="offer-btns"><button class="btn primary big" id="openIt">Open ' + esc(name) + '</button></div>' + (homeApp() ? '' : '<p class="sub">To have it open with one tap from now on: the tablet\'s Settings → Apps → Termux → Display over other apps → Allow.</p>') + '</div>', function (body) {
        body.querySelector('#openIt').onclick = function () { closeApp(); window.top.location.href = link; };
      });
      var gone = function () { if (!document.hidden) return; document.removeEventListener('visibilitychange', gone); if (document.getElementById('openIt')) closeApp(); }; // it was only slow
      document.addEventListener('visibilitychange', gone);
    }, 3000);
  }
  function nativeLaunch(id) {
    if (realApp(id) || site(id)) return;
    var pkg = PACKAGES[id];
    try { if (window.fully && window.fully.startApplication && pkg) return window.fully.startApplication(pkg); } catch (e) {}
    if (!android) return window.open(HOME_DEFAULT_URL[id], '_blank');
    // Ask the hub to start it (the hub retries once itself). Only if the hub can't be reached at all do we fall back to an
    // Android link, because a failed link makes Android drop back to the home screen.
    function ask(tries) {
      fetch('/api/app/launch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id }) })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j.ok) return sureItOpened(id, intentUrl(id));
          // Android won't open another app while the hub is pinned: use the hub's own version, which closes back to the hub.
          if (j.reason === 'pinned' && id === 'spotify') return offerApp('spotify', function () { hubPage('music'); });
          if (j.reason === 'pinned' && id === 'family') return offerApp('family', function () {});
          if (j.reason === 'pinned' && id === 'youtube' && hubPage('youtube')) return;
          if (j.reason === 'pinned' && id === 'google') return frame('Google', 'https://www.google.com/webhp?igu=1');
          if (j.reason === 'pinned') return window.HubUI && window.HubUI.toast('The hub is pinned to the screen. Unpin it first, then other apps can open.', true);
          if (j.reason === 'notinstalled') return toStore(id, pkg);
          if (j.reason === 'failed' && tries > 0) return setTimeout(function () { ask(tries - 1); }, 500);
          window.top.location.href = intentUrl(id);
        })
        .catch(function () { if (tries > 0) setTimeout(function () { ask(tries - 1); }, 500); else window.top.location.href = intentUrl(id); });
    }
    ask(1);
  }

  // ---------- Drawer ----------
  var drawer = el('div', 'drawer hidden');
  drawer.innerHTML = '<div class="drawer-back" data-drawer-close></div><div class="drawer-card"><div class="drawer-pull" data-drawer-close></div><div class="drawer-grid" id="drawerGrid"></div></div>';
  var grip = el('div', 'drawer-grip');
  grip.setAttribute('aria-label', 'Apps');
  grip.innerHTML = '<i></i>';
  var view = el('div', 'app-view hidden');
  document.body.appendChild(drawer); document.body.appendChild(grip); document.body.appendChild(view);

  function tiles() {
    var ids = order.slice();
    Object.keys(registry).forEach(function (k) { if (ids.indexOf(k) < 0) ids.push(k); });
    return ids.map(function (id) { var t = registry[id] || BUILTIN[id]; return t ? { id: id, t: t } : null; }).filter(Boolean);
  }
  function open() {
    $grid().innerHTML = tiles().map(function (x) {
      return '<button class="drawer-tile" data-app="' + esc(x.id) + '"><span class="ico" style="background:' + esc(x.t.color || '#2b86cf') + '">' + esc(x.t.icon || '•') + (x.t.logo ? '<img src="' + esc(x.t.logo) + '" alt="">' : '') + '</span><span>' + esc(x.id === 'bikes' ? bikeName() : x.t.title) + '</span></button>';
    }).join('');
    var g = $grid(), n = Array.prototype.filter.call(g.children, function (x) { return getComputedStyle(x).display !== 'none'; }).length;
    g.style.setProperty('--cols', Math.max(5, Math.ceil(n / 2))); // always two rows on a tablet, however many apps there are (style.css)
    drawer.className = 'drawer';
  }
  function close() { drawer.className = 'drawer hidden'; }
  function $grid() { return document.getElementById('drawerGrid'); }
  // The service's real icon replaces the plain symbol once it has loaded; if it can't be fetched the symbol stays.
  drawer.addEventListener('load', function (e) {
    var img = e.target;
    if (img.tagName !== 'IMG' || !img.parentNode) return;
    img.parentNode.classList.add('real');
    img.parentNode.style.background = 'transparent';
    img.parentNode.firstChild.nodeType === 3 && (img.parentNode.firstChild.nodeValue = '');
  }, true);
  drawer.addEventListener('error', function (e) { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  drawer.addEventListener('click', function (e) {
    if (e.target.closest('[data-drawer-close]')) return close();
    var b = e.target.closest('[data-app]');
    if (!b) return;
    run(b.getAttribute('data-app'));
  });
  drawer.addEventListener('contextmenu', function (e) { var b = e.target.closest('[data-app]'); if (!b) return; e.preventDefault(); if (b.getAttribute('data-app') === 'bikes') bikeRename(); });
  function run(id) { var t = registry[id] || BUILTIN[id]; close(); if (t && t.open) t.open(); return !!t; }

  // Swipe up opens it: from the handle on any page, or on a big screen from anywhere on a Home screen that has nothing to scroll (but not from the bottom 60px,
  // which is left to Android's own swipe for leaving or unpinning the hub).
  function overlaysOpen() {
    return ['lights', 'cPop', 'wPop'].some(function (id) { var e = document.getElementById(id); return e && !e.classList.contains('hidden'); }) || ['sheet', 'settings', 'chat', 'pinPad'].some(function (id) { var e = document.getElementById(id); return e && e.className.indexOf('hidden') < 0 && /sheet/.test(e.className); }) ||
      !view.classList.contains('hidden') || !document.getElementById('menu').classList.contains('hidden');
  }
  // On a phone, or when the Home screen is longer than the screen, a swipe up is for scrolling.
  function scrolls() { var g = document.querySelector('.home-grid'); return window.innerWidth <= 900 || (g && g.scrollHeight > g.clientHeight + 4); }
  var start = null;
  function begin(e) {
    if (e.touches.length !== 1 || !drawer.classList.contains('hidden')) { start = null; return; }
    var t = e.touches[0], H = window.innerHeight, tgt = e.target;
    var onHandle = tgt.closest && tgt.closest('.drawer-grip');
    var home = document.body.classList.contains('on-home') && tgt.closest && tgt.closest('#pg-home') && // (a swipe in anything on top of the page is for scrolling that)
      !scrolls() && t.clientY < H - 60 && t.clientX > 28 &&
      !(tgt.closest && tgt.closest('input, textarea, select, .timer-dock')) && !overlaysOpen();
    start = onHandle || home ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
  }
  document.addEventListener('touchstart', begin, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!start) return;
    var t = e.touches[0], dx = t.clientX - start.x, dy = t.clientY - start.y;
    if (dy < -80 && Math.abs(dx) < -dy * 0.6) { start = null; open(); }
  }, { passive: true });
  grip.addEventListener('click', open);
  // Swipe down on the open drawer to close it.
  var down = null;
  drawer.addEventListener('touchstart', function (e) { down = e.touches[0].clientY; }, { passive: true });
  drawer.addEventListener('touchend', function (e) { if (down != null && e.changedTouches[0].clientY - down > 70) close(); down = null; }, { passive: true });

  // From a computer: Escape closes the drawer or the tool that's open.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!drawer.classList.contains('hidden')) close(); else if (!view.classList.contains('hidden')) closeApp();
  });

  // ---------- Tools (full-screen, with a Back button) ----------
  var cleanup = null;
  function app(title, body, init, kind) {
    view.className = 'app-view' + (kind ? ' ' + kind : '');
    view.innerHTML = '<div class="app-bar">' + (kind ? '' : '<b>' + esc(title) + '</b>') + '<button class="app-close" data-app-close aria-label="Back">✕ Close</button></div><div class="app-body">' + body + '</div>';
    if (init) init(view.querySelector('.app-body'));
  }
  function closeApp() { if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; } var empty = function () { view.innerHTML = ''; }; if (window.HubAway) HubAway.after(view, empty); else empty(); view.className = 'app-view hidden'; }
  view.addEventListener('click', function (e) { if (e.target.closest('[data-app-close]')) closeApp(); });

  // Calculator
  function calcHtml() {
    var keys = ['C', '±', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '⌫', '='];
    return '<div class="calc"><div class="calc-out" id="calcOut">0</div><div class="calc-keys">' + keys.map(function (k) { return '<button data-k="' + k + '" class="' + (/[÷×−+=]/.test(k) ? 'op' : /[C±%]/.test(k) ? 'fn' : '') + (k === '⌫' ? '" aria-label="Take the last one back"><svg viewBox="0 0 24 24"><path d="M20 12H5"/><path d="M11 6l-6 6 6 6"/></svg>' : '">' + k) + '</button>'; }).join('') + '</div></div>';
  }
  function calcInit(body) {
    var cur = '0', acc = null, op = null, fresh = false;
    var out = body.querySelector('#calcOut');
    function show() { out.textContent = cur.length > 14 ? String(Number(cur).toPrecision(10)) : cur; }
    function num(s) { return Number(s); }
    function apply(a, b, o) { return o === '+' ? a + b : o === '−' ? a - b : o === '×' ? a * b : o === '÷' ? (b === 0 ? NaN : a / b) : b; }
    function fmt(n) { return isFinite(n) ? String(Math.round(n * 1e10) / 1e10) : 'Error'; }
    body.querySelector('.calc-keys').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return; var k = b.getAttribute('data-k');
      if (/^\d$/.test(k)) { cur = (fresh || cur === '0' || cur === 'Error') ? k : cur + k; fresh = false; }
      else if (k === '.') { if (fresh) { cur = '0.'; fresh = false; } else if (cur.indexOf('.') < 0) cur += '.'; }
      else if (k === 'C') { cur = '0'; acc = null; op = null; fresh = false; }
      else if (k === '⌫') { cur = cur.length > 1 && cur !== 'Error' ? cur.slice(0, -1) : '0'; }
      else if (k === '±') { if (cur !== '0' && cur !== 'Error') cur = cur[0] === '-' ? cur.slice(1) : '-' + cur; }
      else if (k === '%') { cur = fmt(num(cur) / 100); }
      else if (k === '=') { if (op != null && acc != null) { cur = fmt(apply(acc, num(cur), op)); acc = null; op = null; fresh = true; } }
      else { // + − × ÷
        if (op != null && acc != null && !fresh) { cur = fmt(apply(acc, num(cur), op)); }
        acc = num(cur); op = k; fresh = true;
      }
      show();
    });
  }

  // Timer: quick lengths, using the hub's own timers so they show on every screen and ring at the end
  function timerHtml() {
    return '<div class="app-center"><div class="sub">Tap a length. It counts down on the hub\'s home screen and rings when done.</div><div class="quick-grid tm-grid">' +
      [1, 2, 3, 5, 10, 15, 20, 30, 45, 60].map(function (m) { return '<button data-min="' + m + '"><b>' + (m === 60 ? 1 : m) + '</b><small>' + (m === 60 ? 'hour' : 'min') + '</small></button>'; }).join('') +
      '</div><div id="timerSaid" class="sub"></div></div>';
  }
  function timerInit(body) {
    view.classList.add('neon', 'tm-app'); view.insertAdjacentHTML('afterbegin', window.HubUI.menuFx());
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-min]'); if (!b) return;
      var m = Number(b.getAttribute('data-min'));
      fetch('/api/voice/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'set a ' + (m === 60 ? '1 hour' : m + ' minute') + ' timer', source: 'drawer' }) })
        .then(function (r) { return r.json(); }).then(function (j) { body.querySelector('#timerSaid').textContent = j.reply || 'Timer set.'; setTimeout(closeApp, 900); })
        .catch(function () { body.querySelector('#timerSaid').textContent = 'Couldn\'t reach the hub.'; });
    });
  }

  // Notes: one page, the same on the phone and the tablet (kept on the hub)
  function notesHtml() { return '<textarea class="notes" id="notesBox" placeholder="Type a note… it saves by itself and shows on your phone and tablet"></textarea>'; }
  var noteBox = null;
  window.addEventListener('load', function () {
    if (window.HubUI) window.HubUI.on('settings', function (s) { // written on the other screen
      if (noteBox && document.body.contains(noteBox.el) && !noteBox.busy() && noteBox.el.value !== (s.settings.padNote || '')) noteBox.el.value = s.settings.padNote || '';
    });
  });
  function notesInit(body) {
    var box = body.querySelector('#notesBox');
    var saveT = null, H = window.HubUI, old = '';
    function save() { clearTimeout(saveT); saveT = null; return H.api('POST', '/api/settings', { padNote: box.value }); }
    box.value = H.state.settings.padNote || '';
    // What was written here before notes were shared is added to the page, once.
    try { old = localStorage.getItem('hubNotes') || ''; } catch (e) {}
    if (old.trim() && box.value.indexOf(old) < 0) box.value += (box.value ? '\n\n' : '') + old;
    if (old) save().then(function () { try { localStorage.removeItem('hubNotes'); } catch (e) {} }, function () {});
    box.addEventListener('input', function () { clearTimeout(saveT); saveT = setTimeout(function () { save().catch(function (e) { H.toast(e.message, true); }); }, 500); });
    noteBox = { el: box, busy: function () { return !!saveT; } };
  }

  // Unit converter
  var UNITS = {
    Length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, inch: 0.0254, foot: 0.3048, yard: 0.9144, mile: 1609.344 },
    Weight: { kg: 1, g: 0.001, mg: 1e-6, lb: 0.45359237, oz: 0.028349523 },
    Volume: { litre: 1, ml: 0.001, 'cup (US)': 0.2365882, 'tbsp (US)': 0.0147868, 'tsp (US)': 0.0049289, 'gallon (US)': 3.785411784, 'pint (UK)': 0.56826125 },
    Temperature: { '°C': 1, '°F': 1, K: 1 },
  };
  function convHtml() {
    return '<div class="conv"><select id="cvKind">' + Object.keys(UNITS).map(function (k) { return '<option>' + k + '</option>'; }).join('') + '</select>' +
      '<div class="conv-row"><input id="cvA" type="number" inputmode="decimal" value="1"><select id="cvFrom"></select></div>' +
      '<div class="conv-eq">=</div><div class="conv-row"><input id="cvB" readonly><select id="cvTo"></select></div></div>';
  }
  function convInit(body) {
    var kind = body.querySelector('#cvKind'), a = body.querySelector('#cvA'), b = body.querySelector('#cvB'), f = body.querySelector('#cvFrom'), t = body.querySelector('#cvTo');
    function fill() {
      var names = Object.keys(UNITS[kind.value]);
      f.innerHTML = t.innerHTML = names.map(function (n) { return '<option>' + n + '</option>'; }).join('');
      t.selectedIndex = Math.min(1, names.length - 1); calc();
    }
    function toC(v, u) { return u === '°F' ? (v - 32) * 5 / 9 : u === 'K' ? v - 273.15 : v; }
    function fromC(c, u) { return u === '°F' ? c * 9 / 5 + 32 : u === 'K' ? c + 273.15 : c; }
    function calc() {
      var v = parseFloat(a.value), r;
      if (isNaN(v)) { b.value = ''; return; }
      if (kind.value === 'Temperature') r = fromC(toC(v, f.value), t.value);
      else r = v * UNITS[kind.value][f.value] / UNITS[kind.value][t.value];
      b.value = String(Math.round(r * 1e6) / 1e6);
    }
    kind.addEventListener('change', fill); [a, f, t].forEach(function (x) { x.addEventListener('input', calc); x.addEventListener('change', calc); });
    fill();
  }

  // Big clock
  function clockHtml() { return '<div class="big-clock"><div id="bcTime"></div><div id="bcDate"></div></div>'; }
  function clockInit(body) {
    var tt = body.querySelector('#bcTime'), dd = body.querySelector('#bcDate'), now = null;
    function tick() { var d = new Date(); var t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); if (t !== now) { now = t; tt.innerHTML = esc(t).replace(/\s*([ap]\.?m\.?)$/i, '<small>$1</small>'); } dd.textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }); }
    tick(); var iv = setInterval(tick, 1000); cleanup = function () { clearInterval(iv); };
  }

  window.HubApps = {
    register: function (id, tile) { registry[id] = tile; },
    open: open, run: run, familyMap: familyMap, close: close, site: site, real: realApp, apkLink: APK, homeApp: homeApp, native: nativeLaunch, tile: function (id) { return BUILTIN[id]; },
  };
})();
