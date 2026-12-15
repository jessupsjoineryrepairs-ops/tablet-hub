'use strict';
// Weather from your own weather station, through Weather Underground (Holman, Ecowitt,
// Ambient and most other stations can upload there). Needs the station ID and a
// Weather Underground API key (free for station owners: wunderground.com → My Profile → API Keys).

const EventEmitter = require('events');
const net = require('./net');
const store = require('./store');

const API = process.env.HUB_WU_API || 'https://api.weather.com';
const UNIT_KEY = { m: 'metric', e: 'imperial', h: 'uk_hybrid' };

function settings() {
  const db = store.load();
  db.weather = db.weather || { stationId: '', apiKey: '', units: 'm' };
  return db.weather;
}

// Weather Underground icon codes (0–47) grouped into a few pictures the dashboard draws.
function iconKind(code) {
  if (code == null) return null;
  if ([0, 1, 2, 3, 4, 37, 38, 47].indexOf(code) >= 0) return 'storm';
  if ([5, 6, 7, 8, 10, 13, 14, 15, 16, 17, 18, 25, 41, 42, 43, 46].indexOf(code) >= 0) return 'snow';
  if ([9, 11, 12, 35, 39, 40, 45].indexOf(code) >= 0) return 'rain';
  if ([19, 20, 21, 22].indexOf(code) >= 0) return 'fog';
  if ([23, 24].indexOf(code) >= 0) return 'wind';
  if ([26, 27, 28].indexOf(code) >= 0) return 'cloud';
  if ([29, 30, 33, 34, 44].indexOf(code) >= 0) return 'partly';
  if ([31, 32, 36].indexOf(code) >= 0) return 'clear';
  return 'cloud';
}

class Weather extends EventEmitter {
  constructor() {
    super();
    this.data = null;
    this.error = null;
    this.timer = null;
    this.lastForecast = 0;
    this.hist = []; this.histDay = ''; this.lastHist = 0; this.live = [];
  }

  // Today's readings for the detail charts: the station's own 5-minute history from Weather Underground
  // (fetched every 10 minutes), plus each live reading we take in between.
  historyView() {
    const last = this.hist.length ? this.hist[this.hist.length - 1].t : 0;
    return { day: this.histDay, points: this.hist.concat(this.live.filter((p) => p.t > last)) };
  }

  async fetchHistory(s, q) {
    const now = new Date();
    const day = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
    if (day !== this.histDay) { this.hist = []; this.live = []; this.histDay = day; this.lastHist = 0; }
    if (Date.now() - this.lastHist < 10 * 60000) return;
    this.lastHist = Date.now();
    try {
      const r = await net.request('GET', API + '/v2/pws/history/all?numericPrecision=decimal&stationId=' + encodeURIComponent(s.stationId) + '&date=' + day + q, { timeout: 15000 });
      if (r.status !== 200) return;
      const key = UNIT_KEY[s.units];
      this.hist = (JSON.parse(r.body).observations || []).map((o) => {
        const u = o[key] || {};
        return { t: Date.parse(o.obsTimeUtc), temp: u.tempAvg, wind: u.windspeedAvg, gust: u.windgustHigh, rain: u.precipTotal, rate: u.precipRate, hum: o.humidityAvg, press: u.pressureMax, dew: u.dewptAvg, uv: o.uvHigh, solar: o.solarRadiationHigh };
      }).filter((p) => p.t);
    } catch (e) { /* the charts still fill in from live readings */ }
  }

  publicSettings() {
    const s = settings();
    return { stationId: s.stationId, units: s.units, hasKey: !!s.apiKey };
  }

