'use strict';
// Music and video: "Hey Nova, play <song or artist>" plays it on Spotify and shows a now-playing
// card; "play <something> on YouTube" opens it in the YouTube tab.
//
// Spotify: the hub drives the Spotify app on the tablet through Spotify's Web API ("Spotify Connect"),
// so there is no browser audio hack to break. It needs Spotify Premium, the Spotify app installed and
// signed in on the tablet, and a free Spotify developer app (client ID only, no secret) for the login.
// YouTube: the tab plays YouTube's own embedded player. Searching needs no key.
//
// This file is self-contained: voice.js and assistant.js only call match()/handle() and tools().

const crypto = require('crypto');
const EventEmitter = require('events');
const { execFile } = require('child_process');
const net = require('./net');
const store = require('./store');

// Read when used, so tests can point them at a fake server.
const ACCOUNTS = () => process.env.HUB_SPOTIFY_ACCOUNTS || 'https://accounts.spotify.com';
const API = () => process.env.HUB_SPOTIFY_API || 'https://api.spotify.com/v1';
const YT_SEARCH = () => process.env.HUB_YOUTUBE_SEARCH || 'https://www.youtube.com/results';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing streaming user-read-email user-read-private playlist-read-private';
const POLL_PLAYING = 4000, POLL_IDLE = 20000;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const form = (o) => Object.keys(o).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(o[k])).join('&');
const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
// What a TV is called out loud: "[TV] Living Room" is "living room TV".
const tvName = (d) => { const n = String(d.name || 'TV').replace(/^\s*\[tv\]\s*/i, '').trim(); return /\b(?:tv|telly|television|stick|chromecast)\b/i.test(n) ? n : n + ' TV'; };
const nice = (t) => String(t).replace(/(^|\s)([a-z])(?=[a-z]{3}|[a-z]*$)/g, (x, a, b) => a + b.toUpperCase());
const plain = (msg) => { const e = new Error(msg); e.plain = true; return e; };

function settings() {
  const db = store.load();
  db.spotify = Object.assign({ clientId: '', refreshToken: null, account: '', deviceId: '' }, db.spotify || {});
  return db.spotify;
}

