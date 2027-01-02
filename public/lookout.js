// Cam Feed → Truck, the card when it goes past, and its picture and film (core/lookout.js).
(function () {
  'use strict';
  var U = window.HubUI, D = null, asked = 0, busy = '', bad = '', test = null, card = null, view = null;
  var TRUCK = '<path d="M1 6.500C1 5.700 1.700 5 2.500 5H13v10H9.700a3 3 0 0 0-5.400 0H1zM14.500 8h3.600c.5 0 1 .3 1.300.7L22.600 12c.3.300.4.700.4 1.100V15h-1.800a3 3 0 0 0-5.400 0h-1.300zM7 14.700a2.100 2.100 0 1 1 0 4.200 2.100 2.100 0 0 1 0-4.200zm11.500 0a2.100 2.100 0 1 1 0 4.200 2.100 2.100 0 0 1 0-4.200z"/>';
  function shown() { return U.state.setTab === 'cameras' && U.$('settings').className === 'sheet'; }
  function draw() { if (shown() && !U.settingsTyping()) U.renderSettings(); }
  function got(r) { D = r; asked = Date.now(); draw(); return r; }
  function load() { asked = Date.now(); return U.api('GET', '/api/lookout').then(got); }
  function save(b) { return U.api('POST', '/api/lookout', b).then(got, function (e) { U.toast(e.message, true); }); }
  function clock(t) { var d = new Date(t), h = d.getHours(); return (h % 12 || 12) + ':' + ('0' + d.getMinutes()).slice(-2) + (h < 12 ? ' am' : ' pm'); }
  function when(t) { var d = new Date(t), n = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(t).setHours(12, 0, 0, 0)) / 864e5); return (n === 0 ? '' : n === 1 ? 'Yesterday ' : d.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ') + clock(t); }
  function cap(s) { s = String(s || 'truck'); return s.charAt(0).toUpperCase() + s.slice(1); }
  function opts(from, to, now) { var h = '', v; for (var i = from; i <= to; i++) { v = ('0' + (i % 24)).slice(-2) + ':00'; h += '<option value="' + v + '"' + (v === now ? ' selected' : '') + '>' + clock(new Date(2026, 0, 1, i % 24).getTime()).replace(':00', '') + '</option>'; } return h; }
  function html() {
    if (!D || Date.now() - asked > 15000) { asked = Date.now(); setTimeout(function () { load().catch(function () {}); }, 0); }
    if (!D) return '';
    var h = '<h3>Watch for a truck or car</h3><div class="lk">', none = !D.photos.length;
    if (none) return h + '<div class="sub">Show the hub a photo of it. It tells you when one like it drives past. Easiest on the phone the photo is on.</div>' + add('Choose a photo') + '</div>';
    h += '<div class="lk-top">' + D.photos.map(function (p) { return '<span class="lk-pic"><img src="/lookout/' + p + '" alt="">' + (D.photos.length > 1 ? '<button data-lk-drop="' + p + '" aria-label="Remove">×</button>' : '') + '</span>'; }).join('') + '<div><b>' + U.esc(cap(D.name)) + '</b><small>' + U.esc(D.what) + '</small></div></div>' + add('Add another photo');
    h += '<label class="check-inline"><input type="checkbox" data-lk-on' + (D.on ? ' checked' : '') + '> Watch for it</label>';
    if (D.on) {
      h += D.cams.map(function (c) { var good = c.arlo || c.state === 'watching'; return '<div class="set-row"><div><label class="check-inline" style="margin:0"><input type="checkbox" data-lk-cam="' + U.esc(c.id) + '"' + (c.on ? ' checked' : '') + '> ' + U.esc(c.name) + '</label>' + (c.on ? '<div class="small ' + (good ? 'muted' : 'lk-bad') + '">' + (c.arlo ? 'Looks as soon as Arlo has recorded' : c.state === 'watching' ? 'Watching now' + (c.passes ? ' · ' + c.passes + ' went past' : '') : c.state === 'starting' ? 'Starting…' : U.esc(c.state)) + '</div>' : '') + '</div></div>'; }).join('');
      h += '<div class="field-grid"><label>On the hub until<select data-lk-set="until">' + opts(17, 24, D.until) + '</select></label><label>After that flash<select data-lk-set="light">' + D.lights.map(function (l) { return '<option value="' + U.esc(l.id) + '"' + (l.id === D.light ? ' selected' : '') + '>' + U.esc(l.name) + '</option>'; }).join('') + '</select></label><label>Until morning<select data-lk-set="again">' + opts(4, 10, D.again) + '</select></label></div>';
      h += '<div class="row"><button class="btn primary" data-lk-test="all"' + (test && !test.done ? ' disabled' : '') + '>Test it all</button><button class="btn" data-lk-test="card">Test the card</button><button class="btn" data-lk-test="light">Test the lights</button></div>';
      if (test) h += '<div class="lk-test">' + (test.list || []).map(function (x) { return '<div class="' + (x.ok ? 'ok' : 'no') + '">' + (x.ok ? '✓ ' : '✕ ') + U.esc(x.t) + '</div>'; }).join('') + (test.done ? '' : '<div class="muted">Testing…</div>') + '</div>';
      if (D.problem && D.problem.quota) h += '<div class="sub">' + U.esc(D.problem.error) + ' What could be yours until then is kept, and looked at then' + (D.late ? ': ' + D.late + ' so far' : '') + '.</div>'; else if (D.problem && Date.now() - D.problem.at < 36e5) h += '<div class="error">Google isn\'t answering: ' + U.esc(D.problem.error) + '</div>';
    }
    h += '<h4>Seen</h4>';
    if (D.back && (D.back.busy || Date.now() - D.back.at < 36e5)) h += '<div class="sub">' + (D.back.busy ? 'Going through your recordings: ' + D.back.n + ' of ' + D.back.of : D.back.of ? 'Went through ' + D.back.n + (D.back.n === 1 ? ' recording' : ' recordings') + '. Found it ' + D.back.found + (D.back.found === 1 ? ' time.' : ' times.') + (D.back.failed ? ' ' + D.back.failed + ' wouldn\'t open.' : '') : 'No recordings to go through yet.') + '</div>';
    h += D.seen.length ? '<div class="lk-seen">' + D.seen.slice(0, 24).map(function (s) { return '<button data-lk-see="' + s.id + '"><img src="/lookout/' + s.pic + '" alt="" loading="lazy"><b>' + when(s.at) + '</b><small>' + U.esc(s.name) + (s.sure === 'maybe' ? ' · maybe' : '') + '</small></button>'; }).join('') + '</div>' : '<div class="muted small">Not yet.</div>';
    h += '<div class="row">' + (D.seen.length ? '<button class="btn primary" data-camtab="rec" data-at="truck">Watch the recordings</button>' : '') + (D.back && D.back.busy ? '' : '<button class="btn" data-lk-back>Look through the last two days</button>') + '<button class="btn danger" data-lk-end>Forget this one</button></div>';
    if (D.log.length) h += U.how('lklog', 'What the hub saw', D.log.map(function (l) { return '<div class="small">' + clock(l.at) + ' · ' + U.esc(l.t) + '</div>'; }).join(''));
    return h + '</div>';
  }
  function add(t) { return (bad ? '<div class="error">' + U.esc(bad) + '</div>' : '') + '<div class="row"><button class="btn ' + (D.photos.length ? '' : 'primary') + '" data-lk-photo' + (busy ? ' disabled' : '') + '>' + (busy || t) + '</button></div>'; }
  function small(file) { // as big as is useful, no bigger
    return new Promise(function (ok, no) { var u = URL.createObjectURL(file), i = new Image(); i.onerror = function () { no(new Error('That photo won\'t open')); }; i.onload = function () { var k = Math.min(1, 1800 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(function (b) { b ? ok(b) : no(new Error('That photo won\'t open')); }, 'image/jpeg', 0.9); }; i.src = u; });
  }
  var body = U.$('setBody');
  body.addEventListener('change', function (e) {
    var t = e.target, v;
    if (t.hasAttribute('data-lk-on')) save({ on: t.checked });
    else if (t.hasAttribute('data-lk-cam')) save({ cams: [].filter.call(body.querySelectorAll('[data-lk-cam]'), function (x) { return x.checked; }).map(function (x) { return x.getAttribute('data-lk-cam'); }) });
    else if ((v = t.getAttribute('data-lk-set'))) { var o = {}; o[v] = t.value; t.blur(); save(o); }
  });
  // (Not part of the page: the page is drawn again while the photos are open, and then the choice was lost.)
  var picker = document.createElement('input'); picker.type = 'file'; picker.accept = 'image/*';
  picker.onchange = function () {
    var f = picker.files[0]; if (!f) return; busy = 'Looking at it…'; bad = ''; U.renderSettings();
    small(f).then(function (b) { return fetch('/api/lookout/photo', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: b }); }).then(function (r) { return r.json(); }).then(function (r) { busy = ''; if (!r.ok) throw new Error(r.error || 'That didn\'t work'); D = r; U.toast('Watching for it now'); U.renderSettings(); }).catch(function (er) { busy = ''; bad = er.message; U.renderSettings(); });
    picker.value = '';
  };
  body.addEventListener('click', function (e) {
    var b = e.target.closest('button'), v; if (!b) return;
    if (b.hasAttribute('data-lk-photo')) picker.click();
    else if ((v = b.getAttribute('data-lk-test'))) {
      if (v === 'all') { test = { list: [] }; U.renderSettings(); }
      U.api('POST', '/api/lookout/test', { what: v }).then(function (r) { if (v === 'all') { test = { list: r.list, done: true }; draw(); } }, function (er) { if (test) test.done = true; U.toast(er.message, true); draw(); });
    } else if (b.hasAttribute('data-lk-back')) U.api('POST', '/api/lookout/back', {}).then(got, function () {});
    else if ((v = b.getAttribute('data-lk-drop'))) save({ dropPhoto: v });
    else if (b.hasAttribute('data-lk-end')) { if (!b.sure) { b.sure = true; b.textContent = 'Tap again to stop watching'; return; } D.photos.slice().reduce(function (p, x) { return p.then(function () { return save({ dropPhoto: x }); }); }, Promise.resolve()); }
    else if ((v = b.getAttribute('data-lk-see'))) see(D.seen.filter(function (s) { return s.id === v; })[0]);
  });

  // ---- The card ---- It stays until it's swiped away. In the night it comes quietly (the lights flash then) and is there in the morning.
  function pop(s, loud) {
    var n = D ? D.seen.filter(function (x) { return !x.old && new Date(x.at).toDateString() === new Date(s.at).toDateString(); }).length : 0, late = Date.now() - s.at > 20000, name = cap(D && D.name);
    if (card && card.parentNode) card.remove();
    card = U.noticeCard({ key: 'lookout', stays: true, quiet: !loud, sound: s.test ? 'asked' : 'card', icon: TRUCK, title: s.test ? 'Test: ' + name : s.sure === 'maybe' ? 'Might be the ' + name.toLowerCase() : late ? name + ' went past' : name + ' is going past', sub: '', text: s.name + ' · ' + (s.test ? 'this is how it looks' : when(s.at) + (n > 1 ? ' · ' + n + ' times today' : ' · Tap')) + (s.plate ? ' · ' + s.plate : ''),
      tap: function (c) { if (s.test) return c.gone(); see(s); c.gone(); }, gone: function () { card = null; if (!s.test) U.api('POST', '/api/lookout', { seenIt: Date.now() }).catch(function () {}); } });
    card.classList.add('lk-card'); if (s.pic) { var q = card.querySelector('.nt-ic'); q.classList.add('art'); q.style.backgroundImage = 'url("/lookout/' + s.pic + '")'; }
  }
  // Its recording, where it can be pulled through and zoomed into (nights.js). Just now there is no recording yet: then its picture or film, as big as the screen.
  function see(s) { if (!s) return; if (!window.HubNights) return open(s); HubNights.sight(s.id).then(function (ok) { if (!ok) open(s); }, function () { open(s); }); }
  function open(s) {
    if (!s) return; if (view) view.remove(); view = document.createElement('div'); view.className = 'lk-view';
    view.innerHTML = '<button class="lk-x" aria-label="Close">×</button>' + (s.film ? '<video src="/lookout/' + s.film + '" poster="/lookout/' + s.pic + '" autoplay muted loop playsinline controls></video>' : '<img src="/lookout/' + s.pic + '" alt="">') + '<div class="lk-say"><b>' + U.esc(s.name) + ' · ' + when(s.at) + (s.plate ? ' · ' + U.esc(s.plate) : '') + '</b><small>' + U.esc(s.why || '') + '</small><div class="row"><button class="btn primary" data-lk-yes>That\'s it</button><button class="btn" data-lk-no>Not it</button></div></div>';
    document.body.appendChild(view); var v = view; function shut() { v.remove(); if (view === v) view = null; }
    v.addEventListener('click', function (e) { var t = e.target; if (t.closest('.lk-x') || t === v) return shut(); if (t.closest('[data-lk-yes]')) { save({ id: s.id, right: true }); U.toast('Thanks. Now the hub knows it better'); shut(); } if (t.closest('[data-lk-no]')) { save({ id: s.id, wrong: true }); U.toast('Thanks. It won\'t take that one for it again'); shut(); } });
  }
  U.on('lookout', function (s) { var go = function () { pop(s, !s.night); }; if (!s.night) U.wake(); if (s.test && D) go(); else load().then(go, go); });
  U.on('lookoutChange', function () { if (shown()) load().catch(function () {}); });
  U.on('lookoutTest', function (r) { if (test && !test.done) { test.list = r.list; draw(); } });
  setTimeout(function () { U.api('GET', '/api/lookout').then(function (r) { D = r; var s = r.on && r.seen.filter(function (x) { return !x.old && x.at > r.shown && Date.now() - x.at < 864e5; })[0]; if (s) pop(s, false); }).catch(function () {}); }, 4000);
  window.HubLookout = { html: html };
})();
