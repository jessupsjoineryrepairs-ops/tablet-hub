'use strict';
// A light that suddenly shows something else: old looks don't come back by themselves, Christmas is put away once it's over, and who changed a light is written down.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-who-')); process.env.HUB_OWN_LOOK_MS = '30';
const store = require('../core/store'), M = require('../core/myfx'), X = require('../core/christmas'), D = require('../core/designs'), { by } = require('../core/bywhom');
const { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), { Automation } = require('../core/automation'), PANELS = require('../simulator/panels');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A light that does what it's told, and can be changed from outside.
function home() {
  const real = { on: true, effect: 'Forest' }, adapter = {
    name: 'nanoleaf', tellsLook: 'its app', async refresh(d) { d.state = Object.assign({}, d.state, { on: real.on, effect: real.effect, color: real.effect ? null : '#ff0000', effects: [{ id: 'Forest', name: 'Forest' }] }); },
    async action(d, a, v) { if (a === 'power') real.on = v; if (a === 'effect') { real.on = true; real.effect = v; } if (a === 'color') real.effect = null; } };
  store.load().devices = {}; store.load().automation = { scenes: [], schedules: [] };
  const r = new Registry({ nanoleaf: adapter }); r.fx = new Fx(r, null);
  const d = r.upsert({ id: 'n', adapter: 'nanoleaf', kind: 'light', name: 'Shapes', ip: '127.0.0.1', caps: ['onoff', 'color', 'effects'], config: { token: 't' } }) || r.get('n');
  return { r, d: r.get('n'), real, log: () => (r.publicView(r.get('n')).changed || []).map((x) => x.what + ' / ' + x.by) };
}

test('who changed it: a screen, Nova, or not the hub at all', async () => {
  const { r, d, real, log } = home();
  await r.refresh(d, true); assert.deepStrictEqual(log(), [], 'what it showed when it was first seen is no change');
  await by('Nova', () => r.action('n', 'effect', 'Hub Candy Canes')); await by('a phone', () => r.action('n', 'effect', 'Hub Candy Canes'));
  assert.deepStrictEqual(log(), ['Candy Canes / Nova'], 'the same again is no change');
  await sleep(40); await r.refresh(d, true); assert.strictEqual(log().length, 1);
  const told = r.lookAt.n; real.effect = 'Hub Snowfall'; await r.refresh(d, true); await r.refresh(d, true);
  assert.deepStrictEqual(log(), ['Candy Canes / Nova', 'Snowfall / its app']); assert.ok(r.lookAt.n > told, 'and what the hub still wanted gives way');
  await by('the hub tablet', () => r.action('n', 'color', '#00ff00')); await r.action('n', 'power', false);
  assert.deepStrictEqual(log().slice(2), ['A colour / the hub tablet', 'Off / the hub']);
  for (let i = 0; i < 20; i++) await r.action('n', 'effect', 'E' + i); assert.strictEqual(log().length, 15);
  assert.ok(store.load().devices.n.config.lookLog.length === 15, 'kept over a restart');
});

test('the effect maker left open: what was picked since then stays', async () => {
  const { r, real, log } = home(), e = { for: 'strip', move: 'breathe', colors: ['#ff0000', '#00ff00'] };
  const mine = Object.assign({}, e, { for: M.kindOf(r.adapters.nanoleaf, r.get('n')) === 'panels' ? 'panels' : 'strip' });
  await r.action('n', 'effect', 'Hub Candy Canes');
  await M.tryOn(r, mine, ['n']); assert.strictEqual(r.publicView(r.get('n')).state.effect, M.TRY);
  await M.tryEnd(r); assert.strictEqual(real.effect, 'Hub Candy Canes', 'closed: back to how it was'); assert.match(log().pop(), /effect maker, putting back/);
  await M.tryOn(r, mine, ['n']); await r.action('n', 'effect', 'Forest'); await M.tryEnd(r); assert.strictEqual(real.effect, 'Forest', 'not the old one over it');
  await M.tryOn(r, mine, ['n']); await M.tryEnd(r); assert.strictEqual(real.effect, 'Forest');
});

