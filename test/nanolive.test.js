'use strict';
// A Nanoleaf shows what is picked at once: the hub paints it, and puts it on the Nanoleaf itself when it stays on (adapters/nanoleaf.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), dgram = require('dgram');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-nano-'));
process.env.HUB_NANO_STAY_MS = '350'; process.env.HUB_NANO_SETTLE_MS = '40';
const A = require('../adapters/nanoleaf'), D = require('../core/designs'), S = require('../core/nanostream'), M = require('../core/myfx'), PANELS = require('../simulator/panels');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms = 4000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(5)) if (f()) return true; return false; };

// A pretend one. o: { slow: ms it takes to answer, noLive / noAdd / noShow: what it refuses, deaf: says yes to being painted and does nothing, own: effects on it }
async function nano(ip, o) {
  const st = Object.assign({ on: true, effect: 'Forest', own: ['Forest'], hub: {}, log: [], painted: null, at: 0 }, o), udp = dgram.createSocket('udp4');
  await new Promise((r) => udp.bind(S.PORT, ip, r)); udp.on('message', (b) => { if (st.effect === '*ExtControl*') { st.painted = Array.from({ length: b.readUInt16BE(0) }, (_, i) => Array.from(b.subarray(4 + i * 8, 7 + i * 8))); st.at = Date.now(); } });
  const web = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { if (/"select"/.test(b)) st.came = true; }); q.on('end', () => setTimeout(() => {
    const j = b ? JSON.parse(b) : null, say = (s, x) => { r.writeHead(s); r.end(x ? JSON.stringify(x) : ''); }, w = j && j.write;
    if (q.method === 'GET') return say(200, { name: 'N', model: o.model || 'NL42', firmwareVersion: '9', state: { on: { value: st.on }, brightness: { value: 50 }, colorMode: st.effect ? 'effect' : 'hs', hue: { value: 0 }, sat: { value: 100 } }, effects: { select: st.effect || '*Solid*', effectsList: st.own.concat(Object.keys(st.hub)) }, panelLayout: { layout: { positionData: PANELS }, globalOrientation: { value: 0 } } });
    if (/\/state$/.test(q.url)) { if (j.on) st.on = j.on.value; if (j.hue || j.ct) st.effect = null; if (j.ct) st.ct = j.ct.value; st.log.push('state'); return say(204); }
    if (!w) { st.log.push('select ' + j.select); if (!st.own.includes(j.select) && !st.hub[j.select]) return say(404); st.effect = j.select; st.selected = Date.now(); return say(204); }
    if (/^request/.test(w.command)) return say(200, { animations: [], palette: [] });
    st.log.push(w.command + ' ' + (w.command === 'delete' ? w.animName : w.animType));
    if (w.command === 'delete') { st.own = st.own.filter((n) => n !== w.animName); delete st.hub[w.animName]; return say(204); }
    if (w.animType === 'extControl') { if (st.noLive) return say(400); if (!st.deaf) st.effect = '*ExtControl*'; return say(204); }
    if (w.command === 'add') { if (st.noAdd || (st.room && st.own.length + Object.keys(st.hub).length >= st.room)) return say(400); st.hub[w.animName] = w; return say(204); }
    if (st.noShow) return say(400);
    st.shown = w; st.effect = '*Dynamic*'; st.selected = Date.now(); say(204);
  }, st.slow || 0)); });
  await new Promise((r) => web.listen(16021, ip, r));
  st.dev = { id: 'nanoleaf-' + ip, name: 'N', ip, port: 16021, config: { token: 't' }, info: {}, state: {} };
  if (!o.run) { st.dev._noRun = Infinity; } // (here: one whose panels don't run a design themselves straight away. Those that do: test/nanoreal.test.js)
  await A.refresh(st.dev);
  st.play = (v) => A.action(st.dev, 'effect', v, { save() { st.saved = true; } });
  st.close = () => { S.stop(st.dev); udp.close(); web.close(); };
  return st;
}
// The frames of what was stored, in the order of its panels: [[colour, tenths], …]
const frames = (w) => { const n = w.animData.split(' ').map(Number), out = []; let i = 1; for (let p = 0; p < n[0]; p++) { const id = n[i++], many = n[i++], f = []; for (let k = 0; k < many; k++, i += 5) f.push([[n[i], n[i + 1], n[i + 2]], n[i + 4]]); out.push({ id, frames: f }); } return out; };
const near = (a, b, d) => a.every((c, i) => Math.abs(c - b[i]) <= d);

