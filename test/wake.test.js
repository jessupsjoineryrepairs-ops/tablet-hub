'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// The wall's listener (public/voice.js) with a pretend microphone, recogniser and cloud.
async function listener(sens, cloudText, cloud = true, live = true, store = {}, ear = null) {
  const h = { urls: [], sizes: [], commands: [], nothing: 0, mics: [], store, wakes: [], recs: [], calls: 0, maybe: [], ahead: 0, later(ms) { h.ahead += ms; } };
  class Rec { constructor(rate, list) { this.list = list; this.on_ = {}; h.recs.push(this); } setWords() {} on(k, f) { this.on_[k] = f; } remove() {} acceptWaveformFloat() { this.got = (this.got || 0) + 1; } retrieveFinalResult() {} }
  const win = {
    Vosk: { createModel: async () => ({ KaldiRecognizer: Rec, terminate() {} }) },
    AudioContext: class { constructor() { this.sampleRate = 16000; this.state = 'running'; } createMediaStreamSource() { return { connect() {} }; } createScriptProcessor() { h.sp = { connect() {}, disconnect() {} }; return h.sp; } },
  };
  // Her own ear (public/ear/worker.js), pretend: h.sure(5.2) is what it makes of the next bit of sound.
  if (ear) {
    win.WebAssembly = {};
    win.Worker = class { constructor(u) { h.worker = this; h.workers = (h.workers || 0) + 1; h.told = []; assert.strictEqual(u, '/ear/worker.js'); setTimeout(() => this.onmessage({ data: ear.error ? { error: ear.error } : { ready: { lines: ear.lines || { 1: { sure: 6, maybe: 2, faint: 0 }, 2: { sure: 5, maybe: 1, faint: -1 }, 3: { sure: 4, maybe: 0, faint: -1.5 } } } } }), 5); }
      postMessage(m) { h.told.push(m.fresh ? 'fresh' : m.hear.length); if (m.hear) { const s = h.next; h.next = undefined; this.onmessage({ data: { sure: s === undefined ? -8 : s } }); } } terminate() { this.gone = true; } };
    h.sure = (...l) => l.forEach((s) => { h.next = s; h.block(0.1); });
  }
  const ctx = { window: win, location: { origin: 'http://x', host: 'x' }, console, setTimeout: (f, ms) => setTimeout(f, ms > 20 ? ms - 3 : ms), clearTimeout, // (timers may fire a moment early)
    setInterval: (f) => { h.watch = f; return 1; }, clearInterval() {}, Date: class extends Date { static now() { return super.now() + h.ahead; } }, Math, JSON, Float32Array, Int16Array, Promise,
    navigator: { userAgent: 'test', mediaDevices: { getUserMedia: async (c) => { h.mics.push(c.audio.noiseSuppression); return { getTracks: () => [{ readyState: 'live', stop() {} }] }; } } }, document: { addEventListener() {} }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    fetch: async (u, o) => (u.includes('/warm') && (h.warm = (h.warm || 0) + 1), { json: async () => { if (u.includes('cmd=1')) { h.sizes.push(o.body.byteLength / 32000); return { ok: true, text: h.said || '', tried: ['Deepgram heard nothing'] }; } if (u.includes('vocab')) return { name: 'Nova', words: ['lights'], sens, cloud, aliases: [] }; h.calls++; if (o && o.body && o.body.byteLength) h.sent = o.body.byteLength / 32000; if (h.slow) await new Promise((r) => setTimeout(r, h.slow)); const said = Array.isArray(cloudText) ? cloudText[Math.min(h.calls, cloudText.length) - 1] : h.plain !== undefined && u.includes('plain=1') ? h.plain : cloudText; return said === null ? { ok: false } : { ok: true, text: said }; } }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'voice.js'), 'utf8'), ctx);
  await win.HubVoice.start({ onWake: (w) => { h.wakes.push(w); if (live) win.HubVoice.tapStart(() => {}, 1); }, onCommand: (t) => h.commands.push(t), onNothing: () => h.nothing++, music: () => !!h.music, onFalseWake: () => { h.taken = (h.taken || 0) + 1; }, onDoubt: (t) => { h.doubt = t; }, onMaybe: (on) => h.maybe.push(on) });
  h.voice = win.HubVoice; h.win = win;
  h.block = (level) => h.sp.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) } });
  for (let i = 0; i < 20; i++) h.block(0.001);
  if (ear && !ear.error) return h;
  h.ear = h.recs[1].on_; // the one that only listens for the wake phrase
  h.partial = (t) => h.ear.partialresult({ result: { partial: t } });
  h.final = (t, conf) => h.ear.result({ result: { text: t, result: t.split(' ').map((word) => ({ word, conf })) } });
  return h;
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test('wake: she only answers once the cloud heard her name too, or heard nothing while the tablet is sure, at every setting', async () => {
  for (const sens of [1, 2, 3]) {
    for (const [said, wakes] of [['hey nova', 1], ['hangover', 1], ['a nova turn on the lights', 1], ['', 1], ['hey never', 1], ['hey nora', 0], ['hey nana', 0], ['hey mother', 0], ['over there', 0], ['and now the sports results', 0], ['a trip to casa nova', 0], ['that super nova', 0]]) {
      const h = await listener(sens, said), n = sens === 1 && !said ? 0 : wakes; // careful: silence from the cloud is not agreement
      if (sens < 3) { h.partial('hey nova'); h.partial('[unk]'); assert.strictEqual(h.calls, 0); }
      h.final('hey nova', 0.99); assert.strictEqual(h.wakes.length, 0, 'silent while it checks');
      await settle(); assert.strictEqual(h.wakes.length, n, sens + ' ' + JSON.stringify(said));
      if (n) assert.ok(h.wakes[0].before >= 1.8, 'what was said meanwhile goes too');
    }
  }
});

