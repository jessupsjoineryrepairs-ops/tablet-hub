'use strict';
// Once, asked for on Christmas Eve 2026: the scene "Christmas glow" for the living room (its three strips and the Nanoleaf Shapes), on at 18:00 and
// off at 23:00. After that they are an ordinary scene and schedules: changed, switched off or deleted in Settings → Schedules.
const wreaths = require('./wreaths');
const NAME = 'Christmas glow';

// The lights marked on the living room's photo (the tree isn't on the hub), found by name the way the photo does it (roomMarks in public/app.js).
function lights(db, devices) {
  const room = Object.keys((db.settings || {}).roomViews || {}).find((r) => (db.settings.roomViews[r].marks || []).length);
  const all = devices.filter((d) => d.kind === 'light' && !d.hidden).sort((a, b) => (a.room === room ? 0 : 1) - (b.room === room ? 0 : 1) || (a.needs ? 1 : 0) - (b.needs ? 1 : 0));
  if (!room) return [];
  const used = [];
  for (const m of db.settings.roomViews[room].marks) {
    const no = m.not && new RegExp(m.not, 'i');
    const find = (s) => { const re = new RegExp(s, 'i'); return all.find((d) => !used.includes(d) && re.test(d.name + ' ' + d.adapter) && !(no && no.test(d.name))); };
    if (m.bulbs) continue;
    const d = find(m.match) || (m.or && find(m.or));
    if (d) used.push(d);
  }
  // A strip whose name fits none of the marks: the room's other Tapo lights, up to three strips.
  for (const d of all) if (d.room === room && d.adapter === 'tapo' && !used.includes(d) && used.filter((x) => x.adapter === 'tapo').length < 3) used.push(d);
  return used;
}

function steps(d) {
  const out = [['power', true]], caps = d.caps || [];
  if (caps.includes('brightness')) out.push(['brightness', d.adapter === 'nanoleaf' ? 50 : 100]);
  if (d.adapter === 'nanoleaf') out.push(['effect', wreaths.NAME]);
  else if (caps.includes('color')) out.push(['effect', 'fx:noel']); // the strips too: their own "Christmas Glow" stood still on a creamy colour in the real room
  return out.map(([action, value]) => ({ deviceId: d.id, action, value }));
}

// The wall and the strips take turns: the wreaths, a colour wrapping round every circle, falling snow, and candy canes, 26 minutes in all.
const PARTS = [['Wreaths', 8], ['Christmas Planets', 4, 'Hub Christmas Planets', 'fx:planets'], ['Snowfall', 8, 'Hub Snowfall', 'fx:snow'], ['Candy Canes', 6, 'Hub Candy Canes', 'fx:candy']];
function part([name, mins, wall, strip], scene, registry) {
  const effects = {};
  if (wall) for (const st of scene.actions) if (st.action === 'effect') effects[st.deviceId] = (registry.get(st.deviceId) || {}).adapter === 'nanoleaf' ? wall : strip;
  return { name, mins, effects };
}
function takeTurns(scene, registry) { scene.show = { parts: PARTS.map((p) => part(p, scene, registry)) }; }

