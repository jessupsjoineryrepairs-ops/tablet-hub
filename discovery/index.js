'use strict';
// Runs every way of finding devices at once, then works out what each one is.

const net = require('../core/net');
const ssdp = require('./ssdp');
const mdns = require('./mdns');
const onvif = require('./onvif');

// Ports we knock on during the subnet sweep, and what an open port suggests.
const SWEEP_PORTS = [80, 554, 1400, 2020, 6668, 8001, 8008, 8060, 9999, 16021, 55443, 3000, 3001, 7000, 1883, 5555];
const PORT_HINT = {
  554: 'Camera (RTSP)', 2020: 'Camera (ONVIF)', 16021: 'Nanoleaf', 1400: 'Sonos', 6668: 'Smart Life / Tuya device', 8001: 'Samsung TV', 8008: 'Google Cast',
  8060: 'Roku', 9999: 'TP-Link Kasa', 55443: 'Yeelight', 3000: 'LG TV', 3001: 'LG TV', 7000: 'AirPlay device', 1883: 'MQTT device', 5555: 'Fire TV / Android TV (ADB)',
};
// Brands that only work through their own cloud: say so instead of leaving people guessing.
const CLOUD_ONLY = [
  [/\bring\b/i, 'Ring devices only work through the Ring app (cloud).'],
  [/\bnest\b|google home/i, 'Nest cameras, doorbells and thermostats only work through Google\'s cloud.'],
  [/tuya|smart ?life|6668/i, 'Smart Life / Tuya devices are normally cloud-only. Local control needs a device key from Tuya\'s developer site.'],
  [/tapo/i, 'Tapo plugs and bulbs use TP-Link\'s cloud login. Tapo cameras can be added with a camera account.'],
  [/arlo|blink|netgear/i, 'Arlo and Blink cameras only work through their own apps and cloud, so they can\'t be shown or controlled here.'],
  [/eero/i, 'This is part of your eero Wi-Fi system.'],
  [/\becho\b|amazon|alexa|amzn/i, 'Amazon Echo speakers can\'t be controlled locally.'],
  [/apple tv|airplay|homepod/i, 'Apple devices can\'t be controlled from Android without pairing via AirPlay (not supported yet).'],
];
const MDNS_SERVICES = ['_googlecast._tcp.local', '_nanoleafapi._tcp.local', '_hue._tcp.local', '_shelly._tcp.local', '_wled._tcp.local', '_sonos._tcp.local',
  '_hap._tcp.local', '_http._tcp.local', '_airplay._tcp.local', '_spotify-connect._tcp.local', '_amzn-wplay._tcp.local', '_ipp._tcp.local'];

async function sweep(subnet, onProgress) {
  const hosts = [];
  for (let i = 1; i < 255; i++) hosts.push(subnet + '.' + i);
  const open = new Map(); // ip -> [ports]
  let done = 0;
  await net.pool(hosts, 32, async (ip) => {
    const results = await Promise.all(SWEEP_PORTS.map((p) => net.tcpOpen(ip, p, 700).then((ok) => (ok ? p : null))));
    const ports = results.filter(Boolean);
    if (ports.length) open.set(ip, ports);
    done++;
    if (onProgress && done % 16 === 0) onProgress(Math.round((done / hosts.length) * 100));
  });
  return open;
}

