'use strict';
// LIFX bulbs: binary LAN protocol on UDP port 56700.

const dgram = require('dgram');
const net = require('../core/net');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

const PORT = 56700;
const SOURCE = 0x48554221; // any non-zero number identifying us
let seq = 0;

// Build a LIFX packet. target = 6-byte MAC Buffer or null (= all devices).
function packet(type, payload, target, resRequired) {
  payload = payload || Buffer.alloc(0);
  const buf = Buffer.alloc(36 + payload.length);
  buf.writeUInt16LE(buf.length, 0);
  buf.writeUInt16LE(1024 | 0x1000 | (target ? 0 : 0x2000), 2); // protocol, addressable, tagged
  buf.writeUInt32LE(SOURCE, 4);
  if (target) target.copy(buf, 8, 0, 6);
  buf.writeUInt8((resRequired ? 1 : 0) | 0x02, 22); // res_required, ack_required
  buf.writeUInt8((seq = (seq + 1) & 255), 23);
  buf.writeUInt16LE(type, 32);
  payload.copy(buf, 36);
  return buf;
}

function parse(buf) {
  if (buf.length < 36) return null;
  return { type: buf.readUInt16LE(32), target: buf.slice(8, 14), payload: buf.slice(36) };
}

function parseState(p) {
  const hue = p.readUInt16LE(0), sat = p.readUInt16LE(2), bri = p.readUInt16LE(4), kelvin = p.readUInt16LE(6);
  const power = p.readUInt16LE(10);
  const label = p.slice(12, 44).toString('utf8').replace(/\0+$/, '');
  const st = { on: power > 0, brightness: Math.max(1, Math.round((bri / 65535) * 100)) };
  if (sat > 1000) { const c = hsvToRgb((hue / 65535) * 360, sat / 65535, 1); st.color = rgbToHex(c.r, c.g, c.b); }
  else st.color = null;
  return { st, label, hue, sat, bri, kelvin };
}

// Send one packet to one bulb and wait for a reply of `wantType`.
function ask(dev, type, payload, wantType) {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    const t = setTimeout(() => { try { s.close(); } catch (e) {} reject(new Error('timeout')); }, 2000);
    s.on('message', (msg) => {
      const p = parse(msg);
      if (!p || p.type !== wantType) return;
      clearTimeout(t);
      try { s.close(); } catch (e) {}
      resolve(p);
    });
    s.on('error', (e) => { clearTimeout(t); reject(e); });
    s.send(packet(type, payload, Buffer.from(dev.config.mac, 'hex'), wantType !== 45), PORT, dev.ip);
  });
}

module.exports = {
  name: 'lifx',
  label: 'LIFX',

  async discover(ctx) {
    // GetService (2) to everyone, then Get (101) to each to learn its name.
    const replies = await net.udpCollect({ targets: net.broadcastTargets(ctx.localIp), port: PORT, payload: packet(2, null, null, true), wait: 1500 });
    const found = new Map();
    for (const r of replies) {
      const p = parse(r.msg);
      if (!p || p.type !== 3) continue;
      const mac = p.target.toString('hex');
      if (found.has(mac)) continue;
      const dev = { id: 'lifx-' + mac, adapter: 'lifx', kind: 'light', ip: r.address, name: 'LIFX ' + mac.slice(-4), caps: ['onoff', 'brightness', 'color'], config: { mac }, info: { mac } };
      try {
        const s = parseState((await ask(dev, 101, null, 107)).payload);
        dev.name = s.label || dev.name;
        dev.state = s.st;
      } catch (e) {}
      found.set(mac, dev);
    }
    return Array.from(found.values());
  },

  async refresh(dev) {
    const s = parseState((await ask(dev, 101, null, 107)).payload);
    dev.state = Object.assign({}, dev.state, s.st);
    dev.config.hsbk = [s.hue, s.sat, s.bri, s.kelvin];
  },

  async action(dev, action, value) {
    if (action === 'power') {
      const p = Buffer.alloc(6);
      p.writeUInt16LE(value ? 65535 : 0, 0);
      p.writeUInt32LE(300, 2);
      await ask(dev, 117, p, 45); // SetLightPower, wait for Acknowledgement (45)
      return;
    }
    let [hue, sat, bri, kelvin] = dev.config.hsbk || [0, 0, 65535, 3500];
    if (action === 'brightness') bri = Math.round((clamp(value, 1, 100) / 100) * 65535);
    else if (action === 'color') {
      const c = hexToRgb(value), hsv = rgbToHsv(c.r, c.g, c.b);
      hue = Math.round((hsv.h / 360) * 65535); sat = Math.round(hsv.s * 65535);
    } else throw new Error('Unknown action ' + action);
    const p = Buffer.alloc(13);
    p.writeUInt16LE(hue, 1); p.writeUInt16LE(sat, 3); p.writeUInt16LE(bri, 5); p.writeUInt16LE(kelvin || 3500, 7); p.writeUInt32LE(300, 9);
    await ask(dev, 102, p, 45); // SetColor
    if (!dev.state.on) await this.action(dev, 'power', true);
  },

  _test: { packet, parse, parseState },
};
