'use strict';
// One answer out of everything the hub knows about the rain: is it coming, when, how hard, and how sure is that?
// "Can we source as much information from as many sources as we can and merge them, like a mega weather station, that I definitely know when rain's coming?" (2 January 2027)
//
// Each source counts for what it's good at. Now: the gauge at home, and else the stations near it. The next hour or two: the rain radar (core/radar.js) and Rainbow's look at
// the radar and satellites (core/rainbow.js). After that: seven weather services, each with a forecast of its own, by Open-Meteo (free, no key, https://open-meteo.com).
// Nothing is ever certain, so it gives a chance, and never more than MOST or less than LEAST of it.
//
// Where the numbers come from. MEASURED: what the seven forecasts are worth, and a gauge that says it rains now. Those forecasts were held against the weather sensor of the nearest
// airport, hour by hour: fitted on May 2024 to August 2025 and tried on September 2025 to March 2026 (4,699 hours, 425 of them with rain). Each service by itself and all of them together were tried, with and
// without NOAA's rain satellite. China's forecast and that satellite made it no better and were left out. Another seven of the same centres' ensembles would be the same forecast twice.
// GUESSED: what the radar and Rainbow are worth (TOLD below), since nobody keeps their old pictures. The gauge at home puts that right as it goes: see learn().

const EventEmitter = require('events');
const net = require('./net');
const store = require('./store');

const API = process.env.HUB_WX_BACKUP || (process.env.HUB_WU_API ? '' : 'https://api.open-meteo.com');
const MIN = 60000, HOUR = 60 * MIN, EVERY = 30 * MIN, OLD = 8 * HOUR; // how often the forecasts are asked for (48 questions a day of the 10,000 that are free), and until when an answer counts
const MOST = 0.95, LEAST = 0.02, LIKELY = 0.5, MAYBE = 0.25, SPAN = 24;
// The European one is the best there is for here, so it counts twice. An hour's rain of 0.1 mm is a good deal more than none, 5 mm hardly more than 3: hence amount().
const SERVICES = {
  ecmwf_ifs: { w: 2, name: 'Europe' }, ukmo_global_deterministic_10km: { w: 1, name: 'Britain' }, icon_global: { w: 1, name: 'Germany' }, gfs_global: { w: 1, name: 'America' },
  gem_global: { w: 1, name: 'Canada' }, meteofrance_arpege_world: { w: 1, name: 'France' }, jma_gsm: { w: 1, name: 'Japan' },
};
const NEWER = ['meteofrance_arpege_world', 'jma_gsm']; // (the other five the hub has asked for a while already: core/weather.js. When it won't say which one is wrong, it's one of these)
const amount = (mm) => Math.log1p(10 * Math.max(0, mm));
// The chance of rain in an hour, by what the forecasts have in it, in the hours beside it (they are often an hour out), and whether it rains now. For the hour that's on, the next three, and any later one.
// As log-odds: all + own * amount + beside * amount + wet.
const FIT = [{ all: -4.06, own: 0.92, beside: 0.8, wet: 1.53 }, { all: -3.6, own: 0.77, beside: 1.29, wet: 1.47 }, { all: -3.57, own: 0.85, beside: 1.33, wet: 0.93 }, { all: -3.56, own: 0.73, beside: 1.52, wet: 0.48 }];
const LATER = { all: -3.55, own: 0.76, beside: 1.57, wet: 0 }, USUAL = -2.1; // (an hour in nine has rain in it)
// How often each says a thing when it rains, and when it doesn't, in that hour: [rain, dry]. For the hour that's on, the next, and the one after. A guess to begin with, worth this many hours of looking:
const GUESS = [25, 150];
const TOLD = {
  radar: [{ coming: [0.55, 0.012], might: [0.15, 0.04], near: [0.15, 0.15], none: [0.15, 0.798] }, { coming: [0.35, 0.015], might: [0.15, 0.05], near: [0.25, 0.165], none: [0.25, 0.77] }],
  bow: [{ wet: [0.6, 0.06], trace: [0.15, 0.1], dry: [0.25, 0.84] }, { wet: [0.5, 0.07], trace: [0.15, 0.11], dry: [0.35, 0.82] }, { wet: [0.4, 0.08], trace: [0.15, 0.12], dry: [0.45, 0.8] }],
};
const SIGHT = [0.8, 0.9, 1]; // how much the forecasts still count in those hours, once the radar or Rainbow has something to say
const WET = 0.2, FADE = 0.985; // mm in the gauge that make it a wet hour; what an old score is worth a day later (half of it after a month and a half)