test('wake: with no cloud, or one that fails, only a finished phrase the tablet is sure of counts', async () => {
  for (const [cloud, said] of [[false, ''], [true, null]]) {
    const h = await listener(2, said, cloud);
    h.partial('hey nova'); h.partial('hey nova'); await new Promise((r) => setTimeout(r, 450));
    assert.strictEqual(h.wakes.length, 0);
    h.final('hey nova', 0.6); await settle(); assert.strictEqual(h.wakes.length, 0);
    h.final('hey nova', 0.95); await settle(); assert.strictEqual(h.wakes.length, 1);
  }
});

test('wake: words that only sound like her name in ordinary talk stay quiet', async () => {
  for (const said of ['hangover cures', 'hey no very funny', 'hey that nova scotia trip', 'the nova car']) {
    const h = await listener(2, said);
    for (let i = 0; i < 16; i++) h.block(0.2);
    for (let i = 0; i < 5; i++) h.block(0.0005);
    await settle(); assert.ok(h.calls > 0); assert.strictEqual(h.wakes.length, 0, said);
  }
});

test('wake: when only the cloud catches the name, the whole request goes with it', async () => {
  const h = await listener(2, 'hey nova who won the rugby');
  for (let i = 0; i < 16; i++) h.block(0.2);
  for (let i = 0; i < 5; i++) h.block(0.0005);
  await settle();
  assert.strictEqual(h.wakes.length, 1);
  assert.ok(h.wakes[0].before > 2.3, 'sent ' + h.wakes[0].before + 's');
});

test('wake: in the middle of talking the cloud must agree first, so "no night" stays quiet', async () => {
  for (const [said, wakes] of [["there's night mode and no night starts", 0], ['', 0], ['the kids are home hey nova', 1]]) {
    const h = await listener(2, said);
    for (let i = 0; i < 24; i++) h.block(0.2); // three seconds of talk, still going
    h.partial('hey nova'); h.partial('hey nova');
    assert.strictEqual(h.wakes.length, 0, 'nothing happens yet');
    await new Promise((r) => setTimeout(r, 600));
    assert.strictEqual(h.wakes.length, wakes, JSON.stringify(said));
  }
});

test('request: the whole thing since the wake word is sent, and silence is owned up to and fixed', async () => {
  const store = {};
  const h = await listener(2, 'hey nova', true, false, store);
  const say = async (words) => { h.said = words; for (let i = 0; i < 6; i++) h.block(0.2); for (let i = 0; i < 4; i++) h.block(0.0005); await settle(); };
  const wake = async () => { h.partial('hey nova'); h.partial('hey nova'); await new Promise((r) => setTimeout(r, 600)); };
  await wake(); assert.strictEqual(h.wakes.length, 1);
  await say('hey nova'); assert.deepStrictEqual(h.commands, [], 'only her name: keep listening');
  await new Promise((r) => setTimeout(r, 1200));
  await say('hey nova play christmas carols on spotify');
  assert.deepStrictEqual(h.commands, ['play christmas carols on spotify']);
  assert.ok(h.sizes[1] > 2.6, 'everything since she woke, not just the last bit: ' + h.sizes[1]);
  for (let n = 1; n <= 2; n++) {
    await new Promise((r) => setTimeout(r, 1600));
    await wake(); await say(''); await say(''); await say('');
    assert.strictEqual(h.nothing, n, 'she says so');
  }
  assert.strictEqual(store.hubMic, '1', 'twice in a row: try the next way of using the microphone');
  assert.match(h.voice.diag().log.join('|'), /command heard: "" \(\d.*plain mic; Deepgram heard nothing\)/);
  const again = await listener(2, 'hey nova', true, false, store);
  assert.deepStrictEqual([h.mics[0], again.mics[0]], [false, true]);
});

