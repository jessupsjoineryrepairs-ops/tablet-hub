'use strict';
// Nanoleaf panels, Shapes, Lines, Canvas, Elements and Essentials: local "OpenAPI" on port 16021.
// Pairing: hold the power button on the controller for 5–7 seconds until the lights flash, then tap Pair.

const crypto = require('crypto');
const net = require('../core/net');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

const designs = require('../core/designs'), stream = require('../core/nanostream'), tempo = require('../core/tempo');

const PORT = 16021, SETTLE = Number(process.env.HUB_NANO_SETTLE_MS) || 600; // how long a Nanoleaf gets between being asked what it plays
function base(dev) { return 'http://' + dev.ip + ':' + (dev.port || PORT) + '/api/v1'; }

const { HEXES, MAP: SPOTS } = require('../core/panels');
const MAP = SPOTS.map((p, i) => ({ panelId: i + 1, x: p[0], y: p[1], shapeType: i < HEXES ? 7 : 9 })); // to draw on until the panels have said where they are
const turned = (info) => Number((((info.panelLayout || {}).globalOrientation) || {}).value) || 0;
const panels = (info) => (((info.panelLayout || {}).layout || {}).positionData || []).filter((p) => p.panelId > 0);

// The designs that suit how its panels hang (worked out again when they were moved).
function offered(dev, info) {
  const list = panels(info), key = list.map((p) => [p.panelId, p.x, p.y].join()).join(' ') + turned(info);
  if (dev._offeredFor !== key) { dev._offeredFor = key; dev._offered = designs.offered(list, turned(info)); dev._layout = designs.layout(list, turned(info)); }
  return dev._offered;
}

// Painted for only a few seconds: what it says now may still be from before.
const young = (shown) => !!shown.live && Date.now() - (shown.at || 0) < 3000;

function fromInfo(dev, info) {
  const s = info.state || {};
  const st = {
    on: !!(s.on && s.on.value),
    brightness: s.brightness ? s.brightness.value : undefined,
    color: null,
  };
  if (s.colorMode === 'hs' && s.hue) {
    const c = hsvToRgb(s.hue.value, (s.sat ? s.sat.value : 100) / 100, 1);
    st.color = rgbToHex(c.r, c.g, c.b);
  }
  if (s.colorMode === 'ct' && s.ct) st.white = require('../core/palette').white(s.ct.value);
  if (info.effects) {
    // A design that is shown without being saved on it has no name there, only "*Dynamic*" or "*ExtControl*".
    const shown = dev.config.shown && (dev.config.shown.as === info.effects.select || young(dev.config.shown)) ? dev.config.shown.name : null;
    if (shown) { st.color = null; delete st.white; }
    st.effect = shown || (info.effects.select && !/^\*.*\*$/.test(info.effects.select) ? info.effects.select : null);
    st.effects = (info.effects.effectsList || []).map((n) => ({ id: n, name: n }));
    // The hub's own designs, put on the Nanoleaf when they're picked (only panels know where they hang). Marked, so they're told apart from Nanoleaf's.
    if (dev._looks) for (const e of st.effects) Object.assign(e, dev._looks[e.id]);
    if (panels(info).length > 1) st.effects = offered(dev, info).map((d) => ({ id: d.id, name: d.name, by: 'hub', about: d.about, move: d.kind, colors: d.colours, pic: true })).concat(st.effects.filter((e) => !designs.byId(e.id)));
  }
  if (dev.config.dark && !st.effect && /^\*(?!Solid)/.test((info.effects || {}).select || '')) st.effect = dev.config.lastEffect || null; // (the black it was given before it went off is nobody's effect)
  return st;
}

// Friendly names from the model number, e.g. NL42 → "Nanoleaf Shapes".
const MODELS = { NL22: 'Nanoleaf Triangles', NL29: 'Nanoleaf Canvas', NL42: 'Nanoleaf Shapes', NL45: 'Nanoleaf Essentials',
  NL47: 'Nanoleaf Triangles', NL48: 'Nanoleaf Mini Triangles', NL52: 'Nanoleaf Elements', NL59: 'Nanoleaf Lines', NL62: 'Nanoleaf 4D', NL69: 'Nanoleaf Skylight' };
function modelName(md) { return MODELS[String(md || '').toUpperCase().slice(0, 4)] || null; }
// SSDP search types say the model before pairing: nanoleaf_aurora:light = the original triangle panels.
function modelFromSt(sts) {
  for (const st of sts || []) {
    if (/^nanoleaf_aurora:/i.test(st)) return 'NL22';
    const m = /^nanoleaf:(nl\d+)/i.exec(st);
    if (m) return m[1].toUpperCase();
  }
  return null;
}

function device(ip, port, txt, name) {
  const idPart = String((txt && txt.id) || ip).toLowerCase().replace(/[^0-9a-z]/g, '');
  return {
    id: 'nanoleaf-' + idPart, adapter: 'nanoleaf', kind: 'light', ip, port: port || PORT,
    name: modelName(txt && txt.md) || name || 'Nanoleaf', caps: ['onoff', 'brightness', 'color', 'effects', 'pair'],
    info: { model: (txt && txt.md) || 'Nanoleaf', firmware: txt && txt.srcvers },
  };
}

// The colours and the movement of the effects that are on it: asked once, and again when the list changes.
// "The Nanoleaf Triangles came back on" (3 January 2027), some minutes after they were switched off, and just after the hub had started again for an update; so had the ones that stayed lit the evening
// before, and on 30 December. All the hub sent them at a start was this: reading every effect that is on it, which a slow controller goes through one by one. So one that is off is only ever asked how it is
// (GET), nothing else, and what was read is kept over a start (config.looks), for a week.
const KEEP_MS = 7 * 86400000, CALM_MS = 15000; // (CALM: nor just after it was told something: reading all of that holds up what it is doing)
async function looks(dev, info) {
  const names = ((info.effects || {}).effectsList || []).join('|'), had = dev.config.looks; if (!dev._looks && had) { dev._looks = had.looks; dev._own = had.own; }
  if (!names || dev._looksFor === names) return; const is = mark(names);
  if (had && had.is === is && Date.now() - had.at < KEEP_MS) { dev._looksFor = names; return; }
  if (!((info.state || {}).on || {}).value || Date.now() - (dev._toldAt || 0) < CALM_MS) return;
  dev._looksFor = names;
  try {
    const r = await net.request('PUT', base(dev) + '/' + dev.config.token + '/effects', { body: { write: { command: 'requestAll' } }, timeout: 8000 });
    const P = require('../core/palette'), out = {}, own = dev._own = {};
    for (const a of (r.status === 200 && JSON.parse(r.body).animations) || []) {
      const colors = P.ofNanoleaf(a.palette) || P.ofAnim(a.animData);
      out[a.animName] = { colors: colors || undefined, move: /rhythm/i.test(a.pluginType || '') ? 'Moves to music' : designs.moveName(a.pluginUuid) || undefined };
      if (!/rhythm/i.test((a.pluginType || '') + (a.animType || ''))) own[a.animName] = { data: a.animData || null, plugin: a.pluginUuid || null, colors, step: ['transTime', 'delayTime'].reduce((n, t) => n + (Number((a[t] || {}).maxValue || a[t]) || Number(((Array.isArray(a.pluginOptions) ? a.pluginOptions : []).find((o) => o.name === t) || {}).value) || 0), 0) };
    }
    dev._looks = out; const mine = Object.fromEntries(Object.entries(own).filter(([n]) => !designs.byId(n))); dev.config.looks = { is, at: Date.now(), looks: out, own: JSON.stringify(mine).length < 60000 ? mine : {} };
  } catch (e) { /* the list shows names only */ }
}

