'use strict';
// What every camera saw in the night, for seven nights (core/nights.js).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-nights-')), sh = path.join(dir, 'ff.sh'); process.env.HUB_DATA_DIR = dir; process.env.HUB_FFMPEG = sh; process.env.HUB_NIGHTS_SLOW_MS = '20';
const { Lookout, Motion, W, H, FPS } = require('../core/lookout'), { Nights, nightOf } = require('../core/nights');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (f()) return true; return false; };
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(900, 5), Buffer.from([0xff, 0xd9])]), DAY = 86400000;
fs.writeFileSync(path.join(dir, 'jpg'), jpg); fs.writeFileSync(path.join(dir, 'raw'), Buffer.alloc(W * H * 50, 90)); // (a pretend ffmpeg: a recording of ten seconds in which nothing moves, its pictures, and films that are copied as they are)
fs.writeFileSync(sh, '#!/bin/sh\nfor last; do :; done\ncase "$*" in *rawvideo*) cat ' + dir + '/raw;; *image2pipe*) cat ' + dir + '/jpg;; *) cp "$' + '{5}" "$last" 2>/dev/null || cp ' + dir + '/jpg "$last";; esac\n', { mode: 0o755 });

let no = 0;
function home(say) {
  const mine = path.join(dir, 'h' + no++); fs.mkdirSync(mine); const db = {}, asked = [], cams = [{ id: 'lawn', kind: 'camera', name: 'Front Lawn', adapter: 'camera' }, { id: 'garage', kind: 'camera', name: 'Garage', adapter: 'arlo' }, { id: 'bed', kind: 'camera', name: 'Bedroom', adapter: 'arlo' }];
  const store = { load: () => db, save() {}, FILE: path.join(mine, 'store.json') }, registry = { list: () => cams, get: (id) => cams.find((c) => c.id === id) };
  const look = new Lookout({ store, registry, live: { canPlay: () => true, serveDirect: async () => { throw new Error('off'); } }, ask: async () => '{}' });
  const n = new Nights({ store, registry, lookout: look, ask: async (p) => { asked.push(p); return say(p, asked.length); } }); n.sync0 = look.sync; look.sync = () => {}; return { n, look, db, asked, mine, files: () => fs.readdirSync(path.join(mine, 'nights')).filter((f) => f !== 'list.json').sort() };
}
const on = (d, t) => new Date(d + 'T' + t + ':00').getTime(), always = (h) => { h.n.change({ from: '00:00', until: '00:00' }); return h; };

test('the night: from eight until six, and which one a moment belongs to', () => {
  const h = home(() => '{}'), { n } = h; assert.deepStrictEqual(['19:59', '20:00', '23:30', '03:00', '05:59', '06:00', '12:00'].map((t) => n.now(on('2027-01-01', t))), [false, true, true, true, true, false, false]);
  assert.strictEqual(nightOf(on('2027-01-01', '23:00')), '2027-01-01'); assert.strictEqual(nightOf(on('2027-01-02', '03:00')), '2027-01-01'); assert.strictEqual(nightOf(on('2027-01-01', '01:00')), '2026-12-31');
  n.change({ from: '21:30', until: '7:00' }); assert.deepStrictEqual([n.d.from, n.d.until], ['21:30', '06:00'], 'only a time'); n.change({ on: false }); assert.strictEqual(n.now(on('2027-01-01', '23:00')), false);
  const v = n.view(); assert.deepStrictEqual(v.cams.map((c) => [c.name, c.on]), [['Front Lawn', true], ['Garage', true], ['Bedroom', true]], 'every camera'); n.change({ cams: ['lawn'] }); assert.deepStrictEqual(n.view().cams.map((c) => c.on), [true, false, false]);
  assert.ok(v.nights.length >= 7); assert.strictEqual(n.file('../store.json'), null); assert.strictEqual(n.file('list.json'), null);
});

test('somebody on foot counts as movement, a branch in the wind doesn\'t; in a storm only something larger that goes a long way', () => {
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, film = (x, w, h, only, s = 14) => { const m = new Motion(); let n = 0; for (let i = 0; i < s * FPS; i++) { const f = new Uint8Array(W * H).map(() => 60 + rnd() * 6), x0 = Math.round(x(i / FPS)); for (let y = 40; y < 40 + h; y++) for (let q = Math.max(0, x0); q < Math.min(W, x0 + w); q++) f[y * W + q] = 130; m.feed(f, i / FPS); if (m.going(i / FPS, only)) n++; } return n; };
  const walk = (t) => 20 + Math.max(0, t - 2) * 9, branch = (t) => 60 + Math.round(Math.sin(t * 5) * 2), truck = (t) => (t - 2) * 45 - 40;
  assert.ok(film(walk, 6, 16) > 20, 'walking'); assert.strictEqual(film(branch, 6, 16), 0, 'a branch'); assert.strictEqual(film(walk, 7, 7, true), 0, 'a cat in a storm'); assert.ok(film(walk, 6, 16, true) > 3, 'somebody who walks all the way past, in a storm'); assert.ok(film(truck, 40, 20, true) > 3, 'a truck in a storm');
});

