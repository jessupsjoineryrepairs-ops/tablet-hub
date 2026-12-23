'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const WebSocket = require('ws');

test('Nova keeps a natural voice when the reading allowance is spent, and never says something else', { timeout: 20000 }, async (t) => {
  process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/nv-');
  const store = require('../core/store');
  store.load().assistant = { geminiKey: 'K', liveModels: ['gemini-9-live'] };
  const asked = []; let status = 200, extra = '';
  const srv = http.createServer((q, r) => {
    asked.push(q.url); q.resume();
    r.writeHead(status, { 'Content-Type': 'application/json' });
    r.end(JSON.stringify(status === 200 ? { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(9600, 1).toString('base64') } }] } }] } : { error: { message: 'Quota exceeded: requests per day' } }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const g = new WebSocket.Server({ port: 0 }); let live = 0;
  t.after(() => { g.clients.forEach((c) => c.terminate()); g.close(); srv.close(); srv.closeAllConnections(); });
  g.on('connection', (s) => s.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.setup) { live++; return s.send(JSON.stringify({ setupComplete: {} })); }
    s.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(9600, 1).toString('base64') } }] }, outputTranscription: { text: extra || m.realtimeInput.text } } }));
    s.send(JSON.stringify({ serverContent: { turnComplete: true } }));
  }));
  process.env.HUB_GEMINI_URL = 'http://127.0.0.1:' + srv.address().port;
  process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port;
  const { Voice } = require('../core/voice');
  const v = Object.create(Voice.prototype);

  let o = await v.speak('The lounge light is on.');
  assert.strictEqual(o.by, 'Gemini');
  const n = asked.length;
  await v.speak('The lounge light is on.');
  assert.strictEqual(asked.length, n, 'said before: no allowance used');

  status = 429;
  o = await v.speak('It is 19 degrees outside.');
  assert.strictEqual(o.by, 'Gemini live');
  assert.strictEqual(o.buf.toString('latin1', 0, 4), 'RIFF');
  const m = asked.length;
  await v.speak('Dinner is ready.');
  assert.strictEqual(asked.length, m, 'spent voices are left to rest');

  extra = 'Sure! I can help you with that, what would you like me to do today with the lights in the house?';
  await assert.rejects(v.speak('What time is it?'), /something else/);
  assert.ok(live >= 3);
});

test('the live voice must have said the words it was given', () => {
  const { sameWords } = require('../core/novalive');
  assert.ok(sameWords('The heat pump is set to 22 degrees.', 'The heat pump is set to twenty-two degrees.'));
  assert.ok(sameWords('Done.', 'Done.'));
  assert.ok(!sameWords('Is the light on?', 'I am not able to check that.'));
});

test('a reply that takes Gemini long to record is said by the quick voice instead', async () => {
  const { Voice } = require('../core/voice'), store = require('../core/store'); process.env.HUB_VOICE_PATIENCE_MS = '80';
  store.load().assistant = { geminiKey: 'K' }; store.load().voice = { deepgramKey: 'D' };
  const make = (own, spare) => Object.assign(Object.create(Voice.prototype), { _geminiSpeak: own, _aura: spare || (async () => Buffer.from('mp3')) }), wait = (ms, v) => new Promise((ok) => setTimeout(() => ok(v), ms)), G = { buf: Buffer.from('wav'), by: 'Gemini' };
  assert.strictEqual((await make(() => wait(10, G)).speak('Hello there')).by, 'Gemini');
  assert.strictEqual((await make(() => wait(400, G)).speak('Hello there')).by, 'Deepgram');
  assert.strictEqual((await make(() => Promise.reject(new Error('spent'))).speak('Hello there')).by, 'Deepgram');
  assert.strictEqual((await make(() => wait(200, G), async () => { throw new Error('no credit'); }).speak('Hello there')).by, 'Gemini', 'the quick one can\'t: hers after all');
  assert.strictEqual((await make(() => wait(200, G)).speak('Hello there', 'gemini:Kore')).by, 'Gemini', 'trying a voice in Settings: that voice, however long');
  delete process.env.HUB_VOICE_PATIENCE_MS;
});
