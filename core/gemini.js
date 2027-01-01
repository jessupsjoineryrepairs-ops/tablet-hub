'use strict';
// Google Gemini as Nova's brain (free tier with a key from Google AI Studio). It runs here in the hub, never in the
// browser. This file only translates: the assistant keeps its conversation in one format, and these helpers turn it into
// Gemini's request format and Gemini's answer back into the same blocks (text and tool calls).

const net = require('./net');

const BASE = () => process.env.HUB_GEMINI_URL || 'https://generativelanguage.googleapis.com';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
// Tried in this order when nothing better is known: quick ones first. Google retires models often, so these are only a starting point;
// the list of models the key can really use is looked up and remembered.
const USUAL_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.6-flash', 'gemini-2.5-flash-lite'];

// Models from Gemini 3 on take a thinking level; older ones take a number of tokens, and each refuses the other's setting.
function thinking(model, fast) {
  const v = parseFloat((/^gemini-(\d+(?:\.\d+)?)/.exec(model) || [0, 9])[1]);
  return v < 3 ? { thinkingBudget: fast ? 0 : 512 } : { thinkingLevel: fast ? 'MINIMAL' : 'LOW' };
}

// The free questions are counted per day, and that day ends at midnight in California. Which day it is there, and when its next one begins.
function quotaDay(t) { const d = new Date(t || Date.now()); try { return d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); } catch (e) { return new Date(d - 8 * 3600000).toISOString().slice(0, 10); } }
function quotaBack(t) { const now = t || Date.now(), day = quotaDay(now), h = 3600000; for (let x = Math.ceil(now / h) * h, n = 0; n < 26; n++, x += h) if (quotaDay(x) !== day) return x; return now + 24 * h; }
const USED_UP = (t) => 'Google\'s free questions for today are used up. New ones come at about ' + new Date(quotaBack(t)).toLocaleTimeString('en-NZ', { hour: 'numeric', hour12: true }).replace(/\s+/g, ' ').toLowerCase() + '.';

class GeminiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// Gemini wants an OpenAPI-style subset of JSON Schema: a type everywhere, no extra keywords.
function schema(s) {
  if (!s || typeof s !== 'object') return { type: 'string' };
  let type = Array.isArray(s.type) ? s.type.find((t) => t !== 'null') : s.type;
  const out = {};
  if (!type) { // "any value" fields: let the model write it as text, the hub turns it back into a number or object
    return { type: 'string', description: ((s.description || '') + ' (any value: write numbers, true/false and {objects} as plain JSON text)').trim() };
  }
  out.type = type;
  if (s.description) out.description = s.description;
  if (s.enum) out.enum = s.enum.map(String);
  if (type === 'object') {
    out.properties = {};
    for (const k of Object.keys(s.properties || {})) out.properties[k] = schema(s.properties[k]);
    if (!Object.keys(out.properties).length) { out.type = 'string'; delete out.properties; }
    else if (Array.isArray(s.required) && s.required.length) out.required = s.required.filter((k) => out.properties[k]);
  }
  if (type === 'array') out.items = s.items ? schema(s.items) : { type: 'string' };
  if (s.minimum != null && (type === 'integer' || type === 'number')) out.minimum = s.minimum;
  if (s.maximum != null && (type === 'integer' || type === 'number')) out.maximum = s.maximum;
  return out;
}

function declarations(tools) {
  return tools.map((t) => {
    const params = schema(t.input_schema || { type: 'object', properties: {} });
    const d = { name: t.name, description: t.description || t.name };
    if (params.type === 'object' && params.properties) d.parameters = params;
    return d;
  });
}

