'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// The wall's listener (public/voice.js) with a pretend microphone, recogniser and cloud.
async function listener(sens, cloudText, cloud = true, live = true, store = {}) {
  const h = { urls: [], sizes: [], commands: [], nothing: 0, mics: [], store, wakes: [], falses: 0, recs: [], calls: 0 };
  class Rec { constructor(rate, list) { this.list = list; this.on_ = {}; h.recs.push(this); } setWords() {} on(k, f) { this.on_[k] = f; } remove() {} acceptWaveformFloat() {} retrieveFinalResult() {} }
  const win = {
    Vosk: { createModel: async () => ({ KaldiRecognizer: Rec, terminate() {} }) },
    AudioContext: class { constructor() { this.sampleRate = 16000; this.state = 'running'; } createMediaStreamSource() { return { connect() {} }; } createScriptProcessor() { h.sp = { connect() {}, disconnect() {} }; return h.sp; } },
  };
  const ctx = { window: win, location: { origin: 'http://x', host: 'x' }, console, setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {}, Date, Math, JSON, Float32Array, Int16Array, Promise,
    navigator: { userAgent: 'test', mediaDevices: { getUserMedia: async (c) => { h.mics.push(c.audio.noiseSuppression); return { getTracks: () => [] }; } } }, document: { addEventListener() {} }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    fetch: async (u, o) => ({ json: async () => { if (u.includes('cmd=1')) { h.sizes.push(o.body.byteLength / 32000); return { ok: true, text: h.said || '', tried: ['Deepgram heard nothing'] }; } if (u.includes('vocab')) return { name: 'Nova', words: ['lights'], sens, cloud, aliases: [] }; h.calls++; return { ok: true, text: cloudText }; } }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'voice.js'), 'utf8'), ctx);
  win.HubVoice.setLiveCheck(() => live);
  await win.HubVoice.start({ onWake: (w) => { h.wakes.push(w); if (live) win.HubVoice.tapStart(() => {}, 1); }, onFalseWake: () => h.falses++, onCommand: (t) => h.commands.push(t), onNothing: () => h.nothing++ });
  h.voice = win.HubVoice;
  h.block = (level) => h.sp.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) } });
  for (let i = 0; i < 20; i++) h.block(0.001);
  h.ear = h.recs[1].on_; // the one that only listens for the wake phrase
  h.partial = (t) => h.ear.partialresult({ result: { partial: t } });
  h.final = (t, conf) => h.ear.result({ result: { text: t, result: t.split(' ').map((word) => ({ word, conf })) } });
  return h;
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test('wake: balanced needs to hear it twice running, then starts at once', async () => {
  const h = await listener(2, 'hey nova');
  h.partial('hey nova'); assert.strictEqual(h.wakes.length, 0);
  h.partial('[unk]'); h.partial('hey nova'); assert.strictEqual(h.wakes.length, 0, 'a flicker does not count');
  h.partial('hey nova'); assert.strictEqual(h.wakes.length, 1);
  await settle(); assert.strictEqual(h.falses, 0);
});

test('wake: careful waits for a sure, finished phrase; very sensitive goes straight away', async () => {
  const c = await listener(1, 'hey nova');
  c.partial('hey nova'); c.partial('hey nova'); c.partial('hey nova'); c.final('hey nova', 0.6);
  assert.strictEqual(c.wakes.length, 0);
  c.final('hey nova', 0.95); assert.strictEqual(c.wakes.length, 1);
  const v = await listener(3, 'hey nova');
  v.partial('hey nova'); assert.strictEqual(v.wakes.length, 1);
});

test('wake: called off when the cloud plainly heard something else, but not when it is unsure', async () => {
  for (const [said, falses] of [['and now the sports results', 1], ['hey mother', 0], ['', 0], ['over there', 0], ['turn that hangover song down', 0]]) {
    const h = await listener(2, said);
    h.partial('hey nova'); h.partial('hey nova');
    await settle();
    assert.strictEqual(h.wakes.length, 1);
    assert.strictEqual(h.falses, falses, JSON.stringify(said));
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
