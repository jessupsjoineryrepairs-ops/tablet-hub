'use strict';
// The lights panel (public/live.js): every tile is drawn once and then moved by the graphics chip, so it glides whatever the page is doing. "The colors don't glide along smoothly", "Still stuttering" (2 January 2027).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'); process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-tiles-'));
const E = require('../public/effects.js'), A = require('../adapters/tapo-along'), F = require('../core/film'), D = require('../core/designs'), read = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
const ROW = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y }));
function panel(film, o) { // one light on an open panel
  const el = (name) => { const e = { nodeName: name, style: {}, width: 0, height: 0, anims: [], getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (p) => { e.px = p.data; drawn++; } }), getAnimations: () => e.anims, remove() { box.childNodes = box.childNodes.filter((x) => x !== e); }, animate(k, t) { const a = { k, t, currentTime: 0, cancel() {} }; e.anims.push(a); return a; } }; return e; };
  let drawn = 0, queue = []; const box = { childNodes: [], appendChild(e) { this.childNodes = this.childNodes.concat(e); } }, cls = new Set(), timers = [];
  const row = { isConnected: true, classList: { add: (c) => cls.add(c), remove: (...c) => c.forEach((x) => cls.delete(x)), toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)) }, getAttribute: () => 'a', querySelector: (q) => (q === '.lq-play' ? box : null) };
  const root = { querySelectorAll: () => [row], closest: () => ({ contains: () => true, classList: { contains: () => false } }) }, d = { id: 'a', online: true, state: Object.assign({ on: true, effect: 'x', effects: [] }, o) };
  const win = { HubEffects: E, HubUI: { state: { devices: { a: d } }, api: () => Promise.resolve({ film: film() }) } };
  const ctx = { window: win, document: { createElement: el, body: { classList: { contains: () => false } } }, performance, Date, requestAnimationFrame: (f) => queue.push(f), setInterval: (f) => { timers.push(f); return timers.length; }, clearInterval() {}, setTimeout: (f) => { timers.late = f; }, Path2D: class { moveTo() {} lineTo() {} closePath() {} }, Promise, Math, JSON, Object, Uint8ClampedArray, console };
  vm.runInNewContext(read('glow.js'), ctx); vm.runInNewContext(read('live.js'), ctx);
  const settle = async () => { for (let i = 0; i < 8; i++) { await null; await new Promise((r) => setImmediate(r)); const q = queue; queue = []; q.forEach((f) => f(0)); } };
  return { live: win.HubLive, root, box, cls, d, settle, tick: () => timers.forEach((f) => f()), drawn: () => drawn, G: win.HubGlow };
}
// What a tile shows at a moment (0-1 across, in its middle), from where its picture is then: as the graphics chip does it.
function seen(x, ms) {
  const k = (((ms + (x.lag || 0)) % x.ms) + x.ms) % x.ms / x.ms, n = (s, i) => Number(/translate3d\(([^,]+),([^,]+),/.exec(s)[i].replace('%', '')) / 100, W = x.c.width, H = x.c.height, wide = Number(/width:([\d.]+)%/.exec(x.css)[1]) / 100, high = Number(/height:([\d.]+)%/.exec(x.css)[1]) / 100;
  const dx = n(x.from, 1) + (n(x.to, 1) - n(x.from, 1)) * k, dy = n(x.from, 2) + (n(x.to, 2) - n(x.from, 2)) * k, at = (a, b) => { a = Math.max(0, Math.min(W - 1, a)); b = Math.max(0, Math.min(H - 1, b)); return [0, 1, 2].map((c) => x.c.px[(b * W + a) * 4 + c]); };
  return (u) => { const a = (u / wide - dx) * W - 0.5, b = (0.5 / high - dy) * H - 0.5, i = Math.floor(a), j = Math.floor(b); return E.mix(E.mix(at(i, j), at(i + 1, j), a - i), E.mix(at(i, j + 1), at(i + 1, j + 1), a - i), b - j); };
}
const copy = (x) => JSON.parse(JSON.stringify(x)), far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

test('what slides along a strip is at the right place at every moment, both ways, and comes round without a jump', () => {
  const p = panel(() => null);
  for (const id of ['tapo:lagoon', 'tapo:ripples']) for (const back of [false, true]) {
    const run = Object.assign({}, A.runOf(id), { back }), x = p.live._reel(copy({ run }));
    for (const ms of [0, 333, 2500, 9999, x.ms - 1, x.ms + 1]) { const s = seen(x, ms), N = run.list.length; for (const l of [0, 7, 16, 31]) { const v = ((ms / run.step - (back ? 31 - l : l) / run.wide) % N + N) % N, n = Math.floor(v), want = E.mix(run.list[n], run.list[(n + 1) % N], v - n); assert.ok(far(s((l + 0.5) / 32), want) < 14, [id, back, ms, l, s((l + 0.5) / 32), want].join(' ')); } }
  }
});
test('panels and single colours: the tile is at the same step as the light, all the way round', () => {
  const p = panel(() => null), dev = { adapter: 'nanoleaf', config: {}, info: {}, _panels: { list: ROW, turn: 0 } };
  for (const id of ['Hub Northern Ribbon', 'Hub Pacific']) {
    const f = p.live._ready(copy(F.of(dev, { effect: id }))), x = p.live._reel(f); assert.strictEqual(x.c.width, 64);
    for (const s of [0.5, 3.3, 7.77, 15.1]) { const cs = f.at(s).map((c) => c.slice()), l = seen(x, s * 1000); for (const u of [0, 20, 40, 63]) { const want = f.near[u].reduce((a, [i, m]) => a.map((v, k) => v + cs[i][k] * m), [0, 0, 0]); assert.ok(far(l((u + 0.5) / 64), want) < 16, [id, s, u, l((u + 0.5) / 64).map(Math.round), want.map(Math.round)].join(' ')); } }
  }
  const one = p.live._reel(copy({ one: [[[255, 0, 0], 3], [[0, 0, 255], 3]] })); assert.ok(far(seen(one, 1500)(0.5), [127.5, 0, 127.5]) < 6); assert.ok(far(seen(one, 5990)(0.5), [255, 0, 0]) < 6);
});
test('drawn once: while it plays and when the panel is drawn again nothing is drawn anew; another effect melts in over it', async () => {
  let film = { run: A.runOf('tapo:lagoon') }; const p = panel(() => copy(film)); p.live.mount(p.root); await p.settle(); assert.ok(p.cls.has('live')); const n = p.drawn(), top = p.box.childNodes[p.box.childNodes.length - 1];
  assert.strictEqual(top.anims[0].t.iterations, Infinity); assert.strictEqual(top.anims[0].t.easing, 'linear'); for (let i = 0; i < 5; i++) { p.tick(); p.live.mount(p.root); await p.settle(); } assert.strictEqual(p.drawn(), n);
  film = { run: A.runOf('tapo:ripples') }; p.d.state.effect = 'y'; p.tick(); await p.settle(); p.tick(); await p.settle(); const now = p.box.childNodes[p.box.childNodes.length - 1]; assert.notStrictEqual(now, top); assert.deepStrictEqual(copy(now.anims[1].k.map((x) => x.opacity > 0)), [false, true], 'comes up over the one before');
});
test('a light on a plain colour, and a tree with an effect of its own, are drawn once too', async () => { // (until 2 January 2027 they faded in anew at every look, two or three times a second)
  for (const o of [{ effect: null, color: '#ff8800' }, { effect: null, white: '#ffd2a0' }, { effect: 'x', palette: ['#ff0000', '#00ff00'] }, { effect: 'abc', palette: ['#ff0000'], adapter: 'twinkly' }]) {
    const p = panel(() => null, o); if (o.adapter) p.d.adapter = o.adapter; p.live.mount(p.root); await p.settle(); p.tick(); await p.settle(); const n = p.drawn(), top = p.box.childNodes[p.box.childNodes.length - 1]; assert.ok(n && top);
    for (let i = 0; i < 6; i++) { p.tick(); await p.settle(); } assert.strictEqual(p.drawn(), n, JSON.stringify(o)); assert.strictEqual(p.box.childNodes[p.box.childNodes.length - 1], top);
    p.d.state = Object.assign({}, p.d.state, { color: '#0000ff', palette: ['#0000ff'] }); p.tick(); await p.settle(); assert.ok(p.drawn() > n, 'another colour does come');
  }
});
test('a light that gets its colours one by one glides from each to the next', async () => {
  const p = panel(() => ({ follow: true, c: [255, 0, 0], ms: 500 })); p.live.mount(p.root); await p.settle(); p.live.tint({ id: 'a', c: [0, 0, 255], ms: 800 });
  const l = p.box.childNodes, a = l[l.length - 1]; assert.match(a.style.cssText, /rgb\(0,0,255\)/); assert.strictEqual(a.anims[0].t.duration, 800);
});
test('what a screen measured is kept for Settings: numbers and the hub\'s own file names, nothing else', () => {
  const S = require('../core/smooth'); S.note({ screen: 'tablet', secs: 15.2, hz: 120.1, tiles: 7, frames: 1800, late: 12, worst: 140, build: 'abc', busy: [{ what: 'the home screen (app.js, render)', ms: 130 }, { what: '<b>http://192.168.1.4/?key=1', ms: 1 }], other: 'x' }); S.note({ screen: 'elsewhere' });
  const v = S.view(); assert.deepStrictEqual(Object.keys(v), ['tablet']); assert.ok(!/[<:/?=]/.test(v.tablet.busy.map((b) => b.what).join()) && !('other' in v.tablet)); assert.deepStrictEqual([v.tablet.hz, v.tablet.late, v.tablet.busy[0].what], [120, 12, 'the home screen (app.js, render)']);
});
