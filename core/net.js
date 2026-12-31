'use strict';
// Small networking helpers shared by discovery and adapters.
// Only Node built-ins, so it runs anywhere Termux has Node.

const dgram = require('dgram');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const net = require('net');
const os = require('os');

// When testing against the simulator, every broadcast / multicast goes to one
// loopback address instead of the real network.
const TEST_TARGET = process.env.HUB_DISCOVERY_TARGET || null;

function broadcastTargets(localIp) {
  if (TEST_TARGET) return [TEST_TARGET];
  const list = ['255.255.255.255'];
  if (localIp) list.push(localIp.split('.').slice(0, 3).join('.') + '.255');
  return list;
}

function multicastTarget(addr) {
  return TEST_TARGET || addr;
}

// Find this tablet's Wi-Fi IP. os.networkInterfaces() can throw on Android 11+
// inside Termux, so we also use the "connect a UDP socket and look at our own
// address" trick, which sends no packets.
async function localIp() {
  if (process.env.HUB_LOCAL_IP) return process.env.HUB_LOCAL_IP;
  try {
    const ifs = os.networkInterfaces();
    const candidates = [];
    for (const name of Object.keys(ifs)) {
      for (const a of ifs[name] || []) {
        if (a.family === 'IPv4' && !a.internal) candidates.push({ name, address: a.address });
      }
    }
    const wlan = candidates.find((c) => /^wlan|^wl|^eth|^en/.test(c.name)) || candidates[0];
    if (wlan) return wlan.address;
  } catch (e) {
    /* fall through */
  }
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    s.on('error', () => { try { s.close(); } catch (e) {} resolve(null); });
    s.connect(53, '8.8.8.8', () => {
      const addr = s.address().address;
      s.close();
      resolve(addr && addr !== '0.0.0.0' ? addr : null);
    });
  });
}

// HTTP request returning { status, headers, body } (body as string).
function request(method, url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const body = opts.body === undefined ? null
      : (typeof opts.body === 'string' || Buffer.isBuffer(opts.body) ? opts.body : JSON.stringify(opts.body));
    const headers = Object.assign({}, opts.headers || {});
    if (body !== null) {
      if (!headers['Content-Type']) headers['Content-Type'] = typeof opts.body === 'string' ? 'text/plain' : 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    if (opts.auth) headers.Authorization = 'Basic ' + Buffer.from(opts.auth).toString('base64');
    const mod = u.protocol === 'https:' ? https : http;
    let answered = false;
    const req = mod.request({
      method, hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, headers,
      timeout: opts.timeout || 3000,
      agent: opts.agent && u.protocol === 'https:' ? opts.agent : opts.fresh ? false : undefined,
    }, (res) => {
      answered = true;
      if (opts.followRedirect && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolve(request('GET', new URL(res.headers.location, url).toString(), Object.assign({}, opts, { body: undefined, followRedirect: false })));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      // Cut off halfway through the answer (also by the time-out below): say so, or whoever asked would wait for ever.
      res.on('error', reject);
      res.on('close', () => { if (!res.complete) reject(new Error('timeout')); });
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        // Compressed replies (only sent when we asked with Accept-Encoding).
        try {
          const enc = String(res.headers['content-encoding'] || '').toLowerCase();
          if (enc === 'gzip') buf = zlib.gunzipSync(buf);
          else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
        } catch (e) { /* leave it as it came */ }
        resolve({ status: res.statusCode, headers: res.headers, body: opts.raw ? buf : buf.toString('utf8') });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    // The line to it was still open from last time, and it had just hung up (lights and speakers do that after a few seconds of nothing): it never got this. Once more, on a new line.
    req.on('error', (e) => { if (!answered && req.reusedSocket && !opts.fresh && (e.code === 'ECONNRESET' || e.code === 'EPIPE')) return resolve(request(method, url, Object.assign({}, opts, { fresh: true }))); reject(e); });
    if (body !== null) req.write(body);
    req.end();
  });
}

async function getJson(url, opts = {}) {
  const r = await request(opts.method || 'GET', url, opts);
  if (r.status < 200 || r.status >= 300) {
    const err = new Error('HTTP ' + r.status + ' from ' + url);
    err.status = r.status;
    throw err;
  }
  return JSON.parse(r.body);
}

// Send one UDP datagram and collect replies for `wait` ms.
// Returns [{ msg: Buffer, address, port }].
function udpCollect({ targets, port, payload, wait = 1500, bindPort = 0, broadcast = true, filter }) {
  return new Promise((resolve) => {
    const replies = [];
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { s.close(); } catch (e) {}
      resolve(replies);
    };
    s.on('error', finish);
    s.on('message', (msg, rinfo) => {
      if (!filter || filter(msg, rinfo)) replies.push({ msg, address: rinfo.address, port: rinfo.port });
    });
    s.bind(bindPort, () => {
      try { if (broadcast) s.setBroadcast(true); } catch (e) {}
      for (const t of targets) s.send(payload, port, t, () => {});
      setTimeout(finish, wait);
    });
  });
}

// One UDP request to one device; resolves with the first reply or rejects on timeout.
function udpRequest(host, port, payload, timeout = 1500) {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    const t = setTimeout(() => { try { s.close(); } catch (e) {} reject(new Error('no reply from ' + host)); }, timeout);
    s.on('error', (e) => { clearTimeout(t); try { s.close(); } catch (x) {} reject(e); });
    s.on('message', (msg, rinfo) => {
      if (rinfo.address !== host && !TEST_TARGET) return;
      clearTimeout(t);
      try { s.close(); } catch (e) {}
      resolve(msg);
    });
    s.send(payload, port, host);
  });
}

