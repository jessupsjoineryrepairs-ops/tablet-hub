'use strict';
// The car or truck to look out for (core/lookout.js): seen while it goes past, compared, told, and the lights just as they were afterwards.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), dgram = require('dgram');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-lookout-')), sh = path.join(dir, 'ff.sh');
process.env.HUB_DATA_DIR = dir; process.env.HUB_NANO_SETTLE_MS = '40'; process.env.HUB_FFMPEG = sh; process.env.HUB_DIRECT_SLOW_MS = '300';
const { Lookout, Motion, goThrough, W, H, FPS } = require('../core/lookout'), { Direct } = require('../core/direct'), A = require('../adapters/nanoleaf'), S = require('../core/nanostream');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (f()) return true; return false; };

// A street: things are { at, v: blocks a second, w, h, y, c: how light }, going from left to right.
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function street(s, things, light = 120, shift = () => 0) {
  return Array.from({ length: Math.round(s * FPS) }, (_, i) => {
    const t = i / FPS, f = new Uint8Array(W * H), dx = shift(t);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = light * (y < 30 ? 1.5 : y < 62 ? 0.8 : 1) + (((x + dx) >> 4) % 2 ? 12 : 0) + rnd() * 6;
    for (const o of things) { const x0 = Math.round((t - o.at) * o.v - o.w); if (t < o.at) continue; for (let y = o.y; y < o.y + o.h; y++) for (let x = Math.max(0, x0); x < Math.min(W, x0 + o.w); x++) f[y * W + x] = o.c + rnd() * 6; }
    return f;
  });
}
const truck = { at: 3, v: 50, w: 44, h: 20, y: 40, c: 15 }, pale = { at: 3, v: 50, w: 40, h: 18, y: 41, c: 235 };
const look = (l) => { const m = new Motion(), out = []; l.forEach((f, i) => m.feed(f, i / FPS).forEach((g) => out.push(Object.assign({ said: i / FPS }, g)))); return out.concat(m.end(l.length / FPS)); };

test('a truck is seen while it is still going past; a person is not one', () => {
  const g = look(street(12, [truck])), early = g.filter((x) => x.early), all = g.filter((x) => !x.early);
  assert.strictEqual(all.length, 1); assert.strictEqual(early.length, 1); assert.strictEqual(early[0].k, all[0].k);
  const whole = truck.at + truck.w / truck.v, gone = truck.at + (W + truck.w) / truck.v; assert.ok(early[0].said < gone - 1 && early[0].said > whole, 'said at ' + early[0].said + ', whole from ' + whole + ', gone at ' + gone);
  assert.ok(all[0].dark > 0.6, 'dark: ' + all[0].dark); const b = all[0].best[0]; assert.ok(b.w >= 0.27 && b.h >= 0.2 && b.y < 0.45 && b.y + b.h > 0.66, JSON.stringify(b));
  assert.ok(look(street(12, [pale])).find((x) => !x.early).dark < 0.12, 'a white one');
  assert.strictEqual(look(street(20, [{ at: 3, v: 9, w: 5, h: 16, y: 44, c: 20 }])).length, 0, 'a person');
  const still = look(street(12, [truck])); assert.ok(still.every((x) => !x.turn));
  assert.ok(look(street(14, [truck, Object.assign({}, pale, { at: 9 })], 30)).filter((x) => !x.early).length >= 1, 'in the dark');
});

// "I've got it on motion track, so when it tracks a car or something, it'll track it." (1 January 2027)
test('a camera that turns after something: whole pictures, soon after it begins and when it stands still again; now and then when it goes on and on', () => {
  const turn = (from, to) => (t) => Math.max(0, Math.min(t, to) - from) * 40, g = look(street(14, [], 120, turn(4, 7))); assert.ok(g.length && g.every((x) => x.turn && x.best.every((b) => b.w === 1 && b.h === 1)), JSON.stringify(g));
  assert.deepStrictEqual(g.map((x) => !!x.early), [true, false]); assert.ok(g[0].said >= 4.8 && g[0].said <= 6, 'the first at ' + g[0].said); assert.ok(g[1].said <= 9 && g[1].best.length === 3 && g[1].k === g[0].k && g[1].k.over);
  const long = look(street(50, [], 120, turn(3, 48))).filter((x) => !x.early); assert.ok(long.length >= 5 && long.length <= 8, long.length + ' times in 45 seconds');
});

