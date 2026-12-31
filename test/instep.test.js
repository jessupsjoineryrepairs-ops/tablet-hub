'use strict';
// "It's got to be really immersive, like exactly the same as the Shapes: the colours, what it's doing, the movement, the speed, everything" (31 December 2026): a playlist on a pretend
// Nanoleaf with a strip going along, from what is really sent to the two of them.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), dgram = require('dgram');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-instep-')); process.env.HUB_NANO_STAY_MS = '300'; process.env.HUB_NANO_SETTLE_MS = '40';
const A = require('../adapters/nanoleaf'), D = require('../core/designs'), S = require('../core/nanostream'), PANELS = require('../simulator/panels'), store = require('../core/store'), mirror = require('../core/mirror'), E = require('../public/effects.js');
const { Registry } = require('../core/registry'), { Fx } = require('../core/fx'), { LightLists } = require('../core/lightlists'), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), IP = '127.0.0.97', TAKES = 60;

// Two of its own: one made in its app (every panel orange, then blue, half of them the other way round), one it moves by itself.
const app = [PANELS.length].concat(...PANELS.map((p, i) => [p.panelId, 2].concat(...[[255, 90, 0], [0, 60, 255]].map((c, k, l) => l[(k + i) % 2].concat(0, 20))))).join(' ');
const OWN = [{ animName: 'Beach', animType: 'custom', animData: app, palette: [] }, { animName: 'Bay', animType: 'plugin', pluginType: 'color', pluginUuid: D.MOVES.flow.id, pluginOptions: [{ name: 'transTime', value: 15 }, { name: 'delayTime', value: 5 }], palette: [{ hue: 0, saturation: 100, brightness: 100 }, { hue: 120, saturation: 100, brightness: 100 }, { hue: 240, saturation: 100, brightness: 100 }] },
  { animName: 'Beat', animType: 'plugin', pluginType: 'rhythm', pluginUuid: 'x', palette: [{ hue: 0, saturation: 100, brightness: 100 }] }];
async function home(o) {
  const st = { on: true, effect: 'Beach', log: [], wall: [], strip: [] }, udp = dgram.createSocket('udp4'); await new Promise((r) => udp.bind(S.PORT, IP, r));
  udp.on('message', (b) => { if (st.effect === '*ExtControl*') st.wall.push([Date.now(), Array.from({ length: b.readUInt16BE(0) }, (_, i) => Array.from(b.subarray(4 + i * 8, 7 + i * 8))), b.readUInt16BE(8) * 100]); });
  const web = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => {
    const j = b ? JSON.parse(b) : null, w = j && j.write, say = (s, x) => { r.writeHead(s); r.end(x ? JSON.stringify(x) : ''); };
    if (q.method === 'GET') return say(200, { name: 'N', model: 'NL42', firmwareVersion: '9', state: { on: { value: st.on }, brightness: { value: 50 }, colorMode: 'effect' }, effects: { select: st.effect, effectsList: OWN.map((a) => a.animName) }, panelLayout: { layout: { positionData: PANELS }, globalOrientation: { value: 0 } } });
    if (/\/state$/.test(q.url)) { if (j.on) st.on = j.on.value; return say(204); } if (!w) { st.log.push('select ' + j.select); st.effect = j.select; return say(204); }
    if (w.command === 'requestAll') return say(200, { animations: OWN }); if (w.command === 'request') return say(200, OWN.find((a) => a.animName === w.animName) || {});
    st.log.push(w.command + ' ' + w.animType); if (w.animType === 'extControl') st.effect = '*ExtControl*'; say(204);
  }); }); await new Promise((r) => web.listen(16021, IP, r));
  const tapo = Object.assign({}, require('../adapters/tapo'), { async refresh() {}, async action(d, a, v) { if (o.no && v && v.along) { await sleep(TAKES); throw Object.assign(new Error('no'), { refused: true }); } await sleep(TAKES * 0.8); if (a === 'paint') st.strip.push([Date.now(), v.along || [E.rgb(v.color).map((c) => c * v.level / 100)], v.fade || 100]); await sleep(TAKES * 0.2); d.state = Object.assign({}, d.state, { on: true }); } });
  Object.assign(store.load(), { devices: {}, lightLists: [], lightListsOn: [] }); const r = new Registry({ nanoleaf: A, tapo }); r.fx = new Fx(r, null);
  r.upsert({ id: 'shapes', adapter: 'nanoleaf', kind: 'light', name: 'Shapes', ip: IP, port: 16021, caps: ['onoff', 'color', 'effects'], config: { token: 't' } }); r.upsert({ id: 'strip', adapter: 'tapo', kind: 'light', name: 'Strip', ip: '127.0.0.2', caps: ['onoff', 'brightness', 'color', 'effects'], info: { strip: true }, config: { along: o.way } });
  Object.assign(r.get('strip'), { online: true, info: { strip: true, model: o.model || 'L930' }, state: { on: true, brightness: 60, effects: require('../adapters/tapo-effects').LIST } }); await A.refresh(r.get('shapes')); r.get('shapes').online = true; r.get('shapes').state.on = true;
  st.r = r; st.l = new LightLists(store, r); st.close = async () => { await r.fx.stop('strip'); S.stop(r.get('shapes')); clearTimeout(r.get('shapes')._look); clearTimeout(r.get('shapes')._keepT); udp.close(); web.closeAllConnections(); web.close(); }; return st;
}
// What a light shows at a moment, from the pictures it was sent: each takes its time to come.
const at = (log, t) => { let now = null; for (const [when, to, takes] of log) { if (when > t) break; const next = log.find((x) => x[0] > when), k = Math.min(1, (Math.min(t, next ? next[0] : t) - when) / Math.max(1, takes)); now = now ? now.map((c, i) => c.map((v, j) => v + (to[i][j] - v) * k)) : to; } return now; };
const apart = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
// How much of the time a part of the strip is nothing like any panel near that place, and how many colours the strip has.
function compare(st, from, to) {
  const xs = A.film(st.r.get('shapes')).film.map((p) => p.x); let bad = 0, all = 0; const seen = new Set();
  for (let t = from; t < to; t += 50) { const w = at(st.wall, t), s = at(st.strip, t); s.forEach((c, i) => { const x = s.length > 1 ? (i + 0.5) / s.length * 2 - 1 : 0, l = w.filter((q, k) => s.length === 1 || Math.abs(xs[k] - x) < 0.6); all++; if (Math.min(...l.map((q) => apart(q, c))) > 100) bad++; if (Math.max(...c) > 120) seen.add(c.map((v) => (v > 110 ? 1 : 0)).join('')); }); }
  return { bad: bad / all, colours: seen.size };
}

