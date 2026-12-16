'use strict';
// Plays the timer chime from the hub itself (Termux), so it sounds even if nobody has touched the screen (browsers block
// page sound until a touch). Uses Termux's "play-audio" (installed once in the background), then termux-media-player.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const chimes = require('./chimes');

const IS_TERMUX = /com\.termux/.test(process.env.PREFIX || '') || fs.existsSync('/data/data/com.termux');
let installing = null, ringTimer = null, child = null, count = 0, idx = 0;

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

function wavFile(kind, i) {
  const file = path.join(os.tmpdir(), 'hub-chime-' + kind + i + '.wav');
  if (!fs.existsSync(file)) fs.writeFileSync(file, chimes.wav(kind, i));
  return file;
}

async function playOnce(kind, i) {
  const file = wavFile(kind, i);
  if (await have('play-audio') && await tryPlay('play-audio', [file])) return true;
  if (await have('termux-media-player') && await tryPlay('termux-media-player', ['play', file])) return true;
  installPlayer();
  return false;
}

function stop() {
  clearInterval(ringTimer); ringTimer = null; count = 0;
  if (child) { try { child.kill(); } catch (e) {} child = null; }
  execFile('sh', ['-c', 'command -v termux-media-player >/dev/null && termux-media-player stop'], { timeout: 3000 }, () => {});
}

// A timer finished: play the chime now and repeat it until stopped (or two minutes). Resolves true if the hub is making the sound.
async function ring(kind, i) {
  stop();
  if (!(await playOnce(kind, i))) return false;
  count = 1;
  ringTimer = setInterval(() => {
    if (++count > 20) return stop();
    playOnce(kind, i).catch(() => {});
  }, 6500);
  return true;
}

function pick() {
  const xmas = new Date().getMonth() === 11 && new Date().getDate() <= 26;
  idx = (idx + 1 + Math.floor(Math.random() * 9)) % 10; // always a different one from last time
  return { kind: xmas ? 'x' : 'p', i: idx };
}

// Get the player ready in the background shortly after start, so the first timer isn't the one that finds it missing.
function prepare() {
  if (!IS_TERMUX) return;
  setTimeout(async () => { if (!(await have('play-audio'))) installPlayer(); }, 5 * 60000).unref();
}

module.exports = { ring, stop, pick, prepare };
