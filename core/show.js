'use strict';
// A scene whose lights take turns: scene.show = { parts: [{ name, mins, effects: { device id: effect } }], off }. The first part is what the scene itself
// sets; after its minutes every light goes on to the next part, together, round and round until the scene is switched off. A light that was given something
// else by hand meanwhile is left alone, and one that is off stays off (and joins in again when it's switched on).
// While it runs: scene.showing = { part, until, from, set: { device id: { v: what we asked for, was: what it then said } }, todo: { device id: tries } }.
const store = require('./store');
const { full } = require('./fx'), { by } = require('./bywhom');
const LONGEST = 12 * 3600000, TRIES = 3;

class Show {
  constructor(registry, scenes, changed) { this.registry = registry; this.scenes = scenes; this.changed = changed; this.work = null; }

  parts(scene) {
    const own = {};
    for (const st of scene.actions) if (st.action === 'effect') own[st.deviceId] = st.value;
    return scene.show.parts.map((p, i) => ({ name: p.name, mins: p.mins, effects: i ? Object.fromEntries(Object.keys(own).filter((id) => p.effects[id]).map((id) => [id, p.effects[id]])) : own }));
  }
  // What a light plays: undefined when that isn't known at the moment, null for a plain colour.
  _playing(d) {
    const fx = this.registry.fx, saved = (store.load().settings.fxRunning || {})[d.id], s = d.state || {}; // saved: just after a restart they aren't playing again yet
    return (fx && fx.current(d.id)) || (saved ? full(saved) : s.effect || (s.color ? null : undefined));
  }

  begin(scene, skip) {
    if (!scene.show || scene.show.off) return;
    const p = this.parts(scene)[0], set = {};
    for (const id of Object.keys(p.effects)) { const d = this.registry.get(id); if (d && !(skip && skip.has(id))) set[id] = { v: p.effects[id], was: this._playing(d) }; }
    scene.showing = { part: 0, from: Date.now(), until: Date.now() + p.mins * 60000, set, todo: {} };
    this.changed();
  }
  // Before a scene sets these devices: whatever was taking turns on them stops, also halfway through a change.
  async stop(ids) {
    for (const s of this.scenes()) if (s.showing && s.actions.some((x) => ids.includes(x.deviceId))) delete s.showing;
    if (this.work) await this.work;
  }

  tick(now) {
    if (!this.work) this.work = Promise.all(this.scenes().filter((s) => s.showing).map((s) => this._one(s, now).catch((e) => console.error('[show] ' + s.name + ': ' + e.message)))).then(() => { this.work = null; });
    return this.work;
  }
  async _one(scene, now) {
    const sh = scene.showing;
    if (!scene.show || scene.show.off || now - sh.from > LONGEST || !Object.keys(sh.set).length) { delete scene.showing; return this.changed(); }
    const parts = this.parts(scene);
    let news = false;
    if (now >= sh.until) {
      sh.part = (sh.part + 1) % parts.length; sh.until = now + parts[sh.part].mins * 60000;
      sh.todo = {}; for (const id of Object.keys(sh.set)) if (parts[sh.part].effects[id]) sh.todo[id] = 0;
      console.log('[show] ' + scene.name + ': ' + parts[sh.part].name);
      news = true;
    }
    await Promise.all(Object.keys(sh.todo).map(async (id) => {
      const d = this.registry.get(id), want = parts[sh.part].effects[id], is = d && this._playing(d), had = sh.set[id];
      if (d && (d.online === false || (d.state || {}).on === false || is === undefined)) return; // off or not answering: looked at again at the next tick
      news = true;
      if (!d || !had || !want || (is !== had.v && is !== had.was)) { delete sh.todo[id]; delete sh.set[id]; return; } // something else was picked by hand
      try { await by('“' + scene.name + '”, taking turns', () => this.registry.action(id, 'effect', want)); had.v = want; had.was = this._playing(d); delete sh.todo[id]; } catch (e) {
        console.warn('[show] ' + d.name + ': ' + e.message);
        if (++sh.todo[id] >= TRIES) delete sh.todo[id]; // it joins in again at the next part
      }
    }));
    if (news && scene.showing === sh) this.changed();
  }
}
module.exports = { Show };
