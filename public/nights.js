// The Cameras app. "Can you make all this camera stuff one app? I swipe up into my app drawer, there's a camera one, and there's all my camera settings and my feeds and everything in one place." (1 January 2027)
// Its four tabs: Live (the page with all the cameras, app.js), Recordings (here), Truck (lookout.js) and Settings (app.js, and the night's part here).
// Recordings: what every camera saw in the night, for seven nights (core/nights.js). The night at the bottom as a line for each camera, the player, and the list beside it.
(function () {
  'use strict';
  var U = window.HubUI, el = null, D = null, night = null, kind = 'all', cam = 'all', cur = null, drag = null, asked = 0, gone = null, awake = 0, loadNo = 0, v, zoom, sure = 0;
  var K = { person: ['People', 'Person', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-8 2-8 5v1h16v-1c0-3-4-5-8-5z'], car: ['Cars', 'Car', 'M5.500 11l1.300-3.700A2 2 0 0 1 8.700 6h6.600a2 2 0 0 1 1.900 1.300L18.500 11l1 .6c.9.5 1.500 1.400 1.500 2.400v4h-2.500v-1.500h-13V18H3v-4c0-1 .6-1.900 1.500-2.400zm2.200-.5h8.600L15.300 7.700H8.700zM6.500 15a1.300 1.300 0 1 0 0-2.600 1.300 1.300 0 0 0 0 2.600zm11 0a1.300 1.300 0 1 0 0-2.600 1.300 1.300 0 0 0 0 2.600z'],
    truck: ['Trucks', 'Truck', 'M2 6.500h11.500V16H9.800a2.800 2.800 0 0 0-5.600 0H2zm13 2.500h3.400l3.600 3.800V16h-1.700a2.800 2.800 0 0 0-5.300 0zM7 14.400a1.900 1.900 0 1 1 0 3.800 1.900 1.900 0 0 1 0-3.800zm10.700 0a1.900 1.900 0 1 1 0 3.800 1.900 1.900 0 0 1 0-3.800z'], animal: ['Animals', 'Animal', 'M12 12c-2.600 0-5.500 3-5.500 5.300 0 1.500 1.100 2.200 2.500 2.200 1.100 0 1.900-.6 3-.6s1.900.6 3 .6c1.400 0 2.500-.7 2.500-2.200C17.500 15 14.600 12 12 12zM5.500 9a1.800 2.300 0 1 0 0 4.600 1.800 2.300 0 0 0 0-4.600zm13 0a1.800 2.300 0 1 0 0 4.600 1.800 2.300 0 0 0 0-4.600zM9.300 4.500a1.800 2.500 0 1 0 0 5 1.800 2.500 0 0 0 0-5zm5.400 0a1.800 2.500 0 1 0 0 5 1.800 2.500 0 0 0 0-5z'],
    other: ['Other', 'Movement', 'M3 12h3l2.500-6 4 13 3-9 1.500 3H21'], none: ['Rain', 'Nothing there', 'M12 4s-6 6.500-6 10.500a6 6 0 0 0 12 0C18 10.500 12 4 12 4z'] };
  var P = { play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zm6 0h4v14h-4z', prev: 'M6 6h2v12H6zm3.500 6L18 18V6z', next: 'M16 6h2v12h-2zM6 18l8.500-6L6 6z', full: 'M5 14H3v7h7v-2H5zm-2-4h2V5h5V3H3zm16 9h-5v2h7v-7h-2zM14 3v2h5v5h2V3z', star: 'M12 17.300 18.200 21l-1.600-7L22 9.200l-7.200-.6L12 2 9.200 8.600 2 9.200 7.500 14l-1.700 7z', bin: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.500l-1-1h-5l-1 1H5v2h14z', save: 'M19 9h-4V3H9v6H5l7 7zM5 18v2h14v-2z',
    loud: 'M3 9v6h4l5 5V4L7 9zm13.500 3A4.500 4.500 0 0 0 14 8v8a4.500 4.500 0 0 0 2.500-4z', quiet: 'M16.500 12A4.500 4.500 0 0 0 14 8v2.200l2.500 2.500zM4.300 3 3 4.300 7.700 9H3v6h4l5 5v-6.700l6.700 6.700 1.300-1.300zM12 4 9.900 6.100 12 8.200z', gear: 'M19.400 13a7.500 7.500 0 0 0 0-2l2-1.600-2-3.500-2.400 1a7.300 7.300 0 0 0-1.700-1L15 3.500h-4l-.4 2.500a7.300 7.300 0 0 0-1.700 1l-2.400-1-2 3.500 2 1.600a7.500 7.500 0 0 0 0 2l-2 1.600 2 3.500 2.400-1a7.300 7.300 0 0 0 1.700 1l.4 2.500h4l.4-2.500a7.300 7.300 0 0 0 1.700-1l2.400 1 2-3.500zM13 15.500a3.500 3.500 0 1 1 0-7 3.500 3.500 0 0 1 0 7z' };
  function svg(d, line) { return '<svg viewBox="0 0 24 24"' + (line ? ' class="ln"' : '') + '><path d="' + d + '"/></svg>'; }
  function kicon(k) { return svg(K[k][2], k === 'other'); }
  function q(s) { return el.querySelector(s); }
  function all(s) { return [].slice.call(el.querySelectorAll(s)); }
  function clock(t, s) { var d = new Date(t), h = d.getHours(); return (h % 12 || 12) + ':' + ('0' + d.getMinutes()).slice(-2) + (s ? ':' + ('0' + d.getSeconds()).slice(-2) : '') + (h < 12 ? ' am' : ' pm'); }
  function hour(h) { h = h % 24; return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); }
  function long(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function of(c) { return c.none ? 'none' : c.kind || 'other'; }
  function col(c) { return c.truck ? 'want' : of(c); } // (the truck that is looked out for stands out)
  function days() { return night === 'kept' || night === 'truck'; } // not one night, but from all of them
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }
  function day(key) { var p = key.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); }
  function label(key) {
    var now = new Date(), n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12) - day(key)) / 864e5), early = now.getHours() < 12;
    if (key === D.tonight && (D.recording || !early)) return 'Tonight'; if (n === 1) return 'Last night';
    return day(key).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric' });
  }
  // The night as the line shows it: from when it's recorded until when.
  function span() { var k = day(days() ? D.tonight : night), f = D.from.split(':'), u = D.until.split(':'), a = new Date(k).setHours(+f[0], +f[1], 0, 0), b = new Date(k).setHours(+u[0], +u[1], 0, 0); if (b <= a) b = new Date(b).setDate(new Date(b).getDate() + 1); if (+f[0] < 12) { a = new Date(a).setDate(new Date(a).getDate() + 1); b = new Date(b).setDate(new Date(b).getDate() + 1); if (b - a > 864e5) b -= 864e5; } return { a: a, b: b }; }
  function fits(c, k, m) { return (m === 'all' || c.cam === m) && (k === 'all' ? !c.none : k === 'kept' ? c.keep : of(c) === k); }
  function shown() { return D ? D.clips.filter(function (c) { return fits(c, kind, cam); }).sort(function (a, b) { return a.at - b.at; }) : []; }

  function build() {
    el = document.createElement('div'); el.id = 'nv'; el.className = 'nv hidden';
    el.innerHTML = '<div class="nv-top"><button class="nv-x" aria-label="Close">×</button>' + seg('rec') + '<div class="nv-name"></div></div><div class="nv-nights"></div>' +
      '<div class="nv-main"><div class="nv-left"><div class="nv-stage"><div class="nv-box"><video playsinline muted preload="auto"></video></div><div class="nv-cap"></div><button class="nv-go" aria-label="Play">' + svg(P.play) + '</button><div class="nv-none"></div></div>' +
      '<div class="nv-ctl"><div class="nv-bar"><i class="nv-fill"></i><i class="nv-hit"></i><i class="nv-dot"></i></div><div class="nv-btns"><button class="nv-ib" data-nv="prev" aria-label="The one before">' + svg(P.prev) + '</button><button class="nv-ib nv-play" data-nv="play" aria-label="Play or pause"></button><button class="nv-ib" data-nv="next" aria-label="The next one">' + svg(P.next) + '</button><span class="nv-time"></span><span class="nv-gap"></span>' +
      '<button class="nv-ib tx" data-nv="rate" aria-label="Speed"></button><button class="nv-ib" data-nv="sound" aria-label="Sound"></button><button class="nv-ib" data-nv="keep" aria-label="Keep it">' + svg(P.star) + '</button><a class="nv-ib" data-nv="save" aria-label="Save to this device">' + svg(P.save) + '</a><button class="nv-ib" data-nv="bin" aria-label="Delete">' + svg(P.bin) + '</button><button class="nv-ib" data-nv="full" aria-label="Full screen">' + svg(P.full) + '</button></div></div>' +
      '<div class="nv-line"></div></div><div class="nv-right"><div class="nv-chips"></div><div class="nv-list"></div></div></div>';
    document.body.appendChild(el); v = q('video'); zoom = window.HubZoom && HubZoom.make ? HubZoom.make(q('.nv-stage'), q('.nv-box'), null) : null;
    v.addEventListener('timeupdate', pos); v.addEventListener('loadedmetadata', pos); v.addEventListener('play', state); v.addEventListener('pause', state); v.addEventListener('ended', function () { if (!step(1)) state(); });
    v.addEventListener('error', function () { if (v.getAttribute('src') && cur) q('.nv-none').textContent = 'This one won\'t play'; });
    el.addEventListener('click', click); bar(); line();
    // A finger on the night's line or the player's bar mustn't bring the menu in from the side.
    ['touchstart', 'touchmove', 'touchend'].forEach(function (n) { el.addEventListener(n, function (e) { e.stopPropagation(); }, { passive: true }); });
  }
  // ---- The tabs, the same in all four ----
  var TABS = [['live', 'Live', 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z'], ['rec', 'Recordings', 'M4 4h16v2H4zm0 4h10v2H4zm0 4h7v2H4zm0 4h7v2H4zm10-4.5v8l6.5-4z'], ['truck', 'Truck', K.truck[2]], ['set', 'Settings', P.gear]];
  function seg(now) { return '<div class="cam-seg" role="tablist">' + TABS.map(function (t) { return '<button role="tab" data-camtab="' + t[0] + '" class="' + (t[0] === now ? 'on' : '') + '">' + svg(t[2]) + '<span>' + t[1] + '</span></button>'; }).join('') + '</div>'; }
  function tab(n, at) {
    if (n === 'rec') { U.closeSheets(); return open(at); } if (el) shut();
    if (n === 'live') { U.closeSheets(); return U.go('cameras'); }
    if (U.state.page === 'cameras') U.go('home'); U.openSettings(n === 'truck' ? 'truck' : 'cameras'); // (the live cameras rest meanwhile)
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-camtab]'); if (b) { e.stopPropagation(); tab(b.getAttribute('data-camtab'), b.getAttribute('data-at')); } }, true);
  U.$('camSeg').innerHTML = seg('live');

  // ---- Cameras → Settings → Night recordings ----
  function inSet() { return U.state.setTab === 'cameras' && U.state.camPart !== 'truck' && U.$('settings').className === 'sheet'; }
  function settings() {
    if (!D || Date.now() - asked > 15000) { asked = Date.now(); setTimeout(function () { load(D ? night : '').catch(function () {}); }, 0); } if (!D) return '';
    function pick(k, from, to) { var h = '', x, hit = false; for (var i = from; i <= to; i++) { x = ('0' + (i % 24)).slice(-2) + ':00'; if (x === D[k]) hit = true; h += '<option value="' + x + '"' + (x === D[k] ? ' selected' : '') + '>' + hour(i) + '</option>'; } return '<select data-nv-set="' + k + '">' + (hit ? '' : '<option value="' + D[k] + '" selected>' + hm(D[k]) + '</option>') + h + '</select>'; }
    return '<h3>Night recordings</h3><label class="check-inline"><input type="checkbox" data-nv-set="on"' + (D.on ? ' checked' : '') + '> Record what moves, every night</label>' + (!D.on ? '' : '<div class="field-grid"><label>From' + pick('from', 15, 27) + '</label><label>Until' + pick('until', 4, 12) + '</label></div>' +
      D.cams.map(function (c) { var s = !c.on ? '' : c.arlo ? 'Arlo records it, the hub keeps it' : c.rec ? 'Recording something now' : c.state === 'watching' ? 'Watching' : !D.recording ? 'Watches from ' + hm(D.from) : c.state === 'starting' || c.state === 'off' ? 'Starting…' : c.state; return '<div class="set-row"><div><label class="check-inline" style="margin:0"><input type="checkbox" data-nv-cam="' + U.esc(c.id) + '"' + (c.on ? ' checked' : '') + '> ' + U.esc(c.name) + '</label><div class="muted small">' + U.esc(s) + '</div></div></div>'; }).join('') +
      '<div class="sub">Seven nights are kept, then the oldest goes by itself. What you keep with the star stays, and so does your truck. ' + (D.used >= 1000 ? (D.used / 1000).toFixed(1) + ' GB' : D.used + ' MB') + ' used.</div>' + (D.problem ? '<div class="error">Google isn\'t saying what was seen: ' + U.esc(D.problem) + '</div>' : ''));
  }
  U.$('setBody').addEventListener('change', function (e) {
    var t = e.target, k = t.getAttribute('data-nv-set'), b = {}; if (!k && !t.hasAttribute('data-nv-cam')) return;
    if (k === 'on') b.on = t.checked; else if (k) { b[k] = t.value; t.blur(); } else b.cams = [].filter.call(this.querySelectorAll('[data-nv-cam]'), function (x) { return x.checked; }).map(function (x) { return x.getAttribute('data-nv-cam'); }); save(b);
  });
  function save(b) { return U.api('POST', '/api/nights', Object.assign({ night: night }, b)).then(got, function (e) { U.toast(e.message, true); }); }
  function load(n) { var no = ++loadNo; return U.api('GET', '/api/nights' + (n ? '?night=' + n : '')).then(function (r) { if (no === loadNo) got(r); return r; }); }
  function got(r) {
    var first = !D || night !== r.night; D = r; night = r.night; asked = Date.now(); if (inSet() && !U.settingsTyping()) U.renderSettings(); if (!el || /hidden/.test(el.className)) return;
    if (cur) cur = D.clips.filter(function (c) { return c.id === cur.id; })[0] || null;
    draw(first);
  }

  // ---- What is on the screen ----
  function draw(first) {
    var l = shown(), on = D.cams.filter(function (c) { return c.on; }), list = q('.nv-list'), top = list.scrollTop, has = {};
    U.put(q('.nv-name'), !D.on ? 'Switched off' : D.full ? 'The tablet is full' : D.recording ? '<i class="nv-rec"></i>Recording now' : hm(D.from) + ' to ' + hm(D.until) + ', every night');
    U.put(q('.nv-nights'), D.nights.map(function (n) { return '<button data-night="' + n.key + '" class="' + (n.key === night ? 'on' : '') + '">' + (n.key === 'kept' ? '★ Kept' : n.key === 'truck' ? '<span class="k-want">' + kicon('truck') + '</span>' + U.esc(cap(n.name)) : label(n.key)) + '<small>' + (n.n || '–') + '</small></button>'; }).join(''));
    D.clips.forEach(function (c) { has[of(c)] = (has[of(c)] || 0) + (cam === 'all' || c.cam === cam ? 1 : 0); }); if (kind !== 'all' && !has[kind] && has[kind] !== 0) { kind = 'all'; l = shown(); }
    U.put(q('.nv-chips'), '<div class="nv-kinds">' + ['all', 'person', 'car', 'truck', 'animal', 'other', 'none'].filter(function (k) { return /all|person|car|truck/.test(k) || has[k]; }).map(function (k) { var n = k === 'all' ? D.clips.filter(function (c) { return fits(c, 'all', cam); }).length : has[k] || 0; return '<button data-kind="' + k + '" class="k-' + k + (kind === k ? ' on' : '') + '">' + (k === 'all' ? '' : kicon(k)) + (k === 'all' ? 'All' : K[k][0]) + '<small>' + n + '</small></button>'; }).join('') + '</div>' +
      (on.length > 1 ? '<div class="nv-cams"><button data-cam="all" class="' + (cam === 'all' ? 'on' : '') + '">All cameras</button>' + on.map(function (c) { return '<button data-cam="' + U.esc(c.id) + '" class="' + (cam === c.id ? 'on' : '') + '">' + U.esc(c.name) + '</button>'; }).join('') + '</div>' : ''));
    var h = '', last = ''; l.forEach(function (c) {
      var g = days() ? new Date(c.at).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }) : hour(new Date(c.at).getHours()); if (g !== last) { last = g; h += '<h5>' + g + '</h5>'; }
      h += '<button class="nv-row k-' + col(c) + (cur && cur.id === c.id ? ' on' : '') + (c.seen ? ' seen' : '') + '" data-clip="' + c.id + '"><span class="nv-pic">' + (c.pic ? '<img loading="lazy" src="/nights/' + c.pic + '" alt="">' : '') + '<em>' + long(c.len) + '</em></span><span class="nv-tx"><b>' + clock(c.at) + (c.keep && !c.truck ? ' <i class="nv-star">★</i>' : '') + '</b><span class="nv-k">' + kicon(of(c)) + U.esc(c.kind ? (c.what ? cap(c.what) : K[of(c)][1]) : 'Looking at it…') + '</span><small>' + U.esc(c.name) + '</small></span></button>';
    });
    U.put(list, h || '<div class="nv-empty">' + (!D.clips.length ? (D.waiting ? 'Getting the recordings…' : !D.on ? 'Recording is switched off.' : D.recording && night === D.tonight ? 'Nothing has moved yet.' : 'Nothing recorded this night.') : 'None of these this night.') + '</div>');
    if (first) { list.scrollTop = 0; if (days()) list.scrollTop = 1e6; if (night === D.tonight && D.recording) list.scrollTop = 1e6; } else list.scrollTop = top;
    if (first && !cur && l.length) { play(l.filter(function (c) { return !c.seen; })[0] || l[l.length - 1], true); if (!days() && !(night === D.tonight && D.recording)) list.scrollTop = 0; return; } // (its picture is there, ready to play)
    lines(on, l); player();
  }
  function hm(s) { var p = s.split(':'); return +p[1] ? clock(new Date(2026, 0, 1, +p[0], +p[1])) : hour(+p[0]); }
  function lines(on, l) {
    var s = span(), w = s.b - s.a, h = '', box = q('.nv-line'); box.classList.toggle('hidden', days()); if (days()) return;
    var n = Math.round(w / 36e5), by = n > 16 ? 3 : n > 8 ? (window.innerWidth < 1000 ? 2 : 1) : 1, t0 = new Date(s.a); if (t0.getMinutes()) t0.setHours(t0.getHours() + 1, 0, 0, 0);
    h = '<div class="nv-hours">'; for (var t = t0.getTime(); t <= s.b; t += by * 36e5) h += '<i style="left:' + ((t - s.a) / w * 100).toFixed(2) + '%">' + hour(new Date(t).getHours()).replace(/ .m/, function (m) { return window.innerWidth < 700 ? '' : m; }) + '</i>'; h += '</div>';
    h += on.map(function (c) {
      return '<div class="nv-track' + (cam !== 'all' && cam !== c.id ? ' rest' : '') + '" data-track="' + U.esc(c.id) + '"><span>' + U.esc(c.name) + '</span><div>' + l.filter(function (x) { return x.cam === c.id && x.at > s.a - 6e5 && x.at < s.b + 6e5; }).map(function (x) { return '<i class="k-' + col(x) + (cur && cur.id === x.id ? ' on' : '') + '" style="left:' + Math.max(0, Math.min(99.5, (x.at - s.a) / w * 100)).toFixed(2) + '%;width:' + (x.len * 1e5 / w).toFixed(2) + '%"></i>'; }).join('') + (D.recording && night === D.tonight ? '<u style="width:' + Math.max(0, 100 - (Date.now() - s.a) / w * 100).toFixed(1) + '%"></u>' : '') + '</div></div>'; }).join('');
    U.put(box, h + '<div class="nv-tip hidden"></div>');
  }

  // ---- The player ----
  function player() {
    var c = cur, l = shown(), i = at(l); el.classList.toggle('empty', !c);
    U.put(q('.nv-cap'), c ? '<b>' + U.esc(c.name) + '</b><span>' + clock(c.at, true) + '</span>' + (c.what ? '<small class="k-' + col(c) + '">' + kicon(of(c)) + U.esc(cap(c.what)) + '</small>' : '') : '');
    U.put(q('.nv-none'), c ? '' : l.length ? 'Pick one from the list' : '');
    q('[data-nv=keep]').classList.toggle('on', !!(c && c.keep)); q('[data-nv=prev]').disabled = i <= 0; q('[data-nv=next]').disabled = i < 0 ? !l.length : i >= l.length - 1;
    var a = q('[data-nv=save]'), arlo = c && D.cams.some(function (x) { return x.id === c.cam && x.arlo; }); a.classList.toggle('hidden', !c || U.onTablet()); if (c) { a.href = '/nights/' + c.film; a.download = (c.name + ' ' + new Date(c.at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }) + ' ' + clock(c.at)).replace(/[^\w -]+/g, '.') + '.mp4'; }
    q('[data-nv=sound]').classList.toggle('hidden', !arlo); U.put(q('[data-nv=sound]'), svg(v.muted ? P.quiet : P.loud)); q('.nv-hit').style.display = c && c.hit > 1 ? '' : 'none'; if (c) q('.nv-hit').style.left = Math.min(98, c.hit / Math.max(1, c.len) * 100) + '%';
    all('.nv-row').forEach(function (r) { r.classList.toggle('on', !!c && r.getAttribute('data-clip') === c.id); }); state(); pos();
  }
  function at(l) { for (var i = 0; i < l.length; i++) if (cur && l[i].id === cur.id) return i; return -1; }
  function state() { U.put(q('.nv-play'), svg(v.paused ? P.play : P.pause)); el.classList.toggle('going', !v.paused); U.put(q('[data-nv=rate]'), (v.playbackRate === 0.5 ? '½' : v.playbackRate) + '×'); }
  function pos() {
    var d = v.duration || (cur && cur.len) || 0, k = d ? Math.min(1, v.currentTime / d) * 100 : 0; if (!drag) { q('.nv-fill').style.width = k + '%'; q('.nv-dot').style.left = k + '%'; }
    q('.nv-time').textContent = cur ? long(v.currentTime) + ' / ' + long(d) : ''; if (!v.paused && Date.now() - awake > 20000) { awake = Date.now(); U.awake(); } // (the screen mustn't go dark in the middle of it)
  }
  var rate = 1;
  function play(c, still) {
    if (!c) return false; var was = cur && cur.id === c.id; cur = c; if (zoom) zoom.reset();
    if (!was || !v.getAttribute('src')) { v.poster = c.pic ? '/nights/' + c.pic : ''; v.src = '/nights/' + c.film; v.defaultPlaybackRate = v.playbackRate = rate; }
    if (!still) { var p = v.play(); if (p && p.catch) p.catch(function () {}); if (!c.seen) { c.seen = true; U.api('POST', '/api/nights', { id: c.id, seen: true, quiet: true }).catch(function () {}); } }
    player(); lines(D.cams.filter(function (x) { return x.on; }), shown());
    var r = q('.nv-row.on'), b = q('.nv-list'); if (r) { r.classList.add('seen'); if (r.offsetTop < b.scrollTop + 30 || r.offsetTop + r.offsetHeight > b.scrollTop + b.clientHeight - 10) b.scrollTop = r.offsetTop - b.clientHeight / 3; } return true;
  }
  function step(n) { var l = shown(), i = at(l); return play(i < 0 ? (n > 0 ? l[0] : null) : l[i + n]); }
  function toggle() { if (!cur) return step(1); if (v.paused) play(cur); else v.pause(); }
  function shut() { if (/hidden/.test(el.className)) return; v.pause(); v.removeAttribute('src'); v.load(); cur = null; el.className = 'nv hidden'; }
  function open(n) {
    used = Date.now(); if (!el) build(); if (!/hidden/.test(el.className)) return n ? load(n) : undefined; kind = cam = 'all'; night = null; D = D || null; el.className = 'nv';
    if (U.state.page === 'cameras') U.go('home'); // (the live cameras underneath rest meanwhile)
    if (D) { night = D.night; draw(true); } load(n).catch(function (e) { U.toast(e.message, true); });
  }
  function click(e) {
    var t = e.target, b = t.closest('button,a'), k;
    if (!b) { if (t.closest('.nv-stage') && !(zoom && zoom.at().k > 1)) { clearTimeout(gone); gone = setTimeout(function () { if (Date.now() - twice > 320) toggle(); }, 330); if (e.detail > 1) twice = Date.now(); } return; }
    if (b.classList.contains('nv-go')) return toggle();
    if ((k = b.getAttribute('data-nv'))) return act(k, b);
    if (b.classList.contains('nv-x')) { if (el.classList.contains('wide')) return el.classList.remove('wide'); return shut(); }
    if ((k = b.getAttribute('data-night'))) { v.pause(); v.removeAttribute('src'); v.load(); v.poster = ''; cur = null; night = k; all('[data-night]').forEach(function (x) { x.classList.toggle('on', x === b); }); return load(k); }
    if ((k = b.getAttribute('data-kind'))) { kind = k; return draw(true); }
    if ((k = b.getAttribute('data-cam'))) { cam = k; return draw(true); }
    if ((k = b.getAttribute('data-clip'))) return play(D.clips.filter(function (c) { return c.id === k; })[0]);
  }
  var twice = 0;
  function act(k, b) {
    if (k === 'play') toggle(); else if (k === 'prev') step(-1); else if (k === 'next') step(1); else if (k === 'full') el.classList.toggle('wide');
    else if (k === 'rate') { var r = [1, 2, 4, 8, 0.5]; rate = r[(r.indexOf(rate) + 1) % r.length]; v.playbackRate = rate; state(); }
    else if (k === 'sound') { v.muted = !v.muted; player(); }
    else if (k === 'keep' && cur) { cur.keep = !cur.keep; U.toast(cur.keep ? 'Kept. This one stays' : 'Not kept any more'); save({ id: cur.id, keep: cur.keep }); }
    else if (k === 'bin' && cur) { if (sure !== cur.id) { sure = cur.id; b.classList.add('sure'); U.toast('Tap again to delete it'); return setTimeout(function () { sure = 0; b.classList.remove('sure'); }, 4000); } sure = 0; b.classList.remove('sure'); var x = cur, l = shown(), i = at(l), n = l[i + 1] || l[i - 1]; v.pause(); D.clips = D.clips.filter(function (c) { return c !== x; }); if (n) play(n, true); else { cur = null; v.removeAttribute('src'); v.load(); } save({ id: x.id, remove: true }); }
  }
  // The bar of the one that plays: pull it along.
  function bar() {
    var b = q('.nv-bar'); function to(e) { var r = b.getBoundingClientRect(), k = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); q('.nv-fill').style.width = q('.nv-dot').style.left = k * 100 + '%'; if (cur) { var d = v.duration || cur.len; if (d) { v.currentTime = k * Math.max(0, d - 0.05); } } }
    b.addEventListener('pointerdown', function (e) { if (!cur) return; drag = 'bar'; try { b.setPointerCapture(e.pointerId); } catch (x) {} to(e); });
    b.addEventListener('pointermove', function (e) { if (drag === 'bar') to(e); }); ['pointerup', 'pointercancel'].forEach(function (n) { b.addEventListener(n, function () { if (drag === 'bar') drag = null; }); });
  }
  // The night's line: a finger along it shows what was there, letting go plays it.
  function line() {
    var b = q('.nv-line'), on = null;
    function find(e) {
      var tr = all('.nv-track'), l = shown(), s = span(), r, me = null; if (!tr.length || !l.length) return null; r = tr[0].querySelector('div').getBoundingClientRect(); var t = s.a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (s.b - s.a);
      tr.forEach(function (x) { var y = x.getBoundingClientRect(); if (e.clientY >= y.top && e.clientY < y.bottom) me = x.getAttribute('data-track'); });
      var near = function (k) { return k.reduce(function (m, c) { return !m || Math.abs(c.at + c.len * 500 - t) < Math.abs(m.at + m.len * 500 - t) ? c : m; }, null); }, c = near(l.filter(function (x) { return x.cam === me; })) || near(l), x = near(l); if (c && x && Math.abs(c.at - t) > 18e5 && Math.abs(x.at - t) < Math.abs(c.at - t) / 3) c = x;
      return { c: c, x: r.left + (c.at - s.a) / (s.b - s.a) * r.width };
    }
    function tip(f) { var t = q('.nv-tip'), r = b.getBoundingClientRect(); if (!t) return; t.className = 'nv-tip' + (f ? '' : ' hidden'); if (!f) return; t.style.left = Math.max(74, Math.min(r.width - 74, f.x - r.left)) + 'px'; U.put(t, (f.c.pic ? '<img src="/nights/' + f.c.pic + '" alt="">' : '') + '<b>' + clock(f.c.at) + '</b><small>' + U.esc(f.c.name) + '</small>'); }
    b.addEventListener('pointerdown', function (e) { on = find(e); if (!on) return; drag = 'line'; try { b.setPointerCapture(e.pointerId); } catch (x) {} tip(on); });
    b.addEventListener('pointermove', function (e) { if (drag === 'line') { on = find(e) || on; tip(on); } else if (e.pointerType === 'mouse') tip(find(e)); });
    b.addEventListener('pointerleave', function () { if (drag !== 'line') tip(null); });
    b.addEventListener('pointerup', function () { if (drag !== 'line') return; drag = null; tip(null); if (on) play(on.c); on = null; }); b.addEventListener('pointercancel', function () { drag = null; on = null; tip(null); });
  }
  document.addEventListener('keydown', function (e) {
    if (!el || /hidden/.test(el.className) || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; var k = e.key;
    if (k === 'Escape') { if (el.classList.contains('wide')) el.classList.remove('wide'); else shut(); } else if (k === ' ') toggle(); else if (k === 'ArrowDown') step(1); else if (k === 'ArrowUp') step(-1); else if (k === 'ArrowRight' && cur) v.currentTime = Math.min(v.duration || 0, v.currentTime + 5); else if (k === 'ArrowLeft' && cur) v.currentTime = Math.max(0, v.currentTime - 5); else if (k === 'f') el.classList.toggle('wide'); else return;
    e.preventDefault();
  });
  U.on('nightsChange', function () { if (inSet() && !U.settingsTyping()) return load(night).catch(function () {}); if (el && !/hidden/.test(el.className) && drag !== 'line') load(night).catch(function () {}); });
  // Left open on the hub: it goes away by itself after ten minutes.
  var used = 0; setInterval(function () { if (el && U.onTablet() && !/hidden/.test(el.className) && v.paused && Date.now() - Math.max(used, awake) > 6e5) shut(); }, 30000);
  document.addEventListener('pointerdown', function () { used = Date.now(); }, true);
  window.HubNights = { open: open, tab: tab, seg: seg, settings: settings, shut: function () { if (el) shut(); } };
  // On the tablet the bar at the top goes away after a few seconds, so the whole pictures can be seen: then there is this button.
  var wall = U.$('pg-cameras'), btn = document.createElement('button'); btn.className = 'nv-open-btn'; btn.innerHTML = svg('M4 4h16v2H4zm0 4h10v2H4zm0 4h7v2H4zm0 4h7v2H4zm10-4.500v8l6.500-4z') + '<span>Recordings</span>'; btn.onclick = function () { open(); }; wall.appendChild(btn);
})();
