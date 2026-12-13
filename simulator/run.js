'use strict';
// Fake smart devices that speak the real protocols, on loopback addresses (127.0.0.x).
// Lets the hub be tested without a real home network:
//   sudo node simulator/run.js        (needs root to use port 80)
//   HUB_DISCOVERY_TARGET=127.0.0.1 HUB_LOCAL_IP=127.0.0.1 node server.js

const http = require('http');
const dgram = require('dgram');
const netCore = require('net');
const { WebSocketServer } = require('ws');
const kasa = require('../adapters/kasa')._test;

const RELAY = '127.0.0.1';
const devices = {};
const servers = [];

function httpDevice(ip, port, handler) {
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let json = null;
      try { json = body ? JSON.parse(body) : null; } catch (e) {}
      const reply = (status, obj, type) => {
        res.writeHead(status, { 'Content-Type': type || 'application/json' });
        res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj));
      };
      try { handler(req, reply, json, body); } catch (e) { reply(500, { error: e.message }); }
    });
  });
  s.listen(port, ip);
  servers.push(s);
  return s;
}

function udpSocket(ip, port, onMsg) {
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  s.on('message', (m, r) => onMsg(m, r, s));
  s.bind(port, ip);
  servers.push(s);
  return s;
}

// A "broadcast" listener on 127.0.0.1 hands each packet to every fake device of that protocol.
const relays = {};
function relay(port, deviceHandler) {
  if (!relays[port]) {
    relays[port] = [];
    udpSocket(RELAY, port, (m, r) => relays[port].forEach((h) => h(m, r)));
  }
  relays[port].push(deviceHandler);
}

// ---------- Twinkly ----------
function twinkly(ip, name, mac) {
  const st = devices[ip] = { type: 'twinkly', mode: 'movie', brightness: 80, color: [255, 0, 0], movie: 1, effect: 0, token: null };
  const auth = (req) => req.headers['x-auth-token'] && req.headers['x-auth-token'] === st.token;
  httpDevice(ip, 80, (req, reply, json) => {
    const p = req.url;
    if (p === '/xled/v1/gestalt') return reply(200, { product_name: 'Twinkly', device_name: name, mac, number_of_led: 250, fw_family: 'G', product_code: 'TWS250STP', code: 1000 });
    if (p === '/xled/v1/login') { st.token = 'tok' + Math.random().toString(36).slice(2); return reply(200, { authentication_token: st.token, authentication_token_expires_in: 14400, 'challenge-response': 'abc', code: 1000 }); }
    if (!auth(req)) return reply(401, 'Invalid Token', 'text/plain');
    if (p === '/xled/v1/verify') return reply(200, { code: 1000 });
    if (p === '/xled/v1/led/mode') { if (req.method === 'POST') { st.mode = json.mode; return reply(200, { code: 1000 }); } return reply(200, { mode: st.mode, code: 1000 }); }
    if (p === '/xled/v1/led/out/brightness') { if (req.method === 'POST') { st.brightness = json.value; return reply(200, { code: 1000 }); } return reply(200, { mode: 'enabled', value: st.brightness, code: 1000 }); }
    if (p === '/xled/v1/led/color') { if (req.method === 'POST') { st.color = [json.red, json.green, json.blue]; return reply(200, { code: 1000 }); } return reply(200, { red: st.color[0], green: st.color[1], blue: st.color[2], code: 1000 }); }
    if (p === '/xled/v1/movies') return reply(200, { movies: [{ id: 0, name: 'Candy cane' }, { id: 1, name: 'Snowfall' }], code: 1000 });
    if (p === '/xled/v1/movies/current') { if (req.method === 'POST') { st.movie = json.id; return reply(200, { code: 1000 }); } return reply(200, { id: st.movie, code: 1000 }); }
    if (p === '/xled/v1/led/effects') return reply(200, { effects_number: 5, unique_ids: [], code: 1000 });
    if (p === '/xled/v1/led/effects/current') { if (req.method === 'POST') { st.effect = json.effect_id; return reply(200, { code: 1000 }); } return reply(200, { effect_id: st.effect, code: 1000 }); }
    reply(404, { code: 1102 });
  });
  const sock = udpSocket(ip, 5555, () => {});
  relay(5555, (m, r) => {
    if (m.toString('latin1', 1) !== 'discover') return;
    const ipBytes = ip.split('.').map(Number).reverse();
    sock.send(Buffer.concat([Buffer.from(ipBytes), Buffer.from('OK' + name + '\0')]), r.port, r.address);
  });
}

