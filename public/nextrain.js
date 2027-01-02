// "Next rain" on the weather page: one plain answer out of everything the hub knows about the rain (core/raincast.js), the chance for each of the next twelve hours, and what each source says by itself.
(function () {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function near(s) { return esc(s).replace(/(\d) (AM|PM)/g, '$1&nbsp;$2'); } // the hour and its AM stay on one line
  function hour(t, short) { var h = new Date(t).getHours(), m = new Date(t).getMinutes(); return (h % 12 || 12) + (m && !short ? ':' + (m < 10 ? '0' : '') + m : '') + (h < 12 ? ' AM' : ' PM'); }
  function ago(t, now) { var m = Math.round((now - t) / 60000); return !t ? '' : m < 2 ? 'just now' : m < 90 ? m + ' min ago' : Math.round(m / 60) + ' h ago'; }
  function tenths(p) { var n = Math.round(p / 10); return n >= 10 ? 'every time' : n <= 0 ? 'hardly ever' : n + ' times out of 10'; }
  function drop(wet) { return '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="' + (wet ? '#4aa3ff' : 'none') + '" stroke="' + (wet ? '#4aa3ff' : '#8f9cc8') + '" stroke-width="2"' + (wet == null ? ' stroke-dasharray="3 3"' : '') + ' d="M12 2.500c3.600 4.700 6.500 8.200 6.500 11.800a6.500 6.500 0 0 1-13 0c0-3.600 2.900-7.100 6.500-11.800z"/></svg>'; }
  // v: what /api/weather/next says; pick: the hour that was tapped; icon: the hub's own weather pictures
  function html(v, pick, icon) {
    var now = v.at, l = v.hours.slice(0, 12), top = 0, i; for (i = 1; i < l.length; i++) if (l[i].p > l[top].p) top = i; var at = pick != null && l[pick] ? pick : top;
    var bars = l.map(function (h, k) {
      return '<button class="nr-h' + (k === at ? ' on' : '') + '" data-nrh="' + k + '" aria-label="' + esc((k ? hour(h.t) : 'Now') + ', ' + h.p + '% chance of rain') + '"><span><i style="height:' + Math.max(2, h.p) + '%">' + (k === at || k === top || !k ? '<em>' + h.p + '%</em>' : '') + '</i></span><b>' + (k ? hour(h.t, true) : 'Now') + '</b></button>'; }).join('');
    var h = l[at], tip = h ? '<b>' + (at ? hour(h.t) : 'Now') + ' to ' + hour(h.to) + ':</b> ' + h.p + '% chance of rain. ' + (h.mm >= 0.1 ? 'If it comes, about ' + h.mm + ' mm an hour.' : 'If it comes, hardly any.') : '';
    function row(s) { return '<div class="nr-s' + (s.wet == null ? ' no' : '') + '">' + '<div>' + drop(s.wet) + '</div><b>' + esc(s.name) + '</b><span>' + near(s.says) + (s.low ? ' <u>often wrong here, hardly counts</u>' : '') + '</span><small>' + (s.wet == null || s.kind === 'sky' ? '' : s.id === 'gauge' ? 'live' : ago(s.at, now)) + '</small></div>'; }
    var here = v.sources.filter(function (s) { return s.kind !== 'sky'; }), sky = v.sources.filter(function (s) { return s.kind === 'sky'; }), a = v.agree || {}, r = v.record || {}, t = (sky.filter(function (s) { return s.at; })[0] || {}).at;
    return '<div class="nr"><div class="st-box nr-now ' + esc(v.state) + '"><div class="nr-in"><div class="nr-ic">' + icon(v.state === 'now' || v.state === 'coming' || v.state === 'likely' ? 'rain' : v.state === 'dry' ? 'partly' : 'cloud') + '</div><div class="nr-say"><h3>' + near(v.title) + '</h3><p>' + near(v.text) + '</p></div>' +
      (v.p3 == null ? '' : '<div class="nr-odds"><div><b>' + v.p3 + '%</b>next 3 hours</div>' + (v.p12 == null ? '' : '<div><b>' + v.p12 + '%</b>next 12 hours</div>') + '</div>') + '</div></div>' +
      '<div class="st-box nr-hours"><span class="st-l">CHANCE OF RAIN, HOUR BY HOUR</span>' + (l.length ? '<div class="nr-bars">' + bars + '</div><div class="nr-tip">' + tip + '</div>' : '<div class="empty-hint">' + esc(v.error || 'No forecasts just now. The hub keeps trying.') + '</div>') +
      '<div class="nr-rec">' + (r.right != null || r.seen != null ? 'By your own gauge, the last ' + r.days + ' days: ' + [r.right != null ? 'when it said rain was likely, it came ' + tenths(r.right) : '', r.seen != null ? 'the rain that came was seen coming ' + tenths(r.seen) : ''].filter(Boolean).join('; ') + '.' : 'Your own gauge keeps score. After some rainy days it says here how often this was right.') + '</div></div>' +
      '<div class="st-box nr-who"><span class="st-l">WHO SAYS WHAT</span>' + here.map(row).join('') +
      '<div class="nr-sky">' + (a.of ? '<b>' + a.yes + ' of ' + a.of + '</b> weather services have rain in the next 3 hours' + (t ? '<small>' + ago(t, now) + '</small>' : '') : 'The weather services can\'t be reached just now') + '</div>' + sky.map(row).join('') +
      '<div class="nr-by">Forecasts by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0), from ECMWF, Met Office, DWD, NOAA, ECCC, Météo-France and JMA</div></div></div>';
  }
  window.HubNextRain = { html: html };
})();
