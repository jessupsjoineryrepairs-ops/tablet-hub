'use strict';
// A second look at the rain, by Rainbow.ai: how hard it rains at home minute by minute, for the next four hours (https://doc.rainbow.ai). It mixes radar and satellite and says it's new every
// ten minutes, where the free radar is new once an hour. That answer only has a say: it may back up what the radar half sees, and keep a "might drizzle" quiet, but it never takes back a
// warning. Rain that it alone sees, twice in a row, gets no more than a quiet "might", as long as it's right about as often as not. What it said is held against the gauge at home, beside what the hub said and would have said (Settings → More → Connections).
// Its radar pictures are on the live rain map, and the rain cards go by them, whenever it has radar for here and they are newer than ours. It has: the map said "Rainbow radar" on
// 30 December 2026 ("so my rain notifications at the top should be a little bit more accurate too").
// Only with a key of the person's own. The key stays in the hub's own data and is never sent to a screen.

const net = require('./net');
const store = require('./store'), fs = require('fs'), path = require('path');
const { png, dbz, N, CELL, HALF } = require('./radar');

const API = process.env.HUB_RAINBOW || (process.env.HUB_WU_API ? '' : 'https://api.rainbow.ai'), MIN = 60000;
const DAY = 86400000, EVERY = 10 * MIN, MOST = 9999, OLD = 36 * MIN; // how old an answer may be
// How many questions: 10,000 a month are free. When their month starts isn't said anywhere, so it's never more than MOST in any 31 days.
// "As up to date as it can be, without the API running out too quick" (2 January 2027): one purse for all of it, which fills up by PER a day, to CAP at most. So it can't be more than 1,500 + 31 x 274 = 9,994 in any 31 days,
// what a dry day leaves over is there for a wet spell, and it never stands still for the rest of a month. When it gets low everything slows down first (LOW), and the last of it is kept: the answer for home may have all, the
// rain cards leave LEAVES.card, the map LEAVES.map. On a dry day it's some 50 answers for home and a picture now and then, with rain about some 300, and a picture every ten minutes for a map that is looked at.
const PER = 274, CAP = 1500, LOW = 400, LEAVES = { home: 0, card: 60, map: 200 }, SPAN = 31;
// The pictures: all of New Zealand in four squares of 256 dots, and round home finer (a dot of a kilometre) when there's rain about there.
const WIDE = [[5, 30, 19], [5, 31, 19], [5, 30, 20], [5, 31, 20]], APART = 20 * MIN, BACK = 60 * MIN, KEEP = 125 * MIN;
const WET = 0.15, DRY = 0.05, TIP = 0.2; // mm in half an hour: from when it said rain, up to when it said dry (in between it doesn't count), and what the gauge must have caught

class Rainbow {
  constructor(caught) { this.caught = caught || (() => null); this.last = null; this.triedAt = 0; this.wait = 0; this.error = null; this.bad = false; this.pics = new Map(); } // caught(): the gauge at home, [{ t, total }] in mm
  mem() { const s = store.load(); return (s.rainbow = s.rainbow || { key: '' }); }
  // For Settings. Never the key itself.
  view() {
    const m = this.mem(), a = this.last; return { on: !!m.key, used: this.used(Date.now()), most: MOST, map: m.key && m.cover ? (m.cover.ok && m.cover.slow ? 'slow' : m.cover.ok) : null, error: m.key ? this.error : null, bad: !!m.key && this.bad, at: a ? a.at : null, says: this.says(), score: m.score || null, since: m.since || null, wrong: (m.wrong || []).slice(-12) };
  }
  // A new key, tried at once; or '' to take it away. -> the view
  async configure(key, home, now) {
    const m = this.mem(); key = String(key == null ? '' : key).trim(); if (key && !/^[\x21-\x7e]{8,200}$/.test(key)) throw new Error('That doesn\'t look like a key. Copy it again, without spaces.');
    if (key !== m.key) { m.key = key; m.score = null; m.wrong = []; m.since = null; m.open = []; m.cover = null; this.pics.clear(); this.snap = null; } this.last = null; this.error = null; this.bad = false; this.wait = this.triedAt = 0; store.save();
    if (key) { if (!home) this.error = 'The hub doesn\'t know where home is yet: connect the weather station first.'; else await this.look(home, now); } return this.view();
  }
  // How many were asked in the last 31 days (every one counts, also one that failed: whether Rainbow counts those isn't said).
  used(now) { const m = this.mem(), d = day(now); if (m.used != null) { m.days = Object.assign({ [d]: 0 }, m.days); m.days[d] += m.used; delete m.used; delete m.month; } let n = 0; for (const k of Object.keys(m.days || {})) { if (k <= d - SPAN) delete m.days[k]; else n += m.days[k]; } return n; }
  count(m, now) { this.used(now); const d = day(now); m.days = m.days || {}; m.days[d] = (m.days[d] || 0) + 1; store.save(); }
  purse(m, now) { const p = m.bank = m.bank || { at: now, n: Math.max(200, Math.min(CAP, MOST - this.used(now) - 28 * PER)) }; p.n = Math.min(CAP, p.n + Math.max(0, now - p.at) / DAY * PER); p.at = now; return p; }
  low(now) { return this.purse(this.mem(), now || Date.now()).n < LOW; } // then it looks half as often
  pay(m, now, who) { const p = this.purse(m, now); if (p.n < 1 + LEAVES[who] || this.used(now) >= MOST) return false; p.n--; this.count(m, now); return true; }