// What was said -> what to do. Returns null when it's not about music or video.
//   { kind: 'play', query, service: 'spotify'|'youtube'|null } or { kind: 'control', action, value? }
// "Spotify" at the end, in the many ways speech-to-text writes it ("spoti fi", "sporty fi", "sun spotify", or just "fi"). Lo-fi and hi-fi are music.
const SPOT = "(?:spot(?:ter|ted|a|if|i|ty)?|sport(?:y|if|i)?)(?: (?:a|if|of|i))?(?: ?(?:fi|fy|fie|phi|fire|fly|eye|i))";
const SPOT_END = new RegExp(' (?:(on|in|using|with|from|sun|son|an|and|one|to) )?(?:(?:the )?' + SPOT + '|(?<!\\b(?:lo|low|hi|high|sci|wi|semper) )(?:fi|fy|fie|phi))(?: app)?$');
function spotTail(s) {
  const bare = s.replace(/ (?:for me|please|now|thanks|thank you)$/, '').replace(/ (?:for me|please|now|thanks|thank you)$/, ''), m = SPOT_END.exec(bare);
  return m && !/^(?:open|show|close|exit|shut|stop|pause|resume|go to|switch to|launch|start)\b/.test(bare) && bare.slice(0, m.index).indexOf(' ') > 0 ? bare.slice(0, m.index) + ' on spotify' : s;
}
// Something to play is named but the word "play" went missing or was misheard ("lay Christmas carols on Spotify"). Not a light with "Christmas" in its name.
const NOT_PLAY = /\b(?:don'?t|not|never|stop|how|why|what|when|who|where|is|are|can i|remind|turn|switch|set|open|close|show|search|add|pause|skip|resume|volume|louder|quieter|lights?|playlist called|list)\b/;
function musicWithoutPlay(s) {
  const t = s.replace(/^(?:place|lay|pay|plays|played|playing|clay|plate|late|hey|a|to)\s+/, '');
  if (NOT_PLAY.test(t) || /\b(?:play|put on|listen to|queue up)\b/.test(t)) return null;
  const m = /^(.{2,60}) on (spotify|you ?tube)$/.exec(t) || /^((?:some )?(?:christmas|xmas) (?:carols?|songs?|music))$/.exec(t);
  return m ? 'play ' + m[1] + (m[2] ? ' on ' + m[2] : '') : null;
}
// "Jingle Bells" with the first word misheard or lost.
const BELLS = /^(?:(?:the|some|single|jingles?|jingo|jungle|gingle|ginger|jiggle|dingle|jangle|jing) )?bells?$/i;
// She named a song but left out words that were clearly said ("bells" for "play Jingle Bells on Spotify"): what was said wins.
function fullQuery(query, said) {
  const q = norm(query), m = match(said), w = m && m.kind === 'play' && !/ (?:and|then) /.test(m.query) ? norm(m.query) : '';
  return q && w.length > q.length && w.split(' ').length <= 8 && q.split(' ').every((x) => w.split(' ').includes(x)) ? m.query : query;
}
// Did anyone ask for something to be played? Two stray words from a chat in the room ("white hour") sound like a title to a voice, so
// without a word that asks for it, or talk of music just before (what she said: "what shall I play?"), nothing is searched for or opened.
const ASKED = /\b(?:play(?:s|ed|ing)?|lay|clay|plate|put|chuck|pop|stick|whack|throw|start|listen(?:ing)?|hear|watch|sing|queue|crank|music|songs?|tracks?|tunes?|albums?|playlists?|radio|podcasts?|videos?|movies?|spotify|you ?tube|netflix|disney|prime|carols?|christmas|xmas|bells?)\b/i;
const MUSIC_TALK = /\b(?:play(?:s|ed|ing)?|listen to|music|songs?|tracks?|albums?|playlists?|spotify|you ?tube|netflix)\b/i;
function askedToPlay(said, before) { return !String(said || '').trim() || ASKED.test(said) || !!match(said) || MUSIC_TALK.test(before || ''); }
function notAsked(said, query) {
  return 'Nothing was played: all that was heard was "' + String(said).trim().slice(0, 80) + '", and nobody asked for music. It was probably people talking to each other or the TV: then say nothing and call end_conversation. Only if it was clearly said to you, ask "Do you want me to play ' + query + '?"';
}
// "Christmas Carol Pop" was heard as "Christmas Air Pop" on the real tablet: what a carol sounds like, right after Christmas, is a carol.
function carols(s) { return s.replace(/\b(christmas|xmas)( )(?:air|heir|hair|care|carr?oll?e?|k?carl|karl|karr?oll?|karel|carr?el|coral|caro|kerol)('?s)?\b/gi, (all, x, gap, many) => x + gap + (x[0] === 'C' && /[A-Z]/.test(all.slice(x.length + 1, x.length + 2)) ? 'Carol' : 'carol') + (many ? 's' : '')); }
// Tidies what a voice wants to search for: "Christmas Fi" is "Christmas" with a bit of "Spotify" stuck to it.
function tidyQuery(q) {
  const s = String(q || '').trim(), t = spotTail('play ' + s.toLowerCase()), out = / on spotify$/.test(t) ? s.slice(0, t.length - 'play '.length - ' on spotify'.length).trim() : s;
  if (BELLS.test(out)) return 'Jingle Bells';
  return /^(?:christmas|xmas)$/i.test(out) ? 'Christmas songs' : carols(out);
}

// "play Stranger Things on Netflix (on the living room TV)", in either order. Null when no streaming app is named after the show.
const STREAM = 'net ?flix|disney ?plus|disney ?\\+|disney|(?:amazon )?prime video|amazon prime';
const ON_TV = '(?:on|to)\\s+(?:the\\s+|my\\s+|our\\s+)?((?:[a-z0-9\']+ ){0,3}(?:tv|telly|television|chrome ?cast))';
const SHOW = new RegExp('^(?:(?:i|we) (?:want to|wanna) |let\'s )?(?:play|put on|watch|start|start playing)\\s+(.+?)(?:\\s+' + ON_TV + ')?\\s+(?:on|from|in|using)\\s+(' + STREAM + ')(?:\\s+' + ON_TV + ')?(?:\\s+please)?$');
function onStreaming(s) {
  const m = SHOW.exec(s);
  if (!m) return null;
  const title = m[1].replace(/^(?:me |us |the (?:show|movie|film|series) |(?:a|an) (?:show|movie|film|series) called )/, '').trim(), app = require('./apps').appId(m[3].replace(/net flix/, 'netflix').replace(/^disney.*/, 'disney'));
  if (!app || /^(?:net ?flix)$/.test(title)) return null;
  const any = /^(?:it|that|this|something|anything|a (?:show|movie|film)|some ?thing (?:good|nice))$/.test(title);
  return { kind: 'app', app, title: any ? null : title, device: m[2] || m[4] || (any ? 'tv' : null) };
}

// Another song, or the one before, however it is asked for. "Play the next song" is not a song called "Next song" (31 December 2026).
const POLITE = '(?: (?:please|now|for me|on|on spotify|thanks?))*$';
const ONWARD = new RegExp('^(?:i want |i(?:\'d| would) like |let\'?s (?:have|hear) )?(?:(?:(?:play|put on|put|go(?: on)? to|skip(?: on| ahead)? to|skip|move (?:on )?to|jump to|change to|switch to|give me|on to) )?(?:(?:the|a) )?next (?:one|song|track|tune)|(?:skip|next)(?: (?:this|that|it|the))?(?: (?:one|song|track|tune))?|(?:change|switch) (?:the |this |that )?(?:song|track|tune|music)|(?:(?:play|put on|put|give me) )?(?:another|(?:a )?(?:different|new)) (?:one|song|track|tune)|(?:play|put on) something (?:else|different))' + POLITE);
const BACKWARD = new RegExp('^(?:(?:play|put on|put|go(?: back)? to|skip(?: back)? to|give me) )?(?:the )?(?:previous|last) (?:one|song|track|tune)' + POLITE + '|^(?:go|skip) back (?:a|one|to the) (?:song|track|tune)' + POLITE);

function match(text) {
  const raw = carols(String(text || '').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim())
    .replace(/^(hey |ok |okay )?(nova )?((please|can you|could you|would you|will you|i want you to|i'd like you to|just) )*/, '')
    .replace(/^(?:um|uh|er|so) /, '');
  const s = musicWithoutPlay(spotTail(raw)) || spotTail(raw);
  let m;
  const step = ONWARD.test(raw) ? 'next' : BACKWARD.test(raw) ? 'previous' : null;
  if (step) return { kind: 'control', action: step, bare: !/^(?:next|skip|previous) (?:song|track)\b/.test(raw) }; // (bare: only when music is on)
  const show = onStreaming(s); // "play Stranger Things on Netflix": a show for the TV, never a song
  if (show) return show;
  // Words left over in front ("... no over play carols on Spotify"): naming Spotify or YouTube at the end makes it clear enough.
  if ((m = /^.{1,40}? ((?:play|put on) .+ on (?:spotify|you ?tube)(?: please)?)$/.exec(s)) && !/^(?:play|put on|listen to|start playing|queue up|don'?t|stop|open|show|search)\b/.test(s) && !/\b(?:don'?t|not|never|stop|how|why|what|when|who|can i|remind)\b/.test(s.slice(0, s.length - m[1].length))) return match(m[1]);
  if ((m = /^(?:play|put on|listen to|start playing|queue up)\s+(.+)$/.exec(s))) {
    let q = m[1], service = null, device = null;
    // "... on the living room speaker": the last "on <something>" is a device unless it names Spotify or YouTube.
    const dm = /^(.*)\s+on\s+(?:the\s+|my\s+)?(.+?)(?:\s+please)?$/.exec(q);
    if (dm && !/^(spotify|you ?tube)$/.test(dm[2])) { q = dm[1]; device = dm[2]; }
    let sm = /^(.*?)\s+(?:on|in|using|with|from)\s+(?:the\s+)?(spotify|you ?tube)(?:\s+please)?$/.exec(q);
    if (sm) { q = sm[1]; service = sm[2].replace(' ', ''); }
    else if ((sm = /^(?:spotify|you ?tube)\s+(.+)$/.exec(q))) { service = /^spotify/.test(q) ? 'spotify' : 'youtube'; q = sm[1]; }
    q = q.replace(/^(?:me )?(?:some )?(?:the )?(?:song |track |artist |band |music by |songs by |something by )?/, '').trim();
    if (!q || /^(it|that|music|the music|something|a song|spotify|youtube)$/.test(q)) {
      if (q === 'spotify' || q === 'youtube') return { kind: 'open', service: q };
      return /^(it|that|music|the music)$/.test(q) ? { kind: 'control', action: 'resume' } : null;
    }
    if (BELLS.test(q)) q = 'jingle bells';
    if (service) q = q.replace(/^(?:christmas|xmas)$/, 'christmas songs'); // on its own it may be a scene's name
    if (!service && require('./apps').appId(q) && q !== 'spotify' && q !== 'youtube') return { kind: 'app', app: q, device };
    return { kind: 'play', query: q, service, device };
  }
  if ((m = /^(?:open|launch|start|put on|turn on|go to)\s+(netflix|disney ?plus|disney\+|prime video|amazon prime(?: video)?)(?:\s+on\s+(?:the\s+|my\s+)?(.+?))?(?:\s+please)?$/.exec(s))) return { kind: 'app', app: m[1], device: m[2] || null };
  if (/^(?:close|exit|shut)\s+(?:the\s+|down\s+)?(?:spotify|you ?tube|netflix|google|(?:google )?maps|met ?service|app|window)$/.test(s)) return { kind: 'close' };
  if ((m = /^(?:open|show|go to|switch to)\s+(?:the\s+)?(spotify|you ?tube|music)$/.exec(s))) return { kind: 'open', service: m[1] === 'music' ? 'spotify' : m[1].replace(' ', '') };
  if ((m = /^(?:turn off|stop|close)\s+(?:the\s+)?you ?tube$/.exec(s))) return { kind: 'control', action: 'youtube-stop' };
  // Bare controls only count when music is on (the caller checks); "pause the speaker" etc. stay with the devices.
  if ((m = /^(pause|resume|stop|next|skip|previous|go back|back|louder|quieter|softer|turn it up|turn it down|turn up|turn down)(?: the)?(?: music| song| track| spotify| playing)?(?: please)?$/.exec(s))) {
    const a = { pause: 'pause', stop: 'pause', resume: 'resume', next: 'next', skip: 'next', previous: 'previous', 'go back': 'previous', back: 'previous',
      louder: 'louder', 'turn it up': 'louder', 'turn up': 'louder', quieter: 'quieter', softer: 'quieter', 'turn it down': 'quieter', 'turn down': 'quieter' }[m[1]];
    return { kind: 'control', action: a, bare: !/music|song|track|spotify|playing/.test(s) };
  }
  if (/^(?:what'?s|what is) (?:this song|playing|this track|this)$/.test(s) || /^what song is this$/.test(s)) return { kind: 'control', action: 'whats-playing' };
  return null;
}

class Media extends EventEmitter {
  constructor(port) {
    super();
    this.port = port;
    this.pending = new Map(); // oauth state -> { verifier, at }
    this.access = null;
    this.now = null; // Spotify now-playing
    this.error = null;
    this.devices = [];
    this.player = null; // Spotify's id for the player inside the hub's own page on the tablet (public/media.js)
    this.windows = false; // the tablet shows the hub in the Home app, which can open the real sites in a window on top
    this.youtube = { current: null, results: [], query: '', error: null };
    this.pollTimer = null;
    this.lastAsk = 0;
  }

  start() { this._schedule(2000); }
  stop() { clearTimeout(this.pollTimer); }
  redirectUri() { return 'http://127.0.0.1:' + this.port + '/oauth/spotify'; }
  // Signed in with permission to play inside the hub (sign-ins from before that need doing once more).
  canPlay() { const s = settings(); return !!s.refreshToken && /streaming/.test(s.scope || ''); }
  signedIn() { return !!settings().refreshToken; }

  view() {
    const s = settings();
    return {
      spotify: { configured: !!s.clientId, signedIn: !!s.refreshToken, account: s.account || '', error: this.error, now: this.now, devices: this.devices, canPlay: this.canPlay(), here: !!this.player, redirect: this.redirectUri() },
      youtube: this.youtube,
    };
  }
  _changed() { this.emit('change', this.view()); }

  configure(body) {
    const s = settings();
    if (typeof body.clientId === 'string') { s.clientId = body.clientId.trim().slice(0, 64); if (!s.clientId) s.refreshToken = null; }
    store.save();
    this._changed();
    return this.view();
  }

  // ---- Spotify sign-in (PKCE, loopback redirect, no client secret) ----
  authUrl() {
    const s = settings();
    if (!s.clientId) throw plain('Paste the Spotify client ID first.');
    const state = b64url(crypto.randomBytes(16)), verifier = b64url(crypto.randomBytes(32));
    for (const [k, p] of this.pending) if (Date.now() - p.at > 15 * 60000) this.pending.delete(k);
    this.pending.set(state, { verifier, at: Date.now() });
    return ACCOUNTS() + '/authorize?' + form({
      client_id: s.clientId, response_type: 'code', redirect_uri: this.redirectUri(), scope: SCOPES, state,
      code_challenge_method: 'S256', code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
    });
  }

  async finishSignIn(code, state) {
    const p = this.pending.get(state);
    this.pending.delete(state);
    if (!p || Date.now() - p.at > 15 * 60000) throw plain('That sign-in link has expired. Start again from Settings.');
    const t = await this._token({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri(), code_verifier: p.verifier });
    const s = settings();
    s.refreshToken = t.refresh_token; s.scope = t.scope || SCOPES;
    this.access = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
    try { const me = await this._api('GET', '/me'); s.account = me.display_name || me.id || ''; } catch (e) {}
    store.save();
    this.error = null;
    this._changed();
    this._schedule(500);
  }

  signOut() {
    const s = settings();
    s.refreshToken = null; s.account = ''; s.deviceId = ''; s.chosen = '';
    this.player = null; this.access = null; this.now = null; this.devices = [];
    store.save();
    this._changed();
  }

  async _token(params) {
    const r = await net.request('POST', ACCOUNTS() + '/api/token', {
      body: form(Object.assign({ client_id: settings().clientId }, params)),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000,
    });
    let j = null; try { j = JSON.parse(r.body); } catch (e) {}
    if (r.status !== 200 || !j) {
      if (j && j.error === 'invalid_grant' && params.grant_type === 'refresh_token') { settings().refreshToken = null; store.save(); throw plain('Spotify signed the hub out. Sign in again in Settings, Music.'); }
      throw plain('Spotify login failed: ' + ((j && (j.error_description || j.error)) || 'HTTP ' + r.status));
    }
    return j;
  }

  async _bearer() {
    const s = settings();
    if (!s.refreshToken) throw plain('Spotify isn\'t connected yet. Set it up in Settings, Music.');
    if (!this.access || Date.now() > this.access.until) {
      // One at a time: Spotify swaps the lasting key at each renewal, so a second one asked for with the old key would sign the hub out.
      if (!this._renewing) {
        this._renewing = this._token({ grant_type: 'refresh_token', refresh_token: s.refreshToken }).then((t) => {
          if (t.refresh_token) { settings().refreshToken = t.refresh_token; store.save(); }
          this.access = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
        }).finally(() => { this._renewing = null; });
      }
      await this._renewing;
    }
    if (!this.access) throw plain('Spotify isn\'t connected yet. Set it up in Settings, Music.');
    return this.access.token;
  }

  // Returns parsed JSON ({} for empty answers). Throws errors with .status.
  async _api(method, path, body) {
    const token = await this._bearer();
    const r = await net.request(method, API() + path, {
      body: body === undefined ? undefined : JSON.stringify(body), timeout: 10000,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    });
    if (r.status === 429) throw plain('Spotify says to slow down. Try again in a few seconds.');
    if (r.status >= 200 && r.status < 300) { try { return r.body ? JSON.parse(r.body) : {}; } catch (e) { return {}; } }
    let j = {}; try { j = JSON.parse(r.body); } catch (e) {}
    const reason = j.error && j.error.reason;
    const e = new Error((j.error && j.error.message) || 'Spotify said ' + r.status);
    e.status = r.status; e.reason = reason;
    throw e;
  }

  // ---- Now playing ----
  _schedule(ms) {
    clearTimeout(this.pollTimer);
    if (!this.signedIn()) return;
    this.pollTimer = setTimeout(() => this.refresh().catch(() => null), ms);
    if (this.pollTimer.unref) this.pollTimer.unref();
  }

  async refresh() {
    if (!this.signedIn()) return;
    if (Date.now() < this.leaveTill) return this._schedule(this.leaveTill - Date.now());
    try {
      const r = await net.request('GET', API() + '/me/player', { timeout: 10000, headers: { Authorization: 'Bearer ' + await this._bearer() } });
      // Too busy, or a hiccup at Spotify's end: that says nothing about the music, so the card stays as it is and it's asked again a little later.
      if (r.status === 401) this.access = null;
      if (r.status >= 400) {
        const ms = r.status === 429 ? Math.min(120, Math.max(10, Number(r.headers['retry-after']) || 10)) * 1000 : 6000;
        this.leaveTill = Date.now() + ms; // also for the pages that ask
        return this._schedule(ms);
      }
      let next = null;
      if (r.status === 200 && r.body) {
        const j = JSON.parse(r.body), it = j.item;
        if (it) {
          const imgs = (it.album && it.album.images) || (it.images) || [];
          next = {
            title: it.name, artist: (it.artists || []).map((a) => a.name).join(', ') || (it.show && it.show.name) || '', album: it.album ? it.album.name : '',
            art: (imgs.find((i) => i.width && i.width <= 400) || imgs[0] || {}).url || '', uri: it.uri, playing: !!j.is_playing,
            progress: j.progress_ms || 0, duration: it.duration_ms || 0, at: Date.now(),
            device: j.device ? j.device.name : '', volume: j.device ? j.device.volume_percent : null,
          };
        }
      }
      this.error = null;
      const same = JSON.stringify(Object.assign({}, this.now, { progress: 0, at: 0 })) === JSON.stringify(Object.assign({}, next, { progress: 0, at: 0 }));
      this.now = next;
      if (!same || (next && next.playing)) this._changed();
    } catch (e) {
      if (this.error !== e.message) { this.error = e.message; this._changed(); }
    }
    this._schedule(this.now && this.now.playing ? POLL_PLAYING : POLL_IDLE);
  }

  async _devices() {
    const j = await this._api('GET', '/me/player/devices');
    this.devices = (j.devices || []).map((d) => ({ id: d.id, name: d.name, type: d.type, active: d.is_active }));
    return j.devices || [];
  }

  // Start the Spotify app on this tablet (Termux can start apps), then wait for it to show up as a Connect device.
  async _wakeApp() {
    await new Promise((ok) => execFile('am', ['start', '-a', 'android.intent.action.VIEW', '-d', 'spotify:'], { timeout: 5000 }, () => ok()));
    for (let i = 0; i < 8; i++) {
      await new Promise((ok) => setTimeout(ok, 1500));
      const list = await this._devices();
      if (list.length) return list;
    }
    return [];
  }

  async _pickDevice(want) {
    // The hub's own player: ready at once and works while the tablet is pinned. A speaker picked under "Play on" comes first while it's there.
    const own = this.player && { id: this.player, name: 'this tablet' }, pick = settings().chosen;
    if (own && (want ? /^(this tablet|the tablet|tablet|here|this device)$/.test(norm(want)) : !pick)) return own;
    let list = await this._devices();
    if (want) {
      const w = norm(want);
      if (/^(this tablet|the tablet|tablet|here|this device)$/.test(w)) { const t = list.find((d) => /smartphone|tablet/i.test(d.type)); if (t) return t; }
      const hit = list.find((d) => norm(d.name) === w) || list.find((d) => norm(d.name).indexOf(w) >= 0 || w.indexOf(norm(d.name)) >= 0);
      if (hit) return hit;
      const seen = list.map((d) => d.name).join(', ');
      throw plain('I can\'t see a Spotify speaker called ' + want + (seen ? '. I can see ' + seen + '.' : '. Open Spotify on it once so it shows up.'));
    }
    if (own) return list.find((d) => d.id === pick) || own;
    if (!list.length) list = await this._wakeApp();
    if (!list.length) throw plain('I can\'t find Spotify on this tablet. Open the Spotify app once and make sure it\'s signed in.');
    const s = settings();
    const mine = list.find((d) => d.id === s.deviceId);
    const active = list.find((d) => d.is_active);
    const local = list.find((d) => /smartphone|tablet/i.test(d.type));
    return mine || active || local || list[0];
  }

  // ---- Playing ----
  async _find(query) {
    const q = norm(query);
    const wantPlaylist = /\b(playlist|mix)\b/.test(q);
    const wantAlbum = /\balbum\b/.test(q);
    const clean = query.replace(/\b(playlist|album)\b/ig, '').trim() || query;
    const byM = /^(.+?)\s+by\s+(.+)$/i.exec(clean);
    const term = byM ? 'track:' + byM[1] + ' artist:' + byM[2] : clean;
    const types = wantPlaylist ? 'playlist' : wantAlbum ? 'album' : 'track,artist,playlist';
    const j = await this._api('GET', '/search?' + form({ q: term, type: types, limit: 5 }));
    const tracks = (j.tracks && j.tracks.items) || [], artists = (j.artists && j.artists.items) || [], lists = ((j.playlists && j.playlists.items) || []).filter(Boolean), albums = (j.albums && j.albums.items) || [];
    if (wantPlaylist && lists[0]) return { context: lists[0].uri, said: lists[0].name };
    if (wantAlbum && albums[0]) return { context: albums[0].uri, said: albums[0].name + ' by ' + (albums[0].artists[0] || {}).name };
    // "play Taylor Swift" -> the artist's top tracks; "play Shake It Off" -> that track.
    const artist = artists.find((a) => norm(a.name) === norm(clean)) || null;
    if (artist) return { context: artist.uri, said: artist.name };
    // "Christmas carols", "dinner music", "80s hits" is a kind of music, not one song: a playlist keeps going.
    if (!byM && lists[0] && !tracks.some((t) => norm(t.name) === norm(clean)) && /\b(carols?|music|songs|hits|tunes|classics|christmas|xmas|jazz|classical|lullabies|\d0s)\b/.test(q)) return { context: lists[0].uri, said: lists[0].name };
    if (tracks[0]) return { uris: [tracks[0].uri], said: tracks[0].name + ' by ' + tracks[0].artists[0].name };
    if (artists[0]) return { context: artists[0].uri, said: artists[0].name };
    if (lists[0]) return { context: lists[0].uri, said: lists[0].name };
    if (byM) return this._find(byM[1]);
    return null;
  }

  async playSpotify(query, deviceName) {
    const hit = await this._find(query);
    if (!hit) throw plain('I couldn\'t find "' + query + '" on Spotify.');
    return this._start(hit.uris ? { uris: hit.uris } : { context_uri: hit.context }, hit.said, deviceName);
  }

  async _start(body, said, deviceName) {
    const dev = await this._pickDevice(deviceName);
    const send = () => this._api('PUT', '/me/player/play?device_id=' + encodeURIComponent(dev.id), body);
    try { await send(); } catch (e) {
      if (e.status === 404) { // the device is asleep: wake it with a transfer, then try again
        await this._api('PUT', '/me/player', { device_ids: [dev.id], play: false }).catch(() => null);
        await new Promise((ok) => setTimeout(ok, 1200));
        try { await send(); } catch (e2) { throw this._friendly(e2); }
      } else throw this._friendly(e);
    }
    if (!deviceName) { settings().deviceId = dev.id; store.save(); }
    this.youtube.current = null;
    this.lastAsk = Date.now();
    this._schedule(1200);
    return { said, device: dev.name };
  }

  _friendly(e) {
    if (e.reason === 'PREMIUM_REQUIRED' || (e.status === 403 && /premium/i.test(e.message))) return plain('Spotify needs a Premium account to be controlled from the hub.');
    if (e.status === 404) return plain('Spotify isn\'t awake on this tablet. Open the Spotify app once, then ask again.');
    if (e.status === 401 || e.status === 403) return plain('Spotify wants you to sign in again: Settings, Music.');
    return e;
  }

  // Music in the Spotify app on the tablet itself, which the page there told about: { playing, title, artist, at }. Works without signing in to Spotify.
  _onTablet() { const t = this.tablet; return t && Date.now() - t.at < (t.playing ? 3 : 30) * 60000 && !(this.now && this.now.playing) ? t : null; }

  async control(action) {
    const here = this._onTablet();
    if (here && action === 'whats-playing') return !here.playing ? 'The music is paused.' : here.artist ? 'This is ' + here.title + ' by ' + here.artist + '.' : 'Music is playing on the tablet, but it doesn\'t say which song.';
    if (here && /^(pause|resume|next|previous|louder|quieter)$/.test(action)) {
      this.emit('key', action); if (action === 'pause' || action === 'resume') Object.assign(here, { playing: action === 'resume', at: Date.now() });
      return { pause: 'Paused.', resume: 'Playing.', next: 'Skipping.', previous: 'Going back.', louder: 'Turned up.', quieter: 'Turned down.' }[action];
    }
    if (action === 'youtube-stop') { this.youtube.current = null; this._changed(); return 'YouTube stopped.'; }
    if (action === 'whats-playing') {
      await this.refresh();
      return this.now && this.now.playing ? 'This is ' + this.now.title + ' by ' + this.now.artist + '.' : 'Nothing is playing right now.';
    }
    if (!this.signedIn()) throw plain('Spotify isn\'t connected yet. Set it up in Settings, Music.');
    try {
      if (action === 'pause') await this._api('PUT', '/me/player/pause');
      else if (action === 'resume') await this._api('PUT', '/me/player/play');
      else if (action === 'next') await this._api('POST', '/me/player/next');
      else if (action === 'previous') await this._api('POST', '/me/player/previous');
      else if (action === 'louder' || action === 'quieter') {
        if (!this.now) await this.refresh();
        const cur = this.now && this.now.volume != null ? this.now.volume : 50;
        await this._api('PUT', '/me/player/volume?volume_percent=' + Math.max(0, Math.min(100, cur + (action === 'louder' ? 15 : -15))));
      } else throw plain('I don\'t know how to do that with music.');
    } catch (e) { throw this._friendly(e); }
    this.lastAsk = Date.now();
    this._schedule(700);
    return { pause: 'Paused.', resume: 'Playing.', next: 'Skipping.', previous: 'Going back.', louder: 'Turned up.', quieter: 'Turned down.' }[action];
  }

  // Move what's playing (or the next song) to another Spotify device, and keep using it.
  async setDevice(id) {
    const list = await this._devices();
    const d = list.find((x) => x.id === id);
    if (!d) throw plain('That speaker isn\'t available any more.');
    try { await this._api('PUT', '/me/player', { device_ids: [id], play: !!(this.now && this.now.playing) }); } catch (e) { throw this._friendly(e); }
    settings().deviceId = id; settings().chosen = id === this.player ? '' : id; store.save();
    this._schedule(1000);
    return d.name;
  }

  // The page on the tablet says its player is ready (or gone: no id).
  setPlayer(id) {
    this.player = /^[\w-]{10,80}$/.test(String(id || '')) ? String(id) : null;
    this._changed();
  }
  async library() {
    const j = await this._api('GET', '/me/playlists?limit=30');
    return ((j.items || []).filter(Boolean)).map((p) => ({ uri: p.uri, title: p.name, sub: 'Playlist', art: ((p.images || [])[0] || {}).url || '' }));
  }
  async find(query) {
    const q = String(query || '').trim().slice(0, 120);
    if (!q) throw plain('What should I look for?');
    const j = await this._api('GET', '/search?' + form({ q, type: 'track,artist,playlist', limit: 8 }));
    const of = (k) => ((j[k] && j[k].items) || []).filter(Boolean), art = (i) => ((i || [])[0] || {}).url || '';
    return of('artists').slice(0, 2).map((a) => ({ uri: a.uri, title: a.name, sub: 'Artist', art: art(a.images) }))
      .concat(of('playlists').slice(0, 4).map((p) => ({ uri: p.uri, title: p.name, sub: 'Playlist', art: art(p.images) })))
      .concat(of('tracks').map((t) => ({ uri: t.uri, title: t.name, sub: (t.artists || []).map((a) => a.name).join(', '), art: art(t.album && t.album.images) })));
  }
  playUri(uri) {
    if (!/^spotify:(track|playlist|artist|album):\w+$/.test(String(uri))) throw plain('That can\'t be played.');
    return this._start(/^spotify:track:/.test(uri) ? { uris: [uri] } : { context_uri: uri }, '');
  }

  // ---- YouTube ----
  async searchYoutube(query) {
    query = String(query || '').trim().slice(0, 120);
    if (!query) throw plain('What should I search YouTube for?');
    const r = await net.request('GET', YT_SEARCH() + '?' + form({ search_query: query, hl: 'en' }), {
      // As a computer: a phone or tablet is sent on to m.youtube.com, whose page is written differently.
      timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 'Accept-Language': 'en', 'Accept-Encoding': 'gzip', Cookie: 'SOCS=CAI' },
    });
    if (r.status !== 200) throw plain('YouTube didn\'t answer (' + r.status + ').');
    const m = /var ytInitialData = (\{.+?\});<\/script>/s.exec(r.body);
    if (!m) throw plain('I couldn\'t read YouTube\'s search results.');
    const out = [];
    const walk = (o) => {
      if (!o || typeof o !== 'object' || out.length >= 12) return;
      if (o.videoRenderer && o.videoRenderer.videoId) {
        const v = o.videoRenderer;
        out.push({
          id: v.videoId, title: ((v.title && v.title.runs) || []).map((x) => x.text).join(''),
          channel: ((v.ownerText && v.ownerText.runs) || [{}])[0].text || '', length: (v.lengthText && v.lengthText.simpleText) || (v.badges ? 'live' : ''),
          thumb: 'https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg',
        });
        return;
      }
      for (const k of Object.keys(o)) walk(o[k]);
    };
    walk(JSON.parse(m[1]));
    return out;
  }

  async playYoutube(query) {
    const results = await this.searchYoutube(query);
    this.youtube.query = query; this.youtube.results = results; this.youtube.error = null;
    if (!results.length) { this._changed(); throw plain('I couldn\'t find "' + query + '" on YouTube.'); }
    if (this.now && this.now.playing) this.control('pause').catch(() => null);
    this.youtube.current = Object.assign({ at: Date.now() }, results[0]);
    this._changed();
    return results[0];
  }

  setYoutube(id) {
    const v = this.youtube.results.find((x) => x.id === id) || (/^[\w-]{11}$/.test(id) ? { id, title: '', channel: '', thumb: '' } : null);
    if (!v) throw plain('That video isn\'t in the list.');
    this.youtube.current = Object.assign({ at: Date.now() }, v);
    this._changed();
  }

  // ---- Voice / Claude entry points ----
  // Returns { reply, show } or null when it isn't a music/video request.
  async handle(text, opts = {}) {
    const m = typeof text === 'string' ? match(text) : text;
    if (!m) return null;
    const r = await this._handle(m, opts);
    if (r && r.show) this.emit('show', r.show, r.url ? { url: r.url, play: !!r.play } : undefined);
    return r;
  }

  async _handle(m, opts) {
    if (m.kind === 'control') {
      // "pause" / "next" alone belong to the speakers unless music from the hub is on.
      const here = this._onTablet();
      if (m.bare && !here && !(this.now && (this.now.playing || Date.now() - this.lastAsk < 30 * 60000))) return null;
      if (m.action !== 'youtube-stop' && m.action !== 'whats-playing' && !here && !this.signedIn()) return null;
      return { reply: await this.control(m.action) };
    }
    if (m.kind === 'close') return this.windows ? { reply: 'Closed.', show: 'close' } : null;
    if (m.kind === 'app' && m.title) return this._show(m);
    if (m.kind === 'app' && !m.device && this.windows && /^(netflix|spotify|youtube)$/.test(m.app)) return { reply: 'Opening ' + require('./apps').APPS[m.app].name + '.', show: m.app };
    if (m.kind === 'app') {
      const id = require('./apps').appId(m.app);
      if (!id) return null;
      const a = require('./apps').APPS[id];
      if (m.device) {
        const w = norm(m.device);
        const tvs = this._appTvs(), names = (d) => [norm(d.name), norm(tvName(d)), d.room ? norm(d.room + ' tv') : ''].filter(Boolean);
        const sticks = /fire ?(tv|stick)|firestick|amazon/.test(w);
        let tv = tvs.find((d) => names(d).indexOf(w) >= 0) || tvs.find((d) => names(d).some((n) => n.indexOf(w) >= 0 || w.indexOf(n) >= 0));
        if (!tv && sticks) tv = tvs.find((d) => d.adapter === 'firetv');
        if (!tv && /^(tv|telly|television)$/.test(w)) {
          // plain "the TV": the real TV beats a stick plugged into it; if still unclear, ask
          const real = tvs.filter((d) => d.adapter !== 'firetv');
          const pool = real.length ? real : tvs;
          if (pool.length === 1) tv = pool[0];
          else if (pool.length > 1) throw plain('Which TV? ' + pool.map((d) => d.name).join(' or ') + '.');
        }
        if (!tv) throw plain('I can\'t find a TV called ' + m.device + ' that I can open apps on.');
        return { reply: await this._openOn(tv, id) };
      }
      const how = await require('./apps').launch(id);
      return { reply: how === 'store' ? a.name + ' isn\'t on this tablet yet, so I\'ve opened its page in the Play Store. Tap Install.' : 'Opening ' + a.name + '.' };
    }
    if (m.kind === 'open' && m.service === 'spotify' && !this.player && !this.windows) {
      try { await require('./apps').launch('spotify'); return { reply: 'Opening Spotify.' }; } catch (e) { /* pinned or not there: the hub's own music page */ }
    }
    if (m.kind === 'open') return { reply: m.service === 'youtube' ? 'Here\'s YouTube.' : 'Here\'s Spotify.', show: m.service === 'youtube' ? 'youtube' : 'music' };
    // "play X": YouTube when asked for, otherwise Spotify (or YouTube if Spotify isn't set up and the caller allows a fallback)
    if (m.service !== 'youtube') {
      const r = await this._onSpotify(m, opts);
      if (r) return r;
    }
    if (m.device) throw plain('I can\'t send YouTube to ' + m.device + ' from here. Use the cast button in the YouTube app.');
    if (this.windows) { // YouTube itself, on that video
      const l = await this.searchYoutube(m.query);
      if (!l.length) throw plain('I couldn\'t find "' + m.query + '" on YouTube.');
      return { reply: 'Playing ' + l[0].title + ' on YouTube.', show: 'youtube', url: 'https://m.youtube.com/watch?v=' + l[0].id };
    }
    const v = await this.playYoutube(m.query);
    return { reply: 'Playing ' + v.title + ' on YouTube.', show: 'youtube' };
  }

  _appTvs() { return (this.registry ? this.registry.list() : []).filter((d) => d.kind === 'tv' && !d.hidden && (d.caps || []).indexOf('apps') >= 0); }

  // Opens an app on a TV. One that is off takes a while to start, so that carries on by itself and is only heard of again if it fails.
  async _openOn(tv, id, title) {
    const a = require('./apps').APPS[id], where = tvName(tv), pick = title ? ' Then pick ' + title + ' with your remote.' : '';
    const go = this.registry.action(tv.id, 'app', id);
    if (tv.state && tv.state.on === false) {
      go.catch((e) => { console.warn('[media] ' + tv.name + ': ' + e.message); if (this.say) this.say('I couldn\'t open ' + a.name + ' on the ' + where + '. ' + e.message); });
      return 'Turning on the ' + where + ' and opening ' + a.name + '.' + pick;
    }
    await go;
    return 'Opening ' + a.name + ' on the ' + where + '.' + pick;
  }

  // A show on Netflix or Disney+. A Chromecast without a remote only starts one when Google asks it to, and Google only does that when it is
  // asked out loud. So if there is a Google Home speaker within earshot (Settings → Nova says so), the wall tablet asks it. Otherwise the TV opens the app itself.
  async _show(m) {
    const list = this.registry ? this.registry.list() : [], all = list.filter((d) => d.online !== false), words = norm(m.device).split(' ').filter((x) => x && !/^(tv|telly|television|chromecast|chrome|cast)$/.test(x));
    const named = (d) => { const n = ' ' + norm(d.name + ' ' + (d.room || '')) + ' '; return words.every((x) => n.includes(' ' + x + ' ')); };
    const title = nice(m.title), a = require('./apps').APPS[m.app];
    const cast = all.filter((d) => d.adapter === 'chromecast' && d.kind === 'tv' && named(d));
    const ears = list.some((d) => d.adapter === 'chromecast' && /^google (?:home|nest)|^nest\b/i.test((d.info || {}).model || ''));
    if (/^(netflix|disney)$/.test(m.app) && ears && cast.length && this.askAloud && (store.load().voice || {}).askGoogle === true) {
      const tv = cast.find((d) => /living|lounge/i.test(d.name + ' ' + (d.room || ''))) || cast[0], where = tvName(tv);
      const known = tvName({ name: tv.defaultName || tv.name }); // as Google knows it, whatever it's called here
      if (this.askAloud('Hey Google, play ' + title + ' on ' + a.name + ' on ' + known + '.')) {
        this._watchFor(tv, a, where);
        return { reply: 'I\'ll ask Google.', aloud: true };
      }
    }
    const real = this._appTvs().filter(named), tvs = real.filter((d) => d.adapter !== 'firetv' && !/odyssey|monitor/i.test(d.name + ' ' + ((d.info || {}).model || '')));
    const pool = tvs.length ? tvs : real, tv = pool.length > 1 ? pool.find((d) => /living|lounge/i.test(d.name + ' ' + (d.room || ''))) : pool[0];
    if (pool.length > 1 && !tv) throw plain('Which TV? ' + pool.map(tvName).join(' or ') + '.');
    if (!tv) throw plain('I can\'t find a TV that I can open ' + a.name + ' on.');
    return { reply: await this._openOn(tv, m.app, title) };
  }

  // Did Google do it? Looked at for a while; if the app never comes up, she says what to try.
  _watchFor(tv, app, where) {
    const every = Number(process.env.HUB_ASK_CHECK_MS || 6000), re = new RegExp(app.name.replace(/\W/g, '.'), 'i');
    clearTimeout(this._watchT);
    let left = 8;
    const look = async () => {
      try { await this.registry.refresh(tv, true); } catch (e) { /* asleep, or busy starting */ }
      if (re.test((tv.state || {}).app || (tv.state || {}).nowPlaying || '')) return console.log('[media] ' + app.name + ' is on the ' + where);
      if (--left > 0) { this._watchT = setTimeout(look, every); if (this._watchT.unref) this._watchT.unref(); return; }
      if (this.say) this.say('It doesn\'t look like Google started it. Is the Google Home close enough to hear me? You can also say, open ' + app.name + ' on the ' + where + '.');
    };
    this._watchT = setTimeout(look, every); if (this._watchT.unref) this._watchT.unref();
  }

  // Plays it and brings the Spotify app up on the tablet. Signed in on the hub, the hub picks the music itself; otherwise, or if that
  // doesn't work, the Spotify app is asked to find and play it. null: no Spotify here, so YouTube may do it.
  async _onSpotify(m, opts) {
    const apps = require('./apps');
    let err = null;
    if (this.signedIn() || m.device) {
      try {
        const r = await this.playSpotify(m.query, m.device);
        if (m.device) return { reply: 'Playing ' + r.said + ' on ' + r.device + '.', show: 'music' };
        if (this.player) return { reply: 'Playing ' + r.said + ' on Spotify.', show: 'music' };
        const open = await apps.launch('spotify').then((how) => how === 'app', () => false);
        return { reply: 'Playing ' + r.said + ' on Spotify.', show: open ? undefined : 'music' };
      } catch (e) { err = e; if (m.device) throw e; }
    }
    if (this.windows) return { reply: 'Opening Spotify for ' + m.query + '.', show: 'spotify', url: 'https://open.spotify.com/search/' + encodeURIComponent(m.query), play: true };
    try { await apps.playSearch(m.query); if (err) console.warn('[media] asked the Spotify app instead: ' + err.message); return { reply: 'Opening Spotify for ' + m.query + '.' }; } catch (e) {
      if (e.pinned) throw plain(e.message);
      if (err) throw err;
      if (!m.service && opts.fallback !== false) return null;
      throw plain(/isn't installed/.test(e.message) ? 'Spotify isn\'t installed on this tablet.' : 'Spotify isn\'t connected yet. Set it up in Settings, Music.');
    }
  }

  // Tools for the Claude assistant (core/assistant.js adds these to its list).
  tools() {
    return [{
      name: 'play_media',
      description: 'Play music on Spotify, or a video on YouTube, on this tablet. "Play Shake It Off" / "play some Taylor Swift" / "play my chill playlist" → service spotify. "Show me a video of…" or when YouTube is named → service youtube. A show or film on Netflix, Disney+ or Prime Video ("play Stranger Things on Netflix") → that service, with the show as query: it starts on the TV. Also pause, resume, next, previous, louder, quieter, and "what\'s playing".',
      input_schema: {
        type: 'object',
        properties: {
          service: { type: 'string', enum: ['spotify', 'youtube', 'netflix', 'disney', 'prime'] },
          query: { type: 'string', description: 'Song, artist, album, playlist or video to find: every word of the name as it was said ("Jingle Bells", never just "bells"), without the name of the app ("Spotify" may sound like "spoti fi"). After Christmas, what sounds like "air" or "care" is "carol". Leave out for the controls.' },
          device: { type: 'string', description: 'Speaker or TV name when asked to play somewhere else, e.g. "living room TV". Leave out for the tablet.' },
          control: { type: 'string', enum: ['pause', 'resume', 'next', 'previous', 'louder', 'quieter', 'whats-playing', 'youtube-stop'] },
        },
      },
    }];
  }

  async runTool(name, input) {
    if (name !== 'play_media') throw new Error('Unknown tool ' + name);
    if (!input.control && /^(netflix|disney|prime)$/.test(input.service || '')) {
      const r = await this.handle({ kind: 'app', app: input.service, title: String(input.query || '').trim().slice(0, 120) || null, device: input.device || (input.query ? null : 'TV') }, { fallback: false });
      return { done: r.reply, show: r.show, aloud: r.aloud, say_only: r.reply };
    }
    const step = !input.control && input.query && !/^you/.test(input.service || '') ? match('play ' + input.query) : null; // the live voice looks for "next song" now and then
    const m = input.control ? { kind: 'control', action: input.control } : step && step.kind === 'control' && /^(?:next|previous)$/.test(step.action) ? { kind: 'control', action: step.action } : { kind: 'play', query: input.service === 'youtube' ? String(input.query || '').trim() : tidyQuery(input.query), service: input.service || null, device: input.device || null };
    if (m.kind === 'play' && !m.query) throw new Error('Say what to play');
    const r = await this.handle(m, { fallback: false });
    if (!r) throw new Error('No music is playing on this tablet. If it plays on a speaker or TV, use control_device for that one.');
    return { done: r.reply, show: r.show };
  }

  // ---- HTTP (called from server.js; returns true when it handled the request) ----
  async http(req, res, u, p, readBody, send) {
    if (p === '/oauth/spotify' && req.method === 'GET') {
      let msg;
      try {
        if (u.searchParams.get('error')) throw new Error('Spotify sign-in was cancelled (' + u.searchParams.get('error') + ')');
        await this.finishSignIn(u.searchParams.get('code'), u.searchParams.get('state'));
        msg = '<h1>Spotify connected ✓</h1><p>You can close this tab and go back to the hub.</p>';
      } catch (e) { msg = '<h1>Sign-in didn\'t work</h1><p>' + String(e.message).replace(/</g, '&lt;') + '</p>'; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta name=viewport content="width=device-width"><body style="font:18px sans-serif;padding:30px;color:#18212b">' + msg + '</body>');
      return true;
    }
    // Spotify's player in the hub's page needs a short-lived key. Only for the page on the tablet itself (localhost).
    if (p === '/api/media/token' && req.method === 'GET') {
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') || /cross-site|same-site/.test(req.headers['sec-fetch-site'] || '')) { send(res, 403, { ok: false, error: 'Only on the tablet' }); return true; }
      try { res.setHeader('Cache-Control', 'no-store'); send(res, 200, { ok: true, token: await this._bearer() }); } catch (e) { send(res, 400, { ok: false, error: e.message }); }
      return true;
    }
    const m = /^\/api\/media\/(windows|player|library|find|play-uri|settings|signin|signout|control|tablet|play|youtube-search|youtube-play|refresh|device)$/.exec(p);
    if (!m || req.method !== 'POST') return false;
    const body = await readBody(req);
    try {
      let out = {};
      switch (m[1]) {
        case 'windows': this.windows = !!body.on; break;
        case 'player': this.setPlayer(body.id); break;
        case 'library': out.items = await this.library(); break;
        case 'find': out.items = await this.find(body.query); break;
        case 'play-uri': await this.playUri(String(body.uri || '')); break;
        case 'settings': this.configure(body); break;
        case 'signin': out.url = this.authUrl(); break;
        case 'signout': this.signOut(); break;
        case 'refresh': await this.refresh(); break;
        case 'tablet': this.tablet = body.on ? { playing: !!body.playing, title: String(body.title || '').slice(0, 120), artist: String(body.artist || '').slice(0, 120), at: Date.now() } : null; break;
        case 'control': out.reply = await this.control(String(body.action || '')); break;
        case 'play': { const r = await this.handle({ kind: 'play', query: String(body.query || '').trim().slice(0, 200), service: body.service === 'youtube' ? 'youtube' : 'spotify' }, { fallback: false }); out.reply = r.reply; break; }
        case 'youtube-search': this.youtube.results = await this.searchYoutube(body.query); this.youtube.query = String(body.query).slice(0, 120); this._changed(); break;
        case 'device': out.name = await this.setDevice(String(body.id || '')); break;
        case 'youtube-play': this.setYoutube(String(body.id || '')); break;
      }
      send(res, 200, Object.assign({ ok: true }, out));
    } catch (e) { send(res, 400, { ok: false, error: e.message }); }
    return true;
  }
}

module.exports = { Media, match, fullQuery, askedToPlay, notAsked };
