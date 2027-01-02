'use strict';
// Fake smart devices that speak the real protocols, on loopback addresses (127.0.0.x).
// Lets the hub be tested without a real home network:
//   sudo node simulator/run.js        (needs root to use port 80)
//   HUB_DISCOVERY_TARGET=127.0.0.1 HUB_LOCAL_IP=127.0.0.1 node server.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const dgram = require('dgram');
const netCore = require('net');
const { WebSocketServer, createWebSocketStream } = require('ws');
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

// ---------- Tapo (KLAP) ----------
const crypto = require('crypto');
const TAPO_EMAIL = 'test@example.com', TAPO_PASS = 'tapo-pass';
function tapo(ip, model, type, info) {
  const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
  const sha1 = (b) => crypto.createHash('sha1').update(b).digest();
  const auth = sha256(Buffer.concat([sha1(Buffer.from(TAPO_EMAIL)), sha1(Buffer.from(TAPO_PASS))]));
  const st = devices[ip] = { type: 'tapo', info: Object.assign({ device_on: false, model, nickname: Buffer.from(info.name).toString('base64'), fw_ver: '1.3.0' }, info.extra) };
  const sessions = {};
  const raw = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const cookie = (req.headers.cookie || '').replace('TP_SESSIONID=', '');
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/app/handshake1') {
        const remote = crypto.randomBytes(16), id = crypto.randomBytes(8).toString('hex');
        sessions[id] = { local: body, remote, ok: false };
        res.writeHead(200, { 'Set-Cookie': 'TP_SESSIONID=' + id + ';TIMEOUT=86400' });
        return res.end(Buffer.concat([remote, sha256(Buffer.concat([body, remote, auth]))]));
      }
      const s = sessions[cookie];
      if (!s) { res.writeHead(403); return res.end(); }
      if (u.pathname === '/app/handshake2') {
        s.ok = sha256(Buffer.concat([s.remote, s.local, auth])).equals(body);
        res.writeHead(s.ok ? 200 : 403); return res.end();
      }
      if (u.pathname === '/app/request' && s.ok) {
        const d = (pfx) => sha256(Buffer.concat([Buffer.from(pfx), s.local, s.remote, auth]));
        const seqBuf = Buffer.alloc(4); seqBuf.writeInt32BE(Number(u.searchParams.get('seq')));
        const key = d('lsk').slice(0, 16), iv = Buffer.concat([d('iv').slice(0, 12), seqBuf]);
        const sig = d('ldk').slice(0, 28);
        if (!sha256(Buffer.concat([sig, seqBuf, body.slice(32)])).equals(body.slice(0, 32))) { res.writeHead(400); return res.end(); }
        const dc = crypto.createDecipheriv('aes-128-cbc', key, iv);
        const reqJson = JSON.parse(Buffer.concat([dc.update(body.slice(32)), dc.final()]).toString());
        let result = {}, code = 0;
        // Like a real strip: requests in order only, effects only when complete, and a running effect hides a plain colour.
        const n = Number(u.searchParams.get('seq')); if (st.info.lighting_effect && s.seq != null && n <= s.seq) { res.writeHead(400); return res.end(); } s.seq = n;
        if (reqJson.method === 'set_lighting_effect') {
          const q = reqJson.params, need = ['id', 'name', 'type', 'segments', 'expansion_strategy', 'display_colors', 'duration', 'transition'].concat(q.type === 'random' ? ['hue_range', 'saturation_range', 'brightness_range', 'init_states'].concat(q.custom ? ['backgrounds'] : []) : ['sequence', 'spread', 'direction', 'repeat_times']);
          if (q.bAdjusted) st.info.lighting_effect.brightness = q.brightness;
          else if (st.deaf && q.enable) st.deaf--; // says yes and carries on as it was
          else if (st.refuse && q.enable || need.some((k) => q[k] === undefined)) code = -1008; else st.info.lighting_effect = q;
        }
        if (reqJson.method === 'get_device_info') result = st.info;
        if (reqJson.method === 'set_device_info') Object.assign(st.info, reqJson.params);
        if (reqJson.method === 'get_current_power') result = { current_power: st.info.device_on ? 12 : 0 };
        const ec = crypto.createCipheriv('aes-128-cbc', key, iv);
        const ct = Buffer.concat([ec.update(JSON.stringify({ error_code: code, result })), ec.final()]);
        res.writeHead(200);
        return res.end(Buffer.concat([sha256(Buffer.concat([sig, seqBuf, ct])), ct]));
      }
      res.writeHead(404); res.end();
    });
  });
  raw.listen(80, ip);
  servers.push(raw);
  const sock = udpSocket(ip, 20002, () => {});
  relay(20002, (m, r) => {
    const reply = { error_code: 0, result: { device_type: type, device_model: model, ip, mac: info.mac, mgt_encrypt_schm: { encrypt_type: 'KLAP', http_port: 80, lv: 2 } } };
    sock.send(Buffer.concat([Buffer.alloc(16), Buffer.from(JSON.stringify(reply))]), r.port, r.address);
  });
}

