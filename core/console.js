'use strict';
// Reads the weather console directly on the home network, a few times a second, instead of waiting for Weather Underground.
// Ecowitt-type consoles (WS View Plus ones) answer on the web page (/get_livedata_info) and on TCP port 45000.
// Readings are converted to the Ecowitt upload names and handed to Weather.ingestLocal.

const net = require('net');
const nets = require('./net');

const num = (s) => { const n = parseFloat(String(s == null ? '' : s).replace(/,/g, '')); return isFinite(n) ? n : null; };
const toMph = (v, unit) => v == null ? null : /km/i.test(unit) ? v / 1.609344 : /m\/s/i.test(unit) ? v * 2.23694 : /knot|kts/i.test(unit) ? v * 1.15078 : v;
const toF = (v, unit) => v == null ? null : /c/i.test(unit) ? v * 1.8 + 32 : v;
const toIn = (v, unit) => v == null ? null : /mm/i.test(unit) ? v / 25.4 : v;
const toInHg = (v, unit) => v == null ? null : /hpa|mb/i.test(unit) ? v / 33.8639 : /mmhg/i.test(unit) ? v / 25.4 : v;
const unitOf = (s) => String(s || '').replace(/^[-\d.,\s]+/, '').trim();

function fromHttp(j) {
  const q = new URLSearchParams();
  const find = (list, id) => (list || []).find((x) => x.id === id);
  const set = (k, v) => { if (v != null && isFinite(v)) q.set(k, String(Math.round(v * 1000) / 1000)); };
  const val = (list, id, conv) => { const x = find(list, id); if (!x) return null; const u = x.unit || unitOf(x.val); return conv ? conv(num(x.val), u) : num(x.val); };
  const c = j.common_list || [];
  set('tempf', val(c, '0x02', toF)); set('feelslikef', val(c, '0x03', toF));
  set('windspeedmph', val(c, '0x0B', toMph)); set('windgustmph', val(c, '0x0C', toMph));
  set('winddir', val(c, '0x0A')); set('humidity', val(c, '0x07')); set('solarradiation', val(c, '0x15')); set('uv', val(c, '0x17'));
  const wh = (j.wh25 && j.wh25[0]) || {};
  if (wh.rel) set('baromrelin', toInHg(num(wh.rel), unitOf(wh.rel)));
  const r = j.rain || j.piezoRain || [];
  const dayRain = find(r, '0x10') || find(r, '0x11');
  if (dayRain) set('dailyrainin', toIn(num(dayRain.val), dayRain.unit || unitOf(dayRain.val)));
  const rate = find(r, '0x0E'); if (rate) set('rainratein', toIn(num(rate.val), (rate.unit || unitOf(rate.val)).replace(/\/h.*/, '')));
  return q;
}

// Ecowitt/GW1000 binary protocol: ask for live data (command 0x27) and read the fields we know.
function tcpLive(ip, timeout) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host: ip, port: 45000 });
    let buf = Buffer.alloc(0), done = false;
    const fin = (err, val) => { if (done) return; done = true; clearTimeout(t); s.destroy(); err ? reject(err) : resolve(val); };
    const t = setTimeout(() => fin(new Error('no answer')), timeout);
    s.on('error', fin);
    s.on('connect', () => { const cmd = 0x27, size = 3, sum = (cmd + size) & 0xff; s.write(Buffer.from([0xff, 0xff, cmd, size, sum])); });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 5 && buf.length >= 2 + 1 + 2 + 0 && buf.length >= buf.readUInt16BE(3) + 3) {
        const len = buf.readUInt16BE(3), data = buf.slice(5, 3 + len - 1);
        const sz = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 1, 7: 1, 8: 2, 9: 2, 10: 2, 11: 2, 12: 2, 13: 2, 14: 2, 15: 2, 16: 2, 17: 4, 18: 4, 19: 4, 20: 4, 21: 4, 22: 2, 23: 1, 24: 2, 25: 2 };
        const o = {}; let i = 0;
        while (i < data.length) { const id = data[i++], n = sz[id]; if (!n || i + n > data.length) break; o[id] = n === 1 ? data[i] : n === 2 ? data.readInt16BE(i) : data.readUInt32BE(i); i += n; }
        const q = new URLSearchParams(), set = (k, v) => { if (v != null && isFinite(v)) q.set(k, String(Math.round(v * 1000) / 1000)); };
        if (o[2] != null) set('tempf', o[2] / 10 * 1.8 + 32);
        if (o[7] != null) set('humidity', o[7]);
        if (o[9] != null) set('baromrelin', o[9] / 10 / 33.8639);
        if (o[10] != null) set('winddir', o[10]);
        if (o[11] != null) set('windspeedmph', o[11] / 10 * 2.23694);
        if (o[12] != null) set('windgustmph', o[12] / 10 * 2.23694);
        if (o[14] != null) set('rainratein', o[14] / 10 / 25.4);
        if (o[16] != null) set('dailyrainin', o[16] / 10 / 25.4);
        if (o[21] != null) set('solarradiation', o[21] / 10);
        if (o[23] != null) set('uv', o[23]);
        fin(null, q);
      }
    });
  });
}

class Console {
  constructor(weather, getSettings) { this.weather = weather; this.getSettings = getSettings; this.timer = null; this.fails = 0; this.status = 'not started'; this.mode = null; }

  ip() { const s = this.getSettings(); return s.consoleIp === '' ? '' : (s.consoleIp || '192.168.7.97'); }

  async once() {
    const ip = this.ip(); if (!ip) { this.status = 'off'; return false; }
    const tries = this.mode === 'tcp' ? ['tcp', 'http'] : ['http', 'tcp'];
    let last = '';
    for (const m of tries) {
      try {
        let q;
        if (m === 'http') { const r = await nets.request('GET', 'http://' + ip + '/get_livedata_info', { timeout: 2500 }); if (r.status !== 200) throw new Error('HTTP ' + r.status); q = fromHttp(JSON.parse(r.body)); }
        else q = await tcpLive(ip, 2500);
        if (this.weather.ingestLocal(q)) { this.mode = m; this.status = 'reading ' + ip + ' (' + m + ')'; this.fails = 0; return true; }
        last = m + ' answered with no usable readings';
      } catch (e) { last = m + ': ' + e.message; }
    }
    this.fails++; this.status = 'cannot read ' + ip + ' (' + last + ')';
    return false;
  }

  start() {
    clearTimeout(this.timer);
    const loop = async () => {
      const ok = await this.once().catch(() => false);
      this.timer = setTimeout(loop, ok ? 2000 : Math.min(60000, 5000 * (this.fails + 1)));
    };
    loop();
  }
}

module.exports = { Console, fromHttp };
