'use strict';
// Understands short spoken commands without any AI service: "turn on the lounge lights",
// "Twinkly rainbow", "heat pump to 21", "run movie night", "add milk and eggs to the shopping list",
// "what's on tomorrow". It matches the words against the names of your own devices, rooms and
// scenes (allowing for small mishearings), so it works offline and costs nothing.
//
// parse(text, ctx) returns a plain object describing what to do; core/voice.js does it.
// ctx = { devices: [{id, name, kind, room, brand, caps, state, info}], rooms: [..], scenes: [{id, name}],
//         aliases: [{name, target: 'device:<id>' | 'room:<name>' | 'scene:<id>'}], now: Date }

// ---------- Words ----------

const NUMBERS = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
  eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
};

const COLOURS = {
  red: '#ff0000', 'dark red': '#8b0000', crimson: '#dc143c', orange: '#ff7a00', amber: '#ffb000', yellow: '#ffd400',
  gold: '#ffc400', lime: '#9dff00', green: '#00c853', 'dark green': '#006400', mint: '#7dffb0', teal: '#00b3a4',
  cyan: '#00e5ff', aqua: '#00e5ff', turquoise: '#30e0d0', 'light blue': '#7cc8ff', 'sky blue': '#5ec8ff', blue: '#0050ff',
  'dark blue': '#0010a0', navy: '#001080', indigo: '#4b00c8', purple: '#8a2be2', violet: '#a040ff', lavender: '#c8a0ff',
  magenta: '#ff00c8', pink: '#ff4fa3', 'hot pink': '#ff1f8f', 'light pink': '#ffb0d0', peach: '#ffb38a', coral: '#ff6f61',
  white: '#ffffff', 'warm white': '#ffd9a8', 'soft white': '#ffe4bf', 'cool white': '#e6f0ff', 'daylight': '#f2f6ff',
  'candle': '#ffb36b', 'candlelight': '#ffb36b',
};

// Words that don't change the meaning.
const FILLER = new Set(['please', 'the', 'a', 'an', 'my', 'our', 'some', 'just', 'now', 'right', 'thanks', 'thank', 'you', 'can', 'could',
  'would', 'will', 'hey', 'ok', 'okay', 'um', 'uh', 'er', 'go', 'ahead', 'for', 'me', 'us', 'kindly', 'quickly', 'all', 'of',
  'and', 'to', 'in', 'on', 'off', 'at', 'up', 'down', 'is', 'it', 'its', 'set', 'turn', 'switch', 'put', 'make', 'change',
  'be', 'that', 'this', 'there', 'room', 'please', 'lets', 'let', 'want', 'i', 'id', 'like', 'get', 'start', 'run', 'activate',
  'scene', 'mode', 'with', 'by', 'percent', 'degrees', 'degree', 'brightness', 'colour', 'color', 'effect', 'level',
  'stop', 'play', 'pause', 'resume', 'next', 'skip', 'volume', 'louder', 'quieter', 'softer', 'mute', 'unmute',
  'dim', 'dimmer', 'brighter', 'brighten', 'darker', 'full', 'max', 'maximum', 'minimum', 'half', 'bright', 'low', 'high', 'medium',
  'warmer', 'cooler', 'colder', 'hotter', 'everything', 'every', 'everywhere', 'house', 'home', 'whole', 'toggle', 'shut', 'kill',
  'enable', 'disable', 'than', 'bit', 'little', 'more', 'less', 'too', 'very', 'so', 'much', 'way', 'what', 'whats', 'how', 'are']);

// Words that point at a kind of device.
const KIND_WORDS = {
  light: ['light', 'lights', 'lamp', 'lamps', 'bulb', 'bulbs', 'lighting', 'strip', 'downlights', 'downlight', 'leds', 'led'],
  plug: ['plug', 'plugs', 'socket', 'sockets', 'switch', 'outlet', 'power'],
  climate: ['heat', 'heatpump', 'heater', 'heating', 'aircon', 'air', 'conditioner', 'conditioning', 'ac', 'climate', 'pump', 'hvac'],
  fan: ['fan', 'fans', 'dyson', 'purifier'],
  tv: ['monitor', 'monitors', 'tv', 'telly', 'television', 'roku'],
  speaker: ['speaker', 'speakers', 'music', 'sonos', 'stereo'],
  internet: ['internet', 'wifi', 'wi', 'fi', 'net', 'online'],
  security: ['alarm', 'security', 'cameras', 'arlo'],
};
const KIND_OF_WORD = {};
for (const k of Object.keys(KIND_WORDS)) for (const w of KIND_WORDS[k]) if (!KIND_OF_WORD[w]) KIND_OF_WORD[w] = k;

// Rooms are often called something else.
const ROOM_SYNONYMS = [
  ['living room', 'lounge', 'living', 'family room', 'sitting room', 'front room', 'tv room'],
  ['bedroom', 'master bedroom', 'main bedroom', 'our room'],
  ['outside', 'outdoors', 'outdoor', 'garden', 'yard', 'backyard', 'back yard', 'deck', 'patio', 'exterior'],
  ['kitchen', 'dining', 'dining room'],
  ['kids room', 'kids', 'childrens room'],
  ['garage', 'shed'],
  ['office', 'study'],
  ['bathroom', 'ensuite', 'toilet', 'loo'],
  ['hallway', 'hall', 'entry', 'entrance', 'front door'],
];

