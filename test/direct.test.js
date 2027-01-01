'use strict';
// Video straight through: real ffmpeg video in, and what a screen gets. A pretend ffmpeg plays the camera's part.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-direct-')), sh = path.join(dir, 'ff.sh');
process.env.HUB_DATA_DIR = dir;
const { Direct, boxes, isKey, codecOf } = require('../core/direct');
const box = (type, ...d) => { const b = Buffer.concat(d), h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, b]); };
const nal = (t) => Buffer.from([0, 0, 0, 2, t, 9]), pic = (t, n) => Buffer.concat([box('moof', Buffer.from([n])), box('mdat', nal(6), nal(t))]);
const init = Buffer.concat([box('ftyp', Buffer.from('iso5')), box('moov', Buffer.from('avcC'), Buffer.from([1, 0x4d, 0, 0x28]))]);

test('pieces are read whole, wherever they are cut', () => {
  const all = Buffer.concat([init, pic(0x65, 1)]), r = boxes(all.subarray(0, all.length - 3));
  assert.deepStrictEqual(r.out.map((b) => b.type), ['ftyp', 'moov', 'moof']); assert.ok(r.rest.length);
  assert.strictEqual(codecOf(r.out[1].data), 'avc1.4d0028'); assert.strictEqual(codecOf(box('moov', Buffer.from('hvcC'))), null);
  assert.ok(isKey(box('mdat', nal(6), nal(0x65)))); assert.ok(!isKey(box('mdat', nal(0x41))));
});

test('two screens share one camera connection, begin at a full picture, and it ends when they leave', async () => {
  fs.writeFileSync(path.join(dir, 'a'), Buffer.concat([init, pic(0x41, 1), pic(0x65, 2), pic(0x41, 3)])); // begins with half a picture
  fs.writeFileSync(sh, '#!/bin/sh\necho x >> ' + dir + '/starts\ncat ' + dir + '/a\nexec sleep 20\n', { mode: 0o755 });
  process.env.HUB_FFMPEG = sh;
  const d = new Direct({ idleMs: 100 });
  const srv = http.createServer((q, r) => d.serve('c', async () => ({ url: 'rtsp://x' }), q, r).catch((e) => { r.statusCode = 503; r.end(e.message); }));
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const want = Buffer.concat([init, pic(0x65, 2), pic(0x41, 3)]);
  const watch = () => new Promise((ok) => { const q = http.get({ port: srv.address().port }, (r) => { let b = Buffer.alloc(0); r.on('data', (x) => { b = Buffer.concat([b, x]); if (b.length >= want.length) ok({ b, codec: r.headers['x-codec'], q }); }); r.on('error', () => {}); }); q.on('error', () => {}); });
  const [a, b] = await Promise.all([watch(), watch()]);
  assert.ok(a.b.equals(want) && b.b.equals(want)); assert.strictEqual(a.codec, 'avc1.4d0028');
  assert.strictEqual(fs.readFileSync(dir + '/starts', 'utf8'), 'x\n', 'one connection');
  a.q.destroy(); b.q.destroy();
  for (let i = 0; i < 30 && d.feeds.size; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.strictEqual(d.feeds.size, 0);
  fs.writeFileSync(path.join(dir, 'a'), Buffer.concat([box('ftyp'), box('moov', Buffer.from('hvcC'))]));
  const no = await fetch('http://127.0.0.1:' + srv.address().port); assert.strictEqual(no.status, 503); assert.match(await no.text(), /H\.265/);
  d.close(); srv.close(); srv.closeAllConnections();
});

test('left-over ffmpegs of an earlier run are stopped, others are left alone', async () => {
  const { sweep } = require('../core/live'), cp = require('child_process'), path = require('path'), dir = path.join(path.dirname(require('../core/store').FILE), 'live');
  // stand-ins: a program called ffmpeg that just waits, with the arguments a camera would have
  const sh = (file) => cp.spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)', file], { argv0: '/usr/bin/ffmpeg', stdio: 'ignore' });
  const ours = sh(path.join(dir, 'cam', 'sub', 'index.m3u8')), other = sh('/somewhere/else.mp4');
  await new Promise((r) => setTimeout(r, 300));
  const gone = new Promise((r) => ours.on('exit', () => r(true)));
  assert.strictEqual(sweep(), 1); assert.strictEqual(await gone, true); assert.strictEqual(other.exitCode, null); other.kill('SIGKILL');
});

