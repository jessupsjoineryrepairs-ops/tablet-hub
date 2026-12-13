'use strict';
// Tasmota (open-source firmware on many cheap plugs and bulbs): HTTP /cm?cmnd=...

const net = require('../core/net');
const { hexToRgb, clamp } = require('../core/color');

function cmd(dev, command) {
  const host = 'http://' + dev.ip + (dev.port && dev.port !== 80 ? ':' + dev.port : '');
  let q = '/cm?cmnd=' + encodeURIComponent(command);
  if (dev.config && dev.config.password) q += '&user=admin&password=' + encodeURIComponent(dev.config.password);
  return net.getJson(host + q, { timeout: 2500 });
}

function stateFrom(dev, sts) {
  const power = sts.POWER !== undefined ? sts.POWER : sts.POWER1;
  const st = { on: power === 'ON' || power === 1 };
  if (sts.Dimmer !== undefined) st.brightness = sts.Dimmer;
  if (sts.Color && /^[0-9A-F]{6}/i.test(sts.Color) && dev.caps && dev.caps.includes('color')) st.color = '#' + sts.Color.slice(0, 6).toLowerCase();
  return st;
}

module.exports = {
  name: 'tasmota',
  label: 'Tasmota',
  probePorts: [80],

  async probe(ip, port) {
    const s = await cmd({ ip, port, config: {} }, 'Status 0');
    if (!s || !s.Status) return null;
    const mac = ((s.StatusNET && s.StatusNET.Mac) || ip).toLowerCase().replace(/[^0-9a-f]/g, '');
    const sts = s.StatusSTS || {};
    const caps = ['onoff'];
    if (sts.Dimmer !== undefined) caps.push('brightness');
    if (sts.Color && String(sts.Color).length >= 6 && /,|^[0-9A-F]{6}/i.test(sts.Color) && sts.Channel && sts.Channel.length >= 3) caps.push('color');
    const dev = {
      id: 'tasmota-' + mac, adapter: 'tasmota', ip, port,
      kind: caps.length > 1 ? 'light' : 'plug',
      name: s.Status.DeviceName || (s.Status.FriendlyName && s.Status.FriendlyName[0]) || 'Tasmota',
      caps, info: { model: s.StatusFWR && s.StatusFWR.Hardware, mac: s.StatusNET && s.StatusNET.Mac, firmware: s.StatusFWR && s.StatusFWR.Version },
    };
    dev.state = stateFrom(dev, sts);
    return dev;
  },

  async refresh(dev) {
    const s = await cmd(dev, 'Status 11');
    dev.state = Object.assign({}, dev.state, stateFrom(dev, s.StatusSTS || s));
  },

  async action(dev, action, value) {
    if (action === 'power') return void await cmd(dev, 'Power ' + (value ? 'On' : 'Off'));
    if (action === 'brightness') return void await cmd(dev, 'Dimmer ' + (clamp(value, 1, 100) | 0));
    if (action === 'color') { const c = hexToRgb(value); return void await cmd(dev, 'Color ' + c.r + ',' + c.g + ',' + c.b); }
    throw new Error('Unknown action ' + action);
  },
};
