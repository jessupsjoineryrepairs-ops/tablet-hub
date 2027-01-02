/* Wall Tablet Hub dashboard. Plain JavaScript (ES2017, no build step) so it runs on the tablet's own browser.
   Pages: Home (photos, clock, weather, rooms, today, shopping) · Cameras (live wall) · Rooms · Calendar · Shopping. */
(function () {
  'use strict';

  var state = { devices: {}, rooms: [], settings: {}, scan: {}, room: null, openId: null, version: '', accounts: [], sheetMode: 'device', account: null, groupEdit: null,
    automation: { scenes: [], schedules: [] }, assistant: {}, autoEdit: null, page: 'home',
    weather: { configured: false }, weatherSettings: {}, photos: { albums: [], photos: [], seconds: 30 },
    google: { configured: false, signedIn: false, calendars: [], events: [], shopping: { items: [] } }, live: {}, setTab: 'home', calDay: null, calView: (function () { try { return localStorage.getItem('calView') || 'month'; } catch (e) { return 'month'; } })() };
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
    fan: 'M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm0-9c-2.6 0-4 1.6-4 3.5 0 1.7 1.2 3.1 3 3.4V9.5c-.6-.2-1-.7-1-1.3 0-.8.7-1.2 2-1.2s2 .4 2 1.2c0 .6-.4 1.1-1 1.3v-.6c1.8-.3 3-1.7 3-3.4C16 3.6 14.6 2 12 2zM3.5 14.5c-1.3 2.2-.9 4.1.8 5.1 1.5.9 3.2.5 4.2-.8l-1.9-.9c-.4.4-1 .5-1.5.2-.6-.4-.7-1.1 0-2.4l.5-.9 -1.9-.9zm17 0-1.9.9.5.9c.7 1.3.6 2-.1 2.4-.5.3-1.1.2-1.5-.2l-1.9.9c1 1.3 2.7 1.7 4.2.8 1.7-1 2.1-2.9.7-5.1z',
    security: 'M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z',
    unknown: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 17h-2v-2h2v2zm2.07-7.75-.9.92A3.4 3.4 0 0 0 13 15h-2v-.5a4 4 0 0 1 1.17-2.83l1.24-1.26A2 2 0 1 0 10 9H8a4 4 0 1 1 7.07 2.25z',
    palette: 'M12 3a9 9 0 0 0 0 18c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01a1.5 1.5 0 0 1 1.13-2.49H16a5 5 0 0 0 5-5c0-4.42-4.03-8-9-8zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z',
    sliders: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
    remote: 'M15 2H9a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-3 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm-2 8h1.5v1.5H10V13zm2.5 0H14v1.5h-1.5V13zM10 15.5h1.5V17H10v-1.5zm2.5 0H14V17h-1.5v-1.5z',
    dots: 'M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    play: 'M8 5v14l11-7z',
    // Rooms
    sofa: 'M21 9V7a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v2a2 2 0 0 0-2 2v5a3 3 0 0 0 3 3v1h2v-1h12v1h2v-1a3 3 0 0 0 3-3v-5a2 2 0 0 0-2-2zM5 7a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v2.78A2 2 0 0 0 18 11v2H6v-2a2 2 0 0 0-1-1.72V7z',
    kitchen: 'M18 2.01 6 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-1.99zM18 20H6v-9.02h12V20zm0-11H6V4h12v5zM8 5h2v3H8V5zm0 7h2v5H8v-5z',
    bed: 'M7 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm12-6h-8v7H3V5H1v15h2v-3h18v3h2v-9a4 4 0 0 0-4-4z',
    tree: 'M17 12h2L12 2 5.05 12H7l-3.9 6h6.92v4h3.95v-4H21l-4-6z',
    bath: 'M7 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm13 6V4.83A2.83 2.83 0 0 0 17.17 2c-.75 0-1.47.3-2 .83l-1.25 1.25A2.6 2.6 0 0 0 13.5 4c-.4 0-.77.1-1.1.26l2.76 2.76c.17-.33.26-.7.26-1.1 0-.18-.02-.33-.06-.49l1.25-1.25a.83.83 0 0 1 1.4.59V13h-8.65a2.67 2.67 0 0 0-.85-.6c-.27-.13-.57-.4-.85-.4H2v1h.01v6a2 2 0 0 0 2 2c0 .55.45 1 1 1h14c.55 0 1-.45 1-1a2 2 0 0 0 2-2v-6h-2z',
    desk: 'M20 18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z',
    garage: 'M20 8.35V19h-2v-8H6v8H4V8.35l8-3.2 8 3.2zM22 21V7L12 3 2 7v14h6v-8h8v8h6zm-11-2H9v2h2v-2zm2-3h-2v2h2v-2zm2 3h-2v2h2v-2z',
    dining: 'M8.1 13.34 2.91 8.16a4 4 0 0 1 0-5.66L10 9.59l-1.9 3.75zm6.78-1.81c1.53.71 3.68.21 5.27-1.38 1.91-1.91 2.28-4.65.81-6.12-1.46-1.46-4.2-1.1-6.12.81-1.59 1.59-2.09 3.74-1.38 5.27L3.7 19.87l1.41 1.41L12 14.41l6.88 6.88 1.41-1.41L13.41 13l1.47-1.47z',
    all: 'M3 3h8v8H3V3zm10 0h8v8h-8V3zM3 13h8v8H3v-8zm10 0h8v8h-8v-8z',
    door: 'M19 19V5a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v14H3v2h18v-2h-2zm-4-6h-2v-2h2v2z',
    house: 'M12 3 2 11h3v9h6v-6h2v6h6v-9h3L12 3z',
  };
  // Quick colours: whites from cosy to cool, then round the wheel.
  var COLORS = ['#ffb347', '#ffd6a0', '#ffffff', '#d6e8ff', '#ff0000', '#ff3b30', '#ff6a00', '#ff9500', '#ffcc00', '#e6ff00', '#7dff00', '#34c759', '#00a040',
    '#00e08a', '#00c7be', '#00c8ff', '#007aff', '#0028ff', '#5856d6', '#8a2be2', '#c800ff', '#ff00c8', '#ff2d92', '#ff8fb8'];
  var REMOTE_LABELS = {
    KEY_POWER: 'Power', KEY_VOLUP: 'Vol +', KEY_VOLDOWN: 'Vol −', KEY_MUTE: 'Mute', KEY_CHUP: 'Ch +', KEY_CHDOWN: 'Ch −',
    KEY_HOME: 'Home', KEY_RETURN: 'Back', KEY_UP: '▲', KEY_DOWN: '▼', KEY_LEFT: '◀', KEY_RIGHT: '▶', KEY_ENTER: 'OK',
    KEY_PLAY: 'Play', KEY_PAUSE: 'Pause', KEY_SOURCE: 'Source',
    Power: 'Power', VolumeUp: 'Vol +', VolumeDown: 'Vol −', VolumeMute: 'Mute', Home: 'Home', Back: 'Back',
    Up: '▲', Down: '▼', Left: '◀', Right: '▶', Select: 'OK', Play: 'Play/Pause', Mute: 'Mute', Pause: 'Pause', Menu: 'Menu',
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function icon(kind) { return '<svg viewBox="0 0 24 24"><path d="' + (ICONS[kind] || ICONS.unknown) + '"/></svg>'; }
  function has(d, cap) { return d.caps && d.caps.indexOf(cap) >= 0; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hm(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }); }
  function ago(t) {
    var s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago';
  }

  // ---------- API ----------
  function api(method, url, body, retried) {
    var headers = { 'Content-Type': 'application/json' };
    if (unlockToken) headers['X-Hub-Unlock'] = unlockToken;
    // The hub restarts for a few seconds after an update: wait and try again rather than fail
    // (not for a toggle, which could switch twice).
    function send(tries) {
      return fetch(url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined }).catch(function () {
        if (tries > 0 && !(body && body.action === 'toggle')) return new Promise(function (ok) { setTimeout(ok, 4000); }).then(function () { return send(tries - 1); });
        throw new Error('Can\'t reach the hub right now. It may be restarting: wait 20 seconds and try again. If it keeps happening, open Termux.');
      });
    }
    // Reading data is safe to repeat, so wait quietly for about 90 seconds (a restart takes 10-20); actions give up sooner.
    return send(method === 'GET' ? 22 : 5)
      .then(function (r) {
        return r.json().then(function (j) {
          // Settings are locked with a PIN: ask for it, then try once more.
          if (r.status === 403 && j.locked && !retried) {
            unlockToken = null;
            // Switching a blocked group back on is done in Settings → Kids' internet, not from a tile.
            if (j.why === 'internet' && !(settingsOpen() && state.setTab === 'internet') && !(body && (body.action === 'pauseClient' || body.action === 'letIn' || body.action === 'samePhone' || body.action === 'clearClients')) && !/^\/api\/scenes\//.test(url) && !state.room) {
              openSettings('internet'); toast('To switch the internet back on, use Kids\' internet here (it needs the PIN).');
              throw new Error('locked');
            }
            return askPin(j.why === 'internet' ? 'Switching the internet back on needs the PIN.' : j.why === 'camera' ? 'Enter the PIN to see through the tablet\'s camera.' : null).then(function () { return api(method, url, body, true); });
          }
          if (!r.ok || (j.ok === false && j.reply == null)) throw new Error(j.error || 'Something went wrong');
          return j;
        });
      });
  }

  // ---------- Settings PIN ----------
  // With a PIN set, Settings (and renaming, hiding or forgetting a device) need it. Closing the window locks again.
  var unlockToken = null, pinEntry = '', pinWait = null, pinBusy = false, pinByHand = false, pinDone = 0;
  function settingsOpen() { return $('settings') && $('settings').className === 'sheet'; }
  // Puts words and tiles in their place on the page, but leaves them alone when they would come out just the same. Every device that reports in
  // asks for a redraw, and a needless one loses the tap that was under way, scrolls back what was being read and keeps the tablet busy.
  // key: what to compare, when some of it changes all the time. Gives true when it was drawn.
  var anew = false, draws = 0;
  function put(el, html, key) {
    key = key || html;
    if (!anew && el.hubKey === key && el.firstChild === el.hubTop) return false;
    el.innerHTML = html; el.hubKey = key; el.hubTop = el.firstChild; draws++;
    return true;
  }
  // The same, for a page with pictures that move in it: when only words, colours and sliders are different, just those are changed and the rest stays. 0: nothing to do, 1: changed, 2: drawn anew.
  function patch(el, html) {
    if (!anew && el.hubKey === html && el.firstChild === el.hubTop) return 0;
    var to = document.createElement('div'); to.innerHTML = html;
    if (anew || !el.firstChild || !alike(el, to)) { el.hubKey = null; put(el, html); return 2; }
    for (var i = 0; i < to.childNodes.length; i++) turnInto(el.childNodes[i], to.childNodes[i]); el.hubKey = html; el.hubTop = el.firstChild; return 1;
  }
  function alike(a, b) {
    if (a.nodeType === 1 && a.hasAttribute('data-own')) return b.hasAttribute('data-own'); var x = a.childNodes, y = b.childNodes, i; if (x.length !== y.length) return false;
    for (i = 0; i < x.length; i++) if (x[i].nodeName !== y[i].nodeName || (x[i].nodeType === 1 && x[i].getAttribute('data-live') !== y[i].getAttribute('data-live')) || !alike(x[i], y[i])) return false;
    return true;
  }
  function turnInto(a, b) {
    if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; } if (a.nodeName === 'CANVAS' || a.hasAttribute('data-own')) return; // (data-own: what is in there is drawn by somebody else)
    var i, n, v; for (i = a.attributes.length - 1; i >= 0; i--) if (!b.hasAttribute(a.attributes[i].name)) a.removeAttribute(a.attributes[i].name);
    for (i = 0; i < b.attributes.length; i++) { n = b.attributes[i].name; v = b.attributes[i].value; if (n === 'class' && b.hasAttribute('data-live')) ['live', 'shapes'].forEach(function (c) { if (a.classList.contains(c)) v += ' ' + c; }); if (a.getAttribute(n) !== v) a.setAttribute(n, v); } // (live, shapes: live.js)
    if (a.nodeName === 'INPUT' && a.type === 'range' && a.value !== b.getAttribute('value')) a.value = b.getAttribute('value');
    for (i = 0; i < b.childNodes.length; i++) turnInto(a.childNodes[i], b.childNodes[i]);
  }
  function words(el, t) { if (el.textContent !== String(t)) el.textContent = t; }
  // What was tapped or dragged can look different from how it was drawn ("Connecting…", a slider): that is drawn again next time. Words being typed are left alone.
  ['click', 'input', 'change', 'pointerup'].forEach(function (n) {
    document.addEventListener(n, function (e) {
      var t = e.target; if (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(t.type))) return;
      for (; t; t = t.parentNode) if (t.hubKey) t.hubKey = null;
    }, true);
  });
  function pinNeeded() { return !!(state.security && state.security.pin) && !unlockToken; }
  // A ring for every digit it has (four when the hub doesn't know), filled as they are typed.
  function renderPinDots(typed) {
    var n = pinEntry.length, all = Math.max(n, pinByHand ? 4 : pinLong() || 4), h = '';
    for (var i = 0; i < all; i++) h += '<span class="' + (i < n ? 'in' + (typed && i === n - 1 ? ' new' : '') : '') + '"></span>';
    $('pinDots').className = 'pin-dots' + (pinBusy ? ' busy' : ''); $('pinDots').innerHTML = h; $('pinDots').setAttribute('aria-label', n + ' typed');
    pinKey('back').classList.toggle('gone', !n || pinBusy); pinKey('ok').classList.toggle('gone', !pinByHand || !n || pinBusy); // it goes by itself at the last digit, so OK is only there when it can't
  }
  function pinLong() { return (state.security && state.security.digits) || 0; }
  function pinKey(k) { return $('pinPad').querySelector('[data-pin-key="' + k + '"]'); }
  function askPin(why) {
    if (!pinNeeded()) return Promise.resolve();
    if (pinWait) { $('pinPad').className = 'sheet pin-sheet'; return pinWait.promise; } // already asking: make sure it shows
    pinWait = {};
    pinWait.promise = new Promise(function (resolve, reject) { pinWait.resolve = resolve; pinWait.reject = reject; });
    pinEntry = ''; pinBusy = pinByHand = false; renderPinDots();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // no phone keyboard pushing the keys about
    $('pinMsg').textContent = why || 'Settings are locked.'; $('pinMsg').className = 'sub';
    $('pinPad').className = 'sheet pin-sheet';
    return pinWait.promise;
  }
  function endPin(ok) {
    $('pinPad').className = 'sheet pin-sheet hidden';
    var w = pinWait; pinWait = null; pinEntry = '';
    if (!w) return;
    if (ok) w.resolve(); else w.reject(new Error('Settings are locked.'));
  }
  // Asked for out loud ("Hey Nova, unblock the PS5"): the PIN pad, and then it happens. Always asked, even if Settings are open and unlocked
  // on this screen, and only for the newest thing asked for.
  function voicePin(p) {
    if (!p || !p.id) return;
    lockAgain(); if (pinWait) endPin(false);
    var say = function (r) { pill(r.ok === false ? 'bad' : 'ok', r.reply, 7000); if (r.ok !== false) toast(r.reply); speak(r.reply); };
    var asked = askPin(p.what.charAt(0).toUpperCase() + p.what.slice(1)), mine = pinWait;
    setTimeout(function () { if (pinWait && pinWait === mine) endPin(false); }, 100000); // nobody came: it runs out on the hub too
    asked.then(function () {
      if (window.NovaLive && NovaLive.active()) NovaLive.end(); // the answer below is hers
      return api('POST', '/api/voice/pin', { id: p.id }, true).then(say, function (e) { say({ ok: false, reply: e.message }); }).then(lockAgain);
    }, function () { toast('Not done: it needs the PIN.'); });
  }
  function openPage(page, cam) {
    closeSheets();
    if (window.HubNights) { if (page === 'recordings') return HubNights.open(cam); HubNights.shut(); }
    if (page === 'settings') return openSettings();
    if (/^lists/.test(page) && window.HubLists) return HubLists.open(page.slice(6)); // 'lists' or 'lists:<id>'
    go(page);
    if (cam && state.devices[cam]) openCamFull(cam);
  }
  // What came back with an answer besides words: the PIN pad, or a page to open.
  function replyExtras(r) {
    if (r.pin) voicePin(r.pin);
    if (r.page) openPage(r.page, r.camera);
  }
  function lockAgain() {
    if (!unlockToken) return;
    var t = unlockToken; unlockToken = null;
    fetch('/api/pin/lock', { method: 'POST', headers: { 'X-Hub-Unlock': t } }).catch(function () {});
  }
  // It goes by itself at the last digit: an OK tapped out of habit just after must not land on whatever was under the pad.
  document.addEventListener('click', function (e) { if (Date.now() - pinDone < 700) { e.preventDefault(); e.stopPropagation(); } }, true);
  // On a computer the PIN can be typed too.
  document.addEventListener('keydown', function (e) {
    if (!pinWait || $('pinPad').classList.contains('hidden') || e.ctrlKey || e.metaKey || e.altKey) return;
    var k = /^[0-9]$/.test(e.key) ? e.key : e.key === 'Backspace' ? 'back' : e.key === 'Enter' ? 'ok' : null;
    if (e.key === 'Escape') endPin(false); else if (k) pinKey(k).click(); else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  $('pinPad').querySelector('.pin-card').insertAdjacentHTML('afterbegin', menuFx()); $('pinLock').innerHTML = window.HubArt.line('lock');
  $('pinPad').addEventListener('click', function (e) {
    e.stopPropagation(); // don't let the backdrop close other windows
    if (e.target === $('pinPad')) return endPin(false); // a tap beside it is the way out: it has no ✕ (30 December 2026)
    var b = e.target.closest('[data-pin-key]'); if (b && !(e.detail && window.PointerEvent)) pinPress(b); // (by a finger it went in the moment it came down)
  });
  // A key counts when the finger lands, not when it lets go: two quick thumbs overlap, and then the browser makes no click of the second one.
  $('pinPad').addEventListener('pointerdown', function (e) { var b = e.target.closest('[data-pin-key]'); if (b && !e.button) { e.preventDefault(); pinPress(b); } });
  function pinPress(b) {
    var k = b.getAttribute('data-pin-key'), long = pinLong();
    if (pinBusy) return;
    b.classList.add('hit'); clearTimeout(b._hit); b._hit = setTimeout(function () { b.classList.remove('hit'); }, 110);
    if (k === 'back') { pinEntry = pinEntry.slice(0, -1); return renderPinDots(); }
    if (k !== 'ok') {
      if (!pinEntry && $('pinMsg').classList.contains('bad')) { $('pinMsg').textContent = pinByHand ? 'Then press OK.' : 'Try again.'; $('pinMsg').className = 'sub'; }
      if (pinEntry.length < 8) pinEntry += k;
      renderPinDots(true);
      if (pinByHand || pinEntry.length !== (long || 4)) return; // the last digit: no OK needed
    }
    if (!pinEntry) return;
    var tried = pinEntry, mine = pinWait; pinBusy = true; renderPinDots(true); // (the rings breathe while the hub looks: no word that flashes by)
    // Don't wait forever if the hub has stopped (Android sometimes stops Termux in the background).
    var gaveUp = false;
    var timer = setTimeout(function () {
      gaveUp = true; if (mine !== pinWait) return;
      pinBusy = false; pinEntry = ''; renderPinDots();
      $('pinMsg').textContent = 'The hub isn\'t answering. It may have stopped: open Termux and start it again, then try once more.'; $('pinMsg').className = 'sub bad';
    }, 8000);
    fetch('/api/pin/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: tried }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        clearTimeout(timer);
        if (gaveUp || mine !== pinWait) return; // closed meanwhile, or asked for something else
        pinBusy = false;
        if (j.ok) { unlockToken = j.token; pinDone = Date.now(); return endPin(true); }
        pinEntry = ''; renderPinDots();
        if (!long && k !== 'ok') { pinByHand = true; renderPinDots(); }
        $('pinMsg').textContent = (j.error || 'Wrong PIN.') + (pinByHand && !j.wait ? ' Try again, then press OK.' : ''); $('pinMsg').className = 'sub bad';
        var card = $('pinPad').querySelector('.pin-card');
        card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      }, function () {
        clearTimeout(timer); if (gaveUp || mine !== pinWait) return;
        pinBusy = false; pinEntry = ''; renderPinDots();
        $('pinMsg').textContent = 'Can\'t reach the hub. It may have stopped: open Termux and start it again, then try once more.'; $('pinMsg').className = 'sub bad';
      });
  }
  function act(id, action, value) {
    var d = state.devices[id];
    if (action === 'power' || action === 'toggle') slideDrop(id);
    // Show the change straight away; the server confirms a moment later.
    // (Not for a locked internet group: it waits for the PIN.)
    var flipped = d && action === 'toggle' && !(d.kind === 'internet' && state.security && state.security.pin);
    if (d && action === 'power' && d.kind !== 'internet' && d.kind !== 'bridge' && d.state && !!d.state.on !== !!value) flipped = true;
    var was = flipped && !!d.state.on, now = null;
    if (flipped) { now = d.state = Object.assign({}, d.state, { on: !was }); render(); }
    var net = d && (d.kind === 'internet' || (id === 'eero-account' && !settingsOpen()));
    return api('POST', '/api/devices/' + encodeURIComponent(id) + '/action', { action: action, value: value })
      .then(function (r) {
        // Internet switched from a tile, with no window open: lock again straight away so the PIN is asked next time too.
        if (net && !state.openId) lockAgain();
        if (r && r.note) toast(r.note);
        return r;
      }, function (e) {
        // It didn't happen: show it as it was, unless the hub has said how it is meanwhile.
        if (flipped && (state.devices[id] || {}).state === now) { d.state = Object.assign({}, now, { on: was }); render(); }
        if (!/locked/.test(e.message)) toast(e.message, true);
        throw e;
      });
  }


  // ---------- Colour wheel: every colour, plus hue and saturation sliders ----------
  function hexHS(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return { h: 30, s: 0 };
    var n = parseInt(m[1], 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), df = mx - mn, h = 0;
    if (df) { h = mx === r ? ((g - b) / df) % 6 : mx === g ? (b - r) / df + 2 : (r - g) / df + 4; h *= 60; if (h < 0) h += 360; }
    return { h: h, s: mx ? df / mx : 0 };
  }
  function hsHex(h, s) {
    var c = s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = 1 - c;
    var i = Math.floor(((h % 360) + 360) % 360 / 60);
    var t = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][i];
    return '#' + t.map(function (v) { return ('0' + Math.round((v + m) * 255).toString(16)).slice(-2); }).join('');
  }
  var wheelBusy = false, sheetHeld = 0; // sheetHeld: a finger is on a slider in the open card (a finger, unlike a mouse, doesn't focus it)
  function knobPos(h, s) { var a = h * Math.PI / 180 - Math.PI / 2; return [50 + s * 50 * Math.cos(a), 50 + s * 50 * Math.sin(a)]; }
  function colourHtml(s) {
    var hs = hexHS(s.color || '#ffb347'), kp = knobPos(hs.h, hs.s);
    return '<h3 data-sec="colour">Colour</h3><div class="cwheel" data-wheel><div class="cknob" style="left:' + kp[0] + '%;top:' + kp[1] + '%;background:' + hsHex(hs.h, hs.s) + '"></div></div>' +
      '<div class="cslide-l">Hue</div><input type="range" class="cs hue" min="0" max="360" value="' + Math.round(hs.h) + '" data-hs="h">' +
      '<div class="cslide-l">Saturation</div><input type="range" class="cs sat" min="0" max="100" value="' + Math.round(hs.s * 100) + '" data-hs="s" style="--c:' + hsHex(hs.h, 1) + '">' +
      '<div class="swatches quick">' + COLORS.map(function (c) {
        return '<button style="background:' + c + ';--c:' + c + '" data-act="color" data-val="' + c + '" aria-label="' + c + '"></button>';
      }).join('') + '</div>';
  }
  function wheelSet(root, h, sat, send, id) {
    var hex = hsHex(h, sat), kp = knobPos(h, sat), k = root.querySelector('.cknob');
    if (k) { k.style.left = kp[0] + '%'; k.style.top = kp[1] + '%'; k.style.background = hex; }
    var hi = root.querySelector('[data-hs="h"]'), si = root.querySelector('[data-hs="s"]');
    if (hi && document.activeElement !== hi) hi.value = Math.round(h);
    if (si) { if (document.activeElement !== si) si.value = Math.round(sat * 100); si.style.setProperty('--c', hsHex(h, 1)); }
    if (send) slideSend(id || state.openId, 'color', hex);
  }
  function wheelPoint(e, w) {
    var r = w.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    var h = Math.atan2(dy, dx) * 180 / Math.PI + 90; if (h < 0) h += 360;
    return { h: h, s: Math.min(1, Math.sqrt(dx * dx + dy * dy) / (r.width / 2)) };
  }
  (function () {
    var sb = $('sheetBody'), cur = null;
    sb.addEventListener('pointerdown', function (e) {
      var w = e.target.closest('[data-wheel]'); if (!w) return;
      cur = w; wheelBusy = true; try { w.setPointerCapture(e.pointerId); } catch (x) {}
      var p = wheelPoint(e, w); wheelSet(sb, p.h, p.s, true); e.preventDefault();
    });
    sb.addEventListener('pointermove', function (e) { if (!cur) return; var p = wheelPoint(e, cur); wheelSet(sb, p.h, p.s, true); });
    var end = function () { if (cur) { cur = null; setTimeout(function () { wheelBusy = false; }, 600); } };
    sb.addEventListener('pointerup', end); sb.addEventListener('pointercancel', end);
    // The card isn't rebuilt under a finger on a slider: that would let go of it.
    var held = 0;
    sb.addEventListener('pointerdown', function (e) { if (e.target.type === 'range') { sheetHeld = ++held; } }, true);
    ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { var was = sheetHeld; if (was) setTimeout(function () { if (sheetHeld === was) { sheetHeld = 0; queueRender(); } }, 600); }, true); });
    sb.addEventListener('change', function (e) { if (e.target.getAttribute('data-hs')) e.target.blur(); });
    sb.addEventListener('input', function (e) {
      var t = e.target; if (!(t.getAttribute && t.getAttribute('data-hs'))) return;
      wheelSet(sb, Number(sb.querySelector('[data-hs="h"]').value), Number(sb.querySelector('[data-hs="s"]').value) / 100, true);
    });
  })();

  // ---------- Toast ----------
  var toastTimer;
  function toast(msg, bad) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast hidden'; }, bad ? 6000 : 3000);
  }

  // ---------- Clock, night theme and dimming ----------
  var wakeUntil = 0, touchedAt = 0, dimTryUntil = 0, AWAKE_MS = 2 * 60000; // at night the screen stays bright until this long after the last touch
  ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { touchedAt = Date.now(); }, { passive: true, capture: true }); });
  function minutes(hhmm) { var p = String(hhmm || '0:0').split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
  function isNightTime() {
    var s = state.settings, now = new Date();
    var m = now.getHours() * 60 + now.getMinutes(), a = minutes(s.dimStart || '22:00'), b = minutes(s.dimEnd || '07:00');
    return a <= b ? (m >= a && m < b) : (m >= a || m < b);
  }
  // The colour theme (looks.js). The hub hands out the style sheets already in the theme's colours; when it's changed, on this screen or
  // another, they are fetched again and the old ones go once the new ones are in, so nothing flashes.
  function tint(c) { return HubLooks.tint(c, state.settings.look); }
  var lookOn = null, lookNo = 0;
  function applyLook(saved) {
    var want = state.settings.look || 'purple';
    if (lookOn === null) lookOn = getComputedStyle(document.documentElement).getPropertyValue('--look').trim() || 'purple';
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = tint('#060919');
    if (want === lookOn || saved === undefined) return;
    lookOn = want; var no = ++lookNo;
    Array.prototype.slice.call(document.querySelectorAll('link[rel="stylesheet"]')).forEach(function (old) {
      var file = /(?:^|\/)(style|phone)\.css/.exec(old.getAttribute('href') || ''); if (!file || old.going) return;
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = file[1] + '.css?look=' + want + '-' + no; old.going = true;
      l.onload = function () { if (old.parentNode) old.parentNode.removeChild(old); };
      l.onerror = function () { old.going = false; if (l.parentNode) l.parentNode.removeChild(l); lookOn = null; };
      old.parentNode.insertBefore(l, old.nextSibling);
    });
    queueRender();
  }
  function tick() {
    var now = new Date();
    put($('time'), now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([ap])\.?m\.?$/i, function (m, x) { return '<small>' + x.toUpperCase() + 'M</small>'; }));
    words($('date'), now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }));
    words($('topClock'), now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }));
    var s = state.settings, level = Number(s.dimLevel || 0), night = isNightTime();
    var theme = s.theme || 'dark';
    var dark = theme === 'dark' || (theme === 'auto' && night);
    if (document.body.classList.contains('night') !== dark) document.body.classList.toggle('night', dark);
    var ta = s.boxOpacity != null ? Number(s.boxOpacity) : 70; ta = Math.max(20, Math.min(100, isNaN(ta) ? 70 : ta)) / 100;
    if (state.ta !== ta) { state.ta = ta; document.documentElement.style.setProperty('--ta', String(ta)); }
    var trying = Date.now() < dimTryUntil, asleep = night && isWall() && Date.now() > wakeUntil && Date.now() - touchedAt > AWAKE_MS;
    if (level > 0 && (trying || asleep) && !doorbellOpen()) nightOn(level, now); else nightOff();
  }
  // Dark: a sheet over the page, and the lamp behind the screen turned down (public/night.js). What comes up on top of the sheet is looked at three times a second.
  var nightIv = 0, nightWatch = null, nightAt = 0, lampAt = 0, lampIs = null;
  function lamp() { try { return onTablet() && window.HubApp && HubApp.screenLight ? HubApp : null; } catch (e) { return null; } }
  function lampTo(v) { // -1: as bright as the tablet is set. The app turns it up again by itself when it hears nothing for a minute.
    var a = lamp(); if (!a || (v === lampIs && (v < 0 || Date.now() - lampAt < 10000))) return;
    lampIs = v; lampAt = Date.now(); try { a.screenLight(v); } catch (e) {}
  }
  function nightOn(level, now) {
    var dim = $('dim'), k = HubNight.look(level, !!lamp());
    words($('dimTime'), now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?[ap]\.?m\.?$/i, ''));
    words($('dimDate'), now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }));
    if (/hidden/.test(dim.className)) { dim.style.opacity = 0; dim.className = 'dim'; void dim.offsetWidth; nightAt = Date.now(); nightWatch = new HubNight.Watch(); }
    dim.className = 'dim' + (k.black ? ' black' : '') + (lamp() ? ' low' : ''); dim.style.opacity = k.sheet;
    if (!nightIv) nightIv = setInterval(nightLook, 300);
  }
  function nightOff() { if (nightIv) { clearInterval(nightIv); nightIv = 0; } $('dim').className = 'dim hidden'; lampTo(-1); }
  function nightLook() {
    if (doorbellOpen()) return tick();
    if (!lamp() || Date.now() - nightAt < 1300) return; // the sheet comes down first, so the lamp doesn't jump
    var up = function (q) { return Array.prototype.map.call(document.querySelectorAll(q), function (x) { return x.getAttribute('data-key') || x.id || 'card'; }); };
    lampTo(nightWatch.light(Date.now(), Number(state.settings.dimLevel || 0), {
      full: !!document.querySelector('.timer-done:not(.hidden), .app-view:not(.hidden), .globe:not(.hidden), .rv-menu:not(.hidden), .selfie:not(.hidden)'),
      cards: up('#noticeCards > *, .ncard:not(.hidden), #voicePill:not(.hidden), #toast:not(.hidden), #tcamOn:not(.hidden), #handDial:not(.hidden), #timerFull:not(.hidden)'),
      busy: !/hidden/.test($('voicePill').className) || !/hidden/.test($('timerFull').className) })); // Nova listens or talks, or a timer fills the screen: for as long as it does
  }
  $('dim').addEventListener('pointerdown', function (e) { lampTo(-1); setTimeout(tick, 600); if (Number(this.style.opacity) < 0.9 && window.HubPlaying && HubPlaying.touch) HubPlaying.touch(e.clientX, e.clientY); }); // the music's buttons can be seen through it, so they work with that same touch
  $('dim').addEventListener('click', function () { dimTryUntil = 0; wakeUntil = Date.now() + AWAKE_MS; tick(); });
  function clockText(hhmm) { var m = minutes(hhmm), h = Math.floor(m / 60); return (h % 12 || 12) + ':' + ('0' + m % 60).slice(-2) + (h < 12 ? ' am' : ' pm'); }
  function nightText() {
    var s = state.settings;
    if (!Number(s.dimLevel)) return 'Night mode is <b>off</b>: the screen stays bright all night.';
    return 'Night mode is <b>on</b>. The screen dims at <b>' + clockText(s.dimStart || '22:00') + '</b> and is bright again at <b>' + clockText(s.dimEnd || '07:00') + '</b>. Touch it to wake it; it dims again 2 minutes after the last touch.' +
      (isWall() ? isNightTime() ? ' It\'s night now.' : '' : ' Only the wall tablet dims, not this screen.');
  }

  // ---------- Device text ----------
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
      if (!s.on) return 'Internet off' + ((s.still || []).length ? ', but ' + s.still.length + ' still online' : '');
      return s.paused ? 'Internet on for ' + (s.total - s.paused) + ' of ' + s.total : 'Internet on';
    }
    if (d.kind === 'security') return s.modeName || 'Unknown';
    if (d.kind === 'climate') {
      var room = s.roomTemperature != null ? 'Room ' + Math.round(s.roomTemperature * 10) / 10 + '°' : '';
      if (!s.on) return 'Off' + (room ? ' · ' + room : '');
      return (s.modeName || 'On') + (s.targetTemperature != null ? ' ' + s.targetTemperature + '°' : '') + (room ? ' · ' + room : '');
    }
    if (d.kind === 'fan') {
      if (!s.on) return 'Off';
      return 'On · ' + (s.auto ? 'Auto' : s.speed != null ? 'Speed ' + s.speed : '') + (s.oscillating ? ' · Swinging' : '') + (s.nightMode ? ' · Night' : '');
    }
    if (d.kind === 'tv' && has(d, 'remote')) { // what's on comes first
      if (!s.on) return 'Off';
      return (s.nowPlaying || 'On') + (s.volume != null ? ' · Vol ' + s.volume : '');
    }
    if (d.kind === 'speaker' || (d.kind === 'tv' && has(d, 'volume'))) {
      var parts = [s.playing ? 'Playing' : s.app === null ? 'Nothing playing' : 'Paused'];
      if (s.nowPlaying) parts = [(s.paused ? 'Paused: ' : '') + (s.title ? s.title + (s.artist ? ' · ' + s.artist : '') : s.nowPlaying)];
      if (s.volume != null) parts.push('Vol ' + s.volume);
      return parts.join(' · ');
    }
    if (s.on) {
      var t = 'On';
      if (has(d, 'brightness') && s.brightness != null) t += ' · ' + s.brightness + '%';
      if (s.effect && s.effects) { var ef = s.effects.filter(function (x) { return String(x.id) === String(s.effect); })[0]; if (ef) t += ' · ' + ef.name; }
      if (s.power != null) t += ' · using ' + Math.round(s.power) + ' watts';
      return t;
    }
    return s.on === false ? 'Off' : '';
  }
  function isOn(d) {
    if (d.kind === 'speaker') return !!(d.state && d.state.playing);
    return !!(d.state && d.state.on) && d.online;
  }
  function rgb(hex) { var n = parseInt(String(hex).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function visibleDevices() {
    return Object.keys(state.devices).map(function (k) { return state.devices[k]; })
      .filter(function (d) { return d.adapter !== 'unknown' && !d.hidden && !(d.kind === 'bridge' && !d.needs); });
  }

  // The second button on each tile: what it opens.
  function moreLabel(d) {
    if (d.needs) return ['sliders', 'Set up'];
    if (d.kind === 'light') return has(d, 'color') || has(d, 'effects') ? ['palette', 'Colour'] : ['sliders', 'Dim'];
    if (d.kind === 'climate') return ['sliders', 'Adjust'];
    if (d.kind === 'fan') return ['sliders', 'Speed'];
    if (d.kind === 'tv') return ['remote', 'Remote'];
    if (d.kind === 'speaker') return ['sliders', 'Volume'];
    if (d.kind === 'security') return ['sliders', 'Mode'];
    if (d.kind === 'internet') return ['sliders', 'Group'];
    return ['dots', 'More'];
  }

  // Device tile: a big power button and a "colour / adjust" button.
  // Devices as a clean table: icon and name, status, a toggle, and the settings button.
  // Each room gets its own background photo: the one picked for it, or one of the family photos chosen by the room's name.
  // Photos that ship with the hub (free Unsplash photos), picked by what the room is called.
  var ROOM_STOCK = [[/lounge|sitting|family|front room|tv room/i, 'lounge'], [/living/i, 'living-night'], [/bed|nursery|guest|master/i, 'bedroom-night'], [/kitchen|dining|pantry/i, 'kitchen-night'],
    [/bath|shower|toilet|laundry|wc/i, 'bathroom'], [/outside|garden|yard|deck|patio|porch|garage|shed|pool|driveway/i, 'outside'], [/office|study|hall|entry|workshop/i, 'office-night']];
  var STOCK_ALL = ['living-night', 'lounge', 'bedroom-night', 'kitchen-night', 'bathroom', 'outside', 'office-night', 'living', 'bedroom', 'kitchen', 'office', 'home', 'cosy', 'studio', 'plants'];
  function stockUrl(k) { return 'rooms/' + k + '.jpg'; }
  function isOutside(r) { return ROOM_STOCK[5][0].test(r.name) && !/garage|shed/i.test(r.name); }
  function roomStock(r) {
    for (var i = 0; i < ROOM_STOCK.length; i++) if (ROOM_STOCK[i][0].test(r.name)) return stockUrl(ROOM_STOCK[i][1]);
    return stockUrl('home');
  }
  // Scenic photos rotate once a day; each room is offset so neighbouring rooms show different views.
  var SCENIC = 17;
  function roomPhoto(r) {
    var d = new Date(), day = Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000 + 0.5), h = 0, id = String(r.id);
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 9973;
    return 'rooms/scenic-' + (((day + h) % SCENIC) + 1) + '.jpg';
  }
  var wxHist = { at: 0, points: [] };
  function loadWxHist() {
    if (Date.now() - wxHist.at < 300000 || !(state.weather && state.weather.configured)) return;
    wxHist.at = Date.now();
    fetch('/api/weather/history').then(function (r) { return r.json(); }).then(function (j) { wxHist.points = j.points || []; if (state.page === 'rooms' && state.room) { var s = document.querySelector('.rs-side'); var r = roomList().filter(function (x) { return x.id === state.room; })[0]; if (s && r && r.id !== 'net') s.innerHTML = roomSideHtml(r); } }, function () {});
  }
  function spark(points, key, color) {
    var pts = points.filter(function (p) { return p[key] != null; });
    if (pts.length < 2) return '';
    var W = 150, H = 64, vals = pts.map(function (p) { return p[key]; }), mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    if (mx === mn) mx = mn + 1;
    var t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
    var xy = pts.map(function (p) { return [((p.t - t0) / (t1 - t0 || 1) * (W - 8) + 2), (H - 8 - (p[key] - mn) / (mx - mn) * (H - 18))]; });
    var d = xy.map(function (q, i) { return (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('');
    var last = xy[xy.length - 1];
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="spark"><defs><linearGradient id="sg' + key + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + color + '" stop-opacity=".45"/><stop offset="1" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + d + 'L' + last[0].toFixed(1) + ' ' + H + 'L' + xy[0][0].toFixed(1) + ' ' + H + 'Z" fill="url(#sg' + key + ')"/><path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2.5" stroke-linejoin="round"/><circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="4" fill="#fff"/></svg>';
  }
  // The right-hand column of glass cards for a room: climate dial, outside charts, security and lights.
  // Under a room photo: the heat pump dial. With more than one heat pump, their names at the top choose which one it turns.
  function heroDialHtml(r) {
    var cl = r.devs.filter(function (d) { return d.kind === 'climate' && !d.needs && d.state && d.state.targetTemperature != null; });
    if (!cl.length) return '';
    var d = cl.filter(function (x) { return x.id === state.climPick; })[0] || cl.filter(isOn)[0] || cl[0], s = d.state, cm = ((d.info && d.info.modes) || {})[s.mode] || {}, unit = '°' + (s.temperatureUnit || 'C');
    return '<div class="gcard hdial">' + (cl.length > 1 ? '<div class="hpick">' + cl.map(function (x) { return '<button class="' + (x.id === d.id ? 'sel' : '') + '" data-clm-pick="' + esc(x.id) + '">' + esc(x.name) + '</button>'; }).join('') + '</div>' : '<div class="gt">' + esc(d.name) + '</div>') +
      '<div class="dial-fit' + (isOn(d) ? ' on' : '') + '">' + dialHtml(s.targetTemperature, cm.temps, unit, s.roomTemperature, isOn(d) ? cm.name || s.modeName || s.mode || 'On' : 'Off').replace(/data-act="clmTemp"/g, 'data-clm="' + esc(d.id) + '" data-act="clmTemp"') +
      '</div></div>';
  }
  function roomSideHtml(r) {
    if ((roomView(r) || {}).photo) return heroDialHtml(r); // the photo has the lights on it already
    var h = '', w = state.weather && state.weather.data, u = (w && w.units) || {};
    var clim = r.devs.filter(function (d) { return d.kind === 'climate' && d.state && d.state.targetTemperature != null; })[0];
    if (clim) {
      var cm = ((clim.info && clim.info.modes) || {})[clim.state.mode] || {};
      h += '<div class="gcard"><div class="gt">Climate control<small>' + esc(clim.name) + '</small></div>' + dialHtml(clim.state.targetTemperature, cm.temps, '°' + (clim.state.temperatureUnit || 'C'), clim.state.roomTemperature).replace(/data-act="clmTemp"/g, 'data-clm="' + esc(clim.id) + '" data-act="clmTemp"') +
        '<div class="gfoot"><span class="schip">' + (clim.state.on ? 'On' : 'Off') + ' · ' + esc(((clim.info && clim.info.modes) || {})[clim.state.mode] ? clim.info.modes[clim.state.mode].name || clim.state.mode : (clim.state.mode || '')) + '</span></div></div>';
    }
    if (w) {
      var P = wxHist.points;
      // Indoors: this room's own reading, or the nearest thing to it (another room's, named).
      var warm = function (d) { return d.online && d.state && d.state.roomTemperature != null; };
      var own = r.devs.filter(warm)[0], ind = own || visibleDevices().filter(warm)[0];
      var deg = function (name, t, unit, hum) { return '<div><div class="gio">' + esc(name) + '</div><div class="gbig">' + (t != null ? r1(t) : '–') + '<small>' + esc(unit) + '</small></div><div class="gsub">' + (hum != null ? Math.round(hum) + '% humidity' : '') + '</div></div>'; };
      h += '<div class="gcard"><div class="gt">Temperature</div><div class="gmini gtemps">' +
        (ind ? deg(own || !ind.room ? 'Indoor' : 'Indoor · ' + ind.room, ind.state.roomTemperature, '°' + (ind.state.temperatureUnit || 'C'), ind.state.humidity) : '') + deg('Outdoor', w.temp, u.temp || '°', w.humidity) + '</div>' +
        '<div class="gmini"><div><div class="gbig">' + (w.rainToday != null ? r1(w.rainToday) : '–') + '<small>' + esc(u.rain || '') + '</small></div><div class="gsub">Rain today</div></div>' + spark(P, 'rain', '#5eead4') + '</div></div>';
    }
    var cams = r.devs.filter(function (d) { return d.kind === 'camera'; }), allDevs = r.devs.filter(function (d) { return d.kind !== 'bridge'; });
    var need = allDevs.filter(function (d) { return d.needs || !d.online; }).length;
    h += '<div class="gcard"><div class="gt">Security<small class="' + (need ? 'warn' : 'ok') + '">' + (need ? need + (need === 1 ? ' needs attention' : ' need attention') : 'All systems normal') + '</small></div><div class="gsec">' +
      '<div class="' + (need ? 'warn' : 'ok') + '"><span>' + CHIP_ICON.bolt + '</span><b>Devices</b><small>' + (allDevs.length - need) + ' of ' + allDevs.length + ' online</small></div>' +
      '<div><span><svg viewBox="0 0 24 24"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg></span><b>Cameras</b><small>' + (cams.length ? cams.filter(function (c) { return c.online; }).length + ' active' : 'None here') + '</small></div></div></div>';
    var lights = r.devs.filter(function (d) { return d.kind === 'light' && has(d, 'onoff'); });
    if (lights.length) {
      var lon = lights.filter(isOn).length;
      h += '<div class="gcard"><div class="gt">Lights<small>' + lon + ' of ' + lights.length + ' on</small><button class="gtog' + (lon ? ' on' : '') + '" data-rl-all aria-label="All lights"><span></span></button></div><div class="glights">' + lights.map(function (d) {
        var on = isOn(d);
        return '<button class="glight' + (on ? ' on' : '') + '" data-tap="' + esc(d.id) + '">' + devIcon(d) + '<b>' + esc(d.name) + '</b><small>' + (on ? (d.state.brightness != null ? Math.round(d.state.brightness) + '%' : 'On') : 'Off') + '</small></button>';
      }).join('') + '</div></div>';
    }
    return h;
  }
  function dimHtml(attrs, value, label, off) {
    return '<span class="dimr"><input type="range" min="1" max="100" value="' + value + '" style="--p:' + value + '%" ' + attrs + (off ? ' disabled' : '') + '><em>' + label + '</em></span>';
  }
  // Lights at clearly different levels have no one percentage: an average would be true of none of them, so it says from where to where.
  function span(devs) { var b = devs.map(function (d) { return Math.round(d.state.brightness || 0); }); return Math.min.apply(null, b) + '–' + Math.max.apply(null, b) + '%'; }
  function unlike(devs) { var b = devs.map(function (d) { return d.state.brightness || 0; }); return Math.max.apply(null, b) - Math.min.apply(null, b) > 5; }
  function dimmables(devs) { return devs.filter(function (d) { return d.kind === 'light' && has(d, 'brightness') && d.online && !d.needs; }); }
  // One slider for every light that is on in the room.
  function dimAllHtml(r) {
    var all = dimmables(r.devs), on = all.filter(isOn);
    if (all.length < 2) return '';
    var v = on.length ? Math.max(1, Math.round(on.reduce(function (a, d) { return a + (d.state.brightness || 1); }, 0) / on.length)) : 50;
    return '<div class="dim-all">' + icon('light') + '<b>All lights</b>' + dimHtml('data-dim-all aria-label="Brightness of all the lights that are on"', v, on.length ? (unlike(on) ? span(on) : v + '%') : 'Off', !on.length) + '</div>';
  }
  function deviceRowHtml(d) {
    if (d.kind === 'camera' && !d.needs) return tileHtml(d);
    var on = isOn(d), cls = 'drow k-' + d.kind + (on ? ' on' : '') + (!d.online ? ' offline' : '') + (d.needs ? ' attention' : '');
    var style = '';
    if (on && d.state.color && d.state.color !== '#ffffff') { var c = rgb(d.state.color); style = ' style="--accent:rgb(' + c.join(',') + ')"'; }
    var m = moreLabel(d);
    var stat = d.needs ? 'Needs attention' : !d.online ? 'Offline' : has(d, 'onoff') ? (on ? 'On' : 'Off') : '';
    if (d.kind === 'light' && has(d, 'brightness') && !d.needs) { // every light has its dimmer right here
      var br = Math.round(d.state.brightness || 0) || 50;
      return '<div class="' + cls + ' has-dim"' + style + '><div class="dimw"><button class="icb" data-tap="' + esc(d.id) + '" aria-label="Switch ' + esc(d.name) + '"><span class="ic">' + devIcon(d) + '</span></button><div class="nm"><button class="nmb" data-tap="' + esc(d.id) + '"><b>' + esc(d.name) + '</b></button>' +
        dimHtml('data-dim="' + esc(d.id) + '" aria-label="Brightness of ' + esc(d.name) + '"', br, !d.online ? 'Offline' : on ? br + '%' : 'Off', !d.online) + '</div></div>' +
        (has(d, 'onoff') ? '<button class="tog" data-tap="' + esc(d.id) + '" aria-label="Switch ' + esc(d.name) + '"><span></span></button>' : '') +
        '<button class="more" data-more="' + esc(d.id) + '">' + icon(m[0]) + '<span>' + m[1] + '</span></button></div>';
    }
    return '<div class="' + cls + '"' + style + '><button class="main" data-tap="' + esc(d.id) + '"><span class="ic">' + devIcon(d) + '</span>' +
      '<span class="nm"><b>' + esc(d.name) + '</b><small>' + (d.kind === 'speaker' ? esc((d.info && d.info.model) || d.brand) + ' · ' : '') + esc(statusText(d)) + '</small></span></button>' + // a speaker says what it is: its name alone often doesn't
      '<span class="dstat">' + (stat ? '<i></i>' + stat : '') + '</span>' +
      (has(d, 'onoff') && !d.needs ? '<button class="tog" data-tap="' + esc(d.id) + '" aria-label="Switch ' + esc(d.name) + '"><span></span></button>' : '<span class="tog-gap"></span>') +
      '<button class="more" data-more="' + esc(d.id) + '">' + icon(m[0]) + '<span>' + m[1] + '</span></button></div>';
  }
  // Two or more TVs in a room share one tile: a line each, with its own switch and remote.
  function tvTile(tvs) { return '<div class="tvs"><div class="tvs-t">TVs</div>' + tvs.map(deviceRowHtml).join('') + '</div>'; }
  function deviceTable(items, inRoom, wifi) {
    var cams = items.filter(function (d) { return d.kind === 'camera' && !d.needs; }), rest = items.filter(function (d) { return !(d.kind === 'camera' && !d.needs); });
    var active = rest.filter(function (d) { return isOn(d); }).length;
    var tvs = inRoom ? rest.filter(function (d) { return d.kind === 'tv'; }) : [], html = rest.map(function (d) { return tvs.length < 2 || d.kind !== 'tv' ? deviceRowHtml(d) : d === tvs[0] ? tvTile(tvs) : ''; }).join('') + (wifi || []).map(wifiRowHtml).join('');
    return (html ? '<div class="dtable"><div class="dhead"><span>' + (state.room === 'net' ? 'Groups' : 'Devices overview') + ' <em>' + active + (state.room === 'net' ? ' of ' + rest.length + ' on' : ' active') + '</em></span></div>' +
      '<div class="dcols"><span>Device</span><span>Status</span><span>Control</span></div>' + html + '</div>' : '') +
      (cams.length ? '<div class="grid" style="margin-top:16px">' + cams.map(tileHtml).join('') + '</div>' : '');
  }
  function tileHtml(d) {
    if (d.kind === 'camera' && !d.needs) {
      return '<div class="tile cam" data-cam-open="' + esc(d.id) + '">' +
        '<img data-cam="' + esc(d.id) + '" alt="" onerror="this.style.visibility=\'hidden\'" onload="this.style.visibility=\'visible\'">' +
        '<div class="cam-label">' + esc(d.name) + '</div></div>';
    }
    var cls = 'tile k-' + d.kind;
    var on = isOn(d);
    if (on) cls += ' on';
    if (!d.online) cls += ' offline';
    if (d.needs) cls += ' attention';
    var style = '';
    if (on && d.state.color && d.state.color !== '#ffffff') {
      var c = rgb(d.state.color);
      style = ' style="--tint:rgba(' + c.join(',') + ',.22);--accent:rgb(' + c.map(function (x) { return Math.round(x * 0.8); }).join(',') + ')"';
    }
    var m = moreLabel(d);
    return '<div class="' + cls + '"' + style + '>' +
      '<button class="main" data-tap="' + esc(d.id) + '"><div class="top-row"><div class="ic">' + devIcon(d) + '</div>' +
      (has(d, 'onoff') && !d.needs ? '<span class="pw"></span>' : '') + '</div>' +
      '<div class="name">' + esc(d.name) + '</div><div class="status">' + esc(statusText(d)) + '</div></button>' +
      '<button class="more" data-more="' + esc(d.id) + '">' + icon(m[0]) + m[1] + '</button></div>';
  }

  // ---------- Detail sheet ----------
  function openSheet(id) { state.sheetMode = 'device'; state.openId = id; $('sheet').className = 'sheet'; renderSheet(true); } // shown first, so fitSheet() can measure it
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
    window.top.location.href = 'intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=' + pkg + ';end';
  }
  // Reload for a new version, but never while a window is open or someone is typing: what they
  // typed would be lost. It waits, then reloads once the window is closed.
  var reloadWaiting = false;
  function busyTyping() {
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
    if (state.selfie || state.selfieKept) return true; // a photo being taken, or not put up yet
    return ['sheet', 'settings', 'chat', 'pinPad'].some(function (id) { var el = $(id); return el && !/\bhidden\b/.test(el.className); });
  }
  function safeReload() {
    if (!busyTyping() && !state.sending) return location.reload();
    if (!reloadWaiting) toast('The hub has been updated. It will refresh when you close this window.');
    reloadWaiting = true;
    setTimeout(safeReload, 3000);
  }
  // A tap on the page behind a window closes it, the same as its ×. Not while something is being typed: then that tap only puts the keyboard away.
  ['sheet', 'settings', 'chat'].forEach(function (id) {
    var el = $(id), down = false;
    el.addEventListener('pointerdown', function (e) { var a = document.activeElement; down = e.target === el; if (down && a && el.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(range|checkbox|radio|button)$/.test(a.type)) { a.blur(); down = false; } });
    el.addEventListener('click', function (e) {
      if (!down || e.target !== el) return;
      down = false;
      if (id === 'sheet' && ((state.sheetMode === 'maker' && HubLights.changed()) || (state.sheetMode === 'plan' && HubPlan.changed()) || (state.sheetMode === 'automation' && state.autoEdit)) && !confirm('Close without saving?')) return;
      var x = el.querySelector('[data-close]'); if (x) x.click(); else closeSheets();
    });
  });
  // Emptying a window waits until its picture has shrunk away (minimise.js).
  function afterAway(w, fn) { if (window.HubAway) HubAway.after(w, fn); else fn(); }
  function closeSheets() {
    lockAgain();
    if (state.sheetMode === 'wx') afterAway($('sheet'), function () { $('sheetBody').innerHTML = ''; }); // a live map stops with its window
    state.openId = null; state.sheetMode = 'device';
    $('sheet').className = 'sheet hidden';
    $('settings').className = 'sheet hidden';
    $('chat').className = 'sheet hidden';
    clearInterval(liveTimer); if (unseen) { unseen = false; render(); renderNotes(); }
  }

  var liveTimer;
  function renderSheet(first) {
    var active0 = document.activeElement;
    var typing = active0 && $('sheetBody').contains(active0) && /INPUT|TEXTAREA|SELECT/.test(active0.tagName);
    if (state.sheetMode === 'account') { if (first) renderAccount(); return; } // never wipe what's being typed
    if (state.sheetMode === 'groups') { if (first || (!typing && !state.groupEdit)) renderGroups(); return; }
    if (state.sheetMode === 'automation') { if (first || (!typing && !state.autoEdit)) renderAutomation(); return; }
    if (state.sheetMode === 'event' || state.sheetMode === 'wx' || state.sheetMode === 'maker' || state.sheetMode === 'plan' || state.sheetMode === 'lab') return;
    if (state.sheetMode === 'camfind') return camFindHtml();
    var d = state.devices[state.openId];
    if (!d) { closeSheets(); return; }
    // Don't rebuild while someone is typing or dragging a slider.
    var active = document.activeElement;
    if (!first && active && $('sheetBody').contains(active) && /INPUT|TEXTAREA|SELECT/.test(active.tagName)) return;
    if (!first && (wheelBusy || sheetHeld)) return;
    var s = d.state || {};
    var h = '<h2>' + esc(d.name) + '</h2><div class="sub">' + esc(d.brand) + (d.info && d.info.model ? ' · ' + esc(d.info.model) : '') + (statusText(d) ? ' · ' + esc(statusText(d)) : '') + '</div>';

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
        h += '<div class="seg-power ' + (s.on ? 'is-on' : '') + '"><button class="btn big ' + (s.on ? 'on' : '') + '" data-act="power" data-val="1">' + (net ? 'Internet on' : 'On') + '</button>' +
          '<button class="btn big ' + (s.on === false ? 'on' : '') + '" data-act="power" data-val="0">' + (net ? 'Internet off' : 'Off') + '</button></div>';
      }
      if (d.kind === 'internet') {
        var mem = (d.info && d.info.members) || [], goes = (d.info && d.info.along) || [], still = s.still || [];
        h += '<h3>In this group</h3><div class="sub">' + (mem.length ? mem.map(esc).join(', ') : 'No devices yet') + '</div>' +
          (d.info && d.info.missing ? '<div class="sub">' + d.info.missing + ' device(s) are no longer on your Wi-Fi.</div>' : '') +
          (goes.length ? '<div class="sub">' + (s.on === false ? 'Blocked along with it: ' : 'Goes along with it: ') + goes.map(esc).join(', ') + '</div>' : '') +
          (s.on === false ? (still.length ? '<div class="sub warn">Still online: ' + still.map(esc).join(', ') + '. eero hasn\'t blocked ' + (still.length > 1 ? 'them' : 'it') + ' yet, and the hub keeps trying.</div>'
            : '<div class="sub">These can\'t get on your Wi-Fi now. If one still has internet, it is using its own mobile data (4G or 5G) or somebody else\'s Wi-Fi.</div>') : '') +
          ((d.info && d.info.left) || []).map(function (x) {
            return '<div class="set-row"><div><b>' + esc(x.name) + '</b><div class="muted small">' + (x.always ? 'Set to always stay online' : 'Not in this group, so it stays online') + '</div></div>' + (x.always ? '' : '<button class="btn" data-act="netPut" data-val="' + esc(x.mac) + '">Put it in</button>') + '</div>';
          }).join('') +
          (state.security && state.security.pin ? '<div class="sub">🔒 Blocking is open to everyone. Switching this group back on needs the PIN, in Settings → Kids\' internet.</div>'
            : '<div class="sub warn">Anyone can switch this. To stop the kids: Settings ⚙ → Kids\' internet → set a PIN.</div>') +
          groupSchedulesHtml(d) +
          (d.id.indexOf('eerogroup-') === 0 ? '<div class="row"><button class="btn" data-act="editGroups">Edit groups</button></div>' : '');
      }
      if (has(d, 'mode') && d.info && d.info.modes) {
        h += '<h3>Security mode</h3><div class="list-buttons">' + Object.keys(d.info.modes).map(function (k) {
          return '<button data-act="mode" data-val="' + esc(k) + '" class="' + (s.mode === k ? 'sel' : '') + '">' + esc(d.info.modes[k]) + '</button>';
        }).join('') + '</div>';
      }
      if (d.kind === 'climate') h += climateHtml(d);
      if (d.kind === 'fan') h += fanHtml(d);
      if (has(d, 'brightness')) {
        h += '<h3>Brightness</h3><input type="range" min="1" max="100" value="' + (s.brightness || 50) + '" style="--p:' + (s.brightness || 50) + '%" data-range="brightness"><div class="range-val">' + (s.brightness || 50) + '%</div>';
      }
      if (d.kind === 'light' && s.tempo != null && isOn(d)) h += '<h3>Speed of the effect</h3><input type="range" min="1" max="100" value="' + s.tempo + '" style="--p:' + s.tempo + '%" data-range="tempo"><div class="range-val">' + tempoWord(s.tempo) + '</div>';
      if (has(d, 'color')) {
        h += colourHtml(s);
      }
      if (has(d, 'effects') && s.effects && s.effects.length) {
        if (s.how) h += '<div class="sub" data-how style="margin-top:12px"><b>How it plays:</b> ' + esc(s.how) + '</div>';
        h += effectsHtml(d, s) + (d.kind === 'light' ? fxcHtml() : '');
      }
      if (has(d, 'playpause')) {
        h += '<h3>Playing</h3>' + (s.nowPlaying ? '<div class="sub">' + esc(s.nowPlaying) + '</div>' : '') +
          '<div class="row"><button class="btn big" data-act="' + (s.playing ? 'pause' : 'play') + '">' + (s.playing ? 'Pause' : 'Play') + '</button>' +
          (has(d, 'stop') ? '<button class="btn big" data-act="stop">Stop</button>' : '') +
          (has(d, 'next') ? '<button class="btn big" data-act="next">Next</button>' : '') + '</div>';
      }
      if (has(d, 'volume')) {
        h += '<h3>Volume</h3><input type="range" min="0" max="100" value="' + (s.volume || 0) + '" style="--p:' + (s.volume || 0) + '%" data-range="volume">';
      }
      if (has(d, 'remote') && d.info && d.info.keys) {
        h += '<h3>Remote</h3><div class="remote">' + d.info.keys.map(function (k) {
          return '<button data-act="key" data-val="' + esc(k) + '">' + esc(REMOTE_LABELS[k] || k) + '</button>';
        }).join('') + '</div>';
      }
      if (d.state && d.state.inputs && d.state.inputs.length) {
        h += '<h3>Input</h3><div class="row">' + d.state.inputs.map(function (i) { return '<button class="btn' + (i.connected ? '' : ' muted') + '" data-act="input" data-val="' + esc(i.id) + '">' + esc(i.label) + '</button>'; }).join('') + '</div>';
      }
      if (has(d, 'apps') && d.info && d.info.apps) {
        var APPN = { netflix: 'Netflix', youtube: 'YouTube', prime: 'Prime Video', disney: 'Disney+', spotify: 'Spotify' };
        h += '<h3>Open an app on this TV</h3><div class="row">' + d.info.apps.map(function (k) { return '<button class="btn" data-act="app" data-val="' + esc(k) + '">' + esc(APPN[k] || k) + '</button>'; }).join('') + '</div>';
      }
      if (d.kind === 'camera') {
        h += '<img class="cam-big" id="camBig" alt="Camera picture">' + (canLive(d) ? '<div class="row"><button class="btn primary big" data-act="watch">Watch live</button></div>' : '');
        if (has(d, 'app')) {
          h += '<div class="sub" style="margin-top:10px">' + (s.lastMotion ? 'Last motion ' + new Date(s.lastMotion).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'No motion in the last 2 days') +
            (s.battery != null ? ' · Battery ' + s.battery + '%' : '') + '</div>' +
            '<div class="row"><button class="btn big" data-act="openApp" data-val="com.arlo.app">Open Arlo app</button></div>';
        }
      }
    }
    if (d.error) h += '<div class="error">' + esc(d.error) + '</div>';
    if (d.info && d.info.own && d.info.own.length) h += '<div class="sub warn">This light has its own schedule in the Tapo app: ' + d.info.own.map(function (x) { return 'comes ' + (x.on ? 'on' : 'off') + (x.sun ? ' with the sun' : ' at ' + clock12(x.at)); }).map(esc).join(', ') + '. It runs without the hub. To stop it, delete it in the Tapo app.</div>';
    if (d.kind === 'light' && d.changed && d.changed.length) h += how('lightlog', 'What changed this light', d.changed.slice(-8).reverse().map(function (x) {
      return '<div class="sub"><b>' + esc(x.what) + '</b> · ' + esc(new Date(x.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true })) + (x.by ? '<br>By ' + esc(x.by) : '') + '</div>';
    }).join(''));

    // Settings for every device
    h += '<h3 data-sec="name">Name and room</h3><input id="renameInput" value="' + esc(d.name) + '">' +
      '<select id="roomSelect"><option value="">No room</option>' + state.rooms.map(function (r) {
        return '<option ' + (d.room === r ? 'selected' : '') + '>' + esc(r) + '</option>';
      }).join('') + '<option value="__new">+ New room…</option></select>' +
      (d.kind === 'light' || d.kind === 'plug' || d.kind === 'fan' || d.kind === 'climate' ? how('devicon', 'Icon', '<div class="row"><button class="btn' + (d.icon ? '' : ' primary') + '" data-act="icon" data-val="">Let the hub choose</button></div>' + artPick('data-act="icon" data-val="', d.icon)) : '') +
      '<div class="row"><button class="btn" data-act="saveName">Save</button>' +
      '<button class="btn" data-act="hide">Hide</button>' +
      (d.adapter === 'samsungtv' ? '<button class="btn" data-act="reportPower" data-val="' + (s.on ? '0' : '1') + '">It\'s actually ' + (s.on ? 'off' : 'on') + '</button>' : '') +
      '<button class="btn danger" data-act="forget">Forget</button></div>';
    var i = d.info || {};
    if (d.kind !== 'light') h += '<div class="info-table">' + [['Address', d.ip], ['Model', i.model], ['Firmware', i.firmware], ['MAC', i.mac], ['LEDs', i.leds], ['Stream', i.stream]]
      .filter(function (r) { return r[1] != null && r[1] !== ''; })
      .map(function (r) { return r[0] + ': <b>' + esc(r[1]) + '</b>'; }).join('<br>') + '</div>';

    // The effects stay where they were scrolled to.
    var fxBox = $('sheetBody').querySelector('.fx-all'), fxAt = fxBox && fxFor === d.id ? fxBox.scrollTop : 0; fxFor = d.id;
    if (first) $('sheetBody').hubKey = null;
    var fxcWas = $('sheetBody').querySelector('[data-fxc]'), fxcX = fxcWas && fxcWas.querySelector('.fxc-row'), fxcAt = fxcX ? fxcX.scrollTop : 0;
    if (!put($('sheetBody'), h)) return fxcAll(d.id);
    var fxcEl = $('sheetBody').querySelector('[data-fxc]');
    if (fxcEl && fxcWas && fxcWas.fxc && fxcWas.fxc.id === d.id) { fxcEl.parentNode.replaceChild(fxcWas, fxcEl); } // (not drawn again: it stays where it was scrolled to)
    fxcAll(d.id);
    fitSheet(); if (fxcAt && fxcX.isConnected) fxcX.scrollTop = fxcAt;
    fxFit($('sheetBody'));
    if (!cw.id) fxMove($('sheetBody'), d.id, function () { return state.sheetMode === 'device' && state.openId === d.id && !$('sheet').classList.contains('hidden'); });
    if (fxAt && (fxBox = $('sheetBody').querySelector('.fx-all'))) fxBox.scrollTop = fxAt;
    if (d.kind === 'camera' && !d.needs) {
      var refreshCam = function () { var img = $('camBig'); if (img) img.src = '/api/devices/' + encodeURIComponent(d.id) + '/snapshot?t=' + Date.now(); };
      refreshCam();
      clearInterval(liveTimer);
      liveTimer = setInterval(refreshCam, has(d, 'app') ? 30000 : 2500);
    }
  }

  // Every effect as a big tile with its colours, in groups: the ones made for these lights by Claude, the light's own, and the ones the hub plays.
  var fxFor = '';
  // The pictures are drawings (svg), and a tablet draws each of them anew as it scrolls by: too slow, so the list went black. Each is made into a plain picture once.
  var fxPics = {}, fxTodo = [], fxBusy = false;
  function fxImg(u) { var b = fxPics[u]; if (!b) setTimeout(fxMake, 0); return '<img alt="" src="' + esc(b || u) + '"' + (b ? '' : ' data-svg="' + esc(u) + '"') + '>'; }
  function fxMake() {
    [].forEach.call(document.querySelectorAll('img[data-svg]'), function (i) { if (!i.fxIn) { i.fxIn = true; fxTodo.push(i); } });
    if (!fxBusy) fxNext();
  }
  function fxNext() {
    var i = fxTodo.shift(), t0 = Date.now(); fxBusy = !!i; if (!i) return;
    var u = i.getAttribute('data-svg'), put1 = function () { if (fxPics[u]) { i.removeAttribute('data-svg'); i.src = fxPics[u]; } setTimeout(fxNext, Date.now() - t0 > 8 ? 16 : 0); };
    if (!document.contains(i) || fxPics[u]) return put1();
    if (!i.complete) { i.addEventListener('load', function () { i.fxIn = false; fxMake(); }, { once: true }); return setTimeout(fxNext, 0); }
    if (!i.naturalWidth) return setTimeout(fxNext, 0);
    var c = document.createElement('canvas'); c.width = 300; c.height = Math.round(300 * i.naturalHeight / i.naturalWidth);
    try { c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); c.toBlob(function (b) { if (b) fxPics[u] = URL.createObjectURL(b); put1(); }); } catch (e) { setTimeout(fxNext, 0); }
  }
  function fxTile(d, e, sel, bare) { // bare: without what it does in words
    var cs = e.colors || [], sub = [e.about, e.move && e.move !== 'Painted' ? e.move : ''].filter(Boolean).join(' · ');
    return '<button data-act="effect" data-val="' + esc(e.id) + '" class="' + (e.pic ? 'pic ' : '') + (sel ? 'sel' : '') + '">' +
      (e.pic ? fxImg('/api/devices/' + encodeURIComponent(d.id) + '/effect.svg?v=2' + (e.by === 'me' ? encodeURIComponent((e.move + cs.join('')).replace(/#/g, '')) : '') + '&id=' + encodeURIComponent(e.id))
        : cs.length ? '<i style="background:' + (cs.length > 1 ? 'linear-gradient(90deg,' + cs.map(esc).join(',') + ')' : esc(cs[0])) + '"></i>' : '') +
      '<b>' + esc(e.name) + '</b>' + (sub && !bare ? '<small>' + esc(sub) + '</small>' : '') + '</button>';
  }
  // In the same groups as in the Effect Lab, one group at a time, so there is next to nothing to scroll. The hub is asked once for each light how they are sorted
  // (again when it has got others).
  var fxLab = {}, fxTab = {};
  function fxGroups(d, s) {
    var l = s.effects, sig = l.map(function (e) { return e.id; }).join(), r = fxLab[d.id], by = {}, seen = {}; l.forEach(function (e) { by[e.id] = e; });
    if (!r || r.sig !== sig || (r.again && Date.now() > r.again)) {
      r = fxLab[d.id] = { sig: sig, list: r && r.list, loved: r && r.loved || [], kind: r && r.kind, all: r && r.all, wait: true };
      api('GET', '/api/effects/lab?device=' + encodeURIComponent(d.id)).then(function (x) { r.list = x.list; r.loved = x.loved || []; r.kind = x.kind; r.all = x; }, function () { r.again = Date.now() + 8000; setTimeout(function () { if (fxLab[d.id] === r) fxAgain(d.id); }, 8200); /* sorted roughly, below, with pictures that stand still: so it's asked again */ }).then(function () { r.wait = false; if (fxLab[d.id] === r) fxAgain(d.id); });
    }
    if (r.wait && !r.list) return null;
    (r.list || []).forEach(function (x) { seen[x.id] = 1; });
    var gs = !r.list ? [] : HubLights.sorted(r.list, r.loved, r.kind, r.kind === 'panels' ? d.id : (d.info || {}).strip ? 'strips' : 'others').map(function (g) { return [g[0], g[1].map(function (x) { seen[x.id] = 1; return by[x.id]; }).filter(Boolean)]; }).filter(function (g) { return g[0] !== 'Yours'; });
    var rest = l.filter(function (e) { return !seen[e.id] && e.by !== 'me' && !e.fold && !e.pick && !(s.fxKind === 'panels' && /^fx:/.test(e.id)); });
    if (rest.length) gs.push([r.list ? 'More' : 'Effects', rest]);
    if (has(d, 'color')) gs.splice(!r.list ? 0 : gs[0] && gs[0][0] === 'New' ? 2 : 1, 0, ['Yours', l.filter(function (e) { return e.by === 'me'; }), true]);
    return gs.filter(function (g) { return g[1].length || g[2]; });
  }
  function effectsHtml(d, s) {
    var gs = fxGroups(d, s), extra = /^(Favourites|New)$/, plays = fxOf(d, s.effect); if (!gs) return '<h3 data-sec="fx">Effects</h3><div class="fx-all fxp"><p class="muted">One moment…</p></div>';
    var name = function (g) { return g[0]; }, want = fxTab[d.id], names = ['All'].concat(gs.map(name));
    if (names.indexOf(want) < 0) want = 'All';
    fxTab[d.id] = want;
    var moves = {}; if (window.HubLab && fxLab[d.id].all) (fxLab[d.id].all.list || []).forEach(function (x) { moves[x.id] = 1; });
    var tile = function (e) { var t = moves[e.id] ? '<button data-act="effect" data-val="' + esc(e.id) + '" class="mov' + (plays === e.id ? ' sel' : '') + '"><canvas data-fx="' + esc(e.id) + '"></canvas><b>' + esc(e.name) + '</b></button>' : fxTile(d, e, plays === e.id, true); return e.by === 'me' ? '<div class="fx-own">' + t + '<button data-act="fxMake" data-val="' + esc(e.id) + '" aria-label="Change ' + esc(e.name) + '">Change</button></div>' : t; };
    var show = gs.filter(function (g) { return want === 'All' ? !extra.test(g[0]) : g[0] === want; });
    if (want === 'All') show.sort(function (a, b) { return !!(a[2] && !a[1].length) - !!(b[2] && !b[1].length); }); // nothing made yet: that goes last
    return '<h3 data-sec="fx">Effects</h3><div class="lx-chips fx-chips">' + names.map(function (n, i) { var g = gs[i - 1]; return '<button data-fxtab="' + esc(n) + '" class="' + (n === want ? 'sel' : '') + '">' + (n === 'Favourites' ? '♥ ' : '') + esc(n) + (g && g[1].length ? ' <em>' + g[1].length + '</em>' : '') + '</button>'; }).join('') + '</div>' +
      (HubLights.asks(d) ? '<button class="fx-check" data-act="fxCheck" data-val="">Can yours show different colours along it? Check it</button>' : '') +
      '<div class="fx-all fxp' + (want === 'All' ? ' every' : '') + '">' + show.map(function (g) {
        return '<div class="fx-group' + (g[2] ? ' ours' : '') + '">' + (want === 'All' ? '<h4>' + esc(g[0]) + '</h4>' : '') + '<div class="fx-grid">' + g[1].map(tile).join('') + (g[2] ? '<button class="fx-new" data-act="fxMake" data-val=""><b>+ Make your own</b></button>' : '') + '</div></div>';
      }).join('') + '</div>';
  }
  // "Can I have 3 across instead of 4 so they're bigger to see?" (30 December 2026): always three, whatever the width of the window; two on a phone. The rest is scrolled to.
  function fxFit(box) {
    var a = box.querySelector('.fxp'); if (!a || !a.clientWidth) return;
    a.style.setProperty('--n', window.innerWidth > 900 || a.clientWidth > 560 ? 3 : 2);
  }
  // They move, like in the Effect Lab.
  function fxMove(box, id, up) {
    var a = box.querySelector('.fxp'), d = state.devices[id], r = fxLab[id]; if (!a || !d || !r || !r.all || !r.all.list || !a.querySelector('canvas[data-fx]')) return;
    window.HubLab.gallery(a, r.all, d, function () { return document.body.contains(a) && up(); }, function () { var w = fxPlays(state.devices[id] || {}); return w && { id: w.base.id, colors: w.set && w.set[1], speed: (state.devices[id].state || {}).tempo }; });
  }
  // ---- The colours and the speed of the effect that plays, on the light's own page ----
  // "When I pick an effect and I can choose the colour in the Effect Lab, can that be on when I just click on the light logo as well, so I don't have to go into the Effect Lab to do that?"
  // (2 January 2027). A tap on an effect plays it, and its colours are under the list; whatever is picked there plays at once, like in the Lab. The colours
  // go down, a few rows at a time ("instead of scrolling across, can I scroll down?", that evening), and it folds away to one line as soon as the effects are scrolled, so that there's room for them.
  var fxHold = {}, fxcLate = {}; // what was just picked, until the light says so itself: { base, set, at }
  function fxIn(d, id) { return (((fxLab[d.id] || {}).list) || []).filter(function (x) { return x.id === id; })[0] || null; }
  function fxOf(d, id) { var x = id && fxIn(d, id), o = fxHold[d.id]; return x ? x.pick || id : o && !x && /^my:p/.test(id || '') ? o.base.id : id; } // the one it was made from: that is the tile to tick
  function fxPlays(d) {
    var s = d.state || {}, o = fxHold[d.id], x; if (o && Date.now() - o.at < 6000) return o; if (!s.effect || !isOn(d) || !window.HubLab) return null;
    x = fxIn(d, s.effect); if (!x) return o && /^my:p/.test(s.effect) ? o : null;
    return { base: x.pick && fxIn(d, x.pick) || x, set: x.chosen ? HubSchemes.find(x.chosen) || [x.name.split(' · ')[1] || 'My colours', x.chosen] : null };
  }
  function fxcHtml() { return '<div class="fxc none" data-fxc></div>'; }
  function fxcPut(el, d) {
    var w = d && fxPlays(d), b = w && w.base, can = b && HubLab.canColour(b); if (!el) return;
    if (!w || (!can && d.adapter !== 'nanoleaf')) { el.className = 'fxc none'; el.fxc = null; el.innerHTML = ''; return; }
    el.classList.remove('none'); var n = (d.state || {}).tempo, show = el.fxcShow || 'All', key = [d.id, b.id, can, show].join('|'), set = w.set && w.set[1].join(), sets, one, h;
    if (!el.fxc || el.fxc.key !== key) {
      sets = can ? HubLab.sets(b) : []; var own = sets.some(function (z) { return z[2] === 'own'; }), test = (HubSchemes.GROUPS.filter(function (g) { return g[0] === show; })[0] || [])[1];
      one = function (v, s) { return HubSchemes.tile('data-fxc-set="' + v + '"', s, '', true); };
      h = '<button class="fxc-top" data-fxc-fold><b></b><span></span><em>' + (window.innerWidth > 900 ? 'Colours' : can ? 'Colours and speed' : 'Speed') + '</em><i></i></button><div class="fxc-in">' +
        (can ? '<div class="lx-chips fxc-chips">' + ['All'].concat(HubSchemes.GROUPS.map(function (g) { return g[0]; }), own ? ['Made for it'] : []).map(function (g) { return '<button data-fxc-show="' + g + '" class="' + (g === show ? 'sel' : '') + '">' + g + '</button>'; }).join('') + '</div><div class="fxc-row">' +
          (show === 'All' ? one('', ['As it was made', HubLab.made(b)]) : '') + sets.map(function (s, i) { return [i, s]; }).filter(function (z) { return show === 'All' || (show === 'Made for it' ? z[1][2] === 'own' : z[1][2] !== 'own' && test.test(z[1][2])); }).map(function (z) { return one(z[0], z[1]); }).join('') + '</div>'
          : '<p>This one was made in the Nanoleaf app, so its colours can only be changed there.</p>') + '<div class="fxc-speed"></div></div>';
      el.innerHTML = h; el.fxc = { key: key, id: d.id, sets: sets, seen: null }; if (can) HubSchemes.paint(el, el.querySelector('.fxc-row'));
    }
    el.fxc.now = w; var sel = null, mark = [set, can].join('|');
    el.querySelector('.fxc-top b').textContent = b.name; el.querySelector('.fxc-top span').textContent = w.set ? w.set[0] : '';
    if (can && el.fxc.seen !== mark) {
      el.fxc.seen = mark; [].forEach.call(el.querySelectorAll('.sch'), function (t) { var v = t.getAttribute('data-fxc-set'), on = !sel && (v === '' ? !set : el.fxc.sets[v][1].join() === set); if (on) sel = t; t.classList.toggle('sel', on); });
      if (!el.fxcTap) fxcSight(el); el.fxcTap = false;
    }
    var sp = el.querySelector('.fxc-speed'), no = n == null; h = '<small>Speed</small>' + dimHtml('data-fxc-tempo aria-label="Speed"', no ? 50 : n, no ? '–' : tempoWord(n), no);
    if (el.fxc.speed !== h && !(Date.now() - (el.fxcSlid || 0) < 2500)) { el.fxc.speed = h; sp.innerHTML = h; }
  }
  function fxcAll(id) { // wherever that light's page is open
    var d = state.devices[id]; if (!d) return;
    if (cw.id === id) fxcPut($('cPop').querySelector('[data-fxc]'), d);
    if (state.sheetMode === 'device' && state.openId === id) fxcPut($('sheetBody').querySelector('[data-fxc]'), d);
  }
  function fxcOpen(el, on) { if (!el) return; el.classList.toggle('open', on); el.fxcAt = Date.now(); el.fxcFrom = null; if (on) { fxcSight(el); fxcKeep(el); } }
  function fxcSight(el) { // the chosen one in sight
    var t = el.querySelector('.sch.sel'), row = el.querySelector('.fxc-row'); if (!row || !row.clientHeight) return;
    if (t) row.scrollTop = Math.max(0, t.offsetTop - (row.clientHeight - t.offsetHeight) / 2); row.classList.toggle('few', row.scrollHeight <= row.clientHeight + 1); // few: nothing to scroll, and then the page under it must not take the finger either
  }
  function fxcKeep(el) { // the picture of the effect that plays stays in sight above it, to see each colour on
    var t = (el.closest('#cPop') || $('sheetBody')).querySelector('.fx-grid [data-act="effect"].sel'), box = t && t.parentElement, a, b, c;
    while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement; if (!box) return;
    a = t.getBoundingClientRect(); b = box.getBoundingClientRect(); c = box.querySelector('.cp-fx > .fx-chips'); c = b.top + (c ? c.offsetHeight : 0);
    if (a.bottom + 8 > Math.min(b.bottom, el.getBoundingClientRect().top)) box.scrollTop += a.bottom + 8 - Math.min(b.bottom, el.getBoundingClientRect().top); else if (a.top < c) box.scrollTop -= c + 6 - a.top;
  }
  // An effect was tapped: its colours open, and the tile that was tapped stays in sight above them.
  function fxcTapped(id, v, root) {
    var d = state.devices[id], x = d && fxIn(d, v), el = root.querySelector('[data-fxc]'); fxHold[id] = x ? { base: x, set: null, at: Date.now() } : null; if (!el) return;
    fxcPut(el, d); fxcOpen(el, true);
  }
  function fxcSend(id, o) {
    clearTimeout(fxcLate[id]); fxcLate[id] = setTimeout(function () { // (a few taps in a hurry: only the last)
      var d = state.devices[id] || {}; o.at = Date.now();
      api('POST', '/api/effects/play', { items: [{ device: id, id: o.base.id }], colors: o.set ? o.set[1] : undefined, scheme: o.set ? o.set[0] : undefined, speed: (d.state || {}).tempo || undefined })
        .catch(function (e) { toast(e.message, true); if (fxHold[id] === o) { fxHold[id] = null; fxcAll(id); } });
    }, 220);
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-fxc]'), b = el && el.fxc && e.target.closest('button'), id = b && el.fxc.id, v; if (!b) return; if (el.closest('#cPop')) lqSoon();
    if (b.hasAttribute('data-fxc-fold')) return fxcOpen(el, !el.classList.contains('open'));
    if (b.hasAttribute('data-fxc-show')) { el.fxcShow = b.getAttribute('data-fxc-show'); v = b.parentNode.scrollLeft; fxcPut(el, state.devices[id]); el.querySelector('.fxc-chips').scrollLeft = v; return; }
    if (!b.hasAttribute('data-fxc-set')) return;
    v = b.getAttribute('data-fxc-set'); el.fxcTap = true; fxHold[id] = { base: el.fxc.now.base, set: v === '' ? null : el.fxc.sets[v], at: Date.now() }; fxcPut(el, state.devices[id]); fxcSend(id, fxHold[id]);
  });
  document.addEventListener('input', function (e) {
    var el = e.target.hasAttribute('data-fxc-tempo') && e.target.closest('[data-fxc]'), v = Number(e.target.value), id, d; if (!el || !el.fxc) return; id = el.fxc.id; d = state.devices[id]; el.fxcSlid = Date.now(); el.fxc.speed = null;
    if (el.closest('#cPop')) lqSoon(); e.target.style.setProperty('--p', v + '%'); e.target.nextElementSibling.textContent = tempoWord(v); if (d && d.adapter !== 'tuya') slideSend(id, 'tempo', v);
  });
  document.addEventListener('change', function (e) { var el = e.target.hasAttribute('data-fxc-tempo') && e.target.closest('[data-fxc]'); if (el && el.fxc) slideSend(el.fxc.id, 'tempo', Number(e.target.value)); });
  document.addEventListener('scroll', function (e) { // the effects need the room
    var t = e.target, pop = t.closest && t.closest('#cPop'), el = pop ? (t.classList.contains('cp-main') || t.classList.contains('fx-all')) && pop.querySelector('.fxc.open') : state.sheetMode === 'device' && t.contains && t !== document && (t.classList.contains('fx-all') || t.contains($('sheetBody'))) && $('sheetBody').querySelector('.fxc.open'); if (!el || Date.now() - el.fxcAt < 500) return;
    if (el.fxcFrom == null) el.fxcFrom = t.scrollTop; else if (Math.abs(t.scrollTop - el.fxcFrom) > 40) fxcOpen(el, false);
  }, true);
  function fxAgain(id) { if (cw.id === id) colourFx(); if (state.sheetMode === 'device' && state.openId === id) renderSheet(); fxcAll(id); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-fxtab]'); if (!b) return; var id = b.closest('#cPop') ? cw.id : state.openId, x = b.parentNode.scrollLeft; if (!id) return;
    var main = b.closest('.cp-main'), fx = main && main.querySelector('.cp-fx'), top = fx ? fx.offsetTop : 0, past = main && main.scrollTop > top; // on a phone, with the wheel scrolled away: the row of groups stays where it is, however few there are in the new one
    if (fx) fx.style.minHeight = past ? main.clientHeight + 'px' : '';
    fxTab[id] = b.getAttribute('data-fxtab'); fxFor = ''; cw.top = true; fxAgain(id); cw.top = false; // (fxFor, cw.top: begin at the top)
    if (past) main.scrollTop = top;
    [].forEach.call(document.querySelectorAll('.fx-chips'), function (c) { c.scrollLeft = x; });
  });

  // On the tablet a device's whole menu shows at once, with nothing to scroll: each heading and what's under it is one block, set out in
  // as many columns as it takes, with the effects in a column of their own that scrolls. Phones keep one long list.
  function fitSheet() {
    var sh = $('sheet'), body = $('sheetBody'), card = sh.querySelector('.sheet-card');
    sh.className = sh.className.replace(/ ?\b(dev|c[123]|tight|tiny)\b/g, '');
    if (window.innerWidth <= 900 || window.innerHeight >= window.innerWidth || state.sheetMode !== 'device') return;
    if (!body.querySelector('.dv')) {
      var wrap = document.createElement('div'), main = document.createElement('div'), sec = null, fx = null, kids = Array.prototype.slice.call(body.childNodes);
      wrap.className = 'dv'; main.className = 'dv-main'; wrap.appendChild(main);
      kids.forEach(function (n, i) {
        if (i < 2) return; // the name and the line under it stay across the top
        if (!sec || n.tagName === 'H3') { sec = document.createElement('section'); if (n.getAttribute && n.getAttribute('data-sec') === 'fx') { fx = sec; sec.className = 'dv-fx'; } else main.appendChild(sec); }
        sec.appendChild(n);
      });
      var col = main.querySelector('[data-sec="colour"]'), nm = main.querySelector('[data-sec="name"]');
      if (col && nm) main.insertBefore(nm.parentNode, col.parentNode); // the colour wheel gets a column to itself
      if (fx) wrap.appendChild(fx);
      body.appendChild(wrap);
    }
    var fits = function () { return card.scrollHeight <= card.clientHeight + 1 && card.scrollWidth <= card.clientWidth + 1; };
    var hasFx = !!body.querySelector('.dv-fx'), tries = hasFx ? ['c2', 'c2 tight'] : ['c1', 'c2', 'c3', 'c2 tight', 'c3 tight'], base = sh.className;
    for (var i = 0; i < tries.length; i++) { sh.className = base + ' dev ' + tries[i]; if (fits()) return; }
  }
  window.addEventListener('resize', function () { if (state.openId && state.sheetMode === 'device' && !/hidden/.test($('sheet').className)) fitSheet(); });
  $('sheetBody').addEventListener('load', function (e) { if (e.target.id === 'camBig' && state.sheetMode === 'device') fitSheet(); }, true);

  $('sheetBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b || state.sheetMode === 'plan' || state.sheetMode === 'lab') return;
    var id = state.openId, a = b.getAttribute('data-act'), v = b.getAttribute('data-val');
    if (state.sheetMode === 'account') return accountClick(a, b);
    if (state.sheetMode === 'groups') return groupsClick(a, v, b);
    if (state.sheetMode === 'automation') return automationClick(a, v, b);
    if (state.sheetMode === 'event') return eventClick(a, b);
    if (a === 'watch') { closeSheets(); return openCamFull(id); }
    if (a === 'relogin') return openAccount(v);
    if (a === 'reportPower') { b.disabled = true; return act(id, 'reportPower', v === '1').then(function () { toast('Thanks. The hub will remember how the screen answers when it\'s ' + (v === '1' ? 'on' : 'off') + '.'); renderSheet(true); }, function () { b.disabled = false; }); }
    if (a === 'editGroups') return openGroups();
    if (a === 'netPut') { // from a group's window: one that belongs to the same people goes in as well
      var np = netClients().filter(function (x) { return x.mac === v; })[0] || { name: 'It' }, gd = state.devices[id] || {}; b.disabled = true;
      return act('eero-account', 'moveClient', { mac: v, groupId: id.replace('eerogroup-', '') }).then(function () { toast(np.name + ' is in ' + gd.name + ' now.'); }, function () { b.disabled = false; });
    }
    if (a === 'fxMake' || a === 'fxCheck') return HubLights.make({ id: v, device: id, check: a === 'fxCheck', back: function () { openSheet(id); } });
    if (a === 'grpSched') return openAutomation(v ? { type: 'schedule', id: v } : { type: 'schedule', deviceId: id });
    if (a === 'openApp') return launchApp(v);
    if (a === 'power') return act(id, 'power', v === '1');
    if (a.indexOf('clm') === 0) return climateClick(id, a, v);
    if (a.indexOf('fan') === 0) return fanClick(id, a, v);
    if (a === 'saveName') {
      var room = $('roomSelect').value, addRoom = Promise.resolve();
      if (room === '__new') {
        room = (window.prompt('Name of the new room (for example Front lounge):') || '').trim();
        if (!room) return;
        if (state.rooms.indexOf(room) < 0) addRoom = api('POST', '/api/settings', { rooms: state.rooms.concat([room]) }).then(function () { if (state.rooms.indexOf(room) < 0) state.rooms = state.rooms.concat([room]); });
      }
      return addRoom.then(function () { return act(id, 'rename', $('renameInput').value); }).then(function () { return act(id, 'room', room); })
        .then(function () { toast('Saved' + (room ? ' in ' + room : '')); renderSheet(true); });
    }
    if (a === 'icon') return act(id, 'icon', v || '').then(function () { toast(v ? 'Icon changed.' : 'The hub picks the icon.'); renderSheet(true); }, function () {});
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
      return act(id, 'credentials', cred).then(function () {
        toast('Connected');
        // A camera wall picked by hand wouldn't show the new camera: add it at the end.
        var pick = state.settings.wallCameras, dv = state.devices[id];
        if (dv && dv.kind === 'camera' && pick && pick.length && pick.indexOf(id) < 0) return api('POST', '/api/settings', { wallCameras: pick.concat([id]) }).then(function () { state.settings.wallCameras = pick.concat([id]); state.camEdit = null; if (state.page === 'cameras') renderWall(); });
      }, function () {}).then(function () { renderSheet(true); });
    }
    if (a === 'pair') {
      b.disabled = true; b.textContent = 'Pairing…';
      return act(id, 'pair').then(function () { toast('Paired'); closeSheets(); }, function () { renderSheet(true); });
    }
    if (a === 'effect' && HubLights.asks(state.devices[id], v)) return HubLights.make({ device: id, check: true, play: v, back: function () { openSheet(id); } });
    if (a === 'effect' && state.devices[id]) {
      // Tick it straight away and keep it ticked; the light confirms a moment later.
      var dd = state.devices[id]; dd.state = Object.assign({}, dd.state, { on: true, effect: v }); fxHold[id] = null; renderSheet(true); fxcTapped(id, v, $('sheetBody'));
    }
    act(id, a, v);
  });
  // Sliders send while they are dragged, so lights follow your finger. At most one request per device is in
  // flight; while it runs only the newest slider value is kept and sent next, so commands never pile up or arrive out of order.
  var slideBusy = {}, slidePending = {};
  var slideWait = {}, slideAt = {};
  function slideDrop(id) { ['brightness', 'color'].forEach(function (a) { delete slidePending[id + '|' + a]; clearTimeout(slideWait[id + '|' + a]); }); } // switched on or off: a value still waiting must not follow it
  function slideSend(id, action, value, now) {
    var k = id + '|' + action, d = state.devices[id];
    // Smart Life lights go through the internet, with a monthly limit.
    if (d && d.adapter === 'tuya' && !now) { // twice a second at most, always ending on the last value
      var gap = 500 - (Date.now() - (slideAt[k] || 0));
      clearTimeout(slideWait[k]);
      if (gap > 0) { slideWait[k] = setTimeout(function () { slideSend(id, action, value, true); }, gap); return; }
    }
    slideAt[k] = Date.now();
    if (d && action === 'color') d.state = Object.assign({}, d.state, { on: true, color: value });
    if (d && action === 'tempo') d.state = Object.assign({}, d.state, { tempo: value });
    if (d && action === 'brightness') d.state = Object.assign({}, d.state, { on: true, brightness: value });
    if (slideBusy[k]) { slidePending[k] = value; return; }
    slideBusy[k] = true;
    var done = function () {
      slideBusy[k] = false;
      if (slidePending[k] != null) { var v = slidePending[k]; delete slidePending[k]; slideSend(id, action, v); }
    };
    act(id, action, value).then(done, done);
  }
  // A finger that lands on a dimmer while scrolling or swiping past must not switch the light on: nothing is sent until it slides along it.
  (function () {
    var g = null, mine = function (t) { return t && t.tagName === 'INPUT' && t.type === 'range' && ['data-dim', 'data-dim-all', 'data-lq-dim', 'data-lq-tempo', 'data-fxc-tempo'].some(function (a) { return t.hasAttribute(a); }); };
    var put = function (t, v) { t.value = v; t.style.setProperty('--p', v + '%'); };
    document.addEventListener('pointerdown', function (e) { g = e.pointerType === 'touch' && mine(e.target) ? { t: e.target, x: e.clientX, y: e.clientY, was: e.target.value, want: null, ok: false } : null; }, true);
    document.addEventListener('pointermove', function (e) {
      if (!g || g.ok) return;
      var dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y);
      if (dx < 6 || dx < dy) return;
      g.ok = true; if (g.want != null) { put(g.t, g.want); g.t.dispatchEvent(new Event('input', { bubbles: true })); }
    }, true);
    var drop = function () { if (g && !g.ok) { put(g.t, g.was); var t = g.t, was = g.was; setTimeout(function () { put(t, was); }, 0); } var o = g; setTimeout(function () { if (g === o) g = null; }, 60); };
    document.addEventListener('pointerup', drop, true); document.addEventListener('pointercancel', drop, true);
    ['input', 'change'].forEach(function (n) { document.addEventListener(n, function (e) {
      if (!g || g.ok || e.target !== g.t) return;
      if (n === 'input') g.want = e.target.value;
      e.stopPropagation(); put(e.target, g.was);
    }, true); });
  })();
  // The dimmers on the tiles. The page isn't redrawn while a finger is on one.
  var dimTimer = 0;
  $('roomsBody').addEventListener('input', function (e) {
    var t = e.target, one = t.getAttribute('data-dim'), all = t.hasAttribute('data-dim-all'), v = Number(t.value);
    if (!one && !all) return;
    state.dimming = true; clearTimeout(dimTimer); dimTimer = setTimeout(dimDone, 4000);
    var show = function (x) { x.style.setProperty('--p', v + '%'); x.nextElementSibling.textContent = v + '%'; };
    show(t);
    if (one) return slideSend(one, 'brightness', v);
    var r = roomList().filter(function (x) { return x.id === state.room; })[0];
    if (r) dimmables(withPhotoLights(r).devs).filter(isOn).forEach(function (d) {
      var x = $('roomsBody').querySelector('[data-dim="' + d.id + '"]');
      if (x) { x.value = v; show(x); }
      slideSend(d.id, 'brightness', v);
    });
  });
  $('roomsBody').addEventListener('change', function (e) {
    if (e.target.hasAttribute('data-dim') || e.target.hasAttribute('data-dim-all')) { clearTimeout(dimTimer); dimTimer = setTimeout(dimDone, 700); }
  });
  function dimDone() { state.dimming = false; queueRender(); }
  $('sheetBody').addEventListener('input', function (e) {
    var t = e.target;
    if (t.style && t.getAttribute && t.getAttribute('data-range')) { t.style.setProperty('--p', t.value + '%'); var rv = t.nextElementSibling; if (rv && rv.className === 'range-val') rv.textContent = t.getAttribute('data-range') === 'tempo' ? tempoWord(Number(t.value)) : t.value + '%'; }
    if (t.getAttribute && t.getAttribute('data-range')) slideSend(state.openId, t.getAttribute('data-range'), Number(t.value));
  });
  $('sheetBody').addEventListener('change', function (e) {
    // "+ New room…" asks for the name straight away and saves.
    if (e.target.id === 'roomSelect' && e.target.value === '__new') { var sv = document.querySelector('[data-act="saveName"]'); if (sv) sv.click(); return; }
    var t = e.target;
    if (t.getAttribute('data-range')) { slideSend(state.openId, t.getAttribute('data-range'), Number(t.value)); t.blur(); }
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
    }, function (e) {
      // Arlo refused the hub (its bot block, not a wrong password): from now on the Cameras tab goes to Arlo's website.
      if (f.name === 'arlo' && /bot protection|blocked/i.test(e.message)) { try { localStorage.setItem('arloHubTried', '1'); } catch (x) {} }
      toast(e.message, true); b.disabled = false; b.textContent = busyText;
    });
  }

  // A group's schedules, shown in its window ("Internet off at 8pm on school nights").
  function groupSchedulesHtml(d) {
    var list = state.automation.schedules.filter(function (x) { return x.step && x.step.deviceId === d.id; });
    return '<h3>Schedules</h3>' + (list.length ? list.map(function (x) {
      return '<div class="auto-item' + (x.enabled ? '' : ' off') + '"><div><b>' + esc(x.name) + '</b><div class="muted small">' + esc(schedWhen(x) + ' · internet ' + (x.step.value ? 'on' : 'off') + (x.enabled ? '' : ' · switched off')) + '</div></div>' +
        '<div><button class="btn" data-act="grpSched" data-val="' + esc(x.id) + '">Edit</button></div></div>';
    }).join('') : '<div class="sub">None yet. For example: internet off at 8pm on school nights, and back on at 7am.</div>') +
      '<div class="row"><button class="btn" data-act="grpSched" data-val="">Add a schedule</button></div>';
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
      h += '<div class="sub">Make your own groups (for example "Sam" with Sam\'s phone and laptop), then switch the whole group\'s internet on or off from its tile, or on a schedule. The groups appear under <b>Internet</b> in Rooms.</div>';
      if (!(state.security && state.security.pin)) h += '<div class="help">To stop the kids switching their internet back on, set a PIN: Settings ⚙ → Kids\' internet. Then switching a group, and changing its schedules, need the PIN.</div>';
      h += groups.length ? groups.map(function (x) {
        return '<div class="row"><button class="btn" data-act="grpEdit" data-val="' + esc(x.id) + '">' + esc(x.name) + ' (' + x.macs.filter(function (m) { return (bs.moved || []).indexOf(m) < 0; }).length + ')</button></div>';
      }).join('') : '<div class="help">No groups yet.</div>';
      h += '<div class="row"><button class="btn primary big" data-act="grpNew">New group</button></div>';
      var prof = bs.profiles || [];
      h += syncHtml();
      if (!bs.sync && (prof.length || bs.showProfiles)) {
        h += '<h3>Profiles from the eero app</h3><div class="sub">' + (bs.showProfiles
          ? 'Shown as tiles: ' + esc(prof.join(', ')) + '. Hide them to use only the groups you make here.'
          : 'Hidden (' + esc(prof.join(', ')) + '). The hub uses only the groups you make here. Hiding them doesn\'t change anything in the eero app.') + '</div>' +
          '<div class="row"><button class="btn" data-act="grpProfiles" data-val="' + (bs.showProfiles ? '0' : '1') + '">' + (bs.showProfiles ? 'Hide eero profiles' : 'Show eero profiles too') + '</button></div>';
      }
      if (!clients.length) h += '<div class="help">Loading your eero devices… (this can take a minute after connecting)</div>';
      $('sheetBody').innerHTML = h;
      return;
    }
    var also = function (m) { return groups.filter(function (x) { return x.id !== g.id && x.macs.indexOf(m) >= 0; }).map(function (x) { return x.name; }).join(', '); };
    h += '<label class="block">Group name<input id="grpName" value="' + esc(g.name || '') + '" placeholder="e.g. Kids"></label>' +
      '<h3>Devices on your Wi-Fi</h3><div class="sub">A device can be in as many groups as you like. It is blocked when any one of them is, and has internet again when none of them is.</div><input id="grpQ" class="search" placeholder="Search by name, maker or address" autocomplete="off"><div class="check-list" id="grpList">' +
      clients.slice().sort(function (x, y) { return (g.macs.indexOf(y.mac) >= 0) - (g.macs.indexOf(x.mac) >= 0) || (!!y.connected - !!x.connected) || x.name.localeCompare(y.name); }).map(function (c) {
        var on = g.macs.indexOf(c.mac) >= 0;
        return '<label data-q="' + esc(clientWords(c)) + '"><input type="checkbox" data-mac="' + esc(c.mac) + '"' + (on ? ' checked' : '') + '><span><b>' + esc(c.name + (c.also ? ' (' + c.also + ')' : '')) + '</b><br><span class="muted">' +
          (also(c.mac) ? '<b class="gtag">Also in ' + esc(also(c.mac)) + '</b> · ' : '') + esc([c.maker, c.model, c.ip, c.connected ? 'connected' : 'not connected now', c.paused ? 'internet paused' : ''].filter(Boolean).join(' · ')) + '</span></span></label>';
      }).join('') + '</div><div class="help hidden" id="grpNone">Not on the list. eero only knows devices that have been on your Wi-Fi: a screen or monitor with just a cable to a computer isn\'t on it. Connect it to the Wi-Fi in its own settings, wait a minute, and look again.</div>' +
      '<div class="row"><button class="btn primary big" data-act="grpSave">Save group</button><button class="btn" data-act="grpCancel">Cancel</button>' +
      (g.id ? '<button class="btn danger" data-act="grpDelete">Delete group</button>' : '') + '</div>';
    $('sheetBody').innerHTML = h;
  }
  function clientWords(c) { return [c.name, c.also, c.inEero, c.nickname, c.maker, c.model, c.type, typeName(c.type), c.ip, c.mac].filter(Boolean).join(' ').toLowerCase(); }
  // Hides rows instead of drawing the list again: the ticks stay.
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'grpQ') return;
    var words = e.target.value.toLowerCase().split(/\s+/).filter(Boolean), any = false;
    $('grpList').querySelectorAll('label').forEach(function (l) {
      var q = l.getAttribute('data-q'), ok = words.every(function (w) { return q.indexOf(w) >= 0; });
      l.classList.toggle('hidden', !ok); any = any || ok;
    });
    $('grpNone').classList.toggle('hidden', any);
  });
  function syncHtml() {
    var bs = (state.devices['eero-account'] || {}).state || {};
    if (!bs.clients) return '';
    return '<h3>New devices</h3><div class="' + (bs.guard && (bs.blind || !(state.security && state.security.pin)) ? 'error' : 'sub') + '">' + (bs.guard ? (state.security && state.security.pin ? bs.blind ? '⚠ Not working right now: the hub can\'t tell which device on the list is this tablet, so it blocks nothing new in case it blocks itself.' : '✓ On. A device from outside is blocked until you allow it with the PIN. Your own phones and computers are known again by themselves when they change their Wi-Fi address, and that doesn\'t get them past a block.' : '⚠ This needs a PIN. Set one below and it starts.') : 'Off. New devices can use the internet straight away.') + '</div>' +
      '<div class="row"><button class="btn' + (bs.guard ? '' : ' primary') + '" data-act="grpGuard" data-val="' + (bs.guard ? '0' : '1') + '">' + (bs.guard ? 'Stop blocking new devices' : 'Block new devices until I allow them') + '</button></div>' +
      '<h3>Same groups as the eero app</h3><div class="sub">' + (bs.sync ? '✓ On. Groups, names and blocking are the same here and in the eero app, whichever one you change. A device in several groups shows in just one of them there.' : 'Off. Blocked devices and names already match the eero app, but the groups are only on this hub.') + '</div>' +
      '<div class="row"><button class="btn' + (bs.sync ? '' : ' primary') + '" data-act="grpSync" data-val="' + (bs.sync ? '0' : '1') + '">' + (bs.sync ? 'Stop matching groups' : 'Match groups with the eero app') + '</button></div>';
  }
  // While an internet screen is showing, eero is read again every 20 seconds, so a change made in the eero app shows up here.
  setInterval(function () {
    var br = state.devices['eero-account'];
    var tab = $('settings').className === 'sheet' && state.setTab === 'internet';
    if (!br || br.needs || document.hidden || Date.now() - lastTouch > 3 * 60000 || !(tab || (state.page === 'rooms' && state.room === 'net'))) return;
    api('POST', '/api/devices/eero-account/action', { action: 'sync' }, true).then(function () { if (tab && !settingsTyping()) renderSettings(); }, function () {});
  }, 20000);
  function groupsClick(a, v) {
    var bs = (state.devices['eero-account'] || {}).state || {};
    if (a === 'grpNew') { state.groupEdit = { id: null, name: '', macs: [] }; return renderGroups(); }
    if (a === 'grpEdit') {
      var g = (bs.groups || []).filter(function (x) { return x.id === v; })[0];
      state.groupEdit = { id: g.id, name: g.name, macs: g.macs.slice() };
      return renderGroups();
    }
    if (a === 'grpCancel') { state.groupEdit = null; return renderGroups(); }
    if (a === 'grpSync') {
      if (v === '1' && !confirm('Use the same groups here and in the eero app? Your hub groups are added to the eero app as Profiles, and Profiles from the eero app show here. The eero app shows each device in one group only; its other groups stay on the hub, and blocking them works just the same.')) return;
      toast(v === '1' ? 'Matching the groups with eero…' : 'Stopping…');
      return act('eero-account', 'syncGroups', v === '1').then(function () { toast(v === '1' ? 'Done. The hub and the eero app have the same groups now.' : 'The groups here and in the eero app are separate again.'); state.sheetMode === 'groups' && $('sheet').className === 'sheet' ? renderGroups() : renderSettings(); }, function () {});
    }
    if (a === 'grpGuard') return act('eero-account', 'guardNew', v === '1').then(function () { toast(v === '1' ? 'New devices are blocked until you allow them.' : 'New devices can use the internet straight away.'); state.sheetMode === 'groups' ? renderGroups() : renderSettings(); }, function () {});
    if (a === 'grpProfiles') return act('eero-account', 'showProfiles', v === '1').then(function () { renderGroups(); }, function () {});
    if (a === 'grpDelete') {
      if (!confirm(bs.sync ? 'Delete this group here and in the eero app? Its devices will be in no group.' : 'Delete this group? The devices keep whatever internet setting they have now.')) return;
      return act('eero-account', 'deleteGroup', state.groupEdit.id).then(function () { state.groupEdit = null; renderGroups(); });
    }
    if (a === 'grpSave') {
      var macs = [], boxes = $('sheetBody').querySelectorAll('[data-mac]');
      for (var k = 0; k < boxes.length; k++) if (boxes[k].checked) macs.push(boxes[k].getAttribute('data-mac'));
      return act('eero-account', 'saveGroup', { id: state.groupEdit.id, name: $('grpName').value, macs: macs })
        .then(function () { toast('Group saved. Its tile is under Internet in Rooms.'); state.groupEdit = null; renderGroups(); });
    }
  }

  document.addEventListener('click', function (e) {
    if (e.target.hasAttribute('data-close') || (e.target.classList.contains('sheet') && !/^(sheet|settings|chat)$/.test(e.target.id))) closeSheets(); // (those three: see closeSheets)
  });

  // ---------- Scan ----------
  setInterval(function () { if (state.scan && state.scan.running) renderScan(); }, 20000);
  function renderScan() {
    var s = state.scan || {};
    // If the hub went quiet mid-scan (it restarted, or the last message was lost), don't spin for ever.
    if (s.running && state.scanSeenAt && Date.now() - state.scanSeenAt > 300000) s = Object.assign({}, s, { running: false });
    $('scanBar').className = 'scan-bar' + (s.running || (s.message && Date.now() - (s.lastScan || 0) < 8000) ? '' : ' hidden');
    $('scanFill').style.width = (s.running ? (s.progress || 3) : 100) + '%';
    $('scanText').textContent = s.message || '';
  }
  setInterval(renderScan, 2000);

  // ---------- Heat pump (Sensibo) ----------
  // Dial gauge: a 270-degree arc with tick marks, the target in the middle and − / + underneath.
  function dialHtml(val, temps, unit, room, mode) { // mode: an extra line in the middle ("Off", "Cool")
    var nums = (temps || []).map(Number).filter(function (x) { return !isNaN(x); });
    var lo = nums.length ? Math.min.apply(null, nums) : 16, hi = nums.length ? Math.max.apply(null, nums) : 30;
    var f = val == null || hi === lo ? 0 : Math.max(0, Math.min(1, (val - lo) / (hi - lo)));
    var cx = 120, cy = 120, R = 98;
    function pt(a, r) { var t = a * Math.PI / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; }
    function arc(a0, a1, r) { var p0 = pt(a0, r), p1 = pt(a1, r); return 'M' + p0[0].toFixed(1) + ' ' + p0[1].toFixed(1) + 'A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1); }
    var ticks = '';
    for (var i = 0; i <= 54; i++) { var a = 135 + i * 5, p0 = pt(a, 108), p1 = pt(a, i % 6 === 0 ? 120 : 115); ticks += '<line x1="' + p0[0].toFixed(1) + '" y1="' + p0[1].toFixed(1) + '" x2="' + p1[0].toFixed(1) + '" y2="' + p1[1].toFixed(1) + '" class="dial-tick' + (i / 54 <= f ? ' on' : '') + '"/>'; }
    var end = 135 + 270 * f, kp = pt(end, R);
    return '<div class="dial"><svg viewBox="0 0 240 230"><defs><linearGradient id="dg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#34d399"/><stop offset=".5" stop-color="' + tint('#6d5ef0') + '"/><stop offset="1" stop-color="' + tint('#b86cf5') + '"/></linearGradient></defs>' +
      ticks + '<path d="' + arc(135, 405, R) + '" class="dial-track"/>' + (f > 0.01 ? '<path d="' + arc(135, end, R) + '" class="dial-val"/>' : '') +
      '<circle cx="' + kp[0].toFixed(1) + '" cy="' + kp[1].toFixed(1) + '" r="7" class="dial-knob"/></svg>' +
      '<div class="dial-mid"><b>' + (val != null ? val : '–') + '<small>' + esc(unit) + '</small></b>' + (room != null ? '<span>Room ' + esc(room) + esc(unit) + '</span>' : '') + (mode ? '<span class="dial-mode">' + esc(mode) + '</span>' : '') + '</div>' +
      '<div class="dial-btns"><button class="btn" data-act="clmTemp" data-val="-1">−</button><button class="btn" data-act="clmTemp" data-val="1">+</button></div></div>';
  }
  function climateHtml(d) {
    var s = d.state || {}, modes = (d.info && d.info.modes) || {}, cur = modes[s.mode] || {};
    var unit = '°' + (s.temperatureUnit || 'C');
    var h = '<div class="sub">' + [s.roomTemperature != null ? 'Room ' + s.roomTemperature + unit : '', s.humidity != null ? 'Humidity ' + Math.round(s.humidity) + '%' : '']
      .filter(Boolean).join(' · ') + '</div>';
    h += '<div class="sub"><button class="btn" data-act="clmSync" data-val="' + (s.on ? 0 : 1) + '">It\'s actually ' + (s.on ? 'off' : 'on') + '</button></div>';
    h += '<h3>Mode</h3><div class="chips">' + Object.keys(modes).map(function (m) {
      return '<button data-act="clmMode" data-val="' + esc(m) + '" class="' + (s.on && s.mode === m ? 'sel' : '') + '">' + esc(modes[m].name || m) + '</button>';
    }).join('') + '</div>';
    if (cur.temps && cur.temps.length) {
      h += '<h3>Temperature</h3>' + dialHtml(s.targetTemperature, cur.temps, unit, s.roomTemperature);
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
  function fanHtml(d) {
    var s = d.state || {}, h = '<h3>Speed</h3><div class="chips">';
    h += '<button data-act="fanAuto" data-val="1" class="' + (s.on && s.auto ? 'sel' : '') + '">Auto</button>';
    for (var i = 1; i <= 10; i++) h += '<button data-act="fanSpeed" data-val="' + i + '" class="' + (s.on && !s.auto && s.speed === i ? 'sel' : '') + '">' + i + '</button>';
    h += '</div><h3>Options</h3><div class="chips">' +
      '<button data-act="fanOsc" data-val="' + (s.oscillating ? 0 : 1) + '" class="' + (s.oscillating ? 'sel' : '') + '">Swing side to side</button>' +
      '<button data-act="fanNight" data-val="' + (s.nightMode ? 0 : 1) + '" class="' + (s.nightMode ? 'sel' : '') + '">Night mode</button></div>';
    return h;
  }
  function fanClick(id, a, v) {
    if (a === 'fanSpeed') return act(id, 'fan', { speed: Number(v) });
    if (a === 'fanAuto') return act(id, 'fan', { auto: true });
    if (a === 'fanOsc') return act(id, 'fan', { oscillate: v === '1' });
    if (a === 'fanNight') return act(id, 'fan', { night: v === '1' });
  }
  function swingName(f) {
    var names = { stopped: 'Off', rangeFull: 'Full', fixedTop: 'Top', fixedBottom: 'Bottom', fixedMiddle: 'Middle', fixedMiddleTop: 'Middle top', fixedMiddleBottom: 'Middle bottom', horizontal: 'Side to side', both: 'Both ways' };
    return names[f] || f;
  }
  function climateClick(id, a, v) {
    var d = state.devices[id], s = d.state || {}, cur = ((d.info && d.info.modes) || {})[s.mode] || {};
    if (a === 'clmSync') return act(id, 'sync', { on: v === '1' }).then(function () { toast(v === '1' ? 'Marked as on (nothing was sent)' : 'Marked as off (nothing was sent)'); });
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

  // ---------- Scenes and schedules editor ----------
  var DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
  // preset: open straight on a schedule ({ type: 'schedule', id } to edit, { type: 'schedule', deviceId } for a new one for that device).
  function openAutomation(preset) {
    state.sheetMode = 'automation'; state.autoEdit = null; state.autoFrom = false; state.openId = state.openId || '_';
    if (preset && preset.id) {
      var x = state.automation.schedules.filter(function (y) { return y.id === preset.id; })[0];
      if (x) { state.autoEdit = scheduleEdit(x); state.autoEdit.back = x.step && x.step.deviceId; }
    } else if (preset && preset.deviceId) {
      var d = state.devices[preset.deviceId], nm = d ? d.name : '';
      state.autoEdit = { type: 'schedule', days: [0, 1, 2, 3, 4], time: '20:00', what: 'off:' + preset.deviceId, name: nm + ' internet off', back: preset.deviceId };
    }
    renderAutomation(); $('settings').className = 'sheet hidden'; $('sheet').className = 'sheet';
  }
  function scheduleEdit(x) {
    if (x.steps && x.steps.length) {
      var L = { devs: [], power: '', bri: '', look: '' };
      x.steps.forEach(function (st) {
        if (L.devs.indexOf(st.deviceId) < 0) L.devs.push(st.deviceId);
        if (st.action === 'power') L.power = st.value ? 'on' : 'off';
        else if (st.action === 'brightness') L.bri = String(st.value);
        else if (st.action === 'effect') L.look = 'effect:' + st.value;
        else if (st.action === 'color') L.look = 'color:' + st.value;
      });
      return { type: 'schedule', id: x.id, name: x.name, time: x.time, days: x.days.slice(), what: 'lights', lights: L, enabled: x.enabled };
    }
    var what = x.sceneId ? 'scene:' + x.sceneId : (x.step && x.step.action === 'power' ? (x.step.value ? 'on:' : 'off:') + x.step.deviceId : 'keep');
    return { type: 'schedule', id: x.id, name: x.name, time: x.time, days: x.days.slice(), what: what, keepStep: what === 'keep' ? x.step : null, enabled: x.enabled };
  }
  function devName(id) { var d = state.devices[id]; return d ? d.name : 'a removed device'; }
  function stepText(st) {
    var v = st.value, a = st.action;
    if (a === 'power') { var dd = state.devices[st.deviceId]; return devName(st.deviceId) + (dd && dd.kind === 'internet' ? ' internet ' : ' ') + (v ? 'on' : 'off'); }
    if (a === 'climate' && v) return devName(st.deviceId) + ' ' + (v.on === false ? 'off' : [v.mode, v.targetTemperature != null ? v.targetTemperature + '°' : '', v.fanLevel ? 'fan ' + v.fanLevel : ''].filter(Boolean).join(' '));
    if (a === 'timer' && v) return devName(st.deviceId) + (v.cancel ? ' timer cancelled' : ' off in ' + v.minutes + ' min');
    if (a === 'effect') {
      var d = state.devices[st.deviceId], effs = (d && d.state && d.state.effects) || [];
      var e = effs.filter(function (x) { return String(x.id) === String(v); })[0];
      return devName(st.deviceId) + ' effect ' + (e ? e.name : v);
    }
    return devName(st.deviceId) + ' ' + a + (v != null && typeof v !== 'object' ? ' ' + v + (a === 'brightness' || a === 'volume' ? '%' : '') : '');
  }
  // A scene and the one called "… off" are shown as one, with the times it goes on and off by itself.
  function sceneNamed(n) { n = n.toLowerCase(); return state.automation.scenes.filter(function (x) { return x.name.toLowerCase() === n; })[0] || null; }
  function sceneOffOf(s) { return sceneNamed(s.name + ' off'); }
  function sceneMain(s) { return / off$/i.test(s.name) ? sceneNamed(s.name.slice(0, -4)) : null; }
  function sceneCanOff(s) {
    return !!sceneOffOf(s) || s.actions.some(function (st) {
      var d = state.devices[st.deviceId];
      return !!d && /^(light|plug|fan|climate)$/.test(d.kind) && !(st.action === 'power' && !st.value) && !(st.action === 'climate' && st.value && st.value.on === false);
    });
  }
  // What the strips in it say they're doing right now.
  function sceneSays(steps) {
    var seen = {}, out = [];
    steps.forEach(function (st) { var d = state.devices[st.deviceId]; if (d && !seen[d.id] && d.info && d.info.says) out.push('<b>' + esc(d.name) + '</b>: ' + esc(d.info.says)); if (d) seen[d.id] = 1; });
    return out.length ? '<h3>What the strips say right now</h3><div class="muted small">' + out.join('<br>') + '</div>' : '';
  }
  // Lights in it that the hub can't reach at the moment: said on its card, as they stay as they are whatever is tapped.
  function sceneDeaf(s) {
    var seen = {}, out = [];
    s.actions.forEach(function (st) { var d = state.devices[st.deviceId]; if (seen[st.deviceId]) return; seen[st.deviceId] = 1; if (!d) out.push('A light that isn\'t in the hub any more'); else if (d.kind === 'light' && (d.needs || d.online === false)) out.push(d.name + (d.needs ? ' needs its login again' : ' isn\'t answering')); });
    return out.join(' · ');
  }
  function sceneOn(s) { return !!s.on && s.actions.some(function (st) { var d = state.devices[st.deviceId]; return !!(d && d.state && d.state.on); }); }
  function sceneTimes(s) {
    var o = sceneOffOf(s), pick = function (f) { return state.automation.schedules.filter(f)[0] || null; };
    return { on: pick(function (x) { return x.sceneId === s.id; }), off: pick(function (x) { return (o && x.sceneId === o.id) || x.offOf === s.id; }) };
  }
  function clock12(t) { var p = String(t).split(':'), h = Number(p[0]); return (h % 12 || 12) + ':' + p[1] + (h < 12 ? ' am' : ' pm'); }
  function sceneWhen(s) {
    var t = sceneTimes(s), on = t.on && t.on.enabled ? t.on : null, off = t.off && t.off.enabled ? t.off : null;
    if (!on && !off) return 'Only when you tap it';
    return [on ? 'On at ' + clock12(on.time) : '', off ? (on ? 'off' : 'Off') + ' at ' + clock12(off.time) : ''].filter(Boolean).join(', ') + ' · ' + daysText(on || off);
  }
  function daysText(x) {
    var d = x.days || [];
    return !d.length ? 'Once' : d.length === 7 ? 'Every day' : d.join() === '1,2,3,4,5' ? 'Weekdays' : d.join() === '0,6' ? 'Weekends'
      : DAYS.filter(function (k) { return d.indexOf(k[0]) >= 0; }).map(function (k) { return k[1]; }).join(' ');
  }
  function daysHtml(days) {
    return '<div class="chips" id="schDays">' + DAYS.map(function (k) { return '<button data-act="schDay" data-val="' + k[0] + '" class="' + (days.indexOf(k[0]) >= 0 ? 'sel' : '') + '">' + k[1] + '</button>'; }).join('') + '</div>';
  }
  function schedWhen(x) { return daysText(x) + ' at ' + clock12(x.time); }
  function schedWhat(x) {
    if (x.sceneId) { var sc = state.automation.scenes.filter(function (s) { return s.id === x.sceneId; })[0]; return sc ? 'Scene: ' + sc.name : 'A deleted scene'; }
    if (x.steps && x.steps.length) return x.steps.map(stepText).join(', ');
    return x.step ? stepText(x.step) : '';
  }
  // Lights part of the schedule editor: which lights, on/off, brightness, and what they play.
  function lightsFormHtml(L) {
    L = L || { devs: [], power: 'on', bri: '', look: '' };
    var lights = visibleDevices().filter(function (d) { return d.kind === 'light' && !d.needs; });
    var looks = {}, names = {};
    lights.forEach(function (d) { ((d.state && d.state.effects) || []).forEach(function (f) { if ((f.fold || f.pick) && L.look !== 'effectname:' + f.name && L.look !== 'effect:' + f.id) return; if (!names[f.name]) { names[f.name] = f.id; } }); });
    var h = '<div id="schLights"><h3>Lights</h3><div class="check-list">' + lights.map(function (d) {
      return '<label><input type="checkbox" data-sl="' + esc(d.id) + '"' + (L.devs.indexOf(d.id) >= 0 ? ' checked' : '') + '><span><b>' + esc(d.name) + '</b>' + (d.room ? '<br><span class="muted">' + esc(d.room) + '</span>' : '') + '</span></label>';
    }).join('') + '</div><div class="field-grid">' +
      '<label>Power<select id="slPower">' + opt('on', 'Turn on', L.power || 'on') + opt('off', 'Turn off', L.power) + opt('', 'Leave as is', L.power === '' ? '' : L.power || 'on') + '</select></label>' +
      '<label>Brightness<select id="slBri">' + opt('', 'Leave as is', L.bri) + [100, 80, 60, 40, 20, 10].map(function (n) { return opt(n, n + '%', L.bri); }).join('') + '</select></label>' +
      '<label>Play<select id="slLook">' + opt('', 'Leave as is', L.look) +
      '<optgroup label="Hub effects (work on every colour light)">' + ((lights.filter(function (d) { return d.state && d.state.effects; })[0] || { state: { effects: [] } }).state.effects.filter(function (f) { return /^fx:/.test(f.id); }).map(function (f) { return opt('effect:' + f.id, f.name, L.look); }).join('')) + '</optgroup>' +
      '<optgroup label="The light\'s own effects (by name)">' + Object.keys(names).filter(function (n) { return !/^fx:/.test(names[n]); }).sort().map(function (n) { return opt('effectname:' + n, n, L.look); }).join('') + '</optgroup>' +
      '<optgroup label="Colour">' + COLORS.map(function (c) { return opt('color:' + c, c, L.look); }).join('') + '</optgroup>' +
      '</select></label></div><div class="sub">Pick several lights to treat them together. Lights with their own effect of that name play it.</div></div>';
    return h;
  }
  function controllable() {
    return visibleDevices().filter(function (d) { return !d.needs && d.kind !== 'camera' && d.kind !== 'bridge'; });
  }
  function autoListHtml() {
    var A = state.automation;
    var shown = {}, mains = A.scenes.filter(function (s) { return !sceneMain(s); });
    mains.forEach(function (s) { var t = sceneTimes(s); if (t.on) shown[t.on.id] = 1; if (t.off) shown[t.off.id] = 1; });
    var others = A.schedules.filter(function (x) { return !shown[x.id]; });
    return '<h3>Lights</h3><div class="sub">Each one is a look for your lights: which ones, what they show, and when they go on and off by themselves.</div><div class="row"><button class="btn primary" data-act="planNew">+ New light schedule</button></div>' + (mains.length ? mains.map(function (s) {
          var on = sceneOn(s), t = sceneTimes(s), bad = [sceneDeaf(s) || s.said].concat([t.on, t.off].map(function (x) { return x && x.enabled && x.lastResult && x.lastResult !== 'ok' ? 'last time: ' + x.lastResult : ''; })).filter(Boolean)[0];
          return '<div class="auto-item sc-item"><div><b>' + esc(s.name) + '</b><div class="muted small">' + esc(sceneWhen(s)) + (on && s.showing && s.show ? '<br>Now: ' + esc(s.show.parts[s.showing.part].name) + ', until ' + esc(hm(new Date(s.showing.until))) : '') + '</div>' + (bad ? '<div class="warn small">' + esc(bad) + '</div>' : '') + (s.early || []).map(function (x) { return '<div class="muted small">' + esc(x.name + ' went off early, at ' + hm(new Date(x.at)) + ': ' + (x.by || 'not by the hub (its own app or timer, or the wall switch)')) + '</div>'; }).join('') + '</div>' +
            '<div>' + (sceneCanOff(s) ? '<span class="sc-pw"><button class="' + (on ? 'sel' : '') + '" data-act="scRun" data-val="' + esc(s.id) + '">On</button><button class="' + (on ? '' : 'sel') + '" data-act="scOff" data-val="' + esc(s.id) + '">Off</button></span>'
              : '<button class="btn" data-act="scRun" data-val="' + esc(s.id) + '">Run</button>') +
            '<button class="btn" data-act="scEdit" data-val="' + esc(s.id) + '">Edit</button></div></div>';
        }).join('') : '<div class="help">None yet.</div>') +
        '<h3>Other timers</h3>' + (others.length ? others.map(function (x) {
          return '<div class="auto-item' + (x.enabled ? '' : ' off') + '"><div><b>' + esc(x.name) + '</b><div class="muted small">' + esc(schedWhen(x) + ' · ' + schedWhat(x)) +
            (x.lastResult && x.lastResult !== 'ok' ? ' · <span class="warn">last time: ' + esc(x.lastResult) + '</span>' : '') + '</div></div>' +
            '<div><button class="btn ' + (x.enabled ? 'on' : '') + '" data-act="schToggle" data-val="' + esc(x.id) + '">' + (x.enabled ? 'On' : 'Off') + '</button>' +
            '<button class="btn" data-act="schEdit" data-val="' + esc(x.id) + '">Edit</button></div></div>';
        }).join('') : '<div class="help">None yet.</div>') +
        '<div class="row"><button class="btn" data-act="schNew">+ New timer for the internet, heat pump or a plug</button></div>' +
        '<h3>Reminders and alarms</h3>' + ((state.reminders || []).length ? state.reminders.map(function (x) {
          return '<div class="auto-item"><div><b>' + esc(x.text || 'Alarm') + '</b><div class="muted small">' + esc((x.alarm && x.text ? 'Alarm ' : '') + x.when) + '</div></div><div><button class="btn" data-act="remX" data-val="' + esc(x.id) + '">Cancel</button></div></div>';
        }).join('') : '<div class="help">None yet. Say "' + esc(wakeName()) + ', remind me to call Mum at 5" or "wake me up at 6:30".</div>');
  }
  function renderAutomation() {
    if (settingsShow('schedules')) renderSettings();
    var A = state.automation, e = state.autoEdit, h;
    if (e && e.type === 'times') {
      h = '<h2>' + esc(e.name) + '</h2>' +
        '<label class="block">Name<input id="scName" value="' + esc(e.name) + '"></label>' +
        '<h3>When</h3><div class="field-grid sc-times">' +
        '<label>Goes on at<input id="scOnAt" type="time" value="' + esc(e.on) + '"><button class="btn" data-act="scClear" data-val="scOnAt">No time</button></label>' +
        (e.canOff ? '<label>Goes off at<input id="scOffAt" type="time" value="' + esc(e.off) + '"><button class="btn" data-act="scClear" data-val="scOffAt">No time</button></label>' : '') + '</div>' +
        '<h3>Days</h3>' + daysHtml(e.days) + '<div class="sub">No days picked = just once.</div>' +
        (e.show ? '<h3>Takes turns</h3><label class="check-inline"><input type="checkbox" id="scTurns"' + (e.show.off ? '' : ' checked') + '> Change through the evening</label><div class="sub">' +
          e.show.parts.map(function (p) { return esc(p.name) + ' ' + p.mins + ' min'; }).join(' → ') + ', then round again. The strips change to match.</div>' : '') +
        '<div class="row"><button class="btn primary big" data-act="scTimes">Save</button><button class="btn" data-act="autoBack">Cancel</button></div>' +
        '<h3>What it does</h3><div class="sub">' + e.steps.map(stepText).map(esc).join(', ') + '</div>' + sceneSays(e.steps) +
        '<div class="row"><button class="btn" data-act="scLook">Change what it does</button><button class="btn danger" data-act="scDelete">Delete</button></div>';
    } else if (e && e.type === 'scene') {
      h = '<h2>' + (e.id ? 'Change ' + esc(e.name) : 'Save how the house is now') + '</h2>' +
        '<div class="help">Set your devices the way you want them (lights, colours, effects, heat pump…), then tick them here and save. It remembers exactly how they are now.</div>' +
        '<label class="block">Name<input id="scName" value="' + esc(e.name || '') + '" placeholder="e.g. Movie night"></label>';
      if (e.steps && e.steps.length) h += '<div class="sub" style="margin-top:10px">Saved now: ' + e.steps.map(stepText).map(esc).join(', ') + '</div>';
      h += '<h3>What goes in it</h3><div class="check-list">' + controllable().map(function (d) {
        return '<label><input type="checkbox" data-dev="' + esc(d.id) + '"' + (e.devs.indexOf(d.id) >= 0 ? ' checked' : '') + '><span><b>' + esc(d.name) + '</b><br><span class="muted">' + esc(statusText(d)) + '</span></span></label>';
      }).join('') + '</div>' +
        '<div class="row"><button class="btn primary big" data-act="scSave">Save how they are now</button><button class="btn" data-act="autoBack">Cancel</button>' +
        (e.id ? '<button class="btn danger" data-act="scDelete">Delete</button>' : '') + '</div>';
    } else if (e && e.type === 'schedule') {
      var opts = '<optgroup label="What you saved">' + A.scenes.map(function (s) { return '<option value="scene:' + esc(s.id) + '">' + esc(s.name) + '</option>'; }).join('') + '</optgroup>';
      opts += '<optgroup label="Devices">' + controllable().filter(function (d) { return has(d, 'onoff'); }).map(function (d) {
        var w = d.kind === 'internet' ? ' internet' : '';
        return '<option value="on:' + esc(d.id) + '">' + esc(d.name) + w + ' on</option><option value="off:' + esc(d.id) + '">' + esc(d.name) + w + ' off</option>';
      }).join('') + '</optgroup>';
      if (e.what === 'lights') opts = '<option value="lights">Lights: on, dim, play an effect…</option>' + opts;
      if (e.keepStep) opts = '<option value="keep">' + esc(stepText(e.keepStep)) + ' (as set by the assistant)</option>' + opts;
      h = '<h2>' + (e.id ? 'Change ' + esc(e.name || 'timer') : 'New timer') + '</h2>' +
        '<label class="block">Name<input id="schName" value="' + esc(e.name || '') + '" placeholder="e.g. Warm up before work"></label>' +
        '<div class="field-grid"><label>Time<input id="schTime" type="time" value="' + esc(e.time || '07:00') + '"></label>' +
        '<label>What to do<select id="schWhat">' + opts + '</select></label></div>' +
        '<div id="schLightsBox"' + (e.what === 'lights' ? '' : ' class="hidden"') + '>' + lightsFormHtml(e.lights) + '</div>' +
        '<h3>Days</h3>' + daysHtml(e.days) + '<div class="sub">No days ticked = just once, at the next ' + esc(e.time || 'time') + '.</div>' +
        '<div class="row"><button class="btn primary big" data-act="schSave">Save</button><button class="btn" data-act="autoBack">Cancel</button>' +
        (e.id ? '<button class="btn danger" data-act="schDelete">Delete</button>' : '') + '</div>';
      $('sheetBody').innerHTML = h;
      $('schWhat').value = e.what || ($('schWhat').options[0] ? $('schWhat').options[0].value : '');
      return;
    } else {
      h = '<h2>Schedules</h2><div class="sub">You can also just ask the assistant, e.g. "every weekday at 6:30 put the heat pump on heat 21".</div>' + autoListHtml();
    }
    $('sheetBody').innerHTML = h;
  }
  document.addEventListener('change', function (ev) {
    if (ev.target && ev.target.id === 'schWhat' && $('schLightsBox')) $('schLightsBox').className = ev.target.value === 'lights' ? '' : 'hidden';
  });

  // The speaker button (top right, on the home page bottom right): the wall tablet's own volume. The Home app changes it at once; anywhere else the hub does it.
  var volTimer = 0, volHide = 0, volBusy = false, volNext = null, volBefore = 40;
  // Settings → More → Home app: install or update it, then make it the tablet's home screen, so the hub needs no pinning.
  function homeAppHtml() {
    if (!onTablet()) return '';
    var A = window.HubApp, home = false;
    if (!A || !A.openApp) return '<h3>Home app</h3><div class="sub">' + (A ? 'A newer Home app is ready. ' : '') + 'It makes the hub the tablet\'s home screen, so you don\'t need to pin it: Spotify and Netflix open with one tap, and the Home button always comes back here.' +
      ' Unpin the hub first, then tap ' + (A ? 'Update' : 'Install') + ', and again on the Android screen.</div><div class="row"><button class="btn primary" data-homeapp>' + (A ? 'Update' : 'Install') + ' the Home app</button></div><div id="homeAppSay" class="sub"></div>';
    try { home = A.isHome(); } catch (e) { /* asked again next time */ }
    if (!A.music) return '<h3>Home app</h3><div class="sub">A newer Home app is ready. With it, music you play in Spotify on this tablet shows at the top of the home page, with buttons. Tap Update, and again on the Android screen.</div>' +
      '<div class="row"><button class="btn primary" data-homeapp>Update the Home app</button></div><div id="homeAppSay" class="sub"></div>';
    if (!A.dimMusic || !A.hushMusic) return '<h3>Home app</h3><div class="sub">A newer Home app is ready. With it, music on this tablet turns itself down while Nova listens and answers, and Stop always stops it. Tap Update, and again on the Android screen.</div>' +
      '<div class="row"><button class="btn primary" data-homeapp>Update the Home app</button></div><div id="homeAppSay" class="sub"></div>';
    if (!A.screenLight) return '<h3>Home app</h3><div class="sub">A newer Home app is ready. With it, the screen gets properly dark at night. Tap Update, and again on the Android screen.</div>' +
      '<div class="row"><button class="btn primary" data-homeapp>Update the Home app</button></div><div id="homeAppSay" class="sub"></div>';
    if (home) return '';
    return '<h3>Home app</h3><div class="sub">Make the hub this tablet\'s home screen, and you don\'t need to pin it: the Home button always comes back here. Tap the button, then choose <b>Home</b> in Android\'s list. If it asks for a different screen first, look for <b>Default apps</b> → <b>Home app</b>.</div>' +
      '<div class="row"><button class="btn primary" data-make-home>Make it the home screen</button></div>';
  }
  // Under Night mode: only the Home app can turn the lamp behind the screen down.
  function lampApp() {
    if (!onTablet() || lamp()) return '';
    return '<div class="sub">Looks grey at night? A newer Home app turns the light behind the screen down too. Tap Update, and again on the Android screen.</div>' +
      '<div class="row"><button class="btn primary" data-homeapp>Update the Home app</button></div><div id="homeAppSay" class="sub"></div>';
  }
  function appVolume() { try { return onTablet() && window.HubApp && HubApp.setVolume ? HubApp : null; } catch (e) { return null; } }
  // Music has its own slider. A tablet has one loudness for everything it plays, so the music slider sets that one, and the hub plays its own sounds
  // softer when the music is louder than "Everything" (public/playing.js: levels). all: "Everything"; at: what the tablet was at when last looked.
  var VOL = null;
  function volKeep() { try { localStorage.setItem('hubVol', JSON.stringify(VOL)); } catch (e) {} if (window.NovaLive) NovaLive.volume(loud('nova')); }
  function volNow() {
    var a = appVolume(); if (!a || !window.HubPlaying) return null;
    if (!VOL) try { VOL = JSON.parse(localStorage.getItem('hubVol') || 'null'); } catch (e) {}
    if (VOL && VOL.held) { if (volHeldIv) return VOL; volFree(); } // (the page was reloaded halfway through)
    var was = JSON.stringify(VOL); VOL = HubPlaying.levels(VOL, a.volume());
    if (JSON.stringify(VOL) !== was) volKeep();
    return VOL;
  }
  function musicSet(v) { var a = appVolume(); if (!a || !volNow()) return; if (VOL.held) VOL.at = v; else { a.setVolume(v); volGot(a, v); } volKeep(); }
  // The tablet has steps of its own (often fifteen). What was asked for is what every slider goes on showing, not the nearest step: "it says it's at something and then it goes to something else" (31 December 2026).
  function volGot(a, v) { VOL.got = a.volume(); VOL.at = Math.abs(VOL.got - v) > 7 ? VOL.got : v; }
  function hubShare() { var l = volNow(); return l && !l.held ? HubPlaying.share(l) : 1; }
  // Only the music was turned down or up, and now the doorbell, a timer or Nova has something to say: as loud as ever. The tablet has one loudness, so for as long
  // as that takes it goes back to "Everything", with the music kept down meanwhile the way it is for Nova, and then to what the music was at.
  // low: only when the music is the softer one (for the other way round the hub's own sound is turned down instead: hubShare).
  var volHeldTill = 0, volHeldIv = 0;
  function volHold(ms, low) {
    var a = appVolume(), l = volNow(); if (!a || !l || !l.all || (!l.held && (low ? l.at >= l.all : Math.abs(l.at - l.all) < 2))) return;
    volHeldTill = Math.max(volHeldTill, Date.now() + ms);
    try { if (HubApp.dimMusic && !dimIv) { dimIv = setInterval(dimmer, 250); dimmer(); } } catch (e) {}
    if (volHeldIv) return;
    volHeldIv = setInterval(function () { if (Date.now() >= volHeldTill) volFree(); }, 200);
    setTimeout(function () { if (!volHeldIv || VOL.held) return; VOL.held = 1; a.setVolume(VOL.all); VOL.high = a.volume(); volKeep(); }, 120); // the music goes down first
  }
  function volFree() {
    clearInterval(volHeldIv); volHeldIv = 0; volHeldTill = 0;
    var a = appVolume(), l = VOL; if (!a || !l || !l.held) return;
    if (a.volume() === l.high) { a.setVolume(l.at); volGot(a, l.at); } else { l.at = l.high; delete l.got; } // changed by hand meanwhile: that is everything, louder or softer
    delete l.held; delete l.high; volKeep();
  }
  function musicShow() { var l = volNow(), r = $('volMusic'); if (!l || !r) return; r.value = l.at; r.style.setProperty('--p', l.at + '%'); r.parentNode.querySelector('b').textContent = l.at ? l.at + '%' : 'Off'; }
  function volShow(v) {
    $('volRange').value = v; $('volRange').style.setProperty('--p', v + '%'); $('volNum').textContent = v + '%'; $('volRange').disabled = false;
    $('volMute').textContent = v ? 'Mute' : 'Unmute'; $('volSay').textContent = '';
  }
  function volFail(e) { $('volSay').textContent = e.message; }
  function volSend(v) {
    if (volBusy) { volNext = v; return; }
    volBusy = true;
    api('POST', '/api/tablet/volume', { level: v }).catch(volFail).then(function () { volBusy = false; if (volNext != null) { var n = volNext; volNext = null; volSend(n); } });
  }
  function volSet(v) {
    v = Math.max(0, Math.min(100, Math.round(v))); volShow(v); volStay(); volFree();
    var a = appVolume(), l = volNow();
    if (l) { a.setVolume(HubPlaying.everything(l, v)); l.all = v; l.at = a.volume(); delete l.got; volKeep(); return musicShow(); }
    if (a) return a.setVolume(v);
    clearTimeout(volTimer); volTimer = setTimeout(function () { volSend(v); }, 150);
  }
  function volClose() { clearTimeout(volHide); if ($('volPop')) $('volPop').remove(); }
  function volStay() { clearTimeout(volHide); volHide = setTimeout(volClose, 20000); }
  // Each kind of sound has its own loudness, on top of the tablet's. Letting go of a slider plays that sound, so you hear what you chose.
  var SOUNDS = [['bell', 'Doorbell'], ['timer', 'Timers and alarms'], ['message', 'Messages and pop-ups'], ['nova', 'Nova\'s voice']];
  function loud(k) { return ownLoud(k) * hubShare(); }
  function ownLoud(k) {
    var s = state.settings || {}, v = k === 'bell' ? (s.chimeVolume != null ? s.chimeVolume : 0.8) : k === 'nova' ? (state.voice || {}).volume : (s.volumes || {})[k];
    return v == null || isNaN(v) ? 1 : Number(v);
  }
  function soundRows() {
    return (volNow() ? '<label class="vol-kind"><span>Music and videos</span><b></b><input id="volMusic" type="range" min="0" max="100" step="1" aria-label="Music volume"></label>' : '') + SOUNDS.map(function (x) {
      var v = Math.round(ownLoud(x[0]) * 100);
      return '<label class="vol-kind"><span>' + esc(x[0] === 'nova' ? wakeName() + '\'s voice' : x[1]) + '</span><b>' + (v ? v + '%' : 'Off') + '</b><input type="range" min="0" max="100" step="5" style="--p:' + v + '%" value="' + v + '" data-loud="' + x[0] + '"></label>';
    }).join('');
  }
  function loudSample(k) {
    if (k === 'bell' || k === 'timer') volHold(3500);
    if (k === 'bell') { var c = audio(); if (c && loud('bell')) dingDong(c, loud('bell'), 1); }
    else if (k === 'timer') { if (loud('timer')) timerChime('t0'); }
    else if (k === 'message') chirp('message');
    else speak('This is how loud I am.');
  }
  document.addEventListener('input', function (e) {
    var k = e.target.getAttribute && e.target.getAttribute('data-loud'); if (!k) return;
    e.target.parentNode.querySelector('b').textContent = Number(e.target.value) ? e.target.value + '%' : 'Off'; e.target.style.setProperty('--p', e.target.value + '%'); volStay();
  });
  document.addEventListener('change', function (e) {
    var k = e.target.getAttribute && e.target.getAttribute('data-loud'); if (!k) return;
    var v = Number(e.target.value) / 100, b = {}; b[k] = v;
    if (k === 'bell') state.settings.chimeVolume = v; else if (k === 'nova') { if (state.voice) state.voice.volume = v; if (window.NovaLive) NovaLive.volume(loud('nova')); }
    else (state.settings.volumes = state.settings.volumes || {})[k] = v;
    api('POST', '/api/volumes', b).then(function () { loudSample(k); }, fail);
  });
  $('volBtn').addEventListener('click', function () {
    if ($('volPop')) return volClose();
    var d = document.createElement('div'); d.id = 'volPop'; d.className = 'vol-pop';
    d.innerHTML = '<div class="vol-head"><b>Everything</b><span id="volNum"></span></div><div class="vol-row"><button class="btn" data-vol="-10" aria-label="Quieter">−</button>' +
      '<input id="volRange" type="range" min="0" max="100" step="1" disabled aria-label="Tablet volume"><button class="btn" data-vol="10" aria-label="Louder">+</button></div>' +
      '<button class="btn" id="volMute">Mute</button><div id="volSay" class="sub"></div><div class="vol-kinds">' + soundRows() + '</div>';
    document.body.appendChild(d); volStay();
    $('volRange').addEventListener('input', function () { volSet(Number(this.value)); });
    if ($('volMusic')) { musicShow(); $('volMusic').addEventListener('input', function () { musicSet(Number(this.value)); musicShow(); volStay(); if (window.HubPlaying) HubPlaying.draw(); }); }
    d.addEventListener('click', function (e) {
      volStay();
      var b = e.target.closest('button'); if (!b || $('volRange').disabled) return;
      var now = Number($('volRange').value);
      if (b.id === 'volMute') { if (now) { volBefore = now; volSet(0); } else volSet(volBefore); } else volSet(now + Number(b.getAttribute('data-vol')));
    });
    var a = appVolume(), l = volNow(); if (a) return volShow(l ? l.all : a.volume());
    api('GET', '/api/tablet/volume').then(function (r) { if ($('volPop')) volShow(r.level); }, function (e) { if ($('volPop')) volFail(e); });
  });
  document.addEventListener('click', function (e) { if ($('volPop') && !e.target.closest('#volPop,#volBtn')) volClose(); });
  function automationClick(a, v, b) {
    var A = state.automation, e = state.autoEdit;
    // Opened from a group's window: go back there afterwards.
    var back = function () { if (state.autoFrom) { state.autoFrom = false; state.autoEdit = null; openSettings('schedules'); return true; } if (e && e.back && state.devices[e.back]) { openSheet(e.back); return true; } return false; };
    var done = function (msg) { return function () { if (msg) toast(msg); if (back()) return; state.autoEdit = null; renderAutomation(); }; };
    var fail = function (er) { if (!/locked/.test(er.message)) toast(er.message, true); };
    if (a === 'autoBack') { if (back()) return; state.autoEdit = null; return renderAutomation(); }
    var home = function () { state.autoFrom = false; state.autoEdit = null; openSettings('schedules'); };
    if (a === 'planNew') return HubPlan.open({ back: home });
    if (a === 'scEdit') {
      var sc = A.scenes.filter(function (x) { return x.id === v; })[0]; if (sc && HubPlan.anyLight(sc.actions)) return HubPlan.open({ scene: sc, back: home });
      var tm = sceneTimes(sc), live = function (x) { return x && x.enabled ? x.time : ''; };
      state.autoEdit = { type: 'times', id: sc.id, name: sc.name, steps: sc.actions, show: sc.show, canOff: sceneCanOff(sc), on: live(tm.on), off: live(tm.off), days: ((live(tm.on) && tm.on) || (live(tm.off) && tm.off) || { days: [0, 1, 2, 3, 4, 5, 6] }).days.slice() };
      return renderAutomation();
    }
    if (a === 'scClear') { $(v).value = ''; return; }
    if (a === 'scTimes') {
      return api('POST', '/api/scenes/' + encodeURIComponent(e.id) + '/times', { name: $('scName').value, on: $('scOnAt').value, off: $('scOffAt') ? $('scOffAt').value : '', days: e.days, show: $('scTurns') ? $('scTurns').checked : undefined }).then(done('Saved'), fail);
    }
    if (a === 'scLook') {
      var devs = []; e.steps.forEach(function (st) { if (devs.indexOf(st.deviceId) < 0) devs.push(st.deviceId); });
      state.autoEdit = { type: 'scene', id: e.id, name: e.name, devs: devs, steps: e.steps };
      return renderAutomation();
    }
    if (a === 'scRun' || a === 'scOff') {
      var many = b.parentNode.className === 'sc-pw' ? b.parentNode.children : [];
      for (var z = 0; z < many.length; z++) many[z].className = many[z] === b ? 'sel' : ''; // at once; the lights take a moment
      return api('POST', '/api/scenes/' + encodeURIComponent(v) + (a === 'scOff' ? '/off' : '/run')).then(function (r) {
        var bad = r.failed && r.failed.length;
        toast(bad ? r.scene + ': ' + r.failed.map(function (f) { return f.device + ' didn\'t respond'; }).join(', ') : a === 'scOff' ? r.scene.replace(/ off$/i, '') + ' is off' : r.scene + ' is on', bad);
      }, function (er) { renderAutomation(); fail(er); });
    }
    if (a === 'scSave') {
      var ids = [], boxes = $('sheetBody').querySelectorAll('[data-dev]');
      for (var k = 0; k < boxes.length; k++) if (boxes[k].checked) ids.push(boxes[k].getAttribute('data-dev'));
      return api('POST', '/api/scenes', { id: e.id, name: $('scName').value, deviceIds: ids }).then(done('Saved'), fail);
    }
    if (a === 'scDelete') {
      if (!confirm('Delete this one? Its times are deleted too.')) return;
      var me = A.scenes.filter(function (x) { return x.id === e.id; })[0], its = me && sceneOffOf(me); // the "… off" one goes with it
      return (its ? api('POST', '/api/scenes/' + encodeURIComponent(its.id) + '/delete') : Promise.resolve()).then(function () { return api('POST', '/api/scenes/' + encodeURIComponent(e.id) + '/delete'); }).then(done('Deleted'), fail);
    }
    if (a === 'schNew') { state.autoEdit = { type: 'schedule', days: [1, 2, 3, 4, 5], time: '07:00' }; return renderAutomation(); }
    if (a === 'schEdit') {
      var old = A.schedules.filter(function (y) { return y.id === v; })[0]; // lights that go on at a time: from now on made on that page too
      if (old && !old.offOf && old.steps && old.steps.length && HubPlan.anyLight(old.steps) && old.steps.some(function (st) { return st.action !== 'power' || st.value; })) return HubPlan.open({ schedule: old, back: home });
      state.autoEdit = scheduleEdit(A.schedules.filter(function (y) { return y.id === v; })[0]);
      return renderAutomation();
    }
    if (a === 'schDay') {
      var n = Number(v), i = e.days.indexOf(n);
      if (i >= 0) e.days.splice(i, 1); else e.days.push(n);
      b.classList.toggle('sel');
      return;
    }
    if (a === 'remX') return api('POST', '/api/reminders/remove', { id: b.getAttribute('data-val') }).then(function () { state.reminders = (state.reminders || []).filter(function (x) { return x.id !== b.getAttribute('data-val'); }); renderAutomation(); }, fail);
    if (a === 'schToggle') {
      var s2 = A.schedules.filter(function (y) { return y.id === v; })[0];
      return api('POST', '/api/schedules/' + encodeURIComponent(v) + '/enabled', { enabled: !s2.enabled }).catch(fail);
    }
    if (a === 'schSave') {
      var w = $('schWhat').value, body = { id: e.id, name: $('schName').value, time: $('schTime').value, days: e.days, enabled: true };
      if (!w) return toast('Choose what to do', true);
      if (w === 'lights') {
        var sel = [], bx = $('sheetBody').querySelectorAll('[data-sl]');
        for (var q = 0; q < bx.length; q++) if (bx[q].checked) sel.push(bx[q].getAttribute('data-sl'));
        if (!sel.length) return toast('Tick at least one light', true);
        var pw = $('slPower').value, br = $('slBri').value, lk = $('slLook').value, steps = [];
        sel.forEach(function (id) {
          if (pw) steps.push({ deviceId: id, action: 'power', value: pw === 'on' });
          if (pw !== 'off') {
            if (br) steps.push({ deviceId: id, action: 'brightness', value: Number(br) });
            if (lk.indexOf('effect:') === 0) steps.push({ deviceId: id, action: 'effect', value: lk.slice(7) });
            else if (lk.indexOf('color:') === 0) steps.push({ deviceId: id, action: 'color', value: lk.slice(6) });
            else if (lk.indexOf('effectname:') === 0) {
              var dv = state.devices[id], nm = lk.slice(11), ef = ((dv && dv.state && dv.state.effects) || []).filter(function (f) { return f.name === nm; })[0];
              if (ef) steps.push({ deviceId: id, action: 'effect', value: ef.id });
            }
          }
        });
        if (!steps.length) return toast('Choose what the lights should do', true);
        body.steps = steps;
      } else if (w === 'keep') body.step = e.keepStep;
      else if (w.indexOf('scene:') === 0) body.sceneId = w.slice(6);
      else body.step = { deviceId: w.slice(w.indexOf(':') + 1), action: 'power', value: w.indexOf('on:') === 0 };
      return api('POST', '/api/schedules', body).then(done('Saved'), fail);
    }
    if (a === 'schDelete') {
      if (!confirm('Delete this timer?')) return;
      return api('POST', '/api/schedules/' + encodeURIComponent(e.id) + '/delete').then(done('Deleted'), fail);
    }
  }

  // ---------- Talk to your home ----------
  // The built-in assistant is free and works offline: the hub understands set phrases using your own
  // device, room and scene names. (If a Claude key was saved earlier, typed requests still go to Claude.)
  var convId = (function () {
    try { var c = localStorage.getItem('hubConv'); if (!c) { c = 'c' + Math.random().toString(36).slice(2, 10); localStorage.setItem('hubConv', c); } return c; } catch (e) { return 'tablet'; }
  })();
  var chatLog = [], chatBusy = false, chatConfirm = null, voiceConfirmId = null;
  function useClaude() { return !!(state.assistant && state.assistant.configured); }
  function wakeName() { return (state.voice && state.voice.name) || 'Nova'; }
  function examples() {
    var ds = visibleDevices(), ex = [];
    var light = ds.filter(function (d) { return d.kind === 'light'; })[0];
    var fx = ds.filter(function (d) { return d.state && d.state.effects && d.state.effects.length; })[0];
    var hp = ds.filter(function (d) { return d.kind === 'climate'; })[0];
    var sc = state.automation.scenes[0];
    var room = state.rooms[0];
    ex.push(room ? 'Turn on the ' + room.toLowerCase() + ' lights' : 'Turn on the lights');
    if (light) ex.push('Dim the ' + light.name + ' to 30');
    if (fx) ex.push(fx.name + ' ' + fx.state.effects[0].name);
    if (light) ex.push('Make the ' + light.name + ' warm white');
    ex.push((hp ? hp.name : 'Heat pump') + ' to 21');
    if (sc) ex.push('Run ' + sc.name);
    ex.push('Add milk and eggs to the shopping list', 'What\'s on tomorrow?', 'Add dentist on Friday at 3', 'Pause the internet for the kids', 'What\'s the temperature outside?');
    return ex;
  }
  function openChat() {
    $('chat').className = 'sheet';
    renderChat();
    setTimeout(function () { $('chatInput').focus(); }, 50);
  }
  function renderChat() {
    var h = '';
    if (!chatLog.length) {
      h = '<div class="muted chat-hint">' + (isWall() ? 'Say <b>"Hey ' + esc(wakeName()) + '"</b> and then what you want, or type it here. ' : 'Tap the microphone or type. ') +
        'For example:<ul class="ex-list">' + examples().slice(0, 7).map(function (x) { return '<li>"' + esc(x) + '"</li>'; }).join('') + '</ul></div>';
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
  function speakOn() { return useClaude() ? state.assistant.speak !== false : !state.voice || state.voice.speak !== false; }
  var speakAudio = null;
  function browserSpeak(text) {
    try {
      if (window.fully && window.fully.textToSpeech) return window.fully.textToSpeech(text);
      if (window.HubApp && HubApp.say) return HubApp.say(text, loud('nova'));
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(text); u.rate = 0.95;
        // The nicest voice the tablet has: from this part of the world, and an online one if there is one.
        var vs = window.speechSynthesis.getVoices().filter(function (v) { return /^en/i.test(v.lang); }), mark = function (v) { return (/NZ/i.test(v.lang) ? 4 : /AU/i.test(v.lang) ? 3 : /GB/i.test(v.lang) ? 2 : 0) + (v.localService === false || /network|natural|online/i.test(v.name) ? 5 : 0); };
        vs.sort(function (a, b) { return mark(b) - mark(a); }); if (vs[0]) { u.voice = vs[0]; u.lang = vs[0].lang; }
        u.volume = Math.min(1, loud('nova'));
        window.speechSynthesis.speak(u);
      }
    } catch (e) {}
  }
  var lastVoice = ''; // which voice spoke last, for Settings → Nova
  function saidBy(who) { lastVoice = who; if (window.HubVoice && HubVoice.note) HubVoice.note('spoken by: ' + who); var el = $('vLast'); if (el) el.textContent = 'Last spoken by: ' + who; }
  // Through the clearer tone if the browser lets sound start; otherwise the plain player, so she is never silent.
  function clearer(a) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext, c = new AC();
      var shut = function () { if (c.state !== 'closed') c.close().catch(function () {}); };
      return Promise.race([c.resume(), new Promise(function (ok) { setTimeout(ok, 250); })]).then(function () {
        if (c.state !== 'running' || !window.NovaLive || !NovaLive.tone) return shut();
        c.createMediaElementSource(a).connect(NovaLive.tone(c));
        a.addEventListener('ended', function () { setTimeout(shut, 300); }); a.addEventListener('pause', function () { setTimeout(shut, 300); });
      }).catch(shut);
    } catch (e) { return Promise.resolve(); }
  }
  // Said once she has finished talking and the room is quiet: "Hey Google, play …" for the Google speaker, which mustn't be talked over.
  function wallSay(m) {
    var t0 = Date.now(), quietAt = 0, asked = false;
    var iv = setInterval(function () {
      var live = !!(window.NovaLive && NovaLive.active()), busy = live || !!(window.NovaLive && NovaLive.playing()) || !!(speakAudio && !speakAudio.paused && !speakAudio.ended) || !!(window.speechSynthesis && window.speechSynthesis.speaking), now = Date.now();
      if (live && !asked && now - t0 > 7000) { asked = true; NovaLive.end(); }
      if (busy || now - t0 < 1800) { quietAt = 0; if (now - t0 < 15000) return; }
      if (!quietAt) { quietAt = now; if (busy) quietAt -= 700; }
      if (now - quietAt < 600) return;
      clearInterval(iv); wakeUp(); pill('ok', m.text, 6000); speak(m.text, undefined, m.must);
    }, 150);
  }
  // Music from another app on this tablet goes down while Nova listens and answers, and comes back by itself (Home app 1.13: HubApp.dimMusic).
  // Only listening starts it: started while she is already talking, Android would turn her down as well.
  var dimOn = false, dimAsk = 0, dimEnd = 0, dimSaid = 0, dimIv = 0;
  function talking() { return !!(window.NovaLive && NovaLive.playing()) || !!(speakAudio && !speakAudio.paused && !speakAudio.ended) || !!(window.speechSynthesis && window.speechSynthesis.speaking); } // Nova, that is
  function dimmer() {
    var now = Date.now(), listens = now < dimAsk || now < volHeldTill || voiceStatus.state === 'heard' || voiceStatus.state === 'thinking' || !!(window.NovaLive && NovaLive.active());
    var talks = talking(); if (talks) volHold(900, true);
    if (listens || (dimOn && talks)) dimEnd = now + 1500;
    var on = now < dimEnd;
    if (on && !dimOn && window.HubMedia) HubMedia.dimmed(true);
    if (on !== dimOn || (on && now - dimSaid > 5000)) { dimSaid = now; try { window.HubApp.dimMusic(on); } catch (e) {} }
    if (!on && dimOn && window.HubMedia) HubMedia.dimmed(false);
    dimOn = on;
    if (!on) { clearInterval(dimIv); dimIv = 0; }
  }
  function dimMusic(ms) { // ms: how long at least; 0: nothing more is expected
    try { if (!onTablet() || !window.HubApp || !HubApp.dimMusic) return; } catch (e) { return; }
    dimAsk = ms ? Date.now() + ms : 0;
    if (ms && !dimIv) { dimIv = setInterval(dimmer, 250); dimmer(); }
  }
  function speak(text, voice, must) { // voice: only to hear what one sounds like; must: even when her voice is switched off
    if (!text || !(must || speakOn())) return;
    // Don't let the wall tablet hear its own voice.
    if (window.HubVoice) HubVoice.muteFor(900 + text.length * 75);
    volHold(900 + text.length * 75, true);
    // A natural cloud voice when a Deepgram key is saved; the tablet's built-in voice if that fails.
    if (state.voice && (state.voice.cloudVoice || state.voice.cloudKey) && speak.cloudOk !== false) {
      if (speakAudio) { try { speakAudio.pause(); URL.revokeObjectURL(speakAudio.src); } catch (e) {} }
      var t0 = Date.now(), my = speak.no = (speak.no || 0) + 1;
      fetch('/api/voice/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text, voice: voice }) })
        .then(function (r) {
          if (!r.ok) return r.json().then(function (j) { throw new Error(j.error || 'voice ' + r.status); });
          saidBy((r.headers.get('X-Voice') || 'cloud voice') + ', ready in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's'); return r.blob();
        })
        .then(function (b) {
          if (my !== speak.no) return null; // something newer is being said
          var a = new Audio(URL.createObjectURL(b));
          a.volume = Math.min(1, loud('nova'));
          speakAudio = a;
          // Deaf until she has really finished, plus a moment for the room to go quiet: she says her own name, and must not wake herself.
          var hush = function () { if (window.HubVoice && isFinite(a.duration)) HubVoice.muteFor((a.duration - a.currentTime) * 1000 + 1200); };
          a.onloadedmetadata = a.onplaying = a.ontimeupdate = hush;
          a.onended = function () { if (window.HubVoice) HubVoice.muteFor(1200); URL.revokeObjectURL(a.src); };
          return clearer(a).then(function () { return speakAudio === a ? a.play() : null; });
        })
        .catch(function (e) { speak.cloudOk = false; setTimeout(function () { speak.cloudOk = true; }, 30000); saidBy('the tablet\'s own voice (' + ((e && e.message) || 'no answer') + ')'); browserSpeak(text); });
      return;
    }
    saidBy('the tablet\'s own voice' + (state.voice && state.voice.cloudVoice ? ' (resting after a problem)' : ' (no Gemini key saved)')); browserSpeak(text);
  }
  function handleReply(r) {
    chatBusy = false;
    if (r.reply || (r.done && r.done.length)) chatLog.push({ who: 'hub', text: r.reply || '', done: r.done, bad: r.ok === false });
    chatConfirm = r.confirm ? r.confirm.question : null;
    replyExtras(r);
    voiceConfirmId = r.confirm && r.confirm.id ? r.confirm.id : null;
    renderChat();
    speak(r.reply || (r.confirm && r.confirm.question));
  }
  function chatFail(e) { chatBusy = false; chatLog.push({ who: 'hub', text: e.message, bad: true }); renderChat(); }
  function sendChat(text) {
    text = String(text || '').trim();
    if (!text || chatBusy) return;
    chatLog.push({ who: 'me', text: text });
    if (chatLog.length > 40) chatLog = chatLog.slice(-40);
    chatBusy = true; chatConfirm = null;
    $('chatInput').value = '';
    renderChat();
    if (useClaude()) return api('POST', '/api/assistant/chat', { conv: convId, text: text }).then(handleReply, chatFail);
    api('POST', '/api/voice/command', { text: text, source: convId }).then(handleReply, chatFail);
  }
  // Tap = start listening right now (no "Hey Nova"); press and hold = the typed chat.
  (function () {
    var holdT = null, held = false;
    var down = function () { held = false; clearTimeout(holdT); holdT = setTimeout(function () { held = true; openChat(); }, 700); };
    var up = function () { clearTimeout(holdT); };
    $('chatBtn').addEventListener('touchstart', down, { passive: true });
    $('chatBtn').addEventListener('mousedown', down);
    ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach(function (ev) { $('chatBtn').addEventListener(ev, up); });
    $('chatBtn').addEventListener('click', function () {
      if (held) { held = false; return; }
      var running = window.HubVoice && isWall() && HubVoice.status().state !== 'off' && HubVoice.status().state !== 'error';
      if (running && HubVoice.listenNow()) return;
      openChat();
    });
  })();
  $('chatSend').addEventListener('click', function () { sendChat($('chatInput').value); });
  $('chatInput').addEventListener('keydown', function (e) { if (e.keyCode === 13) sendChat($('chatInput').value); });
  $('chatConfirm').addEventListener('click', function (e) {
    var b = e.target.closest('[data-yes]');
    if (!b || chatBusy) return;
    var yes = b.getAttribute('data-yes') === '1';
    chatLog.push({ who: 'me', text: yes ? 'Yes' : 'No' });
    chatBusy = true; chatConfirm = null; renderChat();
    if (useClaude()) return api('POST', '/api/assistant/confirm', { conv: convId, yes: yes }).then(handleReply, chatFail);
    api('POST', '/api/voice/confirm', { id: voiceConfirmId, yes: yes }).then(handleReply, chatFail);
  });
  // Microphone button: uses the browser's speech recognition where there is one (Chrome on phones);
  // otherwise the keyboard's own microphone key works in the text box.
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition, rec = null;
  $('micBtn').addEventListener('click', function () {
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

  // ---------- "Hey <name>" on the wall tablet ----------
  // Only the wall tablet listens all the time (it's the page opened at localhost, or one you've
  // marked as the wall tablet in Settings → Assistant). Phones use the microphone button.
  function isWall() {
    try { var v = localStorage.getItem('hubWall'); if (v === '1') return true; if (v === '0') return false; } catch (e) {}
    return /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  }
  // This page is open on the tablet itself (not a phone or computer).
  function onTablet() { return /^(localhost|127\.0\.0\.1)$/.test(location.hostname); }
  // Typing long codes on the tablet is painful: paste them on a computer instead.
  function googleFromMacTip() {
    if (!onTablet()) return '';
    var ip = state.scan && state.scan.localIp;
    return '<div class="help"><b>Quicker: paste the codes from your computer.</b> On your Mac (same Wi-Fi), open ' +
      (ip ? '<b>http://' + esc(ip) + ':' + esc(location.port || 80) + '</b>' : 'this tablet\'s address (Settings ⚙ → More → Your phone → Set up a phone)') +
      ' in Chrome or Safari, go to Settings ⚙ → Google, paste the Client ID and secret and tap Save codes. Then come back to this tablet and tap Sign in with Google.</div>';
  }
  function setWall(on) { try { localStorage.setItem('hubWall', on ? '1' : '0'); } catch (e) {} }

  // Keep the wall tablet's screen on in Chrome (Samsung's screen timeout has no "Never").
  // Fully Kiosk keeps the screen on itself. Android drops the lock when the page is hidden, so ask again.
  var wakeLock = null;
  function keepAwake() {
    if (window.fully || !isWall() || !navigator.wakeLock || document.visibilityState !== 'visible' || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (l) {
      wakeLock = l;
      l.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { wakeLock = null; });
  }
  document.addEventListener('visibilitychange', keepAwake);
  document.addEventListener('pointerdown', keepAwake, true);
  keepAwake();
  setInterval(keepAwake, 60000); // Android can drop the lock quietly (e.g. after power saving); ask again
  var voiceStatus = { state: 'off' }, pillTimer = null;
  function pill(kind, text, ms) {
    var p = $('voicePill');
    clearTimeout(pillTimer); dimMusic(kind === 'listen' || kind === 'ask' ? ms || 9000 : kind === 'think' ? 12000 : 0);
    // The orb stays for as long as she's listening or talking, not just the first few seconds.
    if (kind !== 'listen' && kind !== 'ask' && kind !== 'bad' && window.NovaLive && NovaLive.active()) { kind = 'listen'; text = ''; ms = 1000; }
    if (!kind) { p.className = 'voice-pill hidden'; return; }
    if (kind === 'think' || kind === 'ok') { p.className = 'voice-pill hidden'; return; } // Nova just speaks: no text bubbles
    p.className = 'voice-pill ' + kind;
    $('vpText').textContent = text;
    $('vpActions').innerHTML = kind === 'ask' ? '<button class="btn primary" data-vp-yes="1">Yes</button><button class="btn" data-vp-yes="0">No</button>' : '';
    if (ms) pillTimer = setTimeout(function () { pill(null); }, ms);
  }
  function chirp(kind) {
    var vol = kind ? loud(kind) : loud('nova'), l = vol ? volNow() : null;
    if (!vol) return;
    if (l && !l.held) { if (l.at) vol *= HubPlaying.boost(l); else volHold(1500, true); } // too short to turn the tablet up for: this pip has room to be made louder itself
    try {
      var AC = window.AudioContext || window.webkitAudioContext, c = chirp.ctx || (chirp.ctx = new AC());
      if (c.state === 'suspended') c.resume();
      var o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
      o.type = 'sine'; o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(1320, t + 0.09);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 * vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.25);
    } catch (e) {}
  }
  function voiceReply(r) {
    if (window.HubVoice && HubVoice.note) HubVoice.note('hub: ' + (r.ok === false ? 'FAILED ' : '') + (r.reply || ''));
    replyExtras(r);
    voiceConfirmId = r.confirm ? r.confirm.id : null;
    if (r.confirm) { pill('ask', r.reply, 12000); if (window.HubVoice) HubVoice.expectAnswer(); }
    else pill('ok', r.reply, 6000 + Math.min(8000, (r.reply || '').length * 40));
    speak(r.reply);
    if (r.devices && r.devices.length && !r.confirm && window.HubCard) HubCard.show(r.devices);
  }
  // With a Claude key saved, spoken requests go to Claude (it can answer anything and runs the home);
  // the built-in word matcher is the fallback if Claude can't be reached.
  var voiceClaudeAsk = false;
  function claudeVoiceReply(r) {
    if (window.HubVoice && HubVoice.note) HubVoice.note('assistant: ' + (r.reply || (r.confirm && r.confirm.question) || ''));
    voiceClaudeAsk = !!r.confirm;
    replyExtras(r);
    if (r.confirm) { pill('ask', r.confirm.question, 12000); if (window.HubVoice) HubVoice.expectAnswer(); speak(r.confirm.question); return; }
    pill('ok', r.reply, 6000 + Math.min(10000, (r.reply || '').length * 40));
    speak(r.reply);
    if (r.devices && r.devices.length && window.HubCard) HubCard.show(r.devices);
  }
  function voiceCommand(text) {
    if (window.NovaLive && NovaLive.active()) return Promise.resolve(); // the live conversation is handling it
    pill('listen', '', 20000); // the orb stays while Nova works on it
    var claudeFirst = function () {
      var yn = /^(yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|please do|confirm|correct)\b/i.test(text) ? 1 : /^(no|nope|nah|don'?t|cancel|stop|never ?mind|leave it)\b/i.test(text) ? 0 : -1;
      if (voiceClaudeAsk && yn >= 0) return api('POST', '/api/assistant/confirm', { conv: 'wall-' + convId, yes: yn === 1 }).then(claudeVoiceReply, function (e) { voiceClaudeAsk = false; pill('bad', e.message, 6000); });
      voiceClaudeAsk = false;
      return api('POST', '/api/assistant/chat', { conv: 'wall-' + convId, text: text, fast: true }).then(claudeVoiceReply, function (why) {
        return api('POST', '/api/voice/command', { text: text, source: 'wall-' + convId, noGuess: true, why: String((why && why.message) || '') }).then(voiceReply, function (e) { if (window.HubVoice && HubVoice.note) HubVoice.note('error: ' + e.message); pill('bad', e.message, 6000); });
      });
    };
    // Everything the hub's own matcher understands ("lights on", "make it warmer", timers…) runs at once, with no
    // trip to Claude. Only what it doesn't understand goes to Claude (when a key is saved).
    if (!useClaude() || voiceClaudeAsk) {
      if (useClaude()) return claudeFirst();
      return api('POST', '/api/voice/command', { text: text, source: 'wall-' + convId }).then(voiceReply, function (e) { if (window.HubVoice && HubVoice.note) HubVoice.note('error: ' + e.message); pill('bad', e.message, 6000); });
    }
    // Weather and forecast questions go to Nova's brain, which answers from the family's own station and forecast.
    if (/\b(weather|forecast|umbrella|raining|rain today|going to rain|what (should|do) i wear|how('?s| is) (it|the day) (looking|going))\b/i.test(text) && !/\b(set|turn|make|switch)\b/i.test(text)) return claudeFirst();
    api('POST', '/api/voice/command', { text: text, source: 'wall-' + convId, onlyKnown: true }).then(function (r) {
      if (r && r.unhandled) return claudeFirst();
      voiceReply(r);
    }, function () { claudeFirst(); });
  }
  $('voicePill').addEventListener('click', function (e) {
    var b = e.target.closest('[data-vp-yes]');
    if (b) {
      var yes = b.getAttribute('data-vp-yes') === '1';
      pill('listen', '', 15000);
      if (voiceClaudeAsk) return api('POST', '/api/assistant/confirm', { conv: 'wall-' + convId, yes: yes }).then(claudeVoiceReply, function (er) { voiceClaudeAsk = false; pill('bad', er.message, 5000); });
      return api('POST', '/api/voice/confirm', { id: voiceConfirmId, yes: yes }).then(voiceReply, function (er) { pill('bad', er.message, 5000); });
    }
    pill(null);
  });
  function wakeUp() {
    if (state.voice && state.voice.wakeScreen !== false) {
      try { if (window.fully) { fully.turnScreenOn(); } } catch (e) {}
      lastTouch = Date.now();
      wakeUntil = Date.now() + 2 * 60000; tick();
    }
  }
  function liveOn() { return !!(window.NovaLive && NovaLive.ok() && state.assistant && state.assistant.geminiKey && state.assistant.liveVoice !== false); }
  var beepAt = 0;
  function startListening() {
    if (!window.HubVoice || !isWall() || !(state.voice && state.voice.enabled !== false)) return;
    if (!(state.voice.model && state.voice.model.ready)) { voiceStatus = { state: 'error', error: 'The speech model hasn\'t been downloaded yet.' }; topButtons(); return; }
    HubVoice.start({
      onWake: function (w) {
        if (!(w && (w.button || w.again))) wokeNow();
        var talkingNow = !!(window.NovaLive && NovaLive.active());
        wakeUp(); if (!(w && w.again) && !talkingNow && Date.now() - beepAt > 2500) { beepAt = Date.now(); chirp(); } // one beep for one "Hey Nova"
        pill('listen', '', 9000); if (HubVoice.note) HubVoice.note('wake');
        if (!liveOn() && HubVoice.note) HubVoice.note('live voice not used: ' + (!(state.assistant && state.assistant.geminiKey) ? 'no Gemini key' : state.assistant.liveVoice === false ? 'switched off in Settings' : (window.NovaLive && NovaLive.why()) || 'not available'));
        if (!liveOn() || NovaLive.active()) return;
        // Natural live conversation with Gemini; if it can't start, the older listen-then-answer path carries on.
        NovaLive.volume(loud('nova'));
        var started = NovaLive.begin({
          before: w && w.before,
          onReady: function () { pill('listen', 'Listening…', 12000); },
          onHeard: function (t) { wokeHeard(t); pill('listen', t, 8000); },
          onDone: function (t) { toast(t); },
          onPin: voicePin,
          onPage: openPage,
          onDevices: function (ids, want) { if (window.HubCard) HubCard.show(ids, null, want); },
          onEnd: function () { pill(null); },
          onFail: function (why, words) { if (words) { wokeHeard(words); return voiceCommand(words); } if (window.HubVoice && HubVoice.listenNow) HubVoice.listenNow(true); }, // no need to repeat what was already said
        });
        if (!started && HubVoice.note) HubVoice.note('live not started');
      },
      // Music on this tablet, or on a speaker of the house.
      music: function () { try { return !!((window.HubMedia && (HubMedia.onTablet() || (HubMedia.now() || {}).playing)) || Object.keys(state.devices).some(function (k) { var d = state.devices[k]; return d.kind === 'speaker' && d.state && d.state.playing; })); } catch (e) { return false; } },
      // It may be her name: get ready, unseen. The orb only shows once she has woken: coming and going at every near miss looked like a fault.
      onMaybe: function (on) { if (!on) { if (window.NovaLive) NovaLive.cool(); } else if (liveOn()) NovaLive.warm(); },
      // It wasn't her name after all: she goes back to sleep, unless the live voice heard it too (then false: she stays).
      onFalseWake: function () {
        if (window.NovaLive && NovaLive.active()) { if (NovaLive.named()) return false; NovaLive.leave(); }
        wokeBack(); pill(null);
      },
      onDoubt: function (ct) { if (window.NovaLive) NovaLive.doubt(ct); },
      onCommand: function (t) { wokeHeard(t); return voiceCommand(t); },
      onNothing: function () { pill(null); speak('Sorry, I couldn\'t make that out. Say hey ' + wakeName() + ' and try again.'); },
      onState: function (st) { voiceStatus = st; topButtons(); if ($('settings').className === 'sheet' && state.setTab === 'assistant' && $('vStatus')) $('vStatus').innerHTML = voiceStatusHtml(); },
    }).catch(function () {});
  }
  // The round buttons at the top, on the home page in the bottom right corner. The wall tablet has only Settings and Volume: there you say "Hey Nova". Other screens don't listen, so they keep Talk.
  // Only their pictures, as wide as they are high ("about a quarter of the size", 27 December 2026).
  function topButtons() { $('chatBtn').classList.toggle('hidden', isWall()); }
  function voiceStatusHtml() {
    var st = voiceStatus, m = (state.voice && state.voice.model) || {};
    var line = !isWall() ? 'This screen doesn\'t listen (only the wall tablet does). Use the microphone button instead.'
      : !m.ready ? 'The speech model isn\'t downloaded yet.'
      : st.state === 'listening' || st.state === 'heard' || st.state === 'thinking' ? '✓ Listening for "Hey ' + esc(wakeName()) + '"'
      : st.state === 'loading' ? 'Starting the speech recogniser…'
      : st.state === 'error' ? '<span class="warn">' + esc(st.error) + '</span>' : 'Not listening';
    return line + (st.heard ? '<div class="muted small">Last heard: "' + esc(st.heard) + '"</div>' : '') + (st.wakeInfo ? '<div class="muted small">Wake check: ' + esc(st.wakeInfo) + '</div>' : '') + voiceLogHtml();
  }
  // The last few things that happened with Nova, so a photo of this page shows where a request went wrong.
  function micHtml() {
    if (!isWall() || !(window.HubVoice && HubVoice.micTest)) return '';
    var d = HubVoice.diag();
    return '<div class="small" style="margin-top:10px"><b>Microphone</b><div class="muted">Tap Test, talk for five seconds, and it plays back what Nova hears.</div><div class="row"><button class="btn primary" data-mic-test>Test the microphone</button> <button class="btn" data-mic-next>Try another setting (' + d.micNo + ' of ' + HubVoice.mics + ')</button></div></div>';
  }
  // Every time she wakes, and what was said next. Nothing said is a false alarm; so is something that plainly wasn't meant for her.
  // Kept on this tablet only, for two weeks.
  var wokeList = [];
  try { wokeList = JSON.parse(localStorage.getItem('hubWoke') || '[]') || []; } catch (e) {}
  function wokeSave() { try { localStorage.setItem('hubWoke', JSON.stringify(wokeList)); } catch (e) {} }
  function wokeNow() {
    var from = Date.now() - 14 * 86400000;
    wokeList = wokeList.filter(function (w) { return w.at > from; }).slice(-79);
    var st = window.HubVoice ? HubVoice.status() : {};
    wokeList.push({ at: Date.now(), said: '', why: String(st.wakeInfo || '').slice(0, 90) }); wokeSave();
  }
  function wokeBack() { var w = wokeList[wokeList.length - 1]; if (w && !w.said && Date.now() - w.at < 6000) { w.back = 1; wokeSave(); } }
  function wokeHeard(t) { var w = wokeList[wokeList.length - 1]; if (w && !w.said && Date.now() - w.at < 60000 && String(t || '').trim()) { w.said = String(t).trim().slice(0, 120); wokeSave(); } }
  // Say her name five times, and see how well her own ear hears this voice, in this spot. Nothing wakes her meanwhile.
  function earTryOpen() {
    var N = wakeName(), got = [], missed = 0, over = false, el = document.createElement('div'); el.id = 'earTry'; el.className = 'netinfo-bg';
    var old = $('earTry'); if (old) old.remove();
    var end = function () { over = true; HubVoice.earTry(null); clearTimeout(el.t); };
    var close = function () { end(); el.remove(); };
    var idle = function () { clearTimeout(el.t); el.t = setTimeout(close, 90000); };
    var draw = function (said) {
      var sure = got.filter(function (g) { return g.k === 2; }).length, n = got.length, done = n >= 5 || missed >= 7, times = missed === 1 ? 'once' : missed + ' times', h = '';
      for (var i = 0; i < 5; i++) h += '<i class="' + (got[i] ? 'k' + got[i].k : i === n && !done ? 'now' : '') + '">' + (got[i] ? '<svg viewBox="0 0 24 24"><path d="M9.6 17.6 4.2 12.2l1.7-1.7 3.7 3.7 8.5-8.5 1.7 1.7z"/></svg>' : i + 1) + '</i>';
      var line = !done ? said || 'Stand where you usually are. Say it, wait for the tick, then say it again.'
        : n < 5 ? 'She missed you ' + times + ' (a TV or other talk counts too). Come a little closer and try again, or choose Very sensitive.'
        : sure === 5 && !missed ? 'She heard you all five times, straight away. She knows your voice.'
        : sure + ' of 5 straight away' + (n - sure ? ', and ' + (n - sure) + ' where she would check online first (about half a second longer)' : '') + (missed ? '. She missed you ' + times + ' (a TV or other talk counts too)' : '') + '.' + (missed > 1 || sure < 3 ? ' If you\'d like her to be quicker to answer, choose Very sensitive.' : '');
      el.innerHTML = '<div class="netinfo ear-try"><h3>' + (done ? 'How well she hears you' : 'Say "Hey ' + esc(N) + '" five times') + '</h3><div class="ear-dots">' + h + '</div><div class="ear-says">' + line + '</div>' +
        (n || missed ? '<div class="muted small">How sure she was: ' + got.map(function (g) { return g.s.toFixed(1); }).concat(missed ? ['missed ' + missed] : []).join(' · ') + '</div>' : '') +
        '<div class="row"><button class="btn" data-ear-close>Close</button>' + (done ? '<button class="btn primary" data-ear-again>Again</button>' : '') + '</div></div>';
      if (done) end();
    };
    var go = function () {
      got = []; missed = 0; over = false;
      if (!HubVoice.earTry(function (k, s) {
        if (over) return;
        idle();
        if (s === null) { missed++; return draw('I heard something, but not "Hey ' + esc(N) + '". Say it once more.'); }
        if (!k) { missed++; return draw('That was hard to hear. Say it once more, a little clearer.'); }
        got.push({ k: k, s: s }); draw(k === 2 ? 'Got it!' + (got.length < 5 ? ' Again…' : '') : 'Heard you, but not completely sure. Again…');
      })) { toast('She isn\'t listening right now. Try again in a few seconds.', true); return false; }
      idle(); draw(''); return true;
    };
    el.addEventListener('click', function (e) { if (e.target === el || e.target.closest('[data-ear-close]')) return close(); if (e.target.closest('[data-ear-again]')) go(); });
    if (go()) document.body.appendChild(el);
  }
  function earTryHtml() {
    if (!isWall() || !(window.HubVoice && HubVoice.earTry && HubVoice.diag().ear)) return '';
    return '<h3>Does she know your voice?</h3><div class="sub">Say "Hey ' + esc(wakeName()) + '" five times and see how well she hears each one.</div><div class="row"><button class="btn primary" data-ear-try>Try it</button></div>';
  }
  function wokeHtml() {
    if (!isWall()) return '';
    var none = wokeList.filter(function (w) { return !w.said && Date.now() - w.at > 60000; }).length;
    return '<div class="small" id="wokeLog" style="margin-top:10px"><b>False alarms</b><div class="muted">' + (!wokeList.length ? 'She hasn\'t woken since this list began.' : 'Woke ' + wokeList.length + (wokeList.length === 1 ? ' time' : ' times') + ' in the last two weeks, ' + (none || 'none') + ' with nothing said to her. If something below wasn\'t meant for her, that was a false alarm too.') + '</div>' +
      wokeList.slice(-12).reverse().map(function (w) { var d = new Date(w.at); return '<div class="muted">' + d.toDateString().slice(0, 10) + ' ' + esc(hm(d)) + ' · ' + (w.said ? '"' + esc(w.said) + '"' : '<span class="warn">' + (w.back ? 'went back to sleep by herself' : 'nothing said') + '</span>') + (w.why ? ' <span class="woke-why">' + esc(w.why) + '</span>' : '') + '</div>'; }).join('') + '</div>';
  }
  function voiceLogHtml() {
    var log = isWall() && window.HubVoice && HubVoice.diag ? HubVoice.diag().log : [], from = -1, i;
    log = log.filter(function (l) { return !/cloud heard "[^"]*".*ignored$/.test(l); });
    for (i = log.length - 1; i >= 0 && from < 0; i--) if (/ wake( via|$)/.test(log[i])) from = i;
    if (from > 0 && / wake via/.test(log[from - 1])) from--;
    // Woken again within half a minute because the first go failed: show that one too.
    var secs = function (l) { var p = l.slice(0, 8).split(':'); return p[0] * 3600 + p[1] * 60 + Number(p[2]); };
    for (i = from - 1; from > 0 && i >= 0; i--) if (/ wake( via|$)/.test(log[i]) && secs(log[from]) - secs(log[i]) >= 0 && secs(log[from]) - secs(log[i]) < 30) from = i;
    log = from < 0 ? log.slice(-6) : log.slice(from).slice(0, 18);
    return (log.length ? '<div class="small" style="margin-top:8px"><b>What happened last time</b>' + log.map(function (l) { return '<div class="muted">' + esc(l) + '</div>'; }).join('') + '<div class="row"><button class="btn" data-voice-hear>Hear what Nova heard</button></div></div>' : '') + wokeHtml() + micHtml();
  }
  // ======================================================================
  // Pages, tabs and swiping
  // ======================================================================
  var PAGES = ['home', 'cameras', 'rooms', 'calendar', 'mail', 'shopping'];
  var TITLES = { home: 'Home', cameras: 'Cameras', rooms: 'Rooms', calendar: 'Calendar', mail: 'Email', shopping: 'Shopping list' };
  // Pages added by media.js (Music, YouTube): name -> function that draws it.
  var EXTRA_PAGE = {};
  function go(page) {
    if (PAGES.indexOf(page) < 0) return;
    if (page === state.page) {
      if (page === 'rooms' && state.room) { state.room = null; renderRooms(); }
      return;
    }
    var old = state.page;
    state.page = page;
    try { sessionStorage.setItem('hubPage', page); } catch (e) {}
    PAGES.forEach(function (p) { $('pg-' + p).classList.toggle('hidden', p !== page); });
    var el = $('pg-' + page);
    el.classList.remove('slide-in-l', 'slide-in-r');
    void el.offsetWidth;
    el.classList.add(PAGES.indexOf(page) > PAGES.indexOf(old) ? 'slide-in-r' : 'slide-in-l');
    var tabs = $('tabs').querySelectorAll('[data-tab]');
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === page);
    $('top').classList.toggle('over', page === 'home');
    document.body.classList.toggle('on-home', page === 'home');
    if (!(page === 'rooms' && state.room)) setBg(homeBg());
    $('pageTitle').textContent = TITLES[page]; camBar(page === 'cameras');
    if ((page === 'home' || page === 'mail') && mailOn()) refreshMailSoon();
    clearTimeout(go.off); if (old === 'cameras') go.off = setTimeout(stopWall, 400); camsAt = Date.now(); // (putting the cameras away keeps their last pictures, which would hold up the page sliding in)
    if (old === 'rooms') stopRoomCams();
    anew = true; try { render(); } finally { anew = false; }
  }
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tab]');
    if (!b) return;
    // Tapping Cameras when Arlo is the camera system: straight to Arlo's page.
    if (b.getAttribute('data-tab') === 'cameras' && arloDirect()) return openArloWeb();
    go(b.getAttribute('data-tab'));
  });
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]');
    if (g) go(g.getAttribute('data-go'));
  });

  // Swipe left/right between pages (Home ⟷ Cameras ⟷ Rooms …).
  var sw = null;
  $('pages').addEventListener('touchstart', function (e) {
    var t = e.touches[0];
    if (e.touches.length !== 1 || e.target.closest('input, textarea, select, .scene-chips, .notes-board, .cal-days')) { sw = null; return; }
    if (t.clientX < 28 || t.clientX > window.innerWidth - 28 || t.clientY > window.innerHeight - 32) { sw = null; return; } // edge swipes open the menu or the lights instead
    sw = { x: t.clientX, y: t.clientY, at: Date.now() };
  }, { passive: true });
  $('pages').addEventListener('touchend', function (e) {
    if (!sw) return;
    var t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    var quick = Date.now() - sw.at < 700;
    sw = null;
    if (!quick || Math.abs(dx) < 90 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
    var i = PAGES.indexOf(state.page) + (dx < 0 ? 1 : -1);
    if (i >= 0 && i < PAGES.length) go(PAGES[i]);
  }, { passive: true });

  // Already swiping towards the cameras: start their video before the page is even there.
  $('pages').addEventListener('touchmove', function (e) {
    if (!sw || sw.warm) return;
    var t = e.touches[0], dx = t.clientX - sw.x;
    if (Math.abs(dx) < 30 || Math.abs(t.clientY - sw.y) > Math.abs(dx) * 0.6) return;
    if (PAGES[PAGES.indexOf(state.page) + (dx < 0 ? 1 : -1)] === 'cameras') { sw.warm = true; warmCams(); }
  }, { passive: true });
  var warmedAt = 0;
  function warmCams() {
    if (Date.now() - warmedAt < 5000 || state.settings.autoLive === false) return;
    warmedAt = Date.now();
    wallCameras().filter(function (d) { return canLive(d) && !tapOnly(d); }).forEach(function (d) { fetch(liveUrl(d.id, 'best')).catch(function () {}); });
  }

  // ---------- Lights close to the finger: the pop-up on a widget, and the panel that swipes in from the right ----------
  // Both are made of the same parts: On, Off and a dimmer for some lights. What a part is for: a light's id, '*' = every light, '@w' = the widget's.
  var lq = { w: null, held: false, timer: 0 };
  function allLights() { return visibleDevices().filter(function (d) { return d.kind === 'light' && !d.needs; }); }
  function lqDevs(key) { return key === '*' ? allLights() : key === '@w' ? (lq.w ? widgetDevs(lq.w) : []) : key.indexOf('@w:') === 0 ? (lq.w ? widgetDevs(lq.w).filter(function (d) { return makeOf(d) === key.slice(3); }) : []) : [state.devices[key]].filter(Boolean); }
  function lqDim(key, devs) {
    var can = dimmables(devs), on = can.filter(isOn), from = on.length ? on : can;
    if (!can.length) return '';
    var v = Math.max(1, Math.round(from.reduce(function (a, d) { return a + (d.state.brightness || 50); }, 0) / from.length));
    return dimHtml('data-lq-dim="' + esc(key) + '" aria-label="Brightness"', v, on.length ? (unlike(on) ? span(on) : v + '%') : devs.some(isOn) ? '' : 'Off');
  }
  // The menus that open from a widget: a lit edge, and behind the buttons soft light and thin waves drifting by, all in the theme's colours.
  // Only see-through layers that slide and turn, so the tablet has next to nothing to redraw; hidden, they stand still.
  function menuFx() {
    var wave = function (y, up, n) { var d = 'M0 ' + y, i; for (i = 0; i < n * 2; i++) d += ' q' + 600 / n / 2 + ' ' + (i % 2 ? up : -up) + ' ' + 600 / n + ' 0'; return '<path d="' + d + '"/>'; };
    return '<div class="nfx" aria-hidden="true"><i class="m1"></i><i class="m2"></i><i class="m3"></i><svg class="w1" viewBox="0 0 1200 120" preserveAspectRatio="none">' + wave(60, 52, 2) + wave(66, 44, 2) + wave(72, 36, 2) + '</svg><svg class="w2" viewBox="0 0 1200 120" preserveAspectRatio="none">' + wave(58, 40, 3) + wave(64, 32, 3) + '</svg></div>';
  }
  function menuHead(icon, name, sub, more) { return '<div class="mhead">' + (icon ? '<span class="mic">' + icon + '</span>' : '') + '<div><b>' + esc(name) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>' + (more || '') + '</div>'; }
  $('wPop').insertAdjacentHTML('afterbegin', menuFx());
  // A widget with lights of several makes: a slider with its own On and Off for each make, as they are often at different levels. Anything else in it (a plug, a TV) gets its On and Off too.
  var MAKES = { tapo: 'Tapo lights', nanoleaf: 'Nanoleaf', tuya: 'Wi-Fi light bars', twinkly: 'Christmas tree' };
  function makeOf(d) { return d.kind !== 'light' && !has(d, 'brightness') ? 'one-' + d.id : d.adapter === 'kasa' ? 'tapo' : d.adapter; } // (tapo and kasa are both TP-Link)
  function lqDims(devs) {
    var by = {}; devs.forEach(function (d) { var m = makeOf(d); (by[m] = by[m] || []).push(d); });
    var ks = Object.keys(by); if (ks.length < 2) return lqDim('@w', devs);
    return ks.map(function (k) { var l = by[k], key = '@w:' + k; return '<div class="lq-make"><div class="lq-line"><small>' + esc(l.length > 1 ? MAKES[k] || (l[0].brand || k) + ' lights' : l[0].name) + '</small>' + lqOnOff(key, l) + '</div>' + lqDim(key, l) + '</div>'; }).join('');
  }
  function lookName(d) { var s = d.state || {}, e = s.effect && (s.effects || []).filter(function (x) { return x.id === s.effect; })[0]; return e ? e.name : s.effectName || ''; }
  function lqOnOff(key, devs) {
    var n = devs.filter(isOn).length;
    return '<div class="lq-btns"><button data-lq-on="' + esc(key) + '" class="' + (n && n === devs.length ? 'sel' : '') + '">On</button><button data-lq-off="' + esc(key) + '" class="' + (n ? '' : 'sel') + '">Off</button></div>';
  }
  function lqRender() {
    if (lq.held) return; // never redrawn under a finger
    colourTick();
    if (lq.w) {
      var devs = widgetDevs(lq.w), n = devs.filter(isOn).length;
      $('wPop').classList.toggle('all-off', !n); // (not "dim": that is the layer that darkens the whole screen at night, and it pulled the menu to the bottom of the screen)
      put($('wPopIn'), menuHead(ART.line(lq.w.icon) || ART.line('💡'), lq.w.name, devs.length > 1 ? n + ' of ' + devs.length + ' on' : n ? 'On' : 'Off') + lqDims(devs) + (devs.some(function (d) { return makeOf(d) !== makeOf(devs[0]); }) ? '<div class="lq-every">All together</div>' : '') + lqOnOff('@w', devs));
    }
    if (!$('lights').classList.contains('hidden')) {
      var all = allLights(), rooms = roomList().filter(function (r) { return r.id !== '*' && r.id !== 'net'; }).map(function (r) { return [r.name, r.devs.filter(function (d) { return all.indexOf(d) >= 0; })]; });
      rooms.push(['No room yet', all.filter(function (d) { return !d.room; })]);
      var drawn = patch($('lightsBody'), !all.length ? '<div class="muted">No lights found yet.</div>' : '<div class="lq-all"><div class="lq-line"><div><b>All lights</b><small>' + all.filter(isOn).length + ' of ' + all.length + ' on</small></div>' + lqOnOff('*', all) + '</div>' + lqDim('*', all) + '</div>' +
        rooms.filter(function (r) { return r[1].length; }).map(function (r) {
          return '<h4>' + esc(r[0]) + '</h4>' + r[1].map(function (d) {
            var on = isOn(d);
            return '<div class="lq-row' + (on ? ' on' : '') + (d.online ? '' : ' off') + '" data-live="' + esc(d.id) + '"><span class="lq-play" data-own></span>' + (d.online && has(d, 'color') ? '<button class="ic" data-lq-colour="' + esc(d.id) + '" style="--lc:' + esc(on && d.state.color || '') + '" aria-label="Colour of ' + esc(d.name) + '">' + devIcon(d) + '<canvas class="lq-pic"></canvas></button>' : '<span class="ic">' + devIcon(d) + '</span>') + '<div><div class="lq-nm"><b>' + esc(d.name) + '</b>' + (d.online && has(d, 'color') ? '<button class="lq-look" data-lq-colour="' + esc(d.id) + '">' + esc(on && lookName(d) || 'Colour, effects') + '</button>' : '') + '</div>' + (d.online ? lqDim(d.id, [d]) : '<small>Offline</small>') + '</div>' +
              (d.online ? '<button class="lq-tog" data-lq-' + (on ? 'off' : 'on') + '="' + esc(d.id) + '" aria-label="Switch ' + esc(d.name) + ' ' + (on ? 'off' : 'on') + '"><i></i></button>' : '') + '</div>';
          }).join('');
        }).join(''));
      if (drawn === 2) lqFit(); if (drawn && window.HubLive) HubLive.mount($('lightsBody'));
    }
  }
  // How fast its effect goes: the middle is as it was made (core/tempo.js). Without one playing, or one with no speed of its own, it waits.
  function tempoWord(n) { return Math.abs(n - 50) <= 3 ? 'Normal' : Math.pow(3, (n - 50) / 50).toFixed(1) + '×'; }
  function lqTempo(d) { var n = (d.state || {}).tempo, no = n == null || !isOn(d); return '<div class="cp-tempo' + (no ? ' none' : '') + '"><small>Speed</small>' + dimHtml('data-lq-tempo="' + esc(d.id) + '" aria-label="Speed"', no ? 50 : n, no ? '–' : tempoWord(n), no) + '</div>'; }
  // However many lights there are, they fill the panel from top to bottom.
  function lqFit() {
    var b = $('lightsBody'), rows = b.querySelectorAll('.lq-row'), phone = document.body.classList.contains('phone'), sig = [phone, window.innerWidth, window.innerHeight, rows.length, b.querySelectorAll('.lq-row.off').length, b.querySelectorAll('h4').length, b.querySelectorAll('.lq-look').length].join();
    if (lq.fit && lq.fit.sig === sig) { b.style.setProperty('--gap', lq.fit.gap); b.style.setProperty('--k', lq.fit.k); return; } // (trying out sizes takes the tablet a while: once is enough)
    b.style.setProperty('--k', 1); b.style.setProperty('--gap', '0px');
    if (!rows.length || phone) return; // (a phone's rows have a size of their own: phone.css)
    var lo = 0, hi = 70, set = function (each) { b.style.setProperty('--gap', each + 'px'); b.style.setProperty('--k', Math.min(1.45, 1 + each / 60).toFixed(2)); };
    // the biggest that still fits without scrolling
    while (hi - lo > 1) { var mid = (lo + hi) / 2; set(mid); if (b.scrollHeight > b.clientHeight + 1) hi = mid; else lo = mid; }
    set(lo); lq.fit = { sig: sig, gap: b.style.getPropertyValue('--gap'), k: b.style.getPropertyValue('--k') };
  }
  window.addEventListener('resize', function () { if (!$('lights').classList.contains('hidden')) lqFit(); });
  // While they're open the lights are read there and then, and every few seconds: a scene or the light's own app may have changed them.
  function lqLook() {
    var ids = (lq.w ? widgetDevs(lq.w) : $('lights').classList.contains('hidden') ? [] : allLights()).filter(function (d) { return d.kind === 'light'; }).map(function (d) { return d.id; });
    if (ids.length && !document.hidden && !lq.held) api('POST', '/api/lights/look', { ids: ids }).catch(function () {});
  }
  setInterval(lqLook, 4000);
  function lqSoon() { clearTimeout(lq.timer); lq.timer = setTimeout(function () { if (lq.held) return lqSoon(); popClose(); closeLights(); }, $('lights').classList.contains('hidden') ? 8000 : 60000); } // left alone, they close
  // The light's icon: its colour wheel or its effects, beside the panel.
  var cw = { id: null, on: false };
  function colourOpen(id) {
    var d = state.devices[id], p = $('cPop'), r = document.querySelector('.lights-card').getBoundingClientRect(); if (!d) return;
    var s = d.state || {}, hs = hexHS(s.color || '#ffb347'), k = knobPos(hs.h, hs.s), can = !!(s.effects && s.effects.length), big = window.innerWidth > 900; // (big: the wall tablet, where the colours and speed of the effect stand under the list; on a phone its speed is there too)
    cw.tempo = null; cw.id = id; p.className = 'wpop cpop' + (can ? ' look' : ''); document.body.classList.toggle('fx-open', can && window.innerWidth > 900); // (then nothing behind it is drawn)
    var quick = function (n) { return '<div class="swatches quick">' + COLORS.slice(0, n).map(function (c) { return '<button data-cquick="' + c + '" style="background:' + c + ';--c:' + c + '" aria-label="' + c + '"></button>'; }).join('') + '</div>'; };
    p.innerHTML = '<div class="lq-top">' + (can ? '<button class="cp-x" data-cclose aria-label="Close">✕</button>' : '') + '<b>' + esc(d.name) + '</b></div><div class="cp-main"><div class="cp-col"><div class="cwheel" data-wheel><div class="cknob" style="left:' + k[0] + '%;top:' + k[1] + '%;background:' + hsHex(hs.h, hs.s) + '"></div></div>' +
      (can ? quick() + (has(d, 'onoff') ? lqOnOff(id, [d]) : '') + '<div class="cp-bright"><small>Brightness</small>' + lqDim(id, [d]) + '</div>' + (big ? lqTempo(d) : '') : '') + '</div>' + (can ? big ? '<div class="cp-r"><div class="cp-fx"></div>' + fxcHtml() + '</div>' : '<div class="cp-fx"></div>' : '') + '</div>' + (can && !big ? fxcHtml() : '');
    if (can && window.innerWidth > 900) { p.style.left = p.style.top = ''; } // it fills the screen (style.css)
    else { var room = r.left - 24, left = room > p.offsetWidth ? r.left - p.offsetWidth - 16 : (window.innerWidth - p.offsetWidth) / 2; if (can) colourFx(); p.style.left = Math.round(left) + 'px'; p.style.top = Math.round((window.innerHeight - p.offsetHeight) / 2) + 'px'; }
    if (can) { colourFx(); fxcAll(id); var on = p.querySelector('.fx-grid .sel'); p.querySelector('.cp-main').scrollTop = 0; if (on) p.querySelector('.fx-all').scrollTop = Math.max(0, on.offsetTop - 120); } // (on a phone it's .cp-main that scrolls, and it opens with the wheel in sight: style.css)
    lqSoon();
  }
  function colourFx() { var d = state.devices[cw.id], box = $('cPop').querySelector('.cp-fx'); if (!d || !box) return; var a = box.querySelector('.fx-all'), at = a && !cw.top ? a.scrollTop : 0; cw.top = false; box.innerHTML = effectsHtml(d, d.state || {}); fxFit(box); if (at) box.querySelector('.fx-all').scrollTop = at; fxMove(box, d.id, function () { return cw.id === d.id; }); }
  function colourTick() { // the tick follows what the light says
    var d = cw.id && state.devices[cw.id]; if (!d) return;
    var plays = fxOf(d, (fxHold[d.id] && Date.now() - fxHold[d.id].at < 6000 ? fxHold[d.id].base.id : (d.state || {}).effect)); fxcAll(d.id);
    [].forEach.call($('cPop').querySelectorAll('[data-act="effect"]'), function (b) { b.classList.toggle('sel', b.getAttribute('data-val') === plays); });
    var sp = $('cPop').querySelector('.cp-tempo'), h = sp && !lq.held && !(slideBusy[d.id + '|tempo']) && lqTempo(d); if (h && h !== cw.tempo) { cw.tempo = h; sp.outerHTML = h; }
    var on = $('cPop').querySelector('[data-lq-on]'), off = $('cPop').querySelector('[data-lq-off]'); if (on) { on.classList.toggle('sel', isOn(d)); off.classList.toggle('sel', !isOn(d)); }
  }
  function colourClose() { cw.id = null; cw.on = false; $('cPop').className = 'wpop cpop hidden'; document.body.classList.remove('fx-open'); }
  (function () {
    var p = $('cPop'), go = function (e) { var w = p.querySelector('[data-wheel]'), q = wheelPoint(e, w); wheelSet(p, q.h, q.s, true, cw.id); lqSoon(); };
    p.addEventListener('pointerdown', function (e) { if (!e.target.closest('[data-wheel]')) return; cw.on = true; try { p.setPointerCapture(e.pointerId); } catch (x) {} go(e); e.preventDefault(); });
    p.addEventListener('pointermove', function (e) { if (cw.on) go(e); });
    ['pointerup', 'pointercancel'].forEach(function (n) { p.addEventListener(n, function () { cw.on = false; }); });
    p.addEventListener('scroll', lqSoon, true);
    p.addEventListener('click', function (e) {
      if (e.target.closest('[data-cclose]')) return colourClose();
      var t = e.target.closest('[data-cquick]'), b = e.target.closest('[data-act]'), id = cw.id, q; if (!id) return;
      if (t) { q = hexHS(t.getAttribute('data-cquick')); wheelSet(p, q.h, q.s, true, id); return lqSoon(); }
      if (!b) return;
      if (/^fx(Make|Check)$/.test(b.getAttribute('data-act'))) { popClose(); closeLights(); return HubLights.make({ id: b.getAttribute('data-val'), device: id, check: b.getAttribute('data-act') === 'fxCheck' }); }
      if (b.getAttribute('data-act') !== 'effect') return;
      if (HubLights.asks(state.devices[id], b.getAttribute('data-val'))) { popClose(); closeLights(); return HubLights.make({ device: id, check: true, play: b.getAttribute('data-val') }); }
      [].forEach.call(p.querySelectorAll('[data-act="effect"]'), function (x) { x.classList.toggle('sel', x === b); });
      fxcTapped(id, b.getAttribute('data-val'), p); lqSoon(); act(id, 'effect', b.getAttribute('data-val')).then(colourTick, function () { fxHold[id] = null; colourTick(); });
    });
    document.addEventListener('pointerdown', function (e) { if (cw.id && !e.target.closest('#cPop')) { cw.away = Date.now(); colourClose(); } }, true); // a tap anywhere else closes only the wheel
  })();
  function popClose() { colourClose(); lq.w = null; $('wPop').className = 'wpop neon hidden'; }
  // A menu goes right above the widget it came from, as tall as what is in it. No room there: below it, or else beside it.
  // Above, it hangs on to its bottom edge: when it gets longer or shorter it stays against the widget.
  function menuPlace(p, node) {
    var s = p.style, r = node.getBoundingClientRect(), high = window.innerHeight, wide = window.innerWidth; s.margin = '0'; s.right = 'auto'; s.bottom = 'auto'; s.left = s.top = '0px'; s.maxHeight = high - 16 + 'px';
    var W = p.offsetWidth, H = p.offsetHeight, x = r.left + r.width / 2 - W / 2, above = r.top - 18, below = high - r.bottom - 18;
    if (H <= above) { s.top = 'auto'; s.bottom = Math.round(high - r.top + 10) + 'px'; s.maxHeight = Math.floor(above) + 'px'; }
    else if (H <= below) { s.top = Math.round(r.bottom + 10) + 'px'; s.maxHeight = Math.floor(below) + 'px'; }
    else { s.top = Math.round(Math.max(8, Math.min(high - H - 8, r.bottom - H))) + 'px'; if (r.right + W + 18 < wide) x = r.right + 10; else if (r.left - W - 18 > 0) x = r.left - W - 10; }
    s.left = Math.round(Math.max(8, Math.min(wide - W - 8, x))) + 'px';
  }
  function popOpen(w, node) {
    lq.w = w; lq.held = false; $('wPop').className = 'wpop neon'; lqRender(); lqLook(); menuPlace($('wPop'), node); lqSoon();
  }
  function openLights() { popClose(); $('lights').className = 'menu lights'; $('lightsBody').scrollTop = 0; $('lightsBody').hubKey = null; lq.held = false; if (window.HubLive) HubLive.fresh(); lqRender(); lqFit(); lqLook(); lqSoon(); } // (hubKey: looked at again, and only what is different is changed)
  function closeLights() { colourClose(); $('lights').className = 'menu lights hidden'; if (window.HubLive) HubLive.closed(); catchUp(); }
  document.addEventListener('pointerdown', function (e) { // a tap anywhere else closes the pop-up; on its own widget it only closes
    if (!lq.w || e.target.closest('#wPop')) return;
    var n = e.target.closest('[data-wid]'); if (n && n.getAttribute('data-wid') === lq.w.id) wNoClick = Date.now() + 500;
    popClose();
  }, true);
  ['wPop', 'lights', 'cPop'].forEach(function (id) {
    var box = $(id), free = function () { if (lq.held) { lq.held = false; setTimeout(lqRender, 400); } };
    box.addEventListener('pointerdown', function () { lq.held = true; lqSoon(); });
    document.addEventListener('pointerup', function () { setTimeout(free, 0); }); document.addEventListener('pointercancel', free);
    box.addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-lq-dim'), v = Number(e.target.value), sp = e.target.getAttribute('data-lq-tempo');
      if (sp) { lqSoon(); cw.tempo = null; e.target.style.setProperty('--p', v + '%'); e.target.nextElementSibling.textContent = tempoWord(v); if ((state.devices[sp] || {}).adapter !== 'tuya') slideSend(sp, 'tempo', v); return; }
      if (!k) return;
      lqSoon();
      var can = dimmables(lqDevs(k)), on = can.filter(isOn), paint = function (x) { x.value = v; x.style.setProperty('--p', v + '%'); x.nextElementSibling.textContent = v + '%'; };
      paint(e.target);
      if (!lq.lit || lq.lit.k !== k) lq.lit = { k: k, ids: (on.length ? on : can).map(function (d) { return d.id; }) }; // the ones that are on; with all of them off, it brings them on
      lq.lit.ids.forEach(function (i) { slideSend(i, 'brightness', v); if (k === '*') { var x = box.querySelector('[data-lq-dim="' + i + '"]'); if (x) paint(x); } });
    });
    box.addEventListener('change', function (e) { var sp = e.target.getAttribute('data-lq-tempo'); if (sp) { lq.held = false; slideSend(sp, 'tempo', Number(e.target.value)); } if (e.target.hasAttribute('data-lq-dim')) { lq.lit = null; lq.held = false; setTimeout(render, 400); } });
    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-lights-close]')) return closeLights(); // a tap on the page behind closes all of it
      if (cw.away && Date.now() - cw.away < 500 && !e.target.closest('[data-lq-colour],[data-lq-on],[data-lq-off]')) { cw.away = 0; return; }
      var ci = e.target.closest('[data-lq-colour]'); if (ci) return colourOpen(ci.getAttribute('data-lq-colour'));
      var b = e.target.closest('[data-lq-on],[data-lq-off]'); if (!b) return;
      var on = b.hasAttribute('data-lq-on'), key = b.getAttribute(on ? 'data-lq-on' : 'data-lq-off');
      lq.held = false; lqSoon();
      lqDevs(key).filter(function (d) { return d.online && has(d, 'onoff'); }).forEach(function (d) { act(d.id, 'power', on).catch(function () {}); });
      if (key === '@w' && !on) popClose(); else lqRender();
    });
  });
  $('lightsGrip').addEventListener('click', openLights);

  // ---------- Hidden menu ----------
  // Swipe in from the left edge to open it. The faint handle on the left also opens it. (The bottom edge is left to Android, and the app drawer has its own handle.)
  function openMenu() {
    var cur = state.page;
    var bs = $('menu').querySelectorAll('[data-menu]');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('cur', bs[i].getAttribute('data-menu') === cur);
    // Every room, straight under "Rooms".
    var many = roomList().length, box = $('menuRooms').style; box.flexGrow = many; box.minHeight = many * 32 + 'px'; // each room as tall as the other buttons
    $('menuRooms').innerHTML = roomList().map(function (r) {
      return '<button data-menu-room="' + esc(r.id) + '" class="' + (cur === 'rooms' && state.room === r.id ? 'cur' : '') + '">' + esc(r.name) + '</button>';
    }).join('');
    $('menu').className = 'menu';
  }
  function closeMenu() { $('menu').className = 'menu hidden'; }
  $('menu').addEventListener('click', function (e) {
    if (e.target.closest('[data-menu-close]')) return closeMenu();
    var rb = e.target.closest('[data-menu-room]');
    if (rb) { closeMenu(); go('rooms'); state.room = rb.getAttribute('data-menu-room'); renderRooms(); return; } // go() first: on the Rooms page it sends you back to the list
    var b = e.target.closest('[data-menu]');
    if (!b) return;
    var w = b.getAttribute('data-menu');
    closeMenu();
    if (w === 'settings') openSettings();
    else if (w === 'schedules') openAutomation();
    else if (w === 'lab') HubLights.lab();
    else if (w === 'cameras' && window.HubNights) HubNights.tab('rec');
    else { state.room = null; go(w); }
  });
  $('menuGrip').addEventListener('click', openMenu);
  $('menuBtn').addEventListener('click', openMenu);
  // Hide Chrome's and Android's bars. The Fullscreen API works over plain http; the first tap turns it on. The wall tablet does it
  // from its home-screen icon too, and again on the next tap whenever something ended it (a reload, another app).
  var canFs = !!(document.documentElement.requestFullscreen) && !window.fully;
  var standalone = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  if (canFs && (!standalone || onTablet())) {
    var fsTried = false;
    document.addEventListener('click', function () {
      var doc = window.top.document; // the page around the hub on the wall tablet (shell.html), else this one
      if (fsTried || doc.fullscreenElement) return;
      fsTried = !onTablet();
      doc.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(function () {});
    }, true);
  }
  var edge = null;
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1 || !$('menu').classList.contains('hidden') || !$('lights').classList.contains('hidden')) { edge = null; return; }
    var t = e.touches[0];
    edge = t.clientX < 28 ? { kind: 'left', x: t.clientX, y: t.clientY } : t.clientX > window.innerWidth - 28 && !(e.target.closest && e.target.closest('.sheet, input')) ? { kind: 'right', x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!edge) return;
    var t = e.touches[0], dx = t.clientX - edge.x, dy = t.clientY - edge.y;
    if (edge.kind === 'left' && dx > 50 && Math.abs(dy) < dx) { edge = null; openMenu(); }
    else if (edge.kind === 'right' && dx < -50 && Math.abs(dy) < -dx) { edge = null; openLights(); }
  }, { passive: true });
  var lightSw = null; // swipe it back out to the right (not while on a dimmer)
  $('lights').addEventListener('touchstart', function (e) { lightSw = e.target.closest('input') ? null : e.touches[0].clientX; }, { passive: true });
  $('lights').addEventListener('touchend', function (e) { if (lightSw != null && e.changedTouches[0].clientX - lightSw > 70) closeLights(); lightSw = null; }, { passive: true });
  var menuSw = null;
  $('menu').addEventListener('touchstart', function (e) { menuSw = e.touches[0].clientX; }, { passive: true });
  $('menu').addEventListener('touchend', function (e) { if (menuSw != null && menuSw - e.changedTouches[0].clientX > 70) closeMenu(); menuSw = null; }, { passive: true });

  // Back to Home after a few quiet minutes (the camera wall stays up if that's where it was left).
  var lastTouch = Date.now();
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, function () { lastTouch = Date.now(); }, { passive: true }); });
  setInterval(function () {
    var open = ['sheet', 'settings', 'chat'].some(function (id) { return $(id).className === 'sheet'; });
    if (Date.now() - lastTouch > 3 * 60000 && !open && !doorbellOpen() && state.page !== 'home' && state.page !== 'cameras') {
      state.room = null; go('home');
    }
  }, 15000);

  // With a live map open over the whole screen nobody sees the page behind it, and putting that together held the map up ("still a little bit glitchy", 2 January 2027; on the wall tablet the home screen was what kept
  // it busiest). So it waits until the map is closed.
  var unseen = false;
  function mapOver() { if (state.sheetMode !== 'wx' || !state.wx || state.wx.metric !== 'maps' || $('sheet').classList.contains('hidden')) return false; unseen = true; return true; }
  function render() {
    heldCards(); if (mapOver()) return; if (window.HubPlaying) HubPlaying.draw();
    if (state.page === 'home') renderHome();
    else if (state.page === 'rooms') renderRooms();
    else if (state.page === 'cameras') renderWall();
    else if (state.page === 'calendar') renderCalendar();
    else if (state.page === 'mail') renderMail();
    else if (state.page === 'shopping') renderShopping();
    else if (EXTRA_PAGE[state.page]) EXTRA_PAGE[state.page](anew);
    renderBadge(); renderChips(); lqRender();
    if (state.openId && state.sheetMode === 'device') renderSheet();
  }

  // ======================================================================
  // Home
  // ======================================================================
  var ROOM_ICONS = [[/kitchen/i, 'kitchen'], [/bed|nursery|guest/i, 'bed'], [/living|lounge|family|sitting/i, 'sofa'], [/outside|garden|yard|deck|patio|porch|front|back/i, 'tree'],
    [/bath|shower|toilet|laundry/i, 'bath'], [/office|study/i, 'desk'], [/garage|shed|workshop/i, 'garage'], [/dining/i, 'dining'], [/hall|entr/i, 'door']];
  function roomIcon(name) {
    if (name === '*') return icon('all');
    if (name === 'net') return icon('internet');
    for (var i = 0; i < ROOM_ICONS.length; i++) if (ROOM_ICONS[i][0].test(name)) return icon(ROOM_ICONS[i][1]);
    return icon('house');
  }
  function roomList() {
    var devs = visibleDevices(), out = [];
    var names = state.rooms.slice();
    devs.forEach(function (d) { if (d.room && names.indexOf(d.room) < 0) names.push(d.room); });
    names.forEach(function (r) { out.push({ id: r, name: r, devs: devs.filter(function (d) { return d.room === r; }) }); });
    // The Outside page has every camera on the camera page, whatever room it's in.
    var out1 = out.filter(isOutside)[0];
    if (out1) out1.devs = out1.devs.concat(wallCameras().filter(function (d) { return out1.devs.indexOf(d) < 0; }));
    // Internet groups without a room get their own card instead of "No room yet".
    var net = devs.filter(function (d) { return !d.room && d.kind === 'internet'; });
    if (net.length || state.devices['eero-account']) out.push({ id: 'net', name: 'Internet', devs: net });
    // Devices with no room only show under Everything (no "No room yet" card).
    out.push({ id: '*', name: 'Everything', devs: devs });
    return out;
  }
  function roomStatus(r) {
    if (r.id === 'net') {
      var off = r.devs.filter(function (d) { return d.state && d.state.on === false; }).length;
      return { on: 0, text: off ? 'Off for ' + off + ' of ' + r.devs.length : r.devs.length + (r.devs.length === 1 ? ' group' : ' groups') + ', all on' };
    }
    var on = r.devs.filter(function (d) { return d.kind !== 'camera' && d.kind !== 'internet' && d.kind !== 'security' && isOn(d); }).length;
    return { on: on, text: on ? on + ' on' : r.devs.length ? r.devs.length + (r.devs.length === 1 ? ' device' : ' devices') : 'Nothing here yet' };
  }

  // On the home page of a big screen Settings and the volume are in the bottom right corner (style.css): where that is, or null. (Counted along with a page that is still sliding in.)
  function slid() { return $('pg-home').getBoundingClientRect().left; }
  function corner() {
    var r = document.querySelector('.top-actions').getBoundingClientRect(), s = slid();
    return state.page === 'home' && r.width && r.top > window.innerHeight / 2 ? { left: r.left + s, top: r.top, right: r.right + s, bottom: r.bottom } : null;
  }
  // Where the weather (or whatever is first on the right) begins, when it is right at the top: the music and the cards at the top end before it.
  function homeRight() {
    var c = [].filter.call(document.querySelectorAll('.home-right > .card'), function (n) { return n.getClientRects().length; })[0], r = c && c.getBoundingClientRect();
    return r && r.top < 90 ? r.left - slid() : window.innerWidth;
  }
  // On a busy day the right-hand column makes itself smaller, a step at a time, so the lists at the bottom are never off the screen.
  function homeFit() {
    var c = document.querySelector('.home-right'), low = c && c.querySelector('.home-low'); if (!low) return;
    c.classList.remove('fit1', 'fit2', 'fit3');
    var q = corner(), end = q ? q.top - 10 : window.innerHeight - 8; // never under Settings and the volume
    if (window.innerWidth > 900) ['fit1', 'fit2', 'fit3'].forEach(function (k) { if (low.getBoundingClientRect().bottom > end) c.classList.add(k); }); // (a phone scrolls)
    wBeside();
    if (window.HubNotes) HubNotes.draw(); // after everything they keep clear of
  }
  var fitted = false;
  function renderHome() {
    var n = draws;
    renderScenes();
    renderWidgets();
    renderWeather();
    renderToday();
    renderShopCard();
    renderMailCard();
    if (anew || !fitted || draws !== n) { fitted = true; homeFit(); } // measuring is work too
    if (!photoTimer) startPhotos();
  }
  // Scenes on the home page
  function renderScenes() {
    var sc = state.automation.scenes || [];
    put($('homeScenes'), sc.filter(function (x) { return x.home !== false; }).map(function (x) {
      return '<button data-scene="' + esc(x.id) + '">' + esc(x.name) + '</button>';
    }).join(''));
  }
  $('homeScenes').addEventListener('click', function (e) {
    var b = e.target.closest('[data-scene]');
    if (!b) return;
    b.classList.add('running');
    api('POST', '/api/scenes/' + encodeURIComponent(b.getAttribute('data-scene')) + '/run').then(function (r) {
      toast(r.failed && r.failed.length ? r.scene + ': ' + r.failed.map(function (f) { return f.device + ' didn\'t respond'; }).join(', ') : r.scene, r.failed && r.failed.length);
    }, function (er) { if (!/locked/.test(er.message)) toast(er.message, true); }).then(function () { b.classList.remove('running'); if (!state.openId) lockAgain(); });
  });

  // ---------- Timers ----------
  var timerAlert = null, timerRing = null;
  function fmtLeft(ms) {
    var t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    return (h ? h + ':' + pad(m) : m) + ':' + pad(sec);
  }
  var RING_C = 2 * Math.PI * 44;
  function ringOffset(left, total) { return (RING_C * (1 - Math.max(0, Math.min(1, left / Math.max(1, total * 1000))))).toFixed(1); }
  // A new timer fills the wall tablet's screen; "Small" shrinks it to a ring at the bottom left, and tapping a ring makes it big again.
  // Phones only show the ring until it's tapped. "Turn the TV off in 10 minutes" stays a ring: it's a plan, not a countdown to watch.
  var tfPick = null, tfHidden = [];
  try { tfHidden = JSON.parse(sessionStorage.getItem('hubTimerHide') || '[]'); } catch (e) {}
  function hideTimers(ids) { tfHidden = ids; try { sessionStorage.setItem('hubTimerHide', JSON.stringify(ids)); } catch (e) {} }
  function bigTimer() {
    var list = state.timers || [], picked = list.filter(function (t) { return t.id === tfPick; })[0];
    if (picked) return picked;
    if (!isWall()) return null;
    return list.filter(function (t) { return !t.action && tfHidden.indexOf(t.id) < 0; }).sort(function (a, b) { return a.endsAt - b.endsAt; })[0] || null;
  }
  // The colours are in the style sheet, so a ring that is counting goes along when the theme changes.
  function ringTurn(left, total) { return 'rotate(' + (360 * Math.max(0, Math.min(1, left / Math.max(1, total * 1000)))).toFixed(1) + ' 50 50)'; }
  function timerRingHtml(t, big) {
    var left = t.endsAt - Date.now(), total = t.seconds || 60, id = 'tg' + (big ? 'b' : '') + esc(t.id), dash = 'cx="50" cy="50" r="44" transform="rotate(-90 50 50)" stroke-dasharray="' + RING_C.toFixed(1) + '" stroke-dashoffset="' + ringOffset(left, total) + '"';
    return '<' + (big ? 'div' : 'button') + ' class="t-ring' + (big ? ' big' : '') + (left < 10000 ? ' soon' : '') + '"' + (big ? '' : ' data-timer-open="' + esc(t.id) + '" aria-label="Show this timer"') + ' data-t-end="' + t.endsAt + '" data-t-total="' + total + '">' +
      '<svg viewBox="0 0 100 100"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop class="g1"/><stop offset=".5" class="g2"/><stop offset="1" class="g3"/></linearGradient></defs>' +
      '<circle class="tr-bg" cx="50" cy="50" r="44"></circle><circle class="tr-halo wide" ' + dash + '></circle><circle class="tr-halo" ' + dash + '></circle>' +
      '<circle class="tr-fg" style="stroke:url(#' + id + ')" ' + dash + '></circle><g class="tr-tip" transform="' + ringTurn(left, total) + '"><circle class="glow" cx="50" cy="6" r="' + (big ? 4.4 : 6) + '"></circle><circle cx="50" cy="6" r="' + (big ? 2.5 : 3.6) + '"></circle></g></svg>' +
      '<span class="tr-mid"><b' + (left >= 3600000 ? ' class="long"' : '') + '>' + fmtLeft(left) + '</b>' + (t.label ? '<span>' + esc(t.label) + '</span>' : '') + '</span></' + (big ? 'div' : 'button') + '>';
  }
  $('timerFull').innerHTML = menuFx() + '<div class="tf-in"></div>'; // what moves behind it carries on while the timers change
  function renderTimers() {
    var el = $('timerDock'), full = $('timerFull'), list = state.timers || [], big = bigTimer(), rest = list.filter(function (t) { return t !== big; });
    el.className = 'timer-dock' + (rest.length && !big ? '' : ' hidden');
    el.innerHTML = big ? '' : rest.map(function (t) { return timerRingHtml(t); }).join('');
    if (!big) afterAway(full, function () { full.lastChild.innerHTML = ''; });
    full.className = 'timer-full neon' + (big ? '' : ' hidden');
    if (big) full.lastChild.innerHTML = '<div class="tf-said">' + ART.line('timer') + '<span>' + (big.action ? 'Coming up' : 'Timer set') + '</span></div>' + timerRingHtml(big, true) +
      (rest.length ? '<div class="tf-rest">' + rest.map(function (t) { return timerRingHtml(t); }).join('') + '</div>' : '') +
      '<div class="tf-btns"><button data-timer-hide>Small</button><button data-timer-x="' + esc(big.id) + '">Cancel timer</button></div>';
  }
  setInterval(function () {
    var bs = document.querySelectorAll('#timerDock [data-t-end], #timerFull [data-t-end], #timerDone [data-t-end]');
    for (var i = 0; i < bs.length; i++) {
      var left = Number(bs[i].getAttribute('data-t-end')) - Date.now(), off = ringOffset(left, Number(bs[i].getAttribute('data-t-total'))), b = bs[i].querySelector('b');
      b.textContent = fmtLeft(left); b.className = left >= 3600000 ? 'long' : '';
      bs[i].querySelectorAll('.tr-fg, .tr-halo').forEach(function (c) { c.setAttribute('stroke-dashoffset', off); });
      bs[i].querySelector('.tr-tip').setAttribute('transform', ringTurn(left, Number(bs[i].getAttribute('data-t-total'))));
      bs[i].classList.toggle('soon', left < 10000);
    }
  }, 1000);
  function timerTap(e) {
    var x = e.target.closest('[data-timer-x]'), o = e.target.closest('[data-timer-open]');
    if (x) return api('POST', '/api/timers/cancel', { id: x.getAttribute('data-timer-x') }).catch(function () {});
    if (o) { tfPick = o.getAttribute('data-timer-open'); hideTimers(tfHidden.filter(function (id) { return id !== tfPick; })); return renderTimers(); }
    if (e.target.closest('[data-timer-hide]')) { tfPick = null; hideTimers((state.timers || []).map(function (t) { return t.id; })); renderTimers(); }
  }
  $('timerDock').addEventListener('click', timerTap);
  $('timerFull').addEventListener('click', timerTap);
  function timerChimed() { try { return !!window.fully || chimeCtx().state === 'running'; } catch (e) { return false; } }
  // Who makes the sound turned out differently: the hub has it after all, or it couldn't.
  function timerSound(m) { if (!timerAlert || timerAlert.id !== m.id || timerAlert.hubSound === m.hub) return; timerAlert.hubSound = m.hub; if (m.hub) chimeStop(); if (!m.hub && timerAlert.ring) timerAlert.ring(); }
  function timerRang(t) {
    roofStop();
    timerAlert = t;
    wakeUp(); if (loud('timer')) volHold(t.alarm ? 300000 : 31000);
    $('timerDone').className = 'timer-done neon'; var others = (state.timers || []).filter(function (x) { return x.id !== t.id; });
    $('timerDone').innerHTML = menuFx() + '<div class="td-ring"><i></i><i></i><i></i><span>' + ART.line('timer') + '</span></div><h2>' + (t.alarm ? esc(t.label || (new Date().getHours() >= 4 && new Date().getHours() < 12 ? 'Good morning!' : 'Alarm')) : (t.label ? esc(t.label) + ' timer' : 'Timer') + ' done') + '</h2><div class="td-said">' + esc(t.said) + '</div><button class="td-stop" data-timer-ok>Stop</button>' + (others.length ? '<div class="td-rest"><span>Still counting</span>' + others.map(function (x) { return timerRingHtml(x); }).join('') + '</div>' : '');
    clearInterval(timerRing);
    var pick = t.chime || 't0';
    var ring = function () {
      if (t.hubSound || !loud('timer')) return true; // the hub is playing it, or it's turned right down

      // The kiosk app can play a sound file with no touch needed; a plain browser can't, so it uses the page's own synth.
      try { if (window.fully && typeof fully.playSound === 'function') { fully.playSound(location.origin + '/api/chime/' + pick + '.wav?v=' + loud('timer')); return true; } } catch (e) {}
      return timerChime(pick);
    };
    t.ring = ring;
    var ok = ring(); timerRing = setInterval(ring, 5200);
    if (!t.hubSound) setTimeout(function () { // this screen isn't allowed to make a sound yet: the hub says it out loud if it can
      if (timerAlert === t && !t.hubSound && !timerChimed()) api('POST', '/api/timers/ring', {}).catch(function () {});
    }, 6000);
    ringBlocked = !ok ? pick : null;
    setTimeout(function () { if (timerAlert === t) stopTimerRing(); }, t.alarm ? 300000 : 30000); // gone by itself after 30 seconds, an alarm after five minutes
  }
  // The sound a finished timer makes: one of ten, taking turns. The hub says which one and has it as a sound file (core/tunes.js), so it is
  // the same whether this screen plays it, the kiosk app or the hub.
  function chimeCtx() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!chirp.ctx) chirp.ctx = new AC();
    return chirp.ctx;
  }
  // Browsers only let a page make sound after a touch: the first touch unlocks it for everything after.
  ['touchstart', 'mousedown', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, function unlock() {
      try { var c = chimeCtx(); if (c && c.state === 'suspended') c.resume(); } catch (e) {}
    }, { passive: true });
  });
  var chimeNow = null, chimeTurn = 0, chimeKept = {};
  function chimeStop() { chimeTurn++; if (chimeNow) { try { chimeNow.stop(); } catch (e) { /* over already */ } chimeNow = null; } }
  // -> false when this screen isn't allowed to make a sound yet
  function timerChime(which) {
    try {
      var c = chimeCtx(), vol = 0.7 * loud('timer');
      if (!c) return false;
      if (!vol) return true;
      if (c.state === 'suspended') c.resume();
      chimeStop(); var mine = chimeTurn;
      (chimeKept[which] ? Promise.resolve(chimeKept[which]) : fetch('/api/chime/' + which + '.wav').then(function (r) { if (!r.ok) throw new Error('no sound'); return r.arrayBuffer(); })
        .then(function (d) { return new Promise(function (yes, no) { c.decodeAudioData(d, yes, no); }); })).then(function (sound) {
        chimeKept = {}; chimeKept[which] = sound; // only the one that is ringing is kept
        if (mine !== chimeTurn || c.state !== 'running') return; // stopped meanwhile; and it isn't queued up for the next touch
        var s = c.createBufferSource(), g = c.createGain(); s.buffer = sound; g.gain.value = vol; s.connect(g); g.connect(c.destination); s.start(); chimeNow = s;
      }).catch(function () { if (mine === chimeTurn) chirp(); });
      return c.state === 'running';
    } catch (e) { chirp(); return false; }
  }
  function stopTimerRing() { chimeStop(); clearInterval(timerRing); timerRing = null; timerAlert = null; api('POST', '/api/timers/silence', {}).catch(function () {}); timerGone(); }
  // It fades and stays in front for a moment, so a second tap on Stop never lands on a tile behind it (which could be the kids' internet).
  function timerGone() { volFree(); var el = $('timerDone'); if (/hidden/.test(el.className)) return; el.className = 'timer-done neon going'; setTimeout(function () { if (!timerAlert) { el.className = 'timer-done neon hidden'; el.innerHTML = ''; } }, 600); }
  var ringBlocked = null;
  $('timerDone').addEventListener('click', function () {
    if (!timerAlert) return; ringBlocked = null; // a tap always dismisses; it never starts a sound
    stopTimerRing();
  });

  // Photo slideshow (albums chosen in Settings → Home screen), crossfading between two layers.
  var photoTimer = null, photoFront = 'photoA';
  // Photos far from the screen's shape would lose too much if filled in, so they are shown whole instead.
  function photoFocus(img, f) {
    var a = img.naturalWidth / Math.max(1, img.naturalHeight), sc = window.innerWidth / Math.max(1, window.innerHeight);
    f.fit = 1 - Math.min(a, sc) / Math.max(a, sc) > 0.04; // show the whole photo unless it is almost exactly the screen's shape
    if (window.innerWidth <= 700 && sc < 1) f.fit = false; // phone held upright: fill the screen (aimed at faces) instead of a thin strip
    f.portrait = false; // never zoom in on tall photos: people were getting cut off
    // Zoom until the photo is about 85% of the screen's width, but never crop away more than about 45% of its height.
    f.zoom = Math.round(100 * Math.max(1.25, Math.min(0.85 * sc / a, 1.8))); // tall photo: zoom in rather than show it small with blurred sides
    return f;
  }
  // All the albums are one mixed pile: every photo in all of them is shown once before any is shown again. The photos already shown
  // are remembered (also across restarts and reloads), so new photos arriving or the page reloading never starts the round over.
  function albumOf(u) { return u.split('/')[2]; }
  var photoSeen = null;
  function seenPhotos() {
    if (photoSeen) return photoSeen;
    photoSeen = {};
    try { (JSON.parse(localStorage.getItem('photoSeen') || '[]') || []).forEach(function (u) { photoSeen[u] = 1; }); } catch (e) {}
    return photoSeen;
  }
  // The same picture can be in two albums (or twice in one) under different names, sizes and quality. Each picture shown leaves a tiny
  // print, 12 × 12 shades of grey (0-f, darkest to brightest); one that matches a print from this round is passed over.
  var photoPrints = null;
  function printOf(img) {
    try {
      var c = document.createElement('canvas'), N = 12, K = 8; c.width = c.height = N * K;
      var x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, N * K, N * K);
      var p = x.getImageData(0, 0, N * K, N * K).data, v = [], i, lo = 1e9, hi = -1;
      for (i = 0; i < N * N; i++) v.push(0);
      for (i = 0; i < p.length; i += 4) { var n = i / 4; v[Math.floor(Math.floor(n / (N * K)) / K) * N + Math.floor((n % (N * K)) / K)] += p[i] * 3 + p[i + 1] * 6 + p[i + 2]; }
      v.forEach(function (g) { lo = Math.min(lo, g); hi = Math.max(hi, g); });
      if (hi - lo < 2550 * K * K * 0.06) return null; // all one shade: can't tell it from another
      return v.map(function (g) { return Math.round(15 * (g - lo) / (hi - lo)).toString(16); }).join('');
    } catch (e) { return null; }
  }
  // 0 = the same picture. Copies in another size or quality come to 40 or less, different photos to well over 100. Stops counting past 50.
  function printsApart(a, b) { var d = 0; for (var i = 0; i < a.length && d <= 50; i++) d += Math.abs(parseInt(a[i], 16) - parseInt(b[i], 16)); return d; }
  function shownBefore(img) {
    var me = printOf(img); if (!me) return false;
    if (!photoPrints) { try { photoPrints = JSON.parse(localStorage.getItem('photoPrints') || '[]') || []; } catch (e) { photoPrints = []; } }
    var same = photoPrints.some(function (o) { return o.length === me.length && printsApart(o, me) <= 50; });
    if (!same) { photoPrints.push(me); try { localStorage.setItem('photoPrints', JSON.stringify(photoPrints)); } catch (e) { /* full: this session still knows */ } }
    return same;
  }
  function pickPhoto(list) {
    var seen = seenPhotos(), last = null, albums = {};
    try { last = localStorage.getItem('photoLast'); } catch (e) {}
    list.forEach(function (u) { albums[albumOf(u)] = 1; });
    var left = list.filter(function (u) { return !seen[u]; });
    if (!left.length) { // all shown: a new round, but not starting with the photo just shown
      seen = photoSeen = {}; photoPrints = [];
      left = list.filter(function (u) { return u !== last; });
      if (!left.length) left = list.slice();
    }
    var url = left[Math.floor(Math.random() * left.length)];
    seen[url] = 1;
    // Forget a removed album, but not a photo that is only missing for a moment (an album being checked).
    Object.keys(seen).forEach(function (u) { if (!albums[albumOf(u)]) delete seen[u]; });
    try { localStorage.setItem('photoSeen', JSON.stringify(Object.keys(seen))); localStorage.setItem('photoLast', url); localStorage.removeItem('photoTurns'); } catch (e) {}
    return url;
  }
  // It wouldn't load (the hub restarting, say): it hasn't been shown, so it stays in this round. A file that never loads is given up on.
  var photoBad = {};
  function notShown(url) {
    photoBad[url] = (photoBad[url] || 0) + 1;
    if (photoBad[url] > 3) return;
    delete seenPhotos()[url];
    try { localStorage.setItem('photoSeen', JSON.stringify(Object.keys(photoSeen))); } catch (e) {}
  }
  // A still photo behind every page except Home (which shows the slideshow): the room's own photo inside a room, else the current home photo.
  function setBg(url) {
    var b = $('bgPhoto'); if (!b || !url) return;
    var v = 'url("' + url + '")';
    if (b.style.backgroundImage !== v) b.style.backgroundImage = v;
    document.body.classList.add('has-bgp');
  }
  // For Settings: how far through its photos an album is on this screen.
  function shownOf(id) {
    var seen = seenPhotos(), mine = (state.photos.photos || []).filter(function (u) { return albumOf(u) === id; });
    return mine.length ? ' · ' + mine.filter(function (u) { return seen[u]; }).length + ' shown so far this round' : '';
  }
  function homeBg() { return state.homeBgUrl || 'rooms/scenic-' + (new Date().getDate() % SCENIC + 1) + '.jpg'; }
  function nextPhoto(tries, twins) {
    var list = state.photos.photos || [];
    if (!list.length) { $('photoA').className = 'photo'; $('photoB').className = 'photo'; return; }
    var url = pickPhoto(list);
    var img = new Image();
    img.onload = function () {
      // A double of one already shown this round: on to the next. A long row of them is gone through with a breather, never shown.
      if (shownBefore(img)) { twins = (twins || 0) + 1; if (twins % 20) nextPhoto(0, twins); else setTimeout(function () { nextPhoto(0, twins); }, 1500); return; }
      var focus = photoFocus(img, { pos: '50% 30%', fit: false });
      var go = function () {
        var back = photoFront === 'photoA' ? 'photoB' : 'photoA';
        var el = $(back), old = $(photoFront);
        el.style.transition = 'none';
        el.className = 'photo';
        el.style.setProperty('--img', 'url("' + url + '")');
        state.homeBgUrl = url; if (!(state.page === 'rooms' && state.room)) setBg(url); // same photo, still, behind the other pages
        el.style.setProperty('--pos', focus.pos);
        el.style.setProperty('--zoom', (focus.zoom || 140) + '%');
        el.style.setProperty('--py', (focus.py != null ? focus.py : 30) + '%');
        el.classList.toggle('fit', focus.fit);
        el.classList.toggle('zoom', !!focus.portrait);
        void el.offsetWidth;
        // Paint the new photo (nearly invisible) for a couple of frames first, so its sharp and blurred layers are ready
        // and the dissolve is smooth rather than popping in part-way through.
        el.className = 'photo pre' + (focus.fit ? ' fit' : '') + (focus.portrait ? ' zoom' : '');
        el.style.transition = '';
        // The old photo keeps its exact look (zoom, fit) and stays fully visible underneath until the new one has covered it.
        old.classList.remove('show'); old.classList.add('prev');
        photoFront = back;
        var swap = function () {
          if (photoFront !== back) return; // a newer photo already took over
          el.classList.remove('pre'); el.classList.add('kb', 'show');
          setTimeout(function () { if (photoFront === back) { old.className = 'photo'; } }, 2200);
        };
        requestAnimationFrame(function () { requestAnimationFrame(swap); });
      };
      var start = function () { if (img.decode) img.decode().then(go, go); else go(); };
      // If the browser can find faces (Chrome's FaceDetector), aim the crop at them.
      try {
        if ((!focus.fit || focus.portrait) && window.FaceDetector) {
          new FaceDetector({ fastMode: true, maxDetectedFaces: 6 }).detect(img).then(function (faces) {
            if (faces && faces.length) {
              var cx = 0, cy = 0;
              faces.forEach(function (f) { cx += f.boundingBox.x + f.boundingBox.width / 2; cy += f.boundingBox.y + f.boundingBox.height / 2; });
              cx /= faces.length; cy /= faces.length;
              focus.pos = Math.round(100 * cx / img.naturalWidth) + '% ' + Math.round(100 * cy / img.naturalHeight) + '%';
              focus.py = Math.max(0, Math.min(100, Math.round(100 * cy / img.naturalHeight)));
            }
            start();
          }, start);
          return;
        }
      } catch (e) {}
      start();
    };
    img.onerror = function () { notShown(url); if ((tries || 0) < 5) nextPhoto((tries || 0) + 1, twins); }; // that one won't load: try another
    img.src = url;
  }
  // Shrink each chosen photo to about 1600px and send it to the hub, a few at a time.
  function uploadPhotos(files) {
    var all = files.length, isVid = function (f) { return /^video\//.test(f.type) || /\.(mov|mp4|m4v|avi|mkv|webm|3gp)$/i.test(f.name); }, vids = files.filter(isVid).length;
    files = files.filter(function (f) { return !isVid(f) && (/^image\//.test(f.type) || /\.(jpe?g|png|hei[cf]|webp)$/i.test(f.name)); });
    if (!files.length) { if (all) toast(vids ? 'Only videos there, and the photo frame takes photos only.' : 'No photos there.', true); return; }
    toast('Sending ' + files.length + (files.length === 1 ? ' photo' : ' photos') + ' to the hub…');
    var done = 0, failed = 0, twice = 0, heic = 0, full = false, i = 0, say = function () { state.photoUpMsg = ' Sending ' + (done + failed) + ' of ' + files.length + (failed ? ' (' + failed + ' skipped)' : '') + '…'; var el = $('photoUpStatus'); if (el) el.textContent = state.photoUpMsg; };
    say();
    state.sending = (state.sending || 0) + 1; // photos on their way: no reloading of this page until they're in
    function one(f) {
      return createImageBitmap(f).then(function (bm) {
        var sc = Math.min(1, 1600 / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
        c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc);
        c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
        if (bm.close) bm.close();
        return new Promise(function (ok, bad) { c.toBlob(function (b) { b ? ok(b) : bad(new Error('resize')); }, 'image/jpeg', 0.85); });
      }).then(function (blob) {
        var send = function () { return fetch('/api/photos/upload', { method: 'POST', body: blob }).then(function (r) { return r.json(); }); }, wait = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
        // The Wi-Fi dropping or the hub restarting half-way: try again for about a minute before giving a photo up.
        return send().catch(function () { return wait(3000).then(send); }).catch(function () { return wait(15000).then(send); }).catch(function () { return wait(40000).then(send); });
      }).then(function (r) { if (!r.ok) { if (/full/.test(r.error || '')) full = true; throw new Error('upload'); } done++; if (r.already) twice++; })
        .catch(function () { failed++; if (/\.hei[cf]$/i.test(f.name) || /hei[cf]/.test(f.type)) heic++; }).then(say);
    }
    function worker() { if (i >= files.length) return Promise.resolve(); return one(files[i++]).then(worker); }
    Promise.all([worker(), worker(), worker()]).then(function () {
      state.sending--;
      state.photoUpMsg = '';
      if ($('photoUpStatus')) $('photoUpStatus').textContent = '';
      var n = done - twice;
      state.photoUpMsg = ' ' + n + (n === 1 ? ' photo added' : ' photos added') + (twice ? ', ' + twice + ' already here' : '') + (vids ? ', ' + vids + (vids === 1 ? ' video' : ' videos') + ' left out' : '') + (failed ? ', ' + failed + ' didn\'t go in' + (full ? ': the tablet is full' : heic ? ' (' + heic + (heic === 1 ? ' is an iPhone HEIC photo' : ' are iPhone HEIC photos') + ' this browser can\'t open: use Safari on a Mac)' : '') : '') + '.';
      if ($('photoUpStatus')) $('photoUpStatus').textContent = state.photoUpMsg;
      toast(state.photoUpMsg.trim(), !done);
    });
  }
  window.addEventListener('beforeunload', function (e) { if (state.sending) { e.preventDefault(); e.returnValue = ''; } }); // closing the page half-way: the browser asks first
  function startPhotos() {
    setBg(homeBg());
    clearInterval(photoTimer);
    nextPhoto();
    photoTimer = setInterval(function () { if (state.page === 'home' && !mapOver() && !document.body.classList.contains('nv-open')) nextPhoto(); }, Math.max(5, state.photos.seconds || 30) * 1000);
  }

  // Weather from the Weather Underground station
  var WICON = {
    clear: '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="13" fill="#f5b400"/><g stroke="#f5b400" stroke-width="4" stroke-linecap="round"><path d="M32 6v8M32 50v8M6 32h8M50 32h8M13.6 13.6l5.7 5.7M44.7 44.7l5.7 5.7M13.6 50.4l5.7-5.7M44.7 19.3l5.7-5.7"/></g></svg>',
    partly: '<svg viewBox="0 0 64 64"><circle cx="24" cy="24" r="11" fill="#f5b400"/><g stroke="#f5b400" stroke-width="3.5" stroke-linecap="round"><path d="M24 4v6M4 24h6M10 10l4 4M38 10l-4 4"/></g><path d="M22 52h28a10 10 0 0 0 0-20 14 14 0 0 0-26 4 8 8 0 0 0-2 16z" fill="#c7d2de"/></svg>',
    cloud: '<svg viewBox="0 0 64 64"><path d="M16 50h32a12 12 0 0 0 0-24 16 16 0 0 0-30 4 10 10 0 0 0-2 20z" fill="#aab7c6"/></svg>',
    rain: '<svg viewBox="0 0 64 64"><path d="M16 40h32a11 11 0 0 0 0-22 15 15 0 0 0-28 4 9 9 0 0 0-4 18z" fill="#aab7c6"/><g stroke="#1d6fb8" stroke-width="4" stroke-linecap="round"><path d="M22 46l-3 8M33 46l-3 8M44 46l-3 8"/></g></svg>',
    storm: '<svg viewBox="0 0 64 64"><path d="M16 38h32a11 11 0 0 0 0-22 15 15 0 0 0-28 4 9 9 0 0 0-4 18z" fill="#8e9bab"/><path d="M34 40l-8 12h7l-3 10 11-15h-7l4-7z" fill="#f5b400"/></svg>',
    snow: '<svg viewBox="0 0 64 64"><path d="M16 40h32a11 11 0 0 0 0-22 15 15 0 0 0-28 4 9 9 0 0 0-4 18z" fill="#aab7c6"/><g fill="#7fb2e5"><circle cx="22" cy="50" r="3"/><circle cx="33" cy="54" r="3"/><circle cx="44" cy="50" r="3"/></g></svg>',
    fog: '<svg viewBox="0 0 64 64"><g stroke="#aab7c6" stroke-width="5" stroke-linecap="round"><path d="M12 24h40M8 34h44M14 44h38"/></g></svg>',
    wind: '<svg viewBox="0 0 64 64"><g fill="none" stroke="#8e9bab" stroke-width="5" stroke-linecap="round"><path d="M8 26h30a7 7 0 1 0-7-7M8 38h40a7 7 0 1 1-7 7"/></g></svg>',
    night: '<svg viewBox="0 0 64 64"><path d="M40 8a22 22 0 1 0 16 36A18 18 0 0 1 40 8z" fill="#f2d16b"/></svg>',
    nightpartly: '<svg viewBox="0 0 64 64"><path d="M26 4a18 18 0 1 0 14 29A15 15 0 0 1 26 4z" fill="#f2d16b"/><path d="M22 54h28a10 10 0 0 0 0-20 14 14 0 0 0-26 4 8 8 0 0 0-2 16z" fill="#c7d2de"/></svg>',
  };
  var COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  function r1(v) { return v == null ? '–' : Math.round(v * 10) / 10; }
  var CHIP_ICON = {
    temp: '<svg viewBox="0 0 24 24"><path d="M15 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0zm-3-9a1 1 0 0 1 1 1v3h-2V5a1 1 0 0 1 1-1z"/></svg>',
    bolt: '<svg viewBox="0 0 24 24"><path d="M11 21h-1l1-7H7.5c-.58 0-.57-.32-.38-.66L13 3h1l-1 7h3.5c.49 0 .56.33.47.51L11 21z"/></svg>',
    drop: '<svg viewBox="0 0 24 24"><path d="M12 2.7c-.3 0-5.8 6.2-5.8 10.6a5.8 5.8 0 0 0 11.6 0C17.8 8.9 12.3 2.7 12 2.7z"/></svg>',
    wind: '<svg viewBox="0 0 24 24"><path d="M4 8h9a3 3 0 1 0-3-3h2a1 1 0 1 1 1 1H4v2zm0 4h13a3 3 0 1 1-3 3h2a1 1 0 1 0 1-1H4v-2zm0 4h6a2 2 0 1 1-2 2H6a.01.01 0 1 0 .01-.01L4 16z"/></svg>'
  };
  // Stat chips under the date: outside temperature, humidity, wind, how many things are on, and whether anything needs you.
  function renderChips() {
    var el = $('homeChips'); if (!el) return;
    var w = state.weather && state.weather.data, u = (w && w.units) || {}, devs = visibleDevices();
    var on = devs.filter(function (d) { return isOn(d); }).length, need = devs.filter(function (d) { return d.needs || (!d.online && d.kind !== 'bridge'); }).length;
    var h = '';
    if (w) {
      if (w.temp != null) h += '<span class="schip">' + CHIP_ICON.temp + Math.round(w.temp) + esc(u.temp || '°') + '</span>';
      if (w.humidity != null) h += '<span class="schip">' + CHIP_ICON.drop + Math.round(w.humidity) + '%</span>';
      if (w.wind != null) h += '<span class="schip">' + CHIP_ICON.wind + Math.round(w.wind) + ' ' + esc(u.wind || '') + '</span>';
    }
    if (devs.length) h += '<span class="schip">' + CHIP_ICON.bolt + on + ' on</span>';
    if (devs.length) h += '<span class="schip ' + (need ? 'warn' : 'ok') + '"><i></i>' + (need ? need + (need === 1 ? ' needs attention' : ' need attention') : 'All devices OK') + '</span>';
    put(el, h);
  }
  // Compass dial like the Holman console: glowing ring, 36 ticks, N/E/S/W plus the in-between points, a lit arc and arrow where the wind is coming from, speed in the middle, gust underneath.
  function windDial(d, u) {
    var dir = d.windDir, cx = 60, cy = 60, R = 50, mk = '', i;
    function P(deg, r) { var q = (deg - 90) * Math.PI / 180; return [cx + Math.cos(q) * r, cy + Math.sin(q) * r]; }
    if (dir != null) {
      var s0 = P(dir - 16, R), s1 = P(dir + 16, R);
      var tip = P(dir, R - 4), b1 = P(dir + 7, R + 10), b2 = P(dir - 7, R + 10);
      mk = '<path d="M' + s0.join(' ') + ' A' + R + ' ' + R + ' 0 0 1 ' + s1.join(' ') + '" class="wd-arc"/>' +
        '<polygon points="' + tip.join(',') + ' ' + b1.join(',') + ' ' + b2.join(',') + '" class="wd-mark"/>';
    }
    var lab = [['N', 0], ['E', 90], ['S', 180], ['W', 270]].map(function (l) {
      var q = P(l[1], R - 13); return '<text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 4).toFixed(1) + '" text-anchor="middle" class="wd-lab' + (l[0] === 'N' ? ' n' : '') + '">' + l[0] + '</text>';
    }).join('') + [['NE', 45], ['SE', 135], ['SW', 225], ['NW', 315]].map(function (l) {
      var q = P(l[1], R - 12); return '<text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 2.5).toFixed(1) + '" text-anchor="middle" class="wd-lab2">' + l[0] + '</text>';
    }).join('');
    var ticks = '';
    for (i = 0; i < 36; i++) { var big = i % 9 === 0, o = P(i * 10, R), n = P(i * 10, R - (big ? 6 : i % 3 === 0 ? 4.5 : 2.5)); ticks += '<line x1="' + n[0].toFixed(1) + '" y1="' + n[1].toFixed(1) + '" x2="' + o[0].toFixed(1) + '" y2="' + o[1].toFixed(1) + '" class="wd-tick' + (big ? ' big' : '') + '"/>'; }
    return '<div class="w-dial" data-wx="gust"><svg viewBox="-3 -3 126 126"><defs><radialGradient id="wdg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="' + tint('#1b2a5e') + '" stop-opacity=".9"/><stop offset=".75" stop-color="' + tint('#241a5a') + '" stop-opacity=".55"/><stop offset="1" stop-color="' + tint('#5b4de0') + '" stop-opacity=".35"/></radialGradient></defs>' +
      '<circle cx="60" cy="60" r="' + (R + 5) + '" class="wd-halo"/><circle cx="60" cy="60" r="' + R + '" class="wd-ring"/>' +
      '<circle cx="60" cy="60" r="27" class="wd-core"/>' + ticks + lab + mk +
      '<text x="60" y="64" text-anchor="middle" class="wd-spd">' + (d.wind != null ? r1(d.wind) : '–') + '</text>' +
      '<text x="60" y="75" text-anchor="middle" class="wd-unit">' + esc(u.wind || '') + '</text>' +
      '<text x="60" y="87" text-anchor="middle" class="wd-gust">' + (d.gust != null ? 'gust ' + Math.round(d.gust) : '') + '</text></svg></div>';
  }
  function renderWeather() {
    if (mapOver()) return;
    renderChips();
    var w = state.weather || {}, d = w.data;
    var el = $('weatherCard');
    if (!w.configured) {
      put(el, '<h3>Weather</h3><div class="empty-hint">Add your weather station in Settings → Home screen.</div>');
      return;
    }
    if (!d) { put(el, '<h3>Weather</h3><div class="w-wait">' + esc(w.error || 'Loading…') + '</div>'); return; } // never hidden: it says what's wrong
    var old = d.at ? Date.now() - Date.parse(d.at) : 0;
    var f = d.forecast || {}, u = d.units || {};
    var ic = f.icon === 'clear' && f.night ? 'night' : f.icon || 'partly';
    var h = '<div class="w-now"><div class="w-temp" data-wx="temp">' + (d.temp != null ? Math.round(d.temp) : '–') + '<small>' + esc(u.temp || '°') + '</small></div>' +
      '<div class="w-side" data-wx="temp">' + (f.high != null || f.low != null ? 'High <b>' + (f.high != null ? Math.round(f.high) + '°' : '–') + '</b><br>Low <b>' + (f.low != null ? Math.round(f.low) + '°' : '–') + '</b><br>' : '') +
      (d.feelsLike != null ? 'Feels ' + Math.round(d.feelsLike) + '°' : '') + '</div>' +
      '<div data-wx="today" class="w-today"><span class="w-ic">' + (WICON[ic] || WICON.cloud) + '</span><b>' + esc(f.text || 'Today') + '</b>' + (rainNext(f) || 'Forecast') + '</div></div>' +
      '<div class="w-dialwrap">' + windDial(d, u) + '</div>';
    // Phones: the whole card is one slim row (style.css); a tap opens the full weather.
    var wd = d.wind != null ? d.wind : d.windSpeed, gu = d.gust != null ? d.gust : d.windGust;
    h += '<div class="w-mini" data-wx="temp"><span class="w-ic">' + (WICON[ic] || WICON.cloud) + '</span><span class="wm-t">' + (d.temp != null ? Math.round(d.temp) : '–') + '°</span>' +
      '<span class="wm-x"><b>' + esc(f.text || 'Today') + '</b>' + (f.high != null ? Math.round(f.high) + '° / ' : '') + (f.low != null ? Math.round(f.low) + '°' : '') + (rainNext(f) ? '<span data-wx="today">' + rainNext(f) + '</span>' : '') + '</span>' +
      (wd != null ? '<span class="wm-w"><b>' + Math.round(wd) + ' ' + esc(u.wind || '') + '</b>' + (gu != null ? 'gusts ' + Math.round(gu) : 'wind') + '</span>' : '') + '</div>';
    h += '<div class="w-grid">' +
      '<div data-wx="rain"><b>' + r1(d.rainToday) + '<small>' + esc(u.rain || '') + '</small></b>Rain today</div>' +
      '<div data-wx="gust"><b>' + (d.gustTop != null ? Math.round(d.gustTop) + (d.missing ? '+' : '') + '<small>' + esc(u.wind || '') + '</small>' : '–') + '</b>Top gust</div>' +
      '<div data-wx="hum"><b>' + (d.humidity != null ? Math.round(d.humidity) + '%' : '–') + '</b>Humidity</div>' +
      '</div>' + (w.key ? '<button class="w-old w-fix" data-wxkey>' + (w.key === 'bad' ? 'Your weather station\'s key has stopped working. Tap to fix' : 'Your weather station\'s key may run out soon. Tap to renew') + '</button>' : w.error && d.backup ? '<div class="w-old">' + (d.live ? 'Forecast' : 'Weather') + ' for your area. Your station isn\'t answering.</div>' : old > 45 * 60000 ? '<div class="w-old">Last reading ' + esc(ago(Date.parse(d.at))) + '</div>' : '');
    if (put(el, h)) topButtons();
  }

  // ---------- Weather detail: today's readings as a chart and a table (like Weather Underground) ----------
  var WX = {
    station: { label: 'Station', key: 'temp', unit: function (u) { return u.temp || ''; } },
    temp: { label: 'Temperature', key: 'temp', unit: function (u) { return u.temp || '°'; }, mode: 'max', lo: true },
    gust: { label: 'Wind gust', key: 'gust', unit: function (u) { return u.wind || ''; }, mode: 'max', zero: true },
    wind: { label: 'Wind speed', key: 'wind', unit: function (u) { return u.wind || ''; }, mode: 'max', zero: true },
    rain: { label: 'Rainfall', key: 'rain', unit: function (u) { return u.rain || ''; }, mode: 'last', zero: true, extra: 'rate' },
    rate: { label: 'Rain rate', key: 'rate', unit: function (u) { return (u.rain || '') + '/h'; }, mode: 'max', zero: true },
    hum: { label: 'Humidity', key: 'hum', unit: function () { return '%'; }, mode: 'max', lo: true },
    press: { label: 'Pressure', key: 'press', unit: function (u, w) { return w === 'e' ? 'inHg' : 'hPa'; }, mode: 'max', lo: true },
    uv: { label: 'UV', key: 'uv', unit: function () { return ''; }, mode: 'max', zero: true },
    solar: { label: 'Solar', key: 'solar', unit: function () { return 'W/m²'; }, mode: 'max', zero: true }
  };
  // Which sky photo goes behind the weather page: from the forecast and what the station sees right now.
  function skyKind(wd) {
    var f = wd.forecast || {}, ic = f.icon || '';
    if (ic === 'rain' || ic === 'storm' || (wd.rainRate && wd.rainRate > 0)) return 'rain';
    var sun = sunTimes(wd.lat, wd.lon), now = new Date(), dark = f.night && !sun ? true : sun ? (now < sun.rise || now > sun.set) : false;
    if (dark) return 'night';
    if (ic === 'snow' || ic === 'fog' || ic === 'cloud') return 'cloud';
    if (ic === 'partly') return 'partly';
    return 'clear';
  }
  // What the rain does next, by the radar (RainWatch.next in core/radar.js). When that isn't known: the chance of rain today.
  function rainNext(f) { var n = state.rainNext; return n && n.text && Date.now() - n.at < 20 * 60000 ? esc(n.text) : f.rainChance != null ? f.rainChance + '% rain' : ''; }
  // The bell on the rain map: may the hub say so when rain is coming. (No words above the map: asked for on 29 December 2026.)
  function zapBell(said) {
    fetch('/api/weather/lightning').then(function (r) { return r.json(); }).then(function (j) {
      var el = $('zapBell'); if (!el) return; el.disabled = false; el.setAttribute('data-zapwatch', j.on ? '' : '1'); el.classList.toggle('off', !j.on); el.setAttribute('aria-label', 'Tell me when lightning is coming: ' + (j.on ? 'on' : 'off'));
      if (said === true) toast(j.on ? 'The hub tells you when lightning is coming' : 'No more lightning warnings');
    }, function () {});
  }
  function rainBell(said) {
    fetch('/api/weather/radar').then(function (r) { return r.json(); }).then(function (j) {
      var el = $('rainBell'); if (!el) return; el.disabled = false; el.setAttribute('data-rainwatch', j.on ? '' : '1'); el.classList.toggle('off', !j.on); el.setAttribute('aria-label', 'Tell me when rain is coming: ' + (j.on ? 'on' : 'off'));
      if (said === true) toast(j.on ? 'The hub tells you when rain is coming' : 'No more rain warnings');
    }, function () {});
  }
  // The card stays on the home page for a quarter of an hour (SHOWN), or until it's swiped away on this screen, and what it says is kept right by the hub. fresh: it was only just seen on the radar.
  var rainSays = null, rainEl = null, rainAt = 0, rainScene = {};
  // Its words, the minutes to go with a ring that fills as the rain gets nearer, and how the scene behind looks: on its way, here or gone.
  // Where it is, and how far it still has to come: that gets less with the minutes.
  function rainWay(c, n) {
    var t = c.text.split(', here ')[0], km = c.speed ? Math.round(c.speed * n / 60) : c.km; if (!km || c.km == null) return t;
    return c.near ? t + ', ' + km + ' km to go' : km + ' km ' + c.side;
  }
  function rainFill(c) {
    var n = c.soon ? (c.at ? Math.max(0, Math.ceil((c.at - Date.now()) / 60000)) : c.soon) : 0, ends = c.was === 'clearing', over = c.was === 'over' || ends, on = c.was === 'here', q = rainEl.querySelector('.nt-soon'), ic = over ? 'sun' : 'rain', box = rainEl.querySelector('.nt-ic'), near = Math.max(0.06, Math.min(1, 1 - n / 75));
    rainSays = c; // counts down by the minute (rainPlace)
    rainScene.mood = over ? 'over' : on ? 'here' : 'coming'; rainScene.near = near; rainScene.heavy = !over && !!c.heavy; rainScene.light = !!c.light;
    rainEl.querySelector('.nt-txt b').textContent = c.title; rainEl.querySelector('.nt-body').textContent = c.soon ? rainWay(c, n) : c.text;
    if (rainEl.rainIcon !== ic) { rainEl.rainIcon = ic; box.innerHTML = liveIcon(ic) || box.innerHTML; rainEl.classList.toggle('clear', over); }
    q.style.display = c.soon ? '' : 'none'; if (q.rainN === n + '|' + c.soon) return; q.rainN = n + '|' + c.soon; q.innerHTML = c.soon ? '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21.500"/><circle class="on" cx="24" cy="24" r="21.500" pathLength="100" style="stroke-dashoffset:' + (100 - near * 100).toFixed(0) + '"/></svg><b>' + (n > 90 ? '1+' : n || '<em>Soon</em>') + '</b>' + (n ? '<small>' + (n > 90 ? 'hour' : 'min') + '</small>' : '') : '';
  }
  // One card at a time, for a quarter of an hour or until it's swiped away ("whatever the latest one's up there is only for like 15 minutes, and then they get removed unless I swipe them", 2 January 2027). What is
  // news the hub says (since: core/radar.js, keep): what was up before doesn't come back by itself, the next news does ("the next one that pops up I want to pop up", 31 December 2026).
  var SHOWN = 15 * 60000;
  function rainSince(c) { return c.since || c.id || 0; }
  function rainTold() { try { var g = JSON.parse(localStorage.getItem('rainGone')); return g && g.id ? g : {}; } catch (e) { return {}; } }
  function rainGone(c) { try { localStorage.setItem('rainGone', JSON.stringify({ id: c.id, since: rainSince(c) })); } catch (e) {} }
  function rainHidden(c) { var g = rainTold(); return (g.id === c.id && rainSince(c) <= (g.since || 0)) || rainLate(c); }
  function rainLate(c) { return Date.now() + (state.skew || 0) - rainSince(c) >= SHOWN; }
  // Rain on an iron roof for a few seconds, when rain is really on its way: once for each spell (drops), on the tablet on the wall, as loud as the other pop-ups, and never at night or over the doorbell, a timer or Nova.
  var roof = null, roofOn = null, roofAsk = 0;
  function roofStop() { clearTimeout(roofAsk); if (roofOn) { try { roofOn.stop(); } catch (e) {} roofOn = null; } }
  function roofPlay(tries) {
    clearTimeout(roofAsk); if (!loud('message') || isNightTime() || !rainEl) return; if (doorbellOpen() || timerAlert || talking()) { if (tries < 12) roofAsk = setTimeout(function () { roofPlay(tries + 1); }, 5000); return; }
    var ctx = audio(); if (!ctx) return; roof = roof || fetch('/rain-on-roof.mp3').then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(function (b) { return new Promise(function (ok, no) { ctx.decodeAudioData(b, ok, no); }); });
    roof.then(function (b) {
      if (doorbellOpen() || timerAlert) return; var vol = loud('message'), l = volNow(); if (l && !l.held) { if (l.at) vol *= HubPlaying.boost(l); else volHold(3200, true); }
      if (window.HubVoice && HubVoice.muteFor) HubVoice.muteFor(3200); var s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; g.gain.value = 0.7 * vol; s.connect(g); g.connect(ctx.destination); s.onended = function () { if (roofOn === s) roofOn = null; }; roofStop(); roofOn = s; s.start();
    }).catch(function () { roof = null; });
  }
  function rainCard(c, fresh, had) { // had: it was there already when this screen came on
    if (!c) return;
    if (rainEl && rainEl.parentNode && !fresh) { rainFill(c); if (c.was === 'over') setTimeout(function () { if (rainEl && rainSays.was === 'over') rainEl.gone(); }, 60000); return; } // the sun comes out, and after a minute it goes
    if (rainHidden(c) || (c.was === 'over' && (had || rainTold().id !== c.id || c.title === 'It stayed dry'))) return;
    if (c.was === 'over') setTimeout(function () { if (rainEl && rainSays.was === 'over') rainEl.gone(); }, 60000); // (the one before has gone: this one shows for its minute)
    if (fresh && !isNightTime()) { wakeUp(); rainAt = Date.now(); } else rainAt = 0; // nobody wants waking for it
    var sound = !!c.drops && !!rainAt && (isWall() || onTablet());
    rainEl = noticeCard({ key: 'rain', stays: true, quiet: !rainAt || sound, icon: '<path d="M12 2.500c3.500 4.500 6 7.700 6 11a6 6 0 0 1-12 0c0-3.300 2.500-6.500 6-11z"/>', title: c.title, sub: c.bow ? 'Rain radar · Powered by Rainbow.ai' : 'Rain radar', text: c.text, scene: rainScene, more: '<span class="nt-soon"></span>',
      tap: function () { rainAt = 0; openWeatherDetail('maps'); rainPlace(); }, gone: function () { rainEl = null; rainGone(rainSays || c); } });
    rainFill(c); rainPlace(); if (sound) roofPlay(0);
  }
  // On the other pages it shows for half a minute, then waits on the home page.
  // With nothing heard from the hub for a quarter of an hour, nobody knows whether it's still so: then it's out of sight, until the hub is back.
  var hubQuiet = 0; function unheard() { return hubQuiet && Date.now() - hubQuiet > 15 * 60000; }
  function rainPlace() { if (rainEl && rainSays && !rainEl.leaving && rainLate(rainSays)) return rainEl.gone(); if (rainEl && rainSays && rainSays.at) rainFill(rainSays); if (rainEl) rainEl.style.display = !unheard() && (Date.now() - rainAt < 30000 || (state.page === 'home' && !state.openId && $('settings').classList.contains('hidden'))) ? '' : 'none'; }
  setInterval(rainPlace, 1000);
  // Lightning on its way here (core/lightning.js): a card of its own, above the one of the rain. It stays on the home page until it has passed or is swiped away; swiped away it only comes back when the lightning is close.
  var zapSays = null, zapEl = null, zapAt = 0, zapScene = {};
  function zapGone(c) { try { localStorage.setItem('zapGone', c.id + c.was); } catch (e) {} }
  function zapHidden(c) { var g = ''; try { g = localStorage.getItem('zapGone') || ''; } catch (e) {} return g === c.id + c.was || (g === c.id + 'close' && c.was !== 'over'); }
  function zapFill(c) {
    var n = c.at ? Math.max(0, Math.ceil((c.at - Date.now()) / 60000)) : 0, over = c.was === 'over', q = zapEl.querySelector('.nt-soon'), near = over ? 0 : c.was === 'close' ? 1 : Math.max(0.1, Math.min(0.9, 1 - (c.km || 30) / 60));
    zapSays = c; zapScene.mood = over ? 'over' : c.was; zapScene.near = near; zapEl.classList.toggle('clear', over);
    zapEl.querySelector('.nt-txt b').textContent = c.title; zapEl.querySelector('.nt-body').textContent = c.at ? c.text.split(', here ')[0] : c.text;
    q.style.display = c.at ? '' : 'none'; if (q.rainN === n) return; q.rainN = n; q.innerHTML = c.at ? '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21.500"/><circle class="on" cx="24" cy="24" r="21.500" pathLength="100" style="stroke-dashoffset:' + Math.min(100, n / 60 * 100).toFixed(0) + '"/></svg><b>' + (n || '<em>Soon</em>') + '</b>' + (n ? '<small>min</small>' : '') : '';
  }
  function zapCard(c, fresh, had) {
    if (!c) return; var bye = function () { setTimeout(function () { if (zapEl && zapSays.was === 'over') zapEl.gone(); }, 60000); };
    if (zapEl && zapEl.parentNode && !fresh) { zapFill(c); if (c.was === 'over') bye(); return; }
    if (zapHidden(c) || c.was === 'over') return;
    if (fresh && !isNightTime()) { wakeUp(); zapAt = Date.now(); } else zapAt = 0;
    zapEl = noticeCard({ key: 'storm', stays: true, quiet: !zapAt, icon: '<path d="M13 2 5 13.500h5.500L9 22l9-12.500h-5.500z"/>', title: c.title, sub: 'Live', text: c.text, scene: zapScene, more: '<span class="nt-soon"></span>',
      tap: function () { zapAt = 0; openWeatherDetail('maps', 'strikes'); zapPlace(); }, gone: function () { zapEl = null; zapGone(zapSays || c); } });
    zapFill(c); zapPlace();
  }
  function zapPlace() { if (!zapEl) return; if (zapSays && zapSays.at) zapFill(zapSays); zapEl.style.display = !unheard() && (Date.now() - zapAt < 30000 || (state.page === 'home' && !state.openId && $('settings').classList.contains('hidden'))) ? '' : 'none'; }
  setInterval(zapPlace, 1000);
  function zapLoad() { fetch('/api/weather/lightning').then(function (r) { return r.json(); }).then(function (j) { if (!j.card && zapEl) return zapEl.gone(); zapCard(j.card, false, true); }).catch(function () {}); }
  function rainLoad() { zapLoad(); fetch('/api/weather/radar').then(function (r) { return r.json(); }).then(function (j) { if (!j.card && rainEl) return rainEl.gone(); rainCard(j.card, false, true); }).catch(function () {}); }
  function openWeatherDetail(metric, map) {
    if (metric === 'today') metric = 'next'; // the weather with the few words about rain: whether it's coming, and how sure that is
    closeSheets();
    state.sheetMode = 'wx'; state.openId = '_'; state.wx = { metric: metric, points: null, map: map };
    $('sheet').className = 'sheet wx-full';
    renderWx();
    loadWx(); loadDays();
    liveTimer = setInterval(loadWx, 60000);
  }
  // The days before today. The hub gives what it has at once; while it is still asking Weather Underground for more, and when it couldn't be reached, it is asked again in a few seconds, and after that
  // along with the minute's readings (loadWx) until every day is whole. "It shows nothing for yesterday, make sure it's always there" (3 January 2027).
  var wxDaysAgain = null;
  function loadDays(tries) {
    var mine = state.wx, n = tries || 0, again = function () { if (n < 8) wxDaysAgain = setTimeout(function () { if (state.wx === mine && state.sheetMode === 'wx') loadDays(n + 1); }, 4000); }; clearTimeout(wxDaysAgain);
    fetch('/api/weather/days').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) {
      if (state.wx !== mine || state.sheetMode !== 'wx') return; var next = mine.daysOf && mine.daysOf !== j.today;
      mine.days = j.days || []; mine.daysOf = j.today; mine.stAt = 0; if (next && mine.back) { mine.past = null; return wxGo(mine.back); } // (midnight went by with the page open: yesterday is another day now)
      renderWx(); if (mine.days.some(function (d) { return d.asking; })) again();
    }, again);
  }
  // "21.2°, low 21.2°, top gust 0" was one single reading of Saturday (3 January 2027): a day of which a piece is still to come (part) never passes for all of it. Less than half of it isn't shown as the
  // day's figures at all; more than that is, and then it says so.
  function wxGood(d) { return !!d && (!d.part || d.share >= 0.5); }
  function wxTime(t) { var d = new Date(t); return d.getHours() + d.getMinutes() === 0 ? 'midnight' : hm(d); }
  function wxGap(d, name) { return !d || !d.gap ? '' : d.whole ? ' The station sent nothing from <b>' + wxTime(d.gap[0]) + '</b> to <b>' + wxTime(d.gap[1]) + '</b>.' : 'Only a part of ' + name + ' is in so far: nothing from <b>' + wxTime(d.gap[0]) + '</b> to <b>' + wxTime(d.gap[1]) + '</b> yet. The rest shows here by itself. '; }
  // Nothing of that day yet, in a few words: what is the matter, and that nobody has to do anything about it.
  function wxNoDay(name, d) { return d && d.whole ? 'The station has no readings for ' + name + '.' : 'No readings for ' + name + ' yet. The hub keeps asking for them, and they show here by themselves.'; }
  // The weather stations round home, beside the one here. And when the gauge here seems to miss rain that all the others have.
  function wxRound(n, me) {
    if (!n) return ''; var deg = function (v) { return v == null ? '–' : Math.round(v * 10) / 10 + '°C'; }, mm = function (v) { return v == null ? '–' : Math.round(v * 10) / 10 + ' mm'; };
    return '<p class="wx-round"><b>' + n.n + ' other weather stations within ' + Math.ceil(n.km) + ' km</b><br>Today: ' + mm(n.total) + ' of rain, yours ' + mm(me.total) + '. Now: ' + deg(n.temp) + ', yours ' + deg(me.temp) + '.' + (n.total >= 4 && me.total != null && me.total < n.total * 0.2 ? '<br>Your gauge has caught far less than theirs today. Leaves or a cobweb may be in it.' : '') + '</p>';
  }
  var nextRain = null; // what /api/weather/next said last
  function loadNext() {
    fetch('/api/weather/next').then(function (r) { return r.json(); }).then(function (j) { nextRain = j; if (state.sheetMode === 'wx' && state.wx.metric === 'next') renderWx(); }, function () {});
  }
  var wxRetry = null, wxCache = { points: null, hourly: null };
  function loadWx() {
    clearTimeout(wxRetry); if (state.wx.metric === 'next') loadNext();
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    fetch('/api/weather/history', ctl ? { signal: ctl.signal } : undefined).then(function (r) { return r.json(); }).then(function (j) {
      clearTimeout(to);
      if (state.sheetMode !== 'wx') return;
      state.wx.points = j.points || []; state.wx.hourly = j.hourly || null; state.wx.failed = false; state.wx.status = j.histStatus; wxCache.points = state.wx.points; wxCache.hourly = state.wx.hourly; state.wx.stAt = 0; renderWx();
      var w = state.wx; if (!w.days || (w.daysOf && w.daysOf !== j.day) || w.days.some(function (d) { return !d.whole; })) loadDays(); if (w.back && w.past && !w.past.whole) loadPast(w);
    }, function () {
      clearTimeout(to);
      if (state.sheetMode !== 'wx') return;
      if (!state.wx.points) { state.wx.failed = true; renderWx(); }
      wxRetry = setTimeout(loadWx, 4000);
    });
  }
  // The chart is drawn at the exact size it is shown, so lines and text are never stretched. About four hours fill the screen, and it swipes to the rest of the day ("the lines are
  // really compacted, could it be zoomed in a bit and then I can swipe", 28 December 2026): the wind, which goes up and down so much. The others, and the wind too if that is
  // picked, show the whole day at once. The scale stays put on the left. The bar is at now; a tap puts it at another time, and a finger slides it there.
  var WX_L = 46;
  function wxChart(box, pts, m, unit, day0, today, peak, whole) {
    var w = state.wx, H = Math.max(180, box.clientHeight), see = Math.max(200, box.clientWidth - WX_L), T = 34, B = 28, hour = 3600000, hours = whole ? 24 : see > 700 ? 4 : see > 480 ? 3 : 2;
    var t0 = day0.getTime(), t1 = new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + 1).getTime(), last = pts[pts.length - 1];
    if (whole) hours = (t1 - t0) / hour; else if (today) t1 = Math.min(t1, Math.max(last.t + hours * hour / 4, t0 + hours * hour)); // not a whole empty evening to swipe through
    var W = Math.round((t1 - t0) / hour * see / hours);
    var vals = pts.map(function (p) { return p[m.key]; }), min = m.zero ? 0 : Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (max === min) max = min + 1;
    if (m.zero) max *= 1.08; else { var pad = (max - min) * 0.1; min -= pad; max += pad; }
    function X(t) { return (t - t0) / (t1 - t0) * W; }
    function Y(v) { return T + (1 - (v - min) / (max - min)) * (H - T - B); }
    var g = '', ax = '', i;
    for (i = 0; i <= 4; i++) {
      var v = min + (max - min) * i / 4, y = Y(v).toFixed(1);
      g += '<line x1="0" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="wx-grid"/>'; ax += '<text x="' + (WX_L - 8) + '" y="' + (+y + 4) + '" text-anchor="end" class="wx-ax">' + (max - min < 6 ? Math.round(v * 10) / 10 : Math.round(v)) + '</text>';
    }
    for (i = 0; t0 + i * hour <= t1; i += whole ? (see > 700 ? 3 : 6) : 1) { var h = new Date(t0 + i * hour).getHours(), x = X(t0 + i * hour); g += '<text x="' + x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (!i ? 'start' : x > W - 20 ? 'end' : 'middle') + '" class="wx-ax">' + (whole && see < 480 ? (h % 12 || 12) + (h < 12 ? ' am' : ' pm') : h === 0 ? 'Midnight' : h === 12 ? 'Midday' : (h % 12) + (h < 12 ? ' am' : ' pm')) + '</text>'; }
    g += '<path d="' + pts.map(function (p, k) { return (k && p.t - pts[k - 1].t < 4500000 ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p[m.key]).toFixed(1); }).join('') + '" class="wx-line"/>';
    // Where the bar is: at the time that was tapped, else now, else (another day) at the most there was.
    var mp = w.pick != null ? pts.reduce(function (a, p) { return Math.abs(p.t - w.pick) < Math.abs(a.t - w.pick) ? p : a; }, pts[0]) : today ? last : peak || last, mx = X(mp.t);
    // Swiped to: stays there. Otherwise the bar is in sight, now with the last hours before it.
    var left = Math.max(0, Math.min(W - see, w.view != null ? X(w.view) : today ? mx - see * 0.75 : mx - see / 2)), at = mx - left, my = Y(mp[m.key]);
    box.innerHTML = '<svg class="wx-scale" width="' + WX_L + '" height="' + H + '">' + ax + '</svg><div class="wx-swipe"><div class="wx-in' + (whole ? ' whole' : '') + '" style="width:' + W + 'px;height:' + H + 'px"><svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="wx-chart">' + g +
      '<line y1="' + (T - 8) + '" y2="' + (H - B) + '" class="wx-peakline"/><circle r="7" class="wx-peakdot"/><text y="' + (T - 14) + '" class="wx-peaktxt"></text></svg><i class="wx-grab"></i></div></div>' +
      '<button class="wx-now' + (today && (w.pick != null || (w.view != null && !whole)) ? '' : ' hidden') + '" data-wxnow>Now</button>';
    var sw = box.querySelector('.wx-swipe'), put = sw.scrollLeft = Math.round(left); w.span = { t0: t0, t1: t1 };
    wxLine(mp, mx, my, at);
    // The bar, its dot and what it says: at a reading, and under a finger anywhere between two of them.
    function wxLine(p, x, y, seen) {
      var q = function (c) { return box.querySelector(c); }, l = q('.wx-peakline'), d = q('.wx-peakdot'), s = q('.wx-peaktxt'); l.setAttribute('x1', x); l.setAttribute('x2', x); d.setAttribute('cx', x); d.setAttribute('cy', y);
      s.setAttribute('x', x); s.setAttribute('text-anchor', seen > see - 100 && seen <= see ? 'end' : seen >= 0 && seen < 100 ? 'start' : 'middle'); s.textContent = r1(p[m.key]) + ' ' + unit + (today && p === last ? ' now, ' : ' at ') + hm(new Date(p.t)); q('.wx-grab').style.left = x + 'px';
    }
    sw.addEventListener('scroll', function () {
      if (Math.abs(sw.scrollLeft - put) < 2) return; put = -9; // (that was this page itself)
      w.view = t0 + sw.scrollLeft / W * (t1 - t0); w.swiped = Date.now(); if (today) box.querySelector('.wx-now').className = 'wx-now';
    });
    // "I need to be able to swipe the red thing over" (3 January 2027): the bar goes along with a finger that slides sideways, from anywhere on a chart that shows the whole day, and from on or right beside the
    // bar on one that swipes (there the chart comes along at the edges). Only the bar moves; the page isn't drawn again until the finger lets go (w.held). Up and down still scrolls the page (touch-action).
    var body = sw.firstChild, drag = null, frame = 0;
    function follow() {
      frame = 0; if (!drag || !drag.on) return; var px = Math.max(0, Math.min(see, drag.x - sw.getBoundingClientRect().left)), push = whole ? 0 : px < 40 ? px - 40 : px > see - 40 ? px - see + 40 : 0, was = sw.scrollLeft;
      if (push) sw.scrollLeft += push / 3; var x = Math.max(X(pts[0].t), Math.min(X(last.t), sw.scrollLeft + px)), t = t0 + x / W * (t1 - t0), i = 1; while (i < pts.length - 1 && pts[i].t < t) i++;
      var a = pts[i - 1], b = pts[i], p = drag.p = t - a.t < b.t - t ? a : b, k = (t - a.t) / (b.t - a.t || 1); if (b.t - a.t > 4500000) { x = X(p.t); k = p === b ? 1 : 0; } // (nothing was sent in between)
      wxLine(p, x, Y(a[m.key]) + (Y(b[m.key]) - Y(a[m.key])) * k, x - sw.scrollLeft); if (push && sw.scrollLeft !== was) frame = requestAnimationFrame(follow);
    }
    body.addEventListener('pointerdown', function (e) { if (!e.button && !drag && (whole || e.target.className === 'wx-grab')) drag = { id: e.pointerId, from: e.clientX, x: e.clientX, on: false, p: mp }; });
    body.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return; if (!drag.on) { if (Math.abs(e.clientX - drag.from) < 5) return; drag.on = w.held = true; try { body.setPointerCapture(e.pointerId); } catch (x) {} }
      drag.x = e.clientX; if (!frame) frame = requestAnimationFrame(follow);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) {
      body.addEventListener(n, function (e) {
        if (!drag || e.pointerId !== drag.id || (n === 'lostpointercapture' && e.target !== body)) return; if (drag.on && frame) { cancelAnimationFrame(frame); follow(); cancelAnimationFrame(frame); } var d = drag; drag = null; if (!d.on) return;
        w.held = false; w.dragged = Date.now(); w.swiped = 0; w.pick = today && d.p === last ? null : d.p.t; w.view = w.pick == null ? null : t0 + sw.scrollLeft / W * (t1 - t0); if (state.wx === w && state.sheetMode === 'wx') renderWx();
      });
    });
  }
  function sunTimes(lat, lon) {
    if (lat == null || lon == null) return null;
    var rad = Math.PI / 180, now = new Date(), start = new Date(now.getFullYear(), 0, 0), n = Math.floor((now - start) / 86400000);
    var res = {};
    [['rise', 90.833, -1], ['set', 90.833, 1]].forEach(function (k) {
      var lh = lon / 15, t = n + ((k[2] < 0 ? 6 : 18) - lh) / 24, M = 0.9856 * t - 3.289;
      var L = M + 1.916 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 282.634; L = (L % 360 + 360) % 360;
      var RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad; RA = (RA % 360 + 360) % 360;
      RA += Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90; RA /= 15;
      var sd = 0.39782 * Math.sin(L * rad), cd = Math.cos(Math.asin(sd));
      var ch = (Math.cos(k[1] * rad) - sd * Math.sin(lat * rad)) / (cd * Math.cos(lat * rad));
      if (ch > 1 || ch < -1) return;
      var H = (k[2] < 0 ? 360 - Math.acos(ch) / rad : Math.acos(ch) / rad) / 15;
      var T = H + RA - 0.06571 * t - 6.622, UT = ((T - lh) % 24 + 24) % 24;
      var base = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) + UT * 3600000;
      for (var sh = -1; sh <= 1; sh++) { var cand = new Date(base + sh * 86400000); if (cand.getDate() === now.getDate() && cand.getMonth() === now.getMonth()) { res[k[2] < 0 ? 'rise' : 'set'] = cand; break; } }
    });
    return res.rise && res.set ? res : null;
  }
  // Sun over the horizon: sky that follows the time of day, hills, and the sun on its arc (it glides to its place the first time the tile appears).
  function sunBox(sun, now, wd) {
    if (!sun) return '<div class="st-box st-half"><span class="st-l">SUN</span><div class="st-sub">–</div></div>';
    if (sun.set <= sun.rise) sun = { rise: sun.rise, set: new Date(sun.set.getTime() + 86400000) };
    var span = sun.set - sun.rise, f = (now - sun.rise) / span, up = f >= 0 && f <= 1;
    var fc = Math.max(0, Math.min(1, f)), ang = fc * Math.PI;
    var sx = 10 + fc * 140, sy = 78 - Math.sin(ang) * 62;
    if (!up) sy = 84;
    var sky = !up ? ['#0a0f2e', '#1b2150'] : (f < 0.08 || f > 0.92) ? ['#3d3a7a', '#f2994a'] : (f < 0.2 || f > 0.8) ? ['#3a79c9', '#f7c978'] : ['#2f7fe0', '#8cc8ff'];
    var mins = Math.round(span / 60000), left = up ? Math.round((sun.set - now) / 60000) : null;
    var sub = up ? 'Sunset in ' + Math.floor(left / 60) + 'h ' + (left % 60) + 'm' : (now < sun.rise ? 'Sunrise in ' + Math.floor((sun.rise - now) / 3600000) + 'h ' + Math.round(((sun.rise - now) % 3600000) / 60000) + 'm' : 'Sun is down');
    var go = state.wx && !state.wx.sunShown; if (state.wx) state.wx.sunShown = true;
    var dur = (fc * 3).toFixed(1);
    return '<div class="st-box st-half st-full" data-sky="sun"><svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" class="st-sunsvg"><defs><linearGradient id="skg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + sky[0] + '"/><stop offset="1" stop-color="' + sky[1] + '"/></linearGradient>' +
      '<radialGradient id="sung"><stop offset="0" stop-color="#fff6c8"/><stop offset=".45" stop-color="#ffd24a"/><stop offset="1" stop-color="#ff9a1f"/></radialGradient></defs>' +
      '<rect x="0" y="0" width="160" height="90" fill="url(#skg)"/>' +
      '<path d="M10 78 Q80 -46 150 78" class="st-sunpath"/>' +
      (up ? '<circle cx="' + sx.toFixed(1) + '" cy="' + sy.toFixed(1) + '" r="13" fill="#ffd24a" opacity=".28"/>' : '') +
      '<g class="st-sunmove' + (go && up ? ' go' : '') + '" style="' + (go && up ? 'animation-duration:' + dur + 's;' : '') + '"><circle cx="' + sx.toFixed(1) + '" cy="' + sy.toFixed(1) + '" r="8" fill="url(#sung)"/></g>' +
      '<path d="M0 90 V74 Q20 66 40 73 T80 72 T120 70 T160 74 V90 Z" fill="#0c1a22"/><path d="M0 90 V80 Q30 74 60 79 T120 78 T160 80 V90 Z" fill="#06100f"/></svg>' +
      '<span class="st-l">SUN</span><div class="st-cap"><div class="st-sub"><span class="st-nw">↑ ' + hm(sun.rise) + '</span> &nbsp; <span class="st-nw">↓ ' + hm(sun.set) + '</span></div><div class="st-sub">' + sub + '</div><div class="st-sub">' + Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm of daylight</div></div></div>';
  }
  // Moon: real surface photo, shaded to today's phase (computed from the date), tipped over in the southern hemisphere.
  function moonInfo(now) {
    var syn = 29.530588853, age = (((now.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000) % syn + syn) % syn, p = age / syn;
    var illum = (1 - Math.cos(2 * Math.PI * p)) / 2;
    var names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
    var name = names[Math.floor((p * 8 + 0.5)) % 8];
    return { age: age, p: p, illum: illum, name: name, toFull: ((0.5 - p + 1) % 1) * syn, toNew: ((1 - p) % 1) * syn };
  }
  function moonBox(now, wd) {
    var m = moonInfo(now), R = 50, waxing = m.p < 0.5, pp = waxing ? m.p : 1 - m.p;
    var k = Math.cos(2 * Math.PI * pp), rx = Math.abs(k) * R;
    var shadow = 'M50 0 A50 50 0 0 0 50 100 A' + rx.toFixed(2) + ' 50 0 0 ' + (k > 0 ? 0 : 1) + ' 50 0 Z';
    var flipN = wd.lat != null && wd.lat < 0 ? 180 : 0;
    var rot = (waxing ? 0 : 180) + 0; // waning: lit side on the left
    var d = function (x) { return Math.round(x); };
    return '<div class="st-box st-half st-full st-moonbox" data-sky="moon"><span class="st-l">MOON</span><div class="st-moonwrap" style="transform:rotate(' + flipN + 'deg)"><div class="st-moon"><i class="st-moonimg"></i>' +
      '<svg viewBox="0 0 100 100" class="st-moonshade"><path d="' + shadow + '" transform="' + (waxing ? '' : 'translate(100 0) scale(-1 1)') + '"/></svg></div></div>' +
      '<div class="st-cap"><div class="st-sub"><b class="st-mname">' + m.name + '</b> · <span class="st-nw">' + Math.round(m.illum * 100) + '% lit</span></div><div class="st-sub"><span class="st-nw">Full in ' + d(m.toFull) + ' days</span> · <span class="st-nw">New in ' + d(m.toNew) + ' days</span></div></div></div>';
  }
  // Today's strongest gust as the hub knows it this moment: the day's readings (loadWx) are up to a minute behind, and can lack a gust that the console sent here itself.
  function topGust(wd) { return wd.gustTop != null && wd.gustTopAt && new Date(wd.gustTopAt).toDateString() === new Date().toDateString() ? { t: wd.gustTopAt, gust: wd.gustTop } : null; }
  // Part of today's readings didn't come (weather.missing in core/weather.js): then the strongest gust is the strongest the hub happened to see, and it says so.
  function gustMore(wd) { return wd.missing ? 'It may have been stronger, because ' + (new Date(wd.missing).getHours() + new Date(wd.missing).getMinutes() ? 'today\'s full readings stopped coming at ' + hm(new Date(wd.missing)) : 'today\'s full readings aren\'t coming') + '.' : ''; }
  // Full station view, laid out like the Holman console.
  function renderStation(h, wd, u, units) {
    var f = wd.forecast || {}, ic = f.icon === 'clear' && f.night ? 'night' : f.icon || 'partly';
    var pts = (state.wx.points || []);
    if (!pts.some(function (p) { return p.temp != null; }) && wd.temp != null && !wd.backup && Date.now() - new Date(wd.at).getTime() < 900000) pts = pts.concat([{ t: Date.now(), temp: wd.temp, wind: wd.wind }]); // the first minutes of a day: what it is now
    function ext(k, hi) { var v = null; pts.forEach(function (p) { if (p[k] != null && (v == null || (hi ? p[k] > v : p[k] < v))) v = p[k]; }); return v; }
    var peakG = ext('gust', true), hiT = ext('temp', true), loT = ext('temp', false);
    var sun = sunTimes(wd.lat, wd.lon), now = new Date();
    var pu = units === 'e' ? 'inHg' : 'hPa';
    function box(label, body, cls) { return '<div class="st-box ' + (cls || '') + '"><span class="st-l">' + label + '</span>' + body + '</div>'; }
    var hum = wd.humidity != null ? Math.round(wd.humidity) : null;
    var sunPct = 0;
    if (sun) sunPct = Math.max(0, Math.min(1, (now - sun.rise) / (sun.set - sun.rise)));
    var sx = 10 + sunPct * 100, sy = 60 - Math.sin(sunPct * Math.PI) * 50;
    var tNow = wd.temp != null ? wd.temp : 0;
    var heat = tNow < 8 ? 'cold' : tNow < 18 ? 'cool' : tNow < 27 ? 'mild' : 'hot';
    var skyCls = f.icon === 'rain' || f.icon === 'storm' ? 'rain' : f.icon === 'snow' ? 'snow' : f.night ? 'night' : f.icon === 'cloud' || f.icon === 'fog' ? 'cloud' : 'clear';
    var drops = '';
    if (skyCls === 'rain' || (wd.rainRate && wd.rainRate > 0)) for (var di = 0; di < 26; di++) drops += '<i style="left:' + (di * 4 + (di * 7) % 5) + '%;animation-delay:-' + ((di * 37) % 100) / 50 + 's;animation-duration:' + (0.7 + (di % 5) * 0.12) + 's"></i>';
    // Pressure trend over the last 3 hours, average wind and rain so far, for the extra info tiles.
    var pT = null, nowT = Date.now();
    pts.forEach(function (p) { if (p.press != null && Math.abs(p.t - (nowT - 3 * 3600000)) < 40 * 60000 && (pT == null || Math.abs(p.t - (nowT - 3 * 3600000)) < Math.abs(pT.t - (nowT - 3 * 3600000)))) pT = p; });
    var pLast = null; pts.forEach(function (p) { if (p.press != null) pLast = p; });
    var pTrend = '';
    if (pT && pLast && wd.pressure != null) { var dp = wd.pressure - pT.press, lim = units === 'e' ? 0.03 : 1; pTrend = dp > lim ? '↑ Rising' : dp < -lim ? '↓ Falling' : '→ Steady'; }
    var wsum = 0, wn = 0, tsum = 0, tn = 0, gustAt = null, hiAt = null, loAt = null;
    pts.forEach(function (p) { if (p.wind != null) { wsum += p.wind; wn++; } if (p.temp != null) { tsum += p.temp; tn++; if (p.temp === hiT) hiAt = p.t; if (p.temp === loT) loAt = p.t; } if (p.gust != null && p.gust === peakG) gustAt = p.t; });
    var tg = topGust(wd); if (tg && !(peakG >= tg.gust)) { peakG = tg.gust; gustAt = tg.t; }
    // The days before (asked for when the weather opens): yesterday, and the week's rain and strongest gust.
    var past = state.wx.days || [], yest = past[0], yt = wxGood(yest) && yest.top.temp, weekRain = null, weekGust = peakG, lack = past.filter(function (d) { return d.part; });
    var still = !lack.length ? '' : lack.length > 1 ? lack.length + ' days not all in yet' : (lack[0] === yest ? 'yesterday' : new Date(+lack[0].day.slice(0, 4), lack[0].day.slice(4, 6) - 1, +lack[0].day.slice(6)).toLocaleDateString([], { weekday: 'long' })) + ' not all in yet';
    if (past.length) {
      weekRain = wd.rainToday || 0;
      past.forEach(function (d) { if (d.top.rain) weekRain += d.top.rain.v; if (d.top.gust && (weekGust == null || d.top.gust.v > weekGust)) weekGust = d.top.gust.v; });
    }
    function stat(label, value, unit, note) { return '<div><em>' + label + '</em><b>' + value + (value === '–' || !unit ? '' : '<small>' + esc(unit) + '</small>') + '</b><span>' + (note || '&nbsp;') + '</span></div>'; }
    function num(v) { return v != null ? r1(v) : '–'; }
    function at(t) { return t ? 'at ' + hm(new Date(t)) : ''; }
    var more = '<div class="st-box st-more"><span class="st-l">TODAY AND THIS WEEK</span>' +
      stat('WARMEST TODAY', num(hiT), '°', at(hiAt)) + stat('COOLEST TODAY', num(loT), '°', at(loAt)) +
      stat('AVERAGE TODAY', tn ? r1(tsum / tn) : '–', '°') + stat('RAIN CHANCE', f.rainChance != null ? f.rainChance : '–', '%') +
      stat('YESTERDAY', yt ? r1(yt.v) + '°' : !yest || yest.asking ? '…' : '–', '', yt ? 'low ' + r1(yest.low.temp.v) + '°' + (yest.part ? ', not all in yet' : '') : !yest || yest.asking ? 'loading' : yest.whole ? 'no readings' : 'not all in yet') +
      stat('RAIN, 7 DAYS', num(weekRain) + (still && weekRain != null ? '+' : ''), u.rain || '', still) + stat('TOP GUST, 7 DAYS', num(weekGust) + (still && weekGust != null ? '+' : ''), u.wind || '', still) +
      stat('AVERAGE WIND', wn ? r1(wsum / wn) : '–', u.wind || '') + '</div>';
    function pic(k, night) { return WICON[night && k === 'clear' ? 'night' : night && k === 'partly' ? 'nightpartly' : k] || WICON.cloud; }
    var days = (f.days || []).slice(0, 5).map(function (d, i) {
      var p = d.parts && d.parts.every(Boolean) ? '<u>' + ['Morn', 'Aft', 'Eve'].map(function (n, x) { return '<s><i>' + pic(d.parts[x], x === 2) + '</i>' + n + '</s>'; }).join('') + '</u>' : '<i>' + pic(d.icon) + '</i>';
      return '<div class="st-day"><b>' + (i === 0 ? 'Today' : esc(d.name || '')) + '</b>' + p + '<span>' + (d.high != null ? Math.round(d.high) : '–') + '° <em>' + (d.low != null ? Math.round(d.low) : '–') + '°</em></span></div>';
    }).join('');
    var strip = '<div class="st-strip"><div class="st-days">' + days + '</div></div>';
    var g = '<div class="st-sky"><div class="st-rain">' + drops + '</div></div>' +
      '<div class="st-grid">' +
      '<div class="st-box st-hero ' + heat + '" data-wx="temp"><span class="st-l">OUTSIDE</span>' +
        '<div class="st-hero-top"><div class="st-ficon">' + (WICON[ic] || WICON.cloud) + '</div><div class="st-big xl">' + r1(wd.temp) + '<small>' + esc(u.temp || '°') + '</small></div></div>' +
        '<div class="st-fcast">' + esc(f.text || '') + (f.rainChance != null ? ' · ' + f.rainChance + '% chance of rain' : '') + '</div>' +
        '<div class="st-hl"><span><em>HIGH</em>' + (hiT != null ? r1(hiT) : (f.high != null ? Math.round(f.high) : '–')) + '°</span><span><em>LOW</em>' + (loT != null ? r1(loT) : (f.low != null ? Math.round(f.low) : '–')) + '°</span><span><em>FEELS</em>' + r1(wd.feelsLike != null ? wd.feelsLike : wd.temp) + '°</span></div></div>' +
      box('WIND', windDial(wd, u) + '<div class="st-sub">' + (wd.windDir != null ? COMPASS[Math.round(wd.windDir / 45) % 8] + ' · ' + Math.round(wd.windDir) + '°' : '') + (peakG != null ? ' · top gust today ' + r1(peakG) + (wd.missing ? '+ ' : ' ') + esc(u.wind || '') : '') + '</div>', 'st-wind') +
      box('HUMIDITY', '<div class="st-big sm blue">' + (hum != null ? hum : '–') + '<small>%</small></div><div class="st-bar"><b style="width:' + (hum || 0) + '%"></b></div><div class="st-sub">' + (wd.dewPoint != null ? 'Dew point ' + r1(wd.dewPoint) + '°' : '') + '</div>', '') +
      box('TOP GUST', '<div class="st-big sm teal">' + num(peakG) + (wd.missing ? '+' : '') + '<small>' + esc(u.wind || '') + '</small></div><div class="st-sub">' + (gustAt ? 'Today ' + at(gustAt) : 'Today') + '</div><div class="st-sub">' + (wd.missing ? 'Maybe stronger' : wxGood(yest) && yest.top.gust ? 'Yesterday ' + r1(yest.top.gust.v) + (yest.part ? '+' : '') : '') + '</div>', '') +
      box('PRESSURE', '<div class="st-big sm">' + r1(wd.pressure) + '<small>' + pu + '</small></div><div class="st-sub">' + pTrend + '</div>', 'st-press') +
      box('RAIN TODAY', '<div class="st-big sm blue">' + r1(wd.rainToday) + '<small>' + esc(u.rain || '') + '</small></div><div class="st-sub">' + (wd.rainRate ? 'Raining now: ' + r1(wd.rainRate) + ' ' + esc(u.rain || '') + '/h' : state.rainNext && state.rainNext.text && Date.now() - state.rainNext.at < 20 * 60000 ? esc(state.rainNext.text) : 'Dry now') + '</div>', '') +
      more + '<div class="st-sunmoon">' + sunBox(sun, now, wd) + moonBox(now, wd) + '</div>' + strip +
      '</div>';
    return h + g + '<div class="st-note">' + (wd.live ? '● Live from the console' : wd.backup ? 'For your area: your station isn\'t answering' : 'From Weather Underground, looked at every ' + (wd.every > 1 ? wd.every + ' minutes now, and more often when it\'s windy' : 'minute while it\'s windy') + ' (the console is not being read; see Settings → More → Connections)') + '. ' + (wd.missing ? 'Top gust: ' + gustMore(wd).replace('It', 'it') + ' ' : '') + 'Tap a tab above for today\'s chart.</div>';
  }
  function renderWx() {
    if (state.wx.held && $('wxPlot')) return; // a finger has hold of the bar on the chart: drawn again when it lets go
    // Not under a finger that is swiping the chart: once it stands still.
    if (state.wx.swiped && Date.now() - state.wx.swiped < 1500 && $('wxPlot')) { clearTimeout(state.wx.later); state.wx.later = setTimeout(function () { if (state.sheetMode === 'wx') renderWx(); }, 1600); return; }
    var w = state.wx, wd = (state.weather && state.weather.data) || {}, u = wd.units || {}, units = (state.weatherSettings || {}).units || 'm';
    var m = WX[w.metric] || WX.temp, unit = m.unit(u, units);
    var skyc = 'sheet wx-full sky-' + skyKind(wd); if ($('sheet').className !== skyc) $('sheet').className = skyc;
    var tabs = ['station', 'next', 'temp', 'gust', 'wind', 'rain', 'hum', 'press', 'maps'];
    var h = '<h2>Weather</h2><div class="sub">' + esc(wd.station || 'Your station') + ' · ' + new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) + ((wd.forecast || {}).picturesFrom ? ' · forecast pictures: ' + esc(wd.forecast.picturesFrom) : '') + '</div>' +
      '<div class="wx-tabs">' + tabs.map(function (k) { var kk = k === w.metric || (w.metric === 'rate' && k === 'rain'); return '<button data-wxm="' + k + '" class="' + (kk ? 'sel' : '') + '">' + esc(k === 'maps' ? 'Live maps' : k === 'next' ? 'Next rain' : WX[k].label) + '</button>'; }).join('') + '</div>';
    if (w.metric === 'maps') {
      // The rain and the wind are the hub's own map (rainmap.js). Only built anew when the other map is picked: it would start over.
      var over = w.map === 'wind' || w.map === 'strikes' ? w.map : 'radar';
      var maps = h + '<div class="wx-maps"><button data-wxmap="radar" class="' + (over === 'radar' ? 'sel' : '') + '">Rain</button><button data-wxmap="strikes" class="' + (over === 'strikes' ? 'sel' : '') + '">Lightning</button><button data-wxmap="wind" class="' + (over === 'wind' ? 'sel' : '') + '">Wind</button></div>' +
        (over === 'radar' ? '<div class="wx-map rm"></div>' : over === 'strikes' ? // Blitzortung.org's live map, the way it gives it to other pages to show (map.blitzortung.org/mapexample.html). Its rules: not for warnings, so the hub never tells anything from it.
          '<div class="wx-map rm"><iframe title="Live lightning map" referrerpolicy="strict-origin-when-cross-origin" src="https://map.blitzortung.org/index.php?interactive=1&NavigationControl=1&FullScreenControl=0&Cookies=0&InfoDiv=0&MenuButtonDiv=0&ScaleControl=0&Advertisment=0&LightningCheckboxChecked=1&CirclesCheckboxChecked=1&MapStyle=0#' + (window.innerWidth < 700 ? '3.9' : '4.5') + '/-40.9/173.5"></iframe><div class="rm-z zap"><button id="zapBell" data-zapwatch="" aria-label="Tell me when lightning is coming"><svg viewBox="0 0 24 24"><path d="M12 22a2.300 2.300 0 0 0 2.300-2.300H9.700A2.300 2.300 0 0 0 12 22zm6.800-6.300V11a6.800 6.800 0 0 0-5.400-6.700v-.6a1.400 1.400 0 0 0-2.800 0v.6A6.800 6.800 0 0 0 5.200 11v4.700l-1.700 1.700v.9h17v-.9z"/></svg></button></div></div>' : '<div class="wx-map rm"></div>');
      if (maps !== w.lastHtml || !$('sheetBody').querySelector('.wx-map')) { w.lastHtml = maps; $('sheetBody').innerHTML = maps; if (over === 'strikes') zapBell(); else { var mb = $('sheetBody').querySelector('.rm'); HubRain.mount(mb, wd, over, over === 'wind' && function () { // no wind to be had: Windy's map, which was here before
        mb.innerHTML = '<iframe class="wx-map" style="height:100%" title="Live wind map" src="https://embed.windy.com/embed2.html?lat=-37.69&lon=176.17&zoom=8&level=surface&overlay=wind&product=ecmwf&metricWind=km%2Fh&metricTemp=%C2%B0C&metricRain=mm&message=true&calendar=now&type=map&location=coordinates"></iframe>'; }); if (over === 'radar') rainBell(); } }
      return;
    }
    if (w.metric === 'next') {
      var nx = h + (nextRain && Math.abs(Date.now() - nextRain.at) < 30 * 60000 ? HubNextRain.html(nextRain, w.hour, function (k) { return WICON[k]; }) : '<div class="empty-hint">Loading…</div>');
      if (nx !== w.lastHtml) { w.lastHtml = nx; $('sheetBody').innerHTML = nx; } return;
    }
    if (w.metric === 'station') {
      if (w.stAt && Date.now() - w.stAt < 25000) return; // live readings arrive every few seconds: don't rebuild (and flash) the page each time
      var html = renderStation(h, wd, u, units); w.stAt = Date.now();
      if (html !== w.lastHtml) { w.lastHtml = html; $('sheetBody').innerHTML = html; }
      return;
    }
    var now = new Date(), day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (w.back || 0)), back = w.back || 0;
    var dayName = function (i) { return i === 0 ? 'Today' : i === 1 ? 'Yesterday' : new Date(now.getFullYear(), now.getMonth(), now.getDate() - i).toLocaleDateString([], { weekday: 'long' }); };
    var wind = m.key === 'gust' || m.key === 'wind', has = function (p) { return p[m.key] != null; };
    var todays = (w.points || []).filter(has);
    if (w.points) { // what the station says right now, at the time it is now
      var WK = { temp: 'temp', gust: 'gust', wind: 'wind', rain: 'rainToday', rate: 'rainRate', hum: 'humidity', press: 'pressure', uv: 'uv', solar: 'solar' }, nowV = wd[WK[m.key]], fresh = !wd.at || Date.now() - new Date(wd.at).getTime() < 900000;
      if (nowV != null && (fresh || !todays.length)) { var np = { t: Date.now() }; np[m.key] = nowV; todays = todays.filter(function (p) { return p.t < np.t; }).concat([np]); }
      var tg = m.key === 'gust' && topGust(wd); if (tg && !todays.some(function (p) { return p.gust >= tg.gust; })) todays = todays.concat([tg]).sort(function (a, b) { return a.t - b.t; });
    }
    var best = function (list, hi) { return list.reduce(function (a, p) { return !a || (hi ? p[m.key] > a[m.key] : p[m.key] < a[m.key]) ? p : a; }, null); };
    // A button for each of the last seven days, with that day's highest reading and when it was.
    h += '<div class="wx-days">' + [0, 1, 2, 3, 4, 5, 6].map(function (i) {
      var d = (w.days || [])[i - 1], hi = null, lo = null;
      if (!i) { var a = best(todays, true), z = best(todays, false); if (a) { hi = { v: a[m.key], t: a.t }; lo = { v: z[m.key], t: z.t }; } } else if (wxGood(d)) { hi = d.top[m.key]; lo = d.low[m.key]; }
      var big = hi ? (m.lo ? r1(hi.v) + ' <i>/ ' + r1(lo.v) + '</i>' : r1(hi.v) + (unit ? ' <i>' + esc(unit) + '</i>' : '')) : i && (!d || d.asking) ? '…' : '–';
      return '<button data-wxback="' + i + '" class="' + (i === back ? 'sel' : '') + '"><span>' + dayName(i) + '</span><b>' + big + '</b><small>' + (!hi ? i && d && !d.asking ? d.whole ? 'no readings' : 'not all in yet' : '' : i && d.part ? 'not all in yet' : m.mode === 'last' ? 'total' : m.lo ? 'high / low' : 'at ' + hm(new Date(hi.t))) + '</small></button>';
    }).join('') + '</div>';
    var pts = back ? w.past && w.past.back === back && w.past.points && w.past.points.filter(has) : w.points && todays;
    var show = function (body) { var all = h + body; if (all !== w.lastHtml || !$('wxPlot')) { w.lastHtml = all; $('sheetBody').innerHTML = all; } };
    if (!pts) return show('<div class="empty-hint">' + ((back ? w.past && w.past.failed : w.failed) ? 'The hub can\'t be reached just now. This tries again by itself.' : 'Loading…') + '</div>');
    if (!pts.length) return show('<div class="empty-hint">' + (back ? w.past.asking ? 'Loading…' : wxNoDay(back === 1 ? 'yesterday' : dayName(back), w.past) : 'No readings for today yet. They fill in as the station reports' + (w.status && w.status !== 200 ? ' (Weather Underground history said ' + w.status + ')' : '') + '.') + '</div>');
    var peak = best(pts, true), low = best(pts, false), cur = pts[pts.length - 1], on = back === 0 ? 'today' : back === 1 ? 'yesterday' : 'on ' + dayName(back), says;
    var val = function (p) { return '<b>' + r1(p[m.key]) + ' ' + esc(unit) + '</b>'; }, when = function (p) { return ' at <b>' + hm(new Date(p.t)) + '</b>'; };
    if (m.key === 'gust') says = 'Strongest gust ' + on + ': ' + val(peak) + when(peak) + '.';
    else if (m.mode === 'last') { var rp = pts.reduce(function (a, p) { return (p.rate || 0) > (a.rate || 0) ? p : a; }, pts[0]); says = (peak[m.key] ? 'Rain ' + on + ': ' + val(peak) + (rp.rate ? ', heaviest' + when(rp) + ' (' + r1(rp.rate) + ' ' + esc(unit) + ' an hour)' : '') : 'No rain ' + on) + '.'; }
    else says = 'Highest ' + on + ': ' + val(peak) + when(peak) + (m.lo ? '. Lowest: ' + val(low) + when(low) : '') + '.';
    if (back) { var wp = w.past, gone = wxGap(wp, back === 1 ? 'yesterday' : dayName(back)); says = !wp.part ? says + gone : wp.share < 0.5 ? gone : gone + says.replace(/^(Strongest gust|Rain|No rain|Highest)/, function (x) { return x + ' so far'; }).replace(' ' + on, ''); }
    if (!back && m.mode !== 'last') says += ' Now: ' + val(cur) + '.';
    if (!back && m.key === 'gust' && wd.missing) says += ' ' + gustMore(wd);
    var fh = back ? [] : (w.hourly || []).filter(function (p) { return p[m.key] != null && p.t > Date.now(); });
    if (fh.length && (m.key === 'temp' || wind)) { var fp = best(fh, true); says += ' Still to come: up to ' + val(fp) + ' around <b>' + hm(new Date(fp.t)) + '</b>.'; }
    var whole = !wind || w.whole;
    show('<div class="wx-says">' + says + '</div>' + (wind ? '<div class="wx-maps wx-views"><button data-wxwhole="" class="' + (whole ? '' : 'sel') + '">Close up</button><button data-wxwhole="1" class="' + (whole ? 'sel' : '') + '">Whole day</button></div>' : '') +
      '<div id="wxPlot" class="wx-plot"></div><div class="wx-tip">' + (whole ? 'Slide your finger over the chart to see any time.' : 'Swipe to go back in time. Slide the line, or tap, to see another time.') + '</div>' + (m.key === 'rain' && !back ? '<button class="btn wx-why" data-rainwhy="">What the rain card said</button>' + (w.why || '') : ''));
    var el = $('wxPlot');
    if (pts.length < 2) el.innerHTML = '<div class="empty-hint">The chart fills in as the station reports through the day.</div>';
    else wxChart(el, pts, m, unit, day0, !back, m.mode === 'last' ? null : peak, whole);
  }
  function wxGo(back) { // look at another day
    var w = state.wx; w.back = back; w.pick = w.view = null; w.swiped = 0; w.held = false;
    if (back && !(w.past && w.past.back === back && w.past.points)) { w.past = { back: back }; loadPast(w); }
    renderWx();
  }
  // The readings of the day that is picked. What the hub has of it shows at once; when it is still asking for the rest, or can't be reached, again in a few seconds.
  function loadPast(w) {
    var ask = w.past, n = ask.n = (ask.n || 0) + 1, d = new Date(), here = function () { return state.sheetMode === 'wx' && state.wx === w && w.past === ask && ask.n === n; }; d = (w.days && w.days[ask.back - 1] || {}).day || ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ask.back)).replace(/-/g, '');
    fetch('/api/weather/history/' + d).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { ask.points = j.points || []; ask.asking = j.asking; ask.whole = j.whole; ask.part = j.part; ask.gap = j.gap; ask.share = j.share; ask.failed = false; }, function () { ask.failed = true; })
      .then(function () { if (!here()) return; renderWx(); if (ask.failed || ask.asking) setTimeout(function () { if (here()) loadPast(w); }, 4000); });
  }
  $('sheetBody').addEventListener('click', function (e) {
    if (state.sheetMode !== 'wx') return; var w = state.wx, c = e.target.closest('.wx-in');
    if (e.target.closest('[data-rainwhy]')) { // what it said today and what it went by: for when it was wrong
      if (w.why) { w.why = ''; return renderWx(); }
      fetch('/api/weather/radar').then(function (r) { return r.json(); }).then(function (j) {
        var amt = function (v) { return v == null ? '–' : v + ' mm/h'; }; w.why = '<table class="wx-log"><tr><th>Time</th><th>The card</th><th>Your gauge</th><th>Radar</th></tr>' + ((j.log || []).slice().reverse().map(function (l) { return '<tr><td>' + hm(new Date(l.at)) + '</td><td>' + esc(l.said) + '</td><td>' + amt(l.gauge) + '</td><td>' + amt(l.radar) + ' <i>' + (l.by === 'rainbow' ? 'Rainbow, ' : '') + l.old + ' min old' + (l.down < 60 ? ', little of it gets down' : '') + '</i></td></tr>'; }).join('') || '<tr><td colspan="4">Nothing yet.</td></tr>') + '</table>' + wxRound(j.round, j.mine || {});
        if (state.wx === w) renderWx();
      }).catch(function () {}); return;
    }
    if (e.target.closest('[data-wxnow]')) { w.pick = w.view = null; w.swiped = 0; return renderWx(); }
    if (!c || !w.span || Date.now() - (w.dragged || 0) < 400) return; var r = c.getBoundingClientRect(), sw = c.parentNode; w.swiped = 0;
    w.view = w.span.t0 + sw.scrollLeft / r.width * (w.span.t1 - w.span.t0); w.pick = w.span.t0 + (e.clientX - r.left) / r.width * (w.span.t1 - w.span.t0); renderWx();
  });
  window.addEventListener('resize', function () { if (state.sheetMode === 'wx' && state.wx.metric !== 'station') renderWx(); });
  $('weatherCard').addEventListener('click', function (e) {
    if (e.target.closest('[data-wxkey]')) return openSettings('weather');
    var t = e.target.closest('[data-wx]');
    if (t) openWeatherDetail(t.getAttribute('data-wx'));
    else if (state.weather && state.weather.data) openWeatherDetail('station');
  });
  $('sheetBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-wxm]');
    if (b && state.sheetMode === 'wx') { state.wx.metric = b.getAttribute('data-wxm'); if (state.wx.metric === 'next') loadNext(); state.wx.hour = null; state.wx.stAt = 0; state.wx.lastHtml = null; state.wx.pick = state.wx.view = null; state.wx.swiped = 0; state.wx.held = false; renderWx(); }
    // The sun or the Moon: the live view of it over the North Island and round the Earth (globe.js).
    if ((b = e.target.closest('[data-sky]')) && state.sheetMode === 'wx') window.HubGlobe.show(b.getAttribute('data-sky'), state.weather && state.weather.data, function () { return state.sheetMode === 'wx'; });
    if ((b = e.target.closest('[data-nrh]')) && state.sheetMode === 'wx') { state.wx.hour = +b.getAttribute('data-nrh'); renderWx(); }
    if ((b = e.target.closest('[data-wxback]')) && state.sheetMode === 'wx') wxGo(+b.getAttribute('data-wxback'));
    if ((b = e.target.closest('[data-wxwhole]')) && state.sheetMode === 'wx') { state.wx.whole = !!b.getAttribute('data-wxwhole'); state.wx.pick = state.wx.view = null; state.wx.swiped = 0; state.wx.held = false; renderWx(); }
    if ((b = e.target.closest('[data-zapwatch]'))) { b.disabled = true; api('POST', '/api/settings', { lightningWatch: !!b.getAttribute('data-zapwatch') }).then(function () { zapBell(true); }, function (er) { b.disabled = false; toast(er.message, true); }); }
    if ((b = e.target.closest('[data-rainwatch]'))) { b.disabled = true; api('POST', '/api/settings', { rainWatch: !!b.getAttribute('data-rainwatch') }).then(function () { rainBell(true); }, function (er) { b.disabled = false; toast(er.message, true); }); }
    if ((b = e.target.closest('[data-wxmap]')) && state.sheetMode === 'wx') { state.wx.map = b.getAttribute('data-wxmap'); renderWx(); }
  });

  // Next events and the shopping count on the home page
  function eventDay(e) { return e.allDay ? e.start : ymd(new Date(e.start)); }
  function renderToday() {
    var g = state.google, el = $('todayCard');
    if (!g.signedIn) {
      // Never set up: keep the photo clean. Set up but signed out (a new tablet, or Google ended it): say so, or the cards just vanish.
      put(el, g.configured ? '<h3>Calendar, email and shopping</h3><div class="shop-peek">Google is signed out. Tap to sign in again.</div>' : '<h3>Today</h3><div class="empty-hint">Connect Google Calendar in Settings → Google.</div>');
      return;
    }
    var today = ymd(new Date()), now = Date.now();
    var todays = g.events.filter(function (e) { return eventDay(e) === today && (e.allDay || new Date(e.end).getTime() > now); });
    var title = 'Today', list = todays;
    if (!todays.length) {
      var tomorrow = ymd(new Date(Date.now() + 86400000));
      list = g.events.filter(function (e) { return eventDay(e) === tomorrow; });
      title = list.length ? 'Nothing more today · Tomorrow' : 'Today';
    }
    put(el, '<h3>' + esc(title) + '</h3>' + (list.length ? list.slice(0, 4).map(function (e) {
      return '<div class="mini-ev"><span class="t">' + (e.allDay ? 'All day' : esc(hm(new Date(e.start)))) + '</span><span class="bar" style="background:' + esc(e.color) + '"></span><span class="n">' + esc(e.title) + '</span></div>';
    }).join('') + (list.length > 4 ? '<div class="shop-peek">and ' + (list.length - 4) + ' more</div>' : '') : '<div class="shop-peek">Nothing on today.</div>'));
  }
  function toBuy() { return (state.google.shopping.items || []).filter(function (x) { return !x.done; }); }
  var mailAsked = 0;
  function refreshMailSoon() { if (Date.now() - mailAsked < 10000) return; mailAsked = Date.now(); api('POST', '/api/google/mail-refresh').catch(function () {}); }
  function mailOn() { var g = state.google; return !!(g.signedIn && g.mail && g.mail.granted); }
  function renderMailCard() {
    var g = state.google, el = $('mailCard');
    if (!g.signedIn) { put(el, '<h3>Email</h3><div class="empty-hint">Connect Google in Settings to see Gmail here.</div>'); return; }
    if (!mailOn()) { put(el, '<h3>Email</h3><div class="empty-hint">Tap to add Gmail to the hub.</div>'); return; }
    put(el, '<h3>Email</h3><div class="shop-count">' + g.mail.unread + ' <small>unread</small></div>' +
      (document.body.classList.contains('phone') ? '<div class="ph-mail">' + g.mail.items.filter(function (x) { return x.unread; }).slice(0, 3).map(function (x) { return '<div><b>' + esc(x.from) + '</b> ' + esc(x.subject || '') + '</div>'; }).join('') + '</div>' : '')); // public/phone.css
  }
  function renderShopCard() {
    var g = state.google, el = $('shopCard');
    if (!g.signedIn) { put(el, '<h3>Shopping list</h3><div class="empty-hint">Connect Google in Settings to share the list with your phone.</div>'); return; }
    var items = toBuy();
    put(el, '<h3>Shopping list</h3><div class="shop-count">' + items.length + ' <small>to buy</small></div>' +
      '<div class="shop-peek">' + (items.length ? esc(items.slice(0, 5).map(function (x) { return x.title; }).join(', ')) : 'All done') + '</div>');
  }
  function renderBadge() {
    var n = state.google.signedIn ? toBuy().length : 0;
    words($('shopBadge'), n);
    $('shopBadge').className = n ? 'badge' : 'badge hidden';
    var mu = mailOn() ? state.google.mail.unread : 0;
    words($('mailBadge'), mu);
    $('mailBadge').className = mu ? 'badge' : 'badge hidden';
  }

  // ======================================================================
  // Rooms: pick a room, then two-button tiles
  // ======================================================================
  var KIND_GROUPS = [['Needs setting up', function (d) { return !!d.needs; }], ['Lights', function (d) { return d.kind === 'light'; }], ['Plugs', function (d) { return d.kind === 'plug'; }],
    ['Heating and cooling', function (d) { return d.kind === 'climate' || d.kind === 'fan'; }], ['TV and speakers', function (d) { return d.kind === 'tv' || d.kind === 'speaker'; }],
    ['Cameras and security', function (d) { return d.kind === 'camera' || d.kind === 'security'; }], ['Wi-Fi and internet', function (d) { return d.kind === 'internet'; }]];
  // ---------- Your own room photo, with the lights marked on it ----------
  // Each marked device glows on the photo while it's on (in its colour, at its brightness); tapping the spot switches it.
  function realRoom(r) { return r && r.id !== '*' && r.id !== '-' && r.id !== 'net'; }
  function roomView(r) { var rv = (state.settings && state.settings.roomViews) || {}; return realRoom(r) ? rv[r.name] || null : null; }
  function placeable(d) { return has(d, 'onoff') && d.kind !== 'camera' && d.kind !== 'internet'; }
  // Lights marked by name on a photo that was sent with an update: [{ match, not, x, y, w, h }], each the first device its name fits.
  function roomMarks(r, v) {
    var used = {}, spots = v.spots || {}, out = [], all = r.devs.concat(visibleDevices().filter(function (d) { return r.devs.indexOf(d) < 0; }));
    all.forEach(function (d) { if (spots[d.id]) { used[d.id] = 1; out.push({ d: d, x: spots[d.id][0], y: spots[d.id][1], w: 0 }); } });
    (v.marks || []).forEach(function (m) {
      var re = new RegExp(m.match, 'i'), no = m.not && new RegExp(m.not, 'i');
      var find = function (re) {
        return all.filter(function (d) { return !used[d.id] && placeable(d) && re.test(d.name + ' ' + d.adapter) && !(no && no.test(d.name)); })
          .sort(function (a, b) { return (a.needs ? 1 : 0) - (b.needs ? 1 : 0) || (a.kind === 'light' ? 0 : 1) - (b.kind === 'light' ? 0 : 1); })[0];
      };
      var hit = find(re) || (m.or && find(new RegExp(m.or, 'i')));
      if (hit) { used[hit.id] = 1; out.push({ d: hit, x: m.x, y: m.y, w: m.w, h: m.h, up: m.up, tile: m.tile, glow: m.glow, glow2: m.glow2, bulbs: m.bulbs, own: m.own }); }
    });
    return out;
  }
  // Lights that are in the photo belong to the room, even if they were never put in it (or are filed under another name for it).
  function withPhotoLights(r) {
    var v = r && roomView(r);
    if (!v || !v.photo) return r;
    var more = roomMarks(r, v).filter(function (m) { return m.tile && r.devs.indexOf(m.d) < 0; }).map(function (m) { return m.d; });
    return more.length ? Object.assign({}, r, { devs: r.devs.concat(more) }) : r;
  }
  // Under a light's name on the photo: what it's on, with dots in its colours.
  function playingHtml(d) {
    var s = d.state || {}, ef = s.effect && (s.effects || []).filter(function (x) { return String(x.id) === String(s.effect); })[0];
    if (!d.online) return '<small>Not responding</small>';
    if (!isOn(d)) return '<small>Off</small>';
    var cs = s.palette || (s.color ? [s.color] : s.effect ? [] : [s.white || '#ffd2a0']), name = (ef && ef.name) || s.effectName || (s.effect ? 'Effect' : s.color ? '' : d.adapter === 'twinkly' ? '' : 'White');
    return '<small>' + cs.slice(0, 5).map(function (c) { return '<b style="background:' + esc(c) + '"></b>'; }).join('') + esc(name) + '</small>';
  }
  // While a room photo is on screen its lights are read every few seconds, so a change made elsewhere shows quickly.
  function lookAtLights() {
    if (document.hidden) return;
    var ids = Array.prototype.map.call(document.querySelectorAll('#pg-rooms .rv [data-rv-spot]'), function (b) { return b.offsetWidth ? b.getAttribute('data-rv-spot') : ''; }).filter(Boolean);
    if (ids.length) api('POST', '/api/lights/look', { ids: ids }).catch(function () {});
  }
  setInterval(lookAtLights, 5000);
  // Coloured fairy lights: a small tile of 4 px squares, colours scattered (the same every time, so nothing flickers on a redraw).
  function bulbTile(cs) {
    var paths = cs.map(function () { return ''; }), seed = 7;
    for (var i = 0; i < 169; i++) { seed = (seed * 1103 + 12345) % 65536; paths[Math.floor(seed / 7) % cs.length] += 'M' + i % 13 * 4 + ' ' + Math.floor(i / 13) * 4 + 'h4v4h-4z'; }
    return 'url(data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52">' + cs.map(function (c, k) { return '<path fill="' + c + '" d="' + paths[k] + '"/>'; }).join('') + '</svg>') + ')';
  }
  function mixed(cs) { // several small lights light the wall in one blended colour
    var t = [0, 1, 2].map(function (i) { return cs.reduce(function (a, c) { return a + rgb(c)[i]; }, 0); }), m = 255 / Math.max(1, t[0], t[1], t[2]);
    return 'rgb(' + t.map(function (v) { return Math.round(v * m); }).join(',') + ')';
  }
  // One light's glow over the photo: a grey picture of just its light, coloured with whatever it's playing now.
  function glowHtml(m) {
    var d = m.d, s = d.state || {}, list = s.effect && s.palette ? s.palette : s.color ? [s.color] : s.effect || d.adapter === 'twinkly' ? m.own || [] : s.palette || [s.white || '#ffd2a0'];
    if (!list.length) list = ['#ffd2a0'];
    var cs = list.length > 1 ? list : [list[0], list[0]], x0 = m.x - m.w / 2, s0 = ' style="opacity:' + (isOn(d) ? (s.brightness != null ? 0.6 + 0.4 * s.brightness / 100 : 1).toFixed(2) : 0) + ';background-image:url(';
    // On the walls the colours run into each other; on the panels and bulbs themselves each is its own colour.
    var tree = m.bulbs, wall = tree ? [mixed(cs), mixed(cs)] : cs;
    var h = '<i class="rv-glow"' + s0 + esc(m.glow) + '),linear-gradient(90deg,' + wall.map(function (c, i) { return esc(c) + ' ' + (x0 + m.w * i / (cs.length - 1)).toFixed(1) + '%'; }).join(',') + ')"></i>';
    if (m.glow2) {
      h += '<i class="rv-glow' + (tree ? ' bulbs' : '') + '"' + s0 + esc(m.glow2) + '),' + (tree ? bulbTile(cs) : 'repeating-linear-gradient(58deg,' + cs.map(function (c, i) { return esc(c) + ' ' + i * 21 + 'px,' + esc(c) + ' ' + (i + 1) * 21 + 'px'; }).join(',') + ')') + '"></i>';
    }
    return h;
  }
  // The photo fills the top of the room page, with the room's name on it.
  function roomViewHtml(r, over) {
    var v = roomView(r);
    if (!v || !v.photo) return '';
    var placing = state.rvPlace && state.rvPlace.room === r.name, spots = v.spots || {}, marks = roomMarks(r, v);
    var lit = marks.filter(function (m) { return isOn(m.d); }).length;
    var glows = marks.some(function (m) { return m.glow; });
    var h = '<div class="rv' + (placing ? ' placing' : '') + (lit || !marks.length || glows ? ' lit' : '') + '"><div class="rv-pic" style="--ar:' + (Number(v.ratio) || 1.78) + '"><div class="rv-in" data-rv-pic><img src="' + esc(v.photo) + '" alt="">' + marks.map(function (m) { return m.glow ? glowHtml(m) : ''; }).join('');
    marks.forEach(function (m) {
      var d = m.d, on = isOn(d), c = d.state && d.state.color && d.state.color !== '#ffffff' ? rgb(d.state.color) : [255, 196, 120];
      var br = d.state && d.state.brightness != null ? Math.max(0.35, d.state.brightness / 100) : 1;
      h += '<button class="rv-spot' + (on ? ' on' : '') + (m.w ? ' area' : '') + (m.up && m.y - m.h / 2 > 26 ? ' up' : '') + (m.glow ? ' real' : '') + (placing && state.rvPlace.id === d.id ? ' sel' : '') + '" data-rv-spot="' + esc(d.id) + '" style="left:' + m.x + '%;top:' + m.y + '%;' + (m.w ? 'width:' + m.w + '%;height:' + m.h + '%;' : '') + '--glow:rgba(' + c.join(',') + ',' + ((m.w ? 0.3 : 0.85) * br).toFixed(2) + ')" aria-label="' + esc(d.name) + '"><i></i>' + (placing || m.w ? '<span>' + esc(d.name) + (m.glow && !placing ? playingHtml(d) : '') + '</span>' : '') + '</button>';
    });
    h += '</div>' + (placing ? '' : over || '') + '</div>';
    if (placing) {
      h += '<div class="rv-help">Pick a light, then tap where it is on the photo. Tap <b>Done</b> when they\'re all placed.</div><div class="rv-picks">' +
        r.devs.filter(placeable).map(function (d) { return '<button class="btn' + (state.rvPlace.id === d.id ? ' primary' : '') + '" data-rv-pick="' + esc(d.id) + '">' + (spots[d.id] ? '✓ ' : '') + esc(d.name) + '</button>'; }).join('') +
        '</div><div class="row"><button class="btn primary" data-rv-done>Done</button>' + (state.rvPlace.id && spots[state.rvPlace.id] ? ' <button class="btn" data-rv-unplace>Take this one off the photo</button>' : '') + '</div>';
    }
    return h + '</div>';
  }
  // A photo has arrived with an update and needs its code (once).
  function dropHtml() {
    if (!state.dropWaiting) return '';
    return '<div class="gcard drop"><b>Your new room photo is here.</b> Type the 12-number code Claude gave you. You only do this once.' +
      '<div class="row"><input id="dropCode" inputmode="numeric" autocomplete="off" maxlength="16" placeholder="0000 0000 0000" value="' + esc(state.dropCode || '') + '"><button class="btn primary" data-drop-open>Show it</button></div></div>';
  }
  function roomNow() { return withPhotoLights(roomList().filter(function (x) { return x.id === state.room; })[0]); }
  function saveSpot(r, id, x, y) {
    return api('POST', '/api/rooms/spot', { room: r.name, deviceId: id, x: x, y: y }).then(function (j) { state.settings.roomViews[r.name] = j.view; renderRooms(); }, fail);
  }
  $('roomsBody').addEventListener('input', function (e) { if (e.target.id === 'dropCode') state.dropCode = e.target.value; });
  // Hold a finger on the empty part of a room photo to move the lights marked on it.
  var rvHold = null;
  $('roomsBody').addEventListener('pointerdown', function (e) {
    clearTimeout(rvHold);
    if (!e.target.closest('[data-rv-pic]') || e.target.closest('[data-rv-spot]') || state.rvPlace) return;
    rvHold = setTimeout(function () { var r = roomNow(); if (r) { state.rvPlace = { room: r.name, id: (r.devs.filter(placeable)[0] || {}).id || null }; renderRooms(); } }, 1500);
  });
  ['pointerup', 'pointercancel', 'pointermove'].forEach(function (n) { $('roomsBody').addEventListener(n, function (e) { if (n !== 'pointermove' || Math.abs(e.movementX) + Math.abs(e.movementY) > 6) clearTimeout(rvHold); }); });
  $('roomsBody').addEventListener('click', function (e) {
    var r = roomNow(), b;
    if (e.target.closest('[data-drop-open]')) {
      toast('Opening the photo…');
      return api('POST', '/api/rooms/drop', { code: $('dropCode').value }).then(function (j) { state.dropWaiting = 0; state.dropCode = ''; if (j.rooms && j.rooms[0]) { state.room = j.rooms[0]; toast('Photo added to ' + j.rooms[0]); } return load().then(renderRooms); }, fail);
    }
    if (!r) return;
    if ((b = e.target.closest('[data-rv-pick]'))) { state.rvPlace.id = b.getAttribute('data-rv-pick'); return renderRooms(); }
    if (e.target.closest('[data-rv-done]')) { state.rvPlace = null; return renderRooms(); }
    if (e.target.closest('[data-rv-unplace]')) return saveSpot(r, state.rvPlace.id, null, null);
    var placing = state.rvPlace && state.rvPlace.room === r.name;
    if ((b = e.target.closest('[data-rv-spot]')) && !placing) {
      var id = b.getAttribute('data-rv-spot'), d = state.devices[id];
      if (d) act(id, 'toggle').catch(function () {});
      return;
    }
    if (placing && (b = e.target.closest('[data-rv-pic]'))) {
      if (e.target.closest('[data-rv-spot]')) { state.rvPlace.id = e.target.closest('[data-rv-spot]').getAttribute('data-rv-spot'); return renderRooms(); }
      if (!state.rvPlace.id) return toast('Pick a light first', true);
      var box = b.getBoundingClientRect(), x = (e.clientX - box.left) / box.width * 100, y = (e.clientY - box.top) / box.height * 100;
      var cur = state.rvPlace.id, spots = (roomView(r) || {}).spots || {};
      // Next, the first light not placed yet.
      var next = r.devs.filter(function (d) { return placeable(d) && d.id !== cur && !spots[d.id]; })[0];
      state.rvPlace.id = next ? next.id : cur;
      return saveSpot(r, cur, x, y);
    }
  });

  function renderRooms() {
    if (state.dimming && state.room) return; // a finger is on a dimmer; drawn again right after
    var rooms = roomList(), h;
    var r = state.room && rooms.filter(function (x) { return x.id === state.room; })[0];
    if (!r) {
      stopRoomCams();
      state.room = null; state.othersOpen = false; setBg(homeBg());
      words($('pageTitle'), 'Rooms');
      h = dropHtml() + '<div class="room-cards">' + rooms.map(function (x) {
        var st = roomStatus(x);
        return '<button class="card room-card' + (st.on ? ' lit' : '') + '" data-room="' + esc(x.id) + '">' + roomIcon(x.id === '*' || x.id === 'net' ? x.id : x.name) +
          '<div class="rn">' + esc(x.name) + '</div><div class="rs">' + esc(st.text) + '</div></button>';
      }).join('') + '<button class="card room-card room-new" data-room-new><div class="rn">+ Add a room</div><div class="rs">Type its name</div></button></div>';
      if (!visibleDevices().length) {
        h += state.scan.running ? '<div class="empty">Looking for devices on your Wi-Fi…<br>This takes about 20 seconds.</div>'
          : '<div class="empty">No devices found yet.<br>Make sure they are switched on and on the same Wi-Fi as this tablet, then tap Settings → Devices → Look for new devices.</div>';
      }
      put($('roomsBody'), h);
      return;
    }
    r = withPhotoLights(r);
    words($('pageTitle'), r.name);
    var st = roomStatus(r);
    var onCount = r.devs.filter(function (d) { return isOn(d); }).length;
    var clim = r.devs.filter(function (d) { return d.kind === 'climate' && d.state && d.state.roomTemperature != null; })[0];
    var wd = (state.weather && state.weather.data) || null;
    var chips = '';
    if (clim) chips += '<span class="schip">' + CHIP_ICON.temp + clim.state.roomTemperature + '°' + esc(clim.state.temperatureUnit || 'C') + '</span>';
    else if (wd && wd.temp != null) chips += '<span class="schip">' + CHIP_ICON.temp + Math.round(wd.temp) + esc((wd.units || {}).temp || '°') + ' outside</span>';
    chips += '<span class="schip">' + CHIP_ICON.bolt + onCount + ' of ' + r.devs.length + ' on</span>';
    if (clim && clim.state.humidity != null) chips += '<span class="schip">' + CHIP_ICON.drop + Math.round(clim.state.humidity) + '%</span>';
    else if (wd && wd.humidity != null) chips += '<span class="schip">' + CHIP_ICON.drop + Math.round(wd.humidity) + '%</span>';
    var bg = roomPhoto(r); setBg(bg);
    var top = '<div class="rh-top"><button class="back-btn" data-room-back>‹ Home</button>' + (r.id === 'net' ? '' : dimAllHtml(r)) + '<span class="spacer"></span>' +
      (realRoom(r) && !r.devs.length ? '<button class="btn danger" data-room-rm style="margin-left:10px">Remove room</button>' : '') + '</div>';
    var name = '<h2 class="rh-title">' + esc(r.name) + '</h2><div class="stat-chips">' + (r.id === 'net' ? netChipsHtml() : chips) + '</div>';
    var hero = roomViewHtml(r, top + '<div class="rv-name">' + name + '</div>');
    h = '<div class="room-stage' + (r.id === 'net' ? ' net-room' : '') + (hero ? ' has-hero' : '') + '"' + (bg ? ' style="--rimg:url(\'' + bg.replace(/'/g, '%27') + '\')"' : '') + '><div class="rs-bg"></div>' + hero + '<div class="rs-grid"><div class="rs-main' + (hero && heroDialHtml(r) ? ' has-dial' : '') + '">' +
      (hero ? '' : top + name) + (r.id === 'net' ? '' : dropHtml());
    var live = isOutside(r) ? r.devs.filter(function (d) { return d.kind === 'camera' && !d.needs; }) : [];
    if (live.length) h += '<div id="roomCams"></div>';
    var taken = {}, groups = [];
    live.forEach(function (d) { taken[d.id] = 1; });
    KIND_GROUPS.forEach(function (g) {
      var items = r.devs.filter(function (d) { return !taken[d.id] && g[1](d); });
      items.forEach(function (d) { taken[d.id] = 1; });
      groups.push({ title: g[0], items: items });
    });
    groups.push({ title: 'Other', items: r.devs.filter(function (d) { return !taken[d.id]; }) });
    // A room is one grid (ordered by type); "Everything" is split into sections by type.
    var body = r.id === '*' ? groups.filter(function (g) { return g.items.length; }).map(function (g) {
      return '<div class="section"><h3>' + esc(g.title) + '</h3>' + deviceTable(g.items) + '</div>';
    }).join('') : r.devs.length || roomWifi(r).length ? deviceTable(groups.reduce(function (a, g) { return a.concat(g.items); }, []), true, roomWifi(r)) : '';
    if (!body && !live.length) body = '<div class="empty">Nothing in ' + esc(r.name) + ' yet.<br>Open a device (its right-hand button) and choose this room under "Name and room".</div>';
    h += body;
    if (r.id === '*') h += fireStickHtml(r); // in a room, the TV's own tile opens its remote
    if (r.id === 'net') h += netClientsHtml();
    if (r.id === '*') h += othersHtml();
    h += '</div>' + (r.id === 'net' ? '' : '<div class="rs-side">' + roomSideHtml(r) + '</div>') + '</div></div>';
    var typing = document.activeElement, typed = typing && typing.id && typing.tagName === 'INPUT' && $('roomsBody').contains(typing) ? { id: typing.id, v: typing.value, at: typing.selectionStart } : null;
    loadWxHist();
    if (!put($('roomsBody'), h, h + live.map(function (d) { return d.id; }).join())) return;
    if (typed && $(typed.id)) { typing = $(typed.id); typing.value = typed.v; typing.focus(); try { typing.setSelectionRange(typed.at, typed.at); } catch (e) { /* not that kind of box */ } }
    mountRoomCams(live);
    loadCameraThumbs();
    fitRoom();
    setTimeout(fitRoom, 400); setTimeout(fitRoom, 1500);
  }
  // Live cameras on the Outside page. The page is redrawn often, so the pictures live in their own box that is put back each time.
  var roomCams = { key: '', el: null, players: [] };
  function stopRoomCams() { roomCams.players.forEach(function (p) { p.stop(); }); roomCams = { key: '', el: null, players: [] }; }
  function mountRoomCams(cams) {
    var key = cams.map(function (d) { return d.id; }).join(',');
    if (key !== roomCams.key) {
      stopRoomCams();
      if (!cams.length) return;
      var el = document.createElement('div'); el.className = 'room-cams n' + cams.length;
      roomCams.key = key; roomCams.el = el;
      cams.forEach(function (d) {
        var t = document.createElement('div'); t.className = 'cam-tile'; t.setAttribute('data-cam-open', d.id);
        t.innerHTML = '<img data-cam="' + esc(d.id) + '" alt="" onerror="this.style.visibility=\'hidden\'"><div class="cam-name">' + esc(d.name) + '</div><div class="cam-msg hidden"></div>';
        el.appendChild(t);
        if (!canLive(d) || tapOnly(d)) return;
        roomCams.players.push(playNow(t, d.id, function (s, msg) {
          var m = t.querySelector('.cam-msg');
          m.className = 'cam-msg' + (s === 'live' || s === 'hold' ? ' hidden' : ''); m.textContent = s === 'error' ? livePlain(msg) || 'Reconnecting…' : 'Starting live view…';
        }, 1500));
      });
    }
    if (roomCams.el) {
      $('roomCams').appendChild(roomCams.el);
      roomCams.players.forEach(function (p) { var q = p.video.play(); if (q && q.catch) q.catch(function () {}); }); // moving a video pauses it
    }
  }
  function maybeWho(c) { return c.clue ? '. ' + c.clue.text : (c.maybe || []).length ? '. ' + (c.maybe.length === 1 ? 'Probably ' : 'Maybe ') + c.maybe.join(' or ') + ' with a new address' : ''; }
  // Phones, tablets and computers somebody gave a name, that c could be: a phone gets a new Wi-Fi address now and then. The ones that are away first.
  function couldBe(c) {
    return netClients().filter(function (x) { return x.mac !== c.mac && (x.renamed || x.nickname) && !(x.fixed && !isBlocked(x)) && /^(phone|tablet|computer)$/.test(x.type); })
      .sort(function (a, b) { return a.connected - b.connected || isBlocked(a) - isBlocked(b) || (a.type === 'phone' ? 0 : 1) - (b.type === 'phone' ? 0 : 1) || a.name.localeCompare(b.name); });
  }
  function whoFor(c) { // the names to tap on its card: the likely ones, or else the phones with a name that are away
    if (c.clue) return couldBe(c).filter(function (x) { return c.clue.could.indexOf(x.mac) >= 0; }).slice(0, 3); // the hub worked it out
    var away = couldBe(c).filter(function (x) { return !x.connected && !x.fixed; }), likely = away.filter(function (x) { return (c.maybe || []).indexOf(x.name) >= 0; });
    return (likely.length ? likely : c.type === 'phone' ? away.filter(function (x) { return x.type === 'phone'; }) : []).slice(0, 4);
  }
  function isSame(c, was, name) { return act('eero-account', 'samePhone', { mac: c.mac, was: was }).then(function () { toast('It is ' + name + '. Its name, group and room came along' + (isBlocked(netClients().filter(function (x) { return x.mac === was; })[0] || {}) ? ', and it is still blocked.' : '.')); }); }
  // "It's one of our phones": which one? Everything of that kind with a name, the ones that aren't here now first.
  function oursToo(c) { return !/^(phone|tablet|computer|generic)$/.test(c.type || 'generic') ? [] : couldBe(c).filter(function (x) { return (c.type === 'computer') === (x.type === 'computer') || c.type === 'generic'; }); }
  function pickOurs(c, done) {
    var list = oursToo(c), old = document.getElementById('pickOurs'); if (old) old.remove();
    var el = document.createElement('div'); el.id = 'pickOurs'; el.className = 'netinfo-bg ask-whose';
    el.innerHTML = '<div class="netinfo blk"><h3>Which one is it?</h3><div class="sub">Tap whose it is. It keeps that name and group from now on.</div><div class="blk-list">' + list.map(function (x) {
      return '<button class="blk-row pick" data-pick="' + esc(x.mac) + '">' + netOn(x) + '<div><b>' + esc(x.name) + '</b><small>' + esc(isBlocked(x) ? 'Blocked' : x.connected ? 'On your Wi-Fi now' : x.lastSeen ? 'Last here ' + lastHere(x) : 'Not here') + '</small></div></button>';
    }).join('') + '</div><div class="row"><button class="btn" data-pick-no>None of these</button></div></div>';
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.closest('[data-pick-no]')) return el.remove();
      var b = e.target.closest('[data-pick]'), x = b && list.filter(function (y) { return y.mac === b.getAttribute('data-pick'); })[0]; if (!x) return;
      b.disabled = true;
      isSame(c, x.mac, x.name).then(function () { el.remove(); done(); }, function () { b.disabled = false; });
    });
    document.body.appendChild(el);
  }
  // New devices the hub has blocked: one card on the home page, however many there are, and it stays until each has been allowed (with the
  // PIN) or dismissed (it stays blocked). Answered on one screen, it goes from all of them.
  var newAt = 0, newBusy = {}, newKey = '', heldSeen = null;
  function newOnes() {
    var held = ((state.devices['eero-account'] || {}).state || {}).held || {};
    return netClients().filter(function (c) { return c.isNew && !c.quiet && !c.soon && !newBusy[c.mac]; }).sort(function (a, b) { return (held[b.mac] || 0) - (held[a.mac] || 0) || (a.mac < b.mac ? -1 : 1); });
  }
  function wifiLogLive() { // open while somebody comes or goes: shows at once, but never under a name being typed
    var el = document.getElementById('netInfo');
    if (el && el.wifiLog && !el.querySelector('input')) wifiLog(el.wifiLog.all);
  }
  var logBack = false;
  function wifiLogBack() { // it was up when the page loaded again
    if (logBack) return wifiLogLive(); logBack = true;
    var up = null; try { up = localStorage.getItem('hubLogUp'); } catch (e) {}
    if (up && ((state.devices['eero-account'] || {}).state || {}).log && !document.getElementById('netInfo')) wifiLog(up === 'all');
  }
  var whoseAt = null;
  function whoseCard() { // a phone got its name by leaving or joining, as was asked for
    var a = (state.devices['eero-account'] || {}).state; if (!a) return;
    var w = a.whoseSaid || { at: 0 }, first = whoseAt === null; if (w.at <= whoseAt && !first) return; whoseAt = w.at; // (never one from before again: the hub has nothing to say for a moment when it starts)
    if (!first && w.at && !w.quiet) noticeCard({ key: 'newdev whose', icon: '<path d="' + ICONS.internet + '"/>', title: w.title, sub: 'Your Wi-Fi', text: w.text, hint: w.mac ? 'Not right? Tap here' : 'Tap to see who came and went', tap: function (card) { card.gone(); if (w.mac) netInfoOpen(w.mac); else wifiLog(false); } });
  }
  function heldCards() {
    whoseCard();
    var list = newOnes(), el = $('newDev'), n = list.length;
    // Turned up while another page is showing: a short notice there, and the card is waiting on the home page.
    var first = !heldSeen; heldSeen = heldSeen || {};
    list.forEach(function (c) {
      if (heldSeen[c.mac]) return; heldSeen[c.mac] = 1;
      if (first) return;
      if (state.page === 'home') { try { chirp('message'); } catch (e) {} newAt = 0; }
      else noticeCard({ key: 'newdev', icon: '<path d="' + ICONS.internet + '"/>', title: c.paused ? 'New device blocked' : 'New device', sub: 'Your Wi-Fi', text: wifiName(c), hint: 'Tap to allow or dismiss it', tap: function (card) { card.gone(); go('home'); } });
    });
    // The card itself is here, or it has been answered: then the short notice has nothing left to say, and would only be in front of it.
    if (!n || state.page === 'home') [].forEach.call($('noticeCards').children, function (x) { if (x.getAttribute('data-key') === 'newdev') x.gone(); });
    if (newAt >= n) newAt = 0;
    var c = list[newAt], key = n && state.page === 'home' ? [n, newAt, c.mac, c.name, c.maker, c.type, c.ip, c.paused, maybeWho(c)].concat(whoFor(c).map(function (x) { return x.mac + x.name; }), oursToo(c).length ? 'ours' : '').join('|') : '';
    if (key === newKey) return;
    newKey = key;
    el.className = 'newdev' + (key ? '' : ' hidden');
    if (!key) { el.innerHTML = ''; return; }
    el.setAttribute('data-fx', 'newdev');
    el.innerHTML = cardFx('newdev') + '<div class="nd-top"><span class="nt-ic">' + (liveIcon('newdev') || '<svg viewBox="0 0 24 24"><path d="' + ICONS.internet + '"/></svg>') + '</span><div class="nd-txt"><small>' + (n > 1 ? n + ' new devices' : c.doubt ? 'Is this one allowed?' : 'New device') + (!(n < 2 && c.doubt) && list.every(function (x) { return x.paused; }) ? ' blocked' : '') + '</small><b>' + esc(wifiName(c)) + '</b>' +
      '<span>' + esc(maybeWho(c).slice(2) || c.maker || 'Wants to use your Wi-Fi') + '</span></div>' +
      (n > 1 ? '<div class="nd-nav"><button data-nd="prev" aria-label="Previous">‹</button><i>' + (newAt + 1) + ' of ' + n + '</i><button data-nd="next" aria-label="Next">›</button></div>' : '') + '</div>' + addrBox(c) +
      '<div class="nd-btns">' + (n > 1 ? '<button class="btn" data-nd="all">Dismiss all</button>' : '') + '<button class="btn" data-nd="no">Dismiss</button><button class="btn primary" data-nd="yes">Allow</button></div>' +
      (function (who) { return oursToo(c).length ? '<div class="nd-btns nd-who">' + who.map(function (x) { return '<button class="btn" data-nd="same" data-was="' + esc(x.mac) + '">It\'s ' + esc(x.name) + '</button>'; }).join('') +
        '<button class="btn" data-nd="ours">' + (who.length ? 'Another one of ours ›' : 'It\'s one of our ' + (c.type === 'computer' ? 'computers' : 'phones') + ' ›') + '</button></div>' : ''; })(whoFor(c));
    el.setAttribute('data-mac', c.mac); noticePlace(); if (window.HubScene) HubScene.start(el);
  }
  $('newDev').addEventListener('click', function (e) {
    e.stopPropagation();
    var b = e.target.closest('[data-nd]'); if (!b) return;
    var k = b.getAttribute('data-nd'), list = newOnes(), n = list.length, mac = $('newDev').getAttribute('data-mac');
    if (k === 'next' || k === 'prev') { newAt = (newAt + (k === 'next' ? 1 : n - 1)) % Math.max(1, n); return heldCards(); }
    var c = list.filter(function (x) { return x.mac === mac; })[0]; if (!c) return heldCards();
    var done = function () { newBusy[mac] = 1; heldCards(); setTimeout(function () { delete newBusy[mac]; heldCards(); }, 90000); };
    if (k === 'ours') return pickOurs(c, done);
    if (k === 'same') {
      b.disabled = true;
      return isSame(c, b.getAttribute('data-was'), b.textContent.replace(/^It's /, '')).then(done, function () { newKey = ''; heldCards(); });
    }
    if (k === 'yes') {
      // It stays up while the PIN is typed, and if the PIN isn't given.
      b.disabled = true; b.textContent = 'Allowing…';
      return act('eero-account', 'pauseClient', { mac: mac, others: c.others || [], paused: false }).then(function () { newBusy[mac] = 1; toast(c.name + ' is allowed.'); askWhose(c); heldCards(); setTimeout(function () { delete newBusy[mac]; heldCards(); }, 90000); }, function () { newKey = ''; heldCards(); });
    }
    var macs = k === 'all' ? list.map(function (x) { return x.mac; }) : [mac], shut = (k === 'all' ? list : [c]).every(function (x) { return x.paused; });
    macs.forEach(function (m) { newBusy[m] = 1; }); heldCards(); // gone at once
    act('eero-account', 'dismissNew', { macs: macs }).then(function () { toast((macs.length > 1 ? 'They' : c.name) + (shut ? (macs.length > 1 ? ' stay' : ' stays') + ' blocked.' : (macs.length > 1 ? ' are' : ' is') + ' not allowed: blocked as soon as eero does it.') + ' To allow later: Internet.'); }, function () {})
      .then(function () { macs.forEach(function (m) { delete newBusy[m]; }); heldCards(); });
  });
  // The Internet page also lists every device on the Wi-Fi that is online (or blocked), each with a Block / Unblock button.
  function isBlocked(c) { return !!(c.paused || c.blockedOther || c.isNew); } // (new: waits to be allowed, also when eero hasn't blocked it yet)
  function newSays(c) { return (c.paused || c.blockedOther ? 'New: blocked until you allow it' : 'New: not blocked yet, waiting for your OK') + maybeWho(c); }
  // Which of several new phones is whose: its address, written as the phone itself shows it (Settings, Wi-Fi, the i), with the end standing out.
  function wifiAddr(c) { return String(c.mac || '').toUpperCase(); }
  function addrBox(c) {
    var apple = /i ?phone|i ?pad|apple/i.test([c.name, c.maker, c.model].join(' ')), phone = /^(phone|tablet|generic)$/.test(c.type || 'generic');
    return '<div class="nd-addr"><span>Wi-Fi address</span><b>' + esc(wifiAddr(c).slice(0, 12)) + '<em>' + esc(wifiAddr(c).slice(12)) + '</em></b><small>' +
      (phone ? 'On their ' + (apple ? 'iPhone: Settings, Wi-Fi, then <i>i</i>' : 'phone: Settings, Wi-Fi, then your network') : c.ip ? 'IP address ' + esc(c.ip) : '') + '</small></div>';
  }
  // Devices under fixed headings, everything showing: Phones, Computers, Tablets… and Other last. Blocked ones first, then online ones.
  function byKind(list) {
    var names = TYPE_KEYS.map(function (k) { return TYPE_NAMES[k]; }), cats = {};
    list.forEach(function (c) { var n = typeName(c.type); if (names.indexOf(n) < 0) n = 'Other'; (cats[n] = cats[n] || []).push(c); });
    return names.filter(function (n) { return cats[n]; }).map(function (n) {
      var items = cats[n].sort(function (x, y) { return (!!y.isNew - !!x.isNew) || (isBlocked(y) - isBlocked(x)) || (y.connected - x.connected) || x.name.localeCompare(y.name); });
      return { name: n, items: items, blocked: items.filter(isBlocked).length };
    });
  }
  // A blocked one stays where it is, under Phones or Tablets, with a red lock. Only blocked ones nobody named, that are in no group (mostly old Wi-Fi addresses), are in a list of their own at the end.
  function strayBlock(c) { return !!c.listed && noName(c) && !groupTag(c.mac) && !(c.others || []).some(function (m) { return groupTag(m); }); }
  function likeEero(list) {
    var bl = byKind(list.filter(strayBlock)).reduce(function (a, k) { return a.concat(k.items); }, []).sort(function (x, y) { return !!y.isNew - !!x.isNew; });
    return byKind(list.filter(function (c) { return !strayBlock(c); })).concat(bl.length ? [{ name: 'Blocked', items: bl, blocked: 0, old: true }] : []);
  }
  function kindHead(k) { return '<b>' + esc(k.old ? 'Blocked, no name' : k.name) + '</b> <span>' + k.items.length + (k.blocked ? ' · ' + k.blocked + ' blocked' : '') + (k.name === 'Other' ? ' · tap a name to choose its heading' : '') + '</span>'; }
  function netClientsHtml() {
    var b = state.devices['eero-account'], list = (b && b.state && b.state.clients) || [];
    if (!list.length) return b ? '<div class="netwrap"><h3>Devices on your Wi-Fi</h3><div class="help">Loading your eero devices…</div></div>' : '';
    var q = (state.netQ || '').toLowerCase();
    var shown = list.filter(function (c) { return q ? clientWords(c).indexOf(q) >= 0 : !stray(c); });
    var online = list.filter(function (c) { return c.connected; }).length;
    return '<div class="netwrap"><h3>All devices <em>' + list.filter(function (c) { return !strayBlock(c) && !stray(c); }).length + ' · ' + online + ' online</em></h3>' +
      '<input id="netQ" class="search" placeholder="Search all devices (PS5, Chromebook…)" value="' + esc(state.netQ || '') + '" autocomplete="off">' +
      (state.security && state.security.pin ? '' : '<div class="help">⚠ No PIN is set, so anyone can unblock. Set one in Settings ⚙ → Kids\' internet.</div>') +
      (shown.length ? '' : '<div class="help">No device matches.</div>') + netCatsHtml(likeEero(shown), !!q) + '</div>';
  }
  // A long heading shows its first few (new and blocked ones always), with a button for the rest. Opened, it goes right across the page.
  var NET_FEW = 5;
  function netCatsHtml(kinds, all) {
    var open = state.netOpen || {}, wide = '';
    var cols = kinds.map(function (k, i) {
      var must = k.items.filter(function (c) { return c.isNew || isBlocked(c); }).length, few = Math.max(NET_FEW, must), long = k.items.length > few + 1;
      var full = long && (all || open[k.name]), items = long && !full ? k.items.slice(0, few) : k.items;
      var h = '<section class="netcat' + (full ? ' wide' : '') + '" style="order:' + i + '" data-netcat="' + esc(k.name) + '"><h4>' + kindHead(k) + (!all && /^(Phones|Tablets|Blocked)$/.test(k.name) && k.items.some(k.name === 'Blocked' ? canClearBlocked : canClear) ? '<button class="btn" data-net-clear="' + esc(k.name) + '">Clear old ones</button>' : '') + (full && !all ? '<button class="btn" data-net-all="' + esc(k.name) + '">Show less</button>' : '') + '</h4><div class="netclients">' + items.map(netClientHtml).join('') + '</div>' +
        (long && !full ? '<button class="btn net-all" data-net-all="' + esc(k.name) + '">Show all ' + k.items.length + '</button>' : '') + '</section>';
      if (full) { wide += h; return null; }
      return { n: items.length + 1.4 + (long ? 0.9 : 0), h: h };
    }).filter(Boolean);
    return wide + inCols(cols);
  }
  // A phone nobody gave a name, that isn't here now (for a quarter of an hour): left out of the lists, so what's under Phones is the phones of the house. It isn't
  // forgotten: it's still allowed when it's back, and then it shows again. Searching finds it, and so does Came and went.
  function stray(c) { return !c.connected && noName(c) && (c.type === 'phone' || (c.private && /^(tablet|generic)$/.test(c.type || 'generic'))) && !isBlocked(c) && !c.isNew && !c.away && !c.always && !groupTag(c.mac) && !!c.lastSeen && Date.now() - new Date(c.lastSeen) > 900000; }
  // A phone or tablet nobody is using often drops off the Wi-Fi by itself, to save its battery. So for the first hours "offline" would sound as if somebody had left.
  function dozing(c) { return !c.connected && !c.away && /^(phone|tablet)$/.test(c.type || '') && !!c.lastSeen && Date.now() - new Date(c.lastSeen) < 3 * 3600000; }
  function offSays(c) { return dozing(c) ? 'Asleep or out since ' + new Date(c.lastSeen).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : c.lastSeen ? 'Offline · last seen ' + lastHere(c) : 'Offline'; }
  // On the Wi-Fi or not, to be seen from across the room: a green Wi-Fi sign, a moon while it's asleep or out, a grey one crossed out, or a red lock while it's blocked.
  function netOn(c, tap) {
    var k = isBlocked(c) ? 'no' : c.connected ? 'on' : dozing(c) ? 'zz' : 'off', w = { on: 'Online', zz: 'Asleep or out', off: 'Offline', no: 'Blocked' }[k];
    return '<span class="non ' + k + '" role="img" aria-label="' + w + '"' + (tap ? ' data-netinfo="' + esc(c.mac) + '"' : '') + '><svg viewBox="0 0 24 24"><path d="' + (k === 'no' ? 'M17 9V7A5 5 0 0 0 7 7v2a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2zM9 7a3 3 0 0 1 6 0v2H9V7z' : k === 'zz' ? 'M20.5 14.6A8.8 8.8 0 0 1 9.4 3.5a.7.7 0 0 0-.95-.85 9.9 9.9 0 1 0 12.9 12.9.7.7 0 0 0-.85-.95z' : ICONS.internet) + '"/>' +
      (k === 'off' ? '<path class="x" d="M4 3L20 21"/>' : '') + '</svg></span>';
  }
  // When it was last here: the time if that was today, or else the day.
  function lastHere(c) {
    var d = new Date(c.lastSeen); return d.toDateString() === new Date().toDateString() ? 'today ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }
  function netClientHtml(c) {
    var bl = isBlocked(c);
    var sub = c.with && !c.isNew ? 'New Wi-Fi address · ' + (c.with.length > 1 && !c.renamed && !c.nickname ? 'tap to say whose · ' : '') + (bl ? 'blocked together' : c.connected ? 'Online' : offSays(c)) : c.isNew ? wifiAddr(c) + ' · ' + newSays(c) : c.listed && c.blockedOther ? 'Not allowed on the Wi-Fi (eero\'s block list)' : c.blockedOther ? 'Blocked in eero' + (c.blockedOther !== 'eero' ? ' (' + c.blockedOther + ')' : '') : c.paused ? (c.listed ? 'Blocked' : 'Paused' + (c.connected ? ' · on the Wi-Fi' : '')) : c.connected ? ([c.also, c.inEero ? '“' + c.inEero + '” in eero' : c.maker, c.ip].filter(Boolean).join(' · ') || 'Online') : c.away ? 'Offline · unblocked, not back on the Wi-Fi yet' : offSays(c);
    if (c.always && !bl) sub = 'Always online · ' + sub;
    if (c.copies > 1) sub = '+' + (c.copies - 1) + ' more “' + c.name + '” · ' + sub; // offline ones with the same name share a row: naming this one shows the next
    return '<div class="netc' + (bl ? ' blk' : '') + (c.with && !c.isNew ? ' two' : '') + (c.connected ? '' : ' off') + '">' + netOn(c, true) + '<div data-netinfo="' + esc(c.mac) + '" style="cursor:pointer"><b>' + esc(wifiName(c)) + '</b><small>' + esc(sub) + (clientRoom(c) ? ' · ' + esc(clientRoom(c)) : '') + groupTag(c.mac) + '</small></div>' +
      (c.always && !bl ? '' : '<button class="btn ' + (bl ? 'primary' : 'danger') + '" data-netclient="' + esc(c.mac) + '" data-others="' + esc((c.others || []).join(',')) + '" data-paused="' + (bl ? '0' : '1') + '">' + (c.isNew ? 'Allow' : bl ? 'Unblock' : 'Block') + '</button>') + '</div>';
  }
  // Headings side by side, each going under the shortest column, so there's far less to scroll.
  function inCols(list) {
    var w = window.innerWidth, c = []; for (var i = 0; i < (w >= 1100 ? 3 : w >= 900 ? 2 : 1); i++) c.push({ n: 0, h: '' });
    list.forEach(function (x) { var t = c.reduce(function (a, b) { return b.n < a.n ? b : a; }); t.n += x.n; t.h += x.h; });
    return '<div class="netcols">' + c.map(function (x) { return '<div>' + x.h + '</div>'; }).join('') + '</div>';
  }
  // Wi-Fi devices (from eero) that were moved into this room.
  function netClients() { var b = state.devices['eero-account']; return (b && b.state && b.state.clients) || []; }
  // The device the hub itself controls behind a row of the eero list (a fan, a TV): by its address, or by its IP address while both are there. They share one room.
  function hubDevice(c) {
    var ds = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.adapter !== 'eero' && d.kind !== 'bridge' && !d.parentId && !d.hidden; });
    var mac = function (d) { return String((d.info && d.info.mac) || '').toLowerCase().replace(/[^0-9a-f]/g, ''); }, m = c.mac.replace(/:/g, '');
    return ds.filter(function (d) { return mac(d) === m; })[0] || (c.connected && c.ip ? ds.filter(function (d) { return d.ip === c.ip && d.online !== false && !mac(d); })[0] : null) || null;
  }
  function clientRoom(c) { var d = hubDevice(c); return (d && d.room) || c.room || ''; }
  // One the hub controls is on its room's page already.
  function roomWifi(r) { return realRoom(r) ? netClients().filter(function (c) { var d = c.room === r.name && hubDevice(c); return c.room === r.name && !(d && d.room); }) : []; }
  var WIFI_ART = { 'Game consoles': 'pad', TVs: 'tv', Streaming: 'tv', Speakers: 'speaker', Cameras: 'camera' };
  // The same tile as any other device in the room. The hub can't switch it, so it opens its internet card instead.
  function wifiRowHtml(c) {
    var bl = isBlocked(c), k = WIFI_ART[typeName(c.type)], tap = ' data-netinfo="' + esc(c.mac) + '"';
    return '<div class="drow k-wifi' + (bl ? ' attention' : c.connected ? '' : ' offline') + '"><button class="main"' + tap + '><span class="ic">' + (ART.draw(k, true) || icon(k && k !== 'pad' ? k : 'internet')) + '</span>' +
      '<span class="nm"><b>' + esc(c.name) + '</b><small>' + (bl ? 'Internet blocked' : c.connected ? 'On the Wi-Fi' : 'Off or asleep') + '</small></span></button><span class="dstat">' + (bl ? '<i></i>Blocked' : c.connected ? '<i></i>Online' : 'Offline') + '</span><span class="tog-gap"></span>' +
      '<button class="more"' + tap + '>' + icon('internet') + '<span>Internet</span></button></div>';
  }
  function groupTag(mac) {
    var g = ((state.devices['eero-account'].state || {}).groups || []).filter(function (x) { return (x.macs || []).indexOf(mac) >= 0; });
    return g.length ? ' · <b class="gtag">' + esc(g.map(function (x) { return x.name; }).join(', ')) + '</b>' : '';
  }
  function netInfoOpen(mac) {
    var c = netClients().filter(function (x) { return x.mac === mac; })[0];
    if (!c) return;
    var old = document.getElementById('netInfo'); if (old) old.remove();
    var seen = c.connected ? 'Online now' : (c.lastSeen ? new Date(c.lastSeen).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Unknown');
    var own = c.with && !c.isNew && !c.renamed && !c.nickname, title = own ? wifiName(c) : c.name, who = c.with && !c.isNew ? c.with.slice(0, 3).join(' or ') : '';
    var rows = [['Name', title]].concat(c.also ? [['In the hub', c.also]] : [], c.inEero ? [['In the eero app', c.inEero + ' (tap Save under Rename to use this name there too)']] : [], [['Type', typeName(c.type) + (c.model ? ' · ' + c.model : '')], ['Maker', c.maker || '–'], ['IP address', c.ip || '–'], ['Wi-Fi address', wifiAddr(c)], ['Connection', c.connected ? 'Online' : dozing(c) ? 'Asleep or out' : 'Offline'], ['Last seen', seen], ['Internet', c.isNew ? newSays(c).split(' · ')[0] : isBlocked(c) ? 'Blocked' + (c.along ? ', together with ' + c.along : '') : c.always ? 'Always online' : 'Allowed']]);
    if (c.says && c.says !== c.name) rows.push(['Calls itself', c.says]);
    if (maybeWho(c)) rows.push(['Whose', maybeWho(c).slice(2)]);
    if (c.shut && isBlocked(c)) rows.push(['Who blocked it', (c.shut.by ? c.shut.by.charAt(0).toUpperCase() + c.shut.by.slice(1) + ', ' + new Date(c.shut.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'Not known: maybe in the eero app') + (c.shut.group ? ' (all of ' + c.shut.group + ')' : '')]);
    if ((c.blockKeys || []).length) rows.push(['Blocked by', c.blockKeys.join(', ')]);
    var groups = (state.devices['eero-account'].state || {}).groups || [], many = groups.filter(function (g) { return g.macs.indexOf(mac) >= 0; });
    var el = document.createElement('div'); el.id = 'netInfo'; el.className = 'netinfo-bg';
    el.innerHTML = '<div class="netinfo"><h3 class="non-h">' + netOn(c) + '<span>' + esc(title) + '<small class="' + (c.connected ? 'on' : '') + '">' + (c.connected ? 'Online now' : offSays(c)) + '</small></span></h3>' +
      (dozing(c) && !isBlocked(c) ? '<div class="sub doze">A ' + (c.type === 'tablet' ? 'tablet' : 'phone') + ' nobody is using often leaves the Wi-Fi by itself, to save its battery. It turns green again once somebody uses it.</div>' : '') +
      (who ? '<div class="sub doze">One of your own with a new Wi-Fi address: ' + esc(who) + '. It is blocked and let back on together with ' + (c.with.length > 1 ? 'them' : 'that one') + ', and the hub finds out which one it is by itself.' + (isBlocked(c) ? ' Is it a visitor\'s after all? Tap Unblock.' : '') + '</div>' + (own && (c.withMacs || []).length > 1 ? '<label class="block">Which one is it?<span class="ni-who">' + c.withMacs.slice(0, 3).map(function (m) { var x = netClients().filter(function (y) { return y.mac === m; })[0]; return x ? '<button class="btn primary" data-ni-who="' + esc(m) + '">' + esc(x.name) + '</button>' : ''; }).join('') + '</span></label><div class="sub doze">Not sure? Turn one of them off for ten minutes and see if this one goes offline.</div>' : '')
        : c.listed && !c.isNew && /^(phone|tablet)$/.test(c.type || '') ? '<div class="sub doze">It can\'t get on your Wi-Fi now. If it still has internet, it is using its own mobile data (4G or 5G) or somebody else\'s Wi-Fi.</div>' : '') + rows.map(function (x) { return '<div class="nrow"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>'; }).join('') +
      '<label class="block">Rename<span style="display:flex;gap:8px"><input id="netInfoName" value="' + esc(own ? '' : c.name) + '"' + (own ? ' placeholder="Whose is it?"' : '') + ' style="flex:1;padding:10px;font-size:18px"><button class="btn primary" data-ni-rename>Save</button></span></label>' +
      ((c.private || c.isNew) && /^(phone|tablet|computer|generic)$/.test(c.type || 'generic') && couldBe(c).length ? '<label class="block">Same phone with a new address?<span style="display:flex;gap:8px"><select id="netInfoSame" style="flex:1;min-width:0"><option value="">Pick which one it is</option>' +
        couldBe(c).map(function (x) { return '<option value="' + esc(x.mac) + '">' + esc(x.name) + (x.connected ? ' (online now)' : isBlocked(x) ? ' (blocked)' : '') + '</option>'; }).join('') + '</select><button class="btn primary" data-ni-same>Save</button></span></label>' : '') +
      (c.auto ? '<div class="nrow" style="align-items:center"><span>The hub worked out that this is ' + esc(c.name) + ' with a new address</span><button class="btn" data-ni-notsame>No, it isn\'t</button></div>' : '') +
      '<div class="block ni-gl">Groups<small>Tap all the groups it belongs in. It is blocked when any one of them is.</small></div><div class="ni-grps" id="netInfoGroups">' +
        groups.map(function (g) { return '<button data-ni-grp="' + esc(g.id) + '" aria-pressed="' + (many.indexOf(g) >= 0) + '">' + esc(g.name) + (g.out || g.paused ? '<small>blocked now</small>' : '') + '</button>'; }).join('') + '<button class="new" data-ni-grpnew>+ New group</button></div>' +
      '<div id="netInfoNew" class="hidden" style="display:flex;gap:8px;margin-top:8px"><input id="netInfoNewName" placeholder="Name of the new group" autocomplete="off" style="flex:1;min-width:0;padding:10px;font-size:18px"></div>' +
      '<div class="row ni-gsave hidden" id="netInfoGrpSave"><button class="btn primary" data-ni-grpsave>Save groups</button></div>' +
      '<label class="block">List it under<select id="netInfoType">' + TYPE_KEYS.map(function (k) { return '<option value="' + k + '"' + (typeName(c.type) === TYPE_NAMES[k] ? ' selected' : '') + '>' + TYPE_NAMES[k] + '</option>'; }).join('') + '</select></label>' +
      '<label class="block">Move to room<select id="netInfoRoom"><option value="">No room</option>' + state.rooms.map(function (n) { return '<option' + (clientRoom(c) === n ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select></label>' +
      '<div class="row"><button class="btn" data-ni-close>Close</button><button class="btn" data-ni-always>' + (c.always ? 'Stop keeping online' : 'Always keep online') + '</button>' +
      (c.always && !isBlocked(c) ? '' : '<button class="btn ' + (isBlocked(c) ? 'primary' : 'danger') + '" data-ni-block>' + (c.isNew ? 'Allow' : isBlocked(c) ? 'Unblock' : 'Block') + '</button>') + '</div></div>';
    var redraw = function () { el.remove(); if (state.page === 'rooms') renderRooms(); if ($('settings').className === 'sheet') renderSettings(); };
    var ticked = function () { return Array.prototype.filter.call(el.querySelectorAll('[data-ni-grp]'), function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.getAttribute('data-ni-grp'); }); };
    var saveGroups = function (b) {
      var ids = ticked(), nw = $('netInfoNew').className === 'hidden' ? '' : $('netInfoNewName').value.trim(), names = groups.filter(function (g) { return ids.indexOf(g.id) >= 0; }).map(function (g) { return g.name; }).concat(nw || []);
      if (!nw && $('netInfoNew').className !== 'hidden' && ids.slice().sort().join() === many.map(function (g) { return g.id; }).sort().join()) return toast('Type a name for the group', true);
      b.disabled = true; b.textContent = 'Saving…';
      return act('eero-account', 'inGroups', { mac: c.mac, groupIds: ids, newName: nw || undefined }).then(function () { toast(names.length ? c.name + ' is in ' + names.join(names.length > 2 ? ', ' : ' and ') + ' now.' : c.name + ' is in no group now.'); redraw(); }, function () { b.disabled = false; b.textContent = 'Save groups'; });
    };
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.closest('[data-ni-close]')) return el.remove();
      var gb = e.target.closest('[data-ni-grp]'), gnew = e.target.closest('[data-ni-grpnew]'), gs = e.target.closest('[data-ni-grpsave]');
      if (gs) return saveGroups(gs);
      if (gb || gnew) {
        if (gb) gb.setAttribute('aria-pressed', String(gb.getAttribute('aria-pressed') !== 'true'));
        else if ($('netInfoNew').className === 'hidden') { $('netInfoNew').className = ''; $('netInfoNewName').focus(); } else $('netInfoNew').className = 'hidden';
        var same = ticked().sort().join() === many.map(function (g) { return g.id; }).sort().join() && $('netInfoNew').className === 'hidden';
        $('netInfoGrpSave').className = 'row ni-gsave' + (same ? ' hidden' : '');
        return;
      }
      if (e.target.closest('[data-ni-same]')) {
        var sm = $('netInfoSame'), sb = e.target.closest('button'); if (!sm.value) return toast('Pick which one it is first', true);
        sb.disabled = true;
        return isSame(c, sm.value, sm.options[sm.selectedIndex].text.replace(/ \((online now|blocked)\)$/, '')).then(redraw, function () { sb.disabled = false; });
      }
      var wb = e.target.closest('[data-ni-who]');
      if (wb) { wb.disabled = true; return isSame(c, wb.getAttribute('data-ni-who'), wb.textContent).then(redraw, function () { wb.disabled = false; }); }
      if (e.target.closest('[data-ni-notsame]')) {
        e.target.disabled = true;
        return act('eero-account', 'notSame', { mac: c.mac }).then(function () { toast('It is new again, and blocked until you allow it.'); redraw(); }, function () { e.target.disabled = false; });
      }
      if (e.target.closest('[data-ni-rename]')) {
        var nn = (document.getElementById('netInfoName').value || '').trim();
        return act('eero-account', 'renameClient', { mac: c.mac, name: nn }).then(function () {
          c.name = nn || c.name; redraw(); if (!nn || !c.isNew) return toast('Renamed.');
          // Given a name while it waits to be allowed: whoever does that knows it, so it's allowed as well, with the PIN.
          return act('eero-account', 'pauseClient', { mac: c.mac, others: c.others || [], paused: false }).then(function () { newBusy[c.mac] = 1; toast(nn + ' is allowed.'); heldCards(); setTimeout(function () { delete newBusy[c.mac]; heldCards(); }, 90000); }, function () { toast('It is called ' + nn + ' now, and still waits for you to allow it.', true); });
        }, function () {});
      }
      if (e.target.closest('[data-ni-always]')) {
        return act('eero-account', 'keepOnline', { mac: c.mac, on: !c.always }).then(function () { toast(c.always ? c.name + ' can be blocked again.' : c.name + ' will always stay online.'); redraw(); }, function () {});
      }
      if (e.target.closest('[data-ni-block]')) {
        var bl = isBlocked(c);
        return act('eero-account', 'pauseClient', { mac: c.mac, others: c.others || [], paused: !bl }).then(function () { toast(bl ? 'Back on.' : 'Blocked.'); redraw(); if (bl && c.isNew) askWhose(c); }, function () {});
      }
    });
    el.addEventListener('change', function (e) {
      if (e.target.id === 'netInfoType') {
        var ty = e.target.value;
        return act('eero-account', 'setClientType', { mac: c.mac, type: ty }).then(function () { c.type = ty; toast(c.name + ' is under ' + TYPE_NAMES[ty] + ' now.'); redraw(); }, function () {});
      }
      if (e.target.id !== 'netInfoRoom') return;
      var room = e.target.value;
      var hd = hubDevice(c); // the device itself moves too
      (hd ? act(hd.id, 'room', room).then(function () { hd.room = room; }) : Promise.resolve()).then(function () { return act('eero-account', 'setClientRoom', { mac: c.mac, room: room }); }).then(function () { c.room = room; toast(room ? 'Moved to ' + room : 'Removed from room'); redraw(); }, function () {});
    });
    document.body.appendChild(el);
  }
  // Phones that came by once: off the list, to start afresh. Those without a name of their own are ticked already.
  function canClear(c) { return !c.connected && !c.listed && !c.always && !c.blockedOther && !groupTag(c.mac); }
  function canClearBlocked(c) { return !c.connected && c.listed && !c.always && !groupTag(c.mac); }
  function plainName(n) { return /^(the |my |apple )?(i ?phone|i ?pad|android|galaxy|samsung|phone|tablet|device|unknown|apple)?[ _-]*(phone|tablet|device|pro|air|max|plus|mini|ultra|\d+)*$/i.test(String(n).replace(/\s*\([0-9a-f:]{5}\)$/i, '').trim()); }
  function noName(c) { return !c.renamed && !c.nickname && plainName(c.name); }
  // Two that are both just "iPhone" are told apart by the end of their Wi-Fi address, which the phone itself shows too (Settings, Wi-Fi, the i).
  function wifiName(c) { return c.with && !c.isNew && !c.renamed && !c.nickname ? c.with.slice(0, 3).join(' or ') : c.name + ((c.private || c.isNew) && plainName(c.name) && !/\([0-9a-f:]{5}\)$/i.test(c.name) ? ' (' + c.mac.slice(-5) + ')' : ''); }
  function clearOld(kind) {
    var old = document.getElementById('netInfo'); if (old) old.remove();
    var st = (state.devices['eero-account'] || {}).state || {}, el = document.createElement('div'); el.id = 'netInfo'; el.className = 'netinfo-bg';
    var bl = kind === 'Blocked', tick = function (c) { return bl ? !c.renamed && !c.nickname : noName(c); }, list = netClients().filter(function (c) { return bl ? canClearBlocked(c) : typeName(c.type) === kind && canClear(c); }).sort(function (a, b) { return tick(b) - tick(a) || a.name.localeCompare(b.name); });
    var picked = function () { return Array.prototype.map.call(el.querySelectorAll('input:checked'), function (i) { return i.value; }); };
    var count = function () { var n = picked().length, b = el.querySelector('[data-clear-go]'); b.disabled = !n; b.textContent = n ? 'Clear ' + n : 'Clear'; };
    el.innerHTML = '<div class="netinfo blk"><h3>' + (bl ? 'Clear blocked devices' : 'Clear old ' + kind.toLowerCase()) + '</h3><div class="sub">None of these is on your Wi-Fi now. Cleared, they\'re off this page. When one comes back it\'s new again' + (st.guard && state.security && state.security.pin ? ': blocked until you allow it, and then you can give it a name.' : ', and you can give it a name.') + '</div><div class="blk-list">' +
      list.map(function (c) {
        return '<label class="blk-row"><input type="checkbox" value="' + esc(c.mac) + '"' + (tick(c) ? ' checked' : '') + '><div><b>' + esc(c.name) + '</b><small>' + esc([c.isNew ? 'New' : '', c.lastSeen ? 'Last seen ' + new Date(c.lastSeen).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '', 'address …' + c.mac.slice(-5)].filter(Boolean).join(' · ')) + '</small></div></label>';
      }).join('') + '</div><div class="row"><button class="btn" data-ni-close>Cancel</button><button class="btn primary" data-clear-go>Clear</button></div></div>';
    el.addEventListener('change', count);
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.closest('[data-ni-close]')) return el.remove();
      var b = e.target.closest('[data-clear-go]'), macs = picked(); if (!b || !macs.length) return;
      b.disabled = true; b.textContent = 'Clearing…';
      act('eero-account', 'clearClients', bl ? { macs: macs, blocked: true } : { macs: macs }).then(function () { el.remove(); toast(macs.length > 1 ? macs.length + ' are cleared.' : 'It is cleared.'); if (state.page === 'rooms') renderRooms(); }, count);
    });
    document.body.appendChild(el); count();
  }
  // Just allowed, and only called "iPhone": whose is it? It keeps that name from then on.
  function askWhose(c) {
    if (!noName(c) || !/^(phone|tablet|generic)$/.test(c.type || 'generic')) return;
    var el = document.createElement('div'); el.className = 'netinfo-bg ask-whose';
    el.innerHTML = '<div class="netinfo"><h3>Whose is it?</h3><div class="sub">' + esc(c.name) + ' is allowed. Give it a name, and it keeps that name from now on.</div>' +
      '<input placeholder="Like Mums iPhone" autocomplete="off" style="width:100%;box-sizing:border-box;margin-top:12px;padding:12px;font-size:20px"><div class="row"><button class="btn" data-aw-no>Not now</button><button class="btn primary" data-aw-yes>Save</button></div></div>';
    var inp = el.querySelector('input'), save = function () {
      var nn = inp.value.trim(); if (!nn) return toast('Type a name first', true);
      act('eero-account', 'renameClient', { mac: c.mac, name: nn }).then(function () { el.remove(); netClients().forEach(function (x) { if (x.mac === c.mac) x.name = nn; }); toast('It is ' + nn + ' now.'); queueRender(); }, function () {});
    };
    el.addEventListener('click', function (e) { if (e.target.closest('[data-aw-no]')) return el.remove(); if (e.target.closest('[data-aw-yes]')) save(); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
    document.body.appendChild(el); inp.focus();
  }
  // Everything that is blocked, in one place: let back one by one or all together, and into which group.
  function blockedList() {
    var st = (state.devices['eero-account'] || {}).state || {}, groups = st.groups || [], list = (st.clients || []).filter(isBlocked), pick = {};
    var old = document.getElementById('netInfo'); if (old) old.remove();
    var el = document.createElement('div'); el.id = 'netInfo'; el.className = 'netinfo-bg';
    var its = function (c) { return groups.filter(function (x) { return x.macs.indexOf(c.mac) >= 0; }); }, grpOf = function (c) { return its(c).length ? '=' : ''; };
    list.forEach(function (c) { pick[c.mac] = grpOf(c); });
    var draw = function () {
      el.innerHTML = '<div class="netinfo blk"><h3>Blocked devices</h3><div class="sub">These are on eero\'s block list and can\'t join the Wi-Fi. The eero app stops showing them after a while, but they stay blocked. The same phone can be here twice: it had another Wi-Fi address before.</div>' +
        (list.length ? '<div class="blk-list">' + list.map(function (c) {
          var info = [c.isNew ? 'New' : c.with ? 'New Wi-Fi address' : '', c.listed ? '' : 'Paused', c.maker, c.lastSeen ? 'last seen ' + new Date(c.lastSeen).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '', 'address …' + c.mac.slice(-5)].filter(Boolean).join(' · ');
          return '<div class="blk-row"><div><b>' + esc(wifiName(c)) + '</b><small>' + esc(info) + '</small></div>' + (groups.length ? '<select data-blk-grp="' + esc(c.mac) + '" aria-label="Group">' + (its(c).length ? '<option value="="' + (pick[c.mac] === '=' ? ' selected' : '') + '>' + esc(its(c).map(function (g) { return g.name; }).join(', ')) + '</option>' : '<option value="">No group</option>') +
            groups.filter(function (g) { return its(c).indexOf(g) < 0; }).map(function (g) { return '<option value="' + esc(g.id) + '"' + (pick[c.mac] === g.id ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('') + '</select>' : '') + '<button class="btn primary" data-blk="' + esc(c.mac) + '">Unblock</button></div>';
        }).join('') + '</div>' : '<div class="help">Nothing is blocked.</div>') +
        '<div class="row"><button class="btn" data-ni-close>Close</button>' + (list.length > 1 ? '<button class="btn primary" data-blk-all>Unblock all ' + list.length + '</button>' : '') + '</div></div>';
    };
    var go = function (cs, b) {
      b.disabled = true; b.textContent = 'Unblocking…';
      act('eero-account', 'letIn', { items: cs.map(function (c) { return pick[c.mac] === '=' ? { mac: c.mac, keep: true } : { mac: c.mac, groupId: pick[c.mac] || null }; }) }).then(function () {
        toast((cs.length > 1 ? cs.length + ' devices are' : cs[0].name + ' is') + ' unblocked. Turn Wi-Fi off and on there if it doesn\'t come back by itself.');
        list = list.filter(function (c) { return cs.indexOf(c) < 0; }); if (list.length) draw(); else el.remove();
        if (state.page === 'rooms') renderRooms(); if ($('settings').className === 'sheet') renderSettings();
      }, function () { draw(); });
    };
    el.addEventListener('change', function (e) { var m = e.target.getAttribute('data-blk-grp'); if (m) pick[m] = e.target.value; });
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.closest('[data-ni-close]')) return el.remove();
      var b = e.target.closest('[data-blk]'), all = e.target.closest('[data-blk-all]');
      if (b) return go(list.filter(function (c) { return c.mac === b.getAttribute('data-blk'); }), b);
      if (all && confirm('Unblock all ' + list.length + ' devices?')) go(list.slice(), all);
    });
    draw(); document.body.appendChild(el);
  }
  // Who came on the Wi-Fi and who left. Phones, tablets and computers first; lamps and the like only when asked for.
  function wifiLog(all) {
    var st = (state.devices['eero-account'] || {}).state || {}, people = function (x) { return x.priv || x.first || /^(Phones|Tablets|Computers)$/.test(typeName(x.type)); };
    var list = (st.log || []).filter(function (x) { return all || people(x); }), old = document.getElementById('netInfo'), was = old && old.wifiLog && old.querySelector('.blk-list'), top = was ? was.scrollTop : 0; if (old) old.remove();
    try { localStorage.setItem('hubLogUp', all ? 'all' : 'people'); } catch (e) {} // it stays up, also through an update, until Close is tapped
    var el = document.createElement('div'); el.id = 'netInfo'; el.className = 'netinfo-bg'; el.wifiLog = { all: all };
    el.innerHTML = '<div class="netinfo blk"><h3>Who came and went</h3>' + (st.syncedAt ? '<div class="sub"><b>Last looked ' + esc(new Date(st.syncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) + '.</b> New ones show here by themselves. It stays up until you tap Close.</div>' : '') + '<div class="sub">Looked at about once a minute. A device that is blocked can\'t get on the Wi-Fi, so it never shows here. Tap Name to say whose it is, or tell ' + esc(wakeName()) + ', like "' + esc((netClients().filter(function (c) { return c.type === 'phone' && (c.renamed || c.nickname); })[0] || { name: 'Mum\'s phone' }).name) + ' just left".</div>' +
      (st.whose && st.whose.until > Date.now() ? '<div class="sub"><b>Watching:</b> the next phone without a name that ' + (st.whose.on ? 'joins' : 'leaves') + ' is called ' + esc(st.whose.name) + '.</div>' : '') +
      (list.length ? '<div class="blk-list">' + list.map(function (x) {
        var d = new Date(x.at), day = d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric' }) + ' ';
        return '<div class="blk-row"><div><b>' + esc(x.name) + '</b><small>' + esc([x.first ? 'Never seen before' : '', typeName(x.type), 'address …' + x.mac.slice(-5)].filter(Boolean).join(' · ')) + '</small></div>' +
          '<span class="wl' + (x.on ? ' on' : '') + '">' + (x.on ? 'Joined' : 'Left') + ' ' + esc(day + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) + '</span><button class="btn" data-wl-name="' + esc(x.mac) + '" data-was="' + esc(x.name) + '">Name</button></div>';
      }).join('') + '</div>' : '<div class="help">Nobody came or left since the hub started keeping this list.</div>') +
      '<div class="row"><button class="btn" data-ni-close>Close</button><button class="btn" data-wl-all>' + (all ? 'Only phones and computers' : 'Show everything') + '</button></div></div>';
    el.addEventListener('click', function (e) { if (e.target.closest('[data-ni-close]')) { try { localStorage.removeItem('hubLogUp'); } catch (er) {} document.body.classList.remove('log-up'); return el.remove(); }
      if (e.target.closest('[data-wl-all]')) return wifiLog(!all);
      var b = e.target.closest('[data-wl-name]'), inp;
      if (b) {
        b.closest('.blk-row').innerHTML = '<input value="' + esc(b.getAttribute('data-was')) + '" autocomplete="off" style="flex:1;min-width:0;padding:10px;font-size:18px"><button class="btn primary" data-wl-save="' + esc(b.getAttribute('data-wl-name')) + '">Save</button>';
        inp = el.querySelector('input'); inp.focus(); inp.select(); return;
      }
      b = e.target.closest('[data-wl-save]'); if (!b) return;
      var mac = b.getAttribute('data-wl-save'), nn = b.parentNode.querySelector('input').value.trim(); if (!nn) return toast('Type a name first', true);
      b.disabled = true;
      act('eero-account', 'renameClient', { mac: mac, name: nn }).then(function () {
        var s = (state.devices['eero-account'] || {}).state || {}; (s.log || []).concat(s.clients || []).forEach(function (x) { if (x.mac === mac) x.name = nn; });
        toast('It is ' + nn + ' now.'); queueRender(); wifiLog(all);
      }, function () { b.disabled = false; });
    });
    document.body.appendChild(el); document.body.classList.add('log-up'); if (top && el.querySelector('.blk-list')) el.querySelector('.blk-list').scrollTop = top;
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    if (e.target.closest('[data-blocked-list]')) { e.preventDefault(); blockedList(); }
    if (e.target.closest('[data-wifi-log]')) { e.preventDefault(); wifiLog(false); }
  });
  // How the internet is doing, in one line under the title.
  function netChipsHtml() {
    var b = state.devices['eero-account'], st = (b && b.state) || {}, n = st.net || {}, list = st.clients || [];
    var ok = b && b.online && !b.needs, on = list.filter(function (c) { return c.connected; }).length, bl = list.filter(isBlocked).length;
    var chip = function (t, cls) { return '<span class="schip' + (cls ? ' ' + cls : '') + '">' + t + '</span>'; };
    return chip(esc(!b ? 'eero not connected' : b.needs ? 'Log in to eero again' : !b.online ? 'eero not responding' : !n.status || /connect|online|ok/i.test(n.status) ? 'Connected' : n.status), ok ? 'ok' : 'warn') +
      (list.length ? chip('<b>' + on + '</b>&nbsp;of ' + list.filter(function (c) { return !c.listed; }).length + ' online') + (bl ? '<button class="schip warn" data-blocked-list><b>' + bl + '</b>&nbsp;blocked ›</button>' : chip('<b>0</b>&nbsp;blocked')) + (st.log ? '<button class="schip" data-wifi-log>Came and went ›</button>' : '') : '') +
      (n.down ? chip('↓ ' + esc(n.down)) : '') + (n.up ? chip('↑ ' + esc(n.up)) : '') + (st.syncedAt ? chip('Checked ' + esc(ago(st.syncedAt)), 'dimc') : '');
  }
  // Shrink a room page so all of it shows on one screen (tablet only; phones scroll).
  function fitRoom() {
    var pg = $('pg-rooms'), st = pg && pg.querySelector('.room-stage');
    if (!pg) return;
    pg.style.overflowY = '';
    if (!st) return;
    st.style.zoom = ''; st.style.height = ''; st.classList.remove('fit');
    if (state.room === 'net') { pg.style.overflowY = 'auto'; return; } // the Internet page is long: it scrolls instead of shrinking to fit
    if (window.innerWidth <= 900) return;
    var avail = pg.clientHeight - 64 - 4;
    st.classList.add('fit');
    st.style.height = avail + 'px';
    var m = st.querySelector('.rs-main'), sd = st.querySelector('.rs-side');
    var pic = st.querySelector('.rv-pic'), hero = st.querySelector('.rv'), extra = 0;
    if (hero) {
      // Too many tiles for the space under the photo: trim the photo first, down to about a third of the screen.
      pic.style.maxHeight = '';
      var over = Math.max(m.scrollHeight, sd.scrollHeight) - st.querySelector('.rs-grid').clientHeight;
      if (over > 0) pic.style.maxHeight = Math.max(avail * 0.34, pic.offsetHeight - over - 2) + 'px';
      extra = hero.offsetHeight + 12;
      if (Math.max(m.scrollHeight, sd.scrollHeight) <= st.querySelector('.rs-grid').clientHeight + 1) { pg.style.overflowY = 'hidden'; pg.scrollTop = 0; return; }
    }
    var need = Math.max(m.scrollHeight, sd.scrollHeight) + 34 + extra;
    if (need > avail + 2) {
      var z = Math.max(0.78, avail / need);
      st.style.zoom = z.toFixed(3);
      st.style.height = (avail / z) + 'px';
      if (need * z > avail * (hero ? 1 : 1.03) + 2 && z <= 0.781) {
        // Too long to fit even when shrunk: stop forcing one screen and let it scroll
        st.style.zoom = ''; st.style.height = ''; st.classList.remove('fit');
        pg.style.overflowY = 'auto';
        return;
      }
    }
    pg.style.overflowY = 'hidden';
    pg.scrollTop = 0;
  }
  window.addEventListener('resize', function () { if (state.room) fitRoom(); });
  document.addEventListener('load', function (e) { if (state.room && e.target && e.target.tagName === 'IMG') fitRoom(); }, true);
  // A Fire Stick remote under the room's TV, with a Connect button (it makes the TV ask "Allow USB debugging?").
  function fireStickHtml(r) {
    var all = Object.keys(state.devices).map(function (k) { return state.devices[k]; });
    var fs = all.filter(function (d) { return d.adapter === 'firetv' && !d.hidden; });
    if (!fs.length && (roomView(r) || {}).photo) return ''; // no set-up box under a room photo: the tiles need the space
    var hasTv = r.id === '*' || r.devs.some(function (d) { return d.kind === 'tv'; }) || /lounge|living|tv|family|front room/i.test(r.name);
    if (!hasTv) return '';
    var mine = fs.filter(function (d) { return d.room === r.name || r.id === '*' || (!d.room && r.devs.some(function (x) { return x.kind === 'tv'; })); })[0] || (fs.length === 1 && !fs[0].room ? fs[0] : null);
    if (!mine) {
      if (fs.length) return '';
      return '<div class="section fs-card"><h3>Fire Stick</h3><div class="sub">Not found yet. On the Fire Stick turn on Settings → My Fire TV → Developer options → ADB debugging, then tap Find.</div>' +
        '<div class="row"><button class="btn primary big" data-fs-find>Find my Fire Stick</button></div>' +
        '<div class="row"><input id="fsIp" inputmode="decimal" placeholder="or type its address, e.g. 192.168.4.60" style="flex:1"><button class="btn" data-fs-add>Add</button></div></div>';
    }
    var keys = (mine.info && mine.info.keys) || [];
    return '<div class="section fs-card"><h3>Fire Stick remote' + (mine.name ? ' · ' + esc(mine.name) : '') + '</h3>' +
      '<div class="row"><button class="btn primary big" data-fs-connect="' + esc(mine.id) + '">Connect</button></div>' +
      '<div class="sub">Tap Connect, then look at the TV: choose “Always allow”.</div>' +
      '<div class="remote">' + keys.map(function (k) { return '<button data-fs-key="' + esc(k) + '" data-fs-id="' + esc(mine.id) + '">' + esc(REMOTE_LABELS[k] || k) + '</button>'; }).join('') + '</div>' +
      (mine.error ? '<div class="error">' + esc(mine.error) + '</div>' : '') + '</div>';
  }
  function othersHtml() {
    var others = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.adapter === 'unknown'; });
    if (!others.length) return '';
    others.sort(function (a, b) { return a.ip.split('.').pop() - b.ip.split('.').pop(); });
    return '<div class="others"><button class="others-toggle" data-others>Other things on your Wi-Fi (' + others.length + ') ▾</button><div id="othersList" class="others-list' + (state.othersOpen ? '' : ' hidden') + '">' + others.map(function (d) {
      var i = d.info || {};
      return '<div class="item"><b>' + esc(d.name) + '</b> <span class="muted">' + esc(d.ip) + (i.guess && i.guess !== d.name ? ' · ' + esc(i.guess) : '') + '</span>' +
        (i.note ? '<div class="note">' + esc(i.note) + '</div>' : '') + '</div>';
    }).join('') + '</div></div>';
  }
  $('roomsBody').addEventListener('input', function (e) {
    if (e.target.id !== 'netQ') return;
    state.netQ = e.target.value; var pos = e.target.selectionStart;
    renderRooms(); var el = $('netQ'); if (el) { el.focus(); el.setSelectionRange(pos, pos); }
  });
  $('roomsBody').addEventListener('click', function (e) {
    var b;
    if ((b = e.target.closest('[data-room]'))) { state.room = b.getAttribute('data-room'); if (state.room === 'net' && state.devices['eero-account']) act('eero-account', 'sync').then(function () { if (state.room === 'net') renderRooms(); }, function () {}); $('pg-rooms').scrollTop = 0; return renderRooms(); }
    if ((b = e.target.closest('[data-netinfo]'))) return netInfoOpen(b.getAttribute('data-netinfo'));
    var old1 = e.target.closest('[data-net-clear]'); if (old1) return clearOld(old1.getAttribute('data-net-clear'));
    var na = e.target.closest('[data-net-all]');
    if (na) {
      var nk = na.getAttribute('data-net-all'), no = state.netOpen = state.netOpen || {}; no[nk] = !no[nk]; renderRooms();
      var ns = $('roomsBody').querySelector('[data-netcat="' + nk + '"]'); if (ns) ns.scrollIntoView({ block: no[nk] ? 'start' : 'center' });
      return;
    }
    var nc = e.target.closest('[data-netclient]');
    if (nc) {
      var npz = nc.getAttribute('data-paused') === '1'; nc.disabled = true;
      var isNew1 = netClients().filter(function (x) { return x.mac === nc.getAttribute('data-netclient') && x.isNew; })[0];
      act('eero-account', 'pauseClient', { mac: nc.getAttribute('data-netclient'), others: (nc.getAttribute('data-others') || '').split(',').filter(Boolean), paused: npz }).then(function () { toast(npz ? 'Blocked.' : 'Back on.'); renderRooms(); if (isNew1 && !npz) askWhose(isNew1); }, function () { nc.disabled = false; });
      return;
    }
    if (e.target.closest('[data-room-back]')) { state.room = null; return go('home'); }
    if (e.target.closest('[data-room-new]')) {
      var name = (window.prompt('Name of the new room (for example Front lounge):') || '').trim();
      if (!name) return;
      if (state.rooms.some(function (x) { return x.toLowerCase() === name.toLowerCase(); })) return toast(name + ' is already a room');
      return api('POST', '/api/settings', { rooms: state.rooms.concat([name]) }).then(function () { if (state.rooms.indexOf(name) < 0) state.rooms = state.rooms.concat([name]); renderRooms(); toast('Added ' + name + '. Tap a device → Room to put it there.'); }, fail);
    }
    if (e.target.closest('[data-room-rm]')) {
      var gone = state.room;
      if (!window.confirm('Remove the room "' + gone + '"? Its devices are left without a room.')) return;
      var moved = visibleDevices().filter(function (d) { return d.room === gone; });
      return api('POST', '/api/settings', { rooms: state.rooms.filter(function (x) { return x !== gone; }) })
        .then(function () { return Promise.all(moved.map(function (d) { return act(d.id, 'room', ''); })); })
        .then(function () { state.rooms = state.rooms.filter(function (x) { return x !== gone; }); state.room = null; load().then(renderRooms); toast('Removed ' + gone); }, fail);
    }
    var fb;
    if ((fb = e.target.closest('[data-fs-connect]'))) { toast('Look at the TV: choose Always allow'); return act(fb.getAttribute('data-fs-connect'), 'connect').then(function () { toast('Fire Stick connected'); load().then(renderRooms); }, function () {}); }
    if ((fb = e.target.closest('[data-fs-key]'))) return act(fb.getAttribute('data-fs-id'), 'key', fb.getAttribute('data-fs-key')).catch(function () {});
    if (e.target.closest('[data-fs-find]')) { toast('Looking for the Fire Stick…'); return api('POST', '/api/scan').catch(fail); }
    if (e.target.closest('[data-fs-add]')) { return api('POST', '/api/firetv/add', { ip: ($('fsIp').value || '').trim() }).then(function () { toast('Added. Tap Connect, then choose Always allow on the TV.'); load().then(renderRooms); }, fail); }
    if (e.target.closest('[data-others]')) { state.othersOpen = !state.othersOpen; $('othersList').classList.toggle('hidden', !state.othersOpen); return; }
    var cpk = e.target.closest('[data-clm-pick]');
    if (cpk) { state.climPick = cpk.getAttribute('data-clm-pick'); return renderRooms(); }
    var clb = e.target.closest('[data-clm]');
    if (clb) {
      var cd = state.devices[clb.getAttribute('data-clm')], cs = cd.state || {}, cl = (((cd.info && cd.info.modes) || {})[cs.mode] || {}).temps || [], ci = cl.indexOf(cs.targetTemperature);
      var cn = ci < 0 ? cs.targetTemperature + Number(clb.getAttribute('data-val')) : cl[Math.max(0, Math.min(cl.length - 1, ci + Number(clb.getAttribute('data-val'))))];
      if (cn == null || cn === cs.targetTemperature) return;
      cs.targetTemperature = cn; renderRooms();
      return act(cd.id, 'climate', { targetTemperature: cn }).catch(function () {});
    }
    if (e.target.closest('[data-rl-all]')) {
      var r3 = roomList().filter(function (x) { return x.id === state.room; })[0], ls = r3.devs.filter(function (d) { return d.kind === 'light' && has(d, 'onoff'); });
      var anyOn2 = ls.some(isOn);
      ls.forEach(function (d) { act(d.id, 'power', !anyOn2).catch(function () {}); });
      return;
    }
    if ((b = e.target.closest('[data-cam-open]'))) return openCamFull(b.getAttribute('data-cam-open'));
    if ((b = e.target.closest('[data-more]'))) return openSheet(b.getAttribute('data-more'));
    if ((b = e.target.closest('[data-tap]'))) {
      var id = b.getAttribute('data-tap'), d = state.devices[id];
      if (!d) return;
      if (d.needs || d.kind === 'bridge') return openSheet(id);
      if (has(d, 'onoff')) return act(id, 'toggle').catch(function () {});
      if (has(d, 'playpause')) return act(id, d.state.playing ? 'pause' : 'play').catch(function () {});
      openSheet(id);
    }
  });

  // Camera pictures in room pages refresh every 10 s.
  var camStamp = {};
  function loadCameraThumbs() {
    var imgs = document.querySelectorAll('img[data-cam]');
    for (var i = 0; i < imgs.length; i++) {
      var id = imgs[i].getAttribute('data-cam');
      var vid = imgs[i].parentNode.querySelector('video'); if (vid && !vid.paused && vid.readyState > 2) continue; // it's playing: no still needed
      if (!camStamp[id] || Date.now() - camStamp[id] > 10000) camStamp[id] = Date.now();
      imgs[i].src = '/api/devices/' + encodeURIComponent(id) + '/snapshot?t=' + camStamp[id];
    }
  }
  setInterval(function () { if (state.page === 'rooms') { camStamp = {}; loadCameraThumbs(); } }, 10000);

  // ======================================================================
  // Live video (HLS from the hub) and the camera wall
  // ======================================================================
  function liveUrl(id, q) { return '/live/' + encodeURIComponent(id) + '/' + q + '/index.m3u8?now=1'; } // now: answered at once, also when it isn't playing yet
  // Pictures of cameras that aren't playing, two at a time: a slow one must not keep the connections that the video needs.
  var stills = [], stillsOn = 0;
  function loadStill(img, id) { if (!stills.some(function (x) { return x.img === img; })) stills.push({ img: img, id: id }); nextStill(); }
  function nextStill() {
    while (stillsOn < 2 && stills.length) (function (x) {
      if (!x.img.isConnected) return; var over = false, timer, done = function () { if (over) return; over = true; clearTimeout(timer); stillsOn--; nextStill(); };
      stillsOn++; timer = setTimeout(done, 15000); x.img.addEventListener('load', done, { once: true }); x.img.addEventListener('error', done, { once: true });
      x.img.src = '/api/devices/' + encodeURIComponent(x.id) + '/snapshot?t=' + Date.now();
    })(stills.shift());
  }
  function canLive(d) { return has(d, 'live'); }
  function isBattery(d) { return !!(d.info && d.info.battery); }
  // A battery camera that only plays when you tap it: all of them (Cam Feed → Settings → Live view), or just this one.
  function tapOnly(d) { return isBattery(d) && (state.settings.autoLive === false || (state.settings.tapLive || []).indexOf(d.id) >= 0); }
  // In plain words, how far a camera that isn't playing yet has got.
  function liveWhy(r, d) {
    var arlo = d && d.adapter === 'arlo', n = r.tries > 1 ? ' (try ' + r.tries + ')' : '';
    var now = r.state === 'none' ? 'The hub hasn\'t started this camera' : r.state === 'live' ? 'The hub has the picture, but this screen isn\'t showing it yet'
      : r.state === 'error' ? 'Trying again in a moment' + n : r.step === 'waiting' ? 'Waiting for the camera to send its picture, ' + r.seconds + ' s' + n : (arlo ? 'Waiting for Arlo to answer, ' : 'Asking the camera, ') + r.seconds + ' s' + n;
    return now + '.' + (r.lasted ? ' It played for ' + Math.floor(r.lasted / 60) + ' min ' + r.lasted % 60 + ' s before it stopped.' : '') + (r.last ? ' Last time: ' + r.last : '') + (r.state !== 'error' && r.memory != null && r.memory < 400 ? ' (Tablet memory left: ' + r.memory + ' MB.)' : '');
  }
  // The same for on the wall, in a few words: what somebody can do about it, or else only that it's coming. The rest is in the hub's log (27 December 2026: ffmpeg's own
  // words lay right across a camera's picture).
  function livePlain(msg) {
    msg = String(msg || '');
    if (/username or password/i.test(msg)) return 'Wrong camera username or password. Cam Feed → Settings';
    if (/^Too many cameras|short of memory|not installed|Only one H\.265|can't show live/i.test(msg)) return msg;
    if (/^Can't reach the camera/i.test(msg)) return 'Not answering. Is it plugged in?';
    return '';
  }
  // Plays a camera into a box; returns { stop() }. Shows the hub's reason if the stream can't start.
  // A see-through picture until the video starts. Without one, the Home app draws Android's big grey play button over the camera's last picture.
  var lastPics = {}, HOLD_MS = 10000; // per camera: its last picture, and when that was
  var NO_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  function play(box, id, q, onState, again, every, idle) {
    var video = document.createElement('video'), mine = video;
    video.poster = NO_POSTER;
    video.muted = true; video.autoplay = true; video.playsInline = true;
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    // Behind the video: the last picture it showed. Whatever the video does (starting again, a camera that lets go for a moment, back from full screen), it's never black.
    var cover = document.createElement('canvas'), covered = false; cover.className = 'cam-last'; box.appendChild(cover);
    box.appendChild(video);
    var hls = null, stopped = false, retry = null, recovered = 0, bad = 0, pace = null, late = [], edge0 = null, freezes = 0, still = 0, frames = 0;
    var d0 = state.devices[id], least = d0 && isBattery(d0) ? 2 : 3.5, known = 0, began0 = Date.now(); try { known = Number(localStorage.getItem('camLate-' + id)) || 0; } catch (e) { /* private mode */ }
    var far0 = !!d0 && (isBattery(d0) || !!(d0.info && d0.info.cloud)), cushion = Math.min(8, Math.max(least, known + 1.5)); // seconds of video in hand, so a Wi-Fi hiccup doesn't show; as many as this camera needed last time
    // While the last picture is there, nothing is said about it for the first ten seconds ('hold').
    var lost = 0, held = null, tell = 0;
    var say = function (s, msg) {
      if (stopped || !onState) return;
      if (s === 'live') { lost = 0; held = null; clearTimeout(tell); tell = 0; return onState(s, msg); }
      if (covered) {
        if (!lost) { lost = Date.now(); onState('hold'); tell = setTimeout(function () { tell = 0; if (held && lost && !resting) onState(held[0], held[1]); }, HOLD_MS); }
        if (Date.now() - lost < HOLD_MS) { held = [s, msg]; return; }
      }
      onState(s, msg);
    }, resting = null;
    function keep(other) {
      try {
        var video = other || mine; if (stopped || video.readyState < 2 || !video.videoWidth || video.style.opacity === '0') return;
        var w = Math.min(960, video.videoWidth), h = Math.round(w * video.videoHeight / video.videoWidth), t = keep.t = keep.t || document.createElement('canvas'), n = 0, i, px; t.width = t.height = 8;
        t.getContext('2d').drawImage(video, 0, 0, 8, 8); px = t.getContext('2d').getImageData(0, 0, 8, 8).data; for (i = 0; i < px.length; i++) if (i % 4 < 3) n += px[i];
        if (n < 400 && covered) return; // nothing but black: some tablets give that for a video that's just been let go of
        if (cover.width !== w || cover.height !== h) { cover.width = w; cover.height = h; }
        cover.getContext('2d').drawImage(video, 0, 0, w, h); covered = true; lastPics[id] = { c: cover, at: Date.now() };
      } catch (e) { /* no last picture */ }
    }
    // Shown a moment ago somewhere else: begin with that. Not when the doorbell rang (every): that goes to the live picture straight away.
    var before = lastPics[id]; if (before && !every && Date.now() - before.at < 600000) try { cover.width = before.c.width; cover.height = before.c.height; cover.getContext('2d').drawImage(before.c, 0, 0); covered = true; } catch (e) { /* none */ }
    // First ask whether it plays yet, and again in a moment: never one long wait (see liveUrl).
    function start() {
      if (stopped || resting) return;
      say('starting'); clearTimeout(retry); watching(); ask();
    }
    function ask() {
      fetch(liveUrl(id, q)).then(function (r) { return r.ok ? null : r.json(); }).then(function (j) {
        if (stopped || resting || hls) return;
        if (!j) return begin();
        if (!j.starting) say('error', j.error);
        retry = setTimeout(j.starting ? ask : start, j.starting ? every || 600 : again || 5000);
      }, function () { if (!stopped && !resting) retry = setTimeout(ask, 2000); });
    }
    function begin() {
      video.style.opacity = '0'; // until it has a picture
      if (window.Hls && window.Hls.isSupported()) {
        hls = new window.Hls({ liveSyncDuration: cushion, liveMaxLatencyDuration: Infinity, maxBufferLength: 20, manifestLoadingTimeOut: 10000, manifestLoadingMaxRetry: 1, levelLoadingTimeOut: 10000, enableWorker: true, lowLatencyMode: false });
        hls.on(window.Hls.Events.ERROR, function (ev, data) {
          if (stopped) return;
          if (!data.fatal) { if (data.details === 'fragParsingError' && ++bad > 6) rejoin(); return; }
          if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && Date.now() - recovered > 30000) { recovered = Date.now(); hls.recoverMediaError(); return; }
          var why = data.details || data.type || 'error';
          lastPicture(); hls.destroy(); hls = null;
          fetch(liveUrl(id, q)).then(function (r) { return r.ok ? null : r.json(); }).catch(function () { return null; }).then(function (j) {
            if (stopped || resting) return;
            say('error', (j && !j.starting && j.error) || ('Reconnecting… (' + why + ')'));
            retry = setTimeout(start, again || 5000);
          });
        });
        // How unevenly the video arrives (the camera's Wi-Fi): the cushion grows to cover the longest gap of the last minute.
        edge0 = null; late = [];
        hls.on(window.Hls.Events.LEVEL_UPDATED, function (ev, data) {
          var n = Date.now(), e = data.details && data.details.edge; if (!(e > 0)) return;
          if (edge0 && edge0.cc !== data.details.endCC) { edge0 = null; late = []; } // the camera was asked again: that wait says nothing about its Wi-Fi
          if (!edge0) edge0 = { t: n, e: e, cc: data.details.endCC };
          late.push({ t: n, v: (n - edge0.t) / 1000 - (e - edge0.e) });
          while (n - late[0].t > 60000) late.shift();
          cushion = Math.min(8, Math.max(least, Math.max(gap(), n - began0 < 60000 ? known : 0) + 1.5));
        });
        hls.loadSource(liveUrl(id, q));
        hls.attachMedia(video);
      } else {
        video.src = liveUrl(id, q); // browsers with built-in HLS
      }
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    }
    function gap() { var v = late.map(function (x) { return x.v; }); return v.length ? Math.max.apply(null, v) - Math.min.apply(null, v) : 0; }
    // Begin again at a full picture near live (the playlist says where).
    function rejoin() { bad = 0; lastPicture(); if (hls) { hls.destroy(); hls = null; } clearTimeout(retry); retry = setTimeout(start, 50); }
    // Start straight away, then play a touch slow until there's a cushion, or a touch fast when behind. Far behind: rejoin.
    var beat = 0;
    pace = setInterval(function () {
      var g = hls && !video.paused ? hls.latency : 0; if (!(g > 0)) return;
      if (++beat % 8 === 4) keep();
      var f = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality().totalVideoFrames : 0;
      if (f && f === frames) { if (++still === 2) freezes++; } else still = 0; frames = f;
      if (g > 15) return rejoin();
      // Behind: an Arlo catches up at once, however that looks (it can begin no nearer to now than its last full picture, which may be ten seconds ago).
      var over = g - cushion, r = over < -1.5 ? 0.86 : over < -0.2 ? 0.92 : far0 ? (over > 4 ? 3 : over > 1.5 ? 1.8 : over > 0.7 ? 1.25 : 1) : over > 5 ? 1.5 : over > 2 ? 1.08 : 1; if (video.playbackRate !== r) video.playbackRate = r;
    }, 500);
    video.addEventListener('playing', function () { bad = 0; video.style.opacity = '1'; say('live'); clearInterval(watch); watch = null; camShape(id, video.videoWidth / video.videoHeight, true); });
    video.addEventListener('resize', function () { camShape(id, video.videoWidth / video.videoHeight, true); });
    // Don't sit on "Starting…" for ever: show the hub's own error as soon as it has one, and after a while exactly where it has got to (asked for, so it's true
    // also when the live updates to this screen are behind).
    var began, asked, watch, kicked = 0;
    function watching() { if (watch) return; began = asked = Date.now(); watch = setInterval(function () {
      if (stopped) return clearInterval(watch);
      var l = state.live && state.live[id] && state.live[id][q];
      if (l && l.state === 'error' && l.error) say('error', l.error);
      else if (Date.now() - began > 14000 && Date.now() - asked > 5000) {
        asked = Date.now();
        api('GET', '/api/live/status?id=' + encodeURIComponent(id) + '&q=' + q).then(function (r) { if (stopped || !watch) return; say('error', liveWhy(r, d0)); if (r.state === 'live' && hls && !resting && Date.now() - kicked > 12000) { kicked = Date.now(); rejoin(); } }, function () { if (!stopped && watch) say('error', 'The hub isn\'t answering this screen.'); });
      }
    }, 2000); }
    if (idle) resting = setInterval(function () {}, 3600000); else start();
    // Step aside for a full-size picture: let go of the tablet's video decoder, keep the last picture showing, and keep the hub's stream warm.
    function lastPicture() { keep(); }
    function rest(quiet) {
      if (stopped || resting) return;
      lastPicture(); clearInterval(watch); watch = null; clearTimeout(tell); tell = 0; lost = 0;
      clearTimeout(retry); if (hls) { hls.destroy(); hls = null; } video.pause(); video.removeAttribute('src'); video.load();
      resting = setInterval(function () { if (!quiet) fetch(liveUrl(id, q)).catch(function () {}); }, 5000);
    }
    function wake() { if (!resting) return; clearInterval(resting); resting = null; start(); }
    return { rest: rest, wake: wake, keep: keep, video: video, cover: cover, stats: function () { return { pieces: true, freezes: freezes, gap: gap(), behind: hls && hls.latency > 0 ? hls.latency : 0, w: video.videoWidth, h: video.videoHeight }; }, stop: function () { if (!stopped && late.length && Date.now() - began0 > 20000) try { localStorage.setItem('camLate-' + id, Math.min(6, gap()).toFixed(1)); } catch (e) { /* private mode */ } stopped = true; clearInterval(resting); clearTimeout(retry); clearInterval(watch); clearInterval(pace); if (hls) hls.destroy(); clearTimeout(tell); video.removeAttribute('src'); video.load(); if (video.parentNode) video.parentNode.removeChild(video); if (cover.parentNode) cover.parentNode.removeChild(cover); } };
  }

  // Arlo through Arlo's own website: Arlo blocks the hub's own login, but a real browser is let in.
  // The page opens in this same window (so it stays inside the pinned app); Back returns here.
  var ARLO_WEB = 'https://my.arlo.com/#/devices'; // straight to the cameras page, not the account pages
  function arloViaWeb() { var a = accountInfo('arlo'); return !a || !a.connected; }
  // "Try now": the hub signs back in with the saved password and reads Arlo's code email itself.
  $('camWall').addEventListener('click', function (e) {
    var b = e.target.closest('[data-arlo-again]'); if (!b) return;
    e.stopPropagation(); e.preventDefault();
    var all = [].slice.call(document.querySelectorAll('[data-arlo-again]')); all.forEach(function (x) { x.disabled = true; x.textContent = 'Signing in… up to a minute'; });
    api('POST', '/api/accounts/arlo/again', {}).then(function () { toast('Arlo is signed in again. The pictures start in a few seconds.'); stopWall(); renderWall(); }, function (er) {
      all.forEach(function (x) { x.disabled = false; x.textContent = 'Try now'; }); toast(er.message, true);
    });
  }, true);
  // Sign in to Arlo right here (no page change): the hub signs itself in and renews it. Needs the email code once.
  function arloSignIn() {
    var old = document.getElementById('arloSignIn'); if (old) old.remove();
    var d = document.createElement('div'); d.id = 'arloSignIn';
    d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#000c;display:flex;align-items:center;justify-content:center;padding:16px';
    var f = 'font:inherit;font-size:18px;padding:12px;border-radius:10px;border:0;width:100%;box-sizing:border-box;margin:5px 0;background:#fff;color:#000';
    d.innerHTML = '<div style="background:#10233a;color:#fff;border-radius:16px;padding:20px;width:min(460px,100%)"><h2 style="margin:0 0 8px">Sign in to Arlo</h2>' +
      '<p style="margin:0 0 8px;opacity:.8">Your Arlo email and password. The hub then keeps itself signed in.</p>' +
      '<p style="margin:0 0 8px;opacity:.8"><b>Best with its own Arlo login:</b> Arlo allows one place at a time per login, so the app on your phone and the hub push each other out if they share one.</p>' +
      '<input id="asEm" type="email" placeholder="Arlo email" style="' + f + '"><input id="asPw" type="password" placeholder="Arlo password" style="' + f + '">' +
      '<input id="asCd" inputmode="numeric" placeholder="Code from your email" style="' + f + ';display:none">' +
      '<div id="asMsg" style="margin:8px 0;font-weight:600"></div>' +
      '<button class="btn primary" id="asGo">Sign in</button> <button class="btn" id="asX">Close</button></div>';
    document.body.appendChild(d);
    var step = 'login', msg = d.querySelector('#asMsg');
    d.querySelector('#asX').onclick = function () { d.remove(); };
    d.querySelector('#asGo').onclick = function () {
      msg.textContent = 'Working… if Arlo emails a code, the hub looks for it by itself (up to a minute).';
      var req = step === 'login' ? api('POST', '/api/accounts/arlo/login', { fields: { email: d.querySelector('#asEm').value, password: d.querySelector('#asPw').value } })
                                 : api('POST', '/api/accounts/arlo/verify', { code: d.querySelector('#asCd').value });
      req.then(function (r) {
        if (r && r.step === 'code') { step = 'code'; d.querySelector('#asCd').style.display = 'block'; msg.textContent = r.message || 'Enter the code Arlo emailed you.'; return; }
        msg.textContent = 'Linked!'; setTimeout(function () { d.remove(); render(); }, 1200);
      }, function (e) { msg.textContent = (e && e.message) || 'That did not work.'; });
    };
  }
  function arloShown() { return arloViaWeb(); } // the Link Arlo tile stays until Arlo is linked (the old 'hide Arlo' setting no longer hides it)
  // Until the hub's own Arlo login has been tried, the Cameras tab offers it (live views right in the hub).
  function arloHubTried() { try { return localStorage.getItem('arloHubTried') === '1'; } catch (e) { return true; } }
  function arloDirect() {
    var s = state.settings.arloDirect;
    return arloShown() && s === true; // by default the camera wall (with its Link Arlo tile) comes first
  }
  // The Arlo app itself, for tablets where Arlo's website won't load. If the app isn't installed, Chrome opens the website.
  var ARLO_APP = 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.arlo.app;S.browser_fallback_url=' + encodeURIComponent(ARLO_WEB) + ';end';
  function openArloWeb() {
    if (state.settings.arloOpen === 'app') { window.top.location.href = ARLO_APP; return; }
    if (!localStorage.getItem('arloWebSeen')) {
      localStorage.setItem('arloWebSeen', '1');
      toast('Log in on Arlo\'s page once. Press ◁ Back to come back to the hub.');
      setTimeout(function () { window.top.location.href = ARLO_WEB; }, 2500);
      return;
    }
    window.top.location.href = ARLO_WEB;
  }
  var wall = { key: '', players: {}, arloLive: {}, timer: null };
  function addedLater(d) { return d.adapter !== 'arlo' && (state.settings.wallOff || []).indexOf(d.id) < 0; }
  function wallCameras() {
    var cams = visibleDevices().filter(function (d) { return d.kind === 'camera' && !d.needs; });
    // An Arlo camera that has never sent a picture, motion or battery level is an unused one left on the account: hidden unless asked for.
    if (!state.settings.showEmptyCameras) cams = cams.filter(function (d) { var st = d.state || {}; return d.adapter !== 'arlo' || st.hasPicture || st.lastMotion || st.battery != null; });
    var order = state.settings.wallCameras;
    // The order picked by hand. A camera on your own Wi-Fi that isn't in it was added later: it comes last, unless it was switched off by hand.
    if (order && order.length) cams = order.map(function (id) { return cams.filter(function (d) { return d.id === id; })[0]; }).filter(Boolean).concat(cams.filter(function (d) { return order.indexOf(d.id) < 0 && addedLater(d); }));
    return cams;
  }
  // The cameras get the whole screen: the top bar slides away after a few seconds. The little handle at the top, or a swipe down, brings it back for a moment.
  var camBarTimer = 0;
  function camBar(there) {
    clearTimeout(camBarTimer); document.body.classList.toggle('on-cams', there); document.body.classList.remove('cams-bare'); var app = document.body.classList.contains('cam-app'); if (!there && app) { document.body.classList.remove('cam-app'); try { sessionStorage.removeItem('hubCamApp'); } catch (e) {} }
    if (there && app) return setTimeout(wallFit, 0); // (opened from the app drawer: its tabs stay at the top, nights.js)
    if (there && window.innerWidth > 900 && !document.body.classList.contains('phone')) camBarTimer = setTimeout(function () { document.body.classList.add('cams-bare'); }, 5000);
  }
  $('camBar').addEventListener('click', function () { camBar(true); });
  $('camWall').addEventListener('touchstart', function (e) { var t = e.touches[0]; wall.from = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; }, { passive: true });
  $('camWall').addEventListener('touchmove', function (e) {
    var t = e.touches[0], f = wall.from; if (!f || t.clientY - f.y < 50 || Math.abs(t.clientX - f.x) > (t.clientY - f.y) * 0.6) return;
    wall.from = null; camBar(true);
  }, { passive: true });
  // Every camera whole, nothing cut off, all of them on one page and touching each other: next to and above each other in the way that fills the most of the page,
  // without making one much smaller than the rest. shapes: width / height of each. -> { left, top, width, height } of each
  function camLayout(shapes, w, h) {
    var n = shapes.length, memo = {}, page = w / h, best = null, off = 0, out = [];
    var tidy = function (list) { var by = {}, l = []; list.forEach(function (x) { var k = Math.round(Math.log(x.a) * (n > 6 ? 20 : 100)); if (!by[k]) l.push(k); if (!by[k] || x.min > by[k].min) by[k] = x; }); return l.map(function (k) { return by[k]; }); };
    function of(i, j) { // every way to put i up to j together. a: the shape that makes, min: how much of it the smallest gets
      var k = i + ',' + j, l = []; if (memo[k]) return memo[k];
      if (j - i === 1) return memo[k] = [{ a: shapes[i], min: 1, i: i }];
      for (var m = i + 1; m < j; m++) of(i, m).forEach(function (x) { of(m, j).forEach(function (y) {
        var side = x.a + y.a, up = 1 / (1 / x.a + 1 / y.a);
        l.push({ a: side, min: Math.min(x.min * x.a / side, y.min * y.a / side), x: x, y: y }, { a: up, min: Math.min(x.min * up / x.a, y.min * up / y.a), x: x, y: y, up: true });
      }); });
      return memo[k] = tidy(l);
    }
    if (!n) return out;
    of(0, n).forEach(function (x) { var v = Math.min(x.a / page, page / x.a) * Math.pow(Math.min(1, x.min * n), 0.4); if (v > off + 1e-6) { off = v; best = x; } });
    (function put(x, left, top, wide) {
      var high = wide / x.a; if (x.i != null) { out[x.i] = { left: left, top: top, width: wide, height: high }; return; }
      if (x.up) { put(x.x, left, top, wide); put(x.y, left, top + wide / x.x.a, wide); } else { put(x.x, left, top, high * x.x.a); put(x.y, left + high * x.x.a, top, high * x.y.a); }
    })(best, Math.max(0, (w - h * best.a) / 2), Math.max(0, (h - w / best.a) / 2), Math.min(w, h * best.a));
    return out;
  }
  // The shape of a camera's picture, kept from the last time it was seen. sure: from the video itself (a still can have another shape).
  var shapes = {};
  function camShape(id, is, sure) {
    var k = 'camShape-' + id; if (shapes[k] == null) try { shapes[k] = Number(localStorage.getItem(k)) || 0; } catch (e) { shapes[k] = 0; }
    if (is > 0.3 && is < 4 && (sure || !shapes[k]) && Math.abs(is / (shapes[k] || 9) - 1) > 0.01) { shapes[k] = is; try { localStorage.setItem(k, is.toFixed(4)); } catch (e) { /* private mode */ } wallFit(); }
    return shapes[k] || 16 / 9;
  }
  // The top of a doorbell's picture is the roof of the porch: left off on this page (asked for), so all of them can be bigger. Full screen shows everything.
  function camCut(d) { var is = d ? camShape(d.id) : 0; return d && has(d, 'doorbell') && is > 0.6 && is < 1.25 ? 0.17 : 0; }
  function wallFit() {
    var el = $('camWall'), tiles = [].slice.call(el.querySelectorAll('.cam-tile')); if (!tiles.length || !el.clientWidth) return;
    var s = tiles.map(function (t) {
      if (!t.hasAttribute('data-wall')) return 16 / 9; var id = t.getAttribute('data-wall'), cut = camCut(state.devices[id]);
      t.style.setProperty('--high', 100 / (1 - cut) + '%'); t.style.setProperty('--up', -100 * cut / (1 - cut) + '%'); return camShape(id) / (1 - cut);
    });
    camLayout(s, el.clientWidth, el.clientHeight).forEach(function (r, i) { var t = tiles[i].style; t.left = r.left.toFixed(1) + 'px'; t.top = r.top.toFixed(1) + 'px'; t.width = r.width.toFixed(1) + 'px'; t.height = r.height.toFixed(1) + 'px'; t.setProperty('--shape', s[i].toFixed(3)); });
  }
  window.addEventListener('resize', function () { if (state.page === 'cameras') wallFit(); });
  function newCameras() { return visibleDevices().filter(function (d) { return d.kind === 'camera' && d.adapter !== 'arlo' && d.needs === 'credentials'; }); }
  // What a camera's tile shows while its video starts, plays or stops.
  function tileState(tile, d) {
    var img = tile.querySelector('img');
    return function (s, msg) {
      var m = tile.querySelector('.cam-msg');
      tile.setAttribute('data-state', s);
      if (s === 'hold') m.className = 'cam-msg hidden';
      else if (s === 'starting' && !m.textContent.length) { m.className = 'cam-msg'; m.textContent = 'Starting live view…'; }
      else if (s === 'live') { m.className = 'cam-msg hidden'; m.textContent = ''; m.removeAttribute('data-arlo'); img.style.visibility = 'hidden'; }
      else if (s === 'error' && d.adapter === 'arlo' && /login has expired|refused the sign-in|Connect Arlo/i.test(msg)) { if (m.getAttribute('data-arlo') !== '1') { m.setAttribute('data-arlo', '1'); m.className = 'cam-msg'; m.innerHTML = 'Arlo signed the hub out. It\'s signing itself back in, up to a minute.'; clearTimeout(tile.slow); tile.slow = setTimeout(function () { if (tile.getAttribute('data-state') !== 'live') m.innerHTML = 'Arlo signed the hub out. It keeps trying by itself.<br><button class="btn" data-arlo-again>Try now</button>'; }, 90000); } }
      else if (s === 'error') { var plain = livePlain(msg); if (msg) console.log('[camera] ' + d.name + ': ' + msg); m.textContent = plain || 'Reconnecting…'; m.className = 'cam-msg' + (plain || !(lastPics[d.id] || (img.naturalWidth && img.style.visibility !== 'hidden')) ? '' : ' soft'); } // (with a picture there: small, in the corner)
      updateWallLabels(wallCameras());
    };
  }
  function renderWall() {
    var cams = wallCameras(), fresh = newCameras();
    var arloTile = arloShown();
    var offer = arloTile, back = arloTile && (accountInfo('arlo') || {}).signingIn, si = (accountInfo('arlo') || {}).signIn || {};
    var key = cams.map(function (d) { return d.id + (wall.arloLive[d.id] ? '+' : tapOnly(d) ? '-tap' : ''); }).join(',') + (arloTile ? ',arlo-web' : '') + (offer ? '-offer' : '') + (back ? '-back' : '') + fresh.map(function (d) { return ',new-' + d.id; }).join('');
    // Only Arlo's words changed: change just those. Redrawing the wall would restart every camera.
    var sub = si.trying ? 'Signing itself back in now. This takes up to three minutes.' : si.fail ? esc(si.fail) + '<br>It keeps trying by itself.' : 'It\'s signing itself back in.', box = $('camWall').querySelector('[data-arlo-sub]');
    if (key === wall.key) { if (box && box.innerHTML !== sub) box.innerHTML = sub; updateWallLabels(cams); return; }
    // Something else on the page changed (Arlo signed out, a camera was added): the cameras that play go on playing.
    var stay = {}; cams.forEach(function (d) { var p = wall.players[d.id]; if (p && canLive(d) && (!tapOnly(d) || wall.arloLive[d.id])) { stay[d.id] = { p: p, tile: $('camWall').querySelector('[data-wall="' + d.id + '"]') }; delete wall.players[d.id]; } });
    stopWall();
    wall.key = key;
    var n = cams.length + (arloTile ? 1 : 0) + fresh.length, el = $('camWall');
    if (!n) {
      el.innerHTML = '<div class="cam-empty">No cameras yet.<br>Cam Feed → Settings → <b>+ Add a camera</b></div>';
      return;
    }
    el.innerHTML = cams.map(function (d) {
      return '<div class="cam-tile" data-wall="' + esc(d.id) + '"><img data-snap="' + esc(d.id) + '" alt="">' +
        '<div class="cam-name"></div><div class="cam-msg hidden"></div>' +
        (canLive(d) && !wall.arloLive[d.id] && tapOnly(d) ? '<button class="go-live" data-golive="' + esc(d.id) + '">▶ Tap for live view</button>' : '') + '</div>';
    }).join('') + (offer ? '<div class="cam-tile arlo-web arlo-offer"><span class="arlo-logo">arlo</span>' +
      (back ? '<span class="arlo-text">Arlo signed the hub out</span><span class="arlo-sub" data-arlo-sub>' + sub + '</span>' : '<span class="arlo-text">See all your Arlo cameras right here</span><span class="arlo-sub">Log in to Arlo once with the email and password from the Arlo app.</span>') +
      '<span class="arlo-btns"><button class="btn primary big" ' + (back ? 'data-arlo-again>Try now' : 'data-arlo-link>Link Arlo cameras') + '</button><button class="btn" data-arlo-web>Open Arlo\'s website instead</button></span></div>'
      : arloTile ? '<button class="cam-tile arlo-web" data-arlo-web><span class="arlo-logo">arlo</span>' +
      '<span class="arlo-text">Tap to see your Arlo cameras</span><span class="arlo-sub">Opens Arlo\'s page · ◁ Back returns here</span></button>' : '') +
      fresh.map(function (d) { return '<button class="cam-tile cam-new" data-cam-setup="' + esc(d.id) + '"><b>+ Set up</b><span>' + esc(d.name) + '</span></button>'; }).join('');
    cams.forEach(function (d) {
      var tile = el.querySelector('[data-wall="' + d.id + '"]');
      var on = stay[d.id]; if (on) { tile.parentNode.replaceChild(on.tile, tile); wall.players[d.id] = on.p; var q = on.p.video.play(); if (q && q.catch) q.catch(function () {}); return; } // (moving a video pauses it)
      var img = tile.querySelector('img');
      img.onerror = function () { img.style.visibility = 'hidden'; };
      img.onload = function () { if (tile.getAttribute('data-state') !== 'live') img.style.visibility = ''; camShape(d.id, img.naturalWidth / img.naturalHeight); };
      loadStill(img, d.id);
      // Mains-powered cameras play all the time; battery ones (Arlo) when asked, on motion or on a ring.
      if (canLive(d) && (!tapOnly(d) || wall.arloLive[d.id])) { // battery cameras too, unless switched off in Settings
        wall.players[d.id] = playNow(tile, d.id, tileState(tile, d), 1500);
      }
    });
    wallFit();
    updateWallLabels(cams);
    clearInterval(wall.timer);
    // Pictures for cameras that aren't streaming: every minute.
    wall.timer = setInterval(function () {
      var imgs = el.querySelectorAll('img[data-snap]');
      for (var i = 0; i < imgs.length; i++) {
        var id = imgs[i].getAttribute('data-snap');
        if (!wall.players[id]) loadStill(imgs[i], id);
      }
    }, 60000);
  }
  function updateWallLabels(cams) {
    cams.forEach(function (d) {
      var tile = $('camWall').querySelector('[data-wall="' + d.id + '"]');
      if (!tile) return;
      var live = tile.getAttribute('data-state') === 'live';
      var s = d.state || {};
      tile.querySelector('.cam-name').innerHTML = (live ? '<span class="live-dot"></span>' : '') + esc(d.name) +
        (s.battery != null ? ' <span class="chip' + (s.battery < 20 ? ' bad' : '') + '">' + s.battery + '%</span>' : '') +
        (!live && s.lastMotion ? ' <span class="chip">Motion ' + esc(ago(s.lastMotion)) + '</span>' : '');
    });
  }
  function stopWall() {
    napping = '';
    Object.keys(wall.players).forEach(function (id) { wall.players[id].stop(); });
    wall.players = {};
    wall.key = '';
    clearInterval(wall.timer);
  }
  // Arlo: go live for a few minutes (battery cameras), then back to pictures.
  function arloGoLive(id, ms) {
    if (!state.devices[id] || !tapOnly(state.devices[id])) return; // already live all the time: redrawing the wall would restart every camera
    clearTimeout(wall.arloLive[id]);
    wall.arloLive[id] = setTimeout(function () { delete wall.arloLive[id]; if (state.page === 'cameras') renderWall(); }, ms || 3 * 60000);
    if (state.page === 'cameras') renderWall();
  }
  // The home icon at the top left always goes to the Home page.
  var brandMark = document.querySelector('.brand-mark');
  if (brandMark) { brandMark.style.cursor = 'pointer'; brandMark.addEventListener('click', function () { go('home'); }); }
  $('camWall').addEventListener('click', function (e) {
    if (e.target.closest('[data-arlo-link]')) { arloSignIn(); return; }
    if (e.target.closest('[data-arlo-login]')) return openAccount('arlo');
    if (e.target.closest('[data-arlo-web]')) return openArloWeb();
    var nw = e.target.closest('[data-cam-setup]');
    if (nw) { openCamFind(); nw = $('sheetBody').querySelector('[data-cf="new"][data-id="' + nw.getAttribute('data-cam-setup') + '"]'); if (nw) nw.click(); return; }
    var b = e.target.closest('[data-golive]');
    if (b) { e.stopPropagation(); return arloGoLive(b.getAttribute('data-golive')); }
    var t = e.target.closest('[data-wall]');
    if (t) openCamFull(t.getAttribute('data-wall'));
  });

  $('setBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tap-live]'); if (!b) return;
    var id = b.getAttribute('data-tap-live'), was = state.settings.tapLive || [], now = was.indexOf(id) >= 0 ? was.filter(function (x) { return x !== id; }) : was.concat([id]);
    api('POST', '/api/settings', { tapLive: now }).then(function () { state.settings.tapLive = now; wall.key = ''; renderSettings(); toast('Saved'); if (state.page === 'cameras') renderWall(); }, fail);
  });
  // Add a camera: the hub looks for it, and tries the camera account of the Tapo that is here already. Otherwise it asks for its own, or takes its address.
  var camNew = null; // the one that was just added: what is it called?
  function openCamFind() { closeSheets(); camNew = null; state.sheetMode = 'camfind'; state.openId = '_'; $('sheet').className = 'sheet'; $('sheetBody').innerHTML = ''; state.scan = Object.assign({}, state.scan, { running: true, progress: 0 }); camFindHtml(); camLook(); }
  function camLook() { api('POST', '/api/scan').catch(function () {}); }
  function camFindHtml() {
    var sb = $('sheetBody'), typed = sb.querySelector('#cfForm');
    if (camNew) {
      if (sb.querySelector('#cfName')) return; // what's being typed stays
      sb.innerHTML = '<h2>It\'s connected ✓</h2><label class="block">What do you want to call it?<input id="cfName" value="' + esc((state.devices[camNew] || {}).name || '') + '" autocomplete="off"></label><div class="row"><button class="btn primary big" data-cf="name">Save</button></div>'; return;
    }
    var all = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.kind === 'camera' && d.adapter !== 'arlo'; }), sc = state.scan || {}, off = state.settings.wallOff || [];
    var fresh = all.filter(function (d) { return d.needs && !d.hidden; }), rest = all.filter(function (d) { return fresh.indexOf(d) < 0; });
    var row = function (d, say, k, word) { return '<div class="set-row"><div><b>' + esc(d.name) + '</b><div class="muted">' + say + '</div></div>' + (k ? '<button class="btn' + (k === 'new' ? ' primary' : '') + '" data-cf="' + k + '" data-id="' + esc(d.id) + '">' + word + '</button>' : '') + '</div>'; };
    var top = '<div id="cfTop">' + fresh.map(function (d) { return row(d, 'New. Found on your Wi-Fi.', 'new', 'Add'); }).join('') +
      (sc.running ? '<div class="help">Looking on your Wi-Fi… ' + (sc.progress ? sc.progress + '%' : '') + '</div>' : fresh.length ? '' : '<div class="help">No new camera found. Is it plugged in, and allowed on your Wi-Fi?</div><div class="row"><button class="btn primary" data-cf="again">Look again</button></div>') +
      (rest.length ? '<h3>Already on the hub</h3>' + rest.map(function (d) { return d.hidden ? row(d, 'Hidden', 'show', 'Show it') : off.indexOf(d.id) >= 0 ? row(d, 'Switched off for the Cameras page', 'wall', 'Show it') : row(d, d.online ? 'On the Cameras page' : 'Not answering. Is it plugged in?'); }).join('') : '') + '</div>';
    if (typed && sb.querySelector('#cfTop')) { var busy = sb.querySelector('#cfTop [disabled]'); if (!busy) sb.querySelector('#cfTop').outerHTML = top; return; } // what's being typed stays
    sb.innerHTML = '<h2>Add a camera</h2><div class="sub">A Tapo camera that plugs in and is on this Wi-Fi.</div>' + top +
      '<div id="cfForm"><h3>Not found? Add it by hand</h3><div class="help"><b>Address:</b> Tapo app → the camera → ⚙ → tap its name → IP Address.<br><b>Username and password:</b> Tapo app → the camera → ⚙ → Advanced Settings → Camera Account. Make one there; it isn\'t your Tapo login.</div>' +
      '<label class="block">Address<input id="cfIp" inputmode="decimal" placeholder="192.168.4.50" autocomplete="off"></label><label class="block">Camera username<input id="cfUser" autocomplete="off" autocapitalize="off"></label><label class="block">Camera password<input id="cfPw" type="password" autocomplete="off"></label>' +
      '<div class="row"><button class="btn primary big" data-cf="add">Connect</button></div></div>';
  }
  $('sheetBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cf]'), k = b && b.getAttribute('data-cf'), id = b && b.getAttribute('data-id'); if (!b) return;
    var done = function () { toast('It\'s on the Cameras page'); closeSheets(); wall.key = ''; load(); };
    var on = function (i) { var off = (state.settings.wallOff || []).filter(function (x) { return x !== i; }); return api('POST', '/api/settings', { wallOff: off }).then(function () { state.settings.wallOff = off; }); };
    var added = function (i) { return on(i).then(load).then(function () { wall.key = ''; if (state.sheetMode === 'camfind') { camNew = i; camFindHtml(); } }); };
    if (k === 'again') { state.scan = Object.assign({}, state.scan, { running: true, progress: 0 }); camFindHtml(); return camLook(); }
    if (k === 'show') return act(id, 'hide', false).then(function () { return on(id); }).then(function () { return state.devices[id].needs ? openSheet(id) : done(); }, function () {});
    if (k === 'wall') return on(id).then(done, fail);
    if (k === 'name') { var nm = $('cfName').value.trim(), it = camNew; b.disabled = true; return (nm && nm !== (state.devices[it] || {}).name ? act(it, 'rename', nm) : Promise.resolve()).then(done, function () { b.disabled = false; }); }
    b.disabled = true; b.textContent = 'Connecting…';
    if (k === 'new') return api('POST', '/api/cameras/same', { id: id }).then(function (r) {
      if (r.added) return added(id);
      if (state.sheetMode === 'camfind') { openSheet(id); toast('Type this camera\'s own username and password.'); }
    }).catch(function (er) { b.disabled = false; b.textContent = 'Add'; toast(er.message, true); });
    api('POST', '/api/cameras/add', { ip: $('cfIp').value.trim(), username: $('cfUser').value.trim(), password: $('cfPw').value }).then(function (r) { return added(r.id); }).catch(function (er) { b.disabled = false; b.textContent = 'Connect'; toast(er.message, true); });
  });
  $('setBody').addEventListener('click', function (e) { if (e.target.closest('[data-cam-add]')) openCamFind(); });

  // Full screen.
  var full = null;
  function openCamFull(id) {
    var d = state.devices[id];
    if (!d) return;
    closeCamFull(); napping = ''; camsAt = Date.now();
    $('camFullName').textContent = d.name; $('camFullRec').setAttribute('data-cam', id);
    var box = $('camFullBox');
    box.innerHTML = '<img alt="" onerror="this.style.display=\'none\'" src="/api/devices/' + encodeURIComponent(id) + '/snapshot?t=' + Date.now() + '">';
    $('camFull').className = 'cam-full';
    wallRest(true);
    turnPad(d);
    if (canLive(d)) fullHome(box, id);
    else {
      $('camFullNote').textContent = 'Picture updates every few seconds';
      full = { stop: function () { clearInterval(full.timer); }, timer: setInterval(function () { var i = box.querySelector('img'); if (i) i.src = '/api/devices/' + encodeURIComponent(id) + '/snapshot?t=' + Date.now(); }, 2500) };
    }
  }
  // Video straight through from the camera, played as it arrives (core/direct.js). It keeps only as much in hand as the camera's Wi-Fi
  // needs, and next to nothing for a moment while the camera is being turned.
  var turnAt = 0;
  function playDirect(box, id, q, onState) {
    var video = document.createElement('video'), ms = new MediaSource(), url = URL.createObjectURL(ms), stopped = false, isLive = false, sb = null, queue = [], ws = null, parked = false, quiet = false;
    video.poster = NO_POSTER;
    var gapKey = 'camGap2-' + id, known = 0; try { known = Math.min(4, Number(localStorage.getItem(gapKey)) || 0); } catch (e) { /* private mode */ }
    var far = state.devices[id] || {}, calm = isBattery(far) || (far.info && far.info.cloud) ? new window.HubPace.Now() : null, held = 0; // an Arlo (pace.js); held: seconds its pictures were already late when they reached the hub
    var skipped = 0, look = [], rate = [0, 0, 0], drawn = 0, turns = 0, gaps = known ? [1, 2, 3].map(function () { return { t: Date.now() - 40000, v: known }; }) : [], begun = false, last = 0, froze = [], still = 0, frames = 0, timer = null;
    video.muted = true; video.autoplay = true; video.playsInline = true; video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    video.src = url; box.appendChild(video);
    var end = function () { var b = video.buffered; return b.length ? b.end(b.length - 1) : 0; };
    // How long the video stays away now and then, in the last minute: the third longest, so that one or two hiccups don't put it further behind for good.
    var gap = function () { return calm ? calm.gap() : gaps.map(function (x) { return x.v; }).sort(function (a, b) { return b - a; })[2] || 0; };
    var fail1 = function (msg) { if (stopped) return; if (isLive && !parked) onState('last'); stop(); onState('error', msg); };
    var feed = function () {
      if (!sb || sb.updating || stopped) return;
      try {
        if (queue.length) {
          var n = 0, all, o = 0; queue.forEach(function (x) { n += x.length; }); all = new Uint8Array(n); queue.forEach(function (x) { all.set(x, o); o += x.length; }); queue = [];
          return sb.appendBuffer(all);
        }
        if (video.buffered.length && video.currentTime - video.buffered.start(0) > 20) sb.remove(0, video.currentTime - 5);
      } catch (e) { fail1('Reconnecting…'); }
    };
    ms.addEventListener('sourceopen', function () {
      if (sb || stopped) return;
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live/' + encodeURIComponent(id) + '/' + q + '/direct?late'); ws.binaryType = 'arraybuffer';
      ws.onclose = function () { fail1('Reconnecting…'); };
      var got = 0, saying = 0;
      ws.onmessage = function (ev) {
        if (typeof ev.data !== 'string') { got++; if (!saying) saying = setTimeout(function () { saying = 0; if (ws.readyState === 1) ws.send('{"got":' + got + '}'); }, 250); } // (so that the hub knows when this screen falls behind: core/direct.js)
        if (stopped || parked) return;
        if (typeof ev.data === 'string') {
          var m = {}; try { m = JSON.parse(ev.data); } catch (e) { /* not ours */ }
          if (m.late != null) { held = m.late; return; }
          if (m.go) return onState('small', m.mine);
          if (m.q) onState('kind', m.q);
          if (!m.codec) return fail1(m.error || 'Reconnecting…');
          try { sb = ms.addSourceBuffer('video/mp4; codecs="' + m.codec + '"'); sb.addEventListener('updateend', feed); } catch (e) { fail1('Reconnecting…'); } return;
        }
        var n = Date.now(); if (last && isLive && calm) calm.came(n, (n - last) / 1000); if (last && isLive) { gaps.push({ t: n, v: (n - last) / 1000 }); while (n - gaps[0].t > 60000) gaps.shift(); } last = n;
        if (quiet) { quiet = false; onState('live'); }
        queue.push(new Uint8Array(ev.data)); feed();
      };
    });
    // The pace (pace.js). An arrow press jumps close to live once; after that it catches up by playing faster, never by skipping again.
    var paced = new window.HubPace(), pace = 1, wasTurning = false;
    timer = setInterval(function () {
      var e = end(), n = Date.now(), at = video.currentTime, b = video.buffered; if (stopped || parked) return;
      // Nothing comes any more (Arlo ends each viewing after a few minutes, and is asked again at once): it stays, and plays on when there's more. Not for ever.
      if (isLive && last && n - last > 4000) { if (n - last > 14000) return fail1('Reconnecting…'); if (!quiet) { quiet = true; onState('hold'); } }
      if (!e) return;
      for (var i = 0; begun && i + 1 < b.length; i++) if (at >= b.end(i) - 0.15 && at < b.start(i + 1)) { try { video.currentTime = b.start(i + 1) + 0.01; } catch (er) { /* not ready */ } return; } // a hole in the camera's clock
      var lag = e - at, turning = n - turnAt < 3000, want = calm ? calm.want() : window.HubPace.want(gap()), near = Math.min(0.8, Math.max(0.35, gap() * 0.4)), to = null; // near: how close to live while turning; not quite so close on bad Wi-Fi
      // A cushion first: the small picture is showing meanwhile. 
      if (!begun) { if (e - b.start(0) < want) return; begun = true; to = want; }
      else if (lag < 0 || (calm ? calm.tooFar(lag) : window.HubPace.tooFar(lag, gap()))) to = want;
      else if (turning && !wasTurning && lag > near + 0.4) to = near;
      if (to != null) { try { video.currentTime = Math.max(b.start(b.length - 1), e - to); } catch (er) { /* not ready */ } paced.clear(); if (calm) calm.clear(); pace = 1; }
      else if (turning) { pace = lag > near + 0.3 ? 1.4 : lag < near + 0.1 ? 1 : pace; paced.clear(pace); }
      else pace = calm ? calm.next(n, lag) : paced.next(n, lag, gap(), wasTurning);
      wasTurning = turning;
      if (video.playbackRate !== pace) video.playbackRate = pace;
      if (video.paused) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
      var vq = video.getVideoPlaybackQuality(), f = vq.totalVideoFrames;
      if (!isLive) { if (f > 1) { isLive = true; onState('live'); } }
      else if (f === frames) { if (++still === 5) froze.push({ t: n, turning: n - turnAt < 15000 }); } else still = 0;
      frames = f;
      // Pictures the tablet couldn't draw in time, over the last 10 seconds (a jump or a change of speed doesn't count).
      if (!isLive || to != null || turning) look = [];
      else { look.push({ t: n, f: f, d: vq.droppedVideoFrames, w: drawn, r: turns }); while (n - look[0].t > 10000) look.shift(); if (n - look[0].t > 9000 && f - look[0].f > 60) { var o = look[0], sec = (n - o.t) / 1000; skipped = Math.round(100 * (vq.droppedVideoFrames - o.d) / (f - o.f)); rate = [(f - o.f) / sec, (drawn - o.w) / sec, (turns - o.r) / sec].map(Math.round); } }
    }, 120);
    // For the line at the top: how many pictures really got shown, and how often the screen itself is redrawn.
    var turn = function () { if (stopped || parked) return; turns++; requestAnimationFrame(turn); }; requestAnimationFrame(turn);
    if (video.requestVideoFrameCallback) { var saw = function () { if (stopped) return; drawn++; video.requestVideoFrameCallback(saw); }; video.requestVideoFrameCallback(saw); }
    var stop = function () { if (stopped) return; stopped = true; try { if (isLive) localStorage.setItem(gapKey, gap().toFixed(1)); } catch (e) { /* private mode */ } clearInterval(timer); if (ws) { ws.onclose = null; ws.close(); } video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); if (video.parentNode) video.parentNode.removeChild(video); };
    // Out of sight for a while: the hub keeps the camera going, but nothing is played.
    var park = function () { if (stopped || parked) return; parked = true; clearInterval(timer); queue = []; sb = null; video.removeAttribute('src'); video.load(); };
    return { video: video, stop: stop, park: park, stats: function () { var n = Date.now(); return { freezes: froze.length, lately: froze.filter(function (x) { return !x.turning && n - x.t < 60000; }).length, gap: gap(), skipped: skipped, fps: rate[0], shown: rate[1], screen: rate[2], behind: Math.max(0, end() - video.currentTime + (last ? (n - last) / 1000 : 0)) + held, late: held, away: last ? (n - last) / 1000 : 0, w: video.videoWidth, h: video.videoHeight }; } };
  }
  // The same pictures shown the moment they come, by the hub's own player (camworker.js): a quarter of a second behind instead of most of one, and it catches up without a jump.
  // Only where the browser lets a page do that: the hub's own tablet, in the Home app or in Chrome. Everywhere else, and for a camera it doesn't work with, playDirect.
  var fastWorker = null, fastOnes = {}, fastN = 0, notFast = {};
  function canFast(id) { return !notFast[id] && !notFast.all && window.isSecureContext && window.Worker && window.VideoDecoder && window.EncodedVideoChunk && window.MediaStreamTrackGenerator && HTMLVideoElement.prototype.requestVideoFrameCallback; }
  function playFast(box, id, q, onState) {
    if (!fastWorker) {
      fastWorker = new Worker('camworker.js?v=' + (state.build || ''));
      fastWorker.onmessage = function (ev) { var f = fastOnes[ev.data.k]; if (f) f(ev.data); };
      fastWorker.onerror = function () { notFast.all = true; Object.keys(fastOnes).forEach(function (k) { fastOnes[k]({ on: 'fail', msg: 'the camera helper stopped', never: true }); }); };
    }
    var video = document.createElement('video'), gen = new window.MediaStreamTrackGenerator({ kind: 'video' }), k = ++fastN, stopped = false, parked = false, isLive = false, quiet = false, st = { at: Date.now() }, sent = 0, began = Date.now(), d = state.devices[id] || {};
    video.poster = NO_POSTER; video.muted = true; video.autoplay = true; video.playsInline = true; video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.srcObject = new MediaStream([gen]); box.appendChild(video);
    var fail1 = function (msg, never) { if (stopped) return; if (never) { notFast[id] = true; console.log('[camera] ' + id + ' not the quick way: ' + msg); } if (isLive && !parked) onState('last'); stop(); onState('error', never ? 'Reconnecting…' : msg); };
    // A picture of one plain colour all over is no camera's: then it isn't really showing.
    var real = function () { try { var c = document.createElement('canvas'), x = c.getContext('2d'), a, i; c.width = 16; c.height = 9; x.drawImage(video, 0, 0, 16, 9); a = x.getImageData(0, 0, 16, 9).data; for (i = 4; i < a.length; i++) if (Math.abs(a[i] - a[i % 4]) > 1) return true; return false; } catch (e) { return true; } };
    var blank = 0, seen = function () { if (stopped || parked) return; if (!isLive) { if (!video.videoWidth || !real()) { if (++blank > 40) return fail1('nothing to see', true); return video.requestVideoFrameCallback(seen); } isLive = true; onState('live'); } };
    video.requestVideoFrameCallback(seen);
    fastOnes[k] = function (m) {
      if (stopped || parked) return;
      if (m.on === 'first') sent = Date.now();
      else if (m.on === 'go') onState('small', m.mine);
      else if (m.on === 'kind') onState('kind', m.q);
      else if (m.on === 'fail') fail1(m.msg, m.never);
      else {
        m.at = Date.now(); st = m; if (video.paused) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
        if (!isLive) { if (sent && m.at - sent > 4000 && !document.hidden) fail1('its pictures don\'t show', true); return; }
        if (m.away > 14) return fail1('Reconnecting…');
        if (m.away > 4 && !quiet) { quiet = true; onState('hold'); } else if (m.away < 1 && quiet) { quiet = false; onState('live'); }
      }
    };
    fastWorker.postMessage({ do: 'open', k: k, url: (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live/' + encodeURIComponent(id) + '/' + q + '/direct?late', cloud: isBattery(d) || !!(d.info && d.info.cloud), out: gen.writable }, [gen.writable]);
    var stop = function () { if (stopped) return; stopped = true; fastWorker.postMessage({ do: 'close', k: k }); delete fastOnes[k]; video.srcObject = null; if (video.parentNode) video.parentNode.removeChild(video); };
    var park = function () { if (stopped || parked) return; parked = true; fastWorker.postMessage({ do: 'rest', k: k }); video.srcObject = null; };
    return { video: video, stop: stop, park: park, stats: function () { var more = (Date.now() - st.at) / 1000; return { quick: true, freezes: st.froze || 0, lately: st.lately || 0, gap: st.gap || 0, skipped: 0, fps: st.fps || 0, shown: st.shown || 0, behind: (st.behind || 0) + (st.away > 0.6 ? more : 0), late: st.late || 0, away: (st.away || 0) + more, w: video.videoWidth, h: video.videoHeight }; } };
  }
  // "I need them to be as live as possible" (27 December 2026): everywhere a camera is shown, its video straight through. The way with pieces (play), which is seconds behind,
  // only steps in when that doesn't come, and until it does.
  // "The cameras look a lot better in the Tapo app than mine" (1 January 2027): a camera on the home Wi-Fi gives its sharp picture, the one the hub gets from it anyway, so nothing more comes over
  // the Wi-Fi for it (core/live.js best). When that doesn't come smoothly, or this screen can't keep up with it, it changes to the small one while the sharp one plays on. solo: full screen.
  var smallTill = {}; // camera (and '!' for full screen) -> until when this screen asks for the small one
  function onMobile() { var c = navigator.connection; return !!c && (c.type === 'cellular' || !!c.saveData); } // (on mobile data the page with all of them stays light; full screen is sharp)
  function playNow(box, id, onState, again, every, solo) {
    if (!window.MediaSource || !window.WebSocket) { var just = play(box, id, 'sub', onState, again, every); just.q = 'sub'; return just; }
    var on = true, resting = false, top = null, live = false, said = '', tries = 0, retry = null, slow = null, beat = null, next = null, check = null, poor = 0, asked = Date.now(), mine = id + (solo ? '!' : '');
    var dv = state.devices[id] || {}, sharp = !isBattery(dv) && !(dv.info && dv.info.cloud);
    var want = function () { return sharp && Date.now() >= (smallTill[mine] || 0) && (solo || !onMobile()) ? 'best' : 'sub'; };
    var tell = function (s, msg) { if (on && onState && !(s === said && s !== 'error')) { said = s; onState(s, msg); } };
    var soft = play(box, id, 'sub', function (s, msg) { if (!live && !resting) tell(s, msg); }, again, every, true);
    var me = { q: 'sub', cover: soft.cover };
    Object.defineProperty(me, 'video', { get: function () { return live ? top.video : soft.video; } });
    function shape(v) { camShape(id, v.videoWidth / v.videoHeight, true); }
    // One try. won(player) once it plays; lost() when it doesn't, or stops doing so.
    function one(q, won, lost) {
      var p = (canFast(id) ? playFast : playDirect)(box, id, q, function (s, msg) {
        if (!on || p.gone) return;
        if (s === 'live' && !p.on) { p.on = true; p.video.style.opacity = '1'; shape(p.video); return won(p); }
        if (s === 'kind') { p.kind = msg; return; }
        if (s === 'small') { if (p === top) { if (msg) smallTill[id] = smallTill[id + '!'] = Date.now() + 600000; change('sub'); } return; }
        if (s === 'last') { if (p === top) soft.keep(p.video); return; }
        if (s === 'error') { p.gone = true; return lost(p, msg); }
        if (p === top && !resting) tell(s, msg);
      });
      p.video.style.opacity = '0'; p.video.addEventListener('resize', function () { if (p === top) shape(p.video); }); p.q = q; return p;
    }
    function take(p) { var old = top; top = p; me.q = p.q; live = true; tries = 0; clearTimeout(slow); if (old && old !== p) { old.gone = true; old.stop(); } soft.rest(true); soft.keep(p.video); if (resting) p.park(); else tell('live'); }
    // To the other picture of it: this one plays on until that one does.
    function change(q) {
      if (next || !on || resting || !live) return;
      var x = next = one(q, function (p) { if (next === p) next = null; take(p); }, function (p, msg) {
        if (next !== p) return gone(p, msg);
        next = null; if (!top && on && !resting) { clearTimeout(retry); retry = setTimeout(run, 2000); }
      }); x.q = q;
    }
    function drop() { if (!next) return; var x = next; next = null; x.gone = true; x.stop(); }
    function gone(p, msg) {
      if (p !== top) return;
      top = null; live = false; me.q = 'sub'; if (msg) console.log('[camera] ' + id + ' straight through: ' + msg);
      if (resting) return;
      if (sharp) { clearTimeout(slow); slow = setTimeout(function () { if (on && !live && !resting) soft.wake(); }, 4000); tell('hold'); } else soft.wake(); // (the other way is one more stream from the camera: only when it's really needed)
      clearTimeout(retry); retry = setTimeout(run, [600, 2000, 5000, 10000][Math.min(3, tries++)]);
    }
    function run() { clearTimeout(retry); if (!on || resting || top || next) return; top = one(want(), take, gone); }
    function begin() { said = ''; tell(every || !lastPics[id] ? 'starting' : 'hold'); clearTimeout(slow); slow = setTimeout(function () { if (on && !live && !resting) soft.wake(); }, sharp ? 4000 : every ? 700 : 2000); }
    me.rest = function () { if (resting || !on) return; if (live) soft.keep(top.video); resting = true; clearTimeout(retry); clearTimeout(slow); drop(); if (top) { if (sharp) { top.gone = true; top.stop(); top = null; live = false; } else top.park(); } soft.rest(true); }; // (a sharp one comes to the hub anyway: nothing to keep awake, and nothing more over the Wi-Fi to this screen)
    // At rest, and the camera itself may stop too: its Wi-Fi is needed for the one being watched. (wake() asks for it again; its last picture stays meanwhile.)
    me.free = function () {
      if (!resting || !on) return; if (top) { var old = top; old.gone = true; old.stop(); } top = null; live = false;
      api('POST', '/api/live/done', { id: id, q: 'sub' }).catch(function () {});
    };
    // The parked one keeps the camera going until the new one plays.
    me.wake = function () {
      if (!resting || !on) return; resting = false; var old = top; if (old) { old.gone = true; setTimeout(old.stop, 4000); }
      top = null; live = false; begin(); top = one(want(), take, gone);
    };
    me.stats = function () { return (live ? top : soft).stats(); };
    me.stop = function () { if (!on) return; if (live && !resting) soft.keep(top.video); on = false; clearTimeout(retry); clearTimeout(slow); clearInterval(beat); clearInterval(check); drop(); if (top) top.stop(); soft.stop(); };
    beat = setInterval(function () { if (live && !resting) soft.keep(top.video); }, 20000); // (seldom: copying a picture holds the others up for a moment, and it's kept anyway when a camera lets go)
    // Is the sharp one too much for this screen? And when it's on the small one: can it have the sharp one (again)?
    if (sharp) check = setInterval(function () {
      if (!live || resting || next || !top || document.hidden) { poor = 0; return; }
      var s = top.stats(), r = box.getBoundingClientRect(), n = Date.now();
      if (top.kind === 'main') {
        if (r.bottom < 40 || r.top > innerHeight - 40 || n - turnAt < 15000) { poor = 0; return; }
        poor = (s.quick ? s.fps >= 8 && s.shown < s.fps * 0.7 : s.skipped > 30) || (s.behind > 3 && s.away < 1) ? poor + 1 : 0;
        if (poor >= 3 || s.lately >= 4) { poor = 0; smallTill[mine] = n + 1800000; asked = n; console.log('[camera] ' + id + ' the sharp picture is too much for this screen: the small one'); change('sub'); }
      } else if (want() === 'best' && n - asked > 60000) { asked = n; api('GET', '/api/live/status?id=' + encodeURIComponent(id) + '&q=sub').then(function (j) { if (j.best === 'main' && top && top.kind !== 'main') change('best'); }, function () { /* next time */ }); }
    }, 5000);
    begin(); run();
    return me;
  }
  // Full screen: the same picture as on the page (playNow). Sharp where that comes smoothly; "as live as possible and as smooth as possible" (28 December 2026) goes first.
  var camMore = false; // a tap on the line at the top says more: for finding out why a camera stutters
  $('camFullNote').addEventListener('click', function (e) { e.stopPropagation(); camMore = !camMore; });
  function fullHome(box, id) {
    var note = $('camFullNote'), on = true, freed = false, d = state.devices[id], one = isBattery(d) || !!(d.info && d.info.cloud); note.textContent = one ? 'Starting live view… (Arlo takes a few seconds)' : 'Starting live view…';
    var up1 = false, said1 = false, asked = 0;
    var say = function (s, msg) { up1 = s === 'live'; said1 = said1 || up1 || s === 'error'; if (one && s === 'hold' && said1) return; if (one && s === 'error' && !livePlain(msg)) return why(); note.textContent = s === 'live' ? 'Live' : s === 'error' ? livePlain(msg) || 'Reconnecting…' : s === 'hold' ? 'One moment…' : 'Starting live view…'; };
    // An Arlo that isn't there: what the hub is doing about it, rather than only "Reconnecting…". A tap on the line says all of it.
    function why() {
      if (Date.now() - asked < 1500) return; asked = Date.now();
      api('GET', '/api/live/status?id=' + encodeURIComponent(id) + '&q=sub').then(function (r) {
        if (!on || up1) return;
        note.textContent = camMore ? liveWhy(r, d) : r.state === 'live' ? 'One moment…' : 'Not live. Getting the camera back from Arlo' + (r.tries > 1 ? ', try ' + r.tries : '') + (r.step ? ' (' + r.seconds + ' s)' : '');
      }, function () { /* the next one */ });
    }
    var p = window.MediaSource && window.WebSocket ? playNow(box, id, say, 0, 0, true) : play(box, id, 'sub', say);
    var timer = setInterval(function () {
      var s = p.stats();
      // One camera full screen: the Arlos behind it stop, so that the Wi-Fi is all for this one (28 December 2026). Back on the page, they all start again.
      if (!freed) {
        freed = true;
        Object.keys(wall.players).forEach(function (k) { var o = state.devices[k]; if (k !== id && o && (isBattery(o) || (o.info && o.info.cloud)) && wall.players[k].free) wall.players[k].free(); });
      }
      if (one && s.away > 2.5) note.textContent = 'Standing still: nothing from the camera for ' + Math.round(s.away) + ' s';
      else if (one && !up1 && said1) why();
      else if (s.w && p.video.readyState > 1) note.textContent = (one && s.behind > 4 ? '' : 'Live · ') + s.w + '×' + s.h + ' · ' + s.behind.toFixed(1) + ' s behind' +
        (camMore ? (s.quick ? ' · quick' : s.pieces ? ' · in pieces' : ' · plain') + (s.late >= 0.5 ? ' · ' + s.late.toFixed(1) + ' s of it before this screen' : '') + ' · longest wait ' + s.gap.toFixed(1) + ' s · froze ' + s.freezes + '×' + (s.fps ? ' · ' + s.fps + ' pictures a second' : '') + ((state.devices[id] || {}).state && state.devices[id].state.signal != null ? ' · camera Wi-Fi ' + state.devices[id].state.signal + ' of 4' : '') : '');
    }, 1000);
    full = { stop: function () { on = false; clearInterval(timer); p.stop(); }, rest: function () { p.rest(); if (p.free) p.free(); }, wake: function () { p.wake(); }, battery: isBattery(d) };
  }
  // Arrows to turn a camera that can: tap for a step, hold to keep going.
  function turnPad(d) {
    var pad = $('camTurn'), can = has(d, 'turn'); pad.className = can ? 'cam-turn' : 'cam-turn hidden';
    $('camTurnNote').textContent = !can && d.adapter === 'camera' && d.info && d.info.turnNote || '';
    if (!can) return;
    var held = null, going = false, wait = 0, look = function (x, y, step) { turnAt = Date.now(); if (fastWorker) fastWorker.postMessage({ do: 'turn', until: turnAt + 3000 }); return api('POST', '/api/cameras/look', { id: d.id, x: x, y: y, step: !!step }); };
    pad.onpointerdown = function (e) {
      var b = e.target.closest('[data-turn]'); if (!b) return; e.preventDefault();
      try { pad.setPointerCapture(e.pointerId); } catch (er) { /* fine without */ }
      var v = b.getAttribute('data-turn').split(','); held = b; b.classList.add('on'); look(Number(v[0]), Number(v[1]), true).catch(fail);
      clearTimeout(wait); wait = setTimeout(function () { if (held !== b) return; going = true; look(Number(v[0]), Number(v[1])).catch(fail); }, 700);
    };
    pad.onpointerup = pad.onpointercancel = function () { if (!held) return; clearTimeout(wait); held.classList.remove('on'); held = null; if (going) { going = false; look(0, 0).catch(function () {}); } };
  }
  // Nothing behind a full-screen picture plays or is drawn (body.cam-open): the whole tablet for the one you're looking at.
  function wallRest(on) { document.body.classList.toggle('cam-open', on); Object.keys(wall.players).forEach(function (k) { if (on) wall.players[k].rest(); else wall.players[k].wake(); }); }
  // "I don't want to lose too much battery on my Arlos" (1 January 2027). Live is what costs it, so that only runs while somebody is there: with the page out of sight (the phone put away) every
  // camera lets go, and with nobody touching the screen for five minutes the ones on a battery do. Any touch, or coming back, and they go on.
  var napping = '', camsAt = 0; // camsAt: when a camera was last opened (Nova can do that without a touch)
  function nap(why) {
    if (napping || state.page !== 'cameras' && !full) return; var all = why === 'away', hit = false;
    if (full) { if (all || full.battery) { full.rest(); hit = true; if (!all) $('camFullNote').textContent = 'Paused to save its battery. Tap to go on'; } }
    Object.keys(wall.players).forEach(function (k) { var d = state.devices[k], p = wall.players[k]; if (!d || !(all || isBattery(d))) return; hit = true; p.rest(); if (p.free) p.free(); if (all || full) return; var t = $('camWall').querySelector('[data-wall="' + k + '"] .cam-msg'); if (t) { t.className = 'cam-msg soft'; t.textContent = 'Paused'; } });
    if (hit) napping = why;
  }
  function unnap() { if (!napping) return; napping = ''; if (full) { full.wake(); return; } Object.keys(wall.players).forEach(function (k) { wall.players[k].wake(); }); }
  var hideNap = 0; document.addEventListener('visibilitychange', function () { clearTimeout(hideNap); if (document.hidden) hideNap = setTimeout(function () { if (document.hidden) nap('away'); }, 4000); else unnap(); });
  document.addEventListener('pointerdown', function () { if (napping === 'still') unnap(); }, true);
  setInterval(function () { if (!document.hidden && !doorbellOpen() && Date.now() - Math.max(lastTouch, camsAt) > (window.HubNap || 5 * 60000)) nap('still'); }, 5000);
  function closeCamFull() { if ($('camTurn').onpointerup) $('camTurn').onpointerup(); $('camTurn').className = 'cam-turn hidden'; $('camTurnNote').textContent = ''; if (full) { full.stop(); wallRest(false); } full = null; afterAway($('camFull'), function () { $('camFullBox').innerHTML = ''; }); $('camFull').className = 'cam-full hidden'; if (window.HubZoom) window.HubZoom.full.reset(); }
  $('camFullClose').addEventListener('click', closeCamFull);

  // ---------- The wall tablet's own front camera (core/tabletcam.js) ----------
  // On a phone: ask for the PIN, then show the pictures as they come.
  if (!onTablet()) $('tabletCamBtn').classList.remove('hidden');
  $('tabletCamBtn').addEventListener('click', function () { openTabletCam(this); });
  var tcamAsked = false;
  function openTabletCam(btn) { // btn: what was tapped, the button on the Cameras page or the widget on a phone's home page
    if (tcamAsked) return;
    if (!(state.security && state.security.pin)) return toast('Set a PIN first (Settings → Kids\' internet), so only you can look through the camera.', true);
    tcamAsked = btn.disabled = true;
    askPin('Enter the PIN to see through the tablet\'s camera.').then(function () {
      closeCamFull(); wallRest(true); // the other cameras leave the Wi-Fi and the tablet to this one
      $('camFullName').textContent = 'Hub tablet'; $('camFullNote').textContent = 'Switching the camera on…';
      $('camFull').className = 'cam-full';
      var on = true, id = null, img = null, url = null;
      var leave = function () { if (id) { fetch('/api/tabletcam/leave', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id }) }).catch(function () {}); id = null; } };
      var talk = null, talkOff = function () { if (!talk) return; talk.stop(); talk = null; $('tcamTalk').textContent = '🎤 Talk'; $('tcamTalk').classList.remove('talking'); };
      var tell = function (yes) { return api('POST', '/api/tabletcam/talk', { id: id, on: yes }); };
      full = { talk: function () {
        if (!id) return;
        if (talk) { talkOff(); return tell(false).catch(function () {}); }
        $('tcamTalk').disabled = true;
        tell(true).then(function () {
          if (!on) return;
          talk = talkLink(id); $('tcamTalk').textContent = '● Talking (tap to stop)'; $('tcamTalk').classList.add('talking');
          return talk.ready;
        }).catch(function (e) { talkOff(); if (id) tell(false).catch(function () {}); toast(e.message, true); }).then(function () { $('tcamTalk').disabled = false; });
      }, stop: function () { on = false; talkOff(); $('tcamTalk').classList.add('hidden'); leave(); document.removeEventListener('visibilitychange', hid); if (url) URL.revokeObjectURL(url); } };
      var hid = function () { if (document.hidden && on) closeCamFull(); }; // phone put away: camera off
      document.addEventListener('visibilitychange', hid);
      var over = function (why) { if (!on) return; on = false; id = null; talkOff(); $('tcamTalk').classList.add('hidden'); $('camFullNote').textContent = why; if (img) img.style.opacity = '.35'; };
      // One picture, and when it's there the next. Gives the address that is no longer needed back to the browser.
      var show = function (src, seq) {
        var old = url; url = src;
        if (!img) { img = document.createElement('img'); img.alt = 'What the tablet sees'; $('camFullBox').innerHTML = ''; $('camFullBox').appendChild(img); }
        img.onload = img.onerror = function () { if (old) URL.revokeObjectURL(old); next(seq, 0); };
        img.src = url; $('camFullNote').textContent = 'Live'; $('tcamTalk').classList.remove('hidden');
      };
      var next = function (after, tries) {
        if (!on) return;
        fetch('/api/tabletcam/next', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id, after: after }) }).then(function (r) {
          if (r.status !== 200) return r.json().then(function (j) { over(j.error || 'The camera has stopped.'); });
          var seq = Number(r.headers.get('X-Seq'));
          return r.blob().then(function (b) {
            if (on) show(URL.createObjectURL(b), seq);
          });
        }).catch(function () { if (tries > 5) return over('Lost the connection to the hub.'); setTimeout(function () { next(after, tries + 1); }, 1000); });
      };
      return api('POST', '/api/tabletcam/start', {}).then(function (j) { id = j.id; if (!on) return leave(); if (j.jpg) show('data:image/jpeg;base64,' + j.jpg, j.seq); else next(0, 0); }, function (e) { over(e.message); });
    }).catch(function () {}).then(function () { tcamAsked = btn.disabled = false; lockAgain(); });
  }
  $('tcamTalk').addEventListener('click', function () { if (full && full.talk) full.talk(); });

  // Talking through the tablet: this end's microphone out, the other end's sound in. Returns { stop }.
  // A phone on the hub's plain http address has no microphone in the page, so there the Home app listens instead (HubApp.micStart).
  var RATE = 16000;
  function openMic(onPcm) {
    if (window.HubApp && HubApp.micStart && !onTablet()) return new Promise(function (ok, no) {
      window.hubMic = function (b64, err) {
        if (err) return no(new Error(err));
        ok(function () { window.hubMic = null; HubApp.micStop(); });
        if (!b64) return;
        var s = atob(b64), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
        onPcm(new Int16Array(u.buffer));
      };
      HubApp.micStart();
    });
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error(window.HubApp ? 'Talking needs the newest Home app on this phone.' : 'Talking works from the Home app on your phone, not from the browser.'));
    return navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (st) {
      var AC = window.AudioContext || window.webkitAudioContext, c = new AC(), src = c.createMediaStreamSource(st), n = c.createScriptProcessor(4096, 1, 1), step = c.sampleRate / RATE, at = 0, sum = 0, cnt = 0;
      n.onaudioprocess = function (e) {
        var d = e.inputBuffer.getChannelData(0), out = [];
        for (var i = 0; i < d.length; i++) { sum += d[i]; cnt++; at++; if (at >= step) { at -= step; out.push(Math.max(-1, Math.min(1, sum / cnt)) * 32767); sum = cnt = 0; } }
        onPcm(Int16Array.from(out));
      };
      src.connect(n); n.connect(c.destination);
      if (c.resume) c.resume();
      return function () { n.onaudioprocess = null; st.getTracks().forEach(function (t) { t.stop(); }); c.close(); };
    }, function () { throw new Error('The microphone isn\'t allowed.'); });
  }
  function talkLink(who, onHeard) {
    var AC = window.AudioContext || window.webkitAudioContext, out = new AC(), on = true, stopMic = null, queue = [], sending = false, playAt = 0, loudAt = 0;
    if (out.resume) out.resume();
    var send = function () {
      if (!on || sending || !queue.length) return;
      var n = queue.reduce(function (a, b) { return a + b.length; }, 0), all = new Int16Array(n), at = 0;
      queue.forEach(function (q) { all.set(q, at); at += q.length; }); queue = []; sending = true;
      if (n > RATE) all = all.slice(n - RATE); // fell behind: only the last second matters
      fetch('/api/tabletcam/sound', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Cam-Key': who }, body: all.buffer }).catch(function () {}).then(function () { sending = false; send(); });
    };
    var play = function (pcm) {
      var b = out.createBuffer(1, pcm.length, RATE), d = b.getChannelData(0), top = 0;
      for (var i = 0; i < pcm.length; i++) { d[i] = pcm[i] / 32768; if (Math.abs(d[i]) > top) top = Math.abs(d[i]); }
      if (playAt - out.currentTime > 0.8) return; // too far behind: skip a piece to catch up
      if (playAt < out.currentTime + 0.02) playAt = out.currentTime + 0.12;
      var s = out.createBufferSource(); s.buffer = b; s.connect(out.destination); s.start(playAt); playAt += b.duration;
      if (top > 0.04) loudAt = Date.now() + (playAt - out.currentTime) * 1000 + 250;
      if (onHeard) onHeard(top > 0.04 ? (playAt - out.currentTime) * 1000 + 600 : 0);
    };
    var hear = function (after, tries) {
      if (!on) return;
      fetch('/api/tabletcam/hear', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ who: who, after: after }) }).then(function (r) {
        if (r.status !== 200) return;
        return r.arrayBuffer().then(function (b) { if (!on) return; if (b.byteLength) play(new Int16Array(b)); hear(Number(r.headers.get('X-Seq')), 0); });
      }).catch(function () { if (tries < 5) setTimeout(function () { hear(after, tries + 1); }, 500); });
    };
    hear(0, 0);
    var link = { stop: function () { if (!on) return; on = false; if (stopMic) stopMic(); out.close(); } };
    link.ready = openMic(function (pcm) {
      if (!on) return;
      // The tablet's speaker is right beside its microphone: turn it down while the phone's voice is playing, so you don't hear yourself.
      if (onTablet() && Date.now() < loudAt) for (var i = 0; i < pcm.length; i++) pcm[i] = pcm[i] * 0.12;
      queue.push(pcm); send();
    }).then(function (f) { if (on) stopMic = f; else f(); }, function (e) { link.stop(); throw e; });
    return link;
  }

  // On the tablet: camera on, a message across the top for as long as it is, and a picture about five times a second.
  var tcam = null;
  function openFrontCam(want) { // want: another size than the one for looking through it from a phone (selfie.js)
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('This tablet\'s browser can\'t use the camera.'));
    return navigator.mediaDevices.getUserMedia({ audio: false, video: Object.assign({ facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 10, max: 15 } }, want) })
      .catch(function (e) { throw new Error(/NotAllowed|Permission|Security/i.test(e.name) ? 'The camera isn\'t allowed yet. On the tablet: Cam Feed → Settings → Allow the front camera.' : /NotFound|Overconstrained/i.test(e.name) ? 'No front camera was found on the tablet.' : 'The tablet\'s camera wouldn\'t start. Another app may be using it.'); });
  }
  function jpegOf(cv) { var s = atob(cv.toDataURL('image/jpeg', 0.6).split(',')[1]), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function tcamEnd(why) {
    var c = tcam; if (!c) return; tcam = null;
    tcamTalk(c, false);
    if (c.stream) c.stream.getTracks().forEach(function (t) { t.stop(); });
    $('tcamOn').className = 'tcam-on hidden';
    if (why) fetch('/api/tabletcam/refuse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: c.key, why: why }) }).catch(function () {});
  }
  function tcamTalk(c, on) {
    $('tcamSaid').textContent = on ? 'Someone is watching and talking. They can hear you' : 'Someone is looking through this tablet';
    if (!on) { if (c.talk) c.talk.stop(); c.talk = null; if (c.vol != null) { HubApp.setVolume(c.vol); c.vol = null; } return; }
    if (c.talk) return;
    volFree(); var a = appVolume(); if (a && a.volume() < 50) { c.vol = a.volume(); a.setVolume(50); } // loud enough to hear, then back to how it was
    c.talk = talkLink(c.key, function (ms) { if (ms && window.HubVoice) HubVoice.muteFor(ms); }); // Nova doesn't answer the phone's voice
    c.talk.ready.catch(function () { $('tcamSaid').textContent = 'Someone is watching and talking. They can\'t hear you: the microphone isn\'t allowed'; });
  }
  function tabletCamMsg(m) {
    if (!onTablet() || document.hidden) return;
    if (m.on && tcam && tcam.key === m.key) return tcamTalk(tcam, m.talk);
    tcamEnd();
    if (!m.on) return;
    // The hand that turns the music (hands.js) hands its camera over: it's on already, and switching it off and on again takes a second or more. It takes one up again afterwards.
    var c = tcam = { key: m.key, stream: null }, bad = 0, has = window.HubHand && HubHand.give(), cam = has ? Promise.resolve(has) : openFrontCam(); // (asked for before anything else: it's what takes longest)
    try { if (window.HubApp && HubApp.closeSite) HubApp.closeSite(); } catch (e) {} // YouTube's window would hide the message
    $('tcamOn').className = 'tcam-on'; tcamTalk(c, false);
    try { chirp(); } catch (e) {}
    cam.then(function (st) {
      if (tcam !== c) return st.getTracks().forEach(function (t) { t.stop(); });
      c.stream = st;
      var v = document.createElement('video'), cv = document.createElement('canvas');
      v.muted = true; v.playsInline = true; v.srcObject = st;
      var shoot = function () {
        if (tcam !== c) return;
        var t0 = Date.now(), again = function () { setTimeout(shoot, Math.max(20, 200 - (Date.now() - t0))); };
        if (!v.videoWidth) return again();
        var k = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
        cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
        cv.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0, cv.width, cv.height);
        // (not toBlob: that waits until the page has nothing else to do, which with the home page's moving lights can take a second for every picture)
        fetch('/api/tabletcam/frame', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Cam-Key': c.key }, body: jpegOf(cv) })
          .then(function (r) { if (r.status === 410) return tcam === c && tcamEnd(); bad = 0; again(); }, function () { if (++bad > 5) return tcam === c && tcamEnd(); again(); });
      };
      return v.play().then(shoot);
    }).catch(function (e) { if (tcam === c) tcamEnd(e.message || 'The tablet\'s camera wouldn\'t start.'); });
  }
  $('tcamStop').addEventListener('click', function () { tcamEnd('Someone at the tablet stopped the camera.'); });

  // ======================================================================
  // Doorbell: chime, wake the screen, live view
  // ======================================================================
  var audioCtx = null, bell = null;
  function audio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  // Browsers only allow sound after the first touch; Fully Kiosk's "Autoplay audio" setting lifts that.
  document.addEventListener('pointerdown', function unlock() { audio(); document.removeEventListener('pointerdown', unlock); });
  // Plays the doorbell chime; resolves false if this browser won't make a sound yet.
  function chime() {
    var ctx = audio(), vol = state.settings.chimeVolume != null ? Number(state.settings.chimeVolume) : 0.8;
    if (!vol) return Promise.resolve(true);
    if (!ctx) return Promise.resolve(false);
    if (ctx.state === 'running') { dingDong(ctx, vol, 4); return Promise.resolve(true); }
    return Promise.race([ctx.resume(), new Promise(function (r) { setTimeout(r, 300); })]).then(function () {
      if (ctx.state !== 'running') return false; // not queued up, or it would chime at the next touch
      dingDong(ctx, vol, 4); return true;
    }, function () { return false; });
  }
  // times: how many ding-dongs, 2.4 seconds apart. Four are ten seconds.
  var bellOut = null;
  function dingDong(ctx, vol, times) {
    stopChime();
    var all = bellOut = ctx.createGain(); all.connect(ctx.destination);
    var strike = function (freq, at) {
      [1, 2.76, 5.4].forEach(function (mult, i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq * mult;
        var peak = vol * [0.5, 0.18, 0.07][i];
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(peak, at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, at + [2.2, 1.2, 0.6][i]);
        o.connect(g); g.connect(all);
        o.start(at); o.stop(at + 2.4);
      });
    };
    var t = ctx.currentTime + 0.05;
    for (var i = 0; i < (times || 1); i++) { strike(659.25, t + i * 2.4); strike(523.25, t + i * 2.4 + 0.65); } // ding … dong
  }
  function stopChime() { if (bellOut) { try { bellOut.disconnect(); } catch (e) {} bellOut = null; } }
  function doorbellOpen() { return $('doorbell').className === 'doorbell'; }
  function ring(ev) {
    roofStop();
    wakeUntil = Date.now() + 5 * 60000;
    if (window.HubVoice) HubVoice.pause(true); // the chime shouldn't count as talking
    try { if (window.fully) { if (fully.turnScreenOn) fully.turnScreenOn(); if (fully.bringToForeground) fully.bringToForeground(); } } catch (e) {}
    if (ownLoud('bell')) volHold(11000);
    chime().then(function (ok) { if (ok && isWall()) api('POST', '/api/doorbell/chimed', {}).catch(function () {}); });
    try { if (window.HubApp && HubApp.closeSite) HubApp.closeSite(); } catch (e) {} // YouTube's window would be in front
    closeCamFull();
    if (bell && bell.player) bell.player.stop();
    clearTimeout(bell && bell.timer);
    var d = state.devices[ev.id];
    $('doorbellSub').textContent = (d ? d.name : ev.name || 'Doorbell') + ' · ' + hm(new Date(ev.at || Date.now())) + (ev.test ? ' · test ring' : '');
    $('doorbellApp').className = d && has(d, 'app') ? 'btn big light' : 'hidden';
    var box = $('doorbellBox');
    // Never the last picture first: it looks like now, and it isn't. Only when there's still no live view after a good while.
    box.innerHTML = d ? '<div class="bell-msg wait">' + (canLive(d) ? 'Going live…' : '') + '</div>' : '';
    var old = function () { if (bell !== b || b.live || box.querySelector('img')) return; var i = document.createElement('img'); i.alt = ''; i.onerror = function () { i.style.display = 'none'; }; i.src = '/api/devices/' + encodeURIComponent(d.id) + '/snapshot?t=' + Date.now(); box.insertBefore(i, box.firstChild); };
    $('doorbell').className = 'doorbell';
    tick();
    // The chime rings for ten seconds. The live picture stays for twenty from when it starts (a battery doorbell needs a few to wake),
    // then it all goes away by itself; if it never starts, the last picture goes after 40. "Keep watching" gives it three minutes.
    var b = bell = { timer: setTimeout(closeDoorbell, d && canLive(d) ? BELL_WAIT : BELL_LIVE), at: Date.now() };
    $('doorbellKeep').className = 'btn big light';
    b.player = d && canLive(d) ? playNow(box, d.id, function (s, msg) {
      var m = box.querySelector('.bell-msg');
      if (m && (s === 'live' || !b.live)) { m.className = 'bell-msg' + (s === 'live' || b.old ? '' : ' wait'); m.textContent = s === 'live' ? '' : b.old ? 'An older picture · still trying to go live' : 'Going live…'; }
      if (s === 'live') { var i = box.querySelector('img'); if (i) i.remove(); }
      if (s === 'live' && !b.live && bell === b) { b.live = true; if (!b.keep) { clearTimeout(b.timer); b.timer = setTimeout(closeDoorbell, BELL_LIVE); } }
    }, 1500, 200) : null;
    if (d) { if (b.player) setTimeout(function () { b.old = true; old(); }, 15000); else old(); }
  }
  var BELL_LIVE = 20000, BELL_WAIT = 40000;
  function closeDoorbell() {
    if (bell) {
      clearTimeout(bell.timer); if (bell.player) bell.player.stop();
      if (Date.now() - bell.at < 11000) { stopChime(); if (!timerAlert) volFree(); if (isWall()) api('POST', '/api/doorbell/stop', {}).catch(function () {}); }
      wakeUntil = Math.min(wakeUntil, Date.now() + 15000); // and the screen can go dark again at night
    }
    bell = null;
    if (window.HubVoice) HubVoice.pause(false);
    $('doorbell').className = 'doorbell hidden'; if (window.HubZoom) window.HubZoom.bell.reset();
    $('doorbellBox').innerHTML = '';
  }
  $('doorbellKeep').addEventListener('click', function () {
    if (!bell) return;
    bell.keep = true; clearTimeout(bell.timer); bell.timer = setTimeout(closeDoorbell, 3 * 60000); this.className = 'hidden';
  });
  $('doorbellClose').addEventListener('click', closeDoorbell);
  $('doorbellApp').addEventListener('click', function () { launchApp('com.arlo.app'); });

  // ======================================================================
  // Calendar
  // ======================================================================
  function connectCard(what) {
    var g = state.google;
    return '<div class="card connect-card"><h2>' + esc(what) + '</h2><p>' +
      (g.configured ? 'Sign in with Google to see your calendar and share the shopping list with your phone.' : 'Connect your Google account once (about 10 minutes, step by step in Settings → More → Connections). Then your calendar and shopping list show here and stay in step with your phone.') +
      '</p><button class="btn primary big" data-open-settings="google">' + (g.configured ? 'Sign in with Google' : 'Set up Google') + '</button></div>';
  }
  function dayLabel(dateStr) {
    var d = new Date(dateStr + 'T12:00:00'), today = ymd(new Date()), tom = ymd(new Date(Date.now() + 86400000));
    if (dateStr === today) return 'Today';
    if (dateStr === tom) return 'Tomorrow';
    return d.toLocaleDateString([], { weekday: 'long' });
  }
  var TG_H = 52; // pixels per hour in the Day and Week views
  function weekDays(d) {
    var mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)), out = [];
    for (var i = 0; i < 7; i++) out.push(ymd(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i)));
    return out;
  }
  function weekTitle(d) {
    var w = weekDays(d), a = new Date(w[0] + 'T12:00:00'), z = new Date(w[6] + 'T12:00:00');
    return a.toLocaleDateString([], { day: 'numeric', month: 'short' }) + (innerWidth < 700 ? '–' : ' – ') + z.toLocaleDateString([], innerWidth < 700 ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  }
  // Day and week: all-day events across the top, then an hour grid with each event placed at its time.
  function timeGrid(days, byDay, todayStr) {
    var h = '<div class="tg"><div class="tg-head"><span class="tg-gut"></span>' + days.map(function (d) {
      var dt = new Date(d + 'T12:00:00');
      return '<button data-day-open="' + d + '" class="tg-day' + (d === todayStr ? ' today' : '') + '"><small>' + esc(dt.toLocaleDateString([], { weekday: 'short' })) + '</small><b>' + dt.getDate() + '</b></button>';
    }).join('') + '</div>';
    var anyAll = days.some(function (d) { return (byDay[d] || []).some(function (e) { return e.allDay; }); });
    if (anyAll) h += '<div class="tg-all"><span class="tg-gut">all day</span>' + days.map(function (d) {
      return '<div class="tg-col">' + (byDay[d] || []).filter(function (e) { return e.allDay; }).map(function (e) { return evChip(e, ''); }).join('') + '</div>';
    }).join('') + '</div>';
    h += '<div class="tg-scroll"><div class="tg-body" style="height:' + (24 * TG_H) + 'px"><div class="tg-gut tg-hours">';
    for (var i = 0; i < 24; i++) h += '<span style="top:' + (i * TG_H) + 'px">' + (i === 0 ? '' : esc(new Date(2000, 0, 1, i).toLocaleTimeString([], { hour: 'numeric' }).toLowerCase())) + '</span>';
    h += '</div>' + days.map(function (d) {
      var evs = (byDay[d] || []).filter(function (e) { return !e.allDay; }).map(function (e) {
        var s = new Date(e.start), en = new Date(e.end || e.start), top = (s.getHours() + s.getMinutes() / 60) * TG_H;
        var len = Math.max(0.5, (en - s) / 3600000); if (ymd(en) !== d && en > s) len = 24 - top / TG_H;
        return { e: e, top: top, h: Math.max(22, len * TG_H - 2), s: s.getTime(), z: Math.max(en.getTime(), s.getTime() + 1800000), lane: 0, lanes: 1 };
      }).sort(function (a, b) { return a.s - b.s; });
      // side-by-side lanes for overlapping events
      var group = [];
      evs.forEach(function (x) {
        if (group.length && x.s >= Math.max.apply(null, group.map(function (y) { return y.z; }))) { group.forEach(function (y) { y.lanes = Math.max.apply(null, group.map(function (q) { return q.lane; })) + 1; }); group = []; }
        var used = group.filter(function (y) { return y.z > x.s; }).map(function (y) { return y.lane; });
        while (used.indexOf(x.lane) >= 0) x.lane++;
        group.push(x);
      });
      group.forEach(function (y) { y.lanes = Math.max.apply(null, group.map(function (q) { return q.lane; })) + 1; });
      var line = d === todayStr ? '<i class="tg-now" style="top:' + ((new Date().getHours() + new Date().getMinutes() / 60) * TG_H) + 'px"></i>' : '';
      return '<div class="tg-col" data-day-open="' + d + '">' + line + evs.map(function (x) {
        return evChip(x.e, 'top:' + x.top + 'px;height:' + x.h + 'px;left:' + (x.lane / x.lanes * 100) + '%;width:' + (100 / x.lanes) + '%');
      }).join('') + '</div>';
    }).join('') + '</div></div></div></div>';
    return h;
  }
  function evChip(e, pos) {
    return '<div class="tg-ev" style="' + pos + ';border-left-color:' + esc(e.color) + '"><b>' + esc(e.title) + '</b>' + (e.allDay ? '' : '<span>' + esc(hm(new Date(e.start))) + (e.location ? ' · ' + esc(e.location) : '') + '</span>') +
      (e.writable ? '<button class="del" data-del-event="' + esc(e.id) + '" data-cal="' + esc(e.calendarId) + '" aria-label="Delete">×</button>' : '') + '</div>';
  }
  // Full-screen month calendar: every day of the month with its events, and the chosen day's list on the right.
  function renderCalendar() {
    var g = state.google;
    if (!g.signedIn) { put($('calBody'), connectCard('Calendar')); return; }
    var now = new Date(), todayStr = ymd(now);
    var m = new Date(now.getFullYear(), now.getMonth() + (state.calMonth || 0), 1);
    var byDay = {};
    g.events.forEach(function (e) {
      // An all-day event over several days shows on each of them.
      if (e.allDay) {
        var s = new Date(e.start + 'T12:00:00'), end = new Date(e.end + 'T12:00:00');
        for (var d = s; d < end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) // (not 24 hours on: the clocks change)
          (byDay[ymd(d)] = byDay[ymd(d)] || []).push(e);
      } else (byDay[eventDay(e)] = byDay[eventDay(e)] || []).push(e);
    });
    if (!state.calDay || ((state.calView || 'month') === 'month' && state.calDay.slice(0, 7) !== ymd(m).slice(0, 7))) state.calDay = (state.calMonth || 0) === 0 ? todayStr : ymd(m);
    var start = new Date(m.getFullYear(), m.getMonth(), 1);
    start = new Date(start.getFullYear(), start.getMonth(), 1 - ((start.getDay() + 6) % 7)); // Monday on or before the 1st
    var weeks = Math.ceil((((new Date(m.getFullYear(), m.getMonth() + 1, 0)).getDate()) + ((new Date(m.getFullYear(), m.getMonth(), 1).getDay() + 6) % 7)) / 7);
    var view = state.calView || 'month', anchor = new Date(state.calDay + 'T12:00:00');
    var long = innerWidth < 700 ? 'short' : 'long'; // (on a phone there is no room for "Saturday, 2 January" beside the buttons)
    var title = view === 'month' ? m.toLocaleDateString([], { month: long, year: 'numeric' }) :
      view === 'day' ? anchor.toLocaleDateString([], { weekday: long, day: 'numeric', month: long }) : weekTitle(anchor);
    var head = '<div class="mcal-head"><button class="btn" data-cal-prev aria-label="Previous">‹</button>' +
      '<h2>' + esc(title) + '</h2><button class="btn" data-cal-next aria-label="Next">›</button>' +
      '<button class="btn" data-cal-today>Today</button><span class="spacer"></span>' +
      '<span class="seg">' + [['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(function (v) { return '<button data-cal-view="' + v[0] + '" class="' + (view === v[0] ? 'sel' : '') + '">' + v[1] + '</button>'; }).join('') + '</span>' +
      '<button class="btn primary" data-add-event>＋ Add event</button></div>';
    if (view !== 'month') {
      var was = $('calBody').querySelector('.tg-scroll'), kept = !anew && was && was.hubDay === view + title && state.calScroll !== null ? was.scrollTop : null;
      if (!put($('calBody'), '<div class="mcal"><div class="mcal-main">' + head + timeGrid(view === 'day' ? [ymd(anchor)] : weekDays(anchor), byDay, todayStr) + '</div></div>' + (g.error ? '<div class="error">' + esc(g.error) + '</div>' : ''))) return;
      var sc = $('calBody').querySelector('.tg-scroll');
      if (sc) { sc.scrollTop = kept != null ? kept : state.calScroll != null ? state.calScroll : Math.max(6, now.getHours() - 1) * TG_H; sc.hubDay = view + title; }
      if (state.calScroll === null) state.calScroll = undefined; // chosen again just now: done
      return;
    }
    var h = '<div class="mcal"><div class="mcal-main">' + head +
      '<div class="mcal-dow">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div>' +
      '<div class="mcal-grid" style="grid-template-rows:repeat(' + weeks + ',1fr)">';
    for (var i = 0; i < weeks * 7; i++) {
      var dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), d = ymd(dt), evs = byDay[d] || [];
      h += '<button data-day="' + d + '" class="mcal-cell' + (dt.getMonth() !== m.getMonth() ? ' other' : '') + (d === todayStr ? ' today' : '') + (d === state.calDay ? ' sel' : '') + '">' +
        '<b>' + dt.getDate() + '</b>' + evs.slice(0, 3).map(function (e) {
          return '<span class="mcal-ev" style="border-left-color:' + esc(e.color) + '">' + (e.allDay ? '' : esc(hm(new Date(e.start)).replace(/ ?([ap])m$/i, '$1').toLowerCase()) + ' ') + esc(e.title) + '</span>';
        }).join('') + (evs.length > 3 ? '<span class="mcal-more">+' + (evs.length - 3) + ' more</span>' : '') + '</button>';
    }
    h += '</div></div><div class="mcal-side card">';
    var sel = byDay[state.calDay] || [];
    h += '<div class="daybox-head">' + esc(dayLabel(state.calDay)) + '<span class="muted" style="font-weight:600;margin-left:8px">' +
      esc(new Date(state.calDay + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'long' })) + '</span></div>' +
      (sel.length ? sel.map(function (e) {
        return '<div class="slot"><div class="when">' + (e.allDay ? 'All day' : esc(hm(new Date(e.start))) + '<small>to ' + esc(hm(new Date(e.end))) + '</small>') + '</div>' +
          '<span class="bar" style="background:' + esc(e.color) + '"></span><div class="what"><b>' + esc(e.title) + '</b><span>' + esc([e.location, e.calendar].filter(Boolean).join(' · ')) + '</span></div>' +
          (e.writable ? '<button class="del" data-del-event="' + esc(e.id) + '" data-cal="' + esc(e.calendarId) + '" aria-label="Delete">×</button>' : '') + '</div>';
      }).join('') : '<div class="slot none">Nothing on</div>') +
      '<div style="padding:12px 16px"><button class="btn" data-add-event>＋ Add to this day</button></div></div></div>' +
      (g.error ? '<div class="error">' + esc(g.error) + '</div>' : '');
    put($('calBody'), h);
  }
  $('calBody').addEventListener('click', function (e) {
    var b;
    var sc0 = $('calBody').querySelector('.tg-scroll'); if (sc0) state.calScroll = sc0.scrollTop;
    var step = function (dir) {
      var v = state.calView || 'month';
      if (v === 'month') { state.calMonth = (state.calMonth || 0) + dir; return renderCalendar(); }
      var a = new Date((state.calDay || ymd(new Date())) + 'T12:00:00'); a.setDate(a.getDate() + dir * (v === 'week' ? 7 : 1));
      state.calDay = ymd(a); var n = new Date(); state.calMonth = (a.getFullYear() - n.getFullYear()) * 12 + a.getMonth() - n.getMonth();
      renderCalendar();
    };
    if (e.target.closest('[data-cal-prev]')) return step(-1);
    if (e.target.closest('[data-cal-next]')) return step(1);
    if (e.target.closest('[data-cal-today]')) { state.calMonth = 0; state.calDay = null; return renderCalendar(); }
    if ((b = e.target.closest('[data-cal-view]'))) { state.calView = b.getAttribute('data-cal-view'); state.calScroll = null; try { localStorage.setItem('calView', state.calView); } catch (er) {} return renderCalendar(); }
    if ((b = e.target.closest('[data-day-open]')) && !e.target.closest('[data-del-event]')) {
      state.calDay = b.getAttribute('data-day-open');
      if (b.classList.contains('tg-day')) { state.calView = 'day'; state.calScroll = null; }
      else return;
      return renderCalendar();
    }
    if ((b = e.target.closest('[data-day]'))) {
      state.calDay = b.getAttribute('data-day');
      return renderCalendar();
    }
    if (e.target.closest('[data-add-event]')) return openEventSheet(state.calDay);
    if ((b = e.target.closest('[data-del-event]'))) {
      var ev = state.google.events.filter(function (x) { return x.id === b.getAttribute('data-del-event'); })[0];
      if (!confirm('Delete "' + (ev ? ev.title : 'this event') + '"' + (ev && ev.recurringId ? ' and every repeat of it' : '') + ' from the calendar?')) return;
      api('POST', '/api/google/event-delete', { calendarId: b.getAttribute('data-cal'), id: b.getAttribute('data-del-event') }).then(function () { toast('Deleted'); }, function (er) { toast(er.message, true); });
    }
  });
  function openEventSheet(day) {
    var cals = state.google.calendars.filter(function (c) { return c.writable; });
    state.sheetMode = 'event'; state.openId = '_';
    $('sheetBody').innerHTML = '<h2>Add event</h2>' +
      '<label class="block">What<input id="evTitle" placeholder="e.g. Dentist"></label>' +
      '<div class="field-grid"><label>Date<input id="evDate" type="date" value="' + esc(day || ymd(new Date())) + '"></label>' +
      '<label>Calendar<select id="evCal">' + cals.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.primary ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="check-inline"><input id="evAllDay" type="checkbox"> All day</label>' +
      '<div class="field-grid" id="evTimes"><label>Starts<input id="evStart" type="time" value="09:00"></label><label>Ends<input id="evEnd" type="time" value="10:00"></label></div>' +
      '<label class="block">Where (optional)<input id="evWhere"></label>' +
      '<div class="row"><button class="btn primary big" data-act="evSave">Add to calendar</button></div>';
    $('sheet').className = 'sheet';
    $('evAllDay').addEventListener('change', function () { $('evTimes').className = this.checked ? 'field-grid hidden' : 'field-grid'; });
    $('evStart').addEventListener('change', function () {
      var p = this.value.split(':'); if (p.length === 2) $('evEnd').value = pad((+p[0] + 1) % 24) + ':' + p[1];
    });
    setTimeout(function () { $('evTitle').focus(); }, 50);
  }
  function eventClick(a, b) {
    if (a !== 'evSave') return;
    var body = { title: $('evTitle').value, date: $('evDate').value, calendarId: $('evCal').value, location: $('evWhere').value };
    if (!$('evAllDay').checked) { body.start = $('evStart').value; body.end = $('evEnd').value; }
    b.disabled = true;
    api('POST', '/api/google/event', body).then(function () { toast('Added to the calendar'); closeSheets(); }, function (er) { toast(er.message, true); b.disabled = false; });
  }


  // ======================================================================
  // Email (Gmail, read only): inbox list, message view and "new mail" banner
  // ======================================================================
  var mailSel = null, mailMsg = null, mailLoading = false;
  function mailWhen(t) {
    var d = new Date(t), n = new Date();
    return d.toDateString() === n.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }
  // A coloured circle with the sender's first letter, always the same colour for the same sender.
  function mailFace(name) {
    var n = String(name || '?').replace(/^[^a-z0-9]+/i, '') || '?', h = 0; for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 360;
    return '<span class="mail-face" style="background:hsl(' + h + ',48%,42%)" aria-hidden="true">' + esc(n.charAt(0).toUpperCase()) + '</span>';
  }
  function mailDay(at) {
    var d = new Date(at), n = new Date(), days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'This past week' : 'Older';
  }
  // Web addresses run on for lines in a plain-text email: show only which site it is.
  function mailText(t) {
    return esc(String(t || '(No text)').replace(/[ \t\u00a0\u200b-\u200f\u034f\ufeff]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()).replace(/(?:&lt;|\(|\[)?https?:\/\/(?:www\.)?([^\s\/&<>)\]]+)(?:(?!&lt;|&gt;)[^\s<>)\]])*(?:&gt;|\)|\])?/g, '<span class="mail-link">$1</span>');
  }
  function renderMail() {
    var g = state.google;
    if (!g.signedIn) { put($('mailBody'), connectCard('Email')); return; }
    if (!mailOn()) {
      put($('mailBody'), '<div class="card connect-card"><h2>Email</h2><p>The hub needs your OK to read your Gmail. It can only read, never send or delete. Tap below and tick the Gmail box on the Google page.</p>' +
        '<button class="btn primary big" data-g-signin>Allow Gmail</button>' + (onTablet() ? '' : '<p class="muted">Do this on the tablet itself, not on another device.</p>') + '</div>');
      return;
    }
    var m = g.mail, keep = $('mailList') ? $('mailList').scrollTop : 0, view = $('mailBody').querySelector('.mail-view'), read = view && view.hubMail === mailSel ? view.scrollTop : 0, lastDay = '';
    var h = '<div class="page-head"><h2>Inbox</h2>' + (m.unread ? '<span class="chip warn" style="margin-left:12px">' + m.unread + ' unread</span>' : '') +
      '<span style="margin-left:auto"><button class="btn" data-mail-refresh>Refresh</button></span></div>' +
      (m.error ? '<div class="error">' + esc(m.error) + '</div>' : '') +
      '<div class="mail-wrap' + (mailSel ? ' open' : '') + '"><div id="mailList" class="card mail-list">' + (m.items.length ? m.items.map(function (x) {
        var day = mailDay(x.at), head = day !== lastDay ? '<h4>' + day + '</h4>' : ''; lastDay = day;
        return head + '<button class="mail-row' + (x.unread ? ' unread' : '') + (x.id === mailSel ? ' cur' : '') + '" data-mail-open="' + esc(x.id) + '">' + mailFace(x.from) + '<span class="mr-txt"><span class="mr-line"><span class="from">' + esc(x.from) + '</span><span class="when">' + esc(mailWhen(x.at)) + '</span></span>' +
          '<span class="subj">' + esc(x.subject || '(No subject)') + '</span><span class="snip">' + esc(x.snippet) + '</span></span></button>';
      }).join('') : '<div class="empty" style="padding:40px">Inbox is empty.</div>') + '</div>' +
      '<div class="card mail-view">' + (mailMsg && mailMsg.id === mailSel ?
        '<button class="btn back" data-mail-back>← Inbox</button><h2>' + esc(mailMsg.subject || '(No subject)') + '</h2><div class="mail-who">' + mailFace(mailMsg.from) + '<div class="meta"><b>' + esc(mailMsg.from) + '</b>' + (mailMsg.fromAddr && mailMsg.fromAddr !== mailMsg.from ? ' &lt;' + esc(mailMsg.fromAddr) + '&gt;' : '') + '<br>' + esc(mailMsg.date) +
        (mailMsg.attachments.length ? '<br>Attachments (open in Gmail on your phone): ' + esc(mailMsg.attachments.join(', ')) : '') + '</div></div><div class="mail-text">' + mailText(mailMsg.body) + '</div>' :
        mailSel ? '<button class="btn back" data-mail-back>← Inbox</button><div class="empty">' + (mailLoading ? 'Opening…' : 'Couldn\'t open that email.') + '</div>' : '<div class="empty" style="padding:40px">Tap an email to read it.</div>') + '</div></div>';
    if (!put($('mailBody'), h)) return;
    if ($('mailList')) $('mailList').scrollTop = keep;
    view = $('mailBody').querySelector('.mail-view'); view.hubMail = mailMsg && mailMsg.id === mailSel ? mailSel : null; view.scrollTop = read; // an email being read stays where it was
  }
  function openMail(id) {
    mailSel = id; mailMsg = null; mailLoading = true;
    if (state.page !== 'mail') go('mail'); else renderMail();
    return api('GET', '/api/google/mail?id=' + encodeURIComponent(id)).then(function (r) {
      mailLoading = false;
      if (mailSel === id) { mailMsg = r.message; renderMail(); var v = document.querySelector('.mail-view'); if (v) v.scrollTop = 0; }
    }, function (er) { mailLoading = false; toast(er.message, true); renderMail(); });
  }
  $('mailBody').addEventListener('click', function (e) {
    var o = e.target.closest('[data-mail-open]');
    if (o) return openMail(o.getAttribute('data-mail-open'));
    if (e.target.closest('[data-mail-back]')) { mailSel = null; mailMsg = null; return renderMail(); }
    if (e.target.closest('[data-mail-refresh]')) return api('POST', '/api/google/refresh').catch(function (er) { toast(er.message, true); });
  });
  function googleSignIn() {
    return api('POST', '/api/google/signin').then(function (r) {
      // Google doesn't allow signing in inside kiosk browsers, so open Chrome for it.
      if (window.fully && fully.startUrlInBrowser) fully.startUrlInBrowser(r.url);
      else window.open(r.url, '_blank');
      toast('Finish signing in in the browser, then come back here.');
    }, function (er) { toast(er.message, true); });
  }
  document.addEventListener('click', function (e) { if (e.target.closest('[data-g-signin]')) googleSignIn(); });
  // Cards that drop in at the top for new emails, messages and calls: swipe one away, tap it to read it, or it goes by itself.
  var CARD_MS = 10000, READ_MS = 60000;
  // The moving picture behind each kind of card: a scene of its own (scene.js), or for music and TV things sliding and fading (style.css .cfx).
  var SCENE = { mail: 'mail', msg: 'msg', call: 'call', newdev: 'net', announce: 'say', rain: 'rain', storm: 'storm', remind: 'clock' };
  var NOTE = '<svg viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>';
  function cardFx(kind) {
    var h = '', i;
    if (SCENE[kind]) return '<div class="cfx fx-scene" aria-hidden="true"><canvas data-scene="' + SCENE[kind] + '"></canvas></div>';
    if (kind !== 'music' && kind !== 'tv') return '';
    for (i = 0; i < (kind === 'tv' ? 4 : 5); i++) h += '<i class="f' + i + '">' + (kind === 'tv' ? '' : NOTE) + '</i>';
    if (kind === 'music') { h += '<b>'; for (i = 0; i < 48; i++) h += '<s style="animation-delay:-' + (i * 37 % 17) / 10 + 's;animation-duration:' + (9 + i * 23 % 8) / 10 + 's"></s>'; h += '</b>'; }
    return '<div class="cfx fx-' + kind + '" aria-hidden="true">' + h + (kind === 'tv' ? '<b></b>' : '') + '</div>';
  }
  function liveIcon(kind) { return (window.HubScene && HubScene.icons[kind]) || ''; }
  // On the home page of the tablet the cards sit between the time and the temperature, in the middle of that: "so I can still see the time" (29 December 2026), and never
  // over either of them, nor over the music and TV bar: "in between the time and the weather so it's not overlapping them" (2 January 2027).
  function homeGap() {
    var t = $('time'), w = window.innerWidth, left, right, q; if (state.page !== 'home' || w <= 900 || !t || !t.getClientRects().length) return null;
    q = document.createRange(); q.selectNodeContents(t); q = q.getBoundingClientRect(); if (!q.width || q.top >= 90 || q.bottom <= 0) return null;
    left = q.right - slid() + 14; right = homeRight(); right = right < w ? right - 12 : w - left;
    if (w - 2 * left >= 380) right = Math.min(right, w - left); // as far from the right as from the left: in the middle of the screen (29 December 2026)
    return right - left >= 240 ? { left: left, width: Math.min(700, right - left), mid: (left + right) / 2 } : null;
  }
  var pushed = '';
  function noticePlace() {
    var box = $('noticeCards'), nd = $('newDev'), isNew = !nd.classList.contains('hidden'), any = box.firstChild || isNew; if (!any && !pushed) return;
    var g = homeGap(), bar = g && document.querySelector('.playcard:not(.hidden)'), down = bar ? bar.offsetHeight + 7 : 0; // (the bar, and under it the cards)
    // On a phone's home page a card that stays (rain, lightning) has the top to itself: everything else begins under it, and a new device waiting to be allowed under the buttons.
    var up = 0, low = 0, now; if (!g && state.page === 'home' && window.innerWidth <= 900) { [].forEach.call(box.children, function (c) { if (c.classList.contains('stays') && !c.leaving && c.offsetHeight) up += c.offsetHeight + 8; }); if (isNew) low = nd.offsetHeight + 8; }
    now = up || low ? up + ' ' + low : ''; if (now !== pushed) { pushed = now; document.body.style.setProperty('--cards', up + 'px'); document.body.style.setProperty('--under', up + low + 'px'); }
    if (!any) return;
    nd.classList.toggle('mid', !!g); nd.style.left = g ? g.mid - g.width / 2 + 'px' : ''; nd.style.width = g ? g.width + 'px' : ''; nd.style.marginTop = down || up ? (down || up) + 'px' : '';
    if (g && isNew) down += nd.offsetHeight + 8;
    box.classList.toggle('slim', !!g && g.width < 520); box.style.width = g ? g.width + 'px' : ''; box.style.left = g ? g.mid + 'px' : ''; box.style.marginTop = down ? down + 'px' : '';
  }
  window.addEventListener('resize', noticePlace); setInterval(noticePlace, 1000);
  function noticeCard(o) { // { key, icon, title, sub, text, hint, tap(card) }
    var box = $('noticeCards'), c = document.createElement('div'), timer = 0, drag = null, moved = false;
    Array.prototype.slice.call(box.children).forEach(function (x) { if (x.getAttribute('data-key') === o.key) x.remove(); }); // the newest from the same person replaces the last
    c.className = 'ncard-top'; c.setAttribute('data-key', o.key); c.setAttribute('data-fx', o.key.split(' ')[0]);
    c.innerHTML = cardFx(o.key.split(' ')[0]) + '<span class="nt-ic">' + (liveIcon(o.key.split(' ')[0]) || '<svg viewBox="0 0 24 24">' + o.icon + '</svg>') + '</span><span class="nt-txt"><b>' + esc(o.title) + '</b>' + (o.sub ? '<span class="nt-sub">' + esc(o.sub) + '</span>' : '') +
      '<span class="nt-body">' + esc(o.text || '') + '</span>' + (o.hint ? '<span class="nt-hint">' + esc(o.hint) + '</span>' : '') + '</span>' + (o.more || '') + '<i class="nt-bar"></i>';
    c.gone = function (dx, dy) {
      clearTimeout(timer); if (c.leaving) return; c.leaving = true; if (o.gone) o.gone();
      c.style.transition = 'transform .25s ease-in, opacity .25s'; c.style.transform = 'translate(' + (dx || 0) + 'px,' + (dx ? 0 : dy || -160) + 'px)'; c.style.opacity = '0';
      setTimeout(function () { c.remove(); }, 260);
    };
    c.stay = function (ms) {
      clearTimeout(timer); timer = setTimeout(c.gone, ms);
      var bar = c.querySelector('.nt-bar'); bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = 'ntbar ' + ms + 'ms linear forwards';
    };
    c.read = function (text) { c.classList.add('open'); c.querySelector('.nt-body').textContent = text; var h = c.querySelector('.nt-hint'); if (h) h.textContent = 'Tap or swipe to close'; c.stay(READ_MS); };
    c.addEventListener('pointerdown', function (e) { if (c.leaving || e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY }; moved = false; try { c.setPointerCapture(e.pointerId); } catch (er) {} });
    c.addEventListener('pointermove', function (e) {
      if (!drag || c.leaving) return;
      var dx = e.clientX - drag.x, dy = Math.min(0, e.clientY - drag.y);
      if (!moved && Math.abs(dx) < 16 && dy > -16) return; // a finger that taps slides a little too
      moved = true; c.style.transition = 'none';
      if (Math.abs(dx) > -dy) { c.style.transform = 'translateX(' + dx + 'px)'; c.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 500)); }
      else { c.style.transform = 'translateY(' + dy + 'px)'; c.style.opacity = '1'; }
    });
    var up = function (e) {
      if (!drag || c.leaving) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = null;
      if (!moved || (Math.abs(dx) < 30 && Math.abs(dy) < 30)) { c.style.transform = c.style.opacity = ''; if (e.type === 'pointerup') { if (c.classList.contains('open')) c.gone(); else o.tap(c); } return; }
      if (e.type === 'pointerup' && Math.abs(dx) > 90 && Math.abs(dx) > -dy) return c.gone(dx > 0 ? window.innerWidth : -window.innerWidth);
      if (e.type === 'pointerup' && dy < -40) return c.gone();
      c.style.transition = 'transform .2s, opacity .2s'; c.style.transform = ''; c.style.opacity = '';
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    ['touchstart', 'touchmove', 'touchend'].forEach(function (n) { c.addEventListener(n, function (e) { e.stopPropagation(); }, { passive: true }); }); // the page underneath must not swipe too
    box.insertBefore(c, box.firstChild); noticePlace(); if (window.HubScene) HubScene.start(c, o.scene);
    while (box.children.length > 3) { var old = box.lastChild; if (old.classList.contains('stays')) old = old.previousSibling; old.remove(); }
    if (o.stays) c.classList.add('stays'); else c.stay(o.ms || CARD_MS);
    if (!o.quiet) try { chirp('message'); } catch (e) {}
    return c;
  }
  // Music starting on a speaker: what it is, with pause, play and stop. It follows along while it shows, then the speaker's own tile has the same buttons.
  var music = {};
  function musicCard(d) {
    if (d.kind !== 'speaker' || !has(d, 'playpause') || d.hidden) return;
    var s = d.state || {}, m = music[d.id], first = !m; m = music[d.id] = m || {};
    var on = !!(d.online && s.playing), live = on || !!(d.online && s.paused && m.held), was = m.live; m.live = live; // stopped at the speaker often reads as paused: only our own Pause keeps the card
    var fill = function (c) {
      c.querySelector('b').textContent = s.title || s.nowPlaying || 'Music';
      c.querySelector('.nt-sub').textContent = [s.artist, s.app].filter(Boolean).join(' · ') || 'Playing';
      c.querySelector('.nt-body').textContent = (on ? 'Playing' : 'Paused') + (d.room ? ' in ' + d.room : ' on ' + d.name);
      var b = c.querySelector('[data-mu="pp"]'); b.textContent = on ? 'Pause' : 'Play'; b.setAttribute('data-do', on ? 'pause' : 'play');
      var ic = c.querySelector('.nt-ic'); ic.style.backgroundImage = s.art ? 'url("' + encodeURI(s.art) + '")' : ''; ic.classList.toggle('art', !!s.art);
    };
    if (m.card && !m.card.leaving && m.card.isConnected) { if (live) fill(m.card); else m.card.gone(); return; }
    if (first || was || !on || state.page === 'home') return; // the home page has its own card (playing.js)
    m.card = noticeCard({ key: 'music ' + d.id, quiet: true, icon: '<path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/>', title: 'Music', sub: ' ', text: ' ', tap: function (c) { c.gone(); openSheet(d.id); },
      more: '<span class="nt-btns"><button class="btn primary" data-mu="pp">Pause</button>' + (has(d, 'stop') ? '<button class="btn" data-mu="stop" data-do="stop">Stop</button>' : '') + '</span>' });
    m.card.classList.add('music'); fill(m.card);
    m.card.addEventListener('click', function (e) {
      var b = e.target.closest('[data-do]'), c = m.card; if (!b || b.disabled) return;
      e.stopPropagation(); b.disabled = true; c.stay(CARD_MS); m.held = b.getAttribute('data-do') === 'pause';
      act(d.id, b.getAttribute('data-do')).then(function () { if (b.getAttribute('data-do') === 'stop') c.gone(); }, function () {}).then(function () { b.disabled = false; });
    });
  }
  function mailBanner(list) {
    if (!list || !list.length) return;
    var f = list[0];
    noticeCard({ key: 'mail', ms: 2 * CARD_MS, icon: '<path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/>',
      title: f.from || 'New email', sub: f.count > 1 ? f.count + ' new emails' : 'New email', text: f.subject, hint: 'Tap to read',
      tap: function (c) { c.gone(); tfPick = null; hideTimers((state.timers || []).map(function (t) { return t.id; })); renderTimers(); openMail(f.id); } }); // a full-screen timer would cover the email
  }

  // A message or call on the phone, sent by the hub phone app (core/phone.js). Shows the sender only, unless Settings → Phone
  // says to show the text; a tap asks the hub for the words. Not shown on the phone itself (it already has the notification).
  function phoneBanner(n) {
    if (!n || (window.HubApp && !isWall())) return;
    var call = n.kind === 'call';
    noticeCard({ key: (call ? 'call ' : 'msg ') + n.from + ' ' + (n.app || ''),
      icon: call ? '<path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/>'
        : '<path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/>',
      title: n.from, sub: (call ? 'Calling' : 'New message') + (n.app ? ' · ' + n.app : ''), text: n.text, hint: n.canRead ? 'Tap to read' : '',
      tap: function (c) {
        if (!n.canRead) return c.gone();
        api('POST', '/api/phone/read', { id: n.id }).then(function (m) { if (!c.leaving) c.read(m.text); }, function () { c.gone(); toast('That message has gone. It\'s still on your phone.'); });
      } });
  }
  function phoneHtml() {
    var P = state.phone || { show: 'sender', nightOff: true, recent: [] };
    var h = '<h3>Your phone</h3><div class="sub">A card at the top of the hub for texts, WhatsApp, Messenger and calls. Forgotten after two hours.</div>' +
      '<label>On the wall show<select id="phoneShow">' + [['sender', 'Who it\'s from (tap to read)'], ['text', 'Who it\'s from and the message'], ['off', 'Nothing (off)']].map(function (o) { return '<option value="' + o[0] + '"' + (P.show === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="check-inline"><input id="phoneNight" type="checkbox"' + (P.nightOff !== false ? ' checked' : '') + '> Quiet at night (during the night dimming hours)</label>';
    var r = P.recent || [];
    if (r.length) h += how('phonerecent', 'Recent messages (' + r.length + ')', r.map(function (n) { return '<div class="set-row"><div><b>' + esc(n.from) + '</b> <span class="muted">' + esc(n.app || '') + ' · ' + esc(ago(n.at)) + '</span>' + (n.text ? '<div class="muted small">' + esc(n.text) + '</div>' : '') + '</div></div>'; }).join('') +
      '<div class="row"><button class="btn" data-phone-clear>Clear</button></div>');
    if (window.HubApp && HubApp.noticeAccess && !onTablet()) {
      var on = false; try { on = !!HubApp.noticeAccess(); } catch (e) {}
      h += '<div class="sub" style="margin-top:12px">' + (on ? '✓ This phone sends its messages and calls to the hub.' : 'Not on yet. Tap the button, find <b>Home</b> in the list and allow it.') + '</div>' +
        '<div class="row"><button class="btn' + (on ? '' : ' primary') + '" data-phone-access>' + (on ? 'Notification access settings' : 'Turn on for this phone') + '</button></div>';
    } else {
      var ip = state.scan && state.scan.localIp, at = ip ? 'http://' + esc(ip) + ':' + esc(location.port || 80) : '';
      h += how('phoneset', 'Set up a phone', 'Install the latest Home app on the phone, open the hub in it, then Settings ⚙ → More → Your phone → <b>Turn on for this phone</b>.' +
        (at ? '<div class="sub" style="margin-top:10px">If it asks for the hub\'s address: <b>' + at + '</b><br>For a bedroom tablet: <b>' + at + '/bedroom</b></div>' : ''));
    }
    var sc = (state.automation && state.automation.scenes) || [], picked = P.widget || sc.slice(0, 4).map(function (x) { return x.id; });
    h += how('phonewidget', 'Scenes widget for your phone', '<div class="sub">Long-press your phone\'s home screen → Widgets → <b>Home scenes</b>. Tick up to four scenes for it' + (P.widget ? '' : ' (until you choose, it shows the first four)') + '.</div>' +
      (sc.length ? sc.map(function (x) { return '<label class="check-inline"><input type="checkbox" data-phone-widget="' + esc(x.id) + '"' + (picked.indexOf(x.id) >= 0 ? ' checked' : '') + '> ' + esc(x.name) + '</label>'; }).join('') : '<div class="muted small">No scenes yet: make one in Settings → Scenes and schedules.</div>'));
    return h;
  }
  $('setBody').addEventListener('change', function (e) {
    var t = e.target;
    if (t.hasAttribute && t.hasAttribute('data-phone-widget')) {
      var ids = Array.prototype.slice.call($('setBody').querySelectorAll('[data-phone-widget]')).filter(function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-phone-widget'); });
      if (ids.length > 4) { t.checked = false; return toast('Up to four scenes fit on the widget', true); }
      api('POST', '/api/phone/settings', { widget: ids }).then(function (v) { state.phone = v; toast('Saved. The widget updates next time you open the Home app.'); }, fail);
    }
    if (t.id === 'phoneShow' || t.id === 'phoneNight') {
      api('POST', '/api/phone/settings', t.id === 'phoneShow' ? { show: t.value } : { nightOff: t.checked }).then(function (v) { state.phone = v; toast('Saved'); }, fail);
    }
  });
  $('setBody').addEventListener('click', function (e) {
    if (e.target.closest('[data-phone-clear]')) api('POST', '/api/phone/clear', {}).then(function (v) { state.phone = v; renderSettings(); }, fail);
    if (e.target.closest('[data-phone-access]') && window.HubApp) { try { HubApp.openNoticeAccess(); } catch (er) {} }
  });

  // ---------- Automations: "when this happens, do that" (core/rules.js) ----------
  var WHEN_OPTS = [['doorbell', 'The doorbell rings'], ['motion', 'A camera sees motion'], ['on', 'A device turns on'], ['off', 'A device turns off']];
  var DO_OPTS = [['on', 'Turn on'], ['off', 'Turn off'], ['pause', 'Pause'], ['scene', 'Run the scene']];
  function ruleDevs(kind) {
    var all = visibleDevices();
    if (kind === 'doorbell') return all.filter(function (d) { return has(d, 'doorbell'); });
    if (kind === 'motion') return all.filter(function (d) { return d.kind === 'camera'; });
    if (kind === 'pause') return all.filter(function (d) { return d.kind === 'tv' || d.kind === 'speaker'; });
    if (kind === 'scene') return ((state.automation && state.automation.scenes) || []).map(function (x) { return { id: x.id, name: x.name }; });
    return all.filter(function (d) { return has(d, 'onoff') && d.kind !== 'internet'; });
  }
  function nameOf(id) { var d = state.devices[id]; if (d) return d.name; var sc = ((state.automation && state.automation.scenes) || []).filter(function (x) { return x.id === id; })[0]; return sc ? sc.name : 'a missing device'; }
  function ruleSays(r) {
    var w = r.when.type === 'doorbell' ? (r.when.id ? nameOf(r.when.id) + ' rings' : 'the doorbell rings') : r.when.type === 'motion' ? (r.when.id ? nameOf(r.when.id) + ' sees motion' : 'a camera sees motion') : nameOf(r.when.id) + ' turns ' + r.when.type;
    var d = r.do.map(function (x) { return x.type === 'scene' ? 'run ' + nameOf(x.id) : (x.type === 'pause' ? 'pause ' : 'turn ' + x.type + ' ') + nameOf(x.id); }).join(', ');
    return 'When ' + w + (r.night ? ' at night' : '') + ': ' + d;
  }
  function newRuleDraft() { return { name: '', when: { type: 'doorbell', id: '' }, do: [{ type: 'on', id: '' }], night: false }; }
  function rulesHtml() {
    var R = state.ruleDraft, list = state.rules || [];
    var h = '<h3>Automations</h3><div class="sub">Things the hub does by itself when something happens, like turning the porch light on when the doorbell rings. ' +
      '</div>' +
      (list.length ? list.map(function (r) {
        return '<div class="set-row"><div><b>' + esc(r.name) + '</b><div class="muted small">' + esc(ruleSays(r)) + '</div></div>' +
          '<span><button class="btn" data-rule-try="' + esc(r.id) + '">Try it</button> <button class="btn" data-rule-edit="' + esc(r.id) + '">Change</button> <button class="btn danger" data-rule-rm="' + esc(r.id) + '">Remove</button></span></div>';
      }).join('') : '') + '<div class="row"><button class="btn primary" data-rule-new>+ New automation</button></div>';
    if (!R) return h;
    var whenDevs = ruleDevs(R.when.type), anyOk = R.when.type === 'doorbell' || R.when.type === 'motion';
    h = '<h3>' + (R.id ? 'Change "' + esc(R.name) + '"' : 'New automation') + '</h3>' +
      '<div class="field-grid"><label>Name<input id="ruleName" value="' + esc(R.name) + '" placeholder="Porch light for visitors" autocomplete="off" maxlength="40"></label>' +
      '<label>When<select id="ruleWhen">' + WHEN_OPTS.map(function (o) { return opt(o[0], o[1], R.when.type); }).join('') + '</select></label>' +
      '<label>Which<select id="ruleWhenId">' + (anyOk ? opt('', R.when.type === 'doorbell' ? 'Any doorbell' : 'Any camera', R.when.id) : '') + whenDevs.map(function (d) { return opt(d.id, d.name, R.when.id); }).join('') + '</select></label></div>' +
      R.do.map(function (st, i) {
        var targets = ruleDevs(st.type);
        return '<div class="field-grid"><label>' + (i ? 'And' : 'Then') + '<select data-rule-dotype="' + i + '">' + DO_OPTS.map(function (o) { return opt(o[0], o[1], st.type); }).join('') + '</select></label>' +
          '<label>&nbsp;<select data-rule-doid="' + i + '">' + opt('', 'Choose…', st.id) + targets.map(function (d) { return opt(d.id, d.name, st.id); }).join('') + '</select></label>' +
          (R.do.length > 1 ? '<label>&nbsp;<button class="btn" data-rule-dorm="' + i + '">Remove</button></label>' : '') + '</div>';
      }).join('') +
      (R.do.length < 6 ? '<div class="row"><button class="btn" data-rule-doadd>+ Another step</button></div>' : '') +
      '<label class="check-inline"><input id="ruleNight" type="checkbox"' + (R.night ? ' checked' : '') + '> Only at night (the night mode hours)</label>' +
      '<div class="row"><button class="btn primary" data-rule-save>' + (R.id ? 'Save changes' : 'Save automation') + '</button> <button class="btn" data-rule-cancel>Cancel</button></div>';
    return h;
  }
  function readRuleForm() {
    var R = state.ruleDraft, b = $('setBody');
    if (!R || !$('ruleName')) return R;
    R.name = $('ruleName').value; R.night = $('ruleNight').checked;
    R.when = { type: $('ruleWhen').value, id: $('ruleWhenId').value };
    R.do = R.do.map(function (st, i) { var t = b.querySelector('[data-rule-dotype="' + i + '"]'), d = b.querySelector('[data-rule-doid="' + i + '"]'); return { type: t ? t.value : st.type, id: d ? d.value : st.id }; });
    return R;
  }
  $('setBody').addEventListener('change', function (e) {
    var t = e.target;
    if (state.setTab !== 'automations') return;
    if (t.id === 'ruleWhen') { readRuleForm(); state.ruleDraft.when.id = ''; return renderSettings(); }
    if (t.hasAttribute && t.hasAttribute('data-rule-dotype')) { readRuleForm(); state.ruleDraft.do[Number(t.getAttribute('data-rule-dotype'))].id = ''; return renderSettings(); }
  });
  $('setBody').addEventListener('click', function (e) {
    if (state.setTab !== 'automations') return;
    var b;
    if (e.target.closest('[data-rule-doadd]')) { readRuleForm(); state.ruleDraft.do.push({ type: 'off', id: '' }); return renderSettings(); }
    if ((b = e.target.closest('[data-rule-dorm]'))) { readRuleForm(); state.ruleDraft.do.splice(Number(b.getAttribute('data-rule-dorm')), 1); return renderSettings(); }
    if (e.target.closest('[data-rule-cancel]')) { state.ruleDraft = null; return renderSettings(); }
    if (e.target.closest('[data-rule-new]')) { state.ruleDraft = newRuleDraft(); return renderSettings(); }
    if ((b = e.target.closest('[data-rule-edit]'))) { var r = (state.rules || []).filter(function (x) { return x.id === b.getAttribute('data-rule-edit'); })[0]; if (r) { state.ruleDraft = JSON.parse(JSON.stringify(r)); renderSettings(); } return; }
    if ((b = e.target.closest('[data-rule-rm]'))) return api('POST', '/api/rules/remove', { id: b.getAttribute('data-rule-rm') }).then(function (j) { state.rules = j.rules; renderSettings(); }, fail);
    if ((b = e.target.closest('[data-rule-try]'))) return api('POST', '/api/rules/test', { id: b.getAttribute('data-rule-try') }).then(function (j) { toast(j.failed && j.failed.length ? 'Didn\'t work: ' + j.failed[0] : 'Done', j.failed && j.failed.length); }, fail);
    if (e.target.closest('[data-rule-save]')) {
      var R = readRuleForm();
      if (R.do.some(function (st) { return !st.id; })) return toast('Choose a device or scene for each step', true);
      return api('POST', '/api/rules', R).then(function (j) { state.rules = j.rules; state.ruleDraft = null; toast('Saved'); renderSettings(); }, fail);
    }
  });

  // ---------- Family message board (core/notes.js), drawn by notes.js; and the Lists card ----------
  function renderNotes() {
    if (mapOver()) return;
    var ll = state.lists || []; setTimeout(homeFit, 0); // (which draws the notes: notes.js)
    put($('listsCard'), '<h3>Lists</h3>' + (ll.length ? '<div class="shop-peek">' + esc(ll.slice(0, 5).map(function (l) { return l.name; }).join(', ')) + '</div>' : '<div class="shop-peek">+ New list</div>'));
  }
  document.addEventListener('click', function (e) { if (e.target.closest('[data-lists]')) return HubLists.open(); });
  setInterval(renderNotes, 60000); // keeps "5 min ago" current

  // ======================================================================
  // Shopping list (a Google Tasks list, the same one as on your phone)
  // ======================================================================
  function renderShopping() {
    var g = state.google;
    if (!g.signedIn) { put($('shopBody'), connectCard('Shopping list')); return; }
    var active = document.activeElement && document.activeElement.id === 'shopInput';
    var typed = $('shopInput') ? $('shopInput').value : '';
    var items = g.shopping.items || [], open = items.filter(function (x) { return !x.done; }), done = items.filter(function (x) { return x.done; });
    var h = '<div class="page-head"><h2>Shopping list</h2><span class="chip warn" style="margin-left:12px">' + open.length + ' to buy</span></div>' +
      '<div class="shop-add"><input id="shopInput" placeholder="Add something… (e.g. milk, eggs, bread)" autocomplete="off" enterkeyhint="done"><button class="btn primary big" data-shop-add>Add</button></div>' +
      '<div class="card shop-list">' + (items.length ? open.concat(done).map(function (x) {
        return '<div class="shop-item' + (x.done ? ' done' : '') + '"><button class="tick" data-tick="' + esc(x.id) + '" aria-label="Tick"><i></i></button>' +
          '<div class="title">' + esc(x.title) + '</div><button class="x" data-rm="' + esc(x.id) + '" aria-label="Remove">×</button></div>';
      }).join('') : '<div class="empty" style="padding:40px">The list is empty.</div>') + '</div>' +
      '<div class="shop-foot"><span>' + (g.shopping.error ? '<span class="warn">' + esc(g.shopping.error) + '</span>' : 'Same list as "' + esc(g.shopping.listTitle) + '" in Google Tasks on your phone' + (g.shopping.syncedAt ? ' · synced ' + esc(ago(g.shopping.syncedAt)) : '')) + '</span>' +
      '<span>' + (open.length ? '<button class="btn" data-shop-print>Print list</button> ' : '') + (done.length ? '<button class="btn" data-shop-clear>Clear ticked (' + done.length + ')</button>' : '') + '</span></div>';
    if (!put($('shopBody'), h)) return;
    $('shopInput').value = typed;
    if (active) $('shopInput').focus();
  }
  function printShopping() {
    if (window.HubApp) return toast('Printing works from the hub on a computer or phone.', true); // an app's page can't print
    var open = toBuy(), w = window.open('', '_blank');
    var html = '<!doctype html><title>Shopping list</title><style>body{font:22px/1.6 system-ui,sans-serif;margin:32px}h1{margin:0 0 4px}small{color:#666}ul{list-style:none;padding:0}li{border-bottom:1px solid #ddd;padding:8px 0}li:before{content:"\\2610  ";}</style><h1>Shopping list</h1><small>' + esc(new Date().toLocaleDateString()) + '</small><ul>' + open.map(function (x) { return '<li>' + esc(x.title) + '</li>'; }).join('') + '</ul>';
    if (!w) { // popup blocked: print through a hidden frame
      var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; document.body.appendChild(f);
      f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
      setTimeout(function () { try { f.contentWindow.print(); } catch (e) {} setTimeout(function () { f.remove(); }, 2000); }, 300);
      return;
    }
    w.document.write(html); w.document.close(); w.focus(); setTimeout(function () { w.print(); }, 300);
  }
  function addShopping() {
    var v = $('shopInput').value.trim();
    if (!v) return;
    var items = v.split(/\s*,\s*/).filter(Boolean);
    $('shopInput').value = '';
    api('POST', '/api/google/shop-add', { items: items }).then(function (r) {
      var dup = (r.added || []).filter(function (x) { return / \(already on the list\)$/.test(x); });
      if (dup.length) toast(dup.join(', '));
    }, function (er) { toast(er.message, true); });
  }
  $('shopBody').addEventListener('click', function (e) {
    var b;
    if (e.target.closest('[data-shop-add]')) return addShopping();
    if (e.target.closest('[data-shop-print]')) return printShopping();
    if ((b = e.target.closest('[data-tick]'))) {
      var id = b.getAttribute('data-tick'), it = state.google.shopping.items.filter(function (x) { return x.id === id; })[0];
      if (!it) return;
      it.done = !it.done; renderShopping(); renderBadge(); // straight away; Google confirms a moment later
      return api('POST', '/api/google/shop-done', { id: id, done: it.done }).catch(function (er) { toast(er.message, true); });
    }
    if ((b = e.target.closest('[data-rm]'))) {
      var rid = b.getAttribute('data-rm');
      state.google.shopping.items = state.google.shopping.items.filter(function (x) { return x.id !== rid; });
      renderShopping(); renderBadge();
      return api('POST', '/api/google/shop-remove', { id: rid }).catch(function (er) { toast(er.message, true); });
    }
    if (e.target.closest('[data-shop-clear]')) return api('POST', '/api/google/shop-clear').catch(function (er) { toast(er.message, true); });
  });
  $('shopBody').addEventListener('keydown', function (e) { if (e.target.id === 'shopInput' && e.keyCode === 13) addShopping(); });
  // A device's own picture: the one picked for it, else one that fits what it is (public/art.js), else the ordinary one.
  var ART = window.HubArt;
  function devIcon(d) { return ART.draw(d.icon, true) || ART.draw(ART.guess(d), true) || icon(d.kind); }
  function artPick(attr, cur) { return '<div class="icon-pick art-pick">' + ART.list.map(function (k) { return '<button ' + attr + k + '" class="' + (cur === k ? 'sel' : '') + '">' + ART.draw(k) + '<span>' + esc(ART.label(k)) + '</span></button>'; }).join('') + '</div>'; }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-open-settings]');
    if (b) openSettings(b.getAttribute('data-open-settings'));
  });


  // ---------- Widgets: tiles on the home screen made in Settings → Widgets ----------
  var W_ICONS = ['💡','🛋️','🛏️','🍳','🚿','🌳','🚗','🏠','🔦','🕯️','✨','🌙','☀️','🌅','🎬','📺','🎵','🔊','🎮','🔌','🌀','❄️','🔥','🌡️','🔒','🔓','🚪','📷','🔔','🎄','🎉','🎃','🍿','☕','🍽️','🧺','🛁','👶','🐶','🐱','🌿','💧','⚡','⭐','❤️','🔆','🌈','📚','💻','🖥️','📱','🎧','🧹','🗑️','🛒','⏰','🏃','😴','👋','🏡'];
  var W_APPS = [['family', 'Family map'], ['bikes', 'Kids\' bikes'], ['netflix', 'Netflix'], ['youtube', 'YouTube'], ['spotify', 'Spotify'], ['gemini', 'Gemini'], ['maps', 'Maps'], ['metservice', 'MetService'], ['google', 'Google']];
  var W_PAGES = [['rooms', 'Rooms'], ['cameras', 'Cameras'], ['calendar', 'Calendar'], ['mail', 'Email'], ['shopping', 'Shopping list'], ['lists', 'Lists'], ['music', 'Music'], ['youtube', 'YouTube']];
  var W_SIZES = [['s', 'Small', 'little square'], ['m', 'Medium', 'square'], ['w', 'Wide', '2 across'], ['t', 'Tall', '2 high'], ['l', 'Large', 'big, lists its devices']];
  function widgetDevs(w) { return (w.devices || []).map(function (id) { return state.devices[id]; }).filter(Boolean); }
  // An internet group's widget: blocked or not (null = the group is gone).
  function wBlocked(w) { var d = widgetDevs(w)[0]; return d ? !!(d.state && d.state.on === false) : null; }
  function inetGroups() { return Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.kind === 'internet' && !d.hidden; }); }
  function widgetOn(w) { return (w.tap === 'devices' || w.tap === 'heat') && widgetDevs(w).some(isOn); }
  function heatPumps() { return visibleDevices().filter(function (d) { return d.kind === 'climate' && !d.needs; }); }
  // The one its widget is about: the one that's on (of several), and what to say: the temperature it's set to, or Off and how warm it is inside.
  function heatNow(w) {
    var l = widgetDevs(w).filter(function (d) { return d.kind === 'climate'; }), d = l.filter(isOn)[0] || l[0], s = (d && d.state) || {}, m = (((d && d.info && d.info.modes) || {})[s.mode] || {}).name || s.modeName || '';
    if (!d) return { big: '–', small: 'Pick a heat pump' };
    var room = s.roomTemperature != null ? Math.round(s.roomTemperature) + '° inside' : '';
    if (d.online === false) return s.on == null ? { big: '…', small: 'One moment' } : { big: '–', small: 'Not answering' }; // (the hub has just started and hasn't heard from it yet)
    return isOn(d) ? { big: s.targetTemperature != null ? s.targetTemperature + '°' : 'On', small: m || room, mode: s.mode } : { big: 'Off', small: room };
  }
  var wDrag = null, wPress = false;
  var W_COLORS = ['#2a1450', '#0f2a5c', '#0b4a4a', '#14502a', '#5a1620', '#6b3a0a', '#5a1450', '#2b2b30', '#000000', '#ffffff'];
  var W_TYPES = [['devices', 'Devices on / off'], ['heat', 'Heat pump: temperature dial'], ['internet', 'Internet group: block / unblock'], ['scene', 'Scene'], ['app', 'Open an app'], ['page', 'Go to a page'], ['calendar', 'Calendar: coming up'], ['weather', 'Weather'], ['clock', 'Clock'], ['shopping', 'Shopping list'], ['mail', 'Email unread'], ['tabletcam', 'Hub tablet camera (on phones only)']];
  var INFO = { calendar: 1, weather: 1, clock: 1, shopping: 1, mail: 1 };
  function wStyle(w) { var st = w.style || {}; return { bg: st.bg || '#2a1450', opacity: st.opacity == null ? 1 : st.opacity, text: st.text || 'm', label: st.label !== false, icon: st.icon !== false, glow: st.glow !== false, round: st.round || 'md' }; }
  // A widget's two colours, light and deep: the theme's own, or made from the colour picked for it.
  function wColors(st) {
    var rgb = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); };
    if (st.bg === '#2a1450') return { a: rgb(tint('#b9b0ff')), b: rgb(tint('#6d5ef0')) };
    var c = rgb(st.bg), top = Math.max.apply(null, c), low = Math.min.apply(null, c);
    if (top - low < 24) return { a: [236, 240, 250], b: [132, 142, 170] }; // black, white, grey
    var full = c.map(function (v) { return v * 235 / top; });
    return { a: full.map(function (v) { return Math.round(v + (255 - v) * 0.5); }), b: full.map(Math.round) };
  }
  // The "it's red" of a blocked group has to stand out in a red theme too: there, the widget of a group that isn't blocked stays dark.
  function wRed(c) { return c.b[0] > 1.5 * c.b[1] && c.b[0] > 1.3 * c.b[2]; }
  function wMix(c, share) { return 'rgb(' + [10, 11, 20].map(function (v, i) { return Math.round(v + (c[i] - v) * share); }).join(',') + ')'; }
  function wInfoBody(w, st) {
    var big = w.size === 'l', n = big ? 6 : w.size === 'w' ? 2 : 1, g = state.google || {};
    if (w.tap === 'clock') { var d = new Date(); return '<div class="wbig">' + esc(hm(d).replace(/ ?[AP]M/i, '')) + '</div><div class="ws">' + esc(d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })) + '</div>'; }
    if (w.tap === 'weather') {
      var wx = state.weather || {}, d2 = wx.data; if (!d2) return '<div class="ws">' + (wx.configured ? 'Loading…' : 'No weather station yet') + '</div>';
      var f = d2.forecast || {}, u = d2.units || {};
      return '<div class="wbig">' + (d2.temp != null ? Math.round(d2.temp) : '–') + '<small>' + esc(u.temp || '°') + '</small></div><div class="ws">' + esc(f.text || '') + (w.size !== 's' && w.size !== 'm' && f.high != null ? ' · H ' + Math.round(f.high) + '° L ' + Math.round(f.low) + '°' : '') + '</div>' +
        (big ? '<div class="ws">' + (d2.humidity != null ? 'Humidity ' + Math.round(d2.humidity) + '%' : '') + (rainNext(f) ? ' · ' + rainNext(f) : '') + '</div>' : '');
    }
    if (w.tap === 'shopping') {
      if (!g.signedIn) return '<div class="ws">Connect Google first</div>';
      var items = toBuy(); return '<div class="wbig">' + items.length + '</div><div class="ws">to buy</div>' + (w.size !== 's' && w.size !== 'm' ? '<div class="wlist">' + (items.length ? items.slice(0, n + 2).map(function (x) { return '<div>' + esc(x.title) + '</div>'; }).join('') : '<div>All done</div>') + '</div>' : '');
    }
    if (w.tap === 'mail') return !mailOn() ? '<div class="ws">Gmail not connected</div>' : '<div class="wbig">' + g.mail.unread + '</div><div class="ws">unread</div>';
    // calendar
    if (!g.signedIn) return '<div class="ws">Connect Google first</div>';
    var now = Date.now(), evs = (g.events || []).filter(function (e) { return e.allDay ? eventDay(e) >= ymd(new Date()) : new Date(e.end).getTime() > now; }).sort(function (a, b) { return new Date(a.start) - new Date(b.start); }).slice(0, n);
    if (!evs.length) return '<div class="ws">Nothing coming up</div>';
    return '<div class="wlist ev">' + evs.map(function (e) {
      var day = eventDay(e) === ymd(new Date()) ? '' : eventDay(e) === ymd(new Date(now + 86400000)) ? 'Tomorrow ' : new Date(e.allDay ? e.start + 'T12:00' : e.start).toLocaleDateString([], { weekday: 'short' }) + ' ';
      return '<div><b>' + esc(day + (e.allDay ? 'All day' : hm(new Date(e.start)))) + '</b> ' + esc(e.title) + '</div>';
    }).join('') + '</div>';
  }
  function wIcon(v) { return ART.line(v) || (/^i:/.test(v) ? ART.line('💡') : esc(v)); }
  // A drawn outline needs a square, and a calendar needs its corners.
  function wShape(w) { var r = wStyle(w).round; return ART.drawn(r) && w.tap !== 'calendar' ? r : null; }
  function widgetHtml(w, preview) {
    var shp = wShape(w); if (shp && (w.size === 'w' || w.size === 't')) w = Object.assign({}, w, { size: 'm' });
    var st = wStyle(w), on = widgetOn(w), c = wColors(st), devs = widgetDevs(w), n = devs.filter(isOn).length;
    // look: on (full brightness), off (its colour, dimmed), blocked (red all over), or calm: nothing to switch, like a scene or the clock.
    var look = w.tap === 'devices' && devs.length ? (on ? 'on' : 'off') : 'calm', dot = look === 'calm' ? '' : look;
    var sub = w.tap === 'devices' ? (devs.length ? (on ? (devs.length > 1 ? n + ' of ' + devs.length + ' on' : 'On') : 'Off') : 'No devices') : '';
    if (w.tap === 'internet') {
      var bl = wBlocked(w); sub = bl == null ? 'Pick a group' : bl ? 'Blocked' : 'Internet on';
      if (bl) { c = { a: [255, 138, 153], b: [226, 33, 62] }; look = 'blocked'; dot = 'lock'; } else if (bl === false) { look = wRed(c) ? 'calm' : 'on'; dot = 'on'; }
    }
    var ht = w.tap === 'heat' ? heatNow(w) : null;
    if (ht && devs.some(function (d) { return d.online !== false && d.state && d.state.on != null; })) look = dot = on ? 'on' : 'off';
    var ic = st.icon ? wIcon(look === 'blocked' && w.icon === 'i:wifi' ? 'nowifi' : w.icon) : '';
    var sty = '--wa:' + c.a.join(',') + ';--wb:' + c.b.join(',') + ';font-size:' + (st.text === 's' ? 12 : st.text === 'l' ? 17 : 14.5) + 'px' + (shp ? '' : ';border-radius:' + (st.round === 'sq' ? '6px' : st.round === 'full' ? '34px' : st.round === 'leaf' ? '44px 10px' : '24px'));
    var h = '<div class="wdg ' + (w.size === 'm' && !preview && window.innerWidth <= 900 ? 's' : w.size) + ' is-' + look + (on ? ' on' : '') + (st.glow ? '' : ' flat') + (shp ? ' shp sh-' + shp : '') + (ht ? ' ht' : '') + (INFO[w.tap] ? ' info' : '') + '"' + (preview ? '' : ' data-wid="' + esc(w.id) + '" role="button" tabindex="0"') + ' style="' + sty + '">' +
      (shp ? ART.outline(shp, wMix(c.b, look === 'on' || look === 'blocked' ? 0.85 : look === 'off' ? 0.34 : 0.22), 'rgba(' + c.a.join(',') + ',' + (look === 'off' ? 0.55 : 1) + ')', st.glow && look !== 'off' ? 'rgba(' + c.b.join(',') + ',.8)' : '').replace('<svg ', '<svg opacity="' + st.opacity + '" ') : '<u class="wface" style="opacity:' + st.opacity + '"></u>') +
      (dot === 'lock' ? '<span class="wlock">' + ART.line('lock') + '</span>' : dot ? '<span class="wdot ' + dot + '"></span>' : '');
    h += ht ? (ic ? '<div class="wi">' + ic + '</div>' : '') + '<div class="wheat">' + (st.label && w.size !== 's' ? '<div class="wn">' + esc(w.name) + '</div>' : '') + '<b>' + esc(ht.big) + '</b><i>' + esc(ht.small) + '</i></div>'
      : INFO[w.tap] ? '<div class="wtop">' + (ic ? '<span class="wi">' + ic + '</span>' : '') + (st.label ? '<span class="wn">' + esc(w.name) + '</span>' : '') + '</div><div class="wbody">' + wInfoBody(w, st) + '</div>'
      : (ic ? '<div class="wi">' + ic + '</div>' : '') + '<div class="wtxt">' + (st.label ? '<div class="wn">' + esc(w.name) + '</div>' : '') + (sub ? '<div class="ws">' + esc(sub) + '</div>' : '') + '</div>';
    if (w.size === 'l' && !shp && w.tap === 'devices' && devs.length) h += '<div class="wrows">' + devs.slice(0, 6).map(function (d) { return '<button class="wrow' + (isOn(d) ? ' on' : '') + '"' + (preview ? '' : ' data-wdev="' + esc(d.id) + '"') + '><span>' + esc(d.name) + '</span><i>' + (isOn(d) ? 'On' : 'Off') + '</i></button>'; }).join('') + '</div>';
    return h + '</div>';
  }
  function renderWidgets() {
    var el = $('homeWidgets'); if (!el || wDrag || wPress || mapOver()) return; // not while a finger is down on one: a redraw would pull it from under the finger
    var list = (state.settings.widgets || []).filter(function (w) { return !document.body.classList.contains('phone') ? w.tap !== 'tabletcam' : ['calendar', 'mail', 'shopping'].indexOf(w.tap === 'page' ? w.page : w.tap) < 0; }), box = $('placedWidgets'), placed = wFree() ? list.filter(function (w) { return w.pos; }) : [];
    var html = list.map(function (w) { return widgetHtml(w); }).join(''), nb = $('homeNotes');
    if (!placed.length) { if (box.firstChild) box.innerHTML = ''; put(el, html); nb.style.marginTop = ''; return; }
    if (el.firstChild) el.innerHTML = '';
    // Where they all go is worked out again when they, the space for them or the notes they keep clear of have changed.
    if (!put(box, html, [html, JSON.stringify(list.map(function (w) { return w.pos; })), box.clientWidth, box.clientHeight, Math.round(nb.getBoundingClientRect().top - (parseFloat(nb.style.marginTop) || 0)), nb.offsetHeight, nb.children.length].join('|'))) return;
    var set = function (n, p) { n.style.left = p.x + '%'; n.style.top = p.y + '%'; n.style.transform = 'translate(' + -p.x + '%,' + -p.y + '%)'; };
    var nodes = Array.prototype.slice.call(box.children), done = [];
    list.forEach(function (w, i) { if (w.pos) { set(nodes[i], w.pos); done.push(nodes[i]); } });
    var held = wKept();
    // One added since the others were placed: the first gap under the clock, until it is moved.
    list.forEach(function (w, i) {
      if (w.pos) return;
      var a = box.getBoundingClientRect(), r = nodes[i].getBoundingClientRect(), taken = done.map(function (n) { return n.getBoundingClientRect(); }).concat(held);
      set(nodes[i], a.width ? wShare(wClear(a.left + 20, a.top + a.height * 0.45, r.width, r.height, taken, a), r, a) : { x: 0, y: 50 });
      done.push(nodes[i]);
    });
    wBeside(); wNotesClear(nodes);
    if (window.HubNotes) HubNotes.draw();
  }
  // What a widget that looks for its own place keeps clear of: Settings and the volume, and the cards on the right.
  function wKept() { var q = corner(); return q ? [q].concat([].map.call(document.querySelectorAll('.home-right .card'), function (n) { return n.getBoundingClientRect(); }).filter(function (r) { return r.width; })) : []; }
  // One that was put in the bottom right corner before the buttons came there (2 January 2027) stands beside them.
  function wBeside() {
    var q = corner(), box = $('placedWidgets'), a = box.getBoundingClientRect(); if (!q || !box.firstChild || wDrag || wPress) return;
    [].forEach.call(box.children, function (n) {
      var w = (state.settings.widgets || []).filter(function (x) { return x.id === n.getAttribute('data-wid'); })[0]; if (!w || !w.pos) return;
      var set = function (p) { n.style.left = p.x + '%'; n.style.top = p.y + '%'; n.style.transform = 'translate(' + -p.x + '%,' + -p.y + '%)'; }; set(w.pos); // (from where it was put, each time: the cards may have changed)
      var r = n.getBoundingClientRect(); if (r.width && r.right > q.left && r.bottom > q.top && r.left < q.right) set(wShare(wClear(r.left, r.top, r.width, r.height, wKept(), a), r, a));
    });
  }
  // Big screens let widgets sit anywhere; phones keep them in rows.
  function wFree() { return window.innerWidth > 900 && window.innerWidth > window.innerHeight; }
  // A place on the screen as a share of the free space.
  function wShare(p, r, a) {
    var f = function (v, free) { return free > 0 ? Math.round(Math.max(0, Math.min(1, v / free)) * 10000) / 100 : 0; };
    return { x: f(p.x - a.left, a.width - r.width), y: f(p.y - a.top, a.height - r.height) };
  }
  // The nearest place to x, y where a w by h widget doesn't cover another one.
  function wClear(x, y, w, h, taken, a) {
    var fit = function (px, py) { return { x: Math.max(a.left, Math.min(a.right - w, px)), y: Math.max(a.top, Math.min(a.bottom - h, py)) }; };
    var hit = function (p) { return taken.some(function (t) { return p.x < t.right + 6 && p.x + w > t.left - 6 && p.y < t.bottom + 6 && p.y + h > t.top - 6; }); };
    var first = fit(x, y), p = first;
    if (!hit(p)) return p;
    for (var d = 8; d < 1600; d += 8) for (var k = 0; k < 32; k++) { p = fit(x + d * Math.cos(k * Math.PI / 16), y + d * Math.sin(k * Math.PI / 16)); if (!hit(p)) return p; }
    return first; // no room anywhere: leave it where it was dropped
  }
  // The + Note button moves down out of the way of placed widgets.
  function wNotesClear(nodes) {
    var nb = $('homeNotes'), gap = 16, i = 0, moved = true; nb.style.marginTop = '';
    while (moved && i++ < 12) {
      moved = false;
      Array.prototype.forEach.call(nb.children, function (c) {
        var r = c.getBoundingClientRect();
        nodes.forEach(function (n) {
          var t = n.getBoundingClientRect();
          if (!moved && r.width && r.left < t.right && r.right > t.left && r.top < t.bottom + 8 && r.bottom > t.top) { gap += t.bottom + 10 - r.top; nb.style.marginTop = gap + 'px'; moved = true; }
        });
      });
    }
    var g = $('placedWidgets').getBoundingClientRect(), last = nb.lastElementChild;
    if (last && last.getBoundingClientRect().bottom > g.bottom + 10) nb.style.marginTop = ''; // no room lower down
  }
  window.addEventListener('resize', function () { renderWidgets(); homeFit(); });
  setInterval(function () { if ((state.settings.widgets || []).some(function (w) { return w.tap === 'clock'; }) && state.page === 'home') renderWidgets(); }, 20000);
  // Block or unblock a group from the home screen. Blocking never asks for the PIN; unblocking asks every time, and it's forgotten straight after.
  function runInternet(w, node) {
    var d = widgetDevs(w)[0], blocked = wBlocked(w);
    if (!d) return toast('That internet group is gone. Pick another in Settings → Widgets.', true);
    if (node.classList.contains('busy')) return;
    lockAgain();
    (blocked ? askPin('Unblock ' + d.name + ': enter the PIN.') : Promise.resolve()).then(function () {
      node.classList.add('busy'); toast((blocked ? 'Unblocking ' : 'Blocking ') + d.name + '…');
      return act(d.id, 'power', blocked).then(function (r) { if (!(r && r.note)) toast(d.name + (blocked ? ': internet is back on.' : ': internet is blocked.')); }, function () {});
    }, function () {}).then(function () { node.classList.remove('busy'); lockAgain(); renderWidgets(); });
  }
  function runWidget(w, node) {
    if (w.tap === 'scene') {
      node.classList.add('busy');
      return api('POST', '/api/scenes/' + encodeURIComponent(w.scene) + '/run').then(function (r) { toast(r.scene || w.name); }, function (er) { if (!/locked/.test(er.message)) toast(er.message, true); }).then(function () { node.classList.remove('busy'); if (!settingsOpen()) lockAgain(); });
    }
    if (w.tap === 'page') return go(w.page);
    if (w.tap === 'tabletcam') return openTabletCam(node);
    if (INFO[w.tap]) { var pg = { calendar: 'calendar', shopping: 'shopping', mail: 'mail' }[w.tap]; if (pg) go(pg); return; }
    if (w.tap === 'app') return void window.HubApps.run(w.app); // the same as its tile in the apps you swipe up for
    if (w.tap === 'internet') return runInternet(w, node);
    if (w.tap === 'heat') { // its dial, with On and Off; the one that's on first
      var hp = widgetDevs(w).filter(function (d) { return d.kind === 'climate'; }).sort(function (a, b) { return isOn(b) - isOn(a); });
      return hp.length ? HubCard.show(hp.map(function (d) { return d.id; }), node) : toast('Pick a heat pump for this widget in Settings → Widgets.', true);
    }
    var devs = widgetDevs(w); if (!devs.length) return;
    if ((w.mode || 'toggle') === 'toggle' && dimmables(devs).length) return popOpen(w, node); // lights: dim, on and off, right beside it
    var want = w.mode === 'on' ? true : w.mode === 'off' ? false : !devs.some(isOn);
    devs.forEach(function (d) { act(d.id, 'power', want).catch(function () {}); });
  }
  ['homeWidgets', 'placedWidgets'].forEach(function (bx) { $(bx).addEventListener('click', function (e) {
    if (Date.now() < wNoClick) return;
    var row = e.target.closest('[data-wdev]');
    if (row) { e.stopPropagation(); return act(row.getAttribute('data-wdev'), 'toggle').catch(function () {}); }
    var n = e.target.closest('[data-wid]'); if (!n) return;
    var w = (state.settings.widgets || []).filter(function (x) { return x.id === n.getAttribute('data-wid'); })[0];
    if (w) runWidget(w, n);
  }); });

  // Press and hold a widget (about half a second), then drag it. On a big screen it stays where it's dropped; on a phone it takes the
  // nearest widget's place in the rows. Both are saved.
  var wNoClick = 0, wHold = null;
  function wNearest(node, x, y) {
    var best = null, bd = 1e12, all = $('homeWidgets').querySelectorAll('.wdg');
    for (var i = 0; i < all.length; i++) {
      if (all[i] === node) continue;
      var r = all[i].getBoundingClientRect(), dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2), dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; best = all[i]; }
    }
    return best;
  }
  ['homeWidgets', 'placedWidgets'].forEach(function (bx) {
    var box = $(bx);
    box.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    box.addEventListener('touchmove', function (e) { if (wDrag) e.preventDefault(); }, { passive: false });
    box.addEventListener('pointerdown', function (e) {
      var n = e.target.closest('.wdg'); if (!n || e.button > 0) return;
      var x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
      clearTimeout(wHold); wPress = true;
      var wid = n.getAttribute('data-wid');
      wHold = setTimeout(function () {
        n = box.querySelector('[data-wid="' + wid + '"]') || n;
        wDrag = { node: n, id: id, x0: x0, y0: y0, over: null, base: n.style.transform || '', free: wFree() };
        n.classList.add('drag'); if (wDrag.free) wGrid(wDrag);
        try { n.setPointerCapture(id); } catch (er) {}
      }, 380);
      var cancel = function () { clearTimeout(wHold); if (!wDrag) { wPress = false; setTimeout(renderWidgets, 300); } };
      var mv = function (ev) {
        if (!wDrag) { if (Math.abs(ev.clientX - x0) > 24 || Math.abs(ev.clientY - y0) > 24) cancel(); return; }
        ev.preventDefault();
        wDrag.x = ev.clientX; wDrag.y = ev.clientY;
        if (wDrag.free) { if (!wDrag.frame) wDrag.frame = requestAnimationFrame(wMove); return; } // once for every picture, however often the finger reports
        wDrag.node.style.transform = 'translate(' + (ev.clientX - wDrag.x0) + 'px,' + (ev.clientY - wDrag.y0) + 'px) ' + wDrag.base;
        var o = wNearest(wDrag.node, ev.clientX, ev.clientY);
        if (wDrag.over && wDrag.over !== o) wDrag.over.classList.remove('drop');
        wDrag.over = o;
        if (o) o.classList.add('drop');
      };
      var up = function () {
        cancel();
        document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
        if (!wDrag) return;
        var d = wDrag; wDrag = null; wPress = false; wNoClick = Date.now() + 400;
        $('homeWidgets').hubKey = $('placedWidgets').hubKey = null; // it was pulled about: drawn again wherever it lands
        if (d.free) return wDropFree(d);
        if (d.x != null) d.over = wNearest(d.node, d.x, d.y); // dropping anywhere works: it goes to the nearest widget's place
        var list = (state.settings.widgets || []).slice(), from = -1, to = -1;
        list.forEach(function (w, i) { if (w.id === d.node.getAttribute('data-wid')) from = i; if (d.over && w.id === d.over.getAttribute('data-wid')) to = i; });
        if (from >= 0 && to >= 0 && from !== to) { var m = list.splice(from, 1)[0]; list.splice(to, 0, m); state.settings.widgets = list; renderWidgets(); saveWidgets(list); }
        else renderWidgets();
      };
      document.addEventListener('pointermove', mv, { passive: false }); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
    });
  });
  // All there is to know about the screen is measured once, when a widget is picked up. While it moves, only it and the mark of where it will land are moved, by the graphics chip.
  function wGrid(d) {
    var slot = d.slot = document.createElement('div'), box = $('placedWidgets'), look = getComputedStyle(d.node).borderTopLeftRadius;
    d.area = box.getBoundingClientRect(); d.r = d.node.getBoundingClientRect(); d.rects = {}; d.others = [];
    ['homeWidgets', 'placedWidgets'].forEach(function (bx) { [].forEach.call($(bx).children, function (n) { var q = n.getBoundingClientRect(); d.rects[n.getAttribute('data-wid')] = q; if (n !== d.node && q.width) d.others.push(q); }); });
    d.solid = wKept(); [$('time'), $('date')].forEach(function (n) { var q = document.createRange(); q.selectNodeContents(n); q = q.getBoundingClientRect(); if (q.width) d.solid.push(q); });
    d.home = box.parentNode.getBoundingClientRect();
    slot.className = 'wslot'; slot.style.width = d.r.width + 'px'; slot.style.height = d.r.height + 'px'; if (parseFloat(look)) slot.style.borderRadius = look;
    box.parentNode.insertBefore(slot, box);
  }
  function wMove() {
    var d = wDrag; if (!d || !d.free) return; d.frame = 0;
    var dx = d.x - d.x0, dy = d.y - d.y0; d.node.style.transform = 'translate(' + dx + 'px,' + dy + 'px) ' + d.base;
    if (!d.moved && Math.hypot(dx, dy) < 10) return; // a finger that only holds it isn't quite still
    d.moved = true; var p = HubSnap.land({ x: d.r.left + dx, y: d.r.top + dy, w: d.r.width, h: d.r.height }, d.others, d.solid, d.area);
    if (!p || (d.to && p.x === d.to.x && p.y === d.to.y)) return;
    d.slot.style.transform = 'translate(' + (p.x - d.home.left) + 'px,' + (p.y - d.home.top) + 'px)'; if (!d.to) { void d.slot.offsetWidth; d.slot.classList.add('on'); } d.to = p;
  }
  function wDropFree(d) {
    if (d.frame) { cancelAnimationFrame(d.frame); wDrag = d; wMove(); wDrag = null; } // where the finger was last
    if (d.slot) d.slot.remove();
    if (!d.to) return renderWidgets();
    // The others stay exactly where they are now, instead of closing up the gap.
    var id = d.node.getAttribute('data-wid'), list = (state.settings.widgets || []).map(function (w) {
      var q = d.rects[w.id], o = Object.assign({}, w);
      if (w.id === id) o.pos = wShare(d.to, d.r, d.area); else if (!w.pos && q) o.pos = wShare({ x: q.left, y: q.top }, q, d.area);
      return o;
    });
    state.settings.widgets = list; renderWidgets(); saveWidgets(list);
    var n = document.querySelector('#placedWidgets [data-wid="' + id + '"]'), q = n && n.getBoundingClientRect(); // it is there; it is only seen to slide the last bit
    if (q && n.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) n.animate([{ transform: 'translate(' + (d.r.left + d.x - d.x0 - q.left) + 'px,' + (d.r.top + d.y - d.y0 - q.top) + 'px) ' + n.style.transform }, { transform: n.style.transform }], { duration: 180, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  function saveWidgets(list, msg) {
    return api('POST', '/api/settings', { widgets: list }).then(function () { state.settings.widgets = list; renderWidgets(); if (msg) toast(msg); }, fail);
  }
  function newWidget() { return { id: Math.random().toString(36).slice(2, 10), name: '', icon: 'i:bulb', size: 'm', tap: 'devices', mode: 'toggle', devices: [], scene: '', app: 'netflix', page: 'rooms', style: { bg: '#2a1450', opacity: 1, text: 'm', label: true, icon: true, glow: true, round: 'md' }, _new: true }; }
  function widgetsTab() {
    var list = state.settings.widgets || [], e = state.wEdit, h = '';
    if (!e) {
      h += '<h3>Widgets</h3><div class="sub">Your own buttons on the home screen.</div>';
      h += list.map(function (w) {
        return '<div class="set-row"><div><b class="wl">' + wIcon(w.icon) + ' ' + esc(w.name) + '</b><div class="muted small">' + (W_SIZES.filter(function (z) { return z[0] === w.size; })[0] || W_SIZES[1])[1] + ' · ' + esc(widgetSummary(w)) + '</div></div>' +
          '<div class="row"><button class="btn" data-w-edit="' + esc(w.id) + '">Edit</button><button class="btn danger" data-w-del="' + esc(w.id) + '">Delete</button></div></div>';
      }).join('');
      // One tap makes a ready widget for each internet group and scene that has none yet.
      var has = function (t, id) { return list.some(function (w) { return w.tap === t && (t === 'scene' ? w.scene === id : w.devices[0] === id); }); };
      var quick = function (t, items, none) {
        var left = items.filter(function (x) { return !has(t, x.id); });
        return '<div class="sub" style="margin-top:10px">' + (t === 'scene' ? 'Scenes' : t === 'heat' ? 'Heat pump (temperature dial)' : 'Internet groups (block / unblock)') + '</div>' + (left.length ? '<div class="row">' + left.map(function (x) { return '<button class="btn" data-w-quick="' + t + '" data-id="' + esc(x.id) + '" data-name="' + esc(x.name) + '">+ ' + esc(x.name) + '</button>'; }).join('') + '</div>' : '<div class="muted">' + (items.length ? 'All of them are on the home screen.' : none) + '</div>');
      };
      var more = (heatPumps().length ? quick('heat', heatPumps(), '') : '') + quick('internet', inetGroups(), 'No internet groups yet: make one in Kids\' internet.') + (inetGroups().length && !(state.security && state.security.pin) ? '<div class="sub warn">No PIN is set, so anyone can unblock. Set one in Kids\' internet.</div>' : '') +
        quick('scene', (state.automation && state.automation.scenes) || [], 'None yet: make one in Settings → Schedules.');
      return h + '<div class="row"><button class="btn primary" data-w-new>+ Create widget</button></div>' +
        (list.length ? '<div class="sub">To move one: on the home screen, hold your finger on it for half a second, then drag it anywhere and let go.</div>' : '') + how('wquick', 'One-tap widgets for the heat pump, scenes and internet groups', more);
    }
    var devs = visibleDevices().sort(function (a, b) { return a.name.localeCompare(b.name); });
    h += '<h3>' + (e._new ? 'New widget' : 'Edit widget') + '</h3>';
    h += '<div id="wPrev" class="widgets">' + widgetHtml(e, true) + '</div>';
    h += '<label class="block">Name<input id="wName" value="' + esc(e.name) + '" maxlength="30" placeholder="for example Lounge lights"></label>';
    h += '<div class="sub">Icon</div>' + artPick('data-w-icon="i:', /^i:/.test(e.icon) ? e.icon.slice(2) : '') +
      how('wemoji', 'More icons', '<div class="icon-pick">' + W_ICONS.map(function (i) { return '<button data-w-icon="' + i + '" class="' + (e.icon === i ? 'sel' : '') + '">' + wIcon(i) + '</button>'; }).join('') + '</div>', !/^i:/.test(e.icon));
    var sq = wShape(e), shapes = ART.shapes.filter(function (z) { return e.tap !== 'calendar' || !ART.drawn(z[0]); });
    h += '<div class="sub">Shape</div><div class="icon-pick shape-pick">' + shapes.map(function (z) { return '<button data-w-shape="' + z[0] + '" class="' + (wStyle(e).round === z[0] ? 'sel' : '') + '" aria-label="' + z[1] + '">' + (ART.outline(z[0], 'var(--brand)', '#fff') || '<i class="sp-' + z[0] + '"></i>') + '</button>'; }).join('') + '</div>';
    h += '<div class="sub">Size</div><div class="size-pick">' + W_SIZES.filter(function (z) { return !sq || !/[wt]/.test(z[0]); }).map(function (z) { return '<button data-w-size="' + z[0] + '" class="' + (e.size === z[0] ? 'sel' : '') + '">' + z[1] + '<div class="muted small">' + (sq && z[0] === 'l' ? 'big' : z[2]) + '</div></button>'; }).join('') + '</div>';
    var st = wStyle(e);
    h += '<div class="sub">Look</div><div class="icon-pick">' + W_COLORS.map(function (c) { return '<button data-w-bg="' + c + '" class="' + (st.bg === c ? 'sel' : '') + '" style="background:' + c + ';font-size:12px"></button>'; }).join('') + '<input type="color" id="wBgCustom" value="' + esc(st.bg) + '" title="Any colour" style="width:46px;height:46px;border:0;padding:0;background:none"></div>';
    h += '<label class="block">See-through<input type="range" id="wOpacity" min="10" max="100" step="5" value="' + Math.round(st.opacity * 100) + '" style="--p:' + Math.round((st.opacity * 100 - 10) / 0.9) + '%"></label>';
    h += '<label class="block">Text size<select id="wText">' + opt('s', 'Small', st.text) + opt('m', 'Medium', st.text) + opt('l', 'Large', st.text) + '</select></label>';
    h += '<label class="check-inline"><input type="checkbox" id="wLabel"' + (st.label ? ' checked' : '') + '> Show name</label> <label class="check-inline"><input type="checkbox" id="wShowIcon"' + (st.icon ? ' checked' : '') + '> Show icon</label> <label class="check-inline"><input type="checkbox" id="wGlow"' + (st.glow ? ' checked' : '') + '> Glow</label>';
    h += '<label class="block">Type<select id="wTap">' + W_TYPES.map(function (t) { return opt(t[0], t[1], e.tap); }).join('') + '</select></label>';
    if (INFO[e.tap]) h += '<div class="sub">Shows live information on the home screen. Tapping it opens the matching page.</div>';
    else if (e.tap === 'devices') {
      h += '<label class="block">Tap does<select id="wMode">' + opt('toggle', 'Switch on or off (lights open a small dimmer)', e.mode) + opt('on', 'Always turn on', e.mode) + opt('off', 'Always turn off', e.mode) + '</select></label>';
      h += '<div class="sub">Devices in this widget</div><div class="dev-pick">' + (devs.length ? devs.map(function (d) {
        return '<label class="check-inline"><input type="checkbox" data-w-dev="' + esc(d.id) + '"' + (e.devices.indexOf(d.id) >= 0 ? ' checked' : '') + '> ' + esc(d.name) + '</label>';
      }).join('') : '<div class="muted">No devices found yet.</div>') + '</div>';
    } else if (e.tap === 'heat') {
      h += '<div class="sub">Tapping it opens the dial, with On and Off.</div><div class="dev-pick">' + (heatPumps().map(function (d) { return '<label class="check-inline"><input type="checkbox" data-w-dev="' + esc(d.id) + '"' + (e.devices.indexOf(d.id) >= 0 ? ' checked' : '') + '> ' + esc(d.name) + '</label>'; }).join('') || '<div class="muted">No heat pump found yet.</div>') + '</div>';
    } else if (e.tap === 'internet') {
      var ig = inetGroups();
      h += '<label class="block">Group<select id="wInet">' + (ig.length ? ig.map(function (x) { return opt(x.id, x.name, e.devices[0] || ig[0].id); }).join('') : '<option value="">No groups yet (make one in Kids\' internet)</option>') + '</select></label>' +
        '<div class="sub">One tap blocks. Unblocking asks for the PIN.</div>';
    } else if (e.tap === 'scene') {
      var sc = (state.automation && state.automation.scenes) || [];
      h += '<label class="block">Scene<select id="wScene">' + (sc.length ? sc.map(function (x) { return opt(x.id, x.name, e.scene || sc[0].id); }).join('') : '<option value="">No scenes yet (make one with the clock button at the top)</option>') + '</select></label>';
    } else if (e.tap === 'app') {
      h += '<label class="block">App<select id="wApp">' + W_APPS.map(function (a) { return opt(a[0], (a[0] === 'bikes' && state.settings.bikeName) || a[1], e.app); }).join('') + '</select></label>';
    } else if (e.tap === 'tabletcam') {
      h += '<div class="sub">See through the tablet\'s own camera, after the PIN. It shows on phones, not on the tablet.</div>';
    } else {
      h += '<label class="block">Page<select id="wPage">' + W_PAGES.map(function (a) { return opt(a[0], a[1], e.page); }).join('') + '</select></label>';
    }
    h += '<div class="row"><button class="btn primary" data-w-save>Save widget</button><button class="btn" data-w-cancel>Cancel</button></div>';
    return h;
  }
  function widgetSummary(w) {
    if (w.tap === 'scene') { var s = ((state.automation && state.automation.scenes) || []).filter(function (x) { return x.id === w.scene; })[0]; return 'runs ' + (s ? s.name : 'a scene'); }
    if (INFO[w.tap]) return (W_TYPES.filter(function (t) { return t[0] === w.tap; })[0] || [0, w.tap])[1];
    if (w.tap === 'internet') return 'blocks / unblocks ' + ((widgetDevs(w)[0] || {}).name || 'a group that is gone');
    if (w.tap === 'heat') return 'opens the dial of ' + (widgetDevs(w).map(function (d) { return d.name; }).join(' and ') || 'a heat pump that is gone');
    if (w.tap === 'app') return 'opens ' + w.app;
    if (w.tap === 'tabletcam') return 'the tablet\'s own camera, shown on phones only';
    if (w.tap === 'page') return 'opens ' + w.page;
    return (w.mode === 'toggle' ? 'toggles ' : w.mode === 'on' ? 'turns on ' : 'turns off ') + w.devices.length + ' device' + (w.devices.length === 1 ? '' : 's');
  }
  // Reads the typed fields into the widget being edited, so changing an icon or size doesn't lose them.
  function wSync() {
    var e = state.wEdit; if (!e) return;
    if ($('wName')) e.name = $('wName').value;
    if ($('wOpacity')) e.style = { bg: e.style.bg, opacity: Number($('wOpacity').value) / 100, text: $('wText').value, round: e.style.round, label: $('wLabel').checked, icon: $('wShowIcon').checked, glow: $('wGlow').checked };
    if ($('wMode')) e.mode = $('wMode').value;
    if ($('wInet')) { e.devices = $('wInet').value ? [$('wInet').value] : []; }
    if ($('wScene')) e.scene = $('wScene').value;
    if ($('wApp')) e.app = $('wApp').value;
    if ($('wPage')) e.page = $('wPage').value;
    var cbs = $('setBody').querySelectorAll('[data-w-dev]');
    if (cbs.length) e.devices = Array.prototype.filter.call(cbs, function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-w-dev'); });
  }
  $('setBody').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b || state.setTab !== 'widgets') return;
    var v, e = state.wEdit, list = (state.settings.widgets || []).slice();
    if ((v = b.getAttribute('data-w-quick'))) {
      var nw = Object.assign(newWidget(), { name: b.getAttribute('data-name').slice(0, 30), icon: v === 'scene' ? '🎬' : v === 'heat' ? 'i:heatpump' : '🌐', tap: v }); delete nw._new; if (v === 'heat') nw.size = 's';
      if (v === 'scene') nw.scene = b.getAttribute('data-id'); else { nw.devices = [b.getAttribute('data-id')]; }
      return saveWidgets(list.concat([nw]), nw.name + ' is on the home screen.').then(renderSettings);
    }
    if (b.hasAttribute('data-w-new')) { state.wEdit = newWidget(); return renderSettings(); }
    if ((v = b.getAttribute('data-w-edit'))) { var w = list.filter(function (x) { return x.id === v; })[0]; if (w) { state.wEdit = JSON.parse(JSON.stringify(w)); renderSettings(); } return; }
    if ((v = b.getAttribute('data-w-del'))) { if (!confirm('Delete this widget?')) return; return saveWidgets(list.filter(function (x) { return x.id !== v; }), 'Widget deleted').then(renderSettings); }
    if (!e) return;
    if (b.hasAttribute('data-w-cancel')) { state.wEdit = null; return renderSettings(); }
    if ((v = b.getAttribute('data-w-bg'))) { wSync(); e.style.bg = v; return renderSettings(); }
    if ((v = b.getAttribute('data-w-icon'))) { wSync(); e.icon = v; e._own = true; return renderSettings(); }
    if ((v = b.getAttribute('data-w-shape'))) { wSync(); e.style.round = v; if (ART.drawn(v) && /[wt]/.test(e.size)) e.size = 'm'; return renderSettings(); }
    if ((v = b.getAttribute('data-w-size'))) { wSync(); e.size = v; return renderSettings(); }
    if (b.hasAttribute('data-w-save')) {
      wSync();
      if (!e.name.trim()) return toast('Give the widget a name', true);
      if (e.tap === 'devices' && !e.devices.length) return toast('Tick at least one device', true);
      if (e.tap === 'heat' && !e.devices.length) return toast('Tick the heat pump', true);
      if (e.tap === 'internet' && !e.devices.length) return toast('Make an internet group first', true);
      if (e.tap === 'scene' && !e.scene) return toast('Pick a scene', true);
      var out = JSON.parse(JSON.stringify(e)); delete out._new; delete out._own;
      var i = -1; list.forEach(function (x, k) { if (x.id === out.id) i = k; });
      if (i >= 0) list[i] = out; else list.push(out);
      state.wEdit = null;
      return saveWidgets(list, 'Widget saved. It is on the home screen.').then(renderSettings);
    }
  });
  function wPreview() { if (state.wEdit && $('wPrev')) { wSync(); $('wPrev').innerHTML = widgetHtml(state.wEdit, true); } }
  $('setBody').addEventListener('input', function (ev) {
    if (ev.target.id === 'boxOpacity') ev.target.style.setProperty('--p', (ev.target.value - 20) / 0.8 + '%');
    if (!state.wEdit) return;
    if (ev.target.id === 'wBgCustom') { wSync(); state.wEdit.style.bg = ev.target.value; return wPreview(); }
    if (ev.target.id === 'wOpacity') ev.target.style.setProperty('--p', (ev.target.value - 10) / 0.9 + '%');
    if (/^w(Name|Opacity)$/.test(ev.target.id)) wPreview();
  });
  $('setBody').addEventListener('change', function (ev) {
    if (ev.target.id === 'wTap' && state.wEdit) { wSync(); state.wEdit.tap = ev.target.value; if (ev.target.value === 'internet' || state.wEdit.devices.some(function (x) { return (state.devices[x] || {}).kind === 'internet'; })) state.wEdit.devices = []; if (ev.target.value === 'heat') { state.wEdit.devices = heatPumps().map(function (d) { return d.id; }); if (!state.wEdit._own) state.wEdit.icon = 'i:heatpump'; } renderSettings(); }
    else if (state.wEdit && /^w(Text|Label|ShowIcon|Glow|Mode)$/.test(ev.target.id)) wPreview();
    if (ev.target.id === 'wBgCustom') renderSettings();
    // A new widget takes the picture of the first light ticked, until another one is picked.
    if (state.wEdit && ev.target.hasAttribute('data-w-dev')) {
      wSync(); var fd = widgetDevs(state.wEdit)[0], art = fd && (fd.icon || ART.guess(fd));
      if (state.wEdit._new && !state.wEdit._own && art) { state.wEdit.icon = 'i:' + art; Array.prototype.forEach.call($('setBody').querySelectorAll('[data-w-icon]'), function (n) { n.classList.toggle('sel', n.getAttribute('data-w-icon') === 'i:' + art); }); }
      wPreview();
    }
  });

  // ======================================================================
  // Settings (tabbed)
  // ======================================================================
  var SET_TABS = [['home', 'Home screen'], ['widgets', 'Widgets'], ['schedules', 'Schedules'], ['automations', 'Automations'], ['internet', 'Kids\' internet'], ['assistant', 'Nova'], ['devices', 'Devices'], ['more', 'More']];
  // Where the tabs that used to exist went: [tab, section, what to open in it]. Buttons elsewhere still ask for them by name.
  var SET_ALIAS = { weather: ['more', 'Connections', 'c-weather'], google: ['more', 'Connections', 'c-google'], photos: ['more', 'Connections', 'c-photos'], music: ['more', 'Connections', 'c-spotify'], speakers: ['more', 'Speakers'], phone: ['more', 'Your phone'] };
  function openSettings(tab) {
    closeSheets();
    openSettings2(tab); // Settings are open to everyone; only the Kids' internet tab asks for the PIN
  }
  function openSettings2(tab) {
    if (tab === 'truck' || tab === 'cameras') { state.setTab = 'cameras'; state.camPart = tab === 'truck' ? 'truck' : 'set'; } // (two tabs of the Cam Feed app, nights.js; they aren't in this menu)
    else if (tab) state.setTab = tab; else if (state.setTab === 'cameras') state.setTab = 'home';
    $('settings').className = 'sheet';
    renderSettings();
  }
  $('settingsBtn').addEventListener('click', function () { openSettings(); });
  // At the top of Settings, whichever page of it is open.
  $('updNow').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Updating…';
    api('POST', '/api/update').then(function (r) {
      if (r.changed && !r.screensOnly) { closeSheets(); return waitForHub(); }
      toast(r.changed ? 'Updated.' : 'Already up to date');
    }, function (e) { toast(e.message, true); }).then(function () { b.disabled = false; b.textContent = 'Update now'; updLine(); });
  });
  $('setTabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-settab]');
    if (b) { state.setTab = b.getAttribute('data-settab'); renderSettings(); $('setBody').scrollTop = 0; }
  });
  $('setBody').addEventListener('click', function (e) {
    if (e.target.closest('[data-hear-voice]')) { speak.cloudOk = true; $('vLast').textContent = 'One moment…'; return speak('Hi, I\'m ' + wakeName() + '. The living room lights are off, and it\'s nineteen degrees outside.', $('vVoice').value); }
    var mt = e.target.closest('[data-mic-test]');
    if (mt) {
      toast('Talk now, for five seconds…');
      return HubVoice.micTest(5).then(function (r) { toast(r.share < 0.9 ? 'Only ' + Math.round(r.share * 100) + '% of the sound arrived. Playing it back…' : 'Playing back what Nova heard…'); }, function (er) { toast(er.message, true); });
    }
    if (e.target.closest('[data-ear-try]')) return earTryOpen();
    if (e.target.closest('[data-mic-next]')) { toast('Microphone setting ' + HubVoice.nextMic() + ' of ' + HubVoice.mics + '. Give it five seconds, then tap Test.'); $('vStatus').innerHTML = voiceStatusHtml(); return; }
    if (e.target.closest('[data-voice-hear]') && !(window.HubVoice && HubVoice.playLast && HubVoice.playLast())) toast('Nothing recorded yet. Say "Hey ' + wakeName() + '" and a request first.');
  });
  // Collapsible "how to" help: stays out of the way (and remembers whether you opened it).
  function how(key, title, body, defOpen) {
    var o = state.openHow && state.openHow[key] != null ? state.openHow[key] : !!defOpen;
    return '<details class="how" data-how="' + key + '"' + (o ? ' open' : '') + '><summary>' + title + '</summary><div class="how-body">' + body + '</div></details>';
  }
  function opt(v, label, cur) { return '<option value="' + esc(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  function settingsTyping() { var a = document.activeElement; return a && $('setBody').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName); }
  // Settings → Kids' internet: blocking is open to everyone, but switching a group back on, editing the groups and
  // their schedules, and the PIN itself are only here, behind the PIN.
  var TYPE_NAMES = { computer: 'Computers', laptop: 'Computers', desktop: 'Computers', phone: 'Phones', tablet: 'Tablets', tv: 'TVs', television: 'TVs',
    streaming_device: 'Streaming', media_player: 'Streaming', game_console: 'Game consoles', gaming: 'Game consoles', speaker: 'Speakers', smart_speaker: 'Speakers',
    voice_assistant: 'Speakers', camera: 'Cameras', security_camera: 'Cameras', printer: 'Printers', smart_home: 'Smart home', iot: 'Smart home', light: 'Smart home',
    thermostat: 'Smart home', wearable: 'Wearables', network: 'Network gear', router: 'Network gear', generic: 'Other', '': 'Other' };
  var TYPE_KEYS = ['phone', 'computer', 'tablet', 'tv', 'streaming_device', 'game_console', 'speaker', 'camera', 'printer', 'smart_home', 'wearable', 'network', 'generic'];
  function typeName(t) { t = String(t || '').toLowerCase(); return TYPE_NAMES[t] || (t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, ' ')); }
  function clientsHtml() {
    var bridge = state.devices['eero-account'];
    if (!bridge) return '';
    var list = (bridge.state && bridge.state.clients) || [];
    var h = '<h3>All connected devices</h3>';
    if (!list.length) return h + '<div class="help">Loading your eero devices… (this can take a minute)</div>';
    var q = (state.clientQ || '').toLowerCase();
    var shown = list.filter(function (c) { return q ? clientWords(c).indexOf(q) >= 0 : !stray(c); });
    var blocked = list.filter(isBlocked).length;
    h += '<div class="sub">' + list.filter(function (c) { return c.connected; }).length + ' online' + (blocked ? ' · ' + blocked + ' blocked' : '') + '</div>' +
      '<input id="clientQ" class="search" placeholder="Search devices…" value="' + esc(state.clientQ || '') + '" autocomplete="off">';
    likeEero(shown).forEach(function (k) {
      h += '<section class="client-cat"><h4>' + kindHead(k) + '</h4>' +
        k.items.map(function (c) {
          var seen = c.connected ? 'Online' : c.away ? 'Offline · not back on the Wi-Fi yet' : offSays(c);
          var info = [c.also, c.inEero ? '“' + c.inEero + '” in eero' : '', c.maker, c.model, c.isNew ? newSays(c) : c.paused ? (c.listed ? 'Blocked' : 'Paused') : c.blockedOther ? 'Blocked in eero' : c.always ? 'Always online' : seen, c.ip && c.connected ? c.ip : '', c.profile, c.private ? 'Private address' : '', c.copies > 1 ? c.copies + ' old addresses' : ''].filter(Boolean);
          return '<div class="set-row">' + netOn(c) + '<div class="grow"><b>' + esc(c.name) + '</b><div class="muted small">' + esc(info.join(' · ')) + groupTag(c.mac) + '</div></div>' +
            '<button class="btn" data-client-edit="' + esc(c.mac) + '">Group and name</button>' +
            (c.always && !isBlocked(c) ? '' : '<button class="btn ' + (isBlocked(c) ? 'primary' : 'danger') + '" data-client-mac="' + esc(c.mac) + '" data-others="' + esc((c.others || []).join(',')) + '" data-paused="' + (isBlocked(c) ? '0' : '1') + '">' + (c.isNew ? 'Allow' : isBlocked(c) ? 'Unblock' : 'Block') + '</button>') + '</div>';
        }).join('') + '</section>';
    });
    return h;
  }
  // When eero was last read, and what's wrong if it wasn't: what is shown here is only as new as that.
  function eeroReadHtml() {
    var b = state.devices['eero-account'], st = (b && b.state) || {}; if (!b) return '';
    var when = st.syncedAt ? ago(st.syncedAt) : '', old = st.syncedAt && Date.now() - st.syncedAt > 5 * 60000;
    if (b.needs) return '<div class="error">The hub has to log in to eero again: Settings → Devices.</div>';
    if (b.error || old) return '<div class="error">The hub can\'t read eero right now' + (b.error ? ' (' + esc(b.error) + ')' : '') + '. What you see here is ' + (when ? 'from ' + esc(when) : 'old') + '.</div>';
    return (st.hubIn ? '<div class="error">' + esc(st.hubIn) + '</div>' : '') + (st.trouble ? '<div class="error">eero: ' + esc(st.trouble) + '</div>' : '') + (when ? '<div class="sub">Read from eero ' + esc(when) + '</div>' : '<div class="sub">Reading eero…</div>');
  }
  function internetTabHtml() {
    var h = '<h3>Kids\' internet</h3>' + eeroReadHtml(), nb = (((state.devices['eero-account'] || {}).state || {}).clients || []).filter(isBlocked).length;
    if (nb) h += '<div class="row"><button class="btn" data-blocked-list>Blocked devices (' + nb + ')</button></div>';
    if (((state.devices['eero-account'] || {}).state || {}).log) h += '<div class="row"><button class="btn" data-wifi-log>Who came and went</button></div>';
    var groups = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.kind === 'internet'; });
    if (pinNeeded()) {
      h += 
        '<div class="row"><button class="btn primary big" data-inet-unlock>Enter PIN for groups</button></div>';
      return h + clientsHtml();
    }
    h += groups.length ? groups.map(function (d) {
      var on = d.state && d.state.on !== false;
      return '<div class="set-row"><div><b>' + esc(d.name) + '</b><div class="muted small">' + (on ? 'Internet is on' : 'Internet is blocked') + '</div></div>' +
        '<button class="btn ' + (on ? 'danger' : 'primary') + '" data-inet-set="' + esc(d.id) + '" data-on="' + (on ? '0' : '1') + '">' + (on ? 'Block' : 'Unblock') + '</button></div>';
    }).join('') : '<div class="help">No groups yet. Connect eero under Devices → Add a device, then make a group.</div>';
    h += '<div class="row"><button class="btn" data-act="editGroups" data-inet-groups>Edit groups and schedules</button></div>';
    var sy = syncHtml(), at = sy.indexOf('<h3>Same groups'), nd = at < 0 ? sy : sy.slice(0, at);
    // New devices comes first only while it isn't protecting anything.
    return /⚠/.test(nd) ? h + nd + clientsHtml() + pinSection() + sy.slice(nd.length) : h + clientsHtml() + nd + pinSection() + sy.slice(nd.length);
  }
  function pinSection() {
    return '<h3>PIN</h3>' + (state.security && state.security.pin
          ? ''
          : '') +
        '<div class="field-grid"><label>' + (state.security && state.security.pin ? 'New PIN' : 'PIN') + ' (4–8 digits)<input id="pinNew" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off"></label>' +
        '<label>Type it again<input id="pinNew2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off"></label></div>' +
        '<div class="row"><button class="btn primary" data-pin-set>' + (state.security && state.security.pin ? 'Change PIN' : 'Set PIN') + '</button>' +
        (state.security && state.security.pin ? '<button class="btn danger" data-pin-remove>Remove PIN</button>' : '') + '</div>';
  }
  // Settings nobody needs here carry the class "adv" and are never shown (their saved values keep working).
  function adv(hide) { return hide ? ' class="adv"' : ''; }
  function lastRingLine() {
    if (!$('lastRing')) return;
    api('GET', '/api/doorbell/status').then(function (r) {
      if (!$('lastRing')) return;
      $('lastRing').textContent = r.last ? 'Last ring: ' + r.last.name + ', ' + new Date(r.last.at).toDateString().slice(0, 10) + ' at ' + hm(new Date(r.last.at)) + '.' : 'No ring has reached the hub since this update.';
    }, function () {});
  }
  // Everything the hub signs in to. Set up once, so it stays out of the way: a tick for each, the details behind a tap, and only a problem opens by itself.
  function weatherSetHtml() {
    var h = '', W = state.weatherSettings || {}, w = state.weather || {};
    var wxOk = !!(w.data && !w.error);
    h +=
      (wxOk ? '<div class="set-row"><div><b>' + esc(w.data.station) + '</b><div class="muted small">' + esc(Math.round(w.data.temp)) + esc(w.data.units.temp) + ' now, shown on the home screen</div></div><span class="chip ok">connected</span></div>' : '') +
      (w.error ? '<div class="error">✗ ' + esc(w.error) + '</div>' : W.hasKey && W.stationId && !wxOk ? '<div class="sub">Saved. Waiting for the first reading…</div>' : '') +
      (w.key ? '<div class="sub"><b>' + (w.key === 'bad' ? 'To get your station back' : 'This key may run out soon. To renew it') + ':</b><br>1. On your computer or phone, sign in at <b>wunderground.com/member/api-keys</b>.<br>2. Tap <b>Regenerate</b> (or <b>Generate</b>) and copy the new key.<br>3. Paste it into <b>API key</b> below and save. Leave everything else as it is.</div>' : '') +
      how('wxfields', wxOk ? 'Change station or units' : 'Connect your station',
      (wxOk ? '' : '<div class="sub">Station ID and API key are on wunderground.com → My Profile.</div>') +
      '<div class="field-grid"><label>Station ID<input id="wuStation" value="' + esc(W.stationId || '') + '" autocapitalize="characters"></label>' +
      '<label>API key ' + (W.hasKey ? '<span class="muted">(saved)</span>' : '') + '<input id="wuKey" type="password" placeholder="' + (W.hasKey ? 'leave empty to keep it' : '') + '" autocomplete="off"></label>' +
      '<label>Console address <span class="muted">(live readings)</span><input id="wuConsole" value="' + esc(W.consoleIp || '') + '" placeholder="192.168.7.97" autocapitalize="off"></label>' + '<label>Units<select id="wuUnits">' + opt('m', 'Metric (°C, km/h, mm)', W.units || 'm') + opt('h', 'UK (°C, mph, mm)', W.units) + opt('e', 'Imperial (°F, mph, in)', W.units) + '</select></label></div>' +
      '<div id="wuResult"></div><div class="row"><button class="btn primary" data-save-weather>Save weather</button></div>', !wxOk || !!w.key);
    h += '<div>' + (W.push && W.push.ago < 600 ? '' : '<div class="sub"><b>Live console:</b> ' + esc(W.consoleStatus || 'starting…') + '</div>');
    var pu = W.push, addr = (state.scan && state.scan.localIp) || location.hostname, port = location.port || '80';
    if (pu) h += '<div class="sub"><b>Sent by the console itself:</b> ' + (pu.ago < 600 ? 'working, last one ' + pu.ago + ' seconds ago' + (pu.every ? ', about every ' + pu.every + ' seconds' : '') : 'nothing for ' + Math.round(pu.ago / 60) + ' minutes') + '. ' +
      (pu.error ? '<span class="warn">Could not pass it on to Weather Underground: ' + esc(pu.error) + '</span>' : pu.passedOn ? 'Passed on to Weather Underground too.' : pu.other ? 'The hub doesn\'t pass these on: they come with another Station ID, so the console sends to Weather Underground itself.' : 'Not passed on to Weather Underground: check the Station ID above is the same as in the console.') + '</div>';
    h += how('wxlive', 'Faster updates straight from the console' + (w.data && w.data.live ? ' (on)' : ''),
      '<div class="sub">The hub looks at Weather Underground every 1 to 5 minutes as a rule, and not more often, because your key may only ask so many times a day. The console can send its readings straight to the hub instead: then a gust shows the moment it is sent, and far fewer of those questions are used.</div>' +
      '<div class="sub"><b>Holman Aspect Wi-Fi</b> (worth a try: not every one accepts it). Photograph every box first. Hold the console\'s <b>SENSOR / Wi-Fi</b> key for 6 seconds, join the Wi-Fi called <b>PWS-…</b> on your phone and open <b>http://192.168.1.1</b>. Then, by what the page shows:</div>' +
      '<div class="sub"><b>A third weather server with its own URL box</b> (the MKii): leave Wunderground as it is, and fill in only the third. URL <b>http://' + esc(addr + ':' + port) + '</b>, Station ID <b>hub</b>, Station key <b>hub</b>. Press <b>Apply</b>. To undo it, empty those three boxes.</div>' +
      '<div class="sub"><b>One box called Web server URL</b>: change only that, from rtupdate.wunderground.com to <b>' + esc(addr + ':' + port) + '</b>, and press <b>Apply</b>. The hub passes every reading on to Weather Underground. To undo it, put <b>rtupdate.wunderground.com</b> back.</div>' +
      '<div class="sub">If nothing arrives here within 10 minutes, undo it.</div>' +
      '<div class="sub"><b>Ecowitt type</b>, in the <b>WS View Plus</b> app: pick the station → <b>Weather Services</b> → <b>Customized</b>. Protocol <b>Ecowitt</b>, Server/IP <b>' + esc(addr) + '</b>, Path <b>/data/report/</b>, Port <b>' + esc(port) + '</b>, upload interval as short as it allows (16 seconds or less). Enable it and save.</div>', false);
    h += '</div>';
    return h;
  }
  // Rainbow.ai's rain (core/rainbow.js): a key of your own, and how it does against the gauge.
  function bowSetHtml() {
    var B = state.rainbow || {}, s = B.score, of = function (n, all) { return n + ' of ' + all; };
    return (B.on ? '<div class="set-row"><div><b>' + (B.error ? 'Waiting for Rainbow' : B.says ? 'Says: ' + esc(B.says) : 'Waiting for the first answer') + '</b><div class="muted small">' + (B.used || 0) + ' of its 10,000 free questions used in the last 31 days. The hub stops by itself at ' + B.most + '.</div><div class="muted small">' + (B.map === true ? 'The rain cards and the live rain map go by its radar when it is newer than the hourly one.' : B.map === 'slow' ? 'Its radar for here is new only once in a while, so the live rain map stays on the hourly one, which says when it was taken.' : B.map === false ? 'It has no radar for here, so the live rain map stays on the hourly radar.' : 'Open Weather → Live maps → Rain once, and the hub finds out if it has radar for here.') + '</div></div>' + (B.error ? '' : '<span class="chip ok">connected</span>') + '</div>' : '') +
      (B.error ? '<div class="error">✗ ' + esc(B.error) + '</div>' : '') +
      (B.on ? '<div class="sub"><b>Against your own gauge:</b> ' + (s && s.rain + s.dry ? '</div><table class="wx-log"><tr><th>Half hours</th><th>The hub now</th><th>The old way</th><th>Rainbow alone</th></tr><tr><td>It rained: seen coming</td><td>' + of(s.hubHit, s.rain) + '</td><td>' + of(s.oldHit || 0, s.rain) + '</td><td>' + of(s.bowHit, s.rain) + '</td></tr><tr><td>It stayed dry: said rain</td><td>' + of(s.hubFalse, s.dry) + '</td><td>' + of(s.oldFalse || 0, s.dry) + '</td><td>' + of(s.bowFalse, s.dry) + '</td></tr></table>' +
        ((B.wrong || []).length ? how('bowwrong', 'When Rainbow was wrong', '<table class="wx-log"><tr><th>When</th><th>It said</th><th>Your gauge</th></tr>' + B.wrong.slice().reverse().map(function (x) { return '<tr><td>' + esc(new Date(x.at).toLocaleDateString([], { weekday: 'short', day: 'numeric' })) + ' ' + hm(new Date(x.at)) + '</td><td>' + x.said + ' mm</td><td>' + x.fell + ' mm</td></tr>'; }).join('') + '</table>', false) : '') : 'nothing to compare yet. That takes about an hour.</div>') : '') +
      how('bowkey', B.on ? 'Change or remove the key' : 'Paste your key', '<div class="sub">The key is on developer.rainbow.ai, under API Keys, once the Free plan is switched on. It stays on this hub.</div><div class="field-grid"><label>Rainbow key ' + (B.on ? '<span class="muted">(saved)</span>' : '') + '<input id="bowKey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (B.on ? 'paste a new one to change it' : '') + '"></label></div><div class="row"><button class="btn primary" data-save-bow>Save and test</button>' + (B.on ? '<button class="btn danger" data-bow-off>Remove</button>' : '') + '</div>', !B.on || !!B.error) +
      '<div class="sub bow-by">Powered by <a href="https://rainbow.ai" target="_blank" rel="noopener">Rainbow.ai</a></div>';
  }
  function connections() {
    var g = state.google || {}, P = state.photos || { albums: [] }, W = state.weatherSettings || {}, w = state.weather || {}, l = [], bare = function (x) { return x.replace(/^<h3[^>]*>[^<]*<\/h3>/, ''); };
    var badAlbum = P.albums.filter(function (a) { return a.error; })[0];
    l.push({ key: 'google', name: 'Google calendar and shopping', on: g.signedIn, bad: g.error || '', // (email has its own page, which says so when it needs something)
      body: function () { return bare(googleSettingsHtml()); } });
    l.push({ key: 'photos', name: 'Photo albums', on: P.albums.length > 0, bad: badAlbum ? badAlbum.error : '', body: function () {
      return (P.albums.map(function (a) {
        return '<div class="set-row"><div><b>' + esc(a.title) + '</b><div class="muted small">' + (a.error ? '<span class="warn">' + esc(a.error) + '</span>' : a.count + ' photos' + shownOf(a.id) + (a.total > a.count ? (P.syncing ? ' · downloading ' : ' · ') + a.count + ' of ' + a.total + (P.syncing ? ' so far…' : a.full ? ': the tablet is full' : ' here, the rest will be tried again') : a.partial ? ' · Google only listed part of this album, trying again' : a.checkedAt ? ' · checked ' + esc(ago(a.checkedAt)) : ' · loading…')) + '</div></div>' +
          '<button class="btn danger" data-photo-rm="' + esc(a.id) + '">Remove</button></div>';
      }).join('') || '<div class="muted">None yet: add one under Home screen → Photos.</div>'); } });
    l.push({ key: 'weather', name: 'Weather station', on: !!(W.hasKey && W.stationId), bad: w.error || '', body: weatherSetHtml });
    l.push({ key: 'rainbow', name: 'Rainbow rain', on: !!(state.rainbow || {}).on, bad: (state.rainbow || {}).bad ? state.rainbow.error : '', body: bowSetHtml });
    if (MEDIA_SET.spotify) l.push({ key: 'spotify', name: 'Spotify', on: MEDIA_SET.spotifyOn(), bad: '', body: function () { return bare(MEDIA_SET.spotify()); } });
    state.accounts.filter(function (a) { return a.connected || a.name === 'arlo'; }).forEach(function (a) {
      var br = state.devices[a.name + '-account'];
      l.push({ key: a.name, name: a.label, on: a.connected, bad: a.connected && br && br.needs === 'account' ? 'Needs signing in again' : '', body: function () {
        var si = a.signIn, when = function (t) { return new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); };
        return (si ? '<div class="sub">' + (!si.auto ? 'The hub has no saved Arlo password, so it can\'t sign itself back in. Tap "Sign in to Arlo again" once.' : si.fail ? '<span class="warn">Last try to sign back in didn\'t work: ' + esc(si.fail) + '</span>' : '✓ If Arlo signs the hub out, it signs itself back in.' + (si.back ? ' Last time: ' + esc(when(si.back)) + (si.how === 'code' ? ', with a code Arlo emailed.' : si.how === 'free' ? ', without a code.' : '.') : '') + (si.trusted ? ' Arlo knows this tablet, so no code is needed.' : '')) + '</div>' : '') +
          '<div class="row">' + (a.name === 'eero' ? '<button class="btn" data-groups>Wi-Fi groups</button>' : '') + (a.name === 'arlo' ? '<button class="btn" data-arlo-link>Sign in to Arlo again</button>' + (a.signIn && a.signIn.auto ? '<button class="btn" data-arlo-test>Test signing back in</button>' : '') : '') +
          (a.connected ? '<button class="btn" data-acct-off="' + a.name + '">Disconnect</button>' : '') + '</div>'; } });
    });
    return l;
  }
  function connectionsHtml() {
    var l = connections(), bad = l.filter(function (c) { return c.bad; });
    return '<h3>Connections</h3>' + (bad.length ? '<div class="error">Needs a look: ' + bad.map(function (c) { return esc(c.name); }).join(', ') + '</div>' : '<div class="sub">Everything below keeps itself connected. There\'s nothing to do here unless one shows a ⚠.</div>') +
      '<div class="conn">' + l.map(function (c) {
        return how('c-' + c.key, '<span>' + esc(c.name) + '</span><small class="' + (c.bad ? 'warn' : '') + '">' + (c.bad ? '⚠ ' + esc(c.bad) : c.on ? '✓ Connected' : 'Not set up') + '</small>', c.body());
      }).join('') + '</div>';
  }
  function camAllowed() { try { return localStorage.getItem('hubCamOk') === '1'; } catch (e) { return false; } }
  var MEDIA_SET = {}; // Spotify and speakers, from media.js
  function settingsShow(tab) { return $('settings').className === 'sheet' && state.setTab === tab && !settingsTyping(); }
  function renderSettings() {
    var was = SET_ALIAS[state.setTab];
    if (was) { state.setTab = was[0]; secHand[was[0] + '|' + was[1]] = true; if (was[2]) (state.openHow = state.openHow || {})[was[2]] = true; }
    $('setBody').classList.add('no-adv'); var solo = state.setTab === 'cameras'; if (solo) $('settings').setAttribute('data-solo', ''); else $('settings').removeAttribute('data-solo'); put($('setSeg'), solo && window.HubNights ? HubNights.seg(state.camPart === 'truck' ? 'truck' : 'set') : '');
    $('setTabs').innerHTML = SET_TABS.map(function (t) { return '<button data-settab="' + t[0] + '" class="' + (state.setTab === t[0] ? 'sel' : '') + '">' + (t[0] === 'assistant' ? esc(wakeName()) : t[1]) + (t[0] === 'more' && connections().some(function (c) { return c.bad; }) ? ' <i class="tab-dot" title="Something needs a look"></i>' : '') + '</button>'; }).join('');
    var s = state.settings, h = '';
    var tab = state.setTab;
    if (tab === 'home') {
      {
        var P = state.photos, n = P.albums.reduce(function (t, a) { return t + (a.count || 0); }, 0);
        h += '<h3>Photos</h3><div class="sub">' + (n ? n + ' photos' + (P.syncing ? ', and more on the way…' : '') : 'No photos yet.') + '</div>' +
          '<label class="block">Change photo every<select id="photoSecs">' + [[10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, 'minute'], [300, '5 minutes']].map(function (x) { return opt(x[0], x[1], P.seconds); }).join('') + '</select></label>' +
          P.albums.filter(function (a) { return a.error; }).map(function (a) { return '<div class="sub warn">' + esc(a.title) + ': ' + esc(a.error) + '</div>'; }).join('') +
          (P.albums.some(function (a) { return !/^local:/.test(a.url); }) ? '<div class="row"><button class="btn" data-photo-check' + (P.syncing ? ' disabled' : '') + '>' + (P.syncing ? 'Checking…' : 'Check for new photos now') + '</button></div>' : '') +
          // the wall tablet has no photos of its own worth picking one by one; a phone does
          (onTablet() ? '' : '<div class="row"><button class="btn" data-photo-upload>Add photos from this device</button><span id="photoUpStatus" class="muted small">' + esc(state.photoUpMsg || '') + '</span><input id="photoFiles" type="file" accept="image/*" multiple class="hidden"></div>');
        h += '<h3>Colour theme</h3><div class="sub">For every screen that shows the hub.</div><label class="check-inline"><input id="lookDaily" type="checkbox"' + (s.lookDaily !== false ? ' checked' : '') + '> A different one every day, by itself</label><div class="looks">' + HubLooks.list.map(function (k) {
          var c = function (x) { return HubLooks.tint(x, k.id); };
          return '<button data-look="' + k.id + '" class="' + ((s.look || 'purple') === k.id ? 'sel' : '') + '"><i style="background:linear-gradient(135deg,' + c('#8b7cff') + ',' + c('#5b4de0') + ' 45%,' + c('#1d2258') + ' 46%,' + c('#0b0f30') + ')"></i>' + esc(k.name) + '</button>';
        }).join('') + '</div>';
        h += '<h3>Night mode and look</h3><div class="sub" id="nightLine">' + nightText() + '</div><div class="field-grid">' +
          '<label>Dim the screen at night<select id="dimLevel">' + opt(0, 'Off (stay bright)', s.dimLevel) + opt(0.5, 'A little', s.dimLevel) + opt(0.75, 'Quite dark', s.dimLevel) + opt(0.9, 'Very dark', s.dimLevel) + opt(1, 'Black, with a faint clock', s.dimLevel) + '</select></label>' +
          '<label>Night starts<input id="dimStart" type="time" value="' + esc(s.dimStart || '22:00') + '"></label><label>and ends<input id="dimEnd" type="time" value="' + esc(s.dimEnd || '07:00') + '"></label>' +
          '<label>Light or dark<select id="theme">' + opt('dark', 'Always dark', s.theme || 'dark') + opt('auto', 'Light by day, dark at night', s.theme) + opt('light', 'Always light', s.theme) + '</select></label>' +
          '</div><div class="row"><button class="btn" data-try-night>See how it looks</button></div>' + lampApp() +
          '<label class="block">Box transparency (boxes and cards over the photo)<input id="boxOpacity" type="range" min="20" max="100" step="5" value="' + esc(s.boxOpacity != null ? s.boxOpacity : 70) + '" style="--p:' + ((s.boxOpacity != null ? s.boxOpacity : 70) - 20) / 0.8 + '%"><span class="muted small">Left = see-through, right = solid</span></label>' +
          '<div class="row"><button class="btn primary autosave" data-save-general>Save</button></div>';
      }
    } else if (tab === 'widgets') {
      h += widgetsTab();
    } else if (tab === 'schedules') {
      h += autoListHtml();
    } else if (tab === 'automations') {
      h += rulesHtml();
    } else if (tab === 'devices') {
      {
        var fresh = accountsHtml(false), oth = state.twinklyOthers || [];
        h += '<h3>Add a device</h3><div class="sub">Plugged in something new? Tap this and it shows up in about 10 seconds.</div><div class="row"><button class="btn primary" data-scan-now>Look for new devices</button></div>' +
          (oth.length ? '<div class="sub" style="margin-top:8px">Twinkly lights that aren\'t on the hub. Is one of these part of the Christmas tree?</div>' + oth.map(function (o) {
            return '<div class="set-row"><div>' + esc(o.name) + '</div><button class="btn" data-tree-add="' + esc(o.id) + '">Add to the tree</button></div>';
          }).join('') : '') +
          (fresh ? how('newacct', 'Connect an account (' + esc(state.accounts.filter(function (a) { return a.name !== 'arlo' && !a.connected; }).map(function (a) { return a.label; }).join(', ')) + ')', fresh) : '');
        h += '<h3>Rooms</h3><label class="block">One per line, in the order they show on the home page<textarea id="roomsText" rows="6">' + esc(state.rooms.join('\n')) + '</textarea></label>' +
          '<div class="row"><button class="btn primary" data-save-general>Save rooms</button></div>';
      var offK = s.offKinds || [];
      h += '<h3' + adv(!offK.length) + '>What to show</h3>' +
        [['plug', 'Smart plugs'], ['tv', 'TVs'], ['speaker', 'Speakers']].map(function (k) {
          return '<label class="check-inline"><input type="checkbox" data-kind-on="' + k[0] + '"' + (offK.indexOf(k[0]) < 0 ? ' checked' : '') + '> ' + k[1] + '</label>';
        }).join('') + '<div class="row"><button class="btn primary autosave" data-save-kinds>Save</button></div>';
      var hidden = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (d) { return d.hidden && !d.twin; });
      if (hidden.length) h += '<h3>Hidden devices</h3>' + (hidden.length ? hidden.map(function (d) { return '<div class="set-row"><div>' + esc(d.name) + '</div><button class="btn" data-unhide="' + esc(d.id) + '">Show again</button></div>'; }).join('') : '<div class="muted">None</div>');
      }
    } else if (tab === 'cameras' && state.camPart === 'truck') {
      h += HubLookout.html();
    } else if (tab === 'cameras') {
      var cams = visibleDevices().filter(function (d) { return d.kind === 'camera' && !d.needs; });
      var order = s.wallCameras && s.wallCameras.length ? s.wallCameras.slice() : cams.map(function (d) { return d.id; });
      cams.forEach(function (d) { if (order.indexOf(d.id) < 0 && (!(s.wallCameras && s.wallCameras.length) || addedLater(d))) order.push(d.id); });
      var listed = order.map(function (id) { return state.devices[id]; }).filter(Boolean).concat(cams.filter(function (d) { return order.indexOf(d.id) < 0; }));
      // "There's a camera that says door and then doorbell. It should only be doorbell." (1 January 2027) One on the Arlo account that never sends anything isn't listed either.
      if (!s.showEmptyCameras) listed = listed.filter(function (d) { var st = d.state || {}; return d.adapter !== 'arlo' || st.hasPicture || st.lastMotion || st.battery != null; });
      state.camEdit = state.camEdit || { order: listed.map(function (d) { return d.id; }), on: order.slice() };
      var ce = state.camEdit;
      if (window.HubNights) h += HubNights.settings();
      h += '<h3>Cameras to show</h3><div class="row"><button class="btn primary" data-cam-add>+ Add a camera</button></div>' +
        (ce.order.length ? ce.order.map(function (id, i) {
          var d = state.devices[id];
          if (!d) return '';
          return '<div class="set-row"><div><label class="check-inline" style="margin:0"><input type="checkbox" data-wall-on="' + esc(id) + '"' + (ce.on.indexOf(id) >= 0 ? ' checked' : '') + '> ' + esc(d.name) + '</label>' +
            '<div class="muted small">' + (canLive(d) ? (tapOnly(d) ? 'Live on tap, motion or ring' : 'Live all the time') : 'Pictures only — set it up with its camera account for live video') + '</div></div>' +
            (canLive(d) && isBattery(d) && s.autoLive !== false ? '<button class="btn" data-tap-live="' + esc(id) + '">' + (tapOnly(d) ? 'Play all the time' : 'Only when I tap') + '</button>' : '') +
            '<button class="btn" data-wall-up="' + i + '"' + (i ? '' : ' disabled') + '>▲</button><button class="btn" data-wall-down="' + i + '"' + (i < ce.order.length - 1 ? '' : ' disabled') + '>▼</button></div>';
        }).join('') + '<div class="row"><button class="btn primary autosave" data-save-wall>Save camera wall</button></div>' : '<div class="muted">No cameras found yet.</div>');
      h += '<h3>Live view</h3><label class="block">When Cameras opens (live uses Arlo battery)<select id="autoLive">' + opt('1', 'Always live', s.autoLive === false ? '0' : '1') + opt('0', 'Only when I tap', s.autoLive === false ? '0' : '1') + '</select></label>' +
        '<div class="adv"><select id="showEmpty">' + opt('0', 'Hidden', s.showEmptyCameras ? '1' : '0') + opt('1', 'Shown', s.showEmptyCameras ? '1' : '0') + '</select></div>' +
        '<button class="btn primary autosave" data-save-arlocams>Save</button>';
      var arloBridge = Object.keys(state.devices).map(function (k) { return state.devices[k]; }).filter(function (x) { return x.adapter === 'arlo' && x.kind === 'bridge'; })[0];
      var sig = arloBridge && arloBridge.state ? arloBridge.state : null;
      h += '<h3>Doorbell</h3><div class="sub" id="lastRing"></div>' +
        (sig ? sig.events === 'connected' ? '<div class="sub">✓ Listening for the doorbell.</div>' : !sig.eventError && /^(connecting|off)$/.test(sig.events || 'off') ? '<div class="sub">Connecting to the doorbell…</div>' : '<div class="error">The hub can\'t hear the doorbell: ' + esc(sig.eventError || sig.events || 'off') + '</div>' : '') +
        '<div class="row"><button class="btn" data-test-ring>Test the doorbell</button></div>';
      if (onTablet() && !camAllowed()) h += '<h3>This tablet\'s camera</h3><div class="sub">See through it from your phone: Cameras → Hub tablet camera, with the PIN' + (state.security && state.security.pin ? '' : ' (<b>set one first</b>, under Kids\' internet)') + '. The tablet always shows when it\'s on.</div><div class="row"><button class="btn primary" data-tcam-allow>Allow the front camera</button></div><div id="tcamSay" class="sub"></div>';
      if (onTablet() && window.HubHand) h += HubHand.settings();
      if (arloViaWeb()) {
        var ad = s.arloDirect == null ? 'auto' : s.arloDirect ? 'yes' : 'no';
        h += '<h3>Arlo</h3>' + how('arloadv', 'Advanced Arlo options', '' +
          '<div class="field-grid"><label>Arlo on the Cameras tab<select id="arloOff">' + opt('1', 'Hidden for now', s.arloOff ? '1' : '0') + opt('0', 'Shown', s.arloOff ? '1' : '0') + '</select></label>' +
          '<label>When I tap Cameras<select id="arloDirect">' +
          opt('auto', 'Go straight to Arlo if it\'s my only camera', ad) + opt('yes', 'Always go straight to Arlo', ad) + opt('no', 'Show the camera wall (with an Arlo tile)', ad) +
          '</select></label><label>Open Arlo with<select id="arloOpen">' +
          opt('web', 'Arlo\'s website', s.arloOpen || 'web') + opt('app', 'The Arlo app (if the website gets stuck)', s.arloOpen || 'web') +
          '</select></label></div><div class="row"><button class="btn primary autosave" data-save-arlo>Save</button><button class="btn" data-arlo-link>Link Arlo cameras</button><button class="btn" data-arlo-web>Open Arlo now</button></div>' +
          how('arlohelp', 'About Arlo', 'Arlo shows on its own page because it won\'t let the hub log in. Log in there once; ◁ Back returns to the hub. The Arlo app only opens while the hub isn\'t pinned. Doorbell rings come through the Arlo app\'s notifications.') +
          how('arlolive', 'Try live views inside the hub', 'The hub can try logging in to Arlo itself (same email and password as the app). Arlo has blocked this before, but it can be temporary.<div class="row"><button class="btn primary" data-acct-on="arlo">Show Arlo in the hub (log in)</button></div>'));
      }
    } else if (tab === 'internet') {
      h += internetTabHtml();
    } else if (tab === 'assistant') {
      var V = state.voice || {}, M = V.model || {}, D = V.download || {}, AI = state.assistant || {}, st = AI.status, name = esc(wakeName());
      var brainBad = !AI.geminiKey ? 'Not set up yet: add the free Gemini key under Keys and set-up. Built-in commands (lights, timers, shopping) still work.' : st && !st.ok && st.error ? st.error : '';
      h += '<h3>' + name + '</h3>' + (brainBad ? '<div class="error">' + esc(brainBad) + '</div>' : '') +
        '<label class="check-inline"><input id="vEnabled" type="checkbox"' + (V.enabled !== false ? ' checked' : '') + '> Listen for "Hey ' + name + '"</label>' +
        '<label class="check-inline"><input id="vSpeak" type="checkbox"' + (V.speak !== false ? ' checked' : '') + '> Read replies out loud</label>' +
        '<label class="check-inline"><input id="vWake" type="checkbox"' + (V.wakeScreen !== false ? ' checked' : '') + '> Light the screen up when spoken to</label>' +
        '<label class="check-inline"><input id="aiLive" type="checkbox"' + (AI.liveVoice !== false ? ' checked' : '') + '> Natural conversation (you can interrupt)</label>' +
        '<label style="margin-top:14px">Voice<select id="vVoice">' + [['Gemini voices (free)', [['gemini:Aoede', 'Aoede: breezy, bright woman'], ['gemini:Sulafat', 'Sulafat: warm woman'], ['gemini:Leda', 'Leda: youthful woman'], ['gemini:Zephyr', 'Zephyr: bright, lively'], ['gemini:Puck', 'Puck: upbeat man'], ['gemini:Charon', 'Charon: calm, informative man'], ['gemini:Kore', 'Kore: firm woman']]], ['Deepgram voices (needs the cloud speech key)', [['aura-2-thalia-en', 'Thalia: warm, upbeat woman'], ['aura-2-andromeda-en', 'Andromeda: friendly woman'], ['aura-2-helena-en', 'Helena: caring woman'], ['aura-2-apollo-en', 'Apollo: confident man'], ['aura-2-arcas-en', 'Arcas: smooth man'], ['aura-2-orion-en', 'Orion: calm man']]]].map(function (g) { return '<optgroup label="' + g[0] + '">' + g[1].map(function (o) { return '<option value="' + o[0] + '"' + ((V.ttsVoice || 'gemini:Aoede') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</optgroup>'; }).join('') + '</select></label><div class="row"><button class="btn" data-hear-voice>Hear this voice</button> <span id="vLast" class="muted small">' + (lastVoice ? 'Last spoken by: ' + esc(lastVoice) : '') + '</span></div>';
      if (window.HubKnows) h += HubKnows.html(name);
      h += '<h3>How easily it wakes</h3>' + '<div class="sens-row">' + [[1, 'Careful', 'fewest false wakes'], [2, 'Balanced', ''], [3, 'Very sensitive', 'hears you from further away']].map(function (o) { return '<button class="sens-btn' + ((V.wakeSensitivity || 2) === o[0] ? ' sel' : '') + '" data-sens="' + o[0] + '"><b>' + o[1] + '</b><small>' + o[2] + '</small></button>'; }).join('') + '</div><div class="muted small">Wakes when nobody called? Choose Careful. Misses you? Choose Very sensitive.</div>' + earTryHtml();
      h += '<h3>False alarms and microphone</h3><div id="vStatus" class="small">' + voiceStatusHtml() + '</div>';
      h += '<h3>Keys and set-up</h3>' +
        (AI.geminiKey && !brainBad ? '<div class="sub">✓ ' + (st && st.ok ? 'Working with ' + esc(st.model) : 'Gemini key saved') + '</div>' : '') +
        (AI.liveProblem ? '<div class="warn small">Live conversation didn\'t start at ' + hm(new Date(AI.liveProblem.at)) + ': ' + esc(AI.liveProblem.error) + ' The slower way was used instead.</div>' : '') +
        '<label>Gemini key ' + (AI.geminiKey ? '<span class="muted">(saved)</span>' : '') + '<input id="aiKey" type="password" placeholder="' + (AI.geminiKey ? 'leave empty to keep it' : 'paste the key from Google AI Studio') + '" autocomplete="off"></label>' +
        '<label' + adv(!AI.model) + ' style="margin-top:10px">Model<select id="aiModel">' + opt('', 'Automatic: newest fast model' + (AI.autoModel ? ' (' + AI.autoModel + ')' : ''), AI.model || '') +
          (AI.models || []).map(function (m) { return opt(m, m, AI.model || ''); }).join('') + '</select></label>' +
        '<div class="row"><button class="btn primary" data-ai-save>Save and test</button></div>' +
        how('aihow', AI.geminiKey ? 'Get a new key' : 'How to get the free key (1 minute)',
          '<ol class="ex-list"><li>On your phone or computer open <b>aistudio.google.com/apikey</b> and sign in with your Google account.</li><li>Tap <b>Create API key</b>, then <b>Copy</b>.</li><li>Paste it in the box above and press <b>Save and test</b>.</li></ol><div class="sub">The free allowance is plenty for a home. If it ever runs out, the built-in commands keep working.</div>', !AI.geminiKey) +
        '<div class="field-grid" style="margin-top:18px"><label>Its name<input id="vName" value="' + esc(V.name || 'Nova') + '" maxlength="24" autocomplete="off"></label>' +
        '<label>Deepgram key ' + (V.cloudKey ? '<span class="muted">(saved)</span>' : '<span class="muted">(fewer false alarms, hears you better)</span>') + '<input id="vKey" type="password" placeholder="' + (V.cloudKey ? 'leave empty to keep it' : 'paste key from deepgram.com') + '" autocomplete="off"></label></div>' +
        '<label class="check-inline"><input id="vWall" type="checkbox"' + (isWall() ? ' checked' : '') + '> This screen is the wall tablet</label>' +
        '<label class="check-inline' + (V.anyWords ? '' : ' adv') + '"><input id="vAny" type="checkbox"' + (V.anyWords ? ' checked' : '') + '> Listen for any words (slower, more mistakes)</label>' +
        '<div class="row"><button class="btn primary" data-save-voice>Save name and key</button></div>' +
        '<div' + adv(!V.pico) + '>' + '<div class="muted small">' + (V.pico ? 'A Picovoice key is saved. Picovoice\'s free keys stopped working after June 30, 2026: unless you pay for Picovoice, tap Remove so the built-in ear does the listening.' : 'Optional, and now paid only: Picovoice\'s free keys ended on June 30, 2026. The built-in ear listens without it. With a paid AccessKey from console.picovoice.ai, create the wake word "Hey ' + esc(V.name || 'Nova') + '" under Porcupine (English, platform Web WASM), download the .ppn file and put both here.') + '</div>' +
        '<label>Picovoice AccessKey<input id="vPicoKey" type="password" placeholder="' + (V.pico ? 'leave empty to keep it' : 'paste AccessKey') + '" autocomplete="off"></label>' +
        '<label>Wake word file (.ppn)<input id="vPpn" type="file" accept=".ppn"></label>' +
        '<div class="row"><button class="btn" data-save-pico>Save wake word</button>' + (V.pico ? ' <button class="btn" data-clear-pico>Remove</button>' : '') + '</div>' + '</div>' +
        '<div class="set-row' + (M.ready && !D.error ? ' adv' : '') + '"><div><b>Speech model</b><div class="muted small">' + (M.ready ? '✓ Downloaded (' + Math.round(M.size / 1048576) + ' MB, stays on the tablet)' : D.running ? 'Downloading… ' + (D.pct || 0) + '%' : 'Not downloaded yet (about 40 MB, once)') +
        (D.error ? ' <span class="warn">' + esc(D.error) + '</span>' : '') + '</div></div>' + (M.ready || D.running ? '' : '<button class="btn primary" data-voice-model>Download</button>') + '</div>';
      if (AI.claudeKey) h += '<div class="set-row"><div><b>Claude key (paid)</b><div class="muted small">Only used if there is no Gemini key. Remove it to stay completely free.</div></div><button class="btn danger" data-ai-remove>Remove</button></div>';
    } else {
      var conn = connectionsHtml(), broken = connections().some(function (c) { return c.bad; });
      // Updates look after themselves, so nothing is said about them here ("This hub, I don't really need that", 2 January 2027), only what is wrong, right under Update now.
      h += '<div id="updLine">' + updBad + '</div>' + (broken ? conn : '') +
        '<h3 class="adv">Hub health</h3>' +
        '<label class="check-inline' + (s.nightRestart ? '' : ' adv') + '"><input id="nightRestart" type="checkbox"' + (s.nightRestart ? ' checked' : '') + '> Fresh start every night at 3:30 am (keeps a low-memory tablet quick)</label>' +
        phoneHtml() + (MEDIA_SET.speakers ? MEDIA_SET.speakers() : '') + homeAppHtml();
      if (!broken) h += conn; // all well: last, and closed
      setTimeout(updLine, 0);
    }
    var keep = [], el = $('setBody');
    for (var n = el; n && n !== document.body; n = n.parentElement) keep.push([n, n.scrollTop]);
    el.innerHTML = h;
    lastRingLine();
    groupSections(el);
    keep.forEach(function (k) { k[0].scrollTop = k[1]; });
    if (was) [].forEach.call(el.querySelectorAll('.set-sec > h3'), function (x) { if (x.textContent === was[1]) x.scrollIntoView(); });
  }
  // Each heading and what follows it becomes one row that opens with a tap. The first one starts open, and so does one with a problem.
  var secHand = {};
  $('setBody').addEventListener('click', function (e) {
    var h = e.target.closest('.set-sec > h3'); if (!h || h.parentNode.classList.contains('only')) return;
    var shut = h.parentNode.classList.toggle('shut'); h.setAttribute('aria-expanded', String(!shut));
    secHand[state.setTab + '|' + h.textContent] = !shut;
  });
  $('setBody').addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.set-sec > h3')) { e.preventDefault(); e.target.click(); } });
  function foldSections(el) {
    var all = [].filter.call(el.children, function (x) { return x.classList.contains('set-sec') && !x.classList.contains('adv'); });
    all.forEach(function (x, i) {
      var h = x.querySelector('h3'), hand = secHand[state.setTab + '|' + h.textContent];
      if (all.length < 2) return x.classList.add('only');
      var open = hand != null ? hand : i === 0 || state.setTab === 'schedules' || !!x.querySelector('.error');
      x.classList.toggle('shut', !open); h.setAttribute('role', 'button'); h.setAttribute('tabindex', '0'); h.setAttribute('aria-expanded', String(open));
    });
  }
  function groupSections(el) {
    var kids = [].slice.call(el.childNodes), sec = null;
    kids.forEach(function (n) {
      if (n.nodeType === 1 && n.tagName === 'H3') { sec = document.createElement('section'); sec.className = 'set-sec' + (n.className === 'adv' ? ' adv' : ''); el.insertBefore(sec, n); }
      if (sec) sec.appendChild(n);
    });
    foldSections(el);
  }
  function accountsHtml(on) {
    // Arlo refuses the hub's own login, so it isn't offered: the Cameras tab opens Arlo's website instead.
    return state.accounts.filter(function (a) { return !!a.connected === !!on && (a.name !== 'arlo' || a.connected); }).map(function (a) {
      return '<div class="set-row"><div><b>' + esc(a.label) + '</b> <span class="chip' + (a.connected ? ' ok' : '') + '">' + (a.connected ? 'connected' : 'not connected') + '</span></div>' +
        (a.connected
          ? (a.name === 'eero' ? '<button class="btn" data-groups>Wi-Fi groups</button>' : '') + '<button class="btn" data-acct-off="' + a.name + '">Disconnect</button>'
          : '<button class="btn primary" data-acct-on="' + a.name + '">Connect</button>') + '</div>';
    }).join('');
  }

  // Google itself says so when a sign-in won't last: the project there was never published.
  function googleShort(g) {
    return g.testing ? '<div class="error"><b>' + (g.endsAt ? 'Google will sign the hub out ' + esc(new Date(g.endsAt).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' })) : 'Google signs the hub out every 7 days') + '</b>, because the project is still in Testing. To stop that for good, on a computer: <b>console.cloud.google.com</b> → APIs &amp; Services → OAuth consent screen → Audience → <b>Publish app</b> → Confirm. (Is it grey? Fill in the Branding page first.) After that, sign in here once more.' + (g.signedIn && onTablet() ? '<div class="row"><button class="btn" data-g-signin>Sign in once more</button></div>' : '') + '</div>' : '';
  }
  function googleSettingsHtml() {
    var g = state.google, h = '';
    if (g.signedIn) {
      h += '<h3>Google account</h3><div class="set-row"><div><b>Signed in</b> <span class="chip ok">connected</span></div><button class="btn" data-g-signout>Sign out</button></div>' +
        googleShort(g) + (g.error ? '<div class="error">' + esc(g.error) + '</div>' : '') +
        '<h3>Calendars to show</h3><div class="check-list">' + g.calendars.map(function (c) {
          return '<label><input type="checkbox" data-gcal="' + esc(c.id) + '"' + (c.shown ? ' checked' : '') + '><span><b style="color:' + esc(c.color) + '">●</b> ' + esc(c.name) + (c.writable ? '' : ' <span class="muted">(read only)</span>') + '</span></label>';
        }).join('') + '</div>' +
        '<label class="block">Shopping list (a list in Google Tasks)<input id="gList" value="' + esc(g.shopping.listTitle || 'Shopping') + '"></label>' +
        '<div class="row"><button class="btn primary autosave" data-g-save>Save</button><button class="btn" data-g-refresh>Refresh now</button></div>';
      return h;
    }
    h += '<h3>Google Calendar and shopping list</h3>' + googleShort(g) +
      (g.configured ? '<div class="set-row"><div><b>Codes saved</b><div class="muted small">' + (onTablet() ? 'Sign in to finish.' : 'Now open Settings → More → Connections → Google on the tablet and sign in there.') + '</div></div>' + (onTablet() ? '<button class="btn primary" data-g-signin>Sign in with Google</button>' : '') + '</div>' : '') +
      how('gsetup', 'Setup steps (about 10 minutes, on a computer)', '<ol>' +
      '<li>Go to <b>console.cloud.google.com</b> and create a project called "Home hub".</li>' +
      '<li>APIs &amp; Services → Library: turn on <b>Google Calendar API</b>, <b>Google Tasks API</b> and <b>Gmail API</b>.</li>' +
      '<li>OAuth consent screen: <b>External</b>, app name "Home hub", add yourself as a test user, then <b>Publish app</b> (otherwise Google signs the hub out every 7 days). Is that button grey? Fill in the Branding page first: both emails, and a home page and privacy policy link. No logo.</li>' +
      '<li>Credentials → Create credentials → OAuth client ID → <b>Desktop app</b>. Paste the Client ID and secret below.</li>' +
      '<li>On the tablet tap <b>Sign in with Google</b>. If Google warns the app isn\'t verified: Advanced → Go to Home hub.</li></ol>' + googleFromMacTip(), !g.configured) +
      how('gcodes', g.configured ? 'Change saved codes' : 'Paste your codes',
        '<label class="block">Client ID<input id="gId" placeholder="…apps.googleusercontent.com" autocomplete="off" autocapitalize="off"></label>' +
        '<label class="block">Client secret ' + (g.configured ? '<span class="muted">(saved)</span>' : '') + '<input id="gSecret" type="password" placeholder="' + (g.configured ? 'leave empty to keep it' : '') + '" autocomplete="off"></label>' +
        '<div class="row"><button class="btn primary" data-g-save-client>Save codes</button></div>', !g.configured) +
      (g.error ? '<div class="error">' + esc(g.error) + '</div>' : '');
    return h;
  }

  function fail(er) { toast(er.message, true); }
  $('setBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-look]'); if (!b) return;
    var was = state.settings.look; state.settings.look = b.getAttribute('data-look'); applyLook(); renderSettings();
    api('POST', '/api/settings', { look: state.settings.look }).then(function () { applyLook(true); }, function (er) { state.settings.look = was; applyLook(true); renderSettings(); fail(er); });
  });
  function saveGeneral() {
    var body = {};
    if ($('dimStart')) { body.dimStart = $('dimStart').value; body.dimEnd = $('dimEnd').value; body.dimLevel = Number($('dimLevel').value); body.theme = $('theme').value; if ($('boxOpacity')) body.boxOpacity = Number($('boxOpacity').value); }
    if ($('roomsText')) { body.rooms = $('roomsText').value.split('\n'); body.scanEveryMinutes = Number($('scanEvery').value); }
    return api('POST', '/api/settings', body).then(function () { ['dimStart', 'dimEnd', 'dimLevel'].forEach(function (k) { if (k in body) state.settings[k] = body[k]; }); if ($('nightLine')) $('nightLine').innerHTML = nightText(); tick(); toast('Saved'); }, fail);
  }
  $('setBody').addEventListener('input', function (e) {
    if (e.target.id !== 'clientQ') return;
    state.clientQ = e.target.value; var pos = e.target.selectionStart;
    renderSettings(); var el = $('clientQ'); if (el) { el.focus(); el.setSelectionRange(pos, pos); }
  });
  $('setBody').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var v;
    if (b.hasAttribute('data-try-night')) { // ten seconds of night, whatever the time
      if (!Number(state.settings.dimLevel)) return toast('Night mode is off. Choose how dark first.', true);
      $('settings').className = 'sheet hidden';
      dimTryUntil = Date.now() + 10000; tick(); setTimeout(tick, 10100);
      return;
    }
    if (b.hasAttribute('data-upd-auto')) { b.disabled = true; return api('POST', '/api/settings', { autoUpdate: true }).then(function () { state.settings.autoUpdate = true; toast('The hub updates by itself again'); updLine(); }, function (er) { b.disabled = false; fail(er); }); }
    if (b.hasAttribute('data-inet-unlock')) return askPin('Kids\' internet needs the PIN.').then(function () { renderSettings(); }, function () {});
    if (b.hasAttribute('data-inet-set')) {
      var on = b.getAttribute('data-on') === '1';
      return act(b.getAttribute('data-inet-set'), 'power', on).then(function () { toast(on ? 'Internet is back on.' : 'Internet blocked.'); renderSettings(); }, function () {});
    }
    if (b.hasAttribute('data-client-mac')) {
      var pz = b.getAttribute('data-paused') === '1';
      b.disabled = true;
      return act('eero-account', 'pauseClient', { mac: b.getAttribute('data-client-mac'), others: (b.getAttribute('data-others') || '').split(',').filter(Boolean), paused: pz }).then(function () { toast(pz ? 'Blocked.' : 'Back on.'); renderSettings(); }, function () { b.disabled = false; });
    }
    if (b.hasAttribute('data-client-edit')) return netInfoOpen(b.getAttribute('data-client-edit'));
    if (b.getAttribute('data-act') === 'grpSync') return groupsClick('grpSync', b.getAttribute('data-val'));
    if (b.hasAttribute('data-inet-groups')) return openGroups();
    if (b.hasAttribute('data-save-general')) return saveGeneral();
    if (b.hasAttribute('data-pin-set')) {
      var p1 = $('pinNew').value.trim(), p2 = $('pinNew2').value.trim();
      if (!/^\d{4,8}$/.test(p1)) return toast('The PIN must be 4 to 8 digits.', true);
      if (p1 !== p2) return toast('The two PINs are different.', true);
      return api('POST', '/api/pin/set', { pin: p1 }).then(function (r) {
        unlockToken = r.token; state.security = { pin: true, digits: p1.length }; renderSettings();
        toast('PIN set. Settings will ask for it from now on.');
      }, fail);
    }
    if (b.hasAttribute('data-pin-remove')) {
      if (!confirm('Remove the PIN? Anyone will be able to change the settings.')) return;
      return api('POST', '/api/pin/set', { pin: '' }).then(function () {
        unlockToken = null; state.security = { pin: false }; renderSettings(); toast('PIN removed.');
      }, fail);
    }
    if (b.hasAttribute('data-photo-upload')) return $('photoFiles').click();
    if (b.hasAttribute('data-photo-check')) { b.disabled = true; b.textContent = 'Checking…'; return api('POST', '/api/photos/sync', {}).then(null, fail); }
    if ((v = b.getAttribute('data-photo-rm'))) {
      if (!confirm('Stop showing this album?')) return;
      return api('POST', '/api/photos/remove', { id: v }).then(function (r) { state.photos = r; renderSettings(); }, fail);
    }
    if (b.hasAttribute('data-save-bow') || b.hasAttribute('data-bow-off')) {
      var off = b.hasAttribute('data-bow-off'), bk = $('bowKey').value.trim(); if (!off && !bk) return toast('Paste the key first.', true); if (off && !confirm('Remove the Rainbow key? The rain map goes on with the radar and the gauges.')) return;
      b.disabled = true; b.textContent = off ? 'Removing…' : 'Checking…';
      return api('POST', '/api/weather/rainbow', off ? { remove: true } : { key: bk }).then(function (r) { state.rainbow = r; $('bowKey').value = ''; renderSettings(); toast(off ? 'Removed' : r.error || 'Rainbow is connected', !!r.error && !off); }, function (er) { b.disabled = false; b.textContent = off ? 'Remove' : 'Save and test'; fail(er); });
    }
    if (b.hasAttribute('data-save-weather')) {
      b.disabled = true; b.textContent = 'Checking…';
      var body = { stationId: $('wuStation').value, units: $('wuUnits').value };
      if ($('wuKey').value.trim()) body.apiKey = $('wuKey').value.trim();
      if ($('wuConsole')) body.consoleIp = $('wuConsole').value;
      return api('POST', '/api/weather/settings', body).then(function (r) {
        state.weatherSettings = r.settings; state.weather = { data: r.data, error: r.error, configured: r.configured, key: r.key };
        renderSettings(); renderWeather();
        if ($('wuResult')) $('wuResult').scrollIntoView({ block: 'center' });
        toast(r.error ? 'Weather not working: ' + r.error : 'Weather connected', !!r.error);
      }, function (er) { fail(er); renderSettings(); });
    }
    if (state.setTab === 'schedules' && (v = b.getAttribute('data-act'))) {
      // Making or changing one opens in its own window, and comes back here afterwards.
      if (/^(scEdit|schNew|schEdit|planNew)$/.test(v)) { openAutomation(); state.autoFrom = true; }
      return automationClick(v, b.getAttribute('data-val'), b);
    }
    if ((v = b.getAttribute('data-acct-on'))) return openAccount(v);
    if (b.hasAttribute('data-groups')) return openGroups();
    if ((v = b.getAttribute('data-acct-off'))) {
      if (!confirm('Disconnect this account? Its tiles will be removed from the dashboard.')) return;
      return api('POST', '/api/accounts/' + v + '/disconnect').then(function () { load().then(renderSettings); }, fail);
    }
    if ((v = b.getAttribute('data-tree-add'))) return api('POST', '/api/tree/add', { id: v }).then(function () { toast('Added. Scanning…'); }, fail);
    if ((v = b.getAttribute('data-unhide'))) return act(v, 'hide', false).then(function () { b.parentNode.remove(); });
    if (b.hasAttribute('data-g-save-client')) {
      var gb = { clientId: $('gId').value.trim() };
      if ($('gSecret').value.trim()) gb.clientSecret = $('gSecret').value.trim();
      return api('POST', '/api/google/settings', gb).then(function () { toast('Saved. Now sign in.'); return load(); }, fail).then(renderSettings);
    }
    if (b.hasAttribute('data-g-signout')) {
      if (!confirm('Sign out of Google? The calendar and shopping list will stop showing here.')) return;
      return api('POST', '/api/google/signout').then(function () { return load(); }, fail).then(renderSettings);
    }
    if (b.hasAttribute('data-g-save')) {
      var ids = [], boxes = $('setBody').querySelectorAll('[data-gcal]');
      for (var k = 0; k < boxes.length; k++) if (boxes[k].checked) ids.push(boxes[k].getAttribute('data-gcal'));
      return api('POST', '/api/google/settings', { calendars: ids, taskListTitle: $('gList').value.trim() }).then(function () {
        toast('Saved'); return api('POST', '/api/google/refresh');
      }, fail);
    }
    if (b.hasAttribute('data-g-refresh')) return api('POST', '/api/google/refresh').then(function () { toast('Up to date'); }, fail);
    var ce = state.camEdit, saveWall = function () { var x = $('setBody').querySelector('[data-save-wall]'); if (x) x.click(); };
    if ((v = b.getAttribute('data-wall-up')) || (v = b.getAttribute('data-wall-down'))) {
      var i = Number(v), j = b.hasAttribute('data-wall-up') ? i - 1 : i + 1;
      var t = ce.order[i]; ce.order[i] = ce.order[j]; ce.order[j] = t;
      return saveWall();
    }
    if (b.hasAttribute('data-save-wall')) {
      var list = ce.order.filter(function (id) { return ce.on.indexOf(id) >= 0; });
      var offL = ce.order.filter(function (id) { return ce.on.indexOf(id) < 0; });
      return api('POST', '/api/settings', { wallCameras: list, wallOff: offL }).then(function () { state.settings.wallCameras = list; state.settings.wallOff = offL; state.camEdit = null; renderSettings(); toast('Saved'); }, fail);
    }
    if (b.hasAttribute('data-save-kinds')) {
      var offk = [].slice.call(document.querySelectorAll('[data-kind-on]')).filter(function (x) { return !x.checked; }).map(function (x) { return x.getAttribute('data-kind-on'); });
      return api('POST', '/api/settings', { offKinds: offk }).then(function () { load().then(renderSettings); toast('Saved'); }, fail);
    }
    if (b.hasAttribute('data-save-brands')) {
      var off = [].slice.call(document.querySelectorAll('[data-brand]')).filter(function (x) { return !x.checked; }).map(function (x) { return x.getAttribute('data-brand'); });
      return api('POST', '/api/settings', { offBrands: off }).then(function () { load().then(renderSettings); toast(off.length ? 'Saved. The hub now leaves ' + off.length + ' brand' + (off.length > 1 ? 's' : '') + ' alone.' : 'Saved'); }, fail);
    }
    if (b.hasAttribute('data-save-arlo')) {
      var v = $('arloDirect').value;
      return api('POST', '/api/settings', { arloDirect: v === 'auto' ? null : v === 'yes', arloOpen: $('arloOpen').value, arloOff: $('arloOff').value === '1' }).then(function () { toast('Saved'); }, fail);
    }
    if (b.hasAttribute('data-save-arlocams')) {
      return api('POST', '/api/settings', { showEmptyCameras: $('showEmpty').value === '1', autoLive: $('autoLive').value === '1' }).then(function () { toast('Saved'); }, fail);
    }
    if (b.hasAttribute('data-arlo-link')) { arloSignIn(); return; }
    if (b.hasAttribute('data-arlo-test')) { b.disabled = true; b.textContent = 'Testing… (up to a minute)'; return api('POST', '/api/accounts/arlo/test').then(function () { toast('It works: the hub signed itself back in to Arlo.'); renderSettings(); }, function (e) { fail(e); renderSettings(); }); }
    if (b.hasAttribute('data-arlo-web')) return openArloWeb();
    if (b.hasAttribute('data-test-ring')) { closeSheets(); return api('POST', '/api/doorbell/test', {}).catch(fail); }
    if (b.hasAttribute('data-clear-pico')) {
      return api('POST', '/api/voice/settings', { picoClear: true }).then(function (r) { state.voice = r; renderSettings(); toast('Removed'); if (window.HubVoice && HubVoice.status().state !== 'off') HubVoice.refresh(); }, fail);
    }
    if (b.hasAttribute('data-save-pico')) {
      var pf = $('vPpn').files && $('vPpn').files[0], pk = $('vPicoKey').value.trim();
      var sendPico = function (ppn) {
        var body = {}; if (pk) body.picoKey = pk; if (ppn) body.picoPpn = ppn;
        if (!pk && !ppn) return toast('Paste the AccessKey and choose the .ppn file.', true);
        return api('POST', '/api/voice/settings', body).then(function (r) { state.voice = r; renderSettings(); toast(r.pico ? 'Saved. Say "Hey ' + (r.name || 'Nova') + '".' : 'Saved. Now add the other half (key and .ppn file).'); if (window.HubVoice && HubVoice.status().state !== 'off') HubVoice.refresh(); }, fail);
      };
      if (!pf) return sendPico(null);
      var fr = new FileReader();
      fr.onload = function () { var u = new Uint8Array(fr.result), bin = ''; for (var i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]); sendPico(btoa(bin)); };
      fr.onerror = function () { toast('Couldn\'t read that file.', true); };
      fr.readAsArrayBuffer(pf);
      return;
    }
    if (b.hasAttribute('data-sens')) {
      return api('POST', '/api/voice/settings', { wakeSensitivity: Number(b.getAttribute('data-sens')) }).then(function (r) {
        state.voice = r; renderSettings(); toast('Saved'); if (window.HubVoice && HubVoice.status().state !== 'off') HubVoice.refresh();
      }, fail);
    }
    if (b.hasAttribute('data-save-voice')) {
      var wasWall = isWall();
      setWall($('vWall').checked);
      if ($('aiLive')) api('POST', '/api/assistant/settings', { liveVoice: $('aiLive').checked }).then(function (r) { state.assistant = r; }, function () {});
      return api('POST', '/api/voice/settings', { name: $('vName').value, enabled: $('vEnabled').checked, speak: $('vSpeak').checked, wakeScreen: $('vWake').checked, anyWords: $('vAny').checked, deepgramKey: $('vKey').value.trim() || undefined, ttsVoice: $('vVoice') ? $('vVoice').value : undefined }).then(function (r) {
        state.voice = r; toast('Saved. Say "Hey ' + r.name + '"');
        if (window.HubVoice) {
          if (!isWall() || r.enabled === false) HubVoice.stop();
          else if (wasWall && HubVoice.status().state !== 'off') HubVoice.refresh();
          else startListening();
        }
        topButtons(); renderSettings();
      }, fail);
    }
    if (b.hasAttribute('data-voice-model')) return api('POST', '/api/voice/model').then(function (r) { state.voice.download = r.download; renderSettings(); }, fail);
    if (b.hasAttribute('data-voice-try')) {
      var said = $('vTry').value.trim();
      if (!said) return;
      $('vTryOut').textContent = '…';
      return api('POST', '/api/voice/command', { text: said, source: convId }).then(function (r) {
        $('vTryOut').innerHTML = (r.ok === false ? '<span class="warn">' : '✓ ') + esc(r.reply) + (r.ok === false ? '</span>' : '');
        voiceConfirmId = r.confirm ? r.confirm.id : null;
        if (r.pin) voicePin(r.pin);
      }, fail);
    }
    if (b.hasAttribute('data-ai-save')) {
      var body2 = { geminiModel: $('aiModel').value };
      if ($('aiLive')) body2.liveVoice = $('aiLive').checked;
      if ($('aiKey').value.trim()) body2.geminiKey = $('aiKey').value.trim();
      b.disabled = true; b.textContent = 'Checking…';
      return api('POST', '/api/assistant/settings', body2).then(function () { return api('POST', '/api/assistant/test'); }).then(function (r) {
        state.assistant = r; if (window.HubVoice) HubVoice.refresh(); renderSettings();
        toast(r.status && r.status.ok ? 'Nova is connected to Gemini.' : (r.status && r.status.error) || 'Saved', !(r.status && r.status.ok));
      }, function (er) { b.disabled = false; b.textContent = 'Save and test'; fail(er); });
    }
    if (b.hasAttribute('data-ai-remove')) {
      if (!confirm('Remove the Claude key? The free built-in assistant will answer instead.')) return;
      return api('POST', '/api/assistant/settings', { apiKey: '' }).then(function (r) {
        state.assistant = r;
        renderSettings(); toast('Removed');
      }, fail);
    }
    if (b.hasAttribute('data-tcam-allow')) {
      return openFrontCam().then(function (st) { st.getTracks().forEach(function (t) { t.stop(); }); try { localStorage.setItem('hubCamOk', '1'); } catch (e) {} $('tcamSay').textContent = '✓ Allowed. It works, and it\'s off again now.'; }, function (e) {
        $('tcamSay').textContent = window.HubApp && !HubApp.hasCamera ? 'The Home app needs updating first: Settings → More → Update the Home app.' : e.message; });
    }
    if (b.hasAttribute('data-hand')) return HubHand.tap(b);
    if (b.hasAttribute('data-scan-now')) { toast('Looking for devices…'); return api('POST', '/api/scan').catch(fail); }
    if (b.hasAttribute('data-make-home')) { try { HubApp.makeHome(); } catch (er) { toast('Update the Home app first.', true); } return; }
    if (b.hasAttribute('data-homeapp')) {
      b.disabled = true;
      var tries = 60, ha = function (r) {
        if ($('homeAppSay')) $('homeAppSay').innerHTML = esc(r.message || '') + (r.state === 'working' ? '' : ' ' + HubApps.apkLink);
        if (r.state === 'working' && --tries > 0) setTimeout(function () { api('GET', '/api/hubapp/install').then(ha, hx); }, 1500); else b.disabled = false;
      }, hx = function (er) { b.disabled = false; if ($('homeAppSay')) $('homeAppSay').textContent = er.message; };
      return api('POST', '/api/hubapp/install', {}).then(ha, hx);
    }
  });
  // After an update the hub restarts for a few seconds: show a calm message and reload by itself once it answers again,
  // instead of letting the screen fail. Gives up after five minutes.
  function waitForHub() {
    var box = document.getElementById('hubUpdating');
    if (!box) {
      box = document.createElement('div'); box.id = 'hubUpdating';
      box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(10,12,16,.92);color:#fff;display:flex;align-items:center;justify-content:center;font:600 22px system-ui,sans-serif;text-align:center;padding:24px';
      box.textContent = 'Updating… back in a few seconds';
      document.body.appendChild(box);
    }
    var started = Date.now(), wentDown = false;
    (function poll() {
      fetch('/health', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : Promise.reject(); }).then(function (h) {
        // Back (it restarted: it was down, or its uptime is brand new): reload into the new version.
        if (wentDown || h.uptime < 20 || Date.now() - started > 90000) return location.reload();
        setTimeout(poll, 1000);
      }, function () {
        wentDown = true;
        if (Date.now() - started > 300000) { box.remove(); toast('The hub is taking longer than usual to come back.', true); return; }
        setTimeout(poll, 1500);
      });
    })();
  }
  // If the hub stays unreachable for a while (Android killed Termux), offer a one-tap way back: on an Android tablet the button opens
  // Termux, and opening Termux starts the hub again. The screen then reloads itself as soon as the hub answers.
  (function hubWatch() {
    var fails = 0, box = null, soft = null;
    function show() {
      if (box) return;
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99998;background:#7a1f1f;color:#fff;padding:14px 18px;font:600 18px system-ui,sans-serif;display:flex;gap:16px;align-items:center;justify-content:center;text-align:center';
      box.innerHTML = '<span>The hub has stopped.</span><span id="hwMsg" style="font-weight:400">Tap Restart (the Hub Keeper app on the tablet starts it again), or open the Termux app on the tablet.</span>' +
        '<button id="hwBtn" style="font:600 17px system-ui,sans-serif;padding:10px 18px;border-radius:10px;border:0;background:#fff;color:#7a1f1f">Restart hub</button>';
      $('hwBtn').onclick = function () {
        // The keeper app on the tablet listens on port 8090, separate from the hub, so it answers even when the hub is down.
        fetch('/front/restart', { method: 'POST' }).catch(function () {});
        fetch('http://' + location.hostname + ':8090/restart', { mode: 'no-cors' }).then(function () { $('hwMsg').textContent = 'Asked the tablet to restart the hub. This page reloads when it is back (up to a minute).'; },
          function () { $('hwMsg').textContent = 'The Hub Keeper app did not answer. Open the Termux app on the tablet instead.'; });
      };
      document.body.appendChild(box);
    }
    setInterval(function () {
      fetch('/health', { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('x');
        if (fails >= 3 && !state.sending) return location.reload(); // it was down and is back: load the fresh page
        fails = 0; if (box) { box.remove(); box = null; } if (soft) { soft.remove(); soft = null; }
      }).catch(function () {
        fails++;
        // A restart for an update takes up to a minute on this tablet: say so quietly first, and only call it stopped after 90 seconds.
        if (fails >= 2 && fails < 18 && !soft) {
          soft = document.createElement('div');
          soft.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:99997;background:rgba(20,40,90,.92);color:#fff;padding:10px 20px;border-radius:999px;font:600 16px system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.4)';
          soft.textContent = 'Updating… back in a moment';
          document.body.appendChild(soft);
        }
        if (fails >= 18) { if (soft) { soft.remove(); soft = null; } show(); }
      });
    }, 5000);
  })();
  // What is wrong with updating, if anything: shown at the top of Settings → More. Nothing wrong is no line at all.
  var updBad = '';
  function updLine() {
    if (!$('updLine')) return;
    api('GET', '/api/update/status').then(function (u) {
      updBad = !u.auto ? '<div class="error">The hub isn\'t updating by itself.<div class="row"><button class="btn primary" data-upd-auto>Turn updates on</button></div></div>' : u.checkOk === false && u.failures > 4 ? '<div class="error">The hub hasn\'t been able to get updates for a while: ' + esc(u.error || 'unknown') + '</div>' : ''; // (a moment without internet is no news)
      if ($('updLine')) $('updLine').innerHTML = updBad;
    }, function () {});
  }
  var AUTO = [['[data-kind-on]', 'data-save-kinds'], ['[data-brand]', 'data-save-brands'], ['#vEnabled,#vWall,#vSpeak,#vWake,#vAny,#aiLive,#vVoice', 'data-save-voice'],
    ['[data-gcal]', 'data-g-save'], ['#arloOff,#arloDirect,#arloOpen', 'data-save-arlo'], ['#showEmpty,#autoLive', 'data-save-arlocams'], ['#dimStart,#dimEnd,#theme,#dimLevel,#boxOpacity', 'data-save-general']];
  $('setBody').addEventListener('toggle', function (e) {
    var k = e.target.getAttribute && e.target.getAttribute('data-how');
    if (k) { state.openHow = state.openHow || {}; state.openHow[k] = e.target.open; }
  }, true);
  $('setBody').addEventListener('change', function (e) {
    var t = e.target, ce = state.camEdit;
    // Toggles and dropdowns save themselves: no Save button to hunt for.
    for (var ai = 0; ai < AUTO.length; ai++) {
      if (t.matches && t.matches(AUTO[ai][0])) { var ab = $('setBody').querySelector('[' + AUTO[ai][1] + ']'); if (ab) ab.click(); break; }
    }
    if (t.id === 'nightRestart') api('POST', '/api/settings', { nightRestart: t.checked }).then(function () { state.settings.nightRestart = t.checked; toast('Saved'); }, fail);
    if (t.id === 'lookDaily') api('POST', '/api/settings', { lookDaily: t.checked }).then(function () { state.settings.lookDaily = t.checked; toast(t.checked ? 'A new theme every morning' : 'It stays on this one'); }, fail);
    if (t.id === 'photoFiles') return uploadPhotos(Array.prototype.slice.call(t.files || []));
    if (t.id === 'photoSecs') api('POST', '/api/photos/settings', { seconds: Number(t.value) }).then(function (r) { state.photos = r; startPhotos(); }, fail);
    if (t.hasAttribute('data-wall-on') && ce) {
      var id = t.getAttribute('data-wall-on'), i = ce.on.indexOf(id);
      if (t.checked && i < 0) ce.on.push(id);
      if (!t.checked && i >= 0) ce.on.splice(i, 1);
      var sw = $('setBody').querySelector('[data-save-wall]'); if (sw) sw.click();
    }
  });
  $('setBody').addEventListener('keydown', function (e) {
    if (e.target.id === 'aiKey' && e.keyCode === 13) $('setBody').querySelector('[data-ai-save]').click();
    if (e.target.id === 'vTry' && e.keyCode === 13) $('setBody').querySelector('[data-voice-try]').click();
  });

  // ======================================================================
  // Live updates
  // ======================================================================
  function load() {
    return fetch('/api/state').then(function (r) { return r.json(); }).then(function (s) {
      state.devices = {};
      s.devices.forEach(function (d) { state.devices[d.id] = d; });
      state.phone = s.phone || null;
      state.rules = s.rules || []; state.notes = s.notes || []; state.lists = s.lists || []; renderNotes();
      setTimeout(function () { applyLook(true); }, 0); state.dropWaiting = s.dropWaiting || 0; state.timers = s.timers || []; state.reminders = s.reminders || []; renderTimers(); state.rooms = s.rooms; state.settings = s.settings; state.scan = s.scan; state.scanSeenAt = Date.now(); state.version = s.version; state.build = state.build || s.build; state.accounts = s.accounts || []; state.brands = s.brands || [];
      state.automation = s.automation || { scenes: [], schedules: [] }; state.assistant = s.assistant || {}; state.twinklyOthers = s.twinklyOthers || []; state.treeStatus = s.treeStatus || null;
      state.security = s.security || { pin: false };
      heldCards(); s.devices.forEach(musicCard); wifiLogBack();
      var firstVoice = !state.voice;
      state.voice = s.voice || {};
      if (firstVoice) startListening();
      topButtons();
      if (s.weather) state.weather = s.weather;
      if (s.weatherSettings) state.weatherSettings = s.weatherSettings; if (s.rainbow) state.rainbow = s.rainbow; if (s.rainNext) state.rainNext = s.rainNext; if (s.lightLists) state.lightLists = s.lightLists;
      rainLoad();
      if (s.photos) state.photos = s.photos;
      if (s.google) state.google = s.google;
      state.live = s.live || {};
      tick(); render(); renderScan();
    });
  }
  // Let the hub keep the latest voice diagnostics from this screen, so a wake-word problem can be looked at from anywhere.
  setInterval(function () {
    if (!window.HubVoice || !HubVoice.diag || !isWall() || HubVoice.status().state === 'off') return;
    try { fetch('/api/voice/diag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(HubVoice.diag()) }).catch(function () {}); } catch (e) {}
  }, 5000);
  var renderQueued = false;
  // Not while a finger is down on something: what it is on would be swapped for a new one, and the tap lost. (Held for long, it goes ahead.)
  var finger = 0;
  document.addEventListener('pointerdown', function () { finger = Date.now(); }, true);
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { var was = finger; setTimeout(function () { if (finger === was) finger = 0; }, 60); }, true); });
  // While the lights panel is open only the panel itself is kept up to date: nobody uses the page behind it, and drawing all of that at every word from a device held the panel up (the wall tablet said so itself, 2 January 2027).
  // The page behind is drawn the moment the panel closes, and it closes by itself after a minute.
  var behind = false;
  function lightsOpen() { return !$('lights').classList.contains('hidden'); }
  function catchUp() { if (behind) { behind = false; setTimeout(render, 30); } }
  function queueRender() {
    if (renderQueued) return; renderQueued = true;
    var go = function () {
      if (Date.now() - finger < 2000) return setTimeout(go, 80); renderQueued = false; if (!lightsOpen()) return render();
      behind = true; lqRender(); if (state.openId && state.sheetMode === 'device') renderSheet();
    };
    setTimeout(go, 150);
  }
  function on(es, name, fn) { es.addEventListener(name, function (e) { try { fn(JSON.parse(e.data)); } catch (er) { console.error(er); } }); }
  // Safety net for screens whose live connection dropped (a sleeping laptop, a background tab): every 10 seconds,
  // and as soon as the tab is shown again, ask the hub which version it is and reload if it changed.
  var staleSince = 0;
  function checkBuild() {
    if (!state.build) return;
    fetch('/api/build', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.build || j.build === state.build) { staleSince = 0; return; }
      if (!staleSince) staleSince = Date.now();
      if (!state.sending && (!busyTyping() || Date.now() - staleSince > 60000)) location.reload(); // don't wait forever on an open window
    }, function () {});
  }
  setInterval(checkBuild, 10000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkBuild(); });
  // A phone that was asleep often holds a dead connection: start a fresh one straight away, so what's on screen is right.
  var liveEs = null, hidAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hidAt = Date.now(); return; }
    if (hidAt && Date.now() - hidAt > 10000 && liveEs && !isWall()) { liveEs.close(); connect(); }
    hidAt = 0;
  });
  function connect() {
    var es = new EventSource('/api/events'), openAt = 0;
    window.__hubEs = es; (window.__hubOn || []).forEach(function (x) { on(es, x[0], x[1]); }); // kept, so a new connection gets them too
    // After an update the hub restarts with new screens: reload to show them (and fetch everything again).
    on(es, 'hello', function (h) { var off = h.now - Date.now(); state.skew = Math.abs(off) > 150 ? off : 0; // how far this screen's clock is from the hub's
      if (state.build && h.build && h.build !== state.build) safeReload(); else if (state.build && Date.now() - openAt > 5000) load(); }); // (just opened: onopen has asked already)
    on(es, 'timers', function (l) { state.timers = l; renderTimers(); });
    on(es, 'timerDone', timerRang);
    on(es, 'timerSound', timerSound);
    on(es, 'timerStop', function () { if (timerAlert) { chimeStop(); clearInterval(timerRing); timerRing = null; timerAlert = null; ringBlocked = null; timerGone(); } });
    on(es, 'reminders', function (l) { state.reminders = l; if (settingsShow('schedules')) renderSettings(); });
    on(es, 'announce', function (a) { wakeUp(); chirp('message'); noticeCard({ key: 'announce', quiet: true, icon: '<path d="M3 10v4h4l5 5V5L7 10zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/>', title: 'Announcement', text: a.text, tap: function (card) { card.gone(); } }); speak(a.text); });
    on(es, 'lightningComing', function (c) { zapCard(c, true); }); on(es, 'lightningCard', function (c) { zapCard(c); }); on(es, 'rainComing', function (c) { rainCard(c, true); }); on(es, 'rainCard', function (c) { rainCard(c); }); on(es, 'rainNext', function (n) { state.rainNext = n; if (state.page === 'home') renderWeather(); });
    on(es, 'wallSay', wallSay);
    on(es, 'tabletCam', tabletCamMsg);
    on(es, 'actionDone', function (a) { pill(a.bad ? 'bad' : 'ok', a.said, 7000); speak(a.said);
      if (a.remind) noticeCard({ key: 'remind ' + a.remind, icon: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 11h-6v-2h4V6h2z"/>', title: 'Reminder', text: a.remind.charAt(0).toUpperCase() + a.remind.slice(1), tap: function (card) { card.gone(); } });
    });
    on(es, 'device', function (d) { state.devices[d.id] = d; queueRender(); if (d.id === 'eero-account') { heldCards(); wifiLogLive(); } musicCard(d); });
    on(es, 'tint', function (t) { if (window.HubLive) HubLive.tint(t); });
    on(es, 'remove', function (d) { delete state.devices[d.id]; queueRender(); });
    // The tablet is short of memory: refresh this page when nobody is using it, which gives the browser's memory back.
    on(es, 'relief', function () { if (Date.now() - lastTouch > 60000 && !doorbellOpen() && !state.sending && !state.selfie && !state.selfieKept) location.reload(); });
    on(es, 'scan', function (s) { state.scan = s; if (state.sheetMode === 'camfind') camFindHtml(); state.scanSeenAt = Date.now(); renderScan(); if (!s.running) queueRender(); });
    on(es, 'accounts', function (a) { state.accounts = a; if (state.page === 'cameras') renderWall(); if (settingsShow('devices') || settingsShow('more')) renderSettings(); });
    on(es, 'settings', function (s) { state.settings = s.settings; state.rooms = s.rooms; applyLook(true); queueRender(); tick(); });
    on(es, 'automation', function (a) {
      state.automation = a; if (state.page === 'home') renderScenes();
      if (settingsShow('schedules')) renderSettings();
      if (state.sheetMode === 'automation' && $('sheet').className === 'sheet' && !state.autoEdit) renderAutomation();
    });
    on(es, 'assistant', function (a) { state.assistant = a; });
    on(es, 'drop', function (x) { state.dropWaiting = x.waiting; queueRender(); });
    on(es, 'security', function (sec) { state.security = sec; if (settingsShow('internet')) renderSettings(); });
    on(es, 'voiceSettings', function (v) {
      var hadModel = state.voice && state.voice.model && state.voice.model.ready;
      state.voice = v; topButtons();
      if (!hadModel && v.model && v.model.ready) startListening();
      if (settingsShow('assistant')) renderSettings();
    });
    // Something said on another screen: show it here too (not on the screen that said it).
    on(es, 'voice', function (v) {
      if (v.source === 'wall-' + convId || v.source === convId) return;
      if (isWall() && v.reply) pill(v.ok ? 'ok' : 'bad', v.reply, 5000);
    });
    on(es, 'weather', function (w) {
      var top = function (x) { return x && x.data ? x.data.gustTop : null; }, more = top(w) !== top(state.weather); state.weather = w; if (state.page === 'home') renderWeather();
      if (state.sheetMode !== 'wx' || !state.wx) return; if (more) state.wx.stAt = 0; // a new top gust shows at once, on the page that is open too
      if (state.wx.metric === 'station' || (more && state.wx.metric === 'gust' && !state.wx.back)) renderWx();
    });
    on(es, 'photos', function (p) {
      var first = !(state.photos.photos || []).length;
      state.photos = p;
      if (first && p.photos.length) startPhotos();
      if (settingsShow('home') || settingsShow('more')) renderSettings();
    });
    on(es, 'google', function (g) {
      state.google = g; queueRender();
      if (settingsShow('more')) renderSettings();
    });
    on(es, 'mail', mailBanner);
    on(es, 'phoneNotice', phoneBanner);
    on(es, 'rules', function (l) { state.rules = l; if (settingsShow('automations') && !state.ruleDraft) renderSettings(); });
    on(es, 'notes', function (l) { state.notes = l; renderNotes(); });
    on(es, 'lists', function (l) { state.lists = l; renderNotes(); if (state.page === 'lists') queueRender(); });
    on(es, 'phone', function (v) { state.phone = v; if (settingsShow('more')) renderSettings(); });
    on(es, 'live', function (l) { state.live = l; });
    on(es, 'doorbell', ring);
    on(es, 'motion', function (m) {
      var d = state.devices[m.id];
      if (d) { d.state = Object.assign({}, d.state, { lastMotion: m.at }); }
      if (state.page === 'cameras' && d && isBattery(d) && canLive(d)) arloGoLive(m.id, 2 * 60000);
    });
    es.onopen = function () { hubQuiet = 0; openAt = Date.now(); load().catch(function () {}); }; // catch up after the server restarts
    // The browser gives up for good when the hub answers with an error (while it restarts): nothing on this screen would change any more. Connect again.
    es.onerror = function () { if (es === liveEs) hubQuiet = hubQuiet || Date.now(); if (es.readyState === 2 && es === liveEs) setTimeout(function () { if (es === liveEs) connect(); }, 3000); };
    liveEs = es;
  }

  // Bridge for media.js (Spotify and YouTube)
  window.HubUI = {
    camBar: camBar, camFull: openCamFull, ago: ago, wFree: wFree, corner: corner, homeRight: homeRight, frontCam: openFrontCam, camBusy: function () { return !!tcam; }, resting: function () { return !/hidden/.test($('dim').className); },
    $: $, put: put, api: api, esc: esc, toast: toast, go: go, state: state, pill: pill, speak: speak, onTablet: onTablet, how: how, queueRender: queueRender, settingsTyping: settingsTyping, renderSettings: renderSettings,
    talking: talking, act: act, has: has, closeSheets: closeSheets, hexHS: hexHS, hsHex: hsHex, knobPos: knobPos, wheelPoint: wheelPoint, slideSend: slideSend, openSheet: openSheet, cardFx: cardFx, menuFx: menuFx, menuHead: menuHead, menuPlace: menuPlace, noticeCard: noticeCard, wake: wakeUp, awake: function () { lastTouch = Date.now(); wakeUntil = Math.max(wakeUntil, Date.now() + 90000); }, talking: function () { return !!(window.NovaLive && (NovaLive.active() || NovaLive.playing())) || !!(speakAudio && !speakAudio.paused && !speakAudio.ended) || !!(window.speechSynthesis && window.speechSynthesis.speaking); }, musicVolume: function (v) { if (v != null) musicSet(v); var l = volNow(); return l ? l.at : null; }, homeLists: renderNotes, COLORS: COLORS,
    openLights: function () { openLights(); }, lightsOpen: lightsOpen, effectsHtml: effectsHtml, fxTile: fxTile, sceneTimes: sceneTimes, sceneOffOf: sceneOffOf, stepText: stepText, clock12: clock12, daysText: daysText, daysHtml: daysHtml, wakeName: wakeName,
    addPage: function (name, title, draw) { if (PAGES.indexOf(name) < 0) PAGES.push(name); TITLES[name] = title; EXTRA_PAGE[name] = draw; },
    mediaSettings: function (o) { MEDIA_SET = o; }, openSettings: openSettings,
    on: function (name, fn) { (window.__hubOn = window.__hubOn || []).push([name, fn]); if (window.__hubEs) on(window.__hubEs, name, fn); },
  };
  // Phone: installable app (needs HTTPS or localhost for the service worker) and shortcut links like /?go=cameras.
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(function () {});
  // The page refreshes itself now and then: if the cameras were showing, go back to them.
  var goParam = new URLSearchParams(location.search).get('go');
  try { if (!goParam && sessionStorage.getItem('hubPage') === 'cameras') goParam = 'cameras'; } catch (e) {}
  load().then(function () { if (goParam) go(goParam); }, function () { setTimeout(load, 3000); });
  connect();
  $('top').classList.add('over');
  document.body.classList.add('on-home');
  setInterval(tick, 10000);
  setInterval(function () { if (mailOn() && (state.page === 'home' || state.page === 'mail')) refreshMailSoon(); if (state.page === 'home') { renderToday(); renderShopCard(); renderMailCard(); homeFit(); } }, 60000);
  // Reload once a day so the page never gets stale on the wall.
  setTimeout(safeReload, 4 * 3600 * 1000);
})();
