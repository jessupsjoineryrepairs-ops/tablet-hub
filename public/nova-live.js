// Nova's live voice on the wall tablet: after "Hey Nova" the microphone is streamed to the hub (which relays it to Gemini Live,
// so the key stays on the hub) and Nova's spoken reply is played back as it arrives. Talking over her stops her at once.
// If anything goes wrong before she starts, the older listen-then-answer path takes over, so Nova never just goes silent.
(function () {
  'use strict';
  var IDLE_MS = 12000;      // quiet this long after she finishes and the chat ends
  var FIRST_MS = 7000;      // nobody said anything after the wake word
  var BARGE_PEAK = 0.12;    // while she talks, only mic blocks louder than this go up (stops her hearing herself)
  var wakeAt = 0, gotAny = false, ws = null, out = null, nextAt = 0, sources = [], active = false, ready = false, lastAct = 0, watch = null, heardAny = false, cb = {};
  var failHandled = false, failedAt = 0, gain = 4, peak = 0.02;

  function ok() { return !!(window.WebSocket && (window.AudioContext || window.webkitAudioContext)) && Date.now() - failedAt > 5 * 60000; }
  function playing() { return out && nextAt > out.currentTime + 0.05; }

  function stopPlayback() {
    sources.forEach(function (s) { try { s.onended = null; s.stop(); } catch (e) {} });
    sources = []; nextAt = 0;
  }
  function play(buf) {
    if (!out) return;
    var n = buf.byteLength >> 1, i16 = new Int16Array(buf, 0, n), f = new Float32Array(n);
    for (var i = 0; i < n; i++) f[i] = i16[i] / 32768;
    var ab = out.createBuffer(1, n, 24000);
    ab.copyToChannel(f, 0);
    var s = out.createBufferSource();
    s.buffer = ab; s.connect(out.destination);
    var t = Math.max(out.currentTime + 0.04, nextAt);
    s.start(t); nextAt = t + ab.duration;
    sources.push(s);
    s.onended = function () { var k = sources.indexOf(s); if (k >= 0) sources.splice(k, 1); lastAct = Date.now(); };
    lastAct = Date.now();
  }

  function tap(f32, rate) {
    if (!ws || ws.readyState !== 1) return;
    var pk = 0, i;
    for (i = 0; i < f32.length; i++) { var a = f32[i] < 0 ? -f32[i] : f32[i]; if (a > pk) pk = a; }
    peak = Math.max(pk, peak * 0.97);
    var target = Math.min(8, Math.max(1, 0.3 / Math.max(peak, 0.01)));
    gain += (target - gain) * (target < gain ? 0.6 : 0.1);
    var step = rate > 16500 ? rate / 16000 : 1, n = Math.floor(f32.length / step), pcm = new Int16Array(n), loud = false;
    for (i = 0; i < n; i++) {
      var v = f32[Math.floor(i * step)] * gain;
      v = v > 1 ? 1 : v < -1 ? -1 : v;
      if (v > BARGE_PEAK || v < -BARGE_PEAK) loud = true;
      pcm[i] = v < 0 ? v * 32768 : v * 32767;
    }
    if (playing() && !loud) return; // her own voice, not yours
    try { ws.send(pcm.buffer); } catch (e) {}
  }

  function end(why) {
    if (!active) return;
    active = false; ready = false;
    clearInterval(watch);
    try { if (window.HubVoice) HubVoice.tapStop(); } catch (e) {}
    try { if (ws) { ws.onmessage = ws.onclose = ws.onerror = null; ws.close(); } } catch (e) {}
    ws = null;
    setTimeout(function () { stopPlayback(); try { if (out) out.close(); } catch (e) {} out = null; }, playing() ? Math.max(300, (nextAt - (out ? out.currentTime : 0)) * 1000 + 300) : 0);
    if (window.HubVoice && HubVoice.note) HubVoice.note('live ended: ' + why + (gotAny ? '' : ' (nothing happened)'));
    if (cb.onEnd) cb.onEnd(why);
    // Ended without Nova hearing or saying anything, and not just because nobody spoke: hand over to the older path so the request isn't lost.
    if (!gotAny && !/^quiet|^stopped|^bye/.test(why) && !failHandled) { failHandled = true; failedAt = Date.now(); if (cb.onFail) cb.onFail(why); }
  }

  function begin(options) {
    cb = options || {};
    if (active) return true;
    if (!ok() || !window.HubVoice || !HubVoice.tapStart) return false;
    var AC = window.AudioContext || window.webkitAudioContext;
    try { out = new AC({ sampleRate: 24000 }); } catch (e) { try { out = new AC(); } catch (e2) { return false; } }
    try { out.resume(); } catch (e) {}
    failHandled = false; active = true; ready = false; heardAny = false; gotAny = false; wakeAt = Date.now(); lastAct = Date.now(); nextAt = 0;
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/nova/live'); } catch (e) { active = false; return false; }
    ws.binaryType = 'arraybuffer';
    var openedAt = Date.now();
    ws.onmessage = function (ev) {
      if (typeof ev.data !== 'string') { gotAny = true; play(ev.data); return; }
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'ready') { ready = true; if (window.HubVoice && HubVoice.note) HubVoice.note('live ready in ' + (Date.now() - wakeAt) + 'ms (' + m.model + ')'); lastAct = Date.now(); if (cb.onReady) cb.onReady(m); }
      else if (m.type === 'interrupted') { stopPlayback(); }
      else if (m.type === 'heard') { heardAny = true; gotAny = true; lastAct = Date.now(); if (cb.onHeard) cb.onHeard(m.text); }
      else if (m.type === 'said') { lastAct = Date.now(); if (cb.onSaid) cb.onSaid(m.text); }
      else if (m.type === 'done') { if (cb.onDone) cb.onDone(m.text); }
      else if (m.type === 'turn') { lastAct = Date.now(); }
      else if (m.type === 'error') { var early = !ready; if (m.fatal) failedAt = Date.now(); end('error: ' + m.error); if (early && cb.onFail && !failHandled) { failHandled = true; cb.onFail(m.error); } }
      else if (m.type === 'end') end(m.reason || 'ended');
    };
    ws.onclose = function () { var early = !ready; if (early) failedAt = Date.now(); end('closed'); if (early && cb.onFail && !failHandled) { failHandled = true; cb.onFail('connection closed'); } };
    ws.onerror = function () {};
    // Include the last couple of seconds already heard, so "Hey Nova, turn on the light" said in one breath isn't cut off.
    HubVoice.tapStart(tap, 2.5);
    watch = setInterval(function () {
      var quiet = Date.now() - lastAct;
      if (!ready && Date.now() - openedAt > 12000) { failedAt = Date.now(); end('no answer from Gemini'); if (cb.onFail && !failHandled) { failHandled = true; cb.onFail('no answer'); } return; }
      if (ready && !playing() && quiet > (heardAny ? IDLE_MS : FIRST_MS)) end('quiet');
    }, 500);
    return true;
  }

  window.NovaLive = { begin: begin, end: function () { end('stopped'); }, active: function () { return active; }, ok: ok, playing: playing };
})();
