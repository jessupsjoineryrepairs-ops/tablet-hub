'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const WebSocket = require('ws');

test('live voice relays audio and runs tools', async () => {
  process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/nl-');
  const store = require('../core/store');
  store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-test-live' };
  // A pretend Google
  const g = new WebSocket.Server({ port: 0 });
  const seen = [];
  g.on('connection', (s, req) => {
    seen.push(req.url);
    s.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.setup) { seen.push(m.setup); s.send(JSON.stringify({ setupComplete: {} })); }
      if (m.realtimeInput) {
        s.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'c1', name: 'home_snapshot', args: {} }] } }));
      }
      if (m.toolResponse) {
        seen.push(m.toolResponse);
        s.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.from([1, 0, 2, 0]).toString('base64'), mimeType: 'audio/pcm;rate=24000' } }] } } }));
        s.send(JSON.stringify({ serverContent: { turnComplete: true } }));
      }
    });
  });
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const nl = require('../core/novalive');
  const assistant = { _tools: () => [{ name: 'x', description: 'x', input_schema: { type: 'object', properties: {} } }], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async () => ({}) };
  const srv = http.createServer();
  nl.attach(srv, assistant, null);
  await new Promise((r) => srv.listen(0, r));
  const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
  const got = [];
  await new Promise((resolve, reject) => {
    c.on('open', () => c.send(Buffer.alloc(640)));
    c.on('message', (d, bin) => { const type = bin ? 'audio' : JSON.parse(String(d)).type; if (type !== 'log') got.push(type); if (got.includes('turn')) resolve(); });
    setTimeout(() => reject(new Error('timeout ' + got)), 4000);
  });
  assert.deepStrictEqual(got.slice(0, 4), ['ready', 'looking', 'audio', 'turn']);
  assert.ok(/key=K/.test(seen[0]));
  assert.strictEqual(seen[1].model, 'models/gemini-test-live');
  assert.ok(seen[1].systemInstruction.parts[0].text.includes('SNAP'));
  assert.strictEqual(seen[2].functionResponses[0].response.snapshot, 'SNAP');
  c.close(); g.close(); srv.close();
});

test('the newest live model comes first', () => {
  const { rankModels } = require('../core/novalive');
  assert.deepStrictEqual(rankModels(['gemini-2.5-flash-native-audio-preview-12-2025', 'gemini-3.1-flash-live-preview', 'gemini-4-live', 'gemini-3.8-live-extended-thinking', 'gemini-3.5-live-translate', 'lyria-live']),
    ['gemini-4-live', 'gemini-3.1-flash-live-preview', 'gemini-2.5-flash-native-audio-preview-12-2025']);
});

test('a live model that will not start gives way to the next, early speech is kept, and the chat is remembered', async () => {
  const store = require('../core/store');
  store.load().assistant = { geminiKey: 'K', liveModels: ['gemini-9-live', 'gemini-8-live'] };
  const g = new WebSocket.Server({ port: 0 });
  const setups = [], audio = [];
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.setup) { setups.push(m.setup); if (m.setup.model === 'models/gemini-9-live') return s.close(1008, 'not for this key'); return s.send(JSON.stringify({ setupComplete: {} })); }
    if (m.realtimeInput) {
      audio.push(Buffer.from(m.realtimeInput.audio.data, 'base64')[0]);
      if (audio.length % 3 === 0) {
        s.send(JSON.stringify({ serverContent: { inputTranscription: { text: 'who won ' } } }));
        s.send(JSON.stringify({ serverContent: { inputTranscription: { text: 'the cup' }, outputTranscription: { text: 'New Zealand did.' } } }));
        s.send(JSON.stringify({ serverContent: { turnComplete: true } }));
      }
    }
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  process.env.HUB_GEMINI_URL = 'http://127.0.0.1:9';
  const srv = http.createServer();
  require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async () => ({}) }, null);
  await new Promise((r) => srv.listen(0, r));
  const talk = () => new Promise((resolve, reject) => {
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'), got = [];
    c.on('open', () => [1, 2, 3].forEach((n) => c.send(Buffer.alloc(64, n))));
    c.on('message', (d) => { const m = JSON.parse(String(d)); got.push(m); if (m.type === 'turn') { c.close(); resolve(got); } });
    setTimeout(() => reject(new Error('timeout ' + JSON.stringify(got))), 4000).unref();
  });
  const got = await talk();
  assert.deepStrictEqual(setups.map((x) => x.model), ['models/gemini-9-live', 'models/gemini-8-live']);
  assert.ok(!got.some((m) => m.type === 'error'), 'the person never notices');
  assert.deepStrictEqual(audio, [1, 2, 3]);
  assert.strictEqual(got.filter((m) => m.type === 'heard').pop().text, 'who won the cup');
  await talk();
  assert.strictEqual(setups[2].model, 'models/gemini-8-live', 'the one that failed is left alone for a while');
  assert.match(setups[2].systemInstruction.parts[0].text, /They said: who won the cup\nYou said: New Zealand did\./);
  g.close(); srv.close();
});

test('a live model that never starts is swapped quickly, and a failed start keeps the request', async () => {
  const store = require('../core/store');
  process.env.HUB_LIVE_START_MS = '150';
  const setups = []; let dead = ['models/gemini-7-live'];
  const g = new WebSocket.Server({ port: 0 });
  g.on('connection', (s) => s.on('message', (d) => { const m = JSON.parse(String(d)); if (!m.setup) return; setups.push(m.setup.model); if (!dead.includes(m.setup.model)) s.send(JSON.stringify({ setupComplete: {} })); }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const nl = require('../core/novalive');
  const srv = http.createServer();
  nl.attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, { transcribe: async () => 'hey nova play christmas carols on spotify' });
  await new Promise((r) => srv.listen(0, r));
  const until = (type, tail) => new Promise((resolve, reject) => {
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
    c.on('open', () => { const a = Buffer.alloc(32000); for (let i = 0; i < 16000; i++) a.writeInt16LE(9000, i * 2); c.send(a); c.send(Buffer.alloc(32000, tail)); });
    c.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === type) { c.close(); resolve(m); } });
    setTimeout(() => reject(new Error('no ' + type)), 3000).unref();
  });
  store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-7-live' };
  const e = await until('error', 0);
  assert.strictEqual(e.text, 'play christmas carols on spotify', 'no need to say it again');
  assert.match(nl.problem().error, /in time/);
  assert.strictEqual((await until('error', 0x30)).text, '', 'still talking: listen again instead of running half a sentence');
  dead = [];
  await until('ready', 0);
  assert.strictEqual(nl.busy(), true, 'no restart for an update while somebody talks with her');
  assert.strictEqual(nl.problem(), null);
  assert.strictEqual(store.load().assistant.liveGood, 'gemini-7-live');
  delete process.env.HUB_LIVE_START_MS;
  g.close(); srv.close();
});

test('a slow live model is raced by the next, a fussy one is asked again plainly, and simple requests do not wait', async () => {
  const store = require('../core/store');
  process.env.HUB_LIVE_START_MS = '200';
  const setups = [];
  const g = new WebSocket.Server({ port: 0 });
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d)); if (!m.setup) return;
    setups.push(m.setup); const id = m.setup.model.slice(7);
    if (id === 'gemini-slow-live') return setTimeout(() => s.send(JSON.stringify({ setupComplete: {} })), 300);
    if (id === 'gemini-dead-live') return;
    if (m.setup.contextWindowCompression) return s.close(1007, 'Request contains an invalid argument.');
    s.send(JSON.stringify({ setupComplete: {} }));
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer();
  require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, { transcribe: async () => 'hey nova play carols on spotify', knows: (t) => /^play/.test(t) });
  await new Promise((r) => srv.listen(0, r));
  const first = (liveModels) => new Promise((resolve, reject) => {
    store.load().assistant = { geminiKey: 'K', liveModels }; // the list is remembered in memory, so pick it by hand
    if (liveModels.length === 1) store.load().assistant.liveModel = liveModels[0];
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'), at = Date.now();
    c.on('open', () => { const a = Buffer.alloc(32000); for (let i = 0; i < 16000; i++) a.writeInt16LE(9000, i * 2); c.send(a); c.send(Buffer.alloc(32000)); });
    c.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'ready' || m.type === 'error') { c.close(); resolve(Object.assign(m, { ms: Date.now() - at })); } });
    setTimeout(() => reject(new Error('nothing')), 3000).unref();
  });
  const fussy = await first(['gemini-fussy-live']);
  assert.strictEqual(fussy.model, 'gemini-fussy-live');
  const asked = () => setups.map((x) => [!!x.generationConfig.enableAffectiveDialog, !!x.generationConfig.thinkingConfig, !!x.contextWindowCompression]);
  assert.deepStrictEqual(asked(), [[true, true, true], [false, true, true], [false, false, true], [false, false, false]], 'one thing less each time');
  setups.length = 0; // what it won't have is remembered: asked the right way at once
  await new Promise((resolve) => { const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'); c.on('message', (d) => { if (JSON.parse(String(d)).type === 'ready') { c.close(); resolve(); } }); });
  assert.deepStrictEqual(asked(), [[false, false, false]]);
  const dead = await first(['gemini-dead-live']);
  assert.strictEqual(dead.text, 'play carols on spotify');
  assert.ok(dead.ms < 400, 'done as soon as the words are known, not after the whole wait: ' + dead.ms);
  delete process.env.HUB_LIVE_START_MS;
  g.close(); srv.close();
});

