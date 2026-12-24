'use strict';
// Saves device names, rooms, pairing tokens and settings to data/store.json.
// Writes go to a temp file first, then rename, so a power cut can't corrupt it.

const fs = require('fs');
const path = require('path');

const DIR = process.env.HUB_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'store.json');

const DEFAULTS = {
  devices: {}, // id -> { adapter, ip, name, room, hidden, config, parentId, kind }
  settings: {
    dimStart: '22:00',
    dimEnd: '07:00',
    dimLevel: 0.75, // night mode: how much the wall dims between dimStart and dimEnd (0 = off); full brightness by day
    subnet: '', // e.g. "192.168.1" to override auto-detect
    scanEveryMinutes: 0, // 0 = never look for devices by itself (the scan button still works); it was hammering a 2 GB tablet
    theme: 'dark', // 'dark' (the Jessups HQ glow look), 'light', or 'auto' = light by day, dark at night
    chimeVolume: 0.8,
    autoUpdate: true, // fetch updates from GitHub by itself (how often: core/updatepace.js)
    arloOff: false, // true = Arlo left off the Cameras tab
    arloOpen: 'web', // 'web' = Arlo's website, 'app' = the Arlo app
    arloDirect: null, // Cameras tab opens Arlo's website straight away (null = when Arlo is the only camera)
    // Brands the hub leaves completely alone. Twinkly: only the Christmas tree strings are logged in to (see adapters/twinkly.js).
    // Kinds of device left off the hub: smart plugs are off by default (only lights wanted).
    offKinds: process.env.HUB_OFF_KINDS != null ? process.env.HUB_OFF_KINDS.split(',').filter(Boolean) : ['plug'],
    offBrands: process.env.HUB_OFF_BRANDS != null ? process.env.HUB_OFF_BRANDS.split(',').filter(Boolean) : [],
    wallCameras: null, // camera ids in the order shown on the camera wall (null = all)
  },
  rooms: ['Living room', 'Kitchen', 'Bedroom', 'Outside'],
};

let data = null;
let saveTimer = null;

// A room is known by its name, so a new name has to go everywhere the old one is kept.
function renameRoom(db, from, to) {
  if (db.rooms.includes(to)) return;
  db.rooms = db.rooms.map((r) => (r === from ? to : r));
  Object.values(db.devices).forEach((d) => { if (d && d.room === from) d.room = to; });
  for (const map of [db.settings.roomViews, db.settings.roomPhotos]) if (map && map[from] !== undefined) { map[to] = map[from]; delete map[from]; }
  const wifi = (db.eero && db.eero.rooms) || {};
  Object.keys(wifi).forEach((mac) => { if (wifi[mac] === from) wifi[mac] = to; });
  ((db.voice && db.voice.aliases) || []).forEach((a) => { if (a.target === 'room:' + from) a.target = 'room:' + to; });
}

// The file cut short (the battery died while it was written): the copy from the last start, else the newest nightly one, instead of an empty hub.
function read() {
  let text = null;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch (e) { return {}; } // the very first start
  try { const d = JSON.parse(text); if (d && typeof d === 'object') { try { fs.writeFileSync(FILE + '.last', text, { mode: 0o600 }); } catch (e) { /* no room: fine */ } return d; } } catch (e) { /* broken */ }
  let nightly = []; try { nightly = fs.readdirSync(path.join(DIR, 'backups')).filter((n) => /^store-[\d-]+\.json$/.test(n)).sort().reverse().map((n) => path.join(DIR, 'backups', n)); } catch (e) { /* none */ }
  try { fs.renameSync(FILE, FILE + '.broken'); } catch (e) { /* fine */ }
  for (const f of [FILE + '.last'].concat(nightly)) {
    try { const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (d && typeof d === 'object') { console.error('[store] the settings file was broken, using ' + path.basename(f)); return d; } } catch (e) { /* the next one */ }
  }
  return {};
}

function load() {
  if (data) return data;
  data = read();
  data.devices = data.devices || {};
  const had = data.settings || {};
  data.settings = Object.assign({}, DEFAULTS.settings, had);
  // Once: hubs saved before dark became the default (theme 'auto') switch to the dark glow look.
  if (!had.themeV) { if (data.settings.theme === 'auto') data.settings.theme = 'dark'; data.settings.themeV = 2; }
  if (!had.scanV) { data.settings.scanEveryMinutes = 0; data.settings.scanV = 1; } // once: stop the repeating device scans
  // Once: night mode is on. (It had been switched off for everyone, so "Night starts" did nothing.) "Off" chosen after this is kept.
  if (!(had.dimV >= 2)) { if (!Number(data.settings.dimLevel)) data.settings.dimLevel = 0.75; data.settings.dimV = 2; }
  data.rooms = Array.isArray(data.rooms) ? data.rooms : DEFAULTS.rooms.slice();
  if (!had.bedV) { renameRoom(data, 'Bedroom', 'Master bedroom'); data.settings.bedV = 1; } // once: asked for by name
  return data;
}

function saveNow() {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { saveNow(); } catch (e) { console.error('[store] save failed:', e.message); }
  }, 300);
}

function flush() {
  clearTimeout(saveTimer);
  if (data) saveNow();
}

// Forget what's in memory and read the file again on next use (after a backup is restored), without saving first.
function reload() {
  clearTimeout(saveTimer);
  data = null;
}

module.exports = { renameRoom, load, save, flush, reload, FILE };
