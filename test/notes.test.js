'use strict';
// Notes on the home screen: the words always fit (public/notes.js), what counts as a love note, and what the hub keeps (core/notes.js).
const test = require('node:test'), assert = require('node:assert');
const N = require('../public/notes'), SH = require('../public/noteshapes'), { Notes } = require('../core/notes');
const wide = (w) => Array.from(w).length * 0.56, m = (t) => { const words = t.split(' '); return { words, widths: words.map(wide), space: 0.26, by: wide('Mum · 25 min ago') }; };
const SHORT = 'Back at 5', MID = 'Gone to netball with the kids, back at five. Dinner is in the oven, please turn it off at six', LONG = (MID + '. ').repeat(6).trim().slice(0, 600), BOARD = { w: 1176, h: 671 };
function inside(o, kind, W, H, r) {
  let end = 0;
  r.lines.forEach(([a, b], i) => {
    const w = o.widths.slice(a, b).reduce((x, y) => x + y, 0) + (b - a - 1) * o.space, top = r.top + i * r.lh;
    assert.ok(w * r.f <= N.room(kind, W, H, top, top + r.lh) + 0.01, kind + ' ' + W + 'x' + H + ' line ' + i); assert.strictEqual(a, end); end = b;
  });
  assert.strictEqual(end, o.words.length, 'every word is there');
  const t = r.top + r.lines.length * r.lh; assert.ok(o.by * r.bf <= N.room(kind, W, H, t, t + r.bh) + 0.01, 'the line under it too');
}
test('the words fit inside at any size, in a note and in every shape', () => {
  for (const t of [SHORT, MID, LONG]) for (const kind of ['note'].concat(SH.ids)) for (let w = 160; w <= 1100; w += 47) for (const q of kind !== 'note' ? [1 / SH.all[kind].ratio] : [0.4, 0.7, 1.3]) {
    const o = m(t), h = Math.max(80, Math.min(671, w * q)), r = N.fit(o, kind, w, h); if (r) inside(o, kind, w, h, r); else assert.ok(t !== SHORT && w * h < (t === LONG ? 130000 : 30000), kind + ' ' + w + 'x' + h + ' has no fit');
  }
});
test('a longer note is a bigger note, up to the whole screen, and bigger notes have bigger words', () => {
  for (const kind of ['note'].concat(SH.ids)) {
    const s = [SHORT, MID, LONG].map((t) => N.size(m(t), kind, BOARD, 40)); assert.ok(s[0].w < s[1].w && s[1].w < s[2].w, kind + JSON.stringify(s));
    for (const x of s) assert.ok(x.w <= BOARD.w && x.h <= BOARD.h);
    assert.ok(N.fit(m(LONG), kind, s[2].w, s[2].h).f > 15, kind); assert.ok(N.fit(m(MID), kind, 600, 600).f > N.fit(m(MID), kind, 300, 300).f);
  }
  assert.ok(N.size(m(LONG), 'note', BOARD, 40).w > BOARD.w * 0.75);
});
test('a note finds a free place, and covers as little as it can when there is none', () => {
  const taken = [{ left: 0, top: 0, right: 500, bottom: 260 }, { left: 0, top: 560, right: 700, bottom: 671 }], p = N.spot(300, 200, BOARD, taken, { x: 0, y: 200 });
  assert.strictEqual(p.over, 0); assert.ok(p.y >= 260 && p.y + 200 <= 560); const big = N.spot(1176, 671, BOARD, taken, { x: 0, y: 200 }); assert.ok(big.x === 0 && big.y === 0 && big.over > 0);
});
test('love notes are told from ordinary ones that say love', () => {
  for (const t of ['I love you', 'Love you!', 'love you to the moon and back', 'Luv u xx', 'Love you, don\'t forget the bins', 'I miss you', 'Happy anniversary my darling', 'You are my sunshine', 'Have a great day ❤️', 'I ❤️ you', 'Lots of love, Dad', 'Good night sweetheart', 'You\'re so beautiful', 'Arohanui', 'We love you Mum', 'I love my wife', 'xoxo', 'Have a good day. Love from Daniel', 'I love you so much, thank you for everything you do for us'])
    assert.ok(N.isLove(t), 'should be a love note: ' + t);
  for (const t of ['Love to get milk', 'I\'d love you to clean the car', 'Would love you to get some milk', 'would really love a coffee', 'Gone to netball, back at 5', 'The kids love pizza', 'Love Island is on at 8', 'I love this song', 'love your lunch box, bring it home', 'Get milk ❤️', 'Don\'t miss your dentist appointment', 'Buy honey and babe magazine', 'Glove is in the car', 'We\'d love you both to come at 6', 'Lovely dinner is in the oven', 'Love it if someone fed the cat', 'Love you to pick up the kids', 'Don\'t miss the bus', ''])
    assert.ok(!N.isLove(t), 'should be an ordinary note: ' + t);
});
test('the hub keeps the place, size and look of a note, and the notes there already', () => {
  const db = { notes: [{ id: 'old', text: 'An old one', from: '', colour: 'yellow', at: 1 }] }; let saved = 0; const n = new Notes({ load: () => db, save: () => { saved++; } });
  n.change({ places: [{ id: 'old', pos: { x: 150, y: -3 }, size: { w: 40, h: 50 }, top: true }, { id: 'nobody', pos: { x: 1, y: 1 } }, null] }, new Date(500));
  assert.deepStrictEqual(n.list()[0], { id: 'old', text: 'An old one', from: '', colour: 'yellow', at: 1, pos: { x: 100, y: 0 }, size: { w: 40, h: 50 }, top: 500 }); assert.strictEqual(saved, 1);
  n.change({ places: [{ id: 'old', pos: { x: 'a', y: 2 }, size: { w: 5 } }] }); assert.deepStrictEqual(n.list()[0].pos, { x: 100, y: 0 });
  n.change({ id: 'old', text: ' New   words ', look: 'star' }); assert.strictEqual(n.list()[0].text, 'New words'); assert.strictEqual(n.list()[0].look, 'star'); assert.ok(n.list()[0].size, 'a size set by hand stays');
  n.change({ id: 'old', look: '', size: null }); assert.ok(!('look' in n.list()[0]) && !('size' in n.list()[0]));
  assert.throws(() => n.change({ id: 'old', text: ' ' })); assert.throws(() => n.change({ id: 'gone', text: 'x' }), /gone/);
  assert.strictEqual(n.add({ text: 'x'.repeat(900), look: 'red' }).text.length, 600); assert.strictEqual(n.add({ text: 'a', look: 'blue' }).look, undefined);
});
test('ten looks to choose from, and one heart: what was red or pink is that heart now', () => {
  assert.strictEqual(SH.ids.length, 9); assert.deepStrictEqual(['red', 'pink', 'heart', 'note', 'cat', 'blue', undefined].map(SH.of), ['heart', 'heart', 'heart', 'note', 'cat', '', '']);
  for (const id of SH.ids) { const o = SH.all[id]; assert.ok(o.reach.length === 101 && Math.max(...o.reach) > 0.3 && Math.max(...o.reach) <= 0.5001 && !/NaN|undefined/.test(o.d + o.box), id); }
});
test('a photo note shows the whole picture and every word, at any size and on any board', () => {
  for (const t of ['', SHORT, MID, LONG]) for (const ratio of [4 / 3, 16 / 9, 3 / 4, 1]) for (const board of [BOARD, { w: 900, h: 500 }]) for (const W of [60, 180, 300, 450, 800, 3000]) {
    const o = t ? m(t) : { words: [], widths: [], space: 0.26, by: 6 }, s = N.photoSize(o, ratio, board, W), r = N.photoFit(o, ratio, s.w, s.h), at = [t.length, ratio, W].join(' ');
    assert.ok(s.w <= board.w && s.h <= board.h + 0.01, at); assert.ok(r.h <= s.h + 0.01, at + ': fits its own box');
    if (t !== LONG) assert.ok(!r.cut && Math.abs(r.pic.w / r.pic.h - ratio) < 0.02, at + ': the whole picture');
    let end = 0; r.lines.forEach(([a, b]) => { assert.strictEqual(a, end); end = b; assert.ok((o.widths.slice(a, b).reduce((x, y) => x + y, 0) + (b - a - 1) * o.space) * r.f <= s.w - 27.9, at); }); assert.strictEqual(end, o.words.length, at);
    assert.ok(r.top >= r.pic.y + r.pic.h && r.top + r.lines.length * r.lh + r.bh <= s.h + 0.01, at + ': the words are under it, inside the frame'); if (t && s.w > 250) assert.ok(r.f >= 14, at);
  }
  assert.ok(N.photoSize(m(SHORT), 4 / 3, BOARD, 500).w > N.photoSize(m(SHORT), 4 / 3, BOARD, 300).w);
});
test('a photo in a shape: the words lie on a band over its foot, inside the note, at any size', () => {
  for (const kind of SH.ids) for (const t of ['', SHORT, MID, LONG]) for (const W of [160, 360, 700, 3000]) {
    const o = t ? m(t) : { words: [], widths: [], space: 0.26, by: 6 }, s = N.photoSize(o, 4 / 3, BOARD, W, kind), r = N.photoFit(o, 4 / 3, s.w, s.h, kind), at = [kind, t.length, W].join(' '), c = r.cap;
    assert.ok(s.w <= BOARD.w && s.h <= BOARD.h + 0.01 && r.h <= s.h + 0.01, at); assert.ok(Math.abs(r.pic.w / r.pic.h - SH.all[kind].ratio) < 0.01, at + ': its shape'); assert.ok(c.x >= -0.01 && c.x + c.w <= s.w + 0.01 && c.y + c.h <= s.h + 0.01 && c.y < r.pic.h, at);
    r.lines.forEach(([a, b], i) => { const w = (o.widths.slice(a, b).reduce((x, y) => x + y, 0) + (b - a - 1) * o.space) * r.f; assert.ok(w <= c.w - 30 && r.top + i * r.lh >= c.y && r.top + (i + 1) * r.lh <= c.y + c.h, at + ' line ' + i); }); assert.strictEqual(r.lines.length ? r.lines[r.lines.length - 1][1] : 0, o.words.length, at);
  }
});
test('closing a photo note deletes its picture, and no picture is ever left without a note', () => {
  const fs = require('fs'), path = require('path'), dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'notephotos-')), db = { notes: [{ id: 'old', text: 'An old one', from: '', at: 1 }] };
  const store = { load: () => db, save: () => {}, FILE: path.join(dir, 'store.json') }, n = new Notes(store), pics = () => { try { return fs.readdirSync(path.join(dir, 'notephotos')).sort(); } catch (e) { return []; } }, jpg = (x) => Buffer.from([0xff, 0xd8, 1, x]);
  const a = n.add({ text: '', from: 'Mum', ratio: 1.5 }, null, jpg(1)), b = n.add({ text: 'Hi' }, null, jpg(2));
  assert.deepStrictEqual(pics(), [a.photo, b.photo].sort()); assert.strictEqual(a.ratio, 1.5); assert.strictEqual(fs.readFileSync(n.photoFile(b.photo))[3], 2);
  n.remove(a.id); assert.deepStrictEqual(pics(), [b.photo]); assert.strictEqual(n.list().length, 2);
  n.change({ id: b.id, look: 'star', heads: [[0.1, 0.2, 0.3, 0.4], 'x', [1, 2, 3], [0.5, 0.5, -1, 0.2]] }); assert.deepStrictEqual(b.heads, [[0.1, 0.2, 0.3, 0.4]]); n.change({ id: 'old', heads: [[0.1, 0.2, 0.3, 0.4]] }); assert.ok(!('heads' in n.list().find((x) => x.id === 'old')), 'only with a photo');
  const was = b.photo; n.change({ id: b.id, text: '' }, null, jpg(3)); assert.notStrictEqual(b.photo, was); assert.deepStrictEqual(pics(), [b.photo], 'another photo: the first one goes'); assert.strictEqual(b.text, ''); assert.ok(!('heads' in b), 'other heads in another photo');
  n.change({ id: 'old', text: 'An old one' }, null, jpg(4)); assert.strictEqual(pics().length, 2); n.remove('old');
  for (let i = 0; i < 12; i++) n.add({ text: 'note ' + i }); assert.deepStrictEqual(pics(), [], 'pushed off the end by newer notes');
  assert.throws(() => n.add({ text: 'x' }, null, Buffer.from('<html>')), /photo/); assert.throws(() => n.add({ text: ' ' })); assert.deepStrictEqual(pics(), []);
  // The hub stopped halfway, or older settings were put back.
  const c = n.add({ text: 'With words' }, null, jpg(5)), d = n.add({}, null, jpg(6)), e = n.add({ text: 'Stays' }, null, jpg(7));
  fs.writeFileSync(path.join(dir, 'notephotos', 'aaaaaaaaaaaaaaaa.jpg'), 'left behind'); fs.unlinkSync(n.photoFile(c.photo)); fs.unlinkSync(n.photoFile(d.photo)); n.tidy();
  assert.deepStrictEqual(pics(), [e.photo]); assert.ok(!n.list().some((x) => x.id === d.id)); assert.ok(!('photo' in n.list().find((x) => x.id === c.id)));
  for (const bad of ['../store.json', '/etc/passwd', 'x.jpg', '', null]) assert.strictEqual(n.photoFile(bad), null);
  // Not in the nightly copies, nor in the folder that Syncthing carries to other devices.
  fs.writeFileSync(store.FILE, JSON.stringify(db)); const shared = path.join(dir, 'HomeHub'); fs.mkdirSync(shared); const B = new (require('../core/backup').Backup)(store); B.sharedDir = shared; B.make(new Date());
  const every = (p) => fs.readdirSync(p, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? every(path.join(p, x.name)) : [path.relative(dir, path.join(p, x.name))]));
  assert.deepStrictEqual(every(dir).filter((f) => /\.jpg$/.test(f)), [path.join('notephotos', e.photo)]);
  n.remove(e.id); assert.deepStrictEqual(every(dir).filter((f) => /\.jpg$/.test(f)), []); fs.rmSync(dir, { recursive: true });
});
test('the photo never waits for the page to be idle: that was a white screen for seconds', () => {
  const s = require('fs').readFileSync(require('path').join(__dirname, '../public/selfie.js'), 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''); assert.ok(!/toBlob|convertToBlob|requestIdleCallback/.test(s));
});