test('two live models: the first to answer wins and the slow start is not thrown away', async () => {
  // A fresh copy, so its remembered model list is this test's own.
  delete require.cache[require.resolve('../core/novalive')];
  process.env.HUB_LIVE_START_MS = '200';
  const store = require('../core/store'), seen = [];
  const g = new WebSocket.Server({ port: 0 });
  g.on('connection', (s) => s.on('message', (d) => { const m = JSON.parse(String(d)); if (!m.setup) return; seen.push(m.setup.model); if (/slow/.test(m.setup.model)) setTimeout(() => s.send(JSON.stringify({ setupComplete: {} })), 320); }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  store.load().assistant = { geminiKey: 'K', liveModels: ['gemini-slow-live', 'gemini-dead-live'] };
  const srv = http.createServer();
  require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, null);
  await new Promise((r) => srv.listen(0, r));
  const m = await new Promise((resolve) => { const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'); c.on('message', (d) => { const x = JSON.parse(String(d)); if (x.type === 'log') return; c.close(); resolve(x); }); });
  assert.deepStrictEqual([m.type, m.model], ['ready', 'gemini-slow-live']);
  assert.deepStrictEqual(seen, ['models/gemini-slow-live', 'models/gemini-dead-live']);
  delete process.env.HUB_LIVE_START_MS;
  g.close(); srv.close();
});

test('a live model that connects but hangs up, never reacts or only listens does not lose the request', async () => {
  delete require.cache[require.resolve('../core/novalive')];
  process.env.HUB_LIVE_START_MS = '200';
  const store = require('../core/store'); let got = {};
  const g = new WebSocket.Server({ port: 0 });
  g.on('connection', (s) => { let id = ''; s.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.setup) { id = m.setup.model.slice(7); return s.send(JSON.stringify({ setupComplete: {} })); }
    got[id] = (got[id] || 0) + 1;
    if (/hangup/.test(id)) return s.close(1011, 'Internal error');
    if (/listens/.test(id) && got[id] === 1) return s.send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Hey Nova, play carols on Spotify' } } }));
    if (/works/.test(id) && got[id] === 2) s.send(JSON.stringify({ serverContent: { outputTranscription: { text: 'Playing.' } } }));
  }); });
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const nl = require('../core/novalive');
  const srv = http.createServer();
  nl.attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, { transcribe: async () => 'hey nova play carols on spotify', knows: (t) => /^play/i.test(t) });
  await new Promise((r) => srv.listen(0, r));
  const ask = (liveModels) => new Promise((resolve, reject) => {
    const as = store.load().assistant = { geminiKey: 'K', liveModels }; if (liveModels.length === 1) as.liveModel = liveModels[0];
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'), logs = [];
    let quiet = null;
    c.on('open', () => { const a = Buffer.alloc(32000); for (let i = 0; i < 16000; i++) a.writeInt16LE(9000, i * 2); c.send(a); c.send(Buffer.alloc(32000)); });
    c.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'log') logs.push(m.text); if (m.type === 'said' || m.type === 'error') { clearInterval(quiet); c.close(); resolve(Object.assign(m, { logs })); } });
    setTimeout(() => reject(new Error('nothing: ' + logs)), 4000).unref();
  });
  const swapped = await ask(['gemini-hangup-live', 'gemini-works-live']);
  assert.strictEqual(swapped.type, 'said');
  assert.strictEqual(got['gemini-works-live'], 2, 'the next one gets everything said so far');
  assert.match(swapped.logs.join('|'), /gemini-hangup-live Gemini live closed: 1011 Internal error/);
  const silent = await ask(['gemini-silent-live']);
  assert.strictEqual(silent.text, 'play carols on spotify');
  assert.match(nl.problem().error, /connected but didn't react/);
  const listens = await ask(['gemini-listens-live']);
  assert.strictEqual(listens.text, 'play carols on Spotify');
  delete process.env.HUB_LIVE_START_MS;
  g.close(); srv.close();
});

test('typed and spoken questions get past retired, fussy and overloaded Gemini models', async () => {
  const store = require('../core/store'), { Assistant } = require('../core/assistant');
  const asked = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      const json = (st, o) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.method === 'GET') return json(200, { models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-9-flash'].map((n) => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) });
      const model = /models\/([^:]+):/.exec(req.url)[1], t = (JSON.parse(b).generationConfig || {}).thinkingConfig;
      asked.push([model, t || null]);
      if (model === 'gemini-2.5-flash') return json(404, { error: { message: 'no longer available' } });
      if (model === 'gemini-3.5-flash-lite') return json(503, { error: { message: 'overloaded' } });
      if (t) return json(400, { error: { message: 'Request contains an invalid argument.' } });
      json(200, { candidates: [{ content: { parts: [{ text: 'Hello' }] }, finishReason: 'STOP' }] });
    });
  });
  await new Promise((r) => srv.listen(0, r));
  process.env.HUB_GEMINI_URL = 'http://127.0.0.1:' + srv.address().port;
  store.load().assistant = { geminiKey: 'K', geminiModel: 'gemini-2.5-flash' }; // picked in settings long ago, now retired
  const a = Object.create(Assistant.prototype);
  a._bad = new Map(); a._plain = new Set();
  const body = { contents: [], generationConfig: { thinkingConfig: { thinkingBudget: 0 } } };
  assert.strictEqual((await a._postGemini('K', body, 2000, 5000)).model, 'gemini-3.8-flash');
  assert.deepStrictEqual(asked, [['gemini-2.5-flash', { thinkingBudget: 0 }], ['gemini-3.5-flash-lite', { thinkingLevel: 'MINIMAL' }], ['gemini-3.8-flash', { thinkingLevel: 'MINIMAL' }], ['gemini-3.8-flash', null]]);
  asked.length = 0;
  await a._postGemini('K', body, 2000, 5000);
  assert.deepStrictEqual(asked, [['gemini-3.8-flash', null]], 'next time it goes straight to the one that works');
  assert.strictEqual(await a.writeDown(Buffer.alloc(3200), 16000), 'Hello');
  a._refreshModels('K');
  await new Promise((r) => setTimeout(r, 100));
  assert.deepStrictEqual(store.load().assistant.geminiModels, ['gemini-9-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  srv.close();
});

