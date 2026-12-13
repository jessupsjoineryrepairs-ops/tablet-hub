'use strict';
// WiZ bulbs and plugs (also sold as Philips "WiZ Connected", Trio, etc.): JSON over UDP port 38899.

const net = require('../core/net');
const { hexToRgb, rgbToHex, clamp } = require('../core/color');

const PORT = 38899;

async function send(ip, method, params) {
  const msg = await net.udpRequest(ip, PORT, Buffer.from(JSON.stringify({ method, params: params || {} })), 2000);
  const r = JSON.parse(msg.toString());
  if (r.error) throw new Error('WiZ: ' + (r.error.message || 'error'));
  return r.result || {};
}

function applyPilot(dev, p) {
  const st = { on: !!p.state };
  if (p.dimming !== undefined) st.brightness = p.dimming;
  if (p.r !== undefined && (p.r || p.g || p.b)) st.color = rgbToHex(p.r, p.g, p.b);
  else if (p.temp) st.color = null;
  st.temp = p.temp || null;
  dev.state = Object.assign({}, dev.state, st);
}

module.exports = {
  name: 'wiz',
  label: 'WiZ',

  async discover(ctx) {
    const replies = await net.udpCollect({
      targets: net.broadcastTargets(ctx.localIp), port: PORT,
      payload: Buffer.from(JSON.stringify({ method: 'getPilot', params: {} })),
      wait: 2000,
      filter: (m) => /"getPilot"/.test(m.toString()),
    });
    const found = [];
    const seen = new Set();
    for (const r of replies) {
      if (seen.has(r.address)) continue;
      seen.add(r.address);
      let pilot;
      try { pilot = JSON.parse(r.msg.toString()).result; } catch (e) { continue; }
      if (!pilot || !pilot.mac) continue;
      let cfg = {};
      try { cfg = await send(r.address, 'getSystemConfig'); } catch (e) {}
      const module_ = cfg.moduleName || '';
      const isPlug = /SOCKET|PLUG/i.test(module_);
      const isColor = /RGB/i.test(module_) || !module_;
      const dev = {
        id: 'wiz-' + pilot.mac.toLowerCase(), adapter: 'wiz', kind: isPlug ? 'plug' : 'light', ip: r.address,
        name: (isPlug ? 'WiZ plug ' : 'WiZ light ') + pilot.mac.slice(-4).toUpperCase(),
        caps: isPlug ? ['onoff'] : (isColor ? ['onoff', 'brightness', 'color'] : ['onoff', 'brightness']),
        info: { model: module_, mac: pilot.mac, firmware: cfg.fwVersion },
        state: {},
      };
      applyPilot(dev, pilot);
      found.push(dev);
    }
    return found;
  },

  async refresh(dev) {
    applyPilot(dev, await send(dev.ip, 'getPilot'));
  },

  async action(dev, action, value) {
    if (action === 'power') return void await send(dev.ip, 'setPilot', { state: !!value });
    if (action === 'brightness') return void await send(dev.ip, 'setPilot', { state: true, dimming: clamp(value, 10, 100) | 0 });
    if (action === 'color') {
      const { r, g, b } = hexToRgb(value);
      return void await send(dev.ip, 'setPilot', { state: true, r, g, b });
    }
    throw new Error('Unknown action ' + action);
  },
};
