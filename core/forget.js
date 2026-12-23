'use strict';
// Takes a device out of everything that mentions it: scenes, schedules, automations, timers, widgets, room photos.
// What did nothing else goes with it (a scene that only switched that device); everything else stays as it was.
// gone(id) says whether a device is gone. Used when a device is taken off the hub for good (see server.js).
const arr = (x) => (Array.isArray(x) ? x : []);

function forgetDevices(db, gone) {
  const s = db.settings = db.settings || {}, a = db.automation || {};
  const lost = new Set(); // scenes with nothing left in them
  const keep = (steps) => arr(steps).filter((x) => x && !gone(x.deviceId));

  if (db.automation) {
    a.scenes = arr(a.scenes).filter((sc) => {
      if (!sc || !Array.isArray(sc.actions)) return false;
      sc.actions = keep(sc.actions);
      if (!sc.actions.length) lost.add(sc.id);
      return sc.actions.length > 0;
    });
    const ids = new Set(a.scenes.map((sc) => sc.id));
    a.schedules = arr(a.schedules).filter((sh) => {
      if (!sh) return false;
      if (Array.isArray(sh.steps)) sh.steps = keep(sh.steps);
      if (sh.step && gone(sh.step.deviceId)) return false;
      if (sh.sceneId) return ids.has(sh.sceneId);
      return !!sh.step || arr(sh.steps).length > 0;
    });
  }
  if (db.rules) {
    db.rules = arr(db.rules).filter((r) => {
      if (!r || (r.when && r.when.id && gone(r.when.id))) return false;
      r.do = arr(r.do).filter((d) => d && !(d.type === 'scene' ? lost.has(d.id) : gone(d.id)));
      return r.do.length > 0;
    });
  }
  if (db.timers) db.timers = arr(db.timers).filter((t) => {
    if (!t || !t.action || !Array.isArray(t.action.steps)) return !!t; // an ordinary countdown
    t.action.steps = keep(t.action.steps);
    return t.action.steps.length > 0;
  });
  if (s.widgets) s.widgets = arr(s.widgets).filter((w) => {
    if (!w) return false;
    if (w.tap === 'scene') return !lost.has(w.scene);
    const had = arr(w.devices).length;
    if (had) w.devices = w.devices.filter((id) => !gone(id));
    return !had || w.devices.length > 0;
  });
  for (const v of Object.values(s.roomViews || {})) for (const id of Object.keys((v && v.spots) || {})) if (gone(id)) delete v.spots[id];
  return db;
}

// The Christmas tree also lives in two places of its own: lights that copy its colours (they play the plain Christmas
// effect instead) and the tree marked on a room photo.
function forgetTree(db) {
  forgetDevices(db, (id) => /^twinkly-/.test(String(id)));
  const plain = (x) => { if (x && x.value === 'fx:tree') x.value = 'fx:christmas'; };
  const a = db.automation || {}, s = db.settings;
  arr(a.scenes).forEach((sc) => sc.actions.forEach(plain));
  arr(a.schedules).forEach((sh) => { plain(sh.step); arr(sh.steps).forEach(plain); });
  arr(db.timers).forEach((t) => arr(t && t.action && t.action.steps).forEach(plain));
  for (const id of Object.keys(s.fxRunning || {})) if (s.fxRunning[id] === 'tree') s.fxRunning[id] = 'christmas';
  for (const v of Object.values(s.roomViews || {})) if (v && Array.isArray(v.marks)) v.marks = v.marks.filter((m) => m && !m.bulbs && !/tree|twinkly/i.test(m.match || ''));
  return db;
}

module.exports = { forgetDevices, forgetTree };
