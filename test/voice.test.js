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
    // Only what was asked for: a question about a phone doesn't block it, a "yes" to "shall I block it?" does.
    const tool = (said, input, before) => h.assistant._execute({ id: 'b', name: 'block_wifi_device', input: Object.assign({ wifi_mac: 'm1' }, input) }, { done: [], touched: [], said, messages: [{ role: 'assistant', content: [{ type: 'text', text: before || '' }] }, { role: 'user', content: said }] });
    for (const [said, input, before, want] of [['is the ps five online', { blocked: true }, '', false], ['where is it', {}, '', false], ['yes', { blocked: true }, 'Shall I block the PS5?', true]]) { const o = await tool(said, input, before); assert.deepStrictEqual([!o.is_error, h.paused(0)], [want, want], said); }
    await h.assistant._runTool('block_wifi_device', { wifi_mac: 'm1', blocked: false }, true);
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
  await h.voice.command('dyson speed 7', 'x');
  assert.deepStrictEqual(h.calls.pop(), ['dy', 'fan', { speed: 7 }]);
  assert.strictEqual((await h.voice.command('open the cameras', 'x')).page, 'cameras'); for (const s of ['open cam feed', 'Open the camfeed app', 'show me the camera feed']) assert.strictEqual((await h.voice.command(s, 'x')).page, 'recordings', s);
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

const { Reminders } = require('../core/reminders'), { answer } = require('../core/answers'), { parse } = require('../core/intents');

test('a question never switches anything', () => {
  const ctx = home().voice.context();
  for (const q of ['am i free on friday', 'when is my next appointment', 'what day is the lounge lamp on', 'is the lounge lamp on', 'how do i turn off the lounge lamp', 'why is the shelf light red', 'did you turn off the lounge lamp', 'what is on tomorrow', 'are the kids online', 'should i turn the lights off']) {
    assert.ok(!/^(power|colour|brightness|device|scene|client|internet|later|several|schedule|volume|climate)$/.test(parse(q, ctx).intent), q + ' -> ' + parse(q, ctx).intent);
  }
  for (const q of ['can you turn off the lounge lamp', 'could you turn the lounge lamp off please']) assert.strictEqual(parse(q, ctx).intent, 'power', q);
});

test('reminders and alarms: set, list, repeat, late ones, cancel', () => {
  let saved = 0; const db = {}, R = new Reminders({ load: () => db, save: () => { saved++; } }), due = [], at = (d, h, m) => new Date(2026, 11, d, h, m || 0); // the 22nd is a Tuesday
  R.on('due', (r) => due.push(r));
  R.add({ text: 'ring the bank', time: '09:00', date: '2026-12-23' }, at(22, 20));
  R.add({ text: 'bins', time: '19:00', days: [2] }, at(22, 20));
  const a = R.add({ alarm: true, time: '06:30' }, at(22, 20));
  assert.strictEqual(a.when, 'tomorrow at 6:30 am');
  assert.strictEqual(new Date(db.reminders[1].at).getDate(), 29, 'next Tuesday, as 7 has gone');
  R.tick(at(23, 6, 30)); assert.deepStrictEqual(due.map((x) => x.alarm), [true]); assert.strictEqual(db.reminders.length, 2);
  R.tick(at(23, 11)); assert.ok(due[1].late, 'the hub was off: said late, not lost');
  R.tick(at(29, 19)); assert.strictEqual(due[2].text, 'bins'); assert.strictEqual(new Date(db.reminders[0].at).getDate(), 5);
  R.tick(new Date(2027, 0, 5, 21)); assert.strictEqual(due.length, 3, 'a repeating one two hours late is let go');
  assert.throws(() => R.add({ text: 'x', time: '09:00', date: '2026-12-01' }, at(22, 20)), /already gone/);
  R.add({ text: 'a', seconds: 60 }); assert.throws(() => R.remove({}), /Which one/);
  assert.strictEqual(R.remove({ text: 'bins' }).length, 1); assert.ok(saved > 5);
});

