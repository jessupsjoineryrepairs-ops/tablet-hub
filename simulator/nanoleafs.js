'use strict';
// Pretend Nanoleafs for the tests that behave as the real ones are described, and as the ones at home did (test/nanoreal.test.js, test/nanooff.test.js).
const http = require('http'), dgram = require('dgram');
const A = require('../adapters/nanoleaf'), D = require('../core/designs'), S = require('../core/nanostream'), SHAPES = require('./panels');
const LONG = (p) => p.frames.reduce((a, x) => a + x[1], 0) * 100;
const ROW = [[75, 217], [150, 173], [225, 217], [300, 173], [300, 87], [375, 43], [450, 87], [525, 43], [600, 87]].map(([x, y], i) => ({ panelId: i + 1, x, y }));
// o: { old: one of the first, most: characters it takes at once, wakes: an effect it is given switches it on }
// Switched off in the middle of an effect, every other panel keeps the colour it has; it says it is off, and off once more does nothing then. An effect that moves goes on inside it while it is off,
// and two panels let that through. st.lit(): the panels that give light. st.lose: { n: this one from now, how: 'sent': it never gets there, 'answer': it does, but the hub isn't told }
async function real(ip, o) {
  const P = o.old ? ROW : SHAPES, st = { effect: 'Forest', on: true, plain: [0, 200, 0], bri: 50, hue: 0, sat: 0, paint: {}, names: [], puts: [], log: [], got: [], port: o.old ? 60321 : 60222 }, udp = dgram.createSocket('udp4'); await new Promise((r) => udp.bind(st.port, ip, r)); udp.on('message', (b) => { if (!st.ext) return; st.got.push([Date.now(), b.length]); for (let i = o.old ? 1 : 2; i < b.length; i += o.old ? 7 : 8) st.paint[o.old ? b[i] : b.readUInt16BE(i)] = [...b.subarray(i + 2, i + 5)]; if (!st.on) st.left = st.now(); });
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => setTimeout(async () => {
    const j = b ? JSON.parse(b) : {}, w = j.write || {}, say = (s, x) => { r.writeHead(s); r.end(x ? JSON.stringify(x) : ''); }; if (q.method !== 'GET') { const l = st.lose; if (l && l.n-- === 0) { if (l.how === 'sent') return q.socket.destroy(); r.end = () => q.socket.destroy(); } st.puts.push(b); } st.log.push(q.method === 'GET' ? 'asked' : (w.command || Object.keys(j)[0]) + ' ' + (w.animType || '')); 
    if (q.method === 'GET') return say(200, { name: 'N', model: o.old ? 'NL22' : 'NL42', firmwareVersion: '5.1.0', state: { on: { value: st.on }, brightness: { value: st.bri }, colorMode: st.effect === '*Solid*' ? 'hs' : 'effect', hue: { value: st.hue }, sat: { value: st.sat } }, effects: { select: st.effect, effectsList: Array.from({ length: 50 }, (_, i) => 'Own ' + i) }, panelLayout: { layout: { positionData: P }, globalOrientation: { value: 0 } } });
    if (/^request/.test(w.command)) return say(200, { animations: [{ animName: 'Own 3', pluginType: 'color', palette: [{ hue: 120, saturation: 100, brightness: 100 }] }] }); if (/state$/.test(q.url)) {
      if (j.on && !j.on.value && st.on) { st.left = st.now().map((c, i) => (i % 2 && st.effect !== '*Solid*' ? c : [0, 0, 0])); st.on = false; } if (j.on && j.on.value) { st.on = true; st.left = null; } if (j.brightness) st.bri = j.brightness.value; if (j.hue) { st.film = null; st.ext = false; st.hue = j.hue.value; st.sat = j.sat.value; st.plain = [255, 200, 120]; st.effect = '*Solid*'; } return say(204);
    }
    if (j.select) { st.effect = j.select; st.film = null; st.ext = false; st.plain = [0, 200, 0]; if (o.wakes) { st.on = true; st.left = null; } return say(204); }
    if (st.late) await new Promise((ok) => setTimeout(ok, st.late));
    if (w.animType === 'extControl') { if (o.old && w.extControlVersion) return say(400); st.ext = true; st.paint = {}; st.film = null; st.effect = o.old ? '*Dynamic*' : '*ExtControl*'; return o.old ? say(200, { streamControlIpAddr: ip, streamControlPort: st.port, streamControlProtocol: 'udp' }) : say(204); }
    if (w.command === 'add' || !w.animData || w.animData.length > (o.most || 1e9)) return say(400);
    const n = w.animData.split(' ').map(Number), f = {}; let i = 1; for (let p = 0; p < n[0]; p++) { const id = n[i++], m = n[i++], l = []; for (let k = 0; k < m; k++, i += 5) l.push([n.slice(i, i + 3), n[i + 4]]); f[id] = l; }
    st.film = f; st.t0 = Date.now(); st.ext = false; st.effect = '*Dynamic*'; st.names.push(w.animName); if (o.wakes) st.on = true; if (st.left) st.left = o.wakes ? null : st.now(); say(204);
  }, 30)); });
  await new Promise((r) => srv.listen(16021, ip, r));
  const dev = st.dev = { id: 'n-' + ip, adapter: 'nanoleaf', kind: 'light', name: 'N', ip, port: 16021, caps: ['color'], config: { token: 't' }, info: {}, state: {} }; await A.refresh(dev); st.log = [];
  st.play = (v) => A.action(dev, 'effect', v, { save() {} }); st.off = (id) => { // how far its panels are from the picture on the screen
    const film = D.live(id, P, 0), now = Date.now(), at = (l, t) => D.colourAt(l, ((t / 100) % l.reduce((a, x) => a + x[1], 0))); return Math.min(...[-150, -100, -50, 0, 50, 100, 150].map((late) => Math.max(...film.map((p) => Math.max(...at(p.frames, now - A.since(dev) + late + LONG(p)).map((v, k) => Math.abs(v - at(st.film[p.id], now - st.t0 + LONG(p))[k]))))))); // (a tenth of a second is as fine as it goes)
  };
  st.now = () => P.map((p) => { const l = st.film && st.film[p.panelId]; return l ? D.colourAt(l, ((Date.now() - st.t0) / 100) % l.reduce((a, x) => a + x[1], 0)) : st.ext ? st.paint[p.panelId] || [0, 0, 0] : st.plain; }); const moves = (i) => o.old && (i === 3 || i === 4) && (st.film || !/^\*/.test(st.effect)); st.lit = () => (st.on ? st.now() : P.map((p, i) => (moves(i) ? st.now()[i] : (st.left || [])[i] || [0, 0, 0]))).filter((c) => Math.max(...c) > 8).length;
  st.close = () => { S.stop(dev); clearTimeout(dev._offT); clearTimeout(dev._look); clearTimeout(dev._keepT); udp.close(); srv.close(); srv.closeAllConnections(); }; return st;
}
module.exports = { real, ROW };
