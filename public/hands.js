/* The music, louder or softer with a turn of the hand in front of the wall tablet's own camera. Off until somebody turns it on (Settings → Cameras).
   The camera is only on while music plays on this tablet and the hub is what's on its screen. (No note about it on the screen: "I don't want the notification saying that the camera is on", 31 December 2026. Settings says it.) The pictures go to
   hand/worker.js, beside the page, and no further: nothing is kept, nothing is sent. What a turn is, is in hand/turn.js. */
(function () {
  'use strict';
  var U = window.HubUI; if (!U) return;
  var $ = U.$, KEY = 'hubHand';
  var worker = null, ready = false, cam = null, asking = 0, busy = false, timer = 0, musicAt = 0, wait = 0, bad = 0, cover = false, problem = '', aim = null, was = 0, first = 0, shownAt = 0, seenAt = 0, movedAt = 0, going = 0, slow = [], sees = '';
  // A hand that touches the screen is busy with the screen: while it does, and for a moment after, no hand turns the music. ("I just got a false alert on the volume, I was just fiddling with the cameras", 31 December 2026)
  var TOUCHED = 1300, touchAt = 0, anew = false, beganAt = 0;
  function touching() { return Date.now() - touchAt < TOUCHED; }
  ['touchstart', 'touchmove', 'touchend', 'pointerdown'].forEach(function (ev) { document.addEventListener(ev, function () {
    touchAt = Date.now(); if (anew) return; anew = true; if (!shownAt) return;
    if (aim !== null && touchAt - beganAt < 1500) { louder(first, true); glide(first); } aim = null; shownAt = 1; hide(); // (it was on its way to the screen: what it did to the music is put back)
  }, { passive: true, capture: true }); });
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
    asking = 0; sees = ''; clearTimeout(timer); if (sound.want !== null) louder(sound.want, true); aim = null; hide(); if (!cam) return;
    cam.stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); }); cam.video.srcObject = null; cam = null;
  }
  // One picture at a time: the next goes when the last has been looked at and the worker has had its rest, and the camera has a new one. It is taken the moment it is there.
  function shoot(ms) {
    clearTimeout(timer); timer = setTimeout(function () {
      var c = cam; if (!c) return;
      if (busy || !ready || !c.video.videoWidth || touching()) return shoot(50);
      if (!c.news) { c.due = true; timer = setTimeout(function () { c.news = true; shoot(); }, 120); return; } // (a browser that doesn't say when one comes)
      busy = true; c.due = false;
      if (c.video.requestVideoFrameCallback) { c.news = false; c.video.requestVideoFrameCallback(function () { c.news = true; if (c.due && cam === c) { c.due = false; shoot(); } }); }
      createImageBitmap(c.video).then(function (b) { if (cam !== c) { b.close(); busy = false; return; } worker.postMessage({ pic: b, t: Date.now(), anew: anew }, [b]); if (!touching()) anew = false; }).catch(function () { busy = false; shoot(1000); });
    }, ms || 0);
  }
  function heard(r) {
    if (r.ready) { ready = true; return; }
    busy = false;
    if (r.error) { stop(); worker.terminate(); worker = null; ready = false; return fail('This tablet can\'t follow a hand: ' + r.error); }
    if (!cam) return;
    if (touching()) return shoot(50); // (looked at just before the finger came down)
    if (r.did !== 'still') { slow.push(r.ms); if (slow.length > 20) slow.shift(); }
    var now = r.did !== 'hand' ? (r.on ? sees : '') : r.on ? '✓ I see your hand. Turn it.' : r.why === 'open' ? 'I see your hand. Open it, fingers up.' : r.why === 'palm' ? 'I see your hand. Show the tablet your palm.' : r.why === 'close' ? 'I see your hand, but it is too close. Move it back a little.' : r.why === 'up' ? 'I see your hand. Hold it upright first.' : r.why === 'far' ? 'I see your hand, but it is too far away. Come a little closer.' : 'I see your hand. Hold it still for a moment.';
    if (now !== sees) { sees = now; say(); } // (its settings: why nothing happens)
    turned(r); shoot(r.wait);
  }

  // ---------- The music ----------
  // "The hand gauge is pretty fine, but then the volume's glitchy" (31 December 2026): the tablet has only some fifteen steps of loudness. Several of them at once is a bang, and a hand that
  // trembles on the edge between two goes to and fro between them. So: one step after the other, quickly, and to the next one only when the hand is well past the middle.
  var sound = { want: null, at: null, timer: 0, step: 0, end: false };
  function steps() { // how big its steps are: asked for a little more or less than it's at, it stays where it is when they are big ones
    var a = window.HubApp, l = a.volume(), d; a.setVolume(l > 50 ? l - 2 : l + 2); d = Math.abs(a.volume() - l); a.setVolume(l); return d < 0.5 || d > 7 ? 100 / 15 : Math.max(2, d);
  }
  function level() { var v = U.musicVolume(); return sound.want !== null && Math.abs(v - sound.at) < 1.5 ? sound.want : v; } // (between two of its steps it is what was asked for)
  function louder(v, now) { // now: this is what it stays at
    if (!sound.step) sound.step = steps(); if (sound.at === null) sound.at = U.musicVolume(); sound.want = v; sound.end = !!now; if (!sound.timer) stepping();
  }
  function stepping() {
    clearTimeout(sound.timer); sound.timer = 0; if (sound.want === null) return;
    var to = HubPlaying.stepTo(sound.at, sound.want, sound.step);
    if (to !== null) { sound.at = to; U.musicVolume(Math.round(sound.at)); sound.timer = setTimeout(stepping, 32); return; }
    if (sound.end) { var v = sound.want; quiet(); U.musicVolume(Math.round(v)); } // (the very number that shows is the one that is kept)
  }
  function quiet() { clearTimeout(sound.timer); sound.timer = 0; sound.want = sound.at = null; sound.end = false; }
  // The music goes along with the hand, look by look (turn.js says by how much). What turns out not to have been a turn is put back.
  function turned(r) {
    var to = aim, now;
    if (r.back && aim !== null) to = r.back === 2 ? first : was;
    if (r.move) {
      now = level(); if (to === null || (!r.back && Math.abs(to - now) > 1 && Date.now() - movedAt > 700)) to = now; // (moved some other way meanwhile)
      if (r.begin === 2) { first = to; beganAt = Date.now(); }
      to = Math.max(0, Math.min(100, to + r.move)); movedAt = Date.now(); if (Math.abs(r.move) > 0.4) going = r.move > 0 ? 1 : -1;
    }
    if (to !== aim) { aim = to; louder(to); }
    if (r.mark) was = aim === null ? level() : aim;
    var v = aim === null ? null : Math.round(aim);
    if (!r.on) { if (v !== null) louder(aim, true); aim = null; if (v !== null) glide(v); return hide(); }
    if (r.did === 'hand') { seenAt = Date.now(); clearTimeout(hide.t); show(v === null ? Math.round(level()) : v, r.turn); } else { if (v !== null) glide(v); if (Date.now() - seenAt > 350) { if (v !== null && sound.want !== null) louder(aim, true); hide(); } } // the hand is gone: what it says now is what it stays at
  }
  // The gauge: round its edge a mark for every two hundredths, inside that the arc, and in the middle a knob that turns with the hand. ("Make the gauges better, more professional", 31 December 2026)
  var A0 = -135, SPAN = 270, LEN = 0, ticks = [], lit = -1;
  function spot(r, deg) { var a = deg * Math.PI / 180; return (200 + r * Math.sin(a)).toFixed(2) + ' ' + (200 - r * Math.cos(a)).toFixed(2); }
  function build(el) {
    var arc = 'M' + spot(150, A0) + 'A150 150 0 1 1 ' + spot(150, A0 + SPAN), h = '', k; LEN = 150 * SPAN * Math.PI / 180;
    for (k = 0; k <= 50; k++) h += '<path class="hd-t' + (k % 5 ? '' : ' big') + '" d="M' + spot(k % 5 ? 172 : 169, A0 + SPAN * k / 50) + 'L' + spot(180, A0 + SPAN * k / 50) + '"/>';
    var grip = ''; for (k = 0; k < 72; k++) grip += 'M' + spot(119, k * 5) + 'L' + spot(125, k * 5);
    el.innerHTML = '<svg viewBox="0 0 400 400"><defs><linearGradient id="hdG" x1="0" y1="1" x2="1" y2="0"><stop class="hd-g1" offset="0"/><stop class="hd-g2" offset=".55"/><stop class="hd-g3" offset="1"/></linearGradient><radialGradient id="hdK" cx=".5" cy=".28" r=".8"><stop class="hd-k1" offset="0"/><stop class="hd-k2" offset="1"/></radialGradient></defs>' +
      '<g>' + h + '</g><path class="hd-track" d="' + arc + '"/><path class="hd-glow" d="' + arc + '"/><path class="hd-arc" d="' + arc + '"/><g class="hd-cap"><circle class="hd-halo" cx="200" cy="50" r="17"/><circle cx="200" cy="50" r="10"/></g>' +
      '<circle class="hd-knob" cx="200" cy="200" r="126"/><g class="hd-turn"><path class="hd-grip" d="' + grip + '"/><path class="hd-mark" d="M200 78.5V86"/></g><circle class="hd-face" cx="200" cy="200" r="110"/></svg>' +
      '<div class="hd-mid"><b></b></div><span></span>';
    ticks = [].slice.call(el.querySelectorAll('.hd-t')); lit = -1;
  }
  function gauge(v, turn) {
    var el = $('handDial'), n = Math.round(v), k; if (!el.firstChild) return;
    [].forEach.call(el.querySelectorAll('.hd-arc, .hd-glow'), function (p) { p.style.strokeDasharray = (LEN * v / 100).toFixed(1) + ' 2000'; p.style.opacity = v > 0.3 ? '' : 0; });
    el.querySelector('.hd-cap').style.transform = 'rotate(' + (A0 + SPAN * v / 100).toFixed(2) + 'deg)'; el.querySelector('.hd-turn').style.transform = 'rotate(' + turn.toFixed(2) + 'deg)';
    var on = v > 0.3 ? Math.floor(v / 2 + 0.01) : -1; if (on !== lit) { lit = on; for (k = 0; k < ticks.length; k++) ticks[k].classList.toggle('on', k <= on); }
    var b = el.querySelector('b'), s = n ? n + '<i>%</i>' : 'Off'; if (b._s !== s) b.innerHTML = b._s = s;
  }
  // The number, its arc and the bar at the top move as one, evenly, however many looks a second there are. The knob goes along with the hand.
  var goal = null, shown = null, frame = 0, aimed = 0, lean = 0, tick = 0;
  function glide(v) { goal = v; if (shown === null) shown = v; if (!frame) { tick = 0; step(); } }
  function step() { // (as quick on every screen, however many pictures a second it shows: there within a twentieth of a second)
    var now = performance.now(), k = 1 - Math.exp(-(tick ? Math.min(60, now - tick) : 16) / 20), d = goal - shown, e = aimed - lean; tick = now; shown = Math.abs(d) < 0.3 ? goal : shown + d * k; lean = Math.abs(e) < 0.3 ? aimed : lean + e * k;
    gauge(shown, lean); if (window.HubPlaying && HubPlaying.level) HubPlaying.level(Math.round(shown));
    frame = shown === goal && lean === aimed ? 0 : requestAnimationFrame(step);
  }
  function show(v, turn) {
    var el = $('handDial'), now = Date.now(); if (!el.firstChild) build(el); if (!shownAt) { shown = null; lean = 0; movedAt = 0; } shownAt = now;
    aimed = Math.max(-100, Math.min(100, turn)); el.className = 'hand-dial'; glide(v);
    var say = !movedAt ? 'Turn your hand' : now - movedAt > 700 ? 'Music' : going > 0 ? (v === 100 ? 'Loudest' : 'Louder') : 'Softer', s = el.lastChild; if (s.textContent !== say) s.textContent = say;
  }
  function hide() { if (shownAt && Date.now() - shownAt > 700) { shownAt = 0; var el = $('handDial'); el.className = 'hand-dial bye'; clearTimeout(hide.o); hide.o = setTimeout(function () { if (!shownAt) el.className = 'hand-dial hidden'; }, 220); } else if (shownAt) { clearTimeout(hide.t); hide.t = setTimeout(hide, 720); } }

  function check() { if (want()) start(); else if (cam || asking) stop(); else if (!worker && isOn() && can() && !document.hidden && Date.now() > wait) wake(); say(); }
  setInterval(check, 300);
  window.addEventListener('focus', function () { cover = false; }); // the window that lay over the hub was closed
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else check(); }); // (back on the hub: the camera comes on at once)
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
      return h + '<div class="sub">Hold an open hand up in front of the tablet, a foot or two away, with your palm to the screen, fingers spread and pointing up and a little higher than the middle of the screen. The gauge shows as it comes up. Turn it <b>clockwise</b> for louder and <b>anticlockwise</b> for softer: the music goes along with your hand, both ways. Hold it far round and it goes on by itself. Take your hand away when it sounds right. It changes the music only.</div><div class="sub"><b>The hub has to be on the screen</b>, not the Spotify app: start the music in Spotify, then press the Home button.</div>' +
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
