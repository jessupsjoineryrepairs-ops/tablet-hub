'use strict';
// Lighting effects made for Tapo LED strips. Colours are [hue 0-360, saturation 0-100, brightness 0-100]; "sequence" = one colour after
// the other, "random" = picked at random. They were first sent to the strips as effects of their own: the real strips said yes to that and then
// stayed on one pale colour. So the hub plays them (player below, core/fx.js): the whole strip changes colour together.
// What is built into the strips themselves is in tapo-official.js.

const { hsvToRgb, rgbToHex, rgbToHsv } = require('../core/color');
const E = require('../public/effects.js');
const official = require('./tapo-official');

const seq = (name, colors, o) => ({ name, type: 'sequence', sequence: colors, transition: 1500, duration: 0, spread: 8, direction: 1, repeat_times: 0, segments: [0], expansion_strategy: 1, ...o });
const rnd = (name, o) => ({ name, type: 'random', duration: 0, transition: 600, fadeoff: 500, segments: [0], expansion_strategy: 1, ...o });

const ALONG = 1, OUT = 3, IN = 4;

const EFFECTS = {
  // Soft ones.
  meeting: seq('Violet and Gold', [[275, 100, 90], [320, 95, 100], [38, 95, 100], [320, 95, 60], [265, 100, 35]], { transition: 800, spread: 5, direction: IN, about: 'Violet and gold, turn about' }),
  curtains: seq('Red Velvet', [[348, 100, 100], [18, 100, 100], [40, 90, 100], [230, 100, 45], [250, 100, 30]], { transition: 800, spread: 5, direction: OUT, about: 'Theatre reds and amber, then night blue' }),
  ripples: seq('Raindrop Ripples', [[185, 90, 100], [200, 100, 55], [215, 100, 20], [215, 100, 12], [200, 100, 40]], { transition: 800, spread: 3, direction: OUT, about: 'Drops lighting up a dark pool' }),
  tide: seq('Moon Tide', [[235, 100, 30], [225, 90, 70], [200, 60, 100], [180, 80, 80], [230, 100, 45]], { transition: 1000, spread: 6, direction: IN, about: 'Light blue and navy water coming in' }),
  mermaid: seq('Mermaid', [[170, 85, 100], [185, 70, 90], [265, 75, 95], [310, 65, 100], [200, 90, 80]], { transition: 900, spread: 6, direction: IN, about: 'Sea green, violet and pink' }),
  peacock: seq('Peacock', [[178, 100, 90], [150, 100, 80], [225, 100, 100], [280, 90, 80], [45, 95, 100]], { transition: 800, spread: 5, direction: OUT, about: 'Teal, royal blue and a flash of gold' }),
  blossom: seq('Cherry Blossom', [[340, 60, 100], [335, 30, 100], [350, 80, 90], [110, 55, 60], [340, 50, 100]], { transition: 1000, spread: 5, direction: IN, about: 'Pinks with a little spring green' }),
  river: seq('Lava River', [[0, 100, 60], [12, 100, 100], [35, 100, 100], [8, 100, 90], [0, 100, 25]], { transition: 900, spread: 5, direction: ALONG, about: 'Glowing red and orange, slowly' }),
  koi: seq('Koi Pond', [[188, 100, 45], [192, 100, 35], [20, 100, 100], [30, 25, 100], [188, 100, 45], [195, 100, 30], [185, 100, 40], [15, 100, 100], [190, 100, 35]], { transition: 700, spread: 3, direction: ALONG, about: 'Orange and white fish passing through teal' }),
  lavender: seq('Lavender Field', [[268, 60, 90], [285, 45, 100], [320, 40, 100], [120, 45, 50], [260, 75, 80]], { transition: 1100, spread: 6, direction: ALONG, about: 'Lilac, soft pink and sage, calm' }),
  sunrise: seq('Tequila Sunrise', [[345, 100, 90], [10, 100, 100], [28, 100, 100], [45, 90, 100], [28, 100, 100], [10, 100, 100]], { transition: 1000, spread: 6, direction: ALONG, about: 'Raspberry melting into orange and gold' }),
  breath: seq('Slow Breath', [[190, 90, 100], [190, 95, 14], [262, 85, 100], [262, 95, 14], [330, 80, 100], [330, 95, 14]], { transition: 1000, spread: 7, direction: ALONG, about: 'One colour breathes in and out, then the next' }),
  embers: rnd('Glowing Embers', { hue_range: [0, 26], saturation_range: [92, 100], brightness_range: [15, 90], transition: 1400, fadeoff: 1000, about: 'What is left of the fire, glowing here and there' }),
  firefly: rnd('Firefly Night', { hue_range: [52, 95], saturation_range: [70, 100], brightness_range: [5, 90], transition: 1200, fadeoff: 1000, about: 'Little yellow-green glows in the dark' }),
  jelly: rnd('Jellyfish', { hue_range: [185, 315], saturation_range: [65, 100], brightness_range: [25, 100], transition: 1500, fadeoff: 1100, about: 'Blue, violet and pink drifting in deep water' }),
  snow: rnd('Soft Snow', { hue_range: [200, 220], saturation_range: [0, 35], brightness_range: [20, 100], transition: 1300, fadeoff: 1000, about: 'Cool white and pale blue, falling gently' }),

  // Not soft at all: dark gaps and quick jumps.
  racers: seq('Race Cars', [[0, 100, 100], [0, 100, 30], [0, 0, 0], [0, 0, 0], [0, 0, 0], [210, 100, 100], [210, 100, 30], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { transition: 180, spread: 1, direction: ALONG, about: 'A red one flashes past, then a blue one' }),
  sleigh: seq('Santa\'s Sleigh', [[0, 100, 100], [35, 100, 100], [40, 90, 60], [40, 80, 25], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { transition: 260, spread: 1, direction: ALONG, about: 'A red nose, then a trail of gold dust' }),
  train: seq('Colour Train', [[0, 100, 100], [45, 100, 100], [120, 100, 100], [200, 100, 100], [290, 100, 100]], { transition: 600, spread: 1, direction: ALONG, about: 'One bright colour after the other' }),
  clash: seq('Sparks', [[190, 100, 100], [200, 100, 30], [0, 0, 0], [0, 0, 0], [25, 100, 100], [15, 100, 30], [0, 0, 0], [0, 0, 0]], { transition: 220, spread: 1, direction: IN, about: 'Icy blue and orange flashes' }),
  popcorn: rnd('Popcorn', { hue_range: [28, 52], saturation_range: [30, 100], brightness_range: [0, 100], transition: 120, fadeoff: 350, about: 'Quick warm pops' }),
  confetti: rnd('Confetti', { hue_range: [0, 360], saturation_range: [85, 100], brightness_range: [20, 100], transition: 250, fadeoff: 300, about: 'Any colour next, jumping about' }),

  rainbow: seq('Rainbow Flow', [[0, 100, 100], [60, 100, 100], [120, 100, 100], [180, 100, 100], [240, 100, 100], [300, 100, 100]], { transition: 700, spread: 7 }),
  aurora: seq('Aurora Dance', [[130, 100, 90], [165, 90, 100], [200, 80, 90], [265, 90, 90], [290, 80, 80], [165, 90, 100]], { transition: 900, spread: 6, direction: 4 }),
  ocean: seq('Deep Ocean', [[190, 100, 70], [205, 100, 100], [225, 90, 80], [175, 90, 100], [210, 70, 60]], { transition: 800, spread: 6 }),
  sunset: seq('Sunset Glow', [[8, 100, 90], [20, 100, 100], [35, 95, 100], [330, 90, 85], [285, 85, 70], [20, 100, 100]], { transition: 1000, spread: 7 }),
  neon: seq('Neon Rave', [[320, 100, 100], [180, 100, 100], [55, 100, 100], [280, 100, 100]], { transition: 450, spread: 4 }),
  candycane: seq('Candy Cane', [[0, 100, 100], [0, 0, 100], [0, 100, 100], [0, 0, 100]], { transition: 900, spread: 3, direction: 1 }),
  christmas: seq('Christmas Chase', [[0, 100, 100], [120, 100, 85], [42, 100, 100], [0, 0, 100], [120, 100, 85]], { transition: 1200, spread: 5 }),
  noel: seq('Christmas Glow', [[0, 100, 100], [28, 100, 100], [125, 100, 100], [28, 100, 100]], { transition: 900, spread: 5 }),
  fire: rnd('Fire', { hue_range: [0, 32], saturation_range: [85, 100], brightness_range: [45, 100], transition: 350, fadeoff: 400 }),
  lightning: rnd('Lightning Storm', { hue_range: [200, 240], saturation_range: [0, 35], brightness_range: [8, 100], transition: 70, fadeoff: 350 }),
  sparkle: rnd('Starry Sparkle', { hue_range: [30, 60], saturation_range: [0, 40], brightness_range: [10, 100], transition: 900, fadeoff: 900 }),
  northern: rnd('Northern Lights', { hue_range: [140, 300], saturation_range: [70, 100], brightness_range: [40, 100], transition: 1300, fadeoff: 900 }),
  comet: seq('Comet Chase', [[30, 100, 100], [15, 100, 100], [0, 100, 60], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], { spread: 1, transition: 300 }),
  heartbeat: seq('Heartbeat', [[350, 100, 100], [350, 100, 10]], { spread: 10, transition: 400 }),
};

const since = (day, all) => { for (const k of Object.keys(all)) all[k].since = day; return all; }; // the Lab shows them as new for a while
// The newer ones are made with the movements people build theirs with (public/effects.js), so the Lab can open them and change them.
const lane = (mood, name, about, move, colors, speed, o) => {
  const mine = Object.assign({ for: 'strip', move, colors, speed }, o), r = E.along(mine);
  return seq(name, r.list.map((c) => { const x = rgbToHsv(c[0], c[1], c[2]); return [Math.round(x.h) % 360, Math.round(x.s * 100), Math.round(x.v * 100)]; }), { transition: r.step, spread: r.wide, direction: r.back ? IN : ALONG, about, mine, mood, fresh: true });
};
Object.assign(EFFECTS, {
  rocket: lane('Lively', 'Rocket Trail', 'A bright head with a long tail, cooling from gold to deep red', 'trail', ['#ffc83c', '#ff5a00', '#c80028', '#3c0050'], 6),
  meteors: lane('Nature', 'Meteor Shower', 'Blue and violet ones, big and small, over a dark sky', 'meteors', ['#3c8cff', '#78c8ff', '#6450ff'], 6),
  laser: lane('Party', 'Laser Tag', 'Red and green shots through a low blue', 'laser', ['#001eff', '#ff0032', '#00ff64'], 6),
  runway: lane('Lively', 'Pulse Line', 'Two quick beats running along, blue, then pink', 'pulse', ['#00c8ff', '#ff00b4'], 6),
  theatre: lane('Party', 'Theatre Lights', 'Amber and red bulbs running round the sign', 'marquee', ['#ff9600', '#ff0028'], 6),
  glowworm: lane('Nature', 'Glowworm Cave', 'Tiny blue-green lights here and there, moving slowly', 'fairy', ['#00ffb4', '#00b4ff', '#3cffd2', '#00505a'], 2),
  fireplace: lane('Calm', 'Fireplace', 'Orange and red spots, glowing and fading', 'embers', ['#ff5a00', '#ff2800', '#ff8c14', '#b41400'], 3),
  ribbon: lane('Nature', 'Sky Ribbon', 'Green and violet bands, some bright and some faint', 'aurora', ['#00ff78', '#00c8b4', '#5a28ff', '#b41edc'], 3),
  galaxy: lane('Calm', 'Galaxy Drift', 'Deep blue, violet and magenta drifting by', 'aurora', ['#3200c8', '#8c1eff', '#ff1e96', '#003cff'], 0),
  morse: lane('Lively', 'Secret Message', 'Dots and dashes of green light', 'morse', ['#00ff64', '#00ff64', '#00dcff', '#00ff64'], 6),
  glitter: lane('Party', 'Party Glitter', 'Pink, violet and blue with bright glints running through', 'glints', ['#ff0078', '#7800ff', '#0078ff'], 6),
  toytrain: lane('Christmas', 'Toy Train', 'Red, green and gold wagons coming past', 'train', ['#ff0000', '#00b428', '#ffa000'], 5),
  fairylights: lane('Christmas', 'Fairy Lights', 'Red, green, gold and blue bulbs, some bright and some faint', 'fairy', ['#ff0000', '#00c828', '#ffa000', '#0050ff', '#ff7814'], 3),
  pohutukawa: lane('Christmas', 'Pōhutukawa', 'Waves of flower red, leaf green and gold', 'wave', ['#ff0a1e', '#009632', '#ffaa00'], 3),
  lagoon: lane('Calm', 'Blue Lagoon', 'Slow waves of blue and turquoise', 'wave', ['#003cff', '#00a0dc', '#00f0be'], 0),
  floss: lane('Calm', 'Candyfloss', 'Pink into violet into rose, slowly', 'run', ['#ff3c96', '#a03cff', '#ff5ab4'], 1),
  neongrid: lane('Party', 'Neon Grid', 'Cyan and magenta sparks through the dark', 'laser', ['#0a28a0', '#00e6ff', '#ff00c8'], 5),
  bricks: lane('Party', 'Rainbow Blocks', 'Blocks of every colour marching by', 'blocks', ['#ff0000', '#ff8200', '#f0f000', '#00c83c', '#0064ff', '#8c00ff'], 5, { size: 2 }),
});
// 26 December 2026
Object.assign(EFFECTS, since('2026-12-26', {
  newyear: lane('New Year', 'New Year Gold', 'Rich gold in many shades, rippling along', 'shimmer', ['#ff9600', '#ff6400', '#ffb400'], 6),
  firecracker: lane('New Year', 'Firecrackers', 'Bursts of sparks, then quiet, then more', 'cracker', ['#ff0028', '#ffc800', '#ff6400', '#00c8ff'], 7),
  sparklers: lane('New Year', 'Sparklers', 'Burning ends shooting past, throwing golden sparks', 'comet', ['#ffaa1e', '#ff7800'], 7, { top: 'sparkle', topMuch: 4, topColor: '#ffc83c' }),
  skyrocket: lane('New Year', 'Skyrockets', 'Bright heads with long tails in every colour', 'slopes', ['#ff0050', '#ffb400', '#00b4ff', '#8c32ff'], 8, { size: 4 }),
  midnight: lane('New Year', 'Midnight Express', 'Blue, gold and violet wagons, rolling into the new year', 'train', ['#001ee6', '#ffaa14', '#5a14dc'], 6),
  fizz: lane('New Year', 'Fizz', 'Gold and rose, bubbling along', 'rapids', ['#ff9600', '#ff3c64', '#ffb400'], 5),
  lanternfest: lane('Calm', 'Lantern Festival', 'Soft red and orange lights floating past in the dark', 'lanterns', ['#ff4600', '#ffaa00', '#ff1e50'], 2),
  silkroad: lane('Calm', 'Silk Road', 'Violet and blue in many shades, like silk in the light', 'shimmer', ['#7800ff', '#0050ff'], 1),
  moonlight: lane('Calm', 'Moonlight on Water', 'Deep blues shimmering slowly', 'shimmer', ['#0032c8', '#0078ff', '#3c50ff'], 0, { size: 4 }),
  hills: lane('Calm', 'Rolling Hills', 'Greens rising and falling, one behind the other', 'slopes', ['#00a03c', '#78c800', '#00b478'], 1, { size: 4 }),
  sunsetstrip: lane('Calm', 'Sunset Strip', 'Orange, pink and violet, each sliding down to nothing', 'slopes', ['#ff3c00', '#ff9600', '#ff2878', '#8c28c8'], 1),
  sandman: lane('Calm', 'Sandman', 'Dim ember colours creeping by. Good for falling asleep', 'slopes', ['#8c2800', '#6e0f00', '#8c3c00', '#5a0a14'], -1, { size: 5 }),
  rapids: lane('Nature', 'White Water', 'Blue streaks rushing past, bright on top', 'rapids', ['#0028c8', '#0096ff', '#00dcc8'], 6),
  starlitsea: lane('Nature', 'Starlit Sea', 'Dark blue water with bright stars shooting through', 'run', ['#0014a0', '#0050dc', '#0a28c8'], 3, { top: 'star', topMuch: 1, topColor: '#78c8ff' }),
  riverbank: lane('Nature', 'Fireflies on the River', 'Green and blue flowing by, with little yellow lights', 'run', ['#00783c', '#00a08c', '#005ac8', '#00963c'], 3, { top: 'sparkle', topMuch: 3, topColor: '#d2ff00' }),
  reef: lane('Nature', 'Coral Reef', 'Turquoise and coral patches drifting past', 'aurora', ['#00dcc8', '#ff5050', '#0096ff', '#ff8c3c'], 3),
  beachtowel: lane('Lively', 'Beach Towel', 'Wide summer stripes, slowly moving along', 'blocks', ['#00c8dc', '#ffdc00', '#ff5046', '#0078ff'], 3, { size: 4 }),
  halftime: lane('Lively', 'Half Time', 'Half red, half blue, turning round and round', 'halves', ['#ff0028', '#0046ff'], 6),
  rainbowsnake: lane('Lively', 'Rainbow Snake', 'One long snake in every colour', 'snake', ['#ff0000', '#ff8200', '#ffdc00', '#00c83c', '#0064ff', '#8c00ff'], 6, { size: 5 }),
  barberpole: lane('Lively', 'Barber Pole', 'Red and blue with thin white lines, winding along', 'rope', ['#ff0000', '#0046ff'], 5),
  warpspeed: lane('Lively', 'Warp Speed', 'Blue and violet comets, very quick', 'comet', ['#00a0ff', '#7800ff', '#00e6ff'], 9),
  allblacks: lane('Lively', 'All Blacks', 'Black and white, marching by', 'blocks', ['#ffffff', '#050508'], 4, { size: 4 }),
  dancefloor: lane('Party', 'Dance Floor', 'Narrow stripes in party colours, fast', 'stripes', ['#ff0096', '#00e6ff', '#ffdc00', '#7800ff'], 8),
  lasershow: lane('Party', 'Laser Show', 'Green and pink sparks shooting through violet', 'laser', ['#5000c8', '#00ff50', '#ff0096'], 8),
  tinsel: lane('Christmas', 'Tinsel', 'Red and green with silver glittering between them', 'tinsel', ['#ff0000', '#00a01e'], 4),
  candyrope: lane('Christmas', 'Candy Rope', 'Red and green stripes with a thin white line', 'rope', ['#ff0000', '#00a01e'], 4),
  wrapping: lane('Christmas', 'Wrapping Paper', 'Red, green and gold, a third of the strip each', 'halves', ['#ff0000', '#00963c', '#ffaa00'], 4),
  advent: lane('Christmas', 'Advent Candles', 'Warm lights floating slowly past', 'lanterns', ['#ff6e0a', '#ff9614'], 2),
  elves: lane('Christmas', 'Elves in a Row', 'Red, green and gold, marching past one behind the other', 'snake', ['#ff0000', '#00b428', '#ffaa00'], 6, { size: 4 }),
}));
// 27 December 2026: calmer ones
Object.assign(EFFECTS, since('2026-12-27', {
  stillwater: lane('Calm', 'Still Water', 'Blue and teal in many shades, hardly moving', 'shimmer', ['#0032c8', '#0078dc', '#00aab4'], 0, { size: 4 }),
  eveningsky: lane('Calm', 'Evening Sky', 'Orange, rose and violet gliding by, very slowly', 'run', ['#ff6400', '#ff1e50', '#a01ec8', '#ff3c28'], 0, { size: 4 }),
  lastembers: lane('Calm', 'Last Embers', 'Deep reds and orange, glowing here and there', 'embers', ['#ff3c00', '#c81400', '#ff6e00', '#a00a00'], 1, { size: 4 }),
  lullaby: lane('Calm', 'Lullaby', 'Long soft waves of violet and blue', 'wave', ['#5a1eff', '#1e46ff', '#9628ff'], 0, { size: 4, glow: 35 }),
  starrynight: lane('Calm', 'Starry Night', 'A blue night with a few soft lights floating past', 'lanterns', ['#3c78ff', '#8250ff', '#28a0ff'], 1, { size: 4, glow: 20 }),
  forestbath: lane('Calm', 'Forest Bath', 'Moss, fern and pine, one into the other', 'shimmer', ['#00781e', '#50aa00', '#008c5a'], 0, { size: 4 }),
  warmhug: lane('Calm', 'Warm Hug', 'Amber and red, soft and slow', 'run', ['#ff8200', '#ff5000', '#ff280a', '#ff6400'], -1, { size: 4 }),
  deepsleep: lane('Calm', 'Deep Sleep', 'The darkest reds, creeping by all night long', 'shimmer', ['#780a00', '#5a0500', '#8c1e00'], -2, { size: 5 }),
}));
// 30 December 2026: the ones that stand for a movement in the short list (tapo-short.js), named after how they move, as their colours are chosen.
Object.assign(EFFECTS, {
  flowing: lane('Calm', 'Flowing Colours', 'Your colours glide along the strip, one melting into the next', 'run', ['#ff5000', '#ff1e78', '#8c28ff', '#0078ff'], 2),
  swell: lane('Calm', 'Rolling Waves', 'Long waves, bright and dark, rolling slowly by', 'wave', ['#0050ff', '#00a0dc', '#00e6be'], 1, { size: 4 }),
  silken: lane('Calm', 'Silky Shimmer', 'Every colour in many shades, like silk in the light', 'shimmer', ['#7800ff', '#ff1e96', '#0050ff'], 1),
  skylights: lane('Nature', 'Dancing Sky', 'Bands of light, some bright and some faint, drifting by', 'aurora', ['#00ff78', '#00c8b4', '#5a28ff', '#b41edc'], 3),
  coals: lane('Nature', 'Open Fire', 'Glowing spots that flare up and sink away', 'embers', ['#ff5a00', '#ff2800', '#ff9614', '#b41400'], 4),
  twinkles: lane('Nature', 'Little Lights', 'Single lights here and there, some bright and some faint', 'fairy', ['#ffaa28', '#ff7814', '#ffc850', '#ff5a1e'], 3),
  comets: lane('Lively', 'Comets', 'Bright heads with a tail, racing along the dark strip', 'comet', ['#00a0ff', '#ff28b4', '#ffaa14'], 6),
  marching: lane('Lively', 'Marching Blocks', 'Blocks of colour, moving along one behind the other', 'blocks', ['#ff0000', '#ff8200', '#f0f000', '#00c83c', '#0064ff', '#8c00ff'], 4),
  crawler: lane('Lively', 'Long Snake', 'One long snake of all your colours, with the dark behind it', 'snake', ['#00e65a', '#00c8ff', '#7850ff'], 5, { size: 4 }),
});
// What each of the older ones is for.
const MOOD = {
  Calm: ['meeting', 'tide', 'mermaid', 'blossom', 'lavender', 'sunrise', 'breath', 'jelly', 'sunset', 'ripples', 'curtains'], Nature: ['peacock', 'river', 'koi', 'embers', 'firefly', 'aurora', 'ocean', 'fire', 'lightning', 'northern'],
  Party: ['racers', 'popcorn', 'confetti', 'clash', 'neon', 'rainbow'], Christmas: ['snow', 'sleigh', 'candycane', 'christmas', 'noel'],
};
const moodOf = (k) => (EFFECTS[k] || {}).mood || Object.keys(MOOD).find((m) => MOOD[m].includes(k)) || 'Lively';

// The ones that flicker, as they run along a strip that can show different colours next to each other: lights and near-dark between them.
// [colours, ms a step, how many lights each colour takes, the other way]
const RUN = {
  embers: [[[8, 100, 85], [0, 100, 28], [16, 100, 100], [0, 100, 12], [4, 100, 55], [22, 95, 95], [0, 100, 18], [10, 100, 45]], 800, 4],
  firefly: [[[70, 90, 95], [80, 100, 8], [80, 100, 3], [80, 100, 3], [58, 90, 75], [85, 100, 6], [85, 100, 3]], 900, 2],
  jelly: [[[190, 90, 100], [220, 100, 30], [275, 80, 100], [250, 100, 25], [310, 75, 100], [230, 100, 25]], 1000, 4, true],
  snow: [[[210, 8, 100], [215, 45, 30], [205, 60, 12], [200, 5, 85], [220, 50, 22], [210, 20, 60], [215, 60, 10]], 700, 2],
  popcorn: [[[40, 60, 100], [30, 100, 6], [30, 100, 6], [48, 35, 100], [30, 100, 6], [32, 100, 100], [30, 100, 6], [30, 100, 6], [30, 100, 6]], 220, 1],
  confetti: [[0, 50, 200, 120, 290, 25, 330, 220].reduce((l, h) => l.concat([[h, 100, 100], [h, 100, 8]]), []), 260, 1],
  fire: [[[18, 100, 100], [4, 100, 65], [28, 95, 100], [0, 100, 35], [12, 100, 90], [34, 90, 100], [2, 100, 45], [20, 100, 85]], 300, 2],
  lightning: [[[215, 15, 100], [220, 60, 20], [225, 80, 7], [225, 80, 7], [210, 5, 100], [215, 30, 55], [225, 80, 7], [225, 80, 7], [225, 80, 7], [225, 80, 7]], 150, 1],
  sparkle: [[[42, 25, 100], [38, 60, 10], [38, 60, 10], [50, 8, 100], [38, 60, 10], [35, 40, 65], [38, 60, 10], [38, 60, 10]], 600, 1],
  northern: [[[140, 90, 100], [170, 90, 60], [200, 85, 95], [265, 85, 100], [295, 85, 65], [160, 100, 40]], 1100, 5, true],
  heartbeat: [[[350, 100, 100], [350, 100, 30], [350, 100, 90], [350, 100, 10], [350, 100, 6], [350, 100, 6], [350, 100, 6]], 260, 2],
};
// How an effect runs along a strip: { colors, step, wide, back }
function alongOf(key) {
  const e = EFFECTS[key], r = RUN[key];
  return r ? { colors: r[0], step: r[1], wide: r[2], back: !!r[3], calm: moodOf(key) === 'Calm' ? 1.2 : 1 } : e ? { colors: e.sequence, step: Math.max(150, e.transition), wide: e.spread, back: e.direction === IN, done: !!e.mine, calm: moodOf(key) === 'Calm' ? 1.2 : 1 } : null;
}

// For the screen: what it looks like in words, which way it runs, its colours, and a picture (below).
const ABOUT = { rainbow: 'Every colour, one into the next', aurora: 'Green and violet northern lights', ocean: 'Deep blues, rolling slowly', sunset: 'Orange, pink and purple, softly', neon: 'Quick pinks, blues and yellows',
  candycane: 'Red, white, red, white', christmas: 'Red, green, gold and white', noel: 'Red to green by way of gold, gently', fire: 'A lively flame', lightning: 'Dark clouds and quick flashes', sparkle: 'Warm white stars',
  northern: 'Soft greens and violets coming and going', comet: 'An orange flash that burns out', heartbeat: 'A red pulse' };
const quick = (e) => e.transition < 700;
const moves = (e) => (quick(e) ? 'Quick' : 'Soft');
const hexOf = (h, s, v) => { const c = hsvToRgb(((h % 360) + 360) % 360, s / 100, v / 100); return rgbToHex(c.r, c.g, c.b); };
const span = (r, t) => r[0] + (r[1] - r[0]) * t;
const coloursOf = (e) => (e.type === 'random' ? [0, 0.25, 0.5, 0.75, 1].map((t) => hexOf(span(e.hue_range, t), span(e.saturation_range, 1 - t / 2), 100)) : e.sequence.filter((c) => c[2]).map((c) => hexOf(c[0], c[1], c[2])));
const LIST = Object.keys(EFFECTS).map((k) => { const e = EFFECTS[k]; return { id: 'tapo:' + k, name: e.name, by: 'hub', about: e.about || ABOUT[k], move: moves(e), colors: coloursOf(e).slice(0, 8), pic: true }; })
  .concat(Object.keys(official.OFFICIAL).map((k) => ({ id: 'strip:' + k, name: official.OFFICIAL[k].name, about: official.ABOUT[k], colors: official.OFFICIAL[k].display_colors.map((c) => hexOf(c[0], c[1], 100)) })));

// A still picture of an effect: its colours on the lights of a strip, straight along a wall.
function picture(id) {
  const e = EFFECTS[String(id).replace(/^tapo:/, '')];
  if (!e) return null;
  const N = 27, dots = [], cs = e.type === 'random' ? null : e.sequence;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1), x = 12 + 296 * u, y = 70;
    let c;
    if (!cs) { const r = (n) => { const v = Math.sin((i + 1) * n) * 9973; return v - Math.floor(v); }; c = hexOf(span(e.hue_range, r(12.9)), span(e.saturation_range, r(78.2)), span(e.brightness_range, Math.pow(r(37.7), 1.4))); } else {
      const run = e.direction === IN || e.direction === OUT ? Math.abs(u - 0.5) * 2 : u, p = (e.direction === OUT ? run : e.direction === IN ? 1 - run : run) * (cs.length - 1), n = Math.min(cs.length - 2, Math.floor(p)), f = p - n;
      const A = hsvToRgb(cs[n][0] % 360, cs[n][1] / 100, cs[n][2] / 100), B = hsvToRgb(cs[n + 1][0] % 360, cs[n + 1][1] / 100, cs[n + 1][2] / 100);
      c = rgbToHex(A.r + (B.r - A.r) * f, A.g + (B.g - A.g) * f, A.b + (B.b - A.b) * f);
    }
    dots.push('<ellipse cx="' + x.toFixed(0) + '" cy="' + (y + 52) + '" rx="17" ry="78" fill="' + c + '" opacity=".2"/><circle cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) + '" r="6" fill="' + c + '"/>');
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 250">' + dots.join('') + '</svg>';
}

// An effect as the hub plays it: { every: how often to set a colour (ms), at: (seconds, how many times before) -> [hue, saturation, brightness] }. A whole strip shows one
// colour, so what was a dark gap along it becomes one short dim moment, and the strip itself softens each change a little.
const LOW = 6;
function player(key) {
  const e = EFFECTS[key];
  if (!e) return null;
  if (e.type === 'random') {
    const r = Math.random, dark = e.brightness_range[0] < 20 ? 1.7 : 1; // mostly dark with bright moments, not all of one level
    return { every: Math.max(500, Math.min(1500, e.transition)), at: () => [span(e.hue_range, r()), span(e.saturation_range, r()), Math.max(LOW, span(e.brightness_range, Math.pow(r(), dark)))] };
  }
  if (e.mine) { // made with a movement: that movement for a whole strip
    const one = E.single(e.mine);
    return { every: Math.min(1500, one.every), at: (t, n) => { const c = one.at(t, n), q = E.rgb(c.color), x = rgbToHsv(q[0], q[1], q[2]); return [Math.round(x.h) % 360, Math.round(x.s * 100), Math.max(LOW, Math.min(100, x.v * c.level))]; } };
  }
  const list = [];
  e.sequence.forEach((c, i) => {
    const was = list[list.length - 1], me = c[2] ? c : [(was || e.sequence.find((x) => x[2]))[0], 100, LOW];
    if (!was || String(was) !== String(me)) list.push(me);
  });
  if (list.length > 1 && String(list[0]) === String(list[list.length - 1])) list.pop();
  if (quick(e)) return { every: 600, at: (t, n) => list[n % list.length] };
  const calm = moodOf(key) === 'Calm', secs = calm ? 3.4 : 1.9; // (for one colour)
  return { every: 700, at: (t) => { const p = (t / secs) % list.length, i = Math.floor(p), f = p - i; return calm ? glide(list[i], list[(i + 1) % list.length], f, true) : glide(list[i], list[(i + 1) % list.length], f < 0.45 ? 0 : (f - 0.45) / 0.55); } };
}
// From one colour to the next round the colour wheel. Straight from red to green, or orange to teal, goes through a pale cream: those hop, or, when it has to be calm (sink), go down and come up again in the other colour.
function glide(a, b, f, sink) {
  const way = ((b[0] - a[0]) % 360 + 540) % 360 - 180;
  if (Math.abs(way) > 70 || Math.min(a[1], b[1]) < 15) { const c = f < 0.5 ? a : b; return sink ? [c[0], c[1], Math.max(LOW, c[2] * (0.3 + 0.7 * Math.abs(2 * f - 1)))] : c; }
  return [(a[0] + way * f + 360) % 360, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// The nearest of the hub's own effects (core/fx.js), for a strip that refuses to run one of its own.
const hubEffect = (value) => { const k = official.of(value); return k ? 'fx:' + (official.NEAR[k] || k) : null; };

module.exports = { EFFECTS, LIST, moodOf, alongOf, picture, player, glide, hexOf, hubEffect };