// ---------- Nanoleaf ----------
const panels = require('./panels');
function nanoleaf(ip) {
  const st = devices[ip] = { type: 'nanoleaf', pairing: false, token: null, on: true, bri: 70, hue: 30, sat: 80, mode: 'effect', effect: 'Northern Lights' };
  udpSocket(ip, 60222, (b) => { st.painted = Array.from({ length: b.readUInt16BE(0) }, (_, i) => Array.from(b.subarray(4 + i * 8, 7 + i * 8))); });
  httpDevice(ip, 16021, (req, reply, json) => {
    const p = req.url;
    if (p === '/api/v1/new' && req.method === 'POST') {
      if (!st.pairing) return reply(403, '');
      st.token = 'nltoken123';
      return reply(200, { auth_token: st.token });
    }
    const m = /^\/api\/v1\/([^/]*)\/?(state|effects)?$/.exec(p);
    if (!m || !st.token || m[1] !== st.token) return reply(401, '');
    if (req.method === 'GET') {
      return reply(200, { name: 'Shapes 4A2C', serialNo: 'S19124C8036', model: st.model || 'NL42', firmwareVersion: '9.2.4',
        state: { on: { value: st.on }, brightness: { value: st.bri }, hue: { value: st.hue }, sat: { value: st.sat }, colorMode: st.mode },
        effects: { select: st.mode === 'effect' ? st.effect : '*Solid*', effectsList: ['Northern Lights', 'Forest', 'Snowfall'].concat(st.added ? [st.added.animName] : []) },
        panelLayout: { layout: { numPanels: (st.panels || panels).length, sideLength: 0, positionData: st.panels || panels }, globalOrientation: { value: 0 } } });
    }
    if (m[2] === 'state') {
      if (json.on) st.on = json.on.value;
      if (json.brightness) st.bri = json.brightness.value;
      if (json.hue) { st.hue = json.hue.value; st.sat = json.sat.value; st.mode = 'hs'; }
      return reply(204, '');
    }
    if (m[2] === 'effects' && json.write && json.write.command === 'request') return reply(200, { animName: json.write.animName, palette: [{ hue: 120, saturation: 100, brightness: 100 }, { hue: 280, saturation: 100, brightness: 100 }] });
    if (m[2] === 'effects' && json.write && json.write.command === 'requestAll') return reply(200, { animations: [{ animName: 'Northern Lights', pluginUuid: '6970681a-20b5-4c5e-8813-bdaebc4ee4fa', pluginType: 'color', palette: [{ hue: 120, saturation: 100, brightness: 100 }, { hue: 280, saturation: 100, brightness: 100 }] }, { animName: 'Forest', pluginType: 'rhythm', palette: [{ hue: 100, saturation: 80, brightness: 90 }] }] });
    if (m[2] === 'effects' && json.write && json.write.command === 'add') { if (st.refuse || st.full || (st.refuseCustom && json.write.animType === 'custom')) return reply(400, ''); st.added = json.write; return reply(204, ''); }
    // full: 50 effects are saved, so it can only show new ones. Shown ones have no name.
    if (m[2] === 'effects' && json.write && json.write.command === 'display') {
      if (st.refuse || (st.refuseCustom && json.write.animType === 'custom') || (st.refuseLive && json.write.animType === 'extControl')) return reply(400, '');
      st.shown = json.write; st.mode = 'effect'; st.effect = json.write.animType === 'extControl' ? '*ExtControl*' : '*Dynamic*'; return reply(204, '');
    }
    if (m[2] === 'effects' && !['Northern Lights', 'Forest', 'Snowfall', st.added && st.added.animName].includes(json.select)) return reply(404, '');
    if (m[2] === 'effects') { const go = () => { st.effect = json.select; st.mode = 'effect'; }; if (st.slowMs) setTimeout(go, st.slowMs); else go(); return reply(204, ''); } // slowMs: it says yes at once and changes a moment later
    reply(404, '');
  });
}

function tapoCamera(ip, mac = 'AA-BB-CC-00-00-28', model = 'C200') {
  plainTcp(ip, 554, 'tapo camera');
  const sock = udpSocket(ip, 20002, () => {});
  relay(20002, (m, r) => sock.send(Buffer.concat([Buffer.alloc(16), Buffer.from(JSON.stringify({ error_code: 0, result: { device_type: 'SMART.IPCAMERA', device_model: model, ip, mac, mgt_encrypt_schm: { encrypt_type: 'AES', http_port: 443 } } }))]), r.port, r.address));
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
  tapo('127.0.0.26', 'P110(UK)', 'SMART.TAPOPLUG', { name: 'Christmas tree', mac: 'AA-BB-CC-00-00-26' });
  tapo('127.0.0.27', 'L530E(EU)', 'SMART.TAPOBULB', { name: 'Bedside lamp', mac: 'AA-BB-CC-00-00-27', extra: { brightness: 50, hue: 0, saturation: 100, color_temp: 2700 } });
  tapo('127.0.0.58', 'L900-10(UK)', 'SMART.TAPOBULB', { name: 'Shelf strip', mac: 'AA-BB-CC-00-00-41', extra: { brightness: 60, hue: 0, saturation: 100, color_temp: 0, lighting_effect: { enable: 0, id: '', name: '' } } });
  tapoCamera('127.0.0.28');
  nanoleaf('127.0.0.29');
  eeroCloud('127.0.0.40');
  arloCloud('127.0.0.41', '127.0.0.42');
  sensiboCloud('127.0.0.43');
  fakeClaude('127.0.0.44');
  weatherCloud('127.0.0.45');
  photosSite('127.0.0.46');
  googleCloud('127.0.0.47');
  return { devices, close: () => servers.forEach((s) => { try { s.close(); } catch (e) {} }) };
}

