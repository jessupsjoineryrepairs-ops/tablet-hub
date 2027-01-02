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
  function ctl(a) { if (/^(pause|resume|next|previous)$/.test(a) && quick(a)) return Promise.resolve(); return call('control', { action: a }).then(function (r) { if (r && r.reply === undefined && r.ok === false) return; }); }

  // ---------- Spotify's own player, inside this page ----------
  // Android won't open the Spotify app while the hub is pinned, so on the tablet the hub is a Spotify player itself (Spotify's
  // Web Playback SDK; needs Premium and a sign-in that allows it). It loads with the hub, so opening it is instant.
  var P = { player: null, loading: false, problem: '', lib: null, found: null, q: '' };
  function startPlayer() {
    if (P.player || P.loading || !M.spotify.canPlay || !U.onTablet() || !window.isSecureContext) return;
    P.loading = true;
    window.onSpotifyWebPlaybackSDKReady = function () {
      var p = P.player = new Spotify.Player({ name: 'Home hub', volume: 0.6, getOAuthToken: function (cb) { fetch('/api/media/token').then(function (r) { return r.json(); }).then(function (j) { if (j.token) cb(j.token); }).catch(function () {}); } });
      var bad = function (say) { return function (e) { P.problem = say; console.warn('[spotify player]', e && e.message); call('player', { id: '' }); if (U.state.page === 'music') drawMusic(); }; };
      p.addListener('ready', function (d) { P.problem = ''; call('player', { id: d.device_id }); });
      p.addListener('not_ready', function () { call('player', { id: '' }); });
      p.addListener('initialization_error', bad('This browser can\'t play Spotify inside the hub, so it uses the Spotify app.'));
      p.addListener('authentication_error', bad('Spotify wants you to sign in again.'));
      p.addListener('account_error', bad('Playing inside the hub needs Spotify Premium.'));
      p.addListener('autoplay_failed', function () { U.toast('Tap play once to let the hub play music.', true); });
      p.addListener('player_state_changed', function (s) {
        var t = s && s.track_window && s.track_window.current_track; if (!t) return;
        var im = (t.album && t.album.images) || [];
        M.spotify.now = { title: t.name, artist: (t.artists || []).map(function (a) { return a.name; }).join(', '), album: t.album ? t.album.name : '', art: (im[0] || {}).url || '', uri: t.uri, playing: !s.paused, progress: s.position, duration: s.duration, at: Date.now(), device: 'Home hub' };
        renderNowCard(); if (U.state.page === 'music') drawNow();
      });
      p.connect();
    };
    var sc = document.createElement('script'); sc.src = 'https://sdk.scdn.co/spotify-player.js'; sc.onerror = function () { P.loading = false; setTimeout(startPlayer, 60000); }; document.head.appendChild(sc);
  }
  // Browsers only let a page make sound after a touch; the first tap anywhere counts.
  document.addEventListener('pointerdown', function () { if (P.player && P.player.activateElement && !P.woken) { P.woken = true; try { P.player.activateElement(); } catch (e) {} } }, true);

  // Spotify signed in, and what plays comes out of this very tablet: its own buttons, which work at once. By way of the internet it takes up to a second.
  function quick(a) {
    var w = M.spotify.now, r = {}, p = P.player, f = { pause: 'pause', resume: 'resume', next: 'nextTrack', previous: 'previousTrack' }[a]; if (!w || !f) return false;
    if (p && w.device === 'Home hub' && p[f]) p[f]();
    else { if (!hears()) return false; try { r = JSON.parse(HubApp.music()); if (!r.title || String(r.title).toLowerCase() !== String(w.title).toLowerCase() || !!r.playing !== !!w.playing || (w.playing && !r.active)) return false; HubApp.musicKey(a); } catch (e) { return false; } }
    M.spotify.now = Object.assign({}, w, { playing: a !== 'pause', progress: nowProgress(w), at: Date.now() }); [400, 1500].forEach(function (ms) { setTimeout(function () { api('POST', '/api/media/refresh', {}).catch(function () {}); }, ms); });
    if (U.state.page === 'music') drawNow(); return true;
  }
  // After a button: the new song's name as soon as the tablet says it, not at the next look two seconds later.
  function soon() { [80, 200, 400, 700, 1100, 1600].forEach(function (ms) { setTimeout(function () { if (!document.hidden) HubMedia.look(); }, ms); }); }

  // ---------- Home: now-playing card ----------
  function renderNowCard() {
    var el = $('nowCard'), yt = M.youtube.current;
    if (window.HubPlaying) HubPlaying.draw(); // Spotify is on the card at the top (playing.js)
    if (!yt) { el.className = 'card glass now-card hidden'; return; }
    el.className = 'card glass now-card';
    el.setAttribute('data-go', 'youtube');
    el.innerHTML = '<div class="now-row"><div class="now-art yt"></div><div><h3>YouTube</h3><div class="now-title">' + esc(yt.title) + '</div><div class="now-sub">' + esc(yt.channel) + '</div></div></div>';
  }
  var mem = {}, own = false, UP = 'hubMusicUp'; try { mem.up = Date.now() - Number(sessionStorage.getItem(UP)) < 120000; } catch (e) { /* private mode */ } // the card was up when this page was reloaded (an update)
  var heard = '', tries = null;
  // Paused or stopped here: still sound after a moment? Once more, twice. Then say so, and the card is back. Once it has been quiet, or somebody went to
  // Spotify or pressed Play there, it did stop: what sounds after that is meant to, and is left alone.
  function hushed(n) {
    var till = Date.now() + 1600; clearTimeout(tries);
    (function look() {
      tries = setTimeout(function () {
        var r = {}; try { r = JSON.parse(HubApp.music()); } catch (e) {}
        if (document.hidden || !r.active || (r.title && (!r.playing || r.at > mem.hush))) return;
        if (Date.now() < till) return look();
        if (U.talking && U.talking()) return hushed(n); // that sound may be Nova
        if (n < 3) { try { if (n && HubApp.hushMusic) HubApp.hushMusic(); else HubApp.musicKey('pause'); } catch (e) {} mem.sound = Date.now(); return hushed(n + 1); }
        mem.paused = false; mem.other = true; mem.old = 0; mem.sound = Date.now(); HubMedia.look(); U.toast('The music didn\'t stop. Try again, or pause it in Spotify.', true);
      }, 400);
    })();
  }
  // Nova listened, and the music went down for it. Some tablets stop it instead, and it doesn't always start again: then the hub presses Play. Not when
  // it was stopped on purpose meanwhile, or something else plays. Kept over a reload of this page (an update halfway through).
  var backs = null;
  function forget() { clearTimeout(backs); try { sessionStorage.removeItem('hubDimmed'); } catch (e) {} }
  function dimmed(on) {
    if (!hears()) return;
    if (on) { clearTimeout(backs); var l = here(); if (l && l.playing) try { sessionStorage.setItem('hubDimmed', String(Date.now())); } catch (e) {} return; }
    var at = 0; try { at = Number(sessionStorage.getItem('hubDimmed')); } catch (e) {}
    if (!at) return;
    clearTimeout(backs); backs = setTimeout(function () {
      forget(); var r = {}; try { r = JSON.parse(HubApp.music()); } catch (e) {}
      if (document.hidden || r.active || M.youtube.current || Date.now() - at > 5 * 60000) return;
      try { HubApp.musicKey('resume'); mem.sound = Date.now(); mem.paused = false; mem.other = true; mem.sure = true; mem.old = 0; } catch (e) {}
    }, 3000);
  }
  function hears() { try { return U.onTablet() && !!window.HubApp && !!HubApp.music; } catch (e) { return false; } }
  function here() { if (!hears() || !window.HubPlaying || !HubPlaying.tablet) return null; try { var r = JSON.parse(HubApp.music()), l; r.own = !!(U.talking && U.talking()); l = HubPlaying.tablet(r, Date.now(), mem); if (l) l.volume = U.musicVolume(); return l; } catch (e) { return null; } }
  var plays = false; // this tablet, as it was at the last look
  window.HubMedia = {
    // Is music (or a video) playing on this tablet itself? Then a hand may turn it (hands.js).
    onTablet: function () { if (!hears()) return false; var w = M.spotify.now, l = here(); return !!(l && l.playing) || plays || !!(w && w.playing && w.device === 'Home hub'); },
    hears: hears,
    dimmed: dimmed,
    // Signed in to Spotify: what that says. Otherwise what this tablet itself is playing.
    now: function () { var w = M.spotify.now, l = w && w.playing ? null : here(); own = !!l; return l || w; },
    look: function () { if (window.HubPlaying) HubPlaying.draw(); },
    // On the tablet always the Spotify app itself: it comes up with the song that is playing.
    open: function () { if (!(own || U.onTablet()) || !window.HubApps || !HubApps.real('spotify')) U.go('music'); },
    control: function (a) {
      if (own) {
        try { HubApp.musicKey(a); } catch (e) { return Promise.reject(e); }
        clearTimeout(tries); mem.paused = a === 'pause'; mem.old = 0; if (mem.paused) { forget(); mem.hush = mem.old = Date.now(); hushed(0); } // (what Spotify said up to now counts no more)
        mem.sound = Date.now(); soon(); // a moment to start
        return Promise.resolve();
      }
      if (quick(a)) { soon(); return Promise.resolve(); }
      return api('POST', '/api/media/control', { action: a }).catch(function (e) { U.toast(e.message, true); throw e; });
    }
  };
  // Every two seconds a quick question to the Home app on this tablet; the card is only touched when the answer changed. The hub is told too, so Nova can
  // pause it, skip it and say what it is, on any page.
  var told = '', toldAt = 0;
  if (hears()) { try { if (HubApp.dimMusic) HubApp.dimMusic(false); } catch (e) {} dimmed(false); } // this page was reloaded while the music was down
  if (hears()) document.addEventListener('visibilitychange', function () { if (!document.hidden) { HubMedia.look(); setTimeout(HubMedia.look, 1200); } }); // back from Spotify; by the second look it's clear what plays
  var skipped = 0;
  if (hears()) setInterval(function () {
    if (document.hidden || (U.lightsOpen() && ++skipped % 3)) return; // (seldom while the lights panel is open: its colours glide by there)
    var l = here(), k = JSON.stringify(l); plays = !!(l && l.playing) || !!(M.youtube.current && JSON.parse(HubApp.music()).active);
    var t = JSON.stringify(l ? { on: true, playing: !!l.playing, title: l.title, artist: l.artist } : { on: false });
    try { if (l && l.playing) sessionStorage.setItem(UP, String(Date.now())); else sessionStorage.removeItem(UP); } catch (e) { /* private mode */ }
    if (k !== heard) { heard = k; if (U.state.page === 'home') HubMedia.look(); }
    if (t !== told || (l && Date.now() - toldAt > 60000)) { told = t; toldAt = Date.now(); api('POST', '/api/media/tablet', JSON.parse(t)).catch(function () { told = ''; }); }
  }, 2000);
  U.on('mediaKey', function (m) { // asked for by voice
    if (!hears()) return;
    if (m.action === 'louder' || m.action === 'quieter') { var v = U.musicVolume(); if (v != null) U.musicVolume(Math.max(0, Math.min(100, v + (m.action === 'louder' ? 15 : -15)))); return; }
    own = true; HubMedia.control(m.action).catch(function () {}); setTimeout(HubMedia.look, 300);
  });
  // Back from the Spotify app: what's playing shows at once, not at the next look.
  var lookedAt = 0;
  function lookNow() { if (document.hidden || !M.spotify.signedIn || Date.now() - lookedAt < 3000) return; lookedAt = Date.now(); api('POST', '/api/media/refresh', {}).catch(function () {}); }
  document.addEventListener('visibilitychange', lookNow); window.addEventListener('focus', lookNow);

  // ---------- Music tab ----------
  // fresh === false: only looked over because something in the house changed. Then it isn't drawn anew under someone who is typing.
  function typing(el) { var a = document.activeElement; return !!a && a.tagName === 'INPUT' && el.contains(a); }
  function drawMusic(fresh) {
    var el = $('musicBody'), sp = M.spotify, n = sp.now;
    if (fresh === false && typing(el)) return;
    if (!sp.signedIn) {
      U.put(el, '<div class="page-head"><h2>Music</h2><button class="btn page-close" data-m-close="music">✕ Close</button></div><div class="card connect-card"><h2>Spotify</h2><p>Connect Spotify to say “Hey Nova, play …” and see what\'s playing here. It needs Spotify Premium.</p><p class="muted">While the hub is pinned, Android won\'t open the Spotify app itself. Connected, you can pick and play music right here instead.</p>' +
        '<button class="btn primary big" data-go-music-settings>Set up Spotify</button></div>');
      return;
    }
    var h = '<div class="page-head"><h2>Music</h2><span class="chip ok" style="margin-left:12px">' + esc(sp.account || 'Spotify') + '</span>' +
      '<span style="margin-left:auto"><button class="btn" data-m-settings>Settings</button></span><button class="btn page-close next" data-m-close="music">✕ Close</button></div>' +
      (sp.error ? '<div class="error">' + esc(sp.error) + '</div>' : '');
    if (!sp.canPlay && U.onTablet()) h += '<div class="card" style="margin-bottom:14px"><div class="row"><div style="flex:1"><b>Play music right here in the hub</b><div class="muted">Sign in once more to allow it. Then Spotify opens instantly, even while the hub is pinned.</div></div><button class="btn primary big" data-sp-in>Allow</button></div></div>';
    if (P.problem) h += '<div class="error">' + esc(P.problem) + '</div>';
    h += '<div id="musicNow">' + nowHtml() + '</div>' +
      '<div class="card" style="margin-top:14px"><div class="row sp-find"><input id="musicQ" class="search" placeholder="Song, artist or playlist…" autocomplete="off" enterkeyhint="search" value="' + esc(P.q) + '"><button class="btn primary" data-m-find>Search</button></div></div><div id="musicList">' + listHtml() + '</div>';
    if (sp.devices && sp.devices.length > 1) {
      h += '<div class="card" style="margin-top:14px"><div class="sub" style="margin:0 0 8px">Play on</div><div class="row">' + sp.devices.map(function (d) {
        return '<button class="btn' + (d.active ? ' primary' : '') + '" data-m-dev="' + esc(d.id) + '">' + esc(d.name) + '</button>';
      }).join('') + '</div></div>';
    }
    U.put(el, h, h.replace(/style="width:\d+%"|<span id="nowPos">[^<]*/g, '')); // (how far the song is moves by itself)
    if (!P.lib) { P.lib = []; api('POST', '/api/media/library', {}).then(function (r) { P.lib = r.items || []; drawList(); }, function () { setTimeout(function () { P.lib = null; }, 30000); }); }
  }
  function nowHtml() {
    var n = M.spotify.now, h = '';
    if (n) {
      h += '<div class="card now-big">' + (n.art ? '<img class="now-art-big" src="' + esc(n.art) + '" alt="">' : '') + '<div class="now-big-text">' +
        '<div class="now-title big">' + esc(n.title) + '</div><div class="now-sub big">' + esc(n.artist) + '</div><div class="now-sub">' + esc(n.album) + '</div>' +
        '<div class="now-bar big"><i id="nowBigFill" style="width:' + (n.duration ? Math.round(nowProgress(n) / n.duration * 100) : 0) + '%"></i></div>' +
        '<div class="now-times"><span id="nowPos">' + fmt(nowProgress(n)) + '</span><span>' + fmt(n.duration) + '</span></div>' +
        '<div class="now-ctl"><button class="btn big" data-m-ctl="previous" aria-label="Previous">⏮</button><button class="btn primary big" data-m-ctl="' + (n.playing ? 'pause' : 'resume') + '" aria-label="Play or pause">' + (n.playing ? '⏸' : '▶') + '</button>' +
        '<button class="btn big" data-m-ctl="next" aria-label="Next">⏭</button><button class="btn big" data-m-ctl="quieter" aria-label="Quieter">🔉</button><button class="btn big" data-m-ctl="louder" aria-label="Louder">🔊</button></div>' +
        '</div></div>';
    } else h += '<div class="card"><div class="empty" style="padding:30px">Nothing is playing. Say “Hey Nova, play …” or pick something below.</div></div>';
    return h;
  }
  function drawNow() { var e = $('musicNow'); if (e) e.innerHTML = nowHtml(); }
  function listHtml() {
    var l = P.found || P.lib || [];
    if (!l.length) return P.found ? '<div class="empty" style="padding:30px">Nothing found.</div>' : '';
    return '<div class="sub" style="margin:16px 0 0">' + (P.found ? 'Tap to play' : 'Your playlists') + (P.found ? ' <button class="btn" data-m-lib>Back to your playlists</button>' : '') + '</div><div class="yt-grid sp-grid">' + l.map(function (x) {
      return '<button class="yt-card" data-m-uri="' + esc(x.uri) + '">' + (x.art ? '<img loading="lazy" src="' + esc(x.art) + '" alt="">' : '<div class="noart"></div>') + '<div class="yt-t">' + esc(x.title) + '</div><div class="yt-c">' + esc(x.sub) + '</div></button>';
    }).join('') + '</div>';
  }
  function drawList() { var e = $('musicList'); if (e) e.innerHTML = listHtml(); }

  // ---------- YouTube tab ----------
  function drawYoutube(fresh) {
    var el = $('youtubeBody'), y = M.youtube, cur = y.current;
    if (fresh === false && typing(el)) return;
    if (cur && ytShown === cur.id && $('ytPlayer')) { drawYoutubeList(); return; }
    ytShown = cur ? cur.id : null;
    var q = $('ytQ') ? $('ytQ').value : (y.query || '');
    el.innerHTML = '<div class="page-head"><h2>YouTube</h2><button class="btn page-close" data-m-close="youtube">✕ Close</button></div>' +
      '<div class="card"><div class="row sp-find"><input id="ytQ" class="search" placeholder="Search YouTube…" autocomplete="off" value="' + esc(q) + '"><button class="btn primary" data-yt-search>Search</button></div></div>' +
      (cur ? '<div class="card yt-box" style="margin-top:14px"><div class="yt-frame"><iframe id="ytPlayer" src="https://www.youtube.com/embed/' + esc(cur.id) + '?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin) + '" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>' +
        '<div class="yt-meta"><b>' + esc(cur.title) + '</b><span class="muted"> ' + esc(cur.channel) + '</span>' +
        '<span style="margin-left:auto"><button class="btn" data-yt-stop>Stop video</button></span></div></div>' : '') +
      '<div id="ytList"></div>';
    drawYoutubeList();
  }
  // Some videos may only be watched on YouTube itself: the player says so, and the next one in the list plays instead.
  var ytBad = {};
  window.addEventListener('message', function (e) {
    var f = $('ytPlayer'), cur = M.youtube.current;
    if (!f || !cur || e.origin !== 'https://www.youtube.com' || e.source !== f.contentWindow) return;
    var m; try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m.event !== 'onError' || ytBad[cur.id]) return;
    ytBad[cur.id] = 1;
    var next = (M.youtube.results || []).filter(function (v) { return !ytBad[v.id]; })[0];
    if (Object.keys(ytBad).length > 4 || !next) return U.toast('YouTube won\'t let these play here. Try another search.', true);
    U.toast('YouTube won\'t let that one play here. Trying the next one…');
    call('youtube-play', { id: next.id });
  });
  setInterval(function () { var f = $('ytPlayer'); if (f && f.contentWindow) f.contentWindow.postMessage('{"event":"listening","id":1,"channel":"widget"}', 'https://www.youtube.com'); }, 1000);
  function drawYoutubeList() {
    var l = $('ytList'); if (!l) return;
    var r = M.youtube.results || [];
    U.put(l, r.length ? '<div class="yt-grid">' + r.map(function (v) {
      return '<button class="yt-card" data-yt-id="' + esc(v.id) + '"><img src="' + esc(v.thumb) + '" alt=""><div class="yt-t">' + esc(v.title) + '</div><div class="yt-c">' + esc(v.channel) + (v.length ? ' · ' + esc(v.length) : '') + '</div></button>';
    }).join('') + '</div>' : (M.youtube.current ? '' : '<div class="empty" style="padding:30px">Search for a video, or say “Hey Nova, play … on YouTube”.</div>'));
  }

  // ---------- Settings → Music ----------
  function settingsHtml() {
    var sp = M.spotify, red = sp.redirect || ('http://127.0.0.1:' + (location.port || 80) + '/oauth/spotify');
    var h = '<h3>Spotify</h3>';
    if (sp.signedIn) {
      h += '<div class="set-row"><div><b>Connected' + (sp.account ? ' as ' + esc(sp.account) : '') + '</b><div class="muted small">' + (sp.devices && sp.devices.length ? 'Plays on: ' + esc(sp.devices.map(function (d) { return d.name; }).join(', ')) : 'Open the Spotify app on this tablet once so it can be found.') + '</div></div><button class="btn danger" data-sp-out>Disconnect</button></div>';
    } else {
      h += '<div class="sub">Say “Hey Nova, play …” and it plays right here in the hub, even while the tablet is pinned. Needs <b>Spotify Premium</b>, the <b>Spotify app</b> installed and signed in on the tablet, and a free Spotify developer app (a one-off, about 5 minutes on a computer).</div>' +
        (sp.configured ? '<div class="set-row"><div><b>Client ID saved</b><div class="muted small">' + (U.onTablet() ? 'Now sign in to finish.' : 'Now open Settings → More → Connections on the tablet and sign in there.') + '</div></div>' + (U.onTablet() ? '<button class="btn primary" data-sp-in>Sign in with Spotify</button>' : '') + '</div>' : '') +
        U.how('spsetup', 'Setup steps', '<ol><li>On a computer go to <b>developer.spotify.com/dashboard</b> and log in with your Spotify account. Create app: name "Home hub", any description.</li>' +
          '<li>Redirect URI: <b>' + esc(red) + '</b> (exactly this). Tick <b>Web API</b> and <b>Web Playback SDK</b>, save.</li>' +
          '<li>Open the app\'s Settings and copy the <b>Client ID</b> (you don\'t need the secret). Paste it below.</li>' +
          '<li>On the tablet tap <b>Sign in with Spotify</b> and agree. Open the Spotify app once and sign in there too.</li></ol>', !sp.configured) +
        '<label class="block">Client ID<input id="spId" placeholder="32 letters and numbers" autocomplete="off" autocapitalize="off"></label>' +
        '<div class="row"><button class="btn primary" data-sp-save>Save</button></div>';
    }
    return h;
  }

  // ---------- Settings → Speakers ----------
  var APP_NAMES = { netflix: 'Netflix', youtube: 'YouTube', prime: 'Prime Video', disney: 'Disney+', spotify: 'Spotify' };
  function tvs() { return Object.keys(U.state.devices).map(function (k) { return U.state.devices[k]; }).filter(function (d) { return d.kind === 'tv' && !d.hidden && (d.caps || []).indexOf('apps') >= 0; }); }
  function speakersHtml() {
    var sp = M.spotify, h = '<h3>Speakers</h3><div class="sub">Pair a Bluetooth speaker and everything the tablet plays comes out of it.</div>' +
      '<div class="row"><button class="btn primary big" data-an-settings="bluetooth">Pair or connect a speaker</button><button class="btn" data-an-settings="sound">Sound settings</button></div>' +
      U.how('btsteps', 'How to pair', '<ol><li>Put the speaker in pairing mode (usually hold its Bluetooth button until it flashes).</li><li>Tap <b>Pair or connect a speaker</b>, and Android\'s Bluetooth page opens. Tap the speaker\'s name in its list (new ones are at the bottom).</li><li>Come back to the hub. Play something: it comes out of the speaker. To go back to the tablet\'s own speaker, switch Bluetooth off or tap the speaker\'s name again to disconnect.</li></ol>' +
        '<p class="muted small">If no list opens: swipe down from the top of the tablet and hold the Bluetooth button. It is the same list.</p>', false);
    if (sp.signedIn) h += U.how('spdev', 'Spotify speakers and TVs', '<div class="sub">They show up once you have opened Spotify on them. Say <b>"play Abba on the living room TV"</b>.</div>' +
      (sp.devices && sp.devices.length ? sp.devices.map(function (d) { return '<div class="set-row"><div><b>' + esc(d.name) + '</b><div class="muted small">' + esc(d.type) + (d.active ? ' · playing' : '') + '</div></div><button class="btn" data-m-dev="' + esc(d.id) + '">Play here</button></div>'; }).join('') : '<div class="help">None found yet.</div>'));
    return h;
  }
  // Android's own Bluetooth or sound page. On the tablet the Home app opens it: asked by the hub's own program, Android says OK and shows nothing while
  // another app is in front.
  function openPanel(k) {
    var name = k === 'sound' ? 'sound' : 'Bluetooth', link = 'intent:#Intent;action=android.settings.' + (k === 'sound' ? 'SOUND' : 'BLUETOOTH') + '_SETTINGS', by = function () { return api('POST', '/api/android/settings', { panel: k }); };
    if (!U.onTablet()) return by().then(function () { U.toast('The ' + name + ' page opens on the tablet, not here. Nothing there? Tap this button on the tablet itself.'); }, function (e) { U.toast(e.message, true); });
    if (window.fully && fully.startIntent) return fully.startIntent(link + ';end');
    var help = function () { U.toast('Android didn\'t open its ' + name + ' page. ' + (k === 'sound' ? 'Open Settings on the tablet, then Sound.' : 'Swipe down from the top of the screen and hold the Bluetooth button: the list is there.'), true); };
    if (!window.HubApp) return by().catch(help);
    var left = false, gone = function () { left = true; }, on = function (f) { [window, window.top].forEach(function (w) { w[f]('blur', gone); }); document[f]('visibilitychange', gone); };
    var go = function (more) { try { window.top.location.href = link + more + ';end'; } catch (e) {} };
    on('addEventListener'); go(';launchFlags=0x10000000');
    setTimeout(function () { if (!left) go(''); }, 2500); // inside the hub's own window: also while the tablet is pinned
    setTimeout(function () { on('removeEventListener'); if (!left) help(); }, 5000);
  }
  function launchOnTablet(id) {
    var PK = { netflix: 'com.netflix.mediaclient', youtube: 'com.google.android.youtube', prime: 'com.amazon.avod.thirdpartyclient', disney: 'com.disney.disneyplus', spotify: 'com.spotify.music' };
    return api('POST', '/api/android/launch', { app: id }).then(function (r) {
      if (r && r.opened === 'store') U.toast(APP_NAMES[id] + ' isn\'t installed yet: tap Install in the Play Store.');
    }, function (e) {
      // Not running in Termux (or Android refused): ask the browser to open the app, or the Play Store if it's missing.
      try {
        if (window.fully && fully.startApplication) return fully.startApplication(PK[id]);
        window.top.location.href = 'intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=' + PK[id] + ';end';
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
    // Ready to play in here: the hub's own Spotify page, at once. Otherwise the Spotify app.
    HubApps.register('spotify', Object.assign({}, HubApps.tile('spotify'), { open: function () { HubApps.close(); if (HubApps.real('spotify') || HubApps.site('spotify')) return; if (M.spotify.here && U.onTablet()) U.go('music'); else HubApps.native('spotify'); } }));
    HubApps.register('netflix', { title: 'Netflix', icon: 'N', color: '#e50914', open: function () { HubApps.close(); if (!HubApps.real('netflix') && !HubApps.site('netflix')) tileOpen('netflix'); } });
    HubApps.register('speakers', { title: 'Speakers', icon: '🔊', color: '#607d8b', open: function () { HubApps.close(); U.openSettings('speakers'); } });
  });

  // ---------- Wiring ----------
  U.addPage('music', 'Music', drawMusic);
  U.addPage('youtube', 'YouTube', drawYoutube);
  U.mediaSettings({ spotify: settingsHtml, spotifyOn: function () { return !!M.spotify.signedIn; }, speakers: speakersHtml });

  function apply(v) {
    var prevId = M.youtube.current && M.youtube.current.id;
    M = v;
    startPlayer();
    renderNowCard();
    var page = U.state.page;
    if (page === 'music' && !document.activeElement.matches('#musicQ')) drawMusic();
    if (page === 'youtube' && !(document.activeElement && document.activeElement.id === 'ytQ')) drawYoutube();
    if (page === 'youtube' && prevId !== (M.youtube.current && M.youtube.current.id)) drawYoutube();
    var s = $('settings');
    if (s.className === 'sheet' && U.state.setTab === 'more' && !U.settingsTyping()) U.renderSettings();
  }
  U.on('media', apply);
  U.on('mediaShow', function (m) {
    if (!m || !m.page) return;
    var A = window.HubApps, inApp = A && A.homeApp() && U.onTablet();
    if (m.page === 'close') { if (inApp) window.HubApp.closeSite(); return; }
    // In the Home app: the real YouTube or Spotify in its window (unless the hub's own Spotify player is the one playing).
    var find = /\/search\/([^?#]+)/.exec(m.url || '');
    if (inApp && !(m.page === 'music' && M.spotify.here) && A.real(m.page === 'music' ? 'spotify' : m.page, m.play && find ? decodeURIComponent(find[1]) : '')) return;
    if (inApp && !(m.page === 'music' && M.spotify.here) && A.site(m.page === 'music' ? 'spotify' : m.page, m.url, m.play)) return;
    if (document.getElementById('pg-' + m.page)) U.go(m.page);
  });
  U.on('hello', load);
  function load() { return fetch('/api/state').then(function (r) { return r.json(); }).then(function (s) { if (s.media) apply(s.media); }).catch(function () {}); }
  load();
  // Progress bars move on their own between updates.
  var endAt = 0;
  setInterval(function () {
    var n = M.spotify.now; if (!n || !n.playing || !n.duration) return;
    var pct = Math.round(nowProgress(n) / n.duration * 100) + '%', b = $('nowBigFill'), p = $('nowPos');
    if (b) b.style.width = pct; if (p) p.textContent = fmt(nowProgress(n));
    if (nowProgress(n) >= n.duration && Date.now() - endAt > 5000) { endAt = Date.now(); call('refresh'); } // what comes next
  }, 1000);

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-m-ctl],[data-m-find],[data-m-uri],[data-m-lib],[data-yt-search],[data-yt-id],[data-yt-stop],[data-m-close],[data-m-settings],[data-go-music-settings],[data-sp-in],[data-sp-out],[data-sp-save],[data-m-dev],[data-an-settings],[data-tv-app]');
    if (!t) return;
    if (t.hasAttribute('data-m-dev')) return call('device', { id: t.getAttribute('data-m-dev') }).then(function (r) { if (r && r.name) U.toast('Playing on ' + r.name); });
    if (t.hasAttribute('data-an-settings')) return openPanel(t.getAttribute('data-an-settings'));
    if (t.hasAttribute('data-tv-app')) { var tp = t.getAttribute('data-tv-app').split('|'); return api('POST', '/api/devices/' + encodeURIComponent(tp[0]) + '/action', { action: 'app', value: tp[1] }).then(function () { U.toast('Opening ' + (APP_NAMES[tp[1]] || tp[1]) + ' on the TV…'); }, function (er) { U.toast(er.message, true); }); }
    if (t.hasAttribute('data-m-ctl')) return ctl(t.getAttribute('data-m-ctl'));
    if (t.hasAttribute('data-m-find')) { P.q = $('musicQ').value.trim(); if (!P.q) return; $('musicQ').blur(); return api('POST', '/api/media/find', { query: P.q }).then(function (r) { P.found = r.items || []; drawList(); }, function (e) { U.toast(e.message, true); }); }
    if (t.hasAttribute('data-m-lib')) { P.found = null; P.q = ''; $('musicQ').value = ''; return drawList(); }
    if (t.hasAttribute('data-m-uri')) { t.style.opacity = '.5'; return call('play-uri', { uri: t.getAttribute('data-m-uri') }).then(function () { t.style.opacity = ''; $('pg-music').scrollTop = 0; }); }
    if (t.hasAttribute('data-yt-search')) { var yq = $('ytQ').value.trim(); if (yq) { ytBad = {}; $('ytQ').blur(); $('ytList').innerHTML = '<div class="empty" style="padding:30px">Searching…</div>'; call('youtube-search', { query: yq }).then(drawYoutubeList); } return; }
    if (t.hasAttribute('data-yt-id')) return call('youtube-play', { id: t.getAttribute('data-yt-id') });
    if (t.hasAttribute('data-yt-stop')) return call('control', { action: 'youtube-stop' });
    if (t.hasAttribute('data-m-close')) { if (t.getAttribute('data-m-close') === 'youtube' && M.youtube.current) call('control', { action: 'youtube-stop' }); return U.go('home'); } // music keeps playing
    if (t.hasAttribute('data-m-settings') || t.hasAttribute('data-go-music-settings')) { U.openSettings('music'); return; }
    if (t.hasAttribute('data-sp-save')) return call('settings', { clientId: $('spId').value }).then(function () { U.toast('Saved.'); });
    if (t.hasAttribute('data-sp-out')) return call('signout');
    if (t.hasAttribute('data-sp-in')) {
      var tab = window.HubApp || (window.fully && fully.startUrlInBrowser) ? null : window.open('', '_blank'); // opened on the tap itself: later, Chrome blocks it as a pop-up
      return api('POST', '/api/media/signin').then(function (r) {
        if (window.fully && fully.startUrlInBrowser) fully.startUrlInBrowser(r.url); else if (tab) tab.location.href = r.url; else window.top.location.href = r.url;
        U.toast('Finish signing in in the browser, then come back here.');
      }, function (er) { if (tab) tab.close(); U.toast(er.message, true); });
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.keyCode !== 13) return;
    if (e.target.id === 'ytQ') { var b = document.querySelector('[data-yt-search]'); if (b) b.click(); }
    if (e.target.id === 'musicQ') { var p = document.querySelector('[data-m-find]'); if (p) p.click(); }
  });
})();