// The wall's side of the conversation, run with pretend browser parts.
function wall(peak, kept) {
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const h = { sent: [], asked: [], notes: [], text: '', t: 0, now: 1e6, tap: null, before: 0, starts: [], stops: 0, gains: [], timers: [], kept: kept || {} };
  class WS { constructor() { this.readyState = 0; h.ws = this; } send(b) { h.sent.push(new Int16Array(b)); } close() { this.readyState = 3; } }
  class AC { get currentTime() { return h.t; } resume() {} close() {} createBuffer(c, n, r) { return { duration: n / r, copyToChannel() {} }; } createGain() { const g = { gain: {}, connect() {} }; h.gains.push(g.gain); return g; } createBufferSource() { return { connect() {}, start(t) { h.starts.push(+(t - h.t).toFixed(2)); }, stop() { h.stops++; } }; } }
  const win = { WebSocket: WS, AudioContext: AC, HubVoice: { diag: () => ({ micPeak: peak, micMode: h.mode }), note: (t) => h.notes.push(t), called: (t) => /nova/i.test(t), _afterWake: (t) => { const m = /hey nova ?(.*)/.exec(t); return m ? m[1] : null; }, tapStart: (fn, before) => { h.tap = fn; h.before = before; fn(new Float32Array(2048).fill(0.3), 16000, true); }, tapStop() {} } };
  const D = { now: () => h.now };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'nova-live.js'), 'utf8'), { window: win, WebSocket: WS, HubVoice: win.HubVoice, location: { protocol: 'http:', host: 'x' }, Date: D, setInterval: (fn) => { h.tick = fn; return 1; }, clearInterval() {}, setTimeout: (fn, ms) => h.timers.push({ fn, ms }), clearTimeout(i) { if (h.timers[i - 1]) h.timers[i - 1].fn = null; }, localStorage: { getItem: (k) => h.kept[k] || null, setItem: (k, v) => { h.kept[k] = v; } }, Int16Array, Float32Array, Uint8Array, ArrayBuffer, Math, JSON, String,
    fetch: (url, o) => { h.asked.push([url, o.body.byteLength]); return Promise.resolve({ json: () => Promise.resolve({ ok: true, text: h.text }) }); } });
  h.live = win.NovaLive;
  h.block = (level) => { h.now += 128; h.t += 0.128; h.tap(new Float32Array(2048).fill(level), 16000); };
  h.loud = () => h.sent.filter((b) => b[0] !== 0).length;
  return h;
}

test('words said before the connection opens are sent, not lost', () => {
  const h = wall(0.02);
  assert.ok(h.live.begin({ before: 4 }));
  assert.strictEqual(h.before, 4);
  h.block(0.02);
  assert.strictEqual(h.sent.length, 0);
  h.ws.readyState = 1; h.ws.onopen();
  assert.strictEqual(h.sent.length, 2);
  assert.ok(Math.abs(h.sent[0][0] / 32767 - 0.3) < 0.01, 'the first words go up as they were');
  assert.ok(h.sent[1][0] / 32767 > 0.12, 'a quiet microphone is lifted from the first block');
});

test('the hub starts getting ready at the first sound of her name, and that head start is used', () => {
  const h = wall(0.05), got = [];
  h.live.warm(); const first = h.ws; h.live.warm(); assert.strictEqual(h.ws, first, 'one at a time');
  first.readyState = 1; first.onopen(); first.onmessage({ data: JSON.stringify({ type: 'ready', model: 'm' }) });
  assert.strictEqual(h.sent.length, 0, 'no sound leaves before it is certain'); assert.strictEqual(h.live.active(), false);
  h.live.begin({ onReady: () => got.push('ready') });
  assert.strictEqual(h.ws, first); assert.deepStrictEqual(got, ['ready']); assert.strictEqual(h.sent.length, 1);
  // Not wanted after all: closed at once, and only a few an hour.
  const n = wall(0.05); let opened = 0, last = null;
  for (let i = 0; i < 20; i++) { n.now += 10000; n.live.warm(); if (n.ws !== last) { opened++; last = n.ws; } n.live.cool(); assert.strictEqual(n.ws.readyState, 3); }
  assert.strictEqual(opened, 6);
  // It fell over before it was needed: a new one, as always.
  const k = wall(0.05); k.live.warm(); const gone = k.ws; gone.readyState = 3; gone.onclose(); k.live.begin({}); assert.notStrictEqual(k.ws, gone);
});

test('the tablet tells the hub that something was asked, once, and how long the answer took', () => {
  const h = wall(0.05), told = () => h.sent.filter((x) => x.length === 0 || x.spoke).length;
  h.live.begin({}); h.ws.send = (b) => h.sent.push(typeof b === 'string' ? { spoke: JSON.parse(b).type === 'spoke', length: 1 } : new Int16Array(b));
  h.ws.readyState = 1; h.ws.onopen();
  for (let i = 0; i < 8; i++) h.block(0.001); assert.strictEqual(told(), 0, 'a quiet room is nothing');
  for (let i = 0; i < 10; i++) h.block(0.2); assert.strictEqual(told(), 1);
  for (let i = 0; i < 8; i++) h.block(0.001);
  h.ws.onmessage({ data: new ArrayBuffer(960) });
  assert.ok(h.notes.some((n) => n === 'she answered 1.0s after you finished'), h.notes.join('|'));
});

// Seen on the real tablet: "Hey Nova, set a 10-second timer", then 20 seconds of nothing, and she woke again having forgotten it.
test('live voice that never starts: what was said is done within seconds, once, without asking again', async () => {
  const settle = () => new Promise((r) => setImmediate(r));
  for (const connected of [false, true]) {
    const h = wall(0.05), fails = [];
    h.text = 'Hey Nova. Set a 10-second timer.';
    h.live.begin({ onFail: (why, words) => fails.push([why, words]) });
    if (connected) { h.ws.readyState = 1; h.ws.onopen(); }
    const began = h.now;
    for (let i = 0; i < 14; i++) { h.block(0.2); h.tick(); }
    assert.strictEqual(h.asked.length, 0, 'not while you are still talking');
    while (!h.asked.length && h.now - began < 20000) { h.block(0.001); h.tick(); }
    assert.ok(h.now - began < 4500, 'took ' + (h.now - began));
    h.tick(); await settle(); await settle(); h.tick();
    assert.strictEqual(h.asked.length, 1);
    assert.deepStrictEqual(fails, [[connected ? 'Gemini was slow to start' : 'the hub didn\'t answer', 'set a 10 second timer']]);
    assert.strictEqual(h.live.active(), false);
  }
  // She starts while it is being written down: she has it, and it isn't done twice.
  const h = wall(0.05), fails = [];
  h.text = 'Hey Nova, set a timer'; h.live.begin({ onFail: () => fails.push(1) }); h.ws.readyState = 1; h.ws.onopen();
  for (let i = 0; i < 40 && !h.asked.length; i++) { h.block(i < 5 ? 0.2 : 0.001); h.tick(); }
  assert.strictEqual(h.asked.length, 1);
  h.ws.onmessage({ data: JSON.stringify({ type: 'ready', model: 'm' }) });
  await settle(); await settle();
  assert.strictEqual(fails.length, 0); assert.ok(h.live.active());
  // A noisy room never goes quiet: it doesn't wait for ever.
  const n = wall(0.05); n.live.begin({}); const t0 = n.now;
  while (!n.asked.length && n.now - t0 < 20000) { n.block(0.2); n.tick(); }
  assert.ok(n.now - t0 < 9000);
});

test('a timer is understood with a dash in it', () => {
  const { parse } = require('../core/intents');
  for (const [t, s] of [['set a 10-second timer', 10], ['Set a 30-second timer.', 30], ['set a ten-second timer', 10], ['set a 5-minute timer', 300], ['set a 10 second timer', 10]]) {
    const r = parse(t, { devices: [], rooms: [], scenes: [] });
    assert.strictEqual(r.intent, 'timer_set', t); assert.strictEqual(r.seconds, s, t);
  }
});

test('Nova does not interrupt herself with her own echo, but you can', () => {
  const h = wall(0.05);
  h.live.begin({}); h.ws.readyState = 1; h.ws.onopen();
  h.ws.onmessage({ data: JSON.stringify({ type: 'ready', model: 'm' }) });
  h.ws.onmessage({ data: new ArrayBuffer(24000 * 2 * 10) }); // ten seconds of her talking
  const before = h.loud();
  for (let i = 0; i < 20; i++) h.block(0.012);
  assert.strictEqual(h.loud(), before, 'only silence goes up while she talks');
  h.block(0.1); h.block(0.1); for (let i = 0; i < 12; i++) h.block(0.012);
  assert.strictEqual(h.loud(), before, 'a plate that is put down is not somebody talking');
  for (let i = 0; i < 4; i++) h.block(0.1);
  assert.ok(h.loud() >= before + 4, 'talking over her gets through, from the first word');
});

