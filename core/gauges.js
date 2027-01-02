'use strict';
// Is it really raining over there? The rain gauges of other people's weather stations in the towns round home, by the same Weather Underground key as the
// station here. "I get a notification like when it's in Matamata or at the Kaimais. It has to be accurate." (29 December 2026): the radar is new only once an hour.
// A key may ask 1,500 times a day, and the station here needs most of that: this takes 450, and only 200 for a week after that was too much (core/wucalls.js keeps the count for both).
// And the stations round home (2 January 2027: "can you grab the information from their ones and bring it into mine so I have more accurate weather?"): all of what they measure, not only the rain. The station at home
// stays the truth for home. The others are there to check it, to fill in when it's silent, and to tell whether the rain on the radar gets down round here.

const net = require('./net');
const store = require('./store');
const calls = require('./wucalls');

const API = process.env.HUB_WU_API || 'https://api.weather.com', DAY = 86400000, NEAR = 9, EVERY = 9 * 60000;
const ROUND = 10, THREE = 3, FRESH = 25 * 60000; // the stations round home: within how many km, how many of them, how old a reading may be
// What can't be true of a place in New Zealand isn't a reading: [least, most], and how far off the middle of the others it may be (when there are three or more to tell).
const SANE = { temp: [-15, 45, 3.5], hum: [1, 100, 20], dew: [-25, 30, 4], press: [930, 1060, 6], wind: [0, 200], gust: [0, 250], rate: [0, 300], total: [0, 600] };
const middle = (l) => { const s = l.slice().sort((a, b) => a - b), n = s.length; return !n ? null : n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
// The readings of the stations round home -> what they say together, or null when there aren't two of them. own: what the one at home says ({ temp, hum, dew, press }), one more to compare with; it isn't counted in.
// A sensor in the sun, or a gauge with a sprinkler on it, stands out from the others and is left out. wet, dry: how many gauges caught something in the last half hour, and how many that are known to work had nothing for 40 minutes.
function together(list, own, now) {
  const l = (list || []).filter((s) => now - s.t < FRESH && now - s.t > -5 * 60000); if (l.length < 2) return null; const out = { n: l.length, km: Math.round(Math.max(...l.map((s) => s.km)) * 10) / 10, wet: 0, dry: 0 };
  for (const k of Object.keys(SANE)) {
    const [lo, hi, off] = SANE[k], ok = l.map((s) => s[k]).filter((v) => typeof v === 'number' && v >= lo && v <= hi), all = own && typeof own[k] === 'number' ? ok.concat(own[k]) : ok, mid = middle(all), good = off && all.length >= 3 ? ok.filter((v) => Math.abs(v - mid) <= off) : ok;
    if (good.length) out[k] = Math.round(middle(good) * 10) / 10;
  }
  const dir = l.filter((s) => typeof s.dir === 'number' && s.wind > 0), e = dir.reduce((a, s) => a + Math.sin(s.dir * Math.PI / 180), 0), n = dir.reduce((a, s) => a + Math.cos(s.dir * Math.PI / 180), 0); if (dir.length && Math.hypot(e, n) > 0.3 * dir.length) out.dir = (Math.round(Math.atan2(e, n) * 180 / Math.PI) + 360) % 360;
  for (const s of l) { const p = s.pts || [], z = p[p.length - 1], back = (m) => p.filter((x) => s.t - x.t >= m * 60000).pop(), half = back(25) || p[0], long = back(40); if (s.rate > 0 || (z && half && z.total > half.total)) out.wet++; else if (s.works && z && long && z.total === long.total) out.dry++; }
  if (out.wet === 1 && l.length >= 3 && out.dry >= 2) { const one = l.find((s) => s.rate > 0); if (one && one.rate > 15) out.wet = 0; } // a downpour in one and nothing in the others: a hose
  return out;
}

// How hard it rained at a gauge, every five minutes of the last two hours and a quarter: for the earlier pictures on the rain map. pts: [{ t, total }], oldest first, the total of that day so far: it starts again at midnight.
// By what fell in the ten minutes before (it pours), or else in the half hour before, as Weather.rainNow() does. -> [[t, mm an hour]], only where it rained; null when nothing is known of that time.
function paces(pts, now, apart) {
  const l = (pts || []).filter((p) => p.t <= now && now - p.t < 200 * 60000); if (l.length < 2) return null; let add = 0; const sum = l.map((p, i) => { if (i && p.total < l[i - 1].total - 0.001) add += l[i - 1].total; return { t: p.t, v: p.total + add }; }), out = [], MIN = 60000, gap = (apart || 12) * MIN;
  const at = (t) => { const i = sum.findIndex((p) => p.t >= t); if (i < 0) return null; if (!i) return sum[0].t - t < MIN ? sum[0].v : null; const a = sum[i - 1], b = sum[i]; return b.t - a.t > gap ? null : a.v + (b.v - a.v) * (t - a.t) / (b.t - a.t); };
  for (let t = Math.ceil((now - 135 * MIN) / (5 * MIN)) * 5 * MIN; t <= now; t += 5 * MIN) {
    const z = at(t), a = at(t - 10 * MIN), b = at(t - 30 * MIN); if (z == null || a == null) continue; const quick = (z - a) * 6, slow = b == null ? quick : (z - b) * 2, r = quick >= 4 ? Math.max(quick, slow) : slow; if (r >= 0.5) out.push([t, Math.round(r * 10) / 10]);
  }
  return out;
}

class Gauges {
  constructor(key) { this.key = key; this.read = new Map(); this.fell = new Map(); // fell: what each gauge had in all that day, look by look
    this.off = 0; } // key(): the Weather Underground key, or ''
  async ask(path, now) {
    const k = this.key(); if (!k || now < this.off || calls.spare(now) <= 0) return null; calls.count(true, now);
    const r = await net.request('GET', API + path + '&format=json&apiKey=' + encodeURIComponent(k), { timeout: 12000 });
    if (r.status === 429) { store.load().rainTight = now; store.save(); } if (r.status === 401 || r.status === 403 || r.status === 429) { this.off = now + 3 * 3600000; return null; } // refused, or enough for today
    return r.status === 200 ? JSON.parse(r.body) : {};
  }
  // The stations in a town, the nearest first: looked up once a month.
  async stations(town, now) {
    const s = store.load(), all = s.rainGauges = s.rainGauges || {}, had = all[town.name]; if (had && now - had.at < 30 * DAY) return had.list;
    const j = await this.ask('/v3/location/near?geocode=' + town.lat + ',' + town.lon + '&product=pws', now); if (!j) return had ? had.list : [];
    const l = j.location || {}, list = (l.stationId || []).map((id, i) => ({ id: String(id), km: (l.distanceKm || [])[i], ok: !(l.qcStatus && l.qcStatus[i] < 0) })).filter((x) => x.ok && x.km <= NEAR).sort((a, b) => a.km - b.km).slice(0, 4).map((x) => x.id);
    all[town.name] = { at: now, list, works: (had || {}).works }; store.save(); return list;
  }
  // How hard it rains in a town now, in mm an hour; null when no station there says.
  async rain(town, now) {
    const had = this.read.get(town.name); if (had && now - had.at < (town.km > 60 && !town.mins ? 2 * EVERY : EVERY)) return had.rate; let rate = null;
    for (const id of (await this.stations(town, now)).slice(0, 2)) {
      const j = await this.ask('/v2/pws/observations/current?stationId=' + encodeURIComponent(id) + '&units=m&numericPrecision=decimal', now); if (!j) return had && now - had.at < 25 * 60000 ? had.rate : null;
      const o = (j.observations || [])[0], v = o && o.metric && o.metric.precipRate; if (typeof v === 'number' && v >= 0 && v < 300 && now - Date.parse(o.obsTimeUtc) < 20 * 60000) { rate = v; this.note(town.name, id, Date.parse(o.obsTimeUtc), o.metric.precipTotal); break; }
    }
    this.read.set(town.name, { at: now, rate }); return rate;
  }
  // What a gauge has caught since midnight, kept for an hour and a half: a rate of 0 can still be drizzle, but an hour without a single tip can't be rain.
  note(name, id, t, total) {
    if (typeof total !== 'number' || !(total >= 0) || !t) return; let had = this.fell.get(name); if (!had || had.id !== id) this.fell.set(name, had = { id, pts: [] });
    if (total > 0) { const all = store.load().rainGauges, w = all && all[name] && (all[name].works = all[name].works || {}); if (w && !(t - w[id] < DAY)) { w[id] = t; store.save(); } }
    const last = had.pts[had.pts.length - 1]; if (last && t <= last.t) return; had.pts.push({ t, total }); while (t - had.pts[0].t > 90 * 60000) had.pts.shift();
  }
  // The stations round home, all but its own: looked up once a month. The place is asked for to about a kilometre.
  async round(home, own, now) {
    const s = store.load(), had = s.nearStations; if (had && now - had.at < 30 * DAY && had.own === own) return had.list;
    const j = await this.ask('/v3/location/near?geocode=' + Number(home.lat).toFixed(2) + ',' + Number(home.lon).toFixed(2) + '&product=pws', now); if (!j) return had ? had.list : [];
    const l = j.location || {}, list = (l.stationId || []).map((id, i) => ({ id: String(id), km: (l.distanceKm || [])[i], ok: !(l.qcStatus && l.qcStatus[i] < 0) })).filter((x) => x.ok && x.km <= ROUND && x.id !== own).sort((a, b) => a.km - b.km).slice(0, 8).map((x) => ({ id: x.id, km: x.km }));
    s.nearStations = { at: now, own, list }; store.save(); return list;
  }
  // What they measure now -> see together(). Asked every 40 minutes, every quarter of an hour while there is rain about (busy). One that gave no answer, or an old one, has a day off, and the next one gets its turn.
  async nearby(home, own, now, busy, mine) {
    if (!home || home.lat == null || !this.key()) return null; const all = this.near = this.near || new Map(), off = this.silent = this.silent || new Map();
    if (now - (this.nearAt || 0) >= (busy ? 14 : 39) * 60000) {
      this.nearAt = now; let n = 0;
      for (const x of await this.round(home, own, now)) {
        if (n >= THREE) break; if (now - (off.get(x.id) || 0) < DAY) continue; const j = await this.ask('/v2/pws/observations/current?stationId=' + encodeURIComponent(x.id) + '&units=m&numericPrecision=decimal', now); if (!j) break;
        const o = (j.observations || [])[0], m = o && o.metric, t = o ? Date.parse(o.obsTimeUtc) : 0; if (!m || o.qcStatus === -1 || !(now - t < FRESH)) { off.set(x.id, now); all.delete(x.id); continue; } n++;
        this.note('@' + x.id, x.id, t, m.precipTotal); const f = this.fell.get('@' + x.id), w = (store.load().nearWorks = store.load().nearWorks || {}); if (m.precipTotal > 0 && !(now - w[x.id] < DAY)) { w[x.id] = now; store.save(); }
        all.set(x.id, { id: x.id, km: x.km, t, temp: m.temp, hum: o.humidity, dew: m.dewpt, wind: m.windSpeed, gust: m.windGust, dir: o.winddir, press: m.pressure, rate: m.precipRate, total: m.precipTotal, works: now - w[x.id] < 60 * DAY, pts: f ? f.pts : [] });
      }
      const l = [...all.values()]; this.group = together(l, mine, now); if (this.group) this.group.at = now;
    }
    return this.beside(now);
  }
  // What they said the last time, as long as that isn't too long ago.
  beside(now) { return this.group && now - this.group.at < 45 * 60000 ? this.group : null; }
  spare() { return !!this.key() && calls.spare(Date.now()) > 120; } // the map may ask too, as long as enough is left for the warnings
  // Only of a gauge that has caught rain in the last two months: plenty of them are blocked or broken, and those would call every shower a false one.
  points(name) { const f = this.fell.get(name), w = ((store.load().rainGauges || {})[name] || {}).works || {}; return f && f.pts[f.pts.length - 1].t - w[f.id] < 60 * DAY ? f.pts.slice() : []; }
  // For each of these towns -> [{ name, rate, ... }], those that say something.
  async look(towns, now) { const out = []; for (const t of towns) { let rate = null; try { rate = await this.rain(t, now); } catch (e) { /* no answer: it doesn't count */ } if (rate != null) out.push(Object.assign({}, t, { rate, pts: this.points(t.name) })); } return out; }
}
module.exports = { Gauges, together, paces };
