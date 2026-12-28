'use strict';
// What Nova knows: the people in the home, what they have told her, and what was said lately. All of it is kept in the hub's own file on the tablet, so a restart or an
// update doesn't wipe it, and all of it is in front of her in every conversation, spoken or typed.
//   people: { id, name, who ("daughter"), also: other names it is called or misheard as, me: the one who mostly talks to her }
//   facts:  db.household { id, fact, person }
//   talk:   the last day of conversation with her, nothing else that is said in the room
const store = require('./store');

const DAY = 86400000, TALK_MS = DAY, TALK_LINES = 60, TALK_CHARS = 6000, MOST_FACTS = 300, MOST_PEOPLE = 40;
const clean = (t, n) => String(t == null ? '' : t).replace(/[<>\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const low = (t) => String(t || '').toLowerCase().replace(/\u2019/g, "'").trim();
const title = (t) => clean(t, 40).replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
let n = 0;
const newId = (l) => l + Date.now().toString(36) + (n++).toString(36);

function mem() { const db = store.load(), m = db.memory = db.memory || {}; m.people = m.people || []; m.talk = m.talk || []; return m; }
function facts() { const db = store.load(); return db.household = db.household || []; }
const people = () => mem().people;

// One letter off is the same name written another way (Steven, Stevan): speech-to-text spells names as it likes.
function near(a, b) {
  if (a === b) return true; if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0, x = a.length - 1, y = b.length - 1; while (i < a.length && a[i] === b[i]) i++; while (x >= i && y >= i && a[x] === b[y]) { x--; y--; }
  return x - i < 1 && y - i < 1;
}
function find(name) {
  const w = low(name); if (!w) return null; const all = people(), names = (p) => [p.name].concat(p.also || []).map(low);
  return all.find((p) => p.id === name) || all.find((p) => names(p).includes(w)) || all.find((p) => names(p).some((x) => near(x, w))) || null;
}
// Somebody in the home, new or known. Only what is given is changed.
function person(o) {
  const name = title(o.name); let p = (o.id && people().find((x) => x.id === o.id)) || find(name);
  if (!p) { if (!name || !/[a-z\u00c0-\uffff]/i.test(name) || people().length >= MOST_PEOPLE) return null; p = { id: newId('p'), name, at: Date.now() }; people().push(p); }
  const was = p.name; if (o.id && name) p.name = name;
  if (p.name !== was) { // put right: what was kept under the wrong name goes along
    const re = new RegExp('(^|[^a-z0-9])' + was.replace(/[^\p{L}\p{N} ]/gu, '\\$&') + '(?![a-z0-9])', 'gi');
    for (const x of facts()) if (low(x.person) === low(was)) { x.person = p.name; x.fact = x.fact.replace(re, (m, a) => a + p.name); }
    const s = mem().speaker; if (s && low(s.name) === low(was)) s.name = p.name;
  }
  if (o.who != null) { const w = clean(o.who, 60); if (w || o.id) p.who = w; }
  if (o.also) p.also = Array.from(new Set((o.id ? [] : p.also || []).concat([].concat(o.also).map((x) => clean(x, 30)).filter((x) => x && low(x) !== low(p.name))))).slice(0, 12);
  if (o.me != null) { if (o.me) people().forEach((x) => { delete x.me; }); if (o.me) p.me = true; else delete p.me; }
  store.save(); return p;
}
const words = (t) => low(t).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean).join(' ');
function fact(text, who, replaces) {
  const f = clean(text, 300), h = facts(); if (!f) return null;
  if (replaces) { const i = h.findIndex((x) => x.id === replaces); if (i >= 0) h.splice(i, 1); }
  const p = who ? find(who) : null, name = p ? p.name : clean(who, 40) || null, old = h.find((x) => words(x.fact) === words(f) && (!name || !x.person || low(x.person) === low(name)));
  if (old) return old;
  const x = { id: newId('m'), fact: f, person: name, at: Date.now() }; h.push(x); if (h.length > MOST_FACTS) h.shift(); store.save(); return x;
}
function drop(id) {
  for (const l of [facts(), people()]) { const i = l.findIndex((x) => x.id === id); if (i >= 0) { const [x] = l.splice(i, 1), m = mem(); if (m.speaker && l === m.people && low(m.speaker.name) === low(x.name)) delete m.speaker; store.save(); return true; } }
  return false;
}

// ---- Who is talking ----
// She can't tell voices apart: it's what somebody said last, else the one who mostly talks to her.
function speaker(name) { const p = person({ name }); if (!p) return null; mem().speaker = { name: p.name, at: Date.now() }; store.save(); return p; }
function talking(now) {
  const m = mem(), s = m.speaker, me = m.people.find((p) => p.me), t = (now || Date.now()) - (s ? s.at : 0);
  if (s && (!me || t < 2 * 3600000)) return { name: s.name, said: t < 2 * 3600000 ? Math.max(1, Math.round(t / 60000)) + ' min ago' : new Date(s.at).toDateString() };
  return me ? { name: me.name } : null;
}

// ---- What was said ----
function said(who, text) {
  const t = clean(text, 400); if (!t) return;
  const m = mem(); m.talk.push({ who, text: t, at: Date.now() }); m.talk = m.talk.filter((x) => Date.now() - x.at < TALK_MS).slice(-TALK_LINES); store.save();
  if (who === 'They said') plainly(t);
}
function talk() {
  const l = mem().talk.filter((x) => Date.now() - x.at < TALK_MS), out = []; let left = TALK_CHARS, last = null;
  for (let i = l.length - 1; i >= 0 && left > 0; i--) { // the newest first, as much as fits
    if (last && last - l[i].at > 10 * 60000) out.unshift('(' + ago(last) + ')');
    last = l[i].at; out.unshift(l[i].who + ': ' + l[i].text); left -= l[i].text.length + 12;
  }
  if (last) out.unshift('(' + ago(last) + ')');
  return out.join('\n');
}
function ago(at) { const m = Math.round((Date.now() - at) / 60000); return m < 2 ? 'just now' : m < 60 ? m + ' minutes ago' : Math.round(m / 60) + (m < 90 ? ' hour ago' : ' hours ago'); }

// Said in so many words: kept at once, whatever she makes of it herself.
const KIN = 'wife|husband|partner|fianc[eé]e?|girlfriend|boyfriend|son|daughter|baby|mum|mom|mother|dad|father|brother|sister|nana|nan|grandma|grandmother|poppa|grandad|granddad|grandfather|aunty|auntie|aunt|uncle|cousin|nephew|niece|stepson|stepdaughter|flatmate|dog|puppy|cat|kitten|bird|rabbit|horse';
const NAME = "([a-z\\u00c0-\\u024f][a-z\\u00c0-\\u024f'-]{1,20})", NOT = /^(?:not?|what|who|whose|where|when|why|how|the|a|an|in|on|at|to|is|isn't|my|your|our|his|her|it|very|so|really|here|there|home|out|away|sick|asleep|going|coming|being|having|getting|also|still|now|just|called|named|actually|spelt|spelled|like|and|or|but|with|gonna|trying|watching|playing|sleeping|working|doing|always|never|too|turning|nova|gemini|back|later|tomorrow|tonight|today|if|please|mon|tues|wednes|thurs|fri|satur|sun|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|june|july|august|september|october|november|december|that|this|some|one|and|has|had|have|was|will|would|can|could|should|wants?|needs?|likes?|loves?|says?|said)$/i;
function plainly(text) {
  const t = String(text).replace(/\u2019/g, "'"), ok = (w) => w && !NOT.test(w) && !/ing$/i.test(w), bare = (w) => String(w || '').replace(/'s?$/i, '');
  if (/\?\s*$/.test(t)) return;
  const q = /\b(?:what|who|whose|do you (?:know|remember))\b[^.!?]{0,20}\bmy\b/i;
  let m = new RegExp("\\b(?:my name(?:'s| is)(?: actually| really)?|(?:please |you can |just )call me) " + NAME, 'i').exec(t);
  // (A name nobody here has, once she knows who's who, is more likely misheard: then it's hers to sort out.)
  if (m && ok(bare(m[1])) && !q.test(t) && (find(bare(m[1])) || !people().some((p) => p.me))) speaker(bare(m[1]));
  const re = new RegExp('\\b(?:my|our) (?:(?:oldest|eldest|youngest|middle|older|little|big|other|second|first|beautiful|lovely) )?(' + KIN + ")(?:(?:'s|s)? name(?:'s| is)| is (?:called|named)|'s called|,? (?=[A-Z])) ?" + NAME, 'gi');
  while (!q.test(t) && (m = re.exec(t))) {
    const w = bare(m[2]), kin = low(m[1]), known = find(w);
    if (!ok(w) || !(/name|call/i.test(m[0]) || /^[A-Z]/.test(w))) continue;
    if (known ? !known.who : !people().some((p) => p.who === kin)) person({ name: w, who: kin });
  }
}

// ---- After a conversation: what in it is worth knowing next month? ----
// Asked of Gemini once it's quiet, and only when somebody said something about themselves: an ordinary "lights off" costs nothing.
const ABOUT = /\b(?:name'?s?|birthday|born|years? old|turn(?:s|ing) \d+|remember|don'?t forget|call(?:ed)? me|i'?m (?!not sure|sorry|asking|talking)|i am|we'?re|i (?:really |don'?t )?(?:like|love|hate|prefer|need|work|live|play|eat|drink)|(?:likes|loves|hates|prefers) |favou?rite|allergic|school|kindy|work|job|wife|husband|partner|kids?|children|sons?|daughters?|mum|dad|brother|sister|dog|cat|family|always|never|usually|every (?:day|week|night|morning|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;
let timer = null, busy = false;
function learnSoon(ask, ms) { clearTimeout(timer); timer = setTimeout(() => learn(ask).catch((e) => console.warn('[nova] could not go over what was said: ' + e.message)), ms == null ? 20000 : ms); if (timer.unref) timer.unref(); }
async function learn(ask) {
  const m = mem(), from = m.upTo || 0, fresh = m.talk.filter((x) => x.at > from);
  if (busy || !fresh.length) return null;
  const upTo = fresh[fresh.length - 1].at;
  if (!fresh.some((x) => x.who === 'They said' && ABOUT.test(x.text))) { m.upTo = upTo; return null; }
  busy = true;
  try {
    const out = String(await ask('You keep the memory of a home assistant. Below is what it knows and a conversation somebody at home just had with it. Write down only what will still matter in a month and that THEY said about themselves, their family, pets, home, likes, routines, work or important dates. ' +
      'Never: commands, questions, timers, the weather, anything the assistant said by itself, guesses, passwords, PINs, card numbers, or talk that sounds like a TV or other people. Nothing that is known already. ' +
      'The words come from speech recognition, which mangles names: a name that sounds like one of the known people IS that person. When they correct a name, give the right one, with the wrong one under "also". ' +
      'When something known has changed, give the new fact and the id of the old one under "replaces".\n\nKNOWN\n' + known() + '\n\nCONVERSATION\n' + fresh.map((x) => x.who + ': ' + x.text).join('\n') +
      '\n\nAnswer with JSON only: {"people":[{"name":"","who":"what they are to the family, such as daughter","also":[]}],"facts":[{"fact":"one short sentence","person":"name or empty","replaces":""}]}. Empty lists when there is nothing, which is usual.'));
    let j = null; try { j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch (e) { /* not an answer */ }
    m.upTo = upTo; store.save(); if (!j) return null;
    const got = { people: 0, facts: 0 }, list = (l) => (Array.isArray(l) ? l.filter((x) => x && typeof x === 'object').slice(0, 10) : []);
    for (const p of list(j.people)) if (typeof p.name === 'string' && person({ name: p.name, who: p.who || null, also: Array.isArray(p.also) ? p.also : null })) got.people++;
    for (const f of list(j.facts)) if (typeof f.fact === 'string' && !SECRET.test(f.fact) && fact(f.fact, f.person, f.replaces)) got.facts++;
    return got;
  } finally { busy = false; }
}
const SECRET = /\b(?:password|passcode|pin (?:code|number|is)|cvv|card number)\b|\b\d{13,19}\b/i;

// ---- What she gets to see ----
function known() {
  const l = [], t = talking();
  for (const p of people()) l.push(JSON.stringify({ id: p.id, name: p.name, who: p.who || undefined, also_heard_as: (p.also || []).length ? p.also : undefined, mostly_talks_to_you: p.me || undefined }));
  if (!l.length) l.push('(nobody yet)');
  l.unshift('People in this family:'); l.push('Other things you know (household memory):');
  const h = facts(); if (!h.length) l.push('(nothing yet)');
  for (const x of h) l.push(JSON.stringify({ id: x.id, fact: x.fact, person: x.person || undefined }));
  l.push(!t ? 'Who is talking: not known' : t.said ? 'Who is talking: ' + t.name + ' (they said so ' + t.said + ')' : 'Who is talking: most likely ' + t.name);
  return l.join('\n');
}

// Names on the family's own phones and tablets ("Mia's iPhone"), for the settings page to ask who that is.
const THING = /^(?:the|my|our|home|house|family|kids?|guest|living|lounge|kitchen|bed|bath|garage|office|master|front|back|samsung|galaxy|google|apple|android|amazon|echo|oppo|pixel|huawei|xiaomi|nokia|motorola|sony|nintendo|xbox|playstation|smart|work|old|new|spare|hub|wall|unknown|phone|iphone|ipad|tablet|laptop|desktop|mac|macbook|imac|watch|sonos|arlo|tapo|dyson|spa|school|mum|mom|dad)$/i;
function guesses(clients) {
  const out = [], no = (mem().not || []);
  for (const c of clients || []) {
    const own = /^([a-z\u00c0-\u024f]{3,15})(['\u2019]s)\s/i.exec(String((c && c.name) || '').trim()); // "Mia's S24"
    const m = own || /^([a-z\u00c0-\u024f]{3,15})(['\u2019]s|['\u2019]|s)?[\s_-]+.*\b(?:i?phone|i?pad|tablet|laptop|mac|macbook|watch|switch|mobile|computer|pc|find|galaxy|kindle)/i.exec(String((c && c.name) || '').trim()); if (!m) continue;
    const w = title(m[2] ? m[1] : m[1].replace(/([^s])s$/i, '$1')); if (THING.test(w) || THING.test(m[1]) || find(w) || no.includes(low(w)) || out.includes(w)) continue; out.push(w);
  }
  return out.slice(0, 8);
}
function view(clients) { const m = mem(); return { people: m.people, facts: facts().slice().reverse(), guesses: guesses(clients), talk: m.talk.filter((x) => Date.now() - x.at < TALK_MS).length }; }
function change(b) {
  if (b.drop) return drop(String(b.drop));
  if (b.not) { const m = mem(); m.not = (m.not || []).concat(low(b.not)).slice(-60); store.save(); return true; }
  if (b.forgetTalk) { const m = mem(); m.talk = []; delete m.speaker; store.save(); return true; }
  if (b.fact) return !!fact(b.fact, b.person, b.replaces);
  if (b.person && typeof b.person === 'object') return !!person(b.person);
  return false;
}

module.exports = { person, people, find, fact, facts, drop, speaker, talking, said, talk, learn, learnSoon, known, guesses, view, change };