for (const way of ['a', 'none']) test('a whole playlist, on a strip with ' + (way === 'a' ? 'colours along it' : 'one colour at a time') + ': the same as the wall all the time, and they fade together', async () => {
  const st = await home({ way }), r = st.r; try {
    const p = st.l.save({ name: 'P', items: ['Hub Pacific', 'Beach', 'Bay', 'Hub Blue Lights'].map((id) => ({ id, name: id })), devices: ['shapes'], follow: ['strip'] }); assert.strictEqual(p.seconds, 300, 'five minutes each');
    await st.l.play(p.id); assert.strictEqual(r.fx.current('strip'), 'with:shapes'); let t = Date.now(); const said = [];
    for (let n = 0; n < p.items.length; n++) {
      await sleep(2600); const id = p.items[n].id, c = compare(st, t + (n ? 100 : 700), Date.now() - 100); said.push(id + ' ' + JSON.stringify(c));
      assert.ok(c.bad < (way === 'a' ? 0.12 : id === 'Hub Blue Lights' ? 0.6 : 0.15), said.join(' | ')); assert.strictEqual(r.get('shapes').state.effect, id); assert.strictEqual(st.effect, '*ExtControl*', id + ': painted all the time, or they would keep different times');
      if (n + 1 === p.items.length) break; const jobs = st.strip.length; t = Date.now(); await st.l.next(p.id); assert.strictEqual(r.fx.current('strip'), 'with:shapes'); await sleep(150);
      const film = A.film(r.get('shapes')); assert.ok(film.fade && film.fade.ms === mirror.FADE, 'it fades'); assert.ok(st.strip.length >= jobs);
    }
    // From one into the next nothing jumps on either of them: from Pacific into Beach, both drift.
    assert.deepStrictEqual(st.log.filter((x) => /select|add/.test(x)), []);
  } finally { await st.close(); }
});
test('one that goes by the music stays the Nanoleaf\'s own; a strip that says no to colours along it gets one at a time; without strips it plays by itself again', async () => {
  const st = await home({ way: 'b', no: true }), r = st.r; try {
    const p = st.l.save({ name: 'P', items: [{ id: 'Hub Pacific', name: 'x' }, { id: 'Beat', name: 'y' }], devices: ['shapes'], follow: ['strip'] }); await st.l.play(p.id); await sleep(2500);
    assert.ok(st.strip.length > 1 && st.strip.every((x) => x[1].length === 1), 'pictures: ' + st.strip.map((x) => x[1].length)); await st.l.next(p.id); assert.strictEqual(st.effect, 'Beat'); assert.notStrictEqual(r.fx.current('strip'), 'with:shapes');
    await st.l.stop(p.id); st.log = []; await r.action('shapes', 'effect', 'Hub Pacific'); for (let n = 0; n < 60 && !st.log.some((x) => /^select|^add|^display custom/.test(x)); n++) await sleep(50); assert.ok(st.log.some((x) => /^select|^add|^display custom/.test(x)), 'put on it: ' + st.log);
  } finally { await st.close(); }
});
