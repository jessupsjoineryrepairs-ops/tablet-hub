/* What is playing around the house: one card at the top of the home page for every speaker and TV that is on, with pause and volume.
   It stays while something plays. A new-device card goes on top of it until that is answered. */
(function (root) {
  'use strict';
  function has(d, c) { return (d.caps || []).indexOf(c) >= 0; }
  function split(t) { var i = String(t || '').indexOf(' – '); return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : [t || '', '']; }
  function works(d) { return d && d.online !== false && !d.needs && !!d.state; }
  function active(s) { return !!(s.playing || s.paused); }
  function busy(d) { return active(d.state) || (d.kind === 'tv' && !!d.state.nowPlaying); } // a Chromecast in a TV with an app open
  function plays(s) { return s.playing ? true : s.paused ? false : null; } // null: this one can't say
  function volume(d) {
    var k = (d.info && d.info.keys) || [], pick = function (a, b) { return k.indexOf(a) >= 0 ? a : k.indexOf(b) >= 0 ? b : null; };
    if (has(d, 'volume') && d.state.volume != null) return { id: d.id, level: Math.round(d.state.volume) };
    var up = pick('VolumeUp', 'KEY_VOLUP'), down = pick('VolumeDown', 'KEY_VOLDOWN');
    return up && down ? { id: d.id, up: up, down: down } : null;
  }
  function buttons(d) { // how to pause this one
    var k = (d.info && d.info.keys) || [];
    if (d.adapter === 'chromecast' && !active(d.state)) return null; // it can only pause what it knows is playing
    if (d.adapter === 'samsungtv') return k.indexOf('KEY_PAUSE') >= 0 ? { id: d.id, keys: true } : null;
    return has(d, 'playpause') || d.adapter === 'lgtv' || d.adapter === 'firetv' ? { id: d.id } : null;
  }
  // devices: everything the hub knows. Gives [{ key, tv, where, title, sub, art, playing: true/false/null, pp, vol }]
  function now(devices, sp) { // sp: what Spotify says it's playing (core/media.js), on this tablet or anywhere else
    var out = [], all = devices.filter(works), isTv = function (d) { return d.adapter === 'lgtv' || d.adapter === 'samsungtv'; };
    var copyOf = function (d) { return all.filter(function (x) { return x.twin === d.id && x.adapter === 'chromecast' && busy(x); })[0]; }; // the same TV as a cast player: it knows the title
    var showing = function (d) {
      var c = copyOf(d), s = c ? c.state : d.state, p = split(s.nowPlaying), app = s.app || p[0], title = s.title || p[1];
      return { title: title || app, sub: [s.artist, title && title !== app ? app : ''].filter(Boolean).join(' · '), art: s.art || null, playing: plays(s), pp: buttons(c || d) };
    };
    var add = function (d, o, vol) { o.key = d.id; o.tv = d.kind === 'tv'; o.where = d.name; o.vol = vol; out.push(o); };
    var seen = function (d) { return !d.hidden; };
    var sticks = all.filter(function (d) { return seen(d) && d.kind === 'tv' && !isTv(d) && (d.adapter === 'chromecast' ? busy(d) : d.state.on !== false && (d.state.nowPlaying || copyOf(d))); }), used = {};
    all.filter(function (d) { return seen(d) && isTv(d) && (d.state.on || (copyOf(d) || { state: {} }).state.playing); }).forEach(function (d) {
      var stick = d.state.input || !d.state.nowPlaying ? sticks.filter(function (x) { return d.room && x.room === d.room && !used[x.id]; })[0] : null, o;
      if (stick && !copyOf(d)) { used[stick.id] = 1; o = showing(stick); return add(d, o, volume(d) || volume(stick)); }
      o = showing(d);
      // A computer screen that is only "on" plays nothing, and it may say so with a dark picture: the Odyssey does when the Wi-Fi comes back.
      if (!o.title && /odyssey|monitor|smart ?screen/i.test(d.name + ' ' + (d.defaultName || '') + ' ' + ((d.info || {}).model || ''))) return;
      if (!o.title) { o.title = 'On'; o.pp = null; } // on, but it doesn't say with what
      add(d, o, volume(d));
    });
    sticks.forEach(function (d) { // a stick stays awake when its TV is off: then nobody is watching (a Chromecast that is playing is being watched, whatever the TV says)
      if (used[d.id]) return;
      if (!(d.adapter === 'chromecast' && d.state.playing) && devices.some(function (t) { return isTv(t) && !t.hidden && !t.needs && d.room && t.room === d.room; })) return;
      add(d, showing(d), volume(d));
    });
    var speakers = all.filter(function (d) { return seen(d) && d.kind === 'speaker' && has(d, 'playpause') && (active(d.state) || (d.adapter === 'sonos' && d.state.nowPlaying)); });
    var group = function (d) { return /group/i.test((d.info && d.info.model) || '') ? 0 : 1; }, same = {};
    speakers.sort(function (a, b) { return group(a) - group(b); }).forEach(function (d) { // a speaker group and its speakers play one thing: one card
      var o = showing(d), id = d.adapter === 'chromecast' && d.state.title ? [d.state.title, d.state.artist, d.state.app].join('|') : d.id;
      if (d.adapter === 'chromecast' && group(d) && same[id] === 'group') return;
      same[id] = group(d) ? 'one' : 'group';
      if (o.playing === null) o.playing = false; // Sonos: something is lined up, not playing
      if (!o.title) o.title = 'Music';
      o.stop = has(d, 'stop'); if (d.state.skip) o.next = { id: d.id };
      add(d, o, volume(d));
    });
    if (sp && sp.title) {
      var same = function (t) { return String(t || '').trim().toLowerCase(); }, on = out.filter(function (o) { return same(o.where) === same(sp.device) || (o.playing !== null && same(o.title) === same(sp.title)); })[0];
      if (on) { on.next = { spotify: true }; if (!on.tv) on.stop = true; } // the same music on a speaker that has a card already
      else out.push({ key: 'spotify', tv: false, where: sp.where ? sp.where : !sp.device || sp.device === 'Home hub' ? 'Spotify' : 'Spotify · ' + sp.device, title: sp.title, sub: sp.artist || '', art: sp.art || null, playing: !!sp.playing, pp: { spotify: true }, next: { spotify: true }, stop: true, vol: sp.local ? (sp.volume != null ? { tablet: true, level: sp.volume } : null) : sp.volume != null ? { spotify: true, up: 'louder', down: 'quieter' } : null });
    }
    return out;
  }
  // Music another app plays on this tablet, from what the Home app knows (HubApp.music). r: { active: the tablet makes sound, back/backAt: it already did
  // when the hub came back on screen, so it's another app's; title, artist, playing, at, pos, length: the last Spotify said, if it does }. mem: kept between looks.
  // It has to sound as well: opening Spotify makes it tell the last song again, and it doesn't always add that nothing plays.
  // Without a name it has to go on for forty seconds from the moment the hub came back: a chime, Nova (own) or a game being closed isn't music, and Android calls it sound
  // for up to half a minute after the hub itself made some (27 December 2026: a card "Music on this tablet" in a silent house, twice, for a few seconds).
  var LASTS = 40000;
  function tablet(r, t, mem) {
    var give = function (o) { mem.last = o; return o; }, song = function (on) { return { title: r.title, artist: r.artist || '', playing: on, local: true }; };
    if (r.backAt !== mem.backAt) {
      // The page is new, and the hub came back long ago: what sounded then says nothing about now, unless the card was up until just now (mem.up).
      var stale = !mem.backAt && t - r.backAt > 5000, up = mem.up || (mem.last && mem.last.playing); mem.up = false;
      mem.backAt = r.backAt; mem.other = stale ? !!up : !!r.back; mem.paused = false; mem.sound = 0; mem.from = t; mem.sure = !!(mem.other && up); mem.run = 0; mem.ran = 0;
      if (!r.back && r.at < r.backAt - 5000) mem.old = r.at; // "playing", but it was silent when the hub came back: that is no longer so
    }
    // Just back: a sound can still be dying away. Until that's clear the card stays as it was, unless Spotify says it's paused.
    if (t - r.backAt < 1000) return r.title && !r.playing ? give(song(false)) : mem.last || null;
    if (r.active) mem.sound = t;
    if (r.own) mem.run = 0; else if (r.active) { if (!mem.run) mem.run = t - r.backAt < 4000 ? r.backAt : t; mem.ran = t; if (t - mem.run >= LASTS) mem.sure = true; } else if (t - (mem.ran || 0) > 1500) mem.run = 0;
    var quiet = t - (mem.sound || 0) > 5000, over = !r.at || r.at - (r.pos || 0) + (r.length || 600000) + 15000 < t; // over: that song has ended, and nothing was said since
    if (r.playing && t - Math.max(mem.sound || 0, mem.from, r.at) > 12000) mem.old = r.at; // no sound for that long: whatever sounds next (Nova, a bell) is not that song
    if (r.title && r.playing && !over && !quiet && !(r.at <= mem.old)) { mem.other = true; mem.paused = false; return give(song(true)); }
    if (r.title && (r.playing ? mem.paused : r.at >= r.backAt || !r.active)) { mem.other = false; return give(song(false)); }
    if (!mem.other || (quiet && !mem.paused)) { mem.other = false; mem.sure = false; return give(null); } // it stopped: the next sound has to show again that it's music
    if (!mem.sure && !mem.paused) return give(null);
    return give({ title: 'Music on this tablet', artist: '', where: 'Tablet', playing: !mem.paused, local: true });
  }
  // The tablet's loudness in decibels for a slider's 0 to 100 (Android's own curve for music), to play the hub's sounds as loud as "Everything" says while the music is louder.
  function db(v) { var c = [[1, -58], [20, -40], [60, -17], [100, 0]]; if (v <= 1) return -58; for (var i = 1; i < 4; i++) if (v <= c[i][0]) return c[i - 1][1] + (v - c[i - 1][0]) / (c[i][0] - c[i - 1][0]) * (c[i][1] - c[i - 1][1]); return 0; }
  function levels(l, at) { // changed by the tablet's own buttons or by voice since: that is everything, louder or softer
    if (!l || typeof l.all !== 'number') return { all: at, at: at };
    if (l.got != null && Math.abs(l.got - at) < 2) return { all: l.all, at: l.at, was: l.was, got: l.got }; // (asked for something between two of its steps)
    return l.got == null && Math.abs(l.at - at) < 2 ? { all: l.all, at: l.at, was: l.was } : { all: l.at ? Math.max(0, Math.min(100, Math.round(l.all * at / l.at))) : at, at: at };
  }
  function everything(l, v) { // where the tablet goes when "Everything" moves to v: the music keeps its share, also after a mute
    if (l.all && l.at) l.was = l.at / l.all;
    return v ? Math.max(1, Math.min(100, Math.round(v * (l.was || 1)))) : 0;
  }
  function share(l) { // never so soft that a doorbell or timer is lost under loud music
    return l.at > l.all ? (l.all ? Math.max(0.3, Math.pow(10, (db(l.all) - db(l.at)) / 20)) : 0) : 1; }
  function boost(l) { return l.at && l.at < l.all ? Math.min(4, Math.pow(10, (db(l.all) - db(l.at)) / 20)) : 1; } // how much louder a short pip has to be made while the music is turned down
  // The next step on the way of the tablet's own loudness to what a hand asks for (hands.js), or null when it's near enough: one step at a time, and only when it is well past the middle between two.
  function stepTo(at, want, step) {
    var n = Math.round(at / step), w = want / step, to = want <= 0 && n > 0 ? n - 1 : want >= 100 && at < 99.5 ? n + 1 : w > n + 0.62 ? n + 1 : w < n - 0.62 ? n - 1 : n;
    return to === n ? null : Math.max(0, Math.min(100, to * step));
  }
  function bar(w, right) { return Math.round(Math.max(w * 0.6, Math.min(w - 10, right)) - 16 - 26); } // how long the bar at the top is: it ends before what is on the right
  if (typeof module !== 'undefined' && module.exports) { module.exports = { bar: bar, stepTo: stepTo, now: now, tablet: tablet, levels: levels, everything: everything, share: share, boost: boost }; return; }

  var U = root.HubUI, el = U.$('playCard'), esc = U.esc, PAUSED_MS = 2 * 60000, AWAY_MS = 2 * 60000;
  var started = {}, held = {}, said = {}, at = null, drawn = '', holding = 0, shut = {};
  try { shut = JSON.parse(localStorage.getItem('hubPlayShut') || '{}'); } catch (e) {}
  function keepShut() { try { localStorage.setItem('hubPlayShut', JSON.stringify(shut)); } catch (e) {} }
  function list() {
    var t = Date.now(), l = now(Object.keys(U.state.devices).map(function (k) { return U.state.devices[k]; }), root.HubMedia ? HubMedia.now() : null), here = {}, dirty = false;
    l = l.filter(function (o) {
      if (said[o.key] && said[o.key].till > t && o.playing !== null) o.playing = said[o.key].playing; // just tapped: the speaker takes a moment to say so
      if (o.playing) delete held[o.key];
      // Music that stopped is gone at once, also when the speaker only says "paused" (as after "Hey Google, stop"). Paused with the button here: Play stays for two minutes.
      if (!o.tv && !o.playing && !(t - held[o.key] < PAUSED_MS)) return false;
      here[o.key] = 1; return true;
    });
    l.forEach(function (o) { if (!started[o.key]) { started[o.key] = t; if (!shut[o.key]) at = o.key; } if (shut[o.key] && t - shut[o.key] > 30000) { shut[o.key] = t; dirty = true; } });
    Object.keys(started).forEach(function (k) { if (!here[k]) delete started[k]; });
    Object.keys(shut).forEach(function (k) { if (!here[k] && t - shut[k] > AWAY_MS) { delete shut[k]; dirty = true; } }); // swiped away: back the next time it's used
    if (dirty) keepShut();
    return l.filter(function (o) { return !shut[o.key]; }).sort(function (a, b) { return started[b.key] - started[a.key] || (a.key < b.key ? -1 : 1); });
  }
  var ICON = { tv: 'M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5v2h8v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18z', music: 'M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z', play: 'M8 5v14l11-7z', pause: 'M6 5h4v14H6zm8 0h4v14h-4z', stop: 'M6 6h12v12H6z', next: 'M6 18l8.5-6L6 6zM16 6h2v12h-2z', prev: 'M18 6l-8.500 6 8.500 6zM6 6h2v12H6z', less: 'M5 11h14v2H5z', more: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z' };
  function svg(k) { return '<svg viewBox="0 0 24 24"><path d="' + ICON[k] + '"/></svg>'; }
  function btn(k, icon, label, cls) { return '<button class="btn ' + (cls || '') + '" data-pl="' + k + '" aria-label="' + label + '">' + svg(icon) + '</button>'; }
  function place() { // on a phone it is part of the page, under the clock; on the tablet it sits in the gap at the top
    var clock = document.querySelector('.home-left .clock'), slim = window.innerWidth <= 900;
    if (slim && el.previousElementSibling !== clock) clock.parentNode.insertBefore(el, clock.nextSibling);
    if (!slim && el.parentNode !== document.body) document.body.appendChild(el);
    fit(slim);
  }
  // On the tablet: one wide bar along the very top, up to the temperature.
  function fit(slim) {
    var page = U.$('pg-home').getBoundingClientRect().left, wide = bar(window.innerWidth, U.homeRight()); // (page: how far the home page still has to slide in)
    el.style.width = slim ? '' : wide + 'px';
    // "Can it be a bit see-through on the left so I can still see the time?" (31 December 2026): where it lies over the big clock it is, and its words begin beside the clock.
    var t = U.$('time'), r = document.createRange(), z = null, was = el.style.getPropertyValue('--time'), to = ''; if (t && !slim) { r.selectNodeContents(t); if (t.querySelector('small')) r.setEndBefore(t.querySelector('small')); z = r.getBoundingClientRect(); } // (only the time: the bar may lie over AM or PM)
    if (z && z.width && z.left - page < 200 && z.right - page < window.innerWidth * 0.4 && z.top < 61) to = Math.round(z.right - page - 26 + 16) + 'px';
    el.classList.toggle('peek', !!to); el.classList.toggle('tight', !!to && wide - parseInt(to, 10) < 560); if (to !== was) { el.style.setProperty('--time', to); if (drawn) far(); }
  }
  var cur = null;
  function draw(force) {
    var l = U.state.page === 'home' ? list() : [], i = Math.max(0, l.map(function (o) { return o.key; }).indexOf(at)), o = l[i];
    cur = o || null;
    if (holding > Date.now() && !force) return;
    if (o && drawn) place();
    var key = o ? JSON.stringify([o, i, l.length], function (k, v) { return k === 'level' ? v != null : v; }) : '';
    if (key === drawn) { if (o && o.vol && o.vol.level != null) slide(o.vol.level); return; } // only louder or softer: the card stays as it is, so a finger on a button never loses it
    drawn = key; el.className = 'playcard' + (o ? '' : ' hidden');
    if (!o) { el.innerHTML = ''; el.removeAttribute('data-fx'); return; }
    at = o.key; place();
    var v = o.vol, word = o.playing === false ? 'Paused' : o.tv ? 'On now' : 'Playing', kind = o.tv ? 'tv' : 'music';
    var html = '<div class="pl-top" data-pl="open"><span class="nt-ic' + (o.art ? ' art' : '') + '"' + (o.art ? ' style="background-image:url(&quot;' + esc(encodeURI(o.art)) + '&quot;)"' : '') + '>' + svg(kind) + '</span>' +
      '<div class="nd-txt"><small>' + esc(o.where) + ' · ' + word + '</small><b><i>' + esc(o.title) + '</i></b>' + (o.sub ? '<span>' + esc(o.sub) + '</span>' : '') + '</div>' +
      (l.length > 1 ? '<button class="pl-more" data-pl="other" aria-label="Next one playing">' + (i + 1) + '/' + l.length + ' ›</button>' : '') +
      (!o.pp || o.next || o.stop ? '' : o.playing === null ? btn('pause', 'pause', 'Pause') + btn('play', 'play', 'Play') : btn(o.playing ? 'pause' : 'play', o.playing ? 'pause' : 'play', o.playing ? 'Pause' : 'Play', 'primary')) + '</div>' +
      (o.pp && (o.next || o.stop) ? '<div class="pl-row pl-keys">' + (o.next ? btn('prev', 'prev', 'Back a track') : '') + btn(o.playing ? 'pause' : 'play', o.playing ? 'pause' : 'play', o.playing ? 'Pause' : 'Play', 'primary') +
        (o.stop ? btn('stop', 'stop', 'Stop') : '') + (o.next ? btn('next', 'next', 'Next track') : '') + '</div>' : '') +
      (v ? '<div class="pl-row">' + btn('down', 'less', 'Quieter') + (v.level != null ? '<input type="range" min="0" max="100" value="' + v.level + '" style="--p:' + v.level + '%" aria-label="Volume"><i class="pl-n">' + v.level + '</i>' : '<i class="pl-w">Volume</i>') + btn('up', 'more', 'Louder') + '</div>' : '');
    if (el.getAttribute('data-fx') !== kind) { el.setAttribute('data-fx', kind); el.innerHTML = U.cardFx(kind) + '<div class="pl-in"></div>'; } // the moving part carries on while the words change
    el.classList.toggle('still', o.playing === false);
    el.querySelector('.pl-in').innerHTML = html; far();
  }
  function far() { // the whole title, also a long one
    var b = el.querySelector('.nd-txt b'), i = b && b.firstChild, more = b ? Math.ceil(i.offsetWidth - b.clientWidth) : 0; if (!b) return;
    b.className = more > 1 ? 'far' : ''; b.style.setProperty('--far', -more + 'px'); b.style.setProperty('--t', Math.max(4, more / 18).toFixed(1) + 's');
  }
  function slide(n) { var r = el.querySelector('input'), t = el.querySelector('.pl-n'); if (r && t && t.textContent !== String(n)) { r.value = n; r.style.setProperty('--p', n + '%'); t.textContent = n; } }
  function level(n) {
    n = Math.max(0, Math.min(100, Math.round(n)));
    var d = cur.vol.tablet ? null : U.state.devices[cur.vol.id]; slide(n);
    if (d) d.state = Object.assign({}, d.state, { volume: n });
    holding = Date.now() + 2500; setTimeout(draw, 2600);
    if (cur.vol.tablet) { cur.vol.level = n; U.musicVolume(n); } else U.slideSend(cur.vol.id, 'volume', n);
  }
  el.addEventListener('click', function (e) {
    e.stopPropagation(); var done = pressed && e.detail; pressed = false; if (swiped || done) return;
    var b = e.target.closest('[data-pl]'); if (b) press(b);
  });
  // On the wall tablet a button does its work the moment it is touched, not when the finger comes off ("it's exactly when I press the buttons", 31 December 2026). On a phone the page
  // is scrolled over it, so there it is a tap.
  var pressed = false;
  el.addEventListener('pointerdown', function (e) { var b = e.target.closest('.pl-row [data-pl], .pl-more'); pressed = !!b && !e.button && window.innerWidth > 900; if (pressed) press(b); });
  function press(b) {
    var k = b.getAttribute('data-pl'), o = cur; if (!o) return;
    if (k === 'open') return o.key === 'spotify' ? HubMedia.open() : U.openSheet(o.key);
    if (k === 'next' || k === 'prev') {
      return void (o.next.spotify ? HubMedia.control(k === 'next' ? 'next' : 'previous') : U.act(o.next.id, k === 'next' ? 'next' : 'previous')).catch(function () {}); // (pressed three times is three tracks on)
    }
    if (k === 'other') { var l = list(), i = l.map(function (x) { return x.key; }).indexOf(o.key); at = l[(i + 1) % l.length].key; return draw(true); }
    if (k === 'up' || k === 'down') {
      if (o.vol.level != null) return level((o.vol.tablet ? o.vol.level : U.state.devices[o.vol.id].state.volume) + (k === 'up' ? 5 : -5));
      if (o.vol.spotify) return void HubMedia.control(o.vol[k]).catch(function () {});
      return void U.act(o.vol.id, 'key', o.vol[k]).catch(function () {});
    }
    // The button turns over at once, and back again if it didn't work.
    var id = o.pp.id, on = k === 'play', was = said[o.key], kept = held[o.key], mine = said[o.key] = { playing: on, till: Date.now() + 9000 };
    if (k === 'pause') held[o.key] = Date.now(); else delete held[o.key];
    var go = o.pp.spotify ? HubMedia.control(on ? 'resume' : 'pause') : k === 'stop' ? U.act(id, 'stop') : o.pp.keys ? U.act(id, 'key', on ? 'KEY_PLAY' : 'KEY_PAUSE') : U.act(id, k);
    draw(true); setTimeout(draw, 9100);
    go.catch(function () { if (said[o.key] !== mine) return; if (was) said[o.key] = was; else delete said[o.key]; if (kept) held[o.key] = kept; else delete held[o.key]; draw(true); });
  }
  el.addEventListener('input', function (e) { if (e.target.type === 'range' && cur) level(Number(e.target.value)); });
  ['touchstart', 'touchmove', 'touchend'].forEach(function (n) { el.addEventListener(n, function (e) { e.stopPropagation(); }, { passive: true }); }); // the page underneath must not turn too
  // Swiped away (sideways, or up on the tablet): gone until the next time something is put on there.
  var drag = null, swiped = false;
  el.addEventListener('pointerdown', function (e) { swiped = false; drag = pressed || e.target.closest('input') ? null : { x: e.clientX, y: e.clientY, key: cur && cur.key }; });
  window.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.x, dy = window.innerWidth > 900 ? Math.min(0, e.clientY - drag.y) : 0;
    if (!swiped && Math.abs(dx) < 12 && dy > -12) return;
    if (!swiped) { swiped = true; try { el.setPointerCapture(e.pointerId); } catch (x) {} }
    holding = Date.now() + 1500; el.style.transition = 'none';
    var side = Math.abs(dx) > -dy; el.style.translate = side ? dx + 'px 0' : '0 ' + dy + 'px'; el.style.opacity = String(Math.max(0.2, 1 - (side ? Math.abs(dx) / 400 : -dy / 200)));
  });
  var up = function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.x, dy = window.innerWidth > 900 ? e.clientY - drag.y : 0, key = drag.key, away = swiped && e.type === 'pointerup' && (Math.abs(dx) > 90 || dy < -24); drag = null;
    if (!swiped) return;
    setTimeout(function () { swiped = false; }, 50);
    el.style.transition = 'translate .22s, opacity .22s';
    if (away) { el.style.translate = Math.abs(dx) > 90 ? (dx > 0 ? 1 : -1) * window.innerWidth + 'px 0' : '0 -260px'; el.style.opacity = '0'; } else { el.style.translate = ''; el.style.opacity = ''; }
    holding = 0;
    if (away) setTimeout(function () { shut[key] = Date.now(); keepShut(); draw(true); el.style.transition = 'none'; el.style.translate = ''; el.style.opacity = ''; }, 230);
  };
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  window.addEventListener('resize', function () { if (cur) { place(); far(); } });
  setInterval(draw, 15000);
  if (root.MutationObserver && U.$('time')) new MutationObserver(function () { if (cur) place(); }).observe(U.$('time'), { childList: true, characterData: true, subtree: true }); // (10:00 is wider than 9:59)
  root.HubPlaying = { stepTo: stepTo, draw: draw, touch: function (x, y) { // the screen is dimmed, and somebody touches a button that shows through
    var b = cur && window.innerWidth > 900 && [].filter.call(el.querySelectorAll('.pl-row [data-pl], .pl-more'), function (n) { var r = n.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; })[0]; if (b) press(b);
  }, song: function () { return list().filter(function (o) { return o.vol && o.vol.tablet; })[0] || null; }, level: function (n) { if (cur && cur.vol && cur.vol.tablet) { cur.vol.level = n; slide(n); } }, tablet: tablet, levels: levels, everything: everything, share: share, boost: boost }; draw();
})(typeof window !== 'undefined' ? window : this);
