'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// The wall's listener (public/voice.js) with a pretend microphone, recogniser and cloud.
async function listener(sens, cloudText, cloud = true, live = true, store = {}) {
  const h = { urls: [], sizes: [], commands: [], nothing: 0, mics: [], store, wakes: [], recs: [], calls: 0, maybe: [] };
  class Rec { constructor(rate, list) { this.list = list; this.on_ = {}; h.recs.push(this); } setWords() {} on(k, f) { this.on_[k] = f; } remove() {} acceptWaveformFloat() { this.got = (this.got || 0) + 1; } retrieveFinalResult() {} }
  const win = {
    Vosk: { createModel: async () => ({ KaldiRecognizer: Rec, terminate() {} }) },
    AudioContext: class { constructor() { this.sampleRate = 16000; this.state = 'running'; } createMediaStreamSource() { return { connect() {} }; } createScriptProcessor() { h.sp = { connect() {}, disconnect() {} }; return h.sp; } },
  };
  const ctx = { window: win, location: { origin: 'http://x', host: 'x' }, console, setTimeout: (f, ms) => setTimeout(f, ms > 20 ? ms - 3 : ms), clearTimeout, // (timers may fire a moment early)
    setInterval: (f) => { h.watch = f; return 1; }, clearInterval() {}, Date, Math, JSON, Float32Array, Int16Array, Promise,
    navigator: { userAgent: 'test', mediaDevices: { getUserMedia: async (c) => { h.mics.push(c.audio.noiseSuppression); return { getTracks: () => [{ readyState: 'live', stop() {} }] }; } } }, document: { addEventListener() {} }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    fetch: async (u, o) => (u.includes('/warm') && (h.warm = (h.warm || 0) + 1), { json: async () => { if (u.includes('cmd=1')) { h.sizes.push(o.body.byteLength / 32000); return { ok: true, text: h.said || '', tried: ['Deepgram heard nothing'] }; } if (u.includes('vocab')) return { name: 'Nova', words: ['lights'], sens, cloud, aliases: [] }; h.calls++; if (o && o.body && o.body.byteLength) h.sent = o.body.byteLength / 32000; if (h.slow) await new Promise((r) => setTimeout(r, h.slow)); return cloudText === null ? { ok: false } : { ok: true, text: cloudText }; } }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'voice.js'), 'utf8'), ctx);
  await win.HubVoice.start({ onWake: (w) => { h.wakes.push(w); if (live) win.HubVoice.tapStart(() => {}, 1); }, onCommand: (t) => h.commands.push(t), onNothing: () => h.nothing++, onFalseWake: () => { h.taken = (h.taken || 0) + 1; }, onMaybe: (on) => h.maybe.push(on) });
  h.voice = win.HubVoice;
  h.block = (level) => h.sp.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) } });
  for (let i = 0; i < 20; i++) h.block(0.001);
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
  await settle(); assert.strictEqual(h.calls, was + 1); assert.strictEqual(h.wakes.length, 1);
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
