'use strict';
// Can a site be shown inside the hub (in a frame)? Many sites forbid it (X-Frame-Options / CSP frame-ancestors).
// The hub asks the site itself, so the answer stays true when a site changes. Cached for an hour.
const https = require('https');
const cache = new Map();

function check(url, hops, get) {
  return new Promise((resolve) => {
    let u; try { u = new URL(url); } catch (e) { return resolve(false); }
    const req = (get || https.request)(url, { method: 'GET', timeout: 6000, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Tablet) AppleWebKit/537.36 Chrome/120 Safari/537.36' } }, (res) => {
      res.resume();
      const h = res.headers;
      if (res.statusCode >= 300 && res.statusCode < 400 && h.location && hops > 0) return resolve(check(new URL(h.location, u).href, hops - 1, get));
      if (res.statusCode >= 400) return resolve(false);
      resolve(verdict(h));
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
    req.end();
  });
}

// true when no header forbids framing by another origin.
function verdict(h) {
  const xfo = String(h['x-frame-options'] || '').toLowerCase();
  if (/deny|sameorigin|allow-from/.test(xfo)) return false;
  const csp = String(h['content-security-policy'] || '');
  const m = csp.match(/frame-ancestors([^;]*)/i);
  if (m && !/(^|\s)(\*|https?:|http:\/\/\*)(\s|$)/.test(m[1].trim() ? ' ' + m[1] + ' ' : ' ')) return false;
  return true;
}

async function frameable(url, get) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 3600e3) return hit.ok;
  const ok = await check(url, 3, get);
  cache.set(url, { ok, at: Date.now() });
  return ok;
}

module.exports = { frameable, verdict };