test('picked: painted at once with nothing written on it; one that stays goes on it, from the very same step', async () => {
  const st = await nano('127.0.0.91', { slow: 15 });
  try {
    const t = Date.now(), done = st.play('Hub Pacific'); assert.ok(await until(() => st.painted)); assert.ok(Date.now() - t < 120, 'on the wall after ' + (Date.now() - t) + ' ms');
    await done; assert.deepStrictEqual([st.dev.state.effect, st.dev.state.on, st.dev.state.palette], ['Hub Pacific', true, D.byId('Hub Pacific').colours]);
    // Trying out more of them: each at once, and not one message to the Nanoleaf but the colours.
    st.log = [];
    for (const v of ['Hub Molten', 'Hub Velvet', 'Hub Stereo', 'Hub Pacific']) { st.painted = null; const t1 = Date.now(); await st.play(v); assert.ok(await until(() => st.painted)); assert.ok(Date.now() - t1 < 60, v); await sleep(60); }
    assert.deepStrictEqual([st.log, Object.keys(st.hub)], [[], []]);
    const t0 = S._t0(st.dev), film = D.live('Hub Pacific', PANELS, 0);
    assert.ok(await until(() => st.effect === 'Hub Pacific')); const from = st.selected; assert.ok(await until(() => !S.playing(st.dev)), 'the painting stops');
    const on = frames(st.hub['Hub Pacific']); assert.strictEqual(on.length, film.length);
    for (const later of [0, 7, 23, 51]) on.forEach((p, i) => { const round = film[i].frames.reduce((n, f) => n + f[1], 0), now = (from - t0) / 100 + later; assert.ok([-2, -1, 0, 1, 2].some((d) => near(D.colourAt(p.frames, later), D.colourAt(film[i].frames, ((now + d) % round + round) % round), 12)), 'panel ' + p.id + ' after ' + later); });
    assert.deepStrictEqual([st.dev.config.shown, st.saved, st.log], [null, true, ['add custom', 'select Hub Pacific']]);
    // Picked again some day: it only has to be told its name. Changed since, it's painted and put on it afresh.
    await st.play('Hub Molten'); await sleep(50); st.log = []; await st.play('Hub Pacific'); assert.deepStrictEqual([st.log, st.effect, S.playing(st.dev)], [['select Hub Pacific'], 'Hub Pacific', null]);
    st.dev.config.kept['Hub Pacific'] = 'older'; await st.play('Hub Pacific'); assert.strictEqual(S.playing(st.dev), 'Hub Pacific');
    // Deleted in its own app meanwhile: painted again.
    st.dev.config.kept['Hub Pacific'] = 'x'; await until(() => st.effect === 'Hub Pacific' && !S.playing(st.dev)); await st.play('Hub Molten'); delete st.hub['Hub Pacific']; st.painted = null; await st.play('Hub Pacific'); assert.ok(await until(() => st.painted)); assert.strictEqual(st.dev.state.effect, 'Hub Pacific');
  } finally { st.close(); }
});

test('the effect maker opened just while the Nanoleaf takes the one before over: it is painted all the same', async () => {
  const st = await nano('127.0.0.96', {}), e = { for: 'panels', colors: ['#0000ff', '#00ff00'], name: 'x' };
  try {
    await st.play('Hub Pacific'); assert.ok(await until(() => st.log.includes('add custom'))); st.slow = 450; assert.ok(await until(() => st.came)); // the word to play it by itself is on its way
    M.setTry(Object.assign({}, e, { move: 'flow' })); const p = st.play('my:try'); await sleep(20); st.slow = 0; await p;
    await sleep(1300); assert.strictEqual(st.effect, '*ExtControl*', st.log.join(', ')); assert.strictEqual(S.playing(st.dev), 'my:try'); assert.ok(Date.now() - st.at < 400, 'and the wall gets its colours');
  } finally { M.setTry(null); st.close(); }
});

