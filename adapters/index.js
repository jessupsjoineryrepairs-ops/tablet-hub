'use strict';
// Order matters for the port-80 probe: more specific brands first.
const list = [
  require('./twinkly'),
  require('./wiz'),
  require('./kasa'),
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
  require('./roku'),
  require('./camera'),
  { name: 'unknown', label: 'Other device' },
];

const adapters = {};
for (const a of list) adapters[a.name] = a;
module.exports = adapters;
