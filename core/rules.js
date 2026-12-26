'use strict';
// "When this happens, do that": simple automations set up in Settings → Automations.
//   when:  { type: 'doorbell' | 'motion' | 'on' | 'off', id: deviceId or '' (any doorbell / any camera) }
//   do:    [{ type: 'on' | 'off' | 'pause', id: deviceId } or { type: 'scene', id: sceneId }] (one or more)
//   night: true = only during the hub's night hours (the dimming times, Settings → Home screen)
// Saved in data/store.json under "rules". Each automation waits a minute before it can run again, so a camera that keeps
// seeing motion doesn't switch the lights over and over.

const EventEmitter = require('events');

const WHEN = ['doorbell', 'motion', 'on', 'off'];
const DO = ['on', 'off', 'pause', 'scene'];
const QUIET_MS = 60000;

function minutes(hhmm) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function newId() { return Math.random().toString(36).slice(2, 10); }

class Rules extends EventEmitter {
  constructor(store, registry, automation) {
    super();
    this.store = store;
    this.registry = registry;
    this.automation = automation;
    this.lastRun = new Map();
    this.wasOn = new Map();
  }

  list() { const db = this.store.load(); return Array.isArray(db.rules) ? db.rules : []; }

  save(r) {
    const name = String(r.name || '').trim().slice(0, 40);
    const when = r.when || {};
    if (!WHEN.includes(when.type)) throw new Error('Choose what starts it');
    if ((when.type === 'on' || when.type === 'off') && !when.id) throw new Error('Choose which device');
    const steps = (Array.isArray(r.do) ? r.do : []).filter((s) => s && DO.includes(s.type) && s.id).slice(0, 10)
      .map((s) => ({ type: s.type, id: String(s.id).slice(0, 120) }));
    if (!steps.length) throw new Error('Choose what it does');
    const db = this.store.load();
    db.rules = this.list();
    const rule = { id: r.id && db.rules.some((x) => x.id === r.id) ? String(r.id) : newId(), name: name || 'Automation',
      when: { type: when.type, id: String(when.id || '').slice(0, 120) }, do: steps, night: !!r.night, off: !!r.off };
    const i = db.rules.findIndex((x) => x.id === rule.id);
    if (i >= 0) db.rules[i] = rule; else db.rules.push(rule);
    this.store.save();
    this.emit('change', this.list());
    return rule;
  }

  remove(id) {
    const db = this.store.load();
    db.rules = this.list().filter((x) => x.id !== id);
    this.store.save();
    this.emit('change', this.list());
  }

  isNight(now) {
    const s = this.store.load().settings || {};
    const a = minutes(s.dimStart), b = minutes(s.dimEnd);
    if (a == null || b == null || a === b) return false;
    const d = now || new Date(), m = d.getHours() * 60 + d.getMinutes();
    return a < b ? m >= a && m < b : m >= a || m < b;
  }

  // A device changed: notice it switching on or off.
  deviceChanged(dev) {
    if (!dev || !dev.state || typeof dev.state.on !== 'boolean') return;
    const before = this.wasOn.get(dev.id);
    this.wasOn.set(dev.id, dev.state.on);
    if (before === undefined || before === dev.state.on) return;
    this.trigger(dev.state.on ? 'on' : 'off', dev.id);
  }

  // Something happened (doorbell, motion, on, off) on device `id`. Runs every automation that matches. Returns their ids.
  trigger(type, id, now) {
    const t = (now || new Date()).getTime();
    const hits = this.list().filter((r) => !r.off && r.when.type === type && (!r.when.id || r.when.id === id) && (!r.night || this.isNight(now)) &&
      t - (this.lastRun.get(r.id) || 0) >= QUIET_MS);
    hits.forEach((r) => { this.lastRun.set(r.id, t); this.run(r).catch(() => null); });
    return hits.map((r) => r.id);
  }

  async run(r) {
    const failed = [];
    await Promise.all(r.do.map(async (s) => {
      try {
        if (s.type === 'scene') await this.automation.runScene(s.id, 'automation ' + r.name);
        else if (s.type === 'pause') await this.registry.action(s.id, 'pause');
        else await require('./bywhom').by('the automation “' + r.name + '”', () => this.registry.action(s.id, 'power', s.type === 'on'));
      } catch (e) { failed.push(e.message); }
    }));
    if (failed.length) console.warn('[automation] ' + r.name + ': ' + failed.join('; '));
    else console.log('[automation] ran ' + r.name);
    this.emit('ran', { id: r.id, name: r.name, failed });
    return failed;
  }
}

module.exports = { Rules };