// ---- Playing one of the hub's designs (core/designs.js), or an effect built here (core/myfx.js) ----
// Painted live by the hub it shows at once, and so does the next one: nothing has to be written on the Nanoleaf first, and trying them out leaves nothing
// behind on it. One that stays on is put on the Nanoleaf after a while. That then plays it by itself, also without the hub, and goes on from the very step
// where the painting was, so nobody sees the change.
const STAY = process.env.HUB_NANO_STAY_MS == null ? 8000 : Number(process.env.HUB_NANO_STAY_MS); // 0: put on it straight away
const MOST = 5000; // colours in all that are put on a Nanoleaf for one design
const LIVE = { live: { command: 'display', animType: 'extControl', extControlVersion: 'v2' }, 'live 1': { command: 'display', animType: 'extControl' } }; // ('live 1': the first Nanoleafs with old software)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const url = (dev, path) => base(dev) + '/' + dev.config.token + (path || '/');
const put = (dev, path, body, timeout) => {
  const w = body.write || {}, turn = dev._turn || 0, lights = path === '/state' ? (body.on || {}).value !== false : !/^(request|delete)/.test(w.command);
  return net.request('PUT', url(dev, path), { body, timeout }).then((r) => {
    if (r.status >= 300) throw Object.assign(new Error('Nanoleaf said ' + r.status), { status: r.status });
    if (lights && w.animName !== DARK && (path !== '/state' || body.hue || body.ct)) delete dev.config.dark; // it has something to show again
  }).finally(() => { if (lights) landed(dev, turn); });
};
// Something that lights it was still on its way when it was told to go off, and arrived after that: told once more.
function landed(dev, turn) { if (!dev._offAt || turn >= dev._offTurn) return; console.log('[nanoleaf] ' + dev.name + ' got something after it was told to go off: off once more'); offAgain(dev, 30); }
// "Hub worked": switched on and off again, every panel was dark (2 January 2027). Just off does nothing on one that says it is off already, so the first Nanoleafs are given their black once more as well (darken).
// How bright it was before it flashed (_signal), put back once; whatever is asked of it meanwhile.
async function asBright(dev) { const b = dev._bri; if (b === undefined) return; await put(dev, '/state', { brightness: { value: b, duration: 0 } }); if (dev._bri === b) dev._bri = undefined; }
const WARM = { hue: { value: 30 }, sat: { value: 55 } };
function offAgain(dev, ms) {
  const at = dev._offAt, still = () => dev._offAt === at && !stream.playing(dev); clearTimeout(dev._offT);
  dev._offT = setTimeout(async () => {
    if (!still()) return; dev._dim = at;
    try { await darken(dev, still); if (still()) await asBright(dev).catch(() => {}); if (still()) { await put(dev, '/state', { on: { value: false } }); if (dev.config.dark) dev.config.dark = 'off'; } } catch (e) { /* it is asked how it is all the time */ } finally { if (dev._dim === at) dev._dim = 0; }
  }, ms); if (dev._offT.unref) dev._offT.unref();
}
const selected = (i) => ((i.state || {}).on && i.state.on.value === false ? null : (i.effects || {}).select) || null; // what it says it plays; null while it's off
const old = (dev) => /^NL22/i.test((dev.info || {}).model || ''); // the first Nanoleafs: the Light Panels, "the Triangles"
// Does what it says it plays mean that it's being painted? The first ones don't say "*ExtControl*" but "*Dynamic*". The hub took that for a no: it painted for a few seconds, stood still, and began anew another way.
const painting = (dev, as) => /ExtControl/i.test(as || '') || (old(dev) && /^\*Dynamic\*$/i.test(as || ''));
// How what it plays got there, for the line on its page (how). way: run = its panels do it themselves, sent = the hub sends it over the Wi-Fi.
const tells = (dev, o) => { dev._tells = Object.assign({ at: Date.now(), no: [] }, o); };
const first = (dev) => !!(dev.config.shown || {}).first;
// "Half of them are on and half of them are off, and it says they're off" (30 December 2026), and once more at the end of a schedule on 2 January 2027: the hub had them as off, and five of
// the ten Triangles stayed lit for half an hour. Nothing it can be asked tells that; it says it is off. So whatever its panels still do after an off, they do it in black: the first Nanoleafs
// stop their effect before they are switched off. config.dark: black is what it has now ('going'; 'off': told to go off since then; 'seen': it says it is), so whatever switches it on puts its effect back.
// "Just turn on, only a couple of panels" (3 January 2027, 12:30 at night): half an hour after the off, and nobody had sent them anything. Since the evening before, the effects run in the Nanoleaf itself
// (run), round and round, and nothing says that being switched off stops that. Now it is the black that goes round in there: whatever comes through of it can't be seen.
// -> true: it is black; false: it won't have that, or has no need of it; null: no answer
const DARK = 'Hub dark';
async function darken(dev, still) {
  const l = ((dev._panels || {}).list || []).map((p) => p.panelId); if (!old(dev) || !l.length || !(dev.config.lastEffect || dev.config.shown || stream.playing(dev) || dev._flash)) return false; // (a plain colour stands still already)
  const w = { command: 'display', version: '2.0', animName: DARK, animType: 'custom', colorType: 'HSB', animData: [l.length].concat(...l.map((id) => [id, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 20])).join(' '), loop: true, palette: [], hasOverlay: false }, plain = Object.assign({}, w, { version: '1.0' }); delete plain.hasOverlay;
  for (const x of / 1$/.test((dev.config.runs || {}).way || '') ? [plain, w] : [w, plain]) {
    if (!still()) return null; const sent = put(dev, '/effects', { write: x }, 2500).then(() => { dev.config.dark = 'going'; return true; }, (e) => (e.status ? false : null)); dev._black = sent; // (whatever is asked for meanwhile waits for it, so the black can't come in over that)
    const r = await sent; if (dev._black === sent) dev._black = null; if (r) { await wait(SETTLE); return true; } if (r === null) return null; // (just off, then)
  }
  return false;
}
// It is told to go off now. still(): nothing else was asked for since.
function offFrom(dev, gone) { const at = dev._offAt = dev._dim = Date.now(); dev._offTurn = dev._turn || 0; clearTimeout(dev._offT); return () => !gone() && dev._offAt === at; }
const filmOf = (dev, name) => { const p = dev._panels; return p && p.list.length ? designs.live(name, p.list, p.turn, tempo.of(dev, name)) || theirFilm(dev, name) : null; };
// One of the Nanoleaf's own, or made in its app, as far as it tells about it: the very colours of every panel, or else its colours, the kind of movement and how long that takes.
// Not one that goes by the music: only the Nanoleaf hears that.
const LIKE = { flow: 'flow', wheel: 'wheel', explode: 'burst', highlight: 'sparkle', random: 'jump', fade: 'fade' };
function theirFilm(dev, name) {
  const a = (dev._own || {})[name], p = dev._panels; if (!a) return null; const k = tempo.of(dev, name), key = [name, k, p.turn, JSON.stringify(p.list)].join('|'), had = dev._ownFilm; if (had && had.key === key) return had.film;
  const all = designs.places(p.list, p.turn), is = a.data ? require('../core/film').anim(a.data) : {}; let l = null;
  if (all.some((x) => is[x.id])) l = all.map((x) => (is[x.id] ? is[x.id].map(([c, s]) => [c, Math.max(1, Math.round(s * 10))]) : [[[0, 0, 0], 10]]));
  else if (a.colors && a.colors.length) {
    l = require('../public/effects.js').frames({ for: 'panels', move: LIKE[designs.moveKey(a.plugin)] || 'flow', colors: a.colors, speed: 4 }, all);
    const now = Math.max(...l.map((f) => f.reduce((n, x) => n + x[1], 0))), want = a.colors.length * Math.max(5, Math.min(100, a.step || 20)); l = designs.quicker(l, now / want);
  }
  const film = l && all.map((x, i) => ({ id: x.id, frames: k === 1 ? l[i] : designs.quicker([l[i]], k)[0] })); dev._ownFilm = { key, film }; return film;
}
function mark(x) { return crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12); }
// Is this very design on it already? Then picking it is all there is to do.
// Kept as "<which design>@<the step it begins with there>": one put on it from the middle of its painting begins in the middle when it's picked again, and the picture of it on
// the screen has to as well ("the preview says something not totally different to what's playing", 2 January 2027). One of before that, without a step, is put on it once more.
const keptAt = (dev, name, film) => { const m = /^(\w+)@(\d+)$/.exec((dev.config.kept || {})[name] || ''); return m && m[1] === mark(film) && (dev._names || []).includes(name) ? Number(m[2]) : null; };
const kept = (dev, name, film) => keptAt(dev, name, film) !== null;
// What it plays by itself and since when. Kept with it, so after a restart of the hub the picture on the screen is still at the same step.
const plays = (dev, film) => { dev._film = film; if (film) dev.config.film = film; else delete dev.config.film; };
function playing(dev, name) { // it plays this one now, as far as the tiles and the next pick are concerned
  const d = designs.byId(name);
  dev.config.lastEffect = name;
  dev.state = Object.assign({}, dev.state, { on: true, effect: name, color: null, palette: d ? d.colours : ((dev._own || {})[name] || {}).colors || null }); delete dev.state.white;
  return { refreshLater: true };
}

