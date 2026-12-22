'use strict';
// What Nova does with a request, against a made-up home: the hub's own matcher and the assistant's tools (which Gemini uses).
const test = require('node:test');
const assert = require('node:assert');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/voice-');
const store = require('../core/store'), security = require('../core/security');
const { Voice } = require('../core/voice'), { Assistant } = require('../core/assistant'), { Notes } = require('../core/notes'), { Google } = require('../core/google');
require('../core/sure').WAIT_MS = 5;

function home() {
  const light = (id, name) => ({ id, name, kind: 'light', adapter: 'x', room: 'Living room', caps: ['onoff', 'brightness', 'color'], state: { on: false, brightness: 80 }, online: true });
  const devs = {
    a: light('a', 'Lounge lamp'), b: light('b', 'Shelf light'),
    dy: { id: 'dy', name: 'Dyson', kind: 'fan', adapter: 'x', room: 'Study', caps: ['onoff', 'fan'], state: { on: true, speed: 4 }, online: true },
    kids: { id: 'kids', name: 'Kids', kind: 'internet', adapter: 'eero', caps: ['onoff'], state: { on: true }, online: true },
    'eero-account': { id: 'eero-account', name: 'eero', kind: 'bridge', adapter: 'eero', caps: [], online: true, state: { clients: [{ mac: 'm1', name: 'PS5', paused: true }, { mac: 'm2', name: 'Sam\'s phone' }, { mac: 'm3', name: 'Sam\'s MacBook' }] } },
  };
  const calls = [], stuck = new Set();
  const reg = {
    adapters: {}, list: () => Object.values(devs), get: (id) => devs[id], refresh: async () => {},
    action: async (id, action, value) => {
      calls.push([id, action, value]);
      if (stuck.has(id)) return;
      if (action === 'power') devs[id].state.on = !!value;
      if (action === 'brightness') devs[id].state.brightness = value;
      if (action === 'pauseClient') devs[id].state.clients.find((c) => c.mac === value.mac).paused = value.paused;
    },
  };
  const timers = [], T = { addAction: (seconds, label, spec) => { const t = { id: 't' + timers.length, seconds, label, spec }; timers.push(t); return t; }, add: () => {}, list: () => [], cancel: () => 0 };
  const auto = { list: () => ({ scenes: [], schedules: [] }), scene: () => null, describeSchedule: () => '' };
  const voice = new Voice(reg, auto, null, null, T), assistant = new Assistant(reg, auto, null, null, T);
  return { devs, calls, stuck, timers, voice, assistant, paused: (n) => devs['eero-account'].state.clients[n].paused };
}

test('"turn on living room lights to red at 10%" is a colour and a brightness, now', async () => {
  const h = home(), r = await h.voice.command('turn on living room lights to red at 10%', 'x');
  assert.match(r.reply, /red at 10 percent/);
  for (const id of ['a', 'b']) assert.deepStrictEqual(h.calls.filter((c) => c[0] === id).map((c) => c[1] + ':' + c[2]), ['power:true', 'color:#ff0000', 'brightness:10']);
  assert.strictEqual(h.timers.length, 0);
  await h.voice.command('make the lounge lamp blue in 5 minutes', 'x');
  assert.strictEqual(h.timers[0].seconds, 300);
  assert.deepStrictEqual(h.timers[0].spec.steps.map((s) => s.action), ['power', 'color']);
});