test('Nova: alarms, undo, "it", repeat, good night, extra time, briefing, cameras, announcements', async () => {
  const h = home(), v = h.voice, db = {};
  h.devs.cam = { id: 'cam', name: 'Front door', kind: 'camera', adapter: 'x', caps: [], state: {}, online: true };
  v.assistant = h.assistant; v.reminders = h.assistant.reminders = new Reminders({ load: () => db, save: () => {} });
  v.automation.capture = (ids) => ids.map((id) => ({ deviceId: id, action: 'power', value: h.devs[id].state.on }));
  const told = []; h.assistant.hub = { announce: (t) => told.push(t), volume: async (o) => 40 + (o.change || 0) };
  const say = async (t) => v.command(t, 'x');
  assert.match((await say('wake me up at 6:30')).reply, /Alarm set .*6:30 am/);
  assert.match((await say('remind me to put the bins out every tuesday at 7pm')).reply, /every Tuesday at 7 pm: put the bins out/);
  assert.match((await say('what are my reminders')).reply, /Put the bins out every Tuesday/);
  for (const [q, t] of [['set an alarm for 6:30 on weekdays', '06:30'], ['wake me up at 6 every weekday', '06:00'], ['set an alarm for 5 tomorrow', '05:00'], ['wake me at 5 pm', '17:00'], ['set an alarm for 7 tonight', '19:00']]) assert.strictEqual(parse(q, {}).input.time, t, q);
  assert.match((await say('cancel my alarm')).reply, /Alarm cancelled/); assert.strictEqual(db.reminders.length, 1);
  assert.match((await say('remind me to call mum')).reply, /When should I/);
  await say('turn on the lounge lamp'); await say('turn it off'); assert.strictEqual(h.devs.a.state.on, false);
  await say('undo that'); assert.strictEqual(h.devs.a.state.on, true);
  let r = await say('good night'); assert.match(r.reply, /Good night! Shall I turn off/); r = await v.confirm(r.confirm.id, true); assert.strictEqual(h.devs.a.state.on, false);
  await say('what is 12 times 9'); assert.strictEqual((await say('say that again')).reply, 'It\'s 108.');
  assert.strictEqual((await say('who\'s at the door')).camera, 'cam'); assert.strictEqual((await say('show me the front door')).page, 'cameras');
  await say('tell everyone dinner is ready'); assert.deepStrictEqual(told, ['Dinner is ready']);
  assert.match((await say('turn your volume up')).reply, /60 percent/);
  assert.match((await say('good morning')).reply, /^Good (morning|afternoon|evening)!/);
  h.devs.a.state.on = true; assert.strictEqual((await say('is anything still on')).reply, 'Lounge lamp and Dyson are on.');
  // Extra time: on now, off again by itself
  h.devs.kids.state.on = false;
  await say('give the kids another 30 minutes'); const t = h.timers.pop();
  assert.strictEqual(h.devs.kids.state.on, true); assert.deepStrictEqual([t.seconds, t.spec.steps[0].value], [1800, false]);
  // Undo never lets anyone back online
  await say('block ps5'); await say('undo that'); assert.strictEqual(h.paused(0), true);
  // An alarm is ringing: "stop" is for that
  let hushed = 0; v.on('silence', () => hushed++); v.ringing = true; await say('stop'); assert.strictEqual(hushed, 1);
});

test('small answers without the internet', () => {
  const w = { data: { temp: 12, feelsLike: 9, humidity: 70, wind: 30, gust: 45, rainRate: 0, forecast: { high: 17, low: 8, text: 'Cloudy', rainChance: 70, days: [{ name: 'Tue', high: 17, low: 8 }, { name: 'Wed', high: 22, low: 11, icon: 'rain' }] } } }, o = { weather: w, now: new Date(2026, 11, 22, 10) };
  for (const [q, a] of [['what\'s 15% of 80', 'It\'s 12.'], ['twelve times nine', 'It\'s 108.'], ['2 plus 3 times 4', 'It\'s 14.'], ['10 divided by 0', 'You can\'t divide by zero.'], ['convert 5 miles to km', '8.05 kilometres.'], ['how many grams in a pound', '453.6 grams.'], ['180 celsius to fahrenheit', '356 degrees Fahrenheit.'], ['how many sleeps until christmas', '3 days.'], ['thanks nova', 'You\'re welcome!']]) assert.strictEqual(answer(q, o), a, q);
  assert.match(answer('will it rain today', o), /70 percent/); assert.match(answer('do i need a jacket', o), /Yes/); assert.match(answer('is it windy', o), /30 kilometres.*45/);
  assert.match(answer('how hot will it get tomorrow', o), /22/); assert.match(answer('will it rain tomorrow', o), /rain tomorrow/);
  for (const q of ['turn on the lights', 'who won the rugby', 'what\'s the weather in auckland', 'heat pump to 22', 'remind me about the rain jacket at 5', 'how do i cook rice', 'add a raincoat to the list']) assert.strictEqual(answer(q, o), null, q);
});