test('time stamps that come in bunches are evened out, at the same speed, with no holes', () => {
  const { Even } = require('../core/direct');
  for (const [name, at] of [['pairs', (n) => Math.floor(n / 2) * 12000 + (n % 2) * 600], ['wobble', (n) => n * 6000 + ((n * 7919) % 100) * 50], ['even', (n) => n * 6000], ['clock jumps', (n) => n * 6000 + (n > 200 ? 9e6 : 0) - (n > 300 ? 2e7 : 0)]]) {
    const e = new Even(90000); let end = null, worst = 0; const T0 = 5000;
    for (let n = 0; n < 600; n++) {
      const x = e.next(T0 + at(n));
      if (end != null) assert.strictEqual(x.t, end, name + ': no holes'); end = x.t + x.dur;
      if (n > 60) worst = Math.max(worst, Math.abs(x.dur - 6000));
    }
    assert.ok(worst < 1300, name + ' evenly spaced: ' + worst); assert.ok(Math.abs(end - T0 - 600 * 6000) < 14000, name + ' keeps the camera\'s speed: ' + (end - T0 - 600 * 6000));
  }
});

// "The cameras have got a big delay on them": every screen gets the pictures as they come, out of the one stream that runs anyway.
test('a stream that runs anyway goes straight to the screens too, carries on when the camera is asked again, and is let go of when they leave', { timeout: 15000 }, async () => {
  const { Live } = require('../core/live'), EventEmitter = require('events'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fs.writeFileSync(path.join(dir, 'a'), Buffer.concat([init, pic(0x65, 2), pic(0x41, 3)])); fs.rmSync(dir + '/starts', { force: true });
  fs.writeFileSync(sh, '#!/bin/sh\nfor a; do last="$a"; done\ncase "$*" in *" -i "*) ;; *) exit 0;; esac\necho x >> ' + dir + '/starts\ncat ' + dir + '/a\nprintf "#EXTM3U\\n" >> "$last"\ni=0; while [ $i -lt 100 ]; do [ -f ' + dir + '/cut ] && { rm ' + dir + '/cut; exit 0; }; sleep 0.05; i=$((i+1)); done\n', { mode: 0o755 });
  process.env.HUB_FFMPEG = sh; let hold = null;
  const dev = { id: 'g', name: 'G', adapter: 'x', caps: ['live'], info: { cloud: true } }, l = new Live({ get: () => dev, adapters: { x: { liveSource: async () => { if (hold) await hold; return { url: 'rtsp://10.0.0.1/ok' }; } } } });
  const screen = () => { const r = new EventEmitter(); return Object.assign(r, { got: [], writeHead: (n, h) => { r.codec = h['X-Codec']; }, write: (b) => r.got.push(b), end: () => { r.over = true; } }); }, all = (r) => Buffer.concat(r.got), until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await wait(50); assert.ok(f()); };
  try {
    const a = screen(), b = screen(); await Promise.all([l.serveDirect('g', 'main', {}, a), l.serveDirect('g', 'sub', {}, b), l.ensure('g', 'sub')]);
    const first = Buffer.concat([init, pic(0x65, 2), pic(0x41, 3)]); await until(() => all(a).length >= first.length && all(b).length >= first.length);
    assert.ok(all(a).equals(first)); assert.strictEqual(b.codec, 'avc1.4d0028'); assert.strictEqual(fs.readFileSync(dir + '/starts', 'utf8'), 'x\n', 'the camera is asked once for all of it');
    fs.writeFileSync(dir + '/cut', ''); await until(() => all(a).length > first.length + 20);
    assert.ok(!a.over); assert.ok(all(a).subarray(first.length).equals(Buffer.concat([pic(0x65, 2), pic(0x41, 3)])), 'the same screen plays on, without a second beginning');
    const s = l.streams.get('g/sub'); s.seen = 0; l._reap(); assert.strictEqual(l.streams.size, 1, 'watched'); a.emit('close'); b.emit('close'); s.seen = 0; l._reap(); assert.strictEqual(l.streams.size, 0);
    hold = new Promise(() => {}); const c = screen(), p = l.serveDirect('g', 'sub', {}, c); await wait(50); c.emit('close'); await assert.rejects(p, /gone/); l.streams.get('g/sub').seen = 0; l._reap(); assert.strictEqual(l.streams.size, 0, 'a screen that left while it was starting');
  } finally { l.close(); }
  const { Even } = require('../core/direct'), e = new Even(90000); let end; for (let n = 0; n < 50; n++) { const x = e.next(n * 6000); end = x.t + x.dur; } e.jump(); assert.strictEqual(e.next(0).t, end); e.jump(); const y = e.next(400000); assert.ok(Math.abs(y.dur - 6000) < 1500);
});

