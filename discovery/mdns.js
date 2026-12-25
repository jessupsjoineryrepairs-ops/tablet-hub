'use strict';
// mDNS / Bonjour: asks for services like _googlecast._tcp. We send from a normal port, so
// devices answer us directly (no need for Android's multicast lock).

const dgram = require('dgram'), tcp = require('net');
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

// One question, asked directly at that address. read: what its answers say; null when nothing answers.
function askAt(ip, type, name, read, wait) {
  return new Promise((resolve) => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true }), timers = [];
    const end = (v) => { timers.forEach(clearTimeout); try { s.close(); } catch (e) {} resolve(v); };
    s.on('message', (msg, from) => { if (from.address !== ip) return; let p; try { p = packet.decode(msg); } catch (e) { return; } end(read([].concat(p.answers || [], p.additionals || []))); });
    s.on('error', () => end(null));
    s.bind(0, () => {
      const q = packet.encode({ type: 'query', id: 0, questions: [{ type, name, class: 'IN' }] }), port = Number(process.env.HUB_MDNS_PORT || 5353), ask = () => { try { s.send(q, port, ip, () => {}); } catch (e) { end(null); } };
      ask(); timers.push(setTimeout(ask, wait / 3), setTimeout(() => end(null), wait));
    });
  });
}
// What the device at this address calls itself ("Annas-iPhone"); '' when it answers without a name, null when nothing answers. It is asked directly, so an answer
// also says that it is there right now.
function whoAt(ip, wait = 1200) {
  const name = ip.split('.').reverse().join('.') + '.in-addr.arpa';
  return askAt(ip, 'PTR', name, (l) => { const r = l.find((x) => x.type === 'PTR' && String(x.name).toLowerCase() === name); return r ? String(r.data).replace(/\.local\.?$/i, '').slice(0, 60) : ''; }, wait);
}
// The addresses it made up for itself (IPv6, fe80…), or null when nothing answers. name: what it calls itself. One that is mostly zeros could be anybody's.
function ownAt(ip, name, wait = 900) {
  return askAt(ip, 'AAAA', name + '.local', (l) => l.filter((x) => x.type === 'AAAA' && /^fe[89ab]/i.test(x.data) && String(x.data).split(':').filter((y) => /[1-9a-f]/i.test(y)).length > 3).map((x) => String(x.data).toLowerCase()), wait);
}

// Is anybody still at that IP address? true: it answers. false: nobody is there any more, so the tablet can't reach it at all. 'asleep': it says nothing, but somebody has
// that address (or had it a moment ago: the tablet goes on for up to 45 seconds where it last was, so it's tried twice). null: can't tell. free: an address nobody has,
// to find out once whether this tablet notices that at all.
let tells = null;
function stillAt(ip, free, wait = 9000) {
  const once = (to, ms) => new Promise((resolve) => {
    const s = tcp.connect({ host: to, port: 9 }), end = (v) => { clearTimeout(t); s.destroy(); resolve(v); }, t = setTimeout(() => end('silent'), ms);
    s.on('connect', () => end(true)); s.on('error', (e) => end(/^(ECONNREFUSED|ECONNRESET)$/.test(e.code) ? true : /^(EHOSTUNREACH|EHOSTDOWN)$/.test(e.code) ? false : null));
  });
  return once(ip, wait).then((v) => (v === 'silent' ? once(ip, wait * 0.6) : v)).then(async (v) => {
    if (v === false) tells = true; if (v !== 'silent') return v;
    if (tells === null && free) tells = (await once(free, wait)) === false;
    return tells ? 'asleep' : null;
  });
}
module.exports = { query, whoAt, ownAt, stillAt, _test: { assemble } };
