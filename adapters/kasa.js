'use strict';
// TP-Link Kasa plugs, power strips, switches and bulbs (the older local protocol on port 9999).
// Newer Kasa firmware and Tapo devices use an encrypted cloud-login protocol and are not supported yet.

const netCore = require('net');
const net = require('../core/net');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

const PORT = 9999;
const LIGHT = 'smartlife.iot.smartbulb.lightingservice';
const DIMMER = 'smartlife.iot.dimmer';

function encrypt(str) {
  const input = Buffer.from(str);
  const out = Buffer.alloc(input.length);
  let key = 171;
  for (let i = 0; i < input.length; i++) { key = out[i] = input[i] ^ key; }
  return out;
}
function decrypt(buf) {
  const out = Buffer.alloc(buf.length);
  let key = 171;
  for (let i = 0; i < buf.length; i++) { out[i] = buf[i] ^ key; key = buf[i]; }
  return out.toString();
}

// TCP: 4-byte big-endian length, then the encrypted JSON.
function tcpSend(ip, obj, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const payload = encrypt(JSON.stringify(obj));
    const header = Buffer.alloc(4);
    header.writeUInt32BE(payload.length);
    const sock = netCore.connect({ host: ip, port: PORT });
    let buf = Buffer.alloc(0);
    sock.setTimeout(timeout, () => { sock.destroy(); reject(new Error('timeout')); });
    sock.on('connect', () => sock.write(Buffer.concat([header, payload])));
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
        sock.end();
        try { resolve(JSON.parse(decrypt(buf.slice(4, 4 + buf.readUInt32BE(0))))); } catch (e) { reject(e); }
      }
    });
    sock.on('error', reject);
  });
}

function sysinfoToDevices(ip, s) {
  const mac = (s.mac || s.mic_mac || s.deviceId || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  const baseId = 'kasa-' + (mac || s.deviceId);
  const model = s.model || s.dev_name;
  const isBulb = !!s[LIGHT.split('.').pop()] || !!s.light_state || /bulb|light/i.test(s.mic_type || s.type || '');
  if (Array.isArray(s.children) && s.children.length) {
    // Power strip: one tile per socket.
    return s.children.map((c, i) => ({
      id: baseId + '-' + (i + 1), adapter: 'kasa', kind: 'plug', ip,
      name: c.alias || (s.alias + ' socket ' + (i + 1)), caps: ['onoff'],
      info: { model, mac: s.mac }, config: { childId: c.id.length < 10 ? s.deviceId + c.id : c.id },
      state: { on: !!c.state },
    }));
  }
  if (isBulb) {
    const ls = s.light_state || {};
    const cur = ls.on_off ? ls : (ls.dft_on_state || ls);
    const caps = ['onoff'];
    if (s.is_dimmable) caps.push('brightness');
    if (s.is_color) caps.push('color');
    const st = { on: !!ls.on_off };
    if (cur.brightness !== undefined) st.brightness = cur.brightness;
    if (s.is_color && cur.color_temp === 0 && cur.hue !== undefined) {
      const c = hsvToRgb(cur.hue, cur.saturation / 100, 1);
      st.color = rgbToHex(c.r, c.g, c.b);
    }
    return [{ id: baseId, adapter: 'kasa', kind: 'light', ip, name: s.alias || 'Kasa bulb', caps, info: { model, mac: s.mac }, config: { bulb: true }, state: st }];
  }
  const dimmer = s.brightness !== undefined;
  return [{
    id: baseId, adapter: 'kasa', kind: dimmer ? 'light' : 'plug', ip, name: s.alias || 'Kasa plug',
    caps: dimmer ? ['onoff', 'brightness'] : ['onoff'], info: { model, mac: s.mac }, config: { dimmer },
    state: dimmer ? { on: !!s.relay_state, brightness: s.brightness } : { on: !!s.relay_state },
  }];
}

module.exports = {
  name: 'kasa',
  label: 'TP-Link Kasa',
  help: 'Newer Kasa models and all Tapo devices can only be controlled through TP-Link\'s cloud, so they may not appear here.',

  async discover(ctx) {
    const replies = await net.udpCollect({
      targets: net.broadcastTargets(ctx.localIp), port: PORT,
      payload: encrypt(JSON.stringify({ system: { get_sysinfo: {} } })), wait: 2000,
    });
    const found = [];
    for (const r of replies) {
      try {
        const s = JSON.parse(decrypt(r.msg)).system.get_sysinfo;
        found.push(...sysinfoToDevices(r.address, s));
      } catch (e) { /* not a Kasa reply */ }
    }
    return found;
  },

  async refresh(dev) {
    const s = (await tcpSend(dev.ip, { system: { get_sysinfo: {} } })).system.get_sysinfo;
    const all = sysinfoToDevices(dev.ip, s);
    const me = all.find((d) => d.id === dev.id) || all[0];
    dev.state = Object.assign({}, dev.state, me.state);
    // A strip's sockets share one IP: return the siblings so they update too.
    return all.filter((d) => d.id !== dev.id).map((d) => ({ id: d.id, adapter: 'kasa', ip: d.ip, state: d.state }));
  },

  async action(dev, action, value) {
    const ctx = dev.config.childId ? { context: { child_ids: [dev.config.childId] } } : {};
    let cmd;
    if (dev.config.bulb) {
      const st = {};
      if (action === 'power') st.on_off = value ? 1 : 0;
      else if (action === 'brightness') Object.assign(st, { on_off: 1, brightness: clamp(value, 1, 100) | 0 });
      else if (action === 'color') {
        const { r, g, b } = hexToRgb(value);
        const hsv = rgbToHsv(r, g, b);
        Object.assign(st, { on_off: 1, hue: Math.round(hsv.h), saturation: Math.round(hsv.s * 100), color_temp: 0 });
      } else throw new Error('Unknown action ' + action);
      cmd = { [LIGHT]: { transition_light_state: st } };
    } else if (action === 'power') {
      cmd = Object.assign({ system: { set_relay_state: { state: value ? 1 : 0 } } }, ctx);
    } else if (action === 'brightness' && dev.config.dimmer) {
      cmd = { [DIMMER]: { set_brightness: { brightness: clamp(value, 1, 100) | 0 } } };
    } else {
      throw new Error('Unknown action ' + action);
    }
    const res = await tcpSend(dev.ip, cmd);
    const part = res.system ? res.system.set_relay_state : (res[LIGHT] || res[DIMMER] || {});
    const inner = part && (part.transition_light_state || part.set_brightness || part);
    if (inner && inner.err_code) throw new Error('Kasa error ' + inner.err_code + (inner.err_msg ? ': ' + inner.err_msg : ''));
  },

  _test: { encrypt, decrypt, sysinfoToDevices },
};