module.exports = { start, devices, tapoCamera };

if (require.main === module) {
  start();
  console.log('Simulated devices running on 127.0.0.10 – 127.0.0.29.');
  console.log('Run the hub with: HUB_DISCOVERY_TARGET=127.0.0.1 HUB_LOCAL_IP=127.0.0.1 node server.js');
}

// ---------- Cloud services (eero and Arlo), for tests only ----------
// Run on 127.0.0.40-42 port 8081; point the hub at them with HUB_EERO_API / HUB_ARLO_AUTH / HUB_ARLO_API.
function eeroCloud(ip) {
  const st = devices[ip] = { type: 'eero', code: '123456', clients: [
    { url: '/2.2/networks/777/devices/aa:00:00:00:00:01', mac: 'aa:00:00:00:00:01', nickname: "Sam's iPhone", manufacturer: 'Apple', ip: '192.168.4.20', connected: true, paused: false },
    { url: '/2.2/networks/777/devices/aa:00:00:00:00:02', mac: 'aa:00:00:00:00:02', hostname: 'Sams-MacBook-Air', manufacturer: 'Apple', ip: '192.168.4.21', connected: true, paused: false },
    { url: '/2.2/networks/777/devices/aa:00:00:00:00:03', mac: 'aa:00:00:00:00:03', hostname: 'Tapo_Plug', manufacturer: 'TP-Link', ip: '192.168.4.30', connected: true, paused: false },
  ], profiles: [{ url: '/2.2/networks/777/profiles/55', name: 'Kids', paused: false, devices: [] }] };
  st.black = []; st.noBlock = true; // noBlock: an eero that has no block list (tests switch it on)
  const ok = (data) => ({ meta: { code: 200 }, data });
  httpDevice(ip, 8081, (req, reply, json, body) => {
    const cookie = (req.headers.cookie || '').replace('s=', '');
    if (req.url === '/2.2/login') { st.pending = 'tok-' + Date.now(); return reply(200, ok({ user_token: st.pending })); }
    if (req.url === '/2.2/login/verify') {
      if (cookie !== st.pending || json.code !== st.code) return reply(401, { meta: { code: 401, error: 'error.auth.code' } });
      st.token = st.pending; return reply(200, ok({}));
    }
    if (cookie !== st.token) return reply(401, { meta: { code: 401, error: 'error.session.invalid' } });
    if (req.url === '/2.2/account') return reply(200, ok({ networks: { data: [{ url: '/2.2/networks/777', name: 'Home' }] } }));
    if (req.url === '/2.2/networks/777') return reply(200, ok({ name: 'Home', resources: { devices: '/2.2/networks/777/devices', profiles: '/2.2/networks/777/profiles' } }));
    // Like eero: a device is in one profile at most.
    const setDevs = (p, list) => { for (const o of st.profiles) o.devices = o.devices.filter((d) => !list.some((x) => x.url === d.url)); p.devices = list.map((x) => { const c = st.clients.find((y) => y.url === x.url); return { url: x.url, mac: c && c.mac }; }); for (const c of st.clients) { const o = st.profiles.find((q) => q.devices.some((d) => d.url === c.url)); c.profile = o ? { url: o.url, name: o.name } : null; } };
    if (req.url === '/2.2/networks/777/profiles' && req.method === 'POST') { const p = { url: '/2.2/networks/777/profiles/' + (100 + st.profiles.length), name: json.name, paused: false, devices: [] }; st.profiles.push(p); return reply(200, ok(p)); }
    if (req.url === '/2.2/networks/777/devices') return reply(200, ok(st.clients));
    if (req.url === '/2.2/networks/777/profiles') return reply(200, ok(st.profiles));
    // Blocked: thrown off, and gone from the devices and from its profile until it's let back.
    const bl = /^\/2\.2\/networks\/777\/blacklist(?:\/(.+))?$/.exec(req.url);
    if (bl && !st.noBlock) {
      if (req.method === 'POST') {
        const mac = new URLSearchParams(body).get('mac'), c = st.clients.find((x) => x.mac === mac);
        if (!/x-www-form-urlencoded/.test(req.headers['content-type']) || !c) return reply(400, { meta: { code: 400 } });
        if (mac === st.cantBlock) return reply(200, ok({}));
        st.black.push(c); st.clients = st.clients.filter((x) => x !== c); for (const p of st.profiles) p.devices = p.devices.filter((d) => d.url !== c.url);
        return reply(200, ok({}));
      }
      if (req.method === 'DELETE') { const c = st.black.find((x) => x.mac.replace(/:/g, '') === bl[1].replace(/:/g, '')); if (c && !st.keepOut) { st.black = st.black.filter((x) => x !== c); st.clients.push(c); } return reply(200, ok({})); }
      return reply(200, ok(st.black.map((c) => ({ mac: c.mac, device_id: c.mac.replace(/:/g, '') }))));
    }
    let m = /^\/2\.3\/networks\/777\/devices\/(.+)$/.exec(req.url);
    if (m && req.method === 'PUT') { const c = st.clients.find((x) => x.mac === decodeURIComponent(m[1])); if (!c) return reply(404, { meta: { code: 404 } }); for (const k of ['paused', !st.ignoreNames && 'nickname', 'device_type']) if (k in json && !(k === 'paused' && st.ignorePause)) c[k] = json[k]; return reply(200, ok(c)); }
    m = /^\/2\.2\/networks\/777\/profiles\/(\d+)$/.exec(req.url);
    const pr = m && st.profiles.find((x) => x.url === req.url);
    if (pr && req.method === 'PUT') { if (st.ignoreMoves && json.devices) return reply(200, ok(pr)); if ('paused' in json) pr.paused = json.paused; if (json.name) pr.name = json.name; if (json.devices) setDevs(pr, json.devices); return reply(200, ok(pr)); }
    if (pr && req.method === 'DELETE') { setDevs(pr, []); st.profiles = st.profiles.filter((x) => x !== pr); return reply(200, ok({})); }
    reply(404, { meta: { code: 404 } });
  });
}
function arloCloud(authIp, apiIp) {
  const st = devices[authIp] = devices[apiIp] = { type: 'arlo', otp: '654321', mode: 'standby', revision: 3, streams: [], mqtt: [] };
  // Arlo's event service: MQTT over a WebSocket (HUB_ARLO_MQTT=ws://127.0.0.42:8082/mqtt).
  st.ready = import('aedes').then(async ({ Aedes }) => {
    const broker = await Aedes.createBroker({
      authenticate: (client, user, pass, cb) => cb(null, user === 'U1' && String(pass) === 'real-token' && /^user_U1_\d{10}$/.test(client.id)),
    });
    broker.on('subscribe', (subs) => { st.mqtt.push(...subs.map((x) => x.topic)); });
    const wss = new WebSocketServer({ host: apiIp, port: 8082, path: '/mqtt' });
    wss.on('connection', (ws, req) => { st.origin = req.headers.origin; broker.handle(createWebSocketStream(ws)); });
    servers.push(wss, { close: () => broker.close() });
    st.publish = (topic, msg) => new Promise((res) => broker.publish({ topic, payload: Buffer.from(JSON.stringify(msg)), qos: 0, retain: false }, res));
  }).catch((e) => { st.mqttError = e.message; });
  const ok = (data) => ({ meta: { code: 200 }, data });
  httpDevice(authIp, 8081, (req, reply, json) => {
    const u = new URL(req.url, 'http://x');
    // Like Cloudflare's bot check: when blockNext is set, refuse before looking at the password.
    if (u.pathname === '/api/auth' && st.blockNext > 0) {
      st.blockNext--;
      return reply(403, '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>cf challenge</body></html>', 'text/html');
    }
    if (u.pathname === '/api/auth') {
      if (json.email !== 'me@example.com' || Buffer.from(json.password, 'base64').toString() !== 'arlo-pass') return reply(200, { meta: { code: 401, message: 'Wrong email or password' } });
      return reply(200, ok({ token: 'pending-token', userId: 'U1', authCompleted: false, expiresIn: 9999 }));
    }
    if (u.pathname === '/api/getFactorId') return reply(400, { meta: { code: 400, message: 'not trusted' } });
    if (u.pathname === '/api/getFactors') return reply(200, ok({ items: [{ factorId: 'F1', factorType: 'EMAIL', factorNickname: 'm***@example.com' }] }));
    if (u.pathname === '/api/startAuth') return reply(200, ok({ factorAuthCode: 'FAC1' }));
    if (u.pathname === '/api/finishAuth') {
      if (json.otp !== st.otp) return reply(200, { meta: { code: 400, message: 'Wrong code' } });
      return reply(200, ok({ token: 'real-token', userId: 'U1', authCompleted: true, expiresIn: 9999, browserAuthCode: 'BAC' }));
    }
    reply(200, ok({}));
  });
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3000)]);
  httpDevice(apiIp, 8081, (req, reply, json) => {
    // The picture lives elsewhere (S3 in real life) and needs no login.
    if (req.url.startsWith('/img/')) return reply(200, jpeg, 'image/jpeg');
    // Stand-in for the camera's live stream (really RTSPS from Arlo): a short H.264 clip.
    if (req.url.startsWith('/stream/')) { const clip = testClip(); return clip ? reply(200, clip, 'video/mp2t') : reply(500, 'no ffmpeg', 'text/plain'); }
    if (req.headers.authorization !== 'real-token') return reply(401, { success: false });
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/hmsweb/v2/users/devices') return reply(200, { success: true, data: [
      { deviceId: 'CAM1', deviceType: 'camera', deviceName: 'Front door', modelId: 'VMC4041P', parentId: 'BASE1', xCloudId: 'XC-BASE1', presignedLastImageUrl: 'http://' + apiIp + ':8081/img/cam1.jpg', properties: { batteryLevel: 81 }, allowedMqttTopics: ['d/XC-BASE1/out/cameras/CAM1/#'] },
      { deviceId: 'BASE1', deviceType: 'basestation', deviceName: 'SmartHub', xCloudId: 'XC-BASE1', allowedMqttTopics: ['d/XC-BASE1/out/#'] },
      { deviceId: 'DB1', deviceType: 'doorbell', deviceName: 'Front doorbell', modelId: 'AVD1001', parentId: 'DB1', xCloudId: 'XC-DB1', presignedLastImageUrl: 'http://' + apiIp + ':8081/img/db1.jpg', properties: { batteryLevel: 64 }, allowedMqttTopics: ['d/XC-DB1/out/doorbells/DB1/#'] },
    ] });
    if (u.pathname === '/hmsweb/users/devices/startStream') {
      st.streams.push({ to: json.to, camera: json.properties.cameraId, xcloud: req.headers.xcloudid });
      return reply(200, { success: true, data: { url: 'http://' + apiIp + ':8081/stream/' + json.properties.cameraId + '.ts' } });
    }
    if (u.pathname.startsWith('/hmsweb/users/devices/notify/')) { (st.pings = st.pings || []).push(u.pathname.split('/').pop() + ' ' + json.resource); return reply(200, { success: true }); }
    if (u.pathname === '/hmsweb/users/library') return reply(200, { success: true, data: [{ deviceId: 'CAM1', utcCreatedDate: Date.now() - 3600000 }] });
    if (u.pathname === '/hmsdevicemanagement/users/U1/locations') return reply(200, { success: true, data: { userLocations: [{ locationId: 'LOC1', locationName: 'Home' }] } });
    if (u.pathname === '/hmsweb/automation/v3/activeMode') {
      if (req.method === 'PUT') { st.mode = json.mode; st.revision++; }
      return reply(200, { success: true, data: { properties: { mode: st.mode }, revision: st.revision } });
    }
    reply(200, { success: true, data: {} });
  });
}