function setUp(store, registry, automation) {
  const db = store.load();
  // They run by themselves, so no buttons on the home page, unless someone ticks them in Settings.
  const quiet = () => [NAME, NAME + ' off'].forEach((n) => { const s = automation.scene(n); if (s && s.home === undefined) automation.sceneOnHome(s.id, false); });
  quiet();
  // Made when the strips still played it themselves: now the hub does. Once, so a later choice by hand stays.
  const glow = automation.scene(NAME);
  if (glow && !db.settings.christmasV2) { for (const st of glow.actions) if (st.value === 'tapo:noel') st.value = 'fx:noel'; store.save(); }
  db.settings.christmasV2 = true;
  if (glow && !db.settings.christmasV3) { takeTurns(glow, registry); db.settings.christmasV3 = true; store.save(); }
  // The spinning circles in place of the bulbs that hop (asked for on the day). Once, as above.
  if (glow && !db.settings.christmasV4) {
    for (const p of (glow.show || {}).parts || []) for (const id of Object.keys(p.effects || {})) if (p.effects[id] === 'Hub Christmas Bulbs') { p.effects[id] = 'Hub Christmas Planets'; p.name = 'Christmas Planets'; }
    db.settings.christmasV4 = true; store.save();
  }
  // Candy canes as well, and strips that go with the planets. Once, too.
  if (glow && !db.settings.christmasV5) {
    const parts = (glow.show || {}).parts || [], has = (v) => parts.find((p) => Object.values(p.effects || {}).includes(v)), pl = has('Hub Christmas Planets');
    if (pl) for (const id of Object.keys(pl.effects)) if (pl.effects[id] === 'fx:bulbs') pl.effects[id] = 'fx:planets';
    if (parts.length && !has('Hub Candy Canes')) parts.push(part(PARTS[3], glow, registry));
    db.settings.christmasV5 = true; store.save();
  }
  // Given another look by hand, and then it still went round the Christmas ones after eight minutes: the look that was picked stays. Once; the box to tick is still there.
  if (!db.settings.turnsV1) {
    db.settings.turnsV1 = true;
    for (const s of (db.automation || {}).scenes || []) if (s.show && !s.show.off && s.show.parts[0].name === 'Your saved look') { s.show.off = true; delete s.showing; }
    store.save();
  }
  if (db.settings.christmasV1) return null;
  const found = lights(db, registry.list());
  if (!found.length) return null; // looked for again at the next start
  const days = [0, 1, 2, 3, 4, 5, 6];
  const scene = automation.saveScene({ name: NAME, actions: [].concat(...found.map(steps)) });
  takeTurns(scene, registry); db.settings.christmasV3 = db.settings.christmasV4 = db.settings.christmasV5 = true;
  const off = automation.saveScene({ name: NAME + ' off', actions: found.map((d) => ({ deviceId: d.id, action: 'power', value: false })) });
  automation.saveSchedule({ name: NAME + ' on', time: '18:00', days, sceneId: scene.id });
  automation.saveSchedule({ name: NAME + ' off', time: '23:00', days, sceneId: off.id });
  quiet();
  db.settings.christmasV1 = true;
  store.save();
  console.log('[christmas] scene made for ' + found.map((d) => d.name).join(', '));
  return found;
}
// Deleted while it was on, before a deleted one switched its lights off (Automation.deleteScene): what it left on goes off, and doesn't come back when a light
// is switched on. Once.
async function leftOver(store, registry, automation) {
  const s = store.load().settings; if (s.christmasGone || !s.christmasV1) return;
  s.christmasGone = true; store.save();
  if (automation.scene(NAME)) return;
  const off = automation.scene(NAME + ' off'); if (off) automation.deleteScene(off.id);
  await automation.dropLook(registry.list().filter((d) => d.kind === 'light').map((d) => d.id), [wreaths.NAME, 'fx:noel', 'tapo:noel', 'Hub Christmas Bulbs', 'fx:bulbs'].concat(...PARTS.map((p) => p.slice(2))), false);
}
// Christmas Day 2026: the glow starts at six in the morning instead of the evening, asked for by its owner. Just that day; it goes off at the usual time.
function morning(store, automation, now) {
  const s = store.load().settings, scene = automation.scene(NAME), six = new Date(2026, 11, 25, 6), t = now || new Date();
  if (s.christmasMorning || !scene || t < six - 24 * 3600000) return null;
  s.christmasMorning = true; store.save();
  if (t < six) return automation.saveSchedule({ name: 'Christmas morning', time: '06:00', days: [], sceneId: scene.id });
  if (t - six < 4 * 3600000) automation.runScene(scene.id, 'Christmas morning').catch(() => {}); // the update came in a little later
  return null;
}

// Christmas is over: nothing may bring its looks up by itself any more, on any hub in the house. Scenes stop taking turns (all of those turns were Christmas
// ones), the glow and its times go as soon as it's off, and the hub's Christmas designs come off the Nanoleafs. Picking one by hand still works.
const past = (now) => (now || new Date()) >= new Date(2026, 11, 27);
// -> true when there is nothing left to do
async function over(store, registry, automation) {
  const db = store.load(), s = db.settings, a = db.automation || {}, { moodOf } = require('./designs');
  // The designs on the Nanoleafs: looked at again and again, as one that was picked by hand since is put on them too.
  const tidy = async () => { let left = false; for (const d of registry.list()) { const x = (registry.adapters || {})[d.adapter]; if (x && x.tidy && !d.hidden && !(await x.tidy(d, (y) => moodOf(y) === 'Christmas').catch(() => false))) left = true; } return left; };
  if (s.christmasOver) return require('./season').off() ? !(await tidy()) : true;
  let left = false, news = false;
  for (const x of a.scenes || []) if (x.show || x.showing) { delete x.show; delete x.showing; news = true; }
  const glow = automation.scene(NAME), off = automation.scene(NAME + ' off'), ids = [glow, off].filter(Boolean).map((x) => x.id);
  if (glow && glow.on) { // its lights still have to go off at their time, but it isn't switched on again by its times (30 December 2026)
    left = true; const n = a.schedules.length; a.schedules = a.schedules.filter((x) => x.sceneId !== glow.id); if (a.schedules.length !== n) news = true;
  }
  else if (ids.length) { a.scenes = a.scenes.filter((x) => !ids.includes(x.id)); a.schedules = a.schedules.filter((x) => !ids.includes(x.sceneId) && !ids.includes(x.offOf)); news = true; }
  if (news) { automation._changed(); console.log('[christmas] over: put away'); }
  if (await tidy()) left = true;
  if (!left) { s.christmasOver = true; store.save(); }
  return !left;
}

module.exports = { setUp, morning, leftOver, past, over, lights, NAME };