test('microphone: 48 kHz comes down to 16 kHz with speech intact and no whistles folded back', async () => {
  const h = await listener(2, '');
  const tone = (hz, rate = 48000) => { const out = [], d = h.voice._down(rate, 16000); for (let b = 0; b < 20; b++) d(Float32Array.from({ length: 2048 }, (_, i) => Math.sin(2 * Math.PI * hz * (b * 2048 + i) / rate)), (v) => out.push(v)); return out; };
  const loud = (a) => Math.sqrt(a.slice(500).reduce((s, v) => s + v * v, 0) / (a.length - 500));
  const cycles = (a) => { let n = 0; for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 && a[i] >= 0) n++; return n / (a.length / 16000); };
  for (const rate of [48000, 44100]) {
    const a = tone(440, rate);
    assert.ok(Math.abs(a.length - 40960 / rate * 16000) < 2);
    assert.ok(Math.abs(cycles(a) - 440) < 8, 'same pitch: ' + cycles(a));
    assert.ok(loud(a) > 0.65 && loud(tone(2000, rate)) > 0.5);
    assert.ok(loud(tone(15000, rate)) < 0.12, 'folded back: ' + loud(tone(15000, rate)));
  }
});

test('chime: the doorbell rings for about ten seconds, and turning it down makes it softer', () => {
  const c = require('../core/chimes'), w = c.wav('d', 0), secs = (w.length - 44) / w.readUInt32LE(28);
  assert.ok(secs > 9 && secs < 13, secs + 's');
  const top = (b) => { let m = 0; for (let i = 44; i + 1 < b.length; i += 2) m = Math.max(m, Math.abs(b.readInt16LE(i))); return m; };
  const soft = c.softer(w, 0.25);
  assert.ok(Math.abs(top(soft) / top(w) - 0.25) < 0.01); assert.strictEqual(soft.length, w.length); assert.ok(top(w) > 8000, 'the original is untouched');
});

test('wake: the screen may show it at once, silently, and takes it back if it was only talk', async () => {
  for (const [said, wakes] of [['hey nova', 1], ['over there', 0]]) {
    const h = await listener(2, said);
    h.partial('[unk]'); assert.deepStrictEqual(h.maybe, []);
    h.partial('hey nova'); assert.deepStrictEqual(h.maybe, [true], 'at the first sound of it'); assert.strictEqual(h.wakes.length, 0);
    h.partial('hey nova'); await new Promise((r) => setTimeout(r, 230)); assert.strictEqual(h.wakes.length, wakes, 'the cloud is asked quickly');
    await new Promise((r) => setTimeout(r, 450)); assert.strictEqual(h.maybe.includes(false), !wakes);
  }
  const h = await listener(2, 'hey nova'); for (let i = 0; i < 24; i++) h.block(0.2);
  h.partial('hey nova'); assert.deepStrictEqual(h.maybe, [], 'not in the middle of talk');
});

test('wake: a low voice in a quiet room is heard', async () => {
  const h = await listener(2, 'hey nova');
  for (let i = 0; i < 60; i++) h.block(0.0007);
  for (let i = 0; i < 6; i++) h.block(0.0032);
  for (let i = 0; i < 4; i++) h.block(0.0007);
  await settle(); assert.strictEqual(h.wakes.length, 1);
});

test('wake: a fan that starts doesn\'t make her deaf, and isn\'t sent to the cloud over and over', async () => {
  const h = await listener(2, 'hey nova');
  for (let i = 0; i < 100; i++) h.block(0.001); // a quiet room first
  for (let i = 0; i < 150; i++) h.block(0.012 * (0.9 + 0.2 * (i % 3) / 2)); // about 19 seconds
  assert.strictEqual(h.wakes.length, 0); assert.ok(h.calls <= 1, 'calls ' + h.calls); const was = h.calls;
  for (let i = 0; i < 7; i++) h.block(0.05);
  for (let i = 0; i < 4; i++) h.block(0.012);
  await settle(); assert.strictEqual(h.calls, was + 2, 'and once more without telling it what to listen for'); assert.strictEqual(h.wakes.length, 1);
});