// ---------- Sensibo cloud (heat pump), for tests only: HUB_SENSIBO_API=http://127.0.0.43:8081 ----------
function sensiboCloud(ip) {
  const temps = (a, b) => { const v = []; for (let t = a; t <= b; t++) v.push(t); return v; };
  const pod = {
    id: 'P1', room: { name: 'Lounge heat pump' }, macAddress: 'aa:bb:cc:00:00:43', productModel: 'skyv2', firmwareVersion: 'SKY30046',
    temperatureUnit: 'C', connectionStatus: { isAlive: true }, timer: null,
    acState: { on: false, mode: 'heat', targetTemperature: 20, temperatureUnit: 'C', fanLevel: 'auto', swing: 'stopped' },
    measurements: { temperature: 18.4, humidity: 55, feelsLike: 17.9 },
    remoteCapabilities: { modes: {
      heat: { temperatures: { C: { values: temps(16, 30) } }, fanLevels: ['low', 'medium', 'high', 'auto'], swing: ['stopped', 'rangeFull'] },
      cool: { temperatures: { C: { values: temps(18, 30) } }, fanLevels: ['low', 'medium', 'high', 'auto'], swing: ['stopped', 'rangeFull'] },
      dry: { temperatures: { C: { values: temps(18, 30) } }, fanLevels: ['auto'], swing: ['stopped'] },
      fan: { fanLevels: ['low', 'medium', 'high'], swing: ['stopped', 'rangeFull'] },
    } },
  };
  const st = devices[ip] = { type: 'sensibo', key: 'sensibo-key', pod, calls: [] };
  httpDevice(ip, 8081, (req, reply, json) => {
    const u = new URL(req.url, 'http://x');
    if (u.searchParams.get('apiKey') !== st.key) return reply(403, { status: 'error', reason: 'Bad API key' });
    st.calls.push(req.method + ' ' + u.pathname);
    if (u.pathname === '/api/v2/users/me/pods') return reply(200, { status: 'success', result: [pod] });
    if (u.pathname === '/api/v2/pods/P1/acStates' && req.method === 'POST') {
      pod.acState = Object.assign({}, json.acState);
      return reply(200, { status: 'success', result: { status: 'Success', acState: pod.acState } });
    }
    if (u.pathname === '/api/v1/pods/P1/timer/') {
      if (req.method === 'PUT') pod.timer = { isEnabled: true, targetTime: new Date(Date.now() + json.minutesFromNow * 60000).toISOString(), acState: json.acState };
      if (req.method === 'DELETE') pod.timer = null;
      return reply(200, { status: 'success', result: pod.timer || {} });
    }
    reply(404, { status: 'error', reason: 'not found' });
  });
}

