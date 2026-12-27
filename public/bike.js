// The bike's own map: a line of where it has been (core/trail.js), a day at a time.
(function () {
  'use strict';
  var esc = function (t) { return String(t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }, DAY = 86400000, load = null, now = null;
  function clock(t) { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase(); }
  function ago(t) { var m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + (m < 90 ? ' hour ago' : ' hours ago') : Math.round(m / 1440) + (m < 2160 ? ' day ago' : ' days ago'); }
  function start(back) { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime(); }
  function named(back) { return back === 0 ? 'Today' : back === 1 ? 'Yesterday' : new Date(start(back)).toLocaleDateString([], back < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short' }); }
  function when(s) { return s.to - s.from > 5 * 60000 ? clock(s.from) + ' – ' + clock(s.to) : clock(s.from); }
  function tools() { // the map itself, fetched the first time only
    return load || (load = new Promise(function (ok, no) {
      var c = document.createElement('link'), s = document.createElement('script'); c.rel = 'stylesheet'; c.href = 'vendor/leaflet.css'; document.head.appendChild(c);
      s.src = 'vendor/leaflet.js'; s.onload = ok; s.onerror = function () { load = null; no(new Error('The map didn\'t load')); }; document.head.appendChild(s);
    }));
  }
  function get(back) { return fetch('/api/bike/trail?from=' + start(back) + '&to=' + start(back - 1)).then(function (r) { return r.json(); }); }

  function mount(box, name) {
    var me = now = { back: 0, box: box }, L, map, layer, seen = '';
    box.innerHTML = '<div class="bk"><div class="bk-top"><div><h2>' + esc(name) + '</h2><small></small></div><div class="bk-days"></div></div><div class="bk-map"></div><div class="bk-list"></div></div>';
    var el = function (s) { return box.querySelector(s); };
    tools().then(function () {
      if (now !== me) return; L = window.L;
      map = me.map = L.map(el('.bk-map'), { zoomControl: false, attributionControl: true, maxZoom: 19 }); map.attributionControl.setPrefix(''); L.control.zoom({ position: 'bottomright' }).addTo(map);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© OpenStreetMap contributors' }).addTo(map);
      layer = L.layerGroup().addTo(map); look(true); me.timer = setInterval(function () { if (!document.hidden) look(); }, 60000);
    }).catch(function (e) { el('.bk-list').innerHTML = '<p>' + esc(e.message) + '. Try again in a moment.</p>'; });
    function look(fit) {
      var back = me.back;
      get(back).then(function (r) { if (now === me && me.back === back) draw(r, fit); }, function () { if (now === me && !seen) el('.bk-list').innerHTML = '<p>The hub isn\'t answering right now.</p>'; });
    }
    function draw(r, fit) {
      var days = {}, l = r.stops || [], b, html = ''; (r.times || []).forEach(function (t) { for (var i = 0; i < 60; i++) if (t + 3600000 > start(i)) { days[i] = 1; break; } }); days[0] = 1; days[me.back] = 1;
      Object.keys(days).map(Number).sort(function (x, y) { return x - y; }).slice(0, 14).forEach(function (i) { html += '<button data-day="' + i + '" class="' + (i === me.back ? 'sel' : '') + '">' + esc(named(i)) + '</button>'; }); el('.bk-days').innerHTML = html;
      el('.bk-top small').textContent = r.last ? 'Last seen ' + ago(r.last.t) : 'Not seen yet';
      var key = JSON.stringify([me.back, l, r.last]); if (key === seen) return; seen = key; layer.clearLayers();
      // A long time without anybody passing: dashes, because nobody knows how it went from the one to the other.
      l.forEach(function (s, i) {
        if (!i) return; var a = l[i - 1], gap = s.from - a.to > 30 * 60000, at = [[a.lat, a.lon], [s.lat, s.lon]];
        L.polyline(at, { color: '#fff', weight: 9, opacity: 0.9 }).addTo(layer); L.polyline(at, { color: '#1769ff', weight: 5, dashArray: gap ? '2 10' : null }).addTo(layer);
      });
      me.marks = l.map(function (s, i) {
        var last = me.back === 0 && i === l.length - 1, m = L.marker([s.lat, s.lon], { zIndexOffset: i * 10, icon: L.divIcon({ className: 'bk-pin' + (last ? ' last' : ''), html: last ? '🚲' : String(i + 1), iconSize: last ? [46, 46] : [30, 30] }) }).addTo(layer);
        m.bindPopup('<b>' + esc(when(s)) + '</b>' + (s.acc > 60 ? '<br>somewhere within ' + s.acc + ' m' : '')); m.on('click', function () { pick(i); }); return m;
      });
      if (!l.length && r.last) L.marker([r.last.lat, r.last.lon], { icon: L.divIcon({ className: 'bk-pin last', html: '🚲', iconSize: [46, 46] }) }).addTo(layer).bindPopup('Last seen ' + esc(ago(r.last.t)));
      el('.bk-list').innerHTML = l.length ? l.map(function (s, i) { return '<button data-stop="' + i + '"><i>' + (i + 1) + '</i><b>' + esc(when(s)) + '</b></button>'; }).reverse().join('') : '<p>' + (me.back ? 'It wasn\'t seen that day.' : r.last ? 'Not seen today yet. This is where it was last.' : 'As soon as the tag is seen somewhere, it shows here.') + '</p>';
      if (!fit) return; b = l.length ? l : r.last ? [r.last] : [];
      if (b.length > 1) map.fitBounds(b.map(function (s) { return [s.lat, s.lon]; }), { padding: [60, 60], maxZoom: 17 }); else if (b.length) map.setView([b[0].lat, b[0].lon], 16); else map.setView([-41, 173], 5);
    }
    function pick(i) { [].forEach.call(box.querySelectorAll('[data-stop]'), function (x) { x.classList.toggle('sel', Number(x.getAttribute('data-stop')) === i); }); }
    el('.bk').addEventListener('click', function (e) {
      var d = e.target.closest('[data-day]'), s = e.target.closest('[data-stop]'), i;
      if (d) { me.back = Number(d.getAttribute('data-day')); look(true); }
      if (s) { i = Number(s.getAttribute('data-stop')); pick(i); map.setView(me.marks[i].getLatLng(), Math.max(map.getZoom(), 16)); me.marks[i].openPopup(); }
    });
    return function () { clearInterval(me.timer); if (me.map) me.map.remove(); if (now === me) now = null; };
  }
  window.HubBike = { mount: mount };
})();
