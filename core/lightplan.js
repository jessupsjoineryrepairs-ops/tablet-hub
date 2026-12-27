'use strict';
// A light schedule as it's made on the screen (public/plan.js): which lights, what each of them shows and how bright, a name, and when it goes on and off by
// itself. Underneath it's an ordinary scene with its times (core/automation.js), so widgets, Nova and automations can use it too.
const KNOWN = ['power', 'brightness', 'effect', 'color'], IDLE_MS = 10 * 60000;
const isLight = (registry, id) => (registry.get(id) || {}).kind === 'light';
const uniq = (list) => Array.from(new Set(list));

// lights: [{ id, off, bright: 1-100, effect | color }]
function steps(registry, lights) {
  const out = [], seen = new Set();
  for (const l of Array.isArray(lights) ? lights.slice(0, 40) : []) {
    const id = String((l || {}).id), d = registry.get(id), add = (action, value) => out.push({ deviceId: id, action, value });
    if (!d || d.kind !== 'light' || seen.has(id)) continue;
    seen.add(id);
    if (l.off) { add('power', false); continue; }
    add('power', true);
    const b = Math.round(Number(l.bright));
    if (b >= 1 && b <= 100 && (d.caps || []).includes('brightness')) add('brightness', b);
    if (l.effect) add('effect', String(l.effect).slice(0, 80)); else if (/^#[0-9a-f]{6}$/i.test(l.color || '')) add('color', String(l.color).toLowerCase());
  }
  return out;
}

// Is it between its times right now? Off after midnight belongs to the evening before.
function inside(on, off, days, now) {
  if (!on || !off || on === off || !(days || []).length) return false;
  const p = (n) => String(n).padStart(2, '0'), t = p(now.getHours()) + ':' + p(now.getMinutes()), day = now.getDay(), has = (d) => days.map(Number).includes((d + 7) % 7);
  return on < off ? has(day) && t >= on && t < off : (has(day) && t >= on) || (has(day - 1) && t < off);
}

const time = (t) => { if (!t) return ''; const m = /^(\d{1,2}):(\d{2})$/.exec(String(t)); if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Time must look like 07:30'); return m[1].padStart(2, '0') + ':' + m[2]; };

// { id: the scene to change, schedule: an old schedule it takes the place of, name, lights, on, off, days, show }
async function save(registry, automation, b, now) {
  const all = automation.list().scenes, old = b.id ? all.find((x) => x.id === b.id) : null, name = String(b.name || '').trim().slice(0, 40), mine = steps(registry, b.lights), on = time(b.on), off = time(b.off);
  if (b.id && !old) throw new Error('This one was deleted in the meantime');
  if (!name) throw new Error('Give it a name');
  if (!mine.length) throw new Error('Pick at least one light');
  if (all.some((x) => x !== old && x.name.toLowerCase() === name.toLowerCase())) throw new Error('There is already one called "' + name + '". Give this one another name.');
  if (off && !mine.some((x) => x.action === 'power' && x.value)) throw new Error('All of these lights stay off, so there is nothing to switch off later');
  const ids = uniq(mine.map((x) => x.deviceId)), gone = old ? uniq(old.actions.map((x) => x.deviceId)).filter((id) => isLight(registry, id) && !ids.includes(id)) : [];
  // What it does with a heat pump or a TV stays as it was, and so does anything about a light that this page doesn't show.
  const rest = old ? old.actions.filter((x) => registry.get(x.deviceId) && (!isLight(registry, x.deviceId) || (ids.includes(x.deviceId) && !KNOWN.includes(x.action)))) : [];
  const scene = automation.saveScene({ id: old && old.id, name: old ? old.name : name, actions: rest.concat(mine) }), pair = automation.offScene(scene);
  if (!old) scene.home = false; // no button on the home page unless it's asked for
  if (pair) { // the one that switches it off: the same lights
    const has = pair.actions.map((x) => x.deviceId), next = pair.actions.filter((x) => !(gone.includes(x.deviceId) && x.action === 'power' && !x.value)).concat(automation.offSteps(scene).filter((x) => isLight(registry, x.deviceId) && !has.includes(x.deviceId)));
    if (next.length) pair.actions = next;
  }
  automation.saveSceneTimes(scene.id, { name, on, off, days: b.days, show: b.show });
  if (b.schedule && automation.list().schedules.some((x) => x.id === b.schedule)) automation.deleteSchedule(b.schedule);
  // On now, or it would have been: then the lights show it straight away.
  const live = !!scene.on || inside(on, off, b.days, now || new Date());
  await end(registry, live ? ids : []);
  if (live) automation.runScene(scene.id, 'saved').catch(() => {}); // (a light that doesn't answer mustn't hold up the screen)
  return { scene, live, over: over(automation, scene, on, off, b.days) };
}
// Other schedules that want some of these lights at the same time: this one goes first there, as it was saved last (Automation._newer).
function over(automation, scene, on, off, days) {
  if (!on || !off) return [];
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3), span = (a, z, d) => [].concat(...(d || []).map((n) => { const x = Number(n) * 1440 + mins(a), len = (mins(z) - mins(a) + 1440) % 1440; return [[x, x + len], [x - 7 * 1440, x - 7 * 1440 + len]]; }));
  const mine = span(on, off, days), ids = scene.actions.filter((x) => isLight(automation.registry, x.deviceId)).map((x) => x.deviceId);
  return automation.list().scenes.filter((y) => { if (y.id === scene.id || !y.actions.some((x) => ids.includes(x.deviceId))) return false; const t = automation.sceneSchedules(y); return !!(t.on && t.off && t.on.enabled && t.off.enabled) && span(t.on.time, t.off.time, t.on.days).some((p) => mine.some((q) => p[0] < q[1] && q[0] < p[1])); }).map((y) => y.name);
}

// ---- Try it: on the real lights while it's being made, and back to how they were afterwards. One thing after the other. ----
const before = new Map(), sent = new Map(), told = new Map(), toldNow = (registry, id) => (registry.lookAt || {})[id] || 0; // device id -> how it was / what it was told
let turn = Promise.resolve(), idle = null;
const inTurn = (fn) => (turn = turn.then(fn, fn));
const play = async (registry, list) => { for (const x of list) await registry.action(x.deviceId, x.action, x.value); };
const restore = (registry, id) => { const was = told.has(id) && told.get(id) !== toldNow(registry, id) ? [] : before.get(id) || []; told.delete(id); before.delete(id); // (a schedule or somebody gave it something else since: that stays)
  sent.delete(id); return require('./bywhom').by('the schedule page, putting back what was on before', () => play(registry, was)).catch(() => {}); };

const tryOn = (registry, automation, lights) => inTurn(async () => {
  const list = steps(registry, lights), ids = uniq(list.map((x) => x.deviceId)), failed = [];
  clearTimeout(idle); idle = setTimeout(() => end(registry).catch(() => {}), IDLE_MS); if (idle.unref) idle.unref(); // the screen may be gone
  await Promise.all(Array.from(before.keys()).filter((id) => !ids.includes(id)).map((id) => restore(registry, id)));
  await Promise.all(ids.map(async (id) => {
    if (told.has(id) && told.get(id) !== toldNow(registry, id)) { before.delete(id); sent.delete(id); }
    if (!before.has(id)) before.set(id, automation.capture([id]));
    const mine = list.filter((x) => x.deviceId === id), was = sent.get(id) || [], fresh = mine.filter((x) => !was.some((y) => y.action === x.action && y.value === x.value));
    try { await play(registry, fresh); sent.set(id, mine); } catch (e) { sent.delete(id); failed.push((registry.get(id) || {}).name + ': ' + e.message); }
    told.set(id, toldNow(registry, id));
  }));
  return { ok: true, failed };
});
// keep: lights that are given something else in a moment
const end = (registry, keep) => inTurn(async () => {
  clearTimeout(idle);
  (keep || []).forEach((id) => { before.delete(id); sent.delete(id); told.delete(id); });
  await Promise.all(Array.from(before.keys()).map((id) => restore(registry, id)));
});

module.exports = { steps, inside, save, tryOn, end };
