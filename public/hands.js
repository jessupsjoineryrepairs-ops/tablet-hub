/* The music, louder or softer with a turn of the hand in front of the wall tablet's own camera. Off until somebody turns it on (Cam Feed → Settings).
   The camera is only on while music plays on this tablet and the hub is what's on its screen. (No note about it on the screen: "I don't want the notification saying that the camera is on", 31 December 2026. Settings says it.) The pictures go to
   hand/worker.js, beside the page, and no further: nothing is kept, nothing is sent. What a turn is, is in hand/turn.js. */
(function () {
  'use strict';
  var U = window.HubUI; if (!U) return;
  var $ = U.$, KEY = 'hubHand';
  var worker = null, ready = false, cam = null, asking = 0, busy = false, timer = 0, musicAt = 0, wait = 0, bad = 0, cover = false, problem = '', aim = null, was = 0, first = 0, shownAt = 0, seenAt = 0, movedAt = 0, going = 0, slow = [], sees = '';
  // A hand that touches the screen is busy with the screen: while it does, and for a moment after, no hand turns the music. ("I just got a false alert on the volume, I was just fiddling with the cameras", 31 December 2026)
  var TOUCHED = 1300, touchAt = 0, anew = false, beganAt = 0;
  // While the lights panel is open whoever is there has their hand on the screen, and following a hand in the air takes the tablet's strength from the colours that glide by there. So it waits until the panel
  // closes (by itself after a minute), unless a hand is turning the music right now. The camera stays as it is, or it would have to start anew each time. (2 January 2027)
  function waits() { return U.lightsOpen() && !shownAt; }
  function touching() { return Date.now() - touchAt < TOUCHED; }
  ['touchstart', 'touchmove', 'touchend', 'pointerdown'].forEach(function (ev) { document.addEventListener(ev, function () {
    touchAt = Date.now(); if (anew) return; anew = true; if (!shownAt) return;
    if (aim !== null && touchAt - beganAt < 1500) { louder(first, true); glide(first); } aim = null; shownAt = 1; hide(); // (it was on its way to the screen: what it did to the music is put back)
  }, { passive: true, capture: true }); });
  function isOn() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function trying() { var el = $('handSay'); return !!el && el.offsetParent !== null; } // its settings are open: it can be tried there without music
  function can() { return U.onTablet() && window.HubMedia && HubMedia.hears() && U.musicVolume() != null; }
  function want() {
    var t = Date.now(); if (!isOn() || !can() || document.hidden || U.camBusy() || U.state.selfie || (window.HubRain && HubRain.look()) || (window.HubNights && HubNights.plays())) return false; // (a photo is being taken: selfie.js; or the live map is open, or a recording plays, which needs the tablet's attention: a hand doesn't turn the music then)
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
    if (cam || asking || Date.now() < wait || waits()) return;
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
      if (waits()) return shoot(300);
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
  // The gauge: round its edge a mark for every two hundredths, inside that the arc, and in the middle a knob that turns with the hand. ("Make the gauges better, more professional" and "make it even
  // better, like the UI", 31 December 2026.) It is in layers: what stands still is drawn once, the knob and the arc's end are only turned, and just the arc itself is drawn anew.
  var A0 = -135, SPAN = 270, LEN = 0, ticks = [], lit = -1, P = null;
  function spot(r, deg) { var a = deg * Math.PI / 180; return (200 + r * Math.sin(a)).toFixed(2) + ' ' + (200 - r * Math.cos(a)).toFixed(2); }
  function marks(name) { for (var h = '', k = 0; k <= 50; k++) h += '<path class="' + name + (k % 5 ? '' : ' big') + '" d="M' + spot(k % 5 ? 175 : 171, A0 + SPAN * k / 50) + 'L' + spot(183, A0 + SPAN * k / 50) + '"/>'; return h; }
  function build(el) {
    var arc = 'M' + spot(151, A0) + 'A151 151 0 1 1 ' + spot(151, A0 + SPAN), grip = '', k, svg = function (c, x) { return '<svg class="' + c + '" viewBox="0 0 400 400">' + x + '</svg>'; }; LEN = 151 * SPAN * Math.PI / 180;
    for (k = 0; k < 90; k++) if (k > 1 && k < 89) grip += 'M' + spot(119.5, k * 4) + 'L' + spot(125.5, k * 4);
    el.innerHTML = '<i class="hd-back"></i><i class="hd-disc"></i>' + svg('hd-base', marks('hd-t') + '<path class="hd-track" d="' + arc + '"/>') +
      svg('hd-live', '<defs><linearGradient id="hdG" x1="0" y1="1" x2="1" y2="0"><stop class="hd-g1" offset="0"/><stop class="hd-g2" offset=".55"/><stop class="hd-g3" offset="1"/></linearGradient></defs>' + marks('hd-u') + '<path class="hd-glow" d="' + arc + '"/><path class="hd-arc" d="' + arc + '"/>') +
      '<div class="hd-cap"><i></i></div><div class="hd-knob"></div>' + svg('hd-turn', '<path class="hd-grip" d="' + grip + '"/><path class="hd-mark" d="M200 76.5V88"/>') +
      '<div class="hd-face"><i class="hd-art"></i><svg class="hd-spk" viewBox="0 0 34 24"><path class="on" d="M3 9v6h4l6 5V4L7 9z"/><path class="w" d="M17 9.2a4 4 0 0 1 0 5.6"/><path class="w" d="M20.4 6.4a8 8 0 0 1 0 11.2"/><path class="w" d="M23.8 3.6a12 12 0 0 1 0 16.8"/></svg><b></b><small></small></div>' +
      '<div class="hd-say"><svg viewBox="0 0 20 12"><path d="M7 1L2 6l5 5"/><path d="M15 1l-5 5 5 5"/></svg><span></span><svg viewBox="0 0 20 12"><path d="M5 1l5 5-5 5"/><path d="M13 1l5 5-5 5"/></svg></div>';
    var q = function (c) { return el.querySelector(c); };
    P = { arc: [q('.hd-arc'), q('.hd-glow')], cap: q('.hd-cap'), turn: q('.hd-turn'), num: q('b'), say: q('.hd-say'), word: q('.hd-say span'), song: q('small'), art: q('.hd-art'), waves: [].slice.call(el.querySelectorAll('.hd-spk .w')) };
    ticks = [].slice.call(el.querySelectorAll('.hd-u')); lit = -1;
  }
  function gauge(v, turn) {
    var n = Math.round(v), k; if (!P) return;
    P.arc.forEach(function (p) { p.style.strokeDasharray = (LEN * v / 100).toFixed(1) + ' 2000'; p.style.opacity = v > 0.3 ? '' : 0; });
    P.cap.style.transform = 'rotate(' + (A0 + SPAN * v / 100).toFixed(2) + 'deg)'; P.turn.style.transform = 'rotate(' + turn.toFixed(2) + 'deg)';
    var on = v > 0.3 ? Math.floor(v / 2 + 0.01) : -1; if (on !== lit) { lit = on; for (k = 0; k < ticks.length; k++) ticks[k].classList.toggle('on', k <= on); P.waves.forEach(function (w, i) { w.classList.toggle('on', n > [0, 33, 66][i]); }); }
    var s = n ? n + '<i>%</i>' : 'Off'; if (P.num._s !== s) P.num.innerHTML = P.num._s = s;
  }
  function song() { // what plays, small, under the number
    var o = window.HubPlaying && HubPlaying.song ? HubPlaying.song() : null, t = o && o.title !== 'Music on this tablet' ? o.title : '', a = (o && o.art) || '';
    if (P.song.textContent !== t) P.song.textContent = t; if (P.art._a !== a) { P.art._a = a; P.art.style.backgroundImage = a ? 'url("' + encodeURI(a) + '")' : ''; P.art.className = 'hd-art' + (a ? ' in' : ''); }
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
    var el = $('handDial'), now = Date.now(); if (!el.firstChild) build(el); if (!shownAt) { shown = null; lean = 0; movedAt = 0; song(); } shownAt = now;
    aimed = Math.max(-100, Math.min(100, turn)); if (el.className !== 'hand-dial') el.className = 'hand-dial'; glide(v);
    var idle = !movedAt || now - movedAt > 700, say = !movedAt ? 'Turn your hand' : idle ? 'Music' : going > 0 ? (v === 100 ? 'Loudest' : 'Louder') : 'Softer', way = 'hd-say' + (!movedAt ? ' both' : idle ? '' : going > 0 ? ' up' : ' down');
    if (P.word.textContent !== say) P.word.textContent = say; if (P.say.className !== way) P.say.className = way;
  }
  function hide() { if (shownAt && Date.now() - shownAt > 700) { shownAt = 0; var el = $('handDial'); el.className = 'hand-dial bye'; clearTimeout(hide.o); hide.o = setTimeout(function () { if (!shownAt) el.className = 'hand-dial hidden'; }, 220); } else if (shownAt) { clearTimeout(hide.t); hide.t = setTimeout(hide, 720); } }

  function check() { if (want()) start(); else if (cam || asking) stop(); else if (!worker && !waits() && isOn() && can() && !document.hidden && Date.now() > wait) wake(); say(); }
  var skipped = 0; setInterval(function () { if (waits() && ++skipped % 10) return; check(); }, 300); // (asking the tablet what plays and how loud takes it a moment each time)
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
