// Nova's live voice on the wall tablet: after "Hey Nova" the microphone is streamed to the hub (which relays it to Gemini Live,
// so the key stays on the hub) and Nova's spoken reply is played back as it arrives. Talking over her stops her at once.
// If anything goes wrong before she starts, the older listen-then-answer path takes over, so Nova never just goes silent.
(function () {
  'use strict';
  var IDLE_MS = 8000;       // quiet this long after she finishes and the chat ends
  var DONE_MS = 3500;       // the same after she has done something (the hub mostly ends it sooner)
  var FIRST_MS = 7000;      // nobody said anything after the wake word
  var BARGE_MIN = 0.015, BARGE_OVER = 2.2; // while she talks, the microphone must be this loud, and this many times louder than her own echo, to count as you
  var wakeAt = 0, gotAny = false, ws = null, out = null, nextAt = 0, sources = [], active = false, ready = false, lastAct = 0, watch = null, heardAny = false, cb = {};
  var failHandled = false, failedAt = 0, coolMs = 0, waiting = [], echo = 0.01, over = 0, bargeUntil = 0, held = [], gain = 4, peak = 0.02;
  var room = 0.02, you = 0; // how loud the room is without anybody talking, and the one who called her

  function ok() { return !!(window.WebSocket && (window.AudioContext || window.webkitAudioContext)) && Date.now() - failedAt > coolMs; }
  function playing() { return out && (firsts.length > 0 || nextAt > out.currentTime + 0.05); }
  // Her last word still rings in the room (and a Bluetooth speaker is behind) when the sound has been handed over: until then, what the microphone hears is her.
  var TAIL = 0.45;
  function ringing() { return !!out && nextAt > 0 && out.currentTime < nextAt + TAIL + Math.min(0.6, out.outputLatency || 0); }

  var loud = 1; // her own volume, 0 to 1 (the speaker button at the top)
  // Her voice comes in pieces over the internet, and a piece that is late is a hole in the middle of what she says ("she started talking and cut out for a little bit and started
  // talking", 1 January 2027: there was only a seventh of a second in hand). So a little of it is kept in hand before she starts: as much as this house's connection has needed lately.
  // Every hole makes that more, every answer without one a little less. told: she has come to the end of what she had to say, or looks something up; silence after that is not a hole.
  var LEAD = 0.25, MOST = 1, lead = LEAD, told = true, holes = 0;
  try { lead = Math.max(LEAD, Math.min(MOST, Number(localStorage.getItem('hubNovaLead')) || LEAD)); } catch (e) {}
  function needs(s) { var was = lead; lead = Math.max(LEAD, Math.min(MOST, s)); if (lead !== was) try { localStorage.setItem('hubNovaLead', lead.toFixed(2)); } catch (e) {} }
  function toldAll() { begin1(); // ("Done." is shorter than what she keeps in hand)
    if (!told && !holes) needs(lead - 0.03); told = true; holes = 0; }
  // Something was heard while she talked and Google stopped her. When all she had to say is here already and it may have been just a noise, she goes on softly until it is clear: words, or a
  // voice that goes on, and she is quiet at once; nothing of the kind, and she finishes what she was saying.
  var softAt = 0, softTimer = 0, SOFT = 0.3, SOFT_MS = 900;
  function soften(on) { clearTimeout(softTimer); softAt = on ? Date.now() : 0; vols.forEach(function (g) { try { if (g.gain.setTargetAtTime) g.gain.setTargetAtTime(loud * (on ? SOFT : 1), out.currentTime, 0.04); else g.gain.value = loud * (on ? SOFT : 1); } catch (e) {} }); if (on) softTimer = setTimeout(function () { if (!softAt) return; soften(false); say('only a noise: she went on'); }, SOFT_MS); }
  function say(t) { if (window.HubVoice && HubVoice.note) HubVoice.note(t); }
  var vols = [];
  // Her first pieces, until there is enough in hand. They come faster than she talks, so that is mostly at once.
  var firsts = [], firstS = 0, firstTimer = 0;
  function begin1() { clearTimeout(firstTimer); firstTimer = 0; var l = firsts; firsts = []; firstS = 0; if (!l.length || !out) return; nextAt = out.currentTime + 0.05; l.forEach(put); }
  function stopPlayback() {
    clearTimeout(softTimer); softAt = 0; vols = []; clearTimeout(firstTimer); firstTimer = 0; firsts = []; firstS = 0;
    sources.forEach(function (s) { try { s.onended = null; s.stop(); } catch (e) {} });
    sources = []; nextAt = 0; hum = [];
  }
  // A tablet's small speakers make a voice boomy and dull: take out the rumble and boxiness, lift the part that carries the words, and even
  // out loud and soft. Everything she says goes through this.
  function tone(ctx) {
    var f = function (type, hz, db, q) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = hz; if (db) b.gain.value = db; if (q) b.Q.value = q; return b; };
    var a = [f('highpass', 90, 0, 0.7), f('peaking', 320, -2, 0.9), f('peaking', 3000, 3, 0.8), f('highshelf', 7000, 2.5)], c = ctx.createDynamicsCompressor(), g = ctx.createGain();
    c.threshold.value = -20; c.knee.value = 18; c.ratio.value = 2.5; c.attack.value = 0.005; c.release.value = 0.2; g.gain.value = 0.85;
    a.concat([c, g]).reduce(function (p, n) { p.connect(n); return n; }).connect(ctx.destination);
    return a[0];
  }
  var toneIn = null;
  // How loud what she says is, every twentieth of a second: her echo in the microphone follows it, somebody talking over her doesn't.
  // share: how much of it the microphone hears, learned anew whenever she starts (the volume may have been changed), so she never takes herself for you.
  var hum = [], share = 0, learn = 0;
  function humming() {
    var t = out ? out.currentTime : 0, top = 0; while (hum.length && hum[0].t < t - 0.8) hum.shift();
    for (var i = 0; i < hum.length && hum[i].t < t + 0.05; i++) if (hum[i].v > top) top = hum[i].v;
    return top * loud;
  }
  function play(buf) {
    if (!out) return;
    if (voiceAt) { if (window.HubVoice && HubVoice.note) HubVoice.note('she answered ' + ((Date.now() - voiceAt) / 1000).toFixed(1) + 's after you finished'); voiceAt = 0; }
    var n = buf.byteLength >> 1, i16 = new Int16Array(buf, 0, n), f = new Float32Array(n);
    for (var i = 0; i < n; i++) f[i] = i16[i] / 32768;
    var ab = out.createBuffer(1, n, 24000);
    ab.copyToChannel(f, 0); lastAct = Date.now();
    if (firsts.length || nextAt <= out.currentTime + 0.01) { // she starts, or the next piece came too late
      if (!told && nextAt > 0 && !firsts.length) { holes++; say('her voice had a hole of ' + (out.currentTime - nextAt).toFixed(1) + 's: the connection was slow'); needs(lead + 0.25); }
      told = false; firsts.push({ b: ab, f: f }); firstS += ab.duration; if (firstS >= lead) begin1(); else if (!firstTimer) firstTimer = setTimeout(begin1, Math.max(10, (lead - ab.duration) * 1000)); return;
    }
    told = false; put({ b: ab, f: f });
  }
  function put(x) {
    var ab = x.b, f = x.f, n = f.length, s = out.createBufferSource(), i, t = nextAt;
    s.buffer = ab;
    var g = out.createGain(); g.gain.value = loud * (softAt ? SOFT : 1); s.connect(g); g.connect(toneIn || out.destination); vols.push(g);
    s.start(t); nextAt = t + ab.duration;
    for (var k = 0; k < n; k += 1200) { var top = 0; for (i = k; i < n && i < k + 1200; i += 3) if (Math.abs(f[i]) > top) top = Math.abs(f[i]); hum.push({ t: t + k / 24000, v: top }); }
    sources.push(s);
    s.onended = function () { var k = sources.indexOf(s); if (k >= 0) { sources.splice(k, 1); vols.splice(k, 1); } lastAct = Date.now(); };
    lastAct = Date.now();
  }

  var lastWhy = '';
  function why() { return !window.WebSocket ? 'this browser can\'t do it' : Date.now() - failedAt <= coolMs ? 'resting for ' + Math.ceil((coolMs - (Date.now() - failedAt)) / 1000) + 's after: ' + (lastWhy || 'it didn\'t start') : ''; }
  function failed(ms) { failedAt = Date.now(); coolMs = ms; } // use the older path for this long, then try live again

  // Audio from before the connection opened (your request, if it was said in one breath) waits and goes first.
  function up(buf) {
    if (!ws) return;
    if (ws.readyState === 0) { waiting.push(buf); if (waiting.length > 120) waiting.shift(); return; }
    if (ws.readyState !== 1) return;
    try { while (waiting.length) ws.send(waiting.shift()); ws.send(buf); } catch (e) {}
  }

  // early: already levelled audio from just before the wake word was noticed
  // The tablet's own copy of what was said since she woke, until she reacts: whatever goes wrong on the way to Google, the request isn't lost.
  var OWN_MS = 3000, OPEN_MS = 2500, GIVE_UP_MS = 8000;
  var mine = [], loudest = 0, loudAt = 0, asking = false;
  // Someone talking after her name (not her own echo): tell the hub, which then lets her answer without waiting for the words in writing.
  var talked = 0, toldHub = false, voiceAt = 0, voiceTop = 0;
  function voiceIn(pk) {
    if (pk > voiceTop) voiceTop = pk;
    if (pk < 0.03 || pk < voiceTop * 0.25) return;
    voiceAt = Date.now();
    if (++talked >= 4) tellHub();
  }
  function tellHub() { if (toldHub || talked < 4 || !ws || ws.readyState !== 1) return; toldHub = true; try { ws.send('{"type":"spoke"}'); } catch (e) {} }
  function keep(buf, pk) {
    if (gotAny || ready) { mine = []; return; }
    mine.push(buf); if (mine.length > 400) mine.shift();
    if (pk > loudest) loudest = pk;
    if (pk > 0.02 && pk > loudest * 0.3) loudAt = Date.now();
  }
  // Still not started: write it down through the hub's ordinary way of listening and just do it.
  function doItOurselves(why) {
    if (asking || !active || ready) return;
    asking = true;
    var n = mine.reduce(function (a, b) { return a + b.byteLength; }, 0), all = new Uint8Array(n), at = 0;
    mine.forEach(function (b) { all.set(new Uint8Array(b), at); at += b.byteLength; });
    var gone = function (words) {
      asking = false;
      if (!active || ready) return; // she started after all: she has it
      failed(60000); end(why, words);
    };
    var late = setTimeout(function () { late = null; gone(''); }, 6000), once = function (w) { if (late === null) return; clearTimeout(late); late = null; gone(w); };
    fetch('/api/voice/transcribe?cmd=1&rate=16000', { method: 'POST', body: all.buffer }).then(function (r) { return r.json(); }).then(function (j) {
      var t = String((j && j.text) || '').toLowerCase().replace(/[^a-z0-9'%:. ]+/g, ' ').replace(/[.:](?!\d)/g, ' ').replace(/\s+/g, ' ').trim(), rest = HubVoice._afterWake ? HubVoice._afterWake(t) : null;
      if (HubVoice.note) HubVoice.note('written down without live voice: "' + t + '"');
      once(rest !== null ? rest : t);
    }).catch(function () { once(''); });
  }

  function tap(f32, rate, early) {
    if (!ws || leaving) return;
    var pk = 0, i;
    for (i = 0; i < f32.length; i++) { var a = f32[i] < 0 ? -f32[i] : f32[i]; if (a > pk) pk = a; }
    var hers = ringing();
    if (!early && !hers) { if (pk > room * 3 && pk > you) you = pk; // her own voice must not change how much yours is lifted
      peak = Math.max(pk, peak * 0.97);
      var target = Math.min(8, Math.max(1, 0.3 / Math.max(peak, 0.01)));
      gain += (target - gain) * (target < gain ? 0.6 : 0.1);
    }
    var lift = early ? 1 : gain;
    var step = rate > 16500 ? rate / 16000 : 1, n = Math.floor(f32.length / step), pcm = new Int16Array(n);
    for (i = 0; i < n; i++) {
      var v = f32[Math.floor(i * step)] * lift;
      v = v > 1 ? 1 : v < -1 ? -1 : v;
      pcm[i] = v < 0 ? v * 32768 : v * 32767;
    }
    if (!hers && !early) room += (pk - room) * (pk < room ? 0.3 : pk < room * 4 + 0.02 ? 0.06 : 0.01); // how loud it is in here when nobody talks
    if (!hers) keep(pcm.buffer, early ? 0 : pk * lift);
    if (!hers && !early) voiceIn(pk * lift);
    if (early || !hers) { held = []; over = 0; return up(pcm.buffer); }
    // She's talking. Loud for a third of a second is you talking over her: send that and what follows. Anything else is her own echo, or a noise in the room: a cough, a plate, rain on the
    // roof, the TV at the other end. While she is still working out what to say (the first seconds), being stopped makes her start all over again: there it takes half a second.
    var now = Date.now(), her = humming(), mark = Math.max(BARGE_MIN, echo * BARGE_OVER, her * share * 2, Math.min(0.2, room * 2.5), Math.min(0.2, you * 0.2));
    if (her > 0.04 && (learn > 0 || pk <= mark)) share = Math.max(pk / her, share * 0.985);
    if (her > 0.04 && learn > 0) { learn--; over = 0; }
    else if (pk > mark) over++; else { over = 0; echo += (pk - echo) * 0.2; }
    if (over >= (now < sayingDone ? 6 : plainMic || (playing() && !told) ? 4 : playing() ? 3 : 2)) bargeUntil = now + 1200;
    if (softAt && over >= 6) stopPlayback(); // it goes on: somebody is talking
    if (now < bargeUntil) { while (held.length) up(held.shift()); return up(pcm.buffer); }
    held.push(pcm.buffer); if (held.length > 4) held.shift();
    up(new ArrayBuffer(pcm.byteLength)); // silence, so Google's sense of time stays right
  }

  // For "What happened last time" in Settings → Assistant.
  var named = false; // Gemini heard her name too
  var sayingDone = 0; // until then she is saying that it's done, in a few words: a sound in the room doesn't cut that off, somebody who goes on talking does
  var plainMic = false, heardNow = '', saidNow = '', did = false, saidAll = '';
  function tell() {
    if (window.HubVoice && HubVoice.note) { if (heardNow) HubVoice.note('Nova heard: "' + heardNow + '"'); if (saidNow) HubVoice.note('Nova said: "' + saidNow.trim() + '"'); }
    heardNow = saidNow = '';
  }

  // Woken by mistake after all. Not a word has been said yet: gone, silently. In the middle of a sentence: she gets to the end of it, but listens to nobody any more.
  var leaving = false, doubted = null, talkedYet = false;
  function leave() { if (!active) return; if (!playing()) return end('stopped'); leaving = true; }
  // The speech service wrote down something else than her name. When what Gemini heard has nothing of it either, nobody was talking to her.
  // It heard no words at all ('')? Then she keeps quiet as well, unless somebody has talked since.
  function doubt(ct) { if (active && !talkedYet) doubted = ct; }
  function meant(t) { return named || (HubVoice.called && HubVoice.called(t)) || /\b(?:hey|hay|hi|hello|ok|okay)\b/i.test(t); }

  function end(why, words) {
    if (!active) return;
    tell();
    active = false; ready = false;
    clearInterval(watch);
    var left = playing() ? (nextAt - out.currentTime) * 1000 : 0; // her last words are still coming out: don't let them wake her again
    try { if (window.HubVoice) { HubVoice.tapStop(); if (gotAny) HubVoice.muteFor(left + 1200); } } catch (e) {}
    try { if (ws) { ws.onmessage = ws.onclose = ws.onerror = null; ws.close(); } } catch (e) {}
    ws = null; waiting = []; held = [];
    var mine = out; // a new conversation may start before this one's last words have finished
    setTimeout(function () { if (out === mine) { stopPlayback(); out = null; } try { if (mine && mine.state !== 'closed') mine.close(); } catch (e) {} }, playing() ? Math.max(300, (nextAt - (out ? out.currentTime : 0)) * 1000 + 300) : 0);
    if (window.HubVoice && HubVoice.note) HubVoice.note('live ended: ' + why + (gotAny ? '' : ' (nothing happened)'));
    if (!gotAny || /^error/.test(why)) lastWhy = why;
    if (cb.onEnd) cb.onEnd(why);
    // Ended without Nova hearing or saying anything, and not just because nobody spoke: hand over to the older path so the request isn't lost.
    if (!gotAny && !/^quiet|^stopped|^bye/.test(why) && !failHandled) { failHandled = true; if (Date.now() - failedAt > coolMs) failed(30000); if (cb.onFail) cb.onFail(why, words); }
  }

  // Her name may just have been said: have the hub start getting Gemini ready, so she can listen the moment it's certain. No sound is
  // sent before that. Not wanted after all: closed again.
  var spare = null, warms = [];
  function warm() {
    var now = Date.now();
    warms = warms.filter(function (t) { return now - t < 3600000; }); // the ones that weren't needed: a few an hour at most, Google counts them
    if (active || spare || !ok() || warms.length >= 6 || (warms.length && now - warms[warms.length - 1] < 4000)) return;
    warms.push(now);
    var w = { got: [], openAt: 0 };
    try { w.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/nova/live'); } catch (e) { return; }
    w.ws.binaryType = 'arraybuffer';
    w.ws.onopen = function () { w.openAt = Date.now(); };
    w.ws.onmessage = function (ev) { w.got.push(ev); };
    w.ws.onclose = w.ws.onerror = function () { if (spare === w) { clearTimeout(w.t); spare = null; } };
    w.t = setTimeout(function () { if (spare === w) cool(); }, 5000);
    spare = w;
  }
  function cool() { var w = spare; spare = null; if (!w) return; clearTimeout(w.t); w.ws.onclose = null; try { w.ws.close(); } catch (e) {} }

  function begin(options) {
    cb = options || {};
    if (active) return true;
    if (out) { stopPlayback(); try { out.close(); } catch (e) {} out = null; }
    if (!ok() || !window.HubVoice || !HubVoice.tapStart) return false;
    var AC = window.AudioContext || window.webkitAudioContext;
    try { out = new AC({ sampleRate: 24000, latencyHint: 'balanced' }); } catch (e) { try { out = new AC(); } catch (e2) { return false; } }
    try { out.resume(); } catch (e) {}
    try { toneIn = tone(out); } catch (e) { toneIn = null; }
    told = true; holes = 0; room = 0.02; you = 0; softAt = 0; vols = [];
    leaving = false; doubted = null; talkedYet = false; hum = []; learn = 5;
    failHandled = false; active = true; ready = false; heardAny = false; gotAny = false; named = false; did = false; saidAll = ''; wakeAt = Date.now(); lastAct = Date.now(); nextAt = 0;
    waiting = []; held = []; over = 0; bargeUntil = sayingDone = 0; echo = 0.01; mine = []; loudest = 0; loudAt = Date.now(); asking = false; talked = voiceAt = voiceTop = 0; toldHub = false;
    plainMic = !!(HubVoice.diag && HubVoice.diag().micMode === 'plain'); if (plainMic) echo = 0.15; // no echo filter: her own voice comes back louder
    if (HubVoice.diag) { peak = HubVoice.diag().micPeak || 0.02; gain = Math.min(8, Math.max(1, 0.3 / Math.max(peak, 0.01))); }
    var had = spare; spare = null;
    if (had) { warms.pop(); clearTimeout(had.t); ws = had.ws; if (HubVoice.note) HubVoice.note('already getting ready'); }
    else try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/nova/live'); } catch (e) { active = false; return false; }
    ws.binaryType = 'arraybuffer';
    var hubAt = had ? had.openAt : 0;
    ws.onopen = function () { hubAt = Date.now(); if (window.HubVoice && HubVoice.note) HubVoice.note('hub connected in ' + (hubAt - openedAt) + 'ms'); try { while (waiting.length) ws.send(waiting.shift()); } catch (e) {} tellHub(); };
    var openedAt = Date.now();
    ws.onmessage = function (ev) {
      if (typeof ev.data !== 'string') {
        if (doubted !== null && !talkedYet && !did && (doubted ? heardNow && !meant(heardNow) : !heardNow && talked < 4)) { if (HubVoice.note) HubVoice.note('nobody called her: back to sleep'); return end('bye, not meant for her'); }
        talkedYet = true; gotAny = true; play(ev.data); return;
      }
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'log') { if (window.HubVoice && HubVoice.note) HubVoice.note(m.text); }
      else if (m.type === 'ready') { ready = true; if (window.HubVoice && HubVoice.note) HubVoice.note('live ready in ' + (Date.now() - wakeAt) + 'ms (' + m.model + ')'); lastAct = Date.now(); if (cb.onReady) cb.onReady(m); }
      else if (m.type === 'interrupted') { if (m.whole && playing() && over < 6) { toldAll(); soften(true); } else { if (playing()) say('stopped: somebody talked over her'); stopPlayback(); toldAll(); } }
      else if (m.type === 'looking') toldAll(); // (she is doing something, or looking it up)
      else if (m.type === 'heard') { if (softAt && !m.own) { say('stopped: somebody talked over her'); stopPlayback(); } heardAny = true; gotAny = true; heardNow = m.text; if (HubVoice.called && HubVoice.called(m.text)) named = true; lastAct = Date.now(); if (cb.onHeard) cb.onHeard(m.text); }
      else if (m.type === 'said') { lastAct = Date.now(); saidNow += m.text; saidAll = (saidAll + m.text).slice(-60); if (cb.onSaid) cb.onSaid(m.text); }
      else if (m.type === 'pin') { lastAct = Date.now(); if (cb.onPin) cb.onPin(m.pin); }
      else if (m.type === 'page') { if (cb.onPage) cb.onPage(m.page, m.camera); }
      else if (m.type === 'devices') { if (cb.onDevices) cb.onDevices(m.ids, m.want); }
      else if (m.type === 'done') { sayingDone = Date.now() + 5000; did = true; saidAll = ''; if (cb.onDone) cb.onDone(m.text); }
      else if (m.type === 'turn') { toldAll(); lastAct = Date.now(); tell(); if (leaving) end('stopped'); }
      else if (m.type === 'error') { var early = !ready || !!m.text; if (m.fatal) failed(/allowance|key/i.test(m.error) ? 5 * 60000 : 30000); end('error: ' + m.error, m.text); if (early && cb.onFail && !failHandled) { failHandled = true; cb.onFail(m.error, m.text); } }
      else if (m.type === 'end') end(m.reason || 'ended');
    };
    ws.onclose = function () { var early = !ready; if (early) failed(30000); end('closed'); if (early && cb.onFail && !failHandled) { failHandled = true; cb.onFail('connection closed'); } };
    ws.onerror = function () {};
    // Include the last couple of seconds already heard, so "Hey Nova, turn on the light" said in one breath isn't cut off.
    HubVoice.tapStart(tap, cb.before || 1.8);
    if (had) had.got.forEach(function (ev) { if (ws && ws.onmessage) ws.onmessage(ev); }); // what the hub said meanwhile
    if (!active) return true;
    watch = setInterval(function () {
      var quiet = Date.now() - lastAct;
      var been = Date.now() - openedAt;
      if (!ready && !asking) {
        var why = hubAt ? 'Gemini was slow to start' : 'the hub didn\'t answer';
        // Slow, and you've finished talking (or it's been long enough): the hub does it the ordinary way, without asking you again.
        if ((been > (hubAt ? OWN_MS : OPEN_MS) && Date.now() - loudAt > 900) || been > GIVE_UP_MS) return doItOurselves(why);
      }
      if (!ready) return;
      if (leaving && !playing() && quiet > 1500) return end('stopped');
      if (ready && !playing() && quiet > (did && !/\?\s*$/.test(saidAll) ? DONE_MS : heardAny ? IDLE_MS : FIRST_MS)) end('quiet');
    }, 250);
    return true;
  }

  window.NovaLive = { begin: begin, warm: warm, cool: cool, tone: tone, volume: function (v) { loud = Math.max(0, Math.min(1, Number(v))); }, end: function () { end('stopped'); }, leave: leave, doubt: doubt, active: function () { return active; }, named: function () { return named; },
    ok: ok, why: why, playing: playing };
})();