test('how late the pictures reach the hub: from the promptest one, and anew after a new start', () => {
  const d = new Direct(), f = d.feed('l'), told = [], real = Date.now; let now = 1e9; Date.now = () => now; f.viewers.add({ tell: (o) => told.push(o.late) });
  try {
    for (let i = 0; i < 40; i++) { d._lateness(f, i / 10); now += 100; } assert.ok(f.late < 0.01 && !f.lateFrom);
    now += 6000; d._lateness(f, 4); assert.ok(Math.abs(f.late - 6) < 0.01 && f.lateFrom === now); assert.strictEqual(told.pop(), 6);
    now += 10; d._lateness(f, 10.01); assert.ok(f.late < 0.01 && !f.lateFrom, 'caught up');
    d.again(f); now += 5000; d._lateness(f, 3); assert.strictEqual(f.late, 0);
  } finally { Date.now = real; }
});

// "They're like so far behind" (a phone, 13.6 s, 1 January 2027): a screen says what it has got, and one that falls behind leaves out what it missed.
test('a screen that falls behind skips to now, at a full picture; one that says nothing is left alone', () => {
  const { socketOut } = require('../core/direct'), EventEmitter = require('events'), d = new Direct(), f = d.feed('b'), real = Date.now; let now = 1e9; Date.now = () => now;
  const mk = () => { const ws = Object.assign(new EventEmitter(), { readyState: 1, bufferedAmount: 0, got: [], send(b) { if (typeof b !== 'string') this.got.push(b); } }); const o = socketOut(ws, true); o.since = now; f.viewers.add(o); return ws; };
  const a = mk(), quiet = mk(), say = (ws) => ws.emit('message', Buffer.from('{"got":' + ws.got.length + '}')), n = () => a.got.length; try {
    f.codec = 'x'; d._take(f, pic(0x65, 1)); say(a); for (let i = 0; i < 80; i++) { now += 100; d._take(f, pic(0x41, 2)); say(a); } assert.strictEqual(n(), 81, 'a good one gets all of it');
    for (let i = 0; i < 40; i++) { now += 100; d._take(f, pic(0x41, 3)); } const stop = n(); assert.ok(stop >= 81 + 24 && stop <= 81 + 28, 'after two and a half seconds without a word nothing more: ' + stop);
    now += 100; d._take(f, pic(0x65, 4)); assert.strictEqual(n(), stop, 'still behind'); say(a); now += 100; d._take(f, pic(0x41, 5)); assert.strictEqual(n(), stop, 'not in the middle'); d._take(f, pic(0x65, 6)); d._take(f, pic(0x41, 7)); assert.strictEqual(n(), stop + 2);
    assert.strictEqual(quiet.got.length, 80 + 1 + 40 + 5 - 1 - 0, 'an older page doesn\'t say, and gets all'); a.emit('message', Buffer.from('nonsense')); a.emit('message', Buffer.from('null'));
  } finally { Date.now = real; }
});

