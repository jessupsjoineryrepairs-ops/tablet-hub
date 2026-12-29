'use strict';
// The widgets and their menus (app.js, card.js, art.js): what decides how one looks, and that it all follows the theme of the day.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), looks = require('../public/looks');
const win = {}; vm.runInNewContext(read('art.js'), { window: win });
const app = read('app.js'), from = app.indexOf("  var W_ICONS = ["), part = app.slice(from, app.indexOf('  function renderWidgets() {'));
function home(look, devices) {
  const box = { ART: win.HubArt, HubLooks: looks, state: { settings: { look }, devices, google: {} }, window: { innerWidth: 1200 }, document: {},
    esc: (t) => String(t), hm: () => '9:41 AM', isOn: (d) => !!(d.state && d.state.on), tint: (c) => looks.tint(c, look), visibleDevices: () => Object.values(devices) };
  vm.runInNewContext(part + '\nthis.draw = widgetHtml; this.icons = W_ICONS; this.icon = wIcon;', box); return box;
}
const D = { on: { id: 'on', kind: 'light', state: { on: true } }, off: { id: 'off', kind: 'light', state: { on: false } }, kids: { id: 'kids', kind: 'internet', state: { on: false } }, free: { id: 'free', kind: 'internet', state: { on: true } },
  hot: { id: 'hot', kind: 'climate', online: true, state: { on: true, targetTemperature: 22, mode: 'heat' } }, gone: { id: 'gone', kind: 'climate', online: false, state: {} } };
const w = (tap, dev, more) => Object.assign({ id: 'x', name: 'One', icon: '💡', size: 'm', tap, devices: dev ? [dev] : [], style: { bg: '#2a1450' } }, more);

test('widgets: green dot on, red dot off, a lock when blocked, none for what can\'t be switched', () => {
  const h = home('purple', D), has = (o, re) => assert.match(h.draw(o), re), not = (o, re) => assert.doesNotMatch(h.draw(o), re);
  has(w('devices', 'on'), /is-on.*wdot on/); has(w('devices', 'off'), /is-off.*wdot off/); has(w('heat', 'hot'), /is-on.*wdot on.*22°/);
  has(w('internet', 'kids', { icon: 'i:wifi' }), /is-blocked.*wlock.*Blocked/); not(w('internet', 'kids'), /wdot/); has(w('internet', 'free'), /wdot on/);
  for (const o of [w('scene'), w('clock'), w('app'), w('devices', 'lost'), w('internet', 'lost'), w('heat', 'gone')]) { has(o, /is-calm/); not(o, /wdot|wlock/); }
  for (const round of ['md', 'circle', 'hex', 'heart']) has(w('devices', 'off', { style: { round } }), /wdot off/);
});

test('widgets: the colours are the theme\'s, every day, and one that isn\'t blocked never looks blocked', () => {
  const seen = new Set();
  for (const { id } of looks.list) {
    const h = home(id, D), c = /--wa:([\d,]+);--wb:([\d,]+)/.exec(h.draw(w('devices', 'on')));
    assert.strictEqual('#' + c[2].split(',').map((v) => (+v).toString(16).padStart(2, '0')).join(''), looks.tint('#6d5ef0', id)); seen.add(c[0]);
    const [r, g, b] = c[2].split(',').map(Number), red = r > 1.5 * g && r > 1.3 * b;
    assert.match(h.draw(w('internet', 'free')), red ? /is-calm/ : /is-on/, id);
  }
  assert.strictEqual(seen.size, looks.list.length); assert.match(home('ruby', D).draw(w('internet', 'free')), /is-calm.*wdot on/);
  const h = home('gold', D); assert.match(h.draw(w('devices', 'on', { style: { bg: '#14502a' } })), /--wb:59,235,123/, 'a colour picked for one stays'); assert.match(h.draw(w('devices', 'on', { style: { bg: '#000000' } })), /--wb:132/);
});

test('icons: drawn as lines, and what has no drawing stays as it was picked', () => {
  const h = home('purple', D), left = h.icons.filter((i) => !/^<svg/.test(h.icon(i)));
  assert.ok(left.length <= 5, left.join(' ')); assert.strictEqual(h.icon('🍿'), '🍿');
  for (const i of win.HubArt.list) assert.match(h.icon('i:' + i), /^<svg/, i); assert.match(h.icon('i:nothing'), /^<svg/);
  for (const i of h.icons) assert.doesNotMatch(h.icon(i), /NaN|undefined/);
});

test('menus: every colour in them goes along with the theme', () => {
  const css = read('style.css'), at = css.indexOf('/* The menus */'); assert.ok(at > 0);
  const bit = looks.tint(css.slice(at), 'forest'); for (const c of ['139,124,255', '185,176,255', '109,94,240', '#8b7cff', '#6d5ef0', '#cfc8ff', '#5b4de0', '#8f7fff', '#b9b0ff']) assert.ok(!bit.includes(c), c);
});
