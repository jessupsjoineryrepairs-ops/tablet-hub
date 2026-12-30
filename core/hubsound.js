'use strict';
// Plays the timer chime from the hub itself (Termux), so it sounds even if nobody has touched the screen (browsers block
// page sound until a touch). Uses Termux's "play-audio" (installed once in the background), then termux-media-player.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const chimes = require('./chimes'), store = require('./store');
const HOW_MANY = require('./tunes').NAMES.length;

const IS_TERMUX = /com\.termux/.test(process.env.PREFIX || '') || fs.existsSync('/data/data/com.termux');
let installing = null, ringTimer = null, child = null, count = 0;
const REPORT = path.join(process.env.HUB_DATA_DIR || path.join(__dirname, '..', 'data'), 'chime-report.json');
let report = { at: null, tried: [], played: null }; // what the last attempt did, readable at /api/timers/sound-status
try { report = JSON.parse(fs.readFileSync(REPORT, 'utf8')); } catch (e) { /* none yet */ }
const BOOT = Date.now();
function saveReport() { try { fs.writeFileSync(REPORT, JSON.stringify(report)); } catch (e) { /* ignore */ } }

// Installing a package is heavy on a 2 GB tablet (it can starve the hub and the photos), so: only when there is plenty of free
// memory, at the lowest priority, at most twice a day, and never again after two failures. A marker file remembers across restarts.
const MARK = path.join(process.env.HUB_DATA_DIR || path.join(__dirname, '..', 'data'), 'play-audio-tries.json');
function freeMB() { try { const m = /MemAvailable:\s+(\d+) kB/.exec(fs.readFileSync('/proc/meminfo', 'utf8')); return m ? Number(m[1]) / 1024 : 0; } catch (e) { return 0; } }
function installPlayer() {
  if (!IS_TERMUX || installing) return;
  let t = { n: 0, last: 0 };
  try { t = JSON.parse(fs.readFileSync(MARK, 'utf8')); } catch (e) { /* first time */ }
  if (t.n >= 2 || Date.now() - t.last < 12 * 3600 * 1000 || freeMB() < 700) return;
  try { fs.writeFileSync(MARK, JSON.stringify({ n: t.n + 1, last: Date.now() })); } catch (e) { return; }
  installing = new Promise((res) => execFile('nice', ['-n', '19', 'pkg', 'install', '-y', 'play-audio'], { timeout: 300000 }, () => res())).then(() => { installing = null; });
}

function have(cmd) {
  return new Promise((res) => execFile('sh', ['-c', 'command -v ' + cmd], { timeout: 3000 }, (e, out) => res(!e && !!String(out).trim())));
}

// Starts the player and resolves true if it is running (or finished cleanly); false if it can't be used.
function tryPlay(cmd, args) {
  return new Promise((resolve) => {
    let done = false, p;
    const end = (ok) => { if (!done) { done = true; resolve(ok); } };
    try { p = spawn(cmd, args, { stdio: 'ignore' }); } catch (e) { return end(false); }
    child = p;
    p.on('error', () => end(false));
    p.on('exit', (code) => { if (child === p) child = null; end(code === 0); });
    setTimeout(() => end(true), 1200); // still running after 1.2 s: it is playing
  });
}

// vol 0 to 1, in steps of a twentieth so only a few files are ever made.
function wavFile(kind, i, vol) {
  const v = vol == null ? 20 : Math.max(1, Math.min(20, Math.round(vol * 20)));
  const file = path.join(os.tmpdir(), (kind === 'd' ? 'hub-chime2-' : 'hub-chime3-') + kind + i + (v < 20 ? '-' + v : '') + '.wav');
  if (!fs.existsSync(file)) fs.writeFileSync(file, chimes.softer(chimes.wav(kind, i), v / 20));
  return file;
}

function sh(cmd, ms) {
  return new Promise((res) => execFile('sh', ['-c', cmd], { timeout: ms || 4000 }, (e, out, err) => res({ ok: !e, out: String(out || '') + String(err || '') })));
}

// termux-media-player returns at once even when Termux:API isn't actually allowed to play, so ask it whether it is playing.
async function mediaPlayerPlaying() {
  await new Promise((r) => setTimeout(r, 900));
  const r = await sh('termux-media-player info', 3000);
  return /playing/i.test(r.out) && !/not playing|no track/i.test(r.out);
}