// Values written as text back to what they mean ("30" → 30, "true" → true, '{"on":false}' → object).
function coerce(v) {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (/^-?\d+(\.\d+)?$/.test(t) || /^(true|false|null)$/.test(t) || /^[\[{]/.test(t)) { try { return JSON.parse(t); } catch (e) { return v; } }
  return v;
}
function coerceInput(input) {
  const out = {};
  for (const k of Object.keys(input || {})) {
    const v = input[k];
    out[k] = k === 'value' || (typeof v === 'string' && /^[\[{]/.test(v.trim())) ? coerce(v) : v;
  }
  return out;
}

// The conversation (messages with text, tool_use and tool_result blocks) as Gemini "contents".
function contents(messages) {
  const names = {}, gids = {};
  for (const m of messages) if (m.role === 'assistant') for (const b of m.content || []) if (b.type === 'tool_use') { names[b.id] = b.name; gids[b.id] = b.gid; }
  let lastText = -1;
  messages.forEach((m, i) => { if (m.role === 'user' && (m.content || []).some((b) => b.type === 'text')) lastText = i; });
  const out = [];
  messages.forEach((m, i) => {
    let parts = [];
    if (m.role === 'assistant') {
      parts = m._gparts && m._gparts.length ? m._gparts : (m.content || []).map((b) => {
        if (b.type === 'text') return { text: b.text };
        if (b.type === 'tool_use') return { functionCall: { name: b.name, args: b.input || {} } };
        return null;
      }).filter(Boolean);
    } else {
      for (const b of m.content || []) {
        if (b.type === 'text') {
          if (/^<home>/.test(b.text) && i !== lastText) continue; // older home snapshots are out of date; only the newest is sent
          parts.push({ text: b.text });
        } else if (b.type === 'tool_result') {
          let resp;
          if (b.is_error) resp = { error: String(b.content) };
          else { try { const j = JSON.parse(b.content); resp = j && typeof j === 'object' && !Array.isArray(j) ? j : { result: j }; } catch (e) { resp = { result: String(b.content) }; } }
          const fr = { name: names[b.tool_use_id] || 'tool', response: resp };
          if (gids[b.tool_use_id]) fr.id = gids[b.tool_use_id];
          parts.push({ functionResponse: fr });
        }
      }
    }
    if (parts.length) out.push({ role: m.role === 'assistant' ? 'model' : 'user', parts });
  });
  return out;
}

let counter = 0;
// Gemini's answer in the assistant's own shape: { content: [text / tool_use blocks], stop_reason, _gparts }.
function parseResponse(j) {
  const cand = (j.candidates || [])[0];
  if (!cand || !cand.content) {
    const why = (j.promptFeedback && j.promptFeedback.blockReason) || (cand && cand.finishReason);
    return { content: [], stop_reason: why && why !== 'STOP' && why !== 'MAX_TOKENS' ? 'refusal' : 'end_turn', _gparts: [] };
  }
  const parts = cand.content.parts || [];
  const content = [];
  for (const p of parts) {
    if (p.thought) continue;
    if (p.text) content.push({ type: 'text', text: p.text });
    else if (p.functionCall) content.push({ type: 'tool_use', id: 'g' + Date.now().toString(36) + (counter++), gid: p.functionCall.id, name: p.functionCall.name, input: p.functionCall.args || {} });
  }
  let stop = content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn';
  if (stop === 'end_turn') {
    if (cand.finishReason === 'MAX_TOKENS') stop = 'max_tokens';
    else if (/SAFETY|PROHIBITED|BLOCKLIST|RECITATION|SPII/.test(cand.finishReason || '')) stop = 'refusal';
  }
  return { content, stop_reason: stop, _gparts: parts };
}

// The { … } in an answer. "Google isn't saying what was seen: Unexpected token 'x'" (1 January 2027): an answer that was cut off in the middle, or came with words around it, is still
// read as far as it goes; and when there is nothing to read, it says so in words.
function json(t) {
  const s = String(t == null ? '' : t), i = s.indexOf('{'); if (i < 0) throw new Error(s.trim() ? 'The answer wasn\'t clear' : 'The answer was empty');
  const end = s.lastIndexOf('}'); if (end > i) { try { return JSON.parse(s.slice(i, end + 1)); } catch (e) { /* cut off, or more than one */ } }
  const open = []; let str = false, good = -1, left = '';
  for (let k = i; k < s.length; k++) {
    const c = s[k]; if (str) { if (c === '\\') k++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true; else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']'); else if (c === '}' || c === ']') { open.pop(); if (!open.length) { try { return JSON.parse(s.slice(i, k + 1)); } catch (e) { break; } } }
    else if (c === ',') { good = k; left = open.slice().reverse().join(''); } // (up to here everything is whole)
  }
  const shut = open.slice().reverse().join(''), tries = [s.slice(i) + (str ? '"' : '') + shut]; if (good > 0) tries.push(s.slice(i, good) + left);
  for (const x of tries) { try { return JSON.parse(x); } catch (e) { /* the next */ } }
  throw new Error('The answer was cut off');
}

function errorText(e) {
  const s = e && e.status;
  if (e && e.quota) return USED_UP() + ' The built-in commands still work.';
  if (e instanceof GeminiError) {
    const tried = (/\(tried [^)]*\)/.exec(e.message) || [''])[0], why = e.message.replace(/\s*\(tried [^)]*\)/, '').slice(0, 140);
    if (s === 400 && /API key|API_KEY/i.test(e.message)) return 'Google didn\'t accept that Gemini key. Copy it again from aistudio.google.com/apikey.';
    if (s === 401 || s === 403) return 'Google says this Gemini key isn\'t allowed. Check it at aistudio.google.com/apikey.';
    if (s === 429) return 'Gemini is refusing for now: ' + why + ' ' + tried + ' It may be the free allowance (it refills every minute and every day). The built-in commands still work.';
    if (s >= 500) return 'Gemini is having a problem (' + s + ': ' + why + ') ' + tried + '. Try again in a moment.';
    return 'Gemini said: ' + why + ' ' + tried;
  }
  const tried2 = (/\(tried [^)]*\)/.exec(String(e && e.message)) || [''])[0];
  if (e && /ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/i.test(String(e.message))) return 'Can\'t reach Gemini. Is the internet working?';
  if (e && /ECONNRESET|timed out|timeout|socket hang up/i.test(String(e.message))) return 'Gemini is reachable but didn\'t answer in time ' + tried2 + '. Try Save and test again; if it keeps happening, pick a different model in the list.';
  return (e && e.message) || String(e);
}

let _agent = null;
function agent() { return _agent || (_agent = new (require('https').Agent)({ keepAlive: true, maxSockets: 3, keepAliveMsecs: 30000 })); } // keep the connection to Google open: no new handshake per reply

async function post(key, model, body, timeout) {
  const r = await net.request('POST', BASE() + '/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
    body: JSON.stringify(body), timeout: timeout || 30000, agent: agent(), headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
  });
  let j = null;
  try { j = JSON.parse(r.body); } catch (e) { /* not JSON */ }
  if (r.status !== 200) { const e = new GeminiError((j && j.error && j.error.message) || ('HTTP ' + r.status), r.status); if (r.status === 429) e.day = /per ?day/i.test(r.body) || !/per ?minute/i.test(r.body); throw e; } // (the day's free ones, or only this minute's? Which it is stands in the small print)
  return j;
}