test('nicknames nobody had to set up: by room, make and kind; and the heat pump in ordinary words', () => {
  const L = (id, name, room, brand) => ({ id, name, room, brand, kind: 'light', caps: ['onoff', 'brightness', 'color'], state: { on: true }, info: {} });
  const mk = (n1, n2, r1, r2) => ({ now: new Date(2026, 11, 22, 10), rooms: [r1, r2, 'Study'], devices: [
    L('ln', n1, r1, 'Nanoleaf'), L('bn', n2, r2, 'Nanoleaf'), L('ls', 'Tapo L930 strip', r1, 'TP-Link Tapo'), L('bs', 'Smart Light Strip', r2, 'TP-Link Tapo'),
    { id: 'hp', name: 'Sensibo', room: r1, brand: 'Sensibo', kind: 'climate', caps: ['onoff', 'climate'], state: { on: false, targetTemperature: 20 }, info: {} },
    { id: 'tv', name: 'Samsung QN85', room: r1, brand: 'Samsung TV', kind: 'tv', caps: ['onoff'], state: {}, info: {} }, { id: 'mon', name: 'Odyssey OLED G8', room: 'Study', brand: 'Samsung TV', kind: 'tv', caps: ['onoff'], state: {}, info: {} }] });
  const who = (r) => r.targets ? r.targets.join() : (r.steps || []).map((x) => x.id).join() || r.id;
  for (const ctx of [mk('Shapes', 'Nanoleaf Lines', 'Lounge', 'Master bedroom'), mk('Nanoleaf Shapes 3A2F', 'Light Panels 52', 'Living room', 'Bedroom'), mk('Shapes', 'Nanoleaf', 'Front lounge', 'Bedroom')]) {
    for (const [q, id] of [['turn off the lounge nanoleaf', 'ln'], ['nanoleaf lounge off', 'ln'], ['turn on the bedroom nanoleaf', 'bn'], ['nanoleaf in the bedroom off', 'bn'], ['bedroom strip on', 'bs'], ['lounge led strip off', 'ls'], ['turn off the tv', 'tv'], ['turn off the monitor', 'mon'], ['lounge nanoleaf red at 10%', 'ln']]) assert.strictEqual(who(parse(q, ctx)), id, q + ' in ' + ctx.rooms[0]);
    assert.notStrictEqual(who(parse('turn off the study nanoleaf', ctx)), 'bn', 'never the one in another room');
    for (const [q, t] of [['set the heat pump to 22 degrees', 22], ['heat pump 23', 23], ['turn the heat pump on at 22', 22], ['turn the heat pump down to 19', 19], ['set the temperature to 20', 20], ['make it 21 degrees in here', 21], ['cool the lounge to 18', 18], ['air con to 24', 24]]) { const r = parse(q, ctx); assert.deepStrictEqual([r.intent, r.id, r.change.targetTemperature], ['climate', 'hp', t], q); }
    assert.strictEqual(parse('turn on the heat pump', ctx).change.on, true);
    assert.deepStrictEqual(parse('turn off the heat pump', ctx).steps, [{ id: 'hp', action: 'power', value: false }]);
    assert.strictEqual(parse('turn on the heat pump at 6am', ctx).at, '06:00');
    assert.strictEqual(parse('what is the heat pump set to', ctx).intent, 'status_device');
  }
});

test('an event late in the evening ends the next day', async () => {
  const g = new Google(8099), sent = [];
  g.calendarList = [{ id: 'me', name: 'Me', primary: true, writable: true }];
  g.call = async (m, p, body) => { sent.push(body); return { id: 'x' }; };
  g.loadEvents = async () => {};
  await g.addEvent({ title: 'Fireworks', date: '2026-12-31', start: '23:30' });
  await g.addEvent({ title: 'Party', date: '2026-12-31', start: '20:00', end: '01:00' });
  await g.addEvent({ title: 'Lunch', date: '2026-12-31', start: '12:00' });
  assert.deepStrictEqual(sent.map((b) => b.end.dateTime), ['2027-01-01T00:30:00', '2027-01-01T01:00:00', '2026-12-31T13:00:00']);
});

test('"set a timer to block the kids in 20 minutes" blocks them then; "lock" is "block"; and asking twice plans it once', async () => {
  const later = async (t) => { const h = home(); h.devs.kids.name = 'Kids Devices'; h.voice.sure = null; const r = await h.voice.command(t, 'x'); if (r.confirm) await h.voice.command('yes', 'x'); return h.timers.map((x) => [x.seconds, x.spec.steps]); };
  const want = [[1200, [{ deviceId: 'kids', action: 'power', value: false }]]];
  for (const t of ['block the kids devices in 20 minutes', 'lock the kids devices in 20 minutes', 'set a lock on the kids devices in 20 minutes', 'set a block on the kids devices in 20 minutes', 'set a timer to block the kids devices in 20 minutes', 'set a 20 minute timer to block the kids devices', 'set a timer for 20 minutes to lock the kids devices']) assert.deepStrictEqual(await later(t), want, t);
  const parse = require('../core/intents').parse, ctx = { devices: Object.values(home().devs) }; assert.strictEqual(parse('set a timer for 20 minutes', ctx).intent, 'timer_set'); assert.strictEqual(parse('set a pasta timer for 5 minutes', ctx).intent, 'timer_set');
  { const h = home(); await h.assistant._runTool('set_timer', { seconds: 1200, label: 'Block kids' }); assert.deepStrictEqual(h.timers.map((x) => [x.seconds, x.spec.steps]), want, 'a timer called that'); }
  for (const args of [{ device_id: 'kids', action: 'power', value: true }, { device_id: 'kids', value: true }, { device_id: 'kids', blocked: true }, { device_id: 'kids', action: 'power' }, { device_id: 'kids', action: 'power', value: 'off' }, { device_id: 'Kids', blocked: true }, { wifi_mac: 'kids', blocked: true }, { device_id: 'kids', action: 'pause' }]) {
    const h = home(); h.assistant.timers.list = () => h.timers; const put = () => h.assistant._runTool('do_later', Object.assign({ seconds: 1200, label: 'Block kids' }, args));
    await put(); await put(); assert.deepStrictEqual(h.timers.map((x) => [x.seconds, x.spec.steps]), want, JSON.stringify(args)); assert.strictEqual(h.timers[0].spec.said, 'The internet is off for Kids.');
  }
});