async function playOnce(kind, i, words, vol, quiet) { // quiet: a screen is making the sound already, so don't talk over it
  const tried = [];
  report.at = Date.now(); report.tried = tried; report.played = null;
  try { return await playOnce2(kind, i, tried, words || 'Your timer is done', vol, quiet); } finally { saveReport(); }
}
async function playOnce2(kind, i, tried, words, vol, quiet) {
  const file = wavFile(kind, i, vol);
  const log = (what, ok, extra) => tried.push({ what, ok, extra: extra || undefined });
  if (await have('play-audio')) {
    const ok = await tryPlay('play-audio', [file]); log('play-audio', ok);
    if (ok) { report.played = 'play-audio'; return true; }
  } else log('play-audio', false, 'not installed');
  if (await have('termux-media-player')) {
    const started = await tryPlay('termux-media-player', ['play', file]);
    const ok = started && await mediaPlayerPlaying();
    log('termux-media-player', ok, started ? (ok ? undefined : 'started but not playing (is Termux:API allowed to run in the background?)') : 'failed to start');
    if (ok) { report.played = 'termux-media-player'; return true; }
  } else log('termux-media-player', false, 'not installed (pkg install termux-api)');
  // Last resort: say it out loud through Termux:API so a finished timer is never silent.
  if (!quiet && await have('termux-tts-speak')) {
    const r = await sh('termux-tts-speak "' + words + '"', 6000);
    log('termux-tts-speak', r.ok);
    if (r.ok) { report.played = 'termux-tts-speak'; return true; }
  }
  installPlayer();
  return false;
}

let turn = 0;
function stop() {
  turn++; clearInterval(ringTimer); ringTimer = null; count = 0;
  kill();
}
function kill() {
  if (child) { try { child.kill(); } catch (e) {} child = null; }
  execFile('sh', ['-c', 'command -v termux-media-player >/dev/null && termux-media-player stop'], { timeout: 3000 }, () => {});
}

// A timer finished: play the chime now and repeat it until stopped (or two minutes). Resolves true if the hub is making the sound.
async function ring(kind, i, vol, quiet) {
  stop();
  if (vol === 0) return true; // turned right down: silent on purpose
  const mine = ++turn, ok = await playOnce(kind, i, null, vol, quiet);
  if (mine !== turn) { if (ok) kill(); return ok; } // stopped while it was still starting
  if (!ok) return false;
  count = 1;
  ringTimer = setInterval(() => {
    if (++count > 5) return stop(); // about 30 seconds, then it stops on its own
    playOnce(kind, i, null, vol).catch(() => {});
  }, 6500);
  return true;
}

// Does the hub's own sound work on this tablet? Known from the last time, or because its player is there. Finding out takes up to ten
// seconds when Android doesn't let Termux play in the background, and a finished timer can't wait for that.
let player = false;
function works() { return player || /^(play-audio|termux-media-player)$/.test(report.played || ''); }

// Someone pressed the doorbell: ding dong for ten seconds (stop() ends it sooner).
function doorbell(vol) { return playOnce('d', 0, 'Someone is at the door', vol); }

// The ten chimes take turns. Whose turn it is stays written down, so after a restart it goes on from there instead of at the first one again.
function pick() {
  const db = store.load(), i = turnOf(db); db.chimeNext = (i + 1) % HOW_MANY; store.save();
  setTimeout(ready, 8000).unref();
  return { kind: 't', i };
}
function turnOf(db) { const n = Math.floor(Number(db.chimeNext)); return n >= 0 && n < HOW_MANY ? n : 0; }
// The one that is ringing, for a screen that turns out not to be allowed to make the sound itself.
function last() { return { kind: 't', i: (turnOf(store.load()) + HOW_MANY - 1) % HOW_MANY }; }
// The next one is made beforehand, so a finished timer never waits for it.
function ready() { try { chimes.wav('t', turnOf(store.load())); } catch (e) { /* made when it rings */ } }

// Get the player ready in the background shortly after start, so the first timer isn't the one that finds it missing.
function prepare() {
  setTimeout(ready, 15000).unref();
  if (!IS_TERMUX) return;
  setTimeout(() => { try { wavFile('d', 0); } catch (e) { /* made when it rings */ } }, 20000).unref();
  const look = async () => { player = await have('play-audio'); return player; };
  look().catch(() => {});
  setTimeout(async () => { if (!(await look())) installPlayer(); }, 5 * 60000).unref();
}

function status() { return Object.assign({ termux: IS_TERMUX, freeMB: Math.round(freeMB()), hubUpSince: new Date(BOOT).toISOString() }, report); }

module.exports = { works, ring, doorbell, stop, pick, last, prepare, status };
