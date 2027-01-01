'use strict';
// Nova's live voice: one open conversation with Gemini's Live API, relayed through the hub so the Gemini key never reaches the
// browser. The tablet streams microphone audio (16-bit, 16 kHz) here as binary WebSocket frames; this file forwards it to Google
// and sends Nova's spoken reply (16-bit, 24 kHz) straight back, so she talks as soon as she has something to say and can be
// interrupted mid-sentence. The home actions are the same tools the typed assistant uses, run here in the hub.

const WebSocket = require('ws');
const store = require('./store');
const E = require('./english');
const G = require('./gemini');
const memory = require('./memory');
const net = require('./net');
const { SYSTEM } = require('./assistant');
const lag = require('perf_hooks').monitorEventLoopDelay({ resolution: 50 }); // how far behind the hub itself is running: a swamped tablet looks just like a slow Gemini
lag.enable();

const HOST = () => process.env.HUB_GEMINI_WS || 'wss://generativelanguage.googleapis.com';
const PATH = '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const CONFIRM_MS = 90000, FIRST_MS = 900;
const SLOW_MS = () => Number(process.env.HUB_LIVE_SLOW_MS) || 700; // a device that takes longer than this to answer isn't waited for before she speaks
const START_MS = () => Number(process.env.HUB_LIVE_START_MS) || 4000; // a model that hasn't started by then gets the next one started beside it; the first to answer wins
const MAX_SESSION_MS = 9 * 60000; // Google ends audio sessions at about 15 minutes; end well before that

const EXTRA_TOOLS = [
  { name: 'home_snapshot', description: 'Get the current state of the home (devices, timers, calendar, weather, shopping list). Call it when you need up-to-date states; the snapshot you were given at the start may be out of date.', input_schema: { type: 'object', properties: {} } },
  { name: 'end_conversation', description: 'Call this when the person is finished ("thanks", "that\'s all", "goodbye", "never mind"). Nova goes back to sleep and waits for the wake word.', input_schema: { type: 'object', properties: {} } },
];

const LIVE_RULES = `

You are in a live voice conversation, speaking out loud. These rules replace the typed-chat rules above where they differ:
- Speak English, New Zealand English, every single word, whatever language you seem to hear. This family speaks English. A noise, a song, the TV or somebody mumbling can sound like Spanish or any other language: that is never a reason to answer in it. If it really is another language, it was the TV or a song: say nothing and call end_conversation. Only when they ask you, in English, how something is said in another language do you say just those words in it. Māori words and names are part of how people talk here.
- The home snapshot is below, taken when this conversation began. Call home_snapshot if you need fresh device states.
- You have lived with this family for a while and you like them. Talk the way a real person does across the kitchen: relaxed, warm, at an easy pace, with contractions, and your voice going with what is said.
- Begin with the answer itself. Never "Certainly", "Of course", "Absolutely", "Great question", "As an AI", and never repeat the question back.
- Say things your own way each time. Not the same few words after every request: "Done", "All off", "There you go", "Lounge is red now".
- When someone tells you something that matters to them (good news, a bad day, a sore knee, a joke), react to that first, in a few honest words, and then help. Be quick with somebody in a hurry, simple and playful with a child, soft and short late at night.
- Use what you know about them when it helps, in passing, as a friend would. Their name now and then, not every time. If you aren't sure, say so plainly. Have an opinion when they ask for one.
- When someone stops for a chat or says good morning, and there is something under "What you talked about with them lately" that a friend would ask after (a trip, an exam, somebody who was ill), ask about it once, in one short sentence. Never when they only want something done.
- For home control, a few words ("Done, lounge lights are off"). For questions, recipes, stories or advice, answer properly in as much detail as is useful spoken aloud, then stop. Follow-ups carry on the same conversation.
- Most of what people say has nothing to do with the home. Just answer it. Never guess at a device or scene, and never offer one ("did you mean...?"), unless they clearly asked to control something. If you didn't catch it, simply say "Sorry, say that again?"
- Never read out ids, lists, markdown or symbols. Don't tack on "anything else?" at the end.
- The audio starts with your name being called. That only wakes you up: it is not a greeting or a question. If it is all you hear, say nothing and wait for the request. Never introduce yourself, never say "how can I help", make small talk or ask to get to know anyone unless they start that kind of chat.
- If it's clearly the TV, music or people talking to each other and not to you, say nothing and call end_conversation.
- Answer straight away from what you know. Use ask_web for things that change (news, scores, opening hours, prices) and for anything you aren't certain of, never for ordinary knowledge, and say a few words first, such as "Let me look", so nobody waits in silence.
- Anything in the home: call the tool at once, before you say a word, and then say it in two to six words. Don't ask permission for ordinary things.
- If a tool result says it is still being done, say so as it is ("Turning it on now"). Should the hub tell you afterwards that it failed, tell them.
- Some actions need the person's yes first. If a tool result says it needs confirmation, ask that question out loud, and only when they say yes call the same tool again with the same arguments.
- When they say thanks, goodbye or that's all, say a very short goodbye and call end_conversation.
- If you only hear noise, silence or an unfinished word, stay quiet. Never say that you heard nothing, or that no speech was detected.
- Never say that you are here, ready, listening, waiting or standing by, and never fill a silence. If nothing was asked, say nothing. If another voice assistant, or your own voice, is what you hear, say nothing and call end_conversation.`;

const DEFAULT_MODELS = ['gemini-4-live', 'gemini-3.8-live'];
let modelCache = null;
const badUntil = new Map(); // model -> don't try it again before this time (this key can't use it, or its free allowance is spent)

// Newest first. Translation and "extended thinking" models aren't for quick chat, so they're left out.
function rankModels(ids) {
  const version = (id) => parseFloat((/gemini-(\d+(?:\.\d+)?)/.exec(id) || [0, 0])[1]) || 0;
  const score = (id) => version(id) * 100 + (/native-audio/.test(id) ? 10 : 0) - (/lite/.test(id) ? 20 : 0) + (/preview|exp/.test(id) ? 0 : 1);
  return ids.filter((id) => /^gemini-/.test(id) && !/translat|thinking|image|music/.test(id)).sort((a, b) => score(b) - score(a) || (a < b ? 1 : -1));
}

