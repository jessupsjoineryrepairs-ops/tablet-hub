// Measures how smoothly the lights list runs on this very screen, for the first 15 seconds that it's open, and tells the hub. Settings shows it in plain words, for every screen.
// "Still stuttering" (2 January 2027): on a test browser it was smooth, and nobody could see what the wall tablet was busy with.
(function () {
  'use strict';
  var U = window.HubUI, on = null, seen = {}, mine = null, SECS = 15;
  // The hub's own files, in words.
  var WHAT = { 'live.js': 'the moving lights', 'app.js': 'the home screen', 'media.js': 'the music player', 'hands.js': 'hand gestures', 'photoshape.js': 'the photos', 'voice.js': 'listening for Nova', 'nova-live.js': 'talking to Nova', 'playing.js': 'the music player', 'minimise.js': 'windows closing', 'scene.js': 'the weather picture', 'rainmap.js': 'the rain map', 'night.js': 'the night screen', 'hls.min.js': 'camera video', 'pace.js': 'camera video', 'smooth.js': 'this measurement' };
  function screenIs() { return document.body.classList.contains('phone') ? 'phone' : U.onTablet && U.onTablet() ? 'tablet' : 'computer'; }
  function watch(tiles) {
    if (on || document.hidden || !window.requestAnimationFrame) return;
    var me = on = { t0: performance.now(), last: 0, gaps: [], busy: {}, tiles: tiles, draw: 0 }, po = null;
    try { // which of the hub's own work held a picture up
      po = new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) {
        (e.scripts || []).forEach(function (s) { var f = String(s.sourceURL || '').split('?')[0].split('/').pop() || 'something else', k = (WHAT[f] || 'something else') + ' (' + f + (s.sourceFunctionName ? ', ' + s.sourceFunctionName : '') + ')'; me.busy[k] = (me.busy[k] || 0) + s.duration; });
        if (e.renderStart) me.draw = Math.max(me.draw, e.startTime + e.duration - e.renderStart);
      }); }); po.observe({ type: 'long-animation-frame', buffered: false });
    } catch (e) { po = null; }
    requestAnimationFrame(function step(t) {
      if (on !== me) return; if (me.last) me.gaps.push(t - me.last); me.last = t; var away = document.getElementById('lights').classList.contains('hidden');
      if (!away && !document.hidden && performance.now() - me.t0 < SECS * 1000) return requestAnimationFrame(step);
      on = null; if (po) po.disconnect(); if (me.gaps.length > 60 && !document.hidden) done(me);
    });
  }
  function done(me) {
    var g = me.gaps.slice().sort(function (a, b) { return a - b; }), one = g[g.length >> 1], all = me.gaps.reduce(function (a, b) { return a + b; }, 0);
    mine = { screen: screenIs(), secs: all / 1000, hz: 1000 / one, tiles: me.tiles, frames: g.length, late: me.gaps.reduce(function (n, x) { return n + Math.max(0, Math.round(x / one) - 1); }, 0), worst: g[g.length - 1], draw: me.draw, build: U.state.build, version: U.state.version,
      moving: document.getAnimations ? document.getAnimations().filter(function (a) { return a.playState === 'running'; }).length : 0, video: [].filter.call(document.querySelectorAll('video'), function (v) { return !v.paused && v.readyState > 1; }).length,
      busy: Object.keys(me.busy).sort(function (a, b) { return me.busy[b] - me.busy[a]; }).slice(0, 4).map(function (k) { return { what: k, ms: me.busy[k] }; }) };
    U.api('POST', '/api/smooth', mine).catch(function () {});
  }
  function say(name, x, build) {
    var ago = Math.round((Date.now() + (U.state.skew || 0) - x.at) / 60000), when = ago < 2 ? 'just now' : ago < 90 ? ago + ' min ago' : ago < 2880 ? Math.round(ago / 60) + ' hours ago' : Math.round(ago / 1440) + ' days ago', late = x.late / Math.max(1, x.frames + x.late) * 100;
    return '<p><b>' + name + '</b>, ' + when + ', with ' + x.tiles + ' lights: ' + (late < 1 && x.worst < 60 ? 'the page kept up.' : 'the page was late for ' + x.late + ' of ' + (x.frames + x.late) + ' pictures (' + (late < 10 ? late.toFixed(1) : Math.round(late)) + '%).') +
      ' Longest wait: ' + (x.worst < 1000 ? x.worst + ' ms' : (x.worst / 1000).toFixed(1) + ' s') + '. Screen: ' + x.hz + ' pictures a second. Moving at the time: ' + x.moving + ' things, ' + (x.video ? x.video + ' of them video' : 'no video') + '.' +
      (x.busy.length ? ' Busy with: ' + x.busy.map(function (b) { return U.esc(b.what) + ' ' + b.ms + ' ms'; }).join('; ') + '.' : x.worst >= 60 ? ' Busy with: nothing of the hub\'s own that could be seen.' : '') + (x.draw > 50 ? ' Longest drawing: ' + x.draw + ' ms.' : '') +
      (x.build === build ? ' This was the newest version.' : ' <b>That screen still ran an older version.</b>') + '</p>';
  }
  function html() {
    var s = seen.screens || {}, names = { tablet: 'Wall tablet', phone: 'Phone', computer: 'Computer' }, l = Object.keys(names).filter(function (k) { return s[k]; }).map(function (k) { return say(names[k], s[k], seen.build); }).join('');
    var leaf = Object.keys(U.state.devices).map(function (k) { return U.state.devices[k]; }).filter(function (d) { return d.adapter === 'nanoleaf'; }).map(function (d) { var st = d.state || {}; return '<p><b>' + U.esc(d.name) + ':</b> ' + U.esc(st.how || (st.on ? 'a plain colour.' : 'off.')) + '</p>'; }).join('');
    return (seen.build ? '<p>This screen: ' + (seen.build === U.state.build ? 'the newest version' : '<b>an older version than the hub</b>') + (seen.version ? ' (' + U.esc(seen.version) + ')' : '') + '.</p>' : '') + (l || '<p>Swipe in the lights list and leave it open for 15 seconds. Then look here.</p>') + leaf;
  }
  function fill() { U.api('GET', '/api/smooth').then(function (r) { seen = r; var b = document.getElementById('smoothBox'); if (b) b.innerHTML = html(); }, function () {}); }
  window.HubSmooth = { watch: watch, html: html, fill: fill };
})();