// ---------- WiZ ----------
function wiz(ip, mac, moduleName) {
  const st = devices[ip] = { type: 'wiz', state: true, dimming: 60, r: 0, g: 0, b: 0, temp: 2700 };
  const handle = (m, r, sock) => {
    const req = JSON.parse(m.toString());
    let result = { success: true };
    if (req.method === 'getPilot') result = { mac, rssi: -50, state: st.state, sceneId: 0, dimming: st.dimming, ...(st.temp ? { temp: st.temp } : { r: st.r, g: st.g, b: st.b }) };
    if (req.method === 'getSystemConfig') result = { mac, moduleName, fwVersion: '1.28.0' };
    if (req.method === 'setPilot') {
      Object.assign(st, req.params);
      if (req.params.r !== undefined) st.temp = 0;
    }
    sock.send(JSON.stringify({ method: req.method, env: 'pro', result }), r.port, r.address);
  };
  const sock = udpSocket(ip, 38899, handle);
  relay(38899, (m, r) => handle(m, r, sock));
}

// ---------- Kasa ----------
function kasaDevice(ip, sysinfo) {
  const st = devices[ip] = { type: 'kasa', sysinfo };
  const handle = (obj) => {
    if (obj.system && obj.system.get_sysinfo) return { system: { get_sysinfo: st.sysinfo } };
    if (obj.system && obj.system.set_relay_state) {
      const v = obj.system.set_relay_state.state;
      if (obj.context) {
        for (const c of st.sysinfo.children) if (obj.context.child_ids.includes(c.id)) c.state = v;
      } else st.sysinfo.relay_state = v;
      return { system: { set_relay_state: { err_code: 0 } } };
    }
    return { err_code: -1 };
  };
  const sock = udpSocket(ip, 9999, () => {});
  relay(9999, (m, r) => sock.send(kasa.encrypt(JSON.stringify(handle(JSON.parse(kasa.decrypt(m))))), r.port, r.address));
  const tcp = netCore.createServer((c) => {
    let buf = Buffer.alloc(0);
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
        const out = kasa.encrypt(JSON.stringify(handle(JSON.parse(kasa.decrypt(buf.slice(4))))));
        const h = Buffer.alloc(4); h.writeUInt32BE(out.length);
        c.end(Buffer.concat([h, out]));
      }
    });
  });
  tcp.listen(9999, ip);
  servers.push(tcp);
}

// ---------- Shelly ----------
function shellyGen2(ip, mac, name) {
  const st = devices[ip] = { type: 'shelly2', output: false };
  httpDevice(ip, 80, (req, reply) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/shelly') return reply(200, { id: 'shellyplusplugs-' + mac, mac, model: 'SNPL-00112EU', gen: 2, ver: '1.0.0', auth_en: false });
    if (u.pathname === '/rpc/Shelly.GetStatus') return reply(200, { 'switch:0': { id: 0, output: st.output, apower: st.output ? 42.5 : 0 } });
    if (u.pathname === '/rpc/Sys.GetConfig') return reply(200, { device: { name } });
    if (u.pathname === '/rpc/Switch.Set') { st.output = u.searchParams.get('on') === 'true'; return reply(200, { was_on: !st.output }); }
    reply(404, {});
  });
}
function shellyGen1(ip, mac) {
  const st = devices[ip] = { type: 'shelly1', ison: true };
  httpDevice(ip, 80, (req, reply) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/shelly') return reply(200, { type: 'SHSW-1', mac, auth: false, fw: '20230913' });
    if (u.pathname === '/status') return reply(200, { relays: [{ ison: st.ison }] });
    if (u.pathname === '/settings') return reply(200, { name: 'Porch light' });
    if (u.pathname === '/relay/0') { st.ison = u.searchParams.get('turn') === 'on'; return reply(200, { ison: st.ison }); }
    reply(404, {});
  });
}

