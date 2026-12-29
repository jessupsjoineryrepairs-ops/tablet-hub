'use strict';
// The short list of effects for the Tapo strips. "There's a lot of the same effect, just duplicated in different ways, like different colours" (30 December 2026): there were 146 to
// choose from. Now that colours and speed are chosen after tapping one (core/choices.js), one of each movement is enough. The others are only left out of the lists: whatever plays
// them (a schedule, a scene, a favourite, Nova by name) keeps playing exactly the same, and their colours are offered with the one that stands for them.
// SHOWN: [id, where in the list]; what follows are the ones that move the same way.
const SHOWN = [
  ['tapo:flowing', 'Calm', 'tapo:rainbow tapo:sunset tapo:ocean tapo:mermaid tapo:peacock tapo:lavender tapo:sunrise tapo:curtains tapo:meeting tapo:floss tapo:eveningsky tapo:warmhug tapo:starlitsea tapo:riverbank tapo:neon tapo:christmas tapo:noel tapo:blossom strip:rainbow strip:spring strip:valentines'],
  ['tapo:swell', 'Calm', 'tapo:tide tapo:ripples tapo:breath tapo:lagoon tapo:lullaby tapo:pohutukawa tapo:hills tapo:sunsetstrip tapo:sandman tapo:skyrocket strip:ocean strip:icicle'],
  ['tapo:silken', 'Calm', 'tapo:silkroad tapo:moonlight tapo:stillwater tapo:forestbath tapo:deepsleep tapo:newyear strip:hanukkah'],
  ['tapo:lanternfest', 'Calm', 'tapo:advent tapo:starrynight tapo:koi'],
  ['tapo:skylights', 'Nature', 'tapo:aurora tapo:northern tapo:jelly tapo:ribbon tapo:galaxy tapo:reef strip:aurora'],
  ['tapo:coals', 'Nature', 'tapo:embers tapo:fire tapo:fireplace tapo:lastembers tapo:river strip:flicker strip:cauldron'],
  ['tapo:twinkles', 'Nature', 'tapo:firefly tapo:snow tapo:sparkle tapo:glowworm tapo:fairylights strip:grandma strip:raindrop strip:haunted'],
  ['tapo:rapids', 'Nature', 'tapo:fizz'],
  ['tapo:meteors', 'Nature', 'tapo:rocket'],
  ['tapo:comets', 'Lively', 'tapo:comet tapo:racers tapo:sleigh tapo:warpspeed tapo:sparklers'],
  ['tapo:marching', 'Lively', 'tapo:train tapo:candycane tapo:bricks tapo:beachtowel tapo:allblacks tapo:toytrain tapo:midnight tapo:halftime tapo:wrapping tapo:dancefloor strip:candy'],
  ['tapo:crawler', 'Lively', 'tapo:rainbowsnake tapo:elves'],
  ['tapo:barberpole', 'Lively', 'tapo:candyrope tapo:tinsel'],
  ['tapo:runway', 'Lively', 'tapo:heartbeat'],
  ['tapo:morse', 'Lively', ''],
  ['tapo:theatre', 'Party', ''],
  ['tapo:laser', 'Party', 'tapo:neongrid tapo:lasershow tapo:clash'],
  ['tapo:glitter', 'Party', 'tapo:confetti'],
  ['tapo:firecracker', 'Party', 'tapo:popcorn tapo:lightning strip:christmas strip:lightning'],
  // All of it at once, one colour after the other
  ['fx:velvet', 'All at once', 'fx:dusky fx:sunset fx:rainbow fx:aurora fx:christmas fx:noel fx:planets fx:candy'],
  ['fx:tide', 'All at once', 'fx:lull fx:hearth fx:forest fx:lava fx:santa fx:ocean fx:snow fx:clouds fx:moon'],
  ['fx:candle', 'All at once', 'fx:fireplace'],
  ['fx:starlight', 'All at once', 'fx:twinkle fx:fizz'],
  ['fx:sunrise', 'All at once', ''],
  ['fx:sandman', 'All at once', ''],
  ['fx:heart', 'All at once', 'fx:waltz'],
  ['fx:lighthouse', 'All at once', 'fx:fireworks'],
  ['fx:thunder', 'All at once', ''],
  ['fx:disco', 'All at once', 'fx:party fx:popart fx:bulbs fx:steps fx:midnight fx:goal fx:police'],
  ['fx:tv', 'All at once', ''],
];
const FOLD = {}, SHELF = {}, LIKE = {}; // the one that stands for it; where the one is in the list; all that move like the one
for (const [id, shelf, l] of SHOWN) { SHELF[id] = shelf; LIKE[id] = l.split(' ').filter(Boolean); for (const x of LIKE[id]) FOLD[x] = id; }
// The list of a strip, with a note at each that is left out. One that shows a single colour at a time keeps TP-Link's own, which it can only do itself.
const mark = (list, along) => list.map((e) => (FOLD[e.id] && !(along === 'none' && /^strip:/.test(e.id)) ? Object.assign({}, e, { fold: FOLD[e.id] }) : e));
module.exports = { SHOWN, FOLD, SHELF, LIKE, mark };
