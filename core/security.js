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

// Requests that need the PIN. Settings in general are open to everyone; only the kids' internet is locked:
// eero's login (so the block can't be removed by disconnecting it) and, in server.js, anything that switches
// a group's internet back on or touches its schedules.
const LOCKED_ROUTES = [/^\/api\/accounts\/eero(\/|$)/];
// Device actions that change the setup of the internet groups.
const ADMIN_ACTIONS = ['saveGroup', 'moveClient', 'inGroups', 'syncGroups', 'deleteGroup', 'showProfiles', 'guardNew', 'keepOnline'];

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

// How many digits it has, so the pad can go by itself at the last one. Not known for a PIN set before this was kept, until it is next put in.
function digits() { return (hasPin() && store.load().security.digits) || 0; }

function validPin(pin) {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

function issueToken() {
  const t = crypto.randomBytes(24).toString('hex');
  for (const [k, exp] of tokens) if (exp < Date.now()) tokens.delete(k); // forget expired ones so the list can't grow forever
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
    if (s.digits !== String(pin).length) { s.digits = String(pin).length; store.save(); }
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
    db.security = { salt, pinHash: hashPin(pin, salt), digits: pin.length };
  }
  store.save();
  tokens.clear();
  return { pin: hasPin(), token: hasPin() ? issueToken() : null };
}

function lock(token) {
  if (token) tokens.delete(token);
}

// Blocking someone's internet is open to everyone. Switching it back ON (or resuming one device) needs the PIN,
// when one is set, and is done from Settings → Kids' internet.
function internetLocked(dev, action, value) {
  if (!dev || !hasPin()) return false;
  const isGroup = dev.kind === 'internet', isClient = dev.adapter === 'eero' && (action === 'pauseClient' || action === 'letIn' || action === 'samePhone' || action === 'forget' || action === 'clearClients' || action === 'setClientType');
  if (!isGroup && !isClient) return false;
  if (action === 'letIn' || action === 'samePhone') return true;
  if (action === 'clearClients') return !!(value && value.blocked); // takes them off eero's block list
  if (action === 'setClientType') { const m = String((value && value.mac) || '').toLowerCase(), e = store.load().eero || {}; return (e.groups || []).some((g) => (g.macs || []).includes(m)) || !!(e.bl || {})[m]; } // what it is tells the hub which new phone it could be
  if (action === 'forget') return true; // or the schedules that block it would have nothing left to switch
  if (action === 'power') return !!value; // anything but "off", however it is written: eero reads it the same way
  if (action === 'toggle') return !!(dev.state && dev.state.on === false); // it is blocked now, so toggling would unblock it
  if (action === 'pauseClient') return !(value && value.paused);
  return false;
}

// Of the internet, a scene or schedule can only block and let back. Who is in a group, who always stays online and all the rest is set up by hand, with the PIN: as a
// step of a scene it would go round it. Also in one that was saved before this: it isn't run.
const STEPS = ['power', 'toggle', 'pauseClient', 'letIn'];
const stepOk = (dev, action) => !dev || dev.adapter !== 'eero' || STEPS.indexOf(action) >= 0;
const stepLocked = (dev, action, value) => internetLocked(dev, action, value) || (hasPin() && !!dev && dev.adapter === 'eero' && ADMIN_ACTIONS.indexOf(action) >= 0);

// Do any of these steps switch someone's internet, on or off? Scenes, schedules, automations and timers that do are part of the
// kids' internet setup: without the PIN they can't be added, changed, switched off or deleted (or a bedtime block could be undone that way).
function touchesInternet(registry, steps) {
  return hasPin() && (steps || []).some((x) => {
    const d = x && registry.get(x.deviceId);
    return !!d && (d.kind === 'internet' || d.adapter === 'eero');
  });
}
const sceneSteps = (automation, id) => ((automation.list().scenes.find((x) => x.id === id) || {}).actions || []);
const scheduleSteps = (automation, s) => (!s ? [] : [].concat(s.steps || [], s.step || [], sceneSteps(automation, s.sceneId || s.scene_id)));

// Voice and the assistant can't enter a PIN: they may block the internet (after a "yes"), never unblock it. The screen asks for the PIN instead (hold).
function voiceBlocked(dev, action, value) {
  return stepLocked(dev, action, value);
}

// Something asked for out loud that needs the PIN: kept here for two minutes while the screen shows the PIN pad. It only ever runs from
// a request that carries the PIN's token (/api/voice/pin), once.
const HOLD_MS = 2 * 60000, held = new Map(); // id -> { what, run, at }
function hold(what, run) {
  for (const [k, h] of held) if (Date.now() - h.at > HOLD_MS) held.delete(k);
  while (held.size > 5) held.delete(held.keys().next().value);
  const id = crypto.randomBytes(9).toString('hex');
  held.set(id, { what, run, at: Date.now() });
  return { id, what };
}
// The same, as an error for the assistant's tools.
function needPin(what, run) {
  return Object.assign(new Error('This needs the PIN. The PIN pad is on the screen now, for: ' + what + '. Say only that they should put in the PIN. It happens by itself once the PIN is right: do not call this again, and do not say it is done.'), { pin: hold(what, run) });
}
async function runHeld(id) {
  const h = held.get(String(id || ''));
  held.delete(String(id || ''));
  if (!h || Date.now() - h.at > HOLD_MS) throw new Error('That took too long. Please ask again.');
  return h.run();
}

function isLockedRoute(p, method) {
  return method === 'POST' && LOCKED_ROUTES.some((re) => re.test(p));
}

module.exports = { RESET_FILE, hasPin, digits, allowed, unlock, setPin, lock, isLockedRoute, ADMIN_ACTIONS, validPin, internetLocked, stepOk, stepLocked, touchesInternet, sceneSteps, scheduleSteps, voiceBlocked, hold, needPin, runHeld };