const jpg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(900, n), Buffer.from([0xff, 0xd9])]);
let now = 0;
function home(o) {
  const mine = path.join(dir, 'h' + now++); fs.mkdirSync(mine); const db = {}, asked = [], seen = [];
  const cams = [{ id: 'lawn', kind: 'camera', name: 'Front Lawn', adapter: 'camera' }, { id: 'garage', kind: 'camera', name: 'Garage', adapter: 'arlo' }, { id: 'bed', kind: 'camera', name: 'Bedroom', adapter: 'arlo' }], nl = [{ id: 'n1', adapter: 'nanoleaf', name: 'Lounge', info: { model: 'NL42' } }, { id: 'n2', adapter: 'nanoleaf', name: 'Bed wall', info: { model: 'NL22' } }];
  const k = new Lookout({ store: { load: () => db, save() {}, FILE: path.join(mine, 'store.json') }, registry: { list: () => cams.concat(nl), get: (id) => cams.find((c) => c.id === id) }, live: { canPlay: () => true, serveDirect: async () => { throw new Error('off'); } },
    ask: async (p) => { const txt = p.map((x) => x.text || '').join(' '); asked.push(p); if (/Describe the vehicle/.test(txt)) return 'Here: {"vehicle":' + !o.none + ',"what":"Green van with a ladder","name":"the green van","shade":"' + (o.shade || 'dark') + '","box":null}'; return o.say(asked.length, p); } });
  k.on('seen', (s) => seen.push(s)); return { k, asked, seen, db, mine };
}
const yes = '{"same":"yes","what":"green van","why":"Same ladder","plate":"ab123"}', no = '{"same":"no","what":"red car","why":"Another colour"}', maybe = '```json\n{"same":"maybe","what":"a van"}\n```';
const pass = (x) => Object.assign({ cam: 'lawn', at: Date.now(), pics: [jpg(1), jpg(2)], dark: 0.9, dim: false }, x);