const five = (m) => Math.max(5, Math.round(m / 5) * 5), pct = (p) => Math.round(p * 20) * 5 || (p > 0 ? 2 : 0); // (to five percent: it isn't any surer than that)
const clock = (t) => { const d = new Date(t), h = d.getHours(), m = d.getMinutes(); return h % 12 === 0 && !m ? (h ? 'noon' : 'midnight') : (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? ' AM' : ' PM'); };
const day = (t, now) => (new Date(t).getDate() === new Date(now).getDate() ? '' : ' tomorrow');
const chance = (x) => 1 / (1 + Math.exp(-x)), held = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

class RainCast extends EventEmitter {
  // from: what the hub has already. place(): { lat, lon }; gauge(): mm an hour at home now, or null; caught(): [{ t, total }] of the last hour and a half;
  // near(): { wet, n } of the stations round here, or null; radar(): RainWatch.view(); bow(): Rainbow's minutes [{ t, mm }] and when they came { at, list }, or null
  constructor(from) { super(); this.from = Object.assign({ place: () => null, gauge: () => null, caught: () => null, near: () => null, radar: () => null, bow: () => null }, from); this.sky = null; this.askedAt = 0; this.gone = {}; this.last = null; this.error = null; }
  mem() { const s = store.load(), m = s.raincast = s.raincast || {}; m.open = m.open || []; m.told = m.told || {}; m.by = m.by || {}; m.days = m.days || []; return m; }

  // ---------- The seven forecasts ----------
  async ask(now) {
    const home = this.from.place(); if (!API || !home || home.lat == null || now - this.askedAt < EVERY - MIN) return; this.askedAt = now;
    const get = (names) => net.request('GET', API + '/v1/forecast?latitude=' + Number(home.lat).toFixed(2) + '&longitude=' + Number(home.lon).toFixed(2) + '&hourly=precipitation&forecast_days=3&timeformat=unixtime&timezone=GMT&models=' + names.join(','), { timeout: 15000 }); // (to a kilometre: it needn't know the house)
    try {
      let names = Object.keys(SERVICES).filter((k) => !(now - this.gone[k] < 24 * HOUR)), r = await get(names);
      // One of them goes by another name now, or has stopped: without that one, and tried again tomorrow.
      for (let i = 0; i < 2 && r.status === 400; i++) { let bad = names.filter((k) => String(r.body).includes(k)); if (!bad.length) bad = names.filter((k) => NEWER.includes(k)); if (!bad.length || bad.length === names.length) break; for (const k of bad) this.gone[k] = now; names = names.filter((k) => !bad.includes(k)); r = await get(names); }
      if (r.status !== 200) throw new Error('it said ' + r.status);
      const h = JSON.parse(r.body).hourly || {}, mm = {};
      for (const k of names) { const l = h['precipitation_' + k] || (names.length === 1 ? h.precipitation : null); if (l && l.some((v) => typeof v === 'number')) mm[k] = l.map((v) => (typeof v === 'number' && v >= 0 && v < 200 ? v : null)); }
      if (!Array.isArray(h.time) || !Object.keys(mm).length) throw new Error('nothing in it'); this.sky = { at: now, t: h.time.map((t) => t * 1000), mm }; this.error = null;
    } catch (e) { this.askedAt = now - (/429/.test(e.message) ? 0 : 20 * MIN); this.error = 'The forecasts can\'t be reached just now: ' + e.message; } // (again in ten minutes)
  }
  // What one of them has for the time between, in mm an hour; null when it has nothing for it. (Each number is the rain of the hour before its time.)
  rate(k, from, to) {
    const s = this.sky; if (!s || !s.mm[k]) return null; let mm = 0, d = 0;
    for (let i = Math.max(0, Math.floor((from - s.t[0]) / HOUR)); i < s.t.length && s.t[i] - HOUR < to; i++) { const o = Math.min(to, s.t[i]) - Math.max(from, s.t[i] - HOUR); if (o <= 0) continue; if (s.mm[k][i] == null) return null; mm += s.mm[k][i] * o; d += o; }
    return d >= (to - from) * 0.9 ? mm / d : null;
  }
  // How much each counts: one that keeps being wrong, by the gauge at home, counts for less and less, and one that is no use at all for next to nothing.
  weight(k) { const b = this.mem().by[k]; return SERVICES[k].w * (b && b.n >= 30 ? held(Math.exp(-3 * b.worse / Math.sqrt(b.n)), 0.05, 1.5) : 1); }
  // All of them together for a piece of time -> { own, beside: amounts, mm: when it rains, in the middle; yes: the share that has any } or null
  skyOf(from, to) {
    let n = 0, own = 0, before = 0, after = 0, yes = 0; const got = []; if (!this.sky) return null;
    for (const k of Object.keys(SERVICES)) { const r = this.rate(k, from, to); if (r == null) continue; const a = this.rate(k, from - HOUR, from), b = this.rate(k, to, to + HOUR), w = this.weight(k); n += w; own += w * amount(r); before += w * amount(a || 0); after += w * amount(b || 0); if (r >= 0.1) { got.push(r); yes += w; } }
    got.sort((a, b) => a - b); return n ? { own: own / n, beside: Math.max(before, after) / n, mm: got.length ? got[got.length >> 1] : 0, yes: yes / n } : null;
  }

