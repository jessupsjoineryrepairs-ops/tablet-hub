'use strict';
// Sonos speakers: UPnP/SOAP on port 1400.

const net = require('../core/net');
const { clamp } = require('../core/color');

function tag(xml, name) {
  const m = new RegExp('<(?:[a-z]+:)?' + name + '>([\\s\\S]*?)</(?:[a-z]+:)?' + name + '>', 'i').exec(xml);
  return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"') : null;
}

async function soap(dev, service, action, args) {
  const path = service === 'AVTransport' ? '/MediaRenderer/AVTransport/Control' : '/MediaRenderer/RenderingControl/Control';
  const urn = 'urn:schemas-upnp-org:service:' + service + ':1';
  const inner = Object.keys(args).map((k) => '<' + k + '>' + args[k] + '</' + k + '>').join('');
  const body = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
    + '<u:' + action + ' xmlns:u="' + urn + '">' + inner + '</u:' + action + '></s:Body></s:Envelope>';
  const r = await net.request('POST', 'http://' + dev.ip + ':' + (dev.port || 1400) + path, {
    body, headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: '"' + urn + '#' + action + '"' },
  });
  if (r.status !== 200) {
    const code = tag(r.body, 'errorCode');
    if (code === '701' || code === '800') throw new Error('This speaker is grouped: control the main speaker of the group.');
    throw new Error('Sonos error ' + (code || r.status));
  }
  return r.body;
}

module.exports = {
  name: 'sonos',
  label: 'Sonos',
  probePorts: [1400],

  async probe(ip, port) {
    const r = await net.request('GET', 'http://' + ip + ':' + (port || 1400) + '/xml/device_description.xml', { timeout: 1500 });
    if (r.status !== 200 || !/Sonos/i.test(r.body)) return null;
    const udn = (tag(r.body, 'UDN') || ip).replace(/^uuid:/, '');
    return {
      id: 'sonos-' + udn.toLowerCase(), adapter: 'sonos', kind: 'speaker', ip, port: port || 1400,
      name: tag(r.body, 'roomName') || tag(r.body, 'friendlyName') || 'Sonos',
      caps: ['playpause', 'volume', 'next'], info: { model: tag(r.body, 'modelName') },
    };
  },

  async refresh(dev) {
    const t = await soap(dev, 'AVTransport', 'GetTransportInfo', { InstanceID: 0 });
    const v = await soap(dev, 'RenderingControl', 'GetVolume', { InstanceID: 0, Channel: 'Master' });
    const pos = await soap(dev, 'AVTransport', 'GetPositionInfo', { InstanceID: 0 }).catch(() => '');
    const meta = tag(pos, 'TrackMetaData') || '';
    const title = tag(meta, 'title');
    const artist = tag(meta, 'creator');
    const playing = tag(t, 'CurrentTransportState') === 'PLAYING';
    dev.state = Object.assign({}, dev.state, {
      playing, on: playing, volume: Number(tag(v, 'CurrentVolume')),
      nowPlaying: title && !/^x-sonos/.test(title) ? (artist ? artist + ' – ' : '') + title : null,
    });
  },

  async action(dev, action, value) {
    if (action === 'play' || (action === 'power' && value)) return void await soap(dev, 'AVTransport', 'Play', { InstanceID: 0, Speed: 1 });
    if (action === 'pause' || (action === 'power' && !value)) return void await soap(dev, 'AVTransport', 'Pause', { InstanceID: 0 });
    if (action === 'next') return void await soap(dev, 'AVTransport', 'Next', { InstanceID: 0 });
    if (action === 'volume') return void await soap(dev, 'RenderingControl', 'SetVolume', { InstanceID: 0, Channel: 'Master', DesiredVolume: clamp(value, 0, 100) | 0 });
    throw new Error('Unknown action ' + action);
  },
};