// What it played before the hub began to paint is still in it, and comes up again whenever the painting stops for a moment, as at every restart of the hub: a Christmas
// effect did that night after night ("it turned on and then it went back to what it was playing", 29 December 2026). So a plain colour goes under the painting first.
// config.under: the last effect of its own it played, or 'plain' once that is out of the way.
const xmas = (n) => require('../core/season').isXmas(n, { name: n }), below = (dev) => dev.config.under !== 'plain' && require('../core/season').off() && (!dev.config.under || xmas(dev.config.under));
async function clear(dev, film) {
  if (!below(dev)) return; const c = ((film[0] || {}).frames || [[[255, 150, 50]]])[0][0], h = rgbToHsv(c[0], c[1], c[2]);
  await put(dev, '/state', { on: { value: true }, hue: { value: Math.round(h.h) % 360 }, sat: { value: Math.round(h.s * 100) } }).then(() => { console.log('[nanoleaf] ' + dev.name + ': ' + (dev.config.under || 'what it had') + ' is out from under the painting'); dev.config.under = 'plain'; }, () => {});
}
// "Can you remove Christmas Glow?" (30 December 2026): an effect of the Nanoleaf's own that kept coming up for a moment when a schedule switched the Shapes on.
// Taken off the Nanoleaf itself, so neither its memory, its app nor the hub can bring it up. Only once Christmas is over; anything else of its own stays.
const UNWANTED = /^christmas glow$/i;
async function drop(dev) {
  if (!(dev.state || {}).on || dev._handing || !require('../core/season').off()) return;
  for (const n of (dev._names || []).filter((x) => UNWANTED.test(x))) {
    try { await put(dev, '/effects', { write: { command: 'delete', animName: n } }); } catch (e) { if (e.status !== 404 && e.status !== 422) { console.warn('[nanoleaf] ' + dev.name + ': ' + n + ' not taken off yet: ' + e.message); continue; } }
    dev._names = dev._names.filter((x) => x !== n); if (dev.config.kept) delete dev.config.kept[n];
    if (dev.config.lastEffect === n) dev.config.lastEffect = null; if (dev.config.under === n) delete dev.config.under; if ((dev.state || {}).effect === n) dev.state.effect = null;
    console.log('[nanoleaf] ' + dev.name + ': ' + n + ' taken off it, as asked');
  }
}
// Woken from off: with a Christmas effect of its own still in its memory, a plain colour first, so that effect doesn't show for a moment.
async function wake(dev, film) { if (!(dev.state && dev.state.on) && below(dev)) { await clear(dev, film || []); return dev.config.under === 'plain'; } return false; }
// The first ones say which port they listen to.
async function openIt(dev, way) {
  const turn = dev._turn || 0, r = await net.request('PUT', url(dev, '/effects'), { body: { write: LIVE[way] } }).finally(() => landed(dev, turn)); if (r.status < 300) delete dev.config.dark; if (r.status >= 300) throw Object.assign(new Error('Nanoleaf said ' + r.status), { status: r.status });
  if (way === 'live 1') try { const p = Number(JSON.parse(r.body).streamControlPort); if (p > 1023 && p < 65536) dev._port1 = p; } catch (e) { /* no answer with it: the usual one */ }
}
// Painted by the hub from now on. False when it won't have that. gone(): something else was asked for meanwhile.
async function paint(dev, name, film, gone, t0, from) {
  const sure = dev.config.paints, ways = sure ? [sure.way] : old(dev) ? ['live', 'live 1'] : ['live'];
  for (const way of ways) {
    // A "no" can be one bad moment ("it said 400 or something", 2 January 2027): one that has always taken it is asked again before the hub does something else.
    const open = async () => { for (let n = sure ? 2 : 0; ; n--) try { return await openIt(dev, way); } catch (e) { if (!e.status || !n || gone()) throw e; await wait(SETTLE); } }, one = way === 'live 1';
    const under = below(dev); if (under) { await clear(dev, film); if (gone()) return true; }
    if (under || !(sure && stream.playing(dev))) try { await open(); } catch (e) { if (!e.status) throw e; if (sure) dev.config.paints = null; console.warn('[nanoleaf] ' + dev.name + ' won\'t be painted (' + way + '): ' + e.message); continue; }
    if (gone()) return true;
    dev.config.shown = { name, as: sure ? sure.as : '*ExtControl*', live: true, first: one, at: Date.now(), led: !!dev._led };
    stream.start(dev, name, film, one, t0, from); tells(dev, { way: 'sent', name, no: (dev._noRun > Date.now() && dev._saidNo) || [] });
    if (sure) { // it has always done it: looked at a moment later, without anybody waiting for that
      clearTimeout(dev._look); dev._look = setTimeout(() => check(dev, name, open, gone).catch(() => {}), SETTLE); if (dev._look.unref) dev._look.unref();
      return true;
    }
    for (let n = 0; n < 5; n++) { // the first time ever: only when it says so itself
      await wait(SETTLE); if (gone()) return true;
      const as = await net.getJson(url(dev)).then(selected, () => null); if (gone()) return true;
      if (painting(dev, as)) { dev.config.paints = { way, as }; dev.config.shown.as = as; return true; }
    }
    console.warn('[nanoleaf] ' + dev.name + ' says yes to being painted (' + way + '), but isn\'t');
    stream.stop(dev); dev.config.shown = null;
  }
  notLive(dev);
  return false;
}
// Not asked again for a while. (Not until the hub restarts, as it was: one bad moment, and strips could not go along with it any more for all of that evening.)
function notLive(dev) { dev._notLive = true; const t = setTimeout(() => { dev._notLive = false; }, 600000); if (t.unref) t.unref(); }
async function check(dev, name, open, gone) {
  for (let n = 0; n < 3; n++) {
    const i = await net.getJson(url(dev)).catch(() => null); if (gone()) return;
    if (!i || selected(i) === (dev.config.paints || {}).as) return;
    if (n === 2) break;
    if ((i.state || {}).on && i.state.on.value === false) await put(dev, '/state', { on: { value: true } }); // (switched off on the Nanoleaf itself just before)
    await open(); await wait(SETTLE); if (gone()) return;
  }
  console.warn('[nanoleaf] ' + dev.name + ' isn\'t being painted any more; ' + name + ' is put on it instead');
  dev.config.paints = null; notLive(dev); stream.stop(dev); dev.config.shown = null;
  await putOn(dev, name, gone);
}