test('a light that did not switch is asked again, and Nova says so if it still has not', async () => {
  const h = home(); h.devs.a.state.on = true; h.stuck.add('a');
  const r = await h.voice.command('turn off the lounge lamp', 'x');
  assert.strictEqual(h.calls.length, 2);
  assert.strictEqual(r.ok, false);
  assert.match(r.reply, /still says it's on/);
  await assert.rejects(h.assistant._runTool('control_device', { device_id: 'a', action: 'power', value: false }), /still says/);
  h.stuck.clear();
  assert.strictEqual((await h.voice.command('turn off the lounge lamp', 'x')).ok, true);
});

test('blocking works at once; unblocking puts up the PIN pad, by the matcher and by the assistant', async () => {
  const h = home();
  security.setPin('2468');
  try {
    let r = await h.voice.command('block sam\'s phone', 'x');
    assert.match(r.reply, /Sam's phone is blocked/); assert.strictEqual(h.paused(1), true); assert.ok(!r.pin);
    for (const say of ['unblock ps5', 'unblock the playstation', 'can you unblock the PS five']) {
      r = await h.voice.command(say, 'x');
      assert.strictEqual(r.pin.what, 'unblock PS5', say); assert.strictEqual(h.paused(0), true);
    }
    r = await security.runHeld(r.pin.id);
    assert.match(r.reply, /PS5 is back on/); assert.strictEqual(h.paused(0), false);
    await assert.rejects(security.runHeld('nope'), /ask again/);
    // Blocked for a while: blocked now, and coming back by itself needs the PIN too.
    r = await h.voice.command('block ps5 for an hour', 'x');
    assert.strictEqual(h.paused(0), true); assert.strictEqual(h.timers.length, 0);
    await security.runHeld(r.pin.id);
    assert.strictEqual(h.timers[0].seconds, 3600); assert.strictEqual(h.timers[0].spec.steps[0].value.paused, false);
    // The assistant
    const err = await h.assistant._runTool('block_wifi_device', { wifi_mac: 'm1', blocked: false }).catch((e) => e);
    assert.strictEqual(err.pin.what, 'unblock PS5'); assert.strictEqual(h.paused(0), true);
    assert.strictEqual((await security.runHeld(err.pin.id)).done, 'PS5 is unblocked'); assert.strictEqual(h.paused(0), false);
    const conv = { done: [], touched: [] };
    const out = await h.assistant._execute({ id: 'q', name: 'control_device', input: { device_id: 'kids', action: 'power', value: true } }, conv);
    assert.ok(!out.is_error && /PIN/.test(out.content)); assert.match(h.assistant._answer(conv, 'x').pin.what, /Kids/);
  } finally { store.load().security = undefined; }
});

test('a group is blocked or let back on, never just flipped, and "at 8pm" waits', async () => {
  const h = home();
  let r = await h.voice.command('block the kids', 'x');
  assert.match(r.reply, /Pause the internet for Kids\?/);
  await h.voice.confirm(r.confirm.id, true);
  assert.deepStrictEqual(h.calls, [['kids', 'power', false]]);
  r = await h.voice.command('block the kids', 'x'); await h.voice.confirm(r.confirm.id, true);
  assert.strictEqual(h.devs.kids.state.on, false, 'still blocked');
  assert.match((await h.voice.command('are the kids blocked', 'x')).reply, /Kids is blocked/);
  r = await h.voice.command('kids internet off at 8pm', 'x'); await h.voice.confirm(r.confirm.id, true);
  assert.strictEqual(h.calls.length, 2); assert.strictEqual(h.timers.length, 1);
});

test('consoles: honest about what was stopped; what is blocked; part of a name; reminders; the fan', async () => {
  const h = home();
  assert.match((await h.voice.command('turn off ps5', 'x')).reply, /can't switch PS5 off, but I've blocked its internet/);
  assert.match((await h.voice.command('turn off ps5 in 10 minutes', 'x')).reply, /can't switch PS5 off, but I'll block the internet in 10 minutes/);
  assert.match((await h.voice.command('what\'s blocked', 'x')).reply, /PS5 is blocked/);
  assert.match((await h.voice.command('block the macbook', 'x')).reply, /Sam's MacBook is blocked/);
  assert.match((await h.voice.command('block sam\'s', 'x')).reply, /Which one\? Sam's phone and Sam's MacBook/);
  await h.voice.command('remind me to call mum in 20 minutes', 'x');
  assert.strictEqual(h.timers.pop().spec.remind, 'call mum');
  await h.voice.command('dyson speed 7', 'x');
  assert.deepStrictEqual(h.calls.pop(), ['dy', 'fan', { speed: 7 }]);
  assert.strictEqual((await h.voice.command('open the cameras', 'x')).page, 'cameras');
});

test('the assistant moves calendar events, repeats them, and leaves notes', async () => {
  const h = home(), sent = [], g = new Google(80);
  g.call = async (method, path, body) => { sent.push([method, path, body]); return { id: 'new' }; };
  g.loadEvents = async () => {}; g.calendarList = [{ id: 'c', name: 'Home', primary: true, writable: true }];
  g.events = [{ id: 'e1', calendarId: 'c', title: 'Dentist', writable: true, allDay: false, start: '2026-12-24T15:00:00', end: '2026-12-24T15:30:00' }, { id: 'e2', calendarId: 'c', title: 'Camp', writable: true, allDay: true, start: '2026-12-26', end: '2026-12-29' }];
  await g.updateEvent('c', 'e1', { date: '2026-12-28' });
  assert.strictEqual(sent[0][0], 'PATCH');
  assert.deepStrictEqual([sent[0][2].start.dateTime, sent[0][2].end.dateTime], ['2026-12-28T15:00:00', '2026-12-28T15:30:00']);
  await g.updateEvent('c', 'e2', { date: '2027-01-02' });
  assert.deepStrictEqual(sent[1][2], { start: { date: '2027-01-02' }, end: { date: '2027-01-05' } });
  await assert.rejects(g.updateEvent('c', 'gone', { date: '2027-01-02' }), /can't find/);
  await g.addEvent({ title: 'Birthday', date: '2027-01-12', repeat: 'yearly' });
  assert.deepStrictEqual(sent[2][2].recurrence, ['RRULE:FREQ=YEARLY']);
  h.assistant.notes = new Notes(store);
  await h.assistant._runTool('add_note', { text: 'Dinner is in the oven' });
  assert.match(h.assistant.snapshot(), /Dinner is in the oven/);
  assert.strictEqual((await h.assistant._runTool('show_page', { page: 'calendar' })).page, 'calendar');
});

test('more than one thing, all but one, for a while, and every night', async () => {
  const h = home(), saved = [], hp = { id: 'hp', name: 'Heat pump', kind: 'climate', adapter: 'x', room: 'Living room', caps: ['onoff', 'climate'], state: { on: true, targetTemperature: 20 }, info: {}, online: true };
  h.devs.hp = hp; h.voice.assistant = h.assistant;
  h.voice.automation.saveSchedule = (x) => { saved.push(x); return x; };
  h.voice.automation.describeSchedule = (x) => 'every day at ' + x.time;
  const run = async (t) => { h.calls.length = 0; return h.voice.command(t, 'x'); };
  await run('turn on all the lights except the lounge lamp');
  assert.deepStrictEqual(h.calls.map((c) => c[0]), ['b'], 'everything but the lamp');
  await run('turn on the lounge lamp and the shelf light');
  assert.deepStrictEqual(h.calls.map((c) => c[0]).sort(), ['a', 'b']);
  let r = await run('turn off the lounge lamp and block zed\'s phone'.replace('zed', 'sam'));
  assert.deepStrictEqual(h.calls.map((c) => c[1]), ['power', 'pauseClient']); assert.match(r.reply, /off\..*blocked/);
  r = await run('turn off the lounge lamp and sing a song');
  assert.strictEqual(h.calls.length, 0, 'not half of it'); assert.strictEqual(r.ok, false);
  r = await run('turn on the lounge lamp for 20 minutes');
  assert.match(r.reply, /for 20 minutes/); assert.deepStrictEqual(h.timers.pop().spec.steps, [{ deviceId: 'a', action: 'power', value: false }]);
  await run('heat pump to 22 at 5pm');
  assert.strictEqual(h.calls.length, 0); assert.strictEqual(h.timers.pop().spec.steps[0].value.targetTemperature, 22);
  // Every night: a schedule, nothing now
  r = await run('every night at 8pm block the kids'); if (r.confirm) r = await h.voice.confirm(r.confirm.id, true);
  assert.strictEqual(h.calls.length, 0);
  assert.deepStrictEqual([saved[0].time, saved[0].days.length, saved[0].steps], ['20:00', 7, [{ deviceId: 'kids', action: 'power', value: false }]]);
  await run('living room lights red at 10% every friday at 7pm');
  assert.deepStrictEqual([saved[1].time, saved[1].days, saved[1].steps.length], ['19:00', [5], 6]);
  // A question about the internet never changes it
  h.devs.kids.state.on = false;
  assert.match((await run('is the internet on for the kids')).reply, /is blocked/); assert.strictEqual(h.calls.length, 0);
  security.setPin('2468');
  try {
    r = await run('every morning at 7 unblock the kids');
    assert.ok(r.pin); assert.strictEqual(saved.length, 2, 'an unblock on a schedule waits for the PIN');
    await security.runHeld(r.pin.id); assert.strictEqual(saved.length, 3);
    r = await run('turn on the lounge lamp and unblock ps5'); assert.ok(r.pin); assert.strictEqual(h.paused(0), true);
  } finally { store.load().security = undefined; }
});

test('calendar events by name, and notes, without Gemini', async () => {
  const h = home(), ran = [], day = new Date(Date.now() + 3 * 86400000), at = day.toISOString().slice(0, 10) + 'T15:00:00';
  const g = { events: [{ id: 'e1', calendarId: 'c', title: 'Dentist', allDay: false, start: at, end: at.replace('15:', '16:'), writable: true }], shopping: { items: [] }, view: () => ({ signedIn: true, shopping: { items: [] } }) };
  h.voice.google = h.assistant.google = g; h.voice.assistant = h.assistant;
  h.assistant._runTool = async (n, i) => { ran.push([n, i]); return { done: 'Done' }; };
  assert.match((await h.voice.command('when is the dentist', 'x')).reply, /Dentist is on/);
  await h.voice.command('move the dentist to monday at 2pm', 'x');
  assert.strictEqual(ran[0][0], 'update_calendar_event'); assert.strictEqual(ran[0][1].start, '14:00');
  const r = await h.voice.command('cancel the dentist', 'x');
  assert.ok(r.confirm); assert.strictEqual(ran.length, 1);
  await h.voice.confirm(r.confirm.id, true);
  assert.strictEqual(ran[1][0], 'delete_calendar_event');
  await h.voice.command('leave a note that dinner is in the oven', 'x');
  assert.deepStrictEqual(ran[2], ['add_note', { text: 'Dinner is in the oven' }]);
});
