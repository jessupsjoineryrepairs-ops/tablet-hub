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
      el.innerHTML = '<div class="page-head"><h2>Music</h2></div><div class="card connect-card"><h2>Spotify</h2><p>Connect Spotify to say “Hey Nova, play …” and see what\'s playing here. It needs Spotify Premium.</p>' +
        '<button class="btn primary big" data-go-music-settings>Set up Spotify</button></div>';
      return;
    }
    var h = '<div class="page-head"><h2>Music</h2><span class="chip ok" style="margin-left:12px">' + esc(sp.account || 'Spotify') + '</span>' +
      '<span style="margin-left:auto"><button class="btn" data-m-settings>Settings</button></span></div>' +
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
    h += '<div class="card" style="margin-top:14px"><div class="row"><input id="musicQ" class="search" placeholder="Song, artist or playlist…" autocomplete="off"><button class="btn primary" data-m-play>Play on Spotify</button></div></div>';
    el.innerHTML = h;
  }

  // ---------- YouTube tab ----------
  function drawYoutube() {
    var el = $('youtubeBody'), y = M.youtube, cur = y.current;
    if (cur && ytShown === cur.id && $('ytPlayer')) { drawYoutubeList(); return; }
    ytShown = cur ? cur.id : null;
    var q = $('ytQ') ? $('ytQ').value : (y.query || '');
    el.innerHTML = '<div class="page-head"><h2>YouTube</h2></div>' +
      '<div class="card"><div class="row"><input id="ytQ" class="search" placeholder="Search YouTube…" autocomplete="off" value="' + esc(q) + '"><button class="btn primary" data-yt-search>Search</button></div></div>' +
      (cur ? '<div class="card yt-box" style="margin-top:14px"><div class="yt-frame"><iframe id="ytPlayer" src="https://www.youtube.com/embed/' + esc(cur.id) + '?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>' +
        '<div class="yt-meta"><b>' + esc(cur.title) + '</b><span class="muted"> ' + esc(cur.channel) + '</span>' +
        '<span style="margin-left:auto"><button class="btn" data-yt-app="' + esc(cur.id) + '">Open in YouTube app</button> <button class="btn" data-yt-stop>Close</button></span></div></div>' : '') +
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

  // ---------- Wiring ----------
  U.addPage('music', 'Music', drawMusic);
  U.addPage('youtube', 'YouTube', drawYoutube);
  U.addSettingsTab('music', 'Music', settingsHtml);

  function apply(v) {
    var prevId = M.youtube.current && M.youtube.current.id;
    M = v;
    renderNowCard();
    var page = U.state.page;
    if (page === 'music' && !document.activeElement.matches('#musicQ')) drawMusic();
    if (page === 'youtube' && !(document.activeElement && document.activeElement.id === 'ytQ')) drawYoutube();
    if (page === 'youtube' && prevId !== (M.youtube.current && M.youtube.current.id)) drawYoutube();
    var s = $('settings');
    if (s.className === 'sheet' && U.state.setTab === 'music' && !U.settingsTyping()) U.renderSettings();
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
    var t = e.target.closest('[data-m-ctl],[data-m-play],[data-yt-search],[data-yt-id],[data-yt-stop],[data-yt-app],[data-m-settings],[data-go-music-settings],[data-sp-in],[data-sp-out],[data-sp-save]');
    if (!t) return;
    if (t.hasAttribute('data-m-ctl')) return ctl(t.getAttribute('data-m-ctl'));
    if (t.hasAttribute('data-m-play')) { var q = $('musicQ').value.trim(); if (q) call('play', { query: q, service: 'spotify' }).then(function () { U.toast('Starting…'); }); return; }
    if (t.hasAttribute('data-yt-search')) { var yq = $('ytQ').value.trim(); if (yq) call('youtube-search', { query: yq }); return; }
    if (t.hasAttribute('data-yt-id')) return call('youtube-play', { id: t.getAttribute('data-yt-id') });
    if (t.hasAttribute('data-yt-stop')) return call('control', { action: 'youtube-stop' });
    if (t.hasAttribute('data-yt-app')) { window.open('https://www.youtube.com/watch?v=' + encodeURIComponent(t.getAttribute('data-yt-app')), '_blank'); return; }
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