test('something else picked meanwhile: a colour, another effect, off. Nothing comes in over it', async () => {
  const st = await nano('127.0.0.92', { slow: 10 });
  try {
    await st.play('Hub Velvet'); await A.action(st.dev, 'color', '#0000ff'); await sleep(600); assert.deepStrictEqual([st.effect, Object.keys(st.hub), S.playing(st.dev)], [null, [], null]);
    await st.play('Hub Velvet'); await st.play('Forest'); await sleep(600); assert.deepStrictEqual([st.effect, Object.keys(st.hub), S.playing(st.dev)], ['Forest', [], null]);
    const two = st.play('Hub Molten'); await st.play('Hub Velvet'); await two; assert.deepStrictEqual([S.playing(st.dev), st.dev.state.effect], ['Hub Velvet', 'Hub Velvet']);
    await A.action(st.dev, 'power', false); st.dev.state.on = false; await sleep(500); assert.deepStrictEqual([st.on, S.playing(st.dev), Object.keys(st.hub)], [false, null, []]);
    await A.action(st.dev, 'power', true); assert.deepStrictEqual([st.on, S.playing(st.dev)], [true, 'Hub Velvet'], 'switched on it goes on with that');
    // A look at it that was under way when it was picked still says the old one.
    st.effect = 'Forest'; await A.refresh(st.dev); assert.deepStrictEqual([st.dev.state.effect, S.playing(st.dev)], ['Hub Velvet', 'Hub Velvet']);
    assert.ok(await until(() => st.effect === '*ExtControl*' || st.effect === 'Hub Velvet'), 'told once more');
    // The hub restarts: it goes on painting, and hands it over after a while.
    await st.play('Hub Stereo'); S.stop(st.dev); clearTimeout(st.dev._keepT); const dev = Object.assign({}, st.dev, { state: {}, _turn: 0, _keepT: null }); await A.refresh(dev); assert.strictEqual(S.playing(dev), 'Hub Stereo');
    assert.ok(await until(() => st.effect === 'Hub Stereo'));
  } finally { st.close(); }
});

test('one that won\'t be painted, or only says so, gets it written on it as before', async () => {
  for (const [ip, o] of [['127.0.0.93', { noLive: true }], ['127.0.0.94', { deaf: true }]]) {
    const st = await nano(ip, o);
    try { await st.play('Hub Pacific'); assert.deepStrictEqual([st.effect, S.playing(st.dev), st.dev.state.effect], ['Hub Pacific', null, 'Hub Pacific']); st.log = []; await st.play('Hub Molten'); assert.ok(!st.log.some((x) => /extControl/.test(x)), 'not asked again'); } finally { st.close(); }
  }
  // It was painted for months, and now it won't: written on it, by itself.
  const st = await nano('127.0.0.95', {});
  try { await st.play('Hub Pacific'); st.deaf = true; st.effect = 'Forest'; await st.play('Hub Molten'); assert.ok(await until(() => st.effect === 'Hub Molten')); assert.strictEqual(S.playing(st.dev), null); } finally { st.close(); }
});

test('full: the hub\'s own design from longest ago makes room, never one of the people\'s', async () => {
  const own = Array.from({ length: 38 }, (_, i) => 'Ours ' + i).concat('Forest'), st = await nano('127.0.0.96', { own, room: 41 });
  try {
    for (const v of ['Hub Pacific', 'Hub Molten', 'Hub Velvet']) { await st.play(v); assert.ok(await until(() => st.effect === v), v + ': ' + st.log.join()); assert.ok(await until(() => !S.playing(st.dev))); }
    assert.deepStrictEqual([Object.keys(st.hub), st.own.length, st.log.filter((x) => /^delete/.test(x))], [['Hub Molten', 'Hub Velvet'], 39, ['delete Hub Pacific']]);
  } finally { st.close(); }
});

