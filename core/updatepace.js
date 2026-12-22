'use strict';
// How often the hub looks for a new version. Changes come in bursts while someone is working on the hub, then nothing for days:
// so it looks every 15 minutes, and every 30 seconds for two hours after it last saw something new.

const FAST_MS = 30 * 1000;
const SLOW_MS = 15 * 60 * 1000;
const BURST_MS = 2 * 3600 * 1000;

class UpdatePace {
  constructor(lastChange) { this.lastChange = Number(lastChange) || 0; }
  saw(now) { this.lastChange = now || Date.now(); }
  // A date in the future means the tablet's clock was wrong: not a burst.
  fast(now) { const ago = (now || Date.now()) - this.lastChange; return ago >= 0 && ago < BURST_MS; }
  wait(now) { return this.fast(now) ? FAST_MS : SLOW_MS; }
}

module.exports = { UpdatePace, FAST_MS, SLOW_MS, BURST_MS };
