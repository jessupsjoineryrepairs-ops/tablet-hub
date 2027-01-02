'use strict';
// How the wind goes up where the rain is, over the whole country: that is what carries the rain along. For the live rain map, which moves the rain on between the radar's pictures and after
// the last one. From Open-Meteo, as the wind map (core/windmap.js). The wind at 1.5 and at 3 km up, averaged. A coarse grid of the whole country, so it says nothing about where home is.
const net = require('./net');
const API = process.env.HUB_WX_BACKUP || (process.env.HUB_WU_API ? '' : 'https://api.open-meteo.com');
const LATS = [-34, -36.5, -39, -41.5, -44, -46.5], LONS = [166, 168.8, 171.6, 174.4, 177.2, 180], FRESH = 3600000, OLD = 6 * 3600000, UP = ['850hPa', '700hPa'];
let kept = null, asking = null, failed = 0;

// Open-Meteo's answer -> { lats, lons, u, v }: km an hour to the east and to the north, the mean of both heights and of the hours round now; null when too much of it is missing.
function parts(list) {
  const u = [], v = []; let n = 0;
  for (const p of list) {
    let e = 0, o = 0, k = 0; const h = p.hourly || {}; for (const a of UP) (h['wind_speed_' + a] || []).forEach((s, i) => { const d = (h['wind_direction_' + a] || [])[i]; if (s == null || d == null) return; e -= s * Math.sin(d * Math.PI / 180); o -= s * Math.cos(d * Math.PI / 180); k++; });
    if (!k) return null; n++; u.push(Math.round(e / k * 10) / 10); v.push(Math.round(o / k * 10) / 10);
  }
  return n === LATS.length * LONS.length ? { lats: LATS, lons: LONS, u, v } : null;
}
async function ask(now) {
  const la = [], lo = []; for (const a of LATS) for (const o of LONS) { la.push(a); lo.push(Math.min(179.9, o)); }
  const r = await net.request('GET', API + '/v1/forecast?latitude=' + la.join() + '&longitude=' + lo.join() + '&hourly=' + UP.map((a) => 'wind_speed_' + a + ',wind_direction_' + a).join() + '&wind_speed_unit=kmh&timeformat=unixtime&past_hours=1&forecast_hours=1', { timeout: 15000 });
  if (r.status !== 200) throw new Error('Open-Meteo said ' + r.status); const j = JSON.parse(r.body), d = Array.isArray(j) && parts(j); if (!d) throw new Error('Open-Meteo gave something else'); return Object.assign({ at: now }, d);
}
// What is known of it: waits `ms` for it at most, and goes on without (null) after that. One that is a few hours old is still good.
async function get(now, ms) {
  now = now || Date.now(); if (!API) return null;
  if ((!kept || now - kept.at > FRESH) && now - failed > 120000) asking = asking || ask(now).then((k) => { kept = k; failed = 0; }, (e) => { failed = now; console.warn('[drift] ' + e.message); }).then(() => { asking = null; });
  if (asking && (!kept || now - kept.at > OLD)) { let late; await Promise.race([asking, new Promise((r) => { late = setTimeout(r, ms || 2500); })]); clearTimeout(late); }
  return kept && now - kept.at <= OLD ? { lats: kept.lats, lons: kept.lons, u: kept.u, v: kept.v } : null;
}
module.exports = { get, parts, LATS, LONS };
