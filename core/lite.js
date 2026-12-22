'use strict';
// The light bedroom screen (public/bedroom.html, opened at /bedroom) runs on an old 2 GB tablet, so it is only sent what it
// shows: lights, climate, fans, TVs and speakers with a handful of fields each, the scene names and the weather in one line.
// Cameras, photos, mail, the calendar and everybody's internet never go to it.

const KINDS = ['light', 'plug', 'climate', 'fan', 'tv', 'speaker'];
const STATE = ['on', 'brightness', 'color', 'playing', 'volume', 'targetTemperature', 'roomTemperature', 'mode', 'modeName', 'speed', 'auto'];

function device(d) {
  if (!d || d.hidden || KINDS.indexOf(d.kind) < 0) return null;
  const s = d.state || {}, state = {};
  for (const k of STATE) if (s[k] != null) state[k] = s[k];
  const out = { id: d.id, name: d.name, room: d.room || '', kind: d.kind, online: !!d.online, needs: d.needs ? true : undefined, caps: (d.caps || []).filter((c) => ['onoff', 'brightness', 'playpause', 'fan'].includes(c)), state };
  if (d.kind === 'climate') out.temps = (((d.info && d.info.modes) || {})[s.mode] || {}).temps || [];
  return out;
}

function weather(v) {
  const d = v && v.data;
  if (!d) return null;
  const f = d.forecast || {};
  return { temp: d.temp, high: f.high, low: f.low, text: f.text, icon: f.icon, night: f.night, rainChance: f.rainChance };
}

const scenes = (a) => ((a && a.scenes) || []).map((s) => ({ id: s.id, name: s.name, devices: s.actions.map((x) => x.deviceId) }));
const settings = (s) => ({ dimStart: s.dimStart, dimEnd: s.dimEnd });

// The same live events the main screen gets, cut down; null = not for this screen.
function event(name, data) {
  if (name === 'device') { const d = device(data); return d ? ['device', d] : data && data.id ? ['remove', { id: data.id }] : null; }
  if (name === 'remove' || name === 'hello') return [name, data];
  if (name === 'weather') return [name, weather(data)];
  if (name === 'automation') return ['scenes', scenes(data)];
  if (name === 'settings') return [name, { settings: settings(data.settings), rooms: data.rooms }];
  return null;
}

module.exports = { device, weather, scenes, settings, event };