test('a photo of it, the cameras and the light it uses, and night by the clock', async () => {
  const h = home({ say: () => no }), { k } = h;
  await assert.rejects(k.addPhoto(Buffer.alloc(900)), /isn't a photo/); await k.addPhoto(jpg(9)); const v = k.view(); k.stop();
  assert.deepStrictEqual([v.on, v.name, v.what, v.photos.length, v.light, v.until, v.again], [true, 'green van', 'Green van with a ladder', 1, 'n2', '21:00', '07:00']);
  assert.deepStrictEqual(v.cams.map((c) => c.on), [true, true, false], 'the road, not the bedroom');
  const at = (t) => k.night(new Date('2027-01-01T' + t + ':00').getTime()); assert.deepStrictEqual(['20:59', '21:00', '23:30', '06:59', '07:00', '12:00'].map(at), [false, true, true, true, false, false]);
  assert.strictEqual(k.file('../store.json'), null); assert.strictEqual(k.file('photo-a.jpg/..'), null);
  const bad = home({ none: true, say: () => no }); await assert.rejects(bad.k.addPhoto(jpg(9)), /no car or truck/); assert.strictEqual(bad.k.view().on, false);
});

test('the one: told at once; another: not; unsure while it goes past: once more when it has gone', async () => {
  let say = yes; const h = home({ say: () => say }), { k, seen } = h; await k.addPhoto(jpg(9)); k.stop();
  assert.strictEqual(await k.check(pass({ early: true })), 'yes'); assert.strictEqual(seen.length, 1); assert.deepStrictEqual([seen[0].name, seen[0].sure, seen[0].plate], ['Front Lawn', 'yes', 'AB123']); assert.ok(fs.existsSync(k.file(seen[0].pic)));
  await k.check(pass()); assert.strictEqual(seen.length, 1, 'the same one going past is told once');
  say = no; await k.check(pass({ at: Date.now() + 60000 })); assert.strictEqual(seen.length, 1);
  say = maybe; assert.strictEqual(await k.check(pass({ at: Date.now() + 120000, early: true })), 'maybe'); assert.strictEqual(seen.length, 1); await k.check(pass({ at: Date.now() + 120000 })); assert.strictEqual(seen.length, 2); assert.strictEqual(seen[1].sure, 'maybe');
  say = no; await k.check(pass({ at: 9, turn: true, dark: 1 })); assert.ok(h.asked[h.asked.length - 1].some((p) => /was turning.*parked/.test(p.text || ''))); say = maybe;
  const n = h.asked.length; await k.check(pass({ at: 5, dark: 0.02 })); assert.strictEqual(h.asked.length, n, 'a white one in daylight isn\'t asked about'); await k.check(pass({ at: 5, dark: 0.02, dim: true, old: true })); assert.strictEqual(h.asked.length, n + 1);
  // "Not it": shown to Google from then on, and this very one never alarms again. "That's it": it knows it from this camera too.
  say = yes; const pic = seen[1].pic; k.change({ id: seen[1].id, wrong: true }); assert.ok(!k.view().seen.some((s) => s.id === seen[1].id)); await k.check(pass({ at: seen[1].at })); assert.strictEqual(seen.length, 2); assert.ok(h.asked[h.asked.length - 1].some((p) => /NOT it/.test(p.text || ''))); assert.ok(fs.existsSync(k.file(pic)));
  k.change({ id: seen[0].id, right: true }); assert.strictEqual(k.view().photos.length, 2); await k.check(pass({ at: seen[0].at })); assert.strictEqual(seen.length, 2, 'and isn\'t told again');
  for (const p of k.view().photos) k.change({ dropPhoto: p }); assert.strictEqual(k.view().on, false); assert.strictEqual(await k.check(pass()), null);
});

test('Google not answering while it goes past: asked again after it has gone', async () => {
  let n = 0; const h = home({ say: () => { if (n++ < 1) throw new Error('busy'); return yes; } }), { k, seen } = h; await k.addPhoto(jpg(9)); k.stop();
  assert.strictEqual(await k.check(pass({ early: true })), null); assert.match(k.view().problem.error, /busy/); await k.check(pass()); assert.strictEqual(seen.length, 1); assert.strictEqual(k.view().problem, null);
});

test('an Arlo\'s recording is gone through as soon as it is there; the last two days give no alarm', async () => {
  fs.writeFileSync(path.join(dir, 'raw'), Buffer.concat(street(9, [truck]).map((f) => Buffer.from(f)))); fs.writeFileSync(path.join(dir, 'jpg'), jpg(5));
  fs.writeFileSync(sh, '#!/bin/sh\nfor last; do :; done\ncase "$*" in *rawvideo*) cat ' + dir + '/raw;; *image2pipe*) cat ' + dir + '/jpg;; *) cp ' + dir + '/jpg "$last";; esac\n', { mode: 0o755 });
  const g = await goThrough('x.mp4'); assert.strictEqual(g.list.length, 1); assert.ok(g.list[0].best.length >= 2);
  const web = http.createServer((q, r) => { r.writeHead(/gone/.test(q.url) ? 403 : 200); r.end(Buffer.alloc(5000, 1)); }); await new Promise((ok) => web.listen(0, '127.0.0.1', ok)); const url = 'http://127.0.0.1:' + web.address().port + '/';
  const h = home({ say: () => yes }), { k, seen } = h;
  try {
    await k.addPhoto(jpg(9)); k.stop(); k.d.since = Date.now() - 600000; const t = Date.now();
    const list = [{ id: 'a', cam: 'garage', at: t - 1000, url }, { id: 'b', cam: 'bed', at: t, url }, { id: 'c', cam: 'garage', at: t - 7200000, url }, { id: 'd', cam: 'garage', at: t - 9000000, url: url + 'gone' }];
    k.recordings(list); k.recordings(list); assert.ok(await until(() => seen.length && k.d.seen[0].film)); assert.strictEqual(seen.length, 1); assert.strictEqual(seen[0].name, 'Garage'); assert.ok(Math.abs(seen[0].at - t) < 9000);
    k.lookBack(); assert.ok(await until(() => !k.back.busy)); assert.strictEqual(seen.length, 1, 'no alarm for what was'); assert.deepStrictEqual([k.back.n, k.back.found, k.back.failed], [3, 2, 1]); assert.strictEqual(k.d.seen.length, 2); assert.strictEqual(k.d.seen[1].old, true);
    assert.ok(!fs.readdirSync(path.join(h.mine, 'lookout')).some((f) => /^tmp/.test(f)), 'the recordings aren\'t kept');
  } finally { web.close(); web.closeAllConnections(); }
});

test('full screen goes on for as long as it is looked at: how late the pictures are is not when to give up', async () => {
  const box = (type, ...d) => { const b = Buffer.concat(d), h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, b]); }, u = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const pic = (n) => Buffer.concat([box('moof', box('traf', box('tfhd', u(0), u(1)), box('tfdt', u(0), u(n * 1000)), box('trun', u(0x100), u(1), u(1000)))), box('mdat', u(2), Buffer.from([0x65, 9]))]);
  fs.writeFileSync(path.join(dir, 'i'), Buffer.concat([box('ftyp', Buffer.from('iso5')), box('moov', box('mdhd', u(0), u(0), u(0), u(15000)), Buffer.from('avcC'), Buffer.from([1, 0x4d, 0, 0x28]))])); for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(dir, 'p' + i), pic(i));
  fs.writeFileSync(sh, '#!/bin/sh\ncat ' + dir + '/i\nfor i in 0 1 2 3 4 5 6 7 8 9 10 11; do cat ' + dir + '/p$i; sleep 0.07; done\nexec sleep 5\n', { mode: 0o755 });
  const d = new Direct({ idleMs: 50 }), srv = http.createServer((q, r) => d.serve('c', async () => ({ url: 'rtsp://x' }), q, r).catch((e) => r.destroy(e))); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  let got = 0, over = 0; const q = http.get({ port: srv.address().port }, (r) => { r.on('data', (b) => { got += b.length; }); r.on('close', () => { over = Date.now(); }); r.on('error', () => {}); }); q.on('error', () => {});
  await until(() => got > 0); await sleep(1100); assert.strictEqual(over, 0, 'still going'); q.destroy(); d.close(); srv.close(); srv.closeAllConnections();
});

