'use strict';
// Nova's live voice: one open conversation with Gemini's Live API, relayed through the hub so the Gemini key never reaches the
// browser. The tablet streams microphone audio (16-bit, 16 kHz) here as binary WebSocket frames; this file forwards it to Google
// and sends Nova's spoken reply (16-bit, 24 kHz) straight back, so she talks as soon as she has something to say and can be
// interrupted mid-sentence. The home actions are the same tools the typed assistant uses, run here in the hub.

const WebSocket = require('ws');
const store = require('./store');
const G = require('./gemini');
const net = require('./net');
const { SYSTEM } = require('./assistant');

const HOST = () => process.env.HUB_GEMINI_WS || 'wss://generativelanguage.googleapis.com';
const PATH = '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const CONFIRM_MS = 90000;
const MAX_SESSION_MS = 9 * 60000; // Google ends audio sessions at about 15 minutes; end well before that

const EXTRA_TOOLS = [
  { name: 'home_snapshot', description: 'Get the current state of the home (devices, timers, calendar, weather, shopping list). Call it when you need up-to-date states; the snapshot you were given at the start may be out of date.', input_schema: { type: 'object', properties: {} } },
  { name: 'end_conversation', description: 'Call this when the person is finished ("thanks", "that\'s all", "goodbye", "never mind"). Nova goes back to sleep and waits for the wake word.', input_schema: { type: 'object', properties: {} } },
];

const LIVE_RULES = `

You are in a live voice conversation, speaking out loud. These rules replace the typed-chat rules above where they differ:
- The home snapshot is below, taken when this conversation began. Call home_snapshot if you need fresh device states.
- Keep every reply to one or two short spoken sentences. Never read out ids, lists, markdown or symbols.
- Do the action first, then say what you did in a few words. Don't ask permission for ordinary things.
- Some actions need the person's yes first. If a tool result says it needs confirmation, ask that question out loud, and only when they say yes call the same tool again with the same arguments.
- When they say thanks, goodbye or that's all, say a very short goodbye and call end_conversation.
- If you only hear noise or an unfinished word, stay quiet.`;

let modelCache = null;

