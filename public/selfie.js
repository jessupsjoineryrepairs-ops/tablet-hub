/* Taking a photo with the wall tablet's front camera, for a note on the home screen (notes.js). HubSelfie.take(done) opens the camera over the
   whole screen; done gets { blob, url, ratio, canvas } once a photo is chosen, and nothing when the window is closed.
   The camera is on only while its picture is showing: it goes off when the photo is taken, at Close, when the tablet's screen goes to something
   else, and by itself after a minute without a touch. The photo stays in this page's memory until the note is put up.
   While it's open HubUI.state.selfie is true, and the document says so ('hubselfie', detail { on }): whatever else watches the camera (hand
   signals) should let go of it and ignore what it sees until then. */
(function () {
  'use strict';
  var U = window.HubUI, COUNT = 3, QUIET = 60000, LEFT = 120000, BIG = 1600, now = null;
  function can() { return U.onTablet() && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  function off(s) { if (s.stream) s.stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); }); s.stream = null; s.video.srcObject = null; clearInterval(s.count); s.count = 0; }
  function drop(s) { if (s.shot && s.shot.url) URL.revokeObjectURL(s.shot.url); s.shot = null; }
  function close(why) {
    var s = now; if (!s) return; now = null;
    off(s); drop(s); clearInterval(s.watch); s.el.remove();
    ['pointerdown', 'keydown'].forEach(function (n) { document.removeEventListener(n, s.touched, true); });
    document.removeEventListener('visibilitychange', s.hid); window.removeEventListener('pagehide', s.hid);
    U.state.selfie = false; document.dispatchEvent(new CustomEvent('hubselfie', { detail: { on: false } }));
    if (why) U.toast(why);
  }
  function show(s, at, msg) { s.at = at; s.touch = Date.now(); s.el.className = 'selfie ' + at.replace(/\w+/g, 'is-$&'); s.say.textContent = msg || ''; }
  function start(s) {
    drop(s); show(s, 'wait', 'Switching the camera on…');
    U.frontCam({ width: { ideal: 1600 }, height: { ideal: 1200 }, frameRate: { ideal: 24, max: 30 } }).then(function (st) {
      if (now !== s || s.at !== 'wait') return st.getTracks().forEach(function (t) { t.stop(); }); // closed in the meantime
      s.stream = st; s.video.srcObject = st;
      st.getTracks().forEach(function (t) { t.onended = function () { if (now === s && s.stream === st) { off(s); show(s, 'bad', 'The camera stopped. Another app may be using it.'); } }; });
      return s.video.play().then(function () { if (now === s && s.stream === st) { try { localStorage.setItem('hubCamOk', '1'); } catch (e) {} show(s, 'live'); } });
    }).catch(function (e) { if (now !== s) return; off(s); show(s, 'bad', window.HubApp && !HubApp.hasCamera ? 'The Home app needs updating first: Settings → More → Update the Home app.' : e.message || 'The tablet\'s camera wouldn\'t start.'); });
  }
  function shutter(s) {
    if (s.count) { clearInterval(s.count); s.count = 0; return show(s, 'live'); } // a second tap: not yet
    var n = COUNT; show(s, 'live counting', String(n));
    s.count = setInterval(function () { if (--n > 0) { s.say.textContent = String(n); return; } clearInterval(s.count); s.count = 0; shoot(s); }, 1000);
  }
  // The very picture that was drawn is what shows, at once. Making a file of it comes after, and in one go: canvas.toBlob() waits until the page has
  // nothing else to do, and with the music and the lights moving that took five seconds and more, with a white screen all the while (31 December 2026).
  function shoot(s) {
    var v = s.video, w = v.videoWidth, h = v.videoHeight, st = s.stream; if (now !== s || !st) return;
    if (!w || !h) return show(s, 'live');
    var k = Math.min(1, BIG / Math.max(w, h)), c = s.still; c.width = Math.round(w * k); c.height = Math.round(h * k);
    try { s.pen.drawImage(v, 0, 0, c.width, c.height); } catch (e) { return show(s, 'bad', 'That photo didn\'t work. Try again.'); } // the right way round, so that words on a shirt can be read; only the live picture is a mirror
    s.stream = null; s.shot = { ratio: w / h, canvas: c }; show(s, 'shot');
    st.getTracks().forEach(function (t) { t.onended = null; }); setTimeout(function () { st.getTracks().forEach(function (t) { t.stop(); }); if (!s.stream) s.video.srcObject = null; }, 60); // the camera goes off right behind it: some take a moment, and the photo doesn't wait for that
    setTimeout(function () { if (now === s && s.shot && s.shot.canvas === c) file(s.shot); }, 300);
  }
  function file(shot) {
    if (shot.blob) return shot;
    var b = atob(shot.canvas.toDataURL('image/jpeg', 0.86).split(',')[1]), u = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    shot.blob = new Blob([u], { type: 'image/jpeg' }); shot.url = URL.createObjectURL(shot.blob); return shot;
  }
  function take(done) {
    if (now) close();
    var el = document.createElement('div'), s = now = { el: el, count: 0, shot: null, stream: null, touch: Date.now() };
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Take a photo');
    el.innerHTML = '<video muted playsinline></video><canvas role="img" aria-label="Your photo"></canvas><div class="selfie-on"><i></i>Camera on</div><div class="selfie-say" role="status"></div><button class="selfie-close" data-s="close">Close</button>' +
      '<button class="selfie-go" data-s="go" aria-label="Take the photo"><i></i></button><div class="selfie-pick"><button class="btn light" data-s="again">Take another</button><button class="btn primary" data-s="use">Use this photo</button></div><button class="btn light selfie-retry" data-s="again">Try again</button>';
    s.video = el.querySelector('video'); s.video.muted = true; s.still = el.querySelector('canvas'); s.pen = s.still.getContext('2d', { willReadFrequently: true }); s.say = el.querySelector('.selfie-say');
    document.body.appendChild(el);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-s]'), k = b && b.getAttribute('data-s'); if (now !== s || !k) return;
      if (k === 'close') close();
      else if (k === 'go') { if (s.stream) shutter(s); }
      else if (k === 'again') start(s);
      else if (k === 'use' && s.shot) { var shot = file(s.shot); s.shot = null; close(); done(shot); }
    });
    ['touchstart', 'touchmove', 'touchend'].forEach(function (n) { el.addEventListener(n, function (e) { e.stopPropagation(); }, { passive: true }); }); // the pages underneath must not swipe along
    s.touched = function () { s.touch = Date.now(); }; ['pointerdown', 'keydown'].forEach(function (n) { document.addEventListener(n, s.touched, true); });
    s.hid = function (e) { if (document.hidden || e.type === 'pagehide') close(); }; document.addEventListener('visibilitychange', s.hid); window.addEventListener('pagehide', s.hid);
    s.watch = setInterval(function () { if (s.count) return; var q = Date.now() - s.touch; if (s.stream ? q > QUIET : q > LEFT) close(s.stream ? 'The camera switched itself off.' : 'The photo wasn\'t used, so it\'s gone.'); }, 1000);
    U.state.selfie = true; document.dispatchEvent(new CustomEvent('hubselfie', { detail: { on: true } }));
    start(s);
  }
  window.HubSelfie = { can: can, take: take, close: close };
})();