test('live voice: the PIN pad and a page to open are passed on to the screen', async () => {
  const store = require('../core/store'), told = [], got = [];
  store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-test-live' };
  const g = new WebSocket.Server({ port: 0 });
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.setup) s.send(JSON.stringify({ setupComplete: {} }));
    if (m.realtimeInput) s.send(JSON.stringify({ toolCall: { functionCalls: [{ id: '1', name: 'unblock', args: {} }, { id: '2', name: 'page', args: {} }] } }));
    if (m.toolResponse) { told.push(m.toolResponse); s.send(JSON.stringify({ serverContent: { turnComplete: true } })); }
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer();
  require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => '', _needsConfirm: () => null, _runTool: async (n) => { if (n === 'page') return { done: 'Opened', page: 'calendar' }; throw Object.assign(new Error('Put in the PIN'), { pin: { id: 'h', what: 'unblock PS5' } }); } }, null);
  await new Promise((r) => srv.listen(0, r));
  const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
  await new Promise((ok, no) => {
    c.on('open', () => c.send(Buffer.alloc(640)));
    c.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(String(d)); got.push(m); if (m.type === 'turn') ok(); });
    setTimeout(() => no(new Error('timeout')), 4000);
  });
  assert.strictEqual(got.find((m) => m.type === 'pin').pin.what, 'unblock PS5');
  assert.strictEqual(got.find((m) => m.type === 'page').page, 'calendar');
  assert.strictEqual(told[0].functionResponses[0].response.needs_pin, 'Put in the PIN');
  c.close(); g.close(); srv.close();
});

// Seen on the real tablet: "Hey Nova", a beep, and then "I'd love to get to know you".
test('hearing only her name, Nova waits instead of making small talk, and then answers the request', async () => {
  delete require.cache[require.resolve('../core/novalive')];
  const store = require('../core/store'); store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-chatty-live' };
  const g = new WebSocket.Server({ port: 0 }), talk = (s, t, n) => { s.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(4, n).toString('base64') } }] }, outputTranscription: { text: t } } })); };
  const hears = (s, t) => s.send(JSON.stringify({ serverContent: { inputTranscription: { text: t } } })), over = (s) => s.send(JSON.stringify({ serverContent: { turnComplete: true } }));
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
    const n = Buffer.from(m.realtimeInput.audio.data, 'base64')[0];
    if (n === 1) { hears(s, 'Hey, Nova.'); talk(s, 'I\'d love to get to know you.', 1); over(s); }
    if (n === 2) { talk(s, 'Too early', 2); setTimeout(() => { hears(s, 'Hey Nova'); over(s); }, 60); } // her words overtook what was heard
    if (n === 3) { hears(s, 'Hey Nova'); talk(s, 'It is ', 3); hears(s, ' what time is it'); talk(s, 'half past six.', 3); over(s); }
    if (n === 5) { hears(s, 'Hey Nova'); talk(s, 'It is Tuesday.', 5); setTimeout(() => { hears(s, ' what day is it'); over(s); }, 700); } // the written words come long after the answer
    if (n === 4) { talk(s, 'Nobody wrote down what I heard.', 4); setTimeout(() => over(s), 900); }
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const nl = require('../core/novalive'), srv = http.createServer();
  nl.attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, null);
  await new Promise((r) => srv.listen(0, r));
  const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'); let got = [], turn = null;
  c.on('message', (d, bin) => { if (bin) return got.push('audio' + d[0]); const m = JSON.parse(String(d)); if (m.type === 'said') got.push(m.text); if (m.type === 'turn') turn(); });
  await new Promise((r) => c.on('open', r));
  const say = async (n) => { got = []; const p = new Promise((r) => { turn = r; }); c.send(Buffer.alloc(8, n)); await p; return got; };
  assert.deepStrictEqual(await say(1), []);
  assert.deepStrictEqual(await say(2), []);
  assert.deepStrictEqual(await say(3), ['audio3', 'It is ', 'audio3', 'half past six.']);
  assert.deepStrictEqual(await say(4), ['audio4', 'Nobody wrote down what I heard.']);
  c.send('{"type":"spoke"}'); // the tablet heard someone talking after her name
  const turned = say(5); await new Promise((r) => setTimeout(r, 200));
  assert.deepStrictEqual(got, ['audio5', 'It is Tuesday.'], 'she answers at once'); await turned;
  c.close(); g.close(); srv.close();
  for (const t of ['Hey Nova', 'hey nova, nova!', 'Hey, know her', 'Hey']) assert.ok(nl.onlyName(t), t);
  for (const t of ['', 'Hey Nova lights off', 'hello there', 'I know her', 'stop']) assert.ok(!nl.onlyName(t), t);
});

test('asked for carols, the live voice may not switch the Christmas tree on', async () => {
  delete require.cache[require.resolve('../core/novalive')];
  const store = require('../core/store'); store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-tree-live' };
  const g = new WebSocket.Server({ port: 0 }), ran = [], answers = []; let words = '';
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
    if (m.toolResponse) { answers.push(m.toolResponse.functionResponses[0].response); return s.send(JSON.stringify({ serverContent: { turnComplete: true } })); }
    s.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'a', name: 'control_device', args: { device_id: 'tree', action: 'power', value: true } }] } }));
    setTimeout(() => s.send(JSON.stringify({ serverContent: { inputTranscription: { text: words } } })), 60); // written down a moment later
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer();
  require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async (n) => { ran.push(words); return {}; } }, null);
  await new Promise((r) => srv.listen(0, r));
  for (const [t, runs] of [['Hey Nova, play some Christmas carols on Spotify', 0], ['Hey Nova, turn on the Christmas tree', 1], ['Hey Nova, put on the lamp', 1], ['Hey Nova, play carols and turn on the tree', 1]]) {
    words = t; ran.length = 0;
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
    await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (!bin && JSON.parse(String(d)).type === 'turn') ok(); }); });
    c.close(); assert.strictEqual(ran.length, runs, t);
  }
  assert.match(answers[0].error, /play_media with query "christmas carols" and service spotify/);
  g.close(); srv.close();
});

test('the heat pump: its dial comes up at once, nobody waits for its answer in silence, and a failure is still told', async () => {
  delete require.cache[require.resolve('../core/novalive')]; process.env.HUB_LIVE_SLOW_MS = '80';
  const store = require('../core/store'); store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-warm-live' };
  const g = new WebSocket.Server({ port: 0 }), devs = { pump: { id: 'pump', name: 'Heat pump', kind: 'climate', state: {} }, lamp: { id: 'lamp', name: 'Lamp', kind: 'light', state: {} } }; let call, words, answer, told, takes, fails;
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
    if (m.realtimeInput && m.realtimeInput.text) { told = m.realtimeInput.text; return; }
    if (m.toolResponse) { answer = { r: m.toolResponse.functionResponses[0].response, at: Date.now() }; return s.send(JSON.stringify({ serverContent: { turnComplete: true } })); }
    if (words) s.send(JSON.stringify({ serverContent: { inputTranscription: { text: words } } })); s.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'a', name: 'control_device', args: call }] } })); call.at = Date.now();
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer(), a = { registry: { get: (id) => devs[id] }, _tools: () => [], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async (n, i) => { await new Promise((r) => setTimeout(r, takes)); if (fails) throw new Error('it is not answering'); return { done: 'ok' }; } };
  require('../core/novalive').attach(srv, a, null);
  await new Promise((r) => srv.listen(0, r));
  const run = async (o, stay) => {
    call = { device_id: o.id, action: o.action || 'power', value: o.value }; words = o.words; takes = o.takes || 0; fails = o.fails; told = undefined; const dials = [], done = [];
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
    await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(String(d)); if (m.type === 'devices') dials.push(m.want); if (m.type === 'done') done.push(m.text); if (m.type === 'turn') ok(); }); });
    if (stay) await new Promise((r) => setTimeout(r, stay));
    c.close(); return { dials, done, r: answer.r, ms: answer.at - call.at };
  };
  // No waiting for the words in writing: the heat pump can't be mistaken for a song. (A lamp does wait for them, 0.4 s at most.)
  let x = await run({ id: 'pump', value: true }); assert.deepStrictEqual([x.dials, x.r], [[{ on: true }], { done: 'ok' }]); assert.ok(x.ms < 200, 'took ' + x.ms);
  x = await run({ id: 'lamp', value: true }); assert.deepStrictEqual(x.dials, []); assert.ok(x.ms > 350, 'took ' + x.ms);
  x = await run({ id: 'lamp', value: true, words: 'Hey Nova, turn on the lamp' }); assert.ok(x.ms < 200, 'took ' + x.ms);
  assert.deepStrictEqual((await run({ id: 'pump', value: false })).dials, [], 'not when it goes off');
  assert.deepStrictEqual((await run({ id: 'pump', action: 'climate', value: { targetTemperature: 23 } })).dials, [{ on: true, targetTemperature: 23 }]);
  x = await run({ id: 'pump', value: true, takes: 400 }, 500); assert.deepStrictEqual([x.r, x.done, told], [{ ok: true, still_being_done: true }, ['ok'], undefined]); assert.ok(x.ms < 300, 'took ' + x.ms);
  x = await run({ id: 'pump', value: true, takes: 300, fails: true }, 400); assert.deepStrictEqual(x.dials, [{ on: true }, {}]); assert.match(x.done[0], /Heat pump didn't do it: it is not answering/); assert.match(told, /did not do it after all/);
  x = await run({ id: 'pump', value: true, fails: true }); assert.deepStrictEqual(x.r, { error: 'it is not answering' });
  g.close(); srv.close(); delete process.env.HUB_LIVE_SLOW_MS;
});

