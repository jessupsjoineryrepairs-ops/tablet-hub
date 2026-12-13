'use strict';
// Yeelight bulbs and strips. Needs "LAN Control" switched on in the Yeelight app.
// Discovery: SSDP-style multicast on port 1982. Control: JSON lines over TCP 55443.

const netCore = require('net');
const net = require('../core/net');
const { hexToRgb, rgbToHex, clamp } = require('../core/color');

function parseHeaders(text) {
  const h = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return h;
}

function call(dev, method, params) {
  return new Promise((resolve, reject) => {
    const sock = netCore.connect({ host: dev.ip, port: dev.port || 55443 });
    let buf = '';
    sock.setTimeout(3000, () => { sock.destroy(); reject(new Error('timeout')); });
    sock.on('connect', () => sock.write(JSON.stringify({ id: 1, method, params }) + '\r\n'));
    sock.on('data', (d) => {
      buf += d.toString();
      for (const line of buf.split('\r\n')) {
        if (!line.trim()) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { continue; }
        if (msg.id !== 1) continue; // ignore "props" notifications
        sock.end();
        if (msg.error) reject(new Error('Yeelight: ' + msg.error.message));
        else resolve(msg.result);
        return;
      }
    });
    sock.on('error', reject);
  });
}

function stateFrom(h) {
  const st = { on: h.power === 'on' };
  if (h.bright !== undefined) st.brightness = Number(h.bright);
  if (String(h.color_mode) === '1' && h.rgb) { const n = Number(h.rgb); st.color = rgbToHex((n >> 16) & 255, (n >> 8) & 255, n & 255); }
  else st.color = null;
  return st;
}

module.exports = {
  name: 'yeelight',
  label: 'Yeelight',
  help: 'Turn on "LAN Control" for each light in the Yeelight app.',

  async discover() {
    const msg = 'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1982\r\nMAN: "ssdp:discover"\r\nST: wifi_bulb\r\n\r\n';
    const replies = await net.udpCollect({ targets: [net.multicastTarget('239.255.255.250')], port: 1982, payload: Buffer.from(msg), wait: 2000, broadcast: false });
    const found = new Map();
    for (const r of replies) {
      const h = parseHeaders(r.msg.toString());
      if (!h.location || !/^yeelight:\/\//.test(h.location) || !h.id) continue;
      const m = /yeelight:\/\/([\d.]+):(\d+)/.exec(h.location);
      const support = (h.support || '').split(' ');
      const caps = ['onoff'];
      if (support.includes('set_bright')) caps.push('brightness');
      if (support.includes('set_rgb')) caps.push('color');
      found.set(h.id, {
        id: 'yeelight-' + h.id.replace(/^0x/, ''), adapter: 'yeelight', kind: 'light',
        ip: m ? m[1] : r.address, port: m ? Number(m[2]) : 55443,
        name: h.name ? decodeURIComponent(h.name) : 'Yeelight ' + (h.model || ''), caps,
        info: { model: h.model, firmware: h.fw_ver }, state: stateFrom(h),
      });
    }
    return Array.from(found.values());
  },

  async refresh(dev) {
    const [power, bright, colorMode, rgb] = await call(dev, 'get_prop', ['power', 'bright', 'color_mode', 'rgb']);
    dev.state = Object.assign({}, dev.state, stateFrom({ power, bright, color_mode: colorMode, rgb }));
  },

  async action(dev, action, value) {
    if (action === 'power') return void await call(dev, 'set_power', [value ? 'on' : 'off', 'smooth', 300]);
    if (action === 'brightness') {
      if (!dev.state.on) await call(dev, 'set_power', ['on', 'smooth', 300]);
      return void await call(dev, 'set_bright', [clamp(value, 1, 100) | 0, 'smooth', 300]);
    }
    if (action === 'color') {
      const c = hexToRgb(value);
      if (!dev.state.on) await call(dev, 'set_power', ['on', 'smooth', 300]);
      return void await call(dev, 'set_rgb', [(c.r << 16) + (c.g << 8) + c.b, 'smooth', 300]);
    }
    throw new Error('Unknown action ' + action);
  },
};
