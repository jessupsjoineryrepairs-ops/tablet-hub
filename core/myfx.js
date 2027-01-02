'use strict';
// Effects people build themselves (public/maker.js), kept in settings.myFx. Two kinds that stay apart: for Nanoleaf panels, which get theirs as a design
// (core/designs.js), and for strips and other lights of one colour, which the hub plays (core/fx.js). public/effects.js says how they look.
const crypto = require('crypto');
const store = require('./store');
const E = require('../public/effects.js');

const TRY = 'my:try'; // the one being built, while it is shown on the lights
let trying = null;
const all = () => { const s = store.load().settings; return Array.isArray(s.myFx) ? s.myFx : (s.myFx = []); };
const is = (id) => /^my:/.test(String(id));
// Effects of the hub in other colours or at another speed (core/choices.js): played by their id like the ones people build, but not among those.
const MOST = 80, looped = (x) => !x || x.of === x.id || !/^my:p[0-9a-f]{10}$/.test(x.id); // (kept wrongly until 2 January 2027, under the name of the effect it was made from: that one itself is still there)
const picks = () => { const s = store.load().settings; if (!Array.isArray(s.fxPicks)) s.fxPicks = []; if (s.fxPicks.some(looped)) s.fxPicks = s.fxPicks.filter((x) => !looped(x)); return s.fxPicks; };
const pick = (id) => (is(id) && picks().find((x) => x.id === id)) || null;
const get = (id) => (id === TRY ? trying : (is(id) && (all().find((x) => x.id === id) || pick(id))) || null);
function keep(e) {
  e = Object.assign({}, e); delete e.id;
  const id = 'my:p' + crypto.createHash('sha1').update(JSON.stringify(e)).digest('hex').slice(0, 10), l = picks(), i = l.findIndex((x) => x.id === id);
  l.unshift(i < 0 ? Object.assign({ id }, e) : l.splice(i, 1)[0]);
  if (l.length > MOST) { // the oldest that nothing uses: no light, schedule, scene or favourite
    const db = store.load(), rest = JSON.stringify(Object.assign({}, db, { settings: Object.assign({}, db.settings, { fxPicks: 0 }) }));
    for (let k = l.length - 1; k > 0 && l.length > MOST; k--) if (!rest.includes(l[k].id)) l.splice(k, 1);
  }
  store.save();
  return id;
}

