'use strict';
// Menus that open from a widget: where they go (menuPlace in app.js), and class names that already mean something else.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), app = read('app.js'), css = read('style.css');
function place(W, H, r, wide = 1204, high = 753) {
  const a = app.indexOf('  function menuPlace('), box = { window: { innerWidth: wide, innerHeight: high }, Math }; vm.runInNewContext(app.slice(a, app.indexOf('  function popOpen(')) + 'this.f = menuPlace;', box);
  const p = { offsetWidth: W, offsetHeight: H, style: {} }; box.f(p, { getBoundingClientRect: () => ({ left: r[0], top: r[1], width: r[2], height: r[2], right: r[0] + r[2], bottom: r[1] + r[2] }) });
  const s = p.style, n = parseInt, top = s.top === 'auto' ? high - n(s.bottom) - H : n(s.top); return { left: n(s.left), top, right: n(s.left) + W, bottom: top + H, stays: s.top === 'auto' };
}
test('a menu opens against its widget, on the screen, and never over it when there is room', () => {
  const low = place(372, 384, [180, 660, 76]); assert.deepStrictEqual([low.bottom, low.left, low.stays], [650, 32, true]);
  assert.strictEqual(place(420, 520, [48, 660, 76]).bottom, 650, 'the heat pump too'); assert.strictEqual(place(372, 384, [600, 80, 108]).top, 198, 'near the top: under it');
  for (const [W, H] of [[372, 384], [420, 520], [372, 640]]) for (let x = 14; x < 1100; x += 60) for (let y = 66; y < 660; y += 40) {
    const m = place(W, H, [x, y, 76]); assert.ok(m.left >= 8 && m.right <= 1196 && m.top >= 8 && m.bottom <= 745, [W, H, x, y] + ' ' + JSON.stringify(m));
    assert.ok(m.bottom <= y || m.top >= y + 76 || m.right <= x || m.left >= x + 76, 'over its widget ' + [W, H, x, y]);
  }
  const phone = place(360, 384, [20, 700, 76], 384, 800); assert.ok(phone.left >= 8 && phone.right <= 376 && phone.bottom <= 690);
});
test('the night layer\'s name is not used on a menu: it pulled one with all its lights off down to the bottom of the screen', () => {
  assert.match(css, /^\.dim \{ position: fixed;/m); for (const f of ['app.js', 'card.js']) assert.doesNotMatch(read(f), /classList\.\w+\('dim'/);
});
test('the PIN pad has no ✕; a tap beside it is the way out', () => {
  const pad = /<div id="pinPad"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(read('index.html'))[0]; assert.ok(!/class="close"|×/.test(pad) && /data-pin-key="ok"/.test(pad)); assert.match(app, /if \(e\.target === \$\('pinPad'\)\) return endPin\(false\)/);
});
