'use strict';
// "For some reason, Nova just woke up and said like some Spanish or something." (1 January 2027)
const test = require('node:test'), assert = require('node:assert'), http = require('http'), WebSocket = require('ws');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/en-');
const E = require('../core/english'), store = require('../core/store'), memory = require('../core/memory');

test('another language is known by its words; English, Māori, names and titles are not one', () => {
  for (const t of ['¡Hola! ¿En qué puedo ayudarte hoy?', 'Hola.', 'Lo siento, no entendí eso.', 'Claro, aquí estoy para ayudarte.', 'La temperatura es de veinte grados.', 'Bonjour, comment puis-je vous aider ?', 'Je suis désolé, je n\u2019ai pas compris.', 'Hallo! Wie kann ich dir heute helfen?', 'Es ist fünfzehn Uhr.',
    'Ciao, come posso aiutarti oggi?', 'Olá, como posso ajudar você?', 'Hallo, hoe kan ik je helpen vandaag?', 'Halo, apa yang bisa saya bantu hari ini?', 'नमस्ते, मैं आपकी कैसे मदद कर सकती हूँ?', 'こんにちは', '你好，有什么可以帮你？', 'Привет, чем помочь?', '안녕하세요']) assert.strictEqual(E.foreign(t), true, t);
  for (const t of ['', 'Done.', 'It\u2019s 21 degrees in the lounge.', 'Kia ora, mōrena!', 'Kia ora, kei te pehea koe?', 'Ngā mihi nui', 'Tauranga is the biggest city there.', 'Playing La Bamba.', 'La La Land', 'El Niño is', 'El Niño is coming, so it will be dry.', 'De La Soul.', 'Hello in Spanish is hola.', 'Canberra.', 'No.', 'Despacito by Luis Fonsi.',
    'Les Misérables', 'Ten minutes, starting now.', 'The café on the corner is open.', 'Sorry, say that again?', 'hey nova turn on the lounge lights', 'Beyoncé', 'Las Vegas', 'Los Angeles is on the west coast.', 'Die Hard is on at eight.']) assert.strictEqual(E.foreign(t), false, t);
  assert.ok(E.wanted('how do you say good morning in Spanish') && E.wanted('translate that') && !E.wanted('what is the weather'));
});

test('what was said in another language isn\u2019t remembered, and what was already noted isn\u2019t read to her again', () => {
  const now = Date.now(); store.load().memory = { people: [], talk: [{ who: 'You said', text: '¡Hola! ¿En qué puedo ayudarte hoy?', at: now - 60000 }, { who: 'They said', text: 'what is for tea', at: now - 50000 }] };
  memory.said('You said', 'Lo siento, no entendí eso.'); memory.said('You said', 'Sausages.'); const t = memory.talk(); assert.ok(/what is for tea/.test(t) && /Sausages/.test(t)); assert.ok(!/Hola|siento/.test(t), t);
});

test('she never says a word of it: silent for a noise, and a real question is answered again in English', async () => {
  store.load().assistant = { geminiKey: 'K', liveModel: 'gemini-test-live' };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), sound = (n) => ({ modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(8, n).toString('base64') } }] } });
  const run = async (heard, says, then, slow) => {
    let rules = '', nudged = ''; const g = new WebSocket.Server({ port: 0 }); let on = false;
    g.on('connection', (s) => s.on('message', async (d) => {
      const m = JSON.parse(String(d)), out = (o) => s.send(JSON.stringify({ serverContent: o })); if (m.setup) { rules = m.setup.systemInstruction.parts[0].text; return s.send(JSON.stringify({ setupComplete: {} })); }
      if (m.realtimeInput && m.realtimeInput.text) { nudged = m.realtimeInput.text; out(sound(2)); out({ outputTranscription: { text: then } }); return out({ turnComplete: true }); }
      if (!m.realtimeInput || on) return; on = true; if (heard) out({ inputTranscription: { text: heard } }); out(sound(1)); await wait(slow || 10); for (const t of says) { out({ outputTranscription: { text: t } }); out(sound(1)); await wait(5); } out({ turnComplete: true });
    }));
    process.env.HUB_GEMINI_WS = 'ws://127.0.0.1:' + g.address().port; const srv = http.createServer(); require('../core/novalive').attach(srv, { _tools: () => [], snapshot: () => 'SNAP' }, null); await new Promise((r) => srv.listen(0, r));
    const c = new WebSocket('ws://127.0.0.1:' + srv.address().port + '/api/nova/live'), r = { foreign: 0, english: 0, said: '', stopped: false, end: false }; c.on('open', () => c.send(Buffer.alloc(640)));
    c.on('message', (d, bin) => { if (bin) return r[Buffer.from(d)[0] === 1 ? 'foreign' : 'english']++; const m = JSON.parse(String(d)); if (m.type === 'said') r.said += m.text; if (m.type === 'interrupted') r.stopped = true; if (m.type === 'end') r.end = true; });
    await wait(1300); c.terminate(); g.close(); srv.close(); srv.closeAllConnections(); for (const s of g.clients) s.terminate(); return Object.assign(r, { rules, nudged });
  };
  const noise = await run('', ['¡Hola', '! ¿En qué puedo ayudarte hoy?']); assert.deepStrictEqual([noise.foreign, noise.said, noise.end, noise.nudged], [0, '', true, '']); assert.match(noise.rules, /Speak English, New Zealand English/);
  const tv = await run('Buenas noches a todos', ['Buenas ', 'noches, ¿cómo estás?']); assert.deepStrictEqual([tv.foreign, tv.said, tv.end], [0, '', true]);
  const real = await run('Hey Nova, what is the weather doing?', ['Hace ', 'sol y la temperatura es de veinte grados.'], 'It is sunny and twenty degrees.', 60); assert.match(real.nudged, /again, in English/); assert.ok(real.stopped && !real.end); assert.strictEqual(real.english, 1); assert.match(real.said, /It is sunny/);
  const asked = await run('How do you say good morning in Spanish?', ['Buenos días, or buenas ', 'when it is later.']); assert.ok(asked.foreign >= 2 && /Buenos días/.test(asked.said) && !asked.nudged);
  const plain = await run('and then we went to town', ['Canberra.']); assert.ok(plain.foreign >= 1 && !plain.end, 'one word of English is still said');
});