// ---------- Hue ----------
function hue(ip) {
  const st = devices[ip] = { type: 'hue', buttonPressed: false, username: null, lights: {
    1: { name: 'Sofa lamp', type: 'Extended color light', uniqueid: '00:17:88:01:00:aa:bb:01-0b', productname: 'Hue color lamp', state: { on: true, bri: 200, hue: 8000, sat: 140, colormode: 'hs', reachable: true } },
    2: { name: 'Hall', type: 'Dimmable light', uniqueid: '00:17:88:01:00:aa:bb:02-0b', productname: 'Hue white lamp', state: { on: false, bri: 100, reachable: true } },
  } };
  httpDevice(ip, 80, (req, reply, json) => {
    const p = req.url;
    if (p === '/api/config') return reply(200, { name: 'Philips hue', bridgeid: '001788FFFE0AABB0', modelid: 'BSB002', mac: '00:17:88:0a:ab:b0', swversion: '1960149030' });
    if (p === '/api' && req.method === 'POST') {
      if (!st.buttonPressed) return reply(200, [{ error: { type: 101, address: '', description: 'link button not pressed' } }]);
      st.username = 'simuser123';
      return reply(200, [{ success: { username: st.username } }]);
    }
    const m = /^\/api\/([^/]+)\/(lights|groups)(?:\/(\d+)\/state)?$/.exec(p);
    if (!m || m[1] !== st.username) return reply(200, [{ error: { type: 1, description: 'unauthorized user' } }]);
    if (m[2] === 'groups') return reply(200, { 1: { name: 'Living room', type: 'Room', lights: ['1'] } });
    if (!m[3]) return reply(200, st.lights);
    Object.assign(st.lights[m[3]].state, json, json.hue !== undefined ? { colormode: 'hs' } : {});
    reply(200, Object.keys(json).map((k) => ({ success: { ['/lights/' + m[3] + '/state/' + k]: json[k] } })));
  });
}

