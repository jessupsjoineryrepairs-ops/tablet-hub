'use strict';
// Christmas looks after Christmas: only when somebody picks one (core/season.js).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-season-')); process.env.HUB_OWN_LOOK_MS = '20'; process.env.HUB_SEASON_MS = '20';
const store = require('../core/store'), S = require('../core/season'), { by } = require('../core/bywhom');
const { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), { Automation } = require('../core/automation');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), realOff = S.off;
function home() { // a light with a memory: switched on it plays what it played last
  S.off = () => true; const real = { on: true, effect: 'Forest' }, list = ['Forest', 'Ocean', 'Hub Snowfall', 'My Christmas'].map((n) => ({ id: n, name: n }));
  const adapter = { name: 'nanoleaf', tellsLook: 'its app', async refresh(d) { d.state = Object.assign({}, d.state, { on: real.on, effect: real.effect, color: real.effect ? null : real.color, effects: list }); if (real.effect) d.config.lastEffect = real.effect; },
    async action(d, a, v) { if (a === 'power') real.on = v; if (a === 'effect') { real.on = true; real.effect = v; } if (a === 'color') { real.on = true; real.effect = null; real.color = v; } } };
  store.load().devices = {}; store.load().automation = { scenes: [], schedules: [] };
  const r = new Registry({ nanoleaf: adapter }); r.fx = new Fx(r, null); r.season = S;
  r.upsert({ id: 'n', adapter: 'nanoleaf', kind: 'light', name: 'Shapes', ip: '127.0.0.1', caps: ['onoff', 'color', 'effects'], config: { token: 't' } });
  return { r, d: r.get('n'), real, look: async () => { await sleep(30); await r.refresh(r.get('n'), true); await sleep(30); } };
}
const step = (v) => [{ deviceId: 'n', action: 'power', value: true }, { deviceId: 'n', action: 'effect', value: v }];

test('when it is off season', () => {
  const at = (...a) => realOff(new Date(...a)); assert.deepStrictEqual([at(2026, 11, 26, 23), at(2026, 11, 27), at(2027, 5, 1), at(2027, 10, 30), at(2027, 11, 1)], [false, true, true, true, false]);
  for (const x of ['Hub Christmas Planets', 'Hub Snowfall', 'fx:noel', 'My Christmas']) assert.ok(S.isXmas(x), x); for (const x of ['Hub Pacific', 'fx:tree', 'fx:ocean', 'Forest', 'my:abc', null]) assert.ok(!S.isXmas(x), String(x));
});

test('a schedule with a Christmas look saved in it plays the last other look; somebody\'s own pick stays', async () => {
  const { r, real, look } = home(), A = new Automation(r); await by('a phone', () => r.action('n', 'effect', 'Ocean'));
  const s = A.saveScene({ name: 'Evening', actions: step('Hub Snowfall') });
  await by('the schedule “Evening on”', () => A.runScene(s.id, 'schedule')); assert.strictEqual(real.effect, 'Ocean');
  await by('the hub tablet', () => r.action('n', 'effect', 'Hub Snowfall')); assert.strictEqual(real.effect, 'Hub Snowfall'); await look(); await look(); assert.strictEqual(real.effect, 'Hub Snowfall', 'picked by hand: it stays');
  await by('Nova', () => r.action('n', 'power', false)); await by('Nova', () => r.action('n', 'power', true)); assert.strictEqual([real.on, real.effect].join(), 'true,Ocean', 'and is not back when the light is switched on again');
});

test('one that comes from the light itself, its app or another hub is put right, and nothing else is touched', async () => {
  const { r, real, look } = home(); await look(); real.effect = 'Ocean'; await look(); assert.strictEqual(real.effect, 'Ocean');
  for (const x of ['Hub Snowfall', 'My Christmas']) { real.effect = x; await look(); assert.strictEqual(real.effect, 'Ocean', x); }
  assert.match(r.publicView(r.get('n')).changed.pop().by, /instead of a Christmas look/);
  real.on = false; real.effect = 'Hub Snowfall'; await look(); assert.strictEqual(real.on, false, 'one that is off stays off');
  S.off = () => false; real.on = true; await look(); assert.strictEqual(real.effect, 'Hub Snowfall', 'in December it may');
});

test('nothing known from before: a warm colour; one of the hub\'s own effects after a restart as well', async () => {
  const { r, d, real, look } = home(); real.effect = 'Hub Snowfall'; await look(); assert.deepStrictEqual([real.effect, real.color], [null, '#ff9632']);
  store.load().settings.fxRunning = { n: 'noel' }; r.fx.restore(); assert.ok(r.fx.current('n')); await look(); assert.strictEqual(r.fx.current('n'), null); d.config.calmLook = null;
});
