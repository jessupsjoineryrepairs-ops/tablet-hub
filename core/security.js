'use strict';
// The optional Settings PIN. With a PIN set, changing settings (and renaming, hiding or forgetting
// devices) needs an unlock token from POST /api/pin/unlock. So does switching anyone's internet
// on or off (eero groups), so the kids can't undo it. Switching other things on and off, scenes,
// voice, cameras, the calendar and the shopping list stay open to everyone.
// The PIN is stored as a salted scrypt hash and never sent to the dashboard.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const store = require('./store');

// tools/reset-pin.js leaves this file to say "forget the PIN" (works while the hub is running).
const RESET_FILE = path.join(path.dirname(store.FILE), 'reset-pin');

const TOKEN_MS = Number(process.env.HUB_PIN_TOKEN_MS || 10 * 60 * 1000);
const MAX_TRIES = 5;
const WAIT_MS = Number(process.env.HUB_PIN_WAIT_MS || 30 * 1000);

// Requests that change how the hub is set up. Anything not listed stays open.
const LOCKED_ROUTES = [
  /^\/api\/settings$/, /^\/api\/update$/, /^\/api\/accounts\//, /^\/api\/weather\/settings$/, /^\/api\/photos\//,
  /^\/api\/google\/(settings|signin|signout)$/, /^\/api\/voice\/(settings|model)$/, /^\/api\/assistant\/settings$/,
  /^\/api\/scenes$/, /^\/api\/scenes\/[^/]+\/delete$/, /^\/api\/schedules(\/|$)/,
];
// Device actions that change the setup rather than the device.
const ADMIN_ACTIONS = ['rename', 'room', 'hide', 'forget', 'credentials', 'pair', 'saveGroup', 'deleteGroup', 'showProfiles'];
// Switching internet on or off: needs the PIN too (when one is set).
const INTERNET_ACTIONS = ['power', 'toggle', 'pauseClient'];

const tokens = new Map(); // token -> expiry time
let fails = 0;
let waitUntil = 0;

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32).toString('hex');
}

function hasPin() {
  const db = store.load();
  if (fs.existsSync(RESET_FILE)) {
    delete db.security;
    store.save();
    tokens.clear();
    try { fs.unlinkSync(RESET_FILE); } catch (e) { /* already gone */ }
  }
  const s = db.security;
  return !!(s && s.pinHash);
}

function validPin(pin) {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

function issueToken() {
  const t = crypto.randomBytes(24).toString('hex');
  tokens.set(t, Date.now() + TOKEN_MS);
  return t;
}

function validToken(t) {
  if (!t || !tokens.has(t)) return false;
  if (tokens.get(t) < Date.now()) { tokens.delete(t); return false; }
  return true;
}

// True when this request may go ahead.
function allowed(req) {
  if (!hasPin()) return true;
  return validToken(req.headers['x-hub-unlock']);
}

function unlock(pin) {
  if (!hasPin()) return { ok: true, token: issueToken() };
  const now = Date.now();
  if (now < waitUntil) {
    const secs = Math.ceil((waitUntil - now) / 1000);
    return { ok: false, wait: secs, error: 'Too many tries. Wait ' + secs + ' seconds.' };
  }
  const s = store.load().security;
  const given = Buffer.from(hashPin(pin == null ? '' : pin, s.salt), 'hex');
  const want = Buffer.from(s.pinHash, 'hex');
  if (given.length === want.length && crypto.timingSafeEqual(given, want)) {
    fails = 0;
    return { ok: true, token: issueToken() };
  }
  fails++;
  if (fails >= MAX_TRIES) { fails = 0; waitUntil = now + WAIT_MS; return { ok: false, wait: Math.ceil(WAIT_MS / 1000), error: 'Wrong PIN. Wait ' + Math.ceil(WAIT_MS / 1000) + ' seconds.' }; }
  return { ok: false, error: 'Wrong PIN.' };
}

// Set or change the PIN (needs a valid token if one is already set), or remove it with pin ''.
function setPin(pin, token) {
  if (hasPin() && !validToken(token)) { const e = new Error('locked'); e.locked = true; throw e; }
  const db = store.load();
  if (pin === '' || pin == null) {
    delete db.security;
  } else {
    if (!validPin(pin)) throw new Error('The PIN must be 4 to 8 digits.');
    const salt = crypto.randomBytes(16).toString('hex');
    db.security = { salt, pinHash: hashPin(pin, salt) };
  }
  store.save();
  tokens.clear();
  return { pin: hasPin(), token: hasPin() ? issueToken() : null };
}

function lock(token) {
  if (token) tokens.delete(token);
}

// True when this device action switches someone's internet and a PIN is set.
function internetLocked(dev, action) {
  if (!dev || INTERNET_ACTIONS.indexOf(action) < 0) return false;
  if (dev.kind !== 'internet' && !(dev.adapter === 'eero' && action === 'pauseClient')) return false;
  return hasPin();
}

// Voice and the assistant can't enter a PIN: with the internet locked they may still pause it
// (after a "yes"), but never turn it back on.
function voiceBlocked(dev, action, value) {
  return internetLocked(dev, action) && !(action === 'power' && value === false);
}
const VOICE_LOCKED_REPLY = 'The internet is locked with the Settings PIN. Turn it back on from the screen.';

function isLockedRoute(p, method) {
  return method === 'POST' && LOCKED_ROUTES.some((re) => re.test(p));
}

module.exports = { RESET_FILE, hasPin, allowed, unlock, setPin, lock, isLockedRoute, ADMIN_ACTIONS, validPin, internetLocked, voiceBlocked, VOICE_LOCKED_REPLY };
