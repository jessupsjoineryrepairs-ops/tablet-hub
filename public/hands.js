/* The music, louder or softer with a turn of the hand in front of the wall tablet's own camera. Off until somebody turns it on (Settings → Cameras).
   The camera is only on while music plays on this tablet and the hub is what's on its screen. (No note about it on the screen: "I don't want the notification saying that the camera is on", 31 December 2026. Settings says it.) The pictures go to
   hand/worker.js, beside the page, and no further: nothing is kept, nothing is sent. What a turn is, is in hand/turn.js. */
(function () {
  'use strict';
  var U = window.HubUI; if (!U) return;
  var $ = U.$, KEY = 'hubHand';
  var worker = null, ready = false, cam = null, asking = 0, busy = false, timer = 0, musicAt = 0, wait = 0, bad = 0, cover = false, problem = '', aim = null, was = 0, first = 0, shownAt = 0, seenAt = 0, movedAt = 0, going = 0, slow = [], sees = '';
  function isOn() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function trying() { var el = $('handSay'); return !!el && el.offsetParent !== null; } // its settings are open: it can be tried there without music
  function can() { return U.onTablet() && window.HubMedia && HubMedia.hears() && U.musicVolume() != null; }
  function want() {
    var t = Date.now(); if (!isOn() || !can() || document.hidden || U.camBusy() || U.state.selfie) return false; // (a photo is being taken: selfie.js)
    if (HubMedia.onTablet()) musicAt = t;
    return trying() || (t - musicAt < 8000 && !cover); // (between two songs it stays on. Also when the screen is dimmed for the night: with music on, somebody is there)
  }
  function say() {
    var el = $('handSay'); if (!el) return;
    var ms = slow.length ? Math.round(slow.reduce(function (a, b) { return a + b; }, 0) / slow.length) : 0;
    el.textContent = problem ? problem : !isOn() ? '' : cam && ready ? (sees || 'The camera is on, so you can try it now. No hand in sight yet.') + (ms ? ' (Each look takes ' + ms + ' ms.)' : '') : U.camBusy() ? 'Someone is looking through the tablet, so this waits.' : U.state.selfie ? 'This waits until the photo is taken.' : 'Starting the camera…';
  }

  // ---------- The camera and the worker ----------
  function wake() { // the worker, with its networks: it stays, so that only the camera has to start when music does
    if (worker) return;
    ready = false; worker = new Worker('hand/worker.js');
    worker.onmessage = function (e) { heard(e.data); }; worker.onerror = function (e) { heard({ error: e.message || 'the worker stopped' }); };
  }
  function start() {
    if (cam || asking || Date.now() < wait) return;
    var no = asking = Date.now(); wake();
    U.frontCam({ frameRate: { ideal: 30, max: 30 } }).then(function (st) {
      if (asking !== no) return st.getTracks().forEach(function (t) { t.stop(); }); // no longer wanted
      asking = 0; bad = 0; problem = ''; try { localStorage.setItem('hubCamOk', '1'); } catch (e) {}
      var v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = st;
      var c = cam = { stream: st, video: v, news: true };
      st.getTracks()[0].onended = function () { if (cam === c) { stop(); wait = Date.now() + 3000; } }; // another app took it
      return v.play().then(function () { if (cam === c) { worker.postMessage({ fresh: true }); shoot(); } });
    }).catch(function (e) { if (asking === no) asking = 0; stop(); if (++bad < 3) { wait = Date.now() + 1200; return; } fail((e && e.message) || 'The tablet\'s camera wouldn\'t start.'); });
  }
  function fail(why) { problem = why; wait = Date.now() + 60000; console.warn('[hand] ' + why); say(); }
  function stop() {
    asking = 0; sees = ''; clearTimeout(timer); hide(); if (!cam) return;
    cam.stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); }); cam.video.srcObject = null; cam = null;
  }
  // One picture at a time: the next goes when the last has been looked at and the worker has had its rest, and the camera has a new one. It is taken the moment it is there.
  function shoot(ms) {
    clearTimeout(timer); timer = setTimeout(function () {
      var c = cam; if (!c) return;
      if (busy || !ready || !c.video.videoWidth) return shoot(50);
      if (!c.news) { c.due = true; timer = setTimeout(function () { c.news = true; shoot(); }, 120); return; } // (a browser that doesn't say when one comes)
      busy = true; c.due = false;
      if (c.video.requestVideoFrameCallback) { c.news = false; c.video.requestVideoFrameCallback(function () { c.news = true; if (c.due && cam === c) { c.due = false; shoot(); } }); }
      createImageBitmap(c.video).then(function (b) { if (cam !== c) { b.close(); busy = false; return; } worker.postMessage({ pic: b, t: Date.now() }, [b]); }).catch(function () { busy = false; shoot(1000); });
    }, ms || 0);
  }
  function heard(r) {
    if (r.ready) { ready = true; return; }
    busy = false;
    if (r.error) { stop(); worker.terminate(); worker = null; ready = false; return fail('This tablet can\'t follow a hand: ' + r.error); }
    if (!cam) return;
    if (r.did !== 'still') { slow.push(r.ms); if (slow.length > 20) slow.shift(); }
    var now = r.did !== 'hand' ? (r.on ? sees : '') : r.on ? '✓ I see your hand. Turn it.' : r.why === 'open' ? 'I see your hand. Open it, fingers up.' : r.why === 'close' ? 'I see your hand, but it is too close. Move it back a little.' : r.why === 'up' ? 'I see your hand. Hold it upright first.' : r.why === 'far' ? 'I see your hand, but it is too far away. Come a little closer.' : 'I see your hand. Hold it still for a moment.';
    if (now !== sees) { sees = now; say(); } // (its settings: why nothing happens)
    turned(r); shoot(r.wait);
  }

  // ---------- The music ----------
  // The music goes along with the hand, look by look (turn.js says by how much). What turns out not to have been a turn is put back.
  function turned(r) {
    var to = aim, now;
    if (r.back && aim !== null) to = r.back === 2 ? first : was;
    if (r.move) {
      now = U.musicVolume(); if (to === null || (!r.back && Math.abs(to - now) > 1 && Date.now() - movedAt > 700)) to = now; // (moved some other way meanwhile)
      if (r.begin === 2) first = to;
      to = Math.max(0, Math.min(100, to + r.move)); movedAt = Date.now(); if (Math.abs(r.move) > 0.4) going = r.move > 0 ? 1 : -1;
    }
    if (to !== aim) { var old = aim; aim = to; if (old === null || Math.round(old) !== Math.round(to)) U.musicVolume(Math.round(to)); }
    if (r.mark) was = aim === null ? U.musicVolume() : aim;
    var v = aim === null ? null : Math.round(aim);
    if (!r.on) { aim = null; if (v !== null) glide(v); return hide(); }
    if (r.did === 'hand') { seenAt = Date.now(); clearTimeout(hide.t); show(v === null ? U.musicVolume() : v, r.turn); } else { if (v !== null) glide(v); if (Date.now() - seenAt > 350) hide(); } // the hand is gone: what it says now is what it stays at
  }
  // The number, its ring and the bar at the top move as one, evenly, however many looks a second there are.
  var goal = null, shown = null, frame = 0;
  function glide(v) { goal = v; if (shown === null) shown = v; if (!frame) step(); }
  function step() {
    var d = goal - shown; shown = Math.abs(d) < 0.6 ? goal : shown + d * 0.35; var n = Math.round(shown), el = $('handDial'), b = el.querySelector('b');
    if (b) { el.style.setProperty('--hv', shown.toFixed(1) + '%'); b.textContent = n ? n + '%' : 'Off'; }
    if (window.HubPlaying && HubPlaying.level) HubPlaying.level(n);
    frame = shown === goal ? 0 : requestAnimationFrame(step);
  }
  function show(v, turn) {
    var el = $('handDial'); if (!shownAt) shown = null; shownAt = Date.now();
    if (!el.firstChild) el.innerHTML = '<div class="hd-ring"><i></i><b></b><small>Music</small></div><span></span>';
    el.className = 'hand-dial'; glide(v); el.style.setProperty('--turn', Math.max(-70, Math.min(70, turn)) + 'deg');
    el.lastChild.textContent = Date.now() - movedAt > 700 ? 'Turn your hand' : going > 0 ? (v === 100 ? 'As loud as it goes' : 'Louder') : 'Softer';
  }
  function hide() { if (shownAt && Date.now() - shownAt > 700) { shownAt = 0; $('handDial').className = 'hand-dial hidden'; } else if (shownAt) { clearTimeout(hide.t); hide.t = setTimeout(hide, 720); } }

  function check() { if (want()) start(); else if (cam || asking) stop(); else if (!worker && isOn() && can() && !document.hidden && Date.now() > wait) wake(); say(); }
  setInterval(check, 300);
  window.addEventListener('focus', function () { cover = false; }); // the window that lay over the hub was closed
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); });
  document.addEventListener('hubselfie', function (e) { if (e.detail && e.detail.on) stop(); else { wait = Date.now() + 250; setTimeout(check, 260); } }); // before the photo's own camera starts, and right after it
  document.addEventListener('pointerdown', function () { cover = false; }, true); // the hub itself is touched, so nothing lies over it

  window.HubHand = {
    free: stop,
    // Someone looks through the tablet: its camera goes over to that as it is, still on (null: it wasn't).
    give: function () { var c = cam, t = c && c.stream.getVideoTracks()[0]; if (!t || t.readyState !== 'live') { stop(); return null; } t.onended = null; c.video.srcObject = null; cam = null; stop(); return c.stream; },
    covered: function () { cover = true; stop(); },
    settings: function () {
      var h = '<h3>Turn the music with your hand</h3>';
      if (!can()) return h + '<div class="sub">The Home app needs updating first: Settings → More → Update the Home app.</div>';
      return h + '<div class="sub">Hold an open hand up in front of the tablet, a foot or two away, fingers spread and pointing up and a little higher than the middle of the screen. Keep it still until the dial shows. Nothing happens before that. Turn it <b>clockwise</b> for louder and <b>anticlockwise</b> for softer: the music goes along with your hand, both ways. Hold it far round and it goes on by itself. Take your hand away when it sounds right. It changes the music only.</div><div class="sub"><b>The hub has to be on the screen</b>, not the Spotify app: start the music in Spotify, then press the Home button.</div>' +
        '<div class="row"><button class="btn ' + (isOn() ? '' : 'primary') + '" data-hand="' + (isOn() ? 'off' : 'on') + '">' + (isOn() ? 'Turn it off' : 'Turn it on') + '</button></div><div id="handSay" class="sub"></div>' +
        U.how('handcam', 'When the camera is on', 'Only while music plays on this tablet and the hub is on its screen. It goes off a few seconds after the music stops, and at once when another app is opened. The tablet looks at the pictures itself: none is saved or sent anywhere.');
    },
    tap: function (b) {
      problem = ''; wait = bad = 0; var on = b.getAttribute('data-hand') === 'on';
      try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) {}
      if (!on) { stop(); if (worker) { worker.terminate(); worker = null; ready = busy = false; } slow = []; }
      U.renderSettings(); if (on && want()) start(); say();
    }
  };
})();
