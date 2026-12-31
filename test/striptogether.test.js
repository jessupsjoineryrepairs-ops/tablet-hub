'use strict';
// A playlist on Shapes and strips: "the strips flow from one end to the next, they're not changing at the same time when the shapes do" (31 December 2026).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-together-'));
const net = require('../core/net'), tapo = require('../adapters/tapo'), store = require('../core/store'), { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), { LightLists } = require('../core/lightlists'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const T = tapo._test, said = [];
// A strip as the real ones answer, in their own secret writing.
const slow = { ms: 5 }, real = net.request, cat = (...b) => Buffer.concat(b);
net.request = async (m, u, o) => {
  const s = Array.from(T.sessions.values())[0], seq = Buffer.alloc(4); seq.writeInt32BE(Number(/seq=(-?\d+)/.exec(u)[1])); const q = JSON.parse(T.decrypt(s, seq, o.body)); await wait(slow.ms); said.push(Object.assign({ at: Date.now() }, q));
  const c = crypto.createCipheriv('aes-128-cbc', s.key, cat(s.iv, seq)); return { status: 200, body: cat(Buffer.alloc(32), c.update(JSON.stringify({ error_code: 0, result: {} })), c.final()) };
};
test.after(() => { net.request = real; });
function strip(way) {
  T.sessions.clear(); T.sessions.set('127.0.0.9', { key: crypto.randomBytes(16), iv: crypto.randomBytes(12), sig: crypto.randomBytes(28), seq: 1, cookie: 'x', expires: Date.now() + 1e6 }); said.length = 0;
  return { id: 'strip', adapter: 'tapo', kind: 'light', name: 'Strip', ip: '127.0.0.9', caps: ['onoff', 'brightness', 'color', 'effects'], info: { strip: true }, config: { along: way }, state: { on: true, brightness: 60, effect: null }, _plain: true };
}
const act = async (d, v, ctx) => { said.length = 0; const r = await tapo.action(d, 'effect', v, ctx); clearTimeout(d._fxCheck); return r; }, how = () => said.map((q) => (q.method === 'set_device_info' ? 'colour' : q.params.enable ? q.params.type : 'off'));

test('the whole strip has the new colours at once, before the effect starts to move', async () => {
  const d = strip('a'); await act(d, 'tapo:flowing'); assert.deepStrictEqual(how(), ['sequence'], 'nothing played: nothing to push out');
  let shown = 0; await act(d, 'tapo:coals', { save() {}, shown: () => { shown = said.length; } }); assert.deepStrictEqual(how(), ['colour', 'off', 'sequence']); assert.strictEqual(shown, 2);
  const seq = said[2].params.sequence, c = said[0].params; assert.ok(seq.some((x) => x[0] % 360 === c.hue && x[1] === c.saturation), 'a colour of the new one'); assert.ok(c.saturation > 60, 'a strong one'); assert.ok(said[1].params.sequence.every((x) => x[0] === c.hue)); assert.strictEqual(c.brightness, 60); assert.ok(said[2].at - said[1].at > 200);
  await act(d, 'tapo:coals'); assert.deepStrictEqual(how(), ['sequence'], 'the same one again'); await act(d, 'strip:raindrop'); assert.deepStrictEqual(how(), ['random'], 'those come up everywhere by themselves');
  const b = strip('b'); await act(b, 'tapo:flowing'); await act(b, 'tapo:coals'); assert.deepStrictEqual(how(), ['static', 'sequence'], 'side by side at once');
  const off = strip('a'); await act(off, 'tapo:flowing'); const p = tapo.action(off, 'effect', 'tapo:coals', { save() {} }); await wait(100); await tapo.action(off, 'power', false); await p; assert.strictEqual(said.filter((q) => (q.params || {}).enable).length, 1, 'switched off meanwhile: it stays off'); clearTimeout(off._fxCheck);
});

const home = (o) => { // Shapes that are quick, a strip that is slow
  const did = [], quick = { name: 'nanoleaf', async refresh() {}, async action(d, a, v) { did.push([d.id, v, Date.now()]); d.state = Object.assign({}, d.state, { on: true, effect: v }); } }, lazy = { name: 'tapo', leads: true, async refresh() {}, async action(d, a, v, ctx) { await wait(o.ms); if (o.bad) throw new Error('no'); did.push([d.id, v, Date.now()]); if (ctx.shown) ctx.shown(); await wait(150); d.state = Object.assign({}, d.state, { on: true, effect: v }); } };
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [] }); const r = new Registry({ nanoleaf: quick, tapo: lazy }), EFF = ['One', 'Two', 'Three'].map((n) => ({ id: n, name: n })); r.fx = new Fx(r, null);
  for (const [id, a] of [['shapes', 'nanoleaf'], ['strip', 'tapo']]) { r.upsert({ id, adapter: a, kind: 'light', name: id, ip: '127.0.0.1', caps: ['onoff', 'color', 'effects'], config: { token: 't' } }); Object.assign(r.get(id), { online: true, state: { on: true, effects: EFF } }); }
  const l = new LightLists(store, r), p = l.save({ name: 'P', items: EFF, devices: ['shapes', 'strip'], seconds: 30 }); return { did, l, p, r };
};
test('the Shapes wait for the strips, but not for ever', async () => {
  const { did, l, p } = home({ ms: 300 }); await l.play(p.id); l.run(p.id).next = 1; await l.tick(); assert.deepStrictEqual(did.map((x) => x[0] + x[1]), ['stripOne', 'shapesOne', 'stripTwo', 'shapesTwo']); for (const i of [0, 2]) assert.ok(did[i + 1][2] - did[i][2] < 60, 'the same moment');
  const q = home({ ms: 20, bad: true }), t = Date.now(); await q.l.play(q.p.id); assert.ok(q.did[0][0] === 'shapes' && q.did[0][2] - t < 500, 'one that fails keeps nobody waiting');
  const s = home({ ms: 2200 }), u = Date.now(); await s.l.play(s.p.id); assert.ok(s.did[0][0] === 'shapes' && s.did[0][2] - u < 1900, 'nor one that takes too long');
});
test('after an update a playlist that was playing goes on with all its lights, together', async () => {
  const { did, l, p, r } = home({ ms: 5 }); await l.play(p.id); did.length = 0; r.removeAllListeners('change'); r.lookAt = {}; const again = new LightLists(store, r); again.born = Date.now(); again.run(p.id).next = 1;
  await again.tick(); assert.strictEqual(did.length, 0, 'first the lights are found'); again.born -= 13000; r.get('strip').online = false; await again.tick(); assert.strictEqual(did.length, 0); r.get('strip').online = true;
  r.get('strip').state.effect = null; r.fx.current = (id) => (id === 'strip' ? 'One' : null); // (one the hub plays on it: the strip itself doesn't say so)
  await again.tick(); assert.deepStrictEqual(did.map((x) => x[0] + x[1]), ['stripTwo', 'shapesTwo']); assert.deepStrictEqual(again.view()[0].on.devices.sort(), ['shapes', 'strip']);
});