// Is a TCP port open? Resolves true/false, never rejects.
function tcpOpen(host, port, timeout = 600) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    let settled = false;
    const end = (ok) => { if (settled) return; settled = true; sock.destroy(); resolve(ok); };
    sock.setTimeout(timeout, () => end(false));
    sock.on('connect', () => end(true));
    sock.on('error', () => end(false));
  });
}

// Run async tasks with a concurrency limit.
async function pool(items, limit, fn) {
  const out = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx], idx); } catch (e) { out[idx] = undefined; }
    }
  });
  await Promise.all(workers);
  return out;
}

function sendWakeOnLan(mac) {
  const hex = String(mac || '').replace(/[^0-9a-f]/gi, '');
  if (hex.length !== 12) return Promise.resolve(false);
  const macBuf = Buffer.from(hex, 'hex');
  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i++) macBuf.copy(packet, 6 + i * 6);
  return localIp().then((ip) => udpCollect({ targets: broadcastTargets(ip), port: 9, payload: packet, wait: 50 }))
    .then(() => true);
}

// An HTTPS connection whose TLS handshake looks like Chrome's (cipher order, curves, signature
// algorithms). Some bot checks (Cloudflare in front of Arlo's login) refuse Node's default handshake.
const CHROME_CIPHERS = [
  'TLS_AES_128_GCM_SHA256', 'TLS_AES_256_GCM_SHA384', 'TLS_CHACHA20_POLY1305_SHA256',
  'ECDHE-ECDSA-AES128-GCM-SHA256', 'ECDHE-RSA-AES128-GCM-SHA256', 'ECDHE-ECDSA-AES256-GCM-SHA384', 'ECDHE-RSA-AES256-GCM-SHA384',
  'ECDHE-ECDSA-CHACHA20-POLY1305', 'ECDHE-RSA-CHACHA20-POLY1305', 'ECDHE-RSA-AES128-SHA', 'ECDHE-RSA-AES256-SHA',
  'AES128-GCM-SHA256', 'AES256-GCM-SHA384', 'AES128-SHA', 'AES256-SHA',
].join(':');
const CHROME_SIGALGS = [
  'ecdsa_secp256r1_sha256', 'rsa_pss_rsae_sha256', 'rsa_pkcs1_sha256', 'ecdsa_secp384r1_sha384',
  'rsa_pss_rsae_sha384', 'rsa_pkcs1_sha384', 'rsa_pss_rsae_sha512', 'rsa_pkcs1_sha512',
].join(':');
function browserAgent() {
  return new https.Agent({
    keepAlive: true, maxSockets: 4, ciphers: CHROME_CIPHERS, sigalgs: CHROME_SIGALGS, ecdhCurve: 'X25519:prime256v1:secp384r1',
    minVersion: 'TLSv1.2', honorCipherOrder: false, ALPNProtocols: ['http/1.1'],
  });
}


// Some tablets' DNS can't find certain names (seen with Arlo's event server). A lookup that asks the normal DNS first and,
// if that says "not found", asks Cloudflare over HTTPS instead. Pass it as the `lookup` option of http(s)/ws connections.
const dns = require('dns');
const dohCache = new Map(); // name -> { ips, until }
function dohResolve(name, getter) {
  const hit = dohCache.get(name);
  if (hit && hit.until > Date.now()) return Promise.resolve(hit.ips);
  const get = getter || ((url) => request('GET', url, { headers: { Accept: 'application/dns-json' }, timeout: 6000 }).then((r) => JSON.parse(r.body)));
  const ask = (host) => get('https://' + host + '/dns-query?type=A&name=' + encodeURIComponent(name));
  return ask('1.1.1.1').catch(() => ask('8.8.8.8')).then((j) => {
    const ips = ((j && j.Answer) || []).filter((a) => a.type === 1 && /^\d+\.\d+\.\d+\.\d+$/.test(a.data)).map((a) => a.data);
    if (!ips.length) throw Object.assign(new Error('getaddrinfo ENOTFOUND ' + name), { code: 'ENOTFOUND' });
    dohCache.set(name, { ips, until: Date.now() + 5 * 60000 });
    return ips;
  });
}
function lookupWithFallback(hostname, options, cb, _getter) {
  if (typeof options === 'function') { cb = options; options = {}; }
  options = options || {};
  dns.lookup(hostname, options, (err, address, family) => {
    if (!err || !/ENOTFOUND|EAI_AGAIN|ESERVFAIL|ETIMEOUT/.test(err.code || '')) return cb(err, address, family);
    dohResolve(hostname, _getter).then((ips) => {
      if (options.all) cb(null, ips.map((a) => ({ address: a, family: 4 })));
      else cb(null, ips[0], 4);
    }, () => cb(err));
  });
}

module.exports = {
  browserAgent, lookupWithFallback, dohResolve,
  localIp, request, getJson, udpCollect, udpRequest, tcpOpen, pool,
  broadcastTargets, multicastTarget, sendWakeOnLan, TEST_TARGET,
};
