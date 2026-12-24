'use strict';
// "Christmas wreaths": a slow Christmas design for Nanoleaf panels, painted onto the panels as they really hang.
// (core/designs.js sends it.) Rings of six hexagons become wreaths, small panels inside a ring are the candle in its middle, small panels between rings are the
// fairy lights joining them. Every panel fades slowly through four pictures; the change drifts round each wreath.

const NAME = 'Hub Christmas wreaths';
const GREEN = [0, 170, 35], PINE = [0, 95, 25], RED = [255, 0, 0], RUBY = [190, 0, 8], GOLD = [255, 120, 0], CREAM = [255, 175, 85];
const FADE = 24, HOLD = 16; // tenths of a second: a new picture every 4 s (14 s was too slow on the real wall)

// The four pictures. There is red and green in every one, and each wreath is at another picture than its neighbours: the wall is never one colour.
function colours(p) {
  if (p.role === 'candle') return [CREAM, GOLD, CREAM, GOLD];
  if (p.role === 'link') return p.i % 2 ? [GOLD, RED, GOLD, GREEN] : [GREEN, GOLD, RED, GOLD];
  const pics = [
    p.k % 3 === 0 ? RED : p.k % 3 === 1 ? GREEN : PINE, // a green wreath with two red berries
    p.k % 2 ? GREEN : GOLD, // a green one with lights in it
    p.k % 2 ? GREEN : RED, // red and green in turn
    p.k % 3 === 0 ? GOLD : p.k % 3 === 1 ? RED : RUBY, // a red one with gold bows
  ], from = p.ring % 4;
  return pics.slice(from).concat(pics.slice(0, from));
}
const isRed = (c) => c === RED || c === RUBY, isGreen = (c) => c === GREEN || c === PINE;

function frames(p) {
  const pics = colours(p), wait = Math.min(HOLD - 3, 1 + p.k + (p.ring % 4) * 2), out = [[pics[0], wait]];
  for (let i = 1; i <= pics.length; i++) {
    const from = pics[i - 1], to = pics[i % pics.length];
    // Red straight to green goes through a muddy brown: by way of gold instead.
    if ((isRed(from) && isGreen(to)) || (isGreen(from) && isRed(to))) out.push([GOLD, FADE / 2], [to, FADE / 2]);
    else out.push([to, FADE]);
    out.push([to, i === pics.length ? HOLD - wait : HOLD]);
  }
  return out;
}

module.exports = { NAME, frames };
