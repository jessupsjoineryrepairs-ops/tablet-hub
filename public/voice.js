// Listens for "Hey <name>" on the wall tablet.
// "Hey Nova" is noticed by a small network made for just that (public/ear), on the tablet itself. For another name, or on a
// tablet that can't run it, speech recognition inside this page does it (vosk-browser, a WebAssembly build of Kaldi, with a
// small English model served by the hub itself), helped by the cloud speech service when there is a key for it.
//
// To keep it accurate and light, the recogniser only listens for the words the hub can act on
// (your device, room and scene names, numbers, colours, common groceries…). When a command
// contains a word outside that list (say "add quinoa to the shopping list"), the few seconds of
// audio after the wake word are run once more through an unrestricted recogniser.
//
// window.HubVoice.start({ onWake, onCommand, onState }) / .stop() / .pause(bool) / .status()
(function () {
  'use strict';
  var BUFFER_SECONDS = 12;
  var FOLLOW_MS = 7000; // after "Hey <name>" on its own, wait this long for the command
  var ANSWER_MS = 10000; // after a yes/no question, wait this long for the answer

  var cb = {}, cfg = null, model = null, grammarRec = null, freeRec = null;
  var ctx = null, stream = null, node = null, source = null;
  var st = { state: 'off', error: null, heard: '', loading: false };
  var mode = 'idle', modeUntil = 0, paused = false, muteUntil = 0;
  var pico = null, picoBuf = new Int16Array(512), picoFill = 0, picoLoading = false, wakeRec = null, lastWakeAt = 0, lastBlockAt = 0, blocks = 0, lastSoundAt = 0, silentFixAt = 0;
  var chunks = [], totalSamples = 0, sampleRate = 16000; // ring buffer of recent audio
  var started = false, freeWaiting = null, pending = null, pendingTimer = null;
  var cloudOk = true; // set false for a few minutes if the cloud service fails, so the offline recogniser takes over
  var BLK = 2048; // audio block size: small blocks notice the end of a phrase sooner
  var AGC_MAX = 40, agc = { gain: 4, peak: 0.02 }; // microphone lift: up to 40 times: the tablet microphone is very quiet
  var rested = 0, fed = 0, answered = 0, lateAt = 0; // sound the big recogniser never got; blocks given to and answered by the little one
  var watch = null, tapFn = null, deafAt = 0;
  // Her own ear. While it runs, it alone notices a call: nothing said at home goes to the cloud to find out, and ordinary talk can't wake her,
  // however it might be written down. Very sure: she wakes at once. Half sure: the cloud must hear her name in the same couple of seconds too.
  var ear = null, AGAIN_MS = 12000;
  var earAgain = null, EAR_AGAIN_MS = 60000;
  function earBack() {
    if (!started || ear || !cfg) return;
    openEar().then(function (ok) {
      if (!ok) { clearTimeout(earAgain); earAgain = setTimeout(earBack, EAR_AGAIN_MS * 5); return; }
      if (wakeRec) try { wakeRec.remove(); } catch (e) {} wakeRec = null;
    });
  }
  function earOn() { return !!(ear && ear.ready && !pico); }
  function closeEar() { var e = ear; ear = null; if (e && e.w) try { e.w.terminate(); } catch (x) {} }
  function openEar() {
    closeEar();
    if (words(cfg.name) !== 'nova' || cfg.pico || typeof window.Worker !== 'function' || !window.WebAssembly) return Promise.resolve(false);
    return new Promise(function (ok) {
      var e = ear = { ready: false, stale: false, ask: null, sent: 0, done: 0, lateAt: 0, missedAt: 0, missed: 0, nearAt: 0 };
      var t = setTimeout(function () { e.gone('it took too long to start'); }, 15000);
      e.gone = function (why) {
        clearTimeout(t);
        if (ear !== e) return ok(false);
        closeEar(); note('her own ear: ' + why + ', so the speech recogniser listens');
        if (!e.ready) return ok(false);
        if (model) makeWakeRecogniser();
        // (a busy moment, with all the cameras on: it's tried again, as the recogniser is fooled far more easily)
        clearTimeout(earAgain); earAgain = setTimeout(earBack, window.HUB_EAR_AGAIN_MS || EAR_AGAIN_MS);
      };
      try { e.w = new window.Worker('/ear/worker.js'); } catch (x) { return e.gone(String((x && x.message) || x)); }
      e.w.onerror = function (x) { e.gone(String((x && x.message) || 'it stopped')); };
      e.w.onmessage = function (ev) {
        var d = ev.data;
        if (ear !== e) return;
        if (d.error) return e.gone(d.error);
        if (d.ready) { clearTimeout(t); e.lines = d.ready.lines; e.ready = true; note('her own ear is listening'); return ok(true); }
        e.done++;
        if (d.sure != null) earSays(d.sure);
      };
    });
  }
  // Every bit of sound, straight from the microphone.
  function toEar(f) {
    if (!earOn() || !f.length) return;
    var now = Date.now();
    if (testing || tapFn || paused || now < muteUntil) { ear.stale = true; ear.ask = null; return; }
    if (ear.stale) { ear.stale = false; ear.w.postMessage({ fresh: true }); } // what she heard before a conversation is not part of what comes now
    var c = new Float32Array(f), late = ear.sent - ear.done;
    ear.sent++; ear.w.postMessage({ hear: c }, [c.buffer]);
    if (late * f.length > 1.5 * sampleRate && now - ear.lateAt > 60000) { ear.lateAt = now; note('the tablet is ' + (late * f.length / sampleRate).toFixed(1) + 's behind with listening'); }
    if (late * f.length > 20 * sampleRate) ear.gone('it stopped answering');
  }
  // Settings → "Does she know your voice?": somebody says her name a few times, and f gets for each how sure her ear was: 2 sure, 1 half sure,
  // 0 not her name, as far as she could tell. Nothing wakes her meanwhile. No f: that's the end of it.
  var trial = null;
  function earTry(f) {
    trial = null; if (ear) ear.ask = null;
    if (!f) return true;
    if (!started || !earOn() || paused || tapFn || testing || pending) return false;
    mode = 'idle'; trial = { f: f, top: -99, at: 0, told: 0 }; return true;
  }
  function trialSays(s) {
    var t = trial, now = Date.now(), line = ear.lines[sens()] || ear.lines[2];
    if (s >= line.faint && s > t.top) { t.top = s; t.at = now; }
    if (!t.at || now - t.at < 600) return;
    s = t.top; t.top = -99; t.at = 0; t.told = now; t.f(s >= line.sure ? 2 : s >= line.maybe ? 1 : 0, s);
  }
  // Something short was said while she was trying, and nothing in it was like her name.
  function trialMissed(secs) {
    var t = trial; if (secs > 3.2) return;
    setTimeout(function () { if (trial === t && !t.at && Date.now() - t.told > 1400) { t.told = Date.now(); t.f(0, null); } }, 700);
  }
  // How sure it is that somebody has just said her name: a look every 80 to 320 ms.
  function earSays(s) {
    if (trial) return trialSays(s);
    var now = Date.now(), line = ear.lines[sens()] || ear.lines[2], q = ear.ask, viaCloud = !!(cfg.cloud && cloudOk), apart = now - ear.nearAt > 700;
    if (s >= line.faint) ear.nearAt = now;
    if (testing || tapFn || paused || now < muteUntil || pending || mode === 'collect' || (mode === 'wake' && now < modeUntil) || now - lastWakeAt < 1500) { ear.ask = null; return; } // (awake already: the rest of the same sentence isn't a new call)
    if (!q) {
      if (s < line.faint) return;
      q = ear.ask = { at: now, top: s, asked: false, woke: false, music: !!(cb.music && cb.music()), twice: apart && now - ear.missedAt < AGAIN_MS && ear.missed }; // (apart: a new call, not the end of the one that was just let go by) // (asked now: it goes down as soon as she wakes)
    }
    q.top = Math.max(q.top, s);
    var no = function (why) { if (ear && ear.ask === q) ear.ask = null; if (ear) { ear.missedAt = Date.now(); ear.missed = q.top >= line.maybe ? 2 : 1; } if (!q.asked) return; note('not woken (' + q.top.toFixed(1) + '), ' + why); st.wakeInfo = 'Not woken: ' + why; if (cb.onMaybe) cb.onMaybe(false); };
    var yes = function (why) { q.woke = true; if (ear && ear.ask === q) ear.ask = null; note(why + ': woke in ' + (Date.now() - q.at) + 'ms'); st.wakeInfo = why; woken(q.at, false); };
    // (She has just let something like it go by: somebody trying again is let in a little sooner. "I just said hey Nova a few times. There's quite a bit of background noise", 31 December 2026.)
    // Sure, but not beyond doubt: she waits the half second it takes to hear what the cloud made of it (27 December 2026: two false alarms in a row).
    var soon = !!q.twice, clear = viaCloud && !soon && line.clear != null ? line.clear : line.sure - (soon ? 0.5 : 0);
    var sure = s >= clear && (sens() > 1 || !viaCloud), half = q.top >= line.maybe, enough = q.top >= line.sure && sens() > 1; // enough: if the cloud has nothing to say
    // The cloud writes down the same couple of seconds. Half sure: it must have heard her name as well, or what it usually makes of it. Only faintly
    // like it: it must have written exactly "hey nova", and is asked once the words are over. Sure: she doesn't wait for it, but if it plainly
    // heard people talking about something else, she goes back to sleep before anything comes of it.
    if (viaCloud && !q.asked && (half || now - q.at > 450)) {
      q.asked = true;
      if (cb.onMaybe) cb.onMaybe(true); // unseen: the line to Gemini is opened meanwhile
      confirmWake(function answer(ok, ct) {
        // With music on, the words of the song are what the cloud writes down: they say nothing about who called her (31 December 2026: she came up and
        // went again, over and over, when asked for the next song). Then her own ear decides.
        if (q.music && !ok && ct !== null && !A_NO.test(ct)) {
          note('the cloud heard "' + ct + '", but music is on'); if (q.woke) return;
          if (q.top >= line.sure && sens() > 1) return ear && ear.ask === q ? yes('Her own ear was sure (' + q.top.toFixed(1) + '), and music is on') : undefined;
        }
        if (q.woke) { if (!ok && justTalk(ct)) takeBack(ct); else if (!ok && ct !== null && cb.onDoubt) { note('the cloud heard ' + (ct ? '"' + ct + '"' : 'nothing')); cb.onDoubt(ct); } return; }
        if (!ear || ear.ask !== q) return;
        if (ok && (q.top >= line.maybe || afterWake(ct) !== null)) return yes('Her own ear was half sure (' + q.top.toFixed(1) + '), the cloud heard "' + ct + '"');
        // The second time in a row that something was half her name: with a TV on, or people talking, the cloud writes down what they say, and that proves nothing. Only a "hey, no!" does.
        if (q.twice === 2 && ct && q.top >= line.maybe && sens() > 1 && !A_NO.test(ct)) return yes('Called twice (' + q.top.toFixed(1) + '), the cloud heard "' + ct + '"');
        // She was so quick that those seconds may have stopped just short of the end of her name: once more, with what came after.
        if (ct !== null && q.top >= line.maybe && !q.again) { q.again = true; return confirmWake(answer, 0, clipPcm(3)); }
        if (ct === null && enough) return yes('Her own ear was sure (' + q.top.toFixed(1) + '), the cloud didn\'t answer');
        no(ct === null ? 'the cloud didn\'t answer' : 'the cloud heard "' + ct + '"');
      }, 0, clipPcm(2.4));
    }
    if (sure) return yes('Her own ear was sure (' + s.toFixed(1) + ')');
    if (viaCloud && enough && now - q.at > CLOUD_MS) return yes('Her own ear was sure (' + q.top.toFixed(1) + '), the cloud was slow');
    if (viaCloud ? now - q.at > 3500 : now - q.at > 500) no(viaCloud ? 'no answer from the cloud' : 'not sure enough');
  }
  // Awake. since: when her name was noticed.
  function woken(since, only) {
    lastWakeAt = Date.now();
    mode = 'wake'; modeUntil = lastWakeAt + FOLLOW_MS; empties = 0;
    if (cb.onWake) cb.onWake({ before: 1.8 + (lastWakeAt - since) / 1000 });
    setState('heard', {});
    // All said in one breath, and finished before the cloud had answered: nobody else is going to write it down.
    if (!tapFn && !only && vad.endedAt > since) commandAudio(1.8 + (Date.now() - since) / 1000);
  }
  // It wasn't her name after all.
  function takeBack(ct) {
    if (Date.now() - lastWakeAt > 4000) return;
    note('that wasn\'t her name after all: cloud heard "' + ct + '"');
    if (cb.onFalseWake && cb.onFalseWake() === false) return;
    if (!tapFn && !pending) { mode = 'idle'; setState('listening', {}); }
  }
  function kept() { return chunks.length ? totalSamples - chunks[0].at : 0; } // how much recent sound there is, in samples
  var CLOUD_MS = 1400; // the cloud gets this long to agree that it was her name, if the tablet is sure
  var QUIET_MS = 650; // this much quiet ends a command

  // Ways to take in the microphone, best first. Some tablets turn speech into squeaks when their own noise filter is on, or when Chrome is asked
  // for 16 kHz sound straight away; the first way uses neither. When request after request comes back with no words, the next way is tried.
  // Remembered on this tablet; Settings → Assistant can switch it too.
  var MICS = [{ name: 'plain', filter: false, native: true }, { name: 'filtered', filter: true, native: true }, { name: 'filtered 16k', filter: true, native: false }];
  function saved(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; }
  function micNo() { var n = Number(saved('hubMic')); return n >= 0 && n < MICS.length ? n : 0; }
  function micMode() { return MICS[micNo()].name; }
  function restart(ms) { var o = cb; setTimeout(function () { if (!started || tapFn) return; stop(); start(o).catch(function () {}); }, ms); }
  function nextMic() {
    saved('hubMic', String((micNo() + 1) % MICS.length)); misses = 0;
    note('microphone switched to setting ' + (micNo() + 1) + ' (' + micMode() + ')');
    return micNo() + 1;
  }
  // Records a few seconds and plays them back, so anyone can hear whether the microphone is any good.
  function micTest(secs) {
    return new Promise(function (ok, bad) {
      if (!started || !ctx || tapFn || testing) return bad(new Error('She isn\'t listening right now. Try again in a few seconds.'));
      var t0 = Date.now(), got = []; testing = got; mode = 'idle'; pending = null;
      setTimeout(function () {
        testing = null;
        var n = got.length * BLK, share = n / ((Date.now() - t0) / 1000 * sampleRate);
        if (!n) return bad(new Error('No sound is arriving from the microphone.'));
        tapped = got; playLast();
        note('microphone test: ' + micMode() + ', ' + Math.round(share * 100) + '% of the sound arrived' + (ctx ? ', tablet rate ' + ctx.sampleRate : ''));
        ok({ share: share, setting: micNo() + 1, of: MICS.length });
      }, secs * 1000);
    });
  }
  // From the tablet's own rate (usually 48000) down to 16000, averaging as it goes so nothing folds back as whistles.
  function downsampler(from, to) {
    var step = from / to, pos = 0, sum = 0, w = 0, l1 = 0, l2 = 0, k = 1 - Math.exp(-2 * Math.PI * 6500 / from);
    return function (inp, push) {
      for (var i = 0; i < inp.length; i++) {
        l1 += (inp[i] - l1) * k; l2 += (l1 - l2) * k; // soft low-pass first
        var room = step - pos;
        if (room > 1) { sum += l2; w += 1; pos += 1; }
        else { sum += l2 * room; w += room; push(sum / w); pos = 1 - room; sum = l2 * pos; w = pos; }
      }
    };
  }
  var misses = 0, empties = 0, lastClip = null, testing = null, tapped = []; // tapped: what the live conversation got
  function requestMissed() {
    empties = 0; mode = 'idle'; setState('listening');
    if (++misses >= 2) {
      misses = 0;
      nextMic(); restart(4000);
    }
    if (cb.onNothing) cb.onNothing();
  }
  // What the last request sounded like to Nova, for the "Hear it" button. False if there's nothing yet.
  function playLast() {
    if (tapped.length) {
      var all = new Int16Array(tapped.length * BLK), top = 0.003, k = 0;
      tapped.forEach(function (t) { for (var i = 0; i < t.length; i++) top = Math.max(top, Math.abs(t[i])); });
      tapped.forEach(function (t) { for (var i = 0; i < t.length && k < all.length; i++) all[k++] = t[i] / top * 27000; });
      lastClip = { pcm: all, rate: sampleRate }; tapped = [];
    }
    if (!lastClip) return false;
    var AC = window.AudioContext || window.webkitAudioContext, c = new AC(), n = lastClip.pcm.length, b = c.createBuffer(1, n, lastClip.rate), d = b.getChannelData(0), s = c.createBufferSource();
    for (var i = 0; i < n; i++) d[i] = lastClip.pcm[i] / 32768;
    muteFor(n / lastClip.rate * 1000 + 500);
    s.buffer = b; s.connect(c.destination); s.onended = function () { try { c.close(); } catch (e) {} }; s.start();
    return true;
  }

  function setState(s, extra) {
    st.state = s;
    if (extra) for (var k in extra) st[k] = extra[k];
    if (cb.onState) try { cb.onState(status()); } catch (e) {}
  }
  var evlog = [];
  function note(m) { evlog.push(new Date().toTimeString().slice(0, 8) + ' ' + String(m).slice(0, 160)); if (evlog.length > 60) evlog.shift(); }
  function diag() {
    return { log: evlog.slice(), at: Date.now(), state: st.state, error: st.error || null, heard: st.heard || null, wakeInfo: st.wakeInfo || null, mode: mode,
      probes: st.probes || 0, vadFloor: Math.round(vad.floor * 1000) / 1000, rate: sampleRate, ctx: ctx && ctx.state, blocks: blocks, lastBlockAgoMs: lastBlockAt ? Date.now() - lastBlockAt : null,
      silentMs: lastSoundAt ? Date.now() - lastSoundAt : null, micPeak: Math.round(agc.peak * 1000) / 1000, gain: Math.round(agc.gain * 10) / 10, sens: sens(), cloud: !!(cfg && cfg.cloud), cloudOk: cloudOk,
      pico: !!pico, wakeRec: !!wakeRec, ear: earOn(), behindMs: Math.round(Math.max(0, fed - answered) * BLK / sampleRate * 1000), mic: micKind, micMode: micMode(), micNo: micNo() + 1, tabletRate: ctx && ctx.sampleRate, paused: !!paused, ua: navigator.userAgent.slice(0, 120) };
  }
  function status() { return { state: st.state, error: st.error, heard: st.heard, mode: mode, wakeInfo: st.wakeInfo }; }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (window.Vosk) return resolve();
      var s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = function () { reject(new Error('Couldn\'t load the speech recogniser')); };
      document.head.appendChild(s);
    });
  }

  function words(text) {
    return String(text || '').toLowerCase().replace(/\[unk\]/g, ' ').replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // How easily it wakes: 1 careful (greeting + the name, double-checked in the cloud when there is a key), 2 balanced, 3 very sensitive.
  function sens() { return (cfg && cfg.sens) || 2; }
  var GREET_CORE = { hey: 1, hay: 1, hi: 1, hello: 1, okay: 1, ok: 1, heya: 1, hei: 1 };
  var GREET_LOOSE = { a: 1, ay: 1, oi: 1, yo: 1 };
  function isGreet(t) { return !!(GREET_CORE[t] || (sens() >= 3 && GREET_LOOSE[t])); }
  function lev(a, b) {
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 1; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  var NOVA_SURE = { nova: 1, novah: 1, novo: 1, nover: 1, novas: 1, "nova's": 1 };   // sounds like the name
  var NOVA_LOOSE = { noah: 1, nava: 1, nuva: 1, noba: 1, mova: 1, novia: 1, nofa: 1 }; // only for the very sensitive setting
  // Is this one word the assistant's name? Greeting + name needs only a close match; the name on its own needs the real thing.
  function nameLike(tok, name, greeted) {
    if (!tok) return false;
    if (tok === name) return greeted || sens() >= 3;
    if (name === 'nova') return !!(NOVA_SURE[tok] && (greeted || sens() >= 3)) || !!(NOVA_LOOSE[tok] && greeted && sens() >= 3);
    return greeted && sens() >= 3 && name.length >= 5 && tok.length >= 4 && lev(tok, name) <= 1;
  }
  // Where the wake phrase is in a transcript. Returns the text after it, or null.
  function afterWake(text) {
    var t = words(text);
    if (!t || !cfg) return null;
    var name = words(cfg.name), parts = name.split(' '), toks = t.split(' ');
    var lvl = sens();
    for (var i = 0; i < toks.length; i++) {
      var tok = toks[i], hit = false, used = 1;
      var greeted = i >= 1 && (isGreet(toks[i - 1]) || (i >= 2 && isGreet(toks[i - 2]) && (lvl >= 3 || (lvl === 2 && /^(um|uh|er|a|ah|there)$/.test(toks[i - 1])))));
      if (parts.length === 1) hit = nameLike(tok, name, greeted);
      else if (toks.slice(i, i + parts.length).join(' ') === name) { hit = true; used = parts.length; }
      // "no va", "know va": the name split in two (needs a greeting)
      if (!hit && name === 'nova' && greeted && (tok === 'no' || tok === 'know') && toks[i + 1] === 'va') { hit = true; used = 2; }
      if (!hit) continue;
      // The name on its own only counts at the very start (careful: never on its own), or right after a greeting.
      if (greeted) return toks.slice(i + used).join(' ').trim();
      if (i === 0 && lvl >= 3) return toks.slice(i + used).join(' ').trim();
    }
    return null;
  }

  // Each start has a number. One that was stopped (or stopped and started again) while it was still loading gives up, instead of
  // opening a second microphone whose sound would be mixed into the first one's.
  var run = 0, STALE = {};
  function start(options) {
    cb = options || {};
    if (started) return Promise.resolve();
    started = true;
    var my = ++run, still = function () { if (my !== run) throw STALE; };
    setState('loading', { error: null });
    return fetch('/api/voice/vocab').then(function (r) { return r.json(); }).then(function (v) {
      still(); cfg = v;
      return loadScript('vendor/vosk.js');
    }).then(function () {
      still(); return window.Vosk.createModel(location.origin + '/models/en-us.tar.gz');
    }).then(function (m) {
      if (my !== run) { try { m.terminate(); } catch (e) {} throw STALE; }
      model = m;
      if (model.setLogLevel) model.setLogLevel(-1);
      return navigator.mediaDevices.getUserMedia({ video: false, audio: !MICS[micNo()].filter ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } : { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    }).then(function (s) {
      if (my !== run) { s.getTracks().forEach(function (t) { t.stop(); }); throw STALE; }
      stream = s;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (MICS[micNo()].native) ctx = new AC();
      else try { ctx = new AC({ sampleRate: 16000 }); } catch (e) { ctx = new AC(); }
      sampleRate = 16000; // what the recogniser and the cloud want, whatever the tablet's own rate
      return openEar();
    }).then(function () {
      if (my !== run || !ctx || !stream) throw STALE;
      makeGrammarRecogniser();
      source = ctx.createMediaStreamSource(stream);
      // Each block of microphone audio (its own copy, which this function may change).
      var onBlock = function (copy) {
        if (my !== run) return;
        lastBlockAt = Date.now(); blocks++;
        if (testing || tapFn || paused || lastBlockAt < muteUntil) lastSoundAt = lastBlockAt;
        if (testing) { testing.push(copy); return; }
        if (tapFn && tapped.length * BLK < BUFFER_SECONDS * sampleRate) tapped.push(new Float32Array(copy));
        if (tapFn) { try { tapFn(new Float32Array(copy), sampleRate); } catch (e) {} return; } // live conversation: the microphone goes to Nova instead
        if (paused || Date.now() < muteUntil || !grammarRec) { if (!deafAt) deafAt = lastBlockAt; return; }
        // She has just been talking (or a chime rang): what was said before that is dealt with, and mustn't be heard again as part of what comes now.
        if (deafAt) { if (lastBlockAt - deafAt > 1500) chunks = []; deafAt = 0; }
        // Make it very sensitive: lift quiet speech to a good level (the louder the room, the less lift). Fast to turn down, slow to turn up.
        var pk = 0, i;
        for (i = 0; i < copy.length; i++) { var a = copy[i] < 0 ? -copy[i] : copy[i]; if (a > pk) pk = a; }
        agc.peak = Math.max(pk, agc.peak * 0.95); // (after a loud noise, a low voice is lifted again within seconds)
        if (pk > 0.00002) lastSoundAt = lastBlockAt;
        if (!pico) vadBlock(pk);
        var target = Math.min(AGC_MAX, Math.max(1, 0.35 / Math.max(agc.peak, 0.007)));
        agc.gain += (target - agc.gain) * (target < agc.gain ? 0.6 : 0.15);
        if (agc.gain > 1.05) for (i = 0; i < copy.length; i++) { var v = copy[i] * agc.gain; copy[i] = v > 1 ? 1 : v < -1 ? -1 : v; }
        chunks.push({ at: totalSamples, data: copy });
        totalSamples += copy.length;
        while (chunks.length && totalSamples - chunks[0].at > BUFFER_SECONDS * sampleRate) chunks.shift();
        // The recogniser takes ownership of what it's given, so it gets its own copy.
        // The big one rests while nothing is going on and the cloud can write things down: two at once is a lot for a tablet, and
        // makes the one that listens for her name late.
        if (!(wakeRec || earOn()) || !cloudGated() || mode !== 'idle' || pending) try { grammarRec.acceptWaveformFloat(new Float32Array(copy), sampleRate); } catch (e) {}
        else rested += copy.length;
        if (wakeRec) try { fed++; wakeRec.acceptWaveformFloat(new Float32Array(copy), sampleRate); } catch (e) {}
        if ((fed - answered) * BLK / sampleRate > 1.5 && lastBlockAt - lateAt > 60000) { lateAt = lastBlockAt; note('the tablet is ' + ((fed - answered) * BLK / sampleRate).toFixed(1) + 's behind with listening'); }
        if (pico) feedPico(copy);
      };
      if (ctx.sampleRate === sampleRate) return micNode(function (raw) { toEar(raw); onBlock(raw); });
      var down = downsampler(ctx.sampleRate, sampleRate), buf = new Float32Array(BLK), fill = 0, now = new Float32Array(BLK * 2), n = 0;
      var push = function (v) { if (n < now.length) now[n++] = v; buf[fill++] = v; if (fill === BLK) { var b = buf; buf = new Float32Array(BLK); fill = 0; onBlock(b); } };
      return micNode(function (raw) { n = 0; down(raw, push); toEar(now.subarray(0, n)); }); // (her ear doesn't wait for a whole block)
    }).then(function (n) {
      if (my !== run || !ctx || !source) { try { n.disconnect(); } catch (e) {} return; } // stopped while it was starting
      node = n;
      source.connect(node);
      node.connect(ctx.destination); // only runs when connected; it outputs silence
      // Browsers start audio suspended until the first touch.
      if (ctx.state === 'suspended') {
        var resume = function () { ctx.resume(); };
        document.addEventListener('touchstart', resume, { once: true, passive: true });
        document.addEventListener('click', resume, { once: true });
        ctx.resume().catch(function () {});
      }
      setState('listening', { error: null });
      lastBlockAt = lastSoundAt = Date.now();
      clearInterval(watch);
      // Android can suspend the microphone or the audio engine (screen off, another app). Notice and wake them, or start over.
      watch = setInterval(function () {
        if (!started || paused) return;
        if (ctx && ctx.state !== 'running') { try { ctx.resume(); } catch (e) {} }
        var dead = !stream || stream.getTracks().every(function (t) { return t.readyState === 'ended'; });
        // Blocks of pure nothing: Android has cut the microphone off (another app was in front) without saying so. A real one always hisses a little.
        if (!dead && !MICS[micNo()].filter && Date.now() - lastSoundAt > 9000 && Date.now() - silentFixAt > 60000) { dead = true; silentFixAt = Date.now(); note('microphone gave only silence, starting it again'); }
        if (dead || (Date.now() - lastBlockAt > 8000 && Date.now() - lastBlockAt < 3600000 && ctx && ctx.state === 'running')) {
          console.warn('[voice] microphone went quiet, restarting it');
          var o = cb; stop(); lastBlockAt = Date.now(); setTimeout(function () { start(o).catch(function () {}); }, 800);
        }
      }, 4000);
    }).catch(function (e) {
      if (e === STALE || my !== run) return;
      started = false;
      var msg = (e && e.name === 'NotAllowedError') ? (window.fully ? 'The microphone isn\'t allowed. In Fully Kiosk turn on Web Content Settings → Enable Microphone Access, and allow the microphone for Fully Kiosk in Android settings.' : 'The microphone isn\'t allowed. Close the hub and open it again from its icon. Still not working? In Chrome: ⋮ → Settings → Site settings → Microphone, and allow ' + location.host + '.')
        : (e && e.name === 'NotFoundError') ? 'No microphone found.'
        : (e && e.message) || 'The speech model hasn\'t been downloaded yet (Settings → Assistant).';
      setState('error', { error: msg });
      throw new Error(msg);
    });
  }

  // The microphone, block by block. On the wall tablet (opened at localhost, a secure page) an AudioWorklet does this on the
  // audio thread, so nothing is lost while the page is busy. Elsewhere, or if that fails, the older ScriptProcessor does it.
  var micKind = 'none';
  function micNode(onBlock) {
    var fallback = function (why) {
      if (why) note('mic: worklet unavailable (' + why + '), using ScriptProcessor');
      var sp = ctx.createScriptProcessor(BLK, 1, 1);
      sp.onaudioprocess = function (ev) { var d = ev.inputBuffer.getChannelData(0), c = new Float32Array(d.length); c.set(d); onBlock(c); };
      micKind = 'script';
      return sp;
    };
    if (!ctx.audioWorklet || typeof window.AudioWorkletNode !== 'function') return Promise.resolve(fallback(''));
    return ctx.audioWorklet.addModule('/mic-worklet.js').then(function () {
      var w = new window.AudioWorkletNode(ctx, 'hub-mic', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { size: BLK } });
      w.port.onmessage = function (ev) { onBlock(ev.data); };
      micKind = 'worklet';
      note('mic: audio worklet');
      return w;
    }).catch(function (e) { return fallback((e && e.message) || String(e)); });
  }

  function makeGrammarRecogniser() {
    if (grammarRec) try { grammarRec.remove(); } catch (e) {}
    totalSamples = 0; chunks = []; rested = 0;
    var extra = words(cfg.name) === 'nova' ? ['nova', 'novo', 'noah', 'nover', 'hey', 'hay', 'hi', 'okay', 'ok'] : [];
    var list = cfg.anyWords ? undefined : JSON.stringify(cfg.words.concat(extra, ['[unk]']));
    grammarRec = new model.KaldiRecognizer(sampleRate, list);
    grammarRec.setWords(true);
    grammarRec.on('partialresult', function (m) { onText(m.result.partial, false, null); });
    grammarRec.on('result', function (m) { (m.result.result || []).forEach(function (w) { w.start += rested / sampleRate; w.end += rested / sampleRate; }); onText(m.result.text, true, m.result.result || []); cloudProbe(m.result.text); });
    if (earOn()) { if (wakeRec) try { wakeRec.remove(); } catch (e) {} wakeRec = null; } else makeWakeRecogniser();
    if (cfg.pico) startPico();
  }

  // A second, tiny recogniser that listens for nothing but the wake phrase. With so few words to choose from it is far
  // more likely to catch "Hey Nova" the first time, even when the big recogniser is busy with the rest of the vocabulary.
  function makeWakeRecogniser() {
    if (wakeRec) try { wakeRec.remove(); } catch (e) {}
    wakeRec = null;
    if (pico) return;
    fed = answered = 0;
    try {
      var lvl = sens(), nm = words(cfg.name);
      var pre = lvl >= 3 ? ['hey ', 'hay ', 'hi ', 'okay ', 'ok ', 'hello ', 'a ', 'oi ', ''] : lvl === 2 ? ['hey ', 'hay ', 'hi ', 'okay ', 'ok ', 'hello '] : ['hey ', 'hay ', 'hi ', 'okay ', 'ok ', 'hello '];
      var names = [nm].concat(nm === 'nova' ? ['novah', 'novo', 'nover'].concat(lvl >= 3 ? ['nava', 'noah'] : []) : []).filter(Boolean);
      var ph = [];
      names.forEach(function (n) { pre.forEach(function (p) { ph.push(p + n); }); });
      wakeRec = new model.KaldiRecognizer(sampleRate, JSON.stringify(ph.concat(['[unk]'])));
      wakeRec.setWords(true);
      // The moment the tablet hears her name the screen shows it, silently. She beeps and listens as soon as the cloud heard the name in the
      // same couple of seconds, or, if the cloud is slow, unreachable or heard nothing at all, when the tablet heard exactly "Hey Nova" and is
      // sure of it. Only when the cloud heard other words ("hey Noah") does it go away again. What is said meanwhile is kept and goes with
      // the request. (Tried with 100 voices: the tablet caught every one, and ordinary talk never sounded like exactly her name.)
      var viaCloud = function () { return cfg.cloud && cloudOk; };
      var asking = null, run = 0;
      // How many half-finished hearings in a row are worth asking the cloud about: one when very sensitive, two when balanced, never when careful.
      var partialsNeeded = lvl >= 3 ? 1 : lvl === 2 ? 2 : Infinity;
      var minConf = lvl === 1 ? 0.9 : lvl === 2 ? 0.8 : 0.6;
      var hintT = null, hint = function (on, ms) { clearTimeout(hintT); if (on && cb.onMaybe) cb.onMaybe(true); hintT = setTimeout(function () { if (cb.onMaybe) cb.onMaybe(false); }, ms); };
      var go = function (since, only) {
        if (lastWakeAt > since) return; // the other way of noticing got there first: one beep, not two
        woken(since, only);
      };
      var fire = function (txt, list, final) {
        var now = Date.now();
        if (paused || now < muteUntil || pending || tapFn || mode === 'collect' || (mode === 'wake' && now < modeUntil) || now - lastWakeAt < 1500) return; // (awake already: the rest of the same sentence isn't a new call)
        if (afterWake(txt) === null) { run = 0; return; }
        var talking = vad.run * BLK / sampleRate > 2; // the name turning up in the middle of a sentence is probably just talk
        if (viaCloud() && !talking && /^(?:hey|hay|hi|ok|okay|hello|oi) \S/.test(words(txt))) hint(true, asking ? 3200 : 1000);
        var clear = false; // a finished phrase the tablet is sure of
        if (final) {
          var worst = list && list.length ? 1 : 0;
          (list || []).forEach(function (w) { if (w.word && w.word !== '[unk]' && nameLike(w.word, words(cfg.name), true) && w.conf != null) worst = Math.min(worst, w.conf); });
          clear = worst >= minConf && !talking;
          st.heard = words(txt); st.heardAt = now;
        } else if (++run < partialsNeeded && !asking) return;
        run = 0;
        if (!viaCloud()) { if (clear) go(now, false); return; }
        var only = clear && String(txt).indexOf('[unk]') < 0 && afterWake(txt) === ''; // exactly her name, nothing around it
        if (asking) { if (clear) { asking.clear = true; asking.only = asking.only || only; asking.look(); } return; }
        var q = asking = { at: now, clear: clear, only: only, said: null, failed: false };
        if (!talking) hint(false, 3200);
        q.end = function (ok, why) {
          if (asking !== q) return;
          asking = null; clearTimeout(q.t1); clearTimeout(q.t2); q.woke = ok;
          if (ok) { clearTimeout(hintT); note('woke in ' + (Date.now() - q.at) + 'ms: ' + why); go(q.at, q.only); } else { hint(false, 250); note('not woken, ' + why); }
        };
        // Can the tablet decide by itself yet?
        q.look = function () {
          var been = Date.now() - q.at;
          if (lvl === 1 && !q.failed) return; // careful: the cloud has to agree, unless there is no reaching it
          if (q.only && q.said === '') q.end(true, 'the tablet was sure, the cloud heard nothing');
          else if (q.clear && q.failed) q.end(true, 'the tablet was sure, the cloud didn\'t answer');
          else if (q.only && (q.late || been >= CLOUD_MS)) q.end(true, 'the tablet was sure, the cloud was slow');
        };
        q.t1 = setTimeout(function () { q.late = true; q.look(); }, CLOUD_MS); // (it can fire a moment early by the clock)
        q.t2 = setTimeout(function () { q.end(false, q.said === '' ? 'cloud heard nothing' : 'no answer from the cloud'); }, 3000);
        // (Very sensitive asks at the first hint of it: let the rest of the phrase arrive first.)
        setTimeout(function () {
          confirmWake(function answer(ok, ct) {
            if (ct === '' && !q.again && asking === q) { q.again = true; return confirmWake(answer, 3.4); } // heard nothing: once more, with more sound around it
            // She woke without waiting for a slow cloud, and now it plainly heard people talking: back to sleep before anything comes of it.
            if (q.woke && !ok && justTalk(ct)) return takeBack(ct);
            if (ok) return q.end(true, 'cloud heard "' + ct + '"');
            if (ct) return q.end(false, 'cloud heard "' + ct + '"');
            q.said = ct; q.failed = ct === null; q.look();
            if (asking === q) { clearTimeout(q.t2); q.t2 = setTimeout(function () { q.end(false, 'cloud heard nothing'); }, 1200); } // the tablet's own ear may still finish
          });
        }, final || partialsNeeded > 1 ? 0 : 150);
      };
      wakeRec.on('partialresult', function (m) { answered++; fire(m.result.partial, null, false); });
      wakeRec.on('result', function (m) { answered = Math.min(fed, answered + 1); fire(m.result.text, m.result.result, true); });
    } catch (e) { wakeRec = null; }
  }

  // Porcupine (Picovoice) is a purpose-built wake-word engine, the kind in smart speakers. When a key and a trained
  // "Hey Nova" file are saved in Settings it does the waking, and the speech recogniser only handles what comes after.
  function feedPico(f) {
    var step = sampleRate / 16000;
    for (var i = 0; i < f.length; i += step) {
      var v = f[Math.floor(i)]; v = v > 1 ? 1 : v < -1 ? -1 : v;
      picoBuf[picoFill++] = v < 0 ? v * 32768 : v * 32767;
      if (picoFill === 512) {
        picoFill = 0;
        try { pico.process(new Int16Array(picoBuf)); } catch (e) {}
      }
    }
  }
  function picoWake() {
    var now = Date.now();
    if (paused || now < muteUntil || pending || mode === 'collect' || now - lastWakeAt < 1500) return;
    lastWakeAt = now;
    mode = 'wake'; modeUntil = now + FOLLOW_MS;
    st.wakeInfo = 'Wake word engine heard "Hey ' + cfg.name + '"';
    if (cb.onWake) cb.onWake();
    setState('heard', {});
  }
  function startPico() {
    if (pico || picoLoading || !cfg || !cfg.pico) return;
    if (sampleRate < 16000) return;
    picoLoading = true;
    loadPicoScript().then(function () {
      return window.PorcupineWeb.Porcupine.create(cfg.pico.key, [{ base64: cfg.pico.ppn, label: 'wake', sensitivity: 0.65 }], picoWake, { publicPath: '/vendor/porcupine_params.pv', forceWrite: true });
    }).then(function (p) {
      pico = p; picoLoading = false; picoFill = 0;
      if (wakeRec) { try { wakeRec.remove(); } catch (e3) {} wakeRec = null; }
      st.wakeInfo = 'Wake word engine is on'; if (cb.onState) try { cb.onState(status()); } catch (e) {}
    }, function (e) {
      picoLoading = false; pico = null;
      var why = String((e && e.message) || e);
      // Picovoice's free keys stopped working after June 30, 2026: say so plainly instead of a cryptic error.
      st.wakeInfo = /access ?key|activation|invalid|unauthori|401|403|limit/i.test(why) ? 'The Picovoice key no longer works (their free keys ended in June 2026), so the built-in ear is listening. Remove the key below.' : 'Wake word engine failed (' + why + '), using the built-in ear';
      note('pico: ' + why.slice(0, 120));
      if (cb.onState) try { cb.onState(status()); } catch (e2) {}
    });
  }
  function loadPicoScript() {
    return new Promise(function (resolve, reject) {
      if (window.PorcupineWeb) return resolve();
      var sc = document.createElement('script');
      sc.src = '/vendor/porcupine.js'; sc.onload = resolve; sc.onerror = function () { reject(new Error('couldn\'t load it')); };
      document.head.appendChild(sc);
    });
  }

  // Safety net for when the speech recogniser has to notice her name and misses it (loud, quick, accented, background noise): whenever someone finishes
  // saying anything at all while we're idle and nothing woke us, the cloud transcribes the last few seconds and wakes if
  // it hears the name. Cheap (a couple of seconds of audio) and far more accurate than the offline ear.
  var lastProbe = 0, probeHour = 0, probeCount = 0;
  function cloudProbe(text) {
    if (!String(text || '').trim() || afterWake(words(text)) !== null) return;
    probeAudio(3.5);
  }
  // Doesn't depend on the offline recogniser at all: our own loudness check notices someone finished speaking.
  var vad = { floor: 0.008, run: 0, quiet: 0, speaking: false, endedAt: 0 }, warmAt = 0;
  function vadBlock(pk) {
    var thr = Math.max(0.002, vad.floor * 2.5); // the tablet's mic is quiet (speech often peaks at 1-5%, a low voice at night under 1%), so judge against the room's own noise floor
    if (pk > thr) {
      vad.run++; vad.quiet = 0; vad.speaking = true;
      // Someone has started talking: have the line to the cloud open by the time they've said her name.
      if (vad.run === 2 && mode === 'idle' && cloudGated() && !earOn() && Date.now() - warmAt > 25000) { warmAt = Date.now(); try { fetch('/api/voice/warm', { method: 'POST' }).catch(function () {}); } catch (e) {} }
      if (vad.run > 32) vad.floor += (pk - vad.floor) * 0.04; // over 4 seconds without a break: a fan or the heat pump, not talk. Get used to it, or nobody is heard over it
    }
    else {
      vad.floor += (pk - vad.floor) * 0.05;
      if (vad.speaking && ++vad.quiet >= 3) {
        var secs = Math.min(5, (vad.run + vad.quiet + 1) * BLK / sampleRate);
        var ok = vad.run >= 2 && vad.run * BLK / sampleRate <= 6.5;
        vad.speaking = false; vad.run = 0; vad.quiet = 0; vad.endedAt = Date.now();
        if (trial) return ok && trialMissed(secs);
        if (ok) { if ((mode === 'wake' || mode === 'answer') && Date.now() < modeUntil + 1500) commandAudio(Math.max(1.5, secs)); else { if (mode !== 'idle' && mode !== 'collect' && Date.now() > modeUntil) mode = 'idle'; probeAudio(Math.max(2, secs)); } }
      } else if (!vad.speaking) vad.run = 0;
    }
  }
  // After the wake word, the next thing said is the command. Don't rely on the offline recogniser for it: when the
  // speaker stops, the cloud transcribes that stretch and the hub gets the words.
  function cloudGated() { return !!(cfg && cfg.cloud) && cloudOk; }
  var pauseT = null, cmdBusy = false, cmdMore = 0;
  function commandAudio(secs) {
    if (cmdBusy) { cmdMore = Date.now(); return; } // said while the last bit was being written down: next
    if (pending || !cfg || !cfg.cloud || !cloudOk || paused || Date.now() < muteUntil) return;
    cmdBusy = true; cmdMore = 0;
    // Everything since she woke, not just the loudest bit: short scraps often come back with no words at all.
    secs = Math.min(BUFFER_SECONDS, Math.max(secs, mode === 'wake' ? (Date.now() - lastWakeAt) / 1000 + 1.5 : secs));
    var n = Math.min(kept(), Math.floor(sampleRate * secs)), from = totalSamples - n, parts = [];
    for (var c = 0; c < chunks.length; c++) {
      var ch = chunks[c], a = Math.max(from, ch.at), b = Math.min(totalSamples, ch.at + ch.data.length);
      if (b > a) parts.push(ch.data.subarray(a - ch.at, b - ch.at));
    }
    var pcm = new Int16Array(n), off = 0;
    var pk2 = 0.003; parts.forEach(function (p) { for (var i = 0; i < p.length; i++) { var a2 = p[i] < 0 ? -p[i] : p[i]; if (a2 > pk2) pk2 = a2; } });
    var nm = Math.min(80, 0.85 / pk2); // quiet speech makes the cloud return nothing, so bring the clip up to a good level
    parts.forEach(function (p) { for (var i = 0; i < p.length && off < n; i++, off++) { var v = Math.max(-1, Math.min(1, p[i] * nm)); pcm[off] = v < 0 ? v * 32768 : v * 32767; } });
    lastClip = { pcm: pcm, rate: sampleRate }; tapped = [];
    var about = ' (' + (n / sampleRate).toFixed(1) + 's, level ' + pk2.toFixed(3) + ', ' + micMode() + ' mic';
    var wasMode = mode;
    setState('thinking');
    var fin = function () { cmdBusy = false; var more = cmdMore; cmdMore = 0; if (more) setTimeout(function () { if (mode === 'wake' || mode === 'answer') commandAudio(1.5); }, 0); };
    fetch('/api/voice/transcribe?cmd=1&rate=' + sampleRate, { method: 'POST', body: pcm.buffer }).then(function (r) { return r.json(); }).then(function (j) {
      fin();
      about += (j.tried ? '; ' + j.tried.join(', ') : '') + ')';
      if (pending || mode !== wasMode) return; // the offline recogniser already handled it
      if (!j.ok) { note('could not write it down: ' + j.error + about); setState('listening'); return; }
      var t = words(j.text);
      st.wakeInfo = 'Command heard: "' + t + '"'; note('command heard: "' + t + '"' + about);
      if (!t) { empties++; if (empties >= 3 || (empties === 2 && Date.now() - lastWakeAt > 5000)) return requestMissed(); mode = 'wake'; setState('heard'); return; }
      empties = 0; misses = 0;
      var rest = afterWake(t);
      if (wasMode === 'wake' && rest === '') { mode = 'wake'; modeUntil = Date.now() + FOLLOW_MS; setState('heard'); return; } // only her name so far: the request is still coming
      mode = 'idle';
      deliver(rest !== null ? rest : t.replace(/^(?:hey|hay|hi|hello|okay|ok)\s+(?:nova|novo|nover)\s*/, ''));
    }, function () { fin(); setState('listening'); });
  }
  // Last `secs` seconds of audio as 16-bit PCM for the cloud: levelled with the loudest 0.5% of samples ignored (so one bump
  // can't leave speech too quiet), with a little silence either side (the cloud often drops a word that starts the clip).
  function clipPcm(secs) {
    var n = Math.min(kept(), Math.floor(sampleRate * secs)), from = totalSamples - n, parts = [];
    for (var c = 0; c < chunks.length; c++) {
      var ch = chunks[c], a = Math.max(from, ch.at), b = Math.min(totalSamples, ch.at + ch.data.length);
      if (b > a) parts.push(ch.data.subarray(a - ch.at, b - ch.at));
    }
    var sample = [];
    parts.forEach(function (p) { for (var i = 0; i < p.length; i += 8) sample.push(p[i] < 0 ? -p[i] : p[i]); });
    sample.sort(function (x, y) { return x - y; });
    var pk = Math.max(0.003, sample[Math.floor(sample.length * 0.995)] || 0.003);
    var nm = Math.min(80, 0.8 / pk);
    var lead = Math.floor(sampleRate * 0.4), tail = Math.floor(sampleRate * 0.25);
    var pcm = new Int16Array(lead + n + tail), off = lead;
    parts.forEach(function (p) { for (var i = 0; i < p.length && off < lead + n; i++, off++) { var v = Math.max(-1, Math.min(1, p[i] * nm)); pcm[off] = v < 0 ? v * 32768 : v * 32767; } });
    return { pcm: pcm, peak: pk };
  }
  var emptyRun = 0, lastEmpty = 0, probeHold = 0;
  // The cloud was told to listen for her name, and then hears it where nobody said it. The same sound once more without that: what it was, if it was plainly
  // talk about something else, or null.
  function honest(clip, done) {
    fetch('/api/voice/transcribe?rate=' + sampleRate + '&plain=1', { method: 'POST', body: clip.pcm.buffer }).then(function (r) { return r.json(); }).then(function (j) { var ct = j.ok ? words(j.text) : ''; done(justTalk(ct) ? ct : null); }, function () { done(null); });
  }
  function probeAudio(secs, retry) {
    var now = Date.now();
    if (pico || earOn() || !cfg || !cfg.cloud || !cloudOk || paused || now < muteUntil || pending || mode !== 'idle' || now - lastWakeAt < 2500) return;
    if (!retry) {
      if (now - lastProbe < 1200 || now < probeHold) return;
      if (!probeHour || now - probeHour > 3600000) { probeHour = now; probeCount = 0; }
      if (++probeCount > 400) return; // keeps a noisy room from running up the speech bill
      lastProbe = now; st.probes = (st.probes || 0) + 1;
    }
    var clip = clipPcm(secs), askedAt = now;
    fetch('/api/voice/transcribe?rate=' + sampleRate, { method: 'POST', body: clip.pcm.buffer }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok || mode !== 'idle' || pending || tapFn || lastWakeAt > askedAt) return; // (she woke by the other way while this was being checked)
      var ct = words(j.text), rest = afterWake(ct);
      // "Hangover" is how the cloud often writes "Hey Nova", but it's also a word: only when the tablet's own ear heard her name too.
      var earToo = st.heardAt && Date.now() - st.heardAt < 6000 && /^(?:hey|hi|ok|okay) (?:nova|novo|nover)$/.test(st.heard || '');
      if (rest === null && earToo && SOUNDS_LIKE.test(ct)) rest = ct.replace(SOUNDS_LIKE, ' ').trim();
      var info = ' (' + secs.toFixed(1) + 's, level ' + clip.peak.toFixed(3) + (retry ? ', retry' : '') + ')';
      if (rest === null) {
        note('cloud heard "' + ct + '"' + info + ' → ignored'); st.wakeInfo = 'Cloud heard "' + ct + '" → ignored'; if (cb.onState) try { cb.onState(status()); } catch (e) {}
        // An empty answer on quiet audio: once more with a little more audio around it. Loud noise that isn't speech (TV, music,
        // chimes) isn't retried, and a run of empty answers backs off for a while so noise can't keep running up the speech bill.
        if (!ct) {
          var t0 = Date.now(); emptyRun = (t0 - lastEmpty < 20000) ? emptyRun + 1 : 1; lastEmpty = t0;
          if (emptyRun >= 3) { probeHold = t0 + 6000; emptyRun = 0; }
          else if (!retry && clip.peak < 0.15) probeAudio(secs + 1.5, true);
        }
        return;
      }
      return honest(clip, function (talk) {
      if (mode !== 'idle' || pending || tapFn || lastWakeAt > askedAt) return;
      if (talk) { st.wakeInfo = 'Cloud heard "' + talk + '" → ignored'; return note('cloud heard "' + ct + '", but without being told what to listen for "' + talk + '" → ignored'); }
      st.wakeInfo = 'Cloud heard "' + ct + '" → woke'; note('wake via cloud, heard "' + ct + '"' + info);
      lastWakeAt = Date.now(); wakeExtends = 0;
      if (cb.onWake) cb.onWake({ before: Math.min(BUFFER_SECONDS, secs + (Date.now() - askedAt) / 1000 + 0.3) }); // the request may already have been said: send it all
      if (tapFn) return; // live conversation has it
      if (rest) return collect(rest, [], false, cfg.name);
      mode = 'wake'; modeUntil = lastWakeAt + FOLLOW_MS; setState('heard', {});
      });
    }, function () {});
  }

  // Ordinary talk with nothing like a call in it. Anything short, or starting like one ("hey nora", "hey now"), may well be her name misheard:
  // whoever really called must not see her light up and go out again. Except "hey, no way!", "hey, no, leave her alone!": that's a no, whoever it's for.
  var A_NO = /^(?:hey|hay|hi|ok|okay) (?:no|know) (?:way|that's|problem|thanks?|sorry|more|one|no|not|you (?:can't|cannot|don't|won't|shouldn't|may|are|aren't)|you're|leave (?:it|her|him|them|that|me|us|your)|(?:runn|touch|hitt|jump|climb|bit|yell|shout|push|fight|scream)ing)\b/;
  var HE_DID = /^he (?:had|has|have|is|isn't|was|wasn't|did|didn't|does|doesn't|will|won't|would|could|can|can't|said|says|got|gets|went|goes|came|just|also|always|never|really|still|wants|wanted|needs|needed|likes|loves|took|made|told|thinks|looks|might|must|should)\b/;
  function justTalk(ct) {
    var w = String(ct || '').split(' ').filter(Boolean), nm = words(cfg.name);
    if (nm === 'nova' && A_NO.test(ct)) return true;
    // ("he had a bath too", 27 December 2026: "he" with something he did is no greeting)
    return w.length >= 3 && (HE_DID.test(ct) || !/^(?:hey|hay|hi|hello|ok|okay|eh|ay|he|a)$/.test(w[0])) && !/\b(?:hang ?over|no ?v(?:a|ah|o|er)|nuv(?:a|ah)|nofa)\b/.test(ct) && !w.some(function (x) { return nameLike(x, nm, true) || /^(?:hey|n[aeou]+[vwfr]?[aeor]*h?)$/.test(x); });
  }
  // Is this her being called, however it was written down?
  function called(t) { t = words(t); return afterWake(t) !== null || SOUNDS_LIKE.test(t) || EAR_TOO.test(t); }

  // How speech-to-text writes "Hey Nova" when it gets it wrong. At the start, or after a greeting: "a super nova" is not a call.
  var SOUNDS_LIKE = /(?:^|\b(?:hey|hay|hi|hello|ok|okay|eh|ay|a) )(?:nova|no ?v(?:a|ah|o|er)|nuv(?:a|ah)|nofa|hang ?over)\b/;

  // The same, but only as the first thing that was said.
  var LIKE_FIRST = /^(?:(?:hey|hay|hi|hello|ok|okay|eh|ay|a) )?(?:nova|no ?v(?:a|ah|o|er)|nuv(?:a|ah)|nofa|hang ?over)\b(?! (?:scotia|cure))/;
  // ...and only when the tablet's own ear has just heard "Hey Nova" as well.
  var EAR_TOO = /^(?:hey|hay|hi|hello|ok|okay) (?:nola|novel|november|number|never|know (?:va|of|her|ya)|no (?:of|her|ya))\b/;

  // The last second or two of audio goes to the cloud speech service. done(it was her name, what it heard; null if it couldn't say)
  // For her own ear it writes down what it hears without being told to listen for her name: told that, it hears it in all sorts of talk.
  function confirmWake(done, secs, clip) {
    var own = earOn(); clip = clip || clipPcm(secs || 2.4);
    var talk, wait = null; if (!own) honest(clip, function (t) { talk = t; if (wait) wait(); }); // (at the same time: she isn't kept waiting for it)
    fetch('/api/voice/transcribe?rate=' + sampleRate + (own ? '&plain=1' : ''), { method: 'POST', body: clip.pcm.buffer }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) return done(false, null);
      var ct = words(j.text);
      // The offline ear already heard greeting + name; the cloud only has to agree it sounded like it. Speech-to-text
      // often writes "Hey Nova" as things like "hangover", "hey nover" or "a nova", so accept those sound-alikes.
      var ok = afterWake(ct) !== null || (own ? LIKE_FIRST.test(ct) : SOUNDS_LIKE.test(ct) || EAR_TOO.test(ct));
      st.wakeInfo = 'Cloud heard "' + ct + '" → ' + (ok ? 'woke' : 'ignored');
      if (cb.onState) try { cb.onState(status()); } catch (e) {}
      if (ok && !own && ct) { wait = function () { done(!talk, talk || ct); }; if (talk !== undefined) wait(); return; }
      done(ok, ct);
    }, function () { done(false, null); });
  }

  // New words (after changing the wake name or adding devices).
  function refresh() {
    if (!model) return Promise.resolve();
    return fetch('/api/voice/vocab').then(function (r) { return r.json(); }).then(function (v) {
      var same = cfg && words(cfg.name) === words(v.name) && !cfg.pico === !v.pico;
      cfg = v; if (pico) { try { pico.release(); } catch (e) {} pico = null; }
      return same && earOn() ? null : openEar();
    }).then(function () { if (model) makeGrammarRecogniser(); });
  }

  function onText(text, final, wordList) {
    if (final && window.HUB_VOICE_DEBUG) console.log('[voice] heard: ' + text + ' (' + mode + ')');
    var t = words(text);
    if (!t) return;
    var now = Date.now();
    if (mode !== 'idle' && mode !== 'collect' && now > modeUntil) mode = 'idle';
    if (!final) {
      if (pending) clearTimeout(pendingTimer); // still talking
      if (cb.onPartial) cb.onPartial(t);
      return;
    }
    st.heard = t; st.heardAt = Date.now();
    var rest = afterWake(t), unk = String(text).indexOf('[unk]') >= 0;
    if (pending) {
      // More of the same command after a short pause.
      pending.text += ' ' + (rest !== null ? rest : t);
      pending.words = pending.words.concat(wordList || []);
      pending.unk = pending.unk || unk;
      return collectMore();
    }
    if (mode === 'answer' || mode === 'wake') return collect(rest !== null ? rest : t.replace(/^(?:hey|hay|hi|hello|okay|ok|oi|a|ay)\s+/, ''), wordList, unk, rest !== null ? cfg.name : null);
    if (rest === null || pico || earOn()) { setState('listening'); return; }
    // With the cloud on, the offline ear only suggests; the cloud transcript must agree before waking.
    if (cloudGated() && mode === 'idle') { probeAudio(3.5); return; }
    // No cloud: the name has to be clear, or it was probably just talk.
    if ((wordList || []).some(function (w) { return w.conf != null && w.conf < 0.8 && nameLike(w.word, words(cfg.name), true); })) { note('not woken, not sure it was her name'); setState('listening'); return; }
    if (cb.onWake) cb.onWake();
    if (!rest && !unk) { mode = 'wake'; modeUntil = now + FOLLOW_MS; setState('heard'); return; }
    collect(rest, wordList, unk, cfg.name);
  }

  // People pause in the middle of a command ("Hey Nova … add milk … to the shopping list"), so wait
  // for a moment of quiet before acting on it.
  function collect(text, wordList, unk, wakeName) {
    if (!text && !unk) { mode = 'wake'; modeUntil = Date.now() + FOLLOW_MS; return; }
    pending = { text: text, words: (wordList || []).slice(), unk: unk, wake: wakeName };
    mode = 'collect';
    collectMore();
  }
  function collectMore() {
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(function () {
      var p = pending;
      pending = null;
      mode = 'idle';
      if (p) try { send(p.text, p.unk, p.words, p.wake); } catch (e) { console.error('[voice]', e); deliver(p.text); }
    }, QUIET_MS);
  }

  // If part of the command wasn't in the word list, run the audio after the wake word through
  // a recogniser that understands any words.
  function send(cmd, hasUnknown, wordList, wakeName) {
    // Shopping items and calendar titles can be any words, so those commands are always heard again freely.
    var openWords = /^(add|put|pop|we need|we are out of|were out of|buy|book|remind|tick|cross|remove)\b/.test(words(cmd));
    var cloud = !!(cfg && cfg.cloud) && cloudOk;
    if (!wordList || !wordList.length || !model) return deliver(cmd);
    if (!cloud && !(hasUnknown || openWords)) return deliver(cmd);
    var name = words(wakeName || '');
    var startSec = wordList[0].start;
    for (var i = 0; i < wordList.length; i++) {
      if (name && words(wordList[i].word) === name.split(' ').pop()) { startSec = wordList[i].end; break; }
    }
    var endSec = wordList[wordList.length - 1].end + 0.4;
    var from = Math.max(0, Math.floor((startSec - 0.1) * sampleRate)), to = Math.floor(endSec * sampleRate);
    var parts = [], n = 0;
    for (var c = 0; c < chunks.length; c++) {
      var ch = chunks[c], a = Math.max(from, ch.at), b = Math.min(to, ch.at + ch.data.length);
      if (b > a) { parts.push(ch.data.subarray(a - ch.at, b - ch.at)); n += b - a; }
    }
    if (n < sampleRate * 0.3) return deliver(cmd.replace(/\[unk\]/g, ''));
    var audio = new Float32Array(n), off = 0;
    parts.forEach(function (p) { audio.set(p, off); off += p.length; });
    setState('thinking');
    var done = false;
    if (cloud) {
      var pcm = new Int16Array(audio.length);
      for (var q = 0; q < audio.length; q++) { var v = Math.max(-1, Math.min(1, audio[q])); pcm[q] = v < 0 ? v * 32768 : v * 32767; }
      fetch('/api/voice/transcribe?rate=' + sampleRate, { method: 'POST', body: pcm.buffer }).then(function (r) { return r.json(); }).then(function (j) {
        if (done) return;
        done = true;
        if (!j.ok) { cloudOk = false; setTimeout(function () { cloudOk = true; }, 5 * 60000); return deliver(cmd.replace(/\[unk\]/g, '')); }
        var t = words(j.text), again = afterWake(t);
        deliver(again !== null ? again : (t || cmd.replace(/\[unk\]/g, '')));
      }, function () { if (!done) { done = true; deliver(cmd.replace(/\[unk\]/g, '')); } });
      setTimeout(function () { if (!done) { done = true; deliver(cmd.replace(/\[unk\]/g, '')); } }, 9000);
      return;
    }
    if (!freeRec) {
      freeRec = new model.KaldiRecognizer(sampleRate);
      freeRec.on('result', function (m) { if (freeWaiting) { var f = freeWaiting; freeWaiting = null; f(m.result.text); } });
    }
    freeWaiting = function (text) {
      if (done) return;
      done = true;
      var t = words(text);
      var again = afterWake(t);
      deliver(again !== null ? again : (t || cmd));
    };
    freeRec.acceptWaveformFloat(audio, sampleRate);
    freeRec.acceptWaveformFloat(new Float32Array(Math.floor(sampleRate * 0.6)), sampleRate); // a little silence ends the sentence
    freeRec.retrieveFinalResult();
    setTimeout(function () { if (!done) { done = true; deliver(cmd); } }, 4000);
  }

  // One-word commands that mean something on their own.
  var ONE_WORD = /^(stop|cancel|yes|no|yeah|yep|nope|pause|play|resume|next|skip|mute|unmute|help|time|date|louder|quieter|warmer|cooler|brighter|dimmer)$/;
  var wakeExtends = 0;
  function deliver(cmd) {
    cmd = words(cmd);
    // "Hey Nova" said again (or a bit of it) is not a command: take it off, and ignore what's left if it is nothing.
    var prev;
    do { prev = cmd; cmd = cmd.replace(/^(?:(?:hey|hay|hi|hello|ok|okay|a)\s+)?(?:nova|novo|nover|novah|no va|hang\s*over)\b\s*/, '').replace(/^(?:hey|hay|hi|hello|ok|okay)(?: there)?$/, ''); } while (cmd !== prev && cmd);
    note('deliver: "' + cmd + '"');
    if (!cmd || (cmd.split(' ').length === 1 && !ONE_WORD.test(cmd))) {
      // Nothing usable yet: stay quietly listening for the real command (a couple of times, then give up).
      if (cmd) note('ignored fragment "' + cmd + '"');
      if (wakeExtends < 2) { wakeExtends++; mode = 'wake'; modeUntil = Date.now() + FOLLOW_MS; setState('heard'); } else setState('listening');
      return;
    }
    wakeExtends = 0;
    setState('thinking');
    if (cb.onCommand) cb.onCommand(cmd);
  }

  // The hub asked a yes/no question: listen for the answer without the wake word.
  // The talk button: start listening for a command right now, no "Hey Nova" needed.
  function listenNow(again) {
    if (!model || paused || !grammarRec) return false;
    var now = Date.now();
    pending = null; mode = 'wake'; modeUntil = now + 10000; lastWakeAt = now;
    note(again ? 'listening again' : 'talk button');
    if (cb.onWake) cb.onWake(again ? { again: true } : { button: true });
    setState('heard');
    return true;
  }
  // Live conversation: hand the microphone to fn(float32Block, sampleRate) until tapStop(). The last few seconds already heard go first.
  function tapStart(fn, preSeconds) {
    mode = 'idle'; pending = null; clearTimeout(pendingTimer);
    var want = Math.round((preSeconds || 0) * sampleRate), have = 0, i, pre = [];
    for (i = chunks.length - 1; i >= 0 && have < want; i--) { pre.unshift(chunks[i].data); have += chunks[i].data.length; }
    tapFn = fn; tapped = [];
    pre.forEach(function (b) { try { fn(b, sampleRate, true); } catch (e) {} });
    note('live: mic handed to Nova');
    setState('thinking');
  }
  function tapStop() { tapFn = null; if (ear) ear.stale = true; try { if (grammarRec && grammarRec.retrieveFinalResult) grammarRec.retrieveFinalResult(); if (wakeRec && wakeRec.retrieveFinalResult) wakeRec.retrieveFinalResult(); } catch (e) {} lastWakeAt = Date.now() - 800; pending = null; clearTimeout(pendingTimer); chunks = []; deafAt = 0; mode = 'idle'; muteUntil = Date.now() + 500; setState('listening'); note('live: mic back to wake word'); }
  function expectAnswer() { mode = 'answer'; modeUntil = Date.now() + ANSWER_MS; setState('heard'); }
  // Don't listen while the tablet is talking, so it doesn't hear itself.
  function muteFor(ms) { muteUntil = Date.now() + ms; }

  function stop() {
    run++;
    try { if (node) node.disconnect(); if (source) source.disconnect(); } catch (e) {}
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    try { if (ctx) ctx.close(); } catch (e) {}
    try { if (model) model.terminate(); } catch (e) {}
    clearInterval(watch); wakeRec = null; trial = null; closeEar(); if (pico) { try { pico.release(); } catch (e) {} pico = null; }
    node = source = stream = ctx = model = grammarRec = freeRec = null; micKind = 'none';
    started = false; mode = 'idle'; pending = null; clearTimeout(pendingTimer);
    setState('off');
  }

  window.HubVoice = {
    micTest: micTest, earTry: earTry, nextMic: function () { var n = nextMic(); restart(100); return n; }, mics: MICS.length, _down: downsampler, diag: diag, playLast: playLast, note: note, tapStart: tapStart, tapStop: tapStop, listenNow: listenNow, start: start, stop: stop, refresh: refresh, status: status, expectAnswer: expectAnswer, muteFor: muteFor,
    pause: function (p) { paused = !!p; clearTimeout(pauseT); if (paused) pauseT = setTimeout(function () { paused = false; }, 4 * 60000); }, // never stay deaf if something forgets to un-pause
    // For testing without a microphone: feed text as if it had been heard.
    _feed: function (text, final) { if (!cfg) cfg = { name: 'Nova', words: [] }; onText(text, final !== false, null); },
    _debug: function () { return { pending: pending, mode: mode }; },
    _config: function (c) { cfg = c; },
    _afterWake: function (t) { return afterWake(t); }, called: called,
  };
})();