// Things vosk commonly mishears in home commands.
const FIXES = [
  [/\b(?:gaming|computer|pc) (?:screen|monitor|tv)\b/g, 'monitor'], [/\b(?:play ?station|p ?s) ?(?:4|four)\b/g, 'ps4'], [/\b(?:play ?station|p ?s) ?(?:5|five)\b/g, 'ps5'], [/\bplay ?stations?\b/g, 'ps5'],
  [/\bnano leaf\b/g, 'nanoleaf'], [/\btwinkle(y)?\b/g, 'twinkly'], [/\bheat pumps?\b/g, 'heatpump'], [/\bair con\b/g, 'aircon'],
  [/\bwi fi\b/g, 'wifi'], [/\bp m\b/g, 'pm'], [/\ba m\b/g, 'am'], [/\bper cent\b/g, 'percent'], [/\btv's\b/g, 'tv'],
  [/\bturn of\b/g, 'turn off'], [/\bswitch of\b/g, 'switch off'], [/\bt v\b/g, 'tv'], [/\bo'clock\b/g, ''], [/\bo clock\b/g, ''],
  [/\btoo\b(?= \d)/g, 'to'], [/\bset (it )?two\b/g, 'set to'], [/\bfor the shopping\b/g, 'to the shopping'],
  [/\bgroceries list\b/g, 'grocery list'], [/\bshopping least\b/g, 'shopping list'], [/\bwhat is\b/g, 'whats'], [/\bwhat's\b/g, 'whats'],
  [/\bwe're\b/g, 'we are'], [/\bit's\b/g, 'it is'], [/\bdon't\b/g, 'do not'], [/\blet's\b/g, 'lets'], [/\bi'd\b/g, 'id'],
];

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_SHORT = { jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

// ---------- Text helpers ----------

// "twenty one point five" -> "21.5", "a hundred" -> "100", "fifty percent" -> "50%"
function wordsToNumbers(text) {
  const toks = text.split(' ');
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t in TENS) {
      let n = TENS[t];
      if (toks[i + 1] in NUMBERS && NUMBERS[toks[i + 1]] > 0 && NUMBERS[toks[i + 1]] < 10) { n += NUMBERS[toks[i + 1]]; i++; }
      out.push(String(n));
    } else if (t === 'hundred' && out.length && /^(a|one)$/.test(out[out.length - 1])) {
      out[out.length - 1] = '100';
    } else if (t === 'hundred') {
      out.push('100');
    } else if (t in NUMBERS && !(t === 'oh' && !/^\d+$/.test(out[out.length - 1] || ''))) {
      out.push(String(NUMBERS[t]));
    } else if (t in ORDINALS) {
      out.push(ORDINALS[t] + 'th');
    } else out.push(t);
  }
  // "twenty first" -> "20 1th" fix-up, and "21 point 5"
  let s = out.join(' ')
    .replace(/\b(20|30) (\d)th\b/g, (m, a, b) => (+a + +b) + 'th')
    .replace(/\b(\d+) point (\d)\b/g, '$1.$2')
    .replace(/\b(\d+) and a half\b/g, (m, a) => a + '.5')
    .replace(/\b(\d+) (percent|%)/g, '$1%')
    .replace(/\b(\d+)(st|nd|rd|th)\b/g, '$1th');
  return s;
}

function normalise(text) {
  let s = ' ' + String(text || '').toLowerCase()
    .replace(/[“”"]/g, ' ').replace(/[’`]/g, "'").replace(/°c?/g, ' degrees ').replace(/%/g, ' percent ')
    .replace(/[^a-z0-9':.#\s-]/g, ' ').replace(/(\d)\.(?!\d)/g, '$1 ').replace(/(^|\s)[.:]+|[.:]+(\s|$)/g, ' ')
    .replace(/-/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  for (const [re, to] of FIXES) s = s.replace(re, to);
  s = s.replace(/'s\b/g, '').replace(/'/g, '').replace(/\s+/g, ' ').trim();
  return wordsToNumbers(s);
}

function singular(w) {
  if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (w.length > 3 && /[^s]s$/.test(w)) return w.slice(0, -1);
  return w;
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// Same word, allowing plurals and a small mishearing on longer words.
function sameWord(a, b) {
  if (a === b) return true;
  const sa = singular(a), sb = singular(b);
  if (sa === sb) return true;
  if (/^\d/.test(a) || /^\d/.test(b)) return false;
  const len = Math.min(sa.length, sb.length);
  if (len < 4) return false;
  return editDistance(sa, sb) <= (len >= 7 ? 2 : 1);
}

function tokens(s) { return normalise(s).split(' ').filter(Boolean); }

// Where `words` (a name) occurs in the phrase tokens. Joined pairs count too ("nano leaf").
// Returns { hits: number of name words found, idx: Set of phrase positions used }.
function findWords(words, toks) {
  const idx = new Set();
  let hits = 0;
  for (const w of words) {
    let found = -1;
    for (let i = 0; i < toks.length && found < 0; i++) {
      if (idx.has(i)) continue;
      if (sameWord(w, toks[i])) found = i;
      else if (i + 1 < toks.length && sameWord(w, toks[i] + toks[i + 1])) { found = i; idx.add(i + 1); }
    }
    if (found >= 0) { idx.add(found); hits++; }
  }
  return { hits, idx };
}

// The words of a name that actually identify it (not "the", not "light").
function distinctive(name) {
  return tokens(name).filter((w) => !FILLER.has(w) && !KIND_OF_WORD[w] && !/^\d+$/.test(w));
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12); return x; };

// ---------- Dates and times ----------

// Finds a day in the text. Returns { date: Date, range?: [Date, Date], label, used: RegExp match text } or null.
function parseDay(s, now) {
  let m;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if ((m = /\b(the )?day after tomorrow\b/.exec(s))) return { date: addDays(today, 2), label: 'the day after tomorrow', used: m[0] };
  if ((m = /\btomorrow( morning| afternoon| evening| night)?\b/.exec(s))) return { date: addDays(today, 1), label: 'tomorrow', used: m[0] };
  if ((m = /\b(today|tonight|this (morning|afternoon|evening))\b/.exec(s))) return { date: today, label: 'today', used: m[0] };
  if ((m = /\b(this|the) weekend\b|\bweekend\b/.exec(s))) {
    let sat = addDays(today, (6 - today.getDay() + 7) % 7);
    if (today.getDay() === 0) sat = addDays(today, -1);
    const start = today > sat ? today : sat;
    return { date: start, range: [start, addDays(sat, 1)], label: 'this weekend', used: m[0] };
  }
  if ((m = /\bnext week\b/.exec(s))) {
    const mon = addDays(today, ((8 - today.getDay()) % 7) || 7);
    return { date: mon, range: [mon, addDays(mon, 6)], label: 'next week', used: m[0] };
  }
  if ((m = /\bthis week\b/.exec(s))) {
    const sun = addDays(today, (7 - today.getDay()) % 7);
    return { date: today, range: [today, sun], label: 'this week', used: m[0] };
  }
  // "the 20th (of december)", "december 20th", "20th december"
  const monthRe = '(' + MONTHS.join('|') + '|' + Object.keys(MONTH_SHORT).join('|') + ')';
  let dm = null;
  if ((m = new RegExp('\\b(?:on )?(?:the )?(\\d{1,2})(?:th)?(?: of)? ' + monthRe + '\\b').exec(s))) dm = { m, day: +m[1], mon: m[2] };
  else if ((m = new RegExp('\\b(?:on )?' + monthRe + ' (?:the )?(\\d{1,2})(?:th)?\\b').exec(s))) dm = { m, day: +m[2], mon: m[1] };
  if (dm) {
    const day = dm.day, mon = dm.mon;
    m = dm.m;
    const mi = MONTHS.indexOf(mon) >= 0 ? MONTHS.indexOf(mon) : MONTH_SHORT[mon];
    if (day >= 1 && day <= 31 && mi != null) {
      let d = new Date(now.getFullYear(), mi, day, 12);
      if (d < addDays(today, -1)) d = new Date(now.getFullYear() + 1, mi, day, 12);
      return { date: d, label: 'on ' + day + ' ' + MONTHS[mi].replace(/^./, (c) => c.toUpperCase()), used: m[0] };
    }
  }
  if ((m = /\b(on )?the (\d{1,2})th\b/.exec(s))) {
    const day = +m[2];
    if (day >= 1 && day <= 31) {
      let d = new Date(now.getFullYear(), now.getMonth(), day, 12);
      if (d < today) d = new Date(now.getFullYear(), now.getMonth() + 1, day, 12);
      return { date: d, label: 'on the ' + day + suffix(day), used: m[0] };
    }
  }
  if ((m = new RegExp('\\b(on |this |next |coming )?(' + DAYS.join('|') + ')s?\\b').exec(s))) {
    const want = DAYS.indexOf(m[2]);
    let diff = (want - today.getDay() + 7) % 7;
    if (diff === 0 && /next/.test(m[1] || '')) diff = 7;
    const d = addDays(today, diff);
    return { date: d, label: diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : 'on ' + m[2].replace(/^./, (c) => c.toUpperCase()), used: m[0] };
  }
  return null;
}

function suffix(n) {
  if (n >= 11 && n <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
}

// "at 3", "at 3 30 pm", "at half past 3", "at quarter to 4", "at 15:00", "at noon". Returns { time: 'HH:MM', used } or null.
function parseTime(s, dayUsed) {
  let m, h, min = 0;
  const evening = /\b(tonight|evening|afternoon|night|pm)\b/.test(s) || /\b(tonight|evening|afternoon|night)\b/.test(dayUsed || '');
  const morning = /\b(morning|am)\b/.test(s) || /\bmorning\b/.test(dayUsed || '');
  if ((m = /\b(at )?(noon|midday)\b/.exec(s))) return { time: '12:00', used: m[0] };
  if ((m = /\b(at )?midnight\b/.exec(s))) return { time: '00:00', used: m[0] };
  if ((m = /\b(at )?half past (\d{1,2})( am| pm)?\b/.exec(s))) { h = +m[2]; min = 30; }
  else if ((m = /\b(at )?(a )?quarter past (\d{1,2})( am| pm)?\b/.exec(s))) { h = +m[3]; min = 15; }
  else if ((m = /\b(at )?(a )?quarter to (\d{1,2})( am| pm)?\b/.exec(s))) { h = +m[3] - 1; min = 45; if (h === 0) h = 12; }
  else if ((m = /\bat (\d{1,2})[: ](\d{2})( am| pm)?\b/.exec(s))) { h = +m[1]; min = +m[2]; }
  else if ((m = /\bat (\d{1,2}) (\d{1,2})( am| pm)?\b/.exec(s)) && +m[2] < 60) { h = +m[1]; min = +m[2]; }
  else if ((m = /\bat (\d{1,2})( am| pm)?\b/.exec(s))) { h = +m[1]; }
  else if ((m = /\b(\d{1,2})( am| pm)\b/.exec(s))) { h = +m[1]; }
  else return null;
  if (h > 23 || min > 59) return null;
  if (h <= 12) {
    if (evening && h < 12) h += 12;
    else if (morning && h === 12) h = 0;
    else if (!morning && !evening && h >= 1 && h <= 6) h += 12; // "at 3" means the afternoon
  }
  return { time: pad(h) + ':' + pad(min), used: m[0] };
}

// How long, however it is said: "5 minutes", "an hour and a half", "1 hour 30 minutes", "half an hour", "2.5 hours", "a quarter of an hour".
const LONG = '(\\d+(?:\\.\\d+)?|an?(?= (?:hour|hr|minute|min)\\b)|another|half an?|a half|half|3 quarters of an|(?:a )?quarter of an|(?:a )?couple of) (hours?|hrs?|minutes?|mins?|seconds?|secs?)\\b' +
  '(?: and (?:a )?(half|quarter)\\b)?(?: (?:and )?(\\d+) (minutes?|mins?|seconds?|secs?)\\b)?(?: (?:and )?(\\d+) (seconds?|secs?)\\b)?';
const HOW_LONG = new RegExp('\\b()' + LONG), IN_LONG = new RegExp('\\b(in) ' + LONG), FOR_LONG = new RegExp('\\b(for) ' + LONG);
function seconds(m) {
  if (!m) return 0;
  const unit = (u) => (/^h/.test(u) ? 3600 : /^m/.test(u) ? 60 : 1), w = m[2];
  const n = /^\d+(\.\d+)?$/.test(w) ? +w : /^3 q/.test(w) ? 0.75 : /quarter/.test(w) ? 0.25 : /half/.test(w) ? 0.5 : /couple/.test(w) ? 2 : 1;
  return Math.round((n + (m[4] === 'half' ? 0.5 : m[4] ? 0.25 : 0)) * unit(m[3]) + (m[5] ? +m[5] * unit(m[6]) : 0) + (m[7] ? +m[7] : 0));
}
function parseDuration(s) { return seconds(HOW_LONG.exec(s)); }

// "in an hour", "in 20 minutes", "in half an hour", "in 2 hours". Returns minutes or null.
const STOP_WORDS_CLIENT = new Set(['the','my','our','a','an','please','block','unblock','pause','unpause','resume','cut','kill','kick','ban','disconnect','turn','switch','shut','off','on','in','at','for','internet','wifi','from','to','and','allow','restore','reconnect','minutes','minute','hour','hours','hr','mins','min','half','pm','am','tonight','noon','midnight','of']);
function parseDelay(s, now) {
  let m;
  // "until 7am": from now until then.
  if ((m = /\b(until|till|til) (.+)$/.exec(s))) {
    const u = parseDelay('at ' + m[2].replace(/^at /, ''), now);
    return u && u.atTime ? { minutes: u.minutes, seconds: u.seconds, used: m[1] + ' ' + (s.includes(u.used) ? u.used : u.used.replace(/^at /, '')), forDuration: true } : null;
  }
  if ((m = /\b(in|for) (\d+) ?(seconds?|secs?|sec)\b/.exec(s))) return { minutes: Math.max(1, Math.round(+m[2] / 60)), seconds: +m[2], used: m[0], forDuration: m[1] === 'for' };
  s = s.replace(/\bat (about )?\d+(\.\d+)? ?(%|percent|degrees)/g, ' '); // "red at 10%" is not ten o'clock
  // "at 8pm", "at 7:30 tonight": wait until then (today, or tomorrow if it has passed). Not for repeating phrases.
  if (now && !/\b(every|each|daily|weekdays?|weekends?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|tomorrow)\b/.test(s) && /\b(at |\d{1,2}(:\d{2})? ?(am|pm)\b|noon|midday|midnight)/.test(s)) {
    const s2 = s.replace(/(\d)(am|pm)\b/g, '$1 $2');
    const tm = parseTime(s2, '');
    if (tm) {
      const [h, mi] = tm.time.split(':').map(Number);
      const at = new Date(now); at.setHours(h, mi, 0, 0);
      if (at <= now) at.setDate(at.getDate() + 1);
      const secs = Math.round((at - now) / 1000);
      return { minutes: Math.max(1, Math.round(secs / 60)), seconds: secs, used: tm.used, atTime: tm.time };
    }
  }
  if (!(m = IN_LONG.exec(s) || FOR_LONG.exec(s))) return null;
  const secs = seconds(m);
  return Object.assign({ minutes: Math.max(1, Math.round(secs / 60)), used: m[0] }, secs % 60 ? { seconds: secs } : {}, m[1] === 'for' ? { forDuration: true } : {});
}

// ---------- Finding what the person means ----------

function roomGroups(ctx) {
  // Every room the home has, with the other names it might be called.
  const names = new Set((ctx.rooms || []).map(String));
  for (const d of ctx.devices) if (d.room) names.add(d.room);
  const out = [];
  for (const room of names) {
    const low = normalise(room);
    const syn = ROOM_SYNONYMS.find((g) => g.indexOf(low) >= 0 || g.some((x) => x === low));
    out.push({ room, words: Array.from(new Set([low].concat(syn || []))) });
  }
  // "Front lounge" is "the lounge" too, when no other room could be.
  const claims = new Map();
  for (const x of out) {
    const low = normalise(x.room), g = x.words.length > 1 ? null : ROOM_SYNONYMS.find((l) => l.some((w) => low.endsWith(' ' + w)));
    if (g) claims.set(g, (claims.get(g) || []).concat(x));
  }
  for (const [g, l] of claims) if (l.length === 1 && !out.some((x) => x !== l[0] && x.words.some((w) => g.includes(w)))) l[0].words.push(...g);
  for (const a of ctx.aliases || []) {
    if (/^room:/.test(a.target)) {
      const r = out.find((x) => x.room === a.target.slice(5));
      if (r) r.words.push(normalise(a.name));
    }
  }
  return out;
}

// Which room is mentioned (whole phrase match, longest first).
function findRoom(s, ctx) {
  let best = null;
  for (const g of roomGroups(ctx)) {
    for (const w of g.words) {
      const re = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?\\b');
      const m = re.exec(s);
      if (m && (!best || w.length > best.word.length)) best = { room: g.room, word: w, used: m[0], words: g.words };
    }
  }
  return best;
}

// A plug called "Porch light" is a light as far as anyone is concerned.
function isKind(d, kinds) {
  return kinds.has(d.kind) || (kinds.has('light') && d.kind === 'plug' && /\b(light|lights|lamp|lamps|bulb|fairy|leds?)\b/i.test(d.name));
}

function kindsIn(toks) {
  const kinds = new Set();
  for (const t of toks) if (KIND_OF_WORD[t]) kinds.add(KIND_OF_WORD[t]);
  // "heat pump" / "air con": the pump and air words alone are not enough for other kinds
  return kinds;
}

// Nicknames every home uses without anyone setting them up: what a thing is, from its name, make and model. [what is said, what it matches]
const TYPES = [
  [/\b(led ?strips?|strips?|light ?strips?|leds?)\b/, /strip|\bleds?\b|\bl9\d\d|neon/i, /light|plug/],
  [/\bbulbs?\b/, /bulb|\bl[56]\d\d/i, /light/],
  [/\b(panels?|shapes|hexagons?|triangles?)\b/, /nanoleaf|panel|shapes|canvas/i, /light/],
  [/\bmonitors?\b/, /odyssey|monitor|\bg[5-9]\b/i, /tv/],
];
const looks = (d, t) => t[2].test(d.kind) && t[1].test([d.name, d.brand, (d.info || {}).model].join(' '));
const isMonitor = (d) => looks(d, TYPES[3]);

// Every room mentioned, longest name first, so "front lounge" isn't also "the lounge". "Lounge living room" is one room said twice.
function roomsSaid(s, ctx) {
  const all = [];
  for (const g of roomGroups(ctx)) for (const w of g.words) all.push({ room: g.room, word: w, own: normalise(g.room) === w });
  all.sort((a, b) => b.word.length - a.word.length || b.own - a.own);
  const said = new Map();
  let left = ' ' + s + ' ';
  for (const x of all) {
    const re = new RegExp(' ' + x.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?(?= )', 'g');
    if (re.test(left)) { left = left.replace(re, ' |'); if (!said.has(x.room)) said.set(x.room, x.word); }
  }
  return said;
}

// The AI picks devices by itself. When a room was said, this is the check that it kept to it: "the living room lights off" must never
// darken a bedroom. Returns the rooms that were said when this device is somewhere else, or null when it's fine.
function wrongRoom(text, ctx, id) {
  const s = normalise(text), d = ctx.devices.find((x) => x.id === id);
  if (!d || !/^(light|plug|tv|speaker|fan|climate)$/.test(d.kind)) return null;
  if (/\b(except|but|apart|other|others|rest|not|dont|leave|keep|whole|house|everywhere)\b/.test(s)) return null; // a room they may have named to leave alone
  if (/\b(all|every)( of)?( the| my| our)? lights?\b(?!( off| on)? (in|at)\b)/.test(s) || (/\beverything\b/.test(s) && / and /.test(s))) return null;
  const said = roomsSaid(s, ctx);
  if (!said.size) return null;
  const words = Array.from(said.values()), toks = s.split(' ');
  const near = (x) => !!x.room && (said.has(x.room) || (said.size === 1 && words.some((w) => (' ' + normalise(x.room) + ' ').includes(' ' + w + ' '))));
  if (near(d)) return null;
  const pool = ctx.devices.filter(CONTROLLABLE), here = pool.filter(near);
  // Named outright ("the lounge lights and the hexagons"), and nothing in that room answers to the name as well.
  const bare = d.room ? normalise(d.name).replace(normalise(d.room), ' ').trim() : d.name;
  const full = distinctive(bare).length && scoreDevices(toks, ctx, [Object.assign({}, d, { name: bare })], true)[0];
  const rw = new Set(words.join(' ').split(' '));
  if (full && !scoreDevices(toks, ctx, here, true).some((x) => x.score >= full.score && Array.from(x.idx).some((i) => !rw.has(toks[i])))) return null;
  if (!d.room && !here.some((x) => x.kind === d.kind)) return null;
  return Array.from(said.keys());
}

// Score every device against the words. Distinctive name words count most, then the brand.
function scoreDevices(toks, ctx, devices, fullOnly) {
  const out = [];
  const aliasFor = {};
  for (const a of ctx.aliases || []) {
    if (/^device:/.test(a.target)) (aliasFor[a.target.slice(7)] = aliasFor[a.target.slice(7)] || []).push(a.name);
  }
  for (const d of devices) {
    let best = { score: 0, idx: new Set(), full: false };
    const names = [d.name].concat(aliasFor[d.id] || []);
    for (const n of names) {
      // fullOnly: every word of the name must be said ("lounge lamp", not just "lounge").
      const words = fullOnly ? tokens(n).filter((w) => !FILLER.has(w)) : distinctive(n);
      if (!words.length) continue;
      const f = findWords(words, toks);
      if (!f.hits || (fullOnly && f.hits !== words.length)) continue;
      const score = f.hits * 2 + (f.hits === words.length ? 1 : 0);
      if (score > best.score) best = { score, idx: f.idx, full: f.hits === words.length };
    }
    if (d.brand && !fullOnly) {
      const bw = distinctive(d.brand);
      const f = bw.length ? findWords(bw, toks) : { hits: 0, idx: new Set() };
      if (f.hits === bw.length && f.hits) {
        // For lights the make is as good as a name: "the lounge Nanoleaf" is the Nanoleaf there, whatever the app called it.
        if (best.score < 2 && d.kind === 'light') best = { score: 2, idx: f.idx, full: false };
        else if (best.score === 0) best = { score: 1, idx: f.idx, full: false };
        else for (const i of f.idx) best.idx.add(i);
      }
    }
    if (best.score) out.push({ dev: d, score: best.score, idx: best.idx, full: best.full });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

// Devices still waiting to be paired or logged in can't be switched, so they're left out.
const CONTROLLABLE = (d) => d.kind !== 'bridge' && d.kind !== 'unknown' && d.kind !== 'camera' && !d.hidden && !d.needs;
const has = (d, cap) => (d.caps || []).indexOf(cap) >= 0;

// Works out which devices are meant. Returns { devices: [], label, used: Set of token positions, all, room }.
function resolveTargets(s, ctx, opts) {
  opts = opts || {};
  const toks = s.split(' ').filter(Boolean);
  const room = findRoom(s, ctx);
  const roomToks = room ? room.used.split(' ') : [];
  // Tokens left once the room words are taken out.
  const used = new Set();
  if (room) {
    const start = toks.findIndex((t, i) => toks.slice(i, i + roomToks.length).join(' ') === room.used);
    for (let i = 0; i < roomToks.length; i++) if (start >= 0) used.add(start + i);
  }
  const rest = toks.map((t, i) => (used.has(i) ? '' : t));
  const kinds = kindsIn(rest);
  const wantAll = /\b(all|every|everything|whole house|everywhere)\b/.test(s);
  let pool = ctx.devices.filter(CONTROLLABLE);
  if (opts.filter) pool = pool.filter(opts.filter);
  // By its name too ("Lounge lamp"), but "Front lounge strip" in the Front lounge is named after that room, not this one.
  const inRoom = (d) => room && (d.room === room.room || normalise(d.name).replace(d.room ? normalise(d.room) : '', ' ').indexOf(room.word) >= 0);

  // "The lounge" can be the room called Living room, and also the Front lounge when the thing is only there.
  const near = (d) => room && d.room && room.words.some((w) => (' ' + normalise(d.room) + ' ').includes(' ' + w + ' '));
  const here = (list) => { const a = list.filter(inRoom); return a.length ? a : list.filter(near); };
  const type = TYPES.find((t) => t[0].test(rest.join(' ')));
  const useType = () => rest.forEach((t, i) => { if (t && (type[0].test(t) || KIND_OF_WORD[t])) used.add(i); });
  // The TV is not the gaming monitor, unless that is all there is.
  const noMonitor = (list) => { const a = list.filter((d) => !isMonitor(d)); return a.length && !wantAll && !/\btvs\b/.test(s) ? a : list; };

  // "The living room lights" are all of them, also when one light happens to be called "Living" or "Lounge big".
  const rw = new Set(room ? [].concat(...room.words.map((w) => w.split(' '))) : []), roomWord = (i) => rw.has(toks[i]) || rw.has(toks[i].replace(/s$/, ''));
  const many = room && /\b(lights|lamps|plugs|tvs|speakers)\b/.test(s), proper = (l) => (many ? l.filter((x) => Array.from(x.idx).some((i) => !roomWord(i))) : l);

  // 1. Devices named (or nicknamed) in the phrase.
  let scored = proper(scoreDevices(rest, ctx, pool));
  if (room) {
    // A name that includes the room ("Lounge lamp") also counts as naming the device.
    const both = proper(scoreDevices(toks, ctx, pool.filter(inRoom), true));
    if (both.length && (!scored.length || both[0].score >= scored[0].score)) scored = both;
  }
  if (many) toks.forEach((t, i) => { if (roomWord(i)) used.add(i); }); // "lounge living room lights": one room, said twice
  if (scored.length && room) {
    // The room that was said decides, before how well the name fits: "the lounge Nanoleaf" is never the one in the bedroom.
    const ok = new Set(here(scored.map((x) => x.dev)));
    const inside = scored.filter((x) => ok.has(x.dev));
    if (inside.length) scored = inside;
    else if (scored.length > 1 && !(scored[0].full && distinctive(scored[0].dev.name).some((w) => !tokens(scored[0].dev.brand || '').includes(w)))) return { devices: [], used, room: room.room, all: wantAll, named: false, kinds, label: '' };
  }
  if (scored.length) {
    let top = scored.filter((x) => x.score === scored[0].score).map((x) => x);
    if (type && top.length > 1) { const k = top.filter((x) => looks(x.dev, type)); if (k.length) { top = k; useType(); } }
    if (room) {
      const r = top.filter((x) => inRoom(x.dev));
      if (r.length) top = r;
    }
    if (kinds.size) {
      const k = top.filter((x) => isKind(x.dev, kinds));
      if (k.length) top = k;
    }
    // A brand-only match ("Twinkly") with lots of devices of that brand: all of them.
    const devices = top.map((x) => x.dev);
    for (const x of top) for (const i of x.idx) used.add(i);
    return { devices, used, room: room && room.room, all: wantAll, named: true, label: labelFor(devices, room, kinds) };
  }

  // By what it is: "the bedroom strip", "the panels", "the monitor".
  if (type) {
    const all = pool.filter((d) => looks(d, type)), l = room ? here(all) : all;
    if (l.length) { useType(); return { devices: l, used, room: room && room.room, all: false, named: true, label: labelFor(l, room, kinds) }; }
    if (type === TYPES[3]) return { devices: [], used, room: room && room.room, all: false, named: false, kinds, label: '' };
  }

  // 2. A room and/or a kind of device: "lounge lights", "all lights", "the heat pump".
  let devices = pool;
  if (room) { const k = kinds.size ? devices.filter((d) => isKind(d, kinds)) : devices; devices = here(k); }
  if (kinds.size) { devices = devices.filter((d) => isKind(d, kinds)); if (kinds.has('tv') && !kinds.has('light')) devices = noMonitor(devices); }
  else if (room || wantAll) devices = devices.filter((d) => ['light', 'plug', 'tv', 'speaker'].indexOf(d.kind) >= 0);
  else devices = [];
  rest.forEach((t, i) => { if (t && KIND_OF_WORD[t]) used.add(i); });
  return { devices, used, room: room && room.room, all: wantAll || !!room, named: false, kinds, label: labelFor(devices, room, kinds) };
}

function labelFor(devices, room, kinds) {
  if (devices.length === 1) return devices[0].name;
  const kind = kinds && kinds.size === 1 ? Array.from(kinds)[0] : devices.length && devices.every((d) => d.kind === devices[0].kind) ? devices[0].kind : null;
  const noun = { light: 'lights', plug: 'plugs', climate: 'heat pumps', tv: 'TVs', speaker: 'speakers', internet: 'internet', security: 'security' }[kind] || 'devices';
  if (room) return room.room + ' ' + noun;
  return 'all the ' + noun;
}

// Wi-Fi devices named in what was said. The whole name first ("Sam's phone"); with a clear "block" or "unblock", part of it is enough
// when only one fits ("the chromebook"), and "all of Sam's devices" is all of them.
const ALL_OF = /\b(all|every|everything|devices|stuff|things|gadgets)\b/;
function findClients(s, ctx, partial) {
  const list = (ctx.clients || []).map((c) => ({ c, w: normalise(c.name).split(' ').filter((w) => w && !STOP_WORDS_CLIENT.has(w)) })).filter((x) => x.w.length);
  const said = s.split(' ').filter((w) => w && !STOP_WORDS_CLIENT.has(w) && !ALL_OF.test(w));
  if (!said.length) return { hits: [], options: [] };
  const whole = list.filter((x) => x.w.every((w) => said.some((y) => sameWord(y, w)))).sort((a, b) => b.c.name.length - a.c.name.length);
  if (whole.length && !(partial && ALL_OF.test(s))) return { hits: [whole[0].c], options: [] };
  if (!partial) return { hits: [], options: [] };
  const some = list.filter((x) => said.every((y) => x.w.some((w) => sameWord(y, w)))).map((x) => x.c);
  if (some.length === 1 || (some.length && ALL_OF.test(s))) return { hits: some, options: [] };
  return { hits: [], options: some };
}

function findScene(s, ctx) {
  const toks = s.split(' ').filter(Boolean);
  const content = toks.filter((t) => !FILLER.has(t));
  let best = null;
  const rooms = roomsSaid(s, ctx);
  const scenes = (ctx.scenes || []).map((sc) => ({ sc, names: [sc.name].concat((ctx.aliases || []).filter((a) => a.target === 'scene:' + sc.id).map((a) => a.name)) }));
  for (const { sc, names } of scenes) {
    for (const n of names) {
      const words = tokens(n).filter((w) => !FILLER.has(w) || tokens(n).length === 1);
      if (!words.length) continue;
      const f = findWords(words, toks);
      if (f.hits !== words.length) continue;
      const its = rooms.size ? Array.from(roomsSaid(normalise(n), ctx).keys()) : []; // "Lounge lights off" isn't the front lounge's
      if (its.length && !its.some((r) => rooms.has(r))) continue;
      // "Lounge lights off" is not for "lounge lights on" or "dim the lounge lights", and "All lights off" not for one room's lights.
      const whole = tokens(n), turn = ['off', 'on'].find((w) => whole.includes(w));
      if (turn && !toks.includes(turn)) continue;
      if (turn && rooms.size && !its.length && words.every((w) => KIND_OF_WORD[w])) continue;
      // How much of what was said is the scene name.
      const cover = words.length / Math.max(1, content.length);
      if (!best || cover > best.cover) best = { scene: sc, cover, words };
    }
  }
  return best;
}

function effectMatch(dev, toks, used) {
  const effects = (dev.state && dev.state.effects) || [];
  const left = toks.filter((t, i) => !used.has(i) && !FILLER.has(t));
  if (!left.length || !effects.length) return null;
  // "effect 3"
  let best = null;
  for (const e of effects) {
    const words = tokens(e.name).filter((w) => !FILLER.has(w) || w === 'effect');
    if (!words.length) continue;
    const named = words.filter((w) => w !== 'effect' && w !== 'built' && w !== 'saved');
    // "Built-in effect 3" is only chosen by saying "effect 3" (handled separately), not by "3" alone.
    if (!named.some((w) => !/^\d+$/.test(w))) continue;
    const f = findWords(named, left);
    const need = named.length;
    if (!need || !f.hits) continue;
    const score = f.hits / need + f.hits / left.length;
    if (f.hits === need && (!best || score > best.score)) best = { effect: e, score };
  }
  return best && best.effect;
}

function colourIn(s) {
  let best = null;
  for (const name of Object.keys(COLOURS)) {
    const re = new RegExp('\\b' + name + '\\b');
    if (re.test(s) && (!best || name.length > best.length)) best = name;
  }
  return best;
}

function numberIn(s) {
  const m = /\b(\d+(\.\d+)?)(%)?/.exec(s);
  return m ? { n: +m[1], pct: !!m[3] } : null;
}

// ---------- The parser ----------

// ---------- What was asked ----------
// A request that is more than one simple thing is taken apart first: "all the lights except the lamp", "every night at 8", "the lamp off and
// the heat pump on". A part that isn't understood makes the whole request unknown, so half of it is never done as if it were all.
const ACTS = /^(power|colour|brightness|volume|climate|device|scene|client|internet|later|later_do|timer_set|shop_add|remind)$/;
const DO_WORD = /\b(turn|switch|set|make|dim|brighten|block|unblock|pause|start|stop|play|add|put|run|remind|change|on|off|to \d+|up|down)\b/;
const NOTE = /^(?:leave|write|put up|make|add|post) (?:a |another )?(?:note|message)(?: on the (?:hub|board|tablet|screen))?(?: for (?:the )?(\w+))?(?: (?:that says|saying|that|to say|to)| ?:)? (.+)$/i;

// A question never switches anything, whatever else it seems to say ("am I free on Friday" has "on" in it).
const QUESTION = /^(whats?|when|whens|when's|whos?|who's|where|wheres|why|which|how|hows|is|are|am|was|were|do|does|did|has|have|should|will it|any)\b/;
const SWITCHES = /^(power|colour|brightness|volume|climate|device|scene|client|internet|later|later_do|timer_set|timer_cancel|shop_add|shop_tick|shop_remove|remind|several|schedule|mode|tool|security)$/;
// The heat pump in the words people use: "set the temperature to 20", "make it 21 in here", "heat at 21", "cool the lounge to 19".
function heatWords(text, ctx) {
  if (!((ctx && ctx.devices) || []).some((d) => d.kind === 'climate' && !d.hidden)) return text;
  const s = normalise(text).replace(/^((and|but|so|ok|okay|hey|please|um|uh|oh|then|can you|could you) )+/, '').replace(/ please$/, '');
  const HP = /\b(heat ?pump|air ?con|air conditioner|ac|heater|heating|heat|sensibo|temperature|thermostat)\b/, ok = (n) => +n >= 10 && +n <= 32;
  let m;
  if ((m = /^(?:set |turn |put |change |make )?(?:the )?(?:room |inside |house )?(?:temperature|temp|thermostat)(?: up| down)?(?: to| at)? (\d{2})\b(.*)$/.exec(s)) && ok(m[1])) return 'heatpump to ' + m[1] + ' degrees' + m[2].replace(/^ degrees/, '');
  if ((m = /^(?:make|set|get|keep) (?:it|the (?:house|room|place))(?: to| at)? (\d{2})(?: degrees)?(?: (?:in here|inside|please))?$/.exec(s)) && ok(m[1])) return 'heatpump to ' + m[1] + ' degrees';
  if ((m = /^(cool|warm|heat)(?: up| down)? (?:the |my |our )?(.+?)(?: up| down)?(?: to (\d{2})(?: degrees)?)?$/.exec(s)) && (/^(house|room|place|it|us)$/.test(m[2]) || (findRoom(m[2], ctx) && findRoom(m[2], ctx).used === m[2]))) return 'heatpump ' + (m[1] === 'cool' ? 'cool' : 'heat') + (m[3] ? ' to ' + m[3] + ' degrees' : ' mode on');
  if (/^(what|whats|how|which)\b/.test(s) && /\b(heatpump|aircon|heater|heat pump)\b/.test(s) && !/\b(work|clean|use|cost)\b/.test(s)) return 'is the heatpump on';
  // "...at 21" is a temperature; "...at 9" or "off at 21:30" is a time.
  if (HP.test(s) && !/\b(off|every|each)\b/.test(s) && (m = /\b(?:on )?at (1[6-9]|2\d|30)(?: degrees)?(?! ?(?:am|pm|\d|:|percent|%))/.exec(s))) return s.replace(m[0], (/^on/.test(m[0]) ? 'on ' : '') + 'to ' + m[1] + ' degrees');
  return text;
}

function parse(text, ctx) {
  text = heatWords(text, ctx);
  const it = understand(text, ctx), s = normalise(text).replace(/^((and|but|so|ok|okay|hey|please|um|uh|oh|then) )+/, '');
  if (QUESTION.test(s) && SWITCHES.test(it.intent) && !it.asked) return { intent: 'unknown', heard: s };
  return it;
}

const WHEN_WORDS = /\b(at|on|to|that|about|for|by|in the)$/;
// The time in "...tomorrow at 9", "...every Tuesday at 7pm", "...in 20 minutes"; rest is what is left of the sentence.
function whenIn(s, ctx, morning) {
  let rest = ' ' + s.replace(/(\d)(am|pm)\b/g, '$1 $2') + ' ';
  const cut = (u) => { const i = rest.indexOf(u); if (i >= 0) rest = rest.slice(0, i).trimEnd().replace(WHEN_WORDS, '') + ' ' + rest.slice(i + u.length); };
  const rep = repeatDays(s), out = {};
  if (rep) { out.days = rep.days; cut(rep.used); }
  const wait = !rep && /\bin \S/.test(s) ? parseDelay(s.replace(/\bat .*/, ''), ctx.now) : null;
  if (wait && !wait.atTime && !wait.forDuration) { out.seconds = wait.seconds || wait.minutes * 60; cut(wait.used); }
  else {
    const day = rep ? null : parseDay(rest, ctx.now);
    if (day && !day.range) { out.date = ymd(day.date); cut(day.used); }
    const t = parseTime(rest, [(day && day.used) || '', (rep && rep.word) || '', morning && !/\b(pm|evening|tonight|afternoon|night)\b/.test(s) ? 'morning' : ''].join(' ')) || (morning && (() => { const x = /\b(\d{1,2})(?:[: ](\d{2}))?\b/.exec(rest); return x && parseTime('at ' + x[0], /\b(evening|tonight|afternoon|night)\b/.test(s) ? 'evening' : 'morning'); })());
    if (t) { out.time = t.time; cut(rest.includes(t.used) ? t.used : t.used.replace(/^at /, '')); }
    else if (day || rep) out.time = /evening|night/.test((day && day.used) || (rep && rep.word) || '') ? '19:00' : /afternoon/.test((day && day.used) || '') ? '14:00' : '09:00';
  }
  out.rest = rest.replace(/\s+/g, ' ').trim().replace(/^(to|that|about|for|of) /, '').replace(WHEN_WORDS, '').trim();
  return out.time || out.seconds ? out : Object.assign(out, { none: true });
}

// The family's own lists ("create a list called camping", "add the tent to the camping list"). The shopping list has its own part further
// down: "the list" means that one. null = not about a named list. ctx.lists = the names there are now.
function namedList(s, ctx) {
  if (!ctx.lists || !/\blists?\b/.test(s)) return null;
  const tool = (name, input) => ({ intent: 'tool', name, input });
  const shop = (n) => /^((the|my|our|a) )?(shopping|grocery|groceries|grocer|shop|the|my|our|a|this|that)?$/.test(n || '');
  const base = (n) => String(n || '').replace(/^(the|my|our|a|an) /, '').replace(/ list$/, '').trim();
  const known = (n) => { const k = base(n).replace(/s$/, ''); return !shop(n) && ctx.lists.find((x) => base(normalise(x)).replace(/s$/, '') === k); };
  let m, k;
  if (/^(?:show|open|bring up|read|what|which)?(?: me)?(?: are)? ?(?:all )?(?:the |my |our )?lists(?: (?:do|have) (?:we|i)(?: have| got)?)?$/.test(s)) return Object.assign(tool('show_list', {}), { asked: true });
  if ((m = /^(?:create|make|start|begin|set up) (?:me |us )?(?:a |an |another |the )?(?:brand )?(?:new )?(?:(.+?) )?list(?: (?:and )?(?:called|named|titled|call it|name it|for|of) (.+?))?(?: (?:with|and add|and put) (.+?)(?: (?:on|to|in) it)?)?$/.exec(s))) {
    const n = base(m[2] || (m[1] === 'new' ? '' : m[1]));
    if (m[1] && shop(m[1]) || /\b(add|calendar|reminder|scene)\b/.test(m[1] || '')) return null;
    if (!n) return { intent: 'unknown', heard: s, reason: 'list_name' };
    return shop(n) ? null : tool('create_list', { name: cap(n), items: m[3] ? splitItems(m[3]) : undefined });
  }
  if ((m = /^(?:add|put|pop|chuck|stick|write) (.+) (?:on|onto|to|in|into) (?:the |my |our |a )?(.+?) list$/.exec(s)) && !shop(m[2])) {
    return (k = known(m[2])) ? tool('change_list', { list: k, add: splitItems(m[1]) }) : { intent: 'list_missing', name: cap(base(m[2])), items: splitItems(m[1]) };
  }
  if ((m = /^(tick|check|cross|mark|remove|delete|take|untick|un tick)(?: off)? (.+?)(?: off| out)? (?:on|from|off|in|out of) (?:the |my |our )?(.+?) list$/.exec(s)) && (k = known(m[3]))) {
    return tool('change_list', { list: k, [/^un/.test(m[1]) ? 'untick' : /^(remove|delete|take)/.test(m[1]) ? 'remove' : 'tick']: splitItems(m[2]) });
  }
  if ((m = /^(?:clear|remove|delete) (?:the |all the )?(?:ticked|done|finished)(?: off)?(?: (?:items|things|ones))? (?:from|on|off|in) (.+?) list$/.exec(s)) && (k = known(m[1]))) return tool('change_list', { list: k, clear_ticked: true });
  if ((m = /^(?:rename|change the name of) (.+?) list to (.+)$/.exec(s)) && (k = known(m[1]))) return tool('change_list', { list: k, new_name: cap(base(m[2])) });
  if ((m = /^(?:bring back|undelete|restore|put back) (?:the |my |our )?(?:(.+?) )?list$/.exec(s))) return tool('restore_list', { list: m[1] || undefined });
  if ((m = /^(?:delete|remove|get rid of|bin|scrap|throw (?:away|out)) (.+?) list$/.exec(s)) && (k = known(m[1]))) return tool('delete_list', { list: k });
  if ((m = /^(?:show|open|bring up|pull up|go to|read out|read|tell me|whats|what is)(?: me)?(?: whats| what is)?(?: left)?(?: on| in)? (.+?) list$/.exec(s)) && (k = known(m[1]))) return Object.assign(tool('show_list', { list: k }), { asked: true }); // a question, but only opens a page
  return null;
}

// The everyday things an assistant is asked besides switching devices. null = not one of those.
function everyday(s, ctx) {
  let m;
  // Alarms and reminders
  if (/^(snooze|snooze it|5 more minutes|five more minutes)\b/.test(s)) return { intent: 'snooze' };
  if (/^(what|which|list|show|do i have|have i got|are there|any|when is|whens|when's|tell me)\b.*\b(alarms?|reminders?)\b/.test(s)) return { intent: 'reminders', alarm: /alarm/.test(s) ? true : undefined };
  if ((m = /^(?:cancel|delete|remove|clear|turn off|stop|forget) (?:the |my |all |all my |all the )*(.*?) ?\b(alarms?|reminders?)\b(?: (?:about|to|for) (.+))?$/.exec(s))) return { intent: 'reminder_cancel', alarm: /alarm/.test(m[2]), text: (m[3] || m[1] || '').trim(), all: /\ball\b/.test(s), stop: /^(turn off|stop)/.test(s) };
  if (/^(wake (me|us)( up)?|(set|make|create|add|put) (an |a |my |the |on )*(alarm|wake up))\b/.test(s)) {
    const w = whenIn(s.replace(/^(wake (me|us)( up)?|(set|make|create|add|put) (an |a |my |the |on )*(alarm|wake up)( call)?)\b/, ''), ctx, true);
    return w.none ? { intent: 'unknown', heard: s, reason: 'alarm_when' } : { intent: 'tool', name: 'set_reminder', input: { alarm: true, text: w.rest || undefined, time: w.time, date: w.date, days: w.days, seconds: w.seconds } };
  }
  if ((m = /^(?:remind|tell) (?:me|us) (?=.*\b(?:to|that|about|at|in|on|every|tomorrow|tonight|when)\b)(.+)$/.exec(s) && /^remind/.test(s) ? /^remind (?:me|us) (.+)$/.exec(s) : null) || (m = /^(?:set|make|add|create) (?:a |an |me a )?reminder (.+)$/.exec(s))) {
    if (/\bwhen (i|we|you|mum|dad|he|she|they)\b/.test(m[1])) return { intent: 'unknown', heard: s, reason: 'reminder_place' };
    const w = whenIn(m[1], ctx);
    if (w.none) return { intent: 'unknown', heard: s, reason: 'reminder_when' };
    if (!w.rest) return { intent: 'unknown', heard: s, reason: 'reminder_what' };
    return { intent: 'tool', name: 'set_reminder', input: { text: w.rest, time: w.time, date: w.date, days: w.days, seconds: w.seconds } };
  }
  // Coming and going
  if (/^(good morning|morning|(give me |whats |tell me |read me )?(the |my |a )?(morning |daily )?(briefing|brief|rundown))( nova)?$/.test(s) || /^whats my day( look(ing)? like)?$|^how does my day look$/.test(s)) return { intent: 'briefing' };
  if (/^(good ?night|night night|(im|i am|we are) (going|off) to (bed|sleep)|time for bed|bed ?time)( nova)?$/.test(s)) return { intent: 'goodnight' };
  if (/^((im|i am|we are|were) (leaving|going out|off|heading out|heading off)( now)?|(good)?bye|see (you|ya)( later)?)( nova)?$/.test(s)) return { intent: 'leaving' };
  if (/^((im|i am|we are|were) (home|back)|honey im home)( now)?$/.test(s)) return { intent: 'arrived' };
  // Email, messages, telling everyone
  if ((m = /^(?:any|do (?:i|we) have(?: any)?|have (?:i|we) got(?: any)?|check|read|read out|read me|whats in|show me)(?: my| the| our)?(?: new| latest| unread| recent)* ?(?:e ?mails?|mail|inbox)(?: from (?:the )?(.+))?$/.exec(s))) return { intent: 'mail', from: m[1] || '' };
  if (/^(any|do (i|we) have( any)?|have (i|we) got( any)?|check|read|read out|read me|whats)( my| the| our)?( new| latest| unread| recent)* ?(messages?|texts?|missed calls?|notifications?)$/.test(s) || /^(did anyone|has anyone|who) (called?|text(ed)?|messaged?)/.test(s)) return { intent: 'messages' };
  if ((m = /^(?:announce|broadcast)(?: that)? (.+)$/.exec(s) || /^(?:tell|let) (?:everyone|everybody|the family|the kids|the house)(?: know)?(?: that)? (?!about\b)(.+)$/.exec(s))) return { intent: 'tool', name: 'announce', input: { text: cap(m[1]) } };
  // Again, and back
  if (/^(repeat( that)?|say (that|it) again|what did you say|pardon|sorry what)$/.test(s)) return { intent: 'repeat' };
  if (/^(undo( that| it)?|put (it|that|them) back|go back( to how it was)?|change (it|that) back)$/.test(s)) return { intent: 'undo' };
  if (/^(be quiet|shush|shut up|quiet|stop talking)$/.test(s)) return { intent: 'cancel' };
  // Cameras by name
  if ((m = /^(?:show|open|bring up|pull up|view|see|whos at|who at|who is at|whats happening at)(?: me| us)?(?: the| my| our)? (.+?)(?: camera| cam)?(?: on the (?:screen|tablet))?$/.exec(s))) {
    const w = m[1].split(' ').filter((x) => !/^(the|at|camera|cam)$/.test(x)), cams = ctx.devices.filter((d) => d.kind === 'camera' && !d.hidden);
    const score = (d) => { const n = normalise(d.name).split(' '); return w.filter((x) => n.some((y) => sameWord(x, y))).length; };
    const best = cams.map((d) => [score(d), d]).sort((a, b) => b[0] - a[0])[0];
    if (best && w.length && best[0] === w.length) return { intent: 'camera', id: best[1].id };
    if (/\bdoor\b/.test(s) || /^who/.test(s)) { const d = (best && best[0] && best[1]) || cams.find((x) => /door/i.test(x.name)); if (d) return { intent: 'camera', id: d.id }; }
  }
  if (/^(open|show|go to)( me)?( the| your)? settings$/.test(s)) return { intent: 'page', page: 'settings' };
  if (/^(go home|home page|home screen|(show|start|play)( me| us)?( the| our| my)? (photos?|slide ?show|pictures))$/.test(s)) return { intent: 'page', page: 'home' };
  // Nova's own voice
  if ((m = /^(?:turn |set |put )?(?:your|the tablets?|the hubs?|tablet|hub)(?: volume| voice| sound)(?: (?:to|at))? ?(up|down|\d+)?(?:%| percent)?(?: a bit)?$/.exec(s) || /^turn (?:your|the tablets?|the hubs?)(?: volume)? (up|down)$/.exec(s) || /^(speak up|talk louder|speak louder|talk quieter|speak quieter|speak softer)$/.exec(s)) && m[1]) {
    return { intent: 'tool', name: 'set_hub_volume', input: /^\d/.test(m[1]) ? { level: Math.min(100, +m[1]) } : { change: /down|quiet|soft/.test(m[1]) ? -20 : 20 } };
  }
  // What's on, who's online
  if (/^(is|are) (anything|something|any lights?|any of the lights|any devices?|everything)( still| left)? (on|off)$|^(what|which) (lights?|devices?|things?)( are| is)?( still| left)? on$|^(whats|what is) (still|left) on$|^did (i|we|someone|anyone) leave (.+ )?on$|^what did (i|we) leave on$/.test(s)) return { intent: 'status_on', lights: /\blights?\b/.test(s) };
  if (/^(who|whos|what|which|how many|list|show)\b.*\b(online|on the (wifi|internet)|using the (wifi|internet)|connected)\b/.test(s)) return { intent: 'status_online' };
  // "Give the kids another half an hour"
  if ((m = /^(?:give|let|allow) (.+?) (?:have |use )?(?:(?:another|an extra|extra|a|an|(\d+(?:\.\d+)?)|(half)(?: an)?)(?: more| extra)? )(minutes?|mins?|hours?)\b/.exec(s)) && !/\btimer\b/.test(s)) {
    const n = parseDuration(s) / 60 || (m[2] ? +m[2] : m[3] ? 0.5 : 1) * (/^h/.test(m[4]) ? 60 : 1);
    return parseOne('unblock ' + m[1].replace(/( (another|an extra|extra|an|a|half|the internet|internet|wifi))+$/, '') + ' for ' + Math.max(1, Math.round(n)) + ' minutes', ctx);
  }
  // The room, by feel
  if (/^(it is|its) (too|a bit|very|so) dark( in here)?$|^(make it |a bit )?(brighter|lighter)( in here)?$|^i cant see$|^more light$/.test(s)) return { intent: 'mood', what: 'brighter' };
  if (/^(it is|its) (too|a bit|very|so) bright( in here)?$|^(make it )?(darker|dimmer)( in here)?$|^less light$/.test(s)) return { intent: 'mood', what: 'dimmer' };
  if (/^(make it|set the mood|get|lets get)( all| nice and)? ?(cosy|cozy|romantic|relaxing|cozy in here|cosy in here)?$/.test(s) && /cos|coz|roman|relax|mood/.test(s)) return { intent: 'mood', what: 'cosy' };
  if (/^(im|i am|we are) (too |so |really |boiling )?(hot|boiling)$/.test(s)) return parseOne('it is too hot', ctx);
  if (/^(im|i am|we are) (too |so |really |freezing )?(cold|freezing)$/.test(s)) return parseOne('it is too cold', ctx);
  // Calendar questions
  if (/^(am i|are we|is \w+) (free|busy|doing anything)\b/.test(s) || /^what (time|day) (is|are) (my|our|the) (appointments?|meetings?|events?)\b/.test(s) || /^do (i|we) have (anything|plans|something)( on)?\b/.test(s)) {
    const d = parseDay(s, ctx.now);
    if (d) { const q = d.range || [d.date, d.date]; return { intent: 'calendar_list', from: ymd(q[0]), to: ymd(q[1]), label: d.label }; }
    return { intent: 'event_next' };
  }
  if (/^(whens|when's|when is|whats|what is) (my |our |the )?next (appointment|meeting|event|thing( on)?)$|^whats next$|^whats coming up$/.test(s)) return { intent: 'event_next' };
  if ((m = /^(?:add|put|book|schedule) (.+)$/.exec(s)) && repeatDays(s) && !/\b(list|light|lights)\b/.test(s)) {
    const rep = repeatDays(s), w = whenIn(m[1].replace(/\b(to|in|on) (the|my|our) (calendar|diary)\b/, ' '), ctx);
    if (w.rest && (rep.days.length === 1 || rep.days.length === 7)) {
      const d = new Date(ctx.now.getFullYear(), ctx.now.getMonth(), ctx.now.getDate(), 12);
      if (rep.days.length === 1) while (d.getDay() !== rep.days[0]) d.setDate(d.getDate() + 1);
      return { intent: 'tool', name: 'add_calendar_event', input: { title: cap(w.rest), date: ymd(d), start: parseTime(s.replace(/(\d)(am|pm)\b/g, '$1 $2'), '') ? w.time : undefined, repeat: rep.days.length === 7 ? 'daily' : 'weekly' } };
    }
  }
  // Shopping
  if ((m = /^(?:did (?:we|i|you|anyone) (?:add|put)|(?:have (?:we|i) got|is there)(?= .* list$)) (.+?)(?: (?:to|on) (?:the|my|our)(?: shopping)? list)?$/.exec(s)) && !/\b(on|off|time|email|message|internet|calendar)s?\b/.test(m[1])) return { intent: 'shop_has', item: splitItems(m[1])[0] || m[1] };
  if ((m = /^(?:i |we |ive |i have |weve |we have )?(?:got|bought|picked up) (?:the |some |more )?(?!(?:it|that|this|you|a|an|to|up|home)\b)(.+)$/.exec(s)) && splitItems(m[1]).length) return { intent: 'shop_tick', items: splitItems(m[1]), maybe: true };
  return null;
}

// The days in "every night", "on weekdays", "every Tuesday and Friday".
function repeatDays(s) {
  const DAY = '(?:' + DAYS.join('|') + ')s?', LISTED = DAY + '(?:(?: and|,)? ' + DAY + ')*';
  const m = new RegExp('\\b(?:(?:on )?(?:every|each) (?:single )?(day|night|morning|evening|afternoon|weekday|weekend|school night|' + LISTED + ')|(daily|nightly)|(?:on )?(weekdays|weekends|school nights))(?: (morning|evening|night|afternoon))?\\b').exec(s);
  if (!m) return null;
  const w = m[1] || m[2] || m[3];
  const days = /weekday/.test(w) ? [1, 2, 3, 4, 5] : /weekend/.test(w) ? [0, 6] : /school/.test(w) ? [0, 1, 2, 3, 4] : DAYS.some((d) => w.includes(d)) ? DAYS.map((d, i) => (w.includes(d) ? i : -1)).filter((i) => i >= 0) : [0, 1, 2, 3, 4, 5, 6];
  return { days, used: m[0], word: w + ' ' + (m[4] || '') };
}

function understand(text, ctx) {
  ctx = Object.assign({ devices: [], rooms: [], scenes: [], aliases: [], events: [], now: new Date() }, ctx || {});
  const s = normalise(text).replace(/^((and|but|so|ok|okay|hey|please|um|uh|oh|then|can you|could you) )+/, '').replace(/ please$/, '');
  let m;
  if ((m = NOTE.exec(String(text || '').trim().replace(/^(please|can you|could you) /i, '')))) return { intent: 'tool', name: 'add_note', input: { text: cap((m[1] && !/^(family|everyone|everybody|house)$/i.test(m[1]) ? cap(m[1]) + ': ' : '') + m[2]) } };
  if (/^(?:how (?:long|much)(?: time)?(?: is|s)?(?: left| to go)|how long to go)$/.test(s)) return { intent: 'timer_query' };
  if (/^(whats|what|which|show|list|tell me)\b.*\b(schedules?|scheduled|automations?)\b/.test(s)) return { intent: 'status_schedules' };
  if ((m = /^save (?:this|these|it|the (.+?)|how it is now)(?: lights?)?(?: now)? as (?:a scene (?:called|named) |the scene |scene )?(.+)$/.exec(s))) {
    const room = m[1] && findRoom(m[1], ctx), lights = ctx.devices.filter((d) => d.kind === 'light' && !d.hidden && !d.needs && (!room || d.room === room.room));
    if (lights.length) return { intent: 'tool', name: 'save_scene', input: { name: cap(m[2].replace(/ scene$/, '')), device_ids: ids(lights) } };
  }
  const onList = namedList(s, ctx);
  if (onList) return onList;
  const day = everyday(s, ctx);
  if (day) return day;
  const ev = eventAsked(s, ctx);
  if (ev) return ev;
  if (/\b(remind|note|calendar|diary)\b/.test(s)) return parseOne(text, ctx);
  const rep = repeats(s, ctx);
  if (rep) return rep;

  // "All the lights except the lounge lamp"
  if ((m = /^(.+?) (?:except|apart from|other than|besides|but not)(?: for)? (.+)$/.exec(s)) && DO_WORD.test(m[1])) {
    const tail = /^(.*?) (on|off)$/.exec(m[2]), all = parseOne(m[1] + (tail ? ' ' + tail[2] : ''), ctx), buts = (tail ? tail[1] : m[2]).split(/ (?:and|or) /).map((x) => named(x, ctx));
    if (!all.targets || buts.some((b) => !b)) return { intent: 'unknown', heard: s };
    const out = new Set([].concat(...buts.map((b) => ids(b.devices))));
    all.targets = all.targets.filter((id) => !out.has(id));
    if (!all.targets.length) return { intent: 'unknown', heard: s };
    all.label = (all.label || 'everything') + ' except ' + buts.map((b) => b.label).join(' and ');
    delete all.room;
    return all;
  }

  // "The lamp off and the heat pump on", "block the PS5 and dim the lights"
  const both = shared(s, ctx);
  if (both) return both;
  const bits = s.split(/ (?:and then|and also|and|then) /);
  if (bits.length > 1 && bits.length < 6) {
    // "...the lamp and the heat pump off": a piece with nothing to do belongs to its neighbour.
    const parts = [];
    for (const b of bits) { if (parts.length && (!doing(b) || !doing(parts[parts.length - 1]) || /\b(them|it|they)\b/.test(b))) parts[parts.length - 1] += ' and ' + b; else parts.push(b); }
    if (parts.length > 1) {
      const got = parts.map((p) => parseOne(p, ctx));
      const good = (x) => ACTS.test(x.intent) && x.on !== 'toggle';
      if (got.every(good)) return { intent: 'several', parts: got };
      // Two clear orders of which one isn't understood: not half of it.
      if (got.some(good) && parts.every((p) => /^(turn|switch|set|make|dim|block|unblock|open|play|add|tell|send|lock|start|stop)\b/.test(p))) return { intent: 'unknown', heard: s };
    }
  }
  const one = parseOne(text, ctx);
  // "...and sing a song": a piece that means nothing here.
  if (bits.length > 1 && /^(power|colour|brightness|volume|climate|client|internet|later|later_do)$/.test(one.intent) &&
    bits.some((b) => !doing(b) && !/\b(them|it|they|half|quarter|minutes?|seconds?)\b/.test(b) && !colourIn(b) && !named(b, ctx) && !findClients(b, ctx, true).hits.length)) return { intent: 'unknown', heard: s };
  return one;
}

function doing(p) {
  const c = colourIn(p);
  return DO_WORD.test(p) || (/\d ?(%|percent|degrees)/.test(p) && /[a-z]{3}/.test(p.replace(/percent|degrees/g, ''))) || (!!c && p.replace(c, ' ').replace(/\b(a|an|the|bit|of)\b/g, ' ').trim().length > 0);
}
// Devices called by name, room or kind; null when nothing was really named.
function named(x, ctx) {
  const t = resolveTargets(x, ctx, {});
  return t.devices.length && (t.named || t.room || (t.kinds && (t.kinds.size || t.kinds.length))) ? t : null;
}
// One order for several things: "turn off the lamp and the heat pump", "set the lamp and the shelf light to 30".
function shared(s, ctx) {
  const m = /^((?:turn|switch|shut) (?:on|off)|turn|switch|set|make|dim|brighten|block|unblock|pause)? ?(.+? and .+?)( (?:on|off|to .+|at .+|(?:in|for) (?:\d|an? |half ).*|until .+))?$/.exec(s);
  if (!m || !(m[1] || m[3])) return null;
  const items = m[2].split(/,? and |, /).filter(Boolean), kind = /\b(lights?|lamps?|tvs?|plugs?)$/.exec(items[items.length - 1]);
  if (items.length < 2 || items.some(doing)) return null;
  const net = /block|pause/.test(m[1] || '');
  const parts = [];
  for (let x of items) {
    if (!net) {
      let t = named(x, ctx);
      if (t && t.room && !t.named && kind && !kindsNamed(x)) { x += ' ' + kind[1]; t = named(x, ctx); } // "the kitchen and living room lights"
      if (!t) return null;
    }
    const p = parseOne(((m[1] || '') + ' ' + x + (m[3] || '')).trim(), ctx);
    if (!ACTS.test(p.intent) || p.on === 'toggle') return null;
    parts.push(p);
  }
  // The same thing for each: say it as one.
  const a = parts[0];
  if (parts.every((p) => p.intent === a.intent && p.targets && p.on === a.on && p.value === a.value && p.delta === a.delta && p.color === a.color)) {
    const out = Object.assign({}, a, { targets: Array.from(new Set([].concat(...parts.map((p) => p.targets)))), label: Array.from(new Set(parts.map((p) => p.label))).join(' and ') });
    delete out.room;
    return out;
  }
  if (parts.every((p) => p.intent === 'client' && p.block === a.block)) return Object.assign({}, a, { macs: [].concat(...parts.map((p) => p.macs)), names: [].concat(...parts.map((p) => p.names)) });
  return { intent: 'several', parts };
}
function kindsNamed(x) { return /\b(lights?|lamps?|tvs?|plugs?|speakers?)\b/.test(x); }

// An event that is already in the calendar: "when is the dentist", "move the dentist to Monday at 2", "cancel the dentist".
function eventAsked(s, ctx) {
  if (!(ctx.events || []).length) return null;
  const find = (q) => {
    const w = q.replace(/\b(the|my|our|a|an|appointment|event|from|off|on|in|calendar|diary|next)\b/g, ' ').split(' ').filter(Boolean);
    if (!w.length) return null;
    return ctx.events.find((e) => { const t = normalise(e.title).split(' '); return w.every((x) => t.some((y) => sameWord(x, y))); }) || null;
  };
  let m;
  if ((m = /^(?:when is|when's|whens|when are|what time is|what day is) (.+)$/.exec(s))) { const e = find(m[1]); return e ? { intent: 'event_when', event: e.id } : null; }
  if ((m = /^(?:cancel|delete|remove|take) (.+)$/.exec(s))) { const e = find(m[1]); return e && !/\b(list|timer|timers)\b/.test(s) ? { intent: 'tool', name: 'delete_calendar_event', input: { event_id: e.id, calendar_id: e.calendarId } } : null; }
  if ((m = /^(?:move|change|reschedule|shift|push|bring) (.+?) (?:to|for|back to|forward to) (.+)$/.exec(s))) {
    const e = find(m[1]), to = m[2].replace(/(\d)(am|pm)\b/g, '$1 $2');
    if (!e) return null;
    const day = parseDay(to, ctx.now), left = day ? to.replace(day.used, ' ') : to, t = parseTime(/^\s*\d/.test(left) ? 'at ' + left.trim() : left, day ? day.used : '');
    if (!day && !t) return { intent: 'unknown', heard: s, reason: 'calendar_when' };
    const input = { event_id: e.id, calendar_id: e.calendarId };
    if (day) input.date = ymd(day.date);
    if (t) input.start = t.time;
    return { intent: 'tool', name: 'update_calendar_event', input };
  }
  return null;
}

// "Every night at 8pm", "on weekdays at 7": a schedule, not something to do now.
function repeats(s, ctx) {
  const rep = repeatDays(s);
  if (!rep || /^(whats|what|is|are|when|who|how|show)\b/.test(s)) return null;
  const w = rep.word, days = rep.days;
  const rest = s.replace(rep.used, ' ').replace(/(\d)(am|pm)\b/g, '$1 $2').replace(/\s+/g, ' ').trim();
  const t = parseTime(rest.replace(/\bat \d+(\.\d+)? ?(%|percent|degrees)/g, ' '), w);
  if (!t) return { intent: 'unknown', heard: s, reason: 'repeat_when' };
  const inner = parse(rest.replace(t.used, ' ').replace(/\s+/g, ' ').trim(), ctx);
  if (!/^(power|colour|brightness|volume|climate|device|client|internet|scene)$/.test(inner.intent) || inner.on === 'toggle') return { intent: 'unknown', heard: s, reason: 'repeat_what' };
  return { intent: 'schedule', inner, time: t.time, days };
}

// "Set a timer to block the kids' devices in 20 minutes" is a block with a delay, not a timer that rings. And "lock the kids" is "block": there is no lock on a child's internet.
function blocking(s, ctx) {
  const m = /^(?:(?:can|could) you )?(?:(?:set|start|put|make|create|add|give) )?(.*?\btimer\b.*?) to ((?:un|b)?(?:lock|block)|pause|turn|switch) (.+)$/.exec(s);
  if (m) { const tail = m[2] + ' ' + m[3], secs = parseDelay(tail, ctx.now) ? 0 : parseDuration(m[1]); if (secs || parseDelay(tail, ctx.now)) s = tail + (secs ? secs % 60 ? ' in ' + secs + ' sec' : ' in ' + secs / 60 + ' minutes' : ''); }
  if (!(ctx.devices || []).some((d) => d.kind === 'internet') || !/\b(un)?(lock|block)\b/.test(s)) return s;
  const own = (ctx.devices || []).filter((d) => d.kind === 'internet').map((d) => normalise(d.name).split(' ')[0]).filter((w) => w.length > 2), who = new RegExp('\\b(?:kids?|children|internet|wifi|devices|phones?|tablets?|ipads?' + own.map((w) => '|' + w.replace(/[^a-z0-9]/g, '')).join('') + ')\\b');
  if (!who.test(s) || /\b(doors?|gate|garage)\b/.test(s)) return s;
  return s.replace(/\b(?:set|put|place|start) (?:an? |the )?(?:lock|block)(?: on| for| to)?\b/, 'block').replace(/\block\b/g, 'block').replace(/\bunlock\b/g, 'unblock');
}
function parseOne(text, ctx) {
  ctx = Object.assign({ devices: [], rooms: [], scenes: [], aliases: [], now: new Date() }, ctx || {});
  // "30 second timer" would otherwise be read as the ordinal "32nd".
  if (/\b(timers?|countdown)\b|\b(in|for) \S+([ -]\S+)?[ -]sec/i.test(String(text || ''))) text = String(text).replace(/\b(\d+|[a-z]+)[ -](seconds?|secs?)\b/gi, '$1 sec');
  const s = blocking(normalise(text).replace(/^((and|but|so|ok|okay|hey|please|um|uh|oh|then) )+/, ''), ctx);
  if (!s) return { intent: 'unknown', heard: '' };
  let m;

  // ---- Little things ----
  if (/^(help|what can (i|you) (say|do|ask)|what do you do|how do (i|you) use (this|you))\b/.test(s)) return { intent: 'help' };
  if (/^(whats|tell me) the time\b|^what time is it\b|^(the )?time$/.test(s)) return { intent: 'time' };
  if (/^(whats the date|whats todays date|what day is it|what is today)\b/.test(s)) return { intent: 'date' };
  if (/^(cancel|never ?mind|forget it|stop listening|nothing|no thanks)$/.test(s)) return { intent: 'cancel' };

  // ---- Timers ("set a 5 minute timer", "pasta timer for 12 minutes", "cancel the timer", "how long is left") ----
  if (/\b(timers?|countdown)\b/.test(s) && !/\b(heat|pump|heatpump|aircon|air con|conditioner|heater|heating)\b/.test(s)) {
    if (/^(cancel|stop|delete|clear|remove|turn off|kill|end|dismiss)\b/.test(s)) {
      const all = /\b(all|every|timers)\b/.test(s);
      const nm = /^(?:cancel|stop|delete|clear|remove|turn off|kill|end|dismiss) (?:the |my |our )?(?:all )?(?:(.+?) )?timers?$/.exec(s);
      return { intent: 'timer_cancel', all, label: nm && nm[1] && !/^(all|every|my|the)$/.test(nm[1]) ? nm[1] : '' };
    }
    if (/\b(how (long|much)|time left|left on|remaining|whats left|what is left)\b/.test(s)) return { intent: 'timer_query' };
    const secs = parseDuration(s);
    if (secs && /^(add|put|give) .*\b(to|on|onto) (the|my|our) /.test(s)) return { intent: 'timer_more', seconds: secs };
    if (secs) {
      const lm = /\b(?:a|an|the|my) ([a-z' ]+?) (?:timer|countdown)\b/.exec(s) || /\b(?:timer|countdown) (?:called|named) ([a-z' ]+?)(?: for| in|$)/.exec(s);
      let label = lm ? lm[1].replace(/\b(set|start|new|a|an|the|please|minute|minutes|second|seconds|hour|hours|\d+)\b/g, ' ').replace(/\s+/g, ' ').trim() : '';
      if (/^(\d|one|two|three)/.test(label)) label = '';
      return { intent: 'timer_set', seconds: secs, label };
    }
    return { intent: 'unknown', heard: s, reason: 'timer_how_long' };
  }

  // ---- Shopping list ----
  const LIST = '(the |my |our |a )?(shopping|grocery|groceries|grocer|shop)( list)?', ANY_LIST = '(?:' + LIST + '|the list|my list|our list)';
  if (new RegExp('^(whats|read|tell me|read out|what do we need|what is) ?(on |in )?' + LIST + '\\b|^what do (we|i) need\\b|^(read|show) ' + LIST).test(s)) {
    return { intent: 'shop_list', page: /^show\b/.test(s) ? 'shopping' : undefined };
  }
  if ((m = new RegExp('^(add|put|pop|chuck|stick|write) (.+?) (on|onto|to|in|into) ' + LIST + '$').exec(s)) ||
      (m = new RegExp('^(?:shopping|grocery) list (add)? ?(.+)$').exec(s)) ||
      (m = new RegExp('^()(.+?) (on|onto|to) ' + LIST + '$').exec(s)) ||
      (m = /^(add|put) (.+?) (?:(?:the|my|our) )?(?:shopping|grocery) list$/.exec(s))) {
    return { intent: 'shop_add', items: splitItems(m[2].replace(/^((and|but|so|at|add|then|um|uh) )+/, '')) };
  }
  if ((m = /^(we need|we are out of|were out of|we have run out of|we ran out of|need to buy|buy|get some|remind me to buy) (.+)$/.exec(s))) {
    return { intent: 'shop_add', items: splitItems(m[2]) };
  }
  if ((m = new RegExp('^(tick|check|cross|mark)( off)? (.+?)( off)?( (on|from|off) ' + LIST + ')?( as (done|bought|got))?$').exec(s)) ||
      (m = /^(i|we) (got|bought|have) (the )?(.+?)( now)?$/.exec(s)) && (m = [m[0], '', '', m[4]])) {
    return { intent: 'shop_tick', items: splitItems(m[3]) };
  }
  if ((m = new RegExp('^(remove|delete|take|cross out|scrub) (.+?) (from|off|out of) ' + ANY_LIST + '$').exec(s))) {
    return { intent: 'shop_remove', items: splitItems(m[2]) };
  }
  if (new RegExp('^(clear|empty) (the )?(ticked|done|bought)( items)?( from| on)? ?(' + LIST + ')?$').test(s)) return { intent: 'shop_clear' };

  if (new RegExp('^(clear|empty|wipe) (all of )?' + ANY_LIST + '$').test(s)) return { intent: 'shop_empty' };
  if ((m = new RegExp('^(?:do (?:we|i) need(?: any| more)?|(?:is|are) there(?: any)?|is|are) (?!(?:an? )?(?:jacket|coat|umbrella|raincoat|jumper)\\b)(.+?)(?: on ' + ANY_LIST + ')?$').exec(s)) && (/^do (we|i) need/.test(s) || new RegExp(' on ' + ANY_LIST + '$').test(s))) return { intent: 'shop_has', item: splitItems(m[1])[0] || m[1] };

  // ---- "Open the cameras", "Open Cam Feed" (the app, at its recordings) ----
  if (/^(?:open|show|show me|go to|bring up|take me to|launch|start)(?: up)?(?: me)? (?:the |my |our )?(?:cam|camera|cameras|can) ?feeds?(?: app)?$/.test(s)) return { intent: 'page', page: 'recordings' };
  if ((m = /^(?:open|show|show me|go to|bring up|take me to)(?: me)? (?:the |my |our )?(home|rooms|cameras?|calendar|email|emails|mail|shopping|music|youtube)(?: (?:page|screen|tab|list))?$/.exec(s)) && !/^show.*(calendar|shopping)/.test(s)) {
    return { intent: 'page', page: { camera: 'cameras', email: 'mail', emails: 'mail' }[m[1]] || m[1] };
  }

  // ---- Calendar ----
  const day = parseDay(s, ctx.now);
  if (/^(whats|what have (we|i) got|what do (we|i) have|anything|is there anything|do (we|i) have anything|whats happening|whats on|read|what is on|hows|show)\b/.test(s) &&
      (/\b(on|happening|got|have|calendar|planned|schedule|diary|anything|day|week|weekend)\b/.test(s)) &&
      !/\b(shopping|grocery|temperature|weather|tv|heat ?pump|heatpump|playing)\b/.test(s)) {
    const d = day || { date: new Date(ctx.now.getFullYear(), ctx.now.getMonth(), ctx.now.getDate(), 12), label: 'today' };
    const range = d.range || [d.date, d.date];
    return { intent: 'calendar_list', from: ymd(range[0]), to: ymd(range[1]), label: d.label, page: /^show\b/.test(s) ? 'calendar' : undefined };
  }
  if ((m = /^(add|put|book|schedule|make|create|pencil|note|remind (me|us) about)( in)? (an? )?(appointment|event|booking)? ?(for )?(.+)$/.exec(s)) &&
      (day || /\b(calendar|diary)\b/.test(s)) && !new RegExp(LIST).test(s)) {
    let rest = m[7].replace(/(\d)(am|pm)\b/g, '$1 $2');
    const time = parseTime(rest, day && day.used);
    if (day) rest = rest.replace(day.used, ' ');
    if (time) { const i = rest.indexOf(time.used); if (i >= 0) rest = rest.slice(0, i).replace(/\b(at|from|by) ?$/, ' ') + ' ' + rest.slice(i + time.used.length); }
    rest = rest.replace(/\b(to|on|in|into) (the |my |our )?(family )?(calendar|diary)\b/g, ' ')
      .replace(/\b(in the )?(morning|afternoon|evening|tonight)\b/g, ' ')
      .replace(/\b(on|at|for|the|an?|appointment)\s*$/g, ' ').replace(/^\s*(an?|the)\s+/, ' ').replace(/\s+/g, ' ').trim();
    rest = rest.replace(/\s+(on|at|for)$/, '').trim();
    if (rest && day) {
      return { intent: 'calendar_add', title: cap(rest), date: ymd(day.date), start: time ? time.time : null, label: day.label };
    }
  }
  if (/^(add|put|book) .*\b(calendar|diary)\b/.test(s)) return { intent: 'unknown', heard: s, reason: 'calendar_when' };
  if ((m = /^(add|put) (.+)$/.exec(s)) && !day && !/\b(scene|light|lights)\b/.test(s)) {
    // "add milk" on its own means the shopping list.
    const items = m[2].replace(/\s+(to|on) ((the|my|our) )?list$/, '').replace(/\s+((to|on|in) )?(the )?(shopping|grocery)( list)?$/, '');
    return { intent: 'shop_add', items: splitItems(items) };
  }

  // ---- Temperature and weather ----
  if (/\b(temperature|how (hot|cold|warm) is it|weather|is it (hot|cold|warm|raining)|how warm|how cold|how hot|humidity)\b/.test(s) &&
      /^(whats|what|how|is it|tell me|hows)\b/.test(s)) {
    const room = findRoom(s, ctx);
    const where = /\b(outside|out there|weather|raining)\b/.test(s) ? 'outside' : room ? 'room' : /\b(inside|in here|indoors|in the house)\b/.test(s) ? 'inside' : 'outside';
    return { intent: 'status_temp', where, room: room && room.room };
  }

  // ---- Is the X on? ----
  if ((m = /^(is|are) (.+?) (still )?(on|off|playing|running)$/.exec(s))) {
    const t = resolveTargets(m[2], ctx);
    if (t.devices.length) return { intent: 'status_device', targets: ids(t.devices), label: t.label };
  }

  // ---- What is blocked? ----
  if (/^(whats|what is|what|who is|whos|which|anything|is anything|is anyone|list|show)\b.*\bblocked\b/.test(s)) return { intent: 'status_blocked' };
  if ((m = /^(?:is|are) (.+?) (?:still |currently )?(blocked|unblocked|paused|online|offline|allowed)(?: .*)?$/.exec(s))) {
    const gr = resolveTargets(m[1], ctx, { filter: (d) => d.kind === 'internet' });
    if (gr.named && gr.devices.length) return { intent: 'status_blocked', targets: ids(gr.devices) };
    const f = findClients(m[1], ctx, true);
    if (f.hits.length) return { intent: 'status_blocked', macs: f.hits.map((c) => c.mac) };
  }

  // ---- Internet: a group ("block the kids at 8pm"), or one device on the Wi-Fi ("unblock the PS5") ----
  const netWord = /\b(internet|wifi|online)\b/.test(s), blockWord = /\b(block|unblock|ban|unban)\b/.test(s);
  if (netWord || blockWord) {
    const wait = parseDelay(s, ctx.now);
    const rest = (wait ? s.replace(/(\d)(am|pm)\b/g, '$1 $2').replace(wait.used, ' ') : s).replace(/\b(internet|wifi|online)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const resumeWord = /\b(resume|unpause|unblock|unban|restore|allow|give|back on|turn on|switch on|enable|reconnect|let)\b/.test(s);
    const pauseWord = /\b(pause|block|stop|cut|kill|turn off|switch off|disable|disconnect|ban|off)\b/.test(s);
    // "Is the internet on for the kids?" asks; it doesn't switch.
    if (/^(is|are|whats|which|who|did|does|do|was)\b/.test(s)) {
      const g = resolveTargets(rest, ctx, { filter: (d) => d.kind === 'internet' });
      return { intent: 'status_blocked', targets: g.named && g.devices.length ? ids(g.devices) : undefined };
    }
    if (/\bat (bed ?time|dinner ?time|lunch ?time|night)\b/.test(s) && !wait) return { intent: 'unknown', heard: s, reason: 'repeat_when' };
    if (pauseWord || resumeWord) {
      const on = resumeWord && !pauseWord;
      const when = { at: (wait && wait.atTime) || null, minutes: wait && !wait.forDuration ? wait.minutes : 0, seconds: wait && !wait.forDuration ? wait.seconds || wait.minutes * 60 : 0, forSeconds: wait && wait.forDuration ? wait.seconds || wait.minutes * 60 : 0 };
      const groups = resolveTargets(rest, ctx, { filter: (d) => d.kind === 'internet' });
      const f = findClients(rest, ctx, true);
      // A group's own name wins, unless a device was named in full ("Kids TV" while there is a group "Kids").
      const own = groups.named && groups.devices.length && !(f.hits.length === 1 && normalise(f.hits[0].name).split(' ').length > normalise(groups.devices[0].name).split(' ').length && findClients(rest, ctx, false).hits.length);
      if (!own && f.hits.length) return Object.assign({ intent: 'client', macs: f.hits.map((c) => c.mac), names: f.hits.map((c) => c.name), block: !on }, when);
      let devs = own ? groups.devices : [];
      if (!own) {
        if (f.options.length) return { intent: 'unknown', heard: s, reason: 'which_client', options: f.options.map((c) => c.name) };
        const all = ctx.devices.filter((d) => d.kind === 'internet' && !d.hidden);
        const said = rest.split(' ').filter((w) => w && !STOP_WORDS_CLIENT.has(w) && !/^(back|give|let|enable|disable|stop|again|everyone|everybody|house|whole|now|have)$/.test(w));
        if (said.length || !netWord) return { intent: 'unknown', heard: s, reason: 'no_client', what: said.join(' ') };
        devs = all.length === 1 ? all : [];
        if (!devs.length) return { intent: 'unknown', heard: s, reason: 'which_group', options: all.map((d) => d.name) };
      }
      return Object.assign({ intent: 'internet', targets: ids(devs), on, label: devs.map((d) => d.name).join(' and ') }, when);
    }
  }

  // ---- Security (Arlo modes) ----
  if ((m = /^(arm|disarm)\b/.exec(s)) || /\b(arm|disarm) (the )?(cameras|alarm|security)\b/.test(s)) {
    const sec = ctx.devices.filter((d) => d.kind === 'security' && !d.hidden);
    const disarm = /\bdisarm\b/.test(s);
    if (!sec.length) return { intent: 'unknown', heard: s, reason: 'no_security' };
    const dev = sec[0];
    const modes = (dev.info && dev.info.modes) || {};
    const want = Object.keys(modes).find((k) => (disarm ? /disarm|standby|off/i : /^(?!.*disarm).*(arm|away)/i).test(modes[k] + ' ' + k));
    if (!want) return { intent: 'unknown', heard: s, reason: 'no_mode' };
    return { intent: 'device', steps: [{ id: dev.id, action: 'mode', value: want }], say: dev.name + ' ' + (disarm ? 'disarmed' : 'armed'), label: dev.name };
  }

  // ---- Scenes ----
  const scene = findScene(s, ctx);
  const sceneVerb = /^(run|start|activate|play|do|set|go|begin|scene|it is|time for|lets do|lets have|switch to|turn on)\b/.test(s);
  if (scene && (scene.cover >= 0.6 || (sceneVerb && scene.cover >= 0.34))) {
    return { intent: 'scene', sceneId: scene.scene.id, name: scene.scene.name };
  }

  // ---- Later: "turn the heat pump off in an hour" ----
  const delay = parseDelay(s, ctx.now);
  let body = delay ? s.replace(/(\d)(am|pm)\b/g, '$1 $2').replace(delay.used, ' ').replace(/\s+/g, ' ').trim() : s;

  // ---- Devices ----
  const t = resolveTargets(body, ctx);

  // ---- "Turn off the PS5": on the Wi-Fi, but not something the hub can switch. Its internet is what can be stopped. ----
  if (!t.devices.length && (ctx.clients || []).length) {
    const off = /\b(pause|cut|kill|kick|disconnect|turn off|switch off|shut off|shut down|off)\b/.test(body), on = /\b(unpause|resume|restore|allow|reconnect|turn on|switch on|on)\b/.test(body);
    const f = off || on ? findClients(body, ctx, false) : { hits: [] };
    if (f.hits.length) return { intent: 'client', macs: f.hits.map((c) => c.mac), names: f.hits.map((c) => c.name), block: off, power: /\b(turn|switch|shut|off|on)\b/.test(body), at: delay && delay.atTime || null, minutes: delay && !delay.forDuration ? delay.minutes : 0, seconds: delay && !delay.forDuration ? (delay.seconds || delay.minutes * 60) : 0, forSeconds: delay && delay.forDuration ? delay.seconds || delay.minutes * 60 : 0 };
  }
  const toks = body.split(' ').filter(Boolean);
  const offWord = /\b(off|stop|kill|shut|disable|deactivate)\b/.test(body) && !/\bturn (it )?off the (music|tv)\b/.test('');
  const onWord = /\b(on|start|enable|activate)\b/.test(body);
  const toggleWord = /\btoggle\b/.test(body);

  if (!t.devices.length) {
    if (scene) return { intent: 'scene', sceneId: scene.scene.id, name: scene.scene.name };
    // "make it warmer" with one heat pump; "turn it up" / "louder" for the speaker that's playing.
    const pumps = ctx.devices.filter((d) => d.kind === 'climate' && !d.hidden);
    if (pumps.length && /\b(warmer|hotter|cooler|colder|too (hot|cold|warm))\b/.test(body)) {
      const up = /\b(warmer|hotter|too cold)\b/.test(body);
      return { intent: 'climate', id: pumps[0].id, change: { delta: up ? 1 : -1 }, label: pumps[0].name };
    }
    const players = ctx.devices.filter((d) => has(d, 'volume') && !d.hidden);
    const playing = players.filter((d) => d.state && d.state.playing);
    const player = playing.length ? playing : players.length === 1 ? players : [];
    if (player.length && !ctx._again && /\b(louder|quieter|softer|turn (it|that|the music) (up|down)|volume|mute|pause|resume|next|skip|play)\b/.test(body)) {
      return parse(body + ' on the ' + player[0].name, Object.assign({}, ctx, { _again: true }));
    }
    return unknown(s, ctx);
  }

  const devs = t.devices;
  const climate = devs.filter((d) => d.kind === 'climate');
  const lights = devs.filter((d) => has(d, 'brightness') || has(d, 'color') || has(d, 'effects'));
  const media = devs.filter((d) => has(d, 'volume') || has(d, 'playpause'));

  // Timer. "Make the lamp red in 5 minutes" is more than on or off: work out what is meant now, and do that then.
  if (delay && !delay.forDuration && !offWord && !ctx._later) {
    const inner = parseOne(body, Object.assign({}, ctx, { _later: true }));
    if (/^(colour|brightness|device|volume)$/.test(inner.intent) || (inner.intent === 'climate' && Object.keys(inner.change).some((k) => k !== 'on'))) return { intent: 'later_do', inner, seconds: delay.seconds || delay.minutes * 60, minutes: delay.minutes, at: delay.atTime || null, label: inner.label };
  }
  if (delay && !delay.forDuration) {
    const on = offWord ? false : onWord ? true : false;
    return withRoom(t, { intent: 'later', minutes: delay.minutes, seconds: delay.seconds || delay.minutes * 60, at: delay.atTime || null, targets: ids(devs), on, label: t.label });
  }

  // A fan: speed, auto, swing, night mode
  const fans = devs.filter((d) => has(d, 'fan'));
  if (fans.length && fans.length === devs.length) {
    const v = {}, num = numberIn(body), no = offWord || /\b(no|without|dont|stop)\b/.test(body), dev = fans[0], cur = Number((dev.state || {}).speed) || 5;
    if (/\b(swing|swinging|oscillate|oscillating|oscillation|rotate|rotating)\b/.test(body)) v.oscillate = !no;
    else if (/\b(night|quiet|sleep) ?(mode)?\b/.test(body)) v.night = !no;
    else if (/\b(auto|automatic)\b/.test(body)) v.auto = !no;
    else if (/\b(max|maximum|full|flat out|highest)\b/.test(body)) v.speed = 10;
    else if (/\b(lowest|minimum|min)\b/.test(body)) v.speed = 1;
    else if (num && num.n >= 1 && num.n <= 10) v.speed = Math.round(num.n);
    else if (/\b(faster|stronger|higher|up|harder)\b/.test(body)) v.speed = Math.min(10, cur + 2);
    else if (/\b(slower|softer|lower|down|weaker|gentler)\b/.test(body)) v.speed = Math.max(1, cur - 2);
    const say = v.speed ? ' speed ' + v.speed : v.auto != null ? (v.auto ? ' on auto' : ' auto off') : v.oscillate != null ? (v.oscillate ? ' swinging' : ' not swinging') : v.night != null ? ' night mode ' + (v.night ? 'on' : 'off') : '';
    if (say) return withRoom(t, { intent: 'device', steps: fans.map((d) => ({ id: d.id, action: 'fan', value: v })), say: t.label + say, label: t.label });
  }

  // Heat pump
  if (climate.length && climate.length >= devs.length / 2) {
    const dev = climate[0];
    const change = {};
    const num = numberIn(body);
    if (offWord && !/\bfan\b/.test(body)) return { intent: 'device', steps: [{ id: dev.id, action: 'power', value: false }], say: dev.name + ' off', label: dev.name };
    const exact = num && num.n >= 10 && num.n <= 32 ? num.n : null; // "down to 19"
    if (exact) change.targetTemperature = exact;
    else if (/\b(warmer|hotter|up|higher|increase|raise)\b/.test(body)) change.delta = num && num.n < 6 ? num.n : 1;
    else if (/\b(cooler|colder|down|lower|decrease|reduce)\b/.test(body) && !/\bcool(ing)? mode\b/.test(body)) change.delta = -(num && num.n < 6 ? num.n : 1);
    const modeM = /\b(heat|heating|cool|cooling|dry|dehumidify|dehumidifier|fan only|fan mode|auto|automatic)\b/.exec(body.replace(/\bheat ?pump\b|\bheatpump\b/g, ' '));
    if (modeM) change.mode = { heating: 'heat', cooling: 'cool', dehumidify: 'dry', dehumidifier: 'dry', 'fan only': 'fan', 'fan mode': 'fan', automatic: 'auto' }[modeM[1]] || modeM[1];
    const fanM = /\bfan (speed |level )?(to |on )?(quiet|low|medium|med|high|strong|auto|max)\b/.exec(body);
    if (fanM) change.fanLevel = { med: 'medium', max: 'strong' }[fanM[3]] || fanM[3];
    if (!Object.keys(change).length) {
      if (onWord || /\bwarm (it )?up\b/.test(s)) change.on = true;
      else if (toggleWord) return { intent: 'device', steps: [{ id: dev.id, action: 'toggle' }], label: dev.name };
      else return { intent: 'unknown', heard: s, reason: 'climate_what', label: dev.name };
    }
    return { intent: 'climate', id: dev.id, change, label: dev.name };
  }

  // A TV with a remote: play, pause, volume, mute and channel go through its remote keys.
  const tvs = devs.filter((d) => d.kind === 'tv' && d.info && Array.isArray(d.info.keys) && d.info.keys.length);
  if (tvs.length && tvs.length === devs.length && !offWord && !onWord) {
    const tv = tvs[0];
    let key = null, times = 1, say = null;
    if ((m = /\b(pause|stop)\b/.exec(body))) { key = tvKey(tv, /^(key_)?pause$/i) || tvKey(tv, /^(key_)?play$/i); say = 'paused'; }
    else if (/\b(play|resume)\b/.test(body)) { key = tvKey(tv, /^(key_)?play$/i); say = 'playing'; }
    else if (/\b(unmute|mute)\b/.test(body)) { key = tvKey(tv, /mute/i); say = /\bunmute\b/.test(body) ? 'unmuted' : 'muted'; }
    else if (/\bchannel\b/.test(body) && /\b(up|next)\b/.test(body)) { key = tvKey(tv, /^(key_)?ch(annel)?_?up$/i); say = 'next channel'; }
    else if (/\bchannel\b/.test(body) && /\b(down|back|previous)\b/.test(body)) { key = tvKey(tv, /^(key_)?ch(annel)?_?down$/i); say = 'previous channel'; }
    else if (/\b(louder|volume up|turn (it )?up|up)\b/.test(body)) { key = tvKey(tv, /vol(ume)?_?up/i); times = 3; say = 'louder'; }
    else if (/\b(quieter|softer|volume down|turn (it )?down|down)\b/.test(body)) { key = tvKey(tv, /vol(ume)?_?down/i); times = 3; say = 'quieter'; }
    if (/^(paused|playing)$/.test(say || '') && tv.brand === 'Fire TV') return { intent: 'device', steps: [{ id: tv.id, action: say === 'paused' ? 'pause' : 'play' }], say: tv.name + ' ' + say, label: tv.name }; // its button is both in one
    if (key) {
      const steps = [];
      for (let i = 0; i < times; i++) steps.push({ id: tv.id, action: 'key', value: key });
      return { intent: 'device', steps, say: tv.name + ' ' + say, label: tv.name };
    }
  }

  // Volume and play/pause
  if (media.length && /\b(volume|louder|quieter|softer|mute|unmute|turn (it )?(up|down)|up|down)\b/.test(body) && !lights.length) {
    const num = numberIn(body);
    let vol;
    if (/\bmute\b/.test(body) && !/\bunmute\b/.test(body)) vol = { value: 0 };
    else if (num && /\bvolume\b|%/.test(body)) vol = { value: Math.max(0, Math.min(100, num.n)) };
    else if (/\b(louder|up|unmute)\b/.test(body)) vol = { delta: 10 };
    else if (/\b(quieter|softer|down)\b/.test(body)) vol = { delta: -10 };
    if (vol) return withRoom(t, { intent: 'volume', targets: ids(media.filter((d) => has(d, 'volume'))), value: vol.value, delta: vol.delta, label: t.label });
  }
  if (media.length && (m = /\b(play|resume|pause|stop|next|skip)\b/.exec(body)) && !lights.length) {
    const a = { resume: 'play', stop: 'pause', skip: 'next' }[m[1]] || m[1];
    return { intent: 'device', steps: media.map((d) => ({ id: d.id, action: a })), say: t.label + (a === 'play' ? ' playing' : a === 'pause' ? ' paused' : ' skipped'), label: t.label };
  }

  // Lights: effect, colour, brightness ("turn off the tree" is just off, whatever else was said)
  if (lights.length && !(offWord && !onWord)) {
    const num = numberIn(body);
    let br = null;
    if (/\b(full|max|maximum|all the way up)\b/.test(body) || /\b100%/.test(body)) br = { value: 100 };
    else if (/\bhalf\b/.test(body)) br = { value: 50 };
    else if (num && (num.pct || /\b(dim|brightness|to|at|percent)\b/.test(body)) && num.n >= 1 && num.n <= 100) br = { value: num.n };
    else if (/\b(brighter|brighten|up|more)\b/.test(body) && !onWord) br = { delta: 20 };
    else if (/\b(darker|dimmer|down|lower|less)\b/.test(body) && !offWord) br = { delta: -20 };
    else if (/\bdim\b/.test(body)) br = { value: 30 };
    const level = br && br.value && /\b(percent|brightness|half|full|max|maximum|dim)\b|%/.test(body) ? br.value : null; // said along with a colour or an effect
    // Effect by name ("rainbow"), on the devices that have it.
    for (const d of lights.filter((x) => has(x, 'effects'))) {
      const e = effectMatch(d, toks, t.used);
      if (e) return { intent: 'device', steps: [{ id: d.id, action: 'effect', value: e.id }].concat(level && has(d, 'brightness') ? [{ id: d.id, action: 'brightness', value: level }] : []), say: d.name + ': ' + e.name + (level ? ' at ' + level + ' percent' : ''), label: d.name };
    }
    if ((m = /\beffect (number )?(\d+)\b/.exec(body))) {
      const d = lights.find((x) => has(x, 'effects'));
      const list = (d && d.state && d.state.effects) || [];
      const e = list[+m[2] - 1];
      if (d && e) return { intent: 'device', steps: [{ id: d.id, action: 'effect', value: e.id }], say: d.name + ': ' + e.name, label: d.name };
    }
    const colour = colourIn(body) || (/\bwarmer\b/.test(body) ? 'warm white' : /\b(cooler|colder|whiter)\b/.test(body) ? 'cool white' : null);
    if (colour) {
      const targets = lights.filter((x) => has(x, 'color'));
      if (targets.length) return withRoom(t, { intent: 'colour', targets: ids(targets), color: COLOURS[colour], colourName: colour, value: level || (br && br.value) || undefined, label: t.label });
      return { intent: 'unknown', heard: s, reason: 'no_colour', label: lights.length === 1 ? lights[0].name : t.label, plural: lights.length > 1 };
    }
    if (br) {
      const targets = lights.filter((x) => has(x, 'brightness'));
      if (targets.length) return withRoom(t, { intent: 'brightness', targets: ids(targets), value: br.value, delta: br.delta, label: t.label });
    }
  }

  // On / off
  if (offWord || onWord || toggleWord || t.named) {
    const on = toggleWord ? 'toggle' : offWord ? false : onWord ? true : 'toggle';
    if (!offWord && !onWord && !toggleWord && !t.named) return unknown(s, ctx);
    let targets = devs.filter((d) => has(d, 'onoff') || has(d, 'playpause'));
    if (!targets.length) targets = devs;
    const left = toks.filter((x, i) => !t.used.has(i) && !FILLER.has(x) && !KIND_OF_WORD[x] && !/^\d/.test(x));
    // "the kitchen fan" when there's no fan: say so rather than switch the whole kitchen.
    if (!t.named && left.length) return unknown(s, ctx, left.join(' '));
    // Just a name ("the porch light") — only if nothing else was asked.
    if (!offWord && !onWord && !toggleWord && left.length > 1) return unknown(s, ctx);
    // Someone's internet is never just flipped: on, off, or tell how it is.
    if (targets.every((d) => d.kind === 'internet')) return on === 'toggle' ? { intent: 'status_blocked', targets: ids(targets) } : { intent: 'internet', targets: ids(targets), on, at: null, minutes: 0, seconds: 0, forSeconds: 0, label: t.label };
    return withRoom(t, Object.assign({ intent: 'power', targets: ids(targets), on, label: t.label }, delay && delay.forDuration && on !== 'toggle' ? { forSeconds: delay.seconds || delay.minutes * 60 } : {}));
  }
  return unknown(s, ctx);
}

function tvKey(dev, re) {
  return dev.info.keys.find((k) => re.test(k)) || null;
}

function unknown(s, ctx, missing) {
  // Offer the closest name we know, to help when something was misheard.
  const toks = s.split(' ').filter((w) => !FILLER.has(w) && w.length > 2);
  let best = null;
  const names = ctx.devices.filter(CONTROLLABLE).map((d) => d.name).concat((ctx.scenes || []).map((x) => x.name));
  for (const n of names) {
    for (const w of distinctive(n)) {
      for (const t of toks) {
        const dist = editDistance(w, t);
        if (dist <= Math.max(2, Math.floor(w.length / 3)) && (!best || dist < best.dist)) best = { name: n, dist };
      }
    }
  }
  return { intent: 'unknown', heard: s, missing: missing || null, suggestion: best ? best.name : null };
}

function withRoom(t, o) { if (t.room) o.room = t.room; return o; }
function ids(devs) { return devs.map((d) => d.id); }
function cap(s) { return s.replace(/^./, (c) => c.toUpperCase()); }

function splitItems(s) {
  return String(s || '')
    .split(/\s*,\s*|\s+and\s+|\s+&\s+|\s+plus\s+|\s+also\s+/)
    .map((x) => x.replace(/^(some|a|an|the|more|another)\s+/, '').replace(/\s+(please|too|as well)$/, '').trim())
    .filter((x) => x && !/^(and|the|a)$/.test(x))
    .reduce((a, x) => a.concat(x.split(' ').length > 1 && x.split(' ').every((w) => BASICS.has(w)) ? x.split(' ') : [x]), []) // "milk eggs and bread", said without pauses
    .slice(0, 20)
    .map(cap);
}
const BASICS = new Set('milk bread eggs butter cheese bananas apples carrots potatoes onions tomatoes sugar flour bacon ham mince sausages yoghurt yogurt broccoli lettuce nappies'.split(' '));

// Words the speech recogniser should listen for, so it can't hear things that aren't commands.
const COMMAND_WORDS = ('hey alarm alarms wake reminders announce emails messages undo again snooze briefing front door driveway another extra online blocked playstation device devices swing speed faster slower remind reminder open calendar cameras bright red blue turn switch on off the a an my all every everything lights light lamp lamps please set to at in up down ' +
  'run start play pause stop next skip volume louder quieter mute unmute brighter dimmer darker dim brightness percent degrees ' +
  'heat pump heatpump aircon air con conditioner heater heating cool cooling dry fan auto mode warmer cooler hotter colder ' +
  'internet wifi for pause resume block unblock kids add put to create make called named lists delete shopping list grocery groceries tick off remove from clear ' +
  'what whats is on today tomorrow tonight morning afternoon evening this next week weekend calendar got have we need ' +
  'and of out yes no yeah yep nope cancel never mind help time date temperature weather outside inside how hot cold warm ' +
  'timer timers countdown second seconds colour color effect scene arm disarm cameras toggle full half max hour hours minute minutes an one in noon midday past quarter am pm ' +
  'lounge living room kitchen bedroom garden deck patio outside tv television speaker music plug socket ' +
  'can you could would i me us it its that be make change go do there').split(' ');
const NUMBER_WORDS = Object.keys(NUMBERS).concat(Object.keys(TENS), Object.keys(ORDINALS), ['hundred', 'point', 'and', 'half']);
const GROCERIES = ('milk bread eggs butter cheese yoghurt yogurt cream apples bananas oranges lemons limes avocados tomatoes potatoes ' +
  'onions garlic carrots lettuce spinach broccoli cucumber capsicum mushrooms pumpkin kumara corn peas beans rice pasta noodles flour ' +
  'sugar salt pepper oil olive coffee tea juice water chips crackers biscuits chocolate cereal oats honey jam peanut sauce tomato ' +
  'chicken beef mince lamb pork sausages bacon ham fish salmon tuna prawns tofu nuts toilet paper tissues paper towels dishwasher ' +
  'tablets detergent washing powder liquid soap shampoo conditioner toothpaste toothbrush deodorant nappies wipes dog cat food ' +
  'batteries bin bags foil wrap gladwrap ice cream frozen berries fruit veges vegetables wine beer lemonade coke soda sparkling ' +
  'mayo mayonnaise ketchup mustard vinegar spices herbs basil parsley coriander stock tins tinned soup bread rolls wraps buns pizza ' +
  'cake muffins snacks lollies sweets dishwashing hand wash sponge sponges cleaner spray').split(' ');

function vocabulary(ctx) {
  const words = new Set(COMMAND_WORDS.concat(NUMBER_WORDS, DAYS, MONTHS, GROCERIES, Object.keys(COLOURS).join(' ').split(' ')));
  const addName = (n) => String(n || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).forEach((w) => { if (w.length > 0) words.add(w); });
  for (const d of ctx.devices || []) { addName(d.name); addName(d.brand); }
  for (const r of ctx.rooms || []) addName(r);
  for (const g of ROOM_SYNONYMS) g.forEach(addName);
  for (const sc of ctx.scenes || []) addName(sc.name);
  for (const a of ctx.aliases || []) addName(a.name);
  for (const d of ctx.devices || []) for (const e of (d.state && d.state.effects) || []) addName(e.name);
  for (const w of ctx.extraWords || []) addName(w);
  return Array.from(words).filter(Boolean).sort();
}

module.exports = { wrongRoom, wordsToNumbers, findClients, parseDuration, parse, normalise, vocabulary, parseDay, parseTime, splitItems, COLOURS, _test: { sameWord, findRoom, resolveTargets } };
