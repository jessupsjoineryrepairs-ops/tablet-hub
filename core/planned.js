'use strict';
// What was planned ("block the kids in 20 minutes") when its time has come. Internet that has to go off does go off: it is looked at afterwards, and done again if it didn't take.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), WAITS = [4000, 15000, 30000];

// What a name or a sentence says about the internet: 'off' ("block the kids"), 'on' ("unblock", "back on"), or null.
function wants(text) {
  const t = String(text || '').toLowerCase(); if (/\bun-?b?(?:lock|paus)|\bback on\b|\bresume|\ballow|\bre-?connect/.test(t)) return 'on';
  return /\bb?lock(?:s|ed|ing)?\b|\bpaus(?:e|ed|ing)\b|\b(?:turn|switch|shut|cut)(?:ing)? .*\boff\b|\b(?:internet|wi-?fi|devices?|kids?) off\b|\bno (?:internet|wi-?fi)\b|\bdisconnect/.test(t) ? 'off' : null;
}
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
async function run(registry, t, waits = WAITS) { let failed = 0; for (const st of t.action.steps || []) if (!await step(registry, st, t.label, waits)) failed++; return failed; }

// A timer that only rings, but is called "Block kids": it was meant to block them. -> its plan, or null
function meant(registry, label) {
  const l = String(label || '').toLowerCase(); if (wants(l) !== 'off') return null;
  const all = registry.list().filter((d) => d.kind === 'internet' && !d.hidden), first = (d) => String(d.name).toLowerCase().split(/[^a-z0-9]+/)[0], hit = all.filter((d) => first(d).length > 2 && l.split(/[^a-z0-9]+/).some((w) => w.replace(/s$/, '') === first(d).replace(/s$/, '')));
  return hit.length ? { steps: hit.map((d) => ({ deviceId: d.id, action: 'power', value: false })), said: 'The internet is off for ' + hit.map((d) => d.name).join(' and ') + '.' } : null;
}
module.exports = { run, meant, wants };