test('what cannot be an introduction is not held back', () => {
  const m = require('../core/novalive').mayIntroduce;
  for (const t of ['', 'I', 'I\u2019m your', 'Hi there', 'Hello', 'How can', 'What can', 'Sure, how', 'Okay, I', 'It']) assert.ok(m(t), t);
  for (const t of ['It is', 'Done, the', 'Turning it', 'Half past', 'The heat pump', 'Tomorrow will']) assert.ok(!m(t), t);
});

test('two stray words are not a song: Spotify only opens when someone asked for something to be played', async () => {
  const M = require('../core/media');
  for (const t of ['white hour', 'a white hour then', 'hey november', 'three o clock']) assert.ok(!M.askedToPlay(t), t);
  for (const t of ['', 'play white hour', 'put on some adele', 'can i hear some jazz', 'lay adele', 'christmas carols', 'adele on spotify', 'i want to listen to adele']) assert.ok(M.askedToPlay(t), t);
  assert.ok(M.askedToPlay('white hour', 'What would you like me to play?')); assert.ok(!M.askedToPlay('white hour', 'Sorry, I didn\'t hear that.'));
  delete require.cache[require.resolve('../core/novalive')];
  require('../core/store').load().assistant = { geminiKey: 'K', liveModel: 'gemini-stray-live' };
  const g = new WebSocket.Server({ port: 0 }), ran = [], answers = []; let turns = [];
  g.on('connection', (s) => { let i = 0; s.on('message', (d) => {
    const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
    if (m.toolResponse) { answers.push(m.toolResponse.functionResponses[0].response); return s.send(JSON.stringify({ serverContent: { outputTranscription: { text: 'Do you want me to play White Hour?' }, turnComplete: true } })); }
    s.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'a', name: 'play_media', args: { query: 'White Hour' } }] } }));
    const t = turns[i++]; setTimeout(() => s.send(JSON.stringify({ serverContent: { inputTranscription: { text: t } } })), 60);
  }); });
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer();
  require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async (n, i) => { ran.push(i.query); return {}; } }, null);
  await new Promise((r) => srv.listen(0, r));
  for (const [said, runs] of [[['white hour'], 0], [['Hey Nova, white hour'], 0], [['Hey Nova, play white hour'], 1], [['white hour', 'yes please'], 1]]) {
    turns = said; ran.length = 0;
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'); let n = 0;
    await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (bin || JSON.parse(String(d)).type !== 'turn') return; if (++n < said.length) c.send(Buffer.alloc(8, 1)); else ok(); }); });
    c.close(); assert.strictEqual(ran.length, runs, said.join(' / '));
  }
  assert.match(answers[0].error, /nobody asked for music/);
  g.close(); srv.close();
});

test('woken by mistake, she does not introduce herself; asked who she is, she does', async () => {
  delete require.cache[require.resolve('../core/novalive')];
  require('../core/store').load().assistant = { geminiKey: 'K', liveModel: 'gemini-intro-live' };
  const g = new WebSocket.Server({ port: 0 }); let turn = null;
  g.on('connection', (s) => s.on('message', async (d) => {
    const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
    const out = (o) => s.send(JSON.stringify({ serverContent: o })), sound = { modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(8, 2).toString('base64') } }] } };
    if (turn.heard) out({ inputTranscription: { text: turn.heard } });
    out(sound); await new Promise((r) => setTimeout(r, turn.late || 20));
    out({ outputTranscription: { text: turn.says } }); out(sound); out({ turnComplete: true });
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer();
  require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async () => ({}) }, null);
  await new Promise((r) => srv.listen(0, r));
  const intro = 'I\u2019m your smart hub, how can I help you today?';
  for (const [t, sounds, cut] of [[{ heard: 'and then we went to town', says: intro }, 0, false], [{ heard: '', says: intro }, 0, false], [{ heard: '', says: 'No speech detected.' }, 0, false], [{ heard: '<noise>', says: 'No speech detected.' }, 0, false], [{ heard: '', says: 'Sorry, I didn\u2019t catch that.' }, 0, false], [{ heard: 'Hey Nova', says: intro }, 0, false], [{ heard: 'over there', says: intro, late: 700 }, 0, false], [{ heard: 'over there', says: intro, late: 1200 }, 2, false], // (known too late: she finishes her sentence)
   
    [{ heard: 'Hey Nova, who are you?', says: intro }, 2, false], [{ heard: 'Hey Nova, good morning', says: intro }, 2, false], [{ heard: 'Hey Nova, how warm is it?', says: 'It is 21 degrees.' }, 2, false]]) {
    turn = t; let n = 0, stopped = false;
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
    await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (bin) return n++; const x = JSON.parse(String(d)); if (x.type === 'interrupted') stopped = true; if (x.type === 'turn') setTimeout(ok, 50); }); });
    c.close(); assert.deepStrictEqual([n, stopped], [sounds, cut], JSON.stringify(t));
  }
  g.close(); srv.close();
});

