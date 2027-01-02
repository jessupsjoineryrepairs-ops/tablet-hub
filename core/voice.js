'use strict';
// The free, built-in voice assistant. The wall tablet listens for "Hey <name>" (offline speech
// recognition in the dashboard, see public/voice.js), sends the words it heard here, and this
// works out what was meant (core/intents.js) and does it with the same hub functions the buttons
// use. Nothing is sent to any outside service and there's nothing to pay for.

const crypto = require('crypto');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const zlib = require('zlib');
const store = require('./store');
const intents = require('./intents');
const { Timers, sayDuration } = require('./timers');
const { sure } = require('./sure');
const { answer } = require('./answers');
const { sensitiveReason } = require('./automation');
const security = require('./security');

const MODEL_URL = process.env.HUB_VOICE_MODEL_URL ||
  'https://raw.githubusercontent.com/ccoreilly/vosk-browser/gh-pages/models/vosk-model-small-en-us-0.15.tar.gz';
const MODEL_SHA256 = 'f0b24bb92a48ca575b6a96500d6b543f0f079c573dfe85bbe16001fc0404e1d8';
const CONFIRM_MS = 60000;

function settings() {
  const db = store.load();
  db.voice = Object.assign({ name: 'Nova', enabled: true, speak: true, volume: 1, wakeScreen: true, anyWords: false, wakeSensitivity: 2, aliases: [] }, db.voice || {});
  return db.voice;
}

// The words the speech model knows are stored in the symbol table at the start of graph/Gr.fst
// inside the model archive. Read just that part (streaming), once, and keep it next to the model.
function readModelWords(file) {
  return new Promise((resolve, reject) => {
    const gunzip = zlib.createGunzip();
    const input = fs.createReadStream(file);
    let buf = Buffer.alloc(0), header = null, remaining = 0, collecting = false, collected = [], got = 0, nextTry = 2e6, finished = false;
    const finish = (err, words) => {
      if (finished) return;
      finished = true;
      input.destroy(); gunzip.destroy();
      if (err) reject(err); else resolve(words);
    };
    const tryParse = () => {
      const b = Buffer.concat(collected);
      try { const w = parseSymbols(b); if (w) finish(null, w); } catch (e) { if (got > 12e6) finish(e); }
    };
    gunzip.on('data', (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      while (!finished) {
        if (!header) {
          if (buf.length < 512) return;
          const h = buf.subarray(0, 512);
          buf = buf.subarray(512);
          const name = h.toString('latin1', 0, 100).replace(/\0.*$/s, '');
          const size = parseInt(h.toString('latin1', 124, 136).replace(/\0.*$/s, '').trim() || '0', 8);
          if (!name) return finish(new Error('No word list in the speech model'));
          header = { name, size };
          remaining = size;
          collecting = /(^|\/)graph\/Gr\.fst$/.test(name) && !/\/\._/.test(name);
          continue;
        }
        const take = Math.min(remaining, buf.length);
        if (collecting && take) { collected.push(buf.subarray(0, take)); got += take; if (got > nextTry) { nextTry = got + 2e6; tryParse(); } }
        buf = buf.subarray(take);
        remaining -= take;
        if (remaining > 0) return;
        if (collecting) { tryParse(); if (!finished) return finish(new Error('Couldn\'t read the word list')); }
        const pad = (512 - (header.size % 512)) % 512;
        if (buf.length < pad) { buf = Buffer.alloc(0); header = null; return; } // padding straddles chunks: rare, harmless
        buf = buf.subarray(pad);
        header = null;
      }
    });
    gunzip.on('end', () => finish(new Error('No word list in the speech model')));
    gunzip.on('error', finish);
    input.on('error', finish);
    input.pipe(gunzip);
  });
}