test('wake: a microphone that gives pure nothing is started again', async () => {
  const h = await listener(2, ''), now = Date.now; const n = h.mics.length;
  try {
    h.block(0); Date.now = () => now() + 5000; h.block(0); h.watch(); await new Promise((r) => setTimeout(r, 1000)); assert.strictEqual(h.mics.length, n, 'not at once');
    Date.now = () => now() + 10000; h.block(0); h.watch(); await new Promise((r) => setTimeout(r, 1000)); assert.strictEqual(h.mics.length, n + 1);
  } finally { Date.now = now; }
});

test('wake: a slow cloud isn\'t waited for when the tablet heard exactly her name, and is when it isn\'t sure', async () => {
  await Promise.all([[2, 'hey nova', 0.95, 1], [2, 'hey nova', 0.6, 0], [2, 'hey nova [unk]', 0.95, 0], [1, 'hey nova', 0.95, 0]].map(async ([sens, txt, conf, early]) => {
    const h = await listener(sens, 'hey nova'); h.slow = 2200;
    h.partial('hey nova'); h.partial('hey nova'); assert.ok(!h.maybe.includes(false));
    h.final(txt, conf); assert.strictEqual(h.wakes.length, 0);
    await new Promise((r) => setTimeout(r, 1700)); assert.strictEqual(h.wakes.length, early, txt + conf);
    await new Promise((r) => setTimeout(r, 750)); assert.strictEqual(h.wakes.length, 1, 'once');
    assert.ok(!h.maybe.includes(false), 'still getting ready');
  }));
});

test('wake: she wakes without a slow cloud, but goes back to sleep when it says that was not her name', async () => {
  await Promise.all([['pass me the salt please', 1], ['hey nova', 0], ['', 0], ['hey nora', 0], ['hey now', 0], ['hey', 0], ['he nova', 0], ['uh hey noah then', 0]].map(async ([said, taken]) => {
    const h = await listener(2, said); h.slow = 1900; h.final('hey nova', 0.95);
    await new Promise((r) => setTimeout(r, 1650)); assert.strictEqual(h.wakes.length, 1); assert.ok(!h.taken);
    await new Promise((r) => setTimeout(r, 350)); assert.strictEqual(h.taken || 0, taken, said);
  }));
  const f = await listener(2, 'hey mother'); f.final('hey nova', 0.95); await settle(); assert.deepStrictEqual([f.wakes.length, f.taken], [0, undefined], 'a quick cloud: never awake at all');
});

test('wake: noticed in two ways at once, she still wakes only once', async () => {
  const h = await listener(2, 'hey nova', true, false); h.slow = 60;
  for (let i = 0; i < 6; i++) h.block(0.2); h.partial('hey nova'); h.partial('hey nova'); for (let i = 0; i < 4; i++) h.block(0.0005);
  await new Promise((r) => setTimeout(r, 200)); assert.ok(h.calls >= 2); assert.strictEqual(h.wakes.length, 1);
});

test('wake: the tablet finishing after the cloud heard nothing still counts', async () => {
  const h = await listener(2, '');
  h.partial('hey nova'); h.partial('hey nova'); await settle(); assert.strictEqual(h.wakes.length, 0);
  h.final('hey nova', 0.9); assert.strictEqual(h.wakes.length, 1);
});

test('wake: all in one breath without live voice, finished before the cloud answered: still done', async () => {
  const h = await listener(2, 'hey nova', true, false); h.slow = 300; h.said = 'hey nova turn off the lights';
  for (let i = 0; i < 6; i++) h.block(0.2);
  h.partial('hey nova'); h.partial('hey nova [unk]');
  await new Promise((r) => setTimeout(r, 20));
  for (let i = 0; i < 6; i++) h.block(0.2); for (let i = 0; i < 4; i++) h.block(0.0005);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepStrictEqual(h.commands, ['turn off the lights']);
});

test('wake: while idle only the small listener works, and the line to the cloud is opened when someone starts talking', async () => {
  const h = await listener(2, 'hey nova', true, false), big = h.recs[0], had = big.got || 0;
  for (let i = 0; i < 3; i++) h.block(0.2);
  assert.strictEqual(big.got || 0, had); assert.ok(h.recs[1].got >= 23); assert.strictEqual(h.warm, 1);
  h.final('hey nova', 0.95); await settle(); h.block(0.2); assert.strictEqual(big.got, had + 1, 'and both once she is awake');
  const alone = await listener(2, '', false); assert.ok(alone.recs[0].got >= 20, 'no cloud: it does all the work');
});