test('she never talks to fill a silence, to herself or to another assistant, and the conversation ends', async () => {
  delete require.cache[require.resolve('../core/novalive')]; const N = require('../core/novalive');
  for (const t of ['So I\u2019m listening.', 'I am right here whenever you\u2019re ready.', 'Continue to be present.', 'Standing by for your instructions.', 'I am indeed. Glad we\u2019re on the same page.', 'Glad we\u2019re on the same page.', 'Just let me know when you\u2019re ready. And I\u2019ll be here waiting.', 'Still right here, ready.', 'And ready when you are.']) assert.ok(N.idling(t, 'hm'), t);
  for (const t of ['I\u2019ll remind you when you\u2019re home.', 'I\u2019m here. The lounge lights are off.', 'Do you want me to unlock the door? Just say yes.', 'I\u2019m still waiting for the washing machine to finish.', 'Your timer is ready.', 'Dinner is ready at six.', 'Done, lounge lights are off.', 'Okay.', 'The TV is on standby.']) assert.ok(!N.idling(t, 'hm'), t);
  assert.ok(!N.idling('Yes, I\u2019m here.', 'Hey Nova, are you there?'));
  for (const t of ['No speech detected.', 'No speech was detected in the audio.', 'There was no clear speech.', 'no speech', 'Silence.', 'I\u2019m sorry, no audio detected.']) assert.ok(N.idling(t, '') && N.nobodySpoke(t, 'hm', true), t);
  for (const t of ['Sorry, say that again?', 'Sorry, I didn\u2019t catch that. Could you say that again?', 'I didn\u2019t hear anything.']) assert.deepStrictEqual([N.nobodySpoke(t, '', false), N.nobodySpoke(t, 'mumble mumble', false), N.nobodySpoke(t, '', true)], [true, false, false], t);
  for (const t of ['No sound from the TV? Try the volume.', 'No, the lights are off.', 'There is no rain today.', 'No words can describe it.', 'Nothing is on.', 'Sorry, I can\u2019t find that song.']) assert.ok(!N.nobodySpoke(t, '', false), t);
  assert.ok(N.echoOf('the lounge lights are off now', 'Done, the lounge lights are off now.') && !N.echoOf('turn the kitchen lights on', 'Done, the lounge lights are off now.') && !N.echoOf('yes', 'Yes or no?'));
  require('../core/store').load().assistant = { geminiKey: 'K', liveModel: 'gemini-idle-live' };
  const g = new WebSocket.Server({ port: 0 }), wait = (ms) => new Promise((r) => setTimeout(r, ms)); let turns = [];
  g.on('connection', (s) => { let i = 0; s.on('message', async (d) => {
    const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} })); const t = turns[i++]; if (!t) return;
    const out = (o) => s.send(JSON.stringify({ serverContent: o })), sound = { modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(8, 2).toString('base64') } }] } };
    out({ inputTranscription: { text: t[0] } }); out(sound); await wait(20); out({ outputTranscription: { text: t[1] } }); out(sound); out({ turnComplete: true });
  }); });
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const srv = http.createServer(); N.attach(srv, { _tools: () => [], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async () => ({}) }, null); await new Promise((r) => srv.listen(0, r));
  const real = ['Hey Nova, how warm is it?', 'It is 21 degrees outside.'];
  for (const [list, sounds, ended] of [
    [[real, ['ready when you are', 'Standing by for your instructions.'], ['great, just tell me', 'I am right here whenever you\u2019re ready.']], [2, 2, 2], true], // another assistant in the room
    [[real, ['it is 21 degrees outside', 'Yes, lovely and warm today.'], ['and tomorrow', 'Tomorrow will be 19.']], [2, 2, 4], false], // her own voice, and then a person
    [[real, ['and tomorrow', 'I\u2019ll have a look. It will be 19.'], ['thanks', 'Okay.']], [2, 4, 6], false]]) {
    turns = list; let n = 0, over = false; const got = [], c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
    await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (bin) return n++; const x = JSON.parse(String(d)); if (x.type === 'end') over = x.reason; if (x.type === 'turn') setTimeout(() => { got.push(n); if (got.length < list.length) c.send(Buffer.alloc(8, 1)); else setTimeout(ok, 500); }, 40); }); });
    c.close(); assert.deepStrictEqual([got, !!over], [sounds, ended], JSON.stringify(list));
  }
  g.close(); srv.close();
});

// "She says something and it cuts out before she finishes" (27 December 2026).
test('her own loud voice, straight out of the speaker beside the microphone, never cuts her off; you still can', () => {
  for (const mode of ['plain', 'filtered']) for (const share of [0.1, 0.5, 0.9]) {
    const h = wall(0.05); h.mode = mode; h.live.begin({}); h.ws.readyState = 1; h.ws.onopen(); h.ws.onmessage({ data: JSON.stringify({ type: 'ready', model: 'm' }) });
    // Twelve seconds of talk: words of half a second to a second, soft and loud, with breaths between them.
    const v = new Int16Array(24000 * 12), at = (t) => (t % 3.1 < 0.5 ? 0.01 : t % 3.1 < 1.2 ? 0.3 : t % 3.1 < 1.4 ? 0.02 : t % 3.1 < 2.6 ? 0.8 : 0.25); for (let i = 0; i < v.length; i++) v[i] = at(i / 24000) * 32767;
    h.t = 0.1; h.ws.onmessage({ data: v.buffer }); const t0 = h.t + 0.15; h.sent.length = 0;
    for (let i = 0; i < 80; i++) h.block(Math.max(0.004, share * at(Math.max(0, h.t + 0.128 - t0 - 0.12))));
    assert.strictEqual(h.loud(), 0, mode + ' ' + share + ': that was all her own');
    if (share < 0.9) { for (let i = 0; i < 8; i++) h.block(1); assert.ok(h.loud() >= 4, mode + ' ' + share + ': you, louder'); }
  }
});

test('woken by mistake: silently gone if nobody called her, and never cut off in the middle of a sentence', () => {
  const start = () => { const h = wall(0.05), o = { h, ended: null, say: (m) => h.ws.onmessage && h.ws.onmessage({ data: m.byteLength ? m : JSON.stringify(m) }) }; h.live.begin({ onEnd: (w) => { o.ended = w; } }); h.ws.readyState = 1; h.ws.onopen(); o.say({ type: 'ready', model: 'm' }); return o; }, voice = new Int16Array(24000).buffer;
  let o = start(); o.h.live.doubt('and then he said'); o.say({ type: 'heard', text: 'and then he said it was fine' }); o.say(voice); assert.match(o.ended, /not meant/); assert.ok(!o.h.live.playing(), 'not a word');
  for (const t of ['Hey Noah, what is the time', 'hey nova what is the time']) { o = start(); o.h.live.doubt('over there'); o.say({ type: 'heard', text: t }); o.say(voice); assert.strictEqual(o.ended, null, t); assert.ok(o.h.live.playing()); }
  o = start(); o.h.live.doubt(''); o.say(voice); assert.match(o.ended, /not meant/, 'nobody said a word'); assert.ok(!o.h.live.playing());
  o = start(); o.h.live.doubt(''); for (let i = 0; i < 5; i++) o.h.block(0.2); o.say(voice); assert.strictEqual(o.ended, null, 'somebody has talked since'); o = start(); o.h.live.doubt(''); o.say({ type: 'heard', text: 'what is the time' }); o.say(voice); assert.strictEqual(o.ended, null);
  o = start(); o.h.live.doubt('over there'); o.say({ type: 'done', text: 'Lights off' }); o.say({ type: 'heard', text: 'lights off' }); o.say(voice); assert.strictEqual(o.ended, null, 'she did something: she says so');
  o = start(); o.say(voice); o.h.live.doubt('over there'); o.say({ type: 'heard', text: 'over there' }); o.say(voice); assert.strictEqual(o.ended, null, 'talking already');
  o = start(); o.h.live.leave(); assert.strictEqual(o.ended, 'stopped', 'nothing said yet: gone at once');
  o = start(); o.say(voice); o.h.live.leave(); assert.strictEqual(o.ended, null); o.h.sent.length = 0; o.h.block(0.5); o.h.block(0.5); assert.strictEqual(o.h.sent.length, 0, 'she listens to nobody any more'); o.say(voice); assert.ok(o.h.live.playing()); o.say({ type: 'turn' }); assert.strictEqual(o.ended, 'stopped'); assert.ok(o.h.live.playing(), 'and still gets to the end');
});

test('the last of her own voice, still in the room as the sound ends, is not taken for you; you are, at once', () => {
  const start = () => { const h = wall(0.05); h.live.begin({}); h.ws.readyState = 1; h.ws.onopen(); h.ws.onmessage({ data: JSON.stringify({ type: 'ready', model: 'm' }) }); h.ws.onmessage({ data: new Int16Array(14400).buffer }); for (let i = 0; i < 6; i++) h.block(0.008); h.sent.length = 0; return h; };
  const a = start(); a.block(0.008); a.block(0.008); assert.strictEqual(a.live.playing(), false); assert.strictEqual(a.loud(), 0, 'her echo'); for (let i = 0; i < 6; i++) a.block(0.008); assert.ok(a.loud() > 0, 'half a second later everything counts again');
  const b = start(); b.block(0.2); b.block(0.2); assert.ok(b.loud() >= 2, 'a person answering straight away: nothing of it is lost');
  const c = start(); c.ws.onmessage({ data: JSON.stringify({ type: 'done', text: 'Planned' }) }); c.ws.onmessage({ data: new Int16Array(24000).buffer }); for (let i = 0; i < 3; i++) c.block(0.2); assert.strictEqual(c.loud(), 0, 'a bang while she says it is done doesn\'t cut that off'); for (let i = 0; i < 4; i++) c.block(0.2); assert.ok(c.loud() > 0, 'somebody who goes on talking does');
});