test('Christmas is over: no taking turns, the glow goes once it is off, nothing of yours is touched', async () => {
  assert.deepStrictEqual([X.past(new Date(2026, 11, 26, 23)), X.past(new Date(2026, 11, 27, 1))], [false, true]);
  const { r, real } = home(), A = new Automation(r), S = store.load().settings; let tidied = 0; r.adapters.nanoleaf.tidy = async (d, f) => { tidied++; assert.deepStrictEqual([f(D.byId('Hub Candy Canes')), f(D.byId('Hub Pacific'))], [true, false]); return tidied > 1; };
  const step = (v) => [{ deviceId: 'n', action: 'power', value: true }, { deviceId: 'n', action: 'effect', value: v }];
  const mine = A.saveScene({ name: 'Evening', actions: step('Forest') }), glow = A.saveScene({ name: X.NAME, actions: step('Hub Christmas wreaths') });
  A.saveSceneTimes(mine.id, { on: '18:00', off: '23:00', days: [1] }); A.saveSceneTimes(glow.id, { on: '18:00', off: '23:00', days: [1] });
  mine.show = { parts: [{ name: 'Your saved look', mins: 8 }, { name: 'Candy Canes', mins: 6, effects: { n: 'Hub Candy Canes' } }] };
  await A.runScene(glow.id); assert.strictEqual(await X.over(store, r, A), false);
  assert.ok(A.scene(X.NAME), 'still on: its lights go off at their time first'); assert.strictEqual(mine.show, undefined);
  assert.deepStrictEqual(A.list().schedules.map((x) => x.name).sort(), ['Christmas glow off', 'Evening off', 'Evening on'], 'but its time to go on again is gone at once');
  await A.sceneOff(glow.id); assert.strictEqual(await X.over(store, r, A), true); assert.strictEqual(S.christmasOver, true);
  assert.deepStrictEqual([A.list().scenes.map((x) => x.name), A.list().schedules.map((x) => x.name)], [['Evening'], ['Evening on', 'Evening off']]);
  await A.runScene(mine.id); await A.show.tick(Date.now() + 60 * 60000); assert.strictEqual(real.effect, 'Forest', 'an hour later it still plays what was picked');
});

test('the hub\'s Christmas designs come off the Nanoleaf, but not the one it plays, nor any other', async () => {
  const N = require('../adapters/nanoleaf'), st = { sel: 'Hub Snowfall', own: ['Forest', 'Jingle', 'Hub Pacific', 'Hub Snowfall', 'Hub Candy Canes'] };
  const web = http.createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { const w = (b && JSON.parse(b).write) || {}; if (w.command === 'delete') st.own = st.own.filter((x) => x !== w.animName);
    s.end(q.method === 'GET' ? JSON.stringify({ model: 'NL42', state: { on: { value: true }, colorMode: 'effect' }, effects: { select: st.sel, effectsList: st.own }, panelLayout: { layout: { positionData: PANELS } } }) : '{}'); }); });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const d = { id: 'x', name: 'S', ip: '127.0.0.1', port: web.address().port, config: { token: 't', kept: { 'Hub Candy Canes': 1 } }, info: {}, state: {}, online: true }, xmas = (y) => D.moodOf(y) === 'Christmas';
  try {
    await N.refresh(d); assert.strictEqual(await N.tidy(d, xmas), false); assert.deepStrictEqual([st.own, d.config.kept], [['Forest', 'Jingle', 'Hub Pacific', 'Hub Snowfall'], {}]);
    st.sel = 'Forest'; await N.refresh(d); assert.strictEqual(await N.tidy(d, xmas), true); assert.deepStrictEqual(st.own, ['Forest', 'Jingle', 'Hub Pacific']);
  } finally { web.close(); }
});