test('wake: one beep: the slower way of noticing coming back after she is awake doesn\'t wake her again', async () => {
  const h = await listener(2, 'hey nova'); h.slow = 1700; // live voice has the microphone from the first wake on
  for (let i = 0; i < 6; i++) h.block(0.2);
  h.partial('hey nova'); h.partial('hey nova'); for (let i = 0; i < 4; i++) h.block(0.0005);
  h.final('hey nova', 0.95);
  await new Promise((r) => setTimeout(r, 1550)); assert.strictEqual(h.wakes.length, 1, 'the tablet was sure');
  await new Promise((r) => setTimeout(r, 400)); assert.ok(h.calls >= 2); assert.strictEqual(h.wakes.length, 1);
});

test('wake: the rest of one long sentence isn\'t a second call', async () => {
  const h = await listener(2, 'hey nova', true, false), now = Date.now;
  h.final('hey nova', 0.95); await settle(); assert.strictEqual(h.wakes.length, 1);
  try { Date.now = () => now() + 2500; h.partial('hey nova [unk]'); h.partial('hey nova [unk]'); await settle(); assert.strictEqual(h.wakes.length, 1); } finally { Date.now = now; }
});

test('wake: what was said before she spoke is not heard a second time afterwards', async () => {
  const h = await listener(2, 'hey nova');
  for (let i = 0; i < 16; i++) h.block(0.2);
  h.voice.muteFor(1600); h.block(0.2); await new Promise((r) => setTimeout(r, 1700)); // she talks
  for (let i = 0; i < 5; i++) h.block(0.2);
  h.sent = 0; h.final('hey nova', 0.99); await settle();
  assert.ok(h.sent > 0.6 && h.sent < 1.6, 'only the new sound goes: ' + h.sent);
  const g = await listener(2, 'hey nova'); // a chime of a moment changes nothing
  for (let i = 0; i < 16; i++) g.block(0.2);
  g.voice.muteFor(300); g.block(0.2); await new Promise((r) => setTimeout(r, 400));
  for (let i = 0; i < 5; i++) g.block(0.2);
  g.sent = 0; g.final('hey nova', 0.99); await settle(); assert.ok(g.sent > 2.3, 'all of it: ' + g.sent);
});

// ---- Her own ear (public/ear) ----
const EAR = {}, own = (sens, said, cloud = true, live = true) => listener(sens, said, cloud, live, {}, EAR);

test('her own ear: sure means awake at once, without waiting for the cloud, and only once', async () => {
  for (const sens of [2, 3]) {
    const h = await own(sens, 'hey nova what time is it');
    h.sure(-3, 0.5, 5.4); assert.strictEqual(h.wakes.length, 1, 'at once'); assert.ok(h.wakes[0].before >= 1.8 && h.wakes[0].before < 2.2);
    h.voice.tapStop(); h.sure(5.5, 5.2, 4.8); await settle();
    assert.strictEqual(h.wakes.length, 1, 'one call, one beep'); assert.strictEqual(h.taken, undefined);
    assert.ok(h.urls.every((u) => !/transcribe/.test(u) || /plain=1/.test(u)), 'the cloud is not told to listen for her name');
  }
});

test('her own ear: ordinary talk never reaches the cloud and never wakes her, whatever the cloud would make of it', async () => {
  for (const sens of [1, 2, 3]) {
    const h = await own(sens, 'hey nova');
    for (let n = 0; n < 6; n++) { for (let i = 0; i < 16; i++) h.sure(-6 + (i % 5)); for (let i = 0; i < 6; i++) h.block(0.0005); }
    for (const r of h.recs) if (r.on_.result) r.on_.result({ result: { text: 'hey nova', result: [{ word: 'hey', conf: 1 }, { word: 'nova', conf: 1 }] } });
    await settle(); assert.strictEqual(h.calls, 0, 'nothing was sent'); assert.strictEqual(h.wakes.length, 0);
    assert.strictEqual(h.recs.length, 1, 'the speech recogniser doesn\'t listen for her name as well'); assert.ok(!h.recs[0].got, 'and rests');
  }
});