// A pretend Nanoleaf: what it was told, and what was painted on it.
async function leaf(ip, o) {
  const st = Object.assign({ on: false, bri: 35, mode: 'hs', hue: 200, sat: 60, effect: '*Solid*', painted: [], log: [] }, o), udp = dgram.createSocket('udp4'); await new Promise((r) => udp.bind(S.PORT, ip, r)); udp.on('message', (b) => st.painted.push(Array.from(b.subarray(4, 7)).join()));
  const web = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { const j = b ? JSON.parse(b) : null, out = (s, x) => { r.writeHead(s); r.end(x ? JSON.stringify(x) : ''); };
    if (q.method === 'GET') return out(200, { name: 'N', model: 'NL42', state: { on: { value: st.on }, brightness: { value: st.bri }, hue: { value: st.hue }, sat: { value: st.sat }, ct: { value: 4000 }, colorMode: st.mode }, effects: { select: st.effect, effectsList: ['Forest'] }, panelLayout: { layout: { positionData: [{ panelId: 1, x: 0, y: 0, o: 0, shapeType: 7 }, { panelId: 2, x: 100, y: 0, o: 0, shapeType: 7 }] }, globalOrientation: { value: 0 } } });
    st.log.push(JSON.stringify(j)); if (/state$/.test(q.url)) { if (j.on) st.on = j.on.value; if (j.brightness) st.bri = j.brightness.value; if (j.hue) { st.hue = j.hue.value; st.sat = j.sat.value; st.mode = 'hs'; st.effect = '*Solid*'; } return out(204); }
    if (j.select) { st.effect = j.select; st.mode = 'effect'; return out(204); } if (j.write.animType === 'extControl') { if (st.noLive) return out(400); st.effect = '*ExtControl*'; st.mode = 'effect'; return out(204); } out(200, {}); }); });
  await new Promise((r) => web.listen(16021, ip, r)); st.dev = { id: 'nanoleaf-' + ip, name: 'N', ip, port: 16021, config: { token: 't' }, info: {}, state: {} }; await A.refresh(st.dev); st.close = () => { S.stop(st.dev); udp.close(); web.close(); web.closeAllConnections(); }; return st;
}
test('the lights flash red and white, and are then just as they were: off, a colour, or an effect', async () => {
  for (const [ip, o] of [['127.0.0.141', {}], ['127.0.0.142', { on: true, effect: 'Forest', mode: 'effect' }], ['127.0.0.143', { on: true, noLive: true }]]) {
    const st = await leaf(ip, o), was = [st.on, st.bri, st.mode, st.effect, st.hue, st.sat]; if (o.effect) was.splice(4, 2);
    try {
      const a = A.flash(st.dev, 900), b = A.flash(st.dev, 900); assert.strictEqual(a, b, 'two at the same time are one'); await sleep(450); assert.strictEqual(st.on, true); assert.strictEqual(st.bri, 100); await A.refresh(st.dev); assert.strictEqual(st.dev.state.on, was[0], 'the hub doesn\'t take the signal for what somebody chose'); await a;
      if (o.noLive) assert.ok(st.log.filter((l) => /"hue":\{"value":0\},"sat":\{"value":100\}/.test(l)).length >= 1); else assert.ok(st.painted.includes('255,0,0') && st.painted.includes('255,255,255'), st.painted.slice(0, 9).join(' '));
      assert.deepStrictEqual([st.on, st.bri, st.mode, st.effect].concat(o.effect ? [] : [st.hue, st.sat]), was, ip);
    } finally { st.close(); }
  }
  const st = await leaf('127.0.0.144', { on: true }); try { const f = A.flash(st.dev, 800); await sleep(250); await A.action(st.dev, 'power', false, { save() {} }); await f; assert.strictEqual(st.on, false, 'switched off meanwhile: stays off'); } finally { st.close(); }
});