// It stays on: onto the Nanoleaf with it. Not while strips go along with it (_led, core/mirror.js): a Nanoleaf that plays by itself keeps its own time, and after some minutes the two
// aren't at the same step any more. "The strips are actually doing what the Shapes are doing, exactly the same: the colours, the movement, the speed" (31 December 2026): painted
// by the hub all the time, both go by one clock.
function later(dev, name) {
  clearTimeout(dev._keepT); if (!STAY || name === 'my:try' || dev._onlyPaint || dev._led) return;
  dev._keepT = setTimeout(() => keep(dev, name).catch((e) => console.warn('[nanoleaf] ' + dev.name + ' keeps being painted: ' + e.message)), STAY); if (dev._keepT.unref) dev._keepT.unref();
}
async function keep(dev, name) {
  const p = dev._panels, turn = dev._turn, gone = () => dev._turn !== turn || stream.playing(dev) !== name;
  if (gone() || !p) return; const i = await net.getJson(url(dev)).catch(() => null); if (gone() || (i && !selected(i))) return; // (switched off by its own button: nothing is written on it then)
  const film = filmOf(dev, name), id = mark(film), said = [];
  // Something else is being painted by now, and the word to play this one came after it: painting again (it would stay on the one before, deaf to the hub).
  const back = () => (stream.playing(dev) ? put(dev, '/effects', { write: LIVE[first(dev) ? 'live 1' : 'live'] }).catch(() => {}) : undefined);
  const no = dev._noRun > Date.now() && dev._saidNo; if (no && /^my:/.test(name)) return; // (it has just said no to having it without a name)
  if (film.reduce((n, x) => n + x.frames.length, 0) > MOST) return; // too long for a Nanoleaf: the hub goes on painting it
  let ways = designs.writes(name, p.list, p.turn).map((w) => w[0]).filter((w) => (no ? /^saved design/ : /design/).test(w)), full = false;
  if (ways.includes(dev.config.takes)) ways = [dev.config.takes].concat(ways.filter((w) => w !== dev.config.takes));
  while (ways.length) {
    const way = ways.shift(), saved = /^saved/.test(way), lead = saved ? 1000 + (dev._wrote || 1000) : (dev._wrote || 500), from = stream.at(dev, lead); let due = Date.now() + lead;
    const w = designs.writes(name, p.list, p.turn, from, tempo.of(dev, name)).find((x) => x[0] === way)[1], began = Date.now(); // it begins with the step the painting is at by then
    try {
      await put(dev, '/effects', { write: w }, 10000); dev._wrote = Math.min(5000, Date.now() - began);
      if (saved) { const k = dev.config.kept || {}; delete k[name]; k[name] = id + '@' + from; dev.config.kept = k; } // it has it now, whatever is picked next
      if (gone()) return saved ? undefined : await back();
      dev._handing = true;
      if (saved) {
        if (due < Date.now() + 40 && stream.round(dev) <= 30000) due += stream.round(dev); // it took longer than that: the next time it's at that step
        await wait(due - Date.now() - 60); if (gone()) return; await put(dev, '/effects', { select: name }); if (gone()) return await back();
      }
      let as = null;
      for (let n = 0; n < 3; n++) { await wait(SETTLE); if (gone()) return; as = await net.getJson(url(dev)).then(selected); if (gone()) return; if (saved ? as === name : as && as !== '*Solid*' && !/ExtControl/i.test(as)) break; if (n === 2) throw new Error('it plays ' + as); }
      const t0 = stream._t0(dev); stream.stop(dev); plays(dev, { id, name, t0 }); tells(dev, { way: 'kept', name });
      if (saved) { dev.config.shown = null; dev._names = (dev._names || []).filter((x) => x !== name).concat(name); } else dev.config.shown = { name, as, live: false, first: false };
      if (!/^my:/.test(name)) dev.config.takes = way;
      console.log('[nanoleaf] ' + dev.name + ' plays ' + name + ' by itself now (' + way + (said.length ? '; not: ' + said.join(', ') : '') + ')');
      if (dev._save) dev._save();
      return;
    } catch (e) {
      said.push(way + ' ' + (e.status || e.message)); if (gone()) return;
      if (!e.status) { await put(dev, '/effects', { write: LIVE[(dev.config.shown || {}).first ? 'live 1' : 'live'] }).catch(() => {}); continue; } // back to painting it
      // No room left on it? Then the hub's own design that was picked longest ago goes: it's put on again whenever it's picked.
      if (saved && !ways.some((x) => /^saved/.test(x)) && !full && await room(dev, name)) { full = true; ways.unshift('saved design'); }
    } finally { dev._handing = false; }
  }
  dev._onlyPaint = true; // not tried again until the hub restarts
  console.log('[nanoleaf] ' + dev.name + ' keeps being painted by the hub (' + name + '; not: ' + said.join(', ') + ')');
}
async function room(dev, name) {
  const age = Object.keys(dev.config.kept || {}), old = (dev._names || []).filter((n) => /^Hub /.test(n) && designs.byId(n) && n !== name).sort((a, b) => age.indexOf(a) - age.indexOf(b))[0];
  if (!old || (dev._names || []).length < 30) return false;
  try { await put(dev, '/effects', { write: { command: 'delete', animName: old } }); } catch (e) { return false; }
  dev._names = dev._names.filter((n) => n !== old); if (dev.config.kept) delete dev.config.kept[old];
  console.log('[nanoleaf] ' + dev.name + ' was full: ' + old + ' made room for ' + name);
  return true;
}

// Without painting it first: written on it, and only called done when it plays.
async function putOn(dev, name, gone) {
  const d = designs.byId(name), play = async () => { const i = await net.getJson(url(dev)); return selected(i) === name; };
  // Painted afresh each time, so it still fits after the panels are moved, and comes back if it was deleted in the Nanoleaf app.
  const info = await net.getJson(url(dev)); if (gone()) return null;
  const said = [], before = info.effects && info.effects.select, ways = designs.writes(name, panels(info), turned(info), 0, tempo.of(dev, name));
  // The way it took last time first (for a painted design never its simpler movement: that stays the last resort).
  const painted = ways.some((w) => w[0] === 'live'), best = ways.findIndex((w) => w[0] === (painted ? dev.config.takes : dev.config.takesMove));
  if (best > 0) ways.unshift(ways.splice(best, 1)[0]);
  const live = ways.findIndex((w) => w[0] === 'live');
  if (live >= 0 && /^NL22/i.test(info.model || (dev.info || {}).model || '')) { ways[live].push(true); ways.splice(live + 1, 0, ['live 1', LIVE['live 1']]); }
  let how = null, full = false;
  dev._palFor = null; dev.config.shown = null;
  await put(dev, '/state', { on: { value: true } });
  for (const [way, w, sure] of ways) { // sure: only when it says so itself
    if (gone()) return null;
    const save = w.command === 'add', painting = /^live/.test(way);
    try {
      // A painted design is a lot to store: it gets time for that. An answer that's late isn't a no: what counts is whether it plays.
      await put(dev, '/effects', { write: w }, 10000).catch((e) => { if (e.status) throw e; });
      for (let n = 0; n < 6 && !how; n++) {
        if (gone()) return null;
        if (save && n % 2 === 0) await put(dev, '/effects', { select: name }).catch((e) => { if (n > 3) throw e; });
        await wait(SETTLE);
        if (save) { if (await play().catch(() => false)) how = way; continue; }
        const as = await net.getJson(url(dev)).then((i) => i.effects && i.effects.select, () => null);
        if (as && (painting ? !sure || /ExtControl/i.test(as) : as !== '*Solid*' && (as !== before || /^\*/.test(as)))) { how = way; dev.config.shown = { name, as, live: painting, first: way === 'live 1' }; }
      }
      if (!how) throw new Error('nothing happened');
    } catch (e) { if (save && e.status === 400 && !full && await room(dev, name)) { full = true; ways.splice(ways.findIndex((x) => x[0] === way) + 1, 0, [way, w, sure]); } // (it was full: once more, now that there is room)
      said.push(way + ' ' + (e.status || e.message)); console.warn('[nanoleaf] ' + dev.name + ' would not take ' + name + ' (' + way + '): ' + e.message); }
    if (how) break;
  }
  if (gone()) return null;
  const about = said.join(', ') + '; firmware ' + (info.firmwareVersion || '?') + ', ' + ((info.effects || {}).effectsList || []).length + ' effects saved';
  if (!how) { console.warn('[nanoleaf] ' + dev.name + ' didn\'t take ' + name + ' at all (' + about + ')'); throw Object.assign(new Error('The Nanoleaf didn\'t take "' + d.name + '" just now. Try it once more.'), { refused: true, why: about }); }
  if (/^live/.test(how)) stream.start(dev, name, designs.live(name, panels(info), turned(info), tempo.of(dev, name)), how === 'live 1');
  if (/^my:/.test(name)) { /* one built here is never saved on it: says nothing about the others */ } else if (!painted) dev.config.takesMove = how; else if (!/movement/.test(how)) dev.config.takes = how;
  console.log('[nanoleaf] ' + dev.name + ' plays ' + name + ' (' + how + (said.length ? '; not: ' + about : '') + ')');
  return Object.assign(playing(dev, name), { note: painted && /movement/.test(how) ? 'Playing a simpler version (' + about + ')' : undefined });
}

