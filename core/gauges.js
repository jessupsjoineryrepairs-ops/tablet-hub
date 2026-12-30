'use strict';
// Is it really raining over there? The rain gauges of other people's weather stations in the towns round home, by the same Weather Underground key as the
// station here. "I get a notification like when it's in Matamata or at the Kaimais. It has to be accurate." (29 December 2026): the radar is new only once an hour.
// A key may ask 1,500 times a day and the station here takes some 500 of them (twice that with a second hub): this takes 300 at most, and only while there's rain about.

const net = require('./net');
const store = require('./store');

const API = process.env.HUB_WU_API || 'https://api.weather.com', DAY = 86400000, MOST = 300, NEAR = 9, EVERY = 9 * 60000;

class Gauges {
  constructor(key) { this.key = key; this.read = new Map(); this.fell = new Map(); // fell: what each gauge had in all that day, look by look
    this.day = ''; this.used = 0; this.off = 0; } // key(): the Weather Underground key, or ''
  async ask(path, now) {
    const d = new Date(now).toDateString(); if (d !== this.day) { this.day = d; this.used = 0; } const k = this.key();
    if (!k || now < this.off || this.used >= MOST) return null; this.used++;
    const r = await net.request('GET', API + path + '&format=json&apiKey=' + encodeURIComponent(k), { timeout: 12000 });
    if (r.status === 401 || r.status === 403 || r.status === 429) { this.off = now + 3 * 3600000; return null; } // refused, or enough for today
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
    const had = this.read.get(town.name); if (had && now - had.at < EVERY) return had.rate; let rate = null;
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
  spare() { return !!this.key() && this.used < MOST - 120; } // the map may ask too, as long as enough is left for the warnings
  // Only of a gauge that has caught rain in the last two months: plenty of them are blocked or broken, and those would call every shower a false one.
  points(name) { const f = this.fell.get(name), w = ((store.load().rainGauges || {})[name] || {}).works || {}; return f && f.pts[f.pts.length - 1].t - w[f.id] < 60 * DAY ? f.pts.slice() : []; }
  // For each of these towns -> [{ name, rate, ... }], those that say something.
  async look(towns, now) { const out = []; for (const t of towns) { let rate = null; try { rate = await this.rain(t, now); } catch (e) { /* no answer: it doesn't count */ } if (rate != null) out.push(Object.assign({}, t, { rate, pts: this.points(t.name) })); } return out; }
}
module.exports = { Gauges };
