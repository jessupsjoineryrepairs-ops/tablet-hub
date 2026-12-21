'use strict';
// Nightly copies of the hub's settings (data/store.json: devices, rooms, scenes, automations, notes, keys and sign-ins),
// so a broken tablet or a bad change doesn't lose them. One copy a day, made a few minutes after the hub starts and then at
// 3 am, in data/backups/; the newest 7 are kept. Settings → More lists them with Download and Restore.

const fs = require('fs');
const path = require('path');

const KEEP = 7;
const NAME = /^store-(\d{4}-\d{2}-\d{2})\.json$/;

class Backup {
  constructor(store, opts = {}) {
    this.store = store;
    this.dir = opts.dir || path.join(path.dirname(store.FILE), 'backups');
  }

  day(d) { const x = d || new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }

  list() {
    let names = [];
    try { names = fs.readdirSync(this.dir).filter((n) => NAME.test(n)); } catch (e) { return []; }
    return names.sort().reverse().map((n) => {
      let size = 0; try { size = fs.statSync(path.join(this.dir, n)).size; } catch (e) { /* gone */ }
      return { name: n, day: NAME.exec(n)[1], size };
    });
  }

  // Today's copy (replaced if made again the same day), then the oldest beyond 7 removed.
  make(now) {
    if (this.store.flush) this.store.flush();
    const src = this.store.FILE;
    if (!fs.existsSync(src)) return null;
    const text = fs.readFileSync(src, 'utf8');
    JSON.parse(text); // never keep a broken copy
    fs.mkdirSync(this.dir, { recursive: true });
    const name = 'store-' + this.day(now) + '.json';
    const tmp = path.join(this.dir, name + '.tmp');
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, path.join(this.dir, name));
    this.list().slice(KEEP).forEach((b) => { try { fs.unlinkSync(path.join(this.dir, b.name)); } catch (e) { /* gone */ } });
    return name;
  }

  read(name) {
    if (!NAME.test(String(name || ''))) throw new Error('No such backup');
    return fs.readFileSync(path.join(this.dir, name), 'utf8');
  }

  // Puts a copy back as the settings. Today's settings are saved first as their own copy, so a restore can be undone.
  // The hub must restart afterwards (the caller does that) so nothing in memory saves over it.
  restore(name) {
    const text = this.read(name);
    JSON.parse(text);
    const before = path.join(this.dir, 'before-restore.json');
    try { fs.copyFileSync(this.store.FILE, before); } catch (e) { /* no settings yet */ }
    fs.writeFileSync(this.store.FILE + '.restore', text);
    fs.renameSync(this.store.FILE + '.restore', this.store.FILE);
  }

  // A copy a few minutes after starting if today has none, then every night at 3 am.
  start() {
    const tick = () => {
      try {
        const now = new Date(), today = this.day(now), have = this.list().some((b) => b.day === today);
        if (!have || (now.getHours() === 3 && now.getMinutes() < 10 && this.didAt3 !== today)) { this.make(now); if (now.getHours() === 3) this.didAt3 = today; }
        if (now.getHours() !== 3) this.didAt3 = null;
      } catch (e) { console.warn('[backup] ' + e.message); }
    };
    setTimeout(tick, 5 * 60000).unref();
    setInterval(tick, 5 * 60000).unref();
  }
}

module.exports = { Backup };
