'use strict';
// "Just tried the nanoleaf triangles and they're still like glitchy and laggy on effects" (2 January 2027). The pretend Nanoleafs of the other tests are quicker and more willing than real ones. These here behave as the
// real ones are described: the first ones ("the Triangles", NL22) say "*Dynamic*" while they are painted and listen in another way, they take ten messages a second at most, every question holds them up, and 50 effects is all they keep.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), dgram = require('dgram');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-nanoreal-')); process.env.HUB_NANO_SETTLE_MS = '120';
const A = require('../adapters/nanoleaf'), D = require('../core/designs'), S = require('../core/nanostream'), { Registry } = require('../core/registry'), SHAPES = require('../simulator/panels');
const LONG = (p) => p.frames.reduce((a, x) => a + x[1], 0) * 100;
const ROW = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y })), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// o: { old: one of the first, most: characters it takes at once }
async function real(ip, o) {
  const P = o.old ? ROW : SHAPES, st = { effect: 'Forest', log: [], got: [], port: o.old ? 60321 : 60222 }, udp = dgram.createSocket('udp4'); await new Promise((r) => udp.bind(st.port, ip, r)); udp.on('message', (b) => { if (st.ext) st.got.push([Date.now(), b.length]); });
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => setTimeout(() => {
    const j = b ? JSON.parse(b) : {}, w = j.write || {}, say = (s, x) => { r.writeHead(s); r.end(x ? JSON.stringify(x) : ''); }; st.log.push(q.method === 'GET' ? 'asked' : (w.command || Object.keys(j)[0]) + ' ' + (w.animType || '')); 
    if (q.method === 'GET') return say(200, { name: 'N', model: o.old ? 'NL22' : 'NL42', firmwareVersion: '5.1.0', state: { on: { value: true }, brightness: { value: 50 }, colorMode: 'effect', hue: { value: 0 }, sat: { value: 0 } }, effects: { select: st.effect, effectsList: Array.from({ length: 50 }, (_, i) => 'Own ' + i) }, panelLayout: { layout: { positionData: P }, globalOrientation: { value: 0 } } });
    if (/^request/.test(w.command)) return say(200, { animations: [] }); if (/state$/.test(q.url)) return say(204);
    if (w.animType === 'extControl') { if (o.old && w.extControlVersion) return say(400); st.ext = true; st.film = null; st.effect = o.old ? '*Dynamic*' : '*ExtControl*'; return o.old ? say(200, { streamControlIpAddr: ip, streamControlPort: st.port, streamControlProtocol: 'udp' }) : say(204); }
    if (w.command === 'add' || !w.animData || w.animData.length > (o.most || 1e9)) return say(400);
    const n = w.animData.split(' ').map(Number), f = {}; let i = 1; for (let p = 0; p < n[0]; p++) { const id = n[i++], m = n[i++], l = []; for (let k = 0; k < m; k++, i += 5) l.push([n.slice(i, i + 3), n[i + 4]]); f[id] = l; }
    st.film = f; st.t0 = Date.now(); st.ext = false; st.effect = '*Dynamic*'; say(204);
  }, 30)); });
  await new Promise((r) => srv.listen(16021, ip, r));
  const dev = st.dev = { id: 'n-' + ip, adapter: 'nanoleaf', kind: 'light', name: 'N', ip, port: 16021, caps: ['color'], config: { token: 't' }, info: {}, state: {} }; await A.refresh(dev); st.log = [];
  st.play = (v) => A.action(dev, 'effect', v, { save() {} }); st.off = (id) => { // how far its panels are from the picture on the screen
    const film = D.live(id, P, 0), now = Date.now(), at = (l, t) => D.colourAt(l, ((t / 100) % l.reduce((a, x) => a + x[1], 0))); return Math.min(...[-150, -100, -50, 0, 50, 100, 150].map((late) => Math.max(...film.map((p) => Math.max(...at(p.frames, now - A.since(dev) + late + LONG(p)).map((v, k) => Math.abs(v - at(st.film[p.id], now - st.t0 + LONG(p))[k]))))))); // (a tenth of a second is as fine as it goes)
  };
  st.close = () => { S.stop(dev); clearTimeout(dev._look); clearTimeout(dev._keepT); udp.close(); srv.close(); srv.closeAllConnections(); }; return st;
}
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
