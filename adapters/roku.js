'use strict';
// Roku players and Roku TVs (incl. TCL/Hisense Roku TVs): External Control Protocol on port 8060.

const net = require('../core/net');
const { APPS } = require('../core/apps');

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
      caps: isTv ? ['onoff', 'remote', 'apps'] : ['remote', 'apps'],
      info: { model: tag(r.body, 'model-name'), keys: KEYS.map((k) => k), apps: Object.keys(APPS).filter((k) => APPS[k].roku) },
      state: { on: tag(r.body, 'power-mode') === 'PowerOn' },
    };
  },

  async refresh(dev) {
    const r = await net.request('GET', 'http://' + dev.ip + ':8060/query/device-info');
    dev.state = Object.assign({}, dev.state, { on: tag(r.body, 'power-mode') === 'PowerOn' });
  },

  async action(dev, action, value) {
    if (action === 'app') { // open a streaming app on the Roku
      const a = APPS[value];
      if (!a || !a.roku) throw new Error('That app isn\'t available on this TV');
      await net.request('POST', 'http://' + dev.ip + ':8060/launch/' + a.roku, { body: '' });
      return;
    }
    let key;
    if (action === 'power') key = value ? 'PowerOn' : 'PowerOff';
    else if (action === 'key' && KEYS.includes(value)) key = value;
    else throw new Error('Unknown action ' + action);
    await net.request('POST', 'http://' + dev.ip + ':8060/keypress/' + key, { body: '' });
  },
};
