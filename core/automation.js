'use strict';
// Scenes ("Movie night": several devices set at once) and schedules ("weekdays at 6:30,
// heat pump to 21°"). Both are saved in data/store.json and run here on the tablet,
// so they keep working without the internet for local devices.

const crypto = require('crypto');
const EventEmitter = require('events');
const store = require('./store');

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function data() {
  const db = store.load();
  db.automation = db.automation || { scenes: [], schedules: [] };
  db.automation.scenes = db.automation.scenes || [];
  db.automation.schedules = db.automation.schedules || [];
  return db.automation;
}
const RETRY_MS = 30 * 60000, CATCH_UP_MS = 12 * 3600000, AGAIN_MS = Number(process.env.HUB_SCENE_AGAIN_MS) || 2500;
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
    this.registry = registry;
    this.timer = null;
    this.busy = new Set();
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
      return { deviceId: dev.id, action: x.action, value: x.value === undefined ? null : x.value };
    });
  }

  saveScene(s) {
    const a = data();
    const name = cleanName(s.name, 'scene');
    const actions = this._checkActions(s.actions);
    let scene = (s.id && a.scenes.find((x) => x.id === s.id)) || a.scenes.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!scene) { scene = { id: newId() }; a.scenes.push(scene); }
    scene.name = name;
    scene.actions = actions;
    this._changed();
    return scene;
  }

  deleteScene(id) {
    const a = data();
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    a.scenes = a.scenes.filter((x) => x.id !== scene.id);
    a.schedules = a.schedules.filter((x) => x.sceneId !== scene.id);
    this._changed();
    return scene;
  }

  // Whether a scene has a button on the home page. It stays a scene either way: schedules, widgets and Nova still run it.
  sceneOnHome(id, show) {
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    scene.home = !!show;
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
        if (has('effects') && s.effect != null && !s.color) add('effect', s.effect);
        else if (has('color') && s.color) add('color', s.color);
      }
      if (has('volume') && s.volume != null) add('volume', s.volume);
    }
    return steps;
  }

  // Runs each device's steps in order; different devices at the same time.
  async runScene(id, source) {
    const scene = this.scene(id);
    if (!scene) throw new Error('No such scene');
    const byDevice = new Map();
    for (const st of scene.actions) {
      if (!byDevice.has(st.deviceId)) byDevice.set(st.deviceId, []);
      byDevice.get(st.deviceId).push(st);
    }
    const failed = [], notes = [];
    await Promise.all(Array.from(byDevice.entries()).map(async ([devId, list]) => {
      const d = this.registry.get(devId), name = d ? d.name : devId;
      for (const st of list) {
        const go = () => this.registry.action(devId, st.action, st.value);
        try {
          // A light that doesn't answer for a moment gets a second go.
          const r = await go().catch((e) => { if (!d || d.kind !== 'light') throw e; return new Promise((ok) => setTimeout(ok, AGAIN_MS)).then(go); });
          if (r && r.note) notes.push({ device: name, note: r.note + (r.why ? ' ' + r.why : '') });
        } catch (e) { failed.push({ device: name, error: e.message }); break; }
      }
    }));
    // What the lights said, for Settings → Scenes and schedules.
    const said = failed.map((x) => x.device + ': ' + x.error).concat(notes.map((x) => x.device + ': ' + x.note)).join(' · ').slice(0, 400);
    if ((scene.said || '') !== said) { if (said) scene.said = said; else delete scene.said; this._changed(); }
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
      for (const st of steps) { try { await this.registry.action(st.deviceId, st.action, st.value); } catch (e) { err = err || e.message; } }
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
      this._again(s, this._internet(s).filter((x) => d.ids.indexOf(x.deviceId) >= 0), true);
    }
  }

  async _runSchedule(s, key) {
    const from = Date.now();
    delete s.retry;
    s.lastKey = key;
    s.lastRun = Date.now();
    if (!s.days.length) s.enabled = false;
    let result;
    try {
      if (s.steps && s.steps.length) {
        const failed = [];
        for (const st of s.steps) { try { await this.registry.action(st.deviceId, st.action, st.value); } catch (e) { failed.push({ error: e.message }); } }
        result = { ok: !failed.length, failed };
      } else if (s.sceneId) result = await this.runScene(s.sceneId, 'schedule ' + s.name);
      else { await this.registry.action(s.step.deviceId, s.step.action, s.step.value); result = { ok: true, failed: [] }; }
    } catch (e) { result = { ok: false, failed: [{ error: e.message }] }; }
    if (!result.ok && this._internet(s).length) s.retry = { from: Date.now(), until: from + RETRY_MS };
    s.lastResult = result.ok ? 'ok' : (result.failed[0] && result.failed[0].error) || 'failed';
    console.log('[schedule] ' + s.name + ': ' + s.lastResult);
    this._changed();
  }

  // Checked every 20 s. Looks back 3 minutes so a busy moment doesn't skip a schedule.
  tick(now) {
    now = now || new Date();
    for (const s of data().schedules) {
      if (!s.enabled) { if (s.retry) this._retry(s, now.getTime()); continue; } // a one-off is switched off as it runs
      for (let back = 0; back <= 3; back++) {
        const t = new Date(now.getTime() - back * 60000);
        if (hhmm(t) !== s.time) continue;
        if (s.days.length && s.days.indexOf(t.getDay()) < 0) continue;
        if (s.armedAt && t.getTime() < s.armedAt - 60000) continue;
        const key = dayKey(t) + ' ' + s.time;
        if (s.lastKey === key) continue;
        this._runSchedule(s, key);
        break;
      }
      if (s.retry) this._retry(s, now.getTime());
    }
    this._catchUp(now);
  }

  start() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 20000);
    this.tick();
  }
}

module.exports = { Automation, sensitiveReason, DAY_NAMES };
