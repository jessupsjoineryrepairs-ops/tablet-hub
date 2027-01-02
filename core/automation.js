'use strict';
// Scenes ("Movie night": several devices set at once) and schedules ("weekdays at 6:30,
// heat pump to 21°"). Both are saved in data/store.json and run here on the tablet,
// so they keep working without the internet for local devices.

const crypto = require('crypto');
const EventEmitter = require('events');
const store = require('./store');
const { Show } = require('./show');
const security = require('./security');

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function data() {
  const db = store.load();
  db.automation = db.automation || { scenes: [], schedules: [] };
  db.automation.scenes = db.automation.scenes || [];
  db.automation.schedules = db.automation.schedules || [];
  return db.automation;
}
const RETRY_MS = 30 * 60000, CATCH_UP_MS = 12 * 3600000, OFF_KINDS = ['light', 'plug', 'fan', 'climate'], AGAIN_MS = Number(process.env.HUB_SCENE_AGAIN_MS) || 2500, SOON_MS = Number(process.env.HUB_SCENE_SOON_MS) || 10000;
const newId = () => crypto.randomBytes(4).toString('hex');
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
const dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

function cleanTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Time must look like 07:30');
  return pad(+m[1]) + ':' + m[2];
}
function cleanName(n, what) {
  const s = String(n || '').trim().slice(0, 40);
  if (!s) throw new Error('Give the ' + what + ' a name');
  return s;
}

// Things that need a "yes" before the assistant does them.
function sensitiveReason(dev, action, value) {
  if (!dev) return null;
  if (action === 'forget') return 'remove ' + dev.name + ' from the hub';
  if (dev.kind === 'internet' && action === 'power' && !value) return 'turn off the internet for ' + dev.name;
  if (dev.kind === 'security' && action === 'mode' && value === 'standby') return 'disarm ' + dev.name;
  return null;
}

class Automation extends EventEmitter {
  constructor(registry) {
    super();
    this.watched = new Map(); // device id -> what a scene just gave it (_keep)
    this.registry = registry;
    this.timer = null;
    this.busy = new Set();
    this.show = new Show(registry, () => data().scenes, () => this._changed()); // scenes whose lights take turns (core/show.js)
  }

  list() {
    const a = data();
    return { scenes: a.scenes, schedules: a.schedules };
  }
  scene(id) {
    const a = data();
    return a.scenes.find((s) => s.id === id) || a.scenes.find((s) => s.name.toLowerCase() === String(id || '').toLowerCase()) || null;
  }

  _changed() { store.save(); this.emit('change', this.list()); }

  _checkActions(actions) {
    if (!Array.isArray(actions) || !actions.length) throw new Error('A scene needs at least one device');
    return actions.slice(0, 60).map((x) => {
      const dev = this.registry.get(x.deviceId);
      if (!dev) throw new Error('No device with id ' + x.deviceId);
      if (!x.action || typeof x.action !== 'string') throw new Error('Each step needs an action');
      if (['rename', 'room', 'hide', 'forget', 'pair', 'credentials'].indexOf(x.action) >= 0) throw new Error(x.action + ' can\'t be part of a scene');
      if (!security.stepOk(dev, x.action)) throw new Error('Only blocking and unblocking can be part of a scene');
      return { deviceId: dev.id, action: x.action, value: x.value === undefined ? null : x.value };
    });
  }

  // One step of a scene or schedule.
  async _step(st, o) {
    if (!security.stepOk(this.registry.get(st.deviceId), st.action)) throw new Error('Only blocking and unblocking can be part of a scene');
    return this.registry.action(st.deviceId, st.action, st.value, o);
  }