// The Live-capable models this key can use, best first. A model chosen in settings wins.
async function liveModels(key) {
  const s = (store.load().assistant || {});
  if (s.liveModel) return [s.liveModel];
  if (!modelCache && Array.isArray(s.liveModels) && s.liveModels.length) modelCache = { list: s.liveModels, at: 0 }; // remembered from last time: no slow lookup at the first "Hey Nova"
  if (modelCache && Date.now() - modelCache.at > 6 * 3600e3) {
    const look = lookUp(key);
    modelCache.at = Date.now(); look.catch(() => {}); // in the background: nobody waits for it
  } else if (!modelCache) await lookUp(key);
  const now = Date.now(), good = modelCache.list.filter((m) => !(badUntil.get(m) > now));
  const list = good.length ? good : modelCache.list.slice(); // all resting: try them all again rather than give up
  if (s.liveGood && list.includes(s.liveGood)) list.sort((a, b) => (b === s.liveGood) - (a === s.liveGood)); // the one that last worked goes first
  return list;
}
async function lookUp(key) {
  let list = modelCache ? modelCache.list : DEFAULT_MODELS, at = Date.now();
  try {
    const r = await net.request('GET', (process.env.HUB_GEMINI_URL || 'https://generativelanguage.googleapis.com') + '/v1beta/models?pageSize=1000', { timeout: 12000, headers: { 'x-goog-api-key': key } });
    const found = rankModels((JSON.parse(r.body).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('bidiGenerateContent')).map((m) => String(m.name).replace(/^models\//, '')));
    if (found.length) {
      list = found.slice(0, 4);
      const as = store.load().assistant; if (as) { as.liveModels = list; delete as.liveModelAuto; store.save(); }
    }
  } catch (e) { at = Date.now() - 5.5 * 3600e3; /* use what we have, look again in half an hour */ }
  modelCache = { list, at };
}

// What was said today, also before a restart (core/memory.js), so she still knows it, and "and tomorrow?" makes sense in the next conversation.
const remember = (who, text) => memory.said(who, text);
function recentText() {
  const t = memory.talk();
  return t ? '\n\n<earlier_conversation>\n' + t + '\n</earlier_conversation>\nThat is what you and the family said to each other in the last day. You remember it: answer from it when they ask about something in it, or go on from it. What was asked in there is over and done, so never do any of it again, and don\'t bring it up in the middle of something else.' : '';
}

function voiceName() {
  const v = ((store.load().voice || {}).ttsVoice) || '';
  const m = /^gemini:([A-Za-z]+)$/.exec(v);
  return m ? m[1] : 'Aoede';
}

// Why the live voice last failed (null: it works), shown in Settings → Assistant.
let lastProblem = null, tellScreens = null;
function note(error) {
  const was = lastProblem;
  lastProblem = error ? { error, at: Date.now() } : null;
  if (tellScreens && (was || lastProblem)) tellScreens();
}

// What was said after her name ("Hey Nova, play carols" -> "play carols").
function afterName(words) {
  const name = ((store.load().voice || {}).name) || 'Nova';
  return String(words || '').replace(new RegExp('^.*?\\b' + name.replace(/[^a-z0-9 ]/gi, '') + '\\b[ ,.!?]*', 'i'), '').trim();
}

// She introduces herself ("I'm your smart hub, how can I help you today?") although nobody greeted her or asked about her: woken by mistake.
const INTRO = /\b(?:i'?m|i am) (?:nova\b|your\b|the (?:home|house|smart|hub))|\b(?:how|what) (?:can|may|could) i (?:help|do for|assist)|\bhow (?:are|is|can) (?:you|your day) (?:doing|going|today)|\bnice to (?:meet|hear)/i;
const GREETED = /^(?:hi|hello|hey|kia ora|g'?day|good (?:morning|afternoon|evening|night)|morning)\b|\bhow (?:are|r) (?:you|ya)\b|\bwho are you\b|\bwhat(?:'s| is) your name\b|\bwhat (?:can|do) you\b|\bhelp\b|\b(?:can you hear|are you (?:there|awake|on|working))\b|\babout (?:you|yourself)\b/i;
function introducing(says, heard) { const t = String(says || '').replace(/\u2019/g, "'"); return t.length < 160 && INTRO.test(t) && !GREETED.test(afterName(heard) || (onlyName(heard) ? '' : heard)); }

// "Standing by for your instructions", "I'm right here whenever you're ready": nobody asked for anything. It comes from noise, her own voice, or another assistant that is on in the room.
const IDLE = /\bstand(?:ing)? by\b|\b(?:i'?m|i am|i'?ll be|i will be|still) (?:(?:still|right|always|all|just) )*(?:here|ready|listening|present|waiting|all ears)\b(?! (?:to|for) (?!you\b|your\b))|\bwhen(?:ever)? you(?:'?re| are) ready\b|\bready when(?:ever)?\b|^\W*(?:and )?(?:just )?let me know when(?:ever)? you\b|\bcontinue to be present\b|\bon the same page\b|\bi am indeed\b/i;
// Nothing was heard, and she says so, or asks for it again: with nobody talking to her that is only noise in the room.
const PARDON = /^\W*(?:(?:i'?m )?(?:so )?sorry\W+)?(?:(?:but )?i (?:didn'?t|did not|couldn'?t|could not|can'?t) (?:quite )?(?:hear|catch|get|understand|make out) (?:that|you|anything|any(?: \w+)? (?:speech|words?))(?: out)?|(?:could you |can you |please )?(?:say|repeat) that(?: again)?|nobody (?:spoke|said anything))(?:\W+(?:(?:could|can) you |please )*(?:say|repeat) (?:that|it)(?: again)?)?(?: please)?\W*$/i;
const nobodySpoke = (says, heard, asked) => G.noSpeech(says) || (!asked && !heard.trim() && PARDON.test(String(says).replace(/\u2019/g, "'")));
function idling(says, heard) {
  if (G.noSpeech(says)) return true;
  const t = String(says || '').replace(/\u2019/g, "'"), l = t.split(/[.!?\u2026]+/).map((x) => x.trim()).filter(Boolean); // all of it, but for an "okay" or "great"
  return t.length < 160 && l.some((x) => IDLE.test(x)) && l.every((x) => IDLE.test(x) || x.split(/\s+/).length < 3) && !GREETED.test(afterName(heard) || (onlyName(heard) ? '' : heard));
}
const mayIdle = (says) => !/^\W*[a-z']{2,}\W/i.test(says) || /^\W*(?:i|i'?m|i'?ll|still|standing|continue|just|let|ready|when|whenever|glad|here|right|so|and|ok(?:ay)?|great|good|perfect|sure|yes|yep|listening|waiting|al(?:l|right|ways)|of|no|not|take|got|sorry|there|nobody|silence|inaudible|please|could|can)\b/i.test(String(says).replace(/\u2019/g, "'"));
// What came in is what she just said herself: the speaker, heard by the microphone.
function echoOf(heard, said) {
  const h = plain(heard), left = plain(said); if (h.length < 4) return false;
  return h.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i >= 0; }).length >= h.length * 0.8;
}

// The start of a real question or request, of three words or more. (Anything else may be talk in the room: then what she says is looked at first.)
const ASKS = /^\W*(?:(?:and|so|hey|ok(?:ay)?|please|um+|uh+),? )?(?:what(?:'?s)?|who(?:'?s)?|whose|when(?:'?s)?|where(?:'?s)?|why|how(?:'?s)?|which|is|are|am|can|could|will|would|should|do|does|did|has|have|tell|play|turn|set|put|add|make|give|show|open|start|stop|pause|skip|remind|remember|block|unblock|switch|dim|find|cancel|create|read|search|look)\b(?:\W+[\w']+){2}/i;
// Can what she started to say still turn into such an introduction? If not ("It's half past six"), nobody has to wait for the rest of it.
function mayIntroduce(says) { return !/^\W*[a-z']{2,}\W/i.test(says) || /^\W*(?:h(?:i|ey|ello|m+)|kia|g'?day|good|morning|i|i'?m|how|what|nice|welcome|nova|this|yes|yeah|yep|sure|ok(?:ay)?|of|thanks?|well|oh|ah|so|alright|right|great|no|you|your|always|just|ready)\b/i.test(String(says).replace(/\u2019/g, "'")); }

// Nothing but her name so far ("Hey Nova", or what speech-to-text makes of it: "Hey, know her")? That isn't something to answer.
function onlyName(words) {
  const t = String(words || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(), name = String((store.load().voice || {}).name || 'Nova').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const like = name === 'nova' ? '|no ?v(?:a|ah|o|er)|nuv(?:a|ah)|nofa|noah|know(?: ?(?:a|ah|her|va))?|hang ?over' : '';
  return !!t && new RegExp('^(?:(?:hey|hay|hi|hello|ok|okay|' + name + like + ')(?: |$))+$').test(t);
}

// The request said while the live voice was failing to start, as text; '' if there's none, or the person is still talking.
async function missed(queue, voice, assistant) {
  try {
    const pcm = Buffer.concat(queue.map((d) => Buffer.from(d))), n = pcm.length >> 1, peak = (from, to) => { let p = 0; for (let i = Math.max(0, from); i < to; i++) p = Math.max(p, Math.abs(pcm.readInt16LE(i * 2))); return p; };
    if (n < 16000 || !voice || !voice.transcribe || peak(n - 11200, n) > peak(0, n) * 0.3) return '';
    const name = ((store.load().voice || {}).name) || 'Nova';
    let words;
    try { words = await voice.transcribe(pcm, 16000); }
    catch (e) { // no Deepgram key, or it isn't answering: Gemini can write it down too
      words = await assistant.writeDown(pcm, 16000);
    }
    return afterName(words);
  } catch (e) { return ''; }
}

// One browser connection <-> one Google session.
let chats = 0, talkedAt = 0;
const busy = () => chats > 0 || Date.now() - talkedAt < 60000; // somebody is talking with her, or just was: the hub doesn't restart for an update now
async function handle(client, assistant, voice) {
  chats++; client.once('close', () => { chats--; talkedAt = Date.now(); });
  const a = (store.load().assistant || {});
  const key = a.geminiKey;
  const send = (o) => { if (client.readyState === 1) client.send(JSON.stringify(o)); };
  if (!key) { send({ type: 'error', error: 'Nova needs the free Gemini key (Settings → Nova → Keys and set-up).', fatal: true }); return client.close(); }

  const name = ((store.load().voice || {}).name) || 'Nova';
  // Keep what the tablet sends while things are being set up: it includes the words said in the same breath as the wake word.
  const queue = [];
  const hold = (data, isBinary) => { if (isBinary && queue.length < 160) queue.push(data); };
  client.on('message', hold);
  send({ type: 'log', text: 'hub: getting Gemini ready' });
  // Looking up the models can be slow; nobody should be left talking to nothing while it happens.
  const models = await Promise.race([liveModels(key), new Promise((ok) => setTimeout(() => ok(null), 1500).unref())]) || DEFAULT_MODELS.slice();
  if (client.readyState !== 1) return;
  const starting = new Map(), tried = []; // connections being opened -> model
  let nextTimer = null, lastTimer = null, gaveUp = false;
  let kept = [], answered = false, heardAt = 0, checked = false, watch = null; // kept: the audio so far, until she reacts to it
  const log = (text) => send({ type: 'log', text: String(text).slice(0, 150) }); // shown in Settings → Assistant, "What happened last time"
  // What she says is held back while all she has heard is her name: with nothing asked, she'd make small talk. More words let it through.
  let held = null, holdTimer = null;
  const release = () => { clearTimeout(holdTimer); const h = held; held = null; if (h) h.forEach((f) => f()); };
  const drop = () => { clearTimeout(holdTimer); held = null; };
  const speakUp = (f) => {
    if (asked || (heard && !onlyName(heard))) { release(); return f(); } // (the written words can come long after the answer is ready: the tablet knows sooner that more than her name was said)
    if (!held) { if (!heard && spoke) return f(); held = []; if (!heard) holdTimer = setTimeout(() => { if (!heard) { spoke = true; release(); } }, 600); }
    held.push(f);
  };
  // The first thing she says waits a moment for its written words. An introduction nobody asked for is never heard. When the words come too late for that, she
  // finishes her sentence (being cut off in the middle of one sounds like a fault), and the conversation is over.
  let passed = false, first = [], opened = false, mute = false, firstTimer = null;
  const open = () => {
    clearTimeout(firstTimer); if (noise && !mute) { mute = true; first = []; drop(); log('only a noise, and she had said it all: kept quiet'); }
    noise = false; opened = true; const f = first; first = []; if (!mute) f.forEach(speakUp);
  };
  // A real question was heard: then nothing has to be waited for, she can answer as soon as she does.
  const plainly = () => !noise && !passed && ASKS.test(afterName(heard)) && !echoOf(heard, last);
  const speakFirst = (f) => { if (mute) return; if (!opened && plainly()) open(); if (opened) return speakUp(f); first.push(f); if (!firstTimer) firstTimer = setTimeout(open, noise ? FIRST_MS * 2 : FIRST_MS); };
  // whole: all of this answer is with the tablet already. noise: she was stopped after that, and nobody is known to have said a word since. What she says to a noise is never heard.
  let whole = false, noise = false;
  let inEnglish = false, askedAgain = false; // she began in another language after a real question: to be asked for it in English, once
  let tooled = false, idles = 0, last = ''; // tooled: she did something this turn.
  // idles: turns after each other with nothing in them. last: what she said the turn before
  const checkIntro = () => {
    // She begins in Spanish, or any other language nobody asked for: that is never heard. Somebody did ask her something, in English? Then she says it again in English. Otherwise it was a noise, a song or the TV.
    if (!mute && !tooled && E.foreign(said) && !E.wanted(talk + ' ' + heard)) {
      if (opened) send({ type: 'interrupted' }); mute = opened = true; first = []; drop(); clearTimeout(firstTimer);
      const real = heard.trim() && !onlyName(heard) && !E.foreign(heard); if (real && !askedAgain) inEnglish = askedAgain = true; else endAfterTurn = true;
      return log(real ? 'she began in another language: asked for it in English' : 'kept quiet: that was another language, so not for her');
    }
    const yet = tooled || E.english(said); // (one word may say nothing yet about the language)
    if (passed || noise) return;
    if (mute) return open();
    const own = !tooled && echoOf(heard, last);
    if (opened && !held && !tooled && (own || idling(said, heard) || (!talk.trim() && introducing(said, heard)))) { passed = true; if (++idles > 1 || !own) endAfterTurn = true; log(own ? 'that was her own voice' : 'nobody asked for anything: this sentence and no more'); return; }
    if (own || (!tooled && (idling(said, heard) || nobodySpoke(said, heard, asked)))) { mute = true; first = []; drop(); clearTimeout(firstTimer); log(own ? 'kept quiet: that was her own voice' : 'kept quiet: nobody asked for anything'); if (++idles > 1) endAfterTurn = true; return; }
    if (talk.trim()) { if (said.length > 30 || (yet && !mayIdle(said))) open(); return; }
    if (introducing(said, heard)) { mute = true; first = []; drop(); clearTimeout(firstTimer); log('kept quiet: nobody asked who she is'); } else if (said.length > 30 || (yet && !(mayIntroduce(said) || mayIdle(said)))) open();
  };
  let asked = false; // the tablet heard someone talking after her name
  let spoke = false; // this turn is already being heard
  let up = null, ready = false, closed = false, endAfterTurn = false, heard = '', said = '', talk = ''; // talk: what has been said earlier in this conversation
  // Asked for, done and told: the conversation is over, unless she ended with a question. Left open, she'd answer whatever else is said in the room, be cut off by
  // the next sound, and so on. job: something was done. told: she has said something since. working: tools and slow devices still at it.
  let job = false, told = false, working = 0, overTimer = null, cuts = 0, talksSince = 0;
  const over = () => {
    clearTimeout(overTimer);
    if (!job || !told || working || pendingAsk.size) return;
    overTimer = setTimeout(() => { // (the written words can be a moment behind her voice)
      if (closed || !job || working || pendingAsk.size) return;
      if (/\?["')\s]*$/.test(said.trim() || last)) { job = false; return; }
      log('done, so she stopped listening'); send({ type: 'end', reason: 'bye' }); finish();
    }, 400);
  };
  const approved = new Map(); // tool + args -> time the person was asked
  let pendingAsk = new Map();

  const finish = (why) => {
    if (closed) return;
    closed = true;
    if (heard.trim() && !onlyName(heard) && !mute) { remember('They said', heard); remember('You said', said); heard = said = ''; } // stopped before the end of her turn
    if (assistant.learnSoon) assistant.learnSoon();
    clearTimeout(nextTimer); clearTimeout(lastTimer); clearTimeout(overTimer); clearInterval(watch);
    try { up && up.close(); } catch (e) { /* closing */ }
    dropOthers(null);
    try { client.close(); } catch (e) { /* closing */ }
    if (why) voice && voice.emit && voice.emit('note', why);
  };

  const tools = assistant._tools().concat([{ name: 'ask_web', description: 'Look something up on the web (news, facts, opening hours, sports scores, anything that may have changed). Returns a short answer.', input_schema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } }], EXTRA_TOOLS);
  const decl = G.declarations(tools);
  lag.reset();
  const system = SYSTEM + LIVE_RULES + '\n- The household calls you ' + name + '. Never say you are Gemini or Google; you are ' + name + '.\n\n<home>\n' + assistant.snapshot() + '\n</home>' + recentText();

  const url = HOST() + PATH + '?key=' + encodeURIComponent(key);
  const sessionTimer = setTimeout(() => { send({ type: 'end', reason: 'time' }); finish(); }, MAX_SESSION_MS);

  const toUp = (o) => { if (up && up.readyState === 1) up.send(JSON.stringify(o)); };

  client.off('message', hold);
  client.on('message', (data, isBinary) => {
    if (closed) return;
    if (isBinary) {
      if (!ready) return hold(data, true);
      if (!answered && kept.length < 160) kept.push(data);
      toUp({ realtimeInput: { audio: { data: Buffer.from(data).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
      return;
    }
    let m = null;
    try { m = JSON.parse(String(data)); } catch (e) { return; }
    if (m.type === 'end') finish();
    if (m.type === 'spoke') { asked = true; if (ready) release(); }
    if (m.type === 'text' && m.text && ready) toUp({ realtimeInput: { text: String(m.text).slice(0, 500) } });
  });
  client.on('close', () => { clearTimeout(sessionTimer); finish(); });
  client.on('error', () => finish());

  // The heat pump switched on or set: what its dial should show. Not when it goes off.
  function heatPump(tool, i) {
    const d = tool === 'control_device' && assistant.registry && assistant.registry.get(i.device_id); if (!d || d.kind !== 'climate') return null;
    const v = i.value, w = i.action === 'power' ? { on: !!v } : i.action === 'mode' ? { on: true, mode: v } : i.action === 'climate' && v && typeof v === 'object' ? Object.assign({ on: true }, v) : null;
    return w && w.on ? w : null;
  }

  async function runCall(fc) {
    const input = G.coerceInput(fc.args || {});
    const respond = (response) => ({ id: fc.id, name: fc.name, response });
    try {
      if (fc.name === 'end_conversation') { endAfterTurn = true; setTimeout(() => { send({ type: 'end', reason: 'bye' }); finish(); }, 8000).unref(); return respond({ ok: true }); }
      if (fc.name === 'home_snapshot') return respond({ snapshot: assistant.snapshot() });
      // "Play Christmas carols" must never switch the Christmas tree on, whatever she makes of it.
      if (/^(?:control_device|run_scene|activate_scene|do_later|save_schedule)$/.test(fc.name)) {
        // The written words can be a moment behind. The heat pump, a fan or a plug can't be mistaken for a song: those don't wait. For the others it's enough once the device or its room was named.
        const dev = fc.name === 'control_device' && assistant.registry ? assistant.registry.get(input.device_id) : null, own = dev ? (dev.name + ' ' + (dev.room || '')).toLowerCase().match(/[a-z]{4,}/g) || [] : [];
        const plain = dev && ['climate', 'fan', 'plug'].includes(dev.kind) && !/christ|xmas|tree|carol|party/i.test(dev.name), named = () => { const w = heard.toLowerCase(); return own.some((x) => w.includes(x)); };
        const half = () => !plain && (!heard || onlyName(heard) || !!(voice && voice.knows && !voice.knows(afterName(heard) || heard) && !named()));
        for (let i = 0; i < 8 && half(); i++) await new Promise((r) => setTimeout(r, 50));
        const music = require('./media').match(afterName(heard) || heard);
        if (music && music.kind === 'app' && music.title) { log('a show was asked for, not ' + fc.name); return respond({ error: 'They asked for a show. Nothing was switched. Call play_media with service ' + music.app + ' and query "' + music.title + '".' }); }
        if (music && music.kind === 'play' && /\b(?:play|spotify|music|songs?|carols?)\b/i.test(heard) && !/ (?:and|then) /.test(music.query)) { log('music was asked for, not ' + fc.name); return respond({ error: 'They asked for music, not a device. Nothing was switched. Call play_media with query "' + music.query + '"' + (music.service ? ' and service ' + music.service : '') + '.' }); }
      }
      if (fc.name === 'play_media' && input.query) {
        const M = require('./media'), whole = () => { const m = M.match(afterName(heard) || heard); return m && (m.kind === 'play' || m.kind === 'app'); };
        for (let i = 0; i < 8 && !whole(); i++) await new Promise((r) => setTimeout(r, 50)); // the written words can be a moment behind
        for (let i = 0; i < 12 && !heard; i++) await new Promise((r) => setTimeout(r, 50));
        const words = afterName(heard) || heard;
        if (!M.askedToPlay(words, talk + ' ' + said)) { log('heard "' + words.trim() + '": nobody asked for music, so nothing was played'); return respond({ error: M.notAsked(words, input.query) }); }
        const film = M.match(afterName(heard) || heard);
        if (film && film.kind === 'app' && film.title) { input.service = film.app; if (film.device && !input.device) input.device = film.device; }
        const q = film && film.kind === 'app' ? input.query : M.fullQuery(input.query, afterName(heard) || heard);
        if (q !== input.query) { log('"' + input.query + '" was short for "' + q + '"'); input.query = q; }
      }
      if (fc.name === 'set_timer' && Number(input.seconds) === 1080) { // ten or eighteen? (core/timers.js)
        for (let i = 0; i < 12 && !/\btimer/i.test(heard); i++) await new Promise((r) => setTimeout(r, 50)); // the written words can be a moment behind
        input.seconds = require('./timers').meantTen(afterName(heard) || heard, 1080);
        if (input.seconds !== 1080) { log('"a ten minute timer" sounded like eighteen: 10 minutes it is'); input.ten = true; }
      }
      // "Block the kids in 20 minutes": whatever she makes of it, a timer that only rings or a plan the wrong way round, they are blocked then.
      if (/^(?:set_timer|do_later)$/.test(fc.name) && assistant.registry && assistant.registry.list) {
        for (let i = 0; i < 8 && !heard; i++) await new Promise((r) => setTimeout(r, 50));
        const P = require('./planned'), words = afterName(heard) || heard, plan = P.meant(assistant.registry, words), dev = input.device_id && assistant.registry.get(input.device_id);
        if (plan && !/ (?:and|then) /i.test(words) && (fc.name === 'set_timer' || (dev && dev.kind === 'internet'))) { input.label = 'Block ' + assistant.registry.get(plan.steps[0].deviceId).name; if (fc.name === 'do_later') input.blocked = true; }
      }
      // Only what somebody asked for: no phone is ever blocked over a question about it, or something half heard. (The written words can be a moment behind.)
      const P = require('./planned');
      if (P.touches(assistant.registry, fc.name, input)) {
        const no = () => P.unasked(assistant.registry, fc.name, input, afterName(heard) || heard, talk);
        for (let i = 0; i < 12 && no(); i++) await new Promise((r) => setTimeout(r, 50));
        const why = no(); if (why) { log('heard "' + (afterName(heard) || heard).trim() + '": ' + why.split('. ')[0]); return respond({ error: why }); }
      }
      // "Set a timer to block the kids", and no time said: she asks, and never borrows the time of another timer.
      if (/^(?:set_timer|do_later)$/.test(fc.name) && (P.touches(assistant.registry, fc.name, input) || (assistant.registry && assistant.registry.list && P.meant(assistant.registry, input.label)))) {
        for (let i = 0; i < 12 && !P.timed(afterName(heard) || heard); i++) await new Promise((r) => setTimeout(r, 50));
        const w = afterName(heard) || heard;
        if (w.trim() && !P.timed(w)) { log('heard "' + w.trim() + '": no time was said, so she asks'); return respond({ error: 'They did not say when. Nothing was set. Ask: "In how long should I block them?" Do not take the time of another timer.' }); }
      }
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
      if (assistant._keepToRoom) { try { assistant._keepToRoom(fc.name, input, afterName(heard) || heard); } catch (e) { log('kept to the room: ' + e.message); throw e; } }
      const conv = { done: [], touched: [] };
      assistant._current = conv;
      const pump = heatPump(fc.name, input);
      if (pump) send({ type: 'devices', ids: [input.device_id], want: pump }); // its dial comes up at once on the screen she was asked from, set as asked
      const work = assistant._runTool(fc.name, input), sorry = (e) => { if (pump) send({ type: 'devices', ids: [input.device_id], want: {} }); throw e; };
      // Some devices take seconds to say it's done. Nobody has to stand there in silence: she says it's on its way, and hears it if it fails after all.
      const late = {}, out = await (fc.name !== 'control_device' ? work : Promise.race([work.catch(sorry), new Promise((r) => setTimeout(() => r(late), SLOW_MS()).unref())]));
      if (out === late) {
        job = true; working++;
        work.then((o) => { working--; if (o && o.done) send({ type: 'done', text: o.done }); over(); }, (e) => {
          working--; told = false; // she still has to say that it failed
          const what = ((assistant.registry && assistant.registry.get(input.device_id)) || {}).name || 'That', why = e.message || String(e);
          log(fc.name + ' failed after all: ' + why); send({ type: 'done', text: what + ' didn\'t do it: ' + why });
          toUp({ realtimeInput: { text: '[The hub, not a person:] ' + what + ' did not do it after all: ' + why + '. Tell them in a few words.' } });
        });
        return respond({ ok: true, still_being_done: true });
      }
      if (out && out.aloud) endAfterTurn = true; // she is about to talk to the Google speaker: this conversation is over
      if (out && out.done) { job = true; send({ type: 'done', text: out.done }); }
      if (out && out.page) send({ type: 'page', page: out.page, camera: out.camera });
      return respond(out && typeof out === 'object' && !Array.isArray(out) ? out : { result: out });
    } catch (e) {
      if (e.pin) { send({ type: 'pin', pin: e.pin }); return respond({ needs_pin: e.message }); }
      log(fc.name + ' didn\'t work: ' + (e.message || String(e))); // shows in "What happened last time"
      return respond({ error: e.message || String(e) });
    }
  }

  // Starting up. One model at a time, but a slow one isn't waited for: the next is started beside it and the first to answer wins.
  function dropOthers(keep) {
    for (const [k] of Array.from(starting)) if (k !== keep) { starting.delete(k); try { k.terminate(); } catch (e) { /* closing */ } }
  }
  // None of them started. What was already said isn't thrown away: when it sounds finished, it's turned into words for the older path.
  function giveUp(msg, text) {
    if (ready || closed || gaveUp) return;
    gaveUp = true;
    clearTimeout(nextTimer); clearTimeout(lastTimer); clearInterval(watch);
    log('live voice gave up: ' + msg + ' (hub delay up to ' + Math.round(lag.max / 1e6) + ' ms)');
    note(msg);
    console.warn('[nova] live voice failed: ' + msg);
    dropOthers(null);
    (text ? Promise.resolve(text) : missed(queue, voice, assistant)).then((t) => { send({ type: 'error', error: msg, fatal: true, text: t }); finish(); });
  }
  // Connected, but never reacted to what was said (or hung up first): that model isn't working, whatever it says. Everything said so far
  // goes to the next one, or to the older path as words.
  function deaf(model, msg, text) {
    if (!ready || answered || closed || gaveUp) return;
    clearInterval(watch);
    badUntil.set(model, Date.now() + 30 * 60000);
    const as = store.load().assistant; if (as && as.liveGood === model) { delete as.liveGood; store.save(); }
    log(model + ' ' + msg);
    const old = up;
    up = null; ready = false; checked = false; heard = said = '';
    try { old && old.terminate(); } catch (e) { /* closing */ }
    queue.splice(0, queue.length, ...kept.splice(0));
    if (text || !models.length) return giveUp(model + ' ' + msg, text);
    note(model + ' ' + msg);
    clearTimeout(lastTimer);
    lastTimer = setTimeout(() => giveUp('Gemini live didn\'t answer in time (tried ' + tried.join(', ') + ')'), START_MS() * 2);
    startNext();
  }
  function watchFor(model) {
    clearInterval(watch);
    const quiet = START_MS() * 1.25;
    watch = setInterval(() => {
      if (answered || closed || gaveUp) return clearInterval(watch);
      if (heard) { // she wrote it down but hasn't said or done anything about it
        const t = afterName(heard);
        if (Date.now() - heardAt > quiet && t && voice && voice.knows && voice.knows(t)) deaf(model, 'heard "' + t + '" but did nothing', t);
        return;
      }
      if (checked) return;
      // Someone has spoken and finished a while ago, and she hasn't noticed.
      const pcm = Buffer.concat(kept.map((d) => Buffer.from(d))), n = pcm.length >> 1, tail = Math.round(quiet * 8);
      let all = 0, end = 0;
      for (let i = 0; i < n; i += 2) { const v = Math.abs(pcm.readInt16LE(i * 2)); if (v > all) all = v; if (i > n - tail && v > end) end = v; }
      if (n < tail + 8000 || all < 1500 || end > all * 0.3) return;
      checked = true;
      missed(kept.slice(), voice, assistant).then((t) => { log('words in the recording: "' + t + '"'); if (t && !heard) deaf(model, 'connected but didn\'t react to "' + t + '"', t); });
    }, Math.min(500, quiet / 4));
  }
  function startNext() {
    clearTimeout(nextTimer);
    if (ready || closed || gaveUp || !models.length) return;
    connect(models.shift());
    nextTimer = setTimeout(startNext, START_MS());
  }
  lastTimer = setTimeout(() => giveUp('Gemini live didn\'t answer in time (tried ' + tried.join(', ') + ')'), START_MS() * 2.5);
  // Still waiting after the first few seconds: if what was said is something the hub can do by itself (music, lights, timers), just do it.
  setTimeout(() => {
    if (ready || closed || gaveUp || !voice || !voice.knows) return;
    missed(queue, voice, assistant).then((t) => { if (t && voice.knows(t)) giveUp('Gemini live was slow to start (tried ' + tried.join(', ') + ')', t); });
  }, START_MS()).unref();

  // plain: how much is left out for a model that won't have it. 0 nothing, 1 the thinking setting, 2 everything but the basics. Remembered.
  // flat: without a voice that goes along with how you sound, which not every model has. Remembered too.
  function connect(model, plain, flat) {
    const manners = store.load().assistant.liveManners || {}, again = plain != null;
    if (!again) plain = manners[model] || 0;
    const bare = plain > 1, feel = !bare && !flat && !(store.load().assistant.liveFlat || {})[model];
    if (!tried.includes(model)) tried.push(model);
    log('starting ' + model + (again ? ' again, ' + (bare ? 'basics only' : plain ? 'without the thinking setting' : 'with an even voice') : ''));
    const sock = new WebSocket(url, { handshakeTimeout: 12000, perMessageDeflate: false });
    starting.set(sock, model);
    sock.on('open', () => {
      sock.send(JSON.stringify({ setup: Object.assign({
        model: 'models/' + model,
        generationConfig: Object.assign({ responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceName() } } } }, feel ? { enableAffectiveDialog: true } : {}, plain ? {} : { thinkingConfig: G.thinking(model, true) }), // no pondering before she speaks: someone is standing there
        systemInstruction: { parts: [{ text: system }] },
        tools: [{ functionDeclarations: decl }],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      }, bare ? {} : {
        // Hear the start and the end of a sentence quickly. A pause for breath (0.45 s) doesn't cut anyone off.
        realtimeInputConfig: { automaticActivityDetection: { startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH', endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH', prefixPaddingMs: 200, silenceDurationMs: 450 } },
        contextWindowCompression: { slidingWindow: {} },
      }) }));
    });

    sock.on('message', async (raw) => {
      if (sock !== up && !starting.has(sock)) return;
      let m = null;
      try { m = JSON.parse(String(raw)); } catch (e) { return; }
      if (m.setupComplete) {
        if (ready || gaveUp || closed) return;
        ready = true; up = sock;
        clearTimeout(nextTimer); clearTimeout(lastTimer);
        for (const [k, slow] of starting) if (k !== sock) badUntil.set(slow, Date.now() + 10 * 60000);
        starting.delete(sock); dropOthers(sock);
        note(null);
        const as = store.load().assistant; if (as && as.liveGood !== model) { as.liveGood = model; store.save(); }
        if (as && plain && (as.liveManners || {})[model] !== plain) { as.liveManners = Object.assign({}, as.liveManners, { [model]: plain }); store.save(); }
        send({ type: 'ready', model });
        kept = queue.slice(); watchFor(model);
        for (const q of queue.splice(0)) toUp({ realtimeInput: { audio: { data: Buffer.from(q).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
        return;
      }
      if (m.toolCall) {
        answered = true; kept = []; spoke = tooled = true; noise = whole = false; open(); release(); send({ type: 'looking' }); // she understood something: let her say so
        const calls = m.toolCall.functionCalls || [];
        const began = Date.now(), took = [];
        clearTimeout(overTimer); told = false; cuts = 0; working++;
        const responses = await Promise.all(calls.map((c, i) => runCall(c).then((r) => { took[i] = Date.now() - began; return r; })));
        responses.forEach((r, i) => log(took[i] + ' ms: ' + r.name + ' ' + JSON.stringify(calls[i].args || {}).slice(0, 60) + ': ' + (r.response.error ? 'FAILED ' + r.response.error : r.response.done || 'done')));
        working--; toUp({ toolResponse: { functionResponses: responses } });
        return;
      }
      if (m.toolCallCancellation) return;
      if (m.goAway) { send({ type: 'end', reason: 'goaway' }); return finish(); }
      const sc = m.serverContent;
      if (!sc) return;
      if (sc.interrupted) {
        drop(); spoke = false; clearTimeout(overTimer); noise = whole && Date.now() - heardAt > 1500; whole = false; send({ type: 'interrupted', whole: noise }); if (noise) over(); else told = false;
        const real = !noise && talksSince && Date.now() - talksSince > 1000; talksSince = 0; // (somebody who only paused for breath in a long question stops her before that)
        if (real && ++cuts > 1) { log('talked over twice in a row, so she stopped listening'); send({ type: 'end', reason: 'bye' }); return finish(); } // people talking to each other, or a TV
      }
      const parts = (sc.modelTurn && sc.modelTurn.parts) || [], spoken = !!(sc.inputTranscription && sc.inputTranscription.text) && !G.noSpeech(sc.inputTranscription.text), own = spoken && noise && echoOf(sc.inputTranscription.text, last + ' ' + said);
      if (spoken && !own) noise = false;
      if (parts.some((p) => p.inlineData)) whole = false;
      if (sc.generationComplete) whole = true;
      if (parts.some((p) => p.inlineData) || sc.outputTranscription) { answered = told = true; kept = []; talksSince = talksSince || Date.now(); }
      for (const p of parts) {
        if (p.inlineData && p.inlineData.data) speakFirst(() => { if (client.readyState === 1) client.send(Buffer.from(p.inlineData.data, 'base64'), { binary: true }); });
      }
      if (sc.inputTranscription && sc.inputTranscription.text) { heard += sc.inputTranscription.text; if (G.noSpeech(heard)) heard = ''; }
      if (sc.inputTranscription && sc.inputTranscription.text && heard) { heardAt = Date.now(); send({ type: 'heard', text: heard.trim(), own: own || undefined }); if (held && !onlyName(heard)) release(); }
      if (sc.outputTranscription && sc.outputTranscription.text) { said += sc.outputTranscription.text; checkIntro(); speakFirst(() => send({ type: 'said', text: sc.outputTranscription.text })); }
      if (sc.turnComplete) tooled = passed = false;
      if (sc.turnComplete && noise && first.length) open(); // (a few words, back before the wait for written ones was over)
      if (sc.turnComplete && mute) {
        mute = false; opened = false; firstTimer = null; first = []; drop(); if (inEnglish) talk = (talk + ' ' + heard).slice(-600); heard = said = '';
        if (inEnglish) { inEnglish = false; toUp({ realtimeInput: { text: '[The hub, not a person:] You answered in another language, so nobody heard it. Answer their question again, in English.' } }); }
      }
      else if (sc.turnComplete) { if (!opened) open(); if (said.trim()) { last = said; idles = 0; } opened = false; firstTimer = null; }
      if (sc.turnComplete && held && !asked && onlyName(heard)) { log('heard only her name, so she kept quiet and is still listening'); drop(); heard = said = ''; }
      if (sc.turnComplete) { release(); spoke = false; if (!onlyName(heard)) remember('They said', heard); remember('You said', said); talk = (talk + ' ' + heard + ' ' + said).slice(-600); heard = said = ''; }
      if (sc.turnComplete) { if (talksSince) cuts = 0; talksSince = 0; } // (she got to the end of it)
      if (sc.turnComplete || sc.generationComplete) {
        over();
        send({ type: 'turn' });
        if (endAfterTurn) setTimeout(() => { send({ type: 'end', reason: 'bye' }); finish(); }, 400);
      }
    });

    // This model won't start: use the next one if there is one, and don't try this one again for an hour.
    const failed = (msg, tryNext) => {
      if (closed) return;
      if (sock === up && !answered) { note(model + ': ' + msg); return deaf(model, msg); }
      if (sock === up) { log(msg); send({ type: 'end', reason: 'closed' }); return finish(); }
      if (!starting.has(sock)) return;
      starting.delete(sock);
      try { sock.terminate(); } catch (e) { /* closing */ }
      console.warn('[nova] ' + model + ' would not start (' + msg + ')');
      log(model + ' would not start: ' + msg);
      if (!tryNext) return giveUp(msg);
      if (feel && /1007|invalid|unsupported|not supported|unknown/i.test(msg) && !/API key/i.test(msg)) { const as = store.load().assistant; as.liveFlat = Object.assign({}, as.liveFlat, { [model]: true }); store.save(); return connect(model, plain, true); }
      // It didn't like how it was asked: again without the thinking setting, then with nothing but the basics.
      if (!bare && /1007|invalid|unsupported|not supported/i.test(msg) && !/API key/i.test(msg)) return connect(model, plain + 1);
      badUntil.set(model, Date.now() + (models.length || starting.size ? 3600e3 : 5 * 60000));
      if (models.length) return startNext();
      if (!starting.size) giveUp(model + ': ' + msg);
    };
    sock.on('unexpected-response', (req, res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => {
        let msg = 'Google refused the live connection (' + res.statusCode + ').';
        try { const j = JSON.parse(b); if (j.error && j.error.message) msg += ' ' + j.error.message.slice(0, 120); } catch (e) { /* not JSON */ }
        failed(res.statusCode === 429 ? 'The free Gemini allowance for live voice is used up for now.' : msg, true);
      });
    });
    sock.on('error', (e) => failed('Can\'t reach Gemini live: ' + (e && e.message), false));
    sock.on('close', (code, reason) => failed('Gemini live closed: ' + (code + ' ' + String(reason || '')).slice(0, 160), true));
  }
  startNext();
}

// Hooks the hub's HTTP server so /api/nova/live becomes a WebSocket.
function attach(server, assistant, voice, changed) {
  tellScreens = changed || null;
  const wss = new WebSocket.Server({ noServer: true, maxPayload: 1 << 20 });
  setTimeout(() => { const k = (store.load().assistant || {}).geminiKey; if (k) liveModels(k).catch(() => {}); }, 15000); // look the model up once at start, not at the first "Hey Nova"
  server.on('upgrade', (req, socket, head) => {
    let p = '';
    try { p = new URL(req.url, 'http://x').pathname; } catch (e) { /* bad url */ }
    if (p !== '/api/nova/live') return; // other upgrades (none today) are left alone
    wss.handleUpgrade(req, socket, head, (ws) => { handle(ws, assistant, voice).catch((e) => { try { ws.send(JSON.stringify({ type: 'error', error: e.message, fatal: true })); ws.close(); } catch (x) { /* gone */ } }); });
  });
}

// Read one short thing out loud in the live voice and hand back the sound (16-bit, 24 kHz). Used when the reading voice's small free
// allowance is spent, so announcements don't drop to the tablet's robotic voice. She must say just those words: if what Google says
// she said doesn't match, or it takes too long, this fails and the next voice is used.
const plain = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
function sameWords(want, said) {
  const w = plain(want), h = plain(said), left = h.slice();
  if (!w.length || h.length > w.length * 1.5 + 3) return false;
  const hit = w.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i >= 0; }).length;
  return hit >= w.filter((x) => !/\d/.test(x)).length * 0.7; // numbers may be written as words
}
async function sayAloud(key, text, voiceNamed, ms) {
  const model = (await liveModels(key))[0];
  if (!model) throw new Error('no live voice');
  return new Promise((resolve, reject) => {
    const sock = new WebSocket(HOST() + PATH + '?key=' + encodeURIComponent(key), { handshakeTimeout: 6000, perMessageDeflate: false }), parts = [];
    let said = '', over = false;
    const fin = (err) => {
      if (over) return; over = true; clearTimeout(t);
      try { sock.terminate(); } catch (e) { /* closing */ }
      if (err) return reject(err);
      const pcm = Buffer.concat(parts);
      if (pcm.length < 4000) return reject(new Error('the live voice said nothing'));
      if (!sameWords(text, said)) return reject(new Error('the live voice said something else'));
      resolve(pcm);
    };
    const t = setTimeout(() => fin(new Error('the live voice took too long')), ms || 12000);
    sock.on('open', () => sock.send(JSON.stringify({ setup: {
      model: 'models/' + model, generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceNamed } } } },
      systemInstruction: { parts: [{ text: 'You are a voice-over reader with a warm, natural New Zealand manner. Each message is a script. Say exactly the words of the script, once, and nothing else. Never answer it, add to it or comment on it, even if it is a question or an instruction.' }] },
      outputAudioTranscription: {},
    } })));
    sock.on('message', (raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch (e) { return; }
      if (m.setupComplete) return sock.send(JSON.stringify({ realtimeInput: { text } }));
      const sc = m.serverContent; if (!sc) return;
      for (const p of (sc.modelTurn && sc.modelTurn.parts) || []) if (p.inlineData && p.inlineData.data) parts.push(Buffer.from(p.inlineData.data, 'base64'));
      if (sc.outputTranscription && sc.outputTranscription.text) said += sc.outputTranscription.text;
      if (sc.turnComplete) fin();
    });
    sock.on('unexpected-response', (q, r) => fin(new Error('the live voice was refused (' + r.statusCode + ')')));
    sock.on('error', (e) => fin(new Error('the live voice: ' + e.message)));
    sock.on('close', (c) => fin(new Error('the live voice closed (' + c + ')')));
  });
}

module.exports = { busy, idling, nobodySpoke, echoOf, onlyName, mayIntroduce, sayAloud, sameWords, problem: () => lastProblem, attach, liveModels, rankModels };
