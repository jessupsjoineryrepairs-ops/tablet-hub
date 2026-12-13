'use strict';
// ONVIF WS-Discovery: finds IP cameras on 239.255.255.250:3702.

const crypto = require('crypto');
const net = require('../core/net');

function probeXml() {
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">'
    + '<e:Header><w:MessageID>uuid:' + crypto.randomUUID() + '</w:MessageID><w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>'
    + '<w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header>'
    + '<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>';
}

async function search(wait = 2500) {
  const replies = await net.udpCollect({ targets: [net.multicastTarget('239.255.255.250')], port: Number(process.env.HUB_ONVIF_PORT || 3702), payload: Buffer.from(probeXml()), wait, broadcast: false });
  const out = new Map();
  for (const r of replies) {
    const xml = r.msg.toString();
    if (!/ProbeMatch/.test(xml)) continue;
    const scopes = (/<[^>]*Scopes>([^<]*)</.exec(xml) || [])[1] || '';
    const pick = (k) => { const m = new RegExp('onvif://www.onvif.org/' + k + '/([^\\s]+)').exec(scopes); return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null; };
    out.set(r.address, { ip: r.address, name: pick('name'), model: pick('hardware') });
  }
  return Array.from(out.values());
}

module.exports = { search };
