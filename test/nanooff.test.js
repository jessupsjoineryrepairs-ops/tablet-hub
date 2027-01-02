'use strict';
// "The nanoleaf triangles came back on", "They have been fine for ages", "No just turn on only a couple of panels" (3 January 2027, at night). Off is off, for every panel: whatever was still on its
// way, whatever goes on inside them, and after the signal of the lookout too. On pretend Nanoleafs (simulator/nanoleafs.js): nobody has seen these on the real ones yet.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-nanooff-')); process.env.HUB_NANO_SETTLE_MS = '60'; process.env.HUB_NANO_STAY_MS = '300';
const A = require('../adapters/nanoleaf'), { real } = require('../simulator/nanoleafs'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 10; const next = () => '127.0.3.' + last++;
const dark = async (st, what) => { for (let n = 0; n < 8; n++) { assert.deepStrictEqual([st.on, st.lit()], [false, 0], what); await sleep(90); } }; // (for a while: what moves may show a moment later)
const lights = (l) => l.map((b) => JSON.parse(b)).filter((j) => (j.on || {}).value !== false && (j.write || {}).animName !== 'Hub dark');

test('switched off at any moment after something was picked: dark, and nothing the hub still had in mind lights it later', async () => {
  const ways = [['it runs it itself', { old: true }, 'Hub Blue Lights'], ['the hub paints it, and hands it over', { old: true, most: 400 }, 'Hub Blue Lights'], ['one of its own', { old: true, wakes: true }, 'Own 3'], ['the Shapes', { wakes: true }, 'Hub Blue Lights'], ['the Shapes, painted', { most: 10 }, 'Hub Blue Lights']];
  await Promise.all([].concat(...ways.map(([what, o, v]) => [0, 20, 50, 90, 140, 200, 300, 420, 560, 700, 900].map(async (ms) => {
    const st = await real(next(), o), say = what + ', off after ' + ms + ' ms'; try {
      const p = st.play(v).catch(() => {}); await sleep(ms); await A.action(st.dev, 'power', false, {}); await p; await sleep(700); await A.refresh(st.dev); st.puts = []; await sleep(900);
      assert.deepStrictEqual(lights(st.puts), [], say); if (o.old) await dark(st, say); else assert.strictEqual(st.on, false, say); assert.strictEqual(st.dev.state.on, false, say);
    } finally { st.close(); }
  }))));
});
test('the lights flash while they are off: every panel is dark after it, also when a message is lost on the way, and on again is as it was', async () => {
  const had = { 'an effect of the hub': (st) => st.play('Hub Blue Lights'), 'one of its own': (st) => st.play('Own 3'), 'a colour': (st) => A.action(st.dev, 'color', '#3355ff', {}) };
  const jobs = []; for (const [what, set] of Object.entries(had)) for (const how of ['sent', 'answer']) for (let n = how === 'sent' ? -1 : 0; n < 9; n++) jobs.push(async () => {
    const st = await real(next(), { old: true, wakes: n % 2 === 0 }), say = what + (n < 0 ? '' : ', message ' + n + ' lost (' + how + ')'); try {
      await set(st); await sleep(150); await A.action(st.dev, 'power', false, {}); await sleep(600); await A.refresh(st.dev); const hue = [st.hue, st.sat]; await dark(st, say + ', before');
      st.puts = []; if (n >= 0) st.lose = { n, how }; const ok = await A.flash(st.dev, 300).then(() => true, () => false); if (n < 0) assert.ok(ok && st.got.length > 1, 'it did flash'); await sleep(700); await dark(st, say); assert.strictEqual(st.bri, 50, say);
      assert.ok(!st.puts.some((b) => /select|Hub Blue/.test(b)), say + ': not by way of the effect it had'); st.lose = null; await A.refresh(st.dev); st.puts = []; await A.refresh(st.dev); assert.deepStrictEqual([st.puts, st.dev.state.on], [[], false], say);
      await A.action(st.dev, 'power', true, {}); assert.strictEqual(st.on, true); if (what === 'a colour') assert.deepStrictEqual([st.effect, st.hue, st.sat], ['*Solid*'].concat(hue), say); else if (what === 'one of its own') assert.strictEqual(st.effect, 'Own 3', say); else assert.strictEqual(st.names.pop(), 'Hub Blue Lights', say);
    } finally { st.close(); }
  }); await Promise.all(jobs.map((f) => f()));
});
test('switched on or off while they flash: that is how it stays', async () => {
  for (const old of [true, false]) {
    const st = await real(next(), { old }); try {
      await st.play('Hub Blue Lights'); await A.action(st.dev, 'power', false, {}); await sleep(500); await A.refresh(st.dev);
      let f = A.flash(st.dev, 500); await sleep(250); await A.action(st.dev, 'power', true, { save() {} }); await f; await sleep(400); assert.deepStrictEqual([st.on, st.names.pop(), st.bri], [true, 'Hub Blue Lights', 50]);
      f = A.flash(st.dev, 500); await sleep(250); await A.action(st.dev, 'power', false, {}); await f; await sleep(500); if (old) await dark(st, 'off'); else assert.strictEqual(st.on, false);
      await A.action(st.dev, 'color', '#3355ff', {}); await A.refresh(st.dev); f = A.flash(st.dev, 500); await sleep(250); await A.action(st.dev, 'power', false, {}); await f; await sleep(500); if (old) await dark(st, 'off'); else assert.strictEqual(st.on, false);
      await A.refresh(st.dev); f = A.flash(st.dev, 500); await sleep(250); await A.action(st.dev, 'power', true, {}); await f; await sleep(300); assert.deepStrictEqual([st.on, st.effect, st.hue], [true, '*Solid*', 230]);
    } finally { st.close(); }
  }
});
