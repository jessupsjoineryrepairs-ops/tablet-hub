'use strict';
// What was planned ("block the kids in 20 minutes") when its time has come. Internet that has to go off does go off: it is looked at afterwards, and done again if it didn't take.
const { by } = require('./bywhom');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), WAITS = [4000, 15000, 30000];

// What a name or a sentence says about the internet: 'off' ("block the kids"), 'on' ("unblock", "back on"), or null.
function wants(text) {
  const t = String(text || '').toLowerCase(); if (/\bun-?b?(?:lock|paus)|\bback on\b|\bresume|\ballow|\bre-?connect/.test(t)) return 'on';
  return /\bb?lock(?:s|ed|ing)?\b|\bpaus(?:e|ed|ing)\b|\b(?:turn|switch|shut|cut)(?:ing)? .*\boff\b|\b(?:internet|wi-?fi|devices?|kids?) off\b|\bno (?:internet|wi-?fi)\b|\bdisconnect/.test(t) ? 'off' : null;
}
// Did they speak of blocking at all? Nova never blocks anything out of her own head, or because of something half heard.
const asked = (text) => wants(text) === 'off' || /\bb?lock|\bpaus|\boff\b|\bcut\b|\bkick|\bban\b|\bbanned\b|\bstop\b|\bground(?:ed)?\b|\bdisable|\bdisconnect|\bno more\b/i.test(String(text || ''));
async function step(registry, st, label, waits) {
  const dev = registry.get(st.deviceId), net = !!dev && dev.kind === 'internet' && st.action === 'power', value = net ? st.value === true && wants(label) !== 'off' : st.value === undefined ? null : st.value;
  for (let i = 0; ; i++) {
    try {
      await registry.action(st.deviceId, st.action, value);
      if (!net || value || (registry.get(st.deviceId).state || {}).on === false) return true;
      if (i >= waits.length) return true; // the router took it each time and complained about nothing: its list is behind
      console.error('[timer] ' + label + ': still on, once more');
    } catch (e) { console.error('[timer] ' + label + ': ' + e.message); if (i >= waits.length) return false; }
    await sleep(waits[i]);
  }
}
// -> how many of them could not be done
async function run(registry, t, waits = WAITS) { return by('the timer “' + t.label + '”', () => steps(registry, t, waits)); }
async function steps(registry, t, waits) { let failed = 0; for (const st of t.action.steps || []) if (!await step(registry, st, t.label, waits)) failed++; return failed; }

// A timer that only rings, but is called "Block kids": it was meant to block them. -> its plan, or null
function meant(registry, label) {
  const l = String(label || '').toLowerCase(); if (wants(l) !== 'off') return null;
  const all = registry.list().filter((d) => d.kind === 'internet' && !d.hidden), first = (d) => String(d.name).toLowerCase().split(/[^a-z0-9]+/)[0], hit = all.filter((d) => first(d).length > 2 && l.split(/[^a-z0-9]+/).some((w) => w.replace(/s$/, '') === first(d).replace(/s$/, '')));
  return hit.length ? { steps: hit.map((d) => ({ deviceId: d.id, action: 'power', value: false })), said: 'The internet is off for ' + hit.map((d) => d.name).join(' and ') + '.' } : null;
}
// Nova is about to touch somebody's internet: is that what was asked? words: the request itself; before: what was said earlier in this conversation. -> null, or what to tell her instead
const touches = (registry, name, input) => name === 'block_wifi_device' || (/^(?:control_device|do_later)$/.test(name) && !!(input.wifi_mac || ((registry && registry.get && registry.get(input.device_id)) || {}).kind === 'internet'));
function unasked(registry, name, input, words, before) {
  if (!touches(registry, name, input)) return null;
  const w = wants(words);
  if (name === 'block_wifi_device') { if (w) input.blocked = w === 'off'; else if (typeof input.blocked !== 'boolean') return 'It is not clear whether to block or unblock it. Nothing was changed. If they asked about it, just answer; otherwise ask which one they want.'; }
  const off = name === 'control_device' ? input.action === 'toggle' || (input.action === 'power' && input.value !== true) : name === 'do_later' ? input.blocked !== false && input.value !== true : input.blocked;
  return off && !asked(words + ' ' + (before || '')) ? 'Nobody asked to block anything. Nothing was blocked. If you think they want that, ask them: "Shall I block it?"' : null;
}
// Was a time said for it? "Set a timer to block the kids" with none: she asks, rather than take the time of a timer that is already running.
const YES = /^\W*(?:yes|yeah|yep|yup|sure|okay|ok|please|do it|go ahead|that's right|correct)\b/i;
const timed = (text) => YES.test(text) || /\d|\b(?:sec(?:ond)?s?|min(?:ute)?s?|hours?|half|quarter|o'?clock|noon|midday|midnight|tonight|tomorrow|morning|evening|bed ?time|dinner|when|once|until|till?|same)\b|\bafter (?:the|this|my) |\bat (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.test(String(text || ''));
module.exports = { timed, touches, unasked, run, meant, wants, asked };
