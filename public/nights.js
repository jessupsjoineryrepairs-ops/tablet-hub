// The Cam Feed app. "Can you make all this camera stuff one app? I swipe up into my app drawer, there's a camera one, and there's all my camera settings and my feeds and everything in one place." (1 January 2027)
// Its four tabs: Live (the page with all the cameras, app.js), Recordings (here), Truck (lookout.js) and Settings (app.js, and the night's part here).
// Recordings: what every camera saw, day and night, for seven days (core/nights.js). The day at the bottom as a line for each camera, the player, and the list beside it.
// Nothing is written on the picture itself: "it's too hard to see". The page with all the cameras that you swipe to has none of this: "I want it original how it was, just with all the cameras."
(function () {
  'use strict';
  var U = window.HubUI, el = null, D = null, night = null, drawn = null, part = 'all', kind = 'all', cam = 'all', cur = null, drag = null, asked = 0, gone = null, awake = 0, loadNo = 0, v, zoom, sure = 0;
  var K = { person: ['People', 'Person', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-8 2-8 5v1h16v-1c0-3-4-5-8-5z'], car: ['Cars', 'Car', 'M5.500 11l1.300-3.700A2 2 0 0 1 8.700 6h6.600a2 2 0 0 1 1.900 1.300L18.500 11l1 .6c.9.5 1.500 1.400 1.500 2.400v4h-2.500v-1.500h-13V18H3v-4c0-1 .6-1.900 1.500-2.400zm2.200-.5h8.600L15.300 7.700H8.700zM6.500 15a1.300 1.300 0 1 0 0-2.600 1.300 1.300 0 0 0 0 2.600zm11 0a1.300 1.300 0 1 0 0-2.600 1.300 1.300 0 0 0 0 2.600z'],
    bike: ['Bikes', 'Bike', 'M15.500 5.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5 12a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.300a3.300 3.300 0 1 1 0-6.600 3.300 3.300 0 0 1 0 6.600zm5.800-9.800 2.400-2.400.8.800c1.300 1.300 3 2.100 5.100 2.100V9c-1.500 0-2.700-.6-3.600-1.500l-1.900-1.900A2.200 2.200 0 0 0 12 5c-.6 0-1.100.2-1.400.6L7.800 8.400c-.4.4-.6.9-.6 1.400 0 .6.2 1.100.6 1.400L11 14v5h2v-6.200zM19 12a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.300a3.300 3.300 0 1 1 0-6.600 3.300 3.300 0 0 1 0 6.600z'],
    truck: ['Trucks', 'Truck', 'M2 6.500h11.500V16H9.800a2.800 2.800 0 0 0-5.600 0H2zm13 2.500h3.400l3.600 3.800V16h-1.700a2.800 2.800 0 0 0-5.300 0zM7 14.400a1.900 1.900 0 1 1 0 3.800 1.900 1.900 0 0 1 0-3.800zm10.700 0a1.900 1.900 0 1 1 0 3.800 1.900 1.900 0 0 1 0-3.800z'], animal: ['Animals', 'Animal', 'M12 12c-2.600 0-5.500 3-5.500 5.300 0 1.500 1.100 2.200 2.500 2.200 1.100 0 1.900-.6 3-.6s1.900.6 3 .6c1.400 0 2.500-.7 2.500-2.200C17.500 15 14.600 12 12 12zM5.500 9a1.800 2.300 0 1 0 0 4.600 1.800 2.300 0 0 0 0-4.600zm13 0a1.800 2.300 0 1 0 0 4.600 1.800 2.300 0 0 0 0-4.600zM9.300 4.500a1.800 2.500 0 1 0 0 5 1.800 2.500 0 0 0 0-5zm5.400 0a1.800 2.500 0 1 0 0 5 1.800 2.500 0 0 0 0-5z'],
    other: ['Other', 'Movement', 'M3 12h3l2.500-6 4 13 3-9 1.500 3H21'] }; // (the last one can't be chosen: it's for a recording that nobody knows yet what it was)
  var P = { play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zm6 0h4v14h-4z', prev: 'M6 6h2v12H6zm3.500 6L18 18V6z', next: 'M16 6h2v12h-2zM6 18l8.500-6L6 6z', full: 'M5 14H3v7h7v-2H5zm-2-4h2V5h5V3H3zm16 9h-5v2h7v-7h-2zM14 3v2h5v5h2V3z', star: 'M12 17.300 18.200 21l-1.600-7L22 9.200l-7.200-.6L12 2 9.200 8.600 2 9.200 7.500 14l-1.700 7z', bin: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.500l-1-1h-5l-1 1H5v2h14z', save: 'M19 9h-4V3H9v6H5l7 7zM5 18v2h14v-2z',
    find: 'M15.500 14h-.8l-.3-.3a6.500 6.500 0 1 0-.7.7l.3.3v.8l5 5 1.500-1.500zm-6 0a4.500 4.500 0 1 1 0-9 4.500 4.500 0 0 1 0 9z', more: 'M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v3.500h-2zm0 18.500h2V23h-2zM1 11h3.500v2H1zm18.500 0H23v2h-3.500zM4.200 5.600l1.400-1.400L8 6.700 6.700 8zm11.800 11.700 1.300-1.300 2.500 2.400-1.400 1.400zM18.400 4.200l1.400 1.400L17.300 8 16 6.700zM6.700 16 8 17.300l-2.400 2.500-1.400-1.400z', photo: 'M4 5h3.200L9 3h6l1.800 2H20a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm8 2.500a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    loud: 'M3 9v6h4l5 5V4L7 9zm13.500 3A4.500 4.500 0 0 0 14 8v8a4.500 4.500 0 0 0 2.500-4z', zoom: 'M15.500 14h-.8l-.3-.3a6.500 6.500 0 1 0-.7.7l.3.3v.8l5 5 1.500-1.500zm-6 0a4.500 4.500 0 1 1 0-9 4.500 4.500 0 0 1 0 9zM10.500 7h-2v1.500H7v2h1.500V12h2v-1.500H12v-2h-1.500z', no: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM4 12a8 8 0 0 1 12.900-6.300L5.700 16.900A8 8 0 0 1 4 12zm8 8a8 8 0 0 1-4.900-1.700L18.300 7.100A8 8 0 0 1 12 20z', quiet: 'M16.500 12A4.500 4.500 0 0 0 14 8v2.200l2.500 2.500zM4.300 3 3 4.300 7.700 9H3v6h4l5 5v-6.700l6.700 6.700 1.300-1.300zM12 4 9.900 6.100 12 8.200z', gear: 'M19.400 13a7.500 7.500 0 0 0 0-2l2-1.600-2-3.500-2.400 1a7.300 7.300 0 0 0-1.700-1L15 3.500h-4l-.4 2.500a7.300 7.300 0 0 0-1.700 1l-2.400-1-2 3.500 2 1.600a7.500 7.500 0 0 0 0 2l-2 1.600 2 3.500 2.400-1a7.300 7.300 0 0 0 1.700 1l.4 2.500h4l.4-2.500a7.300 7.300 0 0 0 1.700-1l2.400 1 2-3.500zM13 15.500a3.500 3.500 0 1 1 0-7 3.500 3.500 0 0 1 0 7z' };
  var SORTS = ['person', 'bike', 'car', 'animal']; // (bikes: scooters, motorbikes and bicycles; whoever rides one is under people as well. Cars: utes, vans and trucks too)
  function svg(d, line) { return '<svg viewBox="0 0 24 24"' + (line ? ' class="ln"' : '') + '><path d="' + d + '"/></svg>'; }
  function kicon(k) { return svg(K[k][2], k === 'other'); }
  function q(s) { return el.querySelector(s); }
  function all(s) { return [].slice.call(el.querySelectorAll(s)); }
  function clock(t, s) { var d = new Date(t), h = d.getHours(); return (h % 12 || 12) + ':' + ('0' + d.getMinutes()).slice(-2) + (s ? ':' + ('0' + d.getSeconds()).slice(-2) : '') + (h < 12 ? ' am' : ' pm'); }
  function hour(h) { h = h % 24; return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); }
  function long(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function of(c) { return c.kind || 'other'; }
  function sorts(c) { return c.kinds || []; } // (people and a car in the same one: it's in both)
  function icons(c) { var f = of(c); return [f].concat(sorts(c).filter(function (k) { return k !== f; })).map(function (k) { return '<i class="k-' + k + '">' + kicon(k) + '</i>'; }).join(''); }
  function film(c) { return '/nights/' + c.film + (c.rev || c.fixed ? '?' + (c.rev || 2) : ''); } // (made again since, or made louder: not the old one that the browser still has)
  function pic(c) { return '/nights/' + c.pic + (c.shape ? '?' + c.shape : ''); } // (made again since: not the old one that the browser still has)
  function words(c) { return c.what ? cap(c.what) : c.un ? 'Not looked at yet' : K[of(c)][1]; }
  function col(c) { return c.truck ? 'want' : of(c); } // (the truck that is looked out for stands out)
  function days() { return night === 'kept' || night === 'truck' || night === 'left' || /^find:/.test(night || ''); } // not one night, but from all of them
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }
  function day(key) { var p = key.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); }
  function label(key) { var n = Math.round((day(D.tonight) - day(key)) / 864e5); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : day(key).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric' }); }
  // The time the line shows: the whole day, from midnight to midnight, or only its light part. (The night is at both ends of it.)
  function span() {
    function at(h, m, on) { var k = day(days() ? D.tonight : night); if (on) k.setDate(k.getDate() + 1); return k.setHours(h, m || 0, 0, 0); } var f = D.from.split(':'), u = D.until.split(':');
    return part === 'day' && +u[0] < +f[0] ? { a: at(+u[0], +u[1]), b: at(+f[0], +f[1]) } : { a: at(0), b: at(0, 0, true) };
  }
  function inPart(c) { if (part === 'all' || !D.all || days()) return true; var d = new Date(c.at), m = d.getHours() * 60 + d.getMinutes(), f = D.from.split(':'), u = D.until.split(':'), a = +f[0] * 60 + +f[1], b = +u[0] * 60 + +u[1], dark = a < b ? m >= a && m < b : m >= a || m < b; return dark === (part === 'night'); }
  function fits(c, k, m) { return inPart(c) && (m === 'all' || c.cam === m) && (k === 'all' || sorts(c).indexOf(k) >= 0); }
  function shown() { return D ? D.clips.filter(function (c) { return fits(c, kind, cam); }).sort(function (a, b) { return a.at - b.at; }) : []; }

  function build() {
    el = document.createElement('div'); el.id = 'nv'; el.className = 'nv hidden';
    el.innerHTML = '<div class="nv-top"><button class="nv-x" aria-label="Close">×</button>' + seg('rec') + '<div class="nv-name"></div></div><div class="nv-nights"></div>' +
      '<div class="nv-main"><div class="nv-left"><div class="nv-stage"><div class="nv-box"><video playsinline muted preload="auto"></video><canvas class="nv-quick hidden"></canvas></div><button class="nv-go" aria-label="Play">' + svg(P.play) + '</button><div class="nv-none"></div><div class="nv-at hidden"></div></div>' +
      '<div class="nv-ctl"><div class="nv-bar"><div class="nv-rail"><i class="nv-fill"></i></div><i class="nv-hit"></i><div class="nv-slide"><i class="nv-dot"></i></div></div><div class="nv-btns"><button class="nv-ib" data-nv="prev" aria-label="The one before">' + svg(P.prev) + '</button><button class="nv-ib nv-play" data-nv="play" aria-label="Play or pause"></button><button class="nv-ib" data-nv="next" aria-label="The next one">' + svg(P.next) + '</button><button class="nv-ib" data-nv="sound" aria-label="Sound"></button><span class="nv-time"></span><span class="nv-who"></span><span class="nv-gap"></span>' +
      '<button class="nv-ib tx" data-nv="rate" aria-label="Speed"></button><button class="nv-ib" data-nv="zoom" aria-label="Zoom in">' + svg(P.zoom) + '</button><button class="nv-ib" data-nv="keep" aria-label="Keep it">' + svg(P.star) + '</button><button class="nv-ib" data-nv="full" aria-label="Full screen">' + svg(P.full) + '</button><button class="nv-ib" data-nv="more" aria-label="More">' + svg(P.more) + '</button></div><div class="nv-more hidden"></div></div>' +
      '<div class="nv-line"></div></div><div class="nv-right"><div class="nv-chips"></div><div class="nv-list"></div></div></div>';
    document.body.appendChild(el); v = q('video'); zoom = window.HubZoom && HubZoom.make ? HubZoom.make(q('.nv-stage'), q('.nv-box'), null) : null;
    v.addEventListener('timeupdate', pos); v.addEventListener('loadedmetadata', pos); v.addEventListener('play', state); v.addEventListener('pause', function () { state(); tell(false); if (cur && v.currentTime > 0.5 && !v.ended) { clearTimeout(soon); soon = setTimeout(function () { if (cur) small(cur); }, 900); } setTimeout(function () { if (stale && v.paused && !drag) fresh2(); }, 300); });
    ['playing', 'pause', 'waiting', 'seeking', 'ratechange', 'emptied', 'ended'].forEach(function (n) { v.addEventListener(n, glide); }); new ResizeObserver(fit).observe(q('.nv-main')); v.addEventListener('ended', function () { if (!step(1)) state(); });
    v.addEventListener('playing', function () { if (!drag) quick(false); }); v.addEventListener('error', mend); v.addEventListener('seeked', seeked);
    el.addEventListener('click', click); bar(); line(); rub();
    // A finger on the night's line or the player's bar mustn't bring the menu in from the side.
    ['touchstart', 'touchmove', 'touchend'].forEach(function (n) { el.addEventListener(n, function (e) { e.stopPropagation(); }, { passive: true }); });
  }
  // ---- Search ---- In the place of the days: a word or two, or one of those that are asked for most.
  var finding = false, TRY = ['Courier', 'Dog', 'Cat', 'Bike', 'Van', 'Somebody last night'];
  function search(on) {
    finding = on; var b = q('.nv-nights'); if (!on) { b.nvFind = false; if (/^find:/.test(night || '')) { empty(); drawn = null; kind = cam = 'all'; return load('').catch(function () {}); } return draw(false); }
    b.nvFind = true; b.innerHTML = '<form class="nv-find"><span>' + svg(P.find) + '</span><input type="search" enterkeyhint="search" autocomplete="off" maxlength="60" placeholder="Courier, dog, red car…" aria-label="Search"><button type="button" data-find="" aria-label="Close the search">×</button></form>' + TRY.map(function (w) { return '<button data-find="' + w + '">' + w + '</button>'; }).join('');
    b.scrollLeft = 0; var i = b.querySelector('input'), wait = 0, go = function () { clearTimeout(wait); var w = i.value.trim(); if (w) look(w); }; i.value = /^find:/.test(night || '') ? night.slice(5) : ''; i.focus();
    i.addEventListener('input', function () { clearTimeout(wait); wait = setTimeout(go, 700); }); b.querySelector('form').addEventListener('submit', function (e) { e.preventDefault(); go(); i.blur(); });
  }
  function look(w) { if (night === 'find:' + w) return; empty(); drawn = null; kind = cam = 'all'; load('find:' + w).catch(function (er) { U.toast(er.message, true); }); }
  // ---- What is needed less often, behind the three dots ----
  function dots(on) {
    var m = q('.nv-more'); m.classList.toggle('hidden', !on); q('[data-nv=more]').classList.toggle('lit', on); if (!on || !cur) return; var day = new Date(cur.at), name = (cur.name + ' ' + day.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }) + ' ' + clock(cur.at)).replace(/[^\w -]+/g, '.');
    var near = {}; D.clips.forEach(function (x) { if (x.cam === cur.cam || x.at > cur.at + cur.len * 1000 + 45000 || x.at + x.len * 1000 < cur.at - 45000) return; if (!near[x.cam] || Math.abs(x.at - cur.at) < Math.abs(near[x.cam].at - cur.at)) near[x.cam] = x; }); // (what the other cameras saw at that same moment)
    var one = function (k, icon, t, more) { return '<' + (more ? 'a' : 'button') + ' class="nv-it" data-nv="' + k + '"' + (more || '') + '>' + svg(icon) + '<span>' + t + '</span></' + (more ? 'a' : 'button') + '>'; }, file = function (href, end) { return ' href="' + U.esc(href) + '" download="' + U.esc(name) + end + '"'; };
    U.put(m, '<div class="nv-put"><small>Belongs under</small><div>' + SORTS.map(function (k) { return '<button class="k-' + k + (sorts(cur).indexOf(k) >= 0 ? ' on' : '') + '" data-put="' + k + '">' + kicon(k) + K[k][0] + '</button>'; }).join('') + '</div></div>' + (cur.truck ? (cur.maybe ? '<button class="nv-it" data-teach="1">' + svg(K.truck[2]) + '<span>That\'s it</span></button>' : '') + '<button class="nv-it" data-teach="">' + svg(P.no) + '<span>Not it</span></button>' : '') +
      (!cur.truck && sorts(cur).indexOf('person') >= 0 ? '<button class="nv-it" data-nobody="1">' + svg(P.no) + '<span>Not a person</span></button>' : '') +
      (D.pet && D.pet.name && cur.ours !== undefined ? '<button class="nv-it" data-ours="' + (cur.ours ? '' : 1) + '">' + svg(cur.ours ? P.no : K.animal[2]) + '<span>' + (cur.ours ? 'Not ' : 'That\'s ') + U.esc(D.pet.name) + '</span></button>' : '') +
      Object.keys(near).slice(0, 3).map(function (k) { var x = near[k]; return '<button class="nv-it k-' + col(x) + '" data-clip="' + x.id + '">' + kicon(of(x)) + '<span>' + U.esc(x.name) + ' ' + clock(x.at) + '</span></button>'; }).join('') + one('bright', P.sun, el.classList.contains('bright') ? 'Normal picture' : 'Brighter') + one('live', TABS[0][2], 'Live now') +
      (U.onTablet() ? '' : one('pic', P.photo, 'Save this picture', file('/api/nights/picture?id=' + cur.id + '&t=' + v.currentTime.toFixed(2), '.jpg')) + one('save', P.save, 'Save the film', file('/nights/' + cur.film, '.mp4'))) + one('bin', P.bin, 'Delete'));
    m.style.marginTop = ''; var low = m.parentNode.getBoundingClientRect().top + m.offsetTop + m.offsetHeight - window.innerHeight + 10; if (low > 0) m.style.marginTop = -low + 'px'; // (a long one on a small phone moves up, rather than off the screen)
  }
  // ---- The tabs, the same in all four ----
  var TABS = [['live', 'Live', 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z'], ['rec', 'Recordings', 'M4 4h16v2H4zm0 4h10v2H4zm0 4h7v2H4zm0 4h7v2H4zm10-4.5v8l6.5-4z'], ['truck', 'Truck', K.truck[2]], ['set', 'Settings', P.gear]];
  function seg(now) { return (now === 'live' ? '<button class="nv-x" data-camtab="out" aria-label="Close">×</button>' : '') + '<div class="cam-seg" role="tablist">' + TABS.map(function (t) { return '<button role="tab" data-camtab="' + t[0] + '" class="' + (t[0] === now ? 'on' : '') + '">' + svg(t[2]) + '<span>' + t[1] + '</span></button>'; }).join('') + '</div>'; }
  function tab(n, at) {
    if (n !== 'out' && window.HubAway && HubAway.swap && !/hidden/.test(U.$('settings').className)) HubAway.swap();
    if (n === 'rec') { U.closeSheets(); return open(at); } if (el) shut();
    if (n === 'out') return U.go('home');
    if (n === 'live') { U.closeSheets(); document.body.classList.add('cam-app'); try { sessionStorage.setItem('hubCamApp', '1'); } catch (e) {} U.go('cameras'); return U.camBar(true); }
    if (U.state.page === 'cameras') U.go('home'); U.openSettings(n === 'truck' ? 'truck' : 'cameras'); // (the live cameras rest meanwhile)
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-camtab]'); if (b) { e.stopPropagation(); tab(b.getAttribute('data-camtab'), b.getAttribute('data-at')); } }, true);
  U.$('camSeg').innerHTML = seg('live'); try { if (sessionStorage.getItem('hubCamApp') && sessionStorage.getItem('hubPage') === 'cameras') document.body.classList.add('cam-app'); } catch (e) {} // (the page was loaded again while it was open)

  // An Arlo only records while Arlo itself is armed. Disarmed, there would be nothing to look at, without anybody knowing why.
  function unarmed() {
    var d = Object.keys(U.state.devices).map(function (k) { return U.state.devices[k]; }).filter(function (x) { return x.adapter === 'arlo' && x.kind === 'security' && x.state && x.state.mode === 'standby'; })[0];
    return d && D.on && D.cams.some(function (c) { return c.arlo && c.on; }) ? '<div class="nv-off"><span>Arlo is disarmed, so its cameras record nothing.</span><button class="btn" data-nv-arm="' + U.esc(d.id) + '">Arm it</button></div>' : '';
  }
  document.addEventListener('click', function (e) { var b = e.target.closest('[data-nv-arm]'); if (!b) return; e.stopPropagation(); b.disabled = true; U.act(b.getAttribute('data-nv-arm'), 'mode', 'armAway').then(function () { U.toast('Arlo records now when something moves'); setTimeout(function () { if (D) got(D); }, 300); }, function () { b.disabled = false; }); }, true);
  // Arlo hasn't given its list of recordings for some minutes: said plainly, instead of a list in which the newest are missing.
  function silent() { return D.arlo && D.on ? '<div class="nv-off"><span>' + (D.arlo.out ? 'The hub is signed out of Arlo, so its new recordings aren\'t here.' : 'Arlo isn\'t answering since ' + clock(D.arlo.since) + '. Its new recordings come as soon as it does.') + '</span>' + (D.arlo.out ? '<button class="btn" data-camtab="set">Settings</button>' : '') + '</div>' : ''; }
  // ---- Cam Feed → Settings → Recordings ----
  function inSet() { return U.state.setTab === 'cameras' && U.state.camPart !== 'truck' && U.$('settings').className === 'sheet'; }
  function settings() {
    if (!D || Date.now() - asked > 15000) { asked = Date.now(); setTimeout(function () { load(D ? night : '').catch(function () {}); }, 0); } if (!D) return '';
    return '<h3>Recordings</h3><label class="check-inline"><input type="checkbox" data-nv-set="on"' + (D.on ? ' checked' : '') + '> Record everything that moves, day and night</label>' + unarmed() + silent() + (!D.on ? '' :
      D.cams.map(function (c) { var s = !c.on ? '' : c.arlo ? 'Arlo records it, the hub keeps it' + (c.sound === undefined ? '' : c.sound ? ' · the newest one has sound' : ' · the newest one came without sound') : c.rec ? 'Recording something now' : c.state === 'watching' ? 'Watching' : c.state === 'starting' || c.state === 'off' ? 'Starting…' : c.state; if (c.on && c.lag !== undefined) s += ' · in the list about ' + (c.lag < 90 ? c.lag + ' seconds' : Math.round(c.lag / 60) + ' minutes') + ' after it ends'; return '<div class="set-row"><div><label class="check-inline" style="margin:0"><input type="checkbox" data-nv-cam="' + U.esc(c.id) + '"' + (c.on ? ' checked' : '') + '> ' + U.esc(c.name) + '</label><div class="muted small">' + U.esc(s) + '</div></div></div>'; }).join('') +
      '<div class="sub">Seven days are kept, then the oldest goes by itself. What you keep with the star stays, and so does your truck. The list has people, bikes, cars and animals. ' + (D.used >= 1000 ? (D.used / 1000).toFixed(1) + ' GB' : D.used + ' MB') + ' used.</div>' + (D.left ? '<div class="set-row"><div>Only movement<div class="muted small">' + D.left + (D.left === 1 ? ' recording' : ' recordings') + ' with nobody the hub knows in ' + (D.left === 1 ? 'it' : 'them') + ', such as bushes in the wind. Not in the list, and gone after seven days too.</div></div><button class="btn" data-camtab="rec" data-at="left">Look</button></div>' : '') + dog() + (D.rest || D.problem ? '<div class="sub">' + U.esc(D.rest || 'Google isn\'t answering just now.') + ' The hub sorts the recordings by itself meanwhile.</div>' : ''));
  }
  // The dog of the house: what it's called, and what it looks like (core/pets.js).
  function dog() {
    var p = D.pet || {}, f = function (k, t, hint, most) { return '<label>' + t + '<input type="text" autocomplete="off" maxlength="' + most + '" data-nv-pet="' + k + '" value="' + U.esc(p[k] || '') + '" placeholder="' + hint + '"></label>'; };
    return '<h3>Your dog</h3><div class="field-grid">' + f('name', 'Name', 'Shown instead of “Dog”', 30) + f('looks', 'Breed and colour', 'So another dog can be told apart', 90) + '</div><div class="sub" style="margin-top:12px">Every dog gets this name, also a neighbour\'s: a camera can\'t always tell two dogs apart, least of all at night. For another dog, open the recording, tap the three dots and then “Not ' + U.esc(p.name || 'your dog') + '”. When Google looks at a recording it\'s told the breed and colour, not the name.</div>';
  }
  U.$('setBody').addEventListener('change', function (e) {
    var t = e.target, k = t.getAttribute('data-nv-set'), b = {}; if (t.hasAttribute('data-nv-pet')) { b.pet = {}; [].forEach.call(this.querySelectorAll('[data-nv-pet]'), function (x) { b.pet[x.getAttribute('data-nv-pet')] = x.value; }); D.pet = b.pet; return save(b); } if (!k && !t.hasAttribute('data-nv-cam')) return;
    if (k === 'on') b.on = t.checked; else b.cams = [].filter.call(this.querySelectorAll('[data-nv-cam]'), function (x) { return x.checked; }).map(function (x) { return x.getAttribute('data-nv-cam'); }); save(b);
  });
  function save(b) { had = {}; return U.api('POST', '/api/nights', Object.assign({ night: night }, b)).then(got, function (e) { U.toast(e.message, true); }); }
  // A day that was looked at before is there at once, and made right as soon as the hub has answered. Another one: the old list fades until then.
  var had = {};
  function load(n) {
    var no = ++loadNo, box = el && !/hidden/.test(el.className) && q('.nv-list'), c = n && n !== drawn && had[n]; if (c && D) { got(Object.assign({}, c, { nights: D.nights, cams: D.cams })); loadNo = no; } else if (box && n !== drawn) box.classList.add('wait');
    return U.api('GET', '/api/nights' + (n ? '?night=' + encodeURIComponent(n) : '')).then(function (r) { had[r.night] = r; if (no === loadNo) got(r); return r; }, function (e) { if (box) box.classList.remove('wait'); throw e; });
  }
  function got(r) {
    if (el) q('.nv-list').classList.remove('wait'); D = r; night = r.night; var first = drawn !== night; asked = Date.now(); if (inSet() && !U.settingsTyping()) U.renderSettings(); if (!el || /hidden/.test(el.className)) return;
    if (cur) { var old = cur; cur = D.clips.filter(function (c) { return c.id === cur.id; })[0] || null; if (!cur && !first) empty(); else if (cur && !cur.fixed && old.fixed) cur.fixed = true; } state();
    draw(first);
  }

  // ---- What is on the screen ----
  var PARTS = [['all', 'All day'], ['day', 'Daytime'], ['night', 'Night']];
  // "Why are there no detections for this camera" (1 January 2027): one camera chosen, and nothing of it on this day. It says why, and when there last was something.
  function nobody() {
    var c = D.cams.filter(function (x) { return x.id === cam; })[0]; if (!c || days() || D.clips.some(function (x) { return x.cam === cam; })) return '';
    var when = night === D.tonight ? ' today' : ' that day', n = (D.moved || {})[cam]; return '<div class="nv-empty"><b>' + (n ? 'No people, cars or animals on ' + U.esc(c.name) + when + '</b><p>Something else moved ' + (n === 1 ? 'once' : n + ' times') + ', such as a bush in the wind.</p>' : (c.arlo ? 'Arlo recorded nothing on ' + U.esc(c.name) + when : 'Nothing moved on ' + U.esc(c.name) + when) + '</b>') + (c.last ? '<button data-night="' + c.last.night + '">The last one: ' + (c.last.night === D.tonight ? '' : label(c.last.night) + ', ') + clock(c.last.at) + '</button>' : '<p>There is none in the last seven days.</p>') +
      (c.arlo && !n ? '<p>This camera sleeps, and Arlo decides when it records. To change that: Arlo app, Automations, the mode you use, ' + U.esc(c.name) + '.</p>' : '') + '</div>';
  }
  function draw(first) {
    drawn = night; if (days()) part = 'all'; var l = shown(), on = D.cams.filter(function (c) { return c.on; }), list = q('.nv-list'), top = list.scrollTop, has = {};
    U.put(q('.nv-name'), !D.on ? 'Switched off' : D.full ? 'The tablet is full' : D.cams.some(function (c) { return c.rec; }) ? '<i class="nv-rec"></i>Recording now' : D.fresh ? '<i class="nv-rec still"></i>Looking at ' + D.fresh + ' new' : D.sorting > 3 ? '<i class="nv-rec still"></i>Going over ' + D.sorting + ' older ones again' : '<i class="nv-rec still"></i>Watching');
    if (!finding) U.put(q('.nv-nights'), '<button class="nv-look" data-find="?" aria-label="Search">' + svg(P.find) + '<span>Search</span></button>' + D.nights.map(function (n) {
      var k = n.key; return '<button data-night="' + k + '" class="' + (k === night ? 'on' : '') + '">' + (/^find:/.test(k) ? '“' + U.esc(n.name) + '”' : k === 'left' ? 'Only movement' : k === 'kept' ? '★ Kept' : k === 'truck' ? '<span class="k-want">' + kicon('truck') + '</span>' + U.esc(cap(n.name)) : label(k)) + '<small>' + (n.n || '–') + '</small></button>'; }).join(''));
    D.clips.forEach(function (c) { if (inPart(c)) sorts(c).forEach(function (k) { has[k] = (has[k] || 0) + (cam === 'all' || c.cam === cam ? 1 : 0); }); }); if (kind !== 'all' && !has[kind] && has[kind] !== 0) { kind = 'all'; l = shown(); }
    var parts = D.all && !days(); U.put(q('.nv-chips'), (parts || l.length > 1 ? '<div class="nv-sum"><div class="nv-parts">' + (parts ? PARTS.map(function (p) { return '<button data-part="' + p[0] + '" class="' + (part === p[0] ? 'on' : '') + '">' + p[1] + '</button>'; }).join('') : '') + '</div>' + (l.length > 1 ? '<button class="nv-run" data-nv="all">' + svg(P.play) + 'Play all</button>' : '') + '</div>' : '') + '<div class="nv-kinds">' + ['all'].concat(SORTS).map(function (k) { var n = k === 'all' ? D.clips.filter(function (c) { return fits(c, 'all', cam); }).length : has[k] || 0; return '<button data-kind="' + k + '" class="k-' + k + (kind === k ? ' on' : '') + '">' + '<span>' + (k === 'all' ? '' : kicon(k)) + '<small>' + n + '</small></span>' + (k === 'all' ? 'All' : K[k][0]) + '</button>'; }).join('') + '</div>' +
      (on.length > 1 ? '<div class="nv-cams"><button data-cam="all" class="' + (cam === 'all' ? 'on' : '') + '">All cameras</button>' + on.map(function (c) { return '<button data-cam="' + U.esc(c.id) + '" class="' + (cam === c.id ? 'on' : '') + '">' + U.esc(c.name) + '</button>'; }).join('') + '</div>' : ''));
    var nb = q('.nv-nights'), no = nb.querySelector('.on'); if (first && no && !finding) { if (no.offsetLeft + no.offsetWidth > nb.scrollLeft + nb.clientWidth || no.offsetLeft < nb.scrollLeft) nb.scrollLeft = no.offsetLeft - nb.clientWidth / 2; } // (the truck is at the end of the row)
    var cb = q('.nv-cams'), co = q('.nv-cams .on'); if (co && co.offsetLeft - cb.offsetLeft + co.offsetWidth > cb.clientWidth) cb.scrollLeft = co.offsetLeft - cb.offsetLeft - 60; // (the chosen camera is always in sight)
    // The newest at the top. Only the rows that changed are made again: their pictures stay as they are.
    var rows = [], last = ''; l.slice().reverse().forEach(function (c) {
      var g = days() ? new Date(c.at).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }) : hour(new Date(c.at).getHours()); if (g !== last) { last = g; rows.push(['h' + g, '<h5>' + g + '</h5>']); }
      rows.push([c.id, '<button class="nv-row k-' + col(c) + '" data-clip="' + c.id + '"><span class="nv-pic">' + (c.pic ? '<img loading="lazy" src="' + pic(c) + '" alt="">' : '') + '<em>' + long(c.len) + '</em></span><span class="nv-tx"><b>' + clock(c.at) + (c.keep && !c.truck ? ' <i class="nv-star">★</i>' : '') + '</b><span class="nv-k">' + icons(c) + U.esc(words(c)) + '</span><small>' + U.esc(c.name) + '</small></span></button>']);
    });
    var off = unarmed(); if (!rows.length) rows.push(['-', nobody() || '<div class="nv-empty">' + (!D.clips.length ? (/^find:/.test(night) ? 'Nothing like that in the last seven days.' : D.waiting ? 'Getting the recordings…' : !D.on ? 'Recording is switched off.' : D.fresh ? '' : 'No people, cars or animals ' + (night === D.tonight ? 'yet.' : 'that day.')) : 'None of these here.') + '</div>']);
    // What just came in is in the list as soon as it's known what it is. ("I don't want movement ones", 2 January 2027)
    if (D.fresh && !days()) rows.unshift(['new', '<div class="nv-fresh"><i class="nv-rec still"></i>Looking at ' + D.fresh + ' new ' + (D.fresh === 1 ? 'recording' : 'recordings') + '…</div>']);
    if (off) rows.unshift(['arm', off]); if (night === D.tonight && silent()) rows.unshift(['mute', silent()]); patch(list, rows); all('.nv-row').forEach(function (r) { var c = find(r.getAttribute('data-clip')); r.classList.toggle('seen', !!(c && c.seen)); });
    list.scrollTop = first ? 0 : top; if (first && window.innerWidth < 700) q('.nv-main').scrollTop = 0;
    if (first && !cur && l.length) play(l[l.length - 1], true); // (the newest: its picture is there, ready to play)
    lines(on, l); player(); fit();
  }
  // ---- As much picture as there is room for ---- "There's a lot of wasted space on each side of the video." (1 January 2027) The left side is exactly as wide as the picture that fits its height, and the list has
  // the rest. Where that would still leave the picture small, on a wide and low window, the line of the day moves under the list.
  function fit() {
    if (!el || /hidden/.test(el.className)) return; var m = q('.nv-main'), ln = q('.nv-line'), lst = q('.nv-list'), W = m.clientWidth - 28, H = m.clientHeight - 14, big = window.innerWidth >= 700; if (!big || !(W > 0) || window.innerHeight <= 560) { m.style.gridTemplateColumns = ''; if (ln.parentNode !== q('.nv-left')) q('.nv-left').appendChild(ln); lst.classList.remove('two'); return; }
    var gap = parseFloat(getComputedStyle(q('.nv-left')).rowGap) || 12, ctl = (el.classList.contains('wide') ? 98 : q('.nv-ctl').offsetHeight) + gap, lh = ln.offsetHeight ? ln.offsetHeight + gap : 0, side = Math.max(290, Math.min(440, W * 0.31)), a = Math.min(W - 14 - Math.min(side, 372), (H - ctl - lh) * 16 / 9), b = Math.min(W - 14 - side, (H - ctl) * 16 / 9), right = lh > 0 && b > a * 1.15, w = Math.round(Math.max(260, right ? b : a)), to = q(right ? '.nv-right' : '.nv-left');
    m.style.gridTemplateColumns = w + 'px minmax(0, 1fr)'; if (ln.parentNode !== to) { to.appendChild(ln); lines(D.cams.filter(function (x) { return x.on; }), shown()); } lst.classList.toggle('two', W - 14 - w > 620);
  }
  function find(id) { return D.clips.filter(function (c) { return c.id === id; })[0]; }
  function patch(box, rows) {
    var have = {}, n = box.firstChild, t; [].forEach.call(box.children, function (e) { if (e.nvKey) have[e.nvKey] = e; });
    rows.forEach(function (r) { var e = have[r[0]]; if (!e || e.nvHtml !== r[1]) { t = document.createElement('div'); t.innerHTML = r[1]; var made = t.firstChild; made.nvKey = r[0]; made.nvHtml = r[1]; if (e) { if (n === e) n = made; box.replaceChild(made, e); } e = made; } delete have[r[0]]; if (e === n) n = n.nextSibling; else box.insertBefore(e, n); });
    while (n) { t = n.nextSibling; box.removeChild(n); n = t; }
  }
  function lines(on, l) {
    var s = span(), w = s.b - s.a, h = '', box = q('.nv-line'); box.classList.toggle('hidden', days()); if (days()) return;
    var n = Math.round(w / 36e5), room = box.clientWidth - (box.parentNode === q('.nv-right') ? 112 : 148), by = [1, 2, 3, 6].filter(function (x) { return room / n * x > 58; })[0] || 6, t0 = new Date(s.a); if (t0.getMinutes()) t0.setHours(t0.getHours() + 1, 0, 0, 0);
    h = '<div class="nv-hours">'; for (var t = t0.getTime(); t <= s.b; t += by * 36e5) h += '<i style="left:' + ((t - s.a) / w * 100).toFixed(2) + '%">' + hour(new Date(t).getHours()).replace(/ .m/, function (m) { return window.innerWidth < 700 ? '' : m; }) + '</i>'; h += '</div>';
    h += on.map(function (c) {
      // (when it wasn't recorded at all, the line says so)
      var up = D.up && D.up[c.id], off = '', z = s.a, end = Math.min(Date.now(), s.b); if (up) { up.concat([[end, end]]).forEach(function (u) { var g = Math.min(u[0], end) - z; if (g > 12e5) off += '<s style="left:' + ((z - s.a) / w * 100).toFixed(2) + '%;width:' + (g / w * 100).toFixed(2) + '%">' + (g / w > 0.3 ? 'Not recording then' : '') + '</s>'; z = Math.max(z, u[1]); }); }
      return '<div class="nv-track' + (cam !== 'all' && cam !== c.id ? ' rest' : '') + '" data-track="' + U.esc(c.id) + '"><span data-row="' + U.esc(c.id) + '">' + U.esc(c.name) + '</span><div>' + off + l.filter(function (x) { return x.cam === c.id && x.at > s.a - 6e5 && x.at < s.b + 6e5; }).map(function (x) { return '<i data-i="' + x.id + '" class="k-' + col(x) + '" style="left:' + Math.max(0, Math.min(99.5, (x.at - s.a) / w * 100)).toFixed(2) + '%;width:' + (x.len * 1e5 / w).toFixed(2) + '%"></i>'; }).join('') + (night === D.tonight && Date.now() < s.b ? '<u style="width:' + Math.max(0, Math.min(100, 100 - (Date.now() - s.a) / w * 100)).toFixed(1) + '%"></u>' : '') + '</div></div>'; }).join('');
    U.put(box, h + '<div class="nv-tip hidden"></div>'); mark();
  }

  // ---- The player ----
  function player() {
    var c = cur, l = shown(), i = at(l); el.classList.toggle('bare', !c);
    U.put(q('.nv-who'), c ? U.esc(c.name) + ' · ' + clock(c.at) : ''); q('.nv-stage').style.setProperty('--pic', c && c.pic ? 'url(' + pic(c) + ')' : 'none');
    if (!fixing) U.put(q('.nv-none'), c ? '' : l.length ? 'Pick one from the list' : '');
    q('[data-nv=keep]').classList.toggle('on', !!(c && c.keep)); q('[data-nv=prev]').disabled = i <= 0; q('[data-nv=next]').disabled = i < 0 ? !l.length : i >= l.length - 1;
    q('.nv-hit').style.display = c && c.hit > 1 ? '' : 'none'; if (c) q('.nv-hit').style.left = Math.min(98, c.hit / Math.max(1, c.len) * 100) + '%';
    all('.nv-row').forEach(function (r) { r.classList.toggle('on', !!c && r.getAttribute('data-clip') === c.id); }); state(); pos();
  }
  function at(l) { for (var i = 0; i < l.length; i++) if (cur && l[i].id === cur.id) return i; return -1; }
  function state() { var s = q('[data-nv=sound]'), no = !!(cur && cur.mute); U.put(s, svg(no || v.muted ? P.quiet : P.loud)); s.classList.toggle('no', no); s.setAttribute('aria-label', no ? 'No sound in this one' : v.muted ? 'Sound on' : 'Sound off'); U.put(q('.nv-play'), svg(v.paused ? P.play : P.pause)); el.classList.toggle('going', !v.paused); U.put(q('[data-nv=rate]'), (v.playbackRate === 0.5 ? '½' : v.playbackRate) + '×'); }
  // ---- The bar ---- "The scrubbing bar is like really stuttery. It needs to be smooth." (1 January 2027) A film says where it is four times a second, and the bar jumped along with that. Now it glides by itself, evenly,
  // on the part of the screen's work that goes on even when the page is busy, and is only nudged when it gets ahead or behind.
  var gl = null;
  function bars(k) { q('.nv-fill').style.transform = 'translateX(' + (k * 100 - 100) + '%)'; q('.nv-slide').style.transform = 'translateX(' + k * 100 + '%)'; }
  function glide() {
    if (gl) { gl.l.forEach(function (a) { a.cancel(); }); gl = null; } var d = long2(), t = v.currentTime; if (drag === 'bar') return; bars(d ? Math.min(1, t / d) : 0);
    if (!cur || v.paused || v.seeking || v.ended || v.readyState < 3 || !d || d - t < 0.05 || !q('.nv-fill').animate) return; var o = { duration: (d - t) * 1000, easing: 'linear', fill: 'forwards' }, k = t / d * 100;
    gl = { t: t, at: Date.now(), r: 1, l: [q('.nv-fill').animate([{ transform: 'translateX(' + (k - 100) + '%)' }, { transform: 'translateX(0%)' }], o), q('.nv-slide').animate([{ transform: 'translateX(' + k + '%)' }, { transform: 'translateX(100%)' }], o)] }; gl.l.forEach(function (a) { a.playbackRate = v.playbackRate; });
  }
  var said = null; function time(t) { if (said !== t) { said = t; q('.nv-time').textContent = t; } } // (only when it's another one: every change has the tablet work out the whole row again)
  // While a film plays on the tablet itself, the hub's other work on recordings waits (core/nights.js, "busy").
  function tell(on) { if (on ? Date.now() - told < 4000 && toldOf === cur.id : !told) return; told = on ? Date.now() : 0; toldOf = cur && cur.id; U.api('POST', '/api/nights/playing', { on: on, id: cur ? cur.id : '', here: U.onTablet() }).catch(function () {}); }
  function pos() {
    if (drag === 'bar') return; var d = long2(), off;
    // ("It isn't running real smooth, sort of glitchy", 2 January 2027: it was given another speed four times a second, and every time the tablet took it out of the graphics chip's hands for a moment. What nobody can see, a few
    // dots ahead or behind, is left alone now; and a new speed is handed over without a stop.)
    if (gl) { off = v.currentTime - gl.t - (gl.l[0].currentTime || 0) / 1000; if (Math.abs(off) > 0.8) glide(); else if (Date.now() - gl.at > 1500 && (Math.abs(off) > 0.15 || (gl.r !== 1 && Math.abs(off) < 0.05))) { var r = Math.abs(off) < 0.05 ? 1 : 1 + Math.max(-0.15, Math.min(0.15, off / 3)); gl.at = Date.now(); gl.r = r; gl.l.forEach(function (a) { if (a.updatePlaybackRate) a.updatePlaybackRate(v.playbackRate * r); else a.playbackRate = v.playbackRate * r; }); } } else glide();
    time(cur ? long(v.currentTime) + ' / ' + long(d) : ''); coming(); if (cur && !v.paused) tell(true); if (!v.paused && Date.now() - awake > 20000) { awake = Date.now(); U.awake(); } // (the screen mustn't go dark in the middle of it)
  }
  var rate = 1, fixing = null;
  function mark() { all('.nv-track i').forEach(function (i) { i.classList.toggle('on', !!cur && i.getAttribute('data-i') === cur.id); }); }
  function play(c, still) {
    if (!c) return false; dots(false); var was = cur && cur.id === c.id && v.getAttribute('src'); cur = c;
    if (!was) { fixing = null; if (zoom) zoom.reset(); zoomed(); source(c); }
    if (!still) { var p = v.play(); if (p && p.catch) p.catch(function () {}); if (!c.seen) { c.seen = true; U.api('POST', '/api/nights', { id: c.id, seen: true, quiet: true }).catch(function () {}); } }
    player(); mark(); calm(); ahead(c);
    var r = q('.nv-row.on'), b = q('.nv-list'); if (r) { if (!still) r.classList.add('seen'); if (r.offsetTop < b.scrollTop + 30 || r.offsetTop + r.offsetHeight > b.scrollTop + b.clientHeight - 10) b.scrollTop = r.offsetTop - b.clientHeight / 3; } return true;
  }
  function source(c) { v.poster = c.pic ? pic(c) : ''; v.src = film(c); v.defaultPlaybackRate = v.playbackRate = rate; want = null; }
  // While one is looked at: its small pictures, for pulling through it, and the film that comes next, so that it's there at once.
  var strip = null, soon = 0, asked = null, next = null, told = 0, toldOf = null;
  function ahead(c) {
    if (!strip || strip.id !== c.id) { strip = null; quick(false); } clearTimeout(soon); next = null;
  }
  // ("Make sure the playback is correct as well and not laggy", 2 January 2027: half a second into every film the tablet was made to go through all of it for the small pictures, and to fetch the whole next one, just
  // while it had to play. Now the pictures are made when it's stopped or a finger comes to the bar, and only another screen fetches the next film, once it has all of this one.)
  function small(c, now) {
    if (!cur || cur.id !== c.id || (strip && strip.id === c.id) || asked === c.id || (!now && !v.paused)) return; asked = c.id; var i = new Image(); i.onerror = function () { if (asked === c.id) asked = null; }; i.onload = function () { if (asked === c.id) asked = null; if (cur && cur.id === c.id) strip = { id: c.id, img: i, w: i.naturalWidth / 8, h: i.naturalHeight / 6, fps: 48 / ((c.len || 1) + 0.5) }; }; i.src = '/api/nights/strip?id=' + c.id;
  }
  function coming() {
    if (next || !cur || v.paused || v.currentTime < 3 || U.onTablet() || window.innerWidth < 700 || !window.fetch) return; var b = v.buffered; if (!b.length || b.end(b.length - 1) < long2() - 0.5) return;
    var l = shown(), n = l[at(l) + 1]; next = n || true; if (n && n.size < 2e7) fetch(film(n)).then(function (r) { return r.blob(); }).catch(function () {});
  }
  function quick(on, t) {
    var c = q('.nv-quick'), n; if (!on || !strip) return c.classList.add('hidden'); n = Math.max(0, Math.min(47, Math.round(t * strip.fps))); var w = Math.round(v.videoWidth && v.videoHeight ? strip.h * v.videoWidth / v.videoHeight : strip.w), h = Math.round(strip.h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } // (just the shape of the film under it)
   
    c.getContext('2d').drawImage(strip.img, n % 8 * strip.w, Math.floor(n / 8) * strip.h, strip.w, strip.h, 0, 0, c.width, c.height); c.classList.remove('hidden');
  }
  function empty() { tell(false); v.pause(); v.removeAttribute('src'); v.load(); v.poster = ''; cur = fixing = null; if (zoom) zoom.reset(); zoomed(); }
  // It wouldn't play: the hub makes it into one that does, and it goes on by itself.
  function mend() {
    var c = cur; if (!c || !v.getAttribute('src') || fixing === c.id) return; if (c.fixed) { q('.nv-none').textContent = 'This one won\'t play'; return; } fixing = c.id; q('.nv-none').textContent = 'Getting it ready…';
    U.api('POST', '/api/nights/mend', { id: c.id }).then(function () { c.fixed = true; if (cur) { if (cur.id !== c.id) return; cur.fixed = true; } else return; fixing = null; q('.nv-none').textContent = ''; source(cur); play(cur); }, function (e) { if (cur && cur.id === c.id) { fixing = null; cur.fixed = c.fixed = true; q('.nv-none').textContent = e.message; } });
  }
  // It goes out of the list, and the next one takes its place.
  function leave(x) { var l = shown(), i = at(l), n = l[i + 1] || l[i - 1]; v.pause(); D.clips = D.clips.filter(function (c) { return c !== x; }); if (n) play(n, true); else empty(); }
  function step(n) { var l = shown(), i = at(l); return play(i < 0 ? (n > 0 ? l[0] : null) : l[i + n]); }
  function toggle() { if (!cur) return step(1); if (v.paused) play(cur); else v.pause(); }
  function shut() { if (/hidden/.test(el.className)) return; empty(); dots(false); finding = q('.nv-nights').nvFind = false; el.classList.remove('bright'); drawn = null; behind(false); el.className = 'nv hidden'; }
  // Nothing behind it moves or is drawn (body.nv-open, as with a camera on the whole screen), once it has come in over it.
  var back = 0; function behind(rests) { clearTimeout(back); if (rests) back = setTimeout(function () { document.body.classList.add('nv-open'); }, 700); else document.body.classList.remove('nv-open'); }
  // n: which day, or 'truck' or 'kept'; sight: one of the times the truck was seen
  function open(n, sight, only) {
    used = Date.now(); if (!el) build(); var fresh = /hidden/.test(el.className); if (!fresh && !n) return; if (fresh) { kind = cam = part = 'all'; night = drawn = null; el.className = 'nv'; behind(true); } if (/^find:/.test(n || '')) finding = false; if (only) cam = only;
    if (U.state.page === 'cameras') U.go('home'); // (the live cameras underneath rest meanwhile)
    if (fresh && D && !n) { night = D.night; } else if (!fresh) { empty(); drawn = null; }
    return load(n).then(function () { var c = sight && D.clips.filter(function (x) { return x.truck === sight; })[0]; if (c) play(c); return !!c; }, function (e) { U.toast(e.message, true); });
  }
  // One of the times the truck was seen: here when there is a recording of it, and else false.
  function sight(id) { return U.api('GET', '/api/nights?night=truck').then(function (r) { if (r.night !== 'truck' || !r.clips.some(function (c) { return c.truck === id; })) return false; U.closeSheets(); return open('truck', id); }); }
  function click(e) {
    var t = e.target, b = t.closest('button,a'), k; if (t.closest('.nv-find') && !b) return; if (!q('.nv-more').classList.contains('hidden') && !(b && (b.hasAttribute('data-put') || /^(?:more|bin|bright|sound)$/.test(b.getAttribute('data-nv') || '')))) { dots(false); if (!b) return; }
    if (!b) { if ((k = t.getAttribute('data-row'))) { cam = cam === k ? 'all' : k; return again(); } if (rubbed) { rubbed = false; return; } if (t.closest('.nv-stage') && el.classList.contains('calm')) return calm(); if (t.closest('.nv-stage')) { if (!two && !(zoom && zoom.at().k > 1)) { clearTimeout(gone); gone = setTimeout(toggle, 340); } } return; } // (two taps zoom in and out: that doesn't start or stop it)
    if (b.classList.contains('nv-go')) return toggle(); if (b.hasAttribute('data-find')) { k = b.getAttribute('data-find'); if (k === '?') return search(true); if (!k) return search(false); q('.nv-find input').value = k; return look(k); }
    if ((k = b.getAttribute('data-nv'))) return act(k, b);
    if (b.classList.contains('nv-x')) { if (el.classList.contains('wide')) return wide(false); return shut(); }
    if (b.hasAttribute('data-teach') && cur) { dots(false); var it = !!b.getAttribute('data-teach'), one = cur; b.disabled = true; had = {}; U.toast(it ? 'Thanks. The hub knows it better now' : 'Thanks. It won\'t take that one for it again'); return U.api('POST', '/api/nights/teach', { id: one.id, it: it, night: night }).then(got, function (er) { U.toast(er.message, true); }); }
    if ((k = b.getAttribute('data-night'))) { part = 'all'; empty(); all('[data-night]').forEach(function (x) { x.classList.toggle('on', x === b); }); if (k === night) return draw(true); drawn = null; return load(k).catch(function (er) { U.toast(er.message, true); }); }
    // ("It was the bush moving", 2 January 2027: one tap, and the hub learns that spot. With nothing else in it, it leaves the list as well.)
    if (b.hasAttribute('data-nobody') && cur) { dots(false); var no = cur.id; if (sorts(cur).every(function (k) { return k === 'person' || k === 'bike'; })) leave(cur); U.toast('Thanks. The hub knows that spot now'); save({ id: no, nobody: true }); return; }
    if (b.hasAttribute('data-ours') && cur) { dots(false); save({ id: cur.id, ours: !!b.getAttribute('data-ours') }); return; }
    if ((k = b.getAttribute('data-put')) && cur) { var ks = sorts(cur).slice(), at0 = ks.indexOf(k); if (at0 < 0) ks.push(k); else ks.splice(at0, 1); cur.kinds = SORTS.filter(function (x) { return ks.indexOf(x) >= 0; }); if (!cur.truck) cur.kind = cur.kinds[0]; b.classList.toggle('on', at0 < 0); if (night === 'left' && cur.kinds.length) U.toast('It\'s in the list now'); save({ id: cur.id, kinds: cur.kinds }); return; }
    if ((k = b.getAttribute('data-part'))) { part = k; return again(); }
    if ((k = b.getAttribute('data-kind'))) { kind = k; return again(); }
    if ((k = b.getAttribute('data-cam'))) { cam = k; return again(); }
    if ((k = b.getAttribute('data-clip'))) return play(D.clips.filter(function (c) { return c.id === k; })[0]);
  }
  // Other ones are shown now: the one that plays goes on when it's among them, and else the newest of them is ready.
  function again() { if (cur && !fits(cur, kind, cam)) empty(); draw(true); }
  var two = false, down = 0;
  function act(k, b) {
    if (k === 'more') return dots(q('.nv-more').classList.contains('hidden')); if (k === 'bright') { el.classList.toggle('bright'); return dots(false); } if (k === 'live') { var c0 = cur && cur.cam; tab('live'); if (c0) U.camFull(c0); return; }
    if (k === 'play') toggle(); else if (k === 'prev') step(-1); else if (k === 'next') step(1); else if (k === 'full') wide(!el.classList.contains('wide')); else if (k === 'zoom') { var z = q('.nv-stage').getBoundingClientRect(); if (zoom) { zoom.twice(z.left + z.width / 2, z.top + z.height / 2); zoomed(); } } else if (k === 'all') { var f = shown()[0]; if (f) { if (cur && cur.id === f.id) v.currentTime = 0; play(f); } }
    else if (k === 'rate') { var r = [1, 2, 4, 8, 0.5]; rate = r[(r.indexOf(rate) + 1) % r.length]; v.playbackRate = rate; state(); }
    else if (k === 'sound') { dots(false); if (cur && cur.mute) return U.toast(D.cams.some(function (x) { return x.id === cur.cam && x.arlo; }) ? (cur.still ? 'Arlo recorded only silence here' : 'Arlo sent this one without sound') + '. In the Arlo app: Devices, ' + cur.name + ', Settings, Audio Settings, Microphone on' : cur.name + ' is recorded without sound', true); v.muted = !v.muted; v.volume = 1; state(); U.toast(v.muted ? 'Sound off' : 'Sound on'); }
    else if (k === 'keep' && cur) { cur.keep = !cur.keep; U.toast(cur.keep ? 'Kept. This one stays' : 'Not kept any more'); save({ id: cur.id, keep: cur.keep }); }
    else if (k === 'bin' && cur) { if (sure !== cur.id) { sure = cur.id; b.classList.add('sure'); U.toast('Tap again to delete it'); return setTimeout(function () { sure = 0; b.classList.remove('sure'); }, 4000); } sure = 0; b.classList.remove('sure'); var x = cur; leave(x); dots(false); save({ id: x.id, remove: true }); }
  }
  // ---- Pulling through it ---- The film follows the finger: one picture is looked up at a time, and then the one where the finger is by then. (Asked for all of them, the tablet falls behind.)
  var want = null, busy = false, went = false, rubbed = false;
  function seek(t) { want = t; if (busy && v.seeking) return; busy = true; v.currentTime = want; want = null; }
  function seeked() { busy = false; if (want != null) return seek(want); if (!drag) { glide(); pos(); quick(false); } }
  function long2() { return v.duration && isFinite(v.duration) ? v.duration : (cur && cur.len) || 0; }
  function grab() { went = !v.paused; v.pause(); drag = 'bar'; if (cur) small(cur, true); glide(); el.classList.add('pulling'); calm(); }
  function pull(k) { var d = long2(); k = Math.max(0, Math.min(1, k)); bars(k); time(long(k * d) + ' / ' + long(d)); q('.nv-at').textContent = long(k * d); clearTimeout(rest); if (!d) return; last = k * Math.max(0, d - 0.05); if (!strip) return seek(last); quick(true, last); rest = setTimeout(function () { seek(last); }, 140); } // (with the small pictures there, the film itself only follows when the finger rests)
  var rest = 0, last = null;
  function letGo() { if (drag !== 'bar') return; drag = null; clearTimeout(rest); if (last != null) { if (Math.abs(v.currentTime - last) > 0.02) seek(last); else quick(false); last = null; } setTimeout(function () { if (!drag) quick(false); }, 1500); el.classList.remove('pulling'); q('.nv-at').classList.add('hidden'); if (went) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } calm(); }
  function bar() {
    var b = q('.nv-bar'); function to(e) { var r = b.getBoundingClientRect(); pull((e.clientX - r.left) / r.width); }
    b.addEventListener('pointerdown', function (e) { if (!cur) return; grab(); try { b.setPointerCapture(e.pointerId); } catch (x) {} to(e); });
    b.addEventListener('pointermove', function (e) { if (drag === 'bar') to(e); }); ['pointerup', 'pointercancel'].forEach(function (n) { b.addEventListener(n, letGo); });
  }
  // The same with a finger sideways over the picture itself, as long as it isn't zoomed in (then one finger moves the picture).
  function rub() {
    var b = q('.nv-stage'), on = null, n = {};
    b.addEventListener('pointerdown', function (e) { two = Date.now() - down < 380; down = Date.now(); if (two) clearTimeout(gone); n[e.pointerId] = 1; rubbed = false; if (Object.keys(n).length > 1) { if (on && on.go) letGo(); on = null; return; } if (!cur || e.button || e.target.closest('button') || (zoom && zoom.at().k > 1)) return; on = { x: e.clientX, y: e.clientY, id: e.pointerId, t: v.currentTime }; });
    b.addEventListener('pointermove', function (e) {
      if (!on || e.pointerId !== on.id) return; var dx = e.clientX - on.x;
      if (!on.go) { if (Math.abs(e.clientY - on.y) > 24 && Math.abs(dx) < 24) { on = null; return; } if (Math.abs(dx) < 14) return; on.go = true; on.x = e.clientX; dx = 0; grab(); q('.nv-at').classList.remove('hidden'); try { b.setPointerCapture(e.pointerId); } catch (x) {} }
      var d = long2(); if (d) pull((on.t + dx / b.clientWidth * Math.max(8, d)) / d);
    });
    ['pointerup', 'pointercancel'].forEach(function (k) { window.addEventListener(k, function (e) { delete n[e.pointerId]; if (on && on.id === e.pointerId) { if (on.go) { rubbed = true; setTimeout(function () { rubbed = false; }, 400); letGo(); } on = null; } setTimeout(zoomed, 260); }); });
  }
  function zoomed() { var z = zoom && zoom.at().k > 1; q('[data-nv=zoom]').classList.toggle('on', !!z); el.classList.toggle('near', !!z); }
  // ---- As big as the screen ---- While it plays the buttons go away after a moment, and a tap brings them back: nothing is in front of the picture.
  var calmer = 0;
  function calm() { clearTimeout(calmer); el.classList.remove('calm'); if (el.classList.contains('wide')) calmer = setTimeout(function () { if (el.classList.contains('wide') && !v.paused && !drag) el.classList.add('calm'); }, 3000); }
  function wide(on) { el.classList.toggle('wide', on); calm(); }
  // A phone turned on its side: the recording fills it, and turned back the list is there again.
  var lay = window.innerWidth > window.innerHeight; window.addEventListener('resize', function () {
    var now = window.innerWidth > window.innerHeight; if (now === lay) return; lay = now; if (!el || /hidden/.test(el.className) || Math.min(window.innerWidth, window.innerHeight) > 560) return; wide(now && !!cur);
  });
  // The night's line: a finger along it shows what was there, letting go plays it.
  function line() {
    var b = q('.nv-line'), on = null;
    function near(e) {
      var tr = all('.nv-track'), l = shown(), s = span(), r, me = null; if (!tr.length || !l.length) return null; r = tr[0].querySelector('div').getBoundingClientRect(); var t = s.a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (s.b - s.a);
      tr.forEach(function (x) { var y = x.getBoundingClientRect(); if (e.clientY >= y.top && e.clientY < y.bottom) me = x.getAttribute('data-track'); });
      var close = function (k) { return k.reduce(function (m, c) { return !m || Math.abs(c.at + c.len * 500 - t) < Math.abs(m.at + m.len * 500 - t) ? c : m; }, null); }, c = close(l.filter(function (x) { return x.cam === me; })) || close(l), x = close(l); if (c && x && Math.abs(c.at - t) > 18e5 && Math.abs(x.at - t) < Math.abs(c.at - t) / 3) c = x;
      return { c: c, x: r.left + (c.at - s.a) / (s.b - s.a) * r.width };
    }
    function tip(f) { var t = q('.nv-tip'), r = b.getBoundingClientRect(); if (!t) return; t.className = 'nv-tip' + (f ? '' : ' hidden'); if (!f) return; t.style.left = Math.max(74, Math.min(r.width - 74, f.x - r.left)) + 'px'; U.put(t, (f.c.pic ? '<img src="' + pic(f.c) + '" alt="">' : '') + '<b>' + clock(f.c.at) + '</b><small>' + U.esc(f.c.name) + '</small>'); }
    b.addEventListener('pointerdown', function (e) { if (e.target.closest('button,[data-row]')) return; on = near(e); if (!on) return; drag = 'line'; try { b.setPointerCapture(e.pointerId); } catch (x) {} tip(on); });
    b.addEventListener('pointermove', function (e) { if (drag === 'line') { on = near(e) || on; tip(on); } else if (e.pointerType === 'mouse') tip(e.target.closest('button,[data-row]') ? null : near(e)); });
    b.addEventListener('pointerleave', function () { if (drag !== 'line') tip(null); });
    b.addEventListener('pointerup', function () { if (drag !== 'line') return; drag = null; tip(null); if (on) play(on.c); on = null; }); b.addEventListener('pointercancel', function () { drag = null; on = null; tip(null); });
  }
  document.addEventListener('keydown', function (e) {
    if (!el || /hidden/.test(el.className) || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; var k = e.key;
    calm(); if (k === 'Escape') { if (el.classList.contains('wide')) wide(false); else shut(); } else if (k === ' ') toggle(); else if (k === 'ArrowDown') step(-1); else if (k === 'ArrowUp') step(1); else if (k === 'ArrowRight' && cur) v.currentTime = Math.min(v.duration || 0, v.currentTime + 5); else if (k === 'ArrowLeft' && cur) v.currentTime = Math.max(0, v.currentTime - 5); else if (k === 'f') wide(!el.classList.contains('wide')); else return;
    e.preventDefault();
  });
  // (Not in the middle of a film: with hundreds of them in the list it would stop for a moment every time. It's done as soon as the film is over or paused.)
  var stale = false;
  function fresh2() { stale = false; load(night).catch(function () {}); }
  U.on('nightsChange', function () { if (inSet() && !U.settingsTyping()) return load(night).catch(function () {}); if (!el || /hidden/.test(el.className)) return; if (drag || !v.paused) stale = true; else fresh2(); });
  // Left open on the hub: it goes away by itself after ten minutes.
  var used = 0; setInterval(function () { if (el && U.onTablet() && !/hidden/.test(el.className) && v.paused && Date.now() - Math.max(used, awake) > 6e5) shut(); }, 30000);
  document.addEventListener('pointerdown', function () { used = Date.now(); }, true);
  // From a camera that is live to what it recorded.
  U.$('camFullRec').addEventListener('click', function () { var id = this.getAttribute('data-cam'); U.$('camFullClose').click(); open('', null, id); });
  window.HubNights = { open: open, sight: sight, tab: tab, seg: seg, settings: settings, shut: function () { if (el) shut(); }, plays: function () { return !!v && !v.paused && !v.ended; } };
})();
