'use strict';
// Only keys that really mean "this device is blocked" (not ad-blocking, threat blocking, schedules...).
const BLOCK_KEY = /^(blacklisted|blocked|is_blocked|device_blocked|blocked_by_\w+)$/i;
// eero Wi-Fi: log in with your eero account (a code is sent by email or text), then make
// groups of devices (e.g. "Kids: phone + Mac") and switch their internet on or off.
// Blocking is eero's real block: the device is thrown off the Wi-Fi and can't come back until it's unblocked. Where eero won't do that,
// eero's pause is used instead: the device stays on the Wi-Fi, but without internet.
// eero has no official API; this uses the same calls as the eero app (as Home Assistant does).

const crypto = require('crypto');
const net = require('../core/net');
const store = require('../core/store');
const security = require('../core/security');
const mdns = require('../discovery/mdns');

const API = process.env.HUB_EERO_API || 'https://api-user.e2ro.com';
const ACCOUNT_ID = 'eero-account';

function eeroData() {
  const db = store.load();
  db.eero = db.eero || { token: null, pendingToken: null, groups: [] };
  return db.eero;
}

async function call(method, path, body, tokenOverride, form) {
  const e = eeroData();
  const token = tokenOverride === 'none' ? null : (tokenOverride || e.token);
  const opts = { body, timeout: 10000, headers: { Accept: 'application/json', 'User-Agent': 'WallTabletHub/1.0' } };
  if (form) { opts.body = new URLSearchParams(form).toString(); opts.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  if (token) opts.headers.Cookie = 's=' + token;
  let r = await net.request(method, API + path, opts);
  let j = safeJson(r.body);
  // Session needs refreshing: get a new token and try again once.
  if (r.status === 401 && e.token && !tokenOverride && j && j.meta && /session/.test(j.meta.error || '')) {
    const rr = await net.request('POST', API + '/2.2/login/refresh', { body: {}, headers: { Cookie: 's=' + e.token } });
    const rj = safeJson(rr.body);
    if (rr.status === 200 && rj && rj.data && rj.data.user_token) {
      e.token = rj.data.user_token;
      store.save();
      opts.headers.Cookie = 's=' + e.token;
      r = await net.request(method, API + path, opts);
      j = safeJson(r.body);
    }
  }
  if (r.status === 401) {
    const err = new Error('eero login has expired. Connect eero again in Settings.');
    err.loggedOut = true;
    throw err;
  }
  if (!j && r.status >= 200 && r.status < 300 && !String(r.body || '').trim()) return null; // done, with nothing to say
  if (r.status < 200 || r.status >= 300 || !j) {
    const said = String((j && j.meta && (j.meta.error || j.meta.code)) || r.status), form = /form\.errors/.test(said);
    if (form) console.error('[eero] ' + method + ' ' + path.replace(/[0-9a-f]{2}(:[0-9a-f]{2}){5}/gi, '…').replace(/\d{4,}/g, '…') + ' refused: ' + [].concat(...[j.data, j.meta.errors, (j.data || {}).errors].map((x) => Object.keys(x || {}))).join(', ')); // (which part of it, by name only)
    throw Object.assign(new Error(form ? 'eero didn\'t accept that change.' : 'eero said: ' + said), { form });
  }
  const one = method === 'PUT' && body && typeof body.paused === 'boolean' && /\/devices\/([0-9a-f:]{12,17})$/i.exec(path); // which pauses are this hub's own (noLeftovers)
  if (one) { const m = macKey(one[1]); if (body.paused) (e.mine = e.mine || {})[m] = Date.now(); else for (const k of ['mine', 'mild']) if (e[k]) delete e[k][m]; }
  return j.data;
}
function safeJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }

// Phones use a random "private" address per network, so the same iPhone can show up many times. Those addresses have bit 2 of the first byte set.
function isPrivate(mac) { const h = parseInt(String(mac || '').slice(1, 2), 16); return !isNaN(h) && (h & 2) === 2; }
const askedName = new Map(); // mac -> { at, name }: the name eero has for a blocked device, asked by itself (its lists may not have it, or an old one)
const nameSent = new Map(); // mac -> when the hub's own name for it was last offered to eero
function clientName(c) { return c.nickname || c.hostname || c.display_name || c.model_name || c.manufacturer || c.mac; }
function typeLabel(t) { t = String(t || '').replace(/_/g, ' '); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; }
// Offline private-address copies of the same name are old addresses of one device: show them as one row, blocking all of them together.
// A PlayStation, say, has one address for its cable and one for its Wi-Fi, and eero lists both. With a name only one device can have (it ends in its serial
// number, like PS5-84C8A2) that is one row too: the one in use, with the other as its twin. Whatever is done to the row is done to both.
function twins(list) {
  const by = {};
  for (const c of list) {
    const host = /[-_ ](?=[0-9a-f]*\d)[0-9a-f]{6,}$/i.test(c.host || '') ? c.host.toLowerCase() : ''; delete c.host;
    if (!host || c.private || c.isNew) continue;
    const k = [host, c.listed, c.paused || !!c.blockedOther, c.always].join('|'), a = by[k], e = eeroData();
    if (!a) { by[k] = c; continue; }
    if (a.connected && c.connected) continue;
    // Only one of its addresses is in a group: the other goes in too, or the group would block the plug that isn't used.
    const ga = e.groups.filter((x) => x.macs.includes(a.mac)), gc = e.groups.filter((x) => x.macs.includes(c.mac));
    if (ga.map((x) => x.id).join() !== gc.map((x) => x.id).join()) {
      if (e.sync || (ga.length && gc.length)) continue;
      for (const g of ga.concat(gc)) g.macs = [...new Set(g.macs.concat(a.mac, c.mac))];
      store.save();
    }
    const [one, two] = c.connected ? [c, a] : [a, c];
    one.others = (one.others || []).concat(two.mac, two.twins || []); one.twins = one.others.slice(); two.gone = true; by[k] = one;
    if (!one.nickname && two.nickname) one.name = two.name;
  }
  return list.filter((c) => !c.gone);
}
const withTwins = (bridge, macs) => { const l = (bridge.state && bridge.state.clients) || []; return [...new Set([].concat(...macs.map((m) => [m].concat((l.find((c) => c.mac === m) || {}).twins || []))))]; };
// eero knows a Samsung screen only as "samsung" or "localhost". The screen itself says what it is (its name and model) to who asks over the Wi-Fi, so the hub
// does, while the screen is on, and keeps the answer by its address. e.found = { mac: { name, model } }
const BLAND = /^(samsung|localhost|android|tizen|unknown|generic|device)$/i, asked = new Map();
function whoIs(clients) {
  const e = eeroData();
  return Promise.all(clients.filter((c) => c.connected && !c.nickname && /samsung/i.test((c.manufacturer || '') + ' ' + (c.hostname || '')) && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+$/.test(c.ip || '')).map(async (c) => {
    const m = macKey(c.mac); if (Date.now() - (asked.get(m) || 0) < 10 * 60000) return;
    asked.set(m, Date.now());
    const d = ((await net.getJson('http://' + c.ip + ':8001/api/v2/', { timeout: 2500 }).catch(() => null)) || {}).device;
    if (!d || !(d.name || d.modelName)) return;
    const f = { name: String(d.name || d.modelName).replace(/^\[[^\]]*\]\s*/, '').slice(0, 40), model: String(d.modelName || '').slice(0, 40) }; e.found = e.found || {};
    if (JSON.stringify(e.found[m]) !== JSON.stringify(f)) { e.found[m] = f; store.save(); }
  }));
}
// An iPhone that hides its address gives the router no name either (just "iphone"). Asked directly it says what it is called, and with that also that it is here right
// now: a phone that has moved on to another address doesn't answer at the one before. e.said = { mac: 'Annas-iPhone' }, heard: when each one last answered.
// When it sleeps it says nothing, but it is still there (asleep). nobody: phones that eero shows, with nobody at their IP address: { at, n: how often in a row }.
const heard = new Map(), asleep = new Map(), nobody = new Map(), phoneAsked = new Map(), LOCAL = /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+$/;
const isHere = (m, since) => heard.get(m) > since || asleep.get(m) > since + 45000; // (asleep counts late: see stillAt)
const reallyGone = (c) => !c.connected || ((nobody.get(c.mac) || {}).n >= 2 && Date.now() - nobody.get(c.mac).at < 120000); // eero needs minutes to notice
// An iPhone also makes up an address of its own (IPv6), which it tells to who asks. That one has nothing to do with its Wi-Fi address, so when it is still the same after
// that has changed, it is that very phone, whatever it calls itself. It can be a new one after the phone was off: another one says nothing. e.own = { mac: the last three }
const ownAsked = new Map(), checking = new Set();
// Two devices for sure: this one answered, then that one, then this one again, all within some minutes (one device can't be at two addresses). saw: when each last did, itself.
const saw = new Map(), sawIt = (m) => saw.set(m, (saw.get(m) || []).concat(Date.now()).slice(-8));
const inTurn = (a, b) => { const x = saw.get(a) || [], y = saw.get(b) || [], is = (p, q) => q.some((t) => p.some((f) => f < t && p.some((l) => l > t && l - f < 240000))); return is(x, y) || is(y, x); };
const nowAs = (m) => { const moved = eeroData().moved || {}; for (let i = 0; i < 9 && moved[m]; i++) m = moved[m]; return m; }; // where a phone is now
async function askOwn(m, ip, name) {
  const e = eeroData(), all = e.own = e.own || {}, t = Date.now(); if (!name || t - (ownAsked.get(m) || 0) < 10 * 60000) return;
  const l = await mdns.ownAt(ip, name); if (!l || !l.length) return;
  ownAsked.set(m, t); const now = [...new Set(l.concat(all[m] || []))].slice(0, 3);
  if (now.join() !== (all[m] || []).join()) { all[m] = now; store.save(); }
}
const leftThere = (m) => { const x = (eeroData().cleared || {})[m]; return !!(x && x.left) && Date.now() - x.at < lagMs() && !isHere(m, x.at + 3000); }; // went to another address while it waited, but eero still shows it
const callsItself = (c) => { const said = (eeroData().said || {})[macKey(c.mac)] || '', host = c.hostname || c.display_name || ''; return ownName(said) || !host || (/\d/.test(said) && !/\d/.test(host) && ANYONE.test(loose(host))) ? said : host; };
function askPhones(clients) {
  const e = eeroData(), g = e.guard || {}, t = Date.now(), fresh = (m) => !!(g.held || {})[m] || (g.on && !!g.known && !g.known[m]), said = e.said = e.said || {};
  const some = clients.some((c) => c.connected && fresh(macKey(c.mac)) && !((g.held || {})[macKey(c.mac)] < t - 20 * 60000)); // somebody new: who else is here right now?
  for (const l of [said, e.own || {}]) if (Object.keys(l).length > 300) for (const m of Object.keys(l)) if (!clients.some((c) => macKey(c.mac) === m)) delete l[m];
  const kept = new Set([].concat(...e.groups.map((x) => x.macs))), one = new Set([].concat(...Object.entries(g.with || {}).map(([m, w]) => [m].concat(w.of)))); // one of ours, not clear which: who else is here tells
  const just = clients.some((c) => { const m = macKey(c.mac); return c.connected && fresh(m) && !((g.held || {})[m] < t - 90000); });
  return Promise.all(clients.filter((c) => c.connected && LOCAL.test(c.ip || '') && (kept.has(macKey(c.mac)) || /^(phone|tablet|computer|generic)$/.test(clientType(c, (e.types || {})[macKey(c.mac)], {}))) && (isPrivate(macKey(c.mac)) || /apple/i.test(c.manufacturer || ''))).map(async (c) => {
    const m = macKey(c.mac), close = some || one.has(m) || justMoved(m) || !!(e.auto || {})[m] || Object.values(e.auto || {}).some((x) => x.was === m);
    if (t - (phoneAsked.get(m) || 0) < (fresh(m) || just ? 7000 : close ? 15000 : said[m] && t - firstSeen(m) > 3600000 ? 3600000 : 10 * 60000)) return;
    phoneAsked.set(m, t); const name = await mdns.whoAt(c.ip);
    if (name !== null) { heard.set(m, Date.now()); sawIt(m); nobody.delete(m); if (name && said[m] !== name) { said[m] = name; store.save(); } return clients.some((x) => x !== c && x.connected && x.ip === c.ip) ? undefined : askOwn(m, c.ip, name); }
    if (!close || checking.has(m)) return;
    checking.add(m); mdns.stillAt(c.ip, free(clients, c.ip)).then((yes) => { // not waited for: it counts at the next look
      if (yes === true) sawIt(m); if (yes) { (yes === true ? heard : asleep).set(m, Math.max(t, (yes === true ? heard : asleep).get(m) || 0)); nobody.delete(m); } else if (yes === false) nobody.set(m, { at: Date.now(), n: ((nobody.get(m) || {}).n || 0) + 1 });
    }).catch(() => {}).then(() => checking.delete(m));
  }));
}
const free = (clients, ip) => { const net3 = ip.replace(/\d+$/, ''), used = new Set(clients.map((c) => c.ip)); for (let i = 250; i > 200; i--) if (!used.has(net3 + i)) return net3 + i; return ''; };
// Who came on the Wi-Fi and who left, newest first: { at, mac, name, on, type, priv, first: never seen before }. Kept through a restart. Someone has "left" when
// they have been gone for a minute and a half, as phones drop off for a moment all the time.
const LEFT_MS = Number(process.env.HUB_EERO_LEFT_MS || 90000);
function comings(clients, rows) {
  const e = eeroData(), t = Date.now(), start = !e.onWifi, on = e.onWifi = e.onWifi || {}, log = e.log = e.log || [];
  const now = new Set(clients.filter((c) => c.connected).map((c) => macKey(c.mac)));
  const say = (mac, here, at, first) => {
    const r = rows.find((c) => c.mac === mac) || rows.find((c) => (c.others || []).includes(mac)) || as[mac] || {};
    const last = here ? 0 : +new Date((lastClients.get(mac) || {}).last_active || 0) || 0; // eero shows a phone for some minutes after it has gone
    log.unshift(Object.assign({ at, mac, name: r.name || mac, on: here, type: r.type || '', priv: isPrivate(mac) }, first ? { first: true } : {}, last && last < at ? { last } : {}));
  };
  const known = e.everOn = e.everOn || {}, as = e.lastAs = e.lastAs || {}; // what each was called while it was here: eero may not list it any more once it left
  for (const r of rows) if (r.connected) as[r.mac] = { name: r.name, type: r.type, own: !!(r.renamed || r.nickname) };
  for (const m of Object.keys(as)) if (!on[m] && !now.has(m) && !log.some((x) => x.mac === m)) delete as[m];
  for (const m of now) { if (!on[m] && !start) say(m, true, t, !known[m] && !log.some((x) => x.mac === m)); on[m] = 1; known[m] = known[m] || t; }
  for (const c of clients) known[macKey(c.mac)] = known[macKey(c.mac)] || t; // when it was first seen (1: before this was kept)
  for (const m of Object.keys(on)) if (!now.has(m)) {
    if (on[m] === 1) on[m] = t; else if (t - on[m] >= LEFT_MS) { say(m, false, on[m]); delete on[m]; }
  }
  if (log.length > 400) log.length = 400;
  countDays(e, clients);
  return log;
}
// On which days each one was here, of the last fourteen: e.days = { mac: [day numbers] }. The first time from what came and went, and from how long each has been known.
const DAY = 86400000, dayNo = (t) => Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / DAY);
function countDays(e, clients) {
  const t = Date.now(), now = dayNo(t), first = !e.days, days = e.days = e.days || {}, add = (m, n) => { const d = days[m] = days[m] || []; if (!d.includes(n)) d.push(n); };
  if (first) {
    for (const x of e.log || []) add(x.mac, dayNo(x.at));
    for (const c of clients) { const m = macKey(c.mac), at = +new Date(c.last_active || 0) || 0, since = (e.everOn || {})[m]; if (at > t - 4 * DAY && since && since < t - 3 * DAY) for (const n of [3, 2, 1, 0]) add(m, dayNo(at) - n); }
  }
  for (const c of clients) if (c.connected) add(macKey(c.mac), now);
  for (const m of Object.keys(days)) { days[m] = days[m].filter((n) => n > now - 14); if (!days[m].length) delete days[m]; }
}
async function nameClient(dev, mac, name) {
  mac = macKey(mac); name = String(name || '').trim().slice(0, 40);
  const e = eeroData(); e.names = e.names || {};
  // What eero called it at the time, to notice a later rename in the eero app even if eero refuses this one.
  const before = ((dev.state && dev.state.clients) || []).find((c) => c.mac === mac);
  e.namesWas = e.namesWas || {};
  if (name) { e.names[mac] = name; e.namesWas[mac] = (before && before.nickname) || ''; } else { delete e.names[mac]; delete e.namesWas[mac]; }
  store.save();
  askedName.delete(mac); nameSent.set(mac, Date.now());
  if (name) { try { await call('PUT', '/2.3/networks/' + dev.config.networkId + '/devices/' + mac, { nickname: name }); } catch (er) { /* eero may refuse: the hub name still shows here */ } }
  if (name) { // shows at once, also in what came and went
    for (const x of (e.log || []).concat(((dev.state && dev.state.log) || []))) if (x.mac === mac) x.name = name;
    const row = ((dev.state && dev.state.clients) || []).find((c) => c.mac === mac); if (row) Object.assign(row, { name, renamed: true });
  }
}
const loose = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// eero forgets a device now and then, and its name with it. The hub still knows what it was called: it gets that name again (and eero is told).
function keepNames(e, clients) {
  const called = e.called = e.called || {}, lost = e.lost = e.lost || {}, here = new Set(clients.map((c) => macKey(c.mac))); if (!clients.length) return;
  for (const m of Object.keys(called)) if (!here.has(m)) lost[m] = 1;
  for (const c of clients) {
    const m = macKey(c.mac), name = (e.names || {})[m] || c.nickname;
    if (name && !(e.moved || {})[m]) { called[m] = name; delete lost[m]; continue; }
    if (lost[m] && called[m] && !name && !(e.moved || {})[m] && !((e.guard || {}).held || {})[m]) { (e.names = e.names || {})[m] = called[m]; (e.namesWas = e.namesWas || {})[m] = ''; } else delete called[m];
    delete lost[m];
  }
}
// A phone that is back at an address it had before, and not at the one it had last: the same phone, so it moves back by itself. No PIN needed: it was let in at both.
const movingBack = new Set(), oldBlocked = new Set(); // oldBlocked: old addresses, left out of the list, that eero still has blocked
// eero goes on showing a phone at the address before for minutes after it has moved on to another one.
const lagMs = () => Number(process.env.HUB_EERO_LAG_MS || 12 * 60000);
const moveOn = (from, to) => { const e = eeroData(); (e.moved = e.moved || {})[from] = to; delete e.moved[to]; (e.movedAt = e.movedAt || {})[from] = Date.now(); delete e.movedAt[to]; };
const justMoved = (m) => { const e = eeroData(); return !!(e.moved || {})[m] && Date.now() - ((e.movedAt || {})[m] || 0) < lagMs(); };
// One person's phone, one tile: phones given the same name ("Annas Phone", "Annas iPhone") are the same phone at different addresses. The one that is here now (or
// was last) stays, the others that are away go. One that is blocked keeps its own line, so it can be unblocked; and a group only the old address was in is taken
// over (with samePhone). Two real addresses are two phones: those never change.
const whoKey = (c) => { const k = loose(c.name).replace(/iphone/, 'phone'); return k && c.type + ' ' + k; };
function oneTile(dev, ctx) {
  const e = eeroData(), by = {}, inGroup = (m) => e.groups.some((g) => g.macs.includes(m)), seen = (c) => +new Date(c.lastSeen || 0) || 0;
  for (const c of dev.state.clients) if (/^(phone|tablet)$/.test(c.type) && (c.renamed || c.nickname) && !c.isNew && whoKey(c)) (by[whoKey(c)] = by[whoKey(c)] || []).push(c);
  const gone = new Set();
  for (const list of Object.values(by)) {
    const keep = list.slice().sort((a, b) => fixed(b) - fixed(a) || b.connected - a.connected || seen(b) - seen(a))[0];
    for (const c of list) {
      if (c === keep || c.connected || c.listed || c.paused || c.blockedOther || !(c.private || keep.private)) continue;
      if (inGroup(c.mac) && !inGroup(keep.mac) && !always(keep.mac)) {
        if (keep.connected && !movingBack.has(keep.mac)) {
          movingBack.add(keep.mac);
          setTimeout(() => module.exports.action(dev, 'samePhone', { mac: keep.mac, was: c.mac }, ctx).catch((err) => console.error('[eero] could not make one of two: ' + err.message)).then(() => movingBack.delete(keep.mac)), 0);
        }
        continue;
      }
      moveOn(c.mac, keep.mac); gone.add(c.mac);
    }
  }
  if (gone.size) dev.state.clients = dev.state.clients.filter((c) => !gone.has(c.mac));
}
// Kept back: in a group, or blocked by itself. A new phone that seems to be another one of the house (it) could also be one of those, that changed its address and its name
// to get out. These are the ones that aren't here themselves (apart: they are); as long as there is one, somebody is asked. Following it into the same group, or
// into a block, lets nobody out. shut: only those that are blocked right now. A computer in a group that isn't blocked is asleep too often to count. since: it is taken for
// that one because of when it came (wasSetUp), so of the ones that aren't blocked only those that left at about that time could be it.
const lastHere = (macs) => { const e = eeroData(), on = e.onWifi || {}; return Math.max(0, ...[...macs].map((m) => Math.max(on[m] === 1 ? Date.now() : on[m] || 0, ((e.log || []).find((x) => x.mac === m) || {}).at || 0, +new Date((lastClients.get(m) || {}).last_active || 0) || 0))); };
const kin = (a, b) => (a.type === 'computer') === (b.type === 'computer') || a.type === 'generic' || b.type === 'generic'; // a phone doesn't turn into a computer
// What sort of thing it is, as far as it, its maker or its name says: an iPhone is never a Mac, nor somebody's Galaxy. fits: could these two be the same one?
const SORTS = [['iphone', /i ?phone/i], ['ipad', /i ?pad/i], ['mac', /mac[ -]?(book|mini|studio|pro|air)|\bi?macs?\b/i], ['chromebook', /chrome ?(book|box|os\b)/i], ['watch', /\bwatch\b/i],
  ['windows', /windows|\b(desktop|laptop)-[0-9a-z]{6,}|think ?pad|\bsurface\b/i], ['android', /oppo|galaxy|samsung|pixel|xiaomi|redmi|huawei|oneplus|nokia|motorola|android/i], ['apple', /\bapple\b/i]], OF_APPLE = /^(iphone|ipad|mac|watch|apple)$/;
