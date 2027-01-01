'use strict';
const test = require('node:test');
const assert = require('node:assert');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/mem-');
const store = require('../core/store'), M = require('../core/memory');
const { Assistant } = require('../core/assistant');
const fresh = () => { const db = store.load(); db.memory = {}; db.household = []; };
const asst = () => new Assistant({ list: () => [], get: () => null, adapters: {} }, { list: () => ({ scenes: [], schedules: [] }), scene: () => null });

test('a name told once is known in the next conversation, and after a restart', async () => {
  fresh(); const a = asst();
  assert.match(a.snapshot(), /Who is talking: not known/);
  await a._runTool('set_speaker', { name: 'Tom' }); // as the live voice does it: nothing of that conversation is kept
  assert.match(a.snapshot(), /Who is talking: Tom \(they said so/);
  store.flush(); store.reload();
  assert.match(asst().snapshot(), /Who is talking: Tom/);
  fresh(); M.said('They said', 'My name is Tom.'); // she only said "nice to meet you"
  assert.strictEqual(M.talking().name, 'Tom');
  M.said('They said', "What's my name?"); assert.strictEqual(M.people().length, 1);
});

test('the one who mostly talks to her, until somebody else says who they are', () => {
  fresh(); M.person({ name: 'tom', me: true }); M.person({ name: 'Mia', who: 'daughter' });
  assert.deepStrictEqual(M.talking(), { name: 'Tom' });
  M.said('They said', 'my name is Mia'); assert.strictEqual(M.talking().name, 'Mia');
  assert.strictEqual(M.talking(Date.now() + 3 * 3600000).name, 'Tom', 'a child who said hello isn\'t taken for them for ever');
  M.said('They said', 'my name is Tia Maria'); assert.strictEqual(M.people().length, 2, 'a name nobody here has: misheard');
});

test('family said in so many words is kept, other talk is not taken for a name', () => {
  fresh();
  M.said('They said', "My daughter's name is Mia, my son is called Leo and my wife Anna is at work");
  assert.deepStrictEqual(M.people().map((p) => [p.name, p.who]), [['Mia', 'daughter'], ['Leo', 'son'], ['Anna', 'wife']]);
  for (const t of ['call me back later', 'my name is not Bert', 'remind my mum Monday', 'my dad is coming over', 'what is my wife called Bert?', "my son's phone is blocked", 'my dog wants food', 'My wife Wants a coffee', "my daughter's name is Pia"]) M.said('They said', t);
  assert.strictEqual(M.people().length, 3, JSON.stringify(M.people()));
  M.person({ name: 'Mia', also: 'Maya' }); assert.strictEqual(M.find('maya').name, 'Mia');
  M.person({ name: 'Steven' }); assert.strictEqual(M.find('Stevan').name, 'Steven'); assert.strictEqual(M.find('Leah'), null);
});

test('after a conversation what matters is kept, once, and ordinary requests ask nothing', async () => {
  fresh(); let asked = 0; const ask = (r) => async (t) => { asked++; ask.text = t; return typeof r === 'string' ? r : '```json\n' + JSON.stringify(r) + '\n```'; };
  M.said('They said', 'turn the lights off'); assert.strictEqual(await M.learn(ask({})), null); assert.strictEqual(asked, 0);
  await new Promise((r) => setTimeout(r, 3));
  const old = M.fact('Leo plays rugby', 'Leo'); M.said('They said', 'Leo plays football now, he loves it, and our dog is Bert');
  await M.learn(ask({ people: [{ name: 'Bert', who: 'dog' }, 7], facts: [{ fact: 'Leo plays football', person: 'Leo', replaces: old.id }, { fact: 'The wifi password is hunter2' }] }));
  assert.deepStrictEqual([asked, M.facts().map((f) => f.fact), M.people().map((p) => p.name)], [1, ['Leo plays football'], ['Bert']]);
  assert.match(ask.text, /They said: Leo plays football/); assert.doesNotMatch(ask.text, /lights off/);
  assert.strictEqual(await M.learn(ask({})), null); assert.strictEqual(asked, 1, 'the same words are not gone over twice');
  await new Promise((r) => setTimeout(r, 3)); M.said('They said', 'I love pizza'); assert.strictEqual(await M.learn(ask('sorry?')), null);
});

test('remember, change and forget; yesterday\'s talk goes, facts stay', async () => {
  fresh(); const a = asst();
  await a._runTool('remember', { person: 'Mia', relation: 'daughter', fact: 'Mia is allergic to nuts' });
  await a._runTool('remember', { person: 'Mia', also_called: 'Maya' });
  await a._runTool('remember', { fact: 'Mia is allergic to nuts', person: 'Mia' });
  assert.match(a.snapshot(), /"name":"Mia","who":"daughter","also_heard_as":\["Maya"\]/);
  assert.strictEqual(M.facts().length, 1);
  await assert.rejects(a._runTool('remember', {}));
  await a._runTool('remember', { fact: 'Mia is allergic to eggs', person: 'Maya', replaces: M.facts()[0].id });
  assert.deepStrictEqual(M.facts().map((f) => [f.fact, f.person]), [['Mia is allergic to eggs', 'Mia']]);
  M.person({ id: M.find('Mia').id, name: 'Pia' }); assert.deepStrictEqual(M.facts().map((f) => [f.fact, f.person]), [['Pia is allergic to eggs', 'Pia']], 'a name put right');
  assert.match((await a._runTool('forget', { memory_id: M.facts()[0].id })).done, /Forgotten/);
  M.said('They said', 'who won the cup'); assert.match(M.talk(), /just now\)\nThey said: who won the cup/);
  store.load().memory.talk[0].at -= 25 * 3600000; assert.strictEqual(M.talk(), '');
});

