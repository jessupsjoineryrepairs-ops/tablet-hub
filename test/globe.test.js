'use strict';
// Where the sun and the Moon stand (public/globe.js), against times and places that are known.
const test = require('node:test'), assert = require('node:assert');
const G = require('../public/globe');
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ', not ' + b);

test('the sun stands over the tropics at midsummer and midwinter, and over the equator between them', () => {
  near(G.sunAt(Date.UTC(2026, 11, 21, 20, 50)).lat, -23.436, 0.02, 'December');
  near(G.sunAt(Date.UTC(2026, 5, 21, 8, 24)).lat, 23.436, 0.02, 'June');
  near(G.sunAt(Date.UTC(2026, 2, 20, 14, 46)).lat, 0, 0.02, 'March');
  near(G.sunAt(Date.UTC(2026, 3, 15, 12)).lon, 0, 0.3, 'noon in Greenwich');
});

test('at an eclipse the Moon is in front of the sun, or right across from it', () => {
  const apart = (t) => { const s = G.sunAt(t), m = G.moonAt(t); return Math.acos(G.vec(s.lat, s.lon).reduce((a, x, i) => a + x * G.vec(m.lat, m.lon)[i], 0)) * 180 / Math.PI; };
  assert.ok(apart(Date.UTC(2026, 7, 12, 17, 46)) < 1.1, 'sun eclipse of 12 August 2026');
  assert.ok(apart(Date.UTC(2026, 2, 3, 11, 34)) > 179, 'Moon eclipse of 3 March 2026');
});

test('up and down in Wellington: about a quarter of the day apart from midday, and in the right order', () => {
  const noon = Date.UTC(2026, 11, 21, 0, 20), n = G.next(G.sunAt, noon, -41.29, 174.78);
  assert.equal(n.up, true); assert.ok(n.set < n.rise);
  near((n.set - noon) / 3600000, 7.6, 0.3, 'hours to sunset at midsummer');
  assert.equal(G.next(G.sunAt, noon + 12 * 3600000, -41.29, 174.78).up, false);
});

test('from New Zealand the midday sun is in the north, in the morning in the east, in the evening in the west', () => {
  const at = { lat: -37.7, lon: 176.2 }, see = (h) => { const s = G.sunAt(Date.UTC(2026, 11, 28, h, 20)); return G.seenFrom(s, at.lat, at.lon); };
  const mid = see(0), early = see(-5), late = see(5);
  assert.ok(mid[1] > 0.2 && mid[2] > 0.95 && Math.abs(mid[0]) < 0.05); assert.ok(early[0] > 0.7); assert.ok(late[0] < -0.7);
});

test('the view of the Earth always has New Zealand in sight', () => {
  const nz = G.vec(-41, 174);
  for (let h = 0; h < 24; h++) { const s = G.sunAt(Date.UTC(2026, 6, 1, h)), v = G.viewFrom(nz, G.vec(s.lat, s.lon)), c = G.vec(v.lat, v.lon); assert.ok(nz[0] * c[0] + nz[1] * c[1] + nz[2] * c[2] > 0.5); }
});