  // ---------- The next hour or two ----------
  // What the radar says of a piece of time (minutes from now), in one word, or null when it says nothing about it.
  radarOf(a, b, now) {
    const l = this.from.radar(), left = l ? (l.picture || l.at) + 100 * MIN : 0; if (!l || now - l.at > 20 * MIN || left < now) return null; const c = l.coming || l.maybe, ago = (now - l.at) / MIN;
    if (c && !c.about) { const m = c.mins - ago; return m >= a - 15 && m < b + 10 ? (l.coming ? 'coming' : 'might') : b <= m ? 'none' : null; }
    if (l.wet || l.due) { const end = l.clear ? l.clear.mins - ago : null; return end != null && a >= end - 5 ? 'none' : end == null && a < 30 ? (l.wet ? 'coming' : 'might') : null; } // (due: drizzle the gauge doesn't feel)
    if (a >= 60 || (a >= 40 && now - (l.picture || l.at) > 45 * MIN)) return null; return (c && c.about) || l.near >= 0.05 ? 'near' : 'none'; // (it looks an hour and a half ahead, less from an old picture)
  }
  bowOf(a, b, now) {
    const l = this.from.bow(); if (!l || now - l.at > 36 * MIN) return null; const pts = l.list.filter((x) => x.t >= now + a * MIN && x.t < now + b * MIN); if (pts.length < (b - a) * 0.7) return null;
    let top = 0; for (let i = 0; i + 10 <= pts.length; i++) { let mm = 0; for (let k = i; k < i + 10; k++) mm += pts[k].mm; top = Math.max(top, mm / 10); } return top >= 0.2 ? 'wet' : top >= 0.05 ? 'trace' : 'dry'; // ten minutes of it, not one
  }
  // What a word of theirs is worth, in log-odds: how much more often it was said before rain than before none. By what was guessed and by what the gauge has seen since.
  worth(who, hour, said) {
    const g = (TOLD[who] || [])[hour]; if (!g || !g[said]) return 0; const c = (this.mem().told[who + hour]) || {}, side = (i) => { let all = GUESS[i]; for (const k of Object.keys(c)) all += c[k][i]; return (GUESS[i] * g[said][i] + ((c[said] || [0, 0])[i])) / all; };
    return Math.log(side(0) / side(1));
  }

