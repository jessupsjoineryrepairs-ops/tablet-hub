'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const looks = require('../public/looks');
const css = ['style.css', 'phone.css'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('themes: ten of them, and the usual one changes nothing', () => {
  assert.strictEqual(looks.list.length, 10); assert.strictEqual(new Set(looks.list.map((l) => l.id)).size, 10);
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
