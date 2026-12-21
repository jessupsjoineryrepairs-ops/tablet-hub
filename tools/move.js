'use strict';
// Moves the hub's settings from the old tablet to a new one over the home Wi-Fi, with no typing of dashes or flags.
//
// On the OLD tablet, in Termux:   node tablet-hub/tools/move.js send
//   It shows a line to type on the new tablet, with this tablet's address and a 6-digit code.
// On the NEW tablet (after install.sh has finished), in Termux:   node tablet-hub/tools/move.js get <address> <code>
//
// What moves: data/store.json (devices, rooms, scenes, the LG TV's key, Google, Spotify, Arlo, Gemini and other keys and
// settings) and the adb key that the Fire Stick already trusts. The photo cache, the speech model and sound tests are not
// copied: the new tablet makes its own. The old tablet keeps its copy.
// The sender only answers the right code, once, gives up after 5 wrong codes, and stops by itself after 15 minutes.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const PORT = Number(process.env.HUB_MOVE_PORT || 8095);
const DATA = process.env.HUB_DATA_DIR || path.join(__dirname, '..', 'data');
const ADB = path.join(process.env.HUB_ADB_DIR || path.join(os.homedir(), '.android'));
const FILES = [
  { key: 'store.json', file: path.join(DATA, 'store.json') },
  { key: 'adbkey', file: path.join(ADB, 'adbkey') },
  { key: 'adbkey.pub', file: path.join(ADB, 'adbkey.pub') },
];

function collect() {
  const out = {};
  for (const f of FILES) {
    try { out[f.key] = fs.readFileSync(f.file).toString('base64'); } catch (e) { /* not there: skip it */ }
  }
  return out;
}

// Makes the hub on this tablet let go of its settings file without saving over it (a plain stop would save first).
function stopHubHard() {
  let n = 0;
  for (const pid of fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
    if (Number(pid) === process.pid) continue;
    let cmd = '';
    try { cmd = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').join(' '); } catch (e) { continue; }
    if (/\bnode\b/.test(cmd) && /server\.js/.test(cmd)) { try { process.kill(Number(pid), 'SIGKILL'); n++; } catch (e) { /* gone */ } }
  }
  return n;
}

// Writes what came from the old tablet. Each file goes to a temp file first, then all are swapped in at once
// right after the hub is stopped, so it can't save its own (empty) settings over them. The start script then brings it back.
function install(files, opts = {}) {
  const done = [];
  const staged = [];
  for (const f of FILES) {
    if (!files[f.key]) continue;
    const buf = Buffer.from(String(files[f.key]), 'base64');
    if (f.key === 'store.json') JSON.parse(buf.toString('utf8')); // refuse a broken file before touching anything
    fs.mkdirSync(path.dirname(f.file), { recursive: true });
    const tmp = f.file + '.move';
    fs.writeFileSync(tmp, buf, { mode: f.key === 'adbkey' ? 0o600 : 0o644 });
    staged.push({ tmp, file: f.file, key: f.key });
  }
  if (!staged.length) throw new Error('nothing came across');
  for (const s of staged) {
    if (fs.existsSync(s.file)) { try { fs.copyFileSync(s.file, s.file + '.before-move'); } catch (e) { /* best effort */ } }
  }
  const stopped = opts.stopHub === false ? 0 : stopHubHard();
  for (const s of staged) { fs.renameSync(s.tmp, s.file); done.push(s.key); }
  return { done, stopped };
}

function send(opts = {}) {
  const code = opts.code || String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const files = collect();
  if (!files['store.json']) { console.log('No hub settings found on this tablet (' + FILES[0].file + '). Nothing to send.'); return null; }
  let wrong = 0;
  const server = http.createServer((req, res) => {
    const m = /^\/move\/(\d{6})$/.exec(req.url || '');
    if (req.method !== 'GET' || !m) { res.writeHead(404); return res.end(); }
    if (m[1] !== code) {
      wrong++;
      res.writeHead(403, { 'Content-Type': 'application/json' }); res.end('{"error":"wrong code"}');
      if (wrong >= 5) { console.log('Too many wrong codes, stopped. Run it again for a new code.'); server.close(); }
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ files }), () => {
      console.log('Sent. The new tablet has your settings now. This tablet keeps its copy.');
      server.close();
    });
  });
  const timer = setTimeout(() => { console.log('Nobody collected them in 15 minutes, stopped. Run it again for a new code.'); server.close(); }, opts.ms || 15 * 60000);
  timer.unref();
  server.on('close', () => clearTimeout(timer));
  server.listen(opts.port || PORT, opts.host || '0.0.0.0', async () => {
    let ip = opts.ip;
    if (!ip) { try { ip = await require('../core/net').localIp(); } catch (e) { ip = null; } }
    console.log('Ready to send the hub settings (' + Object.keys(files).join(', ') + ').');
    console.log('On the new tablet, in Termux, type:');
    console.log('');
    console.log('   node tablet-hub/tools/move.js get ' + (ip || '<this tablet\'s address>') + ' ' + code);
    console.log('');
    console.log('Leave this screen open until it says Sent (it stops by itself after 15 minutes).');
  });
  return { server, code };
}

function get(host, code, opts = {}) {
  return new Promise((resolve, reject) => {
    if (!host || !/^\d{6}$/.test(String(code || ''))) return reject(new Error('Type it like this:  node tablet-hub/tools/move.js get 192.168.4.79 123456'));
    const req = http.get({ host, port: opts.port || PORT, path: '/move/' + code, timeout: 20000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode === 403) return reject(new Error('The code was wrong. Check the 6 digits on the old tablet.'));
        if (res.statusCode !== 200) return reject(new Error('The old tablet answered ' + res.statusCode + '.'));
        try { resolve(install(JSON.parse(Buffer.concat(chunks).toString('utf8')).files || {}, opts)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('The old tablet did not answer.')));
    req.on('error', (e) => reject(new Error('Could not reach the old tablet at ' + host + ' (' + e.message + '). Is it still showing the code, on the same Wi-Fi?')));
  });
}

if (require.main === module) {
  const [what, host, code] = process.argv.slice(2);
  if (what === 'send') send();
  else if (what === 'get') {
    get(host, code).then((r) => {
      console.log('Done: copied ' + r.done.join(', ') + '.' + (r.stopped ? ' The hub is restarting with your settings (about 20 seconds).' : ' Start the hub (open Termux again) to use them.'));
      if (r.done.includes('adbkey')) { try { require('child_process').execFile('adb', ['kill-server'], () => {}); } catch (e) { /* no adb yet */ } }
    }, (e) => { console.log(e.message); process.exitCode = 1; });
  } else {
    console.log('On the old tablet:  node tablet-hub/tools/move.js send');
    console.log('On the new tablet:  node tablet-hub/tools/move.js get <address> <code>');
  }
}

module.exports = { send, get, install, collect, FILES };
