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
    const failed = [];
    await Promise.all(Array.from(byDevice.entries()).map(async ([devId, list]) => {
      for (const st of list) {
        try { await this.registry.action(devId, st.action, st.value); } catch (e) {
          const d = this.registry.get(devId);
          failed.push({ device: d ? d.name : devId, error: e.message });
          break;
        }
      }
    }));
    console.log('[scene] ' + scene.name + (source ? ' (' + source + ')' : '') + (failed.length ? ' — ' + failed.length + ' failed' : ''));
    return { ok: failed.length === 0, scene: scene.name, failed };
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
    this._changed();
    return sch;
  }

  setScheduleEnabled(id, enabled) {
    const sch = data().schedules.find((x) => x.id === id);
    if (!sch) throw new Error('No such schedule');
    sch.enabled = !!enabled;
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

  async _runSchedule(s, key) {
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
    s.lastResult = result.ok ? 'ok' : (result.failed[0] && result.failed[0].error) || 'failed';
    console.log('[schedule] ' + s.name + ': ' + s.lastResult);
    this._changed();
  }

  // Checked every 20 s. Looks back 3 minutes so a busy moment doesn't skip a schedule.
  tick(now) {
    now = now || new Date();
    for (const s of data().schedules) {
      if (!s.enabled) continue;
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
    }
  }

  start() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 20000);
    this.tick();
  }
}

module.exports = { Automation, sensitiveReason, DAY_NAMES };
