'use strict';
// Govee lights with "LAN Control" switched on in the Govee Home app.
// Scan: multicast to 239.255.255.250:4001, devices answer on our port 4002.
// Commands go to the device on port 4003; status replies also come back on 4002.

const dgram = require('dgram');
const net = require('../core/net');
const { hexToRgb, rgbToHex, clamp } = require('../core/color');

const LISTEN_PORT = Number(process.env.HUB_GOVEE_LISTEN || 4002);
let listener = null;
const waiters = []; // { ip, cmd, resolve }
const scanResults = [];

function ensureListener() {
  if (listener) return Promise.resolve(listener);
  return new Promise((resolve) => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('error', (e) => { console.warn('[govee] cannot listen on ' + LISTEN_PORT + ': ' + e.message); listener = null; resolve(null); });
    s.on('message', (msg, rinfo) => {
      let m;
      try { m = JSON.parse(msg.toString()).msg; } catch (e) { return; }
      if (!m) return;
      if (m.cmd === 'scan') scanResults.push(Object.assign({ ip: rinfo.address }, m.data));
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].cmd === m.cmd && waiters[i].ip === rinfo.address) { waiters[i].resolve(m.data); waiters.splice(i, 1); }
      }
    });
    s.bind(LISTEN_PORT, () => { listener = s; resolve(s); });
  });
}

function send(ip, cmd, data) {
  const s = dgram.createSocket('udp4');
  return new Promise((resolve) => s.send(JSON.stringify({ msg: { cmd, data } }), Number(process.env.HUB_GOVEE_CMD_PORT || 4003), ip, () => { s.close(); resolve(); }));
}

async function status(ip) {
  await ensureListener();
  return new Promise((resolve, reject) => {
    const w = { ip, cmd: 'devStatus', resolve };
    waiters.push(w);
    setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); reject(new Error('timeout')); } }, 2000);
    send(ip, 'devStatus', {});
  });
}

function stateFrom(d) {
  const st = { on: d.onOff === 1, brightness: d.brightness };
  if (d.color && (d.color.r || d.color.g || d.color.b) && !d.colorTemInKelvin) st.color = rgbToHex(d.color.r, d.color.g, d.color.b);
  return st;
}

module.exports = {
  name: 'govee',
  label: 'Govee',
  help: 'Turn on "LAN Control" for the light in the Govee Home app (not every model has it).',

  async discover() {
    if (!(await ensureListener())) return [];
    scanResults.length = 0;
    await net.udpCollect({
      targets: [net.multicastTarget('239.255.255.250')], port: Number(process.env.HUB_GOVEE_SCAN_PORT || 4001), broadcast: false,
      payload: Buffer.from(JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } })), wait: 2000,
    });
    const found = new Map();
    for (const d of scanResults) {
      if (!d.device || found.has(d.device)) continue;
      found.set(d.device, {
        id: 'govee-' + d.device.toLowerCase().replace(/[^0-9a-f]/g, ''), adapter: 'govee', kind: 'light', ip: d.ip,
        name: 'Govee ' + (d.sku || 'light'), caps: ['onoff', 'brightness', 'color'], info: { model: d.sku },
      });
    }
    return Array.from(found.values());
  },

  async refresh(dev) {
    dev.state = Object.assign({}, dev.state, stateFrom(await status(dev.ip)));
  },

  async action(dev, action, value) {
    if (action === 'power') await send(dev.ip, 'turn', { value: value ? 1 : 0 });
    else if (action === 'brightness') await send(dev.ip, 'brightness', { value: clamp(value, 1, 100) | 0 });
    else if (action === 'color') { const c = hexToRgb(value); await send(dev.ip, 'colorwc', { color: c, colorTemInKelvin: 0 }); }
    else throw new Error('Unknown action ' + action);
    await new Promise((r) => setTimeout(r, 300)); // Govee needs a moment before status is updated
  },
};
