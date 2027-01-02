'use strict';
// Weather from your own weather station, through Weather Underground (Holman, Ecowitt,
// Ambient and most other stations can upload there). Needs the station ID and a
// Weather Underground API key (free for station owners: wunderground.com → My Profile → API Keys).

const EventEmitter = require('events');
const net = require('./net');
const store = require('./store');
const calls = require('./wucalls');
const { Days, points, full, missing, keyOf, span, before } = require('./weatherdays');

const API = process.env.HUB_WU_API || 'https://api.weather.com';
const WU_UPLOAD = process.env.HUB_WU_UPLOAD || 'https://rtupdate.wunderground.com';
const BACKUP = process.env.HUB_WX_BACKUP || (process.env.HUB_WU_API ? '' : 'https://api.open-meteo.com'); // free, no key
const DAY = 86400000, KEY_DAYS = 180; // owners say a Weather Underground key lasts about six months; it sends no warning itself
const MIN = 60000, HOUR = 60 * MIN, ROW = 5 * MIN; // Weather Underground keeps one line for every five minutes, with the strongest gust in them
// Today's lines. Weather Underground has two ways to ask for a day, and the one by date is for days that are over: asked for today it goes on giving the answer it gave first. "Why does hub say
// strongest wind gust is 24", with 30.6 at the station (2 January 2027). So the one for the running day comes first, and the other is only tried when that one falls behind.
const TODAY = [() => '/v2/pws/observations/all/1day?', (day) => '/v2/pws/history/all?date=' + day + '&'], BEHIND = 25 * MIN;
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

