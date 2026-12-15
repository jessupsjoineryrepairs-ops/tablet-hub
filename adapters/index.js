'use strict';
// Order matters for the port-80 probe: more specific brands first.
const list = [
  require('./twinkly'),
  require('./wiz'),
  require('./tapo'),
  require('./kasa'),
  require('./nanoleaf'),
  require('./govee'),
  require('./lifx'),
  require('./yeelight'),
  require('./hue'),
  require('./shelly'),
  require('./wled'),
  require('./tasmota'),
  require('./sonos'),
  require('./chromecast'),
  require('./samsungtv'),
  require('./lgtv'),
  require('./firetv'),
  require('./roku'),
  require('./camera'),
  require('./arlo'),
  require('./eero'),
  require('./sensibo'),
  require('./dyson'),
  require('./tuya'),
  { name: 'unknown', label: 'Other device' },
];

const adapters = {};
for (const a of list) adapters[a.name] = a;
module.exports = adapters;
