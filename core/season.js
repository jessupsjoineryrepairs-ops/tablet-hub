'use strict';
// Christmas looks are for December. From the 27th until the end of November they only play when somebody picks one: on a screen or by asking Nova.
// Whatever else would bring one up (a schedule, switching a light on, a restart, the light's own memory or app, another hub) gets the last other look instead.
const { who } = require('./bywhom');
const WORDS = /christ|x-?mas|\bnoel\b|jingle|\bsanta|candy ?cane|sleigh|reindeer|mistletoe|gingerbread|festive|snow ?globe/i, WARM = '#ff9632';
const off = (now) => { if (process.env.HUB_SEASON === 'christmas') return false; const d = now || new Date(); return !(d.getMonth() === 11 && d.getDate() <= 26); };
const person = () => /^(?:Nova|the playlist|the hub tablet|a tablet|a phone|a computer|another screen)\b/.test(who());
// id: an effect as a light knows it; e: how it is in that light's list
function isXmas(id, e) {
  const p = id && require('./myfx').pick(id); if (p) return !p.chosen && isXmas(p.of, { name: p.name }); // (only its speed was changed; in other colours it isn't a Christmas look any more)
  if (!id || id === 'fx:tree' || /^my:/.test(id)) return false; // (copying the tree, and what was built here)
  // The effects by their name, not by the group they are shown in: snow and gold stars are for the whole year.
  const D = require('./designs'), F = require('./fx'), d = D.byId(id), f = /^fx:/.test(id) ? F.EFFECTS[String(id).slice(3)] : null;
  if (d) return D.moodOf(d) === 'Christmas';
  if (f) return f.mood === 'Christmas' && WORDS.test(id + ' ' + (f.name || '')) || /^fx:(?:christmas|noel|planets|candy|bulbs|santa)$/.test(id);
  return WORDS.test(id + ' ' + ((e || {}).name || ''));
}
const entry = (registry, dev, id) => ((registry.publicView(dev).state || {}).effects || []).find((x) => x.id === id);
const xmas = (registry, dev, id) => dev.kind === 'light' && dev.adapter !== 'twinkly' && isXmas(id, entry(registry, dev, id)); // (Twinkly is the tree itself)

// What it shows is written down (Registry._logLook): the last look that had nothing to do with Christmas is what it goes back to.
function seen(registry, dev, look, value) {
  const id = look[0], c = dev.config;
  if (id === 'off') { delete c.xmasOk; return; }
  const own = !/schedule|^“/.test(who()); // what a schedule shows is for its own hours: never what a light goes back to later
  if (id === 'colour') { const s = dev.state || {}, col = /^#[0-9a-f]{6}$/i.test(value || '') ? value : s.color; delete c.xmasOk; if (col && own) c.usual = ['color', col]; return; }
  if (id === 'my:try' || /^\*/.test(id)) return;
  if (!xmas(registry, dev, id)) { delete c.xmasOk; if (own) c.usual = ['effect', id]; }
}
function instead(registry, dev) {
  const c = dev.config || {}; if (c.usual) return c.usual;
  // Not known yet: the newest one in its list of what it showed.
  const all = (registry.publicView(dev).state || {}).effects || [];
  for (const x of (c.lookLog || []).slice().reverse()) { const e = all.find((y) => y.name === x.what); if (e && !xmas(registry, dev, e.id)) return ['effect', e.id]; }
  return ['color', WARM];
}
// Before a light is told something. -> [action, value] to do instead, or null
function guard(registry, dev, action, value, now) {
  if (dev.kind !== 'light' || !module.exports.off(now)) return null;
  const c = dev.config || {};
  if (action === 'effect') {
    if (!xmas(registry, dev, value)) return null;
    if (person()) { c.xmasOk = value; return null; }
    if (c.xmasOk === value) return null; // the one somebody picked, put on again
    return instead(registry, dev);
  }
  if (action !== 'power' || !value || (dev.state || {}).on) return null; // switched on: what would it begin with?
  return [c.lastFx, (c.shown || {}).name, c.lastEffect, (dev.state || {}).effect].some((x) => x && xmas(registry, dev, x)) ? instead(registry, dev) : null;
}
// After a light was looked at: does it play one that nobody picked?
function wrong(registry, dev, look, now) {
  return !!(look && dev.kind === 'light' && module.exports.off(now) && (dev.state || {}).on && (dev.config || {}).xmasOk !== look[0] && !['off', 'colour', 'my:try'].includes(look[0]) && xmas(registry, dev, look[0]));
}
const WHY = 'the hub, instead of a Christmas look nobody picked';
module.exports = { off, isXmas, seen, guard, wrong, instead, WHY };