// The panels run it themselves, from the first moment: all its steps go over at once and nothing has to come over the Wi-Fi in time any more. Shown only, so nothing is written on the
// Nanoleaf and a full one (50 effects) takes it as well. "Just tried the triangles and they're still glitchy and laggy. You need to do a deep look into this" (2 January 2027): the hub
// painted every effect over the Wi-Fi first and handed it over after 8 seconds, and on the first Nanoleafs that went wrong each time. One it says no to goes again in fewer steps.
// t0: when it began, for one that is playing already. -> what playing() says, null: it won't have it.
const LOOSE = [4, 16, 40];
async function run(dev, name, gone, t0) {
  if (dev._noRun > Date.now()) return null; const p = dev._panels, said = [], ways = ['shown design', 'shown design 1'], k = tempo.of(dev, name), film = filmOf(dev, name); let steps = Infinity; if (!film) return null;
  // What it took and what it didn't is remembered: its way first, and nothing as long as what was too long before. (All of that is asked anew after a day.)
  const had = dev.config.runs && Date.now() - dev.config.runs.at < 86400000 ? dev.config.runs : {}; if (had.way) ways.sort((a, b) => (b === had.way) - (a === had.way)); const plan = [].concat(...LOOSE.map((l) => ways.map((w) => [w, l])));
  tells(dev, { way: 'wait', name });
  for (const [way, loose] of plan) {
    const lead = dev._ran || 300, from = t0 ? Math.max(0, Math.round((Date.now() + lead - t0) / 100)) : 0, w = (designs.writes(name, p.list, p.turn, from, k, loose).find((x) => x[0] === way) || [])[1]; if (!w) return null;
    const asked = Date.now(), size = w.animData.length; if (had.most && size >= had.most && loose !== LOOSE[LOOSE.length - 1]) continue; dev._handing = true;
    try { await put(dev, '/effects', { write: w }, 10000); } catch (e) {
      if (gone()) return { skipRefresh: true }; said.push({ code: e.status || 0, size }); if (!e.status) { if (said.filter((x) => !x.code).length > 1) throw e; await wait(SETTLE); if (gone()) return { skipRefresh: true }; } continue;
    } finally { dev._handing = false; }
    if (gone()) return { skipRefresh: true };
    const now = Date.now(); dev._ran = Math.min(4000, now - asked); stream.stop(dev); clearTimeout(dev._keepT);
    plays(dev, { id: mark(film), name, t0: now - from * 100 }); dev.config.shown = { name, as: '*Dynamic*', live: false, run: true, at: now }; const big = said.filter((x) => x.code && x.size > size).map((x) => x.size); if (said.length) dev.config.runs = { way, most: big.length ? Math.min(...big) : undefined, at: now };
    steps = (w.animData.match(/ /g) || []).length; tells(dev, { way: 'run', name, no: said, size, ms: now - asked, steps: Math.round((steps - 2 * p.list.length) / 5) });
    console.log('[nanoleaf] ' + dev.name + ' runs ' + name + ' itself: ' + Math.round(size / 1000) + ' KB, taken in ' + (now - asked) + ' ms' + (said.length ? ', after ' + said.map((x) => x.code || 'no answer').join(', ') : ''));
    clearTimeout(dev._look); dev._look = setTimeout(async () => { // does it?
      const fine = (x) => !x || (/^\*/.test(x) && x !== '*Solid*' && !/ExtControl/i.test(x)); let as = null; for (let n = 0; n < 2; n++) { as = await net.getJson(url(dev)).then(selected, () => null); if (gone() || fine(as)) break; await wait(SETTLE * 2); } // (a slow one says it a little later)
      if (gone() || fine(as)) { if (as && !gone() && dev.config.shown) dev.config.shown.as = as; return; }
      console.warn('[nanoleaf] ' + dev.name + ' took ' + name + ' but plays ' + as); dev._noRun = Date.now() + 600000; dev._saidNo = said.concat({ code: 'else', size }); dev._film = null; if (await paint(dev, name, film, gone).catch(() => false) && !gone()) later(dev, name);
    }, SETTLE * 2); if (dev._look.unref) dev._look.unref();
    return playing(dev, name);
  }
  dev._noRun = Date.now() + 600000; dev._saidNo = dev._tells.no = said; console.warn('[nanoleaf] ' + dev.name + ' won\'t run ' + name + ' itself: ' + said.map((x) => (x.code || 'no answer') + ' (' + Math.round(x.size / 1000) + ' KB)').join(', ')); return null;
}
const FADE = 1500; // ms: from one effect into the next, where strips go along
async function design(dev, name, gone, from) {
  const film = filmOf(dev, name), again = { skipRefresh: true };
  if (film && !dev._notLive && (STAY || dev._led || name === 'my:try')) {
    const id = mark(film), t0 = (dev._film || {}).id === id ? dev._film.t0 : undefined; // the same one, now built on further: it goes on from where it is
    if (stream.playing(dev) !== name || !dev.state || !dev.state.on) {
      if (!(dev.state && dev.state.on) && below(dev) && !kept(dev, name, film)) await clear(dev, film); // (on without a glimpse of what it had)
      else if (!(dev.state && dev.state.on)) await put(dev, '/state', { on: { value: true } }); // painting it, or picking an effect, doesn't wake every model
      if (gone()) return again;
      const step = keptAt(dev, name, film); if (step !== null && !dev._led && dev._noRun > Date.now()) try { // (one that runs what it is shown needs nothing saved on it)
        const asked = Date.now(); await put(dev, '/effects', { select: name }); if (gone()) return again;
        stream.stop(dev); dev.config.shown = null; plays(dev, { id, name, t0: Math.round((asked + Date.now()) / 2) - step * 100 });
        clearTimeout(dev._look); dev._look = setTimeout(async () => { // does it?
          const i = await net.getJson(url(dev)).catch(() => null); if (gone() || !i || selected(i) === name) return;
          delete dev.config.kept[name]; if (await paint(dev, name, film, gone).catch(() => false) && !gone()) later(dev, name);
        }, SETTLE * 2); if (dev._look.unref) dev._look.unref();
        return playing(dev, name);
      } catch (e) { if (!e.status) throw e; delete dev.config.kept[name]; }
      if (STAY && !dev._led && name !== 'my:try') { const r = await run(dev, name, gone, t0); if (r) return r; if (gone()) return again; }
    } else if (name === 'my:try') { stream.start(dev, name, film, first(dev)); return again; } // still being built: just other colours from now on
    if (await paint(dev, name, film, gone, t0, from)) { if (gone()) return again; later(dev, name); return playing(dev, name); }
  }
  if (!designs.byId(name)) return null; // (one of its own: it plays that by itself, then)
  stream.stop(dev);
  return (await putOn(dev, name, gone)) || again;
}

// ---- Its speed (core/tempo.js) ----
// Nanoleaf's own effects have none to set. What it told about the effect is shown again with shorter or longer times; the one saved on it stays as it is.
const TIMES = ['transTime', 'delayTime'], brisk = (v, k) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, n]) => [a, brisk(n, k)])) : v > 0 ? Math.max(Math.min(v, 5), Math.min(600, Math.round(v / k))) : v);
const optionsOf = (a) => (Array.isArray(a.pluginOptions) ? a.pluginOptions : []), moves = (a) => !!a && !/rhythm/i.test((a.pluginType || '') + (a.animType || '')) && a.animType !== 'static' && !!(a.animData || optionsOf(a).some((o) => TIMES.includes(o.name) && Number(o.value) > 0) || TIMES.some((t) => a[t]));
function quicker(a, k) {
  const out = Object.assign({}, a, { command: 'display' });
  for (const t of TIMES) if (a[t]) out[t] = brisk(a[t], k);
  if (optionsOf(a).length) out.pluginOptions = a.pluginOptions.map((o) => (TIMES.includes(o.name) ? Object.assign({}, o, { value: brisk(Number(o.value), k) }) : o));
  if (a.animData) { // panels, then for each: its number, how many colours, and for each of those red, green, blue, white, tenths of a second
    const n = String(a.animData).trim().split(/\s+/).map(Number), all = [n[0]];
    for (let i = 1, p = 0; p < n[0] && i + 1 < n.length; p++) { const id = n[i++], many = n[i++], f = []; for (let j = 0; j < many; j++, i += 5) f.push([n.slice(i, i + 4), Math.max(0, n[i + 4])]); const q = many > 1 ? designs.quicker([f], k)[0] : f; all.push(id, q.length, ...[].concat(...q.map(([c, t]) => c.concat(t)))); }
    out.animData = all.join(' ');
  }
  return out;
}
async function theirs(dev, name, gone) {
  if ((dev._anim || {}).of !== name || !dev._anim.raw) {
    const r = await net.request('PUT', url(dev, '/effects'), { body: { write: { command: 'request', animName: name } } }), j = r.status === 200 ? JSON.parse(r.body) : {};
    dev._anim = { of: name, data: j.animData || null, plugin: j.pluginUuid || null, raw: j };
  }
  const k = tempo.of(dev, name), a = dev._anim.raw; if (gone() || !moves(a)) return;
  if (k === 1) { await put(dev, '/effects', { select: name }); dev.config.shown = null; return; }
  dev._handing = true;
  try {
    await put(dev, '/effects', { write: quicker(a, k) }); if (gone()) return;
    dev.config.shown = { name, as: '*Dynamic*', live: false };
    await wait(SETTLE); const as = await net.getJson(url(dev)).then(selected, () => null);
    if (!gone() && as) dev.config.shown.as = as;
  } finally { dev._handing = false; }
}
async function retime(dev, name, was, gone) {
  const again = { skipRefresh: true };
  if (!designs.byId(name)) {
    try { await theirs(dev, name, gone); } catch (e) { if (!e.status) throw e; (dev._fixed = dev._fixed || {})[name] = true; throw new Error('The Nanoleaf won\'t play "' + name + '" at another speed.'); }
    return again;
  }
  const film = filmOf(dev, name), f = dev._film; let t0;
  if (!film || dev._notLive || !STAY) return design(dev, name, gone);
  if (stream.playing(dev) !== name && f && f.name === name && f.t0) { // it plays by itself: painted again from the very step it is at
    const p = dev._panels, long = (x) => x.length && x[0].frames.reduce((n, c) => n + c[1], 0) * 100, old = long(designs.live(name, p.list, p.turn, was)), now = long(film);
    if (old && now) t0 = Date.now() - (Date.now() - f.t0) % old / old * now;
  }
  if (!dev._led && await run(dev, name, gone, t0 || (stream.playing(dev) === name ? stream._t0(dev) : undefined))) return again; if (gone()) return again;
  if (await paint(dev, name, film, gone, t0)) { if (!gone()) later(dev, name); return again; }
  return design(dev, name, gone);
}

