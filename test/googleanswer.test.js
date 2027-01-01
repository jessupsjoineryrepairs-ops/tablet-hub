'use strict';
// "Google isn't saying what was seen: Unexpected token 'x', "x" is not valid JSON" (a photo of the hub, 1 January 2027).
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-answer-'));
const { json } = require('../core/gemini');

test('an answer is read as far as it goes', () => {
  assert.deepStrictEqual(json('```json\n{"a":[1,2]}\n```'), { a: [1, 2] }); assert.deepStrictEqual(json('Here: {"same":"yes"} and {"b":2}'), { same: 'yes' });
  assert.deepStrictEqual(json('{"kinds":["person","car"],"what":"somebody wal'), { kinds: ['person', 'car'], what: 'somebody wal' }); assert.deepStrictEqual(json('{"same":"no","what":'), { same: 'no' });
  for (const [t, why] of [['', /empty/], [undefined, /empty/], ['Nothing moved.', /wasn't clear/], ['{"a":"x\\', /cut off/]]) assert.throws(() => json(t), (e) => why.test(e.message) && !/token|JSON/.test(e.message));
});

test('pictures: the answer is asked for as JSON, with room for it; cut off, once more with a lot more room', async () => {
  const asked = []; let cut = 1, stop = 'STOP'; const srv = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { if (q.method !== 'POST') return r.end('{"models":[]}'); const j = JSON.parse(b); asked.push(j.generationConfig); const no = cut-- > 0; r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ candidates: [no ? { finishReason: 'MAX_TOKENS', content: { role: 'model' } } : stop === 'STOP' ? { finishReason: 'STOP', content: { parts: [{ text: '{"same":"yes"}' }] } } : { finishReason: stop }] })); }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); process.env.HUB_GEMINI_URL = 'http://127.0.0.1:' + srv.address().port; const store = require('../core/store'); store.load().assistant = { geminiKey: 'k'.repeat(30) };
  const { Assistant } = require('../core/assistant'), a = new Assistant({ list: () => [], get: () => null, adapters: {} }, { list: () => ({ scenes: [], schedules: [] }), scene: () => null }); try {
    assert.strictEqual(await a.look([{ text: 'x' }, { jpeg: Buffer.from('p') }]), '{"same":"yes"}'); assert.strictEqual(asked.length, 2); assert.ok(asked.every((g) => g.responseMimeType === 'application/json')); assert.ok(asked[0].maxOutputTokens >= 2000 && asked[1].maxOutputTokens > asked[0].maxOutputTokens);
    stop = 'SAFETY'; await assert.rejects(a.look([{ text: 'x' }]), /didn't want to look/);
  } finally { srv.close(); srv.closeAllConnections(); }
});
