'use strict';
// Small questions Nova can answer by itself, at once and without the internet: sums, conversions, a coin, how long until Christmas, and
// the weather from the family's own station and forecast. Returns what to say, or null when it is for someone cleverer.
const { wordsToNumbers } = require('./intents');
const round = (n) => { const r = Math.abs(n) >= 100 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100; return String(r); };
const NUM = '(-?\\d+(?:\\.\\d+)?)';
const UNITS = {
  km: ['len', 1000, 'kilometres'], m: ['len', 1, 'metres'], cm: ['len', 0.01, 'centimetres'], mm: ['len', 0.001, 'millimetres'], mile: ['len', 1609.344, 'miles'], foot: ['len', 0.3048, 'feet'], inch: ['len', 0.0254, 'inches'], yard: ['len', 0.9144, 'yards'],
  kg: ['mass', 1000, 'kilograms'], g: ['mass', 1, 'grams'], pound: ['mass', 453.592, 'pounds'], ounce: ['mass', 28.3495, 'ounces'],
  l: ['vol', 1000, 'litres'], ml: ['vol', 1, 'millilitres'], cup: ['vol', 250, 'cups'], tbsp: ['vol', 15, 'tablespoons'], tsp: ['vol', 5, 'teaspoons'],
};
const NAMES = [[/^(km|kms|kilometres?|kilometers?|k's)$/, 'km'], [/^(m|metres?|meters?)$/, 'm'], [/^(cm|cms|centimetres?|centimeters?)$/, 'cm'], [/^(mm|mms|millimetres?|millimeters?)$/, 'mm'], [/^miles?$/, 'mile'], [/^(foot|feet|ft)$/, 'foot'], [/^(inch|inches)$/, 'inch'], [/^yards?$/, 'yard'],
  [/^(kg|kgs|kilos?|kilograms?)$/, 'kg'], [/^(g|grams?)$/, 'g'], [/^(lbs?|pounds?)$/, 'pound'], [/^(oz|ounces?)$/, 'ounce'], [/^(l|litres?|liters?)$/, 'l'], [/^(ml|mls|millilitres?|milliliters?)$/, 'ml'], [/^cups?$/, 'cup'], [/^(tbsp|tablespoons?)$/, 'tbsp'], [/^(tsp|teaspoons?)$/, 'tsp'],
  [/^(c|celsius|degrees celsius|centigrade)$/, 'C'], [/^(f|fahrenheit|degrees fahrenheit)$/, 'F']];
const unit = (w) => { const u = NAMES.find((x) => x[0].test(w)); return u && u[1]; };
const FEASTS = { christmas: [11, 25], 'christmas day': [11, 25], xmas: [11, 25], 'christmas eve': [11, 24], 'boxing day': [11, 26], 'new year': [0, 1], 'new years': [0, 1], 'new years day': [0, 1], 'new years eve': [11, 31], 'waitangi day': [1, 6], 'valentines day': [1, 14], 'anzac day': [3, 25], halloween: [9, 31], 'guy fawkes': [10, 5] };
const DAYN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function answer(text, o) {
  o = o || {};
  const now = o.now || new Date();
  const s = wordsToNumbers(String(text || '').toLowerCase().replace(/[?!,]/g, '').replace(/[’']/g, '').replace(/^(hey|ok|okay|please|so|um|and|can you|could you) /, '')).replace(/\s+/g, ' ').trim().replace(/ please$/, '');
  let m;
  if (/^(thanks|thank you|cheers|ta|good job|nice one|well done|good girl)( (nova|so much|very much|heaps))?$/.test(s)) return 'You\'re welcome!';
  if (/^(hi|hello|hiya|kia ora|gidday)( nova| there)?$/.test(s)) return 'Hi! What can I do for you?';
  if (/^how are you( (going|doing|today))*$/.test(s)) return 'I\'m great, thanks. What can I do for you?';
  if (/^(flip|toss) a coin$|^heads or tails$/.test(s)) return Math.random() < 0.5 ? 'Heads.' : 'Tails.';
  if (/^(roll|throw) (a|the|1) (dice|die)$/.test(s)) return 'It\'s a ' + (1 + Math.floor(Math.random() * 6)) + '.';
  if ((m = /^(?:pick|choose|give me) (?:a|1|any) (?:random )?number (?:between|from) (\d+) (?:and|to) (\d+)$/.exec(s))) { const a = Math.min(+m[1], +m[2]), b = Math.max(+m[1], +m[2]); return (a + Math.floor(Math.random() * (b - a + 1))) + '.'; }

  // Sums
  const q = s.replace(/^(whats|what is|how much is|calculate|work out) /, '').replace(/ ?percent/g, '%').replace(/ (equals|equal to)$/, '');
  if ((m = new RegExp('^' + NUM + ' ?% (?:of|off) \\$?' + NUM + '$').exec(q))) { const p = m[1] / 100 * m[2]; return / off /.test(q) ? round(m[2] - p) + '.' : 'It\'s ' + round(p) + '.'; }
  if ((m = new RegExp('^(?:the )?square root of ' + NUM + '$').exec(q)) && +m[1] >= 0) return 'It\'s ' + round(Math.sqrt(+m[1])) + '.';
  if ((m = /^half (?:of )?(\d+(?:\.\d+)?)$/.exec(q))) return 'It\'s ' + round(m[1] / 2) + '.';
  {
    const e = q.replace(/multiplied by|times| x /g, ' * ').replace(/divided by| over /g, ' / ').replace(/plus/g, ' + ').replace(/minus|take away/g, ' - ').replace(/\s+/g, ' ').trim();
    if (/^-?\d+(\.\d+)?( [*/+-] -?\d+(\.\d+)?){1,6}$/.test(e)) {
      const t = e.split(' ').map((x, i) => (i % 2 ? x : +x)); // × and ÷ first, then + and −
      for (let i = 1; i < t.length;) if (t[i] === '*' || t[i] === '/') { if (t[i] === '/' && t[i + 1] === 0) return 'You can\'t divide by zero.'; t.splice(i - 1, 3, t[i] === '*' ? t[i - 1] * t[i + 1] : t[i - 1] / t[i + 1]); } else i += 2;
      let v = t[0]; for (let i = 1; i < t.length; i += 2) v += t[i] === '+' ? t[i + 1] : -t[i + 1];
      return 'It\'s ' + round(v) + '.';
    }
  }
  // "5 miles to km", "how many grams in a cup" (only the same kind of thing: grams in a cup depends what is in it)
  let n, from, to;
  if ((m = new RegExp('^(?:convert )?' + NUM + ' ?(.+?) (?:to|in|into) (.+)$').exec(q))) { n = +m[1]; from = unit(m[2]); to = unit(m[3]); }
  else if ((m = new RegExp('^how many (.+?) (?:are )?(?:in|is) (?:(a|an)|' + NUM + ') ?(.+)$').exec(s))) { to = unit(m[1]); n = m[3] ? +m[3] : 1; from = unit(m[4]); }
  if (from && to && from !== to) {
    if (from === 'C' && to === 'F') return round(n * 9 / 5 + 32) + ' degrees Fahrenheit.';
    if (from === 'F' && to === 'C') return round((n - 32) * 5 / 9) + ' degrees Celsius.';
    const a = UNITS[from], b = UNITS[to];
    if (a && b && a[0] === b[0]) return round(n * a[1] / b[1]) + ' ' + b[2] + '.';
  }

  // Days until
  if ((m = /^(?:how (?:many (?:days|sleeps)|long)(?: is it| are there)?(?: until| till| til| to)|when is|when s|whens|what day is) (.+)$/.exec(s)) && FEASTS[m[1]]) {
    const f = FEASTS[m[1]], t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let d = new Date(now.getFullYear(), f[0], f[1]); if (d < t0) d = new Date(now.getFullYear() + 1, f[0], f[1]);
    const k = Math.round((d - t0) / 86400000), name = m[1].replace(/^./, (c) => c.toUpperCase());
    if (/^(when|what)/.test(s)) return k === 0 ? name + ' is today!' : name + ' is on a ' + DAYN[d.getDay()] + ', ' + (k === 1 ? 'tomorrow' : 'in ' + k + ' days') + '.';
    return k === 0 ? 'It\'s today!' : k === 1 ? 'Just one more sleep!' : k + ' days.';
  }
  if (o.lightning && /\b(lightning|thunder|thunderstorms?)\b/.test(s) && /^(is there|is the|any|are there|whats|hows|how (close|far)|where|will there be|is it)\b/.test(s) && !/\b(tomorrow|tonight|week|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(s)) return o.lightning;
  return weather(s, o.weather, now, o.rain, o.ahead);
}

// What the radar and the gauge say about the next hours ("Rain in 25 min", core/radar.js), as an answer to "will it rain?". It knows better than the forecast's percentages.
function soon(t) {
  let m; t = String(t || '');
  if (/^stopping soon/i.test(t)) return 'It\'s raining, but it should stop soon.';
  if ((m = /^(.+) now$/.exec(t))) return 'Yes, ' + (/^(raining|spitting)$/i.test(m[1]) ? 'it\'s ' : 'there\'s ') + m[1].toLowerCase() + ' now.';
  if ((m = /^(.+?) (?:in (\d+) min|any minute|in an hour)$/.exec(t))) return 'Yes, ' + (/^spitting$/i.test(m[1]) ? 'a bit of spitting' : m[1].toLowerCase()) + (m[2] ? ' in about ' + m[2] + ' minutes' : /minute$/.test(t) ? ' any minute now' : ' in about an hour') + '.';
  if ((m = /^Rain in (an hour|\d+ hours?)\?$/.exec(t))) return 'Maybe, in about ' + m[1] + '.';
  if (/^(light )?rain about$/i.test(t)) return 'It might. There\'s ' + t.toLowerCase() + ', but none on its way here that I can see.';
  return /^(might|showers about|drizzle on)/i.test(t) ? 'It might, quite soon.' : /^dry for/i.test(t) ? 'Not for the next three hours.' : '';
}

function weather(s, w, now, rain, ahead) {
  if (!/\b(weather|forecast|rain|raining|rainy|umbrella|raincoat|jacket|coat|windy|wind|humid|humidity|sunny|(how|hot|cold|warm)\b.*\b(today|tomorrow|outside|will it)|will it get|temperature (tomorrow|today))\b/.test(s)) return null;
  if (/\b(set|turn|make|switch|remind|add|play|put|open|show|in (?!the (morning|afternoon|evening))[a-z]{4,})\b/.test(s)) return null; // somewhere else, or not a question
  const d = w && w.data;
  if (!d || d.temp == null) return null;
  const f = d.forecast || {}, r = (x) => Math.round(x), days = f.days || [];
  const day = /\btomorrow\b/.test(s) ? 1 : DAYN.findIndex((x) => s.includes(x.toLowerCase())) >= 0 ? ((DAYN.findIndex((x) => s.includes(x.toLowerCase())) - now.getDay() + 7) % 7) : 0;
  if (/\b(week|weekend|next)\b/.test(s)) return days.length > 1 ? days.slice(0, 5).map((x) => x.name + ' ' + (x.high != null ? r(x.high) : '?') + (/rain|storm|shower/.test(x.icon || '') ? ' with rain' : '')).join(', ') + '.' : null;
  if (day) {
    const x = days.find((y) => y.name === DAYN[(now.getDay() + day) % 7].slice(0, 3));
    if (!x) return null;
    const wet = /rain|storm|shower/.test(x.icon || ''), name = day === 1 ? 'Tomorrow' : DAYN[(now.getDay() + day) % 7];
    if (/rain|umbrella|coat/.test(s)) return wet ? 'Yes, it looks like rain ' + (day === 1 ? 'tomorrow' : 'on ' + name) + '.' : 'No rain forecast ' + (day === 1 ? 'tomorrow' : 'on ' + name) + '.';
    return name + ': a high of ' + (x.high != null ? r(x.high) : 'about the same') + (x.low != null ? ' and a low of ' + r(x.low) : '') + (wet ? ', with rain' : '') + '.';
  }
  const chance = f.rainChance;
  if (/humid/.test(s)) return d.humidity != null ? 'The humidity is ' + r(d.humidity) + ' percent.' : null;
  if (/wind/.test(s)) return d.wind == null ? null : (d.wind < 6 ? 'It\'s calm' : d.wind < 25 ? 'A bit of a breeze' : 'Yes, it\'s windy') + ': ' + r(d.wind) + ' kilometres an hour' + (d.gust > d.wind + 5 ? ', gusting ' + r(d.gust) : '') + '.';
  const near = soon(rain), later = /^Not/.test(near) && chance >= 30 ? ' Later on there\'s a ' + chance + ' percent chance.' : '';
  // Nothing on its way by the radar: then what the radar, the gauges and seven forecasts come to together (core/raincast.js).
  if (/rain|umbrella|coat/.test(s) && ahead && ahead.text && (!near || /^Not/.test(near)) && !/\b(later|tonight|this (morning|afternoon|evening))\b/.test(s)) return ahead.text;
  if (/rain|umbrella|coat/.test(s) && near && !/\b(later|tonight|this (afternoon|evening))\b/.test(s)) return near + later;
  if (/rain|umbrella|coat/.test(s)) return d.rainRate ? 'Yes, it\'s raining now.' : chance == null ? 'It isn\'t raining now.' : chance >= 60 ? 'Yes, probably: a ' + chance + ' percent chance of rain.' : chance >= 30 ? 'Maybe: a ' + chance + ' percent chance of rain.' : 'Probably not, only a ' + chance + ' percent chance.';
  if (/jacket/.test(s)) return (d.temp < 15 ? 'Yes, take one' : d.temp < 19 ? 'A light one, maybe' : 'No, you\'ll be fine') + ': it\'s ' + r(d.temp) + ' degrees' + (chance >= 50 ? ', and it might rain' : '') + '.';
  const here = /^(Yes, (it's|there's)|It's raining)/.test(near), wet = here ? (/spitting/.test(near) ? ' and spitting' : ' and raining') : d.rainRate ? ' and raining' : '', next = here ? '' : near.replace(/^(Yes|Maybe), (.)/, (a, w, c) => (w === 'Yes' ? c.toUpperCase() : 'Maybe rain ' + c)).replace('It might,', 'It might rain,');
  return 'It\'s ' + r(d.temp) + ' degrees outside' + (d.feelsLike != null && Math.abs(d.feelsLike - d.temp) >= 2 ? ', feels like ' + r(d.feelsLike) : '') + wet + '.' +
    (f.high != null ? ' A high of ' + r(f.high) + (f.text && !f.night ? ', ' + f.text.toLowerCase() : '') + (chance != null && (!near || /^Not/.test(near)) ? ', ' + chance + ' percent chance of rain' : '') + '.' : '') + (next && !/^Not/.test(next) ? ' ' + next : '');
}
module.exports = { answer };