// ---------- A scripted stand-in for the Claude API, for tests only: HUB_ANTHROPIC_URL=http://127.0.0.44:8081 ----------
// It answers a few fixed requests the way Claude would, using the tools the hub offers.
function fakeClaude(ip) {
  const st = devices[ip] = { type: 'claude', key: 'test-anthropic-key', requests: [] };
  let n = 0;
  const msg = (content, stop) => ({
    id: 'msg_' + (++n), type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop,
    stop_sequence: null, usage: { input_tokens: 100, output_tokens: 20 },
  });
  const tool = (name, input) => ({ type: 'tool_use', id: 'toolu_' + (++n), name, input });
  const text = (t) => ({ type: 'text', text: t });
  httpDevice(ip, 8081, (req, reply, body) => {
    if (!req.url.startsWith('/v1/messages')) return reply(404, { type: 'error', error: { type: 'not_found_error', message: 'nope' } });
    const key = req.headers['x-api-key'] || String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (key !== st.key) return reply(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    st.requests.push({ headers: req.headers, body });
    const msgs = body.messages;
    const last = msgs[msgs.length - 1];
    // After tool results, say what happened (or report errors).
    if (last.content.some((b) => b.type === 'tool_result')) {
      const errs = last.content.filter((b) => b.is_error);
      return reply(200, msg([text(errs.length ? 'That didn\'t work: ' + errs.map((e) => e.content).join('; ') : 'Done.')], 'end_turn'));
    }
    const snap = last.content[0].text;
    const said = last.content[last.content.length - 1].text.toLowerCase();
    const idOf = (re) => { const m = new RegExp('"id":"(' + re + ')"').exec(snap); return m && m[1]; };
    const heat = idOf('sensibo-[^"]+');
    const tree = idOf('twinkly-[^"]+');
    if (/heat pump to (\d+)/.test(said)) {
      const t = Number(/heat pump to (\d+)/.exec(said)[1]);
      return reply(200, msg([text('On it.'), tool('control_device', { device_id: heat, action: 'climate', value: { on: true, mode: 'heat', targetTemperature: t } }),
        tool('control_device', { device_id: tree, action: 'power', value: true })], 'tool_use'));
    }
    if (/save .* as cosy/.test(said)) return reply(200, msg([tool('save_scene', { name: 'Cosy', device_ids: [heat, tree] })], 'tool_use'));
    if (/every weekday/.test(said)) {
      return reply(200, msg([tool('save_schedule', { name: 'Warm up before work', time: '06:30', days: [1, 2, 3, 4, 5],
        step: { device_id: heat, action: 'climate', value: { on: true, mode: 'heat', targetTemperature: 21 } } })], 'tool_use'));
    }
    if (/internet off for sam/.test(said)) {
      const grp = /"id":"(eerogroup-[^"]+)","name":"Sam"/.exec(snap)[1];
      return reply(200, msg([tool('control_device', { device_id: grp, action: 'power', value: false })], 'tool_use'));
    }
    if (/turn it off in an hour/.test(said)) return reply(200, msg([tool('control_device', { device_id: heat, action: 'timer', value: { minutes: 60, on: false } })], 'tool_use'));
    if (/nonsense mode/.test(said)) return reply(200, msg([tool('control_device', { device_id: heat, action: 'climate', value: { mode: 'turbo' } })], 'tool_use'));
    if (/something bad/.test(said)) return reply(200, msg([], 'refusal'));
    if (/add (.+) to the shopping/.test(said)) {
      const items = /add (.+) to the shopping/.exec(said)[1].split(/,\s*|\s+and\s+/).map((x) => x[0].toUpperCase() + x.slice(1));
      return reply(200, msg([tool('add_shopping_items', { items })], 'tool_use'));
    }
    if (/dentist/.test(said)) {
      const d = new Date(Date.now() + 3 * 86400000);
      const date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      return reply(200, msg([tool('add_calendar_event', { title: 'Dentist', date, start: '15:00' })], 'tool_use'));
    }
    return reply(200, msg([text('Which device do you mean?')], 'end_turn'));
  });
}

