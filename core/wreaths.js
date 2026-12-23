'use strict';
// "Christmas wreaths": a slow Christmas design for Nanoleaf panels, painted onto the panels as they really hang.
// (core/designs.js sends it.) Rings of six hexagons become wreaths, small panels inside a ring are the candle in its middle, small panels between rings are the
// fairy lights joining them. Every panel fades slowly through four pictures; the change drifts round each wreath and on to the next one.

const NAME = 'Hub Christmas wreaths';
const GREEN = [0, 170, 35], PINE = [0, 95, 25], RED = [255, 0, 0], RUBY = [190, 0, 8], GOLD = [255, 120, 0], CREAM = [255, 175, 85];
const FADE = 80, HOLD = 60; // tenths of a second

// The four pictures.
function colours(p) {
  if (p.role === 'candle') return [CREAM, RED, GOLD, GOLD];
  if (p.role === 'link') return [GOLD, RUBY, GREEN, CREAM];
  return [
    p.k % 3 === 0 ? RED : p.k % 3 === 1 ? GREEN : PINE, // green wreaths with two red berries
    p.k % 2 ? CREAM : GOLD, // candlelight
    p.k % 2 ? CREAM : RED, // candy canes
    p.ring % 2 ? (p.k % 2 ? GREEN : PINE) : (p.k % 2 ? RED : RUBY), // red wreaths and green ones side by side
  ];
}
const isRed = (c) => c === RED || c === RUBY, isGreen = (c) => c === GREEN || c === PINE;

function frames(p) {
  const pics = colours(p), wait = Math.min(HOLD - 5, 1 + p.k * 5 + (p.ring % 4) * 8), out = [[pics[0], wait]];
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