function clean(b, needName) {
  const name = String(b.name || '').trim().slice(0, 30), hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? String(c).toLowerCase() : null);
  if (needName && !name) throw new Error('Give your effect a name');
  const colors = (Array.isArray(b.colors) ? b.colors : []).map(hex).filter(Boolean).slice(0, E.MAX);
  if (!colors.length) throw new Error('Pick at least one colour');
  const kind = b.for === 'panels' ? 'panels' : 'strip';
  const m = E.moveOf({ for: kind, move: b.move }), bright = colors.map((c, i) => Math.max(5, Math.min(100, Math.round(Number((b.bright || [])[i])) || 100)));
  if (!m) throw new Error('Pick how it moves');
  const e = { for: kind, name: name || 'New effect', move: b.move, colors, speed: Math.round(E.speedOf(b.speed)) };
  if (kind === 'strip' || bright.some((x) => x < 100)) e.bright = bright;
  if (b.back) e.back = true;
  // Only what this movement can use (public/effects.js).
  const size = Math.max(m.from || 1, Math.min(5, Math.round(Number(b.size)) || 3)), glow = Math.max(0, Math.min(60, Math.round(Number(b.glow)) || 0));
  if (m.dial && size !== 3) e.size = size;
  if (m.dark && glow) e.glow = glow;
  if ((m.then || []).slice(1).includes(b.then)) e.then = b.then;
  if (b.move === 'paint') {
    const map = (from) => { const out = {}; for (const k of Object.keys(from || {}).slice(0, 200)) if (/^\d{1,6}$/.test(k) && (kind === 'panels' || Number(k) < E.PARTS) && hex(from[k])) out[k] = hex(from[k]); return out; };
    const shots = (Array.isArray(b.shots) ? b.shots : []).slice(0, E.SHOTS - 1).map(map); // the pictures after the first one
    e.panels = map(b.panels);
    if (![e.panels].concat(shots).some((x) => Object.keys(x).length)) throw new Error(kind === 'panels' ? 'Tap the panels to colour them first' : 'Tap the strip in the picture to colour it first');
    if (shots.length) { e.shots = shots; delete e.then; }
  }
  if (b.crisp && (m.melts || e.shots)) e.crisp = true;
  if (kind === 'panels') { if (b.mirror) e.mirror = true; if (b.turns) e.turns = true; }
  const top = E.topsFor(e).find((x) => x.id === b.top);
  if (top) { e.top = top.id; e.topMuch = Math.max(1, Math.min(5, Math.round(Number(b.topMuch)) || 3)); if (!top.plain) e.topColor = hex(b.topColor) || '#ffffff'; }
  return e;
}
function save(b) {
  const list = all(), old = b.id && list.find((x) => x.id === b.id), e = clean(old ? Object.assign({}, b, { for: old.for }) : b, true);
  if (list.some((x) => x !== old && x.for === e.for && x.name.toLowerCase() === e.name.toLowerCase())) throw new Error('You already have one called ' + e.name);
  if (!old && list.length >= 60) throw new Error('That is a lot of effects. Delete one first.');
  e.id = old ? old.id : 'my:' + crypto.randomBytes(4).toString('hex');
  if (old) list[list.indexOf(old)] = e; else list.unshift(e);
  store.save();
  return e;
}
function remove(id) {
  const e = is(id) && all().find((x) => x.id === id);
  if (!e) throw new Error('No such effect');
  const s = store.load().settings; s.myFx = all().filter((x) => x !== e); if (Array.isArray(s.fxLoved)) s.fxLoved = s.fxLoved.filter((x) => x !== id);
  store.save();
  return e;
}
function setTry(b) { trying = b ? Object.assign(clean(b), { id: TRY }) : null; return trying; }

