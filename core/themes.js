'use strict';
// "All lights" in the Effect Lab (public/all.js): one theme for the whole house. Every kind of light plays one of its own effects in it, in colours that go together:
// a wall of rings, a row of triangles, a strip, and any other light with colours (which shows one at a time).
const designs = require('./designs'), lab = require('./lab');

// mood, key, name, about, rings, row, strip (adapters/tapo-effects.js), lamp (core/fx.js)
const LIST = [
  ['New Year', 'newyear', 'New Year\'s Eve', 'A countdown on the walls, firecrackers on the strips', 'New Year Countdown', 'Ten Nine Eight', 'firecracker', 'midnight'],
  ['New Year', 'fireworks', 'Fireworks', 'Dark, and then one burst of colour after the other', 'Midnight Fireworks', 'Sky Rockets', 'skyrocket', 'fireworks'],
  ['New Year', 'gold', 'Golden Night', 'Rich gold everywhere, glittering', 'Gold Rush', 'Champagne Pop', 'newyear', 'fizz'],
  ['Christmas', 'christmas', 'Christmas', 'Red, green and gold', 'Christmas Stars', 'Christmas Twist', 'tinsel', 'christmas'],
  ['Christmas', 'snow', 'White Christmas', 'Blue winter light, and snow falling', 'White Christmas', 'Snowy Night', 'snow', 'snow'],
  ['Christmas', 'peppermint', 'Peppermint', 'Red and white stripes, going round and round', 'Peppermint', 'Candy Roll', 'candycane', 'candy'],
  ['Christmas', 'sleigh', 'Sleigh Ride', 'Bells, a toy train and Santa\'s red', 'Sleigh Bells', 'Jingle Bells', 'toytrain', 'santa'],
  ['Calm', 'goodnight', 'Goodnight', 'Dim reds and embers, breathing slowly. Easy to fall asleep with', 'Off to Sleep', 'Night Night', 'sandman', 'sandman'],
  ['Calm', 'cosy', 'Cosy Evening', 'Orange, raspberry and a fire', 'Velvet', 'Lights Down Low', 'fireplace', 'fireplace'],
  ['Calm', 'sunset', 'Sunset', 'Orange, pink and violet, drifting by', 'Soft Sunset', 'Savannah Sunset', 'sunsetstrip', 'sunset'],
  ['Calm', 'moonlight', 'Moonlight', 'Deep blues, and now and then a falling star', 'Moon River', 'Mirror Lake', 'moonlight', 'tide'],
  ['Calm', 'candles', 'Candlelight', 'Little warm flames all over the house', 'Candlelight', 'Candle Row', 'lanternfest', 'candle'],
  ['Calm', 'romance', 'Romance', 'Red and pink, beating like a heart', 'Two Hearts', 'Love Beat', 'heartbeat', 'heart'],
  ['Calm', 'stillwater', 'Still Water', 'Blue and teal, hardly moving, in every room', 'Still Water', 'Pond at Dusk', 'stillwater', 'tide'],
  ['Calm', 'eveningsky', 'Evening Sky', 'Orange, rose and violet, very slowly', 'Evening Sky', 'Dusk over the Bed', 'eveningsky', 'dusky'],
  ['Calm', 'embers', 'Last Embers', 'What is left of the fire, glowing all over the house', 'Last Embers', 'Dying Fire', 'lastembers', 'hearth'],
  ['Calm', 'starry', 'Starry Night', 'Deep blue, and a star that comes up now and then', 'Starry Night', 'Night Sky', 'starrynight', 'moon'],
  ['Calm', 'lullaby', 'Lullaby', 'One long breath of violet and blue after the other', 'Lullaby', 'Counting Sheep', 'lullaby', 'lull'],
  ['Calm', 'forest', 'Forest', 'Moss, fern and pine. Quiet and green', 'Forest Bath', 'Forest Floor', 'forestbath', 'forest'],
  ['Calm', 'deepsleep', 'Deep Sleep', 'The darkest reds, all night long', 'Deep Sleep', 'All Night Long', 'deepsleep', 'sandman'],
  ['Nature', 'northern', 'Northern Lights', 'Green and violet curtains, waving', 'Aurora Borealis', 'Northern Night', 'ribbon', 'aurora'],
  ['Nature', 'ocean', 'Ocean', 'Waves rolling in, in every blue', 'Pacific', 'Blue Lagoon', 'lagoon', 'ocean'],
  ['Nature', 'falls', 'Waterfall', 'Water pouring down the walls and rushing along the strips', 'Huka Falls', 'Little Waterfall', 'rapids', 'tide'],
  ['Nature', 'volcano', 'Volcano', 'Glowing lava, sparks and fire', 'Volcano', 'Lion\'s Mane', 'fire', 'lava'],
  ['Nature', 'thunder', 'Thunderstorm', 'Dark blue clouds and sudden lightning', 'Storm at Sea', 'Rolling Thunder', 'lightning', 'thunder'],
  ['Nature', 'summer', 'Kiwi Summer', 'Sea, sand and sunset', 'Kiwi Summer', 'Beach Holiday', 'reef', 'sunset'],
  ['Nature', 'fireflies', 'Fireflies', 'Little lights in the dark, coming and going', 'Firefly Meadow', 'Glowworm Cave', 'riverbank', 'twinkle'],
  ['Lively', 'rainbow', 'Rainbow', 'Every colour there is', 'Rainbow Relay', 'Still Rainbow', 'rainbow', 'rainbow'],
  ['Lively', 'galaxy', 'Galaxy', 'Violet, pink and deep blue, full of stars', 'Milky Way', 'Stardust', 'galaxy', 'velvet'],
  ['Lively', 'warp', 'Hyperspace', 'Blue and violet light rushing past', 'Hyperspace', 'Warp Speed', 'warpspeed', 'tide'],
  ['Lively', 'games', 'Game Time', 'A dot eater, table tennis and a long snake', 'Dot Eater', 'Table Tennis', 'rainbowsnake', 'popart'],
  ['Lively', 'rugby', 'All Blacks', 'Black and white, for the big game', 'Silver Fern', 'Black and White', 'allblacks', 'thunder'],
  ['Party', 'disco', 'Disco', 'A mirror ball on the walls and a dance floor on the strips', 'Mirror Ball', 'Disco Night', 'dancefloor', 'disco'],
  ['Party', 'party', 'Party', 'Bursts of every colour', 'Supernova', 'Party Rockets', 'confetti', 'party'],
  ['Party', 'bass', 'Bass Drop', 'Bars and beats, jumping up and down', 'Stereo', 'Bass Drop', 'clash', 'popart'],
  ['Party', 'birthday', 'Birthday', 'Candles lit one by one, and blown out', 'Birthday Candles', 'Make a Wish', 'popcorn', 'candle'],
].map(([mood, key, name, about, rings, row, strip, lamp]) => ({ id: 'all:' + key, mood, name, about, plays: { rings: 'Hub ' + rings, row: 'Hub ' + row, strip: 'tapo:' + strip, lamp: 'fx:' + lamp } }));

