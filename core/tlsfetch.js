'use strict';
// Requests that look like Chrome at the TLS level, via the small Go helper in tools/tlshelper (prebuilt in bin/).
// Used only for Arlo's login, which Cloudflare refuses from Node. Falls back to nothing: available() says if it can run.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function binary() {
  const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'amd64' : process.arch === 'arm' ? 'arm' : null;
  if (!arch || process.platform === 'win32' || process.platform === 'darwin') return null;
  const f = path.join(__dirname, '..', 'bin', 'tlshelper-linux-' + arch);
  return fs.existsSync(f) ? f : null;
}
const available = () => !!binary();

function request(method, url, opts = {}) {
  return new Promise((resolve, reject) => {
    const bin = binary();
    if (!bin) return reject(new Error('no tls helper for this device'));
    try { fs.chmodSync(bin, 0o755); } catch (e) { /* already runnable */ }
    const headers = {};
    for (const [k, v] of Object.entries(opts.headers || {})) if (!/^accept-encoding$/i.test(k) && v !== undefined) headers[k] = String(v);
    const body = opts.body === undefined || opts.body === null ? '' : (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body));
    const env = Object.assign({}, process.env, { GOGC: '20', GOMEMLIMIT: '48MiB', GOMAXPROCS: '2' }); // small tablet: keep the helper light
    for (const f of [env.SSL_CERT_FILE, (env.PREFIX || '') + '/etc/tls/cert.pem', '/data/data/com.termux/files/usr/etc/tls/cert.pem', '/etc/ssl/certs/ca-certificates.crt']) {
      if (f && f !== '/etc/tls/cert.pem' && fs.existsSync(f)) { env.SSL_CERT_FILE = f; break; }
    }
    const p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'ignore'], env });
    const chunks = [];
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} }, ((opts.timeout || 20000) + 5000));
    p.stdout.on('data', (c) => chunks.push(c));
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', () => {
      clearTimeout(timer);
      let j;
      try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return reject(new Error('tls helper gave no answer')); }
      if (j.error) return reject(new Error(j.error));
      const h = {};
      for (const [k, v] of Object.entries(j.headers || {})) h[k.toLowerCase()] = k.toLowerCase() === 'set-cookie' ? v : v.join(', ');
      resolve({ status: j.status, headers: h, body: Buffer.from(j.body || '', 'base64').toString('utf8') });
    });
    p.stdin.end(JSON.stringify({ method, url, headers, body, timeout: Math.ceil((opts.timeout || 20000) / 1000) }));
  });
}

module.exports = { request, available };