const sortOf = (c) => (SORTS.find((x) => x[1].test([c.host, c.name, c.model, c.maker].join(' | '))) || [''])[0];
function fits(a, b) { const x = sortOf(a), y = sortOf(b); return x && x === y ? true : x && y && !((x === 'apple' || y === 'apple') && OF_APPLE.test(x) && OF_APPLE.test(y)) ? false : kin(a, b); }
const groupsOf = (c) => eeroData().groups.filter((g) => [c.mac].concat(c.others || []).some((m) => g.macs.includes(m)));
const alone = (m) => { const x = (eeroData().bl || {})[m]; return !!x && x.by === 'one' && !x.back; };
const shutNow = (c) => !!(c.listed || c.paused || c.blockedOther || alone(c.mac) || groupsOf(c).some((g) => (g.out || g.paused) && !(g.but || []).includes(c.mac)));
const mayMove = (c) => isPrivate(c.mac) || /apple/i.test(c.maker || '') || /^(phone|tablet|computer)$/.test(c.type); // (its heading can be changed by anybody)
// eero leaves one out of its list now and then, a blocked one above all: then what the hub knows of it.
function rowOf(rows, m) {
  const e = eeroData(), c = rows.find((x) => x.mac === m || (x.others || []).includes(m)), a = (e.lastAs || {})[m] || {}, w = ((e.bl || {})[m] || {}).was || {}, g = e.groups.find((x) => x.macs.includes(m)), name = (e.names || {})[m] || a.name || (e.called || {})[m] || w.nickname || w.hostname || (g ? 'a phone in ' + g.name : alone(m) ? 'a blocked phone' : ''); if (c) return c;
  return name ? { mac: m, name, type: a.type || w.device_type || 'generic', maker: w.manufacturer || '', host: w.hostname || '', renamed: !!(a.own || (e.names || {})[m] || (e.called || {})[m]), private: isPrivate(m), connected: !!(e.onWifi || {})[m], isNew: !!((e.guard || {}).held || {})[m] } : null;
}
// The house's own: in a group, kept online, or here on four days of the last fourteen (at any address it ever had). A visitor's isn't, also when it was given a name.
const PERSONAL = /^(phone|tablet|computer|generic|wearable)$/, personal = (c) => PERSONAL.test(c.type || 'generic') && mayMove(c);
const regular = (c) => { const e = eeroData(), d = e.days || {}, ids = [c.mac].concat(c.others || []).map(nowAs), all = new Set(ids.concat(c.mac, c.others || [], Object.keys(e.moved || {}).filter((m) => ids.includes(nowAs(m))))); return new Set([].concat(...[...all].map((m) => d[m] || []))).size > 3; };
const ours = (c) => !c.isNew && (groupsOf(c).length > 0 || always(c.mac) || regular(c));
// Which of ours a new one could be: the same sort of thing, not known to be another one (apart), and about lately.
function couldBe(rows, me, apart) {
  const e = eeroData(), one = (e.guard || {}).with || {}, ids = [].concat(...e.groups.map((g) => g.macs), Object.keys(e.bl || {}).filter((m) => !e.bl[m].back), rows.map((c) => c.mac));
  const l = [...new Set(ids.map(nowAs))].map((m) => rowOf(rows, m)).filter((c) => c && c.mac !== me.mac && !one[c.mac] && !(apart || {})[c.mac] && ours(c) && personal(c) && !stays1(c) && fits(c, me) && (shutNow(c) || lastHere([c.mac].concat(c.others || [])) > Date.now() - 21 * DAY));
  return [...new Map(l.map((c) => [c.mac, c])).values()];
}
// It changes its address by itself: an iPhone on "Rotating" does so about every two weeks. So the one it has now is some days old, and it has done it before (or it hasn't been here for
// long enough to tell).
// One that does it all the time: three times within a week. It gets no card, and goes along with the one it seems to be.
const hops = (c) => { const e = eeroData(); return !fixed(c) && /^(phone|generic)$/.test(c.type || 'generic') && Object.keys(e.moved || {}).filter((m) => nowAs(m) === c.mac && Date.now() - ((e.movedAt || {})[m] || 0) < 7 * DAY).length > 2; };
// The other way round: read off the phone itself twice (ITS), the same address both times, and it is on "Fixed" there. So a new one is never that phone, unless it is blocked: then somebody may
// have changed that setting, and the new one is blocked along with it, without a card. No card ever says that it may be this phone. Its name never goes to another address on a guess. (Until it hasn't been here for two weeks: a new phone, perhaps.)
const fixed = (c) => !!ITS() && print(c.mac) === ITS() && lastHere([c.mac]) > Date.now() - 14 * DAY;
const stays1 = (c) => fixed(c) && !shutNow(c);
const turns = (c) => { if (hops(c)) return true; const e = eeroData(), l = Object.keys(e.moved || {}).filter((m) => nowAs(m) === c.mac), at = Math.max(firstSeen(c.mac), ...l.map((m) => (e.movedAt || {})[m] || 0)), age = Date.now() - at; return age > 12 * DAY && (l.length > 0 || (at > 0 && age < 21 * DAY && c.type === 'phone' && isPrivate(c.mac))); };
// Waits to be allowed from now on. then: who was blocked as it came. rang: somebody was at the door.
const rangAt = (at) => { const r = (store.load().lastRing || {}).at || 0; return r > 0 && r > at - 30 * 60000 && r < at + 10 * 60000; };
// What was found out about a phone is news for a few minutes. It stayed saved, and after every restart of the hub the screens showed it again (26 December 2026).
const freshly = (w) => (w && !w.quiet && Date.now() - w.at < 5 * 60000 ? w : null);
function hold(g, m) { g.held[m] = Date.now(); delete g.known[m]; (g.then = g.then || {})[m] = Object.keys(blockedNow()); }
// A new one that doesn't say whose it is ("iPhone", or nothing). Mostly it is one of ours that has changed its Wi-Fi address, and that one is away then, or blocked. A visitor
// comes while ours are here as well, or has just rung the doorbell. taken: ours that another new one is already. ->
// { ask } somebody new, as far as can be told: a card.   { wait } it's still being found out who is here.   { it } it is that one.
// { with } one of these: it's blocked and let back together with them (along), and nobody is asked. In the end it's clear which (withThem).
const NOBODYS = /^(i?phone|i?pad|ipod|android|mac(book)?(air|pro|neo|mini|studio)?|imac|apple(iphone|ipad|mac|watch)?|chrome(book|box|os)?|laptop|desktop|windows|pc|computer|tablet|device|generic|unknown|localhost|wlan0)\d*$/;
const saysNobody = (c) => { const h = loose(c.host); return !h || NOBODYS.test(h); };
function judge(rows, me, since, apart, taken) {
  const e = eeroData(), g = e.guard || {}, here = Date.now() - since, sort = sortOf(me), was = ((g.then || {})[me.mac] || []).map(nowAs), can = personal(me) ? couldBe(rows, me, apart).filter((c) => !taken.has(c.mac)) : [];
  if (!can.length) return { ask: 1 };
  if (here < 9000 && me.connected && me.private && brand(me) !== 'android' && !(e.own || {})[me.mac] && Object.keys(e.own || {}).length) return { wait: 1 }; // it may say so itself in a moment
  // Blocked now, or when it came and not here since. (then: not known for one that was waiting before this was kept: anybody in a group.)
  const gone = can.filter(reallyGone), shut = can.filter((c) => shutNow(c) || (gone.includes(c) && ((g.then || {})[me.mac] ? was.includes(c.mac) : groupsOf(c).length > 0))), rest = gone.filter((c) => !shut.includes(c));
  const left = (c) => { const d = new Date(c.lastSeen || 0) - since; return c.connected || (d > (turns(c) ? -240000 : -100000) && d < 90000); }, near = rest.filter((c) => left(c) && (c.type !== 'computer' || turns(c))); // dropped off just as this one came (a computer goes to sleep all the time)
  const hop = me.private ? can.filter((c) => hops(c) && !shutNow(c) && !isHere(c.mac, since + 3000)) : []; // eero may go on showing it at the address before for many minutes
  const rivals = Object.entries(g.with || {}).filter(([m, w]) => m !== me.mac && !(w.of.some((x) => hop.some((c) => c.mac === x)) && !isHere(m, since + 3000)) && !nobody.has(m) && rows.some((c) => c.mac === m && c.connected) && w.of.some((x) => can.some((c) => c.mac === x))).length;
  const one = (l, sure) => (rivals >= l.length ? { ask: 1 } : l.length === 1 && sure && !fixed(l[0]) ? { it: l[0] } : { with: l });
  if (shut.length) {
    if ((g.rang || {})[me.mac]) return { ask: 1 };
    // One that isn't blocked and does change by itself left just then: that one, or somebody who is blocked and saw a chance. It has no internet until that is clear.
    const it = near.filter((c) => turns(c) && (!sort || sortOf(c) === sort)); if (it.length && here < 5 * 60000) return { wait: 1 };
    if (it.length === 1 && hops(it[0])) return { with: it };
    return sort && it.length ? { ask: 1, first: it } : one(shut.concat(rest.filter((c) => near.includes(c) || turns(c))), true);
  }
  if ((g.rang || {})[me.mac]) return { ask: 1 };
  if (near.length) return one(near, near.every((c) => turns(c) && !hops(c)));
  if (here < 60000 && can.some((c) => !gone.includes(c) && !isHere(c.mac, since) && !(asleep.get(c.mac) > Math.max(since, (heard.get(c.mac) || 0) + 45000)) && (c.type !== 'computer' || turns(c)))) return { wait: 1 }; // did one of them just leave? eero needs minutes to notice
  const back = cameHome(rest, me, since); if (back.length) return one(back, true);
  const l = me.private ? [...new Set(rest.filter(turns).concat(hop))] : []; return l.length ? Object.assign(one(l), { weak: 1 }) : { ask: 1 }; // (only that it's away and changes now and then)
}
// The family went out and comes home: phones that left together with one that is back at the same moment, or two that left together where two new ones came together. A phone that takes a
// new Wi-Fi address on the way is still one of them. (l: ours that are away, and not blocked)
function cameHome(l, me, since) {
  const e = eeroData(), log = e.log || [], M = 60000, about = l.filter((c) => c.type !== 'computer' && c.lastSeen && since - new Date(c.lastSeen) > 3 * M), left = (c) => +new Date(c.lastSeen), known = (e.guard || {}).known || {}, all = (e.guard || {}).with || {};
  const out = log.filter((x) => x.on && x.mac !== me.mac && Math.abs(x.at - since) < 5 * M && known[x.mac] && !all[x.mac] && !x.first).map((x) => log.find((y) => !y.on && y.mac === x.mac && y.at < x.at && x.at - (y.last || y.at) > 5 * M && since - y.at < 2 * DAY && regular({ mac: x.mac }))).filter(Boolean).map((y) => y.last || y.at);
  const with1 = about.filter((c) => out.some((t) => Math.abs(left(c) - t) < 15 * M)); if (with1.length) return with1;
  const came = 1 + log.filter((x) => x.on && x.mac !== me.mac && Math.abs(x.at - since) < 5 * M && x.at >= since - 5 * M && (((e.guard || {}).held || {})[x.mac] || all[x.mac])).length; if (came < 2) return [];
  return about.map((c) => about.filter((o) => Math.abs(left(o) - left(c)) < 15 * M)).find((x) => x.length === came && since - left(x[0]) < 2 * DAY) || [];
}
function keptBack(rows, it, apart, shut, since) {
  const about = (c) => { const at = lastHere([c.mac].concat(c.others || [])); return at ? at > Date.now() - 60 * 86400000 : shutNow(c) && !!(c.renamed || c.nickname); }; // one that has been in a drawer for months isn't walking about
  const e = eeroData(), mine = it ? groupsOf(it) : [], ids = [].concat(...e.groups.map((g) => g.macs), Object.keys(e.bl || {}).filter(alone), rows.filter(shutNow).map((c) => c.mac)).map((m) => rowOf(rows, nowAs(m)));
  return [...new Map(ids.filter(Boolean).map((c) => [c.mac, c])).values()].filter((c) => c.mac !== (it || {}).mac && !c.isNew && !always(c.mac) && !fixed(c) && !(apart || {})[c.mac] && !((e.guard || {}).with || {})[c.mac] && mayMove(c) && about(c) &&
    ((shutNow(c) && !(it && shutNow(it))) || (!shut && c.type !== 'computer' && groupsOf(c).some((g) => !mine.includes(g)) && !(since && !c.connected && new Date(c.lastSeen || 0) < since - 3600000))));
}
// Every phone that made up the same address for itself as this one: the same phone, for sure. First one that is blocked, then one in a group, then one with a name.
function sameOwn(rows, me, apart) {
  const all = eeroData().own || {}, mine = all[me.mac]; if (!mine) return [];
  const l = Object.keys(all).filter((m) => m !== me.mac && all[m].some((a) => mine.includes(a))).map(nowAs).filter((m) => m !== me.mac && !(apart || {})[m]).map((m) => rowOf(rows, m));
  const rank = (c) => (shutNow(c) ? 4 : 0) + (groupsOf(c).length ? 2 : 0) + (c.renamed || c.nickname ? 1 : 0) - (c.isNew ? 8 : 0);
  return [...new Set(l)].filter((c) => c && c.mac !== me.mac).sort((a, b) => rank(b) - rank(a));
}
// A new iPhone comes on the Wi-Fi with its real address while it is being set up, and with a private one from then on. So one phone was two new devices, one after the
// other: an Apple phone that first came at its real address today, and was gone from it (for an hour at most) when this one turned up, is this one. eero can still
// show it there for a while. sure: it calls itself the same, or it went just then. firsts: when each address was first seen.
function wasSetUp(rows, me, at, firsts, apart) {
  if (!me.private || !/^(phone|generic)$/.test(me.type || 'generic') || brand(me) === 'android') return null;
  const h = loose(me.host), own = ownName(me.host), num = (x) => !ownName(x) && /\d/.test(x), gap = (c) => new Date(c.lastSeen) - at;
  const same = (c) => (own ? ownName(c.host) === own : num(h) && loose(c.host) === h), other = (c) => (own ? !!ownName(c.host) && ownName(c.host) !== own : num(h) && num(loose(c.host)) && loose(c.host) !== h);
  const l = rows.filter((c) => c.mac !== me.mac && !c.private && !c.listed && !c.always && !c.quiet && c.type === 'phone' && brand(c) === 'apple' && !(apart || {})[c.mac] && firsts(c.mac) && at > firsts(c.mac) && at - firsts(c.mac) < 12 * 3600000 && c.lastSeen && gap(c) > -3600000 && gap(c) < 15 * 60000 && !other(c));
  const it = l.length === 1 ? l[0] : l.filter(same).length === 1 ? l.filter(same)[0] : null;
  return it && Object.assign({}, it, { sure: same(it) || Math.abs(gap(it)) < 15 * 60000 });
}
const firstSeen = (m) => { const e = eeroData(), t = (e.everOn || {})[m]; return t > 1 ? t : +(((e.log || []).find((x) => x.mac === m && x.first) || {}).at || 0); };
// What a phone calls itself, without the words that are on any phone: "Annas-iPhone" and "Annas Phone" are both "anna", and "iPhone-4" and "Galaxy-S23" say nothing ('').
// iPhones without a name of their own number themselves as they meet on a Wi-Fi, and a visitor's gets a number that is free because its owner is out. So a number
// alone never says whose phone it is.
const ANYONE = /^(i?phone|ipad|android)\d*$/, MODEL = /^(oppo|galaxy|samsung|pixel|google|xiaomi|redmi|huawei|honor|oneplus|nokia|motorola|moto|vivo|realme|android|sm[a-z]\d|cph\d)/;
function ownName(s) { const l = loose(String(s || '').replace(/['’]s\b/gi, 's')), k = MODEL.test(l) ? '' : l.replace(/(i?phone|i?pad|mobile|pro|max|plus|mini|air|\d+)/g, '').replace(/s$/, ''); return k.length > 2 ? k : ''; }
const brand = (c) => { const t = [c.host, c.maker, c.name, c.model].join(' '); return /\bi ?(phone|pad)|apple/i.test(t) ? 'apple' : /oppo|galaxy|samsung|pixel|google|xiaomi|redmi|huawei|oneplus|nokia|motorola|android/i.test(t) ? 'android' : ''; };
// A new phone: really new, or one of the house at another address? me and rows with host: what each calls itself. at: when it turned up. again: when it was here
// before (it was cleared off the list). near: who dropped off just as it came. apart: known phones that were here at the same time as it, so it can't be those.
// set: the phone that was just being set up and is most likely this one. or: who it could be instead (keptBack). { text, could: addresses it may well be (a button each) }.
function clueFor(rows, me, at, again, near, apart, set, or, first) {
  const and = (l, w) => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' ' + w + ' ' + l[l.length - 1], names = (l, w) => and([...new Set(l.map((c) => c.name))], w);
  const day = (t) => { const d = new Date(t), h = d.toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }); return (d.toDateString() === new Date().toDateString() ? 'today' : d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long' })) + ' at ' + h; };
  const mine = rows.filter((c) => c.mac !== me.mac && !c.isNew && (c.renamed || c.nickname) && c.type === 'phone' && !fixed(c) && !(brand(c) && brand(me) && brand(c) !== brand(me)));
  const before = again ? 'It was here before' + (again > 1 ? ', last ' + day(again) : '') : '';
  const call = ownName(me.host), h = loose(me.host), anyone = !h || ANYONE.test(h), mac = (l) => l.map((c) => c.mac), shut = (or || []).filter(shutNow).slice(0, 3), who = shut.length ? shut : (or || []).slice(0, 3);
  // Blocked right now, and nobody can say where it is: said, or a phone gets round its block with a new address and a kind hand.
  const why = shut.length ? (shut.length > 1 ? 'those are' : 'that one is') + ' blocked right now' : 'not here right now', also = (text, l) => { const o = who.filter((c) => !l.includes(c)); return { text: text + (o.length ? '. Or ' + names(o, 'or') + (anyone ? '' : ' under that name') + ': ' + why : ''), could: mac(l.concat(o)) }; };
  if (first && first.length) return also('Probably ' + names(first, 'or') + ' with a new address: dropped off just as this one came', first);
  if (shut.length && anyone && !set) return { text: (before ? before + '. A visitor' : 'Someone new') + ', or ' + names(shut, 'or') + ' with a new address: ' + why, could: mac(shut) };
  if (!/^(phone|generic)$/.test(me.type || 'generic') || !mine.length) return shut.length ? also('Someone new: it calls itself "' + me.host + '"', []) : again > 1 ? { text: before, could: [] } : null;
  const same = anyone ? [] : mine.filter((c) => !apart[c.mac] && (call ? ownName(c.host) === call || ownName(c.name) === call : loose(c.host) === h));
  if (same.length === 1) return also(call ? 'Probably ' + same[0].name + ' with a new address: it calls itself "' + me.host + '"' : 'Someone new, or ' + same[0].name + ' with a new address: both call themselves "' + me.host + '"', same);
  const setUp = set && !apart[set.mac] && mine.find((c) => c.mac === set.mac); if (setUp) return also((set.one ? 'Probably ' : 'Someone new, or ') + set.name + ': a new iPhone changes its Wi-Fi address once, after it\'s set up', [setUp]);
  if (again) return also(before + '. A visitor, or one of your phones', []);
  if (!anyone) return also('Someone new: it calls itself "' + me.host + '"', []);
  const could = mine.filter((c) => !apart[c.mac]), gone = could.filter((c) => !c.connected && (near || []).includes(c.name));
  if (gone.length && gone.length < 3) return { text: 'Someone new, or ' + names(gone, 'or') + ' with a new address: ' + (gone.length === 1 ? 'that one' : 'those') + ' dropped off just as this one came', could: mac(gone) };
  if (could.length) return { text: 'Someone new, or one of your phones with a new address', could: [] };
  return { text: 'Someone new: your own phones are all here as well', could: [] };
}
// Which phone (or computer) of the house a new one is, sure enough to do it without asking: it calls itself after one single one that is away ("Annas-iPhone"). Until it's
// allowed it is blocked, so nothing gets out of a group this way. Should it be wrong, both turn up together one day, and then it is put right (twoAfterAll).
function itIs(rows, me, apart, again) {
  const who = me.type === 'computer' && !again && me.connected ? person(me.host) : '';
  if (who) { const l = rows.filter((c) => c.mac !== me.mac && !c.isNew && (c.renamed || c.nickname) && c.type === 'computer' && !apart[c.mac] && !fixed(c) && fits(c, me) && (person(c.host) === who || person(c.name) === who)); return l.length === 1 && !l[0].always ? l[0] : null; }
  const own = ownName(me.host); if (!own || again || !me.connected || !/^(phone|generic)$/.test(me.type || 'generic')) return null;
  const l = rows.filter((c) => c.mac !== me.mac && !c.isNew && (c.renamed || c.nickname) && c.type === 'phone' && !apart[c.mac] && !fixed(c) && (ownName(c.host) === own || ownName(c.name) === own));
  return l.length === 1 && !l[0].always ? l[0] : null; // (it may still show as connected: reallyGone)
}
// A phone the hub took for one of the house, and that one is here too, for minutes on end: two phones after all.
function twoAfterAll(dev, clients, ctx) {
  const auto = eeroData().auto || {}, on = (m) => clients.find((c) => macKey(c.mac) === m && c.connected), t = Date.now();
  for (const [m, x] of Object.entries(auto)) {
    const a = on(m), b = on(x.was); if (!a || !b || reallyGone({ mac: x.was, connected: true })) { delete x.both; continue; } // (eero can show an old address for a good while)
    x.both = x.both || t;
    const fresh = [a, b].every((c) => new Date(c.last_active || 0) - x.both > 2 * 60000), sure = isHere(m, x.both + 3000) && isHere(x.was, x.both + 3000) && a.ip !== b.ip; // both say so themselves
    if (movingBack.has(m) || (!sure && t - x.both < (fresh ? 4 : 12) * 60000)) continue;
    movingBack.add(m); setTimeout(() => module.exports.action(dev, 'notSame', { mac: m }, ctx).catch((err) => console.error('[eero] could not take two phones apart: ' + err.message)).then(() => movingBack.delete(m)), 0);
  }
}
// Asked for on Christmas Eve 2026, once: everything that was blocked and isn't here, off the list too, so the Internet page starts afresh.
function startAfresh(dev, guard, ctx) {
  const e = eeroData(); if (e.afresh === true || (e.afresh || 0) >= 5 || !guard.on || guard.blind || !security.hasPin()) return;
  const macs = dev.state.clients.filter((c) => !c.connected && !c.always && (c.listed || ((c.paused || c.isNew) && !c.renamed && !c.nickname)) && !e.groups.some((g) => [c.mac].concat(c.others || []).some((m) => g.macs.includes(m)))).map((c) => c.mac);
  if (!macs.length) { e.afresh = true; return; } // also what eero hadn't let go of the first time
  e.afresh = (e.afresh || 0) + 1;
  setTimeout(() => module.exports.action(dev, 'clearClients', { macs, blocked: true }, ctx).then(() => { console.log('[eero] started afresh: ' + macs.length + ' cleared'); }, (err) => console.error('[eero] could not start afresh: ' + err.message)), 0);
}
// Asked for on Christmas Day 2026, once: a phone of the house gave up its real address for a private one, and came up as a new one. It is the same phone, so its name
// (and group, room, internet) comes along, whatever was tapped on its card meanwhile. Both addresses are only here as a fingerprint: the new one, and the one before.
const SAME = (process.env.HUB_EERO_SAME || 'a07c80ef-e1e1b4f7').split('-'), print = (m) => crypto.createHash('sha256').update('hub ' + m).digest('hex').slice(0, 8);
async function sameOnce(dev, ctx, key = 'sameOnce', now = SAME[0], is = (m) => print(m) === SAME[1]) {
  const e = eeroData(), rows = dev.state.clients, me = rows.find((c) => print(c.mac) === now); if (e[key] === true || (e[key] || 0) >= 20 || !me || movingBack.has(me.mac)) return;
  const was = (rows.find((c) => is(c.mac)) || {}).mac || Object.keys(e.lastAs || {}).find(is); if (!was || was === me.mac) return;
  const name = (e.names || {})[was] || (rows.find((c) => c.mac === was) || e.lastAs[was]).name; e[key] = (e[key] || 0) + 1; movingBack.add(me.mac);
  try {
    const moved = e.moved || {}, other = Object.keys(moved).find((m) => moved[m] === me.mac && m !== was); // taken for another one with the button on the card: that one gets its name back
    const typed = !other && (me.renamed || (me.nickname && !PLAIN.test(me.nickname))) ? me.name : '';
    if (other) { delete moved[other]; for (const k of ['names', 'namesWas']) if (e[k]) delete e[k][me.mac]; await nameClient(dev, other, me.name); }
    await module.exports.action(dev, 'samePhone', { mac: me.mac, was }, ctx);
    if (typed && loose(typed) !== loose(name)) await nameClient(dev, me.mac, typed); // a name typed since then counts
    e[key] = true; e.whoseSaid = { at: Date.now(), title: typed || name, text: 'That new phone was this one, with a new Wi-Fi address. It has its name back.', mac: me.mac, quiet: true }; store.save();
  } catch (err) { console.error('[eero] could not give a phone its name back: ' + err.message); } finally { movingBack.delete(me.mac); }
}
// Asked for on Christmas Day 2026, once: the Nintendo that had just come is one of the kids', and is called after them as their phone is ("Mias Phone": "Mias Nintendo
// Switch"). The newest one, unless it was given a name in the meantime. Whose it is: a print of the first word of that phone's name, as for SAME.
const KID = process.env.HUB_EERO_KID || '970af379', NINTENDO = Number(process.env.HUB_EERO_NINTENDO) || Date.parse('2026-12-25T04:30:00Z');
async function nintendoOnce(dev) {
  const e = eeroData(), rows = dev.state.clients; if (e.nintendoOnce) return;
  const word = rows.concat(Object.values(e.lastAs || {})).map((c) => String(c.name || '').trim().split(/\s+/)[0]).find((w) => print(loose(w)) === KID);
  const it = rows.filter((c) => /nintendo/i.test(c.maker) && firstSeen(c.mac) < NINTENDO).sort((a, b) => firstSeen(b.mac) - firstSeen(a.mac))[0]; if (!word || !it) return;
  e.nintendoOnce = true; store.save();
  if (!it.renamed && !it.nickname) await nameClient(dev, it.mac, word + ' Nintendo Switch');
}
// And on 26 December: that phone's address was read off the phone itself (ITS), so it is the one with its name, whatever the hub had made of it.
const isKids = (name) => /phone/i.test(name || '') && print(loose(String(name).trim().split(/\s+/)[0])) === KID;
function itsOnce(dev, ctx) {
  const e = eeroData(), rows = dev.state.clients, me = ITS() && rows.find((c) => print(c.mac) === ITS()); if (!me || e.itsOnce === true) return;
  if ((me.renamed || me.nickname) && isKids(me.name)) { e.itsOnce = true; store.save(); return; }
  const was = rows.find((c) => c.mac !== me.mac && !c.connected && isKids(c.name) && !/\(old address\)/.test(c.name)); if (was) return sameOnce(dev, ctx, 'itsOnce', ITS(), (m) => m === was.mac);
}
// Whose it is, by its name: "Mias Phone", "Mia's iPhone 12" and "Mias MacBook Air" are all "mia".
const WHAT = /\b(i ?phone|i ?pad|phone|mobile|tablet|mac ?book|i?mac|chrome ?book|laptop|notebook|computer|desktop|pc|watch|nintendo|switch|play ?station|xbox|ps\d|tv|pro|max|plus|mini|air|neo|studio|lite|se|\d+(st|nd|rd|th)?|old|new|address|the|my)\b/gi;
const person = (name) => { const n = String(name || '').trim(), k = PLAIN.test(n) || CLEAR.test(n) ? '' : loose(n.replace(/['’]s\b/gi, 's').replace(WHAT, ' ')).replace(/s$/, ''); return k.length > 2 ? k : ''; };
// Asked for on 26 December 2026, once: a child's phone had internet while the children were blocked. A phone that is in no group, of somebody whose other devices are in the
// children's group, goes in there as well.
function kidsOnce(dev, ctx) {
  const e = eeroData(); if (e.kidsOnce === true || (e.kidsOnce || 0) >= 10 || !e.sync) return;
  const rows = dev.state.clients, g = e.groups.filter((x) => /kid|child|boys|girls|teen/i.test(x.name) && x.macs.length)[0], who = new Set(((g || {}).macs || []).map((m) => person((rowOf(rows, m) || {}).name)).filter(Boolean));
  const other = new Set([].concat(...e.groups.filter((x) => x !== g).map((x) => x.macs)).map((m) => person((rowOf(rows, m) || {}).name))); // (somebody with a group of their own: left as it is)
  const l = rows.filter((c) => c.type === 'phone' && !c.isNew && (c.renamed || c.nickname) && !groupsOf(c).length && !always(c.mac) && who.has(person(c.name)) && !other.has(person(c.name)));
  if (!l.length) { if (g && e.groups.some((x) => x.macs.length)) e.kidsOnce = (e.kidsOnce || 0) + 1; return; } // looked for a few times: eero may not have listed it at first
  if (movingBack.has(l[0].mac)) return;
  e.kidsOnce = (e.kidsOnce || 0) + 1; movingBack.add(l[0].mac);
  setTimeout(() => module.exports.action(dev, 'moveClient', { mac: l[0].mac, groupId: g.id }, ctx).then(() => { console.log('[eero] put a phone in the children\'s group, once'); }, (err) => console.error('[eero] could not put a phone in its group: ' + err.message)).then(() => movingBack.delete(l[0].mac)), 0);
}
// Two devices for sure? c: the new one, o: one of ours. Both answered in turn, or that one still answered at its own address just after this one had come. Going by
// eero alone only after a good while, as it goes on showing one that has left.
const both = new Map(); // 'c|o' -> since when eero shows both
function twoOf(c, o, since) {
  const t = Date.now(), k = c.mac + '|' + o.mac; if (!c.connected || !o.connected) { both.delete(k); return false; }
  const from = both.get(k) || t, late = (x) => new Date(x.lastSeen || 0) - from > lagMs() - 2 * 60000; both.set(k, from);
  return o.ip !== c.ip && (inTurn(c.mac, o.mac) || (t - since < 4 * 60000 && !nobody.has(c.mac) && isHere(o.mac, since - 2000)) || (t - from >= lagMs() && t > from && late(c) && late(o)));
}
// Looked at again each time while it waits to be allowed. Two at once are two phones, but just after a change eero still shows the old one for some minutes.
const failed = new Map(), isIt = new Map(), soon = new Set(); // isIt: a new one -> { it: the phone of the house that it is, sure }; soon: known in a moment, so glance asks for another look
// Which of them it is: the one that went off just as this one came, when the others had been off for hours by then. Only among those that are in the same group and just as blocked: is it
// another one after all, it has the wrong name for a while, but never internet that it shouldn't have. (Put right by twoAfterAll, or "No, it isn't" in its window.)
function justLeft(l, w) {
  const same = (c) => groupsOf(c).map((g) => g.id).sort().join() + shutNow(c), seen = (c) => +new Date(c.lastSeen || 0), [a, b] = l.slice().sort((x, y) => seen(y) - seen(x));
  if (!b || w.old || w.weak || !groupsOf(a).length || l.some((c) => c.connected || !seen(c) || same(c) !== same(a)) || seen(a) - seen(b) < 3 * 3600000) return null;
  return seen(a) > w.at - 15 * 60000 && seen(a) < w.at + 3 * 60000 ? a : null;
}
// Asked for on 26 December 2026, once: one of two was turned off on purpose at this time, to see which is which. It is the one that had been away longest at its own address. Did the one that
// isn't clear go off then, it is that one, and otherwise it is the other. -> the one it is, null (doesn't say), or 0: too soon.
const ITS = () => (process.env.HUB_EERO_ITS === undefined ? 'd426ee8d' : process.env.HUB_EERO_ITS); // the address of the other one, as a fingerprint
const OFF_AT = Number(process.env.HUB_EERO_OFF_AT || Date.UTC(2026, 11, 26, 2, 14)), OFF_MS = 20 * 60000;
function turnedOff(l, w, m, me) {
  const t = Date.now(), seen = (c) => +new Date(c.lastSeen || 0), [a, b] = l.slice().sort((x, y) => seen(y) - seen(x)); if (l.length !== 2 || w.at > OFF_AT || t < OFF_AT - 5 * 60000 || t > OFF_AT + 2 * DAY) return null;
  if (l.some((c) => c.connected || !seen(c)) || seen(b) > OFF_AT - 3 * 3600000) return null;
  if (ITS()) return print(m) === ITS() ? a : b; // read off the other phone itself
  const log = (eeroData().log || []).filter((x) => x.mac === m && x.at > OFF_AT - 5 * 60000), off = log.some((x) => !x.on && x.at < OFF_AT + OFF_MS); if (off) return b;
  return t < OFF_AT + OFF_MS ? 0 : me.connected ? a : null;
}
// One of ours, but not clear which one: guard.with = { address: { of: the ones it can be, n: how many that were at first, at: since when, old: it was let in before, name: what it was
// called then, weak: little is known } }. It's blocked and let back together with them (along), without a card. Who turns up at their own address drops out, and the one that is left is it. Nobody
// left: somebody new after all, so now it is asked about.
function withThem(rows, guard) {
  const all = guard.with, t = Date.now(), anew = [];
  for (const [m, w] of Object.entries(all)) {
    const me = rows.find((c) => c.mac === m); if (guard.held[m] || nowAs(m) !== m || always(m) || (me ? groupsOf(me).length : t - w.at > 14 * DAY)) { delete all[m]; continue; } // it's clear whose it is, or long gone
    if (!me) continue;
    const a = guard.apart[m] = guard.apart[m] || {}; for (const x of w.of) { const o = rowOf(rows, nowAs(x)); if (o && twoOf(me, o, w.at)) a[o.mac] = 1; }
    let l = [...new Set(w.of.map(nowAs))].map((x) => rowOf(rows, x)).filter((o) => o && o.mac !== m && !a[o.mac] && fits(o, me)), named = false;
    const called = me.renamed || (me.nickname && !PLAIN.test(me.nickname)) ? me.name : '';
    if (called && called !== w.name) { // given a name since then: one of these, or somebody else (believed once none of these is blocked: a name is no way round a block)
      const o = l.find((x) => bearer(x.name, x.type) && bearer(x.name, x.type) === bearer(called, me.type)); if (o && (shutNow(o) || !l.some(shutNow))) { l = [o]; named = true; } else if (!l.some(shutNow)) { delete all[m]; continue; }
    }
    const told = turnedOff(l, w, m, me), just = told === null ? justLeft(l, w) : told; if (just && !fixed(just) && (told || me.connected || me.listed)) { isIt.set(m, { it: just, sure: false }); w.of = l.map((o) => o.mac); continue; }
    w.of = l.map((o) => o.mac);
    if (!l.length) { // (let in by somebody before: then it stays so, and it isn't any of these)
      delete all[m]; if (w.old) guard.met = Object.assign(guard.met || {}, { [m]: Object.assign((guard.met || {})[m] || {}, a) }); else if (me.connected && !nobody.has(m)) { hold(guard, m); me.isNew = true; anew.push(m); } else delete guard.known[m]; continue;
    }
    // One left: that's it. Was there only one from the start, then after two hours. When all that is known is that it's away, on another day (a visitor has gone home by then).
    if (l.length === 1 && !always(l[0].mac) && (named || !fixed(l[0])) && (named || (w.weak ? ((eeroData().days || {})[m] || []).length > 1 : w.n > 1 || t - w.at > 2 * 3600000)) && (me.connected || me.listed)) isIt.set(m, { it: l[0], sure: false });
  }
  return anew;
}
// Somebody is blocked, and this one has internet: it was let in once, and was never here at the same time as that one. So it may be that one, at an address that somebody allowed
// before. Without a name it goes along with the block, and nobody is asked; also with one, when it came and went each time just as that one went and came. With the name of
// somebody who doesn't live here: asked about, once. guard.met = { address: { a blocked one: 1 } }: two phones for sure, or somebody has said so.
function doubts(rows, guard, own) {
  const e = eeroData(), t = Date.now(), all = guard.met = guard.met || {}, asks = guard.doubt = guard.doubt || {}, back = [];
  for (const m of Object.keys(all)) if (!guard.known[m] && !guard.held[m]) delete all[m];
  for (const [m, l] of Object.entries(asks)) {
    if (guard.held[m] && l.some((x) => { const o = rowOf(rows, nowAs(x)); return o && shutNow(o) && !fixed(o); })) continue;
    if (guard.held[m]) { delete guard.held[m]; guard.known[m] = 1; back.push(m); } else if (guard.known[m]) for (const x of l) (all[m] = all[m] || {})[x] = 1; // nobody is blocked any more: on again. Or somebody let it in
    delete asks[m];
  }
  const shut = Object.entries(blockedNow()).map(([m, macs]) => { const r = rowOf(rows, m); return r && Object.assign({ macs }, r); }).filter((r) => r && !r.isNew && personal(r) && lastHere(r.macs) > t - 14 * DAY);
  const log = e.log || [], enough = log.length > 0 && t - log[log.length - 1].at > 3 * 3600000; // "never at the same time" says nothing yet when the hub has only just begun to keep that
  if (shut.length && enough && !guard.blind) for (const c of rows) {
    const m = c.mac, g = guard; if (!c.connected || c.paused || c.isNew || !g.known[m] || g.with[m] || g.held[m] || always(m) || own.has(c.ip) || (e.hubNames || {})[m] || !personal(c) || groupsOf(c).length || (g.free || {})[m] || shut.some((r) => r.macs.has(m))) continue;
    const olds = new Set([m].concat(c.others || [], Object.keys(e.moved || {}).filter((x) => nowAs(x) === m))), met = all[m] = all[m] || {}, l = shut.filter((r) => {
      if (!fits(r, c) || [...r.macs].some((x) => met[x])) return false; if (!together(olds, r.macs)) return true; met[r.mac] = 1; return false; });
    if (!l.length) continue;
    // One of ours is about at an address that isn't sorted out yet (guard.with), and was here at the same time as this one: that is where they are, so this isn't them.
    if (Object.entries(g.with).filter(([x, w]) => w.of.some((y) => l.some((r) => r.macs.has(y))) && together(olds, [x])).length >= l.length) { for (const r of l) met[r.mac] = 1; continue; }
    const name = c.renamed || (c.nickname && !PLAIN.test(c.nickname)) ? c.name : '', came = ((e.log || []).find((x) => x.mac === m && x.on) || {}).at || 0, rang = rangAt(came), it = l.filter((r) => swaps(olds, r.macs) > 1);
    if (it.length !== 1 && c.type === 'computer') continue; // (two computers are seldom on at the same time)
    if (it.length === 1 || (!name && !rang)) { const of = it.length === 1 ? it : l; g.with[m] = { of: of.map((r) => r.mac), n: of.length, at: t, old: 1, name: name || undefined }; continue; }
    if (!name || rang || ours(c) || !/^(phone|tablet)$/.test(c.type)) continue;
    const ask = l.filter((r) => !fixed(r)); if (!ask.length) continue; // (somebody with a name, and the only one it could be never changes: not asked about)
    asks[m] = ask.map((r) => r.mac); hold(g, m); c.isNew = true;
  }
  return back;
}
// -> { off: they have to wait now, on: they needn't any more }
function clues(dev, guard, clients, own) {
  const e = eeroData(), held = guard.held, apart = guard.apart = guard.apart || {}, first = !guard.with, all = guard.with = guard.with || {}, calls = {}, t = Date.now(), at = (m) => dev.state.clients.find((c) => c.mac === m); isIt.clear(); soon.clear();
  if (first) { for (const m of Object.keys(apart)) delete apart[m]; guard.since = t; } // once: worked out too quickly before
  for (const m of Object.keys(apart)) if (!held[m] && !all[m]) delete apart[m];
  for (const l of [guard.then || {}, guard.rang || {}]) for (const m of Object.keys(l)) if (!held[m]) delete l[m];
  for (const c of clients) calls[macKey(c.mac)] = callsItself(c);
  const rows = dev.state.clients.map((c) => Object.assign({}, c, { host: calls[c.mac] })), on = doubts(rows, guard, own), off = withThem(rows, guard).concat(Object.keys(guard.doubt));
  for (const m of off) if (at(m)) at(m).isNew = true; for (const m of on) if (at(m)) at(m).isNew = false;
  const waiting = dev.state.clients.filter((c) => c.isNew && held[c.mac]).sort((a, b) => held[a.mac] - held[b.mac]), sets = {}, from = {}, taken = new Set();
  for (const c of waiting) {
    const a = apart[c.mac] = apart[c.mac] || {}, since = held[c.mac], me = rows.find((x) => x.mac === c.mac); if (rangAt(since) && t - since < 40 * 60000) (guard.rang = guard.rang || {})[c.mac] = 1;
    for (const o of rows) if (!o.isNew && !a[o.mac] && twoOf(me, o, since)) a[o.mac] = 1;
    const set = from[c.mac] = wasSetUp(rows, me, since, firstSeen, a); if (set) sets[set.mac] = (sets[set.mac] || 0) + 1;
  }
  for (const c of waiting) {
    const a = apart[c.mac], since = held[c.mac], here = t - since, again = (guard.again || {})[c.mac], me = rows.find((x) => x.mac === c.mac), set = from[c.mac], one = !!set && sets[set.mac] === 1; // two that could be it: asked
    if (guard.doubt[c.mac]) { const l = guard.doubt[c.mac].map((m) => rowOf(rows, nowAs(m))).filter(Boolean); c.soon = false; c.doubt = true; c.clue = { text: 'Is that really ' + c.name + '? It could be ' + l.slice(0, 3).map((o) => o.name).join(' or ') + ' at another address: blocked right now', could: l.slice(0, 3).map((o) => o.mac) }; continue; }
    // By what it made up for itself (sure). Or by what it calls itself, whenever it comes home, or as the phone that was just being set up (never at an address from before: again).
    // Somebody who is blocked right now can call itself anything: then a person looks at it (or).
    const sure = c.connected && sameOwn(rows, me, a)[0], it = sure || (one && set.sure && !again && set) || itIs(rows, me, a, again), or = sure || !mayMove(me) ? [] : keptBack(rows, it, a, true, it === set && since).filter((r) => fits(r, me));
    const quiet = c.quiet && !(since < guard.since && t - guard.since < 10 * 60000); // (once: dismissed while the hub still asked about our own)
    // It calls itself after one that dropped off just as it came: that one, whoever else is blocked. (Followed once nobody answers at the address before: newButKnown.)
    const beside = it && !sure && !shutNow(it) && (it.connected || hops(it) || Math.abs(new Date(it.lastSeen || 0) - since) < 4 * 60000);
    const v = it ? (or.length && !beside ? { ask: 1 } : { it }) : saysNobody(me) ? judge(rows, me, since, a, taken) : { ask: 1 };
    if (v.it && (sure || !quiet || shutNow(v.it))) { isIt.set(c.mac, { it: v.it, sure: !!sure }); taken.add(v.it.mac); }
    else if (v.with && !quiet) { all[c.mac] = { of: v.with.map((x) => x.mac), n: v.with.length, at: since, weak: v.weak }; delete held[c.mac]; delete (guard.quiet || {})[c.mac]; guard.known[c.mac] = 1; c.isNew = c.quiet = false; c.clue = null; continue; }
    if (v.wait) soon.add(c.mac);
    c.soon = here < lagMs() && ((!!v.it && isIt.has(c.mac)) || !!v.wait || !!nobody.has(c.mac)); // no card for it: done in a moment, or it has left already
    c.clue = clueFor(rows, me, since, again, c.maybe, a, set && Object.assign({ one }, set), or, v.first);
  }
  for (const c of dev.state.clients) if (all[c.mac]) c.withMacs = all[c.mac].of.slice();
  for (const c of dev.state.clients) if (all[c.mac]) c.with = all[c.mac].of.map((m) => (rowOf(rows, m) || {}).name).filter(Boolean);
  return { off, on };
}
// What came out of that, at once: those that go along with one of ours have no internet as long as one of them has none, and are back on together with them.
async function settle(dev, guard, pause, { off, on }) {
  const rows = dev.state.clients, no = [];
  for (const c of rows) {
    const w = guard.with[c.mac], shut1 = w ? w.of.some((m) => { const o = rowOf(rows, m); return o && shutNow(o); }) : off.includes(c.mac) ? true : on.includes(c.mac) ? false : null; if (shut1 === null || c.listed || (!c.connected && (w || shut1))) continue;
    if (w && shut1) no.push(c); else if (shut1 !== c.paused) await pause(c.mac, shut1).then(() => { c.paused = shut1; }, (err) => { if (err.loggedOut) throw err; console.error('[eero] could not ' + (shut1 ? 'block' : 'let on') + ' one that goes along with others: ' + err.message); });
  }
  const not = no.length ? await shut(dev, no.map((c) => c.mac), 'with') : [], bl = eeroData().bl || {}; for (const c of no) if (bl[c.mac]) bl[c.mac].root = guard.with[c.mac].of.find((m) => { const o = rowOf(rows, m); return o && shutNow(o); });
  for (const c of no) { if (!not.includes(c.mac)) { c.listed = c.paused = true; c.connected = false; } else if (!c.paused) await pause(c.mac, true).then(() => { c.paused = true; }, (err) => { if (err.loggedOut) throw err; }); }
}
// Nobody is without internet by accident: a pause that this hub once put on, on a device that is allowed, and that nobody and nothing asks for any more, is lifted. (One put on in the
// eero app isn't the hub's to lift.) e.mine = { address: when }: see call(). e.mild: blocked by hand, but eero would only pause it.
async function noLeftovers(dev, guard, pause) {
  const e = eeroData(), mine = e.mine || {}, rows = dev.state.clients, al = along(rows), want = new Set([].concat(...Object.values(blockedNow()).map((x) => [...x]), [...al.keys()], Object.keys(guard.held), Object.keys(e.cleared || {}), Object.keys(e.mild || {}).map(nowAs), Object.keys(e.mild || {}), Object.keys(e.bl || {}).filter((m) => !e.bl[m].back)));
  for (const c of rows) {
    const m = c.mac, w = (guard.with || {})[m]; if (!c.paused && Date.now() - mine[m] > 10 * 60000) delete mine[m]; // (let on in the eero app)
    if (!c.paused || c.listed || c.isNew || !mine[m] || !guard.known[m] || want.has(m) || want.has(nowAs(m)) || movingBack.has(m) || (w && w.of.some((x) => { const o = rowOf(rows, x); return o && shutNow(o); }))) continue;
    await pause(m, false).then(() => { c.paused = false; console.log('[eero] a block that was left over is lifted'); }, (err) => { if (err.loggedOut) throw err; });
  }
}
function newButKnown(dev, held, clients, ctx) {
  const e = eeroData(), g0 = e.guard || {}, found = [];
  for (const [m, { it, sure }] of isIt) {
    const me = dev.state.clients.find((c) => c.mac === m); if (!me || !(held[m] || (g0.with || {})[m]) || movingBack.has(m) || Date.now() - failed.get(m) < 2 * 60000) continue;
    if (sure || reallyGone(it)) found.push({ m, me, it, sure });
  }
  // One that was let in at more than one address: one phone again. Without a name here it becomes the one that has a name, or a group, or a block. And what is left of it
  // at another address, also when it waits there to be allowed, goes off the list: should it ever be back at that one, the hub knows who it is (backAgain).
  const plain = (c) => !c.renamed && !c.nickname && !groupsOf(c).length && !shutNow(c);
  for (const c of dev.state.clients) if (c.connected && !c.isNew && !always(c.mac) && !movingBack.has(c.mac)) {
    const l = sameOwn(dev.state.clients, c).filter((x) => !x.connected), it = plain(c) && l.find((x) => !x.isNew && !plain(x)); if (it) { found.push({ m: c.mac, me: c, it, sure: true }); continue; }
    for (const x of l) if (x.isNew || plain(x)) for (const m of [x.mac].concat(x.others || [])) { moveOn(m, c.mac); if (g0.known) g0.known[m] = 1; for (const k of ['held', 'quiet', 'maybe', 'apart', 'again', 'shut', 'with']) if (g0[k]) delete g0[k][m]; }
  }
  for (const { m, me, it, sure } of found) {
    const both = found.filter((x) => x.it.mac === it.mac); if (both.length > 1 && !(sure && both.filter((x) => x.sure).length === 1)) continue; // two that could be it: asked
    if (it.isNew) { // that one was still waiting itself: this one waits in its place (dismissed: so is this one, when it's sure)
      if (sure && it.quiet) (g0.quiet = g0.quiet || {})[m] = 1;
      (e.cleared = e.cleared || {})[it.mac] = { at: Date.now(), seen: +new Date(it.lastSeen || 0) || 0, left: true }; for (const k of ['known', 'held', 'quiet', 'maybe', 'apart']) if (g0[k]) delete g0[k][it.mac];
      store.save(); continue;
    }
    const w = (g0.with || {})[m] || {}, bare = !(it.renamed || it.nickname), now = Object.assign({ was: it.mac, name: it.name, host: callsItself(clients.find((c) => macKey(c.mac) === m) || {}), at: Date.now() }, w.old ? { old: 1, before: w.name || '' } : {}); movingBack.add(m);
    setTimeout(() => module.exports.action(dev, 'samePhone', { mac: m, was: it.mac, bare }, ctx).then(() => {
      if (!bare) (e.auto = e.auto || {})[m] = now;
      store.save(); console.log('[eero] followed a phone to its new address');
    }).catch((err) => { failed.set(m, Date.now()); console.error('[eero] could not follow a phone to its new address: ' + err.message); }).then(() => movingBack.delete(m)), 0);
  }
}
// Its name went to a new address, and the phone at the one before is still here long after: somebody has a new phone, and the old one is still used. Two phones, so
// two names. (What the hub did by itself is put right in twoAfterAll.)
const oldName = (n) => (/\b(i?phone|mobile|tablet|ipad)\b/i.test(n) ? n.replace(/\b(i?phone|mobile|tablet|ipad)\b/i, (w) => (/^[A-Z]/.test(w) ? 'Old ' : 'old ') + w) : n + ' (old phone)');
const bothHere = new Map();
function oldPhones(dev, clients, ctx) {
  const e = eeroData(), moved = e.moved || {}, at = e.movedAt = e.movedAt || {}, t = Date.now(), on = (m) => clients.find((c) => macKey(c.mac) === m && c.connected);
  for (const m of Object.keys(at)) if (!moved[m]) delete at[m];
  for (const [m, to] of Object.entries(moved)) {
    if (!at[m]) at[m] = Date.now(); // from before this was kept
    const a = on(m), b = on(to), row = dev.state.clients.find((c) => c.mac === to); if (!a || !b) { bothHere.delete(m); continue; }
    const both = bothHere.get(m) || t; bothHere.set(m, both);
    const sure = isHere(m, both + 3000) && isHere(to, both + 3000) && a.ip !== b.ip; // both say so themselves
    if (!row || (e.auto || {})[to] || movingBack.has(m) || (!sure && (t - both < lagMs() || new Date(a.last_active || 0) - both < lagMs() - 2 * 60000))) continue;
    bothHere.delete(m);
    if ((e.auto || {})[m]) { movingBack.add(m); setTimeout(() => module.exports.action(dev, 'notSame', { mac: m }, ctx).catch((err) => console.error('[eero] could not take two phones apart: ' + err.message)).then(() => movingBack.delete(m)), 0); } // the hub's own guess was wrong: it's somebody else's
    else if (fixed({ mac: m })) { const name = row.name; delete moved[m]; delete at[m]; nameClient(dev, to, ownName((e.said || {})[to]) ? e.said[to].replace(/-/g, ' ') : 'iPhone').then(() => nameClient(dev, m, name)).catch(() => {}); } // that one has always been the phone with this name: the other one isn't
    else { delete moved[m]; delete at[m]; nameClient(dev, m, oldName(row.name)).catch(() => {}); }
  }
}
function backAgain(dev, clients, ctx) {
  const e = eeroData(), moved = e.moved || {}, on = (m) => clients.some((c) => macKey(c.mac) === m && c.connected);
  for (const c of clients) {
    const m = macKey(c.mac), last = moved[m]; if (!last || !c.connected || on(last) || movingBack.has(m) || (justMoved(m) && !isHere(m, ((e.movedAt || {})[m] || 0) + 3000))) continue; // (eero can be late: does it answer there itself?)
    movingBack.add(m);
    setTimeout(() => module.exports.action(dev, 'samePhone', { mac: m, was: last }, ctx).catch((e) => console.error('[eero] could not move a phone back: ' + e.message)).then(() => movingBack.delete(m)), 0);
  }
}
// "Tom's phone just left": which one was that? Named by hand, or a name that says whose it is (a brand and model), can't be it.
const CLEAR = /\b(oppo|galaxy|pixel|xiaomi|redmi|huawei|oneplus|nokia|motorola)\b/i, WHOSE_MS = 10 * 60000, WATCH_MS = 30 * 60000;
function movedPhones(dev, on, since) {
  const e = eeroData(), seen = {}, rows = (dev.state && dev.state.clients) || [];
  return (e.log || []).filter((x) => { if (seen[x.mac]) return false; seen[x.mac] = 1; return x.on === on && x.at >= since; }).map((x) => { // the last thing each one did
    const c = rows.find((r) => r.mac === x.mac) || rows.find((r) => (r.others || []).includes(x.mac)) || {}, type = c.type || x.type, own = c.mac === x.mac ? c.renamed || c.nickname : ((e.lastAs || {})[x.mac] || {}).own;
    return { mac: x.mac, name: c.mac === x.mac ? c.name : x.name, at: x.at, phone: type === 'phone' || (x.priv && (!type || type === 'generic')), clear: !!(own || (e.names || {})[x.mac] || CLEAR.test(c.name || x.name)) };
  }).filter((x) => x.phone);
}
function whosePhone(dev, input) { // -> { mac, was, at } to name it now, { choose: [...] }, or { waiting, earlier: [...] }: the next one is named by itself
  const e = eeroData(), name = String(input.name || '').trim().slice(0, 40), on = /^arriv/.test(input.happened || ''), now = Date.now();
  if (!name) throw new Error('What should the phone be called?');
  if (input.wifi_mac) {
    const mac = macKey(input.wifi_mac), c = ((dev.state && dev.state.clients) || []).concat(e.log || []).find((x) => x.mac === mac);
    if (!c) throw new Error('No such device on the Wi-Fi');
    delete e.whose; return { mac, was: c.name };
  }
  const soon = /soon$/.test(input.happened || ''), all = movedPhones(dev, on, now - 3 * 3600000), same = (x) => sameName(x.name, name);
  const near = all.filter((x) => now - x.at < WHOSE_MS), open = near.filter((x) => !x.clear);
  if (!soon) {
    if (near.some(same)) return { already: true };
    if (open.length === 1) { delete e.whose; return { mac: open[0].mac, was: open[0].name, at: open[0].at }; }
    if (open.length) return { choose: open };
  }
  e.whose = { name, on, until: now + WATCH_MS }; store.save();
  return { waiting: true, earlier: soon ? [] : all.filter((x) => !x.clear) };
}
// Someone said whose phone would come or go: the one phone without a name that then does gets it. Two at once: not guessed.
async function whoseNow(dev, nameIt) {
  const e = eeroData(), w = e.whose; if (!w) return;
  if (Date.now() > w.until) { delete e.whose; return; }
  const did = w.on ? 'joined' : 'left', moved = movedPhones(dev, w.on, w.until - WATCH_MS - 90000);
  if (moved.some((x) => sameName(x.name, w.name))) { delete e.whose; return; } // it has that name already
  const list = moved.filter((x) => !x.clear); if (!list.length) return;
  delete e.whose;
  if (list.length > 1) { e.whoseSaid = { at: Date.now(), title: 'Which one is ' + w.name + '?', text: list.length + ' phones ' + did + ' together. Open Came and went and tap Name.' }; return; }
  await nameIt(list[0].mac, w.name);
  e.whoseSaid = { at: Date.now(), title: w.name, text: 'The phone that just ' + did + ' was called "' + list[0].name + '". It is ' + w.name + ' now.' };
}
function dedupe(list) {
  const out = [], seen = {};
  list = twins(list);
  for (const c of list) {
    if (c.private && !c.connected && !c.renamed && !c.always) {
      const k = [c.name, c.maker, c.listed, c.paused || !!c.blockedOther].join('|'); // a blocked one never hides behind one that isn't
      if (seen[k]) { seen[k].others.push(c.mac); seen[k].copies++; continue; }
      c.others = []; c.copies = 1; seen[k] = c;
    }
    out.push(c);
  }
  return out;
}
// The heading a device goes under. eero often says only "generic", or uses a word of its own: then its name, maker and model, or what
// the hub itself controls at that address, say what it is. Whatever was picked by hand (own) always counts.
const KINDS = [
  ['tablet', /\bi ?pads?\b|\btablet|galaxy tab|\bkindle|oppo pad|\bsm-[tx]\d/i],
  ['wearable', /apple ?watch|galaxy watch|fitbit|garmin|\bwatch\b|wearable/i],
  ['phone', /i ?phone|\bpixel \d|galaxy[ -]?[asz]\d|galaxy note|\bsm-[agnsf]\d|\bcph\d{4}|redmi|huawei p\d|\bphone\b|smartphone/i],
  ['game_console', /play ?station|\bps[345]\b|x ?box|nintendo|\bswitch\b(?! ?\d*[ -]?(?:port|gang|plug))|steam ?deck|game_?console|gaming/i],
  ['camera', /camera|\bcam\b|\barlo|doorbell|\bring\b|\bnvr\b|hikvision|reolink|tapo[ _-]?c\d/i],
  ['streaming_device', /chromecast|fire ?(?:tv|stick)|\broku\b|apple ?tv|google ?tv streamer|media_?(?:stream|play)|stream(?:er|ing)|\baft[a-z]/i],
  ['tv', /\btvs?\b|television|bravia|\bwebos|\bvidaa|\btizen/i],
  ['speaker', /sonos|home ?pod|\becho\b|alexa|google[ -]?home|nest[ -]?(?:mini|hub|audio)|soundbar|speaker|voice_assistant|digital_assistant/i],
  ['printer', /printer|epson|brother|\bcanon\b|(?:office|laser|desk) ?jet|\benvy \d/i],
  ['computer', /mac ?book|\bimac|mac ?(?:mini|studio|pro)|laptop|desktop|chrome ?book|\bthink ?pad|\bsurface\b|\bpc\b|computer|windows/i],
  ['network', /\beero\b|router|\bnas\b|synology|access ?point|\bnetwork\b|extender/i],
  ['smart_home', /smart_?home|\biot\b|light|\blamp|\bbulb|\bplug\b|thermostat|home_automation|\bhub\b|\bbridge\b|philips|\bhue\b|nanoleaf|twinkly|\bwiz\b|\bkasa\b|\btapo\b|tuya|espressif|\besp[-_ ]|shelly|sensibo|dyson|vacuum|roomba|roborock|washer|dryer|fridge|oven|dishwasher|heat ?pump|air ?con|holman|weather/i],
];
const OWN_KIND = { camera: 'camera', tv: 'tv', speaker: 'speaker', light: 'smart_home', plug: 'smart_home', climate: 'smart_home', fan: 'smart_home', bridge: 'smart_home' };
const kindOf = (text) => { const k = KINDS.find((x) => x[1].test(text)); return k ? k[0] : ''; };
function clientType(c, own, hubKinds) {
  if (own) return own;
  if (/nintendo/i.test(c.manufacturer || '')) return 'game_console'; // whatever eero takes it for
  const said = String(c.device_type || ''), known = KINDS.some((k) => k[0] === said);
  if (known) return said;
  return kindOf(said.replace(/_/g, ' ')) || kindOf(said) || kindOf([c.nickname, c.hostname, c.display_name, c.model_name].filter(Boolean).join(' ').replace(/_/g, ' '))
    || OWN_KIND[hubKinds[c.ip]] || kindOf(c.manufacturer || '') || 'generic';
}
function macKey(mac) { return String(mac || '').toLowerCase(); }

// ---- Groups. A device can be in as many as you like: it's blocked as soon as one of them is, and let back when none of them is any more. ----
// With "syncGroups" the groups ARE the eero app's Profiles, and there a device can be in one only (homeOf). In its other groups it is on the hub alone (g.also, part of g.macs),
// and blocked with them by itself, on eero's block list.
const shutGroup = (g) => !!(g.out || (eeroData().sync && g.paused));
const homeOf = (m) => eeroData().groups.find((g) => g.macs.includes(m) && !(g.also || []).includes(m));
// Another group it's in that is blocked right now: then it stays blocked when this one (not) is let back.
const heldBy = (m, not) => eeroData().groups.find((q) => q !== not && shutGroup(q) && q.macs.includes(m) && !(q.but || []).includes(m));
const urls = new Map(); // mac -> eero's address for the device, from the last read
function profileMacs(p, clients) {
  if (Array.isArray(p.devices)) {
    const byUrl = {};
    for (const c of clients) byUrl[c.url] = macKey(c.mac);
    return p.devices.map((d) => byUrl[d.url] || macKey(d.mac)).filter(Boolean);
  }
  return clients.filter((c) => c.profile && c.profile.url === p.url).map((c) => macKey(c.mac));
}
const groupOf = (x) => { const by = (id) => id && eeroData().groups.find((q) => q.id === id); return by(x.grp) || by(x.by); }; // whose Profile one that's on the block list belongs in (it can be blocked with another group)
// eero is right: names, members, blocked or not, new and deleted ones.
function followProfiles(data) {
  const e = eeroData(), t = Date.now(), was = [].concat(...e.groups.map((g) => g.macs.filter((m) => !(g.also || []).includes(m)).map((m) => [m, g]))), inP = new Set([].concat(...data.profiles.map((p) => profileMacs(p, data.clients))));
  for (const g of e.groups) if (!data.profiles.some((p) => p.url === g.profileUrl)) e.loose = (e.loose || []).concat(g.each || []); // deleted while blocked: its devices are let go
  e.groups = data.profiles.map((p) => {
    const g = e.groups.find((x) => x.profileUrl === p.url) || { id: 'p' + String(p.url).split('/').pop(), profileUrl: p.url };
    const own = profileMacs(p, data.clients), also = (g.also || []).filter((m) => !own.includes(m) && !always(m)); if (also.length) g.also = also; else delete g.also;
    return Object.assign(g, { name: p.name, macs: [...new Set(own.concat(also))], paused: !!p.paused });
  });
  // eero may take a blocked device out of its Profile: it's still in the group here, and put back when it returns.
  const bl = e.bl = e.bl || {}, fell = e.fell = e.fell || {};
  // One that was in a group and is in no Profile all at once, though nobody took it out here: eero has lost it, and it would stay online when the group is blocked. It's put back (holdOut),
  // however often that happens. Out again within the hour, at two looks in a row: somebody takes it out in the eero app, and means it.
  for (const m of Object.keys(fell)) if (t - fell[m].at > 3600000) delete fell[m];
  for (const [m, g] of was) if (e.groups.includes(g) && !bl[m] && !always(m) && nowAs(m) === m && lastClients.has(m) && !inP.has(m)) {
    if (!fell[m]) { fell[m] = { at: t }; bl[m] = { by: g.id, at: t, was: {}, back: true }; } else if (t - (fell[m].out = fell[m].out || t) < GONE_MS) g.macs.push(m);
  }
  for (const [m, x] of Object.entries(bl)) { const g = groupOf(x); if (g && !inP.has(m) && !homeOf(m) && !g.macs.includes(m)) g.macs.push(m); }
}

// ---- eero's block list ----
// e.bl = { mac: { by: the group's id or 'one', at, was: what eero knew about it, back: true once let go } }: every device this hub has blocked. eero can drop a
// blocked device from its lists altogether, so this is what it's found by again. Written down before eero is asked, so it can never be lost.
const SLOW_MS = Number(process.env.HUB_EERO_SLOW_MS || 1500);
const GONE_MS = Number(process.env.HUB_EERO_GONE_MS || 10000);
const refused = new Map(); // mac -> when eero wouldn't block it: not asked every minute
let lastClients = new Map(), devicesUrl = ''; // (devicesUrl: where eero lists them, from the last full look)
const spotted = new Map(); // glance: what it has asked a full look for, and when
const online = new Map(); // glance: how often in a row one had internet that shouldn't: the first few times it isn't left for a minute
const blackPath = (bridge) => '/2.2/networks/' + bridge.config.networkId + '/blacklist';
const blackMac = (x) => macKey(x.mac) || (/([0-9a-f]{12})$/i.exec(String(x.device_id || x.url || '')) || ['', ''])[1].toLowerCase().replace(/(..)(?=.)/g, '$1:');
// eero can take a moment before its list says what was just done: asked once more before "it didn't work" is believed.
async function listAfter(bridge, fine) {
  const l = await blackList(bridge);
  if (!l || fine(l)) return l;
  await new Promise((r) => setTimeout(r, SLOW_MS));
  return (await blackList(bridge)) || l;
}
async function blackList(bridge) { // the entries, or null when eero won't say
  const l = await call('GET', blackPath(bridge)).catch((e) => { if (e.loggedOut) throw e; return null; });
  return Array.isArray(l) ? l : null;
}
const few = async (list, fn) => { for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(fn)); }; // every request is a program of its own on the tablet
// Never the tablet the hub runs on: it would cut itself off from eero.
async function ownIps() {
  const own = new Set([await net.localIp().catch(() => null)]);
  try { for (const list of Object.values(require('os').networkInterfaces())) for (const a of list || []) own.add(a.address); } catch (err) { /* Android may refuse */ }
  return own;
}
// The tablet the hub runs on is never blocked, whatever group it was put in: found by its own address on the Wi-Fi (the same one at two looks in a row), it stays online for good.
let meWas = '';
async function keepMe(bridge, data) {
  if (process.env.HUB_EERO_ME === '0') return; // (the tests: there a phone has the hub's address)
  const own = await ownIps(), l = data.clients.filter((c) => c.connected && !c.blacklisted && c.ip && own.has(c.ip)), m = l.length === 1 ? macKey(l[0].mac) : '', twice = m && m === meWas; meWas = m;
  if (!twice) return;
  const e = eeroData(), inP = data.profiles.some((p) => profileMacs(p, data.clients).includes(m)); if (!inP) meIn = null; if (always(m) && !inP && !e.groups.some((g) => g.macs.includes(m))) return;
  (e.always = e.always || {})[m] = 1; if ((e.bl || {})[m]) e.bl[m].by = '';
  for (const g of e.groups) { g.macs = g.macs.filter((x) => x !== m); if (g.also) g.also = g.also.filter((x) => x !== m); }
  store.save();
  if (!inP) return;
  if (meIn && Date.now() < meIn.next) { meIn.group = holds(data, m); return; }
  try { await setMembers(bridge, null, [m]); meIn = null; for (const p of data.profiles) if (Array.isArray(p.devices)) p.devices = p.devices.filter((d) => macKey(d.mac) !== m); }
  catch (e) { // eero won't have it (seen 27 December 2026): asked again now and then, not at every look, and said in words what helps
    if (e.loggedOut) throw e;
    meIn = { group: holds(data, m), next: Date.now() + 6 * 3600000 }; console.error('[eero] the hub\'s own tablet stays in ' + (meIn.group || 'its eero group') + ': ' + e.message);
  }
}
// The eero group the hub's tablet couldn't be taken out of, when others are in it as well: blocking that one would reach the tablet too.
let meIn = null;
const holds = (data, m) => (data.profiles.find((p) => { const l = profileMacs(p, data.clients); return l.includes(m) && l.length > 1; }) || {}).name || '';
const meSays = () => (meIn && meIn.group ? 'The hub\'s own tablet is in the eero group "' + meIn.group + '", and eero won\'t let the hub take it out. Open the eero app, tap ' + meIn.group + ', and take the tablet out of it. Then blocking ' + meIn.group + ' can never reach the hub.' : null);
// Gives back the ones eero does NOT have on its block list afterwards.
async function shut(bridge, macs, by) {
  const e = eeroData(), bl = e.bl = e.bl || {}, had = await blackList(bridge);
  if (!had) return macs.slice();
  const own = await ownIps(), there = new Set(had.map(blackMac)), ask = macs.filter((m) => !always(m) && !own.has((lastClients.get(m) || {}).ip)), fresh = ask.filter((m) => !there.has(m));
  for (const m of ask) {
    if (there.has(m) && !bl[m]) continue; // blocked by hand in the eero app: that one isn't the hub's to let go
    const c = lastClients.get(m) || (bl[m] || {}).was || {}, was = {};
    for (const k of ['url', 'nickname', 'hostname', 'display_name', 'manufacturer', 'model_name', 'device_type']) if (c[k]) was[k] = c[k];
    // (A group that is an eero Profile: eero drops a blocked device from it, also one that was blocked by itself. Kept, so it's put back when it's let go.)
    const g = e.sync && homeOf(m), grp = g ? g.id : e.sync && (bl[m] || {}).grp;
    bl[m] = Object.assign({ by, at: Date.now(), was }, grp ? { grp } : null, (bl[m] || {}).twice ? { twice: bl[m].twice } : null);
  }
  store.save();
  await few(fresh, (m) => call('POST', blackPath(bridge), null, null, { mac: m }).catch((err) => { if (err.loggedOut) throw err; console.error('[eero] could not block ' + m.slice(-5) + ': ' + err.message); }));
  const after = fresh.length ? await listAfter(bridge, (l) => { const s = new Set(l.map(blackMac)); return fresh.every((m) => s.has(m)); }) : had, now = after && new Set(after.map(blackMac));
  const not = now ? ask.filter((m) => !now.has(m)) : [];
  // Not on the list (yet): eero may still put it there later, and then drops it from its group. So what was blocked with a group stays written down, or
  // nothing would let it back when the group is unblocked.
  for (const m of not) { if (by === 'one') delete bl[m]; if (lastClients.has(m)) refused.set(m, Date.now()); } // (one that eero didn't know: asked again as soon as it's here)
  store.save();
  return not.concat(macs.filter((m) => !always(m) && !ask.includes(m)));
}
// Takes them off eero's block list. Gives back the ones that are still on it.
async function letBack(bridge, macs) {
  const bl = eeroData().bl || {};
  if (!macs.length) return [];
  await few(macs, async (m) => {
    try { await call('DELETE', blackPath(bridge) + '/' + m); } catch (err) {
      if (err.loggedOut) throw err;
      await call('DELETE', blackPath(bridge) + '/' + m.replace(/:/g, '')).catch((e2) => { if (e2.loggedOut) throw e2; });
    }
  });
  const fine = (l) => !l.some((x) => macs.includes(blackMac(x)));
  let after = await listAfter(bridge, fine);
  if (after && !fine(after)) { // still on it: asked with the address eero itself gives, and the other ways of writing one
    await few(after.filter((x) => macs.includes(blackMac(x))), async (x) => {
      const m = blackMac(x), own = [x.url, x.device_id, x.id].filter(Boolean).map(String).map((u) => (/\/blacklist\//.test(u) ? u.replace(/^https?:\/\/[^/]+/, '') : u.includes('/') ? null : blackPath(bridge) + '/' + u));
      for (const u of new Set(own.concat([blackPath(bridge) + '/' + m.replace(/:/g, ''), blackPath(bridge) + '/' + m.toUpperCase()]))) if (u) await call('DELETE', u).catch((err) => { if (err.loggedOut) throw err; });
    });
    after = await listAfter(bridge, fine);
  }
  const left = after ? macs.filter((m) => after.some((x) => blackMac(x) === m)) : macs.slice();
  for (const m of macs) if (bl[m] && !left.includes(m)) { bl[m].back = true; bl[m].at = Date.now(); }
  store.save();
  return left;
}
// At every look: who should be blocked is, who shouldn't be isn't, and those let go are back in their group and online.
async function holdOut(bridge, data, pause) {
  const e = eeroData(), bl = e.bl = e.bl || {}, black = new Set(data.clients.filter((c) => c.blacklisted).map((c) => macKey(c.mac)));
  if (!data.canBlock) return;
  if (!e.but2) { if (e.sync) for (const g of e.groups) delete g.but; e.but2 = true; } // once: let in too easily before (Christmas 2026)
  for (const g of e.groups) if (g.out && e.sync && !g.paused) { delete g.out; delete g.but; } // unblocked in the eero app
  // Taken off the block list by hand in the eero app (gone from it at two looks in a row, and among the ordinary devices again). Blocked is blocked: the first time it's put back, as
  // eero may have lost it by itself. Taken off again within the hour: somebody means it. Was that everyone in the group, then the group is unblocked.
  for (const g of e.groups) if (g.out) {
    let let1 = false;
    for (const m of g.macs) {
      const x = bl[m]; if (!x || x.by !== g.id || x.back) continue;
      if (black.has(m)) { x.on = true; delete x.gone; continue; }
      if (!x.on || !lastClients.has(m)) continue;
      if (!x.gone) { x.gone = Date.now(); continue; }
      if (Date.now() - x.gone < GONE_MS) continue;
      if (!(Date.now() - x.twice < 3600000)) { x.twice = Date.now(); delete x.on; delete x.gone; continue; }
      x.back = true; x.at = Date.now(); delete x.on; delete x.gone; for (const q of e.groups) if (q.out && q.macs.includes(m)) q.but = [...new Set((q.but || []).concat([m]))]; let1 = true;
    }
    if (!let1 || g.macs.some((m) => bl[m] && !bl[m].back)) continue;
    if (e.sync && g.profileUrl) { await call('PUT', g.profileUrl, { paused: false }); g.paused = false; for (const p of data.profiles) if (p.url === g.profileUrl) p.paused = false; }
    delete g.out; delete g.but;
    for (const c of data.clients) if (c.paused && g.macs.includes(macKey(c.mac)) && !heldBy(macKey(c.mac), g) && !((e.guard || {}).held || {})[macKey(c.mac)]) { await pause(macKey(c.mac), false); c.paused = false; }
  }
  const want = new Map();
  for (const g of e.groups) if (g.out) for (const m of g.macs) if (!always(m) && !(g.but || []).includes(m) && (!want.has(m) || (bl[m] || {}).by === g.id)) want.set(m, g.id);
  for (const [m, by] of want) if (bl[m] && !bl[m].back && !['one', 'with', by].includes(bl[m].by)) bl[m].by = by; // the group it was blocked with is let back, another one it's in isn't
  // Those that go along: the ones that are here or were lately (ten at most). An older address is blocked as soon as it turns up (glance).
  const more = along(data.clients), on = (m) => !!(lastClients.get(m) || {}).connected, late = new Map([...more.keys()].filter((m) => !want.has(m)).map((m) => [m, on(m) ? Infinity : lastHere([m])]));
  for (const [m, at] of [...late].sort((a, b) => b[1] - a[1])) if (on(m) || (at > Date.now() - 36 * 3600000 && want.size < 40 && [...want.values()].filter((x) => x === 'with').length < 10) || ((bl[m] || {}).by === 'with' && !bl[m].back)) want.set(m, 'with');
  for (const [m, by] of want) if (by === 'with' && bl[m] && !bl[m].back) { bl[m].by = 'with'; bl[m].root = more.get(m).root; } // whom it goes along with, or a new name would let it out
  for (const [m, x] of Object.entries(bl)) {
    if (x.back || want.has(m)) continue;
    if (x.by === 'one') { if (!black.has(m)) { if (x.grp) { x.back = true; x.at = Date.now(); } else delete bl[m]; } else if (always(m)) x.by = ''; } // let in again in the eero app
  }
  const go = Object.keys(bl).filter((m) => !bl[m].back && bl[m].by !== 'one' && !want.has(m));
  if (go.length) { await letBack(bridge, go); for (const c of data.clients) { const x = bl[macKey(c.mac)]; if (x && x.back) { c.blacklisted = false; c.paused = false; } } }
  for (const by of new Set(want.values())) {
    const need = [...want.keys()].filter((m) => want.get(m) === by && !black.has(m) && !(bl[m] || {}).gone && lastClients.has(m) && !(Date.now() - refused.get(m) < ((lastClients.get(m) || {}).connected ? 3 : 15) * 60000));
    if (!need.length) continue;
    const not = await shut(bridge, need, by); if (by === 'with') for (const m of need) if (bl[m]) bl[m].root = more.get(m).root;
    for (const c of data.clients) if (need.includes(macKey(c.mac)) && !not.includes(macKey(c.mac))) c.blacklisted = c.paused = true;
  }
  // eero won't have it on its list: no internet for it then (a group that is an eero Profile: holdBlocked).
  await few(data.clients.filter((c) => { const m = macKey(c.mac), x = bl[m] || {}; return want.has(m) && (!e.sync || want.get(m) === 'with') && c.connected && !c.paused && !c.blacklisted && !x.gone && !x.back; }), async (c) => { try { await pause(macKey(c.mac), true); c.paused = true; } catch (err) { if (err.loggedOut) throw err; } });
  for (const [m, x] of Object.entries(bl)) {
    if (!x.back) continue;
    if (Date.now() - x.at > 60 * 86400000) { delete bl[m]; continue; }
    const c = lastClients.get(m);
    if (!c || black.has(m)) continue; // not back on the Wi-Fi yet
    try {
      if (c.paused && !((e.guard || {}).held || {})[m] && !e.groups.some((g) => g.paused && g.macs.includes(m))) { await pause(m, false); c.paused = false; }
      const g = e.sync && groupOf(x), p = g && data.profiles.find((q) => q.url === g.profileUrl);
      if (p && !data.profiles.some((q) => profileMacs(q, data.clients).includes(m))) {
        if (x.put > 20 && Date.now() - x.putAt < 30 * 60000) continue; // (eero won't have it: now and then)
        await putMembers(p.url, [...new Set(profileMacs(p, data.clients).concat([m]))]);
        if (Array.isArray(p.devices)) p.devices.push({ url: c.url, mac: m }); else c.profile = { url: p.url, name: p.name }; // the next one back mustn't push it out again
        x.put = (x.put || 0) + 1; x.putAt = Date.now(); continue; // done once eero shows it there, or the next block would miss it
      }
      delete bl[m];
    } catch (err) { if (err.loggedOut) throw err; console.error('[eero] could not put ' + clientName(c) + ' back: ' + err.message); }
  }
  store.save();
}
// Moved to another group (or none) while it's blocked.
function nowIn(macs, url, all) {
  const e = eeroData(), g = url && e.groups.find((x) => x.profileUrl === url), id = g ? g.id : url ? 'p' + String(url).split('/').pop() : '';
  for (const [m, x] of Object.entries(e.bl || {})) if (macs.includes(m)) { x.by = x.by === 'one' ? 'one' : id; if (e.sync) x.grp = id; } else if (all && id) { if (x.by === id) x.by = ''; if (x.grp === id) delete x.grp; }
  store.save();
}
const putMembers = (url, macs) => call('PUT', url, { devices: macs.map((m) => urls.get(m)).filter(Boolean).map((u) => ({ url: u })) });
async function readProfiles(bridge) {
  const data = await load(bridge);
  if (!data.profilesOk) throw new Error('eero didn\'t send its groups. Try again in a minute.');
  return data;
}
// These are in this group on the hub as well, next to the Profile they're in (or not any more).
function alsoIn(g, macs, on) {
  const l = (g.also || []).filter((m) => !macs.includes(m)).concat(on ? macs : []); if (l.length) g.also = l; else delete g.also;
  g.macs = g.macs.filter((m) => !macs.includes(m)).concat(on ? macs : []);
}
const profileGroup = (url, name) => { const l = eeroData().groups; let g = l.find((x) => x.profileUrl === url); if (!g) l.push(g = { id: 'p' + String(url).split('/').pop(), profileUrl: url, name, macs: [] }); return g; };
// Gives a Profile exactly these devices: first out of the Profiles they are in now, then in, then asks eero whether it is so.
async function setMembers(bridge, url, macs) {
  const before = await readProfiles(bridge);
  const undo = [];
  try {
    for (const p of before.profiles) {
      const has = profileMacs(p, before.clients);
      if (p.url === url) { undo.push([p.url, has]); continue; }
      if (has.some((m) => macs.includes(m))) {
        undo.push([p.url, has]); const left = has.filter((m) => !macs.includes(m));
        await putMembers(p.url, left).catch(async (err) => { // refused as it is: with its name, as eero's own app may send it
          if (!err.form) throw err;
          await call('PUT', p.url, { name: p.name, devices: left.map((m) => urls.get(m)).filter(Boolean).map((u) => ({ url: u })) });
        });
      }
    }
    if (url) await putMembers(url, macs);
    const after = await readProfiles(bridge);
    for (const p of after.profiles) {
      const now = profileMacs(p, after.clients);
      if (macs.some((m) => urls.has(m) && now.includes(m) !== (p.url === url))) throw new Error('eero did not keep the change');
    }
    for (const g of eeroData().groups) if (g.profileUrl) {
      const also = (g.also || []).filter((m) => g.profileUrl !== url || !macs.includes(m)); if (also.length) g.also = also; else delete g.also;
      g.macs = g.profileUrl === url ? [...new Set(macs.concat(also))] : g.macs.filter((m) => !macs.includes(m) || also.includes(m));
    }
  } catch (err) {
    for (const [u, has] of undo) await putMembers(u, has).catch(() => null); // back to how it was
    throw err;
  }
}
async function createProfile(bridge, name) {
  await call('POST', bridge.config.profilesUrl, { name });
  const p = (await readProfiles(bridge)).profiles.filter((x) => x.name === name).pop();
  if (!p) throw new Error('eero did not make the group');
  return p.url;
}
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
async function startSync(bridge) {
  const e = eeroData(), first = new Map(); for (const g of e.groups) for (const m of g.macs) if (!first.has(m)) first.set(m, g);
  for (const g of e.groups) {
    const also = g.macs.filter((m) => first.get(m) !== g);
    const data = await readProfiles(bridge);
    const p = data.profiles.find((x) => x.url === g.profileUrl) || data.profiles.find((x) => sameName(x.name, g.name));
    const url = p ? p.url : await createProfile(bridge, g.name);
    // The hub's own groups decide who is where; anyone else already in that Profile stays in it.
    const taken = new Set([].concat(...e.groups.map((x) => x.macs)));
    const macs = [...new Set(g.macs.filter((m) => urls.has(m) && first.get(m) === g).concat(p ? profileMacs(p, data.clients).filter((m) => !taken.has(m)) : []))];
    await setMembers(bridge, url, macs);
    g.profileUrl = url; if (also.length) alsoIn(g, also, true);
    store.save();
  }
  e.sync = true;
  store.save();
}

// A read takes seconds, and what it says is old once something was switched here in the meantime: it would show "Blocked" again after an unblock, or let
// go of devices that were just blocked. So such a read is thrown away and done again; and nothing is switched while a good one is being worked out.
let acting = 0, version = 0, settling = null, waiting = [];
async function freshLoad(bridge) {
  for (let i = 0; i < 6; i++) {
    while (acting) await new Promise((r) => waiting.push(r));
    const v = version, data = await load(bridge);
    if (v === version && !acting) return data; // (nothing may be awaited between this and settling)
  }
  return null;
}
async function switching(fn) {
  acting++; version++;
  try { if (settling) await settling; return await fn(); } finally { acting--; version++; if (!acting) for (const r of waiting.splice(0)) r(); }
}

// Once, asked for on Christmas Eve 2026 (openUp2: again after the first go left some blocked): phones had stayed blocked after their group was unblocked, so every group starts unblocked. A group that is
// switched by hand first is left alone, and so is everything after 8 pm that day (a bedtime block must hold).
const OPEN_UNTIL = Number(process.env.HUB_EERO_OPEN_UNTIL || Date.UTC(2026, 11, 24, 7));
async function openOnce(bridge, data, open) {
  const e = eeroData(); let did = false;
  if (!e.openUp2) e.openUp2 = e.groups.map((g) => g.id);
  if (Date.now() > OPEN_UNTIL) e.openUp2 = [];
  for (const id of e.openUp2.slice()) {
    if (!e.groups.some((g) => g.id === id)) { e.openUp2 = e.openUp2.filter((x) => x !== id); continue; }
    const g = e.groups.find((x) => x.id === id), p = e.sync && data.profiles.find((x) => x.url === g.profileUrl);
    if (!g.out && !g.paused && !(p && p.paused) && !data.clients.some((c) => (c.paused || c.blacklisted || c.leftMark) && g.macs.includes(macKey(c.mac)))) { e.openUp2 = e.openUp2.filter((x) => x !== id); continue; }
    try { await switching(() => open(id)); did = true; console.log('[eero] unblocked a group, once'); } catch (err) { if (err.loggedOut) throw err; console.error('[eero] could not unblock a group yet: ' + err.message); }
  }
  store.save();
  return did;
}

async function load(bridge) {
  const account = await call('GET', '/2.2/account');
  const nets = (account.networks && account.networks.data) || [];
  if (!nets.length) throw new Error('No eero network on this account');
  const netUrl = (nets.find((n) => n.url === bridge.config.networkUrl) || nets[0]).url;
  bridge.config.networkUrl = netUrl;
  bridge.config.networkId = netUrl.split('/').pop();
  const network = await call('GET', netUrl);
  const res = network.resources || {};
  const clients = await call('GET', devicesUrl = res.devices || netUrl + '/devices');
  bridge.config.profilesUrl = res.profiles || netUrl + '/profiles';
  // null = eero didn't say: never read that as "every profile was deleted".
  const every = await call('GET', bridge.config.profilesUrl).catch((e) => { if (e.loggedOut) throw e; return null; });
  // "Unassigned" is what eero calls everything that is in no Profile (27 December 2026). It's no group: nothing can be put in it or taken out, and blocking it
  // would block the whole house, the hub too.
  const none = (p) => !!p && /^\s*unassigned\s*$/i.test(p.name || ''), profiles = Array.isArray(every) ? every.filter((p) => !none(p)) : every;
  for (const c of clients || []) if (none(c.profile)) c.profile = null;
  urls.clear();
  const list = clients || [], bl = eeroData().bl || {}, black = await blackList(bridge);
  for (const c of list) if (c.url) urls.set(macKey(c.mac), c.url);
  lastClients = new Map(list.map((c) => [macKey(c.mac), c]));
  // eero's block list counts, not the mark on the device itself: that can stay behind after a device was let back (then its pause was never lifted, and it
  // showed as blocked for good).
  if (black) { const there = new Set(black.map(blackMac)); for (const c of list) if (c.blacklisted && !there.has(macKey(c.mac))) { c.blacklisted = false; c.leftMark = true; } }
  // Blocked ones, also those eero has left out of the list. One blocked by this hub counts as blocked here, like a paused one.
  for (const x of black || []) {
    const m = blackMac(x); if (!m) continue;
    let c = lastClients.get(m);
    if (!c) list.push(c = Object.assign({}, (bl[m] || {}).was, x, { mac: m }));
    c.blacklisted = true; c.connected = false; if (bl[m] && !bl[m].back) c.paused = true;
  }
  const ask = list.filter((c) => c.blacklisted && c.mac && Date.now() - (askedName.get(macKey(c.mac)) || { at: 0 }).at > 10 * 60000).slice(0, 4);
  await Promise.all(ask.map(async (c) => {
    const d = await call('GET', '/2.3/networks/' + bridge.config.networkId + '/devices/' + macKey(c.mac)).catch((e) => { if (e.loggedOut) throw e; return null; });
    askedName.set(macKey(c.mac), { at: Date.now(), name: (d && d.nickname) || '' });
  }));
  for (const c of list) {
    if (!c.blacklisted) { askedName.delete(macKey(c.mac)); continue; }
    const n = askedName.get(macKey(c.mac)); if (n && n.name) c.nickname = n.name;
  }
  return { network, clients: list, canBlock: !!black, profiles: profiles || [], profilesOk: Array.isArray(profiles) };
}

function netInfo(n) {
  const sp = n.speed || {}, h = (n.health && n.health.internet) || {};
  const f = (x) => (x && x.value != null ? Math.round(x.value) + ' ' + (x.units || 'Mbps') : null);
  return { status: h.status || null, down: f(sp.down), up: f(sp.up), isp: (n.isp_info && n.isp_info.isp) || (n.isp && n.isp.name) || null,
    eeros: (n.eeros && (n.eeros.count != null ? n.eeros.count : (n.eeros.data || []).length)) || null };
}

// New devices are blocked until someone allows them with the PIN: a phone that changes its private Wi-Fi address looks brand new, and would
// otherwise walk straight past its block. Works only while a PIN is set (without one anybody could allow them); until then everything that
// turns up is simply remembered. guard = { on, net, known: { mac: 1 }, held: { mac: when }, shut: { mac: 1 } }. held: waits to be allowed, so it has its card,
// also when it could not be blocked (yet): that is tried again at every look. shut: eero itself has said that it's blocked.
async function guardNew(bridge, data, pause, read) {
  const e = eeroData(), g = e.guard = e.guard || { on: true, known: {}, held: {} }, gone = e.cleared || {};
  // Cleared off the list (clearClients) and here again, or on eero's block list since: back in the list, and new.
  for (const c of data.clients) {
    const m = macKey(c.mac), x = typeof gone[m] === 'number' ? { at: gone[m] } : gone[m]; if (!x) continue;
    if ((c.connected && !leftThere(m)) || (c.blacklisted && Date.now() - x.at > 10 * 60000)) { delete g.known[m]; (g.again = g.again || {})[m] = x.seen || 1; delete gone[m]; } // (eero can take a while to drop it from its block list)
    else gone[m] = Object.assign({ at: x.at, seen: +new Date(c.last_active || 0) || x.seen || 0 }, x.left ? { left: true } : {}); // when it was last here, for its card
  }
  for (const m of Object.keys(g.again || {})) if (g.known[m]) delete g.again[m];
  // On eero's block list: somebody has decided about it already, so it's never "new" and never asked about.
  for (const c of data.clients) {
    const m = macKey(c.mac); if (!c.blacklisted || gone[m]) continue;
    g.known[m] = 1;
    if (g.held[m]) { delete g.held[m]; await pause(m, false).catch((err) => { if (err.loggedOut) throw err; }); } // only the block counts, or it would come back without internet one day
  }
  if (!data.clients.length) return;
  const first = g.net !== bridge.config.networkId, watching = g.on && security.hasPin() && !first; // another network (or the first look): all of it is remembered
  const macs = data.clients.map((c) => macKey(c.mac)), shut = g.shut = g.shut || Object.assign({}, g.held);
  const fresh = data.clients.filter((c) => macKey(c.mac) && !g.known[macKey(c.mac)] && !g.held[macKey(c.mac)] && !gone[macKey(c.mac)]);
  // Let through in the eero app: that counts as allowed. (Not while eero has never said it was blocked: then it only never took the block.)
  for (const c of data.clients) { const m = macKey(c.mac); if (g.held[m] && c.paused) shut[m] = 1; if (g.held[m] && !c.paused && shut[m] && Date.now() - g.held[m] > 3 * 60000) { delete g.held[m]; g.known[m] = 1; } }
  // Not in eero's list at this look: often only a hiccup, so it keeps its card, or stays dismissed, for a week. It's blocked again when it is back, whatever eero still knows of that.
  const miss = g.miss = g.miss || {};
  for (const m of Object.keys(g.held)) if (macs.includes(m)) delete miss[m]; else { delete shut[m]; miss[m] = miss[m] || Date.now(); if (Date.now() - miss[m] > 7 * 86400000) delete g.held[m]; }
  for (const l of [g.quiet || {}, shut, miss]) for (const m of Object.keys(l)) if (!g.held[m]) delete l[m];
  if (!watching) { for (const c of fresh) g.known[macKey(c.mac)] = 1; g.net = bridge.config.networkId; g.cards = 2; store.save(); return; }
  // Never the tablet the hub runs on: it would cut itself off from eero. It isn't one that has another address in the same network as the tablet's own. When
  // the tablet's own address says nothing (it may be a Tailscale one, or Android won't say) and none of these is known to be it, nothing is blocked, and
  // Settings says so (blind).
  const own = await ownIps(), part = (ip) => String(ip || '').split('.').slice(0, 2).join('.'), nets = new Set([...own].filter(Boolean).map(part));
  const here = data.clients.some((c) => c.ip && own.has(c.ip)), other = (c) => (c.ip ? here || nets.has(part(c.ip)) : here && (!c.connected || Date.now() - g.held[macKey(c.mac)] > 40000)); // no address yet: next look (one that was typed in by hand may never show)
  g.blind = !here && !data.clients.some((c) => c.ip && nets.has(part(c.ip)));
  for (const c of fresh) {
    const m = macKey(c.mac);
    // Once: what got past before every new device had its card has been here for a while, so it stays.
    if (own.has(c.ip) || (!g.cards && (e.everOn || {})[m] && !(g.again || {})[m])) g.known[m] = 1; else hold(g, m);
  }
  // Once: blocked late, after it had been on the Wi-Fi for a while and was given its name here. Whoever did that knows it, so it isn't asked about after all.
  if (g.cards !== 2) for (const c of data.clients) {
    const m = macKey(c.mac); if (!g.held[m] || !((e.names || {})[m] || (c.nickname && c.nickname !== c.hostname && !PLAIN.test(c.nickname))) || (g.quiet || {})[m] || (g.again || {})[m] || !(e.log || []).some((x) => x.mac === m && x.on && x.at < g.held[m] - 10000)) continue; // (nickname: eero has taken the name over. Its own name, or just "iPhone", is what notSame leaves)
    try { await pause(m, false); c.paused = false; delete g.held[m]; delete shut[m]; g.known[m] = 1; } catch (err) { if (err.loggedOut) throw err; console.error('[eero] could not let ' + clientName(c) + ' go: ' + err.message); }
  }
  g.cards = 2;
  for (const c of data.clients) {
    const m = macKey(c.mac); if (!g.held[m] || c.paused || shut[m]) continue;
    if (own.has(c.ip)) { delete g.held[m]; g.known[m] = 1; continue; }
    if (!other(c)) continue;
    try {
      await pause(m); await new Promise((r) => setTimeout(r, 300));
      const d = await read(m).catch(() => null); // "OK" from eero alone isn't enough
      c.paused = !d || d.paused !== false; if (d && d.paused) shut[m] = 1;
    } catch (err) { if (err.loggedOut) throw err; console.error('[eero] could not block a new device: ' + err.message); }
  }
  store.save();
}

// Whoever has no internet right now because somebody said so: { where it is now: every address it ever had }.
function blockedNow() {
  const e = eeroData(), out = {}, add = (m) => { const id = nowAs(m); if (!always(m) && !always(id)) (out[id] = out[id] || new Set([id])).add(m); };
  for (const g of e.groups) if (g.out || (e.sync && g.paused)) for (const m of g.macs) if (!(g.but || []).includes(m)) add(m);
  for (const [m, x] of Object.entries(e.bl || {})) if (x.by === 'one' && !x.back) add(m);
  for (const m of Object.keys(e.moved || {})) if (out[nowAs(m)]) out[nowAs(m)].add(m);
  return out;
}
// When each of these addresses was here: [[from, until], …], from what came and went. eero goes on showing a phone for some minutes after it has gone.
function stays(macs) {
  const e = eeroData(), log = e.log || [], t = Date.now(), from = log.length ? log[log.length - 1].at : t;
  return [].concat(...[...macs].map((m) => {
    const out = [], seen = +new Date((lastClients.get(m) || {}).last_active || 0) || 0; let on = 0;
    for (const x of log.filter((y) => y.mac === m).reverse()) if (x.on) on = x.at; else { out.push([on || from, x.last || x.at - 7 * 60000]); on = 0; }
    if ((e.onWifi || {})[m]) out.push([on || from, seen ? Math.min(t, seen) : t - 7 * 60000]);
    return out;
  }));
}
// Were these two (all addresses of each) here at the same time, for twenty minutes in all? Then they are two phones. Of each time together some minutes don't count.
function together(a, b) {
  const l = stays(b); let sum = 0;
  for (const [x, y] of stays(a)) for (const [p, q] of l) sum += Math.max(0, Math.min(y, q) - Math.max(x, p) - 5 * 60000);
  return sum > 20 * 60000;
}
// How often one took over from the other: it came within ten minutes of the other one leaving.
function swaps(a, b) {
  const x = stays(a), y = stays(b), after = (l, k) => l.filter(([, q]) => k.some(([p]) => p - q > -120000 && p - q < 600000)).length;
  return after(x, y) + after(y, x);
}
// Whose is it? A phone that changes its address drops off as the "new" one turns up: known phones, tablets and computers that went offline
// within a few minutes of it are the likely ones. More than three is no clue at all. Worked out while it is fresh, and then kept.
function whoseIsIt(list, at) {
  const near = list.filter((c) => !c.isNew && !c.connected && /^(phone|tablet|computer)$/.test(c.type) && c.lastSeen && new Date(c.lastSeen) - at > -4 * 60000 && new Date(c.lastSeen) - at < 10 * 60000);
  return near.length && near.length <= 3 ? near.sort((a, b) => Math.abs(new Date(a.lastSeen) - at) - Math.abs(new Date(b.lastSeen) - at)).map((c) => c.name) : null;
}

// Names that don't say whose it is ("iPhone", not "Sam's iPhone").
const PLAIN = /^(?:sm-|cph)|^(the |my )?(i ?phone|i ?pad|android|galaxy|samsung|phone|tablet|device|mac ?book|laptop|pc|computer|unknown|apple|google|generic)?[ _-]*(pro|air|max|plus|mini|ultra|\d+|[a-z]\d+)*([ _-][0-9a-f:]+)?$/i;
// Everything that goes along with whoever is blocked, so there's no way round it: the addresses a phone had before, a device that bears the same person's name at another address
// and is in no group, and a new one that is most likely one of them (guard.with). They're let back together, too. Once blocked it stays so, whatever it is called since then:
// giving names needs no PIN. guard.free: let in by hand, until the next block. -> Map(address -> { g: the group, or null; root: whom it goes along with })
const bearer = (name, type) => { const n = String(name || ''), k = /i ?pad|tablet/i.test(n) || type === 'tablet' ? 'tablet' : /phone|mobile/i.test(n) || type === 'phone' ? 'phone' : type === 'computer' ? sortOf({ name: n }) || 'computer' : '', who = k && person(n); return who && k + ' ' + who; };
function along(clients, also) {
  const e = eeroData(), out = new Map(), roots = new Map(), names = new Map(), g0 = e.guard || {}, grouped = new Set([].concat(...e.groups.map((x) => x.macs))), by = new Map(clients.map((c) => [macKey(c.mac), c]));
  for (const g of e.groups) if (g.out || (e.sync && g.paused) || g === also) for (const m of g.macs) if (!always(m) && !((g.but || []).includes(m) && g !== also) && (nowAs(m) === m || g.macs.includes(nowAs(m)))) roots.set(nowAs(m), g);
  for (const [m, x] of Object.entries(e.bl || {})) if (x.by === 'one' && !x.back && !always(m) && !roots.has(nowAs(m))) roots.set(nowAs(m), null);
  if (!roots.size) return out;
  const nameOf = (m, c) => (e.names || {})[m] || (c && (c.nickname || c.name || c.hostname)) || (e.called || {})[m] || ((e.lastAs || {})[m] || {}).name || '', typeOf = (m, c) => (e.types || {})[m] || (c && (c.type || clientType(c, '', {}))) || ((e.lastAs || {})[m] || {}).type || '';
  for (const m of roots.keys()) { const k = bearer(nameOf(m, by.get(m)), typeOf(m, by.get(m))); if (k) names.set(k, m); }
  const add = (m, root) => { if (!roots.has(m) && !out.has(m) && !always(m) && !grouped.has(m) && !(g0.free || {})[m] && !((g0.held || {})[m])) out.set(m, { g: roots.get(root), root }); };
  for (const m of Object.keys(e.moved || {})) if (roots.has(nowAs(m))) add(m, nowAs(m));
  for (const [m, c] of by) { const k = nowAs(m) === m && !grouped.has(m) && bearer(nameOf(m, c), typeOf(m, c)); if (k && names.has(k) && !Object.keys((e.borne || {})[m] || {}).some((x) => nowAs(x) === names.get(k))) add(m, names.get(k)); }
  for (const [m, w] of Object.entries(g0.with || {})) { const x = w.of.map(nowAs).find((y) => roots.has(y)); if (x) add(m, x); }
  for (const [m, x] of Object.entries(e.bl || {})) if (x.by === 'with' && !x.back && nowAs(m) === m && roots.has(nowAs(x.root))) add(m, nowAs(x.root));
  return out;
}
// A group that is an eero Profile: pausing the Profile didn't take every device offline in this house. So each one is blocked by itself as well, now
// and at every look for as long as the group is blocked, and let go as soon as it isn't, or when it leaves the group. g.each: the ones blocked here.
async function holdBlocked(data, pause) {
  const e = eeroData();
  if (!e.sync) return;
  const byMac = new Map(data.clients.map((c) => [macKey(c.mac), c])), want = new Map(), todo = [];
  const more = [...along(data.clients)];
  for (const g of e.groups) {
    if (!g.profileUrl || !g.paused) { delete g.extra; continue; }
    g.extra = more.filter((x) => x[1].g === g).map((x) => x[0]);
    for (const m of g.macs.concat(g.extra)) if (byMac.has(m) && !always(m)) { want.set(m, g); if (!byMac.get(m).paused) todo.push([m, true, g]); }
  }
  for (const g of e.groups.concat({ each: e.loose })) for (const m of g.each || []) if (!want.has(m)) todo.push([m, false, g]);
  // A few at a time: every request is a program of its own on the tablet.
  for (let i = 0; i < todo.length; i += 3) {
    await Promise.all(todo.slice(i, i + 3).map(async ([m, on, g]) => {
      const c = byMac.get(m), bl = e.bl = e.bl || {};
      if (!on && !c && !bl[m]) bl[m] = { by: g.macs && g.macs.includes(m) ? g.id : '', at: Date.now(), was: {}, back: true }; // away now: its pause is lifted when it's back (holdOut)
      try { if (c) { await pause(m, on); c.paused = on; } } catch (err) { if (err.loggedOut) throw err; if (!/404|not.?found/i.test(err.message)) { console.error('[eero] could not ' + (on ? 'block ' : 'unblock ') + (c ? clientName(c) : m) + ': ' + err.message); return; } }
      g.each = (g.each || []).filter((x) => x !== m).concat(on ? [m] : []);
      if (!on) e.loose = (e.loose || []).filter((x) => x !== m);
    }));
  }
  if (todo.length) store.save();
}

// Phones that must never lose the internet, picked by hand with the PIN: no block here touches them, and one put on from elsewhere is lifted.
const always = (mac) => !!(eeroData().always || {})[macKey(mac)];
const KEPT = 'This device is set to always stay online. Tap its name to change that.';

// For the screens. along: whom a device is blocked together with (that group, or that device). And for each group: still: who has internet all the same, for more than a minute;
// left: what is somebody's in this group but in no group itself, so it stays online when the group is blocked.
const stillOn = new Map();
// Who blocked it, and when: e.did, the last ones first. Written down as it's asked for, as eero can take it and still say it failed.
function note(dev, action, value) {
  const id = action === 'power' && dev.config.groupId ? 'g' + dev.config.groupId : action === 'pauseClient' && value && value.mac ? macKey(value.mac) : ''; if (!id) return;
  const e = eeroData(), off = action === 'power' ? !value : !!value.paused; e.did = [{ id, off, by: require('../core/bywhom').who(), at: Date.now() }].concat(e.did || []).slice(0, 60); store.save();
}
// -> { by, at, group }; by '' = not by this hub (or before it wrote this down)
function whoShut(c, root) {
  const e = eeroData(), last = (ids) => (e.did || []).find((x) => ids.includes(x.id)), own = last([c.mac].concat(c.others || [], root ? [root] : [])), l = groupsOf(c).concat(root ? e.groups.filter((x) => x.macs.includes(root)) : []), g = l.find(shutGroup) || l[0], whole = g && (g.out || (e.sync && g.paused)), its = whole && last(['g' + g.id]);
  const d = whole ? its : own; return { by: d && d.off ? d.by || 'the hub' : '', at: d && d.off ? d.at : 0, group: whole ? g.name : '' };
}
function sayWho(dev, clients) {
  const e = eeroData(), t = Date.now(), rows = dev.state.clients, al = along(clients), on = new Set(), out = dev.state.about = {}, w = (e.guard || {}).with || {};
  for (const c of rows) { const v = al.get(c.mac); c.along = v ? (v.g ? v.g.name : (rowOf(rows, v.root) || {}).name || '') : ''; c.shut = !c.isNew && shutNow(c) ? whoShut(c, v && v.root) : null; }
  for (const g of e.groups) {
    const goes = along(clients, g), mine = (c) => (g.macs.includes(c.mac) && !(g.but || []).includes(c.mac)) || (goes.get(c.mac) || {}).g === g, who = new Set(g.macs.map((m) => person((rowOf(rows, m) || {}).name)).filter(Boolean)), still = [];
    if (g.out || (e.sync && g.paused)) for (const c of rows) if (mine(c) && c.connected && !c.paused && !c.listed && !always(c.mac)) { on.add(c.mac); stillOn.set(c.mac, stillOn.get(c.mac) || t); if (t - stillOn.get(c.mac) > 60000) still.push(c.name); }
    out[g.id] = { still, along: rows.filter((c) => !g.macs.includes(c.mac) && (goes.get(c.mac) || {}).g === g).map((c) => (c.with && !c.renamed && !c.nickname ? c.with.slice(0, 3).join(' or ') + ' (new address)' : c.name)),
      left: rows.filter((c) => !c.isNew && !w[c.mac] && !goes.has(c.mac) && (c.renamed || c.nickname) && !groupsOf(c).length && who.has(person(c.name))).map((c) => ({ mac: c.mac, name: c.name, always: always(c.mac) })) };
  }
  for (const m of stillOn.keys()) if (!on.has(m)) stillOn.delete(m);
}
function groupDevice(bridge, g, clientsByMac) {
  const old = eeroData().moved || {}, macs = g.macs.filter((m) => !old[m] || (clientsByMac[m] || {}).connected || !g.macs.includes(old[m])); // one phone counts once
  const members = macs.map((m) => clientsByMac[m]).filter(Boolean);
  const paused = members.filter((c) => c.paused).length, other = shutGroup(g) ? 0 : members.filter((c) => c.paused && heldBy(macKey(c.mac), g)).length, own = members.length - other, about = ((bridge.state || {}).about || {})[g.id] || {};
  return {
    id: 'eerogroup-' + g.id, adapter: 'eero', kind: 'internet', parentId: bridge.id, name: g.name,
    caps: ['onoff'], config: { groupId: g.id },
    info: { model: 'Wi-Fi group', members: members.map(clientName), missing: macs.length - members.length, along: about.along || [], left: about.left || [] },
    state: { on: g.profileUrl && g.paused ? false : members.length ? !own || paused - other < own : !!g.profileUrl || !g.out, paused, total: members.length, other, // other: blocked with another group they're in
      still: about.still || [] },
  };
}

module.exports = {
  name: 'eero',
  label: 'eero',
  account: true,
  minRefreshMs: 60000, // each check is several eero requests through the helper program; every 15 s was too heavy for the 2 GB tablet (opening the Internet page still re-reads at once)
  // Children not returned by refresh (a deleted group, hidden eero profiles) are removed.
  pruneChildren: true,
  loginFields: [{ key: 'login', label: 'eero account email or phone number (with country code, e.g. +44…)', type: 'email' }],

  isConnected() { return !!eeroData().token; },

  // The hub restarts often on the small tablet: bring back the last device list straight away, so the Internet page is never empty.
  restoreState() {
    const e = eeroData();
    return e.cache ? Object.assign({}, e.cache, { groups: e.groups, stale: true }) : {};
  },

  // Step 1: eero sends a code by email or text.
  async login(fields) {
    const login = String((fields && fields.login) || '').trim();
    if (!login) throw new Error('Enter your eero email or phone number');
    const d = await call('POST', '/2.2/login', { login }, 'none');
    eeroData().pendingToken = d.user_token;
    store.save();
    return { step: 'code', message: 'eero has sent a code to ' + login + '. Enter it here.' };
  },

  // Step 2: the code. Returns the account "bridge" device to add.
  async verify(code) {
    const e = eeroData();
    if (!e.pendingToken) throw new Error('Start again: enter your email or phone first');
    await call('POST', '/2.2/login/verify', { code: String(code || '').trim() }, e.pendingToken);
    e.token = e.pendingToken;
    e.pendingToken = null;
    store.save();
    return {
      id: ACCOUNT_ID, adapter: 'eero', kind: 'bridge', name: 'eero Wi-Fi', caps: [],
      info: { model: 'eero account' }, needs: null,
    };
  },

  disconnect() {
    const e = eeroData();
    e.token = null; e.pendingToken = null;
    store.save();
  },

  // A quick look between the full ones: one small question instead of five. True when there is something for a full look to do: a device is here that the
  // hub has never seen, or that is blocked and has internet all the same, or one that waits for its card's answer has got its address and can be blocked. Asked for each
  // at most once a minute.
  async glance(dev) {
    const e = eeroData(), g = e.guard;
    if (!e.token || !g || !g.on || dev.needs || !devicesUrl || g.net !== dev.config.networkId || acting || settling || !security.hasPin()) return false;
    const list = await call('GET', devicesUrl) || [], t = Date.now(), own = await ownIps(), here = list.some((c) => c.ip && own.has(c.ip)); let found = false;
    for (const [k, at] of spotted) if (t - at > 60000) spotted.delete(k);
    const out = new Set([].concat(...Object.values(blockedNow()).map((x) => [...x])).concat([...along(list).keys()]));
    // No internet from this moment on, before the full look sorts it out (never the tablet itself). Somebody who is blocked tries one address after the other.
    if (out.size && here && !g.blind) await few(list.filter((c) => { const m = macKey(c.mac); return m && c.connected && !c.paused && !c.blacklisted && c.ip && !own.has(c.ip) && !always(m) && !spotted.has(m + ' off') && (out.has(m) || (!g.known[m] && !g.held[m])); }), async (c) => {
      const m = macKey(c.mac); spotted.set(m + ' off', t); await call('PUT', '/2.3/networks/' + dev.config.networkId + '/devices/' + m, { paused: true }).catch((err) => { if (err.loggedOut) throw err; });
    });
    const late = (m, most) => { const n = online.get(m) || 0; if (t - (spotted.get(m + ' out') || 0) < (n > (most || 3) ? 60000 : 9000)) return false; spotted.set(m + ' out', t); online.set(m, n + 1); return true; };
    const bare = new Set(((dev.state || {}).clients || []).filter((c) => c.isNew && /\([0-9a-f:]{5}\)$/i.test(c.name)).map((c) => c.mac)); // eero had no name for it yet as it came
    for (const c of list) {
      const m = macKey(c.mac), k = m + (c.ip ? ' ip' : '') + (c.hostname ? ' name' : ''); if (!m || !c.connected) continue;
      if (soon.has(m)) { if (late(m, 9)) found = true; continue; } // clear in a moment who it is
      if (c.paused || c.blacklisted) online.delete(m);
      else if ((out.has(m) || (g.held[m] && c.ip && !(g.shut || {})[m])) && late(m)) found = true; // it has internet, and it shouldn't
      if (out.size && !(lastClients.get(m) || {}).connected && !spotted.has(m + ' back')) { spotted.set(m + ' back', t); found = true; } // somebody is blocked, and this one just came: is it that one, at an address that was allowed once?
      if (spotted.has(k)) continue;
      if ((e.cleared || {})[m] || (g.held[m] ? c.hostname && bare.has(m) : !g.known[m])) { spotted.set(k, t); found = true; }
    }
    return found;
  },

  async refresh(dev, ctx) {
    if (dev.parentId) return; // groups are refreshed by the account
    if (!eeroData().token) { dev.needs = 'account'; return; }
    let data, settled;
    try { data = await freshLoad(dev); } catch (e) { if (e.loggedOut) dev.needs = 'account'; throw e; }
    const trouble = []; // a step that fails must not stop the rest: names, who is online and who is blocked are shown anyway
    const step = async (what, fn) => { try { return await fn(); } catch (e) { if (e.loggedOut) { dev.needs = 'account'; throw e; } console.error('[eero] ' + what + ': ' + e.message); trouble.push(what + ': ' + e.message); } };
    if (data && await step('unblocking', () => openOnce(dev, data, (id) => this._action({ parentId: dev.id, config: { groupId: id } }, 'power', true, { parent: dev })))) data = await freshLoad(dev);
    if (!data) return; // somebody keeps switching: next time
    settling = new Promise((r) => { settled = r; });
    try { return await this._show(dev, data, step, trouble, ctx); } finally { settling = null; settled(); }
  },

  // What was read: put into force, and shown.
  async _show(dev, data, step, trouble, ctx) {
    dev.needs = null;
    // Blocked in the eero app in some other way than "pause" (e.g. a blocked device, or its profile paused): any true flag with block/paus/black in its name.
    const flagged = (o) => Object.keys(o || {}).filter((k) => BLOCK_KEY.test(k) && o[k] === true);
    const profPaused = {};
    const inPaused = {}; // eero lists who is in a Profile on the Profile, not always on the device
    for (const p of data.profiles) if (flagged(p).length || p.paused === true) { profPaused[p.name] = true; for (const m of profileMacs(p, data.clients)) inPaused[m] = p.name; }
    const pauseOne = async (mac, paused) => { // a block that eero trips over is tried again at once
      const go = () => call('PUT', '/2.3/networks/' + dev.config.networkId + '/devices/' + mac, { paused });
      return go().catch(async (e) => { if (e.loggedOut || !paused || /404|not.?found/i.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 700)); return go(); });
    };
    await step('this tablet', () => keepMe(dev, data));
    if (eeroData().sync && data.profilesOk) followProfiles(data);
    if (!eeroData().sync || data.profilesOk) await step('blocking', () => holdOut(dev, data, pauseOne));
    if (eeroData().sync && data.profilesOk) await step('blocking', () => holdBlocked(data, pauseOne));
    // A name or type that eero has taken over is eero's from now on, so a later change in the eero app shows here.
    const own = eeroData();
    keepNames(own, data.clients);
    for (const c of data.clients) {
      const m = macKey(c.mac);
      // Renamed in the eero app since it was named here (or eero took the hub's name): eero's name counts from now on.
      const was = (own.namesWas || {})[m];
      if (own.names && own.names[m] && c.nickname && (own.names[m] === c.nickname || c.nickname !== was)) { delete own.names[m]; if (own.namesWas) delete own.namesWas[m]; }
      // eero didn't take the name given here (it was busy, or the device was away): offer it again now and then, so both keep the same names.
      if (own.names && own.names[m] && Date.now() - (nameSent.get(m) || 0) > 10 * 60000) {
        nameSent.set(m, Date.now());
        await step('names', () => call('PUT', '/2.3/networks/' + dev.config.networkId + '/devices/' + m, { nickname: own.names[m] }).catch((e) => { if (e.loggedOut) throw e; }));
      }
      if (own.types && own.types[m] && own.types[m] === c.device_type && c.device_type !== 'generic') delete own.types[m]; // "Other" picked by hand is kept: it would be guessed at again
    }
    for (const c of data.clients) if (always(c.mac) && c.paused) {
      try { await call('PUT', '/2.3/networks/' + dev.config.networkId + '/devices/' + macKey(c.mac), { paused: false }); c.paused = false; } catch (e) { if (e.loggedOut) throw e; console.error('[eero] could not put ' + clientName(c) + ' back online: ' + e.message); }
    }
    // What the hub itself calls the device with that address: eero may only know a monitor as "Samsung". Kept for when it's off.
    const hubNames = {}, seenAs = eeroData().hubNames = eeroData().hubNames || {};
    for (const d of Object.values(store.load().devices || {})) if (d && d.name && d.adapter !== 'eero' && !d.parentId) {
      if (d.ip) hubNames[d.ip] = hubNames[d.ip] || d.name;
      const m = macKey((d.info && d.info.mac) || (d.config && d.config.mac)); if (m) seenAs[m] = d.name;
    }
    const hubKinds = {};
    for (const d of Object.values(store.load().devices || {})) if (d && d.ip && d.kind) hubKinds[d.ip] = d.kind;
    const answers = askPhones(data.clients).catch(() => {});
    await step('new devices', () => guardNew(dev, data, (mac, on) => pauseOne(mac, on !== false), (mac) => call('GET', '/2.3/networks/' + dev.config.networkId + '/devices/' + mac)));
    whoIs(data.clients).catch(() => {}); // not waited for: shows at the next look
    const guard = eeroData().guard;
    if (data.clients.some((c) => { const m = macKey(c.mac); return c.connected && guard.held[m] > Date.now() - 20 * 60000 && !(guard.quiet || {})[m]; })) await answers; // a second at most: then it's clear at once whose it is
    const byMac = {};
    for (const c of data.clients) byMac[macKey(c.mac)] = c;
    // Unblocked, but not back on the Wi-Fi yet: eero lists those nowhere, and here they would seem to be gone.
    const away = Object.entries(eeroData().bl || {}).filter(([m, x]) => { // only with a name of its own, and for three days: not every old address that was ever let go
      const n = x.was && (x.was.nickname || x.was.hostname || x.was.display_name);
      return x.back && !byMac[m] && n && n !== x.was.manufacturer && !/\([0-9a-f]{2}:[0-9a-f]{2}\)$/i.test(n) && Date.now() - x.at < 3 * 86400000;
    }).map(([m, x]) => Object.assign({}, x.was, { mac: m, away: true, connected: false, paused: false, blacklisted: false, ip: '' }));
    oldBlocked.clear(); for (const c of data.clients) if ((own.moved || {})[macKey(c.mac)] && (c.blacklisted || c.paused)) oldBlocked.add(macKey(c.mac));
    dev.state = {
      moved: Object.keys(own.moved || {}), network: data.network.name,
      net: netInfo(data.network),
      clients: dedupe(data.clients.concat(away).filter((c) => (c.connected && !justMoved(macKey(c.mac)) && !leftThere(macKey(c.mac))) || !((own.moved || {})[macKey(c.mac)] || (own.cleared || {})[macKey(c.mac)])).map((c) => {
        const mac = macKey(c.mac), custom = (eeroData().names || {})[mac], priv = isPrivate(mac);
        let name = custom || clientName(c);
        const generic = !custom && !c.nickname && !c.hostname && !c.display_name, said = (own.said || {})[mac] || '';
        // By its own address for sure; by IP address only while it's connected and eero has no name for it, as those get handed on to other devices.
        const found = (eeroData().found || {})[mac] || {};
        const also = (seenAs[mac] || (c.connected && c.ip && !priv && !custom && !c.nickname && hubNames[c.ip]) || found.name || '').replace(/^\[TV\]\s*/i, '');
        const bland = !custom && !c.nickname && BLAND.test(name) ? name : ''; // a name that says nothing: what the hub knows it as is better
        if ((generic || bland) && also) name = also;
        else if (!custom && !c.nickname && /^nintendo(?!.*(switch|wii|ds\b))/i.test(name)) name = 'Nintendo Switch'; // eero only knows its maker ("Nintendo Co., Ltd.")
        else if (!custom && !c.nickname && PLAIN.test(name) && ownName(said)) name = said.replace(/-/g, ' '); // "iphone" for the router, but the phone itself says "Annas-iPhone"
        else if (generic && (priv || name === mac)) { // it doesn't say what it is either ("generic"): an unknown device
          const by = c.manufacturer && c.manufacturer !== 'Apple' ? c.manufacturer + ' ' : '', what = /^(generic|unknown)?$/i.test(c.device_type || '') ? '' : typeLabel(c.device_type);
          name = by + (what || (by ? 'device' : 'Unknown device')) + ' (' + mac.slice(-5) + ')';
        }
        return {
          mac, name, also: also && !sameName(also, name) ? also : '', inEero: bland && name !== bland ? bland : '', renamed: !!custom, room: (eeroData().rooms || {})[mac] || '', ip: c.ip, connected: !!c.connected, paused: !!c.paused, private: priv,
          maker: c.manufacturer || '', model: c.model_name || found.model || '', type: clientType(c, (eeroData().types || {})[mac], hubKinds), profile: c.profile ? c.profile.name : null,
          host: c.hostname || c.display_name || '', says: said, lastSeen: c.last_active || null, nickname: c.nickname && loose(c.nickname) === loose(c.hostname) && PLAIN.test(c.nickname) ? '' : c.nickname || '', auto: !!(own.auto || {})[mac],
          fixed: fixed({ mac }), always: always(mac), listed: !!c.blacklisted, away: !!c.away, isNew: !!guard.held[mac], quiet: !!(guard.quiet || {})[mac], blockKeys: flagged(c), blockedOther: !c.paused && (flagged(c).length ? 'eero' : (c.profile && profPaused[c.profile.name] ? c.profile.name : inPaused[mac] || '')),
        };
      })).sort((a, b) => (b.connected - a.connected) || a.name.localeCompare(b.name)),
      groups: eeroData().groups,
      profiles: data.profiles.map((p) => p.name),
      held: Object.assign({}, guard.held), guard: !!guard.on, blind: !!guard.blind,
      showProfiles: !!eeroData().showProfiles, sync: !!eeroData().sync, syncedAt: Date.now(), trouble: trouble[0] || null, hubIn: meSays(),
    };
    guard.maybe = guard.maybe || {};
    for (const m of Object.keys(guard.maybe)) if (!guard.held[m]) delete guard.maybe[m];
    for (const m of Object.keys(guard.held)) if (Date.now() - guard.held[m] < 15 * 60000) { const who = whoseIsIt(dev.state.clients.filter((c) => !fixed(c)), guard.held[m]); if (who) guard.maybe[m] = who; }
    for (const c of dev.state.clients) if (c.isNew && guard.maybe[c.mac]) c.maybe = guard.maybe[c.mac];
    comings(data.clients, dev.state.clients);
    await step('new devices', async () => settle(dev, guard, pauseOne, clues(dev, guard, data.clients, await ownIps())));
    await step('blocking', () => noLeftovers(dev, guard, pauseOne));
    oneTile(dev, ctx); backAgain(dev, data.clients, ctx); oldPhones(dev, data.clients, ctx); twoAfterAll(dev, data.clients, ctx); startAfresh(dev, guard, ctx); setTimeout(() => { sameOnce(dev, ctx); itsOnce(dev, ctx); }, 0); newButKnown(dev, guard.held, data.clients, ctx);
    await step('names', () => whoseNow(dev, (mac, name) => nameClient(dev, mac, name)));
    await step('names', () => nintendoOnce(dev));
    kidsOnce(dev, ctx);
    sayWho(dev, data.clients); const one = {}; for (const c of dev.state.clients) if (c.with && !c.renamed && !c.nickname) one[c.mac] = c.with.slice(0, 3).join(' or ');
    dev.state.held = Object.assign({}, guard.held); dev.state.log = eeroData().log.slice(0, 120).map((x) => (one[x.mac] ? Object.assign({}, x, { name: one[x.mac] }) : x)); dev.state.whose = eeroData().whose || null; dev.state.whoseSaid = freshly(eeroData().whoseSaid);
    eeroData().cache = { log: dev.state.log, network: dev.state.network, net: dev.state.net, clients: dev.state.clients, profiles: dev.state.profiles, showProfiles: dev.state.showProfiles, syncedAt: dev.state.syncedAt };
    store.save();
    const children = eeroData().groups.map((g) => groupDevice(dev, g, byMac));
    // The Profiles made in the eero app are left out unless asked for: the hub's own groups replace them.
    if (eeroData().showProfiles && !eeroData().sync) for (const p of data.profiles) {
      children.push({
        id: 'eeroprofile-' + String(p.url).split('/').pop(), adapter: 'eero', kind: 'internet', parentId: dev.id,
        name: p.name, caps: ['onoff'], config: { profileUrl: p.url },
        info: { model: 'eero profile', members: (p.devices || []).map(clientName) }, state: { on: !p.paused },
      });
    }
    return children;
  },

  action(dev, action, value, ctx) { if (action === 'sync') return Promise.resolve(); note(dev, action, value); return switching(() => this._action(dev, action, value, ctx)); },
  waits: true, // a read asked for while another is running waits for that one (core/registry.js)

  async _action(dev, action, value, ctx) {
    const bridge = dev.parentId ? ctx.parent : dev;
    if (!bridge) throw new Error('Connect eero in Settings first');
    const netPath = '/2.3/networks/' + bridge.config.networkId;
    const pause = (mac, paused) => call('PUT', netPath + '/devices/' + mac, { paused });
    // Asks eero whether these really are blocked (or not) now: "OK" from eero alone is not enough. Gives back the ones that aren't (none if eero won't say).
    const notYet = async (macs, paused) => {
      let left = macs;
      for (let i = 0; i < 3 && left.length; i++) {
        if (i) for (const m of left) await pause(m, paused).catch(() => null);
        await new Promise((r) => setTimeout(r, i ? 1200 : 300));
        const now = await call('GET', bridge.config.networkUrl + '/devices').catch(() => null);
        if (!Array.isArray(now)) return [];
        left = left.filter((m) => now.some((c) => macKey(c.mac) === m && !!c.paused !== paused));
      }
      return left;
    };

    const with1 = (g, free) => [...along((bridge.state && bridge.state.clients) || [], g)].filter((x) => x[1].g === g && !(free && heldBy(x[1].root, g))).map((x) => x[0]); // (those that go along: put on the list by the look right after this)
    const membersOf = (g) => [...new Set(g.macs)].filter((m) => !always(m));
    // Everyone in the group who is on eero's block list, whoever put them there: also one blocked by itself, in the eero app, or that eero confirmed too late.
    const freeGroup = async (g) => {
      const e = eeroData(), bl = e.bl = e.bl || {}, known = (bridge.state && bridge.state.clients) || [], nameOf = (m) => ((known.find((c) => c.mac === m) || {}).name || '').trim();
      const more = new Set(with1(g, true)), kept = (m) => heldBy(m, g), mine = Object.keys(bl).filter((m) => (bl[m].by === g.id || (bl[m].by === 'with' && more.has(m))) && !bl[m].back && !kept(m)), names = g.macs.filter((m) => isPrivate(m) && !kept(m)).map(nameOf).filter((n) => n && !PLAIN.test(n));
      const inOne = new Set([].concat(...e.groups.map((x) => x.macs))), list = ((await blackList(bridge)) || []).map(blackMac).filter(Boolean);
      const stuck = list.filter((m) => !mine.includes(m) && !kept(m) && (g.macs.includes(m) || (isPrivate(m) && !inOne.has(m) && names.some((n) => sameName(n, nameOf(m)))))); // the same phone under another private address
      for (const m of g.macs) if (bl[m] && bl[m].by === g.id && !bl[m].back && kept(m)) bl[m].by = kept(m).id; // in another group that is blocked too
      for (const m of stuck) bl[m] = Object.assign((bl[m] || {}).grp ? { grp: bl[m].grp } : {}, { by: g.id, at: Date.now(), was: (bl[m] || {}).was || known.filter((c) => c.mac === m).map((c) => ({ hostname: c.name }))[0] || {} });
      const left = await letBack(bridge, mine.concat(stuck));
      const who = left.map((m) => nameOf(m) || m.slice(-5)); // the others go on; said at the end
      return left.length ? new Error('eero did not let everyone in ' + g.name + ' back on the Wi-Fi: ' + who.join(', ') + '. Try again.') : null;
    };
    // Let back, but not everyone: some are in another group that is still blocked. Said, or it looks as if it didn't work.
    const stillIn = (g) => {
      const l = ((bridge.state && bridge.state.clients) || []).map((c) => [c, [c.mac].concat(c.others || []).filter((m) => g.macs.includes(m)).map((m) => heldBy(m, g))[0]]).filter((x) => x[1]); if (!l.length) return undefined;
      const by = [...new Set(l.map((x) => x[1].name))];
      return { note: g.name + ' is unblocked. ' + (l.length > 3 ? l.length + ' of its devices stay' : l.map((x) => x[0].name).join(' and ') + (l.length > 1 ? ' stay' : ' stays')) + ' blocked, because ' + by.join(' and ') + (by.length > 1 ? ' are' : ' is') + ' still blocked.' };
    };
    // Some couldn't be thrown off the Wi-Fi: said, so nobody thinks they were.
    const onlyPaused = (g, mild, clients) => {
      const on = mild.map((m) => clients.find((c) => macKey(c.mac) === m)).filter((c) => c && c.connected);
      return on.length ? { note: g.name + ' is blocked. eero wouldn\'t take ' + (on.length > 3 ? on.length + ' devices' : on.map((c) => c.name || clientName(c)).join(', ')) + ' off the Wi-Fi, so ' + (on.length > 1 ? 'they have' : 'it has') + ' no internet instead.' } : undefined;
    };

    if (action === 'power' && dev.config.groupId) {
      const g = eeroData().groups.find((x) => x.id === dev.config.groupId);
      if (!g) throw new Error('Group not found');
      const opened = () => { const e = eeroData(); if (e.openUp2) e.openUp2 = e.openUp2.filter((x) => x !== g.id); };
      if (!value) { opened(); if (eeroData().guard) delete eeroData().guard.free; }
      const withs = value ? with1(g, true) : [];
      if (eeroData().sync && g.profileUrl) {
        g.out = !value; delete g.but;
        await call('PUT', g.profileUrl, { paused: !value });
        const stuck = value ? await freeGroup(g) : null;
        const p = (await readProfiles(bridge)).profiles.find((x) => x.url === g.profileUrl);
        if (!p || !!p.paused === !!value) throw new Error('eero did not switch ' + g.name + '. Try again.');
        g.paused = !!p.paused;
        const mild = value ? [] : await shut(bridge, membersOf(g), g.id); // the ones eero wouldn't block: paused, just below
        const now = await readProfiles(bridge);
        if (value) { // each one's own pause is lifted too, also where eero or the hub thinks there is none
          const here = now.clients.filter((c) => !c.blacklisted && !heldBy(macKey(c.mac), g) && (g.macs.includes(macKey(c.mac)) || (c.connected && withs.includes(macKey(c.mac))))).map((c) => macKey(c.mac));
          await few(here, (m) => pause(m, false).catch((err) => { if (err.loggedOut) throw err; }));
          await few(now.clients.filter((c) => c.leftMark && here.includes(macKey(c.mac))), (c) => call('PUT', netPath + '/devices/' + macKey(c.mac), { blacklisted: false }).catch((err) => { if (err.loggedOut) throw err; }));
          if ((await notYet(here, false)).length) throw new Error('eero did not unblock everyone in ' + g.name + '. Try again.');
          for (const c of now.clients) if (here.includes(macKey(c.mac))) c.paused = false;
        }
        await holdBlocked(now, pause);
        if (stuck) throw stuck;
        if (value) { opened(); return stillIn(g); }
        const still = now.clients.filter((c) => c.connected && !c.blacklisted && !always(c.mac) && g.macs.includes(macKey(c.mac))).map((c) => macKey(c.mac));
        const slow = await notYet(still, true);
        if (slow.length) return { note: g.name + ' is blocked, but eero hasn\'t confirmed it for ' + slow.map((m) => clientName(now.clients.find((c) => macKey(c.mac) === m))).join(', ') + '. The hub keeps trying.' };
        return onlyPaused(g, mild, now.clients);
      }
      // One old device eero has forgotten must not stop the rest of the group: do them all, then say which failed.
      const failed = [], names = {}, sent = [];
      for (const c of (bridge.state && bridge.state.clients) || []) names[c.mac] = c.name;
      const extra = value ? (g.each || []) : with1(g);
      g.each = value ? [] : extra;
      g.out = !value; delete g.but;
      let mild = [], stuck = null;
      if (value) stuck = await freeGroup(g); else mild = await shut(bridge, g.macs.concat(extra.filter((m) => !g.macs.includes(m))), g.id);
      const shutOut = (mac) => !value && !!(eeroData().bl || {})[mac] && !mild.includes(mac), goes = value ? along((bridge.state && bridge.state.clients) || []) : new Map(); // goes: blocked along with somebody else still
      for (const mac of g.macs.concat(extra.filter((m) => !g.macs.includes(m)))) {
        if ((!value && always(mac)) || (value && (heldBy(mac, g) || goes.has(mac))) || shutOut(mac) || (value && !lastClients.has(mac) && (eeroData().bl || {})[mac])) continue;
        try { await pause(mac, !value); sent.push(mac); } catch (e) {
          if (e.loggedOut) throw e;
          if (!/404|not.?found/i.test(e.message) || g.macs.length === 1) failed.push((names[mac] || mac) + ': ' + e.message);
        }
      }
      for (const mac of await notYet(sent, !value)) failed.push((names[mac] || mac) + ': eero did not ' + (value ? 'unblock' : 'block') + ' it');
      if (stuck) throw stuck;
      if (failed.length) throw new Error('Not switched: ' + failed.join(', '));
      if (!value) return onlyPaused(g, mild, (bridge.state && bridge.state.clients) || []);
      opened();
      return stillIn(g);
    }
    if (action === 'power' && dev.config.profileUrl) {
      await call('PUT', dev.config.profileUrl, { paused: !value });
      return;
    }
    // "Dismiss" on the new-device card: it stays blocked, and no screen asks about it again. Needs no PIN, as nothing is let through.
    if (action === 'dismissNew') {
      const g = eeroData().guard || {}; g.quiet = g.quiet || {};
      for (const m of ((value && value.macs) || []).map(macKey)) if ((g.held || {})[m]) g.quiet[m] = 1;
      dev.state = Object.assign({}, dev.state, { clients: (dev.state.clients || []).map((c) => (g.quiet[c.mac] ? Object.assign({}, c, { quiet: true }) : c)) });
      store.save();
      return { skipRefresh: true };
    }
    // { macs, blocked }: off the list, to start afresh. Only what isn't here and is in no group. When one comes back it is new: blocked until it's allowed, as any
    // new device. What it was called by hand stays with it. Needs no PIN: nothing is let through. blocked: also those on eero's block list (with the PIN). They
    // come off it, or they could never ask to be let in, and stay paused, so there is no moment with internet either.
    if (action === 'clearClients') {
      const e = eeroData(), g = e.guard = e.guard || { on: true, known: {}, held: {} }, rows = (bridge.state && bridge.state.clients) || [], out = e.cleared = e.cleared || {}, off = new Set(), black = new Set();
      if (value && value.blocked && !(g.on && security.hasPin())) throw new Error('Switch on "Block new devices until I allow them" first (Settings → Kids\' internet), or these could just come back on the Wi-Fi.');
      for (const m of ((value && value.macs) || []).map(macKey)) {
        const c = rows.find((x) => x.mac === m), all = c ? [m].concat(c.others || []) : [], shut1 = !!c && (c.listed || !!c.blockedOther || all.some((x) => (e.bl || {})[x] && !e.bl[x].back));
        if (!c || c.connected || (shut1 && !value.blocked) || all.some((x) => always(x) || e.groups.some((y) => y.macs.includes(x)))) continue;
        for (const x of all.concat(Object.keys(e.moved || {}).filter((y) => all.includes(e.moved[y])))) { off.add(x); if (shut1) black.add(x); }
      }
      if (black.size) {
        await few([...black], (m) => pause(m, true).catch((err) => { if (err.loggedOut) throw err; })); // before it comes off the list, and once more after: eero may not know it until then
        for (const m of await letBack(bridge, [...black])) { off.delete(m); black.delete(m); }
        await few([...black], (m) => pause(m, true).catch((err) => { if (err.loggedOut) throw err; }));
      }
      if (!off.size) throw new Error('Nothing was cleared: they are on the Wi-Fi again, blocked, or in a group.');
      for (const m of off) { out[m] = { at: Date.now(), seen: +new Date((rows.find((c) => c.mac === m) || {}).lastSeen || 0) || 0 }; for (const k of [g.known, g.held, g.quiet, g.maybe, g.with, g.doubt, g.met, g.free, e.borne, e.bl, e.lastAs, e.onWifi, e.moved, e.called]) if (k) delete k[m]; }
      const stays = (x) => !off.has(x.mac);
      e.log = (e.log || []).filter(stays);
      dev.state = Object.assign({}, dev.state, { clients: ((dev.state || {}).clients || []).filter(stays), log: ((dev.state || {}).log || []).filter(stays), held: Object.assign({}, g.held) });
      if (e.cache) Object.assign(e.cache, { clients: dev.state.clients, log: dev.state.log });
      store.save();
      return { skipRefresh: true };
    }
    if (action === 'pauseClient') {
      if (value.paused && always(value.mac)) throw new Error(KEPT);
      if (value.paused && process.env.HUB_EERO_ME !== '0') { const c = lastClients.get(macKey(value.mac)); if (c && c.connected && c.ip && (await ownIps()).has(c.ip)) throw new Error('That\'s the hub\'s own tablet. It is never blocked.'); }
      const row0 = (mac) => { const c = ((bridge.state && bridge.state.clients) || []).find((x) => x.mac === mac); return c && c.blockKeys && c.blockKeys.length ? c : null; };
      const sent = [], off = [];
      // Asked for by voice: the old addresses shown as one with it go along, as they do from the screen.
      const row = value.others ? null : ((bridge.state && bridge.state.clients) || []).find((c) => c.mac === macKey(value.mac));
      // Its old addresses are not in the list any more, so they go along quietly: blocked here is blocked there, and let in here is let in there.
      const was = Object.keys(eeroData().moved || {}).filter((m) => eeroData().moved[m] === macKey(value.mac) && !always(m)), quiet = (e) => { if (e.loggedOut) throw e; };
      if (value.paused && was.length) await shut(bridge, was, 'one').catch(quiet);
      else for (const m of was.filter((x) => (eeroData().bl || {})[x] || oldBlocked.has(x))) { await letBack(bridge, [m]).catch(quiet); await pause(m, false).catch(quiet); }
      for (const m of [value.mac].concat(value.others || (row && row.others) || [])) {
        const mac = macKey(m);
        if (value.paused) { if (!always(mac)) off.push(mac); continue; } // an old address can share its name with one that stays online
        const allow = () => { const g = eeroData().guard; if (g) { if (along(((bridge.state && bridge.state.clients) || [])).has(mac)) (g.free = g.free || {})[mac] = 1; for (const k of ['held', 'with', 'doubt']) if (g[k]) delete g[k][mac]; g.known[mac] = 1; for (const id of Object.keys(blockedNow())) ((g.met = g.met || {})[mac] = g.met[mac] || {})[id] = 1; store.save(); } };
        const whole = eeroData().sync ? eeroData().groups.filter((x) => x.paused && x.macs.includes(mac)).map((x) => x.name) : [];
        if (whole.length) throw new Error(whole.length > 1 ? 'The groups ' + whole.join(' and ') + ' are blocked. Unblock them, or take this device out of them.' : 'The whole group ' + whole[0] + ' is blocked. Unblock the group, or move this device out of it.');
        const out = !!(eeroData().bl || {})[mac] || (row0(mac) || {}).blockKeys, freed = out && !!(await blackList(bridge));
        // Blocked in the eero app, not here: written down too, so it still shows (as offline) until it's back on the Wi-Fi, and any pause is lifted then.
        const bl = eeroData().bl = eeroData().bl || {}, seen = ((bridge.state && bridge.state.clients) || []).find((c) => c.mac === mac || (c.others || []).includes(mac));
        if (out && seen && !bl[mac]) bl[mac] = { by: '', at: Date.now(), was: { hostname: seen.name, manufacturer: seen.maker, device_type: seen.type } };
        if (out && (await letBack(bridge, [mac])).length) throw new Error('eero did not let this device back on the Wi-Fi. Try again.');
        for (const g of eeroData().sync ? [] : eeroData().groups) if (g.out && g.macs.includes(mac)) g.but = (g.but || []).concat([mac]); // this one is let out of its blocked group
        // Unblock: lift the hub's pause and any other block flag eero has set on this device, then read eero back
        // (after a short wait) and only report success if eero itself now says the device is not blocked.
        const BROAD = /block|paus|black|deny|denied|restrict|ban/i, BENIGN = /ad_?block|adblock|threat|malware|safe|filter|schedule/i;
        const bad = (o) => Object.keys(o || {}).filter((k) => (BLOCK_KEY.test(k) || k === 'paused' || (BROAD.test(k) && !BENIGN.test(k))) && o[k] === true);
        let dev2 = null;
        try { dev2 = await call('GET', netPath + '/devices/' + mac); } catch (e) { /* fall back to a plain unpause */ }
        await pause(mac, false).catch((e) => { if (e.loggedOut || !out) throw e; }); // just let back in: eero may not list it yet
        const failed = [];
        for (const k of bad(dev2)) {
          if (k === 'paused') continue;
          try { await call('PUT', netPath + '/devices/' + mac, { [k]: false }); } catch (e) { failed.push(k + ' (' + e.message + ')'); }
        }
        let left = [], after = null;
        for (let i = 0; i < 3; i++) {
          await new Promise((r) => setTimeout(r, 1200));
          try { after = await call('GET', netPath + '/devices/' + mac); } catch (e) { after = null; }
          left = bad(after).filter((k) => !(freed && k === 'blacklisted')); // off the list: that mark is only late
          if (!left.length) break;
          if (left.includes('paused')) { try { await pause(mac, false); } catch (e) { /* retry next loop */ } }
        }
        if (left.length) throw new Error('eero still has this device blocked: ' + left.join(', ') + (failed.length ? '. Could not clear: ' + failed.join('; ') : '') + (after && after.profile ? '. Profile: ' + after.profile.name : ''));
        allow();
      }
      for (const mac of off.length ? await shut(bridge, off, 'one') : []) { await pause(mac, true); (eeroData().mild = eeroData().mild || {})[mac] = 1; sent.push(mac); } // paused instead when eero won't block it
      if ((await notYet(sent, true)).length) throw new Error('eero did not block this device. Try again.');
      return;
    }
    // From the list of blocked devices: { items: [{ mac, groupId }] }. Off eero's block list, with internet, and into that group (also when it only comes back on
    // the Wi-Fi later: holdOut does the rest then).
    if (action === 'letIn') {
      const e = eeroData(), bl = e.bl = e.bl || {}, known = (bridge.state && bridge.state.clients) || [], macs = [];
      for (const it of (value && value.items) || []) {
        const row = known.find((c) => c.mac === macKey(it.mac)), g = it.groupId && !it.keep ? e.groups.find((x) => x.id === it.groupId) : null, shut1 = row && (it.keep || g) && groupsOf(row).find(shutGroup); // keep: it stays in the groups it's in; groupId: in that one as well
        if (!row) continue;
        if (shut1) throw new Error(shut1.name + ' is blocked right now. Unblock the group first.');
        if (it.groupId && !it.keep && !g) throw new Error('Group not found');
        if (g && (g.out || g.paused)) throw new Error(g.name + ' is blocked right now. Unblock the group first.');
        for (const m of [row.mac].concat(row.others || [])) {
          macs.push(m); refused.delete(m);
          const home = e.sync && (it.keep || g) && (homeOf(m) || {}).id; // the Profile it goes back into
          if (home && g && !g.macs.includes(m)) alsoIn(g, [m], true);
          bl[m] = Object.assign(home ? { grp: home } : {}, { by: g ? g.id : '', at: Date.now(), was: Object.assign({ hostname: row.name, manufacturer: row.maker }, (bl[m] || {}).was) });
          if (g && !e.sync && !g.macs.includes(m)) g.macs.push(m);
          if (e.guard) { delete (e.guard.held || {})[m]; (e.guard.known = e.guard.known || {})[m] = 1; }
        }
      }
      if (!macs.length) throw new Error('Pick a device first');
      const left = await letBack(bridge, macs);
      await few(macs.filter((m) => !left.includes(m) && lastClients.has(m)), async (m) => { // not every one is back on eero's list yet
        await pause(m, false).catch((err) => { if (err.loggedOut) throw err; });
        await call('PUT', netPath + '/devices/' + m, { blacklisted: false }).catch((err) => { if (err.loggedOut) throw err; });
      });
      if (left.length) throw new Error('eero did not let these back: ' + [...new Set(left.map((m) => (known.find((c) => c.mac === m || (c.others || []).includes(m)) || { name: m.slice(-5) }).name))].join(', ') + '. Try again.');
      return;
    }
    if (action === 'renameClient') {
      // One that is blocked, or in a group, gets a name that somebody else's phone bears already: that one doesn't go along with it from then on (along).
      { const e = eeroData(), m = macKey(value.mac), rows = (bridge.state && bridge.state.clients) || [], it = rows.find((c) => c.mac === m), k = it && (groupsOf(it).length || shutNow(it)) && bearer(value.name, it.type);
        if (k && k !== bearer(it.name, it.type)) for (const c of rows) if (c.mac !== m && !groupsOf(c).length && bearer(c.name, c.type) === k) { const b = e.borne = e.borne || {}; (b[c.mac] = b[c.mac] || {})[m] = 1; } }
      await nameClient(dev, value.mac, value.name);
      // The name of a phone that is away, given to one that is here and has internet: it is that phone, with a new address.
      const rows = (bridge.state && bridge.state.clients) || [], mac = macKey(value.mac), me = rows.find((c) => c.mac === mac), held = (eeroData().guard || {}).held || {};
      const same = (n) => loose(n).replace(/iphone/, 'phone'), fits = (c) => /^(phone|tablet)$/.test(c.type) && c.mac !== mac && (me.private || c.private) && !c.connected && !c.listed && !fixed(c) && (c.renamed || c.nickname) && same(c.name) === same(value.name);
      const before = me && value.name && me.connected && !me.paused && !me.blockedOther && !held[mac] && /^(phone|tablet|generic)$/.test(me.type || 'generic') && !eeroData().groups.some((g) => g.macs.includes(mac)) ? rows.filter(fits) : [];
      return before.length === 1 ? module.exports._action(dev, 'samePhone', { mac, was: before[0].mac }, ctx) : undefined;
    }
    // { mac, was, bare }: this is the phone the hub knew at another address (bare: it was allowed, but has no name of its own). Its name, group, room and heading come along, and the old address is remembered:
    // should it ever be back at that one, the hub knows by itself (backAgain).
    if (action === 'samePhone') {
      const e = eeroData(), mac = macKey(value.mac), was = macKey(value.was), rows = (bridge.state && bridge.state.clients) || [];
      const old = rows.find((c) => c.mac === was) || (e.lastAs || {})[was], me = rows.find((c) => c.mac === mac), name = (e.names || {})[was] || (old && old.name) || (e.called || {})[was];
      if (!mac || !was || mac === was || !name) throw new Error('Pick which phone it is');
      if (old && stays1(Object.assign({}, old, { mac: was }))) throw new Error(name + ' has a fixed Wi-Fi address, so this is another phone');
      const olds = [was].concat((old && old.others) || []).filter((m) => m !== mac), its = e.groups.filter((x) => x.macs.some((m) => olds.includes(m))), g = its.find(shutGroup) || its[0];
      const waited = ((e.guard || {}).held || {})[mac], again = (err) => { if (waited) { e.guard.held[mac] = waited; delete e.guard.known[mac]; delete (e.guard.shut || {})[mac]; store.save(); } throw err; }; // eero didn't do all of it: it waits on, so it's tried again
      if (always(was)) await module.exports._action(dev, 'keepOnline', { mac, on: true }, ctx).catch(again);
      else await (async () => {
        // Into a group that is blocked right now: it stays blocked, and counts as known. Otherwise it is let in first.
        const alone = !(g && (g.out || g.paused)) && !!old && !!(old.listed || old.paused), shut = !!g && !!(g.out || g.paused); // alone: this one phone was blocked, not its group
        if (shut) { if (e.guard) { delete (e.guard.held || {})[mac]; (e.guard.known = e.guard.known || {})[mac] = 1; } if (!(me && me.listed)) await pause(mac, true); }
        else if (alone) { if (e.guard) { delete (e.guard.held || {})[mac]; (e.guard.known = e.guard.known || {})[mac] = 1; } await module.exports._action(dev, 'pauseClient', { mac, others: [], paused: true }, ctx); }
        else if (((e.guard || {}).held || {})[mac] || (me && (me.paused || me.blockedOther))) await module.exports._action(dev, 'pauseClient', { mac, others: [], paused: false }, ctx);
        if (its.some((x) => !x.macs.includes(mac))) await module.exports._action(dev, 'inGroups', { mac, groupIds: its.sort((a, b) => olds.includes((b.also || [])[0]) - olds.includes((a.also || [])[0])).concat(e.groups.filter((x) => x.macs.includes(mac))).map((x) => x.id) }, ctx); // the old address stays in it too: nothing gets out this way
      })().catch(again);
      if (e.guard) for (const k of ['with', 'doubt', 'then', 'rang']) if (e.guard[k]) delete e.guard[k][mac];
      for (const k of ['types', 'rooms']) if (e[k] && e[k][was]) e[k][mac] = e[k][was];
      const moved = e.moved = e.moved || {}; delete moved[mac];
      for (const m of Object.keys(moved)) if (moved[m] === was) moved[m] = mac;
      for (const m of olds) { moveOn(m, mac); if (!value.bare) for (const k of ['names', 'namesWas']) if (e[k]) delete e[k][m]; }
      if (value.bare) { store.save(); return; }
      await nameClient(dev, mac, name);
      for (const m of olds) await call('PUT', netPath + '/devices/' + m, { nickname: name + ' (old address)' }).catch((err) => { if (err.loggedOut) throw err; }); // two of the same name in the eero app is confusing
      store.save();
      return;
    }
    // { mac }: the hub took this phone for one of the house, and it isn't. That one gets its name back at the address it had; this one is new again, and blocked.
    if (action === 'notSame') {
      const e = eeroData(), mac = macKey(value.mac), x = (e.auto || {})[mac], g = e.guard = e.guard || { on: true, known: {}, held: {} }, moved = e.moved = e.moved || {};
      if (!x) throw new Error('This phone was not matched by the hub');
      const at = moved[mac] || x.was, name = (e.names || {})[moved[mac] ? at : mac] || x.name; // already back at another address, or not yet
      delete e.auto[mac]; delete moved[mac]; delete moved[at]; for (const m of Object.keys(moved)) if (moved[m] === mac) moved[m] = at; // (the ones that phone had before that)
      for (const k of ['names', 'namesWas', 'rooms', 'lastAs', 'called']) if (e[k]) delete e[k][mac];
      if (x.old) ((g.met = g.met || {})[mac] = g.met[mac] || {})[at] = 1; else { hold(g, mac); (g.apart = g.apart || {})[mac] = { [at]: 1 }; } // (old: it was let in before, so it still is)
      if (e.groups.some((y) => y.macs.includes(mac))) await module.exports._action(dev, 'moveClient', { mac, groupId: null }, ctx);
      if (x.old) { const b = (e.bl || {})[mac]; if (b) { b.by = ''; await letBack(bridge, [mac]).catch((err) => { if (err.loggedOut) throw err; }); } }
      await pause(mac, !x.old).catch((err) => { if (err.loggedOut || !x.old) throw err; });
      await call('PUT', netPath + '/devices/' + mac, { nickname: x.before || x.host || 'iPhone' }).catch((err) => { if (err.loggedOut) throw err; });
      if (x.before) (e.names = e.names || {})[mac] = x.before;
      await nameClient(dev, at, name);
      e.whoseSaid = { at: Date.now(), title: name, text: 'There are two phones after all. ' + name + ' has its name back, and the other one is ' + (x.old ? (x.before || 'on its own') + ' again.' : 'new: blocked until you allow it.'), quiet: true }; // (no card for it: the hub sorts these out by itself)
      store.save();
      return;
    }
    if (action === 'keepOnline') { // { mac, on }: out of every group first, as a blocked group would take it along
      const mac = macKey(value.mac), e = eeroData(), kept = e.always = e.always || {};
      if (!mac) throw new Error('Which device?');
      if (!value.on) { delete kept[mac]; store.save(); return; }
      const now = await readProfiles(bridge);
      if (now.profiles.some((p) => profileMacs(p, now.clients).includes(mac))) await setMembers(bridge, null, [mac]);
      for (const x of e.groups) x.macs = x.macs.filter((m) => m !== mac);
      store.save();
      await module.exports._action(dev, 'pauseClient', { mac, paused: false }, ctx); // lifts any block it has now, and counts as allowed
      kept[mac] = 1;
      if ((e.bl || {})[mac]) e.bl[mac].by = '';
      store.save();
      return;
    }
    if (action === 'setClientRoom') {
      const mac = macKey(value.mac), room = String(value.room || '').trim().slice(0, 40);
      const e = eeroData(); e.rooms = e.rooms || {};
      if (room) e.rooms[mac] = room; else delete e.rooms[mac];
      for (const list of [dev.state && dev.state.clients, e.cache && e.cache.clients]) for (const c of list || []) if (c.mac === mac) c.room = room;
      store.save();
      return;
    }
    if (action === 'setClientType') { // the heading it is listed under (Phones, Computers…)
      const mac = macKey(value.mac), type = String(value.type || '').trim().slice(0, 30);
      const e = eeroData(); e.types = e.types || {};
      if (type) e.types[mac] = type; else delete e.types[mac];
      for (const list of [dev.state && dev.state.clients, e.cache && e.cache.clients]) for (const c of list || []) if (c.mac === mac && type) c.type = type;
      store.save();
      if (type) { try { await call('PUT', netPath + '/devices/' + mac, { device_type: type }); } catch (er) { /* eero may not know this type: the hub's heading still counts here */ } }
      return;
    }
    // inGroups: { mac, groupIds, newName }: in exactly these groups (and a new one). moveClient: { mac, groupId or newName }: out of every group and into this one; neither = no group.
    if (action === 'inGroups' || action === 'moveClient') {
      const mac = macKey(value.mac), groups = eeroData().groups, newName = String(value.newName || '').trim().slice(0, 40);
      if (!mac) throw new Error('Which device?');
      const both = [...new Set(withTwins(bridge, [mac]).concat(Object.keys(eeroData().moved || {}).filter((m) => eeroData().moved[m] === mac)))]; // with the addresses it had before
      const into = [...new Set(action === 'inGroups' ? [].concat(value.groupIds || []) : value.groupId ? [value.groupId] : [])].map((id) => groups.find((x) => x.id === id));
      if (into.some((g) => !g)) throw new Error('Group not found');
      if ((into.length || newName) && always(mac)) throw new Error(KEPT);
      if (eeroData().sync) {
        if (newName) into.push(profileGroup(await createProfile(bridge, newName), newName));
        const home = into.find((g) => both.some((m) => homeOf(m) === g)) || into[0], url = home ? home.profileUrl : null; // the Profile it's in stays the same where it can
        if (!home || !both.every((m) => homeOf(m) === home)) await setMembers(bridge, url, (home ? home.macs.filter((m) => !both.includes(m) && !(home.also || []).includes(m)) : []).concat(both));
        for (const g of eeroData().groups) if (g !== home) alsoIn(g, both, into.includes(g));
        nowIn(both, url);
        return; // the hub reads eero again right after
      }
      if (newName) { const g = { id: crypto.randomBytes(4).toString('hex'), name: newName, macs: [] }; groups.push(g); into.push(g); }
      const paused = {};
      for (const c of (bridge.state && bridge.state.clients) || []) paused[c.mac] = c.paused;
      const blocked = into.some((g) => g.out || (g.macs.some((m) => !both.includes(m)) && g.macs.every((m) => both.includes(m) || paused[m] !== false)));
      for (const x of groups) x.macs = x.macs.filter((m) => !both.includes(m)).concat(into.includes(x) ? both : []);
      store.save();
      if (blocked) for (const m of both) await pause(m, true); // joining a group that is blocked right now
      return;
    }
    if (action === 'saveGroup') {
      const v = Object.assign({}, value, { macs: withTwins(bridge, ((value && value.macs) || []).map(macKey)) });
      const name = String(v.name || '').trim().slice(0, 40);
      if (!name) throw new Error('Give the group a name');
      if ((v.macs || []).some(always)) throw new Error('One of these devices is set to always stay online, so it can\'t be in a group that gets blocked.');
      const groups = eeroData().groups;
      let g = v.id && groups.find((x) => x.id === v.id);
      if (eeroData().sync) {
        const url = g ? g.profileUrl : await createProfile(bridge, name);
        if (g && g.name !== name) await call('PUT', url, { name });
        if (!g) g = profileGroup(url, name);
        const there = v.macs.filter((m) => { const h = homeOf(m); return h && h !== g; }), own = v.macs.filter((m) => !there.includes(m)); // there: in another group already, so in both from now on
        await setMembers(bridge, url, own);
        alsoIn(g, (g.also || []).slice(), false); if (there.length) alsoIn(g, there, true);
        nowIn(own, url, true);
        return;
      }
      if (!g) { g = { id: crypto.randomBytes(4).toString('hex') }; groups.push(g); }
      g.name = name;
      g.macs = (v.macs || []).map(macKey);
      store.save();
      return;
    }
    if (action === 'guardNew') { // the switch in Settings → Kids' internet; devices waiting stay blocked until allowed
      const g = eeroData().guard = eeroData().guard || { known: {}, held: {} };
      g.on = !!value;
      store.save();
      return;
    }
    if (action === 'syncGroups') {
      if (value) { await startSync(bridge); return; }
      const e = eeroData(); e.sync = false;
      for (const g of e.groups) { delete g.profileUrl; delete g.paused; delete g.out; delete g.also; }
      store.save();
      return;
    }
    if (action === 'showProfiles') {
      eeroData().showProfiles = !!value;
      store.save();
      return;
    }
    if (action === 'deleteGroup') {
      const e = eeroData(), gone = e.groups.find((x) => x.id === value);
      if (e.sync && gone && gone.profileUrl) { await call('DELETE', gone.profileUrl); e.loose = (e.loose || []).concat(gone.each || []); } // let go at the next look, right after this
      e.groups = e.groups.filter((x) => x.id !== value);
      store.save();
      return { removeChild: 'eerogroup-' + value };
    }
    throw new Error('Unknown action ' + action);
  },
};
// forget: what is only known until the next restart
module.exports._test = { clientType, whoseIsIt, clueFor, ownName, itIs, wasSetUp, oldName, together, forget: () => [heard, asleep, nobody, saw, both, checking, failed, stillOn, phoneAsked, ownAsked, spotted, online, isIt, soon, movingBack, lastClients].forEach((x) => x.clear()) };
module.exports.whosePhone = whosePhone;
