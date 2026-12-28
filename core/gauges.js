'use strict';
// Is it really raining over there? The rain gauges of other people's weather stations in the towns round home, by the same Weather Underground key as the
// station here. "I get a notification like when it's in Matamata or at the Kaimais. It has to be accurate." (29 December 2026): the radar is new only once an hour.
// A key may ask 1,500 times a day and the station here takes some 500 of them (twice that with a second hub): this takes 300 at most, and only while there's rain about.

const net = require('./net');
const store = require('./store');

const API = process.env.HUB_WU_API || 'https://api.weather.com', DAY = 86400000, MOST = 300, NEAR = 9, EVERY = 9 * 60000;

class Gauges {
  constructor(key) { this.key = key; this.read = new Map(); this.day = ''; this.used = 0; this.off = 0; } // key(): the Weather Underground key, or ''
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
    all[town.name] = { at: now, list }; store.save(); return list;
  }
  // How hard it rains in a town now, in mm an hour; null when no station there says.
  async rain(town, now) {
    const had = this.read.get(town.name); if (had && now - had.at < EVERY) return had.rate; let rate = null;
    for (const id of (await this.stations(town, now)).slice(0, 2)) {
      const j = await this.ask('/v2/pws/observations/current?stationId=' + encodeURIComponent(id) + '&units=m&numericPrecision=decimal', now); if (!j) return had && now - had.at < 25 * 60000 ? had.rate : null;
      const o = (j.observations || [])[0], v = o && o.metric && o.metric.precipRate; if (typeof v === 'number' && v >= 0 && v < 300 && now - Date.parse(o.obsTimeUtc) < 20 * 60000) { rate = v; break; }
    }
    this.read.set(town.name, { at: now, rate }); return rate;
  }
  // For each of these towns -> [{ name, rate, ... }], those that say something.
  async look(towns, now) { const out = []; for (const t of towns) { let rate = null; try { rate = await this.rain(t, now); } catch (e) { /* no answer: it doesn't count */ } if (rate != null) out.push(Object.assign({}, t, { rate })); } return out; }
}
module.exports = { Gauges };