// ---------- Sonos ----------
function sonos(ip, room) {
  const st = devices[ip] = { type: 'sonos', playing: false, volume: 25 };
  const desc = '<?xml version="1.0"?><root><device><friendlyName>' + ip + ' - Sonos One</friendlyName><manufacturer>Sonos, Inc.</manufacturer><modelName>Sonos One</modelName><roomName>' + room + '</roomName><UDN>uuid:RINCON_SIM' + ip.split('.').pop() + '01400</UDN></device></root>';
  httpDevice(ip, 1400, (req, reply, json, body) => {
    if (req.url === '/xml/device_description.xml') return reply(200, desc, 'text/xml');
    const action = (req.headers.soapaction || '').replace(/"/g, '').split('#')[1];
    const wrap = (inner) => '<s:Envelope><s:Body><u:' + action + 'Response>' + inner + '</u:' + action + 'Response></s:Body></s:Envelope>';
    if (action === 'GetTransportInfo') return reply(200, wrap('<CurrentTransportState>' + (st.playing ? 'PLAYING' : 'PAUSED_PLAYBACK') + '</CurrentTransportState>'), 'text/xml');
    if (action === 'GetVolume') return reply(200, wrap('<CurrentVolume>' + st.volume + '</CurrentVolume>'), 'text/xml');
    if (action === 'GetPositionInfo') return reply(200, wrap('<TrackMetaData>&lt;dc:title&gt;Driving Home for Christmas&lt;/dc:title&gt;&lt;dc:creator&gt;Chris Rea&lt;/dc:creator&gt;</TrackMetaData>'), 'text/xml');
    if (action === 'Play') { st.playing = true; return reply(200, wrap(''), 'text/xml'); }
    if (action === 'Pause') { st.playing = false; return reply(200, wrap(''), 'text/xml'); }
    if (action === 'Next') return reply(200, wrap(''), 'text/xml');
    if (action === 'SetVolume') { st.volume = Number(/<DesiredVolume>(\d+)/.exec(body)[1]); return reply(200, wrap(''), 'text/xml'); }
    reply(500, '<errorCode>401</errorCode>', 'text/xml');
  });
  const sock = udpSocket(ip, 1900, () => {});
  relay(1900, (m, r) => {
    if (!/M-SEARCH/.test(m.toString())) return;
    sock.send('HTTP/1.1 200 OK\r\nLOCATION: http://' + ip + ':1400/xml/device_description.xml\r\nSERVER: Linux UPnP/1.0 Sonos/70.3\r\nST: urn:schemas-upnp-org:device:ZonePlayer:1\r\n\r\n', r.port, r.address);
  });
}

// ---------- WLED, Tasmota, Roku, Samsung TV, camera, "other" devices ----------
function wled(ip) {
  const st = devices[ip] = { type: 'wled', on: true, bri: 128, col: [255, 160, 0], fx: 0 };
  httpDevice(ip, 80, (req, reply, json) => {
    if (req.url === '/json/info') return reply(200, { ver: '0.14.0', name: 'Kitchen strip', mac: 'a4cf12aabbcc', leds: { count: 60 } });
    if (req.url === '/json/effects') return reply(200, ['Solid', 'Blink', 'Breathe', 'Rainbow']);
    if (req.url === '/json/state' && req.method === 'POST') {
      if ('on' in json) st.on = json.on;
      if ('bri' in json) st.bri = json.bri;
      if (json.seg && json.seg[0].col) st.col = json.seg[0].col[0];
      if (json.seg && json.seg[0].fx !== undefined) st.fx = json.seg[0].fx;
      return reply(200, { success: true });
    }
    if (req.url === '/json/state') return reply(200, { on: st.on, bri: st.bri, seg: [{ col: [st.col], fx: st.fx }] });
    reply(404, {});
  });
}
function tasmota(ip) {
  const st = devices[ip] = { type: 'tasmota', power: 'OFF' };
  httpDevice(ip, 80, (req, reply) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname !== '/cm') return reply(404, 'no', 'text/plain');
    const c = u.searchParams.get('cmnd');
    if (c === 'Status 0') return reply(200, { Status: { DeviceName: 'Fish tank', FriendlyName: ['Fish tank'] }, StatusNET: { Mac: '84:F3:EB:11:22:33' }, StatusFWR: { Version: '13.2.0', Hardware: 'ESP8266EX' }, StatusSTS: { POWER: st.power } });
    if (c === 'Status 11') return reply(200, { StatusSTS: { POWER: st.power } });
    const m = /^Power (On|Off)$/i.exec(c);
    if (m) { st.power = m[1].toUpperCase(); return reply(200, { POWER: st.power }); }
    reply(200, { Command: 'Unknown' });
  });
}
function roku(ip) {
  const st = devices[ip] = { type: 'roku', power: 'PowerOn', keys: [] };
  httpDevice(ip, 8060, (req, reply) => {
    if (req.url === '/query/device-info') return reply(200, '<device-info><serial-number>X00SIM</serial-number><user-device-name>Bedroom TV</user-device-name><model-name>TCL Roku TV</model-name><is-tv>true</is-tv><power-mode>' + st.power + '</power-mode></device-info>', 'text/xml');
    const m = /^\/keypress\/(\w+)/.exec(req.url);
    if (m) { st.keys.push(m[1]); if (m[1] === 'PowerOff') st.power = 'DisplayOff'; if (m[1] === 'PowerOn') st.power = 'PowerOn'; return reply(200, ''); }
    reply(404, '');
  });
}
function samsungTv(ip) {
  const st = devices[ip] = { type: 'samsungtv', keys: [] };
  const s = httpDevice(ip, 8001, (req, reply) => {
    if (req.url === '/api/v2/') return reply(200, { name: 'Samsung TV', type: 'Samsung SmartTV', device: { name: '[TV] Living Room', modelName: 'QE55Q60', PowerState: 'on', wifiMac: 'AA:BB:CC:DD:EE:01', TokenAuthSupport: 'false', type: 'Samsung SmartTV' } });
    reply(404, {});
  });
  const wss = new WebSocketServer({ server: s });
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ event: 'ms.channel.connect', data: { token: '12345678' } }));
    ws.on('message', (m) => { st.keys.push(JSON.parse(m.toString()).params.DataOfCmd); });
  });
}
function camera(ip) {
  devices[ip] = { type: 'camera' };
  // A tiny valid JPEG, padded so it's "big enough" to count as a picture.
  const jpeg = Buffer.concat([Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64'), Buffer.alloc(2000)]);
  httpDevice(ip, 80, (req, reply) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/cgi-bin/api.cgi' && u.searchParams.get('cmd') === 'Snap') {
      if (u.searchParams.get('password') !== 'secret') return reply(401, 'no', 'text/plain');
      return reply(200, jpeg, 'image/jpeg');
    }
    reply(404, '', 'text/html');
  });
  const rtsp = netCore.createServer((c) => c.end());
  rtsp.listen(554, ip);
  servers.push(rtsp);
}
function plainTcp(ip, port, name) {
  devices[ip] = { type: name };
  const s = netCore.createServer((c) => c.end());
  s.listen(port, ip);
  servers.push(s);
}

