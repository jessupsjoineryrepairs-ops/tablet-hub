/* Music (Spotify) and YouTube tabs, the now-playing card on the Home page, and Settings → Music.
   Talks to core/media.js on the hub. Uses the small HubUI bridge that app.js exposes. */
(function () {
  'use strict';
  var U = window.HubUI;
  if (!U) return;
  var $ = U.$, esc = U.esc, api = U.api;
  var M = { spotify: { configured: false, signedIn: false, now: null, devices: [] }, youtube: { current: null, results: [], query: '' } };
  var ytShown = null; // video id currently in the player, so a new search doesn't restart it

  function fmt(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function nowProgress(n) { return n ? Math.min(n.duration, n.progress + (n.playing ? Date.now() - n.at : 0)) : 0; }
  function call(path, body) { return api('POST', '/api/media/' + path, body || {}).catch(function (e) { U.toast(e.message, true); }); }
  function ctl(a) { return call('control', { action: a }).then(function (r) { if (r && r.reply === undefined && r.ok === false) return; }); }

  // ---------- Home: now-playing card ----------
  function renderNowCard() {
    var el = $('nowCard'), n = M.spotify.now, yt = M.youtube.current;
    if (!n && !yt) { el.className = 'card glass now-card hidden'; return; }
    el.className = 'card glass now-card';
    el.setAttribute('data-go', yt && !(n && n.playing) ? 'youtube' : 'music');
    if (yt && !(n && n.playing)) {
      el.innerHTML = '<div class="now-row"><div class="now-art yt"></div><div><h3>YouTube</h3><div class="now-title">' + esc(yt.title) + '</div><div class="now-sub">' + esc(yt.channel) + '</div></div></div>';
      return;
    }
    el.innerHTML = '<div class="now-row">' + (n.art ? '<img class="now-art" src="' + esc(n.art) + '" alt="">' : '<div class="now-art"></div>') +
      '<div class="now-text"><h3>' + (n.playing ? 'Now playing' : 'Paused') + '</h3><div class="now-title">' + esc(n.title) + '</div><div class="now-sub">' + esc(n.artist) + '</div></div></div>' +
      '<div class="now-bar"><i id="nowBarFill" style="width:' + (n.duration ? Math.round(nowProgress(n) / n.duration * 100) : 0) + '%"></i></div>';
  }

  // ---------- Music tab ----------
  function drawMusic() {
    var el = $('musicBody'), sp = M.spotify, n = sp.now;
    if (!sp.signedIn) {
      el.innerHTML = '<div class="page-head"><h2>Music</h2><button class="btn page-close" data-m-close="music">✕ Close</button></div><div class="card connect-card"><h2>Spotify</h2><p>Connect Spotify to say “Hey Nova, play …” and see what\'s playing here. It needs Spotify Premium.</p><p class="muted">While the hub is pinned, Android won\'t open the Spotify app itself. Connected, you can pick and play music right here instead.</p>' +
        '<button class="btn primary big" data-go-music-settings>Set up Spotify</button></div>';
      return;
    }
    var h = '<div class="page-head"><h2>Music</h2><span class="chip ok" style="margin-left:12px">' + esc(sp.account || 'Spotify') + '</span>' +
      '<span style="margin-left:auto"><button class="btn" data-m-settings>Settings</button></span><button class="btn page-close next" data-m-close="music">✕ Close</button></div>' +
      (sp.error ? '<div class="error">' + esc(sp.error) + '</div>' : '');
    if (n) {
      h += '<div class="card now-big">' + (n.art ? '<img class="now-art-big" src="' + esc(n.art) + '" alt="">' : '') + '<div class="now-big-text">' +
        '<div class="now-title big">' + esc(n.title) + '</div><div class="now-sub big">' + esc(n.artist) + '</div><div class="now-sub">' + esc(n.album) + '</div>' +
        '<div class="now-bar big"><i id="nowBigFill" style="width:' + (n.duration ? Math.round(nowProgress(n) / n.duration * 100) : 0) + '%"></i></div>' +
        '<div class="now-times"><span id="nowPos">' + fmt(nowProgress(n)) + '</span><span>' + fmt(n.duration) + '</span></div>' +
        '<div class="now-ctl"><button class="btn big" data-m-ctl="previous" aria-label="Previous">⏮</button><button class="btn primary big" data-m-ctl="' + (n.playing ? 'pause' : 'resume') + '" aria-label="Play or pause">' + (n.playing ? '⏸' : '▶') + '</button>' +
        '<button class="btn big" data-m-ctl="next" aria-label="Next">⏭</button><button class="btn big" data-m-ctl="quieter" aria-label="Quieter">🔉</button><button class="btn big" data-m-ctl="louder" aria-label="Louder">🔊</button></div>' +
        '</div></div>';
    } else h += '<div class="card"><div class="empty" style="padding:30px">Nothing is playing. Say “Hey Nova, play …” or search below.</div></div>';
    if (sp.devices && sp.devices.length > 1) {
      h += '<div class="card" style="margin-top:14px"><div class="sub" style="margin:0 0 8px">Play on</div><div class="row">' + sp.devices.map(function (d) {
        return '<button class="btn' + (d.active ? ' primary' : '') + '" data-m-dev="' + esc(d.id) + '">' + esc(d.name) + '</button>';
      }).join('') + '</div></div>';
    }
    h += '<div class="card" style="margin-top:14px"><div class="row"><input id="musicQ" class="search" placeholder="Song, artist or playlist…" autocomplete="off"><button class="btn primary" data-m-play>Play on Spotify</button></div></div>';
    el.innerHTML = h;
  }

  // ---------- YouTube tab ----------
  function drawYoutube() {
    var el = $('youtubeBody'), y = M.youtube, cur = y.current;
    if (cur && ytShown === cur.id && $('ytPlayer')) { drawYoutubeList(); return; }
    ytShown = cur ? cur.id : null;
    var q = $('ytQ') ? $('ytQ').value : (y.query || '');
    el.innerHTML = '<div class="page-head"><h2>YouTube</h2><button class="btn page-close" data-m-close="youtube">✕ Close</button></div>' +
      '<div class="card"><div class="row"><input id="ytQ" class="search" placeholder="Search YouTube…" autocomplete="off" value="' + esc(q) + '"><button class="btn primary" data-yt-search>Search</button></div></div>' +
      (cur ? '<div class="card yt-box" style="margin-top:14px"><div class="yt-frame"><iframe id="ytPlayer" src="https://www.youtube.com/embed/' + esc(cur.id) + '?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>' +
        '<div class="yt-meta"><b>' + esc(cur.title) + '</b><span class="muted"> ' + esc(cur.channel) + '</span>' +
        '<span style="margin-left:auto"><button class="btn" data-yt-stop>Stop video</button></span></div></div>' : '') +
      '<div id="ytList"></div>';
    drawYoutubeList();
  }
  function drawYoutubeList() {
    var l = $('ytList'); if (!l) return;
    var r = M.youtube.results || [];
    l.innerHTML = r.length ? '<div class="yt-grid">' + r.map(function (v) {
      return '<button class="yt-card" data-yt-id="' + esc(v.id) + '"><img src="' + esc(v.thumb) + '" alt=""><div class="yt-t">' + esc(v.title) + '</div><div class="yt-c">' + esc(v.channel) + (v.length ? ' · ' + esc(v.length) : '') + '</div></button>';
    }).join('') + '</div>' : (M.youtube.current ? '' : '<div class="empty" style="padding:30px">Search for a video, or say “Hey Nova, play … on YouTube”.</div>');
  }

  // ---------- Settings → Music ----------
  function settingsHtml() {
    var sp = M.spotify, red = sp.redirect || ('http://127.0.0.1:' + (location.port || 80) + '/oauth/spotify');
    var h = '<h3>Spotify</h3>';
    if (sp.signedIn) {
      h += '<div class="set-row"><div><b>Connected' + (sp.account ? ' as ' + esc(sp.account) : '') + '</b><div class="muted small">' + (sp.devices && sp.devices.length ? 'Plays on: ' + esc(sp.devices.map(function (d) { return d.name; }).join(', ')) : 'Open the Spotify app on this tablet once so it can be found.') + '</div></div><button class="btn danger" data-sp-out>Disconnect</button></div>';
    } else {
      h += '<div class="sub">Say “Hey Nova, play …” and the hub plays it in the Spotify app on this tablet. Needs <b>Spotify Premium</b>, the <b>Spotify app</b> installed and signed in on the tablet, and a free Spotify developer app (a one-off, about 5 minutes on a computer).</div>' +
        (sp.configured ? '<div class="set-row"><div><b>Client ID saved</b><div class="muted small">' + (U.onTablet() ? 'Now sign in to finish.' : 'Now open Settings → Music on the tablet and sign in there.') + '</div></div>' + (U.onTablet() ? '<button class="btn primary" data-sp-in>Sign in with Spotify</button>' : '') + '</div>' : '') +
        U.how('spsetup', 'Setup steps', '<ol><li>On a computer go to <b>developer.spotify.com/dashboard</b> and log in with your Spotify account. Create app: name "Home hub", any description.</li>' +
          '<li>Redirect URI: <b>' + esc(red) + '</b> (exactly this). Tick <b>Web API</b>, save.</li>' +
          '<li>Open the app\'s Settings and copy the <b>Client ID</b> (you don\'t need the secret). Paste it below.</li>' +
          '<li>On the tablet tap <b>Sign in with Spotify</b> and agree. Open the Spotify app once and sign in there too.</li></ol>', !sp.configured) +
        '<label class="block">Client ID<input id="spId" placeholder="32 letters and numbers" autocomplete="off" autocapitalize="off"></label>' +
        '<div class="row"><button class="btn primary" data-sp-save>Save</button></div>';
    }
    h += '<h3>YouTube</h3><div class="sub">Nothing to set up. Say “Hey Nova, play … on YouTube”, or use the YouTube tab.</div>';
    return h;
  }

  // ---------- Settings → Speakers ----------
  var APP_NAMES = { netflix: 'Netflix', youtube: 'YouTube', prime: 'Prime Video', disney: 'Disney+', spotify: 'Spotify' };
  function tvs() { return Object.keys(U.state.devices).map(function (k) { return U.state.devices[k]; }).filter(function (d) { return d.kind === 'tv' && !d.hidden && (d.caps || []).indexOf('apps') >= 0; }); }
  function speakersHtml() {
    var sp = M.spotify, h = '<h3>Bluetooth speaker</h3><div class="sub">Pair a speaker or headphones with the tablet, and everything the tablet plays (Spotify, YouTube, Netflix and Nova\'s voice) comes out of it. Android chooses the output by itself, so there is nothing to set here after pairing.</div>' +
      '<div class="row"><button class="btn primary big" data-an-settings="bluetooth">Pair or connect a speaker</button><button class="btn" data-an-settings="sound">Sound settings</button></div>' +
      U.how('btsteps', 'How to pair', '<ol><li>Put the speaker in pairing mode (usually hold its Bluetooth button until it flashes).</li><li>Tap <b>Pair or connect a speaker</b>, then tap the speaker\'s name in the list.</li><li>Come back to the hub. Play something: it comes out of the speaker. To go back to the tablet\'s own speaker, switch Bluetooth off or tap the speaker\'s name again to disconnect.</li></ol>' +
        '<p class="muted small">If the button does nothing: in Android Settings → Apps → Termux → Display over other apps → allow, or open Settings → Bluetooth yourself.</p>', false);
    h += '<h3>Spotify speakers and TVs</h3>';
    if (!sp.signedIn) h += '<div class="sub">Connect Spotify in the Music tab of Settings first.</div>';
    else h += '<div class="sub">Speakers and TVs with Spotify built in or Chromecast built in show up here once you have opened Spotify on them. Say <b>"play Abba on the living room TV"</b>, or pick one under Play on in the Music tab.</div>' +
      (sp.devices && sp.devices.length ? sp.devices.map(function (d) { return '<div class="set-row"><div><b>' + esc(d.name) + '</b><div class="muted small">' + esc(d.type) + (d.active ? ' · playing' : '') + '</div></div><button class="btn" data-m-dev="' + esc(d.id) + '">Play here</button></div>'; }).join('') : '<div class="help">None found yet. Open Spotify on the speaker or TV, or on this tablet.</div>');
    var t = tvs();
    h += '<h3>TV apps</h3><div class="sub">The hub can open Netflix and other apps on a TV it controls, then you use the remote buttons in the TV\'s tile. <b>Netflix no longer lets phones and tablets cast to most TVs</b>, so it can\'t play from the tablet to the TV; opening it on the TV is the way. (YouTube still casts: use the cast icon inside the YouTube app.)</div>' +
      (t.length ? t.map(function (d) { return '<div class="set-row"><div><b>' + esc(d.name) + '</b></div><div class="row">' + (d.info.apps || []).map(function (k) { return '<button class="btn" data-tv-app="' + esc(d.id) + '|' + esc(k) + '">' + esc(APP_NAMES[k] || k) + '</button>'; }).join('') + '</div></div>'; }).join('')
        : '<div class="help">No Samsung or Roku TV found on your Wi-Fi yet.</div>');
    return h;
  }
  function openAndroid(path, body, fallback) {
    return api('POST', path, body).then(function (r) { return r; }, function (e) {
      if (fallback) { try { fallback(); return; } catch (x) {} }
      U.toast(e.message, true);
    });
  }
  function launchOnTablet(id) {
    var PK = { netflix: 'com.netflix.mediaclient', youtube: 'com.google.android.youtube', prime: 'com.amazon.avod.thirdpartyclient', disney: 'com.disney.disneyplus', spotify: 'com.spotify.music' };
    return api('POST', '/api/android/launch', { app: id }).then(function (r) {
      if (r && r.opened === 'store') U.toast(APP_NAMES[id] + ' isn\'t installed yet: tap Install in the Play Store.');
    }, function (e) {
      // Not running in Termux (or Android refused): ask the browser to open the app, or the Play Store if it's missing.
      try {
        if (window.fully && fully.startApplication) return fully.startApplication(PK[id]);
        location.href = 'intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=' + PK[id] + ';end';
      } catch (x) { U.toast(e.message, true); }
    });
  }
  // The Netflix tile opens the app on the tablet straight away. If a TV can open it too, a short bar offers that instead.
  function tileOpen(id) {
    launchOnTablet(id);
    var list = tvs().filter(function (d) { return (d.info.apps || []).indexOf(id) >= 0; });
    if (!list.length) return;
    var old = document.getElementById('tvAlt'); if (old) old.remove();
    var bar = document.createElement('div');
    bar.id = 'tvAlt'; bar.className = 'tv-alt';
    bar.innerHTML = '<span>' + esc(APP_NAMES[id]) + ' on the tablet</span>' + list.map(function (d) { return '<button class="btn" data-tv-alt="' + esc(d.id) + '">Play on ' + esc(d.name) + ' instead</button>'; }).join('');
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tv-alt]'); if (!b) return;
      bar.remove();
      api('POST', '/api/devices/' + encodeURIComponent(b.getAttribute('data-tv-alt')) + '/action', { action: 'app', value: id }).then(function () { U.toast('Opening ' + APP_NAMES[id] + ' on the TV…'); }, function (er) { U.toast(er.message, true); });
    });
    document.body.appendChild(bar);
    setTimeout(function () { if (bar.parentNode) bar.remove(); }, 8000);
  }
  window.addEventListener('load', function () {
    if (!window.HubApps) return;
    HubApps.register('netflix', { title: 'Netflix', icon: 'N', color: '#e50914', open: function () { HubApps.close(); tileOpen('netflix'); } });
    HubApps.register('speakers', { title: 'Speakers', icon: '🔊', color: '#607d8b', open: function () { HubApps.close(); document.getElementById('settingsBtn').click(); U.state.setTab = 'speakers'; U.renderSettings(); } });
  });

  // ---------- Wiring ----------
  U.addPage('music', 'Music', drawMusic);
  U.addPage('youtube', 'YouTube', drawYoutube);
  U.addSettingsTab('music', 'Music', settingsHtml);
  U.addSettingsTab('speakers', 'Speakers', speakersHtml);

  function apply(v) {
    var prevId = M.youtube.current && M.youtube.current.id;
    M = v;
    renderNowCard();
    var page = U.state.page;
    if (page === 'music' && !document.activeElement.matches('#musicQ')) drawMusic();
    if (page === 'youtube' && !(document.activeElement && document.activeElement.id === 'ytQ')) drawYoutube();
    if (page === 'youtube' && prevId !== (M.youtube.current && M.youtube.current.id)) drawYoutube();
    var s = $('settings');
    if (s.className === 'sheet' && (U.state.setTab === 'music' || U.state.setTab === 'speakers') && !U.settingsTyping()) U.renderSettings();
  }
  U.on('media', apply);
  U.on('mediaShow', function (m) { if (m && m.page) U.go(m.page); });
  U.on('hello', load);
  function load() { return fetch('/api/state').then(function (r) { return r.json(); }).then(function (s) { if (s.media) apply(s.media); }).catch(function () {}); }
  load();
  // Progress bars move on their own between updates.
  setInterval(function () {
    var n = M.spotify.now; if (!n || !n.playing || !n.duration) return;
    var pct = Math.round(nowProgress(n) / n.duration * 100) + '%', a = $('nowBarFill'), b = $('nowBigFill'), p = $('nowPos');
    if (a) a.style.width = pct; if (b) b.style.width = pct; if (p) p.textContent = fmt(nowProgress(n));
    if (nowProgress(n) >= n.duration) call('refresh');
  }, 1000);

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-m-ctl],[data-m-play],[data-yt-search],[data-yt-id],[data-yt-stop],[data-m-close],[data-m-settings],[data-go-music-settings],[data-sp-in],[data-sp-out],[data-sp-save],[data-m-dev],[data-an-settings],[data-tv-app]');
    if (!t) return;
    if (t.hasAttribute('data-m-dev')) return call('device', { id: t.getAttribute('data-m-dev') }).then(function (r) { if (r && r.name) U.toast('Playing on ' + r.name); });
    if (t.hasAttribute('data-an-settings')) return openAndroid('/api/android/settings', { panel: t.getAttribute('data-an-settings') }, function () { if (window.fully && fully.startIntent) return fully.startIntent('intent:#Intent;action=android.settings.BLUETOOTH_SETTINGS;end'); throw new Error('x'); });
    if (t.hasAttribute('data-tv-app')) { var tp = t.getAttribute('data-tv-app').split('|'); return api('POST', '/api/devices/' + encodeURIComponent(tp[0]) + '/action', { action: 'app', value: tp[1] }).then(function () { U.toast('Opening ' + (APP_NAMES[tp[1]] || tp[1]) + ' on the TV…'); }, function (er) { U.toast(er.message, true); }); }
    if (t.hasAttribute('data-m-ctl')) return ctl(t.getAttribute('data-m-ctl'));
    if (t.hasAttribute('data-m-play')) { var q = $('musicQ').value.trim(); if (q) call('play', { query: q, service: 'spotify' }).then(function () { U.toast('Starting…'); }); return; }
    if (t.hasAttribute('data-yt-search')) { var yq = $('ytQ').value.trim(); if (yq) call('youtube-search', { query: yq }); return; }
    if (t.hasAttribute('data-yt-id')) return call('youtube-play', { id: t.getAttribute('data-yt-id') });
    if (t.hasAttribute('data-yt-stop')) return call('control', { action: 'youtube-stop' });
    if (t.hasAttribute('data-m-close')) { if (t.getAttribute('data-m-close') === 'youtube' && M.youtube.current) call('control', { action: 'youtube-stop' }); return U.go('home'); } // music keeps playing
    if (t.hasAttribute('data-m-settings') || t.hasAttribute('data-go-music-settings')) { document.getElementById('settingsBtn').click(); U.state.setTab = 'music'; U.renderSettings(); return; }
    if (t.hasAttribute('data-sp-save')) return call('settings', { clientId: $('spId').value }).then(function () { U.toast('Saved.'); });
    if (t.hasAttribute('data-sp-out')) return call('signout');
    if (t.hasAttribute('data-sp-in')) {
      return api('POST', '/api/media/signin').then(function (r) {
        if (window.fully && fully.startUrlInBrowser) fully.startUrlInBrowser(r.url); else window.open(r.url, '_blank');
        U.toast('Finish signing in in the browser, then come back here.');
      }, function (er) { U.toast(er.message, true); });
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.keyCode !== 13) return;
    if (e.target.id === 'ytQ') { var b = document.querySelector('[data-yt-search]'); if (b) b.click(); }
    if (e.target.id === 'musicQ') { var p = document.querySelector('[data-m-play]'); if (p) p.click(); }
  });
})();