test('her own ear: half sure, the cloud must have heard her name too', async () => {
  for (const [said, wakes] of [['hey nova', 1], ['okay everyone hey nova turn it up', 1], ['hangover', 1], ['hey nover', 1], ['hey noah', 0], ['', 0], [null, 0], ['the hangover cure', 0], ['a trip to nova scotia', 0], ['it never does that', 0]]) {
    const h = await own(2, said);
    h.sure(1.5, 2.4, 0.2); assert.strictEqual(h.wakes.length, 0);
    await settle(); assert.strictEqual(h.calls, wakes || said === null ? 1 : 2, 'asked once, or once more after a no'); assert.strictEqual(h.wakes.length, wakes, JSON.stringify(said));
    if (!wakes) { h.sure(-4, -5); await settle(); h.sure(1.2, 5.5); assert.strictEqual(h.wakes.length, 1, 'and a clear call right after still works'); }
  }
  const h = await own(2, 'hey nova', false); // no cloud
  h.sure(1.5, 2.4, 2.2, 0.2, -3); await settle(); assert.strictEqual(h.wakes.length, 0); h.sure(5.1); assert.strictEqual(h.wakes.length, 1);
  // It gets surer while the cloud is still writing: awake at once, and the cloud's answer only counts if it plainly heard something else.
  for (const [said, taken] of [['hey nova', undefined], ['hey no', undefined], ['and that is why creativity and imagination matter', 1]]) { const k = await own(2, said); k.sure(1.5, 5.3); assert.strictEqual(k.wakes.length, 1); await settle(); assert.strictEqual(k.calls, 1); assert.strictEqual(k.taken, taken, said); }
});

test('her own ear: only faintly like her name: the cloud must have written exactly that, and is asked once the words are over', async () => {
  for (const [said, wakes] of [['hey nova', 1], ['okay nova', 1], ['hangover', 0], ['hey noah', 0], ['the nova scotia', 0], ['', 0], [null, 0]]) {
    const h = await own(2, said);
    h.sure(-0.5, -3); await settle(); assert.strictEqual(h.calls, 0, 'not yet'); await new Promise((r) => setTimeout(r, 460));
    h.sure(-5); await settle(); assert.strictEqual(h.calls, 1); assert.strictEqual(h.wakes.length, wakes, JSON.stringify(said));
  }
  const h = await own(2, 'hey nova', false); h.sure(-0.5, 0.5); await new Promise((r) => setTimeout(r, 510)); h.sure(-4); await settle(); assert.strictEqual(h.wakes.length, 0, 'no cloud: that is not enough'); assert.strictEqual(h.calls, 0);
});

test('her own ear: trying out a voice: every call is graded, talk counts as missed, and nothing wakes her meanwhile', async () => {
  const h = await own(2, 'hey nova'), got = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  assert.strictEqual(h.voice.earTry((k, s) => got.push([k, s])), true);
  h.sure(0.2, 5.6, 5.1); await wait(620); h.sure(-6); assert.deepStrictEqual(got, [[2, 5.6]]);
  h.sure(1.4); await wait(620); h.sure(-6); assert.deepStrictEqual(got[1], [1, 1.4]); h.sure(-0.6); await wait(620); h.sure(-6); assert.deepStrictEqual(got[2], [0, -0.6]);
  await wait(900); for (let i = 0; i < 6; i++) h.sure(-7); for (let i = 0; i < 5; i++) h.block(0.0005); await wait(720); assert.deepStrictEqual(got[3], [0, null], 'something was said, nothing like her name');
  await settle(); assert.strictEqual(h.wakes.length, 0); assert.strictEqual(h.calls, 0);
  h.voice.earTry(null); h.sure(5.6); assert.strictEqual(h.wakes.length, 1, 'and afterwards she listens as always'); assert.strictEqual(got.length, 4);
  h.voice.tapStop(); const k = await listener(2, 'hey nova'); assert.strictEqual(k.voice.earTry(() => {}), false, 'without her own ear there is nothing to try');
});

test('her own ear: half sure, and the cloud\'s two seconds stopped just short of her name: it gets one more go, with what came after', async () => {
  const h = await own(2, ['hey no', 'hey nova what time is it']); h.sure(2); await settle(); assert.strictEqual(h.calls, 2); assert.strictEqual(h.wakes.length, 1); assert.strictEqual(h.maybe.join(), 'true');
  const n = await own(2, ['hey no', 'hey no stop that']); n.sure(2); await settle(); assert.strictEqual(n.calls, 2); assert.strictEqual(n.wakes.length, 0); assert.strictEqual(n.maybe.join(), 'true,false');
  const f = await own(2, ['over', 'hey nova']); f.sure(-0.5); f.later(600); f.sure(-3); await settle(); assert.strictEqual(f.calls, 1, 'only faintly like it: once is enough'); assert.strictEqual(f.wakes.length, 0);
});

