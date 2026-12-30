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
