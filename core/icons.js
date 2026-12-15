'use strict';
// The real icons for the app-drawer tiles (MetService, YouTube, Spotify…), fetched from each service's own site the
// first time they're needed and kept on the tablet for a month. No logo files live in the code. Only the sites listed
// below can be asked for, so this can't be used to fetch arbitrary addresses.

const fs = require('fs');
const path = require('path');
const net = require('./net');
const store = require('./store');

const DIR = path.join(path.dirname(store.FILE), 'icons');
const MAX_AGE = 30 * 24 * 3600 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const UA = 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';

const SITES = {
  youtube: 'youtube.com', spotify: 'spotify.com', google: 'google.com', maps: 'maps.google.com', metservice: 'metservice.com', netflix: 'netflix.com',
};

const failed = new Map();
const pending = new Map();

function kind(buf, ct) {
  if (!Buffer.isBuffer(buf) || buf.length < 100) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (/svg/.test(ct || '') && /<svg/i.test(buf.slice(0, 400).toString())) return 'image/svg+xml';
  return null;
}

async function get(url, raw) {
  const r = await net.request('GET', url, { raw: !!raw, timeout: 12000, followRedirect: true, headers: { 'User-Agent': UA, 'Accept-Language': 'en' } });
  return r.status === 200 ? r : null;
}

// Icon links the site's home page advertises, biggest touch icon first.
function iconLinks(html, base) {
  const out = [];
  const re = /<link\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(tag);
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!rel || !href || !/icon/i.test(rel[1]) || /mask-icon/i.test(rel[1])) continue;
    const sz = /\bsizes\s*=\s*["'](\d+)x\d+/i.exec(tag);
    let url;
    try { url = new URL(href[1].replace(/&amp;/g, '&'), base).toString(); } catch (e) { continue; }
    out.push({ url, size: sz ? +sz[1] : 0, touch: /apple-touch/i.test(rel[1]) });
  }
  out.sort((a, b) => (b.touch - a.touch) || (b.size - a.size));
  return out;
}

async function fetchIcon(domain) {
  const tries = [];
  try {
    const page = await get('https://www.' + domain + '/', false);
    if (page) tries.push.apply(tries, iconLinks(page.body, 'https://www.' + domain + '/').map((x) => x.url));
  } catch (e) { /* use the other sources */ }
  tries.push('https://www.' + domain + '/apple-touch-icon.png', 'https://www.google.com/s2/favicons?domain=' + domain + '&sz=128');
  for (const url of tries.slice(0, 6)) {
    try {
      const r = await get(url, true);
      const type = r && kind(r.body, String(r.headers && r.headers['content-type'] || ''));
      if (type) return { buf: r.body, type };
    } catch (e) { /* next */ }
  }
  return null;
}

async function icon(id) {
  const domain = SITES[id];
  if (!domain) return null;
  const file = path.join(DIR, id + '.bin'), meta = path.join(DIR, id + '.type');
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < MAX_AGE) return { buf: fs.readFileSync(file), type: fs.readFileSync(meta, 'utf8') };
  } catch (e) { /* not cached yet */ }
  if (failed.has(id) && Date.now() - failed.get(id) < RETRY_MS) return null;
  if (!pending.has(id)) {
    pending.set(id, fetchIcon(domain).then((r) => {
      if (r) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(file, r.buf); fs.writeFileSync(meta, r.type); failed.delete(id); }
      else failed.set(id, Date.now());
      return r;
    }).finally(() => pending.delete(id)));
  }
  return pending.get(id);
}

module.exports = { icon, SITES, iconLinks, kind };