  // ---------- Together ----------
  // Is it raining now? true, false, or null when neither the gauge nor the stations round here can say.
  wetNow() { const g = this.from.gauge(); if (g === true || g > 0) return true; const n = this.from.near(); if (g == null) return n && n.n ? !!n.wet : null; return false; }
  // The chance of rain between two times -> { p, mm, radar, bow, sky: what the forecasts alone say }
  look(from, to, now) {
    const a = (from - now) / MIN, b = (to - now) / MIN, hour = Math.floor((a + b) / 120), F = FIT[hour] || LATER, s = this.skyOf(from, to), wet = this.wetNow();
    let x = s ? F.all + F.own * s.own + F.beside * s.beside : USUAL; if (wet) x += F.wet; const out = { from, to, mm: s ? s.mm : 0, yes: s ? s.yes : 0, sky: s ? chance(x) : null, radar: null, bow: null };
    if (hour < 3) {
      const [r1, b1] = [['radar', this.radarOf(a, b, now)], ['bow', this.bowOf(a, b, now)]].map(([who, said]) => { out[who] = said; return said ? this.worth(who, hour, said) : null; });
      // Both go by much the same rain, so two of them that agree are less than twice as sure. And what the radar warns of (core/radar.js) has been held against Rainbow and the gauges on the way already.
      const told = out.radar === 'coming' || out.radar === 'might'; if (r1 != null || b1 != null) x = USUAL + SIGHT[hour] * (x - USUAL) + (r1 == null ? b1 : b1 == null ? r1 : told ? r1 + b1 / 4 : (r1 + b1) / Math.SQRT2);
      const r = this.from.radar(), lv = r && out.radar === 'coming' && r.coming ? [0.5, 1.5, 4, 15, 50][r.coming.level || 0] : 0; if (lv) out.mm = lv;
    }
    out.p = held(chance(x + (this.mem().shift || 0)), LEAST, MOST); return out;
  }
  // The rest of this hour (or with the next, when little of it is left), and then every hour.
  hours(now, n) {
    const l = []; let t = now, e = (Math.floor(now / HOUR) + 1) * HOUR; if (e - now < 25 * MIN) e += HOUR;
    while (l.length < (n || SPAN)) { l.push(this.look(t, e, now)); t = e; e += HOUR; } return l;
  }
  // The chance that it rains at any time in the next so many hours. Hours that follow each other go together, so it's the likeliest of them and a bit: see test/raincast.test.js for how that held up.
  within(l, n) { const p = l.slice(0, n).map((x) => x.p); if (!p.length) return 0; const top = Math.max(...p), none = p.reduce((a, q) => a * (1 - q), 1); return Math.min(MOST, top + (1 - none - top) * 0.35); }

