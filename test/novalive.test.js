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
    c.on('message', (d, bin) => { got.push(bin ? 'audio' : JSON.parse(String(d)).type); if (got.includes('turn')) resolve(); });
    setTimeout(() => reject(new Error('timeout ' + got)), 4000);
  });
  assert.deepStrictEqual(got.slice(0, 3), ['ready', 'audio', 'turn']);
  assert.ok(/key=K/.test(seen[0]));
  assert.strictEqual(seen[1].model, 'models/gemini-test-live');
  assert.ok(seen[1].systemInstruction.parts[0].text.includes('SNAP'));
  assert.strictEqual(seen[2].functionResponses[0].response.snapshot, 'SNAP');
  c.close(); g.close(); srv.close();
});