test('names on the family\'s phones are offered, things are not', () => {
  fresh(); M.person({ name: 'Leo' });
  const names = ["Mia's iPhone", 'Mias iPad', 'Leos Phone', 'Nina\u2019s S24', 'Anna-MacBook', 'Samsung Galaxy S21', 'Kitchen iPad', 'Hub tablet', 'iPhone', 'PS5', ''];
  assert.deepStrictEqual(M.guesses(names.map((name) => ({ name }))), ['Mia', 'Nina', 'Anna']);
  M.change({ not: 'Anna' }); assert.deepStrictEqual(M.view(names.map((name) => ({ name }))).guesses, ['Mia', 'Nina']);
});

const at = (t, f) => { const r = Date.now; Date.now = () => t; try { return f(); } finally { Date.now = r; } }, DAY = 86400000;
test('what was said weeks ago is found again, by what it was about or by the day, also after a restart', async () => {
  fresh(); M.change({ forgetTalk: true }); const now = new Date(2027, 0, 20, 18, 0).getTime(), talk = (d, ...l) => l.forEach((x, i) => at(now - d * DAY + i * 20000, () => M.said(i % 2 ? 'You said' : 'They said', x)));
  talk(23, 'The boat engine keeps stalling when it is cold', 'That is often the choke or old fuel. Try fresh petrol first.'); talk(9, 'What should I cook tonight?', 'How about a mushroom risotto?', 'Ooh yes, how do I make it?', 'Fry the onion, then the rice.'); talk(1, 'lights off', 'Done.'); talk(1, 'My login password is hunter2', 'I will not keep that.');
  let r = M.recall('boats engine', null, now); assert.strictEqual(r.said.length, 1); assert.match(r.said[0].when, /^Monday,? 28 December \(3 weeks ago\)/); assert.ok(r.said[0].said.some((x) => /You said: That is often the choke/.test(x)), 'with the answer she gave');
  r = M.recall('that risotto recipe you gave me', null, now); assert.match(JSON.stringify(r), /Fry the onion/); assert.doesNotMatch(JSON.stringify(r), /boat/);
  r = M.recall('', '2027-01-19', now); assert.match(JSON.stringify(r), /lights off/); assert.doesNotMatch(JSON.stringify(r), /hunter2/, 'a password is never written down');
  r = M.recall('the trampoline', null, now); assert.match(r.nothing, /Nothing about that\. The oldest .* 28 December/); assert.match(M.recall('boat', '2027-01-19', now).nothing || JSON.stringify(M.recall('boat', '2027-01-19', now)), /lights off|on that day/);
  M.writeBook(); const fs = require('fs'), file = process.env.HUB_DATA_DIR + '/nova-talk.json'; assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).length, 9);
  const again = require('child_process').execFileSync(process.execPath, ['-e', 'console.log(JSON.stringify(require("./core/memory").recall("boat")))'], { cwd: require('path').join(__dirname, '..'), env: process.env }).toString(); assert.match(again, /choke/, 'another start of the hub');
  const a = asst(); assert.match(JSON.stringify(await a._runTool('recall', { about: 'boat engine' })), /stalling/); assert.ok(a._tools().some((t) => t.name === 'recall')); assert.match(M.view().since, /28 December/);
  M.change({ forgetTalk: true }); assert.ok(M.recall('boat', null, now).nothing); assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).length, 0, 'gone from the tablet too');
});