test('"block the kids in 20 minutes" is a block then, whatever the live voice makes of it: a timer that rings, or a plan the wrong way round', async () => {
  delete require.cache[require.resolve('../core/novalive')];
  const store = require('../core/store'); store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-block-live' };
  const { Assistant } = require('../core/assistant'), sec = require('../core/security'), had = store.load().security; sec.setPin('4321');
  const kids = { id: 'kids', name: 'Kids Devices', kind: 'internet', adapter: 'eero', caps: ['onoff'], state: { on: true }, online: true }, reg = { adapters: {}, list: () => [kids], get: (id) => (id === 'kids' ? kids : undefined), refresh: async () => {}, action: async () => {} };
  const plans = [], rung = [], T = { addAction: (seconds, label, spec) => { const t = { id: 't' + plans.length, seconds, label, spec }; plans.push(t); return t; }, add: (seconds, label) => { rung.push(label); return { id: 'r', seconds, label }; }, list: () => plans, cancel: () => 0 };
  const g = new WebSocket.Server({ port: 0 }), answers = []; let words = '', call = null;
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
    if (m.toolResponse) { answers.push(m.toolResponse.functionResponses[0].response); return s.send(JSON.stringify({ serverContent: { turnComplete: true } })); }
    if (!call) return; const c = call; call = null; s.send(JSON.stringify({ toolCall: { functionCalls: [Object.assign({ id: 'a' }, c)] } })); setTimeout(() => s.send(JSON.stringify({ serverContent: { inputTranscription: { text: words } } })), 60);
  }));
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const auto = { list: () => ({ scenes: [], schedules: [] }), scene: () => null, describeSchedule: () => '' }, srv = http.createServer();
  try {
    await new Promise((r) => srv.listen(0, r));
    for (const [t, name, args, want] of [['Hey Nova, set a lock the kids\' devices in 20 minutes', 'set_timer', { seconds: 1200, label: 'Kids devices' }, 1], ['Hey Nova, block the kids in 20 minutes', 'do_later', { seconds: 1200, label: 'Kids', device_id: 'kids', action: 'power', value: true }, 1], ['Hey Nova, set a timer for 20 minutes', 'set_timer', { seconds: 1200 }, 0]]) {
      words = t; call = { name, args }; plans.length = rung.length = answers.length = 0; srv.removeAllListeners('upgrade'); require('../core/novalive').attach(srv, new Assistant(reg, auto, null, null, T), null);
      const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
      await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (!bin && JSON.parse(String(d)).type === 'turn') ok(); }); }); c.close();
      assert.deepStrictEqual([plans.map((p) => [p.seconds, p.spec.steps]), rung.length], want ? [[[1200, [{ deviceId: 'kids', action: 'power', value: false }]]], 0] : [[], 1], t); assert.ok(answers[0].done && !answers[0].error, JSON.stringify(answers[0]));
    }
    // No time was said: she has to ask, and doesn't take the time of the timer that's running already.
    for (const [name, args] of [['set_timer', { seconds: 900, label: 'Block kids' }], ['do_later', { seconds: 900, label: 'Block kids', device_id: 'kids', blocked: true }]]) {
      words = 'Hey Nova, set a timer to block the kids\' devices'; call = { name, args }; plans.length = rung.length = answers.length = 0; srv.removeAllListeners('upgrade'); require('../core/novalive').attach(srv, new Assistant(reg, auto, null, null, T), null);
      const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
      await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (!bin && JSON.parse(String(d)).type === 'turn') ok(); }); }); c.close();
      assert.deepStrictEqual([plans.length, rung.length], [0, 0], name); assert.match(answers[0].error, /did not say when/);
    }
    // A question about a phone, or something half heard, never blocks it.
    const did = [], br = { id: 'eero-account', name: 'eero', kind: 'bridge', adapter: 'eero', state: { clients: [{ mac: 'm1', name: 'Mias Phone' }] } }, reg2 = Object.assign({}, reg, { get: (id) => (id === 'kids' ? kids : id === 'eero-account' ? br : undefined), action: async (id, a, v) => { did.push([id, a, v && v.mac ? v.paused : v]); if (id === 'kids') kids.state.on = v; } });
    for (const [t, name, args, want] of [['Hey Nova, is Mia\'s phone online?', 'block_wifi_device', { wifi_mac: 'm1' }, []], ['Hey Nova, where is Mia\'s phone?', 'block_wifi_device', { wifi_mac: 'm1', blocked: true }, []], ['Hey Nova, what are the kids up to?', 'control_device', { device_id: 'kids', action: 'power', value: false }, []],
      ['Hey Nova, block Mia\'s phone', 'block_wifi_device', { wifi_mac: 'm1' }, [['eero-account', 'pauseClient', true]]], ['Hey Nova, turn the kids\' internet off', 'control_device', { device_id: 'kids', action: 'power', value: false }, 'asks']]) {
      words = t; call = { name, args }; did.length = answers.length = 0; srv.removeAllListeners('upgrade'); require('../core/novalive').attach(srv, new Assistant(reg2, auto, null, null, T), null);
      const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live');
      await new Promise((ok) => { c.on('open', () => c.send(Buffer.alloc(8, 1))); c.on('message', (d, bin) => { if (!bin && JSON.parse(String(d)).type === 'turn') ok(); }); }); c.close();
      assert.deepStrictEqual(did, want === 'asks' ? [] : want, t); assert.strictEqual(!!answers[0].needs_confirmation, want === 'asks'); assert.strictEqual(!!answers[0].error, !want.length, t + JSON.stringify(answers[0]));
    }
  } finally { store.load().security = had; g.close(); srv.close(); }
});

test('something done and told: she stops listening at once; a question keeps her there; talked over twice she stops too', async () => {
  const store = require('../core/store');
  store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-test-live' };
  let sock = null; const say = (o) => sock.send(JSON.stringify({ serverContent: o })), sound = { modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(8).toString('base64'), mimeType: 'audio/pcm;rate=24000' } }] } };
  const talk = async (steps, slow, ms) => {
    const g = new WebSocket.Server({ port: 0 }); let started = false;
    g.on('connection', (s) => { sock = s; s.on('message', async (d) => {
      const m = JSON.parse(String(d));
      if (m.setup) return s.send(JSON.stringify({ setupComplete: {} }));
      if (m.realtimeInput && m.realtimeInput.audio && !started) { started = true; steps[0](); }
      if (m.toolResponse && steps[1]) steps[1]();
    }); });
    process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
    const assistant = { _tools: () => [], snapshot: () => 'SNAP', _needsConfirm: () => null, _runTool: async () => { if (slow) await new Promise((r) => setTimeout(r, slow)); return { done: 'Timer set for 5 minutes' }; } };
    const srv = http.createServer(); require('../core/novalive').attach(srv, assistant, null); await new Promise((r) => srv.listen(0, r));
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'), got = [];
    c.on('open', () => c.send(Buffer.alloc(640))); c.on('message', (d, bin) => { const m = bin ? { type: 'audio' } : JSON.parse(String(d)); got.push(m.type); });
    await new Promise((r) => { c.on('close', r); setTimeout(r, ms || 1800); }); c.close(); g.close(); srv.close();
    return { got };
  };
  const ask = () => { say({ inputTranscription: { text: 'Hey Nova, set a timer for five minutes' } }); sock.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 't', name: 'set_timer', args: { seconds: 300 } }] } })); };
  const tell = (text) => () => { say(Object.assign({ outputTranscription: { text } }, sound)); say({ generationComplete: true }); say({ turnComplete: true }); };
  let r = await talk([ask, tell('Timer set.')], 700); assert.ok(r.got.includes('audio') && r.got.includes('done') && r.got.includes('end'), 'told and over: ' + r.got);
  r = await talk([ask, tell('Timer set. Shall I dim the lights too?')]); assert.ok(!r.got.includes('end'), 'she asked something');
  r = await talk([tell('It is half past six.')]); assert.ok(!r.got.includes('end'), 'a chat goes on');
  r = await talk([() => { ask(); }, () => { say({ turnComplete: true }); setTimeout(tell('Timer set.'), 700); }]); assert.ok(r.got.includes('audio') && r.got.indexOf('end') > r.got.indexOf('audio'), 'not before she has said it: ' + r.got);
  const cut = (ms) => { say(Object.assign({ outputTranscription: { text: 'Well, that is' } }, sound)); setTimeout(() => { say({ interrupted: true }); say({ turnComplete: true }); }, ms); };
  const twice = (ms) => () => { say({ inputTranscription: { text: 'and then he went home' } }); cut(ms); setTimeout(cut, ms + 100, ms); };
  r = await talk([twice(100)], 0, 1000); assert.ok(!r.got.includes('end'), 'a pause for breath in a long question');
  r = await talk([twice(1050)], 0, 2800); assert.ok(r.got.includes('end'), 'twice in a row is not a conversation');
});