  saveScene(s) {
    const a = data();
    const name = cleanName(s.name, 'scene');
    const actions = this._checkActions(s.actions);
    let scene = (s.id && a.scenes.find((x) => x.id === s.id)) || a.scenes.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!scene) { scene = { id: newId() }; a.scenes.push(scene); }
    // Saved with another look: that's what it should show, so no taking turns until it's switched on again.
    const looks = (list) => JSON.stringify((list || []).filter((x) => x.action === 'effect').map((x) => [x.deviceId, x.value]).sort());
    if (scene.show && looks(scene.actions) !== looks(actions)) { scene.show.off = true; scene.show.parts[0].name = 'Your saved look'; delete scene.showing; }
    scene.name = name;
    scene.actions = actions;
    this._changed();
    return scene;
  }

  deleteScene(id) {
    const a = data();
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    const pair = this.offScene(scene), light = (x) => (this.registry.get(x.deviceId) || {}).kind === 'light', ids = [scene.id].concat(pair && pair.actions.every(light) ? pair.id : []); // the one that only switched its lights off
    a.scenes = a.scenes.filter((x) => !ids.includes(x.id));
    a.schedules = a.schedules.filter((x) => !ids.includes(x.sceneId) && x.offOf !== scene.id);
    for (const [id, w] of this.watched) if (w.scene === scene) this.watched.delete(id);
    this._changed();
    // Deleted while it's on: nothing would ever switch its lights off again.
    const looks = [].concat(scene.actions.filter((x) => x.action === 'effect').map((x) => x.value), ...((scene.show || {}).parts || []).map((p) => Object.values(p.effects || {})));
    this.gone = this.dropLook(this.offSteps(scene).filter(light).map((x) => x.deviceId), looks, !!scene.on).catch((e) => console.error('[scene] ' + e.message));
    return scene;
  }
  // These lights go off (all of them, or only those that show one of these looks), and don't begin with one of these again when they're switched on.
  // One that another scene has at the moment is left alone.
  async dropLook(ids, looks, all) {
    const { full } = require('./fx'), old = new Set(looks.map(full)), fx = this.registry.fx, taken = new Set([].concat(...data().scenes.filter((x) => x.on).map((x) => x.actions.map((y) => y.deviceId))));
    await Promise.all(ids.filter((id) => !taken.has(id)).map(async (id) => {
      const d = this.registry.get(id), s = (d || {}).state || {}, plays = d && ((fx && fx.current && fx.current(id)) || (store.load().settings.fxRunning || {})[id] || s.effect);
      if (d && s.on !== false && (all || (plays && old.has(full(plays))))) await this._off([{ deviceId: id, action: 'power', value: false }]);
      if (d && d.config && d.config.lastFx && old.has(full(d.config.lastFx))) { d.config.lastFx = null; if (this.registry._persist) this.registry._persist(d); }
    }));
  }

  // An effect someone built is deleted: what used it shows its first colour instead.
  dropEffect(id, color) {
    const a = data(); let n = 0;
    const plain = (x) => { if (x && x.action === 'effect' && x.value === id) { x.action = 'color'; x.value = color; n++; } };
    a.scenes.forEach((s) => s.actions.forEach(plain));
    a.schedules.forEach((s) => { plain(s.step); (s.steps || []).forEach(plain); });
    for (const s of a.scenes) for (const p of (s.show || {}).parts || []) for (const d of Object.keys(p.effects || {})) if (p.effects[d] === id) { delete p.effects[d]; n++; }
    if (n) this._changed();
  }

  // Whether a scene has a button on the home page. It stays a scene either way: schedules, widgets and Nova still run it.
  sceneOnHome(id, show) {
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    scene.home = !!show;
    this._changed();
    return scene;
  }

  // Switching a scene off: the scene called "… off" when there is one, else its lights, plugs, fans and heat pumps that it switches on.
  // Never the internet, alarms, TVs or speakers.
  offScene(scene) { const n = scene.name.toLowerCase() + ' off'; return data().scenes.find((x) => x.name.toLowerCase() === n) || null; }
  offSteps(scene) {
    const ids = [];
    for (const st of scene.actions) {
      const d = this.registry.get(st.deviceId);
      if (!d || OFF_KINDS.indexOf(d.kind) < 0 || (st.action === 'power' && !st.value) || (st.action === 'climate' && st.value && st.value.on === false)) continue;
      if (ids.indexOf(d.id) < 0) ids.push(d.id);
    }
    return ids.map((deviceId) => ({ deviceId, action: 'power', value: false }));
  }
  async sceneOff(id, source, skip) {
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    scene.offAt = Date.now();
    const off = this.offScene(scene);
    if (off) { // and any light of the scene that the other one doesn't know about
      const has = new Set(off.actions.map((x) => x.deviceId)), more = this.offSteps(scene).filter((x) => !has.has(x.deviceId) && !(skip && skip.has(x.deviceId)) && this.registry.get(x.deviceId).kind === 'light');
      const [r, m] = await Promise.all([this.runScene(off.id, source, skip), this._off(more, scene)]);
      return Object.assign(r, { ok: r.ok && !m.failed.length, failed: r.failed.concat(m.failed) });
    }
    const all = this.offSteps(scene).filter((x) => this.registry.get(x.deviceId)), steps = skip ? all.filter((x) => !skip.has(x.deviceId)) : all;
    if (!all.length) throw new Error('There is nothing in this scene to switch off');
    const { failed } = await this._off(steps, scene);
    this._said(scene, failed, []);
    this._mark(scene, false, skip);
    return { ok: !failed.length, scene: scene.name + ' off', failed, notes: [] };
  }
  async _off(steps, scene) {
    if (!steps.length) return { failed: [] };
    for (const x of steps) this.watched.delete(x.deviceId);
    await this.show.stop(steps.map((x) => x.deviceId));
    const r = await this._do(steps); this._watch(steps, r, scene);
    return r;
  }
  // What the lights said, for Settings → Schedules.
  _said(scene, failed, notes) {
    const said = failed.map((x) => x.device + ': ' + x.error).concat(notes.map((x) => x.device + ': ' + x.note)).join(' · ').slice(0, 400);
    if ((scene.said || '') !== said) { if (said) scene.said = said; else delete scene.said; this._changed(); }
  }
  // Which scenes are on, for the On and Off buttons: until it's switched off, or another scene sets the same devices.
  _mark(scene, on, skip) {
    const uses = new Set(scene.actions.map((x) => x.deviceId).filter((x) => !(skip && skip.has(x))));
    let changed = false;
    for (const s of data().scenes) {
      const now = s === scene ? on && !!(this.offScene(s) || this.offSteps(s).length) : !!s.on && !s.actions.some((x) => uses.has(x.deviceId));
      if (!!s.on !== now) { changed = true; if (now) s.on = true; else { delete s.on; delete s.showing; } }
    }
    if (changed) this._changed();
  }

  // The times a scene goes on and off by itself: { name, on: '18:00' or '', off, days }. They are ordinary schedules underneath.
  sceneSchedules(scene) {
    const all = data().schedules, off = this.offScene(scene);
    return { on: all.find((x) => x.sceneId === scene.id) || null, off: all.find((x) => (off && x.sceneId === off.id) || x.offOf === scene.id) || null };
  }
  saveSceneTimes(id, t) {
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    const on = t.on ? cleanTime(t.on) : '', off = t.off ? cleanTime(t.off) : '', name = t.name === undefined ? scene.name : cleanName(t.name, 'scene');
    const pair = this.offScene(scene), was = this.sceneSchedules(scene), steps = pair ? null : this.offSteps(scene);
    if (data().scenes.some((x) => x !== scene && x.name.toLowerCase() === name.toLowerCase())) throw new Error('There is already a scene called ' + name);
    if (off && !pair && !steps.length) throw new Error('There is nothing in this scene to switch off');
    const days = Array.isArray(t.days) ? t.days.map(Number) : [];
    // Off after midnight belongs to the evening before: on at 6 pm on Friday, off at 1 am on Saturday.
    const offDays = on && off && off <= on ? days.map((d) => (d + 1) % 7) : days;
    if (name !== scene.name) { if (pair) pair.name = (name + ' off').slice(0, 40); scene.name = name; }
    const put = (old, time, dd, what) => {
      if (time) this.saveSchedule(Object.assign({ id: old && old.id, name: (name + ' ' + what).slice(0, 40), time, days: dd }, what === 'on' ? { sceneId: scene.id } : pair ? { sceneId: pair.id } : { steps, offOf: scene.id }));
      else if (old && old.enabled) this.setScheduleEnabled(old.id, false);
    };
    if (scene.show && typeof t.show === 'boolean') { if (t.show) delete scene.show.off; else { scene.show.off = true; delete scene.showing; } }
    // Just for once, and changed while it is on: it has begun already. It would come on once more the next day, with nothing left to switch it off.
    const begun = !!was.on && !was.on.enabled && !was.on.days.length && !days.length && was.on.time === on && !!off && this._going(scene, new Date());
    put(was.on, on, days, 'on'); if (begun) was.on.enabled = false;
    put(was.off, off, offDays, 'off');
    this._changed();
    return scene;
  }

  // Turn how devices are right now into scene steps.
  capture(deviceIds) {
    const steps = [];
    for (const id of deviceIds || []) {
      const d = this.registry.get(id);
      if (!d) continue;
      const s = (this.registry.publicView ? this.registry.publicView(d).state : d.state) || {};
      const has = (c) => (d.caps || []).indexOf(c) >= 0;
      const add = (action, value) => steps.push({ deviceId: d.id, action, value });
      if (d.kind === 'climate') {
        if (!s.on) add('power', false);
        else add('climate', { on: true, mode: s.mode, targetTemperature: s.targetTemperature, fanLevel: s.fanLevel, swing: s.swing });
      } else if (d.kind === 'security') {
        if (s.mode) add('mode', s.mode);
      } else if (has('onoff')) {
        if (s.on === false) { add('power', false); continue; }
        add('power', true);
        if (has('brightness') && s.brightness != null) add('brightness', s.brightness);
        // An effect the hub plays, or a strip's own, has a colour at every moment too; for other lights a colour means that is what they show.
        const plays = (this.registry.fx && this.registry.fx.current && this.registry.fx.current(d.id)) || /^(strip|tapo|my):/.test(s.effect || '');
        if (has('effects') && s.effect != null && (!s.color || plays)) add('effect', s.effect);
        else if (has('color') && s.color) add('color', s.color);
      }
      if (has('volume') && s.volume != null) add('volume', s.volume);
    }
    return steps;
  }

  // Runs each device's steps in order; different devices at the same time.
  async _do(steps) {
    const byDevice = new Map(), failed = [], notes = [], left = [], last = new Map(); // last: when each was told its look; left: lights somebody gave something else meanwhile
    for (const st of steps) {
      if (!byDevice.has(st.deviceId)) byDevice.set(st.deviceId, []);
      byDevice.get(st.deviceId).push(st);
    }
    await Promise.all(Array.from(byDevice.entries()).map(async ([devId, list]) => {
      const d = this.registry.get(devId), name = d ? d.name : 'a light that isn\'t in the hub any more', told = () => (this.registry.lookAt || {})[devId];
      let mine = told();
      for (const st of list) {
        if (told() !== mine) { left.push(devId); break; } // switched off, or given something else, while this was still on its way: that goes first
        const look = st.action === 'power' && st.value && list.some((x) => x.action === 'effect' || x.action === 'color'); // it's told in a moment what to show, so what it played before doesn't start again
        const go = () => { if (told() !== mine) return null; const p = look ? this._step(st, { look: true }) : this._step(st); mine = told(); last.set(devId, mine); return p; };
        try {
          // A light that doesn't answer for a moment gets a second go.
          const r = await Promise.resolve(go()).catch((e) => { if (!d || d.kind !== 'light') throw e; return new Promise((ok) => setTimeout(ok, AGAIN_MS)).then(go); });
          if (r && r.note) notes.push({ device: name, note: r.note + (r.why ? ' ' + r.why : '') });
        } catch (e) { failed.push({ device: name, id: devId, error: e.message }); if (st.action !== 'brightness') break; } // not dimmed is no reason to go without its effect
      }
    }));
    return { failed, notes, left, last };
  }

  // For ten minutes after a scene came on or went off its lights are looked at: one that didn't answer is told again until it does, one that says yes and
  // still plays something else (or is still on) three times at most.
  // Whoever gave it something else since then goes first.
  _watch(todo, { failed, left, last }, scene) {
    const ids = Array.from(new Set(todo.map((x) => x.deviceId))).filter((id) => !left.includes(id) && (last.get(id) || 0) === ((this.registry.lookAt || {})[id] || 0));
    const lights = ids.filter((id) => (this.registry.get(id) || {}).kind === 'light'), isOff = (x) => x.action === 'power' && !x.value;
    // One that was switched off is looked at after ten seconds already. Left any longer, one that came on again by itself counts as switched on by somebody (registry.js: lookSeen).
    const dark = lights.filter((id) => todo.some((x) => x.deviceId === id && isOff(x))); if (dark.length) { const t = setTimeout(() => this._dark(dark).catch((e) => console.error('[scene] ' + e.message)), SOON_MS); if (t.unref) t.unref(); }
    for (const id of lights) this.watched.set(id, { scene, steps: todo.filter((x) => x.deviceId === id), off: todo.some((x) => x.deviceId === id && isOff(x)), failed: failed.some((x) => x.id === id), at: Math.max(Date.now(), (this.registry.lookAt || {})[id] || 0), tries: 0, until: Date.now() + 600000 });
  }
  async _dark(ids) {
    const r = this.registry, todo = ids.filter((id) => (this.watched.get(id) || {}).off); if (!todo.length) return;
    if (r.refresh) await Promise.all(todo.map((id) => Promise.resolve(r.refresh(r.get(id), true)).catch(() => {}))); return this._keep(Date.now());
  }
  // Told a colour, but it goes on with an effect, or (a Tapo light, which says exactly what it shows) has another one.
  _otherColour(d, col) {
    const s = d.state || {}, fx = this.registry.fx; if (fx && fx.current(d.id)) return true;
    const look = this.registry._lookOf && d.adapter === 'nanoleaf' && this.registry._lookOf(d); if (look) return !['colour', 'off'].includes(look[0]) && !/^\*/.test(look[0]);
    if (d.adapter !== 'tapo') return false; if (s.effect) return true;
    const { hue } = require('./palette'), a = hue(col), b = hue(s.color); return a != null && b != null && Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) > 30;
  }
  async _keep(now) {
    if (this.keeping) return; this.keeping = true;
    try {
      await Promise.all(Array.from(this.watched).map(async ([id, w]) => {
        const d = this.registry.get(id), want = (w.steps.find((x) => x.action === 'effect') || {}).value, fx = this.registry.fx;
        const on = w.failed && now > w.until && w.scene && !w.off && this._going(w.scene, new Date(now)); // still its hours, and it never answered: once a minute until it does
        if (!d || (now > w.until && !on) || (!w.failed && w.tries >= 3) || ((this.registry.lookAt || {})[id] || 0) > w.at) return this.watched.delete(id);
        if (now - w.at < (on ? 60000 : w.off && !w.failed && d.online !== false && (d.state || {}).on ? SOON_MS * 0.9 : 15000)) return;
        // Only where it's certain what plays: an effect from the hub, or a strip, which says it itself.
        const s = d.state || {}, plays = (fx && fx.current(id)) || (want && (d.info || {}).strip && !['tapo:other', 'strip:rainbow'].includes(s.effect) ? s.effect || null : undefined); // (those two may be ours, dressed up: see tapo-along.js)
        if (w.off && !w.failed && s.on === false) return this.watched.delete(id); // it's off: whoever switches it on from now on may
        const col = !want && !w.off && (w.steps.find((x) => x.action === 'color') || {}).value, wrong = !!col && s.on !== false && d.online !== false && this._otherColour(d, col);
        if (!wrong) if (w.off ? !w.failed && (!s.on || d.online === false) : !w.failed && (s.on === false || d.online === false || !want || plays === undefined || plays === (fx && fx.isFx(want) ? require('./fx').full(want) : want))) return;
        w.tries++; console.warn('[scene] ' + d.name + (w.failed ? ' did not answer' : w.off ? ' is still on' : ' plays ' + (wrong ? s.effect || s.color : plays) + ' and not ' + (want || col)) + ': told again');
        const r = await require('./bywhom').by('“' + ((w.scene || {}).name || 'a schedule') + '”, trying again', () => this._do(w.steps)), sc = w.scene; if (r.left.includes(id) || (r.last.get(id) || 0) !== ((this.registry.lookAt || {})[id] || 0)) return this.watched.delete(id);
        if (w.failed && !r.failed.length && sc && sc.said) { sc.said = sc.said.split(' · ').filter((x) => x.indexOf(d.name + ': ') !== 0).join(' · '); if (!sc.said) delete sc.said; this._changed(); }
        w.failed = !!r.failed.length; w.at = Math.max(Date.now(), (this.registry.lookAt || {})[id] || 0);
      }));
    } finally { this.keeping = false; }
  }

  // Is it between the times this scene goes on and off by itself? One that is just for once has no days, and is switched off as it runs.
  _going(y, now) {
    const t = this.sceneSchedules(y); if (!t.on || !t.off || !t.off.enabled) return false;
    if (t.on.days.length) return t.on.enabled && require('./lightplan').inside(t.on.time, t.off.time, t.on.days, now);
    const ran = t.on.lastRun || 0; return (ran > (t.off.lastRun || 0) && now - ran < 24 * 3600000) || (t.on.enabled && t.on.time === hhmm(now));
  }
  // Schedule s ends and switches these lights off. Those that belong to another one that is still going aren't switched off: they show that one again.
  // Not when somebody switched it, or the light, off in the meantime. -> Map: scene -> its lights
  _heirs(s, ids, now) {
    const main = s.offOf ? this.scene(s.offOf) : data().scenes.find((x) => { const o = this.offScene(x); return o && o.id === s.sceneId; }), out = new Map(); if (!main) return out;
    const going = data().scenes.filter((y) => { const on = Math.max(y.onAt || 0, (this.sceneSchedules(y).on || {}).lastRun || 0); return y !== main && on && on > (y.offAt || 0) && now - on < 24 * 3600000 && this._going(y, now); })
      .sort((a, b) => (this.sceneSchedules(b).on.armedAt || 0) - (this.sceneSchedules(a).on.armedAt || 0));
    for (const id of ids) {
      const d = this.registry.get(id); if (!d || d.kind !== 'light' || (d.state || {}).on === false) continue;
      const y = going.find((x) => x.actions.some((st) => st.deviceId === id && st.action === 'power' && st.value)); if (y) out.set(y, (out.get(y) || []).concat(id));
    }
    return out;
  }
  // A light went off (registry): while a schedule of its own was still going, that is written down with it, for Settings → Schedules.
  wentOff(id, by, at) {
    const now = at || new Date(), d = this.registry.get(id); let n = 0;
    for (const y of data().scenes) if (y.actions.some((x) => x.deviceId === id && x.action === 'power' && x.value) && this._going(y, now)) { y.early = (y.early || []).filter((x) => x.id !== id).concat({ id, name: d ? d.name : id, by: by || '', at: now.getTime() }).slice(-6); n++; }
    if (n) this._changed();
  }

  // Two light schedules that want the same lights at the same time: the one that was saved last has them, until it goes off itself. -> the lights schedule s must leave alone
  // ends: schedule s switches them off. One that the other schedule keeps off as well is no reason to leave it on, and nothing would ever switch it off then.
  _newer(s, now, ends) {
    const mine = s.offOf || s.sceneId, out = new Set();
    for (const y of data().scenes) {
      const t = this.sceneSchedules(y), off = this.offScene(y); if (!t.on || t.on === s || t.off === s || y.id === mine || (off && off.id === mine) || !((t.on.armedAt || 0) > (s.armedAt || 0))) continue;
      if (!this._going(y, now) && !(t.on.enabled && !(t.off && t.off.enabled) && t.on.time === s.time && t.on.days.includes(now.getDay()))) continue;
      for (const st of y.actions) if ((this.registry.get(st.deviceId) || {}).kind === 'light' && !(ends && y.actions.some((x) => x.deviceId === st.deviceId && x.action === 'power' && !x.value))) out.add(st.deviceId);
    }
    return out;
  }

  async runScene(id, source, skip) {
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    const todo = skip ? scene.actions.filter((x) => !skip.has(x.deviceId)) : scene.actions;
    scene.onAt = Date.now(); delete scene.offAt; delete scene.early;
    if (!todo.length) { store.save(); console.log('[scene] ' + scene.name + ': a newer schedule has these lights'); return { ok: true, scene: scene.name, failed: [], notes: [] }; }
    await this.show.stop(Array.from(new Set(todo.map((x) => x.deviceId))));
    for (const x of todo) this.watched.delete(x.deviceId);
    const did = await this._do(todo), { failed, notes } = did;
    this._watch(todo, did, scene);
    this._said(scene, failed, notes);
    this._mark(scene, true, skip);
    this.show.begin(scene, skip);
    const main = data().scenes.find((x) => this.offScene(x) === scene);
    if (main) { main.offAt = Date.now(); this._mark(main, false, skip); }
    console.log('[scene] ' + scene.name + (source ? ' (' + source + ')' : '') + (failed.length ? ' — ' + failed.length + ' failed' : ''));
    return { ok: failed.length === 0, scene: scene.name, failed, notes };
  }

  // A schedule runs a scene, or one device action, at a time on chosen days.
  // No days = run once, then switch itself off.
  saveSchedule(s) {
    const a = data();
    const name = cleanName(s.name, 'schedule');
    const time = cleanTime(s.time);
    const days = Array.isArray(s.days) ? Array.from(new Set(s.days.map(Number).filter((n) => n >= 0 && n <= 6))).sort() : [];
    let sceneId = null, step = null, steps = null;
    if (Array.isArray(s.steps) && s.steps.length) {
      steps = this._checkActions(s.steps);
    } else if (s.sceneId) {
      const sc = this.scene(s.sceneId);
      if (!sc) throw new Error('No such scene');
      sceneId = sc.id;
    } else {
      step = this._checkActions([s.step || {}])[0];
    }
    let sch = s.id && a.schedules.find((x) => x.id === s.id);
    if (!sch) { sch = { id: newId(), created: Date.now() }; a.schedules.push(sch); }
    // armedAt: don't run for a time that had already passed when it was saved.
    Object.assign(sch, { name, time, days, sceneId, step, steps, enabled: s.enabled !== false, armedAt: Date.now() });
    if (s.offOf && steps && this.scene(s.offOf)) sch.offOf = this.scene(s.offOf).id; else delete sch.offOf;
    delete sch.retry;
    this._changed();
    return sch;
  }

  setScheduleEnabled(id, enabled) {
    const sch = data().schedules.find((x) => x.id === id);
    if (!sch) throw new Error('No such schedule');
    sch.enabled = !!enabled;
    delete sch.retry;
    if (sch.enabled) sch.armedAt = Date.now();
    this._changed();
    return sch;
  }

  deleteSchedule(id) {
    const a = data();
    const sch = a.schedules.find((x) => x.id === id);
    if (!sch) throw new Error('No such schedule');
    a.schedules = a.schedules.filter((x) => x.id !== id);
    this._changed();
    return sch;
  }

  describeSchedule(s) {
    const days = !s.days.length ? 'once' : s.days.length === 7 ? 'every day'
      : s.days.join() === '1,2,3,4,5' ? 'weekdays' : s.days.join() === '0,6' ? 'weekends' : s.days.map((d) => DAY_NAMES[d]).join(', ');
    return days + ' at ' + s.time;
  }

  // The parts of a schedule that switch someone's internet. These matter: a missed bedtime would leave it on all night, so they are
  // tried again when eero doesn't do it, and caught up on when the tablet was off at the time.
  _internet(s) {
    const all = s.steps && s.steps.length ? s.steps : s.sceneId ? (this.scene(s.sceneId) || {}).actions || [] : s.step ? [s.step] : [];
    return all.filter((x) => { const d = this.registry.get(x.deviceId); return !!d && d.kind === 'internet' && x.action === 'power'; });
  }

  async _again(s, steps, late) {
    if (this.busy.has(s.id)) return;
    this.busy.add(s.id);
    try {
      let err = null;
      for (const st of steps) { try { await this._step(st); } catch (e) { err = err || e.message; } }
      s.lastResult = err || 'ok';
      if (!err) delete s.retry;
      else if (late) s.retry = { from: Date.now(), until: Date.now() + RETRY_MS };
      console.log('[schedule] ' + s.name + (late ? ' (late)' : ' (again)') + ': ' + s.lastResult);
      this._changed();
    } finally { this.busy.delete(s.id); }
  }

  _retry(s, now) {
    // Someone (or another schedule) has switched it since: that counts.
    const steps = this._internet(s).filter((x) => ((this.registry.switchedAt || {})[x.deviceId] || 0) <= s.retry.from);
    if (now > s.retry.until || !steps.length) { delete s.retry; store.save(); return; }
    this._again(s, steps, false);
  }

  // The tablet was off (or restarting) at the time: the newest internet schedule each group should have had is done now.
  _catchUp(now) {
    const last = new Map(); // group -> { s, at }
    for (const s of data().schedules) {
      if (!s.enabled) continue;
      const steps = this._internet(s);
      if (!steps.length) continue;
      const [h, m] = s.time.split(':').map(Number);
      for (let back = 0; back <= 1; back++) {
        const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, h, m);
        if (t > now || now - t > CATCH_UP_MS || (s.days.length && s.days.indexOf(t.getDay()) < 0) || (s.armedAt && t.getTime() < s.armedAt - 60000)) continue;
        for (const st of steps) { const had = last.get(st.deviceId); if (!had || t > had.at) last.set(st.deviceId, { s, at: t }); }
        break;
      }
    }
    const due = new Map();
    for (const [id, x] of last) {
      const key = dayKey(x.at) + ' ' + x.s.time;
      if (x.s.lastKey === key || ((this.registry.switchedAt || {})[id] || 0) > x.at.getTime()) continue;
      if (!due.has(x.s)) due.set(x.s, { key, ids: [] });
      due.get(x.s).ids.push(id);
    }
    for (const [s, d] of due) {
      s.lastKey = d.key; s.lastRun = Date.now();
      if (!s.days.length) s.enabled = false;
      require('./bywhom').by('the schedule “' + s.name + '”', () => this._again(s, this._internet(s).filter((x) => d.ids.indexOf(x.deviceId) >= 0), true));
    }
  }

  // A light schedule whose time went by while the hub was off or restarting: it begins now, when it's still its hours. One that only switches on, or off, for an hour after.
  _missed(s, now) {
    const steps = s.steps && s.steps.length ? s.steps : s.sceneId ? (this.scene(s.sceneId) || {}).actions || [] : s.step ? [s.step] : [], main = data().scenes.find((y) => this.sceneSchedules(y).on === s), t = main && this.sceneSchedules(main), [h, m] = s.time.split(':').map(Number);
    if (!steps.length || !steps.every((x) => (this.registry.get(x.deviceId) || { kind: 'light' }).kind === 'light')) return null;
    for (let back = 0; back <= 1; back++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, h, m), late = now - at, key = dayKey(at) + ' ' + s.time;
      if (late < 0 || (s.days.length && !s.days.includes(at.getDay())) || (!s.days.length && back)) continue;
      if (late < 4 * 60000 || late > CATCH_UP_MS || s.lastKey === key || !s.armedAt || at.getTime() < s.armedAt || (s.lastRun || 0) > at.getTime()) return null;
      return (t && t.off && t.off.enabled && s.days.length ? this._going(main, now) : late < 3600000) ? key : null;
    }
    return null;
  }

  _runSchedule(s, key, now) { return require('./bywhom').by('the schedule “' + s.name + '”', () => this._runSchedule1(s, key, now || new Date())); }
  // only: just these lights, which a playlist kept from it until now (release)
  async _runSchedule1(s, key, now, only) {
    const from = Date.now();
    if (!only) {
      delete s.retry;
      s.lastKey = key;
      s.lastRun = Date.now();
      if (!s.days.length) s.enabled = false;
    }
    const skip = this._newer(s, now, this._ends(s)), free = (x) => !skip.has(x.deviceId); let result;
    // "When a playlist is running, it has to override schedules" (30 December 2026): core/lightlists.js says which lights those are, and gives them back when it's stopped.
    if (only) { for (const d of this.registry.list()) if (!only.has(d.id)) skip.add(d.id); } else if (this.held) for (const id of this.held(s, Array.from(this._uses(s)).filter((x) => !skip.has(x)))) skip.add(id);
    const ends = s.offOf && this.scene(s.offOf) ? this.offSteps(this.scene(s.offOf)) : s.sceneId && this.scene(s.sceneId) ? this.scene(s.sceneId).actions.filter((x) => x.action === 'power' && !x.value) : [];
    const heirs = this._heirs(s, Array.from(new Set(ends.filter(free).map((x) => x.deviceId))), now); for (const ids of heirs.values()) ids.forEach((id) => skip.add(id));
    try {
      if (s.offOf && this.scene(s.offOf)) result = await this.sceneOff(s.offOf, 'schedule ' + s.name, skip); // as the scene is now, not as it was when the time was set
      else if (s.steps && s.steps.length) {
        const { failed } = await this._do(s.steps.filter(free));
        result = { ok: !failed.length, failed };
      } else if (s.sceneId) result = await this.runScene(s.sceneId, 'schedule ' + s.name, skip);
      else { if (free(s.step)) await this._step(s.step); result = { ok: true, failed: [] }; }
    } catch (e) { result = { ok: false, failed: [{ error: e.message }] }; }
    for (const [y, ids] of heirs) {
      if (this.sceneSchedules(y).on.time === s.time) continue; // it begins right now, and is telling them itself
      const todo = y.actions.filter((x) => ids.includes(x.deviceId)); await this.show.stop(ids); ids.forEach((id) => this.watched.delete(id));
      const did = await this._do(todo); this._watch(todo, did, y); console.log('[scene] ' + y.name + ' has its lights back');
      for (const z of data().scenes) if (z !== y && z.on && z.actions.some((x) => ids.includes(x.deviceId))) { delete z.on; delete z.showing; }
      if (this.offSteps(y).length) y.on = true;
    }
    if (!result.ok && this._internet(s).length) s.retry = { from: Date.now(), until: from + RETRY_MS };
    s.lastResult = result.ok ? 'ok' : (result.failed[0] && result.failed[0].error) || 'failed';
    console.log('[schedule] ' + s.name + ': ' + s.lastResult);
    this._changed();
  }

  _uses(s) {
    const sc = this.scene(s.offOf || s.sceneId), pair = sc && data().scenes.find((x) => this.offScene(x) === sc), l = s.steps || (s.step ? [s.step] : []);
    return new Set(l.concat(sc ? sc.actions : [], pair ? pair.actions : []).map((x) => x.deviceId));
  }
  // The hours of a playlist are over: which of its lights belong to a schedule that is going now? They show that one. -> their ids
  async handBack(ids, now) {
    const by = new Map(), going = data().scenes.filter((y) => this._going(y, now)).sort((a, b) => (this.sceneSchedules(b).on.armedAt || 0) - (this.sceneSchedules(a).on.armedAt || 0));
    for (const id of ids) { const y = going.find((x) => x.actions.some((st) => st.deviceId === id && st.action === 'power' && st.value)), s = y && this.sceneSchedules(y).on; if (s) by.set(s, (by.get(s) || new Set()).add(id)); }
    for (const [s, l] of by) await require('./bywhom').by('the schedule “' + s.name + '”', () => this._runSchedule1(s, '', now, l));
    return [].concat(...Array.from(by.values()).map((x) => Array.from(x)));
  }
  // A playlist was stopped: the schedules that came by meanwhile have its lights again. missed: { device id: { id: the last schedule that wanted it, at } }
  async release(missed, now) {
    now = now || new Date(); const by = new Map(), did = [];
    for (const id of Object.keys(missed || {})) { const m = missed[id], s = data().schedules.find((x) => x.id === m.id); if (s && now - m.at < 24 * 3600000) by.set(s, (by.get(s) || new Set()).add(id)); }
    for (const [s, ids] of by) {
      const sc = !s.offOf && this.scene(s.sceneId), t = sc && this.sceneSchedules(sc); if (t && t.on === s && t.off && t.off.enabled && !this._going(sc, now)) continue; // its hours are over
      await require('./bywhom').by('the schedule “' + s.name + '”', () => this._runSchedule1(s, '', now, ids)); did.push(...ids);
    }
    return did;
  }

  _ends(s) { return !!s.offOf || (!!s.sceneId && data().scenes.some((x) => (this.offScene(x) || {}).id === s.sceneId)); } // does it switch a scene off?
  // The hours of a playlist are over, and somebody had given these lights something else. Which of them does a schedule want on now? Those keep it. -> their ids
  going(ids, now) { const on = data().scenes.filter((y) => this._going(y, now)); return ids.filter((id) => on.some((y) => y.actions.some((x) => x.deviceId === id && x.action === 'power' && x.value))); }
  // These go off, and are looked at afterwards like those of a schedule: one that didn't answer, or is on again, is told once more. what: whose lights they were
  async dark(ids, what) {
    const steps = ids.map((deviceId) => ({ deviceId, action: 'power', value: false })); ids.forEach((id) => this.watched.delete(id));
    const did = await this._do(steps); this._watch(steps, did, { name: what }); return did;
  }

  // Checked every 20 s. Looks back 3 minutes so a busy moment doesn't skip a schedule.
  tick(now) {
    now = now || new Date();
    // What begins goes before what ends: one until ten and the next from ten, with the same lights, and the one that ends must know they are taken (_heirs).
    const ends = (s) => (this._ends(s) ? 1 : 0), all = data().schedules.map((s) => [ends(s), s]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (const s of all) {
      if (!s.enabled) { if (s.retry) this._retry(s, now.getTime()); continue; } // a one-off is switched off as it runs
      for (let back = 0; back <= 3; back++) {
        const t = new Date(now.getTime() - back * 60000);
        if (hhmm(t) !== s.time) continue;
        if (s.days.length && s.days.indexOf(t.getDay()) < 0) continue;
        if (s.armedAt && t.getTime() < s.armedAt - 60000) continue;
        const key = dayKey(t) + ' ' + s.time;
        if (s.lastKey === key) continue;
        this._runSchedule(s, key, now);
        break;
      }
      if (s.retry) this._retry(s, now.getTime());
      const missed = this._missed(s, now); if (missed) { console.log('[schedule] ' + s.name + ': its time went by while the hub was off, so now'); this._runSchedule(s, missed, now); }
    }
    this._catchUp(now);
    this.show.tick(now.getTime());
    this._keep(now.getTime()).catch((e) => console.error('[scene] ' + e.message));
  }

  start() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 20000);
    this.tick();
  }
}

module.exports = { Automation, sensitiveReason, DAY_NAMES };