async function scan(adapters, settings, log = () => {}) {
  const started = Date.now();
  const localIp = await net.localIp();
  const subnet = (settings.subnet || '').trim() || (localIp ? localIp.split('.').slice(0, 3).join('.') : null);
  log({ phase: 'start', localIp, subnet });
  if (!subnet) throw new Error('Not connected to Wi-Fi? Could not work out this tablet\'s network address.');
  const ctx = { localIp, subnet };
  const list = Object.values(adapters);

  // 1. Everything in parallel: brand broadcasts, SSDP, mDNS, ONVIF, and the port sweep.
  const [brandResults, ssdpRes, mdnsRes, onvifRes, openPorts] = await Promise.all([
    Promise.all(list.filter((a) => a.discover).map((a) => a.discover(ctx).catch((e) => { log({ phase: 'warn', msg: a.name + ': ' + e.message }); return []; }))),
    ssdp.search().catch(() => []),
    mdns.query(MDNS_SERVICES).catch(() => []),
    onvif.search().catch(() => []),
    sweep(subnet, (pct) => log({ phase: 'sweep', pct })),
  ]);

  const found = [].concat(...brandResults);
  const claimed = new Set(found.map((d) => d.ip));
  log({ phase: 'identify', brand: found.length, ssdp: ssdpRes.length, mdns: mdnsRes.length, hosts: openPorts.size });

  // 2. mDNS services that an adapter understands directly (e.g. Google Cast).
  for (const svc of mdnsRes) {
    const a = list.find((x) => x.mdnsServices && x.mdnsServices.includes(svc.service));
    if (a && !claimed.has(svc.ip)) {
      const d = a.fromMdns(svc);
      if (d) { found.push(d); claimed.add(svc.ip); }
    }
  }

  // 3. Hints per IP from SSDP / mDNS / ONVIF, and extra ports to try.
  const hints = new Map();
  const hint = (ip) => { if (!hints.has(ip)) hints.set(ip, { names: [], services: [], ports: new Set(openPorts.get(ip) || []) }); return hints.get(ip); };
  for (const s of ssdpRes) {
    const h = hint(s.ip);
    if (s.name) h.names.push(s.name);
    if (s.manufacturer) h.manufacturer = s.manufacturer;
    if (s.model) h.model = s.model;
    h.server = s.server;
    h.st = (h.st || []).concat(s.st || []);
    if (s.nlId) h.nlId = s.nlId;
    if (s.nlName) h.names.push(s.nlName);
    if (s.hue || /Hue/i.test(s.model || '')) h.ports.add(80);
    if (s.port) h.ports.add(s.port);
  }
  for (const s of mdnsRes) {
    const h = hint(s.ip);
    h.names.push(s.txt.fn || s.name);
    h.services.push(s.service.replace('.local', ''));
    h.ports.add(s.port);
  }
  for (const c of onvifRes) { const h = hint(c.ip); h.camera = c; h.ports.add(554); }
  for (const ip of openPorts.keys()) hint(ip);

  // 4. Ask each adapter that cares about an open port "is this yours?".
  const probers = list.filter((a) => a.probe && a.probePorts);
  await net.pool(Array.from(hints.keys()).filter((ip) => !claimed.has(ip) && ip !== localIp), 12, async (ip) => {
    const h = hints.get(ip);
    for (const a of probers) {
      const port = a.probePorts.find((p) => h.ports.has(p));
      if (!port) continue;
      try {
        const d = await a.probe(ip, port, h.camera || { name: h.names[0], model: h.model, st: h.st || [], nlId: h.nlId });
        if (d) { found.push(d); claimed.add(ip); return; }
      } catch (e) { /* not this brand */ }
    }
  });

  // 5. Whatever is left: show it as an "other device" so people can see what's on their network.
  for (const [ip, h] of hints) {
    if (claimed.has(ip) || ip === localIp) continue;
    const ports = Array.from(h.ports).sort((a, b) => a - b);
    const portHints = ports.map((p) => PORT_HINT[p]).filter(Boolean);
    const name = h.names.find(Boolean) || [h.manufacturer, h.model].filter(Boolean).join(' ') || portHints[0] || 'Device at ' + ip;
    const text = [name, h.manufacturer, h.model, h.server, portHints.join(' '), h.services.join(' '), ports.join(' ')].join(' ');
    const note = (CLOUD_ONLY.find(([re]) => re.test(text)) || [])[1] || null;
    found.push({
      id: 'unknown-' + ip, adapter: 'unknown', kind: 'unknown', ip, name, caps: [],
      info: { manufacturer: h.manufacturer, model: h.model, ports, services: h.services, guess: portHints.join(', ') || null, note },
    });
  }

  log({ phase: 'done', count: found.length, seconds: Math.round((Date.now() - started) / 1000) });
  return found;
}

module.exports = { scan, SWEEP_PORTS };