test('an effect built here is never saved on it by a name; when it can\'t be handed over it stays painted', async () => {
  const st = await nano('127.0.0.116', {}), e = M.save({ for: 'panels', name: 'Mine', move: 'flow', colors: ['#ff0000', '#0000ff'], speed: 6 });
  try {
    await st.play(e.id); assert.strictEqual(S.playing(st.dev), e.id); assert.ok(await until(() => st.effect === '*Dynamic*' && !S.playing(st.dev))); assert.deepStrictEqual([Object.keys(st.hub), st.dev.config.shown.name], [[], e.id]);
    await A.refresh(st.dev); assert.strictEqual(st.dev.state.effect, e.id);
    // Being built: it carries on where it is with every change, and nothing is written.
    M.setTry({ for: 'panels', move: 'flow', colors: ['#ff0000', '#0000ff'], speed: 6 }); await st.play('my:try'); const t0 = S._t0(st.dev); st.log = [];
    for (const c of ['#00ff00', '#00ffff', '#ffff00']) { M.setTry({ for: 'panels', move: 'flow', colors: [c, '#0000ff'], speed: 6 }); await st.play('my:try'); await sleep(30); }
    await sleep(450); assert.deepStrictEqual([st.log, S._t0(st.dev), S.playing(st.dev)], [[], t0, 'my:try']);
    st.noShow = st.noAdd = true; await st.play('Hub Pacific'); await sleep(700); assert.strictEqual(S.playing(st.dev), 'Hub Pacific'); assert.strictEqual(st.effect, '*ExtControl*');
    st.log = []; await st.play('Hub Molten'); await sleep(500); assert.deepStrictEqual(st.log, [], 'not tried again and again');
  } finally { st.close(); }
});

test('a round that begins at another step is the same round', () => {
  const f = [[[255, 0, 0], 4], [[0, 255, 0], 1], [[0, 0, 255], 7]];
  for (let from = 0; from < 30; from++) { const g = D.since(f, from); assert.strictEqual(g.reduce((n, x) => n + x[1], 0), 12); for (let t = 0; t < 12; t++) assert.ok(near(D.colourAt(g, t), D.colourAt(f, (t + from) % 12), 1), from + '/' + t); }
});

// "I just asked Nova to turn all of the living room lights on white 100%. And they sort of flashed like a different color, and then the nanoleaf shapes turned on blue."
test('on and white asked for together: white it is, whatever comes first, and also when an old effect still gets through', async () => {
  const st = await nano('127.0.0.41', { on: false, slow: 30, own: ['Forest', 'Blue'] }), acts = (l) => Promise.all(l.map(([a, v]) => A.action(st.dev, a, v)));
  try {
  for (const order of [[['power', true], ['color', '#ffffff'], ['brightness', 100]], [['color', '#ffffff'], ['power', true], ['brightness', 100]]]) {
    st.on = false; st.effect = 'Blue'; st.ct = null; st.dev.config.lastEffect = 'Blue'; st.dev.state = { on: false }; await acts(order); await sleep(400);
    assert.deepStrictEqual([st.on, st.effect, st.ct], [true, null, 6500], order[0][0] + ' first');
  }
  await A.action(st.dev, 'color', '#0000ff'); st.effect = 'Blue'; assert.ok(await until(() => st.effect === null), 'asked again');
  await A.action(st.dev, 'color', '#ffffff'); await A.action(st.dev, 'effect', 'Forest'); await sleep(300); assert.strictEqual(st.effect, 'Forest', 'picked since: left alone'); } finally { st.close(); }
});

test('the hub leaves "on" out when a colour comes with it', async () => {
  const R = require('../core/registry'), reg = Object.create((R.Registry || R).prototype); reg.adapters = { nanoleaf: A, hue: {} };
  const d = { adapter: 'nanoleaf' }; assert.strictEqual(await reg.pickedToo(d), false); setTimeout(() => (d._picked = Date.now()), 10); assert.strictEqual(await reg.pickedToo(d), true);
  assert.strictEqual(await reg.pickedToo({ adapter: 'hue', _picked: Date.now() }), false, 'one that needs the switch as well');
});

