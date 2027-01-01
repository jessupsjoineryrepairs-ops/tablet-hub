'use strict';
// The quick camera player's unpacking (public/camworker.js): real picture headers, and a real stream as the hub sends it.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), vm = require('vm'), path = require('path');
const load = (more) => { const m = { exports: {} }, box = Object.assign({ importScripts() {}, module: m, performance, Uint8Array, setTimeout, clearTimeout, setInterval, clearInterval }, more); vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/camworker.js'), 'utf8'), box); return Object.assign(m.exports, { box }); };
const { prompt, picture, timeOf } = load(), hex = (h) => Uint8Array.from(Buffer.from(h, 'hex'));

// Reads the extras at the end of a header: how many pictures it may keep back.
function back(sps) {
  const b = []; let z = 0; for (const x of sps.slice(1)) { if (z >= 2 && x === 3) { z = 0; continue; } b.push(x); z = x ? 0 : z + 1; }
  const bits = b.map((x) => x.toString(2).padStart(8, '0')).join('').replace(/10*$/, ''), ue = (i) => { let n = 0; while (bits[i + n] === '0') n++; return [parseInt(bits.slice(i + n, i + 2 * n + 1), 2) - 1, i + 2 * n + 1]; };
  for (let i = bits.length - 40; i < bits.length; i++) { if (bits[i] !== '1' || bits[i + 1] !== '1') continue; let at = i + 2; const v = []; try { while (at < bits.length && v.length < 7) { const r = ue(at); v.push(r[0]); at = r[1]; } } catch (e) { continue; } if (at === bits.length && v.length === 6 && v[2] === 16) return v; }
  return null;
}
test('the camera\'s header says that pictures come in the order they are shown, and nothing else of it changes', () => {
  // (made by ffmpeg in every kind it makes; each was played with its new header as well, and gave the very same pictures)
  for (const [what, was, now] of [
    ['as is main', '6742c016d940a02ff970110000030001000003001e0f162e58', '6742c016d940a02ff970110000030001000003001e0da0884658'],
    ['as is high', '67640016acb201405ff2e0220000030002000003003c1e2c5c90', '67640016acb201405ff2e0220000030002000003003c1b41108c90'],
    ['as is hrd', '67640016acb201405ff2e0220000030002000003003dc0800124f800249f496500f162e480', '67640016acb201405ff2e0220000030002000003003dc0800124f800249f496500da08846480'],
    ['as is sar', '6742c016da0280bfe5c39b808080a0000003002000000303c1e2c5d4', '6742c016da0280bfe5c39b808080a0000003002000000303c1b41108d4'],
    ['as is odd', '6742c016db0290bf8893ff0b500b4910000003001000000301e0f162ee', '6742c016db0290bf8893ff0b500b4910000003001000000301e0da08846e'],
    ['as is lace', '674d4016f405031f9f0110000003001000000301e1f142aa', '674d4016f405031f9f0110000003001000000301e1da08846a'],
    ['no vui main', '6742c016d940a02ff950', '6742c016d940a02ff9601b41108cb0'],
    ['no vui high', '67640016acb201405ff2a0', '67640016acb201405ff2c03682211920'],
    ['no vui hrd', '67640016acb201405ff2a0', '67640016acb201405ff2c03682211920'],
    ['no vui sar', '6742c016da0280bfe540', '6742c016da0280bfe5806d044235'],
    ['no vui odd', '6742c016db0290bf8891', '6742c016db0290bf889201b41108dc'],
    ['no vui lace', '674d4016f405031f9d', '674d4016f405031f9e01b41108d4'],
  ]) { const got = prompt(hex(was)); assert.strictEqual(Buffer.from(got).toString('hex'), now, what); assert.strictEqual(back(got)[4], 0, what + ': keeps none back'); assert.strictEqual(Buffer.from(prompt(got)).toString('hex'), now, what + ': done twice is the same'); }
});

test('a picture goes to the decoder without the headers it repeats', () => {
  const nal = (t, ...d) => [0, 0, 0, d.length + 1, t, ...d], p = picture(Uint8Array.from([...nal(0x67, 1, 2), ...nal(0x68, 3), ...nal(6, 9), ...nal(0x65, 7, 7)]));
  assert.ok(p.key); assert.deepStrictEqual([...p.data], [...nal(6, 9), ...nal(0x65, 7, 7)]); assert.ok(!picture(Uint8Array.from(nal(0x41, 5))).key);
});

test('a whole stream: from the first full picture on, in order, each once; a decoder that breaks goes on at the next full picture, and is given up after three times', async () => {
  const { execFileSync } = require('child_process'); let raw; try { raw = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=15', '-frames:v', '45', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '15', '-pix_fmt', 'yuv420p', '-f', 'mp4', '-movflags', 'empty_moov+default_base_moof+frag_every_frame', 'pipe:1'], { maxBuffer: 1e8 }); } catch (e) { return; } // (no ffmpeg here)
  const { boxes } = require('../core/direct'), list = boxes(raw).out, told = [], fed = [], written = []; let bad = 0, sock = null, open = 0;
  class VideoDecoder { constructor(o) { this.o = o; this.state = 'unconfigured'; open++; } configure(c) { this.state = 'configured'; this.c = c; VideoDecoder.conf = c; } get decodeQueueSize() { return 0; } close() { this.state = 'closed'; open--; } decode(x) { fed.push(x); if (bad > 0) { bad--; this.state = 'closed'; open--; return this.o.error(new Error('broken')); } this.o.output({ timestamp: x.timestamp, close() {} }); } }
  class WS { constructor(u) { sock = this; this.u = u; } close() { this.shut = true; } }
  const w = load({ VideoDecoder, WebSocket: WS, EncodedVideoChunk: function (o) { Object.assign(this, o); }, postMessage: (m) => told.push(m), HubPace: require('../public/pace.js') }), ask = (m) => w.box.onmessage({ data: m }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  ask({ do: 'open', k: 1, url: 'ws://x', cloud: false, out: { getWriter: () => ({ closed: new Promise(() => {}), write: async (f) => { written.push(f.timestamp); }, close: async () => {} }) } });
  sock.onmessage({ data: '{"codec":"avc1"}' }); const pieces = []; for (let i = 0; i < list.length; i++) { const b = list[i]; if (b.type === 'ftyp' || b.type === 'moov') sock.onmessage({ data: Uint8Array.from(b.data).buffer }); else if (b.type === 'moof') pieces.push(Uint8Array.from(Buffer.concat([b.data, list[i + 1].data])).buffer); }
  assert.strictEqual(pieces.length, 45); assert.match(VideoDecoder.conf.codec, /^avc1\.42c0/); const go = async (from, to) => { for (let i = from; i < to; i++) { sock.onmessage({ data: pieces[i] }); await wait(20); } };
  await go(1, 20); await wait(150); assert.strictEqual(fed[0].type, 'key'); assert.strictEqual(fed.length, 5, 'nothing before the first full picture'); assert.deepStrictEqual(written, [...written].sort((a, b) => a - b)); assert.strictEqual(new Set(written).size, written.length); assert.ok(written.length >= 3); assert.ok(told.some((m) => m.on === 'first'));
  bad = 1; await go(20, 32); await wait(150); assert.strictEqual(fed[fed.length - 2].type, 'key', 'goes on at a full picture'); assert.ok(!told.some((m) => m.on === 'fail')); bad = 9; await go(32, 45); ask({ do: 'rest', k: 1 }); assert.strictEqual(open, 0);
  ask({ do: 'close', k: 1 }); assert.ok(sock.shut);
  ask({ do: 'open', k: 2, url: 'ws://x', out: { getWriter: () => ({ closed: new Promise(() => {}), write: async () => {}, close: async () => {} }) } }); for (const b of list.slice(0, 2)) sock.onmessage({ data: Uint8Array.from(b.data).buffer }); bad = 9; for (const i of [0, 15, 30]) { sock.onmessage({ data: pieces[i] }); await wait(30); }
  assert.ok(told.some((m) => m.k === 2 && m.on === 'fail' && m.never), 'then the plain player takes over');
});