  // ---------- Who was right ----------
  // Every half hour what each of them says is kept, until the gauge at home can tell. From that it learns what the radar and Rainbow are worth, which forecasts do well here, and whether it says rain too often.
  note(now, l) {
    const m = this.mem(); if (m.open.length && now - m.open[m.open.length - 1].at < 29 * MIN) return; if (this.from.gauge() == null) return;
    const list = [0, 1, 2].map((k) => { const s = this.look(now + k * HOUR, now + (k + 1) * HOUR, now), by = {}; for (const q of Object.keys(SERVICES)) { const r = this.rate(q, s.from, s.to); if (r != null) by[q] = Math.round(r * 100) / 100; } return { r: s.radar || undefined, b: s.bow || undefined, p: Math.round(s.p * 100) / 100, by: k ? by : undefined }; });
    m.open.push({ at: now, wet: this.wetNow() ? 1 : undefined, p3: Math.round(this.within(l || this.hours(now, 3), 3) * 100) / 100, h: list, rain: [] }); if (m.open.length > 12) m.open.splice(0, m.open.length - 12); store.save();
  }
  learn(now) {
    const m = this.mem(), pts = this.from.caught() || []; if (!pts.length) return; let done = false; this.today(m, now);
    for (const o of m.open) for (let k = o.rain.length; k < 3; k++) {
      const a = o.at + k * HOUR, b = a + HOUR; if (now < b + 4 * MIN) break; done = true;
      let i = pts.findIndex((p) => p.t > a) - 1; if (i < 0) i = 0; const j = pts.findIndex((p) => p.t >= b), z = pts[j < 0 ? pts.length - 1 : j];
      if (Math.abs(pts[i].t - a) > 12 * MIN || Math.abs(z.t - b) > 12 * MIN) { o.rain.push(null); continue; } // the gauge wasn't there
      let mm = 0; for (let q = i + 1; q < pts.length && pts[q].t <= z.t; q++) { const d = pts[q].total - pts[q - 1].total; mm += d >= 0 ? d : pts[q].total; }
      o.rain.push(mm >= WET ? 1 : mm > 0 ? null : 0); this.score(m, o, k, o.rain[k]);
    }
    for (const o of m.open) if (o.rain.length === 3 && !o.wet && !o.rain.includes(null)) { const d = this.today(m, now), came = o.rain.includes(1); d.n++; if (o.p3 >= LIKELY) { d.said++; if (came) d.right++; } if (came) { d.came++; if (o.p3 >= MAYBE) d.seen++; } }
    const left = m.open.filter((o) => o.rain.length < 3 && now - o.at < 6 * HOUR); if (left.length !== m.open.length) m.open = left; if (done) store.save();
  }
  today(m, now) { const d = Math.floor(now / (24 * HOUR)); let t = m.days[m.days.length - 1]; if (!t || t.d < d) { const gap = t ? Math.min(60, d - t.d) : 0; this.fade(m, Math.pow(FADE, gap)); m.days.push(t = { d, n: 0, said: 0, right: 0, came: 0, seen: 0 }); if (m.days.length > 60) m.days.shift(); } return t; }
  fade(m, f) { if (!(f < 1)) return; for (const t of Object.values(m.told)) for (const c of Object.values(t)) { c[0] *= f; c[1] *= f; } for (const b of Object.values(m.by)) { b.n *= f; b.worse *= f; } }
  score(m, o, k, rain) {
    if (rain == null) return; const s = o.h[k], i = rain ? 0 : 1;
    for (const [who, said] of [['radar', s.r], ['bow', s.b]]) if (said) { const t = m.told[who + k] = m.told[who + k] || {}, c = t[said] = t[said] || [0, 0]; c[i] += 0.5; } // (looked at every half hour, so each hour comes by twice)
    m.shift = held((m.shift || 0) + 0.004 * (rain - s.p), -0.8, 0.8); // too often or too seldom: a little each time
    if (!s.by) return; const err = {}; for (const q of Object.keys(s.by)) err[q] = Math.pow(chance(LATER.all + (LATER.own + LATER.beside) * amount(s.by[q])) - rain, 2); const l = Object.values(err).sort((x, y) => x - y); if (l.length < 4) return; const mid = l[l.length >> 1];
    for (const q of Object.keys(err)) { const b = m.by[q] = m.by[q] || { n: 0, worse: 0 }; b.n += 0.25; b.worse += 0.25 * held(err[q] - mid, -0.5, 1); } // (two looks at each hour, two hours ahead)
  }

