'use strict';
// Messages and calls from your phone, shown on the hub. The hub phone app (android/app) forwards new message and call
// notifications here; the wall shows who it's from. What the wall shows is your choice (Settings → Phone):
//   'sender' (default): "Message from Mum · WhatsApp". The text is only sent to a screen when someone taps the card to read it.
//   'text':  the sender and the message.
//   'off':   nothing.
// "Quiet at night" hides them during the hub's night hours (the dimming times). Nothing is written to disk: the last few
// are kept in memory for two hours, so a restart forgets them.

const EventEmitter = require('events');

const KEEP = 20;
const KEEP_MS = 2 * 3600 * 1000;
const SHOWS = ['sender', 'text', 'off'];

function clean(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
function minutes(hhmm) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }

class Phone extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.recent = [];
    this.seq = 0;
    this.texts = {}; // what each recent message says, by id: never in view() or the notice, only from read()
  }

  settings() {
    const s = this.store.load().settings;
    const p = s.phoneMsgs || {};
    return { show: SHOWS.includes(p.show) ? p.show : 'sender', nightOff: p.nightOff !== false, dimStart: s.dimStart, dimEnd: s.dimEnd };
  }

  setSettings(body) {
    const db = this.store.load();
    const p = Object.assign({}, db.settings.phoneMsgs || {});
    if (SHOWS.includes(body.show)) p.show = body.show;
    if (typeof body.nightOff === 'boolean') p.nightOff = body.nightOff;
    if (Array.isArray(body.widget)) p.widget = body.widget.map(String).slice(0, 4);
    db.settings.phoneMsgs = p;
    this.store.save();
    // Switching away from showing text forgets any text already held.
    if (p.show !== 'text') this.recent.forEach((n) => { n.text = ''; });
    if (p.show === 'off') { this.recent = []; this.texts = {}; }
    this.emit('change', this.view());
    return this.view();
  }

  // Scenes on the phone's home-screen widget, in order (at most 4). None picked yet: the first four scenes.
  widgetScenes(scenes) {
    const ids = (this.store.load().settings.phoneMsgs || {}).widget;
    const list = Array.isArray(ids) ? ids.map((id) => scenes.find((x) => x.id === id)).filter(Boolean) : scenes;
    return list.slice(0, 4).map((x) => ({ id: x.id, name: x.name }));
  }

  isNight(now) {
    const s = this.settings();
    const a = minutes(s.dimStart), b = minutes(s.dimEnd);
    if (a == null || b == null || a === b) return false;
    const d = now || new Date(), m = d.getHours() * 60 + d.getMinutes();
    return a < b ? m >= a && m < b : m >= a || m < b;
  }

  // From the phone app. Returns what happened ('shown', 'off', 'night', 'bad'); the phone doesn't need to care.
  accept(body, now) {
    const s = this.settings();
    if (s.show === 'off') return 'off';
    if (s.nightOff && this.isNight(now)) return 'night';
    const from = clean(body && body.from, 60);
    if (!from) return 'bad';
    const text = body.kind === 'call' ? '' : clean(body.text, 1000);
    const n = {
      id: ++this.seq,
      kind: body.kind === 'call' ? 'call' : 'message',
      from,
      app: clean(body.app, 40),
      text: s.show === 'text' ? text.slice(0, 300) : '',
      canRead: !!text,
      at: (now || new Date()).getTime(),
    };
    this.prune(n.at);
    // The same message twice in a row (apps repost a notification when it changes): keep just one.
    const last = this.recent[0];
    if (last && last.from === n.from && last.app === n.app && (this.texts[last.id] || '') === text && n.at - last.at < 60000) return 'shown';
    this.recent.unshift(n);
    this.recent.length = Math.min(this.recent.length, KEEP);
    if (text) this.texts[n.id] = text;
    this.emit('notice', n);
    this.emit('change', this.view());
    return 'shown';
  }

  // Someone tapped the card on the wall: what the message says, or null once it's forgotten.
  read(id) {
    this.prune();
    const n = this.recent.find((x) => x.id === Number(id));
    return n && this.texts[n.id] ? { id: n.id, from: n.from, app: n.app, text: this.texts[n.id] } : null;
  }

  prune(now) {
    const t = (now || Date.now()) - KEEP_MS;
    this.recent = this.recent.filter((n) => n.at >= t);
    for (const id of Object.keys(this.texts)) if (!this.recent.some((n) => n.id === Number(id))) delete this.texts[id];
  }

  clear() { this.recent = []; this.texts = {}; this.emit('change', this.view()); }

  view() {
    this.prune();
    const s = this.settings();
    return { show: s.show, nightOff: s.nightOff, widget: (this.store.load().settings.phoneMsgs || {}).widget || null, recent: this.recent.map((n) => Object.assign({}, n)) };
  }
}

module.exports = { Phone };