test('what was talked about is noted and in front of her for weeks; the same fact in other words is one fact', async () => {
  fresh(); M.change({ forgetTalk: true }); let asked = 0; const ask = async () => { asked++; return JSON.stringify({ people: [], facts: [], talked: 'The deck is half done, they wait for more timber' }); };
  M.said('They said', 'The timber for the deck still has not come from the shop'); M.said('They said', 'So the deck will have to wait for another week or so'); await M.learn(ask); assert.strictEqual(asked, 1, 'a talk, without a word about themselves');
  assert.match(M.known(), /lately:\n- .*\(today\): The deck is half done/); assert.match(JSON.stringify(M.recall('deck timber')), /half done/);
  await new Promise((r) => setTimeout(r, 3)); M.said('They said', 'turn the lounge lights off and the heat pump down'); assert.strictEqual(await M.learn(ask), null); assert.strictEqual(asked, 1);
  M.fact('Mia loves riding horses', 'Mia'); M.fact('Mia really loves horse riding', 'Mia'); assert.strictEqual(M.facts().length, 1); M.fact('Mia does not love riding horses', 'Mia'); M.fact('Leo starts school on 3 February', 'Leo'); M.fact('Leo starts school on 4 February', 'Leo'); assert.strictEqual(M.facts().length, 4);
  for (let i = 0; i < 160; i++) M.fact('Shelf number ' + i + ' holds paint tin ' + i); assert.match(M.known(), /older ones: call recall/); assert.match(JSON.stringify(M.recall('horses')), /horse/, 'an old one is still found');
});

test('effects go by name, and a list that several lights have is said once', async () => {
  fresh(); const fx = [{ id: 'hub:aurora', name: 'Aurora' }, { id: 'hub:fire-storm', name: 'Fire & storm' }], d = ['a', 'b'].map((id) => ({ id, name: 'Strip ' + id, kind: 'light', adapter: 'x', caps: ['effect'], state: { effects: fx }, info: {} })), did = [];
  const a = new Assistant({ list: () => d, get: (id) => d.find((x) => x.id === id), adapters: { x: {} }, action: async (id, act, v) => { did.push([id, act, v]); } }, { list: () => ({ scenes: [], schedules: [] }), scene: () => null });
  const s = a.snapshot(); assert.match(s, /"effects":\["Aurora","Fire & storm"\]/); assert.match(s, /"effects":"the same ones as Strip a"/); assert.doesNotMatch(s, /hub:aurora/);
  for (const v of ['aurora', 'Fire and storm', 'the aurora effect', 'hub:aurora', 'fire']) await a._runTool('control_device', { device_id: 'a', action: 'effect', value: v }); assert.deepStrictEqual(did.map((x) => x[2]), ['hub:aurora', 'hub:fire-storm', 'hub:aurora', 'hub:aurora', 'hub:fire-storm']);
});