test('her voice: a slow connection makes one hole, not one after the other, and the next time more is kept in hand', () => {
  const start = (kept) => { const h = wall(0.05, kept ? { hubNovaLead: kept } : null); h.live.begin({}); h.ws.readyState = 1; h.ws.onopen(); h.say = (m) => h.ws.onmessage({ data: m.byteLength ? m : JSON.stringify(m) }); h.say({ type: 'ready', model: 'm' }); h.t = 1; return h; }, tenth = () => new Int16Array(2400).buffer;
  const due = (x) => { const l = x.timers.filter((t) => t.fn && t.ms <= 1000 && t.ms !== 900).map((t) => { const f = t.fn; t.fn = null; f(); return t.ms; }); return l[l.length - 1]; };
  const h = start(); h.say(tenth()); assert.deepStrictEqual(h.starts, [], 'a quarter of a second in hand first'); assert.ok(h.live.playing()); h.say(tenth()); assert.strictEqual(h.starts.length, 0); h.say(tenth()); assert.deepStrictEqual(h.starts, [0.05, 0.15, 0.25], 'there it is: she starts at once');
  h.t = 1.1; h.say(tenth()); assert.strictEqual(h.starts[3], 0.25, 'right behind it');
  h.t = 1.9; h.say(tenth()); assert.strictEqual(h.starts.length, 4); assert.ok(h.notes.some((t) => /hole of 0.[45]s/.test(t)), h.notes.join()); assert.strictEqual(h.kept.hubNovaLead, '0.50', 'dry: now half a second is kept in hand'); assert.ok(Math.abs(due(h) - 400) < 1, 'nothing more comes: no longer than that'); assert.strictEqual(h.starts[4], 0.05);
  h.say({ type: 'looking' }); h.t = 5; h.say(tenth()); assert.strictEqual(h.kept.hubNovaLead, '0.50', 'she was looking something up: not a hole');
  const k = start('0.50'); k.say(tenth()); k.say(tenth()); k.say(tenth()); assert.strictEqual(k.starts.length, 0, 'remembered'); k.say({ type: 'turn' }); assert.strictEqual(k.starts.length, 3, 'that was all: no waiting for more'); assert.strictEqual(k.kept.hubNovaLead, '0.47', 'and a little less after an answer without one');
  const l = start(); l.say(new Int16Array(24000).buffer); assert.strictEqual(l.starts[0], 0.05, 'a whole second at once: nothing to wait for'); const q = start(); q.say(tenth()); q.say({ type: 'interrupted' }); due(q); assert.strictEqual(q.starts.length, 0, 'stopped before she began');
});

test('a noise while she talks: softer, and on she goes; words or a voice that goes on stop her', () => {
  const start = () => { const h = wall(0.05); h.live.begin({}); h.ws.readyState = 1; h.ws.onopen(); h.say = (m) => h.ws.onmessage({ data: m.byteLength ? m : JSON.stringify(m) }); h.say({ type: 'ready', model: 'm' }); h.say(new Int16Array(24000 * 6).buffer); h.say({ type: 'turn' }); return h; };
  const vol = (h) => h.gains[h.gains.length - 1].value;
  let h = start(); h.say({ type: 'interrupted', whole: true }); assert.ok(h.live.playing()); assert.strictEqual(vol(h), 0.3); h.say({ type: 'heard', text: 'sunny', own: true }); assert.ok(h.live.playing(), 'her own words'); h.timers.filter((t) => t.ms === 900 && t.fn).forEach((t) => t.fn()); assert.strictEqual(vol(h), 1); assert.strictEqual(h.stops, 0);
  h = start(); h.say({ type: 'interrupted', whole: true }); h.say({ type: 'heard', text: 'stop' }); assert.ok(!h.live.playing(), 'words'); assert.strictEqual(h.stops, 1);
  h = start(); h.say({ type: 'interrupted', whole: true }); for (let i = 0; i < 7; i++) h.block(0.3); assert.ok(!h.live.playing(), 'a voice that goes on');
  h = start(); h.say({ type: 'interrupted' }); assert.ok(!h.live.playing(), 'there was more to come, and it won\'t: nothing to finish');
});

test('rain on the roof, as loud as it was before she spoke, does not cut her off', () => {
  const h = wall(0.05); h.live.begin({}); h.ws.readyState = 1; h.ws.onopen(); h.ws.onmessage({ data: JSON.stringify({ type: 'ready', model: 'm' }) });
  for (let i = 0; i < 20; i++) h.block(0.06 + 0.02 * (i % 3)); h.ws.onmessage({ data: new Int16Array(24000 * 8).buffer }); h.sent.length = 0;
  for (let i = 0; i < 40; i++) h.block(0.06 + 0.02 * (i % 3)); assert.strictEqual(h.loud(), 0); for (let i = 0; i < 5; i++) h.block(0.5); assert.ok(h.loud() >= 4, 'you still can');
});

test('stopped by a noise after she said it all: what she says to the noise is not heard; to words it is', async () => {
  const store = require('../core/store'); store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-test-live' };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), run = async (words) => {
    const g = new WebSocket.Server({ port: 0 }); let sock = null, started = false; const say = (o) => sock.send(JSON.stringify({ serverContent: o })), sound = (n) => ({ modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(n).toString('base64'), mimeType: 'audio/pcm;rate=24000' } }] } });
    g.on('connection', (s) => { sock = s; s.on('message', async (d) => { const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} })); if (!m.realtimeInput || started) return; started = true;
      say({ inputTranscription: { text: 'Hey Nova, what is the weather' } }); await wait(1600); say(Object.assign({ outputTranscription: { text: 'It is 24 degrees outside and it should stay dry this afternoon.' } }, sound(8))); say({ generationComplete: true });
      await wait(100); say({ interrupted: true }); say({ turnComplete: true }); await wait(50); if (words) say({ inputTranscription: { text: 'and tomorrow?' } });
      say(Object.assign({ outputTranscription: { text: 'Tomorrow will be cloudy with a high of 23 degrees.' } }, sound(16))); say({ generationComplete: true }); say({ turnComplete: true }); }); });
    process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
    const srv = http.createServer(); require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, null); await new Promise((r) => srv.listen(0, r));
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'), got = []; c.on('open', () => c.send(Buffer.alloc(640))); c.on('message', (d, bin) => got.push(bin ? d.length : JSON.parse(String(d)))); await wait(2100); c.close(); g.close(); srv.close(); return got;
  };
  const [a, b] = [await run(false), await run(true)];
  assert.ok(a.some((m) => m.type === 'interrupted' && m.whole), 'she may go on'); assert.ok(a.includes(8) && !a.includes(16), 'kept quiet'); assert.ok(b.includes(8) && b.includes(16), 'answered');
});

test('a real question is answered as soon as she answers; what may be talk in the room waits for the written words', async () => {
  const store = require('../core/store'); store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-test-live' };
  const run = async (heard) => {
    const g = new WebSocket.Server({ port: 0 }); let on = false; g.on('connection', (s) => s.on('message', (d) => { const m = JSON.parse(String(d)); if (m.setup) return s.send(JSON.stringify({ setupComplete: {} })); if (!m.realtimeInput || on) return; on = true;
      s.send(JSON.stringify({ serverContent: { inputTranscription: { text: heard } } })); s.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(8).toString('base64') } }] } } })); }));
    process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port; const srv = http.createServer(); require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, null); await new Promise((r) => srv.listen(0, r));
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'), t = await new Promise((ok) => { let t0 = 0; c.on('open', () => c.send(Buffer.alloc(640))); c.on('message', (d, bin) => { if (bin) ok(Date.now() - t0); else if (JSON.parse(String(d)).type === 'heard') t0 = Date.now(); }); }); c.close(); g.close(); srv.close(); return t;
  };
  const [q, r] = await Promise.all([run('Hey Nova, how far is the moon'), new Promise((ok) => setTimeout(ok, 300)).then(() => run('and then we went to town'))]); assert.ok(q < 200, 'the question: ' + q); assert.ok(r > 700, 'the talk: ' + r);
});