test('her own ear: called again right after she missed it: let in a little sooner, but not for long', async () => {
  const h = await own(2, 'somebody else said something'); h.sure(4.6); await settle(); assert.strictEqual(h.wakes.length, 0, 'the cloud heard other words'); h.later(1500); h.sure(-5, 4.6); assert.strictEqual(h.wakes.length, 1);
  const k = await own(2, 'somebody else said something'); k.sure(-0.5, 4.6); await settle(); assert.strictEqual(k.wakes.length, 0); k.later(13000); k.sure(-5, 4.6); await settle(); assert.strictEqual(k.wakes.length, 0, 'too long ago');
});
test('her own ear: half her name twice in a row, with a TV on or people talking (31 December 2026: "I just said hey Nova a few times"): she comes, unless it was a "hey, no!"', async () => {
  const tv = 'and the weather for tomorrow will be fine'; let h = await own(2, tv); h.sure(2.4); await settle(); h.later(4000); assert.strictEqual(h.wakes.length, 0, 'once is not enough'); h.sure(-5, 2.4); await settle(); assert.strictEqual(h.wakes.length, 1);
  h = await own(2, 'hey no way'); h.sure(2.4); await settle(); h.later(4000); h.sure(-5, 2.4); await settle(); assert.strictEqual(h.wakes.length, 0, 'a no, twice');
  h = await own(2, tv); h.sure(-0.5); await settle(); h.later(4000); h.sure(-5, 2.4); await settle(); assert.strictEqual(h.wakes.length, 0, 'the first time was hardly like it'); h.later(4000); h.sure(-5, 2.4); await settle(); assert.strictEqual(h.wakes.length, 1);
  h = await own(2, tv); h.sure(2.4); await settle(); h.later(13000); h.sure(-5, 2.4); await settle(); assert.strictEqual(h.wakes.length, 0, 'too long ago');
  h = await own(1, tv); h.sure(4); await settle(); h.later(4000); h.sure(-5, 4); await settle(); assert.strictEqual(h.wakes.length, 0, 'careful');
});

test('her own ear: careful wants both to agree, but works without the cloud', async () => {
  for (const [said, cloud, wakes] of [['hey nova', true, 1], ['hey nora', true, 0], ['', true, 0], ['', false, 1]]) {
    const h = await own(1, said, cloud);
    h.sure(3, 6.5, 6.2, 6, 5); await settle(); assert.strictEqual(h.wakes.length, wakes, said + cloud);
  }
});

test('her own ear: she woke, but the cloud plainly heard talk about something else: back to sleep', async () => {
  const h = await own(2, 'and that is why creativity and imagination matter');
  h.sure(5.4); assert.strictEqual(h.wakes.length, 1); await settle(); assert.strictEqual(h.taken, 1);
  for (const said of ['hey no way', 'Hey, no, leave her alone.', 'okay no you can\'t']) { const k = await own(2, said); k.sure(5.4); await settle(); assert.strictEqual(k.taken, 1, 'a no isn\'t her name: ' + said); }
  for (const said of ['hey no turn the lights on', 'hey no', 'hey no stop the music', 'over', 'so hang over turn the lights on', 'and no va please', 'dad said hey nova']) { const k = await own(2, said); k.sure(5.4); await settle(); assert.strictEqual(k.taken, undefined, 'a scrap, or something like her name, says nothing: ' + said); }
});

test('her own ear: with music on, the words of the song don\'t send her back to sleep (31 December 2026)', async () => {
  const song = 'and that is why creativity and imagination matter';
  for (const said of [song, '']) {
    const h = await own(2, said); h.music = true; h.sure(5.4); h.music = false; assert.strictEqual(h.wakes.length, 1); await settle();
    assert.strictEqual(h.taken, undefined, 'she stays'); assert.strictEqual(h.doubt, undefined, 'and the live voice isn\'t made to doubt it');
  }
  let h = await own(2, 'hey no way'); h.music = true; h.sure(5.4); await settle(); assert.strictEqual(h.taken, 1, 'a no is still a no');
  h = await own(2, song); h.music = true; h.sure(2, 0.2); await settle(); assert.strictEqual(h.wakes.length, 0, 'half sure is not enough, music or not');
  const lines = { 1: { sure: 6, maybe: 2, faint: 0, clear: 8 }, 2: { sure: 5, maybe: 1, faint: -1, clear: 7 }, 3: { sure: 4, maybe: 0, faint: -1.5, clear: 6 } };
  for (const music of [true, false]) { h = await listener(2, song, true, true, {}, { lines }); h.music = music; h.sure(5.5); assert.strictEqual(h.wakes.length, 0); await settle(); assert.strictEqual(h.wakes.length, music ? 1 : 0, 'sure, but not beyond doubt: her own ear decides when it is only a song'); }
});