test('a camera on the home Wi-Fi: from four seconds before until five after, with what it was', async () => {
  const h = always(home(() => 'Sure: {"kind":"Person","what":"somebody walks up the drive."}')), { n } = h, track = { p: [0, 1, 2, 3].map((i) => ({ t: 20 + i, x0: 20 + i * 5, x1: 26 + i * 5, y0: 10, y1: 24, a: 60, w: 7, h: 15, cx: 23 + i * 5, cy: 17 })) };
  const me = { init: [Buffer.from('INIT')], ring: [], clip: null, motion: { level: 30, turning: false, going: (t) => (t >= 20 && t <= 23 ? track : null) } }, w = { id: 'lawn', run: me }; h.look.watches.set('lawn', w); let film = null;
  for (let t = 10; t < 40; t++) { const r = { b: Buffer.from('<' + t + '>'), key: t % 2 === 0, t, at: Date.now() - (40 - t) * 1000 }; me.ring.push(r); if (me.ring.length > 14) me.ring.shift(); if (me.clip) me.clip.add(r); n.frame(w, me, t); if (me.clip) { film = me.clip; assert.strictEqual(n.view().cams[0].rec, true); } }
  assert.ok(film && !me.clip); assert.ok(await until(() => n.book.clips.length && n.book.clips[0].kind)); const c = n.view().clips[0];
  assert.deepStrictEqual([c.cam, c.name, c.kind, c.what, c.len], ['lawn', 'Front Lawn', 'person', 'somebody walks up the drive', 13]); assert.strictEqual(fs.readFileSync(n.file(c.film), 'latin1'), 'INIT' + Array.from({ length: 14 }, (_, i) => '<' + (16 + i) + '>').join('')); assert.deepStrictEqual(h.files(), [c.pic, c.film].sort(), 'nothing half done left behind');
  assert.ok(Math.abs(c.at - (Date.now() - 24000)) < 2500); assert.ok(h.asked[0].filter((p) => p.jpeg).length >= 2 && /at night/.test(h.asked[0][0].text)); assert.strictEqual(n.book.clips[0].best, undefined);
  // The hub starts again in the middle of one: what there is of it is kept.
  n.frame(w, me, 20); assert.ok(me.clip); me.clip.out.end(); await sleep(50); n.flush(); const late = new Nights({ store: n.store, registry: n.registry, lookout: h.look, ask: async () => '{"kind":"car","what":"a car"}' }); await late._rescue(); assert.deepStrictEqual(late.book.clips.map((x) => [x.cam, x.kind, x.len]), [['lawn', 'car', 10], ['lawn', 'person', 13]]); assert.ok(!h.files().some((f) => /^tmp/.test(f))); me.clip = null;
  n.change({ cams: [] }); n.frame(w, me, 20); assert.strictEqual(me.clip, null, 'not a camera that is switched off');
});

test('an Arlo\'s recordings of the night are fetched once, a bedroom\'s picture never goes to Google, and what Google didn\'t answer is asked again', async () => {
  let fail = true; const h = home(() => { if (fail) throw new Error('busy'); return '{"kind":"truck","what":"white van stops"}'; }), { n } = h; let got = 0; const web = http.createServer((q, r) => { got++; r.writeHead(/gone/.test(q.url) ? 403 : 200); r.end(Buffer.alloc(5000, 1)); }); await new Promise((ok) => web.listen(0, '127.0.0.1', ok)); const url = 'http://127.0.0.1:' + web.address().port + '/';
  try {
    const key = nightOf(Date.now() - DAY), t = on(key, '23:10'), list = [{ id: 'G:1', cam: 'garage', at: t, url, kind: 'vehicle', len: 12 }, { id: 'B:2', cam: 'bed', at: t + 60000, url, kind: 'person' }, { id: 'B:3', cam: 'bed', at: t + 120000, url, kind: null }, { id: 'G:4', cam: 'garage', at: on(key, '15:00'), url }, { id: 'G:5', cam: 'garage', at: t + 180000, url: url + 'gone' }];
    n.recordings(list); assert.ok(await until(() => n.book.clips.length === 3 && !n.fetching)); n.recordings(list); await until(() => !n.fetching); await sleep(60); assert.strictEqual(n.book.clips.length, 3, 'once, and not the one in the afternoon');
    const v = n.view(key), by = (id) => v.clips.find((c) => c.cam === id); assert.strictEqual(v.night, key); assert.deepStrictEqual(v.clips.map((c) => [c.cam, c.kind, c.len]), [['bed', 'other', 10], ['bed', 'person', 10], ['garage', 'car', 12]]); assert.strictEqual(h.asked.length, 1, 'only the garage'); assert.match(v.problem, /busy/); assert.ok(by('garage').pic);
    fail = false; await n._later(); const c = n.view(key).clips.find((x) => x.cam === 'garage'); assert.deepStrictEqual([c.kind, c.what], ['truck', 'white van stops']); assert.strictEqual(n.view(key).problem, null); assert.match(n.said(), /3 in all, 1 with people, 1 with cars or trucks.*white van stops/);
  } finally { web.close(); web.closeAllConnections(); }
});

