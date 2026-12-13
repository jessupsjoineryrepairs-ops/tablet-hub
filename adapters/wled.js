'use strict';
// WLED (open-source LED strip controller): JSON API on port 80.

const net = require('../core/net');
const { hexToRgb, rgbToHex, clamp } = require('../core/color');

function base(dev) { return 'http://' + dev.ip + (dev.port && dev.port !== 80 ? ':' + dev.port : ''); }

module.exports = {
  name: 'wled',
  label: 'WLED',
  probePorts: [80],

  async probe(ip, port) {
    const dev0 = { ip, port };
    const info = await net.getJson(base(dev0) + '/json/info', { timeout: 1500 });
    if (!info || !info.leds || !info.ver || !info.mac) return null;
    return {
      id: 'wled-' + info.mac.toLowerCase(), adapter: 'wled', kind: 'light', ip, port,
      name: info.name || 'WLED', caps: ['onoff', 'brightness', 'color', 'effects'],
      info: { model: 'WLED ' + info.ver, leds: info.leds.count, mac: info.mac },
    };
  },

  async refresh(dev) {
    const s = await net.getJson(base(dev) + '/json/state');
    const st = { on: !!s.on, brightness: Math.round((s.bri / 255) * 100) };
    const seg = s.seg && s.seg[0];
    if (seg && seg.col && seg.col[0]) st.color = rgbToHex(seg.col[0][0], seg.col[0][1], seg.col[0][2]);
    if (seg) st.effect = 'fx:' + seg.fx;
    if (!dev.state.effects) {
      const names = await net.getJson(base(dev) + '/json/effects').catch(() => []);
      st.effects = names.map((n, i) => ({ id: 'fx:' + i, name: n })).filter((e) => e.name && e.name !== 'RSVD' && e.name !== '-');
    }
    dev.state = Object.assign({}, dev.state, st);
  },

  async action(dev, action, value) {
    let body;
    if (action === 'power') body = { on: !!value };
    else if (action === 'brightness') body = { on: true, bri: Math.round((clamp(value, 1, 100) / 100) * 255) };
    else if (action === 'color') { const c = hexToRgb(value); body = { on: true, seg: [{ col: [[c.r, c.g, c.b]], fx: 0 }] }; }
    else if (action === 'effect') body = { on: true, seg: [{ fx: Number(String(value).split(':')[1]) }] };
    else throw new Error('Unknown action ' + action);
    await net.getJson(base(dev) + '/json/state', { method: 'POST', body });
  },
};