  // ---- The pictures for the live rain map ----
  // One square: asked for once and kept as long as its picture is, for the map and the cards alike.
  square(t, [z, x, y], now, q, who) {
    const key = [t, z, x, y, q || ''].join('/'), had = this.pics.get(key); if (had) return had;
    this.kept_(now); const again = this.pics.get(key); if (again) return again; const m = this.mem(); if (!this.pay(m, now, who || 'map')) return Promise.reject(new Error('Enough asked for now'));
    const go = net.request('GET', API + '/tiles/v1/radars/' + t / 1000 + '/' + z + '/' + x + '/' + y + '?' + (q || 'color=' + m.cover.color + '&coverage=0'), { timeout: 12000, raw: true, headers: { 'Ocp-Apim-Subscription-Key': m.key } }).then((r) => {
      if (r.status === 429) this.wait = this.mapWait = now + pause(r); if (r.status === 401 || r.status === 403) this.mapWait = now + 6 * 3600000;
      if (r.status !== 200 || r.body.length < 33 || r.body.readUInt32BE(0) !== 0x89504e47) throw Object.assign(new Error('No picture: ' + r.status), { status: r.status }); return r.body; });
    this.pics.set(key, go); go.then(() => this.keepSoon(), () => this.pics.delete(key)); return go;
  }
  // They are kept on the disk as well: the hub starts anew with every update, and each time the pictures of the last hour had to be paid for again.
  file() { return path.join(path.dirname(store.FILE), 'rainbow-pictures.json'); }
  kept_(now) { if (this.opened) return; this.opened = true; try { const j = JSON.parse(fs.readFileSync(this.file(), 'utf8')); for (const k of Object.keys(j)) if (now - Number(k.split('/')[0]) < KEEP && !this.pics.has(k) && k[0] !== '#') this.pics.set(k, Promise.resolve(Buffer.from(j[k], 'base64')));
      if (!this.frames && Array.isArray(j['#frames'])) { this.frames = j['#frames'].filter((f) => now - f.t < KEEP).map((f) => Object.assign(f, { sum: Buffer.from(String(f.t)) })); this.before = Array.isArray(j['#made']) ? j['#made'] : null; } } catch (e) { /* none yet */ } }
  // The pictures the map had before the hub started again, as long as they say something.
  again(now) { this.kept_(now); const l = this.made || this.before; return l && l.length > 1 && now - l[l.length - 1].t < 60 * MIN && l.every((f) => this.tile(f.t, 5, WIDE[0][1], WIDE[0][2])) ? l : null; }
  keepSoon() { if (this.saving) return; this.saving = setTimeout(async () => { const j = { '#frames': (this.frames || []).map(({ sum, ...f }) => f), '#made': this.made || this.before || [] }; for (const [k, v] of this.pics) { try { j[k] = (await v).toString('base64'); } catch (e) { /* not that one */ } } this.saving = null; try { fs.writeFileSync(this.file() + '.new', JSON.stringify(j)); fs.renameSync(this.file() + '.new', this.file()); } catch (e) { /* next time */ } }, 3000); this.saving.unref(); }
  // Does Rainbow see this place by radar at all? Its mask shades where there is none: so when the same square is the same with and without that mask, there is. Looked at once a day.
  async covered(m, home, t, now) {
    const had = m.cover; if (had && now - had.at < (had.ok ? 7 * DAY : DAY)) return had.ok; const n = 64, fx = (Number(home.lon) + 180) / 360 * n, fy = tileY(Number(home.lat), n), sq = [6, Math.floor(fx), Math.floor(fy)];
    const [a, b] = (await Promise.all(['color=0&coverage=0', 'color=0&coverage=1'].map((q) => this.square(t, sq, now, q)))).map((x) => png(x)); let same = 0, all = 0;
    for (let i = -20; i <= 20; i += 10) for (let j = -20; j <= 20; j += 10) { const x = Math.floor((fx % 1) * a.w) + i, y = Math.floor((fy % 1) * a.h) + j; if (x < 0 || y < 0 || x >= a.w || y >= a.h) continue; all++; if (a.dot(x, y) === b.dot(x, y)) same++; }
    const cover = { at: now, ok: same >= all * 0.7, color: 'dbz_u8' };
    if (cover.ok) { try { png(await this.square(t, sq, now, 'color=dbz_u8&coverage=0')); } catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) throw e; cover.color = '8'; } } // the plain numbers, or else the colours our own radar has
    m.cover = cover; store.save(); return cover.ok;
  }
  // The pictures of the last hour, oldest first: [{ t, id, path, bow: which colours, z7: the finer squares it has }], or null when there are none to be had.
  // idle: nobody has touched the map for a while. Then it's new every twenty minutes, and once an hour while it's dry.
  map(home, now, idle) {
    now = now || Date.now(); const m = this.mem(); if (!API || !m.key || !home || home.lat == null || this.bad || now < (this.mapWait || 0)) return null; this.kept_(now);
    if (this.made && now - this.madeAt < 50000) return Promise.resolve(this.made);
    if (!this.making) this.making = this.pull(m, home, now, idle).then((l) => { this.madeAt = now; if (l) this.keepSoon(); return (this.made = l); }, () => null).finally(() => { this.making = null; }); return this.making;
  }
  async pull(m, home, now, idle) {
    const top = await this.newest(m, now); if (!top) return null; if (!await this.covered(m, home, top, now)) return null;
    const got = this.frames = (this.frames || []).filter((f) => now - f.t < KEEP), want = [top], last = got[got.length - 1], slow1 = idle || this.low(now); if (last && top > last.t && slow1 && top - last.t < (last.near || !idle ? APART : 60 * MIN)) { this.frames = got; return this.made || null; } for (let t = top - APART; t >= top - BACK; t -= APART) if (!got.some((f) => Math.abs(f.t - t) <= APART / 2)) want.push(t);
    const fine = near(home), mine = squares(home).filter((s) => WIDE.some((w) => w.join() === s.join())), rest = WIDE.filter((w) => !mine.some((s) => s.join() === w.join()));
    for (const t of want) { // the newest first
      if (got.some((f) => f.t === t)) continue; if (this.purse(m, now).n < LEAVES.map + WIDE.length + fine.length) break;
      try {
        // Between two that stay (twenty minutes apart) only the square with home in it is new; the rest of the country is that of the one before (stand).
        const before = got.filter((f) => f.t < t && !f.part).pop(), part = t === top && mine.length && before && (slow1 ? top - before.t < 60 * MIN : top - before.t < APART - MIN), at = part ? before.t : t;
        const big = await Promise.all(WIDE.map((s) => this.square(mine.includes(s) || mine.some((x) => x.join() === s.join()) ? t : at, s, now))), wide = WIDE.map((s, i) => big[i]); let z7 = [], nearby = false; if (rainNear(home, wide, m.cover.color)) { nearby = true; await Promise.all(fine.map((s) => this.square(t, s, now))); z7 = fine; }
        got.push({ t, id: t, path: '/bow/' + t, bow: m.cover.color, z7, part: part ? at : undefined, near: nearby || rainAny(wide.filter((w, i) => mine.some((x) => x.join() === WIDE[i].join())), m.cover.color), sum: Buffer.concat(wide.filter((w, i) => !part || mine.some((x) => x.join() === WIDE[i].join()))), wet: rainAny(wide, m.cover.color) }); if (t === top && slow1 && !got[got.length - 1].near) break; // (dry round here and nobody looking: no need for the ones before)
      } catch (e) { if (t === top) throw e; break; }
    }
    got.sort((a, b) => a.t - b.t);
    // Few enough for a small tablet: some twenty minutes apart, and the newest. 
    const thin = []; for (let i = got.length - 1; i >= 0; i--) if (!thin.length || thin[0].t - got[i].t >= APART - MIN) thin.unshift(got[i]);
    // The same rain twice: then it's new only once in a while here too, and nobody says when it was taken. Our own hourly one knows that better.
    const slow = thin.some((f, i) => i && f.wet && f.sum.equals(thin[i - 1].sum)); if (thin.some((f) => f.wet) && m.cover.slow !== slow) { m.cover.slow = slow; store.save(); } if (slow) this.mapWait = now + 6 * 3600000; // (not paid for again and again)
    this.frames = got.filter((f) => thin.includes(f) || f.t === top || f.t > now - 30 * MIN); this.tidy(now);
    return slow ? null : thin.map(({ sum, wet, near, part, ...f }) => f);
  }
  tidy(now) { for (const k of this.pics.keys()) if (now - Number(k.split('/')[0]) > KEEP) this.pics.delete(k); }
  // For the rain cards: how hard it rains within 200 km of home, as our own radar has it (core/radar.js): [{ t, g }], oldest first, some twenty minutes apart, or null when there's nothing to go by.
  // One square of the big ones is enough for that. about: is there rain about, by what the others say? If not, it only looks once an hour. When the purse gets thin: every twenty minutes.
  async near(home, now, about) {
    const m = this.mem(); if (!API || !m.key || this.bad || now < (this.mapWait || 0) || (m.cover && !m.cover.ok && now - m.cover.at < DAY)) return null; const l = this.shots = (this.shots || []).filter((s) => now - s.t < 100 * MIN), last = l[l.length - 1];
    try {
      if (!(about || (last && last.wet) || !last || now - last.t > 55 * MIN)) return null; const top = await this.newest(m, now); if (!top) throw new Error('No answer'); if (!await this.covered(m, home, top, now)) return null;
      const some = async (t) => { const g = new Uint8Array(N * N), pics = {}, sum = []; let wet = false; for (const s of squares(home)) { const b = await this.square(t, s, now, '', 'card'); sum.push(b); pics[s[1] + '/' + s[2]] = png(b); }
        const n = 32 * 256, x0 = (Number(home.lon) + 180) / 360 * n, y0 = tileY(Number(home.lat), n), k = 40075.017 * Math.cos(home.lat * Math.PI / 180) / n;
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const x = Math.floor(x0 + ((c + 0.5) * CELL - HALF) / k), y = Math.floor(y0 + ((r + 0.5) * CELL - HALF) / k), p = pics[(x >> 8) + '/' + (y >> 8)]; if (p && (g[r * N + c] = strength(p.at(x & 255, y & 255), m.cover.color))) wet = true; }
        l.push({ t, g, wet, sum: Buffer.concat(sum) }); l.sort((a, b) => a.t - b.t); };
      const thin = this.low(now); if (!last || top - last.t >= (thin ? APART : EVERY)) await some(top);
      if (l.some((s) => s.wet)) for (let t = top - APART; t >= top - 2 * APART; t -= APART) if (!l.some((s) => Math.abs(s.t - t) <= APART / 2)) await some(t); // which way it goes takes a few
    } catch (e) { /* with what there is, or without */ } this.tidy(now);
    const out = []; for (let i = l.length - 1; i >= 0 && out.length < 4; i--) if (!out.length || out[0].t - l[i].t >= APART - MIN) out.unshift(l[i]);
    return out.some((s, i) => i && s.wet && s.sum.equals(out[i - 1].sum)) ? null : out; // (the same rain twice: an old picture)
  }
  // The time of the newest picture. Asking that is free.
  async newest(m, now) {
    if (this.snap && now - this.snapAt < 2 * MIN) return this.snap; const r = await net.request('GET', API + '/tiles/v1/snapshot?layer=radars', { timeout: 10000, headers: { 'Ocp-Apim-Subscription-Key': m.key } }), top = r.status === 200 ? stamp(JSON.parse(r.body).snapshot) : 0;
    this.snap = !top || top % 1000 || now - top > 45 * MIN ? 0 : top; this.snapAt = now; return this.snap;
  }
  // A square that is here already, for a screen. Never asked for on a screen's word.
  tile(t, z, x, y) { const f = (this.frames || []).find((p) => p.t === t); return this.pics.get([t, z, x, y, ''].join('/')) || (f && f.part && z === 5 && this.pics.get([f.part, z, x, y, ''].join('/'))) || null; }

  // -> { at, mins: until it rains at home (0: now), or null; dry: hardly a drop in the next hour; list } or null when it can't say. Never throws, and never holds up the radar for long.
  // calm: nobody sees any rain about. Then, and when its own answer has none for the next hours either, once in half an hour will do.
  async look(home, now, calm) {
    const m = this.mem(); now = now || Date.now(); if (!API || !m.key || !home) return null;
    if (now >= this.wait && now - this.triedAt >= (calm && this.last && this.last.list.every((x) => x.mm < 0.05) ? 3 : this.low(now) ? 2 : 1) * EVERY - 30000) { if (!this.busy) this.busy = this.ask(m, home, now).finally(() => { this.busy = null; }); await this.busy; }
    return this.now(now);
  }
  async ask(m, home, now) {
    if (this.used(now) >= MOST) { this.error = 'The free questions of the last 31 days are used up. It goes on by itself when there are some again.'; return; }
    if (!this.pay(m, now, 'home')) { this.triedAt = now; return; } this.triedAt = now; const key = m.key;
    try {
      const r = await net.request('GET', API + '/nowcast/v1/precip-global/' + Number(home.lon).toFixed(2) + '/' + Number(home.lat).toFixed(2), { timeout: 10000, headers: { 'Ocp-Apim-Subscription-Key': key } }); if (key !== m.key) return; // (to about a kilometre: it needn't know the house)
      if (r.status === 401 || r.status === 403) { this.bad = true; this.wait = now + 6 * 3600000; throw new Error('Rainbow doesn\'t accept this key. Copy it again from API Keys on their site, and check that the Free plan is switched on.'); }
      if (r.status === 429) { this.wait = now + pause(r); throw new Error('Rainbow\'s free questions are used up for now. The hub goes on with its own radar and tries again later.'); }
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
    if (out.mins != null) for (let i = l.findIndex((x) => x.t >= now + out.mins * MIN - MIN), e = i + 20; i >= 0 && i <= e && i + 10 <= l.length; i++) out.mm = Math.max(out.mm || 0, l.slice(i, i + 10).reduce((a, x) => a + x.mm, 0) / 10); // how hard, in mm an hour
    out.dry = fell(a.list, now, now + 60 * MIN) < DRY; return out;
  }
  // Was it right about half the time or more, when it said rain? Until it has said so four times nobody knows, and it gets the benefit of that.
  trust() { const s = this.mem().score, n = s ? s.bowHit + s.bowFalse : 0; return n < 4 || s.bowHit / n >= 0.5; }
  // One short line for the map, or ''.
  says(now) {
    now = now || Date.now(); const n = this.now(now); if (!n) return ''; const m = n.mins;
    return m == null ? 'no rain here for hours' : m < 3 ? 'raining here now' : m <= 90 ? 'rain here in about ' + (m < 10 ? m : Math.round(m / 5) * 5) + ' min' : 'dry here for ' + Math.floor(m / 60) + ' h or more';
  }
  // What it said for a quarter to three quarters of an hour from now, and what the hub said (rain, or not): kept until the gauge can tell who was right.
  note(now, hub, old) {
    const m = this.mem(), a = this.last; if (!m.key) return; if (m.score && m.score.oldHit === undefined) m.score = null; // (counted from when there were two ways to compare)
    const open = m.open = m.open || [];
    if (a && a.at !== this.noted && now - a.at < 10 * MIN && (!open.length || now - open[open.length - 1].at >= 28 * MIN)) { this.noted = a.at; open.push({ at: now, mm: Math.round(fell(a.list, now + 15 * MIN, now + 45 * MIN) * 100) / 100, hub: !!hub, old: old == null ? undefined : !!old }); store.save(); }
    while (open.length && now - open[0].at > 47 * MIN) {
      const o = open.shift(), t0 = o.at + 15 * MIN, t1 = o.at + 45 * MIN, pts = this.caught() || [], i = pts.findIndex((p) => p.t > t0) - 1, k = pts.findIndex((p) => p.t >= t1); if (i < 0 || k < 0 || t0 - pts[i].t > 12 * MIN || pts[k].t - t1 > 12 * MIN) continue; // the gauge wasn't there
      let mm = 0; for (let q = i + 1; q <= k; q++) { const d = pts[q].total - pts[q - 1].total; mm += d >= 0 ? d : pts[q].total; }
      const rain = mm >= TIP, s = m.score = m.score || { rain: 0, dry: 0, bowHit: 0, bowFalse: 0, hubHit: 0, hubFalse: 0, oldHit: 0, oldFalse: 0 }, bow = o.mm >= WET; if (o.mm > DRY && !bow) continue; // neither one nor the other
      if (rain) { s.rain++; if (bow) s.bowHit++; if (o.hub) s.hubHit++; if (o.old) s.oldHit++; } else { s.dry++; if (bow) s.bowFalse++; if (o.hub) s.hubFalse++; if (o.old) s.oldFalse++; }
      if (bow !== rain) { m.wrong = (m.wrong || []).concat({ at: t0, said: o.mm, fell: Math.round(mm * 100) / 100 }).slice(-40); } store.save();
    }
  }
}
const day = (t) => Math.floor(t / DAY);
const tileY = (lat, n) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
// The finer squares round home: what is within some 100 km of it, four at most.
function near(home) { const n = 128, x = (Number(home.lon) + 180) / 360 * n, y = tileY(Number(home.lat), n), l = []; for (let i = Math.floor(x - 0.42); i <= Math.floor(x + 0.42); i++) for (let j = Math.floor(y - 0.42); j <= Math.floor(y + 0.42); j++) l.push([7, i, j]); return l; }
// The big squares that hold what is within 200 km of home (for the Bay of Plenty that is one), and what a dot of them is worth: in the steps of five our own radar's colours have, so that the same rules hold.
function squares(home) { const n = 32, k = HALF / (40075.017 * Math.cos(home.lat * Math.PI / 180) / n), x = (Number(home.lon) + 180) / 360 * n, y = tileY(Number(home.lat), n), l = []; for (let i = Math.floor(x - k); i <= Math.floor(x + k); i++) for (let j = Math.floor(y - k); j <= Math.floor(y + k); j++) l.push([5, i, j]); return l; }
function strength(c, color) { if (c < 0) return 0; if (color !== 'dbz_u8') return dbz(c); const v = (c >> 16 & 127) - 32; return v < 5 ? 0 : v < 10 ? 8 : Math.min(75, Math.floor(v / 5) * 5); }
// Is there any rain within those 100 km on the big squares?
function rainNear(home, wide, color) {
  const n = 32, X = (Number(home.lon) + 180) / 360 * n, Y = tileY(Number(home.lat), n), pics = wide.map((b) => png(b));
  for (let i = -0.1; i <= 0.1; i += 0.0039) for (let j = -0.1; j <= 0.1; j += 0.0039) { const k = WIDE.findIndex((s) => s[1] === Math.floor(X + i) && s[2] === Math.floor(Y + j)); if (k < 0) continue; const p = pics[k], c = p.at(Math.floor((X + i) % 1 * p.w), Math.floor((Y + j) % 1 * p.h)); if (isRain(c, color)) return true; }
  return false;
}
const isRain = (c, color) => c >= 0 && (color !== 'dbz_u8' || (c >> 16 & 127) - 32 >= 5);
function rainAny(wide, color) { return wide.some((b) => { const p = png(b); for (let y = 1; y < p.h; y += 3) for (let x = 1; x < p.w; x += 3) if (isRain(p.at(x, y), color)) return true; return false; }); }
// Used up: until when it says itself, but look again within a day.
function pause(r) { const h = Number((r.headers || {})['retry-after']); return h > 0 ? Math.min(DAY, h * 1000) : 6 * 3600000; }
const stamp = (v) => (typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : typeof v === 'string' ? Date.parse(v) || 0 : 0);
const fell = (l, from, to) => l.reduce((a, x) => (x.t >= from && x.t < to ? a + x.mm / 60 : a), 0); // mm

module.exports = { Rainbow, near };