// OpenFst binary header, then the output symbol table (the words). Returns null if more bytes are needed.
function parseSymbols(b) {
  let p = 0;
  const need = (n) => { if (p + n > b.length) throw new RangeError('more'); };
  const i32 = () => { need(4); const v = b.readInt32LE(p); p += 4; return v; };
  const i64 = () => { need(8); const v = Number(b.readBigInt64LE(p)); p += 8; return v; };
  const str = () => { const n = i32(); need(n); const v = b.toString('utf8', p, p + n); p += n; return v; };
  try {
    if (i32() !== 0x7eb2fdd6) throw new Error('Not a word list');
    str(); str(); i32();
    const flags = i32();
    i64(); i64(); i64(); i64();
    const table = () => { i32(); str(); i64(); const n = i64(); const out = []; for (let k = 0; k < n; k++) { out.push(str()); i64(); } return out; };
    let words = null;
    if (flags & 1) words = table();
    if (flags & 2) words = table();
    if (!words) throw new Error('No word list in the speech model');
    return words.filter((w) => /^[a-z']+$/.test(w));
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

function dataDir() { return process.env.HUB_DATA_DIR || path.join(__dirname, '..', 'data'); }
function modelPath() { return process.env.HUB_VOICE_MODEL || path.join(dataDir(), 'models', 'en-us.tar.gz'); }

function sayClock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return ((h % 12) || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h >= 12 ? ' pm' : ' am');
}
const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const cap = (s) => String(s).replace(/^./, (c) => c.toUpperCase());
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const has = (d, c) => (d.caps || []).indexOf(c) >= 0;

// "15:30" -> "3:30 PM", "09:00" -> "9 AM"
function sayTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = h % 12 || 12;
  return h12 + (m ? ':' + pad(m) : '') + (h < 12 ? ' AM' : ' PM');
}
function sayList(items) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}
function sayDate(ymd) {
  return new Date(ymd + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
function sayNumber(n) { return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10); }

let _dg = null;
const DEEPGRAM = () => process.env.HUB_DEEPGRAM_URL || 'https://api.deepgram.com';
function dgAgent() { return _dg || (_dg = new (require('https').Agent)({ keepAlive: true, maxSockets: 4, keepAliveMsecs: 30000 })); } // reuse the connection: no new handshake for every wake check

// Gemini couldn't answer: say what's wrong in plain words, so it can be fixed.
function whySpoken(why) {
  why = String(why || '');
  if (/free allowance|quota|refusing/i.test(why)) return 'Sorry, my free Gemini allowance is used up for the moment. Lights, timers and music still work.';
  if (/key/i.test(why)) return 'Sorry, Google isn\'t accepting my Gemini key. Have a look in Settings, Assistant.';
  if (/internet|reach Gemini/i.test(why)) return 'Sorry, I can\'t reach the internet right now.';
  if (/in time|having a problem/i.test(why)) return 'Sorry, Gemini isn\'t answering right now. Try me again in a minute.';
  return 'Sorry, I couldn\'t think just then. Say that again?';
}

class Voice extends EventEmitter {
  constructor(registry, automation, google, weather, timers) {
    super();
    this.timers = timers || new Timers();
    this.registry = registry;
    this.automation = automation;
    this.google = google || null;
    if (settings().askGoogle) { settings().askGoogle = false; store.save(); } // its switch in Settings is gone, as nobody used it: so it's off
    this.weather = weather || null;
    this.last = new Map(); // source -> what was switched last, and how it was before
    this.lastReply = new Map();
    this.ringing = false; // an alarm or timer is sounding (server.js)
    this.pending = new Map(); // id -> { source, question, run, at }
    this.download = { running: false, pct: 0, error: null };
  }

  // ---- Settings ----
  publicSettings() {
    const s = settings();
    return {
      name: s.name, enabled: s.enabled, speak: s.speak, askGoogle: s.askGoogle === true, volume: s.volume, wakeScreen: s.wakeScreen, anyWords: s.anyWords, wakeSensitivity: s.wakeSensitivity || 2,
      aliases: s.aliases, pico: !!(s.picoKey && s.picoPpn), cloudKey: !!s.deepgramKey, cloudVoice: !!(s.deepgramKey || (store.load().assistant || {}).geminiKey), ttsVoice: (s.ttsVoice === 'aura-2-thalia-en' && !s.ttsPicked) ? 'gemini:Aoede' : (s.ttsVoice || 'gemini:Aoede'), model: this.modelInfo(), download: this.download, unheard: this.unheardNames(),
    };
  }

  configure(body) {
    const s = settings();
    if (typeof body.name === 'string') {
      const n = body.name.replace(/[^A-Za-z' -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
      if (!n) throw new Error('Choose a name made of letters, like "Nova"');
      const unknown = this.unknownWords(n);
      if (unknown.length) throw new Error('The speech recogniser doesn\'t know the word "' + unknown[0] + '", so it would never hear it. Choose another name.');
      s.name = n;
    }
    if ([1, 2, 3].includes(Number(body.wakeSensitivity))) s.wakeSensitivity = Number(body.wakeSensitivity);
    for (const k of ['enabled', 'speak', 'askGoogle', 'wakeScreen', 'anyWords']) if (typeof body[k] === 'boolean') s[k] = body[k];
    if (typeof body.ttsVoice === 'string' && /^(aura(-2)?-[a-z]+-en|gemini:[A-Za-z]+)$/.test(body.ttsVoice)) { s.ttsVoice = body.ttsVoice; s.ttsPicked = body.ttsVoice !== 'aura-2-thalia-en' || !!s.ttsPicked; }
    if (typeof body.picoKey === 'string') s.picoKey = body.picoKey.trim().slice(0, 200) || null;
    if (typeof body.picoPpn === 'string') {
      const b = body.picoPpn.replace(/\s+/g, '');
      if (b && (!/^[A-Za-z0-9+/=]+$/.test(b) || b.length > 400000)) throw new Error('That doesn\'t look like a Picovoice .ppn file.');
      s.picoPpn = b || null;
    }
    if (body.picoClear === true) { s.picoKey = null; s.picoPpn = null; }
    if (typeof body.deepgramKey === 'string') s.deepgramKey = body.deepgramKey.trim() || null;
    if (body.volume != null && !isNaN(body.volume)) s.volume = clamp(Number(body.volume), 0, 1);
    if (Array.isArray(body.aliases)) { // (nicknames: no page in Settings any more, 2 January 2027; the saved ones keep working)
      s.aliases = body.aliases.slice(0, 50).map((a) => ({
        name: String((a && a.name) || '').replace(/[^A-Za-z0-9' -]/g, '').trim().slice(0, 40),
        target: String((a && a.target) || '').slice(0, 120),
      })).filter((a) => a.name && /^(device|room|scene):./.test(a.target));
    }
    store.save();
    this.emit('settings', this.publicSettings());
    return this.publicSettings();
  }

  // Devices on the Wi-Fi router (eero) that can be blocked, by name.
  clients() {
    const b = this.registry.get('eero-account');
    return b && b.state && Array.isArray(b.state.clients) ? b.state.clients.map((c) => ({ mac: c.mac, name: c.name, paused: !!(c.paused || c.blockedOther) })) : [];
  }

  // ---- What the parser knows about the home ----
  context() {
    const db = store.load();
    const devices = this.registry.list().filter((d) => d.adapter !== 'unknown').map((d) => ({
      id: d.id, name: d.name, kind: d.kind, room: d.room, hidden: d.hidden || !!(this.registry.twinOf && this.registry.twinOf(d)), needs: d.needs, caps: d.caps, state: d.state || {}, info: d.info || {},
      brand: (this.registry.adapters[d.adapter] || {}).label || d.adapter,
    }));
    return {
      devices, rooms: db.rooms || [], scenes: this.automation.list().scenes.map((s) => ({ id: s.id, name: s.name })),
      aliases: settings().aliases, now: new Date(),
      clients: this.clients(),
      lists: this.lists ? this.lists.list().map((l) => l.name) : undefined,
      events: this.google && this.google.events ? this.google.events.filter((e) => new Date(e.end || e.start) >= new Date()).map((e) => ({ id: e.id, calendarId: e.calendarId, title: e.title })) : [],
    };
  }

  // Words for the speech recogniser to listen for.
  vocabulary() {
    const ctx = this.context();
    const g = this.google && this.google.view();
    ctx.extraWords = [settings().name];
    if (g && g.signedIn) for (const it of g.shopping.items) ctx.extraWords.push(it.title);
    for (const c of ctx.clients || []) ctx.extraWords.push(c.name);
    if (this.lists) for (const l of this.lists.list()) ctx.extraWords.push(l.name);
    let words = intents.vocabulary(ctx);
    const known = this.knownWords();
    if (known) words = words.filter((w) => known.has(w));
    return { name: settings().name, aliases: settings().aliases || [], sens: settings().wakeSensitivity || 2, anyWords: settings().anyWords, cloud: !!settings().deepgramKey, pico: (settings().picoKey && settings().picoPpn) ? { key: settings().picoKey, ppn: settings().picoPpn } : null, words };
  }

  // Someone has started talking near a screen: open the line to Deepgram, so checking for her name doesn't wait for it.
  async warm() {
    if (!settings().deepgramKey || Date.now() - (this._warmAt || 0) < 20000) return;
    this._warmAt = Date.now();
    this._terms = null; this._listenTerms();
    try { await require('./net').request('GET', DEEPGRAM() + '/', { timeout: 5000, agent: dgAgent() }); } catch (e) { /* it's only a head start */ }
  }
  _listenTerms() {
    if (this._terms && Date.now() - this._terms.at < 60000) return this._terms.q;
    const q = [settings().name + ':2', 'percent:2', 'ten:1.5', 'twenty:1.5', 'thirty:1.5', 'fifty:1.5', 'lights:1.5', 'play:1.5', 'spotify:1.5', 'jingle:1.5', 'carols:1.5'].concat(this.vocabulary().words.slice(0, 60).map((w) => w + ':1.5')).map((w) => 'keywords=' + encodeURIComponent(w)).join('&');
    this._terms = { at: Date.now(), q };
    return q;
  }

  // Cloud speech (Deepgram): turns a short recording of a command (16-bit mono PCM) into text.
  // plain: just what it hears, without being told which words to listen for (they make it hear "Nova" where nobody said it).
  async transcribe(pcm, rate, plain) {
    const key = settings().deepgramKey;
    if (!key) throw new Error('No Deepgram key saved');
    rate = Math.round(Number(rate)) || 16000;
    const terms = plain ? '' : '&' + this._listenTerms();
    const url = DEEPGRAM() + '/v1/listen?model=nova-2&language=en&punctuate=false&smart_format=false&encoding=linear16&channels=1&sample_rate=' + rate + terms;
    const ask = () => require('./net').request('POST', url, { body: pcm, timeout: 8000, agent: dgAgent(), headers: { Authorization: 'Token ' + key, 'Content-Type': 'application/octet-stream' } });
    this._warmAt = Date.now();
    const r = await ask().catch((e) => { if (/ECONNRESET|EPIPE|hang up/i.test((e.code || '') + e.message)) return ask(); throw e; }); // the open line had just been closed at the other end
    if (r.status !== 200) throw new Error('Deepgram said ' + r.status);
    const j = JSON.parse(r.body);
    const alt = (((j.results || {}).channels || [])[0] || {}).alternatives;
    return String((alt && alt[0] && alt[0].transcript) || '').trim();
  }

  // Natural speech. Gemini's own voices first (free with the Gemini key), then Deepgram Aura if there is a key for it.
  // Resolves to { buf, type }; throws if neither works, and the screen then uses the tablet's built-in voice.
  async speak(text, tryVoice) {
    const s = settings();
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
    text = text.replace(/(\d)\s*%/g, '$1 percent').replace(/(\d)\s*°\s*C\b/g, '$1 degrees').replace(/(\d)\s*°/g, '$1 degrees').replace(/\s*—\s*/g, ', ');
    if (!text) throw new Error('Nothing to say');
    const gkey = (store.load().assistant || {}).geminiKey;
    if (s.ttsVoice === 'aura-2-thalia-en' && !s.ttsPicked) s.ttsVoice = undefined; // the old default: move to the free Gemini voice
    const want = String((/^(aura(-2)?-[a-z]+-en|gemini:[A-Za-z]+)$/.test(tryVoice || '') && tryVoice) || s.ttsVoice || 'gemini:Aoede');
    const gv = /^gemini:([A-Za-z]+)$/.exec(want), voiceName = gv ? gv[1] : 'Aoede';
    const model = /^aura(-2)?-[a-z]+-en$/.test(want) ? want : 'aura-2-thalia-en';
    const spare = async () => ({ buf: await this._aura(s.deepgramKey, model, text), type: 'audio/mpeg', by: 'Deepgram' });
    if (!gkey || (!gv && s.deepgramKey)) { if (!s.deepgramKey) throw new Error('No voice key saved'); return spare(); }
    const own = this._geminiSpeak(gkey, voiceName, text);
    if (!s.deepgramKey || tryVoice) return own.catch((e) => { if (!s.deepgramKey) throw e; return spare(); });
    // Gemini makes the whole recording before any of it can be played. When that takes long, Deepgram's quick voice says it instead: better
    // a different voice than standing there in silence.
    const ms = (Number(process.env.HUB_VOICE_PATIENCE_MS) || 2500) * (this._slowTill > Date.now() ? 0.3 : 1); let t = null; // (slow a moment ago: less patience for the next few minutes)
    const first = await Promise.race([own.catch(() => null), new Promise((ok) => { t = setTimeout(() => ok('slow'), ms); })]);
    clearTimeout(t);
    if (first && first !== 'slow') return first;
    if (first === 'slow') this._slowTill = Date.now() + 3 * 60000;
    return spare().catch(() => own);
  }

  // In one of Gemini's voices, whichever way still has allowance.
  async _geminiSpeak(gkey, voiceName, text) {
    let lastErr = null;
    const kept = this._heardBefore(voiceName, text);
    if (kept) return { buf: kept, type: 'audio/wav', by: 'Gemini' };
    const G = require('./gemini'), rest = this._ttsRest || (this._ttsRest = new Map()), at = Date.now(), long = Math.min(15000, 8000 + text.length * 20);
    // Each reading model has its own small free allowance: when one is spent, the next is used, and the spent one rests.
    for (const model of Array.from(new Set([this._ttsModel, 'gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'].filter(Boolean)))) {
      if (rest.get(model) > Date.now()) continue;
      if (Date.now() - at > long) break;
      try {
        const buf = await G.tts(gkey, model, text, voiceName); // only the words themselves: some voices read any instructions out loud
        this._ttsModel = model;
        this._keepSaid(voiceName, text, buf);
        return { buf, type: 'audio/wav', by: 'Gemini' };
      } catch (e) {
        lastErr = e;
        if (e.status === 429) rest.set(model, Date.now() + (/per ?day/i.test(e.message) ? 2 * 3600e3 : 90000));
        else if (e.status === 404 || e.status === 400) rest.set(model, Date.now() + 6 * 3600e3);
        if (e.status === 401 || e.status === 403) break;
      }
    }
    // The voice she chats in has a separate allowance.
    if (!lastErr || (lastErr.status !== 401 && lastErr.status !== 403)) {
      try {
        const buf = G.wav(G.soften(await require('./novalive').sayAloud(gkey, text, voiceName), 24000), 24000);
        this._keepSaid(voiceName, text, buf);
        return { buf, type: 'audio/wav', by: 'Gemini live' };
      } catch (e) { lastErr = new Error((lastErr ? String(lastErr.message).slice(0, 120) + '; ' : '') + e.message); }
    }
    throw lastErr || new Error('No Gemini voice could say it');
  }

  // Short things she says again and again ("Done", "Dinner's ready") are kept as sound files, so they come at once and use no allowance.
  _saidFile(voiceName, text) { return path.join(path.dirname(store.FILE), 'said', crypto.createHash('sha1').update(voiceName + '|' + text).digest('hex') + '.wav'); }
  _heardBefore(voiceName, text) {
    const f = this._saidFile(voiceName, text);
    try { const b = fs.readFileSync(f); fs.utimesSync(f, new Date(), new Date()); return b; } catch (e) { return null; }
  }
  _keepSaid(voiceName, text, buf) {
    if (text.length > 120) return;
    try {
      const f = this._saidFile(voiceName, text), dir = path.dirname(f);
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, buf);
      const all = fs.readdirSync(dir).filter((x) => /\.wav$/.test(x)).map((x) => ({ x, t: fs.statSync(path.join(dir, x)).mtimeMs })).sort((p, q) => q.t - p.t);
      for (const o of all.slice(100)) fs.unlinkSync(path.join(dir, o.x));
    } catch (e) { /* only a shortcut */ }
  }

  async _aura(key, model, text) {
    const r = await require('./net').request('POST', 'https://api.deepgram.com/v1/speak?encoding=mp3&model=' + model, { body: { text }, raw: true, timeout: 8000, agent: dgAgent(), headers: { Authorization: 'Token ' + key } });
    if (r.status !== 200) throw new Error('Deepgram voice said ' + r.status);
    return r.body;
  }

  // Words the speech model can hear (null until the model has been downloaded and read).
  knownWords() {
    if (this._words) return this._words;
    const cache = modelPath().replace(/\.tar\.gz$/, '') + '.words.txt';
    try {
      const st = fs.statSync(modelPath());
      const c = fs.statSync(cache);
      if (c.mtimeMs >= st.mtimeMs) { this._words = new Set(fs.readFileSync(cache, 'utf8').split('\n').filter(Boolean)); return this._words; }
    } catch (e) {}
    if (!this._reading && this.modelInfo().ready) {
      this._reading = readModelWords(modelPath()).then((words) => {
        fs.writeFileSync(cache, words.join('\n'));
        this._words = new Set(words);
        console.log('[voice] the speech model knows ' + words.length + ' words');
        this.emit('settings', this.publicSettings());
      }).catch((e) => console.warn('[voice] couldn\'t read the model\'s words: ' + e.message)).then(() => { this._reading = null; });
    }
    return null;
  }

  // Device, room and scene names with a word the recogniser can't hear, so the user can rename them.
  unheardNames() {
    if (!this.knownWords()) return [];
    const ctx = this.context();
    const names = ctx.devices.filter((d) => !d.hidden && d.kind !== 'bridge' && d.kind !== 'camera').map((d) => d.name)
      .concat(ctx.scenes.map((x) => x.name), ctx.rooms);
    const out = [];
    for (const n of names) {
      const bad = this.unknownWords(n).filter((w) => !/^\d/.test(w));
      if (bad.length && out.length < 20) out.push({ name: n, words: bad });
    }
    return out;
  }

  // Names the recogniser can't hear (so the wake word or a device would never be recognised).
  unknownWords(text) {
    const known = this.knownWords();
    if (!known) return [];
    return String(text || '').toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter((w) => w && !known.has(w));
  }

  // ---- Speech model (downloaded once, then served to the dashboard from the tablet) ----
  modelInfo() {
    try {
      const st = fs.statSync(modelPath());
      return { ready: st.size > 1e6, size: st.size };
    } catch (e) { return { ready: false, size: 0 }; }
  }

  downloadModel() {
    if (this.download.running) return this.download;
    this.download = { running: true, pct: 0, error: null };
    const file = modelPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const part = file + '.part';
    const hash = crypto.createHash('sha256');
    const done = (err) => {
      this.download.running = false;
      if (err) {
        this.download.error = err.message || String(err);
        try { fs.unlinkSync(part); } catch (e) {}
        console.warn('[voice] model download failed: ' + this.download.error);
      } else {
        this.download.pct = 100;
        this._words = null;
        console.log('[voice] speech model downloaded');
        this.knownWords();
      }
      this.emit('settings', this.publicSettings());
    };
    const get = (url, hops) => {
      const lib = url.startsWith('https:') ? https : http;
      lib.get(url, { timeout: 30000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
          res.resume();
          return get(new URL(res.headers.location, url).toString(), hops + 1);
        }
        if (res.statusCode !== 200) { res.resume(); return done(new Error('Download failed (' + res.statusCode + ')')); }
        const total = Number(res.headers['content-length']) || 41184862;
        let got = 0, lastPct = 0;
        const out = fs.createWriteStream(part);
        res.on('data', (c) => {
          hash.update(c);
          got += c.length;
          const pct = Math.min(99, Math.floor(got * 100 / total));
          if (pct >= lastPct + 5) { lastPct = pct; this.download.pct = pct; this.emit('settings', this.publicSettings()); }
        });
        res.pipe(out);
        out.on('finish', () => {
          if (!process.env.HUB_VOICE_MODEL_URL && hash.digest('hex') !== MODEL_SHA256) return done(new Error('The download was damaged. Try again.'));
          fs.rename(part, file, done);
        });
        out.on('error', done);
        res.on('error', done);
      }).on('error', done).on('timeout', function () { this.destroy(new Error('No answer from the download server')); });
    };
    get(MODEL_URL, 0);
    this.emit('settings', this.publicSettings());
    return this.download;
  }

  // ---- Commands ----
  // text: what was heard after the wake word. source: which screen (so "yes" answers its own question).
  command(...a) { return require('./bywhom').by('Nova', () => this._command(...a)); }
  async _command(text, source, onlyKnown, noGuess, why) {
    source = String(source || 'tablet').slice(0, 64);
    text = String(text || '').trim().slice(0, 300);
    this._expire();
    // A "yes" or "no" answers this screen's question.
    const yn = /^(yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|please do|confirm|correct)\b/i.test(text) ? true
      : /^(no|nope|nah|don'?t|cancel|stop|never ?mind|leave it)\b/i.test(text) ? false : null;
    const mine = Array.from(this.pending.entries()).filter(([, p]) => p.source === source).pop();
    if (yn !== null && mine) return this.confirm(mine[0], yn, text);
    if (mine) this.pending.delete(mine[0]); // something new instead of an answer counts as "no"

    // Something is ringing: "stop" means that.
    if (this.ringing && /^(stop|okay|ok|i'?m (up|awake)|turn (it|that) off|thanks|thank you|shush|be quiet|quiet)\b/i.test(text)) { this.emit('silence'); return this._said({ ok: true, reply: '' }, text, 'silence', source); }
    // "Turn it off", "make them blue": whatever was switched last.
    const last = this.last.get(source);
    if (last && last.label && Date.now() - last.at < 3 * 60000 && !(this.media && /\b(up|down|louder|quieter)\b/i.test(text))) {
      const t2 = text.replace(/^((?:please |now |and |can you |actually )*(?:turn|switch|make|set|dim|brighten|put)) (it|them|that|those)\b(?! (warmer|cooler|hotter|colder|cosy|cozy|back\b(?! (on|off))|(a bit )?(brighter|darker) in))/i, '$1 ' + last.label).replace(/ back (on|off)$/i, ' $1');
      if (t2 !== text && !/unknown/.test(intents.parse(t2, this.context()).intent)) text = t2;
    }
    const known = answer(text, { weather: this.weather && this.weather.view(), rain: this.rain ? this.rain() : '', ahead: this.rainAhead ? this.rainAhead() : null, lightning: this.lightning ? this.lightning() : '', now: new Date() });
    if (known) return this._said({ ok: true, reply: known }, text, 'answer', source);
    const mediaOut = await this._media(text, source);
    if (mediaOut) return mediaOut;
    const intent = intents.parse(text, this.context());
    if (intent.intent === 'timer_set' && source !== 'drawer') { const s = require('./timers').meantTen(text, intent.seconds); intent.ten = s !== intent.seconds; intent.seconds = s; }
    // How things are now, for "undo that". Never someone's internet: putting that back would be an unblock.
    const acts = (intent.intent === 'several' ? intent.parts : [intent]).filter((x) => /^(power|colour|brightness|volume|climate|device|mood)$/.test(x.intent));
    const targets = [].concat(...acts.map((x) => (x.intent === 'mood' ? this._lit().map((d) => d.id) : this._touched(x, true)))), before = targets.length && this.automation.capture ? this.automation.capture(targets) : [];
    // The caller has something smarter for requests the built-in matcher doesn't know (Claude): hand those back untouched.
    if (onlyKnown && intent.intent === 'unknown') return { ok: false, unhandled: true, heard: text, speak: false };
    let out;
    try {
      // Gemini couldn't be reached: say so, rather than guessing at a device that has nothing to do with the question.
      out = noGuess && intent.intent === 'unknown' && !intent.reason ? { ok: false, reply: whySpoken(why) } : await this._do(intent, source);
    } catch (e) {
      out = { ok: false, reply: e.plain ? e.message : 'Sorry, that didn\'t work: ' + e.message };
    }
    if (targets.length && out.ok !== false) this.last.set(source, { at: Date.now(), label: acts.length === 1 && acts[0].label, before });
    if (out.reply && intent.intent !== 'repeat') this.lastReply.set(source, out.reply);
    out.heard = text;
    out.intent = intent.intent;
    if (out.ok !== false && !out.confirm) { const ids = this._touched(intent); if (ids.length) out.devices = ids; }
    out.speak = settings().speak;
    this.emit('said', { source, heard: text, reply: out.reply, ok: out.ok !== false, confirm: !!out.confirm, at: Date.now() });
    console.log('[voice] "' + text + '" -> ' + intent.intent + ': ' + out.reply);
    return out;
  }

  _said(out, text, intent, source) {
    if (out.reply) this.lastReply.set(source, out.reply);
    Object.assign(out, { heard: text, intent, speak: settings().speak });
    this.emit('said', { source, heard: text, reply: out.reply, ok: out.ok !== false, confirm: false, at: Date.now() });
    return out;
  }
  _lit() { return this.registry.list().filter((d) => d.kind === 'light' && !d.hidden && (d.state || {}).on && d.online !== false); }

  // Something the hub can do by itself, with no Gemini (music, lights, timers...).
  knows(text) {
    try { return !!answer(text, { weather: this.weather && this.weather.view() }) || !!(this.media && require('./media').match(text)) || intents.parse(text, this.context()).intent !== 'unknown'; } catch (e) { return false; }
  }

  // The devices a command just acted on, so the screen can pop up their controls.
  _touched(it, all) {
    if (!it || /^(status_|timer_|calendar_|shop_|scene|schedule|event_|tool|several|remind|page|unknown|later|internet|client)/.test(it.intent || '')) return [];
    const ids = [].concat(it.targets || [], it.id ? [it.id] : [], (it.steps || []).map((x) => x.id || x.deviceId));
    const out = [];
    for (const id of ids) {
      const d = this.registry.get(id);
      if (!d || d.hidden || d.kind === 'internet' || d.kind === 'bridge' || d.kind === 'camera' || d.kind === 'security') continue;
      if (!(has(d, 'onoff') || has(d, 'brightness') || has(d, 'climate') || has(d, 'volume') || d.kind === 'climate')) continue;
      if (!out.includes(id)) out.push(id);
    }
    return all ? out : out.slice(0, 3);
  }

  // "play <song>" / "play it on YouTube" / "pause the music": handled by core/media.js (null = not for it).
  async _media(text, source) {
    if (!this.media) return null;
    const m = require('./media').match(text);
    if (!m) return null;
    if (m.kind === 'play' && !m.service) { // "play movie night" is a scene, not a song
      const w = intents.normalise(m.query);
      if (this.automation.list().scenes.some((x) => intents.normalise(x.name) === w)) return null;
    }
    let out;
    try {
      const r = await this.media.handle(m);
      if (!r) return null;
      out = { ok: true, reply: r.reply, show: r.show };
    } catch (e) { out = { ok: false, reply: e.plain ? e.message : 'Sorry, that didn\'t work: ' + e.message }; }
    out.heard = text; out.intent = 'media'; out.speak = settings().speak;
    this.emit('said', { source, heard: text, reply: out.reply, ok: out.ok !== false, at: Date.now() });
    console.log('[voice] "' + text + '" -> media: ' + out.reply);
    return out;
  }

  async confirm(id, yes, heard) {
    const p = this.pending.get(id);
    if (!p) return { ok: false, reply: 'That question has expired. Please ask again.', speak: settings().speak };
    this.pending.delete(id);
    let out;
    if (!yes) out = { ok: true, reply: 'Okay, I won\'t.' };
    else {
      try { out = await p.run(); } catch (e) { out = { ok: false, reply: 'Sorry, that didn\'t work: ' + e.message }; }
    }
    out.speak = settings().speak;
    out.heard = heard || (yes ? 'yes' : 'no');
    this.emit('said', { source: p.source, heard: out.heard, reply: out.reply, ok: out.ok !== false, at: Date.now() });
    return out;
  }

  _expire() {
    for (const [id, p] of this.pending) if (Date.now() - p.at > CONFIRM_MS) this.pending.delete(id);
  }

  _ask(source, question, run) {
    const id = crypto.randomBytes(6).toString('hex');
    this.pending.set(id, { source, question, run, at: Date.now() });
    return { ok: true, reply: question + ' Say yes or no.', confirm: { id, question } };
  }

  _dev(id) {
    const d = this.registry.get(id);
    if (!d) throw new Error('that device has gone');
    return d;
  }

  _google() {
    if (!this.google || !this.google.view().signedIn) {
      const e = new Error('Google isn\'t connected yet. Set it up in Settings, Google.');
      e.plain = true;
      throw e;
    }
    return this.google;
  }

  // One device step, unless it would switch the internet back on while it's locked with the PIN.
  _guarded(st) {
    const value = st.value === undefined ? null : st.value;
    if (security.voiceBlocked(this.registry.get(st.id), st.action, value)) return Promise.reject(new Error('that needs the PIN'));
    return sure(this.registry, st.id, st.action, value);
  }

  // Needs the PIN: the screen shows the PIN pad, and `run` happens once it is right.
  _pin(what, run, reply) {
    return { ok: true, reply: reply || 'Put in your PIN and I\'ll ' + what + '.', pin: security.hold(what, run) };
  }

  _when(it) { return it.at ? 'at ' + sayClock(it.at) : 'in ' + sayDuration(it.seconds); }

  // Runs device steps side by side. Returns the names that failed. pinOk: the PIN was just given for exactly this.
  async _steps(steps, pinOk) {
    const failed = [];
    await Promise.all(steps.map(async (st) => {
      try { await (pinOk ? this.registry.action(st.id, st.action, st.value) : this._guarded(st)); } catch (e) {
        const d = this.registry.get(st.id);
        failed.push({ name: d ? d.name : st.id, error: e.message });
      }
    }));
    return failed;
  }

  _result(failed, total, okReply) {
    if (!failed.length) return { ok: true, reply: okReply };
    if (failed.length === total) return { ok: false, reply: 'Sorry, ' + failed[0].name + ' didn\'t respond: ' + failed[0].error };
    return { ok: false, reply: okReply + ' But ' + sayList(failed.map((f) => f.name)) + ' didn\'t respond.' };
  }

  // "Block the PS5 for an hour": blocked now. Bringing it back by itself is an unblock, so with a PIN set that part waits for the PIN
  // (or a one-minute block asked for by a child would undo a block that was there already).
  _backOn(names, steps, seconds, done) {
    const plan = () => { this.timers.addAction(seconds, names + ' back on', { steps, said: names + ' can use the internet again.' }); return { ok: true, reply: 'Okay, ' + names + ' will be back on in ' + sayDuration(seconds) + '.' }; };
    if (!security.hasPin()) { plan(); return { ok: true, reply: done + ' for ' + sayDuration(seconds) + '.' }; }
    return this._pin('unblock ' + names + ' in ' + sayDuration(seconds), plan, done + '. Put in your PIN if it should come back by itself in ' + sayDuration(seconds) + '.');
  }

  // The device steps of something understood, to be done later or on a schedule.
  _plan(x) {
    if (x.intent === 'device') return x.steps.map((st) => ({ deviceId: st.id, action: st.action, value: st.value }));
    if (x.intent === 'client') return x.macs.map((mac) => ({ deviceId: 'eero-account', action: 'pauseClient', value: { mac, paused: !!x.block } }));
    if (x.intent === 'climate') {
      const c = Object.assign({ on: true }, x.change), d = this._dev(x.id);
      if (c.delta != null) { c.targetTemperature = (Number(d.state.targetTemperature) || 21) + c.delta; delete c.delta; }
      return [{ deviceId: x.id, action: 'climate', value: c }];
    }
    return [].concat(...x.targets.map((id) => {
      const d = this._dev(id), st = d.state || {}, lit = has(d, 'onoff') && /^(colour|brightness)$/.test(x.intent) && !(x.intent === 'colour' && this.registry.colourTurnsOn && this.registry.colourTurnsOn(d)) ? [{ deviceId: id, action: 'power', value: true }] : [];
      if (x.intent === 'power' || x.intent === 'internet') return [{ deviceId: id, action: !has(d, 'onoff') && has(d, 'playpause') ? (x.on ? 'play' : 'pause') : 'power', value: !!x.on }];
      if (x.intent === 'volume') return has(d, 'volume') ? [{ deviceId: id, action: 'volume', value: clamp(Math.round(x.value != null ? x.value : (Number(st.volume) || 30) + x.delta), 0, 100) }] : [];
      const level = x.value != null ? x.value : x.delta != null ? (Number(st.brightness) || 50) + x.delta : null;
      return lit.concat(x.intent === 'colour' ? [{ deviceId: id, action: 'color', value: x.color }] : [], level != null && has(d, 'brightness') ? [{ deviceId: id, action: 'brightness', value: clamp(Math.round(level), 1, 100) }] : []);
    }));
  }

  // "Good morning": the weather, what's on today, today's reminders, and what's waiting.
  briefing() {
    const now = new Date(), h = now.getHours(), out = [h < 12 ? 'Good morning!' : h < 18 ? 'Good afternoon!' : 'Good evening!'];
    const w = answer('whats the weather', { weather: this.weather && this.weather.view(), rain: this.rain ? this.rain() : '', ahead: this.rainAhead ? this.rainAhead() : null, lightning: this.lightning ? this.lightning() : '', now });
    if (w) out.push(w);
    const g = this.google && this.google.view().signedIn ? this.google : null, day = now.toDateString();
    if (g) {
      const ev = (g.events || []).filter((e) => (e.allDay ? e.start <= ymdOf(now) && e.end > ymdOf(now) : new Date(e.start).toDateString() === day && new Date(e.end) > now));
      out.push(ev.length ? 'On today: ' + sayList(ev.slice(0, 5).map((e) => e.title + (e.allDay ? '' : ' at ' + sayClock(new Date(e.start).toTimeString().slice(0, 5))))) + '.' : 'Nothing is on in the calendar today.');
    }
    const r = this.reminders ? this.reminders.list().filter((x) => !x.alarm && new Date(x.at).toDateString() === day) : [];
    if (r.length) out.push('Reminders: ' + sayList(r.slice(0, 4).map((x) => x.text)) + '.');
    if (g && g.mail && g.mail.unread) out.push(g.mail.unread + (g.mail.unread === 1 ? ' new email.' : ' new emails.'));
    return out.join(' ');
  }

  // The assistant's own tools, so the hub's matcher and Gemini do these the same way, with the same questions and the same PIN.
  async _tool(name, input, source) {
    if (/calendar/.test(name)) this._google();
    const go = async () => {
      try { const out = await this.assistant._runTool(name, input); return Object.assign({ ok: true, reply: cap(String(out.done)).replace(/\.?$/, '.') }, /_list$/.test(name) && out.page ? { page: out.page } : {}); } catch (e) {
        if (e.pin) return { ok: true, reply: 'Put in your PIN and I\'ll ' + e.pin.what + '.', pin: e.pin };
        throw e;
      }
    };
    const why = this.assistant._needsConfirm(name, input);
    return why ? this._ask(source, 'Do you want me to ' + why + '?', go) : go();
  }

  _label(ids, intent, noun) {
    if (ids.length === 1) return (this.registry.get(ids[0]) || {}).name || 'It';
    const devs = ids.map((id) => this.registry.get(id)).filter(Boolean);
    const kind = devs.every((d) => d.kind === devs[0].kind) ? devs[0].kind : null;
    const word = noun || { light: 'lights', plug: 'plugs', speaker: 'speakers', tv: 'TVs' }[kind] || 'devices';
    return ids.length + ' ' + word + (intent.room ? ' in the ' + intent.room.toLowerCase() : '');
  }

  async _do(it, source, pinOk) {
    const reg = this.registry;
    switch (it.intent) {
      case 'help': {
        const ctx = this.context();
        const light = ctx.devices.find((d) => d.kind === 'light');
        const scene = ctx.scenes[0];
        const ex = [light ? 'turn on the ' + light.name : 'turn on the lights', scene ? 'run ' + scene.name : 'heat pump to 21',
          'add milk to the shopping list', 'what\'s on tomorrow'];
        return { ok: true, reply: 'Say "Hey ' + settings().name + '" and then things like: ' + sayList(ex.map((x) => '"' + x + '"')) + '.' };
      }
      case 'timer_set': {
        this.timers.add(it.seconds, it.label);
        return { ok: true, reply: it.ten ? 'Timer set for 10 minutes.' : 'Timer set.' }; // how long is on the screen
      }
      case 'timer_cancel': {
        const n = this.timers.cancel(it.all ? 'all' : it.label);
        return n ? { ok: true, reply: n === 1 ? 'Timer cancelled.' : n + ' timers cancelled.' } : { ok: false, reply: 'There aren\'t any timers running.' };
      }
      case 'timer_query': {
        const t = this.timers.soonest();
        if (!t) return { ok: false, reply: 'There aren\'t any timers running.' };
        return { ok: true, reply: (t.label ? 'The ' + t.label + ' timer has ' : 'The timer has ') + sayDuration(Math.max(1, Math.round((t.endsAt - Date.now()) / 1000))) + ' left.' };
      }
      case 'time': {
        const d = new Date();
        return { ok: true, reply: 'It\'s ' + sayTime(pad(d.getHours()) + ':' + pad(d.getMinutes())) + '.' };
      }
      case 'date':
        return { ok: true, reply: 'It\'s ' + sayDate(localDay(new Date())) + '.' };
      case 'cancel':
        return { ok: true, reply: 'Okay.' };

      case 'power': {
        const ids = it.targets;
        if (!ids.length) return { ok: false, reply: 'I couldn\'t find anything to switch there.' };
        const steps = ids.map((id) => {
          const d = this._dev(id);
          if (it.on === 'toggle') return { id, action: 'toggle' };
          if (!has(d, 'onoff') && has(d, 'playpause')) return { id, action: it.on ? 'play' : 'pause' };
          return { id, action: 'power', value: it.on };
        });
        const sens = steps.map((st) => sensitiveReason(this._dev(st.id), st.action, st.value)).filter(Boolean);
        const label = this._label(ids, it);
        const run = async () => {
          const failed = await this._steps(steps);
          let word = it.on === 'toggle' ? (ids.length === 1 && this._dev(ids[0]).state.on ? 'on' : ids.length === 1 ? 'off' : 'switched') : it.on ? 'on' : 'off';
          const reply = ids.length === 1 ? label + ' ' + (word === 'switched' ? 'switched' : word) + '.' : 'Turned ' + (word === 'switched' ? 'over' : word) + ' ' + label + '.';
          // "The lamp on for 20 minutes": and back again afterwards.
          if (it.forSeconds && !failed.length) {
            const back = steps.map((st) => ({ deviceId: st.id, action: st.action === 'play' ? 'pause' : st.action === 'pause' ? 'play' : 'power', value: !it.on }));
            if (!back.some((st) => sensitiveReason(this._dev(st.deviceId), st.action, st.value))) {
              this.timers.addAction(it.forSeconds, label + (it.on ? ' off' : ' on'), { steps: back, said: label + (it.on ? ' off.' : ' on.') });
              return { ok: true, reply: reply.replace(/\.$/, '') + ' for ' + sayDuration(it.forSeconds) + '.' };
            }
          }
          return this._result(failed, steps.length, reply);
        };
        if (sens.length) return this._ask(source, 'Do you want me to ' + sens[0] + '?', run);
        return run();
      }

      case 'brightness': {
        const steps = [];
        for (const id of it.targets) {
          const d = this._dev(id);
          const cur = d.state.brightness != null ? Number(d.state.brightness) : 50;
          const v = it.value != null ? clamp(Math.round(it.value), 1, 100) : clamp(cur + it.delta, 1, 100);
          if (d.state.on === false && has(d, 'onoff')) steps.push({ id, action: 'power', value: true });
          steps.push({ id, action: 'brightness', value: v });
        }
        const failed = await this._seq(steps);
        const one = it.targets.length === 1 ? this._dev(it.targets[0]) : null;
        const reply = it.value != null ? this._label(it.targets, it) + ' at ' + Math.round(it.value) + ' percent.'
          : (it.delta > 0 ? 'Brighter: ' : 'Dimmer: ') + (one ? one.name + ' at ' + one.state.brightness + ' percent.' : this._label(it.targets, it) + '.');
        return this._result(failed, it.targets.length, reply);
      }

      case 'colour': {
        const steps = [];
        for (const id of it.targets) {
          const d = this._dev(id);
          if (d.state.on === false && has(d, 'onoff') && !(this.registry.colourTurnsOn && this.registry.colourTurnsOn(d))) steps.push({ id, action: 'power', value: true });
          steps.push({ id, action: 'color', value: it.color });
          if (it.value && has(d, 'brightness')) steps.push({ id, action: 'brightness', value: clamp(Math.round(it.value), 1, 100) });
        }
        const failed = await this._seq(steps);
        return this._result(failed, it.targets.length, this._label(it.targets, it) + ' ' + it.colourName + (it.value ? ' at ' + Math.round(it.value) + ' percent' : '') + '.');
      }

      case 'device': {
        const sens = it.steps.map((st) => sensitiveReason(this._dev(st.id), st.action, st.value)).filter(Boolean);
        const steps = [];
        for (const st of it.steps) {
          const d = this._dev(st.id);
          if (st.action === 'effect' && d.state.on === false && has(d, 'onoff')) steps.push({ id: st.id, action: 'power', value: true });
          steps.push(st);
        }
        const run = async () => {
          const failed = await this._seq(steps);
          return this._result(failed, it.steps.length, (it.say || it.label + ' done') + '.');
        };
        if (sens.length) return this._ask(source, 'Do you want me to ' + sens[0] + '?', run);
        return run();
      }

      case 'climate': {
        const d = this._dev(it.id);
        const c = Object.assign({}, it.change);
        if (c.delta != null) {
          const cur = Number(d.state.targetTemperature != null ? d.state.targetTemperature : 21);
          c.targetTemperature = cur + c.delta;
          delete c.delta;
        }
        if (c.on === undefined) c.on = true;
        await reg.action(d.id, 'climate', c);
        const s = d.state || {};
        const bits = [];
        if (it.change.mode) bits.push('on ' + (s.modeName || s.mode || it.change.mode).toString().toLowerCase());
        if (s.targetTemperature != null && (it.change.targetTemperature != null || it.change.delta != null || !it.change.mode)) bits.push('set to ' + sayNumber(s.targetTemperature) + ' degrees');
        if (it.change.fanLevel) bits.push('fan ' + (s.fanLevel || it.change.fanLevel));
        return { ok: true, reply: d.name + ' ' + (bits.length ? bits.join(', ') : 'on') + '.' };
      }

      // One device (or a few) on the Wi-Fi: blocked, or let back on.
      case 'client': {
        const bridge = this.registry.get('eero-account');
        if (!bridge) return { ok: false, reply: 'The router isn\'t connected, so I can\'t block devices.' };
        const names = sayList(it.names), are = it.names.length > 1 ? ' are ' : ' is ';
        const steps = it.macs.map((mac) => ({ deviceId: bridge.id, action: 'pauseClient', value: { mac, paused: !!it.block } }));
        if (!it.block && !pinOk && security.voiceBlocked(bridge, 'pauseClient', { paused: false })) return this._pin('unblock ' + names + (it.seconds ? ' ' + this._when(it) : it.forSeconds ? ' for ' + sayDuration(it.forSeconds) : ''), () => this._do(it, source, true));
        const honest = it.power ? (it.block ? 'I can\'t switch ' + names + ' off, but ' : 'I can\'t switch ' + names + ' on, but ') : '';
        if (it.seconds) {
          this.timers.addAction(it.seconds, names + (it.block ? ' blocked' : ' back on'), { steps, said: names + are + (it.block ? 'blocked from the internet.' : 'back on the internet.') });
          return { ok: true, reply: (honest || 'Okay, ') + 'I\'ll ' + (it.block ? 'block ' + (honest ? 'the internet' : names) : 'unblock ' + (honest ? 'it' : names)) + ' ' + this._when(it) + '.' };
        }
        const failed = (await this._steps(steps.map((x) => ({ id: x.deviceId, action: x.action, value: x.value })), pinOk)).map((f, i) => Object.assign(f, { name: it.names[i] || names }));
        if (!it.block && it.forSeconds && !failed.length) {
          this.timers.addAction(it.forSeconds, names + ' blocked', { steps: steps.map((x) => Object.assign({}, x, { value: { mac: x.value.mac, paused: true } })), said: names + are + 'blocked from the internet again.' });
          return { ok: true, reply: names + are + 'back on the internet for ' + sayDuration(it.forSeconds) + '.' };
        }
        if (failed.length || !it.block || !it.forSeconds) return this._result(failed, steps.length, honest ? honest + 'I\'ve ' + (it.block ? 'blocked' : 'unblocked') + ' its internet.' : names + are + (it.block ? 'blocked from the internet.' : 'back on the internet.'));
        return this._backOn(names, steps.map((x) => Object.assign({}, x, { value: { mac: x.value.mac, paused: false } })), it.forSeconds, (honest ? honest + 'I\'ve blocked its internet' : names + are + 'blocked'));
      }

      case 'later': {
        const devs = it.targets.map((id) => this._dev(id));
        const when = it.minutes >= 60 && it.minutes % 60 === 0 ? (it.minutes === 60 ? 'an hour' : (it.minutes / 60) + ' hours')
          : it.minutes === 30 ? 'half an hour' : it.minutes + ' minutes';
        const label = this._label(it.targets, it);
        if (it.on && !pinOk && devs.some((d) => security.voiceBlocked(d, 'power', true))) return this._pin('switch ' + label + ' on ' + (it.at ? 'at ' + sayClock(it.at) : 'in ' + when), () => this._do(it, source, true));
        for (const d of devs) {
          if (d.kind === 'climate' && has(d, 'climate')) {
            await reg.action(d.id, 'timer', { minutes: it.minutes, on: !!it.on });
          } else {
            this.timers.addAction(it.seconds || it.minutes * 60, d.name + (it.on ? ' on' : ' off'), {
              steps: [{ deviceId: d.id, action: 'power', value: !!it.on }], said: d.name + ' is ' + (it.on ? 'on' : 'off') + '.',
            });
          }
        }
        return { ok: true, reply: 'Okay, ' + label + ' will turn ' + (it.on ? 'on' : 'off') + (it.at ? ' at ' + sayClock(it.at) : ' in ' + when) + '.' };
      }

      case 'volume': {
        if (!it.targets.length) return { ok: false, reply: 'That can\'t change its volume.' };
        const steps = it.targets.map((id) => {
          const d = this._dev(id);
          const cur = d.state.volume != null ? Number(d.state.volume) : 30;
          return { id, action: 'volume', value: it.value != null ? clamp(it.value, 0, 100) : clamp(cur + it.delta, 0, 100) };
        });
        const failed = await this._steps(steps);
        const v = steps[0].value;
        return this._result(failed, steps.length, this._label(it.targets, it, 'speakers') + (v === 0 ? ' muted.' : ' volume ' + v + '.'));
      }

      case 'scene': {
        const sc = this.automation.scene(it.sceneId);
        if (!sc) return { ok: false, reply: 'I can\'t find that scene any more.' };
        if (!pinOk && sc.actions.some((st) => security.voiceBlocked(reg.get(st.deviceId), st.action, st.value))) return this._pin('run ' + sc.name + ' (it switches the internet on)', () => this._do(it, source, true));
        const reason = pinOk ? null : sc.actions.map((st) => sensitiveReason(reg.get(st.deviceId), st.action, st.value)).find(Boolean);
        const run = async () => {
          const r = await this.automation.runScene(sc.id, 'voice');
          if (r.ok) return { ok: true, reply: sc.name + ', done.' };
          return { ok: false, reply: sc.name + ' ran, but ' + sayList(r.failed.map((f) => f.device || 'one device')) + ' didn\'t respond.' };
        };
        if (reason) return this._ask(source, 'Running ' + sc.name + ' will ' + reason + '. Go ahead?', run);
        return run();
      }

      case 'internet': {
        const devs = it.targets.map((id) => this._dev(id));
        const names = sayList(devs.map((d) => d.name).filter((n, i, a) => a.indexOf(n) === i));
        if (it.on && !pinOk && devs.some((d) => security.voiceBlocked(d, 'power', true))) return this._pin('switch the internet back on for ' + names + (it.seconds ? ' ' + this._when(it) : it.forSeconds ? ', for ' + sayDuration(it.forSeconds) : ''), () => this._do(it, source, true));
        const steps = devs.map((d) => ({ deviceId: d.id, action: 'power', value: !!it.on }));
        const run = async () => {
          if (it.seconds) {
            this.timers.addAction(it.seconds, names + ' internet ' + (it.on ? 'on' : 'off'), { steps, said: it.on ? 'Internet is back on for ' + names + '.' : 'Internet paused for ' + names + '.' });
            return { ok: true, reply: 'Okay, internet ' + (it.on ? 'on' : 'off') + ' for ' + names + ' ' + this._when(it) + '.' };
          }
          const failed = await this._steps(steps.map((x) => ({ id: x.deviceId, action: x.action, value: x.value })), pinOk);
          if (it.on && it.forSeconds && !failed.length) {
            this.timers.addAction(it.forSeconds, names + ' internet off', { steps: steps.map((x) => Object.assign({}, x, { value: false })), said: 'Time\'s up: internet paused for ' + names + '.' });
            return { ok: true, reply: 'Internet is on for ' + names + ' for ' + sayDuration(it.forSeconds) + '.' };
          }
          if (failed.length || it.on || !it.forSeconds) return this._result(failed, devs.length, it.on ? 'Internet is back on for ' + names + '.' : 'Internet paused for ' + names + '.');
          return this._backOn(names, steps.map((x) => Object.assign({}, x, { value: true })), it.forSeconds, 'Internet paused for ' + names);
        };
        if (!it.on) return this._ask(source, 'Pause the internet for ' + names + (it.seconds ? ' ' + this._when(it) : '') + '?', run);
        return run();
      }

      case 'status_blocked': {
        const all = this.clients();
        if (it.macs) return { ok: true, reply: it.macs.map((m) => { const c = all.find((x) => x.mac === m); return c ? c.name + (c.paused ? ' is blocked' : ' isn\'t blocked') : ''; }).filter(Boolean).join('. ') + '.' };
        if (it.targets) return { ok: true, reply: it.targets.map((id) => { const d = this._dev(id); return d.name + (d.state && d.state.on === false ? ' is blocked' : ' isn\'t blocked'); }).join('. ') + '.' };
        const bl = all.filter((c) => c.paused).map((c) => c.name);
        return { ok: true, reply: bl.length ? (bl.length > 8 ? bl.slice(0, 8).join(', ') + ' and ' + (bl.length - 8) + ' more are' : sayList(bl) + (bl.length === 1 ? ' is' : ' are')) + ' blocked.' : 'Nothing is blocked.' };
      }

      case 'status_device': {
        const parts = it.targets.map((id) => {
          const d = this._dev(id);
          const s = d.state || {};
          if (!d.online) return d.name + ' isn\'t responding';
          if (d.kind === 'climate' && s.on) return d.name + ' is on' + (s.modeName || s.mode ? ', ' + String(s.modeName || s.mode).toLowerCase() : '') + (s.targetTemperature != null ? ', set to ' + sayNumber(s.targetTemperature) + ' degrees' : '') + (s.roomTemperature != null ? '. It\'s ' + sayNumber(s.roomTemperature) + ' in the room' : '');
          if (s.playing != null && s.on == null) return d.name + (s.playing ? ' is playing' : ' isn\'t playing');
          return d.name + ' is ' + (s.on ? 'on' + (s.brightness != null ? ' at ' + s.brightness + ' percent' : '') : 'off');
        });
        return { ok: true, reply: parts.slice(0, 6).join('. ') + '.' };
      }

      case 'status_temp': {
        const w = this.weather && this.weather.view();
        if (it.where === 'outside') {
          if (!w || !w.data || w.data.temp == null) return { ok: false, reply: 'I don\'t have the weather station yet. Add it in Settings, Home screen.' };
          const d = w.data;
          let r = 'It\'s ' + sayNumber(d.temp) + ' degrees outside';
          if (d.feelsLike != null && Math.abs(d.feelsLike - d.temp) >= 2) r += ', feels like ' + sayNumber(d.feelsLike);
          if (d.rainRate) r += ', and it\'s raining';
          else if (d.wind != null && d.wind >= 25) r += ', and windy';
          return { ok: true, reply: r + '.' };
        }
        const withTemp = reg.list().filter((d) => d.state && d.state.roomTemperature != null && (!it.room || d.room === it.room));
        const d = withTemp[0] || reg.list().find((x) => x.state && x.state.roomTemperature != null);
        if (!d) return { ok: false, reply: 'Nothing here measures the inside temperature yet.' };
        return { ok: true, reply: 'It\'s ' + sayNumber(d.state.roomTemperature) + ' degrees ' + (d.room ? 'in the ' + d.room.toLowerCase() : 'inside') + '.' };
      }

      // ---- Shopping list ----
      case 'shop_add': {
        const g = this._google();
        if (!it.items.length) return { ok: false, reply: 'What should I add?' };
        const added = await g.addItems(it.items);
        const fresh = added.filter((x) => !/already on the list/.test(x));
        const already = added.filter((x) => /already on the list/.test(x)).map((x) => x.replace(/ \(already on the list\)$/, ''));
        let reply = fresh.length ? 'Added ' + sayList(fresh.map((x) => x.toLowerCase())) + ' to the shopping list.' : '';
        if (already.length) reply += (reply ? ' ' : '') + sayList(already) + (already.length === 1 ? ' is' : ' are') + ' already on it.';
        return { ok: true, reply };
      }
      case 'shop_tick':
      case 'shop_remove': {
        const g = this._google();
        const done = [], missing = [];
        for (const want of it.items) {
          const item = this._findItem(g.shopping.items, want, it.intent === 'shop_tick');
          if (!item) { missing.push(want.toLowerCase()); continue; }
          if (it.intent === 'shop_tick') await g.setDone(item.id, true); else await g.removeItem(item.id);
          done.push(item.title.toLowerCase());
        }
        let reply = done.length ? (it.intent === 'shop_tick' ? 'Ticked off ' : 'Removed ') + sayList(done) + '.' : '';
        if (missing.length) reply += (reply ? ' ' : '') + 'I couldn\'t find ' + sayList(missing) + ' on the list.';
        return { ok: done.length > 0, reply };
      }
      case 'shop_list': {
        const g = this._google();
        const open = g.shopping.items.filter((x) => !x.done).map((x) => x.title.toLowerCase());
        if (!open.length) return { ok: true, page: it.page, reply: 'The shopping list is empty.' };
        const more = open.length > 12 ? ' and ' + (open.length - 12) + ' more' : '';
        return { ok: true, page: it.page, reply: 'On the list: ' + (more ? open.slice(0, 12).join(', ') + more : sayList(open)) + '.' };
      }
      case 'shop_clear': {
        const g = this._google();
        await g.clearDone();
        return { ok: true, reply: 'Cleared the ticked items.' };
      }

      case 'shop_has': {
        const item = this._findItem(this._google().shopping.items, it.item, true);
        return { ok: true, reply: item ? 'Yes, ' + item.title.toLowerCase() + ' is on the list.' : it.item + ' isn\'t on the list.' };
      }
      case 'shop_empty': {
        const g = this._google(), n = g.shopping.items.length;
        if (!n) return { ok: true, reply: 'The shopping list is already empty.' };
        return this._ask(source, 'Take all ' + n + ' things off the shopping list?', async () => { for (const x of g.shopping.items.slice()) await g.removeItem(x.id); return { ok: true, reply: 'The shopping list is empty.' }; });
      }

      // A list nobody has made yet: offer to make it.
      case 'list_missing': return this._ask(source, 'There\'s no ' + it.name.toLowerCase() + ' list yet. Shall I make one' + (it.items ? ' with ' + sayList(it.items.map((x) => x.toLowerCase())) + ' on it' : '') + '?', () => this._tool('create_list', { name: it.name, items: it.items }, source));

      case 'tool': return this._tool(it.name, it.input, source);
      case 'several': {
        const outs = [];
        for (const p of it.parts) {
          // One question or one PIN at a time: the rest is asked for again, not lost quietly.
          if (outs.some((o) => o.confirm || o.pin) && (p.intent === 'client' || p.intent === 'internet' || p.intent === 'scene')) { outs.push({ ok: false, reply: 'Then ask me the other one.' }); continue; }
          try { outs.push(await this._do(p, source)); } catch (e) { outs.push({ ok: false, reply: 'That didn\'t work: ' + e.message }); }
        }
        const q = outs.filter((o) => o.confirm || o.pin); // the question comes last, so the answer fits it
        return Object.assign({}, ...q.map((o) => ({ confirm: o.confirm, pin: o.pin })), { ok: outs.every((o) => o.ok !== false), reply: outs.filter((o) => !q.includes(o)).concat(q).map((o) => o.reply).filter(Boolean).join(' ') });
      }
      case 'schedule': {
        const x = it.inner, steps = x.intent === 'scene' ? null : this._plan(x), sc = x.intent === 'scene' ? this.automation.scene(x.sceneId) : null;
        const what = sc ? sc.name : (x.label || sayList(x.names || [])) + (x.intent === 'client' ? (x.block ? ' blocked' : ' unblocked') : x.on === true ? ' on' : x.on === false ? ' off' : x.colourName ? ' ' + x.colourName : '');
        const list = steps || sc.actions;
        const save = () => { const sch = this.automation.saveSchedule({ name: cap(what).slice(0, 40), time: it.time, days: it.days, steps: steps || undefined, sceneId: sc ? sc.id : undefined }); return { ok: true, reply: 'Okay: ' + what + ', ' + this.automation.describeSchedule(sch) + '.' }; };
        if (list.some((st) => security.voiceBlocked(reg.get(st.deviceId), st.action, st.value))) return this._pin('save a schedule: ' + what, save);
        const reason = list.map((st) => sensitiveReason(this._dev(st.deviceId), st.action, st.value)).find(Boolean);
        return reason ? this._ask(source, 'Do you want me to set a schedule that will ' + reason + '?', save) : save();
      }
      case 'status_schedules': {
        const on = this.automation.list().schedules.filter((x) => x.enabled);
        return { ok: true, reply: on.length ? on.slice(0, 6).map((x) => x.name + ', ' + this.automation.describeSchedule(x)).join('. ') + '.' + (on.length > 6 ? ' And ' + (on.length - 6) + ' more.' : '') : 'There are no schedules switched on.' };
      }
      case 'event_when': {
        const e = this._google().events.find((x) => x.id === it.event);
        if (!e) return { ok: false, reply: 'I can\'t find that in the calendar.' };
        const day = new Date(e.allDay ? e.start + 'T12:00:00' : e.start);
        return { ok: true, reply: e.title + ' is on ' + day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + (e.allDay ? '' : ' at ' + sayClock(day.toTimeString().slice(0, 5))) + '.' };
      }
      case 'timer_more': {
        const t = this.timers.more(it.seconds);
        return t ? { ok: true, reply: 'Okay, ' + sayDuration(Math.round((t.endsAt - Date.now()) / 1000)) + ' left.' } : { ok: false, reply: 'There isn\'t a timer running.' };
      }

      case 'page': return { ok: true, reply: '', page: it.page };
      case 'reminders': {
        const l = this.reminders.list().filter((x) => it.alarm === undefined || !!x.alarm === it.alarm);
        return { ok: true, reply: l.length ? l.slice(0, 5).map((x) => cap((x.text ? x.text : 'alarm') + ' ' + x.when)).join('. ') + '.' + (l.length > 5 ? ' And ' + (l.length - 5) + ' more.' : '') : it.alarm ? 'There are no alarms set.' : 'There are no reminders.' };
      }
      case 'reminder_cancel': {
        if (it.stop && this.ringing) { this.emit('silence'); return { ok: true, reply: '' }; }
        const gone = this.reminders.remove({ alarm: it.alarm, text: it.text, all: it.all });
        return gone.length ? { ok: true, reply: gone.length > 1 ? 'All cancelled.' : (it.alarm ? 'Alarm' : 'Reminder') + ' cancelled.' } : { ok: false, reply: it.alarm ? 'I don\'t have an alarm like that.' : 'I don\'t have a reminder like that.' };
      }
      case 'snooze': {
        this.emit('silence');
        this.reminders.add({ alarm: true, seconds: 9 * 60 });
        return { ok: true, reply: 'Nine more minutes.' };
      }
      case 'briefing': return { ok: true, reply: this.briefing() };
      case 'goodnight': case 'leaving': {
        const sc = this.automation.list().scenes.find((x) => (it.intent === 'goodnight' ? /\b(good ?night|bed ?time|sleep)\b/i : /\b(leaving|away|goodbye|going out)\b/i).test(x.name));
        if (sc) return this._do({ intent: 'scene', sceneId: sc.id, name: sc.name }, source);
        const hi = it.intent === 'goodnight' ? 'Good night!' : 'Have a good one!';
        const on = reg.list().filter((d) => !d.hidden && d.online !== false && /^(light|tv)$/.test(d.kind) && (d.state || {}).on);
        if (!on.length) return { ok: true, reply: hi };
        return this._ask(source, hi + ' Shall I turn off the lights and TVs? ' + (on.length === 1 ? on[0].name + ' is' : on.length + ' are') + ' on.', async () => this._result(await this._steps(on.map((d) => ({ id: d.id, action: 'power', value: false }))), on.length, 'All off.'));
      }
      case 'arrived': return { ok: true, reply: 'Welcome home!' };
      case 'mail': {
        const g = this._google(), l = (g.mail.items || []).filter((x) => (it.from ? x.from.toLowerCase().includes(it.from) : x.unread));
        if (!l.length) return { ok: true, reply: it.from ? 'Nothing from ' + it.from + '.' : 'No new emails.', page: 'mail' };
        return { ok: true, page: 'mail', reply: (it.from ? '' : (g.mail.unread || l.length) + ' unread. ') + l.slice(0, 3).map((x) => x.from + ': ' + x.subject).join('. ') + '.' };
      }
      case 'messages': {
        const l = this.phone ? this.phone.view().recent : [];
        return { ok: true, reply: l.length ? l.slice(0, 3).map((x) => (x.kind === 'call' ? 'A call from ' + x.from : x.from + (x.text ? ' says: ' + x.text : ' sent a message'))).join('. ') + '.' : 'No new messages.' };
      }
      case 'repeat': return { ok: true, reply: this.lastReply.get(source) || 'I haven\'t said anything yet.' };
      case 'undo': {
        const l = this.last.get(source);
        if (!l || !l.before.length || Date.now() - l.at > 15 * 60000) return { ok: false, reply: 'There\'s nothing to undo.' };
        this.last.delete(source);
        const failed = await this._seq(l.before.map((x) => ({ id: x.deviceId, action: x.action, value: x.value })));
        return this._result(failed, l.before.length, 'Back how it was.');
      }
      case 'camera': return { ok: true, reply: '', page: 'cameras', camera: it.id };
      case 'status_on': {
        const l = reg.list().filter((d) => !d.hidden && d.online !== false && (it.lights ? /^light$/ : /^(light|tv|plug|climate|fan|speaker)$/).test(d.kind) && (d.state || {}).on);
        return { ok: true, reply: l.length ? (l.length > 6 ? l.length + ' things are on, including ' + sayList(l.slice(0, 4).map((d) => d.name)) : sayList(l.map((d) => d.name)) + (l.length > 1 ? ' are' : ' is') + ' on') + '.' : it.lights ? 'No lights are on.' : 'Everything is off.' };
      }
      case 'status_online': {
        const b = reg.get('eero-account'), l = ((b && b.state && b.state.clients) || []).filter((c) => c.connected);
        if (!b) return { ok: false, reply: 'The router isn\'t connected to the hub.' };
        return { ok: true, reply: l.length ? l.length + ' online: ' + l.slice(0, 8).map((c) => c.name).join(', ') + (l.length > 8 ? ' and ' + (l.length - 8) + ' more' : '') + '.' : 'Nothing is online.' };
      }
      case 'mood': {
        const l = this._lit();
        if (!l.length) return { ok: false, reply: 'No lights are on. Which ones would you like?' };
        const steps = [];
        for (const d of l) {
          const b = Number(d.state.brightness) || 50;
          if (it.what === 'cosy' && has(d, 'color')) steps.push({ id: d.id, action: 'color', value: '#ffb46b' });
          if (has(d, 'brightness')) steps.push({ id: d.id, action: 'brightness', value: it.what === 'cosy' ? 30 : clamp(b + (it.what === 'brighter' ? 25 : -25), 1, 100) });
        }
        return this._result(await this._seq(steps), l.length, it.what === 'cosy' ? 'Nice and cosy.' : it.what === 'brighter' ? 'A bit brighter.' : 'A bit dimmer.');
      }
      case 'event_next': {
        const e = this._google().events.find((x) => new Date(x.allDay ? x.start + 'T23:59:00' : x.start) > new Date());
        return e ? this._do({ intent: 'event_when', event: e.id }, source) : { ok: true, reply: 'Nothing is coming up in the calendar.' };
      }
      // "Make the lamp red in 5 minutes"
      case 'later_do': {
        const x = it.inner, steps = this._plan(x);
        if (steps.some((st) => sensitiveReason(this._dev(st.deviceId), st.action, st.value))) return { ok: false, reply: 'I can\'t plan that one. Ask me when it\'s time.' };
        this.timers.addAction(it.seconds, it.label + (x.colourName ? ' ' + x.colourName : ''), { steps, said: it.label + (x.colourName ? ' ' + x.colourName : ' done') + '.' });
        return { ok: true, reply: 'Okay, ' + this._when(it) + '.' };
      }

      // ---- Calendar ----
      case 'calendar_list': {
        const g = this._google();
        const evs = g.events.filter((e) => {
          const day = e.allDay ? e.start : localDay(e.start);
          const endDay = e.allDay ? prevDay(e.end) : localDay(e.end || e.start);
          return day <= it.to && endDay >= it.from;
        });
        const label = it.label.replace(/^on /, 'On ').replace(/^./, (c) => c.toUpperCase());
        if (!evs.length) return { ok: true, page: it.page, reply: 'Nothing on ' + it.label.replace(/^on /, '') + '.' };
        const multi = it.from !== it.to;
        const parts = evs.slice(0, 8).map((e) => {
          const when = e.allDay ? '' : ' at ' + sayTime(new Date(e.start).toTimeString().slice(0, 5));
          const day = multi ? ' on ' + new Date((e.allDay ? e.start : localDay(e.start)) + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long' }) : '';
          return e.title + day + when;
        });
        return { ok: true, page: it.page, reply: label + ': ' + sayList(parts) + (evs.length > 8 ? ', and ' + (evs.length - 8) + ' more' : '') + '.' };
      }
      case 'calendar_add': {
        const g = this._google();
        const r = await g.addEvent({ title: it.title, date: it.date, start: it.start || undefined });
        return { ok: true, reply: 'Added ' + r.title + ' on ' + sayDate(it.date) + (it.start ? ' at ' + sayTime(it.start) : '') + '.' };
      }

      case 'unknown':
      default: {
        if (it.reason === 'timer_how_long') return { ok: false, reply: 'How long should the timer be? For example, "set a 5 minute timer".' };
        if (it.reason === 'list_name') return { ok: false, reply: 'What should I call it? Say, for example, "create a list called camping".' };
        if (it.reason === 'alarm_when') return { ok: false, reply: 'What time should I wake you?' };
        if (it.reason === 'reminder_when') return { ok: false, reply: 'When should I remind you? Say it again with the time.' };
        if (it.reason === 'reminder_what') return { ok: false, reply: 'What should I remind you about?' };
        if (it.reason === 'reminder_place') return { ok: false, reply: 'I can remind you at a time, but I can\'t tell when someone gets home. What time suits?' };
        if (it.reason === 'repeat_when') return { ok: false, reply: 'What time should that be? Say it again with the time.' };
        if (it.reason === 'repeat_what') return { ok: false, reply: 'I couldn\'t work out what to do at that time. Try "turn the lounge lights off every night at ten".' };
        if (it.reason === 'calendar_when') return { ok: false, reply: 'What day is that? Say it again with the day, and the time if there is one.' };
        if (it.reason === 'which_client') return { ok: false, reply: 'Which one? ' + sayList(it.options.slice(0, 5)) + '.' };
        if (it.reason === 'no_client') return { ok: false, reply: it.what ? 'I can\'t find ' + it.what + ' on the Wi-Fi.' : 'Which device?' };
        if (it.reason === 'which_group') return { ok: false, reply: 'Which group? ' + (it.options && it.options.length ? 'You have ' + sayList(it.options) + '.' : 'There are no internet groups yet.') };
        if (it.reason === 'no_colour') return { ok: false, reply: (it.plural ? 'The ' + it.label + " can't" : it.label + " can't") + ' change colour, only brightness.' };
        if (it.reason === 'climate_what') return { ok: false, reply: 'What should the ' + it.label + ' do? For example "' + it.label + ' to 21".' };
        if (it.reason === 'no_security') return { ok: false, reply: 'There\'s no security system connected.' };
        if (it.missing) return { ok: false, reply: 'Sorry, I couldn\'t find a ' + it.missing + (it.suggestion ? '. Did you mean ' + it.suggestion + '?' : '.') };
        if (it.suggestion) return { ok: false, reply: 'Sorry, I didn\'t catch that. Did you mean ' + it.suggestion + '?' };
        return { ok: false, reply: 'Sorry, I didn\'t understand "' + (it.heard || '') + '". Say "what can I say" for ideas.' };
      }
    }
  }

  // Steps for the same device in order, different devices side by side.
  async _seq(steps) {
    const by = new Map();
    for (const st of steps) { if (!by.has(st.id)) by.set(st.id, []); by.get(st.id).push(st); }
    const failed = [];
    await Promise.all(Array.from(by.values()).map(async (list) => {
      for (const st of list) {
        try { await this._guarded(st); } catch (e) {
          const d = this.registry.get(st.id);
          failed.push({ name: d ? d.name : st.id, error: e.message });
          break;
        }
      }
    }));
    return failed;
  }

  _findItem(items, want, openOnly) {
    const w = intents.normalise(want);
    const list = items.filter((x) => !openOnly || !x.done);
    return list.find((x) => intents.normalise(x.title) === w) ||
      list.find((x) => intents.normalise(x.title).replace(/s$/, '') === w.replace(/s$/, '')) ||
      list.find((x) => (' ' + intents.normalise(x.title) + ' ').indexOf(' ' + w + ' ') >= 0) || null;
  }
}

function localDay(iso) {
  const d = new Date(iso);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function prevDay(ymd) {
  const d = new Date(ymd + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

module.exports = { Voice, modelPath, MODEL_URL };
