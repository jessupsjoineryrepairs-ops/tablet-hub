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

function load() {
  if (data) return data;
  try {
    data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    data = {};
  }
  data.devices = data.devices || {};
  const had = data.settings || {};
  data.settings = Object.assign({}, DEFAULTS.settings, had);
  // Once: hubs saved before dark became the default (theme 'auto') switch to the dark glow look.
  if (!had.themeV) { if (data.settings.theme === 'auto') data.settings.theme = 'dark'; data.settings.themeV = 2; }
  if (!had.scanV) { data.settings.scanEveryMinutes = 0; data.settings.scanV = 1; } // once: stop the repeating device scans
  // Once: night mode is on. (It had been switched off for everyone, so "Night starts" did nothing.) "Off" chosen after this is kept.
  if (!(had.dimV >= 2)) { if (!Number(data.settings.dimLevel)) data.settings.dimLevel = 0.75; data.settings.dimV = 2; }
  data.rooms = Array.isArray(data.rooms) ? data.rooms : DEFAULTS.rooms.slice();
  return data;
}

function saveNow() {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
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

module.exports = { load, save, flush, reload, FILE };