// "It turned on and then it went back to what it was playing" (29 December 2026): the Christmas effect it had itself, under what the hub paints.
test('a Christmas effect of its own is taken out from under the painting, so it can\'t show through at a restart', async () => {
  const season = require('../core/season'), was = season.off; season.off = () => true; const st = await nano('127.0.0.98', { own: ['Forest', 'Jingle Lights'], effect: 'Jingle Lights' });
  try {
    assert.strictEqual(st.dev.config.under, 'Jingle Lights'); await st.play('Hub Pacific'); assert.deepStrictEqual([st.log.slice(0, 2), st.effect, st.dev.config.under], [['state', 'display extControl'], '*ExtControl*', 'plain']);
    st.log = []; await st.play('Hub Velvet'); assert.deepStrictEqual(st.log, [], 'once');
    // A hub that starts, with the painting from before still on and nobody knows over what: once, and it goes on painting.
    clearTimeout(st.dev._keepT); S.stop(st.dev); delete st.dev.config.under; st.log = []; st.dev.config.shown.at = 0; await A.refresh(st.dev); assert.deepStrictEqual([st.log, S.playing(st.dev), st.dev.config.under], [['state', 'display extControl'], 'Hub Velvet', 'plain']);
    // One that isn't Christmas may stay under it.
    await st.play('Forest'); await A.refresh(st.dev); st.log = []; await st.play('Hub Molten'); assert.deepStrictEqual(st.log, ['display extControl']);
    // Switched on again: straight to the painting.
    st.dev.config.under = 'Jingle Lights'; await A.action(st.dev, 'power', false); st.log = []; await A.action(st.dev, 'power', true); assert.strictEqual(st.log[0], 'state'); assert.strictEqual(st.dev.config.under, 'plain'); assert.strictEqual(st.effect, '*ExtControl*');
  } finally { season.off = was; st.close(); }
});

test('it says by itself that it plays something else, and that is looked at straight away', async () => {
  let out = null; const web = http.createServer((q, r) => { assert.match(q.url, /\/t\/events\?id=1,4$/); r.writeHead(200, { 'Content-Type': 'text/event-stream' }); r.flushHeaders(); out = r; }); await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const dev = { ip: '127.0.0.1', port: web.address().port, config: { token: 't' }, state: { effect: 'Forest' } }, got = [], off = () => out.write('id: 1\ndata: {"events":[{"attr":1,"value":false}]}\n\n'), say = (v) => out.write('id: 4\ndata: {"events":[{"attr":1,"value":"' + v + '"}]}\n\n');
  try {
    A.listen(dev, (n) => got.push(n)); A.listen(dev, () => got.push('twice')); assert.ok(await until(() => out)); say('Forest'); say('*ExtControl*'); await sleep(40); say('Jingle Lights'); assert.ok(await until(() => got.length)); await sleep(30); assert.deepStrictEqual(got, ['Jingle Lights']);
    dev.state.on = true; off(); assert.ok(await until(() => got.length > 1)); assert.strictEqual(got[1], 'off'); dev.state.on = false; off(); await sleep(30); assert.strictEqual(got.length, 2);
    out.end(); assert.ok(await until(() => !dev._ears), 'and it can be asked again');
  } finally { if (dev._ears) dev._ears.destroy(); web.close(); web.closeAllConnections(); }
});

