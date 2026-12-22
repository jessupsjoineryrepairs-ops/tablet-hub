'use strict';
// Room photos sent with an update. The hub's code is public on GitHub, so a photo of someone's home is never put there as it is: it comes as
// a locked file (AES-256-GCM, key made from a 12-digit code with scrypt) in drops/. The code is typed on the tablet once and kept in the hub's
// own settings, so later photos locked with the same code open by themselves.
//   file = salt (16) | iv (12) | tag (16) | locked( header length (4) | header JSON { rooms, ratio, marks } | JPEG )
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DIR = () => process.env.HUB_DROPS_DIR || path.join(__dirname, '..', 'drops');
const digits = (code) => String(code || '').replace(/\D/g, '');
const keyOf = (code, salt) => new Promise((ok, bad) => crypto.scrypt(digits(code), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) => (e ? bad(e) : ok(k))));

async function lock(header, jpg, code) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', await keyOf(code, salt), iv);
  const h = Buffer.from(JSON.stringify(header)), n = Buffer.alloc(4);
  n.writeUInt32LE(h.length);
  const body = Buffer.concat([c.update(Buffer.concat([n, h, jpg])), c.final()]);
  return Buffer.concat([salt, iv, c.getAuthTag(), body]);
}
async function unlock(buf, code) {
  const d = crypto.createDecipheriv('aes-256-gcm', await keyOf(code, buf.subarray(0, 16)), buf.subarray(16, 28));
  d.setAuthTag(buf.subarray(28, 44));
  const all = Buffer.concat([d.update(buf.subarray(44)), d.final()]), n = all.readUInt32LE(0);
  return { header: JSON.parse(all.subarray(4, 4 + n).toString('utf8')), jpg: all.subarray(4 + n) };
}

class RoomDrops {
  constructor(store, save, changed) { this.store = store; this.save = save; this.changed = changed; this.busy = false; }

  _files() { try { return fs.readdirSync(DIR()).filter((f) => /^[\w-]+\.bin$/.test(f)); } catch (e) { return []; } }
  waiting() { const done = this.store.load().roomDropsDone || []; return this._files().filter((f) => !done.includes(f)); }

  // Which of this home's rooms the photo is for: the first name in the header that fits one.
  _room(names) {
    const rooms = this.store.load().rooms || [];
    for (const n of names) { const hit = rooms.find((r) => r.toLowerCase() === n) || rooms.find((r) => r.toLowerCase().includes(n)); if (hit) return hit; }
    return null;
  }

  // Opens what's waiting. Resolves to the rooms that got a photo; throws in plain words.
  async open(code) {
    const db = this.store.load(), given = digits(code), use = given || db.roomCode;
    if (!use) return [];
    if (this.busy) throw new Error('Still opening the photo. Give it a few seconds.');
    this.busy = true;
    const done = [];
    try {
      for (const f of this.waiting()) {
        let got;
        try { got = await unlock(fs.readFileSync(path.join(DIR(), f)), use); } catch (e) { if (given) throw new Error('That code didn\'t open the photo. Check the numbers and try again.'); continue; }
        const room = this._room(got.header.rooms || []);
        if (!room) { if (given) throw new Error('There\'s no living room or lounge on this hub to put the photo in.'); continue; }
        // parts: the photo with every light off, then one picture per light of just its glow (marks[].layer says which).
        const pics = []; let at = 0;
        for (const n of got.header.parts || [got.jpg.length]) { pics.push(got.jpg.subarray(at, at + n)); at += n; }
        this.save(room, pics[0], { ratio: got.header.ratio, marks: got.header.marks, spots: {} }, pics.slice(1));
        db.roomCode = use;
        db.roomDropsDone = (db.roomDropsDone || []).concat([f]).slice(-50);
        this.store.save();
        done.push(room);
      }
    } finally { this.busy = false; }
    if (done.length) this.changed();
    return done;
  }
}

module.exports = { RoomDrops, lock, unlock };
