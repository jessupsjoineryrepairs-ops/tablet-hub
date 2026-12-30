'use strict';
// A second look at the rain, by Rainbow.ai: how hard it rains at home minute by minute, for the next four hours (https://doc.rainbow.ai). It mixes radar and satellite and says it's new every
// ten minutes, where the free radar is new once an hour. Whether it has live radar for New Zealand nobody says, so it's on trial: it may back up what our own radar half sees, and keep a
// "might drizzle" quiet, but it never takes back a warning, and never gives one by itself. What it said is held against the gauge at home, to see what it's worth (Settings → More → Connections).
// Only with a key of the person's own (free: 10,000 questions a month). The key stays in the hub's own data and is never sent to a screen.

const net = require('./net');
const store = require('./store');

const API = process.env.HUB_RAINBOW || (process.env.HUB_WU_API ? '' : 'https://api.rainbow.ai'), MIN = 60000;
const EVERY = 10 * MIN, MOST = 8000, OLD = 25 * MIN; // every ten minutes is some 4,500 a month; how old an answer may be
const WET = 0.15, DRY = 0.05, TIP = 0.2; // mm in half an hour: from when it said rain, up to when it said dry (in between it doesn't count), and what the gauge must have caught

class Rainbow {
  constructor(caught) { this.caught = caught || (() => null); this.last = null; this.triedAt = 0; this.wait = 0; this.error = null; this.bad = false; } // caught(): the gauge at home, [{ t, total }] in mm
  mem() { const s = store.load(); return (s.rainbow = s.rainbow || { key: '' }); }
  // For Settings. Never the key itself.
  view() {
    const m = this.mem(), a = this.last; return { on: !!m.key, used: m.month === month(Date.now()) ? m.used || 0 : 0, most: MOST, error: m.key ? this.error : null, bad: !!m.key && this.bad, at: a ? a.at : null, says: this.says(), score: m.score || null, since: m.since || null, wrong: (m.wrong || []).slice(-12) };
  }
  // A new key, tried at once; or '' to take it away. -> the view
  async configure(key, home, now) {
    const m = this.mem(); key = String(key == null ? '' : key).trim(); if (key && !/^[\x21-\x7e]{8,200}$/.test(key)) throw new Error('That doesn\'t look like a key. Copy it again, without spaces.');
    if (key !== m.key) { m.key = key; m.score = null; m.wrong = []; m.since = null; m.open = []; } this.last = null; this.error = null; this.bad = false; this.wait = this.triedAt = 0; store.save();
    if (key) { if (!home) this.error = 'The hub doesn\'t know where home is yet: connect the weather station first.'; else await this.look(home, now); } return this.view();
  }
  // -> { at, mins: until it rains at home (0: now), or null; dry: hardly a drop in the next hour; list } or null when it can't say. Never throws, and never holds up the radar for long.
  async look(home, now) {
    const m = this.mem(); now = now || Date.now(); if (!API || !m.key || !home) return null;
    if (now >= this.wait && now - this.triedAt >= EVERY - 30000) { if (!this.busy) this.busy = this.ask(m, home, now).finally(() => { this.busy = null; }); await this.busy; }
    return this.now(now);
  }
  async ask(m, home, now) {
    const mo = month(now); if (m.month !== mo) { m.month = mo; m.used = 0; } if (m.used >= MOST) { this.error = 'Enough asked for this month. It goes on by itself next month.'; return; }
    this.triedAt = now; m.used = (m.used || 0) + 1; store.save(); const key = m.key;
    try {
      const r = await net.request('GET', API + '/nowcast/v1/precip-global/' + Number(home.lon).toFixed(2) + '/' + Number(home.lat).toFixed(2), { timeout: 10000, headers: { 'Ocp-Apim-Subscription-Key': key } }); if (key !== m.key) return; // (to about a kilometre: it needn't know the house)
      if (r.status === 401 || r.status === 403) { this.bad = true; this.wait = now + 6 * 3600000; throw new Error('Rainbow doesn\'t accept this key. Copy it again from API Keys on their site, and check that the Free plan is switched on.'); }
      if (r.status === 429) { this.wait = now + 6 * 3600000; throw new Error('Rainbow\'s free questions are used up for now. The hub goes on with its own radar and tries again later.'); }
      if (r.status === 404) { this.wait = now + 3600000; throw new Error('Rainbow has nothing for this place just now.'); }
      if (r.status !== 200) throw new Error('Rainbow answered ' + r.status + '. The hub tries again by itself.');
      let j = null; try { j = JSON.parse(r.body); } catch (e) { /* not an answer */ }
      const list = ((j && j.forecast) || []).map((x) => ({ t: stamp(x.timestampBegin), mm: x.precipRate })).filter((x) => x.t && typeof x.mm === 'number' && x.mm >= 0 && x.mm < 500).sort((a, b) => a.t - b.t);
      if (list.length < 30 || list[list.length - 1].t < now + 20 * MIN) throw new Error('Rainbow gave an answer the hub can\'t read. It tries again by itself.');
      this.last = { at: now, list }; this.error = null; this.bad = false; if (!m.since) m.since = now;
    } catch (e) { if (key === m.key) this.error = /^(Rainbow)/.test(e.message) ? e.message : 'Rainbow can\'t be reached just now. The hub tries again by itself.'; }
  }
  now(now) {
    const a = this.last; if (!a || now - a.at > OLD) return null; const l = a.list.filter((x) => x.t > now - MIN), out = { at: a.at, mins: null, dry: false }; if (l.length < 30) return null;
    // Rain is ten minutes of it, not one minute.
    for (let i = 0; i + 10 <= l.length && out.mins == null; i++) { let mm = 0; for (let k = i; k < i + 10; k++) mm += l[k].mm; if (mm / 10 >= 0.2) out.mins = Math.max(0, Math.round((l[i].t - now) / MIN)); }
    out.dry = fell(a.list, now, now + 60 * MIN) < DRY; return out;
  }
  // One short line for the map, or ''.
  says(now) {
    now = now || Date.now(); const n = this.now(now); if (!n) return ''; const m = n.mins;
    return m == null ? 'no rain here for hours' : m < 3 ? 'raining here now' : m <= 90 ? 'rain here in about ' + (m < 10 ? m : Math.round(m / 5) * 5) + ' min' : 'dry here for ' + Math.floor(m / 60) + ' h or more';
  }
  // What it said for a quarter to three quarters of an hour from now, and what the hub said (rain, or not): kept until the gauge can tell who was right.
  note(now, hub) {
    const m = this.mem(), a = this.last; if (!m.key) return; const open = m.open = m.open || [];
    if (a && a.at !== this.noted && now - a.at < 10 * MIN && (!open.length || now - open[open.length - 1].at >= 28 * MIN)) { this.noted = a.at; open.push({ at: now, mm: Math.round(fell(a.list, now + 15 * MIN, now + 45 * MIN) * 100) / 100, hub: !!hub }); store.save(); }
    while (open.length && now - open[0].at > 47 * MIN) {
      const o = open.shift(), t0 = o.at + 15 * MIN, t1 = o.at + 45 * MIN, pts = this.caught() || [], i = pts.findIndex((p) => p.t > t0) - 1, k = pts.findIndex((p) => p.t >= t1); if (i < 0 || k < 0 || t0 - pts[i].t > 12 * MIN || pts[k].t - t1 > 12 * MIN) continue; // the gauge wasn't there
      let mm = 0; for (let q = i + 1; q <= k; q++) { const d = pts[q].total - pts[q - 1].total; mm += d >= 0 ? d : pts[q].total; }
      const rain = mm >= TIP, s = m.score = m.score || { rain: 0, dry: 0, bowHit: 0, bowFalse: 0, hubHit: 0, hubFalse: 0 }, bow = o.mm >= WET; if (o.mm > DRY && !bow) continue; // neither one nor the other
      if (rain) { s.rain++; if (bow) s.bowHit++; if (o.hub) s.hubHit++; } else { s.dry++; if (bow) s.bowFalse++; if (o.hub) s.hubFalse++; }
      if (bow !== rain) { m.wrong = (m.wrong || []).concat({ at: t0, said: o.mm, fell: Math.round(mm * 100) / 100 }).slice(-40); } store.save();
    }
  }
}
const month = (t) => new Date(t).toISOString().slice(0, 7);
const stamp = (v) => (typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : typeof v === 'string' ? Date.parse(v) || 0 : 0);
const fell = (l, from, to) => l.reduce((a, x) => (x.t >= from && x.t < to ? a + x.mm / 60 : a), 0); // mm

module.exports = { Rainbow };