// A 20-second H.264 test clip (MPEG-TS), made once with ffmpeg, for the fake live streams.
let clipCache = null;
function testClip() {
  if (clipCache) return clipCache;
  const file = path.join(require('os').tmpdir(), 'hub-sim-clip.ts');
  if (!fs.existsSync(file)) {
    require('child_process').spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=20',
      '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-g', '25', '-b:v', '600k', '-f', 'mpegts', file]);
  }
  try { clipCache = fs.readFileSync(file); } catch (e) { return null; }
  return clipCache;
}

// ---------- Weather Underground (a Holman station), for tests only: HUB_WU_API=http://127.0.0.45:8081 ----------
function weatherCloud(ip) {
  const st = devices[ip] = { type: 'wu', key: 'wu-key', station: 'IHOLMAN12', temp: 21.4 };
  httpDevice(ip, 8081, (req, reply) => {
    const u = new URL(req.url, 'http://x');
    if (u.searchParams.get('apiKey') !== st.key) return reply(401, { errors: [{ error: { message: 'Invalid apiKey' } }] });
    if (u.pathname === '/v2/pws/observations/current') {
      if (u.searchParams.get('stationId') !== st.station) return reply(204, '');
      const metric = { temp: st.temp, heatIndex: st.temp, dewpt: 12.1, windChill: st.temp, windSpeed: 14.4, windGust: 22.3, pressure: 1016.9, precipRate: 0, precipTotal: 2.8, elev: 40 };
      return reply(200, { observations: [{ stationID: st.station, neighborhood: 'Home', obsTimeUtc: new Date().toISOString(), lat: -41.29, lon: 174.78,
        humidity: 62, winddir: 225, uv: 3, solarRadiation: 410.2, metric }] });
    }
    if (u.pathname === '/v2/pws/history/all' || u.pathname === '/v2/pws/observations/all/1day') { // a reading every 5 minutes; the strongest gust is at 3:40 pm, and stronger on later dates
      const n = new Date(), q = u.searchParams.get('date') || String(n.getFullYear() * 10000 + (n.getMonth() + 1) * 100 + n.getDate()), y = +q.slice(0, 4), mo = +q.slice(4, 6) - 1, dd = +q.slice(6), obs = [];
      for (let k = 0; k < 288; k++) {
        const at = new Date(y, mo, dd, 0, k * 5); if (at > new Date()) break;
        const day = Math.max(0, Math.sin((k - 72) / 144 * Math.PI)), g = k === 188 ? 40 + dd : Math.round((6 + 22 * day + (k * 37 % 11)) * 10) / 10;
        obs.push({ obsTimeUtc: at.toISOString(), humidityAvg: Math.round(80 - 30 * day), uvHigh: Math.round(8 * day), solarRadiationHigh: Math.round(900 * day),
          metric: { tempAvg: Math.round((12 + 9 * day) * 10) / 10, windspeedAvg: Math.round(g * 5) / 10, windgustHigh: g, precipTotal: k > 200 ? 1.2 : 0, precipRate: 0, pressureMax: 1012 + k / 100, dewptAvg: 11 } });
      }
      return reply(200, { observations: obs });
    }
    if (u.pathname === '/v3/wx/forecast/daily/5day') {
      const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
      return reply(200, { dayOfWeek: names, temperatureMax: [23, 24, 19, 18, 22, 25], temperatureMin: [13, 14, 12, 10, 11, 15],
        daypart: [{ iconCode: [30, 29, 32, 31, 11, 11, 12, 27, 34, 33, 32, 31], precipChance: [10, 10, 0, 0, 80, 70, 90, 50, 10, 0, 0, 0],
          wxPhraseLong: ['Partly Cloudy', 'Partly Cloudy', 'Sunny', 'Clear', 'Showers', 'Showers', 'Rain', 'Cloudy', 'Mostly Sunny', 'Clear', 'Sunny', 'Clear'] }] });
    }
    reply(404, {});
  });
}