// "Front lawn camera very glitchy" (1 January 2027): the hub's own watching took the camera's big picture all day long, next to the small one on the screen.
test('a camera on the Wi-Fi gives one stream at a time: the small one while it is on a screen or can\'t keep up, and nothing is missed in between', { timeout: 30000 }, async () => {
  const { Live } = require('../core/live'), { Watch } = require('../core/lookout'), EventEmitter = require('events'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fs.writeFileSync(path.join(dir, 'a'), Buffer.concat([init, pic(0x65, 2), pic(0x41, 3)])); fs.writeFileSync(path.join(dir, 'p'), pic(0x65, 4));
  fs.writeFileSync(sh, '#!/bin/sh\nfor a; do last="$a"; done\ncase "$*" in *rawvideo*) while [ "$(head -c 36 | wc -c)" -eq 36 ]; do head -c 14400 /dev/zero || exit; done;; *" -i "*) ;; *) exit 0;; esac\ncat ' + dir + '/a\ncase "$last" in *m3u8) printf "#EXTM3U\\n" >> "$last";; esac\ni=0; while [ $i -lt 300 ]; do cat ' + dir + '/p || exit; sleep 0.1; i=$((i+1)); done\n', { mode: 0o755 });
  process.env.HUB_FFMPEG = sh; const asked = [], dev = { id: 'c', name: 'Lawn', adapter: 'x', caps: ['live'], info: {} }, l = new Live({ get: () => dev, adapters: { x: { liveSource: async (d, q) => { asked.push(q); return { url: 'rtsp://10.0.0.1/' + q }; } } } });
  const open = () => [...l.direct.feeds.keys(), ...l.streams.keys()].join(' '), until = async (f, why) => { for (let i = 0; i < 160 && !f(); i++) await wait(50); assert.ok(f(), why + ': ' + open()); };
  const screen = Object.assign(new EventEmitter(), { writeHead() {}, n: 0, write() { this.n++; }, end() {} }), w = new Watch({ live: l, looks: () => false, note() {} }, 'c'); let out = 0;
  const pulse = setInterval(() => { if (w.at && Date.now() - w.at > 2500) out++; }, 100);
  try {
    await until(() => w.state === 'watching', 'it is watched'); assert.strictEqual(open(), 'c/main'); assert.ok(l.watched('c') === false);
    await l.serveDirect('c', 'sub', {}, screen); await until(() => open() === 'c/sub' && w.run.q === 'sub', 'on a screen: only the small one'); await until(() => screen.n > 8, 'the screen has its pictures'); assert.ok(l.watched('c'));
    screen.emit('close'); l._watched(); await wait(100); process.env.HUB_LIVE_DONE_MS = '300'; l.done('c', 'sub'); await until(() => !l.watched('c'), 'let go of at once'); delete process.env.HUB_LIVE_DONE_MS; assert.strictEqual(open(), 'c/sub', 'not before its own runs'); await until(() => w.run.q === 'main', 'nobody looks: the big one again'); l._reap(); await until(() => open() === 'c/main', 'and only that');
    w.rough = Array(5).fill(Date.now()); w.run.came = Date.now() - 2000; await until(() => w.easy > Date.now(), 'it comes in bursts'); await until(() => open() === 'c/low' && w.run.q === 'low', 'then the small one'); assert.deepStrictEqual(asked, ['main', 'sub', 'main', 'low']); assert.strictEqual(out, 0, 'watched without a gap');
    const f = w.still(); assert.ok(fs.readFileSync(f).subarray(0, init.length).equals(init)); fs.unlinkSync(f);
  } finally { clearInterval(pulse); w.stop(); l.close(); }
});

// "The cameras look a lot better in the Tapo app than mine" (1 January 2027): the screens get the sharp picture the hub has anyway, and the small one only while that doesn't come smoothly.
test('a screen gets the sharp picture out of the one stream that is there anyway; the small one while it does not come smoothly, or there is none', { timeout: 30000 }, async () => {
  const { Live } = require('../core/live'), { Watch } = require('../core/lookout'), EventEmitter = require('events'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fs.writeFileSync(path.join(dir, 'a'), Buffer.concat([init, pic(0x65, 2), pic(0x41, 3)])); fs.writeFileSync(path.join(dir, 'p'), pic(0x65, 4));
  fs.writeFileSync(sh, '#!/bin/sh\nfor a; do last="$a"; done\ncase "$*" in *rawvideo*) while [ "$(head -c 36 | wc -c)" -eq 36 ]; do head -c 14400 /dev/zero || exit; done;; *" -i "*) ;; *) exit 0;; esac\ncase "$*" in *nope*) exit 1;; esac\ncat ' + dir + '/a\ncase "$last" in *m3u8) printf "#EXTM3U\\n" >> "$last";; esac\ni=0; while [ $i -lt 300 ]; do cat ' + dir + '/p || exit; sleep 0.1; i=$((i+1)); done\n', { mode: 0o755 });
  process.env.HUB_FFMPEG = sh; const devs = { c: { info: {} }, n: { info: { bad: true } }, arlo: { info: { cloud: true } }, bat: { info: { battery: true } } }; for (const k in devs) Object.assign(devs[k], { id: k, name: k, adapter: 'x', caps: ['live'] });
  const l = new Live({ get: (id) => devs[id], adapters: { x: { liveSource: async (d, q) => ({ url: 'rtsp://10.0.0.1/' + (d.info.bad && q === 'main' ? 'nope' : q) }) } } });
  const open = () => [...l.direct.feeds.keys(), ...l.streams.keys()].join(' '), until = async (f, why) => { for (let i = 0; i < 160 && !f(); i++) await wait(50); assert.ok(f(), why + ': ' + open()); };
  const mk = () => Object.assign(new EventEmitter(), { n: 0, said: [], writeHead(c, h) { this.kind = h['X-Picture']; }, write() { this.n++; }, tell(o) { this.said.push(o); }, end() { this.over = true; } }), w = new Watch({ live: l, looks: () => false, note() {} }, 'c');
  try {
    assert.deepStrictEqual(['c', 'arlo', 'bat', 'none'].map((x) => l.best(x)), ['main', 'sub', 'sub', 'sub']);
    await until(() => w.state === 'watching', 'it is watched'); const a = mk(), b = mk(); await l.serveDirect('c', 'best', {}, a); await l.serveDirect('c', 'best', {}, b); await until(() => a.n > 4 && b.n > 4, 'both get pictures');
    assert.strictEqual(a.kind, 'main'); assert.ok(l.sharp('c')); await wait(1200); assert.strictEqual(open(), 'c/main', 'one stream for the hub and both screens'); assert.strictEqual(w.run.q, 'main'); const f = l.direct.feeds.get('c/main');
    const go = (x) => x.said.filter((o) => o.go).length; l.direct.hole(f, 1000); l.direct.hole(f, 1000); assert.strictEqual(l.best('c'), 'main', 'twice is nothing yet'); l.direct.hole(f, 1000); assert.strictEqual(l.best('c'), 'sub'); assert.strictEqual(go(a), 1); assert.strictEqual(go(b), 1);
    const r = l._rough('c'), first = r.until - Date.now(); assert.ok(first > 19 * 60000 && first <= 20 * 60000);
    const a2 = mk(), b2 = mk(); await l.serveDirect('c', 'best', {}, a2); assert.strictEqual(a2.kind, 'sub'); a.emit('close'); await l.serveDirect('c', 'best', {}, b2); b.emit('close'); await until(() => open() === 'c/sub' && w.run.q === 'sub', 'all on the small one');
    r.until = Date.now() - 1; assert.strictEqual(l.best('c'), 'main', 'later the sharp one again'); for (let i = 0; i < 3; i++) l._hole({ key: 'c/main', viewers: new Set() }, 900); assert.ok(r.until - Date.now() > 39 * 60000, 'and longer when it still can\'t');
    l._hole({ key: 'c/low', viewers: new Set() }, 9000); assert.strictEqual(l.rough.size, 1, 'the small one says nothing about it');
    const n = mk(); await l.serveDirect('n', 'best', {}, n); assert.strictEqual(n.kind, 'sub', 'no sharp one: the small one'); assert.strictEqual(l.best('n'), 'sub'); assert.strictEqual(l.status('n', 'sub').best, 'sub'); n.emit('close');
  } finally { w.stop(); l.close(); }
});

test('pictures that stay away, come later and later, or stop are told of; the hub being held up itself is not', () => {
  const holes = [], d = new Direct({ hole: (f, ms) => holes.push(ms) }), f = d.feed('h/main'), real = Date.now; let now = real() - 3600000; Date.now = () => now; f.codec = 'x';
  try {
    d._take(f, pic(0x65, 1)); for (let i = 0; i < 20; i++) { now += 100; d._take(f, pic(0x41, 1)); } assert.deepStrictEqual(holes, []); now += 1300; d._take(f, pic(0x41, 1)); assert.deepStrictEqual(holes, [1300]);
    for (let i = 0; i < 40; i++) { now += 100; d._lateness(f, i / 10); } for (let i = 0; i < 40; i++) { now += 200; d._lateness(f, 4 + i / 10); } assert.strictEqual(holes.length, 1 + 1, 'four seconds late and getting later'); 
    f.fed = false; f.viewers.add({ along: true, end() {} }); const g = d.feed('g/main'); Object.assign(g, { fed: false, came: 1 }); g.viewers.add({ end() {} }); d._end(f, new Error('x')); assert.strictEqual(holes.length, 2); d._end(g, new Error('The camera stopped')); assert.strictEqual(holes.length, 3);
    const told = [], v = { wait: () => 2, since: now - 9000, tell: (o) => told.push(o), write() {} }, e = d.feed('e/main'), s = d.feed('e/sub'); for (const x of [e, s]) { x.codec = 'x'; x.viewers.add(v); } d._take(s, pic(0x65, 1)); assert.strictEqual(told.length, 0); d._take(e, pic(0x65, 1)); d._take(e, pic(0x41, 1)); assert.deepStrictEqual(told, [{ go: 'sub', mine: true }], 'a screen that can\'t keep up hears it once');
  } finally { Date.now = real; }
});