module.exports = {
  name: 'nanoleaf',
  _modelFromSt: modelFromSt,
  label: 'Nanoleaf',
  help: 'Hold the power button on the Nanoleaf controller for 5–7 seconds until the lights start flashing, then tap Pair within 30 seconds.',

  mdnsServices: ['_nanoleafapi._tcp.local'],
  fromMdns(svc) { return device(svc.ip, svc.port, svc.txt, svc.name); },

  probePorts: [PORT],
  async probe(ip, port, hints) {
    // The API answers 401/403/404 without a token, which is enough to recognise it.
    const r = await net.request('GET', 'http://' + ip + ':' + (port || PORT) + '/api/v1/', { timeout: 1500 });
    if (![401, 403, 404].includes(r.status)) return null;
    const md = hints && modelFromSt(hints.st);
    const txt = (md || (hints && hints.nlId)) ? { md: md || undefined, id: hints && hints.nlId } : null;
    return device(ip, port, txt, (hints && hints.name) || 'Nanoleaf');
  },

  async refresh(dev) {
    if (!dev.config.token) { dev.needs = 'pair'; return; }
    if (dev._flash || dev._dim) return; // (what it says now is only the signal, or the black before it goes off)
    try {
      const asked = dev._asked = Date.now(), turn = dev._turn, late = () => dev._turn !== turn, info = await net.getJson(base(dev) + '/' + dev.config.token + '/'); dev._took = Date.now() - asked;
      // It fell back by itself onto the effect it had before the hub began to paint (a hiccup of its Wi-Fi): painted again, once. A second time soon after that somebody wants it so.
      const paints = dev.config.shown, has = (info.effects || {}).select;
      if (!late() && paints && paints.live && stream.playing(dev) === paints.name && has && has === dev.config.under && has !== paints.as && selected(info) && !young(paints) && Date.now() - (dev._fell || 0) > 600000) {
        dev._fell = Date.now(); await put(dev, '/effects', { write: LIVE[paints.first ? 'live 1' : 'live'] }).then(() => { info.effects.select = paints.as; console.log('[nanoleaf] ' + dev.name + ' fell back to ' + has + ': painted again'); }, () => {});
      }
      dev.needs = null; if (late() || dev._dim || dev._flash) return; // it was told something else meanwhile, off for one: this answer is from before that, and painting on would light panels of one that is off
      // Follow the model's name unless it has been renamed here.
      const friendly = modelName(info.model) || info.name;
      if (friendly && friendly !== dev.defaultName) {
        if (dev.name === dev.defaultName || /^nanoleaf( panels)?$/i.test(dev.name)) dev.name = friendly;
        dev.defaultName = friendly;
      }
      dev.info = Object.assign({}, dev.info, { model: info.model, firmware: info.firmwareVersion, serial: info.serialNo });
      if (panels(info).length) dev._panels = { list: panels(info), turn: turned(info) };
      await looks(dev, info); if (late()) return;
      dev.state = Object.assign({}, dev.state, fromInfo(dev, info));
      dev._names = (info.effects || {}).effectsList || [];
      if (!dev._film && dev.config.film) dev._film = dev.config.film; // (the hub has just started again)
      const sel0 = info.effects && info.effects.select, shown = dev.config.shown;
      if (sel0 && !/^\*/.test(sel0)) dev.config.under = sel0; else if (sel0 === '*Solid*') dev.config.under = 'plain';
      await drop(dev); if (late()) return;
      if (dev._handing) { /* the Nanoleaf is taking over what the hub paints */ } else if (shown && shown.as !== sel0 && !young(shown) && !dev.config.dark) { dev.config.shown = null; stream.stop(dev); } // something else was picked, here or in the Nanoleaf app
      else if (shown && shown.live) { // carry on after a restart; nothing to paint while it's off
        if (!dev.state.on && !young(shown)) { // switched off on the Nanoleaf itself or in its app: a colour that came after that can have lit panels again
          const was = stream.playing(dev); stream.stop(dev); if (was) await put(dev, '/state', { on: { value: false } }).catch(() => {});
        }
        else if (dev.state.on && stream.playing(dev) !== shown.name) { const film = filmOf(dev, shown.name); if (film) { if (below(dev)) { await clear(dev, film); if (late()) return; await put(dev, '/effects', { write: LIVE[shown.first ? 'live 1' : 'live'] }).catch(() => {}); if (late()) return; } stream.start(dev, shown.name, film, shown.first); dev._led = !!shown.led; later(dev, shown.name); } }
      }
      // Switched on by its own button or app while black is all it has: what it played before it went off.
      if (dev.config.dark && !dev.state.on) { if (dev.config.dark !== 'seen' || !dev._darkAs) dev._darkAs = sel0; dev.config.dark = 'seen'; dev._relit = 0; }
      else if (dev.config.dark === 'seen' && dev._darkAs && sel0 !== dev._darkAs) delete dev.config.dark; // (a colour or another effect was picked in its app: that is what it plays now)
      else if (dev.config.dark === 'seen' && Date.now() - (dev._relit || 0) > 10000) { dev._relit = Date.now(); setTimeout(() => { if (!late()) this.action(dev, 'power', true, { save: dev._save }).catch((e) => console.warn('[nanoleaf] ' + dev.name + ': ' + e.message)); }, 0); }
      // Which colours that effect uses (asked once per effect).
      const sel = info.effects && info.effects.select, fx = dev.state.effect || (sel === '*Static*' && !dev.state.color ? sel : null), ours = fx && designs.byId(fx);
      if (!fx) { dev._palFor = null; dev.state.palette = null; } else if (ours) { dev._palFor = null; dev._anim = null; dev.state.palette = ours.colours; } else if (!dev.state.on) { if (dev._palFor !== fx) dev.state.palette = ((dev._looks || {})[fx] || {}).colors || null; } else if (dev._palFor !== fx) {
        dev._palFor = fx; dev.state.palette = null;
        try {
          const r = await net.request('PUT', base(dev) + '/' + dev.config.token + '/effects', { body: { write: { command: 'request', animName: fx } } });
          const j = r.status === 200 ? JSON.parse(r.body) : {}, P = require('../core/palette');
          dev._anim = { of: fx, data: j.animData || null, plugin: j.pluginUuid || null, raw: j }; // for its tile (core/film.js)
          dev.state.palette = P.ofNanoleaf(j.palette) || P.ofAnim(j.animData) || (designs.byId(fx) || {}).colours || null;
        } catch (e) { /* the photo uses its own colours */ }
      }
      // Remember the last real effect so switching on from the hub brings it back.
      // A plain colour or white was chosen since: then that is its last state, and no effect is started over it.
      if (dev.state.effect) dev.config.lastEffect = dev.state.effect;
      else if (dev.state.on && (dev.state.color || dev.state.white)) dev.config.lastEffect = null;
    } catch (e) {
      if (e.status === 401) { dev.config.token = null; dev.needs = 'pair'; throw new Error('Nanoleaf needs pairing again'); }
      throw e;
    }
  },
  colourTurnsOn: true, // a colour switches it on by itself
  refreshWhileUnpaired: false,
  tellsLook: 'not the hub: the Nanoleaf app, or the buttons or a touch on the panels', // who it was when it plays something that wasn't asked for here (core/registry.js)
  // It tells by itself when it starts to play something else, so nobody has to wait for the next time it's asked. changed(): look at it now.
  listen(dev, changed) {
    if (dev._ears || !dev.config.token || dev.online === false || Date.now() - (dev._earsAt || 0) < 30000) return; dev._earsAt = Date.now();
    const req = dev._ears = require('http').get(url(dev, '/events?id=1,4'), { agent: false }, (res) => {
      if (res.statusCode !== 200 || !/event-stream/.test(res.headers['content-type'] || '')) return req.destroy();
      res.setEncoding('utf8'); res.on('data', (t) => { if (dev._flash || dev._dim) return; const p = /^id:\s*1\b/m.test(t) && /"attr"\s*:\s*1\s*,\s*"value"\s*:\s*(true|false)/.exec(t); if (p && (p[1] === 'true') !== !!(dev.state || {}).on) return changed(p[1] === 'true' ? 'on' : 'off');
        if (dev._handing) return; const m = /"value"\s*:\s*"([^"]*)"/.exec(t); if (m && !/^\*/.test(m[1]) && m[1] !== (dev.state || {}).effect) changed(m[1]); }); res.on('end', () => req.destroy()); res.on('error', () => {});
    });
    req.on('socket', (s) => { s.setKeepAlive(true, 60000); s.unref(); }); req.on('error', () => {}); req.on('close', () => { if (dev._ears === req) dev._ears = null; });
  },
  // The hub's own designs that are kept on it and aren't wanted there any more: taken off, so its own buttons, a touch on the panels or a schedule in its app
  // can't bring them up. Picked on the hub they are painted again. The one it plays now is left. -> true when none is left on it
  async tidy(dev, unwanted) {
    if (!dev.config.token || dev.online === false || !dev._names || dev._handing) return false;
    const mine = dev._names.filter((n) => /^Hub /.test(n) && designs.byId(n) && unwanted(designs.byId(n))), now = selected(await net.getJson(url(dev))) || dev.config.lastEffect; let left = 0; if (mine.length && !(dev.state || {}).on) return false; // (not while it is off)
    for (const n of mine) {
      if (n === now || (dev.state || {}).effect === n) { left++; continue; }
      await put(dev, '/effects', { write: { command: 'delete', animName: n } }).catch((e) => { if (e.status !== 404 && e.status !== 422) throw e; });
      dev._names = dev._names.filter((x) => x !== n); if (dev.config.kept) delete dev.config.kept[n];
    }
    if (mine.length > left) console.log('[nanoleaf] ' + dev.name + ': ' + (mine.length - left) + ' of the hub\'s designs taken off it');
    return !left;
  },
  speeds: (dev, name) => (designs.byId(name) ? !!(dev._panels && dev._panels.list.length) : (dev._anim || {}).of === name && moves(dev._anim.raw) && !(dev._fixed || {})[name]),
  panels: (dev) => !!(dev._panels && dev._panels.list.length > 1), // takes a design for each panel
  // While the hub paints it, it isn't asked what it plays all the time: a slow controller stands still for that, and the panels with it. Once a minute is enough.
  resting: (dev) => !!stream.playing(dev) && dev.online !== false && Date.now() - (dev._asked || 0) < 60000,
  // How what it plays gets to its panels, in plain words for its page: one picture of that says what is wrong when it isn't smooth.
  how(dev) {
    const s = dev.state || {}, x = stream.now(dev), t = dev._tells || {}, mine = t.name === s.effect ? t : {}, i = dev.info || {}, out = []; if (!dev.config.token || !s.on || !s.effect) return null;
    const kb = (n) => (n / 1000).toFixed(1) + ' KB', no = (mine.no || []).filter((n) => n.size), why = [...new Set(no.map((n) => (n.code === 'else' ? 'it played something else' : n.code ? 'error ' + n.code : 'no answer')))].join(', '), big = no.map((n) => n.size);
    const refused = no.length ? no.length + (no.length === 1 ? ' try' : ' tries') + ', ' + kb(Math.max(...big)) + (Math.min(...big) < Math.max(...big) ? ' down to ' + kb(Math.min(...big)) : '') + ': ' + why : '';
    if (x) { out.push('Sent over Wi-Fi by the hub' + (dev._led ? ', so that the strips can go along' : x.name === 'my:try' ? ' while it is being made' : refused ? ', because the panels didn\'t take it (' + refused + ')' : '') + '.'); out.push('Late: ' + (x.late || 0) + ' of ' + (x.sent || 0) + ' messages, ' + (x.most || 0) + ' ms at most.'); }
    else if (mine.way === 'wait') return 'On its way to the panels.';
    else { out.push('The panels run this effect themselves.'); if (mine.way === 'run') out.push('Taken in ' + (mine.ms / 1000).toFixed(1) + ' s: ' + mine.steps + ' steps, ' + kb(mine.size) + '.' + (refused ? ' Before that they said no (' + refused + ').' : '')); }
    out.push([i.model, i.firmware && 'software ' + i.firmware].filter(Boolean).join(', ') + (dev._took ? ', answers in ' + dev._took + ' ms' : '') + '.'); return out.join(' ');
  },
  since: (dev) => (stream.playing(dev) ? stream._t0(dev) : dev._film && dev._film.name === (dev.state || {}).effect ? dev._film.t0 : undefined), // when what it plays began, so a picture of it can keep time with it
  // What its panels show: { film: [{ frames, x: -1 left to 1 right, y: the same from bottom to top }], t0 }. name: another effect than the one it plays. null: one the hub doesn't know from the inside. (core/mirror.js)
  film(dev, name) {
    const p = dev._panels, s = dev.state || {}, is = name || stream.playing(dev) || s.effect; if (!is || !p || !p.list.length || (!name && s.on === false)) return null;
    const key = [is, tempo.of(dev, is), p.turn, p.list.length, JSON.stringify(require('../core/myfx').get(is) || 0)].join('|'); const all = dev._seen = dev._seen || new Map(); if (!all.has(key)) { if (all.size > 5) all.delete(all.keys().next().value); const film = filmOf(dev, is), at = film ? designs.places(p.list, p.turn) : [], put = (k) => { const l = at.map((q) => q[k]), a = Math.min(...l), wide = Math.max(...l) - a || 1; return l.map((v) => (v - a) / wide * 2 - 1); }, xs = put('x'), ys = put('y'); all.set(key, film && film.map((f, i) => ({ frames: f.frames, x: xs[i], y: ys[i] }))); }
    const x = !name && stream.now(dev); const film = all.get(key); return film && { film, t0: this.since(dev) || 0, fade: (x && x.fade) || null };
  },
  hubEffect: (v) => (/^my:/.test(v) ? v : { wreaths: 'fx:noel', bulbs: 'fx:bulbs', xplanets: 'fx:planets', candy: 'fx:candy', snowfall: 'fx:snow' }[(designs.byId(v) || {}).key] || null), // if it won't take the design at all, the hub plays the colours
  effectPicture: (dev, id) => { const p = dev._panels || {}; return designs.picture(id, p.list, p.turn) || designs.picture(id, MAP, 0); },

  // A signal in the night (core/lookout.js): it flashes red and white for three seconds, also when it's off, and is then just as it was. One that was off goes off the way it always does (darken):
  // black first, in one go with how bright it was, and not by way of the effect it had, which would be one more thing that runs in it while it is off.
  flash(dev, ms) { if (!dev.config.token) return Promise.reject(new Error('Pair the Nanoleaf first')); return dev._flash || (dev._flash = this._signal(dev, ms || 3000).finally(() => { dev._flash = null; })); },
  async _signal(dev, ms) {
    const from = Date.now(), i = await net.getJson(url(dev)), st = i.state || {}, v = (k) => (st[k] || {}).value, sel = String((i.effects || {}).select || ''), turn = dev._turn, gone = () => dev._turn !== turn, on = !!v('on'); clearTimeout(dev._offT);
    const plain = () => (sel !== '*Solid*' && dev.config.solid ? dev.config.solid : st.colorMode === 'ct' && v('ct') ? { ct: { value: v('ct') } } : v('hue') !== undefined ? { hue: { value: v('hue') }, sat: { value: v('sat') } } : null);
    if (sel === '*Solid*') dev.config.solid = plain(); else if (sel && !/^\*/.test(sel) && !on) dev.config.lastEffect = sel; // (what it is given when it is switched on again)
    const list = dev._panels && dev._panels.list.length ? dev._panels.list : panels(i), ids = list.length ? designs.places(list, 0).map((p) => p.id) : [], live = on && !!stream.playing(dev); let way = live ? (stream.now(dev).first ? 'live 1' : 'live') : null, err = null;
    dev._bri = v('brightness');
    try {
      await put(dev, '/state', { on: { value: true }, brightness: { value: 100, duration: 0 } });
      if (!live && ids.length) for (const w of dev.config.paints ? [dev.config.paints.way] : ['live', 'live 1']) try { await openIt(dev, w); way = w; break; } catch (e) { if (!e.status) throw e; }
      if (way) await stream.flash(dev, ids, way === 'live 1', ms, gone);
      else for (const end = Date.now() + ms; Date.now() < end && !gone();) { await put(dev, '/state', { hue: { value: 0 }, sat: { value: 100 }, brightness: { value: 100 } }); await wait(350); await put(dev, '/state', { hue: { value: 0 }, sat: { value: 0 }, brightness: { value: 100 } }); await wait(350); } // one that won't be painted
    } catch (e) { err = e; }
    if (gone()) return dev._offAt ? undefined : asBright(dev).catch(() => {}); // somebody asked something else of it: that stays
    if (!on && (dev._onAt || 0) >= from) { // switched on meanwhile: on it stays, with what it had
      await asBright(dev).catch(() => {}); dev.config.dark = 'off'; await this.action(dev, 'power', true, { save: dev._save }); if (err) throw err; return;
    }
    const still = on ? () => !gone() : offFrom(dev, gone), at = dev._offAt; let black = false;
    const back = async (last) => {
      if (!on) { const r = await darken(dev, still); if (!still()) return; if (r === null && !last) throw new Error('no answer'); black = r !== false; }
      if (!live && !black) {
        if (sel && !/^\*/.test(sel)) await put(dev, '/effects', { select: sel });
        else if (plain() && !(dev.config.shown && on)) await put(dev, '/state', plain());
      }
      if (still()) await asBright(dev);
      if (!on && still()) await put(dev, '/state', { on: { value: false } });
    };
    // One message that is lost is no reason to leave it lit: all of it once more, and however that goes, it is told to go off.
    try { for (let n = 0; n < 3 && still(); n++) try { await back(n === 2); break; } catch (e) { if (n === 2) err = err || e; else await wait(800); } } finally { if (!on && dev._dim === at) dev._dim = 0; }
    if (!on) { if (still()) { if (dev.config.dark) dev.config.dark = 'off'; offAgain(dev, dev.config.dark ? SETTLE * 3 : SETTLE); } } // (a last flash that was still on its way)
    else if (!live && dev.config.shown && /^\*/.test(sel) && !gone()) { const t = setTimeout(() => this.action(dev, 'effect', dev.config.shown.name).catch(() => {}), 50); if (t.unref) t.unref(); } // (one without a name on it: put on again)
    if (err) throw err;
  },

  async action(dev, action, value, ctx) {
    if (action === 'pair') {
      const r = await net.request('POST', base(dev) + '/new', { body: '' });
      if (r.status === 200) {
        dev.config.token = JSON.parse(r.body).auth_token;
        dev.needs = null;
        return;
      }
      throw new Error('Hold the power button on the Nanoleaf for 5–7 seconds until the lights flash, then tap Pair again.');
    }
    if (!dev.config.token) throw new Error('Pair the Nanoleaf first');
    if (ctx) dev._save = ctx.save; if (action !== 'pair') dev._toldAt = Date.now();
    // Whatever is asked for next makes the one before it give way, also one that is still on its way.
    if (action === 'color' || (action === 'effect' && !(value === 'my:try' && stream.playing(dev) === value)) || (action === 'power' && !value) || action === 'tempo') { dev._turn = (dev._turn || 0) + 1; clearTimeout(dev._keepT); clearTimeout(dev._look); }
    const turn = dev._turn, gone = () => dev._turn !== turn; if (['effect', 'color', 'brightness'].includes(action) || (action === 'power' && value)) { dev._offAt = dev._dim = 0; dev._onAt = Date.now(); } if (action === 'brightness') dev._bri = undefined;
    if (action === 'color' || (action === 'power' && !value)) stream.stop(dev);
    if (dev._black && ['power', 'effect', 'color', 'brightness'].includes(action)) { await dev._black; if (gone()) return { skipRefresh: true }; }
    if (action === 'power' && !value) {
      const still = offFrom(dev, gone), at = dev._offAt;
      try { await darken(dev, still); if (still()) await asBright(dev).catch(() => {}); if (!still()) return { skipRefresh: true }; await put(dev, '/state', { on: { value: false } }); } finally { if (dev._dim === at) dev._dim = 0; }
      if (dev.config.dark) dev.config.dark = 'off';
      offAgain(dev, dev.config.dark ? SETTLE * 3 : SETTLE); // (a last colour that was still on its way can light panels again after that)
      return { skipRefresh: false };
    }
    if (action === 'power') {
      const dark = dev.config.dark, last = dev.config.lastEffect; let mine = turn; // dark: it has nothing but black now, so what it played is put on it again
      if (dev.config.shown && below(dev)) await clear(dev, filmOf(dev, dev.config.shown.name) || []); else await wake(dev);
      await put(dev, '/state', { on: { value: true } });
      if (gone()) return { skipRefresh: true }; // a colour was asked for in the meantime ("on, and white"): nothing of before over that
      if (dev.config.shown || (dark && last)) { // it has no name for that one: put on again
        const name = dev.config.shown ? dev.config.shown.name : last;
        if (!((dev.config.shown || {}).live && stream.playing(dev) === name)) try { dev.state = Object.assign({}, dev.state, { on: true }); const p = this.action(dev, 'effect', name, ctx); mine = dev._turn; await p; } catch (e) { /* it's on, at least */ }
      } else if (last && !(dev.state && dev.state.effect)) {
        const film = (dev.config.kept || {})[last] && filmOf(dev, last); // one of ours that has been made better since it was put on it: put on afresh
        if (film && !kept(dev, last, film)) { dev.state = Object.assign({}, dev.state, { on: true }); return this.action(dev, 'effect', last, ctx); }
        try { await put(dev, '/effects', { select: last }); dev.state = Object.assign({}, dev.state, { effect: last }); } catch (e) { /* effect may have been deleted */ }
      }
      if (dev.config.dark && dev._turn === mine && !dev._offAt) await put(dev, '/state', Object.assign({ on: { value: true } }, last ? WARM : dev.config.solid || WARM)).catch(() => {}); // (it wouldn't play that any more: warm white, rather than a light that is on and black; or it had a plain colour before it flashed)
      return { skipRefresh: false };
    }
    if (action === 'brightness') { if (dev.config.dark) await this.action(dev, 'power', true, ctx); else await wake(dev); return put(dev, '/state', { on: { value: true }, brightness: { value: clamp(value, 1, 100) | 0, duration: 1 } }); }
    if (action === 'color') {
      const c = hexToRgb(value), hsv = rgbToHsv(c.r, c.g, c.b);
      dev.config.shown = null; plays(dev, null); dev.config.lastEffect = null;
      const k = require('../core/palette').kelvin(value), hs = { on: { value: true }, hue: { value: Math.round(hsv.h) % 360 }, sat: { value: Math.round(hsv.s * 100) } };
      const go = () => (k ? put(dev, '/state', { on: { value: true }, ct: { value: k } }).catch(() => put(dev, '/state', hs)) : put(dev, '/state', hs));
      await go();
      // Asked for white, it went blue (29 December 2026): an effect that was still on its way got there last. So look whether it is a plain colour now.
      dev._look = setTimeout(async () => {
        for (let n = 0; n < 2; n++) {
          const i = await net.getJson(url(dev)).catch(() => null), as = i && selected(i); if (gone() || !as || as === '*Solid*' || !(i.state.on || {}).value) return;
          console.warn('[nanoleaf] ' + dev.name + ' plays ' + as + ' over the colour: asked again'); dev.config.shown = null; dev.config.lastEffect = null; await go().catch(() => {}); await wait(SETTLE); if (gone()) return;
        }
      }, SETTLE); if (dev._look.unref) dev._look.unref();
      return;
    }
    if (action === 'tempo') return retime(dev, String(value.effect), value.was, gone);
    if (action === 'effect') {
      const name = String(value), f = ctx && ctx.led && (dev.state || {}).on ? this.film(dev) : null; dev._led = !!(ctx && ctx.led); // led: strips go along with it
      if (designs.byId(name)) return design(dev, name, gone, f && { film: f.film, t0: f.t0, ms: FADE });
      if (dev._led) { const r = await design(dev, name, gone, f && { film: f.film, t0: f.t0, ms: FADE }); if (r) return r; }
      stream.stop(dev); dev.config.shown = null; plays(dev, null);
      if (!(dev.state && dev.state.on) && !(await wake(dev))) await put(dev, '/state', { on: { value: true } }); // picking an effect doesn't wake every model
      if (gone()) return { skipRefresh: true };
      const playsIt = async () => selected(await net.getJson(url(dev))) === name;
      const pick = () => put(dev, '/effects', { select: name }).catch((e) => { throw e.status === 404 || e.status === 422 ? new Error('"' + name + '" isn\'t on the Nanoleaf any more. Save it again in the Nanoleaf app.') : e; });
      await pick();
      // Only call it done when the Nanoleaf itself says that effect is playing.
      await wait(250); if (gone()) return { skipRefresh: true };
      if (!(await playsIt())) {
        if (gone()) return { skipRefresh: true };
        await put(dev, '/state', { on: { value: true } }); await pick();
        await wait(800); if (gone()) return { skipRefresh: true };
        if (!(await playsIt())) throw new Error('The Nanoleaf didn\'t start "' + name + '". Try again, or try it in the Nanoleaf app.');
      }
      if (tempo.of(dev, name) !== 1) await theirs(dev, name, gone).catch((e) => console.warn('[nanoleaf] ' + dev.name + ' plays ' + name + ' at its own speed: ' + e.message));
      if (gone()) return { skipRefresh: true };
      dev.config.lastEffect = name;
      dev.state = Object.assign({}, dev.state, { on: true, effect: name });
      return { refreshLater: true };
    }
    throw new Error('Unknown action ' + action);
  },
};