// "Can you remove Christmas Glow? It flicked on during a schedule on my Shapes" (30 December 2026).
test('Christmas Glow is taken off the Nanoleaf once Christmas is over, and nothing else of its own', async () => {
  const season = require('../core/season'), was = season.off; let off = false; season.off = () => off;
  const st = await nano('127.0.0.116', { own: ['Forest', 'Christmas Glow', 'Jingle Lights'], effect: 'Forest' });
  try {
    assert.deepStrictEqual(st.own, ['Forest', 'Christmas Glow', 'Jingle Lights'], 'in December it stays');
    off = true; st.dev.config.lastEffect = 'Christmas Glow'; await A.refresh(st.dev);
    assert.deepStrictEqual([st.own, st.log.filter((x) => /^delete/.test(x)), st.dev._names.includes('Christmas Glow')], [['Forest', 'Jingle Lights'], ['delete Christmas Glow'], false]);
    assert.strictEqual(st.dev.config.lastEffect, 'Forest');
    st.log = []; await A.refresh(st.dev); assert.deepStrictEqual(st.log, [], 'once it is gone there is nothing more to do');
  } finally { season.off = was; st.close(); }
});

test('switched on by a schedule with a Christmas effect of its own in its memory: a plain colour first, never a glimpse of it', async () => {
  const season = require('../core/season'), was = season.off; season.off = () => true;
  const st = await nano('127.0.0.96', { own: ['Forest', 'Jingle Lights'], effect: 'Jingle Lights', on: false });
  try {
    assert.strictEqual(st.dev.config.under, 'Jingle Lights'); st.dev.config.lastEffect = null; st.dev.state.effect = null; st.log = [];
    const seen = []; const watch = setInterval(() => seen.push(st.on && st.effect), 1);
    await A.action(st.dev, 'power', true); await A.action(st.dev, 'effect', 'Forest'); clearInterval(watch);
    assert.deepStrictEqual([st.log[0], st.effect, st.dev.config.under], ['state', 'Forest', 'plain']); assert.ok(!seen.includes('Jingle Lights'), seen.join());
    // Off again, and woken by picking its effect straight away.
    await A.action(st.dev, 'power', false); st.dev.state.on = false; st.dev.config.under = 'Jingle Lights'; st.effect = 'Jingle Lights'; st.log = [];
    await A.action(st.dev, 'effect', 'Forest'); assert.deepStrictEqual([st.log[0], st.log.includes('select Forest'), st.effect], ['state', true, 'Forest']);
  } finally { season.off = was; st.close(); }
});

// "Half of them are on and half of them are off, and it says they're off in the Nanoleaf app" (30 December 2026)
test('switched off while the hub was just looking at it: nothing is painted on it any more, and it stays off', async () => {
  const season = require('../core/season'), was = season.off; season.off = () => true; const st = await nano('127.0.0.99', { own: ['Forest', 'Jingle Lights'], effect: 'Jingle Lights' });
  try {
    for (const under of ['plain', undefined]) {
      await st.play('Hub Velvet'); st.dev.config.shown.at = 0; st.dev.config.under = under; st.slow = 60; const look = A.refresh(st.dev); await sleep(20); st.slow = 0; // the answer "it's on" is on its way
      S.stop(st.dev); st.log = []; await A.action(st.dev, 'power', false); await look; await sleep(80); assert.strictEqual(S.playing(st.dev), null, 'no colours sent'); assert.strictEqual(st.on, false);
      await until(() => st.log.length > 1); assert.deepStrictEqual([st.log, st.on], [['state', 'state'], false], 'told once more that it is off, for a colour that was still on its way'); await A.action(st.dev, 'power', true); st.dev.config.shown = null;
    }
    // Off in its own app while the hub paints: that stops, and it's told once more.
    await st.play('Hub Velvet'); st.dev.config.shown.at = 0; st.on = false; st.log = []; await A.refresh(st.dev); assert.deepStrictEqual([S.playing(st.dev), st.log, st.on], [null, ['state'], false]);
    await A.action(st.dev, 'power', false); await A.action(st.dev, 'power', true); await sleep(200); assert.strictEqual(st.on, true, 'on again at once: it stays on');
  } finally { season.off = was; st.close(); }
});