const put = (h, id, at, x) => { const c = Object.assign({ id, cam: 'lawn', name: 'Front Lawn', at, len: 10, night: nightOf(at), kind: 'person', film: id + '.mp4', pic: id + '.jpg', size: 4e6 }, x); fs.writeFileSync(h.n.put(c.film), 'f'); fs.writeFileSync(h.n.put(c.pic), 'p'); h.n.book.clips.push(c); h.n.book.clips.sort((a, b) => b.at - a.at); return c; };
test('seven nights, then the oldest goes by itself; the star keeps one; a full tablet lets the oldest go sooner', () => {
  const h = home(() => '{}'), { n } = h, t = Date.now(); put(h, 'a0', t); put(h, 'a6', t - 6 * DAY); put(h, 'a8', t - 8 * DAY); const s = put(h, 'k9', t - 9 * DAY); n.change({ id: 'k9', keep: true }); n.room = () => 50000; n.tidy();
  assert.deepStrictEqual(n.book.clips.map((c) => c.id), ['a0', 'a6', 'k9']); assert.ok(!h.files().some((f) => /^a8/.test(f)) && h.files().includes(s.film)); assert.deepStrictEqual(n.view('kept').clips.map((c) => c.id), ['k9']);
  n.room = () => 2497; n.tidy(); assert.deepStrictEqual(n.book.clips.map((c) => c.id), ['a0', 'k9']); assert.strictEqual(n.view().full, false); n.room = () => 800; n.tidy(); assert.deepStrictEqual(n.book.clips.map((c) => c.id), ['k9']); assert.strictEqual(n.view().full, true); assert.deepStrictEqual(n.wants(), [], 'nothing more on a full tablet');
  n.change({ id: 'k9', remove: true }); assert.deepStrictEqual(h.files(), []); n.flush(); const again = new Nights({ store: n.store, registry: n.registry, lookout: h.look, ask: null }); assert.deepStrictEqual(again.book.clips, []);
});

// "For that truck it's got to record any time of the day, whenever any cameras see it." (1 January 2027)
test('the truck: kept whenever it is seen, by day too; in the night it is the recording itself; "Not it" takes it away again', async () => {
  const h = home(() => '{"kind":"car","what":"a car"}'), { n, look } = h; look.d.name = 'green van'; look.d.photos = ['p.jpg']; look.d.on = true; assert.deepStrictEqual(['lawn', 'garage', 'bed'].map((c) => look.looks(c)), [true, true, false]);
  const noon = on(nightOf(Date.now() - 2 * DAY), '13:00'), s = { id: 's1', cam: 'lawn', name: 'Front Lawn', at: noon, sure: 'yes', film: 'film-s1.mp4', pic: 'seen-s1.jpg' }; look._put(s.film, 'film'); look._put(s.pic, 'pic'); look.d.seen = [s]; look.emit('film', s); assert.ok(await until(() => n.book.clips.length));
  const v = n.view('truck'); assert.strictEqual(v.nights[0].key, 'truck'); assert.strictEqual(v.nights[0].name, 'green van'); assert.deepStrictEqual(v.clips.map((c) => [c.truck, c.keep, c.kind, c.what, c.len]), [[true, true, 'truck', 'the green van', 10]]); assert.strictEqual(n.view(nightOf(noon)).clips.length, 0, 'not in the night'); assert.ok(n.view().night !== 'truck');
  const late = on(nightOf(Date.now() - DAY), '22:00'), m = put(h, 'm1', late), s2 = { id: 's2', cam: 'lawn', name: 'Front Lawn', at: late + 5000, sure: 'maybe', film: s.film, pic: s.pic }; look.d.seen.unshift(s2); look.emit('film', s2); assert.ok(await until(() => m.truck)); assert.strictEqual(n.book.clips.length, 2, 'not there twice'); assert.deepStrictEqual([m.keep, m.what], [true, 'might be the green van']); assert.strictEqual(n.view(nightOf(late)).clips.length, 1); assert.strictEqual(n.view('truck').clips.length, 2);
  look.change({ id: 's2', wrong: true }); assert.deepStrictEqual([m.truck, m.keep], [undefined, undefined]); look.change({ id: 's1', wrong: true }); assert.deepStrictEqual(n.book.clips.map((c) => c.id), ['m1']); assert.ok(!h.files().some((f) => /^ss1/.test(f)));
});
