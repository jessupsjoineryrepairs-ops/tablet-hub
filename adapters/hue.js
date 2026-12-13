'use strict';
// Philips Hue: the bridge's local API (v1). Press the bridge's round button, then tap "Pair".
// Each Hue light becomes its own tile, and Hue rooms are used as rooms here.

const net = require('../core/net');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

function bridgeUrl(bridge, path) { return 'http://' + bridge.ip + (bridge.port && bridge.port !== 80 ? ':' + bridge.port : '') + path; }

function xyToHex(x, y, bri) {
  const z = 1 - x - y, Y = 1, X = (Y / y) * x, Z = (Y / y) * z;
  let r = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
  let g = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
  let b = X * 0.051713 - Y * 0.121364 + Z * 1.01153;
  const gamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  r = gamma(r); g = gamma(g); b = gamma(b);
  const m = Math.max(r, g, b, 1e-6);
  return rgbToHex((r / m) * 255, (g / m) * 255, (b / m) * 255);
}

function lightState(l) {
  const s = l.state || {};
  const st = { on: !!s.on && s.reachable !== false };
  if (s.bri !== undefined) st.brightness = Math.max(1, Math.round((s.bri / 254) * 100));
  if (s.colormode === 'hs' && s.hue !== undefined) { const c = hsvToRgb((s.hue / 65535) * 360, s.sat / 254, 1); st.color = rgbToHex(c.r, c.g, c.b); }
  else if (s.colormode === 'xy' && s.xy) st.color = xyToHex(s.xy[0], s.xy[1]);
  else st.color = null;
  return st;
}

async function loadLights(bridge) {
  const user = bridge.config.username;
  const lights = await net.getJson(bridgeUrl(bridge, '/api/' + user + '/lights'));
  if (Array.isArray(lights) && lights[0] && lights[0].error) {
    // Bridge forgot us (e.g. it was reset): ask to pair again.
    bridge.needs = 'pair';
    bridge.config.username = null;
    throw new Error('Hue bridge needs pairing again');
  }
  const groups = await net.getJson(bridgeUrl(bridge, '/api/' + user + '/groups')).catch(() => ({}));
  const roomOf = {};
  for (const g of Object.values(groups || {})) {
    if (g && g.type === 'Room') for (const lid of g.lights || []) roomOf[lid] = g.name;
  }
  return Object.keys(lights).map((lid) => {
    const l = lights[lid];
    const type = l.type || '';
    const isPlug = /plug/i.test(type);
    const caps = ['onoff'];
    if (!isPlug && /dimmable|color|temperature/i.test(type)) caps.push('brightness');
    if (/color light/i.test(type)) caps.push('color');
    return {
      id: 'hue-' + (l.uniqueid || bridge.id + '-' + lid).toLowerCase().replace(/[^0-9a-f]/g, ''),
      adapter: 'hue', kind: isPlug ? 'plug' : 'light', ip: bridge.ip, parentId: bridge.id,
      name: l.name, room: roomOf[lid] || '', caps, info: { model: l.productname || l.modelid },
      config: { lightId: lid }, state: lightState(l),
      online: l.state ? l.state.reachable !== false : true,
    };
  });
}

module.exports = {
  name: 'hue',
  label: 'Philips Hue',
  probePorts: [80],
  help: 'Press the round button on top of the Hue bridge, then tap Pair within 30 seconds.',

  async probe(ip, port) {
    const c = await net.getJson('http://' + ip + (port && port !== 80 ? ':' + port : '') + '/api/config', { timeout: 1500 });
    if (!c || !c.bridgeid || !c.modelid) return null;
    return {
      id: 'huebridge-' + c.bridgeid.toLowerCase(), adapter: 'hue', kind: 'bridge', ip, port,
      name: c.name || 'Hue bridge', caps: ['pair'], info: { model: c.modelid, mac: c.mac, firmware: c.swversion },
      needs: undefined,
    };
  },

  async refresh(dev, ctx) {
    if (dev.parentId) return; // lights are refreshed by their bridge
    if (!dev.config.username) { dev.needs = 'pair'; return; }
    dev.needs = null;
    const lights = await loadLights(dev);
    dev.state = { lights: lights.length };
    return lights;
  },
  refreshWhileUnpaired: false,

  async action(dev, action, value, ctx) {
    if (action === 'pair') {
      const r = await net.getJson(bridgeUrl(dev, '/api'), { method: 'POST', body: { devicetype: 'tablet_hub#wall_tablet' } });
      const res = r && r[0];
      if (res && res.success && res.success.username) {
        dev.config.username = res.success.username;
        dev.needs = null;
        return { children: await loadLights(dev), skipRefresh: true };
      }
      if (res && res.error && res.error.type === 101) throw new Error('Press the round button on the Hue bridge first, then tap Pair again.');
      throw new Error('Pairing failed: ' + ((res && res.error && res.error.description) || 'unknown reply'));
    }
    const bridge = ctx.parent;
    if (!bridge || !bridge.config.username) throw new Error('Pair the Hue bridge first');
    let body;
    if (action === 'power') body = { on: !!value };
    else if (action === 'brightness') body = { on: true, bri: Math.round((clamp(value, 1, 100) / 100) * 254) };
    else if (action === 'color') {
      const c = hexToRgb(value);
      const hsv = rgbToHsv(c.r, c.g, c.b);
      body = { on: true, hue: Math.round((hsv.h / 360) * 65535), sat: Math.round(hsv.s * 254) };
    } else throw new Error('Unknown action ' + action);
    const r = await net.getJson(bridgeUrl(bridge, '/api/' + bridge.config.username + '/lights/' + dev.config.lightId + '/state'), { method: 'PUT', body });
    const err = Array.isArray(r) && r.find((x) => x.error);
    if (err) throw new Error('Hue: ' + err.error.description);
  },
};
