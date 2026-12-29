'use strict';
// The wind over New Zealand, hour by hour for the next two days, for the live wind map (public/rainmap.js). From Open-Meteo: free, no key, and the hub's
// spare weather already comes from there. The whole country is asked for on a grid, so it says nothing about where home is.
const net = require('./net');
const API = process.env.HUB_WX_BACKUP || (process.env.HUB_WU_API ? '' : 'https://api.open-meteo.com');
const LATS = [], LONS = [], HOURS = 49, FRESH = 2 * 3600000, OLD = 12 * 3600000; for (let a = -33.5; a >= -48; a -= 1) LATS.push(a); for (let o = 165.5; o <= 180; o += 1) LONS.push(Math.min(179.9, o));
let kept = null, asking = null, failed = 0;

// Open-Meteo's answer for a list of places -> what is needed of it: u to the east and v to the north, in km/h.
function parts(list) {
  return list.map((p) => ({ t: p.hourly.time.map((x) => x * 1000), uv: p.hourly.wind_speed_10m.map((s, i) => { const d = p.hourly.wind_direction_10m[i]; if (s == null || d == null) return [0, 0]; const r = d * Math.PI / 180; return [Math.round(-s * Math.sin(r) * 10) / 10, Math.round(-s * Math.cos(r) * 10) / 10]; }) }));
}
async function fetch1(rows) { // some rows of the grid at once: a whole one makes too long a question
  const la = [], lo = []; for (const a of rows) for (const o of LONS) { la.push(a); lo.push(o); }
  const r = await net.request('GET', API + '/v1/forecast?latitude=' + la.join() + '&longitude=' + lo.join() + '&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh&timeformat=unixtime&cell_selection=nearest&forecast_hours=' + HOURS, { timeout: 25000 });
  if (r.status !== 200) throw new Error('Open-Meteo said ' + r.status);
  const j = JSON.parse(r.body); if (!Array.isArray(j) || j.length !== la.length) throw new Error('Open-Meteo gave something else'); return parts(j);
}
async function ask(now) {
  const all = []; for (let i = 0; i < LATS.length; i += 5) all.push(...await fetch1(LATS.slice(i, i + 5)));
  const t = all[0].t, u = t.map((_, h) => all.map((p) => (p.uv[h] || [0, 0])[0])), v = t.map((_, h) => all.map((p) => (p.uv[h] || [0, 0])[1]));
  return { at: now, lats: LATS, lons: LONS, t, u, v };
}
// -> { now, lats, lons, t: [times], u, v: for each time one number for each place, row by row from the north-west }
async function get(now) {
  now = now || Date.now(); if (!API) throw new Error('no wind here');
  if ((!kept || now - kept.at > FRESH) && now - failed > 60000) {
    asking = asking || ask(now).then((k) => { kept = k; failed = 0; }, (e) => { failed = now; console.warn('[wind map] ' + e.message); }).then(() => { asking = null; });
    await asking;
  }
  if (!kept || now - kept.at > OLD) throw new Error('The wind can\'t be reached just now');
  return Object.assign({ now }, kept);
}
module.exports = { get, parts, LATS, LONS };