test('an effect built here, at another speed and in other colours, again and again: it plays, under its own name, and never an endless round', async () => {
  const C = require('../core/choices'), store = require('../core/store'), T = require('../core/tempo'), own = M.save({ for: 'panels', name: 'My Stained Glass', move: 'flow', colors: ['#0000ff', '#00c8ff'], speed: 4 });
  const st = await nano('127.0.0.108', {});
  try {
    let id = own.id; const seen = new Set();
    for (const o of [{ speed: 57 }, { speed: 70 }, { speed: 30, colors: ['#ff0000', '#ffaa00'], scheme: 'Fire' }, { speed: 50, colors: ['#00ff00'] }, { speed: 50 }]) {
      id = C.value(st.dev, id, o); seen.add(id); await st.play(id); assert.strictEqual(S.playing(st.dev), id); assert.ok(D.live(id, PANELS, 0, T.of(st.dev, id)).length); assert.strictEqual(C.base(id).id, own.id);
    }
    assert.ok(seen.size >= 4); assert.deepStrictEqual(M.get(own.id).colors, ['#0000ff', '#00c8ff'], 'the one that was built stays as it is'); assert.ok(store.load().settings.fxPicks.every((p) => /^my:p/.test(p.id) && p.of === own.id));
    // What went wrong before is still in the settings: it's out of the way, and the effect itself plays.
    store.load().settings.fxPicks.unshift(Object.assign({}, M.get(own.id), { of: own.id, tempo: 57 })); assert.strictEqual(M.pick(own.id), null); assert.strictEqual(C.base(own.id).recipe.name, 'My Stained Glass');
    await st.play(C.value(st.dev, own.id, { speed: 57 })); assert.strictEqual(M.LIST({ panels: () => true }, st.dev).filter((e) => e.id === own.id).length, 1);
  } finally { st.close(); }
});

test('one "no" to being painted is asked again, and a real one is said in plain words', async () => {
  const st = await nano('127.0.0.109', {}), { friendlyError } = require('../core/registry');
  try {
    await st.play('Hub Pacific'); S.stop(st.dev); st.noLive = true; setTimeout(() => { st.noLive = false; }, 60); await st.play('Hub Molten'); assert.strictEqual(S.playing(st.dev), 'Hub Molten', 'painted after all');
    S.stop(st.dev); st.noLive = st.noAdd = st.noShow = true; await assert.rejects(st.play('Hub Velvet'), (e) => e.refused && /didn't take "Velvet"/.test(e.message) && !/\d/.test(e.message));
    for (const e of [new Error('Nanoleaf said 400'), (() => { try { (function f() { f(); })(); } catch (x) { return x; } })()]) assert.ok(!/\d|stack/i.test(friendlyError(e)), friendlyError(e));
  } finally { st.close(); }
});

test('the picture on the screen knows the step the Nanoleaf is at: picked again, and after the hub has started again', async () => {
  const st = await nano('127.0.0.111', {}), film = D.live('Hub Pacific', PANELS, 0), long = film[0].frames.reduce((n, f) => n + f[1], 0) * 100;
  const wall = () => frames(st.hub['Hub Pacific']).map((p) => D.colourAt(p.frames, ((Date.now() - st.selected) / 100) % (long / 100))), screen = (dev) => film.map((p) => D.colourAt(p.frames, ((((Date.now() - A.since(dev)) / 100) % (long / 100)) + long / 100) % (long / 100)));
  const same = (dev, what) => { const a = wall(), b = screen(dev); a.forEach((c, i) => assert.ok(near(c, b[i], 14), what + ' ' + [c, b[i]])); };
  try {
    await st.play('Hub Pacific'); assert.ok(await until(() => st.effect === 'Hub Pacific' && !S.playing(st.dev))); same(st.dev, 'taken over');
    await st.play('Hub Molten'); await sleep(80); await st.play('Hub Pacific'); assert.strictEqual(S.playing(st.dev), null); same(st.dev, 'picked again');
    const again = { id: st.dev.id, name: 'N', ip: st.dev.ip, port: 16021, config: JSON.parse(JSON.stringify(st.dev.config)), info: {}, state: {} }; await A.refresh(again); same(again, 'after a restart');
    await A.action(again, 'color', '#ff0000', {}); assert.ok(!again.config.film);
  } finally { st.close(); }
});