test('her own ear: sure but not beyond doubt: the cloud is waited for, though not for long, and somebody trying again isn\'t', async () => {
  const lines = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'ear', 'nova.bin')).toString('latin1').match(/"lines":(\{.*?\}\})/)[1]), own2 = (said, cloud = true) => listener(2, said, cloud, true, {}, { lines }), l = lines[2], mid = (l.sure + l.clear) / 2;
  assert.ok(l.clear > l.sure);
  let h = await own2('over there'); h.sure(l.clear + 0.1); assert.strictEqual(h.wakes.length, 1, 'beyond doubt: at once'); await settle(); assert.strictEqual(h.doubt, 'over there', 'but the live voice is told'); assert.strictEqual(h.taken, undefined);
  for (const [said, wakes] of [['hey nova', 1], ['hangover', 1], ['over there', 0], ['', 0], [null, 1]]) { h = await own2(said); h.sure(mid); assert.strictEqual(h.wakes.length, 0); await settle(); assert.strictEqual(h.wakes.length, wakes, JSON.stringify(said)); if (!wakes) { h.sure(mid); assert.strictEqual(h.wakes.length, 0, 'the end of the same call'); await settle(); h.later(1500); h.sure(-4, mid); assert.strictEqual(h.wakes.length, 1, 'called again: at once'); } }
  h = await own2('', false); h.sure(mid); assert.strictEqual(h.wakes.length, 1, 'no cloud to ask');
  h = await own2('over there'); h.sure(mid); h.later(1500); h.sure(-4); assert.strictEqual(h.wakes.length, 1, 'a slow cloud doesn\'t hold her up');
});

test('her own ear: after a conversation it starts afresh, and hears nothing of the conversation itself', async () => {
  const h = await own(2, 'hey nova');
  h.sure(5.4); const n = h.told.length; h.block(0.2); h.block(0.2); assert.strictEqual(h.told.length, n, 'the microphone is with her now');
  h.voice.tapStop(); h.voice.muteFor(-1); h.block(0.01); assert.strictEqual(h.told[n], 'fresh');
});

test('her own ear: a tablet that can\'t run it, or another name, uses the speech recogniser as before', async () => {
  const h = await listener(2, 'hey nova', true, true, {}, { error: 'no SIMD' });
  h.partial('hey nova'); h.partial('hey nova'); await settle(); assert.strictEqual(h.wakes.length, 1); assert.ok(h.worker.gone);
  // It breaks down later on: the speech recogniser takes over then.
  const k = await own(2, 'hey nova'); k.worker.onmessage({ data: { error: 'broke' } }); assert.strictEqual(k.recs.length, 2);
  k.recs[1].on_.result({ result: { text: 'hey nova', result: [{ word: 'hey', conf: 1 }, { word: 'nova', conf: 1 }] } }); await settle(); assert.strictEqual(k.wakes.length, 1);
});

test('"he had a bath too" (27 December 2026): talk about him is no greeting, and she goes back to sleep', async () => {
  for (const said of ['he had a bath too', 'he said he was coming', 'he is not here']) { const h = await own(2, said); h.sure(5.4); await settle(); assert.strictEqual(h.taken, 1, said); }
  for (const said of ['he nova turn on', 'he no va please', 'he over there']) { const h = await own(2, said); h.sure(5.4); await settle(); assert.strictEqual(h.taken, undefined, said); }
});
test('without her own ear: the cloud, told to listen for her name, heard it where nobody said it: asked once more without that', async () => {
  const h = await listener(2, 'hey nova'); h.plain = 'he had a bath too';
  h.partial('hey nova'); h.partial('hey nova'); h.final('hey nova', 0.6); await settle(); assert.strictEqual(h.wakes.length, 0);
  h.plain = 'hey nova'; h.later(4000); h.final('hey nova', 0.6); await settle(); assert.strictEqual(h.wakes.length, 1);
});
test('her own ear: it dropped out in a busy moment: it is tried again, and listens again', async () => {
  const k = await own(2, 'hey nova'); k.win.HUB_EAR_AGAIN_MS = 1; k.worker.onmessage({ data: { error: 'it stopped answering' } }); assert.strictEqual(k.workers, 1); assert.strictEqual(k.recs.length, 2);
  await settle(); await settle(); assert.strictEqual(k.workers, 2); k.sure(5.4); assert.strictEqual(k.wakes.length, 1, 'her own ear wakes her again');
});
