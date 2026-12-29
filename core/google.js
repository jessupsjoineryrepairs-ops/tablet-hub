'use strict';
// Google Calendar (see and add events) and a Google Tasks list used as the shopping list,
// so it's the same list as in the Google Tasks app on your phone.
//
// Needs a one-time setup (see README → "Google Calendar and shopping list"): your own free
// Google Cloud "Desktop app" login client. Sign-in happens once in Chrome on the tablet; the hub
// then keeps a refresh token in data/store.json and never shows it to the dashboard.

const crypto = require('crypto');
const EventEmitter = require('events');
const net = require('./net');
const store = require('./store');

const ACCOUNTS = process.env.HUB_GOOGLE_ACCOUNTS || 'https://accounts.google.com';
const OAUTH = process.env.HUB_GOOGLE_OAUTH || 'https://oauth2.googleapis.com';
const API = process.env.HUB_GOOGLE_API || 'https://www.googleapis.com';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/gmail.readonly',
];
const MAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const MAIL_LIST = 30; // inbox messages kept on the hub
const DAYS_AHEAD = 70; // enough for this month's grid and the next

function settings() {
  const db = store.load();
  db.google = db.google || { clientId: '', clientSecret: '', refreshToken: null, account: '', calendars: null, taskListId: null, taskListTitle: 'Shopping' };
  return db.google;
}
// How long the sign-in lasts. Google says so when it ends by itself: seven days for a project that is still in "Testing", for ever once that is published.
const TRY = Number(process.env.HUB_GOOGLE_TRY_MS) || 5 * 60000, SURE = TRY * 3, DAY = 86400000; // one "no" isn't the end: asked again every so often, and only signed out when it stays no
const GONE = 'The Google login has expired. Sign in again in Settings → Google.';
function lasts(s, t) { const n = Number(t.refresh_token_expires_in); if (n > 0) s.endsAt = Date.now() + n * 1000; }
const short = (s) => !!(s.endsAt && s.endsAt - (s.signedAt || Date.now()) < 30 * DAY) || (s.ended && s.signedAt && Math.abs(s.ended - s.signedAt - 7 * DAY) < DAY / 2) || false;
const form = (o) => Object.keys(o).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(o[k])).join('&');
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const localZone = () => process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const pad = (n) => String(n).padStart(2, '0');
function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

