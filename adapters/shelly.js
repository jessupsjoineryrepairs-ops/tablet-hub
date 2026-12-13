'use strict';
// Shelly relays, plugs, dimmers and bulbs. Gen 1 uses /relay/0 and /light/0,
// Gen 2+ uses the /rpc API. Both answer GET /shelly without a password.

const net = require('../core/net');
const { hexToRgb, rgbToHex, clamp } = require('../core/color');

function url(dev, path) { return 'http://' + dev.ip + (dev.port && dev.port !== 80 ? ':' + dev.port : '') + path; }
function opts(dev) { return dev.config.password ? { auth: 'admin:' + dev.config.password } : {}; }

async function probe(ip, port) {
  const host = 'http://' + ip + (port && port !== 80 ? ':' + port : '');
  const s = await net.getJson(host + '/shelly', { timeout: 1500 });
  if (!s || !s.mac || !(s.type || s.model || s.gen)) return null;
  const gen = s.gen || 1;
  const model = s.model || s.type || '';
  const dev = {
    id: 'shelly-' + s.mac.toLowerCase().replace(/:/g, ''), adapter: 'shelly', ip, port,
    name: s.name || ('Shelly ' + model), info: { model, mac: s.mac, gen, firmware: s.fw || s.ver },
    config: { gen }, needs: (s.auth || s.auth_en) ? 'credentials' : null,
  };
  if (!dev.needs) await fill(dev);
  else { dev.kind = 'plug'; dev.caps = ['onoff']; }
  return dev;
}

// Work out what the device has (relay / light / RGB) and its current state.
async function fill(dev) {
  if (dev.config.gen >= 2) {
    const st = await net.getJson(url(dev, '/rpc/Shelly.GetStatus'), opts(dev));
    if (st['light:0']) {
      dev.kind = 'light'; dev.caps = ['onoff', 'brightness']; dev.config.comp = 'Light';
      dev.state = { on: st['light:0'].output, brightness: st['light:0'].brightness };
    } else if (st['rgb:0']) {
      const c = st['rgb:0'];
      dev.kind = 'light'; dev.caps = ['onoff', 'brightness', 'color']; dev.config.comp = 'RGB';
      dev.state = { on: c.output, brightness: c.brightness, color: c.rgb ? rgbToHex(c.rgb[0], c.rgb[1], c.rgb[2]) : undefined };
    } else if (st['switch:0']) {
      dev.kind = 'plug'; dev.caps = ['onoff']; dev.config.comp = 'Switch';
      dev.state = { on: st['switch:0'].output };
      if (st['switch:0'].apower !== undefined) dev.state.power = st['switch:0'].apower;
    } else {
      dev.kind = 'unknown'; dev.caps = [];
    }
    if (!dev.name || /^Shelly /.test(dev.name)) {
      const cfg = await net.getJson(url(dev, '/rpc/Sys.GetConfig'), opts(dev)).catch(() => null);
      if (cfg && cfg.device && cfg.device.name) dev.name = cfg.device.name;
    }
    return;
  }
  const st = await net.getJson(url(dev, '/status'), opts(dev));
  if (st.lights && st.lights.length) {
    const l = st.lights[0];
    const color = l.mode === 'color';
    dev.kind = 'light'; dev.caps = color ? ['onoff', 'brightness', 'color'] : ['onoff', 'brightness'];
    dev.config.comp = 'light';
    dev.state = { on: l.ison, brightness: color ? l.gain : l.brightness };
    if (color && l.red !== undefined) dev.state.color = rgbToHex(l.red, l.green, l.blue);
  } else if (st.relays && st.relays.length) {
    dev.kind = 'plug'; dev.caps = ['onoff']; dev.config.comp = 'relay';
    dev.state = { on: st.relays[0].ison };
    if (st.meters && st.meters[0]) dev.state.power = st.meters[0].power;
  } else {
    dev.kind = 'unknown'; dev.caps = [];
  }
  const settings = await net.getJson(url(dev, '/settings'), opts(dev)).catch(() => null);
  if (settings && settings.name && (!dev.name || /^Shelly /.test(dev.name))) dev.name = settings.name;
}

module.exports = {
  name: 'shelly',
  label: 'Shelly',
  fields: [{ key: 'password', label: 'Shelly password', type: 'password' }],
  probePorts: [80],
  probe,

  async refresh(dev) {
    const copy = { ip: dev.ip, port: dev.port, config: Object.assign({}, dev.config), name: dev.name };
    await fill(copy);
    dev.state = Object.assign({}, dev.state, copy.state);
    dev.config.comp = copy.config.comp;
  },

  async action(dev, action, value) {
    if (action === 'credentials') {
      if (dev.config.gen >= 2) {
        throw new Error('Password-protected Gen 2 Shelly devices are not supported yet. Turn off the password in the Shelly app, then scan again.');
      }
      dev.config.password = value && value.password;
      await fill(dev); // throws if the password is wrong
      dev.needs = null;
      return { skipRefresh: true };
    }
    const comp = dev.config.comp;
    if (dev.config.gen >= 2) {
      const q = ['id=0'];
      if (action === 'power') q.push('on=' + (value ? 'true' : 'false'));
      else if (action === 'brightness') q.push('on=true', 'brightness=' + (clamp(value, 1, 100) | 0));
      else if (action === 'color') { const c = hexToRgb(value); q.push('on=true', 'rgb=' + encodeURIComponent(JSON.stringify([c.r, c.g, c.b]))); }
      else throw new Error('Unknown action ' + action);
      await net.getJson(url(dev, '/rpc/' + comp + '.Set?' + q.join('&')), opts(dev));
      return;
    }
    let path;
    if (action === 'power') path = '/' + comp + '/0?turn=' + (value ? 'on' : 'off');
    else if (action === 'brightness') path = '/light/0?turn=on&' + (dev.caps.includes('color') ? 'gain=' : 'brightness=') + (clamp(value, 1, 100) | 0);
    else if (action === 'color') { const c = hexToRgb(value); path = '/light/0?turn=on&red=' + c.r + '&green=' + c.g + '&blue=' + c.b; }
    else throw new Error('Unknown action ' + action);
    await net.getJson(url(dev, path), opts(dev));
  },
};