// The Live-capable model this key can use. A model chosen in settings wins; otherwise the newest native-audio one.
async function pickModel(key) {
  const s = (store.load().assistant || {});
  if (s.liveModel) return s.liveModel;
  if (modelCache && Date.now() - modelCache.at < 6 * 3600e3) return modelCache.name;
  if (!modelCache && s.liveModelAuto) { modelCache = { name: s.liveModelAuto, at: Date.now() - 5 * 3600e3 }; return s.liveModelAuto; } // remembered from last time: no slow lookup after a restart
  let name = 'gemini-2.5-flash-native-audio-preview-12-2025';
  try {
    const r = await net.request('GET', (process.env.HUB_GEMINI_URL || 'https://generativelanguage.googleapis.com') + '/v1beta/models?pageSize=200', { timeout: 12000, headers: { 'x-goog-api-key': key } });
    const j = JSON.parse(r.body);
    const live = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('bidiGenerateContent')).map((m) => String(m.name).replace(/^models\//, ''));
    const score = (id) => (/native-audio/.test(id) ? 100 : 0) + (/flash/.test(id) ? 10 : 0) - (/lite/.test(id) ? 5 : 0) + (/preview/.test(id) ? 0 : 1) + (parseFloat((/(\d+\.\d+)/.exec(id) || [0, 0])[1]) || 0);
    live.sort((a, b) => score(b) - score(a) || (a < b ? 1 : -1));
    if (live.length) name = live[0];
  } catch (e) { /* use the default */ }
  modelCache = { name, at: Date.now() };
  try { const as = store.load().assistant; if (as) { as.liveModelAuto = name; store.save(); } } catch (e) { /* not fatal */ }
  return name;
}

function voiceName() {
  const v = ((store.load().voice || {}).ttsVoice) || '';
  const m = /^gemini:([A-Za-z]+)$/.exec(v);
  return m ? m[1] : 'Aoede';
}

// One browser connection <-> one Google session.
async function handle(client, assistant, voice) {
  const a = (store.load().assistant || {});
  const key = a.geminiKey;
  const send = (o) => { if (client.readyState === 1) client.send(JSON.stringify(o)); };
  if (!key) { send({ type: 'error', error: 'Nova needs the free Gemini key (Settings → Assistant).', fatal: true }); return client.close(); }

  const name = ((store.load().voice || {}).name) || 'Nova';
  const model = await pickModel(key);
  let up = null, ready = false, closed = false, endAfterTurn = false;
  const queue = [];
  const approved = new Map(); // tool + args -> time the person was asked
  let pendingAsk = new Map();

  const finish = (why) => {
    if (closed) return;
    closed = true;
    try { up && up.close(); } catch (e) { /* closing */ }
    try { client.close(); } catch (e) { /* closing */ }
    if (why) voice && voice.emit && voice.emit('note', why);
  };

  const tools = assistant._tools().concat([{ name: 'ask_web', description: 'Look something up on the web (news, facts, opening hours, sports scores, anything that may have changed). Returns a short answer.', input_schema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } }], EXTRA_TOOLS);
  const decl = G.declarations(tools);
  const system = SYSTEM + LIVE_RULES + '\n- The household calls you ' + name + '. Never say you are Gemini or Google; you are ' + name + '.\n\n<home>\n' + assistant.snapshot() + '\n</home>';

  const url = HOST() + PATH + '?key=' + encodeURIComponent(key);
  up = new WebSocket(url, { handshakeTimeout: 12000, perMessageDeflate: false });
  const sessionTimer = setTimeout(() => { send({ type: 'end', reason: 'time' }); finish(); }, MAX_SESSION_MS);

  up.on('open', () => {
    up.send(JSON.stringify({ setup: {
      model: 'models/' + model,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceName() } } } },
      systemInstruction: { parts: [{ text: system }] },
      tools: [{ functionDeclarations: decl }],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    } }));
  });

  const toUp = (o) => { if (up.readyState === 1) up.send(JSON.stringify(o)); };

  client.on('message', (data, isBinary) => {
    if (closed) return;
    if (isBinary) {
      if (!ready) { if (queue.length < 60) queue.push(data); return; }
      toUp({ realtimeInput: { audio: { data: Buffer.from(data).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
      return;
    }
    let m = null;
    try { m = JSON.parse(String(data)); } catch (e) { return; }
    if (m.type === 'end') finish();
    if (m.type === 'text' && m.text && ready) toUp({ realtimeInput: { text: String(m.text).slice(0, 500) } });
  });
  client.on('close', () => { clearTimeout(sessionTimer); finish(); });
  client.on('error', () => finish());

  async function runCall(fc) {
    const input = G.coerceInput(fc.args || {});
    const respond = (response) => ({ id: fc.id, name: fc.name, response });
    try {
      if (fc.name === 'end_conversation') { endAfterTurn = true; return respond({ ok: true }); }
      if (fc.name === 'home_snapshot') return respond({ snapshot: assistant.snapshot() });
      const reason = assistant._needsConfirm(fc.name, input);
      if (reason) {
        const k = fc.name + JSON.stringify(input);
        const asked = pendingAsk.get(k);
        if (!asked || Date.now() - asked > CONFIRM_MS) {
          pendingAsk.set(k, Date.now());
          return respond({ needs_confirmation: 'Ask the person out loud: "Do you want me to ' + reason + '?" Only if they say yes, call this tool again with exactly the same arguments.' });
        }
        pendingAsk.delete(k);
      }
      const conv = { done: [], touched: [] };
      assistant._current = conv;
      const out = await assistant._runTool(fc.name, input);
      if (out && out.done) send({ type: 'done', text: out.done });
      return respond(out && typeof out === 'object' && !Array.isArray(out) ? out : { result: out });
    } catch (e) {
      return respond({ error: e.message || String(e) });
    }
  }

  up.on('message', async (raw) => {
    let m = null;
    try { m = JSON.parse(String(raw)); } catch (e) { return; }
    if (m.setupComplete) {
      ready = true;
      send({ type: 'ready', model });
      for (const q of queue.splice(0)) toUp({ realtimeInput: { audio: { data: Buffer.from(q).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
      return;
    }
    if (m.toolCall) {
      const calls = m.toolCall.functionCalls || [];
      const responses = await Promise.all(calls.map(runCall));
      toUp({ toolResponse: { functionResponses: responses } });
      return;
    }
    if (m.toolCallCancellation) return;
    if (m.goAway) { send({ type: 'end', reason: 'goaway' }); return finish(); }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.interrupted) send({ type: 'interrupted' });
    const parts = (sc.modelTurn && sc.modelTurn.parts) || [];
    for (const p of parts) {
      if (p.inlineData && p.inlineData.data && client.readyState === 1) client.send(Buffer.from(p.inlineData.data, 'base64'), { binary: true });
    }
    if (sc.inputTranscription && sc.inputTranscription.text) send({ type: 'heard', text: sc.inputTranscription.text });
    if (sc.outputTranscription && sc.outputTranscription.text) send({ type: 'said', text: sc.outputTranscription.text });
    if (sc.turnComplete || sc.generationComplete) {
      send({ type: 'turn' });
      if (endAfterTurn) setTimeout(() => { send({ type: 'end', reason: 'bye' }); finish(); }, 400);
    }
  });

  up.on('unexpected-response', (req, res) => {
    let b = '';
    res.on('data', (c) => { b += c; });
    res.on('end', () => {
      let msg = 'Google refused the live connection (' + res.statusCode + ').';
      try { const j = JSON.parse(b); if (j.error && j.error.message) msg += ' ' + j.error.message.slice(0, 120); } catch (e) { /* not JSON */ }
      send({ type: 'error', error: res.statusCode === 429 ? 'The free Gemini allowance for live voice is used up for now.' : msg, fatal: true });
      finish();
    });
  });
  up.on('error', (e) => { send({ type: 'error', error: 'Can\'t reach Gemini live: ' + (e && e.message), fatal: true }); finish(); });
  up.on('close', (code, reason) => {
    if (!closed) {
      const why = String(reason || '');
      if (!ready) send({ type: 'error', error: 'Gemini live closed: ' + (why.slice(0, 140) || code), fatal: true });
      else send({ type: 'end', reason: 'closed' });
      finish();
    }
  });
}

// Hooks the hub's HTTP server so /api/nova/live becomes a WebSocket.
function attach(server, assistant, voice) {
  const wss = new WebSocket.Server({ noServer: true, maxPayload: 1 << 20 });
  setTimeout(() => { const k = (store.load().assistant || {}).geminiKey; if (k) pickModel(k).catch(() => {}); }, 15000); // look the model up once at start, not at the first "Hey Nova"
  server.on('upgrade', (req, socket, head) => {
    let p = '';
    try { p = new URL(req.url, 'http://x').pathname; } catch (e) { /* bad url */ }
    if (p !== '/api/nova/live') return; // other upgrades (none today) are left alone
    wss.handleUpgrade(req, socket, head, (ws) => { handle(ws, assistant, voice).catch((e) => { try { ws.send(JSON.stringify({ type: 'error', error: e.message, fatal: true })); ws.close(); } catch (x) { /* gone */ } }); });
  });
}

module.exports = { attach, pickModel };