function decodeEntities(t) {
  return String(t).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
}
function htmlToText(h) {
  return decodeEntities(String(h).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

class Google extends EventEmitter {
  constructor(port) {
    super();
    this.port = port;
    this.access = null; // { token, until }
    this.pending = new Map(); // oauth state -> { verifier, at }
    this.calendarList = [];
    this.events = [];
    this.shopping = { items: [], syncedAt: 0, error: null };
    this.error = null;
    this.timers = [];
    this.mail = { items: [], unread: 0, syncedAt: 0, error: null };
    this.mailCache = new Map(); // message id -> summary
    this.mailPrimed = false;
  }

  _mailGranted() { return String(settings().scope || '').indexOf(MAIL_SCOPE) >= 0; }

  redirectUri() { return 'http://127.0.0.1:' + this.port + '/oauth/google'; }

  view() {
    const s = settings();
    return {
      configured: !!(s.clientId && s.clientSecret), signedIn: !!s.refreshToken && !s.ended, endsAt: (!s.ended && s.endsAt) || undefined, testing: short(s) || undefined, account: s.account || '',
      error: this.error,
      calendars: this.calendarList.map((c) => ({ id: c.id, name: c.name, color: c.color, primary: c.primary, writable: c.writable, shown: this._shown(c) })),
      events: this.events,
      mail: { granted: this._mailGranted(), items: this.mail.items, unread: this.mail.unread, syncedAt: this.mail.syncedAt, error: this.mail.error },
      shopping: { listTitle: s.taskListTitle || 'Shopping', items: this.shopping.items, syncedAt: this.shopping.syncedAt, error: this.shopping.error },
    };
  }
  _changed() { this.emit('change', this.view()); }
  _shown(c) { const sel = settings().calendars; return sel ? sel.indexOf(c.id) >= 0 : (c.primary || c.selected); }

  configure(body) {
    const s = settings();
    if (typeof body.clientId === 'string' && body.clientId.trim()) s.clientId = body.clientId.trim();
    if (typeof body.clientSecret === 'string' && body.clientSecret.trim()) s.clientSecret = body.clientSecret.trim();
    if (Array.isArray(body.calendars)) s.calendars = body.calendars.map(String);
    if (typeof body.taskListTitle === 'string' && body.taskListTitle.trim()) { s.taskListTitle = body.taskListTitle.trim().slice(0, 60); s.taskListId = null; }
    store.save();
    this.refreshAll();
    return this.view();
  }

  signOut() {
    const s = settings();
    s.refreshToken = null; s.ended = s.refused = s.signedAt = s.endsAt = undefined; s.account = ''; s.taskListId = null; s.scope = ''; s.mailRead = []; s.mailSeen = 0;
    this.mail = { items: [], unread: 0, syncedAt: 0, error: null }; this.mailCache.clear(); this.mailPrimed = false;
    this.access = null; this.events = []; this.calendarList = []; this.shopping.items = [];
    store.save();
    this._changed();
  }

  // ---- Sign-in (OAuth with PKCE, loopback redirect) ----
  authUrl() {
    const s = settings();
    if (!s.clientId || !s.clientSecret) throw new Error('Paste the Google client ID and secret first');
    const state = b64url(crypto.randomBytes(16));
    const verifier = b64url(crypto.randomBytes(32));
    for (const [k, p] of this.pending) if (Date.now() - p.at > 15 * 60000) this.pending.delete(k);
    this.pending.set(state, { verifier, at: Date.now() });
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    return ACCOUNTS + '/o/oauth2/v2/auth?' + form({
      client_id: s.clientId, redirect_uri: this.redirectUri(), response_type: 'code', scope: SCOPES.join(' '),
      access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256',
    });
  }

  async finishSignIn(code, state) {
    const p = this.pending.get(state);
    this.pending.delete(state);
    if (!p || Date.now() - p.at > 15 * 60000) throw new Error('That sign-in link has expired. Start again from Settings.');
    const s = settings();
    const t = await this._token({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri(), code_verifier: p.verifier });
    if (!t.refresh_token) throw new Error('Google didn\'t give a lasting login. Remove the hub from your Google account\'s third-party access and try again.');
    s.refreshToken = t.refresh_token;
    s.scope = t.scope || SCOPES.join(' ');
    s.ended = s.refused = s.endsAt = undefined; s.signedAt = Date.now(); lasts(s, t);
    store.save();
    this.access = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
    this.error = null;
    await this.refreshAll();
  }

  async _token(params) {
    const s = settings();
    const r = await net.request('POST', OAUTH + '/token', {
      body: form(Object.assign({ client_id: s.clientId, client_secret: s.clientSecret }, params)),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000,
    });
    let j = null;
    try { j = JSON.parse(r.body); } catch (e) {}
    if (r.status !== 200 || !j) {
      if (j && j.error === 'invalid_grant' && params.grant_type === 'refresh_token') {
        if (params.refresh_token !== s.refreshToken) throw new Error('Google login problem, trying again shortly'); // signed in afresh meanwhile
        s.refused = s.refused || Date.now(); this.triedAt = Date.now(); console.warn('[google] the sign-in was refused' + (j.error_description ? ': ' + j.error_description : ''));
        if (!s.ended && Date.now() - s.refused >= SURE) s.ended = s.refused; // (kept all the same: should Google take it again, the hub is back by itself)
        store.save();
        throw new Error(s.ended ? GONE : 'Google login problem, trying again shortly');
      }
      throw new Error('Google sign-in failed: ' + ((j && (j.error_description || j.error)) || r.status));
    }
    return j;
  }

  async _accessToken() {
    const s = settings();
    if (!s.refreshToken) throw new Error('Sign in with Google in Settings first');
    if (this.access && Date.now() < this.access.until) return this.access.token;
    if (s.refused && Date.now() - (this.triedAt || 0) < (s.ended ? TRY * 12 : TRY)) throw new Error(s.ended ? GONE : 'Google login problem, trying again shortly');
    const t = await this._token({ grant_type: 'refresh_token', refresh_token: s.refreshToken });
    if (s.refused || s.ended) { s.refused = s.ended = undefined; store.save(); console.log('[google] signed in again by itself'); }
    lasts(s, t);
    if (t.scope && t.scope !== s.scope) { s.scope = t.scope; store.save(); }
    this.access = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
    return this.access.token;
  }

  async call(method, path, body) {
    const token = await this._accessToken();
    const r = await net.request(method, API + path, { body, timeout: 15000, headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } });
    if (r.status === 401) { this.access = null; throw new Error('Google login problem, trying again shortly'); }
    if (r.status === 204) return null;
    let j = null;
    try { j = r.body ? JSON.parse(r.body) : null; } catch (e) {}
    if (r.status < 200 || r.status >= 300) {
      const msg = j && j.error && (j.error.message || j.error);
      if (r.status === 403 && /has not been used|disabled/i.test(msg || '')) throw new Error('Turn on the Google Calendar, Tasks and Gmail APIs in your Google Cloud project');
      throw new Error('Google said: ' + (msg || r.status));
    }
    return j;
  }

  // ---- Calendar ----
  async loadCalendars() {
    const j = await this.call('GET', '/calendar/v3/users/me/calendarList?maxResults=100');
    this.calendarList = (j.items || []).map((c) => ({
      id: c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor || '#1d6fb8', primary: !!c.primary,
      selected: !!c.selected, writable: c.accessRole === 'owner' || c.accessRole === 'writer',
    }));
    const prim = this.calendarList.find((c) => c.primary);
    if (prim && !settings().account) { settings().account = prim.id; store.save(); }
  }

  async loadEvents() {
    if (!this.calendarList.length) await this.loadCalendars();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const from = new Date(today.getFullYear(), today.getMonth(), 1); // from the start of this month, for the month view
    from.setDate(1 - ((from.getDay() + 6) % 7)); // back to the Monday that starts the first week shown
    const to = new Date(today.getTime() + DAYS_AHEAD * 86400000);
    const all = [];
    for (const c of this.calendarList.filter((x) => this._shown(x))) {
      const j = await this.call('GET', '/calendar/v3/calendars/' + encodeURIComponent(c.id) + '/events?' + form({
        timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: 250,
      }));
      for (const e of j.items || []) {
        if (e.status === 'cancelled') continue;
        const allDay = !!(e.start && e.start.date);
        all.push({
          id: e.id, recurringId: e.recurringEventId || '', calendarId: c.id, calendar: c.name, color: c.color, title: e.summary || '(No title)', location: e.location || '',
          allDay, start: allDay ? e.start.date : e.start.dateTime, end: allDay ? e.end.date : e.end.dateTime, writable: c.writable,
        });
      }
    }
    const key = (e) => (e.allDay ? e.start + 'T00:00' : new Date(e.start).toISOString());
    all.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    this.events = all;
    await this._purgeTestPool().catch(() => null);
  }

  // One-time cleanup: remove every "Test the pool" event (whole repeating series, or each single copy).
  async _purgeTestPool() {
    const st = settings();
    if (st.poolPurged) return;
    const hits = this.events.filter((e) => /test the pool/i.test(e.title) && e.writable);
    const seen = new Set();
    for (const e of hits) {
      const id = e.recurringId || e.id;
      const k = e.calendarId + '|' + id;
      if (seen.has(k)) continue;
      seen.add(k);
      await this.call('DELETE', '/calendar/v3/calendars/' + encodeURIComponent(e.calendarId) + '/events/' + encodeURIComponent(id)).catch((er) => { if (!/404|410|deleted|not found/i.test(er.message || '')) throw er; });
    }
    st.poolPurged = true;
    store.save();
    if (hits.length) { this.events = this.events.filter((e) => !/test the pool/i.test(e.title)); this._changed(); }
  }

  // ev: { title, date: 'YYYY-MM-DD', start?: 'HH:MM', end?: 'HH:MM', calendarId?, location? }
  async addEvent(ev) {
    const title = String(ev.title || '').trim().slice(0, 200);
    if (!title) throw new Error('Give the event a name');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.date || '')) throw new Error('Choose a date');
    if (!this.calendarList.length) await this.loadCalendars();
    const cal = this.calendarList.find((c) => c.id === ev.calendarId) || this.calendarList.find((c) => c.primary) || this.calendarList[0];
    if (!cal || !cal.writable) throw new Error('Can\'t add to that calendar');
    const body = { summary: title };
    const rule = { daily: 'DAILY', weekly: 'WEEKLY', fortnightly: 'WEEKLY;INTERVAL=2', monthly: 'MONTHLY', yearly: 'YEARLY' }[ev.repeat];
    if (rule) body.recurrence = ['RRULE:FREQ=' + rule];
    if (ev.location) body.location = String(ev.location).slice(0, 200);
    if (ev.start) {
      if (!/^\d{2}:\d{2}$/.test(ev.start)) throw new Error('Start time must look like 14:30');
      let end = ev.end;
      if (!end || !/^\d{2}:\d{2}$/.test(end) || end === ev.start) {
        const [h, m] = ev.start.split(':').map(Number);
        end = pad((h + 1) % 24) + ':' + pad(m); // one hour by default
      }
      const day = new Date(ev.date + 'T12:00:00'); if (end <= ev.start) day.setDate(day.getDate() + 1); // past midnight
      body.start = { dateTime: ev.date + 'T' + ev.start + ':00', timeZone: localZone() };
      body.end = { dateTime: ymd(day) + 'T' + end + ':00', timeZone: localZone() };
    } else {
      const next = new Date(ev.date + 'T12:00:00'); next.setDate(next.getDate() + 1);
      body.start = { date: ev.date };
      body.end = { date: ymd(next) };
    }
    const created = await this.call('POST', '/calendar/v3/calendars/' + encodeURIComponent(cal.id) + '/events', body);
    await this.loadEvents().catch(() => null);
    this._changed();
    return { id: created.id, calendar: cal.name, title };
  }

  // Moves or changes one event, keeping what isn't mentioned (how long it is, too). c: { title?, date?, start?, end?, location? }
  async updateEvent(calendarId, eventId, c) {
    const ev = this.events.find((e) => e.id === eventId && (!calendarId || e.calendarId === calendarId));
    if (!ev) throw new Error('I can\'t find that event any more');
    if (!ev.writable) throw new Error('That calendar can only be read');
    const body = {}, hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes()), was = ev.allDay ? null : new Date(ev.start);
    for (const t of [c.start, c.end]) if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Error('Times must look like 14:30');
    if (c.date && !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) throw new Error('Choose a date');
    const date = c.date || (was ? ymd(was) : ev.start), start = c.start || (was ? hm(was) : null);
    if (c.title) body.summary = String(c.title).trim().slice(0, 200);
    if (c.location) body.location = String(c.location).slice(0, 200);
    if (c.date || c.start || c.end) {
      if (start) {
        const from = new Date(date + 'T' + start + ':00'), to = c.end ? new Date(date + 'T' + c.end + ':00') : new Date(from.getTime() + (was ? new Date(ev.end) - was : 3600000));
        if (!(to > from)) throw new Error('It would end before it starts');
        const zone = localZone();
        body.start = { dateTime: ymd(from) + 'T' + hm(from) + ':00', timeZone: zone, date: null };
        body.end = { dateTime: ymd(to) + 'T' + hm(to) + ':00', timeZone: zone, date: null };
      } else {
        const days = Math.max(1, Math.round((new Date(ev.end + 'T12:00:00') - new Date(ev.start + 'T12:00:00')) / 86400000)), to = new Date(date + 'T12:00:00');
        to.setDate(to.getDate() + days);
        body.start = { date }; body.end = { date: ymd(to) };
      }
    }
    if (!Object.keys(body).length) throw new Error('What should change?');
    await this.call('PATCH', '/calendar/v3/calendars/' + encodeURIComponent(ev.calendarId) + '/events/' + encodeURIComponent(ev.id), body);
    await this.loadEvents().catch(() => null);
    this._changed();
    return { title: body.summary || ev.title, when: new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + (start ? ' at ' + start : '') };
  }

  // A repeating event is deleted as a whole series (its master), so it disappears from every day.
  async deleteEvent(calendarId, eventId) {
    const ev = this.events.find((e) => e.id === eventId);
    const masterId = (ev && ev.recurringId) || eventId;
    await this.call('DELETE', '/calendar/v3/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(masterId));
    this.events = this.events.filter((e) => e.id !== eventId && e.recurringId !== masterId);
    this._changed();
    this.loadEvents().then(() => this._changed(), () => null);
  }

  // ---- Shopping list (Google Tasks) ----
  // Asked for twice at the same moment: once is enough, or a new Google account gets two lists called Shopping.
  _listId() { if (!this._finding) { const p = this._finding = this._findList(); const done = () => { if (this._finding === p) this._finding = null; }; p.then(done, done); } return this._finding; }
  async _findList() {
    const s = settings();
    if (s.taskListId) return s.taskListId;
    const j = await this.call('GET', '/tasks/v1/users/@me/lists?maxResults=100');
    const want = (s.taskListTitle || 'Shopping').toLowerCase();
    let list = (j.items || []).find((l) => l.title.toLowerCase() === want);
    if (!list) list = await this.call('POST', '/tasks/v1/users/@me/lists', { title: s.taskListTitle || 'Shopping' });
    s.taskListId = list.id;
    store.save();
    return list.id;
  }

  async loadShopping() {
    try {
      const id = await this._listId();
      const j = await this.call('GET', '/tasks/v1/lists/' + encodeURIComponent(id) + '/tasks?showCompleted=true&showHidden=false&maxResults=100');
      const items = (j.items || []).filter((t) => t.title && !t.deleted).map((t) => ({
        id: t.id, title: t.title, done: t.status === 'completed', notes: t.notes || '', position: t.position || '', updated: t.updated,
      }));
      items.sort((a, b) => (a.done - b.done) || (a.position < b.position ? -1 : 1));
      this.shopping = { items, syncedAt: Date.now(), error: null };
    } catch (e) {
      if (/list.*not found|Not Found/i.test(e.message)) settings().taskListId = null; // the list was deleted on the phone
      this.shopping.error = e.message;
      throw e;
    }
  }

  async addItems(titles) {
    const id = await this._listId();
    if (!this.shopping.syncedAt) await this.loadShopping().catch(() => null);
    const have = new Set(this.shopping.items.filter((x) => !x.done).map((x) => x.title.toLowerCase()));
    const added = [];
    for (const t of titles) {
      const title = String(t || '').trim().slice(0, 120);
      if (!title) continue;
      if (have.has(title.toLowerCase())) { added.push(title + ' (already on the list)'); continue; }
      await this.call('POST', '/tasks/v1/lists/' + encodeURIComponent(id) + '/tasks', { title });
      have.add(title.toLowerCase());
      added.push(title);
    }
    await this.loadShopping().catch(() => null);
    this._changed();
    return added;
  }

  async setDone(taskId, done) {
    const id = await this._listId();
    await this.call('PATCH', '/tasks/v1/lists/' + encodeURIComponent(id) + '/tasks/' + encodeURIComponent(taskId),
      done ? { status: 'completed' } : { status: 'needsAction', completed: null });
    await this.loadShopping().catch(() => null);
    this._changed();
  }

  async removeItem(taskId) {
    const id = await this._listId();
    await this.call('DELETE', '/tasks/v1/lists/' + encodeURIComponent(id) + '/tasks/' + encodeURIComponent(taskId));
    await this.loadShopping().catch(() => null);
    this._changed();
  }

  async clearDone() {
    const id = await this._listId();
    await this.call('POST', '/tasks/v1/lists/' + encodeURIComponent(id) + '/clear');
    await this.loadShopping().catch(() => null);
    this._changed();
  }


  // ---- Gmail (read only: inbox list, message view, "new mail" alerts) ----
  _hdr(m, name) {
    const h = ((m.payload && m.payload.headers) || []).find((x) => x.name.toLowerCase() === name.toLowerCase());
    return h ? h.value : '';
  }
  _summary(m) {
    const from = this._hdr(m, 'From');
    const nm = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(from);
    return {
      id: m.id, threadId: m.threadId, from: (nm && nm[1].trim()) || (nm && nm[2]) || from, fromAddr: nm ? nm[2] : from,
      subject: this._hdr(m, 'Subject') || '(No subject)', snippet: decodeEntities(m.snippet || ''),
      at: Number(m.internalDate) || Date.parse(this._hdr(m, 'Date')) || 0,
    };
  }

  async loadMail() {
    if (!this._mailGranted()) { this.mail = { items: [], unread: 0, syncedAt: 0, error: null }; return; }
    try {
      const s = settings();
      const inbox = await this.call('GET', '/gmail/v1/users/me/messages?' + form({ labelIds: 'INBOX', maxResults: MAIL_LIST }));
      const unreadIds = new Set(((await this.call('GET', '/gmail/v1/users/me/messages?' + form({ q: 'in:inbox is:unread', maxResults: MAIL_LIST }))).messages || []).map((x) => x.id));
      // Gmail's own unread count for the inbox (the number Gmail shows), so it always agrees with Gmail.
      const label = await this.call('GET', '/gmail/v1/users/me/labels/INBOX').catch(() => null);
      const ids = (inbox.messages || []).map((x) => x.id);
      for (const id of ids) {
        if (this.mailCache.has(id)) continue;
        const m = await this.call('GET', '/gmail/v1/users/me/messages/' + encodeURIComponent(id) + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date');
        this.mailCache.set(id, this._summary(m));
      }
      const read = new Set(s.mailRead || []);
      const items = ids.map((id) => Object.assign({}, this.mailCache.get(id), { unread: unreadIds.has(id) && !read.has(id) })).filter((x) => x.id);
      for (const k of [...this.mailCache.keys()]) if (ids.indexOf(k) < 0) this.mailCache.delete(k);
      // New mail = unread and newer than anything the hub has already announced.
      const fresh = items.filter((x) => x.unread && x.at > (s.mailSeen || 0));
      const newest = items.reduce((a, x) => Math.max(a, x.at), 0);
      if (newest > (s.mailSeen || 0)) { s.mailSeen = newest; store.save(); }
      const localRead = items.filter((x) => !x.unread && unreadIds.has(x.id)).length; // opened on the hub, still unread in Gmail
      const unread = label && typeof label.messagesUnread === 'number' ? Math.max(0, label.messagesUnread - localRead) : items.filter((x) => x.unread).length;
      this.mail = { items, unread, syncedAt: Date.now(), error: null };
      if (this.mailPrimed && fresh.length) this.emit('mail-new', fresh.slice(0, 5).map((x) => ({ id: x.id, from: x.from, subject: x.subject, count: fresh.length })));
      this.mailPrimed = true;
    } catch (e) {
      this.mail.error = e.message;
      throw e;
    }
  }

  async refreshMail() {
    try { await this.loadMail(); } catch (e) { /* shown in mail.error */ }
    this._changed();
  }

  async getMessage(id) {
    id = String(id || '');
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Unknown message');
    const m = await this.call('GET', '/gmail/v1/users/me/messages/' + encodeURIComponent(id) + '?format=full');
    const parts = [], files = [];
    (function walk(p) {
      if (!p) return;
      if (p.filename) files.push(p.filename);
      else if (p.body && p.body.data && /^text\/(plain|html)/.test(p.mimeType || '')) parts.push({ type: p.mimeType, text: Buffer.from(p.body.data, 'base64url').toString('utf8') });
      (p.parts || []).forEach(walk);
    })(m.payload);
    const plain = parts.filter((x) => x.type === 'text/plain').map((x) => x.text).join('\n').trim();
    const body = plain || htmlToText(parts.filter((x) => x.type === 'text/html').map((x) => x.text).join('\n'));
    const s = settings();
    s.mailRead = [id].concat((s.mailRead || []).filter((x) => x !== id)).slice(0, 300);
    store.save();
    const it = this.mail.items.find((x) => x.id === id);
    if (it && it.unread) { it.unread = false; this.mail.unread = Math.max(0, this.mail.unread - 1); this._changed(); }
    return Object.assign(this._summary(m), { to: this._hdr(m, 'To'), date: this._hdr(m, 'Date'), body: body.slice(0, 60000), attachments: files });
  }

  // ---- Background refresh ----
  async refreshAll() {
    if (!settings().refreshToken) { this._changed(); return; }
    try {
      await this.loadCalendars();
      await this.loadEvents();
      await this.loadShopping().catch(() => null);
      await this.loadMail().catch(() => null);
      this.error = null;
    } catch (e) { this.error = e.message; }
    this._changed();
  }

  start() {
    this.timers.forEach(clearInterval);
    this.refreshAll();
    this.timers = [
      setInterval(() => {
        if (!settings().refreshToken) return;
        const look = () => JSON.stringify([this.mail.items, this.mail.unread, this.mail.error]), before = look(), told = () => { if (look() !== before) this._changed(); }; // nothing new: nothing to redraw
        this.loadMail().then(told, told);
      }, Number(process.env.HUB_MAIL_POLL_MS) || 30000),
      setInterval(() => { if (settings().refreshToken) this.loadEvents().then(() => { this.error = null; this._changed(); }, (e) => { this.error = e.message; this._changed(); }); }, 5 * 60000),
      setInterval(() => {
        if (!settings().refreshToken) return;
        const before = JSON.stringify(this.shopping.items);
        this.loadShopping().then(() => { if (JSON.stringify(this.shopping.items) !== before) this._changed(); }, () => this._changed());
      }, Number(process.env.HUB_SHOPPING_POLL_MS) || 60000),
    ];
  }
}

module.exports = { Google, SCOPES };
