'use strict';
// Photos for the home screen, from Google Photos albums you choose.
// In Google Photos: open an album → Share → Create link, and paste that link in Settings.
// The hub keeps a copy of each photo on the tablet (sized for the screen), so the slideshow
// works without the internet. Albums are checked again every half hour, so photos you add
// to them show up by themselves.
// Google has no official way for apps to read albums any more, so this reads the album's
// share page the way a browser does. If Google changes that page, this may need updating.

const crypto = require('crypto');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const net = require('./net');
const store = require('./store');

const DIR = path.join(path.dirname(store.FILE), 'photos');
const MAX_PER_ALBUM = 12000;
const SIZE = '=w1920-h1200-no';
const SIZE_BIG = '=w1600-h1000-no'; // big albums: slightly smaller copies, so thousands of photos fit on the tablet
const LOCAL_ID = crypto.createHash('sha1').update('local-uploads').digest('hex').slice(0, 16);
const ALLOWED_HOSTS = /(^|\.)(photos\.app\.goo\.gl|photos\.google\.com|goo\.gl)$/;
const PHOTO_RE = /(?:"(AF1Qip[A-Za-z0-9_-]{10,})",\[)?"(https?:\/\/[a-z0-9.:-]+\/pw\/[A-Za-z0-9_-]{20,})",(\d+),(\d+)/g;

function settings() {
  const db = store.load();
  db.photos = db.photos || { albums: [], seconds: 30 };
  return db.photos;
}
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

async function fetchPage(url) {
  for (let i = 0; i < 6; i++) {
    const r = await net.request('GET', url, { timeout: 20000, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36', 'Accept-Language': 'en' } });
    if (r.status >= 300 && r.status < 400 && r.headers.location) { url = new URL(r.headers.location, url).toString(); continue; }
    if (r.status !== 200) throw new Error('Google Photos said ' + r.status + '. Is the album link still shared?');
    return { body: r.body, url };
  }
  throw new Error('Too many redirects');
}

// Google puts only the first part of a big album in its page (a few hundred photos) and hands out the rest a part at a time, as you
// scroll. Ask for those the same way. Returns every photo, or throws if a part didn't come (so nothing is taken for removed).
async function allParts(pageUrl, html) {
  const u = new URL(((/<link\s+rel="canonical"\s+href="([^"]+)"/.exec(html) || [])[1] || pageUrl).replace(/&amp;/g, '&'), pageUrl), from = new URL(pageUrl);
  const pick = (x) => (/\/share\/([\w-]+)/.exec(x.pathname) || [])[1], id = pick(u) || pick(from), key = u.searchParams.get('key') || from.searchParams.get('key');
  if (!id || !key) throw new Error('no album id');
  const out = new Map(), used = new Set();
  let videos = 0;
  let token = null;
  for (let i = 0; i < 400 && out.size < MAX_PER_ALBUM; i++) {
    const body = 'f.req=' + encodeURIComponent(JSON.stringify([[['snAcKc', JSON.stringify([id, token, null, key])]]]));
    const r = await net.request('POST', from.origin + '/_/PhotosUi/data/batchexecute', { body, timeout: 20000, headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36' } });
    if (r.status !== 200) throw new Error('answer ' + r.status);
    const row = JSON.parse(r.body.replace(/^\)\]\}'/, '')).find((x) => x && x[1] === 'snAcKc'), part = row && row[2] && JSON.parse(row[2]);
    if (!part || !Array.isArray(part[1])) throw new Error('no photos in part ' + (i + 1));
    const isVideo = (it) => { const x = it[it.length - 1]; return !!(x && typeof x === 'object' && x['76647426']); }; // Google's own mark for a video (it has a length)
    for (const it of part[1]) if (Array.isArray(it) && isVideo(it)) videos++; else if (it && it[1] && /^https?:\/\/[^"]+\/pw\//.test(it[1][0] || '')) out.set(it[0], { id: it[0], url: it[1][0], w: it[1][1], h: it[1][2] });
    token = part[2];
    if (!token) return Object.assign([...out.values()].slice(0, MAX_PER_ALBUM), { videos });
    if (used.has(token)) throw new Error('the same part came twice');
    used.add(token);
  }
  if (out.size < MAX_PER_ALBUM) throw new Error('too many parts');
  return Object.assign([...out.values()].slice(0, MAX_PER_ALBUM), { videos });
}

function parseAlbum(html) {
  const seen = new Set();
  const photos = [];
  let m;
  PHOTO_RE.lastIndex = 0;
  while ((m = PHOTO_RE.exec(html)) && photos.length < MAX_PER_ALBUM) {
    if (seen.has(m[2])) continue;
    seen.add(m[2]);
    photos.push({ id: m[1] || null, url: m[2], w: +m[3], h: +m[4] });
  }
  const t = /<meta property="og:title" content="([^"]*)"/.exec(html) || /<title>([^<]*)<\/title>/.exec(html);
  const title = t ? t[1].replace(/\s*[-–]\s*Google Photos\s*$/i, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").trim() : '';
  return { title, photos };
}

// Free space on the tablet, in MB.
function roomLeft() { try { const s = fs.statfsSync(path.dirname(store.FILE)); return s.bavail * s.bsize / 1048576; } catch (e) { return Infinity; } }

class Photos extends EventEmitter {
  constructor() {
    super();
    this.timer = null;
    this.tries = new Map(); this.again = new Map(); // album id -> failed checks in a row, and the timer for the next try
    this.busy = new Set(); // ids of the albums being checked or downloaded right now
  }

  get syncing() { return this.busy.size > 0; }

  // Only list photos that are really on this tablet. Moving to a new tablet copies the settings but not the pictures: shared
  // albums download again by themselves, photos sent from a phone or computer have to be sent again (their names are kept in `lost`).
  dropMissing() {
    for (const a of settings().albums) {
      let have; try { have = new Set(fs.readdirSync(path.join(DIR, a.id))); } catch (e) { have = new Set(); }
      const files = a.files || [], gone = files.filter((f) => !have.has(f));
      if (!gone.length) continue;
      a.files = files.filter((f) => have.has(f));
      if (a.local) { a.lost = (a.lost || []).concat(gone); a.total = a.files.length; }
      store.save();
    }
  }

  list() {
    const out = [];
    for (const a of settings().albums) {
      for (const f of a.files || []) out.push('/photos/' + a.id + '/' + f);
    }
    return out;
  }

  view() {
    const s = settings();
    return {
      seconds: s.seconds,
      albums: s.albums.map((a) => ({ id: a.id, url: a.url, title: a.title || 'Album', count: (a.files || []).length, total: a.total || 0, error: a.error || ((a.lost || []).length ? a.lost.length + ' photos are missing: they were saved on another tablet. Send them again below.' + (a.files.length ? ' ' + a.files.length + ' are here.' : '') : a.full ? 'The tablet is nearly full, so not every photo was fetched.' : null), checkedAt: a.checkedAt || 0 })),
      photos: this.list(), syncing: this.syncing,
    };
  }

  addAlbum(link) {
    let u;
    try { u = new URL(String(link || '').trim()); } catch (e) { throw new Error('Paste the album\'s share link (it starts with https://photos.app.goo.gl/)'); }
    if (!process.env.HUB_PHOTOS_ANY_HOST && (u.protocol !== 'https:' || !ALLOWED_HOSTS.test(u.hostname))) {
      throw new Error('That isn\'t a Google Photos album link. In Google Photos: album → Share → Create link → Copy.');
    }
    const s = settings();
    if (s.albums.some((a) => a.url === u.toString())) throw new Error('That album is already added');
    const album = { id: hash(u.toString()), url: u.toString(), title: '', files: [] };
    s.albums.push(album);
    store.save();
    this.syncOne(album);
    return album;
  }

  // Photos sent from a computer or phone browser (already resized there). They live in one album called "From my devices".
  addLocal(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('That isn\'t a JPEG photo');
    const s = settings();
    let a = s.albums.find((x) => x.id === LOCAL_ID);
    if (!a) { a = { id: LOCAL_ID, url: 'local:uploads', title: 'From my devices', files: [], local: true, total: 0 }; s.albums.push(a); }
    const dir = path.join(DIR, LOCAL_ID);
    fs.mkdirSync(dir, { recursive: true });
    const file = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '.jpg';
    const already = a.files.includes(file); // the very same photo again
    if (!already) {
      if (roomLeft() < 1500) throw new Error('The tablet is nearly full');
      fs.writeFileSync(path.join(dir, file), buf);
      a.files.push(file);
      if (a.lost) a.lost = a.lost.filter((f) => f !== file);
      a.total = a.files.length;
      a.checkedAt = Date.now();
      this._saveSoon();
    }
    return { count: a.files.length, already };
  }

  _saveSoon() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => { this._saveTimer = null; store.save(); this.emit('change', this.view()); }, this.list().length > 1000 ? 10000 : 2500); // (a long list is a lot to send to every screen)
  }

  removeAlbum(id) {
    const s = settings();
    s.albums = s.albums.filter((a) => a.id !== id);
    store.save();
    fs.rmSync(path.join(DIR, id), { recursive: true, force: true });
    this.emit('change', this.view());
  }

  configure(body) {
    const n = Number(body.seconds);
    if (n >= 5 && n <= 3600) { settings().seconds = Math.round(n); store.save(); }
    this.emit('change', this.view());
  }

  async _syncAlbum(a) {
    const page = await fetchPage(a.url), first = parseAlbum(page.body), title = first.title;
    let photos = first.photos, whole = true;
    if (photos.length) {
      try { const all = await allParts(page.url, page.body); if (all.length + all.videos >= photos.length) photos = all; }
      catch (e) { if (photos.length >= Number(process.env.HUB_PHOTOS_PART || 100)) whole = false; /* a small album is all in the page */ if (!whole) console.log('[photos] only the first ' + photos.length + ' photos of an album could be listed: ' + e.message); }
    }
    if (!photos.length) throw new Error('No photos found. Check the album is shared with a link.');
    a.title = title || a.title;
    const dir = path.join(DIR, a.id);
    fs.mkdirSync(dir, { recursive: true });
    const have = new Set(fs.readdirSync(dir));
    // Google can give a photo a new address: it keeps the file it had, or it would be downloaded, and shown, all over again.
    const idFile = path.join(dir, 'ids.json');
    let ids = {}; try { ids = JSON.parse(fs.readFileSync(idFile, 'utf8')) || {}; } catch (e) { /* first time */ }
    const want = photos.map((p) => { const was = p.id && ids[p.id]; return { id: p.id, url: p.url, file: was && have.has(was) ? was : hash(p.url) + '.jpg' }; });
    if (!whole) for (const f of a.files || []) if (have.has(f) && !want.some((w) => w.file === f)) want.push({ id: Object.keys(ids).find((k) => ids[k] === f) || null, url: null, file: f }); // the rest of the album is kept as it was
    fs.writeFileSync(idFile, JSON.stringify(Object.fromEntries(want.filter((w) => w.id).map((w) => [w.id, w.file]))));
    const todo = want.filter((w) => !have.has(w.file));
    // Show what's already here straight away, then more as they arrive (a big album takes a while).
    const publish = () => { a.files = want.map((w) => w.file).filter((f) => have.has(f)); this.emit('change', this.view()); };
    a.total = want.length;
    a.partial = !whole;
    publish();
    // Download a few at a time.
    let i = 0, sinceShown = 0;
    a.full = false;
    const worker = async () => {
      while (i < todo.length) {
        const w = todo[i++];
        if (roomLeft() < 1500) { a.full = true; return; } // never fill the tablet up
        try {
          const r = await net.request('GET', w.url + (want.length > 600 ? SIZE_BIG : SIZE), { raw: true, timeout: 30000, followRedirect: true });
          if (r.status === 200 && r.body.length > 1000) {
            fs.writeFileSync(path.join(dir, w.file + '.tmp'), r.body);
            fs.renameSync(path.join(dir, w.file + '.tmp'), path.join(dir, w.file));
            have.add(w.file);
            if (++sinceShown >= 40) { sinceShown = 0; store.save(); publish(); }
          }
        } catch (e) { /* try again next time */ }
      }
    };
    await Promise.all([worker(), worker()]);
    // Remove photos taken out of the album.
    const keep = new Set(want.map((w) => w.file).concat('ids.json'));
    for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.rmSync(path.join(dir, f), { force: true });
    a.files = want.map((w) => w.file).filter((f) => have.has(f));
    return whole && (a.full || a.files.length >= want.length); // false: some are still to come
  }

  async sync() {
    // Side by side, so a big album doesn't hold up the others.
    await Promise.all(settings().albums.slice().map((a) => this.syncOne(a)));
  }

  async syncOne(a) {
    if (a.local || this.busy.has(a.id)) return;
    this.busy.add(a.id);
    this.emit('change', this.view());
    let all = false;
    try { all = await this._syncAlbum(a); a.error = null; } catch (e) { a.error = e.message; }
    a.checkedAt = Date.now();
    store.save();
    this.busy.delete(a.id);
    this.emit('change', this.view());
    // Something didn't come: try again soon (2, 4, 8 minutes), then leave it to the next ordinary check.
    const n = all ? 0 : (this.tries.get(a.id) || 0) + 1;
    this.tries.set(a.id, n);
    clearTimeout(this.again.get(a.id));
    if (n && n <= 3) { const t = setTimeout(() => { if (settings().albums.includes(a)) this.syncOne(a); }, 60000 * Math.pow(2, n)); if (t.unref) t.unref(); this.again.set(a.id, t); }
  }

  // Serve /photos/<album>/<file> from disk.
  filePath(albumId, file) {
    if (!/^[a-f0-9]{16}$/.test(albumId) || !/^[a-f0-9]{16}\.jpg$/.test(file)) return null;
    return path.join(DIR, albumId, file);
  }

  start() {
    clearInterval(this.timer);
    this.dropMissing();
    setTimeout(() => this.sync(), 5000);
    this.timer = setInterval(() => this.sync(), 30 * 60 * 1000);
  }
}

module.exports = { Photos, parseAlbum, allParts };