// The text models this key can use, newest flash model first.
async function listModels(key) {
  const out = [];
  let token = '';
  for (let page = 0; page < 4; page++) {
    const r = await net.request('GET', BASE() + '/v1beta/models?pageSize=200' + (token ? '&pageToken=' + encodeURIComponent(token) : ''), { timeout: 15000, headers: { 'x-goog-api-key': key } });
    let j = null;
    try { j = JSON.parse(r.body); } catch (e) { /* ignore */ }
    if (r.status !== 200) throw new GeminiError((j && j.error && j.error.message) || ('HTTP ' + r.status), r.status);
    for (const m of j.models || []) {
      const id = String(m.name || '').replace(/^models\//, '');
      if (/^gemini-/.test(id) && !/(image|tts|live|embedding|audio|robotics|computer|vision|aqa|exp)/.test(id) && (m.supportedGenerationMethods || []).includes('generateContent')) out.push(id);
    }
    token = j.nextPageToken || '';
    if (!token) break;
  }
  const ver = (id) => { const m = /^gemini-(\d+(?:\.\d+)?)/.exec(id); return m ? parseFloat(m[1]) : 0; };
  out.sort((a, b) => ver(b) - ver(a) || a.length - b.length);
  return out;
}

// Pick the newest plain "flash" model: fast and free-tier friendly.
function bestModel(list) {
  const flash = list.filter((id) => /^gemini-[\d.]+-flash$/.test(id));
  return flash[0] || list.find((id) => /flash/.test(id) && !/lite/.test(id)) || list[0] || FALLBACK_MODEL;
}

// Words from speech, for when there's no Deepgram key. pcm: 16-bit mono.
function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Speech from text (Gemini's own voices): returns a WAV file. The model answers with raw 16-bit 24 kHz audio, so it gets a WAV header.
// Fades the last moment out and adds a little silence, so it doesn't stop with a click or crackle.
function soften(pcm, rate) {
  const n = pcm.length >> 1, f = Math.min(n, Math.round(rate * 0.03)), out = Buffer.alloc(n * 2 + Math.round(rate * 0.25) * 2);
  pcm.copy(out, 0, 0, n * 2);
  for (let i = 0; i < f; i++) { const at = (n - f + i) * 2; out.writeInt16LE(Math.round(out.readInt16LE(at) * (1 - i / f)), at); }
  return out;
}

async function tts(key, model, text, voice) {
  const j = await post(key, model, {
    contents: [{ parts: [{ text: text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  }, 15000);
  const part = (((j.candidates || [])[0] || {}).content || {}).parts;
  const all = (part || []).map((p) => p.inlineData).filter((d) => d && d.data), inl = all[0];
  if (!inl || !inl.data) throw new GeminiError('Gemini returned no audio', 502);
  const pcm = Buffer.concat(all.map((d) => Buffer.from(d.data, 'base64')));
  if (pcm.toString('latin1', 0, 4) === 'RIFF') return pcm; // already a sound file
  const m = /rate=(\d+)/.exec(inl.mimeType || ''), rate = m ? Number(m[1]) : 24000;
  return wav(soften(pcm, rate), rate);
}

// Asked to write down or answer a recording in which nobody spoke, Gemini may say just that: "No speech detected." Those are not words anybody said, and not
// something to say out loud (29 December 2026: a false alarm, and then she said it).
const NO_SPEECH = /^\W*(?:(?:i'?m )?sorry\W+)?(?:(?:there (?:is|was|were|'s)|i (?:hear|heard|detect|detected)) )?(?:(?:no|any) (?:(?:clear|clearly|audible|discernible|intelligible|recogni[sz]able|spoken|human|actual) )*(?:speech|words?|voices?|audio|sound|talking)(?: (?:is|was|were|has been|have been|could be))?(?: (?:detected|heard|found|recogni[sz]ed|spoken|present|recorded))?(?: (?:in|on|from) (?:the|this) (?:audio|recording|clip))?|silence(?: detected)?|(?:background )?noise(?: only)?|inaudible|unintelligible)\W*$/i;
const noSpeech = (t) => NO_SPEECH.test(String(t || '').replace(/\u2019/g, "'"));

module.exports = { quotaDay, quotaBack, USED_UP, json, noSpeech, tts, wav, soften, GeminiError, declarations, coerceInput, contents, parseResponse, errorText, post, listModels, bestModel, thinking, FALLBACK_MODEL, USUAL_MODELS };
