'use strict';
// Forgot the Settings PIN? In Termux:  cd tablet-hub && node tools/reset-pin.js
// The PIN is removed straight away (the hub doesn't need restarting); nothing else changes.
const fs = require('fs');
const path = require('path');
const store = require('../core/store');
const { RESET_FILE } = require('../core/security');

fs.mkdirSync(path.dirname(RESET_FILE), { recursive: true });
fs.writeFileSync(RESET_FILE, String(Date.now()));
// If the hub isn't running, clear it from the saved settings now as well.
const db = store.load();
if (db.security) { delete db.security; store.flush(); }
console.log('Settings PIN removed. Set a new one in Settings ⚙ → More.');