// What kind of light it is here; null: not one for a theme (no colours, or a tree, which has better ones of its own).
function kindOf(dev, view) {
  if (dev.kind !== 'light' || dev.hidden || dev.needs || dev.adapter === 'twinkly' || !((view || dev).caps || []).includes('color')) return null;
  if (dev._panels && dev._panels.list.length > 1) return designs.layout(dev._panels.list, dev._panels.turn);
  return dev.adapter === 'nanoleaf' ? null : dev.info && dev.info.strip ? 'strip' : 'lamp';
}
function of(registry) {
  const lights = [], has = {};
  for (const dev of registry.list()) {
    const view = registry.publicView(dev), kind = kindOf(dev, view); if (!kind) continue;
    const places = /rings|row/.test(kind) ? designs.places(dev._panels.list, dev._panels.turn) : null, one = kind === 'lamp' || (kind === 'strip' && (view.state || {}).along === 'none');
    has[kind] = has[kind] || { one }; lights.push(Object.assign({ id: dev.id, kind, one: one || undefined }, places ? { svg: designs.canvas(places), places: places.map(designs.placed) } : null));
  }
  const list = LIST.map((t) => ({ id: t.id, name: t.name, about: t.about, mood: t.mood, by: 'hub', parts: Object.fromEntries(Object.keys(has).map((k) => [k, Object.assign({ id: t.plays[k] }, lab.look(t.plays[k], k, has[k].one, registry.tree))])) }));
  return { kind: 'all', lights, loved: lab.loved(), list };
}
module.exports = { LIST, kindOf, of };