  configure(body) {
    const s = settings();
    if (typeof body.stationId === 'string') s.stationId = body.stationId.trim().toUpperCase();
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) s.apiKey = body.apiKey.trim();
    if (UNIT_KEY[body.units]) s.units = body.units;
    store.save();
    this.lastForecast = 0;
    return this.refresh();
  }

  view() { return { data: this.data, error: this.error, configured: !!(settings().stationId && settings().apiKey) }; }

  async refresh() {
    const s = settings();
    if (!s.stationId || !s.apiKey) { this.data = null; this.error = null; this.emit('change', this.view()); return; }
    try {
      const q = '&format=json&units=' + s.units + '&apiKey=' + encodeURIComponent(s.apiKey);
      const r = await net.request('GET', API + '/v2/pws/observations/current?numericPrecision=decimal&stationId=' + encodeURIComponent(s.stationId) + q, { timeout: 15000 });
      if (r.status === 401 || r.status === 403) throw new Error('Weather Underground didn\'t accept the API key. Copy it again from wunderground.com → My Profile → API Keys');
      if (r.status === 204) throw new Error('No readings for station ' + s.stationId + '. Check the station ID (it looks like IWELLI123) and that the station is online on wunderground.com');
      if (r.status !== 200) throw new Error('Weather Underground said ' + r.status);
      const o = JSON.parse(r.body).observations[0];
      const u = o[UNIT_KEY[s.units]] || {};
      const d = {
        station: o.neighborhood || o.stationID, at: o.obsTimeUtc,
        temp: u.temp, feelsLike: u.windChill != null && u.temp != null && u.windChill < u.temp ? u.windChill : u.heatIndex,
        humidity: o.humidity, dewPoint: u.dewpt, wind: u.windSpeed, gust: u.windGust, windDir: o.winddir,
        rainToday: u.precipTotal, rainRate: u.precipRate, pressure: u.pressure, uv: o.uv, solar: o.solarRadiation,
        units: { temp: s.units === 'e' ? '°F' : '°C', wind: s.units === 'm' ? 'km/h' : 'mph', rain: s.units === 'e' ? 'in' : 'mm' },
      };
      // Today's forecast (high/low, picture) every 30 minutes, from the station's location.
      if (Date.now() - this.lastForecast > 30 * 60000 && o.lat != null) {
        this.lastForecast = Date.now();
        try {
          const f = await net.request('GET', API + '/v3/wx/forecast/daily/5day?language=en-GB&geocode=' + o.lat + ',' + o.lon + q, { timeout: 15000 });
          if (f.status === 200) {
            const j = JSON.parse(f.body);
            const dp = (j.daypart && j.daypart[0]) || {};
            const day = dp.iconCode && dp.iconCode[0] != null ? 0 : 1; // after the afternoon, "today" is tonight
            this.forecast = {
              high: j.temperatureMax[0] != null ? j.temperatureMax[0] : null, low: j.temperatureMin[0],
              text: (dp.wxPhraseLong || [])[day] || '', icon: iconKind((dp.iconCode || [])[day]),
              rainChance: (dp.precipChance || [])[day], night: day === 1,
              days: (j.dayOfWeek || []).slice(0, 5).map((name, i) => ({
                name: name.slice(0, 3), high: j.temperatureMax[i], low: j.temperatureMin[i], icon: iconKind((dp.iconCode || [])[i * 2] != null ? dp.iconCode[i * 2] : dp.iconCode[i * 2 + 1]),
              })),
            };
          }
        } catch (e) { /* forecast is a nice-to-have */ }
      }
      d.forecast = this.forecast || null;
      const t = Date.parse(o.obsTimeUtc) || Date.now();
      if (!this.live.length || this.live[this.live.length - 1].t < t) {
        this.live.push({ t, temp: u.temp, wind: u.windSpeed, gust: u.windGust, rain: u.precipTotal, rate: u.precipRate, hum: o.humidity, press: u.pressure, dew: u.dewpt, uv: o.uv, solar: o.solarRadiation });
        if (this.live.length > 1500) this.live.shift();
      }
      await this.fetchHistory(s, q);
      this.data = d;
      this.error = null;
    } catch (e) {
      this.error = e.message;
    }
    this.emit('change', this.view());
  }

  start() {
    clearInterval(this.timer);
    this.refresh();
    this.timer = setInterval(() => this.refresh(), 70000); // Weather Underground allows 1,500 calls a day per key and the station only uploads about once a minute, so faster polling gains nothing the forecast is fetched separately, every 30 minutes;
  }
}

module.exports = { Weather, iconKind };
