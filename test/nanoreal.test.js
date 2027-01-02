'use strict';
// "Just tried the nanoleaf triangles and they're still like glitchy and laggy on effects" (2 January 2027). The pretend Nanoleafs of the other tests are quicker and more willing than real ones. These here behave as the
// real ones are described: the first ones ("the Triangles", NL22) say "*Dynamic*" while they are painted and listen in another way, they take ten messages a second at most, every question holds them up, and 50 effects is all they keep.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-nanoreal-')); process.env.HUB_NANO_SETTLE_MS = '120';
const A = require('../adapters/nanoleaf'), D = require('../core/designs'), S = require('../core/nanostream'), { Registry } = require('../core/registry'), SHAPES = require('../simulator/panels');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), { real } = require('../simulator/nanoleafs');
for (const old of [true, false]) test((old ? 'the Triangles' : 'the Shapes') + ' run an effect themselves from the first moment, with nothing sent over the Wi-Fi while it plays', async () => {
  const st = await real(old ? '127.0.0.112' : '127.0.0.113', { old });
  try {
    for (const id of old ? ['Hub Northern Ribbon', 'Hub Blue Lights'] : ['Hub Pacific', 'Hub Blue Lights']) {
      st.log = []; await st.play(id); assert.deepStrictEqual(st.log, ['display custom'], id); assert.strictEqual(S.playing(st.dev), null); assert.strictEqual(st.dev.state.effect, id);
      await sleep(330); assert.ok(st.off(id) < 30, id + ': off from its picture by ' + st.off(id)); await A.refresh(st.dev); assert.strictEqual(st.dev.state.effect, id, 'and it is still that one when it is asked'); assert.match(A.how(st.dev), /panels run this effect themselves/);
      await A.action(st.dev, 'tempo', { effect: id, was: 1 }, {}); assert.ok(st.off(id) < 30, id + ' built on further: from the step it is at');
    }
    assert.strictEqual(st.got.length, 0); assert.ok(!/127|token/.test(A.how(st.dev)));
  } finally { st.close(); }
});
test('one that is too much for it goes again in fewer steps; what it took is remembered', async () => {
  const id = 'Hub Pacific', size = (l) => D.writes(id, SHAPES, 0, 0, 1, l).find((w) => w[0] === 'shown design')[1].animData.length, st = await real('127.0.0.114', { most: size(16) + 10 });
  try { assert.ok(size(16) < size(4) * 0.8); await st.play(id); assert.strictEqual(S.playing(st.dev), null); assert.match(A.how(st.dev), /said no \(2 tries.*error 400/); await st.play('Hub Molten'); st.log = []; await st.play(id); await st.play('Hub Molten'); assert.strictEqual(st.log.filter((x) => x === 'display custom').length, 2, 'not asked in vain again'); } finally { st.close(); }
});
test('the Triangles that won\'t run it: painted, without taking their "*Dynamic*" for a no, ten times a second at most, and left in peace meanwhile', async () => {
  const st = await real('127.0.0.115', { old: true, most: 10 });
  try {
    await st.play('Hub Blue Lights'); assert.strictEqual(S.playing(st.dev), 'Hub Blue Lights'); assert.strictEqual(st.dev.config.paints.way, 'live 1'); await sleep(900);
    for (let i = 0; i < 3; i++) { await sleep(150); for (const end = Date.now() + 140; Date.now() < end;); } assert.strictEqual(S.playing(st.dev), 'Hub Blue Lights'); assert.strictEqual(st.got[0][1], 1 + 9 * 7); assert.match(A.how(st.dev), /^Sent over Wi-Fi by the hub, because the panels didn't take it \(6 tries.*400.*Late: [1-9]/);
    const r = new Registry({ nanoleaf: A }); r.upsert(st.dev); const d = r.get(st.dev.id); st.log = []; d._asked = Date.now(); d.online = true; await r.refresh(d); assert.deepStrictEqual(st.log, [], 'not asked while it is painted'); await r.refresh(d, true); assert.strictEqual(st.log[0], 'asked', 'unless somebody wants to know');
  } finally { st.close(); }
});
// "Half of them are on and half of them are off, and it says they're off in the Nanoleaf app" (30 December 2026). "Still lit", "They were standing still", "Hub worked" (on and off again, 2 January 2027).
test('the Triangles switched off in the middle of an effect: every panel is dark, and it has its effect again when it is switched on, by whomever', async () => {
  for (const wakes of [true, false]) {
    const st = await real(wakes ? '127.0.2.116' : '127.0.2.117', { old: true, wakes }), until = async (f) => { for (let n = 0; n < 300 && !f(); n++) await sleep(10); return f(); }, off = () => A.action(st.dev, 'power', false, {}), calm = async () => { await off(); await A.refresh(st.dev); assert.strictEqual(st.dev.state.on, false); await sleep(900); await A.refresh(st.dev); };
    try {
      await st.play('Hub Blue Lights'); await sleep(200); assert.ok(st.lit() > 2); await calm(); assert.deepStrictEqual([st.on, st.lit(), st.dev.state.on, st.dev.state.effect], [false, 0, false, 'Hub Blue Lights']);
      await A.action(st.dev, 'power', true, {}); assert.deepStrictEqual([st.on, st.names.pop(), st.dev.state.effect], [true, 'Hub Blue Lights', 'Hub Blue Lights'], 'on again: as it was');
      // one that was picked just before the end, and is still being written when it goes off
      st.late = 500; const p = st.play('Hub Northern Ribbon'); await sleep(60); st.late = 0; await calm(); await p; assert.deepStrictEqual([st.on, st.lit(), st.dev.state.on], [false, 0, false], 'nothing comes in over the off');
      // by its own button: black for a moment, and then what it played
      st.on = true; st.left = null; await A.refresh(st.dev); assert.ok(await until(() => st.names[st.names.length - 1] !== 'Hub dark'), 'its effect again'); assert.ok(await until(() => st.lit() > 2));
      // one of its own, which it knows by name
      await st.play('Own 3'); await calm(); assert.deepStrictEqual([st.on, st.lit(), st.dev.state.effect], [false, 0, 'Own 3']); st.on = true; st.left = null; await A.refresh(st.dev); assert.ok(await until(() => st.effect === 'Own 3'));
      await calm(); await A.action(st.dev, 'brightness', 40, {}); assert.deepStrictEqual([st.on, st.effect], [true, 'Own 3'], 'made brighter: on, with its effect');
      // off and straight on again, and off once more when it says it is off already
      const q = off(); await sleep(20); await A.action(st.dev, 'power', true, {}); await q; await sleep(900); assert.deepStrictEqual([st.on, st.effect], [true, 'Own 3']); await calm(); st.left = st.left.map(() => [200, 180, 150]); await off(); assert.strictEqual(st.lit(), 0);
      // a plain colour stands still already: just off
      await A.action(st.dev, 'color', '#ff0000', {}); st.names = []; await calm(); assert.deepStrictEqual([st.on, st.names], [false, []]);
    } finally { st.close(); }
  }
});
test('the Shapes are just switched off, as before, and Triangles that won\'t have the black too', async () => {
  for (const [ip, o] of [['127.0.2.118', { old: false }], ['127.0.2.119', { old: true }]]) { const st = await real(ip, o); try { await st.play('Hub Pacific'); st.names = []; st.dev._panels = o.old ? { list: [] } : st.dev._panels; await A.action(st.dev, 'power', false, {}); await sleep(500); assert.deepStrictEqual([st.on, st.names], [false, []]); } finally { st.close(); } }
});
// "The nanoleaf triangles came back on" (3 January 2027), just after the hub had started again for an update.
test('the hub starts again while the Nanoleaf is off: it is asked how it is, and sent nothing at all until it is on', async () => {
  for (const [ip, old, looks] of [['127.0.2.120', true, true], ['127.0.2.121', false, true], ['127.0.2.122', true, false]]) {
    const st = await real(ip, { old }), again = async () => { const c = JSON.parse(JSON.stringify(st.dev.config)); if (!looks) delete c.looks; clearTimeout(st.dev._offT); clearTimeout(st.dev._look); st.dev = { id: st.dev.id, adapter: 'nanoleaf', kind: 'light', name: 'N', ip, port: 16021, caps: ['color'], config: c, info: { model: old ? 'NL22' : 'NL42' }, state: {} }; st.puts = []; for (let n = 0; n < 3; n++) { await A.refresh(st.dev); await sleep(150); } };
    try {
      for (const v of ['Hub Blue Lights', 'Own 3']) {
        await A.action(st.dev, 'effect', v, {}); await A.action(st.dev, 'power', false, {}); await sleep(900); await A.refresh(st.dev); await again(); assert.deepStrictEqual([st.puts, st.on, st.dev.state.on, st.dev.state.effect], [[], false, false, v]);
        if (looks) assert.ok((st.dev.state.effects.find((e) => e.id === 'Own 3') || {}).colors, 'what its effects look like is still known');
        await A.action(st.dev, 'power', true, {}); await A.refresh(st.dev); assert.deepStrictEqual([st.on, st.dev.state.effect], [true, v], 'on again: as it was');
      }
      await again(); assert.strictEqual(st.puts.some((x) => /requestAll/.test(x)), !looks, 'read again only when it is on, and not known');
    } finally { st.close(); }
  }
});