// ---- Shown on the lights while it's being built ----
const was = new Map(), told = new Map(); // device id -> how that light was before, and when we last told it something
const { by } = require('./bywhom'), toldNow = (registry, id) => (registry.lookAt || {})[id] || 0;
let line = Promise.resolve(), idle = null;
const inTurn = (fn) => { const run = line.then(fn); line = run.catch(() => {}); return run; };
async function putBack(registry, id) {
  const w = was.get(id), d = registry.get(id), mine = !told.has(id) || told.get(id) === toldNow(registry, id);
  was.delete(id); told.delete(id);
  if (!w || !d || !mine) return; // given something else since: that stays
  return by('the effect maker, putting back what was on before', () => {
    if (!w.on) return registry.action(id, 'power', false);
    if (w.effect && w.effect !== TRY) return registry.action(id, 'effect', w.effect);
    return registry.action(id, 'color', w.color || '#ffc58f');
  });
}
// The screen it is built on is still there; ten minutes without a word from it, and everything goes back to how it was.
function tryKeep(registry) { if (!trying) return; clearTimeout(idle); idle = setTimeout(() => tryEnd(registry).catch(() => {}), 10 * 60000); if (idle.unref) idle.unref(); }
// b: the effect as it is now, ids: the lights to show it on (any others go back to how they were).
const tryOn = (registry, b, ids) => inTurn(async () => {
  const e = setTry(b), failed = [], on = (Array.isArray(ids) ? ids : []).map(String).filter((id) => { const d = registry.get(id); return d && d.kind === 'light' && (d.caps || []).includes('color') && fits(e, registry.adapters[d.adapter], d); });
  tryKeep(registry); let began;
  await Promise.all(Array.from(was.keys()).filter((id) => !on.includes(id)).map((id) => putBack(registry, id).catch(() => {})));
  await Promise.all(on.map(async (id) => {
    const d = registry.get(id), s = registry.publicView(d).state || {};
    if (told.has(id) && told.get(id) !== toldNow(registry, id)) was.delete(id); // something else was picked in between: that is what it goes back to
    if (!was.has(id)) was.set(id, { on: !!s.on, effect: s.effect || null, color: s.color || s.white || null });
    const a = registry.adapters[d.adapter];
    if (registry.fx && registry.fx.current(id) === TRY && !(a.runs && a.runs(d, TRY))) return registry.fx.nudge(id); // (looks it up at every colour)
    try { await registry.action(id, 'effect', TRY); if (a.runs && a.runs(d, TRY)) began = Date.now(); } catch (err) { failed.push(d.name + ': ' + err.message); }
    told.set(id, toldNow(registry, id));
  }));
  const d = on.map((id) => registry.get(id)).find((x) => (registry.adapters[x.adapter] || {}).since);
  return { ok: true, effect: e, failed, since: d ? registry.adapters[d.adapter].since(d) : undefined, began }; // began: when a strip set off with it by itself
});
// Saved: those lights keep playing it. Not saved: they go back to how they were.
const tryEnd = (registry, saved) => inTurn(async () => {
  clearTimeout(idle);
  await Promise.all(Array.from(was.keys()).map((id) => (saved && told.get(id) === toldNow(registry, id) ? (was.delete(id), told.delete(id), registry.action(id, 'effect', saved)) : putBack(registry, id)).catch(() => {})));
  setTry(null);
});
// It changed: panels that play it are painted again (other lights look it up at every colour).
async function changed(registry, id) {
  for (const d of registry.list()) {
    const v = d.kind === 'light' && registry.publicView(d).state;
    if (v && v.on && v.effect === id && !(registry.fx && registry.fx.current(d.id))) await registry.action(d.id, 'effect', id).catch(() => {});
    if (d.kind === 'light') registry.emit('change', d); // every light's list
  }
}
// It's gone: lights that play it stay on in its first colour, and so do scenes that had it.
async function gone(registry, automation, e) {
  const plays = registry.list().filter((d) => d.kind === 'light' && ((registry.fx && registry.fx.current(d.id)) || (d.state || {}).effect) === e.id && (d.state || {}).on);
  automation.dropEffect(e.id, colours(e)[0]);
  await Promise.all(plays.map((d) => registry.action(d.id, 'color', colours(e)[0]).catch(() => {})));
  for (const d of registry.list()) if (d.kind === 'light') registry.emit('change', d);
}

const move = (e) => E.moveOf(e).name;
const pictures = (e) => [e.panels || {}].concat(e.shots || []); // of a painted one
const colours = (e) => { const p = [].concat(...pictures(e).map((x) => Object.values(x))); return p.length ? p.filter((c, i) => p.indexOf(c) === i).slice(0, E.MAX) : e.colors; };
// Which of the two a light takes, and its list of them.
const kindOf = (adapter, dev) => (adapter && adapter.panels && adapter.panels(dev) ? 'panels' : 'strip');
// (one painted panel by panel is for the Nanoleaf with those panels, and one that moves round rings for one that has them)
const fits = (e, adapter, dev) => e.for === kindOf(adapter, dev) && !((E.moveOf(e) || {}).on && dev._layout && E.moveOf(e).on !== dev._layout) && (e.move !== 'paint' || !dev._panels || dev._panels.list.some((p) => pictures(e).some((x) => x[p.panelId])));
const LIST = (adapter, dev) => all().filter((e) => fits(e, adapter, dev)).map((e) => ({ id: e.id, name: e.name, by: 'me', move: move(e), colors: colours(e), pic: e.for === 'panels', along: !!(E.moveOf(e) || {}).along }))
  .concat(picks().filter((e) => fits(e, adapter, dev)).map((e) => ({ id: e.id, name: e.name, by: 'pick', pick: e.of, move: move(e), colors: colours(e), pic: e.for === 'panels', along: !!(E.moveOf(e) || {}).along })));
module.exports = { TRY, all, is, get, pick, keep, save, remove, setTry, tryOn, tryKeep, tryEnd, changed, gone, colours, move, kindOf, fits, LIST, clean };
