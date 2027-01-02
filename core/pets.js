'use strict';
// "We have a dog, and on the doorbell it's being called a cat or a sheep. Can you make sure that is classed as a dog? Or could we even call that by its name?" (2 January 2027)
// The words about a recording stay as they were written. What they say about an animal is put right when they're shown, and the name of the family's own dog is put in then too: so a name that is changed is right everywhere at
// once. The name and what the dog looks like are only kept with the hub's other settings (nights.pet), typed in under Cam Feed -> Settings.
// The catch: a camera can't tell one pale dog from another, and at night it sees no colour at all. So every dog gets the name, unless Google (which is told what the dog looks like, never its name) or somebody here says it's another one.
const { sort } = require('./eye/which');
const STOCK = 'sheep|lamb|goat|horse|pony|cow|calf|alpaca|llama', CATS = 'cat|kitten', DOGS = 'dog|puppy', SURE = 1;
const LOOKS = '(?:(?:very|small|little|tiny|big|large|medium|medium-sized|young|old|white|whitish|cream|creamy|pale|light|tan|beige|gold|golden|blonde?|yellow|brown|black|dark|gr[ea]y|fluffy|furry|curly|woolly|shaggy|pet|[a-z]+-(?:haired|coated|colou?red)|(?:light|dark|cream|white)\\s+colou?red),?\\s+(?:and\\s+)?)*';
const DOG = new RegExp('(?<![\\w-])(?:(?:an?|the|one|their|his|her)\\s+)?' + LOOKS + '(?:dog|puppy|(?:golden|labra)?doodle|cockapoo|cavapoo|poodle|retriever|labrador|terrier|spaniel)(?![\\w-])', 'i');
// "A cat", "2 sheep" -> "a dog", "2 dogs"
function call(t, which, is) {
  const o = String(t).replace(new RegExp('(?<![\\w-])(?:(an?)\\s+|(\\d+|two|three|four|some)\\s+)?(' + which + ')(s?)(?![\\w-])', 'gi'), (all, one, many, was, s) => { const w = (one ? (is === 'animal' ? 'an ' : 'a ') : many ? many + ' ' : '') + is + (s || (many && !/^1$/.test(many)) ? 's' : ''); return /^[A-Z]/.test(all) ? w[0].toUpperCase() + w.slice(1) : w; });
  return o.replace(/(?<![\w-])((?:an?\s+)?(dog|cat|animal)),?\s+and\s+an?\s+\2(?![\w-])/i, '$1'); // (the same one, taken for two sorts)
}
// c: { what, told: Google's words, pet: { tell: more like a dog or a cat (core/eye/which.js), ours: Google says it's the dog of the house or not, mine: somebody here says so } }; home: { name, looks } of the dog of the house, or nothing
function right(c, home) {
  const t = c.what || '', p = c.pet || {}, known = p.tell !== undefined && p.tell !== null, is = known ? sort(p.tell, !!home) : ''; if (!t) return t; if (p.mine) return call(t, [STOCK, CATS, 'animal'].join('|'), 'dog');
  if (!c.told) return known ? call(t, [STOCK, CATS, DOGS, 'animal'].join('|'), is === 'pet' ? 'animal' : is) : home ? call(t, STOCK, 'dog') : t; // (the tablet's own words)
  return call(t, is === 'dog' && p.tell > SURE ? STOCK + '|' + CATS : home || is === 'dog' ? STOCK : 'nothing at all', 'dog');
}
// Is it the dog of the house, as far as anybody knows?
function ours(c, home) { const p = c.pet || {}; return !!(home && home.name) && (p.mine !== undefined ? p.mine : p.ours !== false && DOG.test(right(c, home))); }
function say(c, home) { const t = right(c, home); if (!ours(c, home)) return t; return DOG.test(t) ? t.replace(DOG, () => home.name) : t ? t + ' and ' + home.name : home.name; }
// What Google is told. Not the name: it's of no use there.
const HINT = ' A doorbell looks down on what stands close to it. From above, or without its head in the picture, a dog with a curly or woolly coat can look like a cat or a sheep; sheep, goats and horses don\'t come to a front door, so that is a dog.';
const hint = (home) => HINT + (home && home.looks ? ' The home has a dog of its own: ' + home.looks + '. "ours": true when a dog there is that one or may well be, false when it\'s plainly another.' : '');
const clean = (s, most) => String(s || '').replace(/[<>"\\\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most);
module.exports = { say, right, ours, hint, clean };
