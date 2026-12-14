'use strict';
// UPnP / SSDP: asks "who's there?" on 239.255.255.250:1900. TVs, speakers, Hue bridges,
// routers, game consoles and media servers answer. We read their description XML for a name.

const net = require('../core/net');

function headers(text) {
  const h = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return h;
}
function tag(xml, name) { const m = new RegExp('<' + name + '>([^<]*)</' + name + '>', 'i').exec(xml); return m ? m[1].trim() : null; }

async function search(wait = 2500) {
  const out = new Map(); // ip -> { server, locations:Set, st:Set }
  // Nanoleaf only answers searches for its own types, which also tell us the model.
  const sts = ['ssdp:all', 'upnp:rootdevice', 'nanoleaf_aurora:light', 'nanoleaf:nl29', 'nanoleaf:nl42', 'nanoleaf:nl52', 'nanoleaf:nl59'];
  const replies = [];
  for (const st of sts) {
    const msg = 'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ' + st + '\r\n\r\n';
    replies.push(net.udpCollect({ targets: [net.multicastTarget('239.255.255.250')], port: Number(process.env.HUB_SSDP_PORT || 1900), payload: Buffer.from(msg), wait, broadcast: false }));
  }
  for (const r of [].concat(...(await Promise.all(replies)))) {
    const h = headers(r.msg.toString());
    const e = out.get(r.address) || { ip: r.address, server: h.server, locations: new Set(), st: new Set(), hue: false };
    if (h.location) e.locations.add(h.location);
    if (h.st) e.st.add(h.st);
    if (h['hue-bridgeid']) e.hue = true;
    if (h['nl-devicename']) e.nlName = h['nl-devicename'];
    if (h['nl-deviceid']) e.nlId = h['nl-deviceid'];
    out.set(r.address, e);
  }
  // Read one description per device for a friendly name.
  await net.pool(Array.from(out.values()), 8, async (e) => {
    for (const loc of e.locations) {
      try {
        const r = await net.request('GET', loc, { timeout: 2000 });
        if (r.status !== 200) continue;
        e.name = tag(r.body, 'friendlyName');
        e.manufacturer = tag(r.body, 'manufacturer');
        e.model = tag(r.body, 'modelName');
        const u = new URL(loc);
        e.port = Number(u.port || 80);
        if (e.name) break;
      } catch (err) { /* ignore */ }
    }
  });
  return Array.from(out.values()).map((e) => Object.assign({}, e, { locations: Array.from(e.locations), st: Array.from(e.st) }));
}

module.exports = { search };