function start() {
  twinkly('127.0.0.10', 'Twinkly_Tree', '98:f4:ab:12:34:56');
  wiz('127.0.0.11', 'a8bb50aa0011', 'ESP01_SHRGB1C_31');
  wiz('127.0.0.12', 'a8bb50aa0012', 'ESP10_SOCKET_06');
  kasaDevice('127.0.0.13', { alias: 'Kettle', model: 'HS100(UK)', mac: '50:C7:BF:00:00:13', relay_state: 0, deviceId: 'K13' });
  kasaDevice('127.0.0.14', { alias: 'TV strip', model: 'HS300(UK)', mac: '50:C7:BF:00:00:14', deviceId: '8006AAAA', children: [{ id: '8006AAAA00', alias: 'Xbox', state: 1 }, { id: '8006AAAA01', alias: 'Soundbar', state: 0 }] });
  shellyGen2('127.0.0.15', 'C8F09E000015', 'Heater');
  shellyGen1('127.0.0.16', 'E8DB84000016');
  hue('127.0.0.17');
  sonos('127.0.0.18', 'Kitchen');
  wled('127.0.0.19');
  tasmota('127.0.0.20');
  roku('127.0.0.21');
  plainTcp('127.0.0.22', 80, 'router');
  plainTcp('127.0.0.23', 6668, 'tuya');
  samsungTv('127.0.0.24');
  camera('127.0.0.25');
  return { devices, close: () => servers.forEach((s) => { try { s.close(); } catch (e) {} }) };
}

module.exports = { start, devices };

if (require.main === module) {
  start();
  console.log('Simulated devices running on 127.0.0.10 – 127.0.0.25.');
  console.log('Run the hub with: HUB_DISCOVERY_TARGET=127.0.0.1 HUB_LOCAL_IP=127.0.0.1 node server.js');
}