// ---------- A shared Google Photos album page + its pictures: album link http://127.0.0.46:8081/album/holiday ----------
function photosSite(ip) {
  const files = [1, 2, 3, 4].map((i) => fs.readFileSync(path.join(__dirname, 'assets', 'photo' + i + '.jpg')));
  const st = devices[ip] = { type: 'photos', count: 4, fetched: [] };
  const id = (i) => 'AF1Qip' + String(i).repeat(30);
  httpDevice(ip, 8081, (req, reply) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/album/holiday') {
      let html = '<html><head><meta property="og:title" content="Summer at the bach - Google Photos"></head><body><script>AF_initDataCallback({data:[';
      for (let i = 1; i <= st.count; i++) html += '["' + id(i) + '",["http://' + ip + ':8081/pw/' + id(i) + '",1280,800,null],1700000000000],';
      html += ']});</script></body></html>';
      return reply(200, html, 'text/html');
    }
    const m = /^\/pw\/AF1Qip(\d)/.exec(u.pathname);
    if (m) { st.fetched.push(req.url); return reply(200, files[(Number(m[1]) - 1) % 4], 'image/jpeg'); }
    reply(404, 'no', 'text/plain');
  });
}

// ---------- Google sign-in, Calendar and Tasks, for tests only: HUB_GOOGLE_ACCOUNTS / _OAUTH / _API = http://127.0.0.47:8081 ----------
function googleCloud(ip) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const at = (days, h, m) => { const d = new Date(today.getTime() + days * 86400000); d.setHours(h, m || 0); return d.toISOString(); };
  const dateOnly = (days) => { const d = new Date(today.getTime() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const st = devices[ip] = {
    type: 'google', clientId: 'client-1.apps.googleusercontent.com', clientSecret: 'secret-1', codes: {}, refresh: null, access: null, n: 100,
    calendars: [
      { id: 'me@example.com', summary: 'me@example.com', backgroundColor: '#1d6fb8', primary: true, selected: true, accessRole: 'owner' },
      { id: 'family#cal', summary: 'Family', backgroundColor: '#1d7a46', selected: true, accessRole: 'writer' },
      { id: 'holidays#cal', summary: 'Public holidays', backgroundColor: '#b26a00', selected: true, accessRole: 'reader' },
    ],
    events: {
      'me@example.com': [
        { id: 'e1', summary: 'Kitchen install – Hutt', start: { dateTime: at(0, 8) }, end: { dateTime: at(0, 12) }, location: 'Lower Hutt', status: 'confirmed' },
        { id: 'e2', summary: 'Quote: deck repair', start: { dateTime: at(1, 14, 30) }, end: { dateTime: at(1, 15, 30) }, status: 'confirmed' },
      ],
      'family#cal': [
        { id: 'e3', summary: 'Swimming lessons', start: { dateTime: at(0, 16) }, end: { dateTime: at(0, 17) }, status: 'confirmed' },
        { id: 'e4', summary: 'Mum & Dad for dinner', start: { dateTime: at(2, 18) }, end: { dateTime: at(2, 21) }, status: 'confirmed' },
      ],
      'holidays#cal': [{ id: 'e5', summary: 'Wellington Anniversary', start: { date: dateOnly(4) }, end: { date: dateOnly(5) }, status: 'confirmed' }],
    },
    lists: [{ id: 'L0', title: 'My Tasks' }],
    tasks: {},
    calls: [],
  };
  const err = (code, message) => ({ error: { code, message } });
  httpDevice(ip, 8081, (req, reply, json, raw) => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    if (p === '/token') {
      const f = new URLSearchParams(raw);
      if (f.get('client_id') !== st.clientId || f.get('client_secret') !== st.clientSecret) return reply(401, { error: 'invalid_client' });
      if (f.get('grant_type') === 'authorization_code') {
        const c = st.codes[f.get('code')];
        if (!c || c.redirect !== f.get('redirect_uri')) return reply(400, { error: 'invalid_grant' });
        if (crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') !== c.challenge) return reply(400, { error: 'invalid_grant', error_description: 'PKCE' });
        delete st.codes[f.get('code')];
        st.refresh = 'refresh-' + (++st.n);
        st.access = 'access-' + (++st.n);
        return reply(200, { access_token: st.access, refresh_token: st.refresh, expires_in: 3599, token_type: 'Bearer', scope: c.scope });
      }
      if (f.get('grant_type') === 'refresh_token') {
        if (f.get('refresh_token') !== st.refresh) return reply(400, { error: 'invalid_grant' });
        st.access = 'access-' + (++st.n);
        return reply(200, { access_token: st.access, expires_in: 3599, token_type: 'Bearer' });
      }
      return reply(400, { error: 'unsupported_grant_type' });
    }
    // Stand-in for the Google consent page: approve straight away and hand a code back to the hub.
    if (p === '/o/oauth2/v2/auth') {
      const code = 'code-' + (++st.n);
      st.codes[code] = { redirect: u.searchParams.get('redirect_uri'), challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope') };
      st.lastAuth = Object.fromEntries(u.searchParams);
      return reply(200, { redirect: u.searchParams.get('redirect_uri') + '?code=' + code + '&state=' + encodeURIComponent(u.searchParams.get('state')) });
    }
    if (req.headers.authorization !== 'Bearer ' + st.access || !st.access) return reply(401, err(401, 'Invalid Credentials'));
    st.calls.push(req.method + ' ' + p);
    let m;
    if (p === '/calendar/v3/users/me/calendarList') return reply(200, { items: st.calendars });
    if ((m = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(p))) {
      const cal = decodeURIComponent(m[1]);
      const list = st.events[cal];
      if (!list) return reply(404, err(404, 'Not Found'));
      if (req.method === 'GET') {
        const from = new Date(u.searchParams.get('timeMin')), to = new Date(u.searchParams.get('timeMax'));
        const start = (e) => new Date(e.start.dateTime || e.start.date + 'T00:00:00');
        return reply(200, { items: list.filter((e) => start(e) >= from && start(e) < to).sort((a, b) => start(a) - start(b)) });
      }
      if (req.method === 'POST') {
        const ev = Object.assign({ id: 'new' + (++st.n), status: 'confirmed' }, json);
        list.push(ev);
        return reply(200, ev);
      }
      if (req.method === 'DELETE') {
        const i = list.findIndex((e) => e.id === decodeURIComponent(m[2]));
        if (i < 0) return reply(404, err(404, 'Not Found'));
        list.splice(i, 1);
        return reply(204, '');
      }
    }
    if ((m = /^\/gmail\/v1\/users\/me\/messages(?:\/([^/]+))?$/.exec(p))) {
      const mails = st.mail || (st.mail = []);
      if (!m[1]) {
        const unreadOnly = /is:unread/.test(u.searchParams.get('q') || '');
        return reply(200, { messages: mails.filter((x) => !unreadOnly || x.unread).sort((a, b) => b.at - a.at).map((x) => ({ id: x.id, threadId: x.id })) });
      }
      const x = mails.find((y) => y.id === decodeURIComponent(m[1]));
      if (!x) return reply(404, err(404, 'Not Found'));
      const out = { id: x.id, threadId: x.id, snippet: x.body.slice(0, 80), internalDate: String(x.at), labelIds: ['INBOX'].concat(x.unread ? ['UNREAD'] : []),
        payload: { mimeType: 'multipart/alternative', headers: [{ name: 'From', value: x.from }, { name: 'Subject', value: x.subject }, { name: 'Date', value: new Date(x.at).toUTCString() }, { name: 'To', value: 'me@example.com' }] } };
      if (u.searchParams.get('format') === 'full') out.payload.parts = [{ mimeType: 'text/plain', body: { data: Buffer.from(x.body).toString('base64url') } }, { mimeType: 'application/pdf', filename: 'quote.pdf', body: {} }];
      return reply(200, out);
    }
    if (p === '/tasks/v1/users/@me/lists') {
      if (req.method === 'POST') { const l = { id: 'L' + (++st.n), title: json.title }; st.lists.push(l); st.tasks[l.id] = []; return reply(200, l); }
      return reply(200, { items: st.lists });
    }
    if ((m = /^\/tasks\/v1\/lists\/([^/]+)\/clear$/.exec(p))) {
      (st.tasks[m[1]] || []).forEach((t) => { if (t.status === 'completed') t.hidden = true; });
      return reply(204, '');
    }
    if ((m = /^\/tasks\/v1\/lists\/([^/]+)\/tasks(?:\/([^/]+))?$/.exec(p))) {
      const tasks = st.tasks[m[1]];
      if (!tasks) return reply(404, err(404, 'Task list not found.'));
      if (req.method === 'GET') return reply(200, { items: tasks.filter((t) => !t.hidden) });
      if (req.method === 'POST') {
        const t = { id: 'T' + (++st.n), title: json.title, status: 'needsAction', position: String(10000 - st.n).padStart(8, '0'), updated: new Date().toISOString() };
        tasks.push(t);
        return reply(200, t);
      }
      const t = tasks.find((x) => x.id === m[2]);
      if (!t) return reply(404, err(404, 'Not Found'));
      if (req.method === 'PATCH') { Object.assign(t, json); if (json.completed === null) delete t.completed; return reply(200, t); }
      if (req.method === 'DELETE') { tasks.splice(tasks.indexOf(t), 1); return reply(204, ''); }
    }
    reply(404, err(404, 'Not Found'));
  });
}
