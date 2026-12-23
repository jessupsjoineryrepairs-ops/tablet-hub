'use strict';
// The phone's own look must never reach the wall tablet.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');

test('every rule in phone.css is for body.phone, or for something only a phone has', () => {
  const css = read('phone.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '').replace(/@media[^{]+\{/g, '');
  let n = 0;
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const sel of m[1].split(/,(?![^(]*\))/)) {
    n++; assert.match(sel.trim(), /^(body\.phone\b|\.phone-bar\b|\.ph-mail\b|body:not\(\.phone\) \.ph)/, sel.trim());
  }
  assert.ok(n > 60);
});

test('phone.js does nothing on the wall tablet, and marks a phone', () => {
  const run = (onTablet, wall, width) => {
    const made = [], cls = new Set(), el = () => ({ style: {}, classList: { toggle() {}, contains: () => false }, addEventListener() {}, appendChild() {}, insertBefore() {}, querySelectorAll: () => [], querySelector: () => el(), outerHTML: '', parentNode: { insertBefore() {} } });
    const body = Object.assign(el(), { appendChild: (x) => made.push(x), classList: { contains: (c) => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } });
    const window = { innerWidth: width, addEventListener() {}, HubUI: { onTablet: () => onTablet, state: { page: 'home' }, queueRender() {} } };
    const document = Object.assign(el(), { body, createElement: el, getElementById: el });
    new Function('window', 'document', 'localStorage', 'history', 'MutationObserver', read('phone.js'))(window, document, { getItem: () => wall }, {}, function () { this.observe = () => {}; });
    return made.length + ' ' + cls.has('phone');
  };
  assert.strictEqual(run(true, null, 400), '0 false'); // the page on the tablet itself, whatever its size
  assert.strictEqual(run(false, '1', 400), '0 false'); // marked as the wall tablet in Settings
  assert.strictEqual(run(false, null, 400), '1 true');
  assert.strictEqual(run(false, null, 1440), '1 false'); // a computer: the row is there but never shown
});