test('when a planned block is due, the internet does go off: tried again when it fails or didn\'t take', async () => {
  const P = require('../core/planned'), t = (value) => ({ label: 'Block kids', action: { steps: [{ deviceId: 'kids', action: 'power', value }] } });
  for (const value of [false, null, undefined, 'off']) { const h = home(); assert.strictEqual(await P.run(h.assistant.registry, t(value), [1, 1]), 0); assert.deepStrictEqual([h.devs.kids.state.on, h.calls.length], [false, 1]); }
  for (const how of ['fails', 'stuck']) {
    const h = home(), reg = h.assistant.registry, act = reg.action; let n = 0; reg.action = async (...a) => { if (++n < 3) { if (how === 'fails') throw new Error('no answer'); return; } return act(...a); };
    assert.strictEqual(await P.run(reg, t(false), [1, 1]), 0); assert.deepStrictEqual([h.devs.kids.state.on, n], [false, 3], how);
  }
  const h = home(); h.assistant.registry.action = async () => { throw new Error('no answer'); }; assert.strictEqual(await P.run(h.assistant.registry, t(false), [1, 1]), 1, 'and it says so when it really can\'t');
  const reg = home().assistant.registry; assert.deepStrictEqual(P.meant(reg, 'Block kids').steps, [{ deviceId: 'kids', action: 'power', value: false }]); for (const l of ['pasta', 'kids bath', 'unblock kids', 'Block party', '']) assert.strictEqual(P.meant(reg, l), null, l);
});

test('"block" is off, whatever else came along with it, and needs no PIN; only "unblock" asks for it', async () => {
  const had = store.load().security; security.setPin('4321');
  try {
    const later = (h, a) => h.assistant._runTool('do_later', Object.assign({ seconds: 1200 }, a)), h = home();
    await later(h, { label: 'Block kids devices', device_id: 'kids', action: 'power', value: true }); await later(h, { label: 'Block Sams phone', wifi_mac: 'm2' });
    assert.deepStrictEqual(h.timers.map((t) => t.spec.steps[0].value), [false, { mac: 'm2', paused: true }]);
    await assert.rejects(later(h, { label: 'Unblock kids', device_id: 'kids', blocked: false }), /PIN/); await assert.rejects(later(h, { label: 'Kids internet back on', device_id: 'kids', value: true }), /PIN/);
    // One that was planned the wrong way round before.
    const P = require('../core/planned'); await P.run(h.assistant.registry, { label: 'Block kids devices', action: { steps: [{ deviceId: 'kids', action: 'power', value: true }] } }, [1]); assert.strictEqual(h.devs.kids.state.on, false);
    assert.deepStrictEqual(['block kids', 'set a lock the kids devices in 20 minutes', 'Kids devices off', 'turn the kids internet off', 'unblock kids', 'kids internet back on', 'kids bath', 'pasta'].map(P.wants), ['off', 'off', 'off', 'off', 'on', 'on', null, null]);
  } finally { store.load().security = had; }
});

test('nicknames saved before their page went out of Settings keep working, also after Nova\'s other settings are saved', async () => {
  const h = home(), v = store.load().voice; v.aliases = [{ name: 'big light', target: 'device:a' }];
  try {
    await h.voice.command('turn on the big light', 'x'); assert.deepStrictEqual(h.calls, [['a', 'power', true]]);
    h.voice.configure({ name: 'Nova', enabled: true, speak: true, wakeScreen: true }); assert.deepStrictEqual(store.load().voice.aliases, [{ name: 'big light', target: 'device:a' }]);
    await h.voice.command('turn off the big light', 'x'); assert.deepStrictEqual(h.calls[1], ['a', 'power', false]);
  } finally { v.aliases = []; }
});
