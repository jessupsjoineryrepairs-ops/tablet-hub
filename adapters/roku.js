'use strict';
// Roku players and Roku TVs (incl. TCL/Hisense Roku TVs): External Control Protocol on port 8060.

const net = require('../core/net');

const KEYS = ['Power', 'VolumeUp', 'VolumeDown', 'VolumeMute', 'Home', 'Back', 'Up', 'Down', 'Left', 'Right', 'Select', 'Play'];
function tag(xml, name) { const m = new RegExp('<' + name + '>([^<]*)</' + name + '>').exec(xml); return m ? m[1] : null; }

module.exports = {
  name: 'roku',
  label: 'Roku',
  probePorts: [8060],

  async probe(ip, port) {
    const r = await net.request('GET', 'http://' + ip + ':' + (port || 8060) + '/query/device-info', { timeout: 1500 });
    if (r.status !== 200 || !/<device-info>/.test(r.body)) return null;
    const isTv = tag(r.body, 'is-tv') === 'true';
    return {
      id: 'roku-' + (tag(r.body, 'serial-number') || ip).toLowerCase(), adapter: 'roku', kind: 'tv', ip, port: port || 8060,
      name: tag(r.body, 'user-device-name') || tag(r.body, 'friendly-device-name') || 'Roku',
      caps: isTv ? ['onoff', 'remote'] : ['remote'],
      info: { model: tag(r.body, 'model-name'), keys: KEYS.map((k) => k) },
      state: { on: tag(r.body, 'power-mode') === 'PowerOn' },
    };
  },

  async refresh(dev) {
    const r = await net.request('GET', 'http://' + dev.ip + ':8060/query/device-info');
    dev.state = Object.assign({}, dev.state, { on: tag(r.body, 'power-mode') === 'PowerOn' });
  },

  async action(dev, action, value) {
    let key;
    if (action === 'power') key = value ? 'PowerOn' : 'PowerOff';
    else if (action === 'key' && KEYS.includes(value)) key = value;
    else throw new Error('Unknown action ' + action);
    await net.request('POST', 'http://' + dev.ip + ':8060/keypress/' + key, { body: '' });
  },
};
