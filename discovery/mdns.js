'use strict';
// mDNS / Bonjour: asks for services like _googlecast._tcp. We send from a normal port, so
// devices answer us directly (no need for Android's multicast lock).

const dgram = require('dgram');
const packet = require('dns-packet');
const net = require('../core/net');

function txtToObj(data) {
  const o = {};
  for (const b of [].concat(data || [])) {
    const s = Buffer.isBuffer(b) ? b.toString() : String(b);
    const i = s.indexOf('=');
    if (i > 0) o[s.slice(0, i).toLowerCase()] = s.slice(i + 1);
  }
  return o;
}

function query(services, wait = 2500) {
  return new Promise((resolve) => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const records = [];
    s.on('message', (msg) => {
      try {
        const p = packet.decode(msg);
        for (const r of [].concat(p.answers || [], p.additionals || [])) records.push(r);
      } catch (e) { /* malformed */ }
    });
    s.on('error', () => resolve([]));
    s.bind(0, () => {
      const q = packet.encode({ type: 'query', id: 0, questions: services.map((name) => ({ type: 'PTR', name, class: 'IN' })) });
      const target = net.multicastTarget('224.0.0.251');
      const port = Number(process.env.HUB_MDNS_PORT || 5353);
      s.send(q, port, target);
      setTimeout(() => s.send(q, port, target), 700); // second try; UDP can drop packets
      setTimeout(() => {
        try { s.close(); } catch (e) {}
        resolve(assemble(records, services));
      }, wait);
    });
  });
}

// Turn loose PTR/SRV/TXT/A records into { service, instance, name, ip, port, txt }.
function assemble(records, services) {
  const ptr = [], srv = {}, txt = {}, a = {};
  for (const r of records) {
    if (r.type === 'PTR' && services.includes(r.name)) ptr.push({ service: r.name, instance: r.data });
    else if (r.type === 'SRV') srv[r.name] = r.data;
    else if (r.type === 'TXT') txt[r.name] = txtToObj(r.data);
    else if (r.type === 'A') a[r.name] = r.data;
  }
  const seen = new Set();
  const out = [];
  for (const p of ptr) {
    if (seen.has(p.instance)) continue;
    seen.add(p.instance);
    const s = srv[p.instance];
    const ip = s && a[s.target];
    if (!ip) continue;
    out.push({
      service: p.service, instance: p.instance, ip, port: s.port, txt: txt[p.instance] || {},
      name: p.instance.replace('.' + p.service, '').replace(/\\(.)/g, '$1'),
    });
  }
  return out;
}

module.exports = { query, _test: { assemble } };
