'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const looks = require('../public/looks');
const css = ['style.css', 'phone.css'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('themes: many of them, and the usual one changes nothing', () => {
  assert.strictEqual(looks.list.length, 26); for (const k of ['id', 'name']) assert.strictEqual(new Set(looks.list.map((l) => l[k])).size, 26);
  assert.strictEqual(looks.tint(css, 'purple'), css); assert.strictEqual(looks.tint(css, 'nonsense'), css);
  assert.ok(looks.has('forest') && !looks.has('nonsense'));
});

test('themes: no purple is left behind, only colours change, and words stay readable', () => {
  for (const { id } of looks.list.slice(1)) {
    const out = looks.tint(css, id), bare = (t) => t.replace(/#[0-9a-f]{6}\b/gi, '#').replace(/rgba?\(\d+,\s*\d+,\s*\d+/g, 'rgb');
    assert.strictEqual(bare(out), bare(css), id + ' touched something else');
    for (const c of ['#6d5ef0', '#8b7cff', '#060919', '#0c1030']) assert.ok(!out.includes(c), id + ' ' + c);
    assert.ok(out.includes('--bad: #b42318') && out.includes('#34d399'), 'red and green still mean something');
    const [btn, back, muted, pale] = ['#6d5ef0', '#0c1030', '#8ea8c3', '#b9b0ff'].map((c) => looks.tint(c, id));
    assert.ok(contrast('#ffffff', btn) > 3, id + ' button ' + contrast('#ffffff', btn)); assert.ok(contrast(muted, back) > 5, id); assert.ok(contrast(pale, back) > 6, id); assert.ok(lum(back) < 0.02, id);
  }
  assert.strictEqual(looks.tint('color:#4285f4', 'gold'), 'color:#4285f4', 'Google\'s own blue');
});

test('a different theme every day: once a day, none twice before all had their turn, Christmas only in December', () => {
  const { next } = require('../core/lookday'), s = { look: 'gold', lookHad: [] }, seen = [], at = (d, h) => new Date(2027, 0, d, h);
  for (let d = 1; d <= 24; d++) { assert.strictEqual(d > 1 ? next(s, at(d, 3)) : null, null, 'not before four'); const l = next(s, at(d, 4)); assert.ok(l && l === s.look); assert.strictEqual(next(s, at(d, 23)), null); seen.push(l); }
  assert.strictEqual(new Set(seen.concat('gold')).size, 25); assert.ok(!seen.includes('christmas'));
  const again = next(s, at(25, 9)); assert.ok(again && again !== seen[23]);
  for (let i = 0; i < 40; i++) { const id = next({}, at(1, 9)); assert.ok(looks.list.findIndex((l) => l.id === id) >= 10, 'a newer one first'); }
  assert.strictEqual(next({ lookDaily: false }, at(1, 9)), null);
  assert.strictEqual(next({ look: 'gold', lookHad: looks.list.map((l) => l.id).filter((x) => x !== 'christmas') }, new Date(2026, 11, 5, 9)), 'christmas');
});