// The same for the backup's codes (the World Meteorological Organization's list).
function wmoKind(c) {
  if (c == null) return null;
  return c === 0 ? 'clear' : c <= 2 ? 'partly' : c === 3 ? 'cloud' : c <= 48 ? 'fog' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : c >= 95 ? 'storm' : 'rain';
}
const WMO_TEXT = { clear: 'Clear', partly: 'Partly cloudy', cloud: 'Cloudy', fog: 'Fog', snow: 'Snow', storm: 'Thunderstorms', rain: 'Rain' };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The forecast pictures come from Open-Meteo (28 December 2026: Weather Underground showed rain all week when it wasn't going to be). Its own
// "weather of the day" is the worst thing that happens in it, so a day is read hour by hour instead: rain only when there is a fair bit of it.
// hours: [{ code, cloud (%), mm, chance (%) }]
function pictureOf(hours, part) {
  if (!hours.length) return null;
  const codes = hours.map((h) => wmoKind(h.code)), count = (k) => codes.filter((c) => c === k).length;
  const mm = hours.reduce((t, h) => t + (h.mm || 0), 0), wet = hours.filter((h) => h.mm >= 0.2).length;
  if (count('storm') >= 2) return 'storm';
  if (count('snow') >= 3) return 'snow';
  if (part ? mm >= 2.5 || (mm >= 0.8 && wet >= 2) : mm >= 5 || (mm >= 1.5 && wet >= 3)) return 'rain'; // (a part of a day is six hours: less of it counts)
  if (count('fog') * 2 > hours.length) return 'fog';
  const cloud = hours.reduce((t, h) => t + (h.cloud || 0), 0) / hours.length;
  return cloud < 30 ? 'clear' : cloud < 75 ? 'partly' : 'cloud';
}
// "Does she read like the most accurate weather?" (1 January 2027). Left to choose, Open-Meteo gives one forecast only here, and that one said 82% rain for an afternoon that the other four
// kept dry. So it is asked for five, each from another weather service, and they are put together: a picture is what most of them see, a chance the average of theirs. The European
// one is the best there is, so it counts twice.
const MODELS = { ecmwf_ifs: 2, ukmo_global_deterministic_10km: 1, icon_global: 1, gfs_global: 1, gem_global: 1 };
// Hour by hour: { t, temp, chance, cloud, gust, each: [what every one of them says, or null] }. An answer with one forecast in it does as well.
function together(h) {
  const names = Object.keys(MODELS).filter((m) => h['precipitation_' + m]), list = names.length ? names.map((m) => ({ w: MODELS[m], of: (k) => h[k + '_' + m] })) : [{ w: 1, of: (k) => h[k] }];
  return h.time.map((t, i) => {
    const get = (m, k) => { const v = (m.of(k) || [])[i]; return typeof v === 'number' ? v : null; };
    const mean = (k) => { let n = 0, d = 0; for (const m of list) { const v = get(m, k); if (v !== null) { n += v * m.w; d += m.w; } } return d ? n / d : null; };
    return { t, temp: mean('temperature_2m'), chance: Math.round(mean('precipitation_probability') || 0), cloud: mean('cloud_cover'), gust: mean('wind_gusts_10m'),
      each: list.map((m) => get(m, 'precipitation') === null ? null : { w: m.w, code: get(m, 'weather_code'), cloud: get(m, 'cloud_cover'), mm: get(m, 'precipitation') }) };
  });
}
const WET = { rain: 1, storm: 1, snow: 1 };
// How many of the five have rain in that hour, 0 to 1.
const soaked = (x) => { let n = 0, d = 0; for (const e of x.each) if (e) { d += e.w; if (e.mm >= 0.1) n += e.w; } return d ? Math.round(n / d * 100) / 100 : 0; };
// The picture of some of those hours: wet or dry first, then which. wet: how many percent of them have rain in it. part: see pictureOf.
function seen(hours, part) {
  const votes = {}; let wet = 0, all = 0;
  for (let k = 0; hours.length && k < hours[0].each.length; k++) {
    const own = hours.map((x) => x.each[k]).filter(Boolean), pic = pictureOf(own, part); if (!pic) continue;
    votes[pic] = (votes[pic] || 0) + own[0].w; all += own[0].w; if (WET[pic]) wet += own[0].w;
  }
  const is = all && wet * 2 >= all; return { icon: Object.keys(votes).filter((k) => !!WET[k] === !!is).sort((x, y) => votes[y] - votes[x])[0] || null, wet: all ? wet / all * 100 : 0 };
}
// Open-Meteo's hours ('2026-12-28T13:00', the place's own time) -> pictures by date (7am to 7pm), for what is left of today, and for the night ahead.
function pictures(h, now) {
  const all = together(h), hr = (x) => Number(x.t.slice(11, 13)), on = (d, from, to) => all.filter((x) => x.t.slice(0, 10) === d && hr(x) >= from && hr(x) < to);
  // (the chance of the likeliest hour, or how many of them see rain in it: that it rains at some time in a day is likelier than in any one hour of it)
  const one = (list) => { if (!list.length) return null; const s = seen(list); return { icon: s.icon, rainChance: Math.round(Math.max(s.wet, ...list.map((x) => x.chance)) / 5) * 5 }; };
  const days = {};
  for (const d of new Set(all.map((x) => x.t.slice(0, 10)))) {
    const day = one(on(d, 7, 19)); if (!day) continue;
    days[d] = Object.assign(day, { parts: [6, 12, 18].map((from) => seen(on(d, from, from + 6), true).icon) }); // morning (6 to 12), afternoon (12 to 6) and evening (6 to midnight), for the station page
  }
  const night = now ? one(all.filter((x) => x.t >= now.slice(0, 13)).slice(0, 13)) : null;
  const left = now ? one(on(now.slice(0, 10), Number(now.slice(11, 13)) + 1, 21)) : null; // this morning's rain is no longer a chance of rain (an hour's rain is that of the hour before it)
  return { days, night, left, hours: now ? all.filter((x) => x.t > now.slice(0, 13) + ':00').slice(0, 27).map((x) => ({ t: x.t, temp: x.temp, chance: x.chance, gust: x.gust, wet: soaked(x), storm: x.each.filter((e) => e && wmoKind(e.code) === 'storm').length })) : [] };
}
// The station's forecast with Open-Meteo's pictures on it: the temperatures stay the station's. sky.today / sky.evening: the place's date, and is it the evening.
function withPictures(f, sky) {
  if (!f || !sky) return f;
  const now = sky.evening ? sky.night : sky.left || sky.night || sky.days[sky.today];
  const byName = {};
  for (const d of Object.keys(sky.days).sort()) { if (d < sky.today) continue; const n = DOW[new Date(d + 'T12:00:00Z').getUTCDay()]; if (!byName[n]) byName[n] = sky.days[d]; }
  const out = Object.assign({}, f, { picturesFrom: 'Open-Meteo' });
  if (now) Object.assign(out, { icon: now.icon, text: WMO_TEXT[now.icon], rainChance: now.rainChance, night: sky.evening });
  out.days = (f.days || []).map((d) => byName[d.name] ? Object.assign({}, d, { icon: byName[d.name].icon, parts: byName[d.name].parts, rainChance: byName[d.name].rainChance }) : d);
  return out;
}

// Until three in the morning Weather Underground's forecast still begins with the day before (its own pages say so), and the last one asked for does anyway: "Today, Sun, Mon" on a Sunday (3 January 2027).
// So what is over goes, and today's high and low are those of today. Nothing is changed in what was asked for.
function fromToday(f, now) {
  const l = f && f.days, is = DOW[new Date(now || Date.now()).getDay()]; if (!l || l.length < 2 || l[0].name === is || l[1].name !== is) return f;
  const t = l[1]; return Object.assign({}, f, { days: l.slice(1), high: t.high, low: t.low }, f.picturesFrom ? {} : { text: t.text || '', icon: t.icon, rainChance: t.rainChance, night: false });
}

class Weather extends EventEmitter {
  constructor() {
    super();
    this.data = null;
    this.error = null;
    this.timer = null;
    this.lastForecast = 0;
    this.hist = []; this.histDay = ''; this.lastHist = 0; this.live = [];
    this.hourly = null; this.lastHourly = 0;
    this.console = new (require('./console').Console)(this, settings);
    this.local = null; this.localAt = 0; this.localEmit = 0; this.win = null; this.lastLocalPt = 0;
    // The last weather is kept through a restart, so the home page has it at once and nothing is asked for twice.
    const last = store.load().weatherLast;
    if (last && last.data && last.station === settings().stationId && last.units === settings().units && Date.now() - last.at < 12 * 3600000) {
      this.data = last.data; this.forecast = last.forecast || null; this.lastForecast = last.forecast ? last.forecastAt || 0 : 0;
    }
    // The readings so far today and the days before survive a hub restart (each update restarts it), also one just before or just after midnight. (weatherLive: where today's were until 3 January 2027.)
    this.days = new Days(); const of = this.gustOf(), sv = store.load().weatherLive, [yesterday] = before(1, Date.now());
    if (sv && /^\d{8}$/.test(sv.day) && Array.isArray(sv.points)) { this.days.add(sv.day, of, { own: sv.points }); if (sv.day !== this.dayKey()) this.days.write(sv.day); } delete store.load().weatherLive;
    this.days.add(yesterday, of, { gust: this.gustOn(yesterday) }); this.open(of);
  }

  // Today as far as it is known here.
  open(of) { const day = this.dayKey(), r = this.days.get(day, of); this.histDay = day; this.histOf = of; this.hist = r.lines.slice(); this.live = r.own.slice(); this.lastHist = 0; this.histMissed = false; }
  // Has a new day begun, or is it another station now? Then what there is of the day that ended is kept, and the new one begins with nothing. Before anything is read or written here, so that no reading
  // of yesterday counts for today, nor the other way round.
  turn() {
    const day = this.dayKey(), of = this.gustOf(); if (!this.histDay || (day === this.histDay && of === this.histOf)) return;
    const from = span(day)[0], w = this.win, next = day !== this.histDay && of === this.histOf; if (next && w) this.live.push({ t: from - 1000, wind: w.wind, gust: w.gust });
    this.win = null; this.keep(true); const asked = this.lastHist; this.open(of); if (next) this.lastHist = asked; this.days.tidy(Date.now());
    this.hourly = null; this.lastHourly = 0; this.skyAt = 0; this.newDay = next; // (those were the hours of yesterday, and its pictures)
  }
  // Today's readings to the disk, every five minutes, at midnight and when the hub stops.
  keep(now) {
    if (!this.histDay || (!now && Date.now() - (this.keptAt || 0) < 5 * MIN)) return; this.keptAt = Date.now();
    this.days.add(this.histDay, this.histOf, { lines: this.hist, own: this.live, gust: this.gustOn(this.histDay, this.histOf) }); this.days.write(this.histDay);
  }
  // A reading that was just taken. One from before midnight can come in after it.
  take(p) {
    this.turn(); const day = keyOf(p.t), last = this.live[this.live.length - 1];
    if (day !== this.histDay) { if (day < this.histDay && this.days.add(day, this.histOf, { own: [p] })) this.days.write(day); return; }
    if (last && last.t >= p.t) return; this.live.push(p); if (this.live.length > 1600) this.live.shift(); this.keep();
  }

  // Every question to Weather Underground is counted: the key may only ask so many a day (core/wucalls.js).
  ask(path) { calls.count(false); return net.request('GET', API + path, { timeout: 15000 }); }

  dayKey() { return keyOf(Date.now()); }

  // Today's readings for the detail charts: the station's own 5-minute history from Weather Underground
  // (how often: see pace()), plus each live reading we take in between.
  historyView() {
    this.turn(); const last = this.hist.length ? this.hist[this.hist.length - 1].t : 0;
    return { day: this.histDay, points: this.hist.concat(this.live.filter((p) => p.t > last)), hourly: this.hourly, histStatus: this.histStatus || null };
  }

  // A reading holds the gust of that moment only: one that blew between two questions is first seen in this history, in the line for its five minutes. So it is asked for
  // as soon as the next line should be there, and a little later each time it wasn't.
  histDue(now) {
    const every = this.pace(now).hist * MIN, last = this.lastLine(), since = now - this.lastHist;
    if (!last || this.histMissed || now - last > 2 * every + ROW) return since >= every - 10000;
    return since >= every - ROW / 2 && now >= last + every + (this.histWait || 30000);
  }
  lastLine() { return this.hist.length ? this.hist[this.hist.length - 1].t : 0; }
  // Since when today's lines are missing, or null when they are all there. After that moment only what was seen in passing is known: the day's strongest gust can have been stronger.
  missing() {
    const d = this.data, from = Math.max(new Date().setHours(0, 0, 0, 0), this.histDay === this.dayKey() ? this.lastLine() : 0);
    return d && this.lastHist && !d.backup && !this.localFresh() && Date.parse(d.at) - from > BEHIND ? from : null;
  }
  async fetchHistory(s, q, at) {
    this.turn(); const day = this.histDay, now = Date.now(); let from = span(day)[0];
    if (!this.histDue(now)) return;
    this.lastHist = now; const had = this.lastLine(), first = this.histFrom || 0;
    for (const k of [first, 1 - first]) {
      try {
        const r = await this.ask(TODAY[k](day) + 'numericPrecision=decimal&stationId=' + encodeURIComponent(s.stationId) + q); this.histStatus = r.status;
        this.turn(); from = span(this.histDay)[0]; // (midnight can have gone by meanwhile)
        const lines = new Map(this.hist.map((p) => [p.t, p])); if (r.status === 200) {
          const got = this.readings(r.body, UNIT_KEY[s.units]), [yesterday] = before(1, now); for (const p of got) if (p.t >= from) lines.set(p.t, p);
          if (got.some((p) => p.t < from) && this.days.add(yesterday, this.histOf, { lines: got })) this.days.write(yesterday); // (just after midnight: the last of yesterday)
        }
        this.hist = [...lines.values()].sort((a, b) => a.t - b.t);
      } catch (e) { /* the charts still fill in from live readings */ }
      if (!(at - Math.max(from, this.lastLine()) > BEHIND)) { this.histFrom = k; break; }
      if (now - (this.otherAt || 0) < 30 * MIN) break; this.otherAt = now; // (the other way is a question too)
    }
    this.histMissed = !!had && day === this.histDay && this.lastLine() <= had; if (this.histMissed) this.histWait = Math.min(4 * MIN, (this.histWait || 30000) + 30000);
  }

  // How hard it really rains at home, in mm an hour: by what fell in the last half hour (or 10 minutes, when it pours). A gauge tips a quarter of a millimetre at a time,
  // and its own "rate" jumps up at every tip: in drizzle that said "it's raining" (29 December 2026). null when there are no fresh readings.
  rainNow(now) {
    const d = this.data, s = settings(), mm = s.units === 'e' ? 25.4 : 1; now = now || Date.now(); if (!d || d.backup || !(now - Date.parse(d.at) < 30 * 60000)) return null;
    const pts = this.historyView().points.filter((p) => typeof p.rain === 'number' && now - p.t < 60 * 60000 && p.t <= now), last = pts[pts.length - 1];
    const fell = (min) => { const p = pts.filter((x) => last.t - x.t >= min * 60000).pop(); return p ? Math.max(0, last.rain - p.rain) * mm * 60 / ((last.t - p.t) / 60000) : null; };
    const slow = last && now - last.t < 30 * 60000 ? fell(30) || (fell(30) == null ? fell(20) : 0) : null, quick = slow == null ? null : fell(10);
    if (slow == null) return typeof d.rainRate !== 'number' ? null : d.rainRate * mm >= 5 ? d.rainRate * mm : Math.min(0.9, d.rainRate * mm); // just started: only a big number says something
    return quick >= 4 ? Math.max(quick, slow) : slow;
  }
  // What the gauge at home has caught in all, in mm, over the last hour and a half: [{ t, total }], or null.
  rainCaught(now) {
    const d = this.data, mm = settings().units === 'e' ? 25.4 : 1; now = now || Date.now(); if (!d || d.backup || !(now - Date.parse(d.at) < 30 * 60000)) return null;
    return this.historyView().points.filter((p) => typeof p.rain === 'number' && now - p.t < 90 * 60000 && p.t <= now).map((p) => ({ t: p.t, total: p.rain * mm }));
  }
  // Has it stopped at home? The gauge tips at a steady pace while it rains: when the next tip is long overdue, it's over. Only when it had a pace (three tips in this spell);
  // drizzle too fine for that says nothing. -> { at: the last tip, since: minutes ago } or null. "It has stopped raining here", and the card still said spitting (29 December 2026).
  rainStopped(now) {
    const d = this.data; now = now || Date.now(); if (!d || d.backup || !(now - Date.parse(d.at) < 20 * 60000)) return null;
    const pts = this.historyView().points.filter((p) => typeof p.rain === 'number' && now - p.t < 12 * 3600000 && p.t <= now), last = pts[pts.length - 1], tips = []; if (!last || now - last.t > 20 * 60000) return null;
    for (let i = 1; i < pts.length; i++) if (pts[i].rain > pts[i - 1].rain) tips.push(pts[i].t);
    const gaps = []; for (let i = tips.length - 1; i > 0 && gaps.length < 3 && tips[i] - tips[i - 1] < 45 * 60000; i--) gaps.push((tips[i] - tips[i - 1]) / 60000);
    if (gaps.length < 2) return null; const at = tips[tips.length - 1], since = (last.t - at) / 60000;
    return since >= Math.min(45, Math.max(15, 2 * Math.max(...gaps))) ? { at, since: Math.round(since) } : null;
  }
  readings(body, key) {
    return (JSON.parse(body).observations || []).map((o) => {
      const u = o[key] || {};
      return { t: Date.parse(o.obsTimeUtc), temp: u.tempAvg, wind: u.windspeedAvg, gust: u.windgustHigh, rain: u.precipTotal, rate: u.precipRate, hum: o.humidityAvg, press: u.pressureMax, dew: u.dewptAvg, uv: o.uvHigh, solar: o.solarRadiationHigh };
    }).filter((p) => p.t);
  }

  // Asks Weather Underground for a finished day (YYYYMMDD) -> a promise while it is being asked, or null. Until its answer reaches the end of that day: after half an hour, an hour, two, four and then every
  // eight hours, for two days. What the hub has seen itself is enough at first: just after midnight the answer is an old one or half a day (on 3 January 2027 the whole of it was there at a quarter to one).
  // With no answer at all, one day at a time is tried, after 2 minutes, 4, 8 and so on up to half an hour. Every question counts for the key.
  askDay(day, now) {
    const s = settings(), of = this.gustOf(), r = this.days.get(day, of), [from, to] = span(day); if (r.asking) return r.asking;
    if (r.whole || !s.stationId || !s.apiKey || now < to || now < r.next || now < (this.pastWait || 0) || (this.pastFails && this.pastProbe) || this.tooMany || this.refusals >= 3) return null;
    if (now < to + 40 * MIN && full(r, from, to)) return null;
    const probe = this.pastProbe = !!this.pastFails, q = '&numericPrecision=decimal&stationId=' + encodeURIComponent(s.stationId) + '&units=' + s.units + '&apiKey=' + encodeURIComponent(s.apiKey);
    return r.asking = (async () => {
      try {
        const a = await this.ask('/v2/pws/history/all?format=json&date=' + day + q);
        if (this.gustOf() !== of) return; // (another station was filled in meanwhile)
        if (a.status !== 200 && a.status !== 204) throw new Error('Weather Underground said ' + a.status);
        const lines = a.status === 200 ? this.readings(a.body, UNIT_KEY[s.units]) : [], last = Math.max(0, ...lines.filter((p) => p.t < to).map((p) => p.t)); this.pastFails = 0; r.tries++;
        r.next = now + 30 * MIN * 2 ** Math.min(r.tries - 1, 4); this.days.add(day, of, { lines });
        r.whole = last >= to - 11 * MIN || (now > to + 2 * HOUR && last >= to - HOUR) || (r.tries >= 2 && full(r, from, to)) || (now > to + 2 * DAY && r.tries >= 3); this.days.write(day); // (the last: the station was off, there is no more)
        if (missing(r, from, to).gap) await this.askWeek(s, of, q, now).catch(() => {});
      } catch (e) { this.pastFails = (this.pastFails || 0) + 1; this.pastWait = Date.now() + Math.min(30, 2 ** this.pastFails) * MIN; } finally { r.asking = null; if (probe) this.pastProbe = false; }
    })();
  }
  // A day with a piece missing: Weather Underground's list of the last seven days, a line for each hour. One question for all of them, every two hours at most.
  async askWeek(s, of, q, now) {
    if (now - (this.weekAt || 0) < 2 * HOUR) return; this.weekAt = now;
    const a = await this.ask('/v2/pws/observations/hourly/7day?format=json' + q); if (a.status !== 200 || this.gustOf() !== of) return; const hours = this.readings(a.body, UNIT_KEY[s.units]);
    for (const day of before(6, now)) if (missing(this.days.get(day, of), ...span(day)).gap && this.days.add(day, of, { hours })) this.days.write(day);
  }
  // By itself, also when nobody looks at the page: a day that isn't all there yet, the newest first, one in a quarter of an hour. Never when the questions of the day are nearly used up.
  lookBack(now) {
    if (now - (this.lookedAt || 0) < 15 * MIN || calls.room(now) < 5) return;
    const of = this.gustOf(); for (const day of before(6, now)) { const r = this.days.get(day, of); if (!r.whole && !r.asking && now >= Math.max(r.next, span(day)[1] + 40 * MIN)) { this.lookedAt = now; this.askDay(day, now); return; } }
  }
  // How far a finished day is. asking: an answer is on its way; whole: there is no more to come; gap, share: see missing(); part: a piece of it is still to come, so it may not pass for all of that day.
  pastState(day) { const r = this.days.get(day, this.gustOf()), m = missing(r, ...span(day)); return { day, asking: !!r.asking, whole: r.whole, part: !!m.gap && !r.whole, gap: m.gap, share: m.share }; }
  // One finished day's readings: what is here at once, and only when that is nothing is the answer waited for.
  async pastDay(day) {
    this.turn(); const now = Date.now(), here = () => points(this.days.get(day, this.gustOf())), ask = this.askDay(day, now); let l = here(); if (!l.length && ask) { await ask; l = here(); }
    return l;
  }
  // The same for the page, which asks again while there is more to come.
  async pastView(day) { const l = await this.pastDay(day); return Object.assign(this.pastState(day), { points: l }); }

  // The six days before today, newest first, each with its highest and lowest readings and when they happened. Never waits long: the page asks again while there is more to come.
  async pastDays() {
    this.turn(); const now = Date.now(), days = before(6, now), of = this.gustOf(), asks = days.map((day) => this.askDay(day, now)).filter((a, i) => a && !points(this.days.get(days[i], of)).length);
    if (asks.length) { let t; await Promise.race([Promise.all(asks), new Promise((ok) => { t = setTimeout(ok, 1500); })]); clearTimeout(t); }
    return { today: keyOf(now), days: days.map((day) => {
      const out = Object.assign(this.pastState(day), { top: {}, low: {} });
      for (const p of points(this.days.get(day, of))) for (const k of Object.keys(p)) {
        if (k === 't' || typeof p[k] !== 'number') continue;
        if (!out.top[k] || p[k] > out.top[k].v) out.top[k] = { v: p[k], t: p.t };
        if (!out.low[k] || p[k] < out.low[k].v) out.low[k] = { v: p[k], t: p.t };
      }
      return out;
    }) };
  }

  // The pictures for the forecast, every half hour. Without an answer, the last ones are kept for a few hours, then the station's own are shown.
  async pictures(lat, lon, s) {
    if (!BACKUP || lat == null) return null;
    const key = Number(lat).toFixed(2) + ',' + Number(lon).toFixed(2) + s.units;
    if (this.sky && this.sky.key !== key) { this.sky = null; this.skyAt = 0; }
    if (Date.now() - (this.skyAt || 0) >= 30 * 60000) {
      this.skyAt = Date.now();
      try {
        const ask = (more) => net.request('GET', BACKUP + '/v1/forecast?latitude=' + Number(lat).toFixed(2) + '&longitude=' + Number(lon).toFixed(2) +
          '&current=is_day&hourly=weather_code,cloud_cover,precipitation,precipitation_probability,temperature_2m,wind_gusts_10m&forecast_days=6&timezone=auto' + (s.units === 'e' ? '&temperature_unit=fahrenheit' : '') + (s.units === 'm' ? '' : '&wind_speed_unit=mph') + more, { timeout: 15000 });
        let r = await ask('&models=' + Object.keys(MODELS).join(',')); if (r.status !== 200) r = await ask(''); // (one of them goes by another name now: its own choice will do)
        if (r.status !== 200) throw new Error('it said ' + r.status);
        const j = JSON.parse(r.body), c = j.current;
        this.sky = Object.assign({ key, at: Date.now(), from: c.time, today: c.time.slice(0, 10), evening: !c.is_day && Number(c.time.slice(11, 13)) >= 12 }, pictures(j.hourly, c.time));
      } catch (e) { console.warn('[weather] no forecast pictures just now: ' + e.message); }
    }
    return this.sky && Date.now() - this.sky.at < 6 * 3600000 ? this.sky : null;
  }

  // How many of the weather services have rain here in the next three hours: 0 to 1, or null. For "dry for hours" on the home page (core/radar.js).
  stormSoon(now) { const k = this.sky, t = now || Date.now(); if (!k || t - k.at > 6 * 3600000) return 0; const from = Date.parse(k.from + 'Z') + t - k.at; return Math.max(0, ...(k.hours || []).filter((h) => { const u = Date.parse(h.t + 'Z'); return u > from - 3600000 && u < from + 4 * 3600000; }).map((h) => h.storm || 0)); } // how many of the services have thunder here in the next hours (core/lightning.js)
  wetSoon(now) { const k = this.sky, t = now || Date.now(); if (!k || t - k.at > 6 * 3600000) return null; const from = Date.parse(k.from + 'Z') + t - k.at, l = (k.hours || []).filter((h) => { const u = Date.parse(h.t + 'Z'); return u > from && u - 3600000 < from + 3 * 3600000; }); return l.length ? Math.max(...l.map((h) => h.wet || 0)) : null; } // (an hour's rain is that of the hour before it)
  // Today's hourly forecast, so the detail view can show the forecast peak alongside what the station recorded.
  async fetchHourly(o, q, s) {
    if (o.lat == null || Date.now() - this.lastHourly < 60 * MIN) return;
    this.lastHourly = Date.now();
    try {
      const r = await this.ask('/v3/wx/forecast/hourly/2day?language=en-GB&format=json&geocode=' + o.lat + ',' + o.lon + '&units=' + s.units + '&apiKey=' + encodeURIComponent(s.apiKey));
      if (r.status !== 200) return;
      const j = JSON.parse(r.body), today = new Date().getDate(), out = [];
      (j.validTimeUtc || []).forEach((ts, i) => {
        if (new Date(ts * 1000).getDate() !== today) return;
        out.push({ t: ts * 1000, temp: j.temperature[i], wind: j.windSpeed[i], gust: j.windGust ? j.windGust[i] : null });
      });
      this.hourly = out;
    } catch (e) { /* nice-to-have */ }
  }

  fromLocal(s) {
    return { station: s.stationId, at: new Date().toISOString(), units: { temp: s.units === 'e' ? '°F' : '°C', wind: s.units === 'm' ? 'km/h' : 'mph', rain: s.units === 'e' ? 'in' : 'mm' }, forecast: this.forecast ? Object.assign({}, fromToday(this.forecast)) : null };
  }

  // Live readings pushed by the console itself (Ecowitt / Wunderground custom-server upload), as often as it sends them.
  localFresh() { return this.local && Date.now() - this.localAt < 3 * 60000; }

  ingestLocal(q) {
    const s = settings(), metric = s.units !== 'e';
    const num = (k) => { const v = q.get(k); if (v == null || v === '') return null; const n = Number(v); return isFinite(n) ? n : null; };
    const first = (...ks) => { for (const k of ks) { const v = num(k); if (v != null) return v; } return null; };
    const r1 = (v) => v == null ? null : Math.round(v * 10) / 10;
    const wind = first('windspeedmph'), gust = first('windgustmph');
    const tf = first('tempf'), baro = first('baromrelin', 'baromin', 'baromabsin'), rain = first('dailyrainin', 'rainin'), rate = first('rainratein', 'rainratein');
    const fl = first('feelslikef'), dew = first('dewptf');
    const L = {
      wind: wind == null ? null : r1(s.units === 'm' ? wind * 1.609344 : wind), gust: gust == null ? null : r1(s.units === 'm' ? gust * 1.609344 : gust),
      windDir: first('winddir'), temp: tf == null ? null : r1(metric ? (tf - 32) / 1.8 : tf), humidity: first('humidity'),
      feelsLike: fl == null ? null : r1(metric ? (fl - 32) / 1.8 : fl), dewPoint: dew == null ? null : r1(metric ? (dew - 32) / 1.8 : dew),
      pressure: baro == null ? null : r1(metric ? baro * 33.8639 : baro), rainToday: rain == null ? null : r1(metric ? rain * 25.4 : rain),
      rainRate: rate == null ? null : r1(metric ? rate * 25.4 : rate), uv: first('uv', 'UV'), solar: first('solarradiation'),
    };
    if (L.temp == null && L.wind == null) return false;
    this.turn(); this.local = L; this.localAt = Date.now();
    const record = this.keepGust(L.gust, this.localAt);
    if (record && Date.now() - (this.savedAt || 0) > MIN) { this.savedAt = Date.now(); store.save(); }
    // Largest gust and wind since the last stored point, so a short gust is never lost between points.
    const w = this.win || (this.win = { wind: null, gust: null });
    if (L.wind != null && (w.wind == null || L.wind > w.wind)) w.wind = L.wind;
    if (L.gust != null && (w.gust == null || L.gust > w.gust)) w.gust = L.gust;
    if (Date.now() - this.lastLocalPt >= 60000) {
      this.lastLocalPt = Date.now();
      const pt = { t: Date.now(), temp: L.temp, wind: w.wind != null ? w.wind : L.wind, gust: w.gust != null ? w.gust : L.gust, rain: L.rainToday, rate: L.rainRate, hum: L.humidity, press: L.pressure, dew: L.dewPoint, uv: L.uv, solar: L.solar };
      this.take(pt); this.win = null;
    }
    if (!this.data && s.stationId && s.apiKey) this.data = this.fromLocal(s); // Weather Underground hasn't answered yet: the console's own readings will do
    if (this.data) {
      this.applyLocal(this.data);
      if (record || Date.now() - this.localEmit >= 900) { this.localEmit = Date.now(); this.emit('change', this.view()); }
    }
    return true;
  }

  // The console sent this reading itself (its "Web server URL" is the hub). Weather Underground would hear nothing any more, so it is
  // passed on word for word, one at a time, and only for the station that is set up here. `path` is what the console asked for.
  pushed(path, q) {
    const now = Date.now(), p = this.push || (this.push = { at: 0, every: null, sentAt: 0, error: '' });
    if (p.at && now - p.at < 10 * 60000) p.every = Math.round((now - p.at) / 1000);
    p.at = now;
    const id = String(settings().stationId || '').trim().toUpperCase();
    const from = String(q.get('ID') || '').toUpperCase(); p.other = !!from && from !== id; // (a console that can send to two places sends here under another name, and to Weather Underground itself)
    if (!id || from !== id || !q.get('PASSWORD') || this.passing) return;
    this.passing = true;
    net.request('GET', WU_UPLOAD + '/weatherstation/updateweatherstation.php' + (path.indexOf('?') >= 0 ? path.slice(path.indexOf('?')) : ''), { timeout: 10000 })
      .then((r) => { if (r.status !== 200) throw new Error('it said ' + r.status); p.sentAt = Date.now(); p.error = ''; })
      .catch((e) => { p.error = String(e.message || e).replace(/PASSWORD=[^&\s]*/gi, 'PASSWORD=…'); })
      .then(() => { this.passing = false; });
  }

  applyLocal(d) {
    if (!this.localFresh()) return d;
    const L = this.local;
    for (const k of Object.keys(L)) if (L[k] != null) d[k] = L[k];
    d.at = new Date(this.localAt).toISOString(); d.live = true;
    return d;
  }

  // rtl_433 (a USB radio dongle listening to the outdoor sensor) sends one JSON line per sensor message by UDP syslog:
  //   rtl_433 -F syslog:<hub address>:1514
  startRadio() {
    if (this.radio) return;
    try {
      const sock = require('dgram').createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', () => { try { sock.close(); } catch (e) {} this.radio = null; });
      sock.on('message', (msg) => {
        const m = /\{.*\}/s.exec(msg.toString());
        if (!m) return;
        let j; try { j = JSON.parse(m[0]); } catch (e) { return; }
        const q = new URLSearchParams(), put = (k, v) => { if (typeof v === 'number' && isFinite(v)) q.set(k, String(v)); };
        const kmh = (a, b) => typeof j[a] === 'number' ? j[a] / 1.609344 : typeof j[b] === 'number' ? j[b] * 2.23694 : null;
        put('windspeedmph', kmh('wind_avg_km_h', 'wind_avg_m_s')); put('windgustmph', kmh('wind_max_km_h', 'wind_max_m_s'));
        put('winddir', j.wind_dir_deg); put('humidity', j.humidity);
        if (typeof j.temperature_C === 'number') put('tempf', j.temperature_C * 1.8 + 32);
        if (typeof j.uv_index === 'number') put('uv', j.uv_index);
        if (typeof j.light_lux === 'number') put('solarradiation', j.light_lux / 126.7);
        if (q.has('windspeedmph') || q.has('tempf')) { this.radioAt = Date.now(); this.ingestLocal(q); }
      });
      sock.bind(Number(process.env.HUB_RADIO_PORT || 1514), () => { this.radio = sock; });
    } catch (e) { /* optional */ }
  }

  publicSettings() {
    const s = settings();
    return { stationId: s.stationId, units: s.units, hasKey: !!s.apiKey, consoleIp: s.consoleIp === undefined ? '192.168.7.97' : s.consoleIp, consoleStatus: this.console.status, push: this.push ? { ago: Math.round((Date.now() - this.push.at) / 1000), every: this.push.every, passedOn: !!this.push.sentAt && !this.push.error && !this.push.other, other: !!this.push.other, error: this.push.error } : null };
  }

  configure(body) {
    const s = settings();
    if (typeof body.stationId === 'string') s.stationId = body.stationId.trim().toUpperCase();
    const key = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (key && key !== s.apiKey) { s.apiKey = key; s.keyAt = Date.now(); }
    if (UNIT_KEY[body.units]) s.units = body.units;
    if (typeof body.consoleIp === 'string') { s.consoleIp = body.consoleIp.trim(); this.console.mode = null; this.console.fails = 0; }
    store.save();
    this.lastForecast = 0;
    return this.refresh();
  }

  // The station can't be read (its key stopped working, it's offline): the weather for its area from Open-Meteo, a free service without a
  // key, so the home page always has some. The console's own readings still come first. Goes away by itself once the station answers.
  async backup(s) {
    const pl = store.load().weatherPlace, d0 = this.data, last = store.load().weatherLast;
    if (!BACKUP || !pl || pl.station !== s.stationId) return;
    // A short hiccup. The console's own readings keep `at` fresh, so what counts is when Weather Underground last answered.
    if (d0 && !d0.backup && Date.now() - (d0.live ? (last && last.station === s.stationId && last.at) || 0 : Date.parse(d0.at)) < 20 * 60000) return;
    if (Date.now() - (this.backupAt || 0) < 10 * 60000) return;
    this.backupAt = Date.now();
    try {
      const us = s.units === 'e';
      const r = await net.request('GET', BACKUP + '/v1/forecast?latitude=' + Number(pl.lat).toFixed(2) + '&longitude=' + Number(pl.lon).toFixed(2) +
        '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day&hourly=precipitation' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=5&timezone=auto' +
        (us ? '&temperature_unit=fahrenheit&precipitation_unit=inch' : '') + (s.units === 'm' ? '' : '&wind_speed_unit=mph'), { timeout: 15000 });
      if (r.status !== 200) throw new Error('it said ' + r.status);
      const j = JSON.parse(r.body), c = j.current, y = j.daily, h = j.hourly || {}, kind = wmoKind(c.weather_code);
      if (typeof c.temperature_2m !== 'number') throw new Error('no temperature');
      // The stations round home measure it: better than a forecast for the area (2 January 2027). null when they can't be asked either.
      const nb = this.beside ? this.beside(Date.now()) : null, deg = (v) => (us ? v * 1.8 + 32 : v), kmh = (v) => Math.round((s.units === 'm' ? v : v / 1.609344) * 10) / 10; if (nb && nb.temp != null) {
        const t = Math.round(deg(nb.temp) * 10) / 10; c.apparent_temperature += t - c.temperature_2m; c.apparent_temperature = Math.round(c.apparent_temperature * 10) / 10; c.temperature_2m = t; if (nb.hum != null) c.relative_humidity_2m = Math.round(nb.hum); if (nb.wind != null) c.wind_speed_10m = kmh(nb.wind); if (nb.gust != null) c.wind_gusts_10m = kmh(nb.gust); if (nb.dir != null) c.wind_direction_10m = nb.dir;
      }
      const rain = nb && nb.total != null ? (us ? nb.total / 25.4 : nb.total) : (h.time || []).reduce((t, x, i) => (x.slice(0, 10) === c.time.slice(0, 10) && x <= c.time ? t + (h.precipitation[i] || 0) : t), 0);
      this.forecast = {
        high: y.temperature_2m_max[0], low: y.temperature_2m_min[0], text: WMO_TEXT[kind] || '', icon: kind, rainChance: y.precipitation_probability_max[0], night: !c.is_day,
        days: y.time.map((t, i) => ({ name: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(t + 'T12:00:00Z').getUTCDay()], high: y.temperature_2m_max[i], low: y.temperature_2m_min[i], icon: wmoKind(y.weather_code[i]) })),
      };
      this.lastForecast = 0; // the station's own forecast again as soon as it answers
      this.data = this.applyLocal(Object.assign(this.fromLocal(s), {
        backup: true, round: nb && nb.temp != null ? nb.n : undefined, lat: pl.lat, lon: pl.lon, temp: c.temperature_2m, feelsLike: c.apparent_temperature, humidity: c.relative_humidity_2m,
        wind: c.wind_speed_10m, gust: c.wind_gusts_10m, windDir: c.wind_direction_10m, rainToday: Math.round(rain * 100) / 100,
      }));
    } catch (e) { console.warn('[weather] the backup did not answer either: ' + e.message); }
  }

  // The strongest gust since midnight and when it was, { v, t }: the station's own history, the readings since, the one just in, and the strongest the hub has ever seen itself today.
  // That last one is kept through a restart: a gust that the console sent here can be missing from Weather Underground's history.
  topGust() {
    const from = new Date().setHours(0, 0, 0, 0), d = this.data, k = store.load().gustToday; let top = null;
    const see = (v, t) => { if (typeof v === 'number' && !(t < from) && (!top || v > top.v)) top = { v, t: t || Date.now() }; };
    if (k && k.from === from && k.of === this.gustOf()) see(k.v, k.t);
    for (const p of this.hist) see(p.gust, p.t);
    for (const p of this.live) see(p.gust, p.t);
    if (d) see(d.gust, d.at ? Date.parse(d.at) : undefined);
    return top;
  }
  gustOf() { const s = settings(); return s.stationId + ' ' + s.units; }
  // The strongest the hub has seen itself, if that is of this day (and of that station).
  gustOn(day, of) { const k = store.load().gustToday; return k && k.from === span(day)[0] && k.of === (of || this.gustOf()) ? { v: k.v, t: k.t } : null; }
  // A reading of the station here (never one of the area): true when it is the strongest gust today.
  keepGust(v, t) {
    const from = new Date().setHours(0, 0, 0, 0), db = store.load(), k = db.gustToday, of = this.gustOf();
    if (typeof v !== 'number' || t < from || (k && k.from === from && k.of === of && k.v >= v)) return false;
    db.gustToday = { from, of, v, t }; return true;
  }

  // The key: 'bad' once it has been refused three times running (one refusal can be a hiccup), 'soon' for the three weeks around the day it
  // is likely to run out, so a new one can be made before the station goes quiet.
  keyState() {
    const s = settings(), age = s.keyAt ? (Date.now() - s.keyAt) / DAY : 0;
    return !s.apiKey ? '' : this.refusals >= 3 ? 'bad' : age > KEY_DAYS - 14 && age < KEY_DAYS + 7 ? 'soon' : '';
  }

  // What this station says, for the stations round it to be held against, in °C and hPa; nothing when it's silent.
  mine(now) { const d = this.data, s = settings(), e = s.units === 'e', c = (v) => (typeof v === 'number' ? (e ? (v - 32) / 1.8 : v) : undefined), id = s.stationId; return !d || d.backup || !((now || Date.now()) - Date.parse(d.at) < 30 * 60000) ? { id } : { id, temp: c(d.temp), hum: d.humidity, dew: c(d.dewPoint), press: e ? undefined : d.pressure, total: typeof d.rainToday === 'number' ? d.rainToday * (e ? 25.4 : 1) : undefined }; }
  view() { const g = this.topGust() || { v: null, t: null }; return { key: this.keyState(), data: this.data && Object.assign({}, this.data, { forecast: fromToday(this.data.forecast), gustTop: g.v, gustTopAt: g.t, missing: this.missing(), every: Math.max(1, Math.round(this.pace().gap / 60)) }), error: this.error, configured: !!(settings().stationId && settings().apiKey) }; }

  // For Nova: the next 24 hours as they are forecast, and how old the station's readings are when they are old.
  ahead(now) {
    now = now || Date.now(); const d = this.data, old = d && d.at ? Math.round((now - Date.parse(d.at)) / 60000) : 0, sky = this.sky && now - this.sky.at < 3 * 3600000 ? this.sky : null, r = (v) => (v == null ? undefined : Math.round(v));
    const here = sky ? new Date(Date.parse(sky.from + 'Z') + now - sky.at).toISOString() : '', hours = sky ? sky.hours.filter((x) => x.t > here.slice(0, 13) + ':00').slice(0, 24).map((x) => { const h = Number(x.t.slice(11, 13)); return { at: (x.t.slice(0, 10) === here.slice(0, 10) ? '' : 'tomorrow ') + (h % 12 || 12) + (h < 12 ? ' am' : ' pm'), temp: r(x.temp), rain_percent: x.chance, gusts: r(x.gust) }; }) : [];
    return { old: old > 20 && !(d && d.backup) ? old : 0, backup: !!(d && d.backup), hours };
  }

  async refresh() {
    const s = settings(); this.turn();
    if (!s.stationId || !s.apiKey) { this.data = null; this.error = null; this.emit('change', this.view()); return; }
    this.askedAt = Date.now();
    if (!s.keyAt) { s.keyAt = Date.now(); store.save(); } // saved before the hub kept count
    try {
      const q = '&format=json&units=' + s.units + '&apiKey=' + encodeURIComponent(s.apiKey);
      const r = await this.ask('/v2/pws/observations/current?numericPrecision=decimal&stationId=' + encodeURIComponent(s.stationId) + q);
      this.refused = r.status === 401 || r.status === 403;
      this.refusals = this.refused ? (this.refusals || 0) + 1 : 0;
      if (this.refused) throw new Error('Weather Underground didn\'t accept the API key. Make a new one at wunderground.com/member/api-keys and paste it here');
      this.tooMany = r.status === 429; if (this.tooMany) { store.load().rainTight = Date.now(); store.save(); } // (less from now on, for a week)
      if (r.status === 429) throw new Error('Weather Underground has had its 1,500 questions for today. It starts again by itself');
      if (r.status === 204) throw new Error('No readings for station ' + s.stationId + '. Check the station ID (it looks like IWELLI123) and that the station is online on wunderground.com');
      if (r.status !== 200) throw new Error('Weather Underground said ' + r.status);
      const o = JSON.parse(r.body).observations[0];
      const u = o[UNIT_KEY[s.units]] || {};
      const d = {
        station: o.neighborhood || o.stationID, at: o.obsTimeUtc, lat: o.lat, lon: o.lon,
        temp: u.temp, feelsLike: u.windChill != null && u.temp != null && u.windChill < u.temp ? u.windChill : u.heatIndex,
        humidity: o.humidity, dewPoint: u.dewpt, wind: u.windSpeed, gust: u.windGust, windDir: o.winddir,
        rainToday: u.precipTotal, rainRate: u.precipRate, pressure: u.pressure, uv: o.uv, solar: o.solarRadiation,
        units: { temp: s.units === 'e' ? '°F' : '°C', wind: s.units === 'm' ? 'km/h' : 'mph', rain: s.units === 'e' ? 'in' : 'mm' },
      };
      // Today's forecast (high and low; the pictures are Open-Meteo's) every hour, from the station's location.
      if (Date.now() - this.lastForecast > 60 * MIN && o.lat != null) {
        this.lastForecast = Date.now();
        try {
          const f = await this.ask('/v3/wx/forecast/daily/5day?language=en-GB&geocode=' + o.lat + ',' + o.lon + q);
          if (f.status === 200) {
            const j = JSON.parse(f.body);
            const dp = (j.daypart && j.daypart[0]) || {};
            const day = dp.iconCode && dp.iconCode[0] != null ? 0 : 1; // after the afternoon, "today" is tonight
            this.forecast = {
              high: j.temperatureMax[0] != null ? j.temperatureMax[0] : null, low: j.temperatureMin[0],
              text: (dp.wxPhraseLong || [])[day] || '', icon: iconKind((dp.iconCode || [])[day]),
              rainChance: (dp.precipChance || [])[day], night: day === 1,
              days: (j.dayOfWeek || []).slice(0, 5).map((name, i) => ({
                name: name.slice(0, 3), high: j.temperatureMax[i], low: j.temperatureMin[i], icon: iconKind((dp.iconCode || [])[i * 2] != null ? dp.iconCode[i * 2] : (dp.iconCode || [])[i * 2 + 1]),
                text: (dp.wxPhraseLong || [])[i * 2] || '', rainChance: (dp.precipChance || [])[i * 2],
              })),
            };
          }
        } catch (e) { /* forecast is a nice-to-have */ }
      }
      d.forecast = this.forecast ? Object.assign({}, fromToday(this.forecast)) : null;
      const t = Date.parse(o.obsTimeUtc) || Date.now();
      this.same = t === this.obsAt ? (this.same || 0) + 1 : 0; this.obsAt = t; // the station has sent nothing since: no hurry
      if (!this.localFresh()) this.take({ t, temp: u.temp, wind: u.windSpeed, gust: u.windGust, rain: u.precipTotal, rate: u.precipRate, hum: o.humidity, press: u.pressure, dew: u.dewpt, uv: o.uv, solar: o.solarRadiation });
      await this.fetchHourly(o, q, s);
      await this.fetchHistory(s, q, t);
      // Weather Underground leaves today's forecast high empty once the day is under way, so fall back to
      // the highest temperature the station recorded (and the hourly forecast) so the home page never shows a dash.
      {
        const temps = this.historyView().points.map((p) => p.temp).filter((v) => typeof v === 'number');
        if (typeof d.temp === 'number') temps.push(d.temp);
        const f = d.forecast || (d.forecast = {});
        const hi = temps.concat((this.hourly || []).map((p) => p.temp).filter((v) => typeof v === 'number'));
        if (f.high == null && hi.length) f.high = Math.max.apply(null, hi);
        else if (f.high != null && temps.length) f.high = Math.max(f.high, Math.max.apply(null, temps));
        if (f.low == null && temps.length) f.low = Math.min.apply(null, temps);
      }
      d.forecast = withPictures(d.forecast, await this.pictures(o.lat, o.lon, s));
      this.applyLocal(d);
      this.data = d;
      { const g = this.topGust(); if (g) this.keepGust(g.v, g.t); }
      this.error = null;
      if (o.lat != null) store.load().weatherPlace = { station: s.stationId, lat: o.lat, lon: o.lon }; // for the backup, should the key stop working
      store.load().weatherLast = { at: Date.now(), station: s.stationId, units: s.units, data: d, forecast: this.forecast || null, forecastAt: this.lastForecast };
      if (Date.now() - (this.savedAt || 0) > 150000) { this.savedAt = Date.now(); store.save(); } // (not at every reading when it's windy)
    } catch (e) {
      this.error = e.message;
      await this.backup(s);
    }
    this.emit('change', this.view());
  }

  // How often to ask: { gap: seconds between two readings, hist: minutes between two histories }. "I just had a top gust of 30.4. When does that update on my hub? Can you make it as quick as
  // possible without using all my usage?" (2 January 2027). Once a minute while it blows nearly as hard as it has today, for that is when a new top gust comes; least often when it's calm and no rain
  // is about (the rain cards go by this gauge too). When it has been windy for so long that the questions of the day wouldn't last, the readings come slower first and the history, which misses no
  // gust, last. With the console sending here itself, next to nothing has to be asked.
  pace(now) {
    now = now || Date.now(); const d = this.data, k = settings().units === 'm' ? 1 : 1.609344;
    if (this.refusals >= 3) return { gap: 900, hist: 15 };
    if (this.tooMany || this.localFresh()) return { gap: 600, hist: 30 };
    let gap = 180, hist = 10;
    if (d && !d.backup && !this.error) {
      let gust = Date.parse(d.at) > now - 20 * MIN ? d.gust || 0 : 0; for (const l of [this.hist, this.live]) for (let i = l.length - 1; i >= 0 && l[i].t > now - 20 * MIN; i--) gust = Math.max(gust, l[i].gust || 0);
      if (gust * k >= 12) { if (gust >= 0.6 * (this.topGust() || { v: 0 }).v) { gap = 60; hist = 5; } } else if (!(d.rainRate > 0) && !(this.wetSoon(now) > 0)) gap = 300;
      if (this.same) gap = Math.max(gap, Math.min(180, gap * (1 + this.same)));
    }
    const can = calls.room(now) - 2, left = can - 90 / hist; // an hour. The forecasts take two; a history comes with a reading, half of which would have been asked for anyway
    if (3600 / gap <= left) return { gap, hist };
    if (left >= 12) return { gap: Math.round(3600 / left), hist };
    gap = Math.round(Math.max(gap, 300, Math.min(600, 7200 / Math.max(can, 1)))); return { gap, hist: gap / 60, both: true }; // the two together, each time a new line is there
  }
  // Every quarter of a minute: is it time for a reading, or is the next line of the history there?
  tick() {
    this.turn(); const now = Date.now(); if (this.newDay) { this.newDay = false; return this.refresh(); } this.lookBack(now); const ago = now - (this.askedAt || 0) + 7000, p = this.pace(now), line = ago >= MIN && this.data && !this.error && !this.refusals && this.histDue(now);
    if (line || ago >= p.gap * (p.both ? 1500 : 1000)) return this.refresh();
  }

  start() {
    clearInterval(this.timer);
    this.refresh();
    this.console.start();
    this.startRadio();
    this.timer = setInterval(() => this.tick(), 15000);
    process.once('exit', () => this.keep(true)); // (an update restarts the hub)
  }
}

module.exports = { Weather, iconKind, pictureOf, pictures, withPictures };