  // ---------- In words ----------
  // One plain answer for the page and the tile: { state, title, text, short (for the tile: it only says "rain" outright when that's likely, and gives the number when it isn't), p3, p12, hours, sources, agree, record, at }. What the radar warns of comes first: that's the card on the home page, and the two never say something else.
  view(now) {
    now = now || Date.now(); const all = this.hours(now, SPAN), l = all.slice(0, 12), r = this.from.radar(), g = this.from.gauge(), fresh = r && now - r.at < 20 * MIN ? r : {}, c = fresh.coming && !fresh.coming.about ? fresh.coming : null;
    const sky = !!this.sky && now - this.sky.at < OLD, blind = !sky && !l.some((x) => x.radar || x.bow), wet = this.wetNow(), out = { at: now, state: 'unknown', title: 'Can\'t tell just now', text: 'Neither the radar nor the forecasts can be reached.', short: '', p3: null, p12: null, hours: [], sources: this.sources(now), record: this.record(now), error: this.error }; const of = out.sources.filter((x) => x.kind === 'sky' && x.wet != null); out.agree = { yes: of.filter((x) => x.wet).length, of: of.length };
    if (blind && !wet) return out; const p3 = this.within(all, 3), p12 = this.within(all, 12);
    Object.assign(out, { p3: pct(p3), p12: sky ? pct(p12) : null, hours: (sky ? all : all.slice(0, 2)).map((x) => ({ t: x.from, to: x.to, p: pct(x.p), mm: Math.round(x.mm * 10) / 10 })) }); const far = sky ? l : l.slice(0, 2);
    // From when: the hour before it has a good chance as well, since forecasts are often an hour out. The one to name is the one most of them have rain in.
    const from = (list) => { const i = list.findIndex((x) => x.p >= LIKELY), a = list[i], b = list[i + 1]; return a && b && a.radar !== 'coming' && a.radar !== 'might' && a.bow !== 'wet' && a.yes < 0.5 && b.yes >= 0.5 ? b : a; }, top = from(far), may = far.find((x) => x.p >= MAYBE), when = (x) => (x === l[0] ? 'within the hour' : 'from about ' + clock(x.from)), spell = (x) => { const i = all.indexOf(x); let j = i; while (all[j + 1] && all[j + 1].p >= MAYBE) j++; return { i, j, mm: Math.max(...all.slice(i, j + 1).map((q) => q.mm)), end: all[j + 1] ? all[j].to : null }; };
    const say = (o) => Object.assign(out, o), hard = (mm) => (mm >= 7 ? 'Heavy rain' : mm >= 2.5 ? 'Steady rain' : mm >= 0.5 ? 'Light rain' : 'Just a little'), sure = (p) => (p >= 0.8 ? 'Very likely' : p >= LIKELY ? 'Likely' : p >= MAYBE ? 'Possible' : 'Unlikely');
    if (wet) {
      const e = all.findIndex((x, i) => x.p < 0.35 && (!all[i + 1] || all[i + 1].p < 0.4)), cl = fresh.clear && fresh.wet ? fresh.clear.mins - (now - fresh.at) / MIN : null, spit = g === true || g == null ? fresh.spit : g < 1.2;
      say({ state: 'now', title: spit ? 'Spitting now' : 'Raining now', short: '', text: cl != null && cl > 0 && cl < 60 ? 'The radar has it clearing in about ' + five(cl) + ' minutes.' : !sky ? '' : e === 0 ? 'It shouldn\'t last: most have it dry within the hour.' : e > 0 ? 'Most likely over by about ' + clock(all[e].from) + '.' : 'On and off for the next 24 hours, by most forecasts.' });
      const back = e >= 0 && from(far.slice(e + 1)); if (back) out.text += ' More is likely from about ' + clock(back.from) + '.'; return out;
    }
    const km = c ? c.mins - (now - fresh.at) / MIN : null;
    if (c && km > -10 && km < 100) { const s = spell(l[km > (l[0].to - now) / MIN ? 1 : 0]); return say({ state: 'coming', title: (c.light ? 'Spitting' : ['Light rain', 'Rain', 'Moderate rain', 'Heavy rain', 'Intense rain'][c.level || 0]) + (km < 4 ? ' any minute' : ' in about ' + (km >= 55 ? 'an hour' : five(km) + ' minutes')), short: '', text: (c.gauge ? 'It\'s raining in ' + c.where + ' now and moving this way.' : 'The radar sees it on its way here.') + (s.end && s.j > s.i ? ' It may go on until about ' + clock(s.end) + '.' : '') }); }
    if (top) {
      const s = spell(top), before = may && may.from < top.from ? (may === l[0] ? ' It could start any time now.' : ' It could start from ' + clock(may.from) + '.') : '';
      return say({ state: 'likely', title: 'Rain likely ' + when(top), short: top === l[0] ? 'Rain likely soon' : 'Rain likely ' + clock(top.from), text: hard(s.mm) + (s.end ? ', over by about ' + clock(s.end) + '.' : ', and on and off for a good while.') + before });
    }
    if (may) { const s = spell(may), a = all.slice(s.i, s.j + 1).sort((x, y) => y.p - x.p)[0]; return say({ state: 'maybe', title: 'Might rain ' + (may === l[0] && s.j === 0 ? 'within the hour' : s.j > s.i && s.end ? 'between ' + (may === l[0] ? 'now' : clock(may.from)) + ' and ' + clock(s.end) : when(may)), short: pct(a.p) + '% rain ' + (a === l[0] ? 'now' : clock(a.from)), text: hard(s.mm) + ' if it comes. ' + (a.p < 0.45 ? 'More likely than not it stays dry.' : 'It could go either way.') }); }
    // Dry is only said for twelve hours: for that it was right eleven times out of twelve, for a whole day four out of five.
    const n = sky ? all.findIndex((x) => x.p >= MAYBE) : -1, hi = Math.max(...far.map((x) => x.p)), after = n > 0 ? clock(all[n].from) + day(all[n].from, now) : null, about = !fresh.aloft && (fresh.nearer >= 0.06 || fresh.near >= 0.12) ? ' There is rain about, but it should miss you.' : '';
    if (!sky) return say({ state: 'dry', title: 'Looks dry for the next hour or so', text: 'The forecasts can\'t be reached, so that\'s as far as the radar sees.' + about });
    return say({ state: 'dry', title: (hi >= 0.12 ? 'Probably dry' : 'Looks dry') + ' for the next 12 hours', short: about ? '' : hi >= 0.12 ? 'Probably dry' : 'Looks dry', text: (hi >= 0.12 ? 'A passing shower can\'t be ruled out.' : 'None of the sources has real rain for here.') + (after ? ' From about ' + after + ' it might rain.' : all.slice(12).every((x) => x.p < 0.12) ? ' The 12 hours after that look dry as well.' : '') + about });
  }
  // For "Dry for 3 h+" on the tile, and for Nova. soon: the chance that it rains in the next three hours by the forecasts and all; null without forecasts.
  soon(now) { now = now || Date.now(); return this.sky && now - this.sky.at < OLD ? this.within(this.hours(now, 3), 3) : null; }
  // The same by the forecasts alone, for the next hour or two: it holds back a "might rain" card that none of them has any rain for (core/radar.js).
  apart(now) { now = now || Date.now(); return this.sky && now - this.sky.at < OLD ? Math.max(...this.hours(now, 2).map((x) => (x.sky == null ? 1 : x.sky))) : null; }
  // -> { state, text }: an answer to "will it rain?"
  spoken(now) {
    const v = this.view(now), low = (s) => s.charAt(0).toLowerCase() + s.slice(1), n = v.p12 == null ? '' : ' All together that\'s a ' + v.p12 + ' percent chance in the next 12 hours.';
    const text = { unknown: '', now: 'Yes, it\'s ' + (/^Spitting/.test(v.title) ? 'spitting' : 'raining') + ' now. ' + v.text, coming: 'Yes: ' + low(v.title) + '. ' + v.text, likely: 'Probably, ' + v.title.replace(/^Rain likely /, '') + '. ' + v.text, maybe: 'It might, ' + v.title.replace(/^Might rain /, '') + '. ' + v.text, dry: (/^Looks/.test(v.title) ? 'I don\'t think so. It looks dry' : 'Probably not. It should stay dry') + v.title.replace(/^(Looks|Probably) dry/, '') + '. ' + v.text }[v.state];
    return { state: v.state, text: text.trim(), sure: v.state === 'unknown' ? '' : v.title + '. ' + v.text + n };
  }
  // What each of them says by itself, in plain words, how old that is, and whether it has rain within the next three hours.
  sources(now) {
    const out = [], g = this.from.gauge(), n = this.from.near(), r = this.from.radar(), b = this.from.bow(), add = (o) => out.push(o), ok = (t, old) => t && now - t < old * MIN, mins = (m) => (m < 4 ? 'any minute' : m < 55 ? 'in ' + five(m) + ' min' : 'in ' + (m < 90 ? 'an hour' : Math.round(m / 60) + ' hours'));
    add({ id: 'gauge', name: 'Your own gauge', kind: 'here', says: g == null ? 'Not answering' : g > 0 || g === true ? (g === true ? 'Wet now' : 'Wet now, ' + Math.round(g * 10) / 10 + ' mm an hour') : 'Dry now', wet: g == null ? null : !!g });
    if (n && n.n) add({ id: 'near', name: 'Stations near you', kind: 'here', says: n.wet ? (n.n > 1 ? 'Wet at ' + n.wet + ' of ' + n.n : 'Wet now') : 'Dry now', wet: !!n.wet, at: n.at });
    if (ok(r && r.at, 20)) { const c = r.coming || r.maybe; add({ id: 'radar', name: 'Rain radar', kind: 'radar', says: r.wet || r.due ? 'Rain over you' : c ? (c.about ? 'Rain about, might drift over' : (r.coming ? 'Rain here ' : 'Might get here ') + mins(c.mins - (now - r.at) / MIN)) : r.near >= 0.05 ? 'Rain about, missing you' : 'Nothing near', wet: !!(r.wet || r.due || c), at: r.picture || r.at }); } else add({ id: 'radar', name: 'Rain radar', kind: 'radar', says: 'No fresh picture', wet: null });
    if (ok(b && b.at, 36)) { let i = b.list.findIndex((x, k) => x.t >= now - MIN && b.list.slice(k, k + 10).reduce((t, q) => t + q.mm, 0) / 10 >= 0.1); while (i >= 0 && b.list[i].mm < 0.1) i++; const end = b.list.length ? (b.list[b.list.length - 1].t - now) / HOUR : 0; add({ id: 'bow', name: 'Rainbow', kind: 'radar', says: i < 0 ? 'Dry for ' + Math.max(1, Math.round(end)) + ' hours' : 'Rain ' + mins((b.list[i].t - now) / MIN), wet: i >= 0 && b.list[i].t < now + 3 * HOUR, at: b.at }); }
    const sky = this.sky && now - this.sky.at < OLD;
    for (const k of Object.keys(SERVICES)) {
      const name = SERVICES[k].name; let at = null, mm = 0, last = null, has = false; if (sky) for (let h = 0, t = now; h < 12; h++) { const e = (Math.floor(t / HOUR) + 1) * HOUR, v = this.rate(k, t, e); if (v != null) { has = true; if (v >= 0.1) { if (at == null) at = t; last = e; mm += v * (e - t) / HOUR; } } t = e; }
      if (!has) { add({ id: k, name, kind: 'sky', says: 'Not in today', wet: null }); continue; }
      const wet = at != null && at < now + 3 * HOUR, w = this.weight(k) / SERVICES[k].w; add({ id: k, name, kind: 'sky', says: at == null ? 'Dry for 12 hours' : (at <= now ? 'Rain now' : 'Rain from ' + clock(at)) + (mm >= 0.5 ? ', ' + (mm >= 10 ? Math.round(mm) : Math.round(mm * 10) / 10) + ' mm by ' + clock(last) : ', very little'), wet, at: this.sky.at, low: w < 0.3 || undefined });
    }
    return out;
  }
  // How it did, by the gauge at home: each half hour that was dry, and what it said of the three hours after it. Only once there's enough of it to mean something.
  record(now) { const d = Math.floor(now / (24 * HOUR)), t = { days: 0, said: 0, right: 0, came: 0, seen: 0 }; for (const x of this.mem().days) if (d - x.d <= 30) { t.days++; for (const k of ['said', 'right', 'came', 'seen']) t[k] += x[k]; } return { days: t.days, right: t.said >= 20 ? Math.round(100 * t.right / t.said) : null, seen: t.came >= 20 ? Math.round(100 * t.seen / t.came) : null }; }
  async check(now) { now = now || Date.now(); this.learn(now); await this.ask(now); const v = this.view(now); if (v.hours.length) this.note(now, this.hours(now, 3)); const k = JSON.stringify([v.title, v.text, v.short]); if (k !== this.told) { this.told = k; this.emit('change', v); } return v; }
  start() { const go = () => this.check().catch((e) => { this.error = e.message; }); clearInterval(this.timer); setTimeout(go, 12000).unref(); setTimeout(go, 60000).unref(); this.timer = setInterval(go, 5 * MIN); this.timer.unref(); }
}

module.exports = { RainCast, SERVICES, amount, FIT, LATER };
