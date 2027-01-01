'use strict';
// The card at the top of the home page: what is playing on the speakers and TVs.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { now } = require('../public/playing');

const dev = (id, adapter, kind, room, state, o) => Object.assign({ id, adapter, kind, room, name: id, online: true, state, info: {}, caps: kind === 'speaker' ? ['playpause', 'stop', 'volume'] : ['onoff'] }, o);
const lg = (state, o) => dev('tv', 'lgtv', 'tv', 'Living room', Object.assign({ on: true, volume: 18 }, state), Object.assign({ caps: ['onoff', 'volume', 'remote'] }, o));
const stick = (state) => dev('stick', 'firetv', 'tv', 'Living room', Object.assign({ on: true }, state), { info: { keys: ['VolumeUp', 'VolumeDown'] } });
const song = { playing: true, paused: false, title: 'Jingle Bells', artist: 'Sinatra', app: 'Spotify', volume: 35, nowPlaying: 'Spotify – Jingle Bells' };

test('a speaker playing music', () => {
  const mini = dev('mini', 'chromecast', 'speaker', 'Lounge', song);
  assert.deepStrictEqual(now([mini]), [{ title: 'Jingle Bells', sub: 'Sinatra · Spotify', art: null, playing: true, pp: { id: 'mini' }, stop: true, key: 'mini', tv: false, where: 'mini', vol: { id: 'mini', level: 35 } }]);
  assert.strictEqual(now([dev('mini', 'chromecast', 'speaker', 'Lounge', Object.assign({}, song, { playing: false, paused: true }))])[0].playing, false);
  for (const o of [{ state: { playing: false, paused: false, volume: 3 } }, { online: false }, { hidden: true }, { needs: 'pair' }]) assert.deepStrictEqual(now([Object.assign({}, mini, o)]), []);
  const group = dev('all', 'chromecast', 'speaker', '', song, { info: { model: 'Google Cast Group' } });
  assert.deepStrictEqual(now([mini, group]).map((x) => x.key), ['all'], 'a group playing one song is one card');
  assert.strictEqual(now([mini, dev('two', 'chromecast', 'speaker', 'Bedroom', song)]).length, 2, 'two speakers on their own are two');
});

test('a TV on its own, with a stick in it, and cast to', () => {
  let o = now([lg({ nowPlaying: 'Netflix' })])[0];
  assert.strictEqual(o.title, 'Netflix'); assert.strictEqual(o.playing, null, 'it does not say: both buttons'); assert.deepStrictEqual(o.vol, { id: 'tv', level: 18 });
  assert.strictEqual(now([lg({ nowPlaying: 'Netflix', paused: true })])[0].playing, false);
  assert.strictEqual(now([lg({ nowPlaying: null })])[0].title, 'On');
  assert.deepStrictEqual(now([lg({ on: false })]), []);
  const g8 = (nowPlaying) => now([dev('g8', 'samsungtv', 'tv', 'Study', { on: true, nowPlaying }, { name: 'Odyssey OLED G8' })]);
  assert.deepStrictEqual(g8(null), [], 'a computer screen that only says it is on'); assert.strictEqual(g8('Netflix')[0].title, 'Netflix');
  let l = now([lg({ nowPlaying: 'HDMI 1', input: true }), stick({ nowPlaying: 'Netflix – The Crown', playing: true })]);
  assert.strictEqual(l.length, 1, 'one TV, one card'); o = l[0];
  assert.deepStrictEqual([o.title, o.sub, o.playing, o.pp.id, o.vol.id, o.where], ['The Crown', 'Netflix', true, 'stick', 'tv', 'tv']);
  assert.strictEqual(now([lg({ nowPlaying: 'YouTube' }), stick({ nowPlaying: 'Netflix' })])[0].title, 'YouTube', 'the TV has its own app on');
  assert.deepStrictEqual(now([lg({ on: false }), stick({ nowPlaying: 'Netflix' })]), [], 'the TV is off, only the stick is awake');
  assert.deepStrictEqual(now([stick({ nowPlaying: 'Netflix' })])[0].vol, { id: 'stick', up: 'VolumeUp', down: 'VolumeDown' });
  assert.deepStrictEqual(now([stick({ nowPlaying: null })]), []);
  o = now([lg({}), dev('copy', 'chromecast', 'tv', 'Living room', song, { hidden: true, twin: 'tv', caps: ['playpause', 'stop', 'volume'] })]);
  assert.strictEqual(o.length, 1); assert.deepStrictEqual([o[0].title, o[0].pp.id, o[0].vol.id], ['Jingle Bells', 'copy', 'tv']);
});

test('a Chromecast in the back of the TV', () => {
  const cc = (state, o) => dev('cc', 'chromecast', 'tv', 'Living room', Object.assign({ volume: 40 }, state), Object.assign({ caps: ['playpause', 'stop', 'volume'] }, o));
  const film = { on: true, playing: true, paused: false, app: 'Netflix', title: 'The Crown', nowPlaying: 'Netflix – The Crown' };
  const say = (l) => l.map((o) => [o.title, o.sub, o.playing, o.pp && o.pp.id, o.vol && o.vol.id]);
  assert.deepStrictEqual(say(now([cc(film)])), [['The Crown', 'Netflix', true, 'cc', 'cc']], 'the hub only knows the Chromecast');
  assert.deepStrictEqual(say(now([cc(Object.assign({}, film, { on: false, playing: false, paused: true }))])), [['The Crown', 'Netflix', false, 'cc', 'cc']], 'still there when paused');
  assert.deepStrictEqual(say(now([cc({ on: false, playing: false, paused: false, app: 'Netflix', nowPlaying: 'Netflix' })])), [['Netflix', '', null, null, 'cc']], 'an app that does not say what it plays');
  assert.deepStrictEqual(now([cc({ on: false, playing: false, paused: false, app: null, nowPlaying: null })]), [], 'nothing on');
  assert.deepStrictEqual(say(now([lg({ nowPlaying: 'HDMI 2', input: true }), cc(film)])), [['The Crown', 'Netflix', true, 'cc', 'tv']], 'one card, with the volume of the TV');
  assert.deepStrictEqual(say(now([lg({ on: false }), cc(film)])), [['The Crown', 'Netflix', true, 'cc', 'cc']], 'the TV itself does not answer');
  assert.strictEqual(now([lg({ on: false }), cc(film, { hidden: true, twin: 'tv' })]).length, 1);
  const { isTv } = require('../adapters/chromecast')._test;
  for (const m of ['Chromecast', 'Chromecast Ultra', 'Chromecast HD', 'Google TV Streamer', 'BRAVIA 4K']) assert.ok(isTv(m), m);
  for (const m of ['Chromecast Audio', 'Google Home Mini', 'Google Nest Hub', '']) assert.ok(!isTv(m), m);
});

test('what a Fire Stick says it is doing', () => {
  const { showing, playback } = require('../adapters/firetv');
  const out = (n, pkg) => '  mCurrentFocus=Window{1 u0 com.netflix.ninja/com.netflix.Main}\n package=' + (pkg || 'com.netflix.ninja') + '\n state=PlaybackState {state=' + n + ', position=1}\n metadata: size=5, description=The Crown, null, null';
  assert.deepStrictEqual(playback(out(3)), { playing: true, paused: false });
  assert.deepStrictEqual(playback(out(2)), { playing: false, paused: true });
  assert.deepStrictEqual(playback(out(3, 'com.other')), { playing: false, paused: false });
  assert.strictEqual(showing(out(2)), 'Netflix', 'on its tile');
  assert.strictEqual(showing(out(2), true), 'Netflix – The Crown', 'on the card');
  assert.strictEqual(require('../core/apps').appName('nz.co.tvnz.ondemand'), 'TVNZ+');
  assert.strictEqual(require('../adapters/lgtv').showing('com.webos.app.something'), null);
});

test('a Samsung TV is asked which app is on the screen', async () => {
  const net = require('../core/net'), { appOn } = require('../adapters/samsungtv')._test, was = net.request; let asked = [];
  net.request = async (m, u) => { const id = u.split('/').pop(); asked.push(id); return id === '3201907018807' ? { status: 200, body: '{"visible":true,"running":true}' } : id === '11101200001' ? { status: 404, body: '' } : { status: 200, body: '{"visible":false,"running":true}' }; };
  try {
    const d = { ip: '10.0.0.2', state: {} };
    assert.strictEqual(await appOn(d), 'Netflix'); asked = [];
    d.state.nowPlaying = 'Netflix'; assert.strictEqual(await appOn(d), 'Netflix'); assert.deepStrictEqual(asked, ['3201907018807'], 'one question the next time');
    net.request = async () => { throw new Error('timeout'); }; assert.strictEqual(await appOn(d), null);
  } finally { net.request = was; }
});

test('Spotify: a card of its own with back, stop and next, or the speaker\'s card when it plays there', () => {
  const sp = { title: 'Silent Night', artist: 'Enya', device: 'OPPO Pad Neo', playing: true }, sk = (s) => dev('Lounge hub', 'chromecast', 'speaker', 'Lounge', s);
  const [own] = now([], sp);
  assert.deepStrictEqual([own.key, own.where, own.title, own.sub, own.playing, own.stop, own.next, own.pp], ['spotify', 'Spotify · OPPO Pad Neo', 'Silent Night', 'Enya', true, true, { spotify: true }, { spotify: true }]);
  const one = now([sk({ playing: true, title: 'Silent Night', app: 'Spotify' })], Object.assign({}, sp, { device: 'Lounge hub' }));
  assert.deepStrictEqual([one.length, one[0].where, one[0].next, one[0].stop], [1, 'Lounge hub', { spotify: true }, true], 'one tile, not two');
  assert.strictEqual(now([sk({ playing: true, title: 'Carols', app: 'YouTube Music' })], sp).length, 2, 'two different things');
  assert.deepStrictEqual(now([sk({ playing: true, title: 'Carols', skip: true })])[0].next, { id: 'Lounge hub' });
  assert.strictEqual(now([sk({ playing: true, title: 'Radio', skip: false })])[0].next, undefined, 'nothing to skip on the radio');
  assert.deepStrictEqual(now([], null), []);
});

test('music from another app on the tablet itself, without a Spotify sign-in', () => {
  const { tablet } = require('../public/playing'), T = 1e9, at = (o) => Object.assign({ active: true, back: true, backAt: T, title: '', artist: '', playing: false, at: 0, pos: 0, length: 0 }, o);
  const song = { title: 'Silent Night', artist: 'Enya', playing: true, at: T - 60000, pos: 0, length: 200000 };
  const G = T + 1500, quiet = (o) => at(Object.assign({}, song, { active: false }, o));
  let mem = {}; const s = tablet(at(song), G, mem);
  assert.deepStrictEqual(s, { title: 'Silent Night', artist: 'Enya', playing: true, local: true });
  assert.strictEqual(now([], s)[0].where, 'Spotify');
  assert.strictEqual(tablet(quiet(), G + 2000, mem).playing, true, 'a short gap');
  assert.ok(!(tablet(quiet(), G + 9000, mem) || {}).playing, 'Spotify was closed');
  assert.strictEqual(tablet(at(Object.assign({}, song, { playing: false, at: T + 5000 })), T + 6000, {}).playing, false, 'paused in Spotify');
  // Spotify doesn't share the song: a plain card, only for sound that was there before the hub came back on screen.
  mem = {}; tablet(at({}), T + 1500, mem); assert.deepStrictEqual(now([], tablet(at({}), T + 42000, mem)).map((o) => [o.where, o.title, o.playing]), [['Tablet', 'Music on this tablet', true]]);
  mem.paused = true; assert.strictEqual(tablet(at({ active: false }), T + 60000, mem).playing, false, 'paused with the button here: play stays');
  mem.paused = false; assert.strictEqual(tablet(at({ active: false }), T + 70000, mem), null, 'the music stopped');
  assert.strictEqual(tablet(at({}), T + 80000, mem), null, 'the hub\'s own voice is not music');
  assert.strictEqual(tablet(at({ back: false }), G, {}), null);
  assert.strictEqual(tablet(at(Object.assign({}, song, { back: false, at: T - 9e6 })), G, {}), null, 'an old song, long finished');
});

test('Spotify opened but nothing played: no card, not even when Nova talks a little later', () => {
  const { tablet } = require('../public/playing'), T = 1e9, r = (o) => Object.assign({ active: false, back: false, backAt: T, title: 'Silent Night', artist: 'Enya', playing: true, at: T - 20000, pos: 0, length: 200000 }, o);
  let mem = {}; for (const [ms, active] of [[100, false], [1500, false], [4000, true], [9000, true], [30000, true]]) assert.strictEqual(tablet(r({ active }), T + ms, mem), null, 'looked around, went back, ' + ms);
  mem = {}; for (const [ms, active] of [[100, false], [1500, false], [9000, false], [16000, false], [20000, true]]) assert.strictEqual(tablet(r({ at: T - 2000, active }), T + ms, mem), null, 'only a moment in Spotify, ' + ms);
  mem = {}; assert.strictEqual(tablet(r({ active: true, back: true }), T + 100, mem), null, 'a sound dying away'); assert.strictEqual(tablet(r({ back: true }), T + 1500, mem), null);
  // Tapped a song and straight back: it takes a moment to sound.
  mem = {}; const j = r({ at: T - 1000 }); assert.strictEqual(tablet(j, T + 1500, mem), null); assert.strictEqual(tablet(Object.assign({}, j, { active: true }), T + 4000, mem).playing, true);
  // It plays, and is stopped in Spotify: gone at once if Spotify says so, else within a second or so. The card doesn't blink while it plays on.
  mem = {}; const on = r({ active: true, back: true }); tablet(on, T + 1500, mem);
  assert.strictEqual(tablet(Object.assign({}, on, { backAt: T + 60000 }), T + 60100, mem).playing, true, 'back, still playing');
  assert.strictEqual(tablet(Object.assign({}, on, { backAt: T + 90000, playing: false, at: T + 88000 }), T + 90100, mem).playing, false);
  mem = {}; tablet(on, T + 1500, mem); assert.strictEqual(tablet(r({ backAt: T + 60000 }), T + 61200, mem), null, 'stopped there without a word');
  // Stopped or paused with the buttons here (media.js sets these two): the name stays for the Play button, and what Spotify said before counts no more.
  mem = {}; tablet(on, T + 1500, mem); mem.paused = true; mem.old = T + 5000; assert.deepStrictEqual(tablet(on, T + 5100, mem), { title: 'Silent Night', artist: 'Enya', playing: false, local: true });
  assert.strictEqual(tablet(Object.assign({}, on, { at: T + 8000 }), T + 8500, mem).playing, true, 'played again in Spotify');
});

test('a volume for music next to the one for everything', () => {
  const { levels, everything, share } = require('../public/playing');
  let l = levels(null, 50); assert.deepStrictEqual([l.all, l.at, share(l)], [50, 50, 1]);
  l = { all: 50, at: 80 }; // music turned up: the hub's own sounds are played softer by as much
  assert.strictEqual(share(l), 0.3, 'softer, but never lost'); assert.ok(share({ all: 50, at: 58 }) > 0.5); assert.strictEqual(share({ all: 0, at: 40 }), 0);
  assert.strictEqual(share({ all: 50, at: 30 }), 1);
  assert.strictEqual(everything(l, 25), 40, 'everything halved: the music too'); assert.strictEqual(everything(l, 100), 100);
  assert.strictEqual(everything(l, 0), 0); assert.strictEqual(everything({ all: 0, at: 0, was: 1.6 }, 50), 80, 'back from mute as it was');
  assert.strictEqual(levels({ all: 50, at: 80 }, 79).all, 50, 'rounded by the tablet');
  assert.deepStrictEqual(levels({ all: 50, at: 80 }, 40), { all: 25, at: 40 }, 'the buttons on its side');
  const local = { title: 'Song', playing: true, local: true, volume: 60 };
  assert.deepStrictEqual(now([], local)[0].vol, { tablet: true, level: 60 });
  assert.strictEqual(now([], { title: 'Song', playing: true, volume: 40 })[0].vol.up, 'louder');
});

// "That was up for some reason. There's no music playing in the house." (27 December 2026): the hub's own sound, just when its page came back.
test('a sound without a name is only music when it goes on', () => {
  const { tablet } = require('../public/playing'), T = 1e9, r = (o) => Object.assign({ active: true, back: true, backAt: T, title: '', artist: '', playing: false, at: 0, pos: 0, length: 0 }, o);
  const run = (mem, list) => list.map(([ms, o]) => !!tablet(r(o), T + ms, mem));
  assert.deepStrictEqual(run({}, [[1200, {}], [3000, {}], [6000, {}], [8000, { active: false }], [11000, { active: false }], [14000, {}], [16000, {}]]), [false, false, false, false, false, false, false], 'a chime, and one more later');
  assert.deepStrictEqual(run({}, [[1200, { own: true }], [6000, { own: true }], [13000, { own: true }], [14000, { active: false }]]), [false, false, false, false], 'Nova telling something long');
  const mem = {}; assert.deepStrictEqual(run(mem, [[1200, {}], [4000, {}], [20000, {}], [40500, {}], [50000, {}]]), [false, false, false, true, true], 'real music');
  assert.strictEqual(!!tablet(r({ backAt: T + 60000 }), T + 61500, mem), true, 'away and back: known already');
  // It came back for five to ten seconds later on (27 December 2026): once there had been music, every sound was taken for it.
  assert.deepStrictEqual(run(mem, [[61500, { backAt: T + 60000, active: false }], [70000, { backAt: T + 60000, active: false }]]), [true, false], 'the music stopped');
  assert.deepStrictEqual(run(mem, [[90000, { backAt: T + 60000 }], [131500, { backAt: T + 130000 }], [140000, { backAt: T + 130000 }], [150000, { backAt: T + 130000, active: false }]]), [false, false, false, false], 'and some other sound when the hub comes back');
  assert.deepStrictEqual(run({}, [[1200, {}], [15000, {}], [31000, {}], [34000, { active: false }], [41000, { active: false }]]), [false, false, false, false, false], 'half a minute after the hub made a sound');
});
test('the page is new after an update: what sounded hours ago is no music now, but a card that was up stays', () => {
  const { tablet } = require('../public/playing'), T = 1e9, r = { active: true, back: true, backAt: T, title: '', artist: '', playing: false, at: 0, pos: 0, length: 0 }, H = 3 * 3600000;
  const fresh = {}; for (const ms of [0, 2000, 20000, 45000, 90000]) assert.strictEqual(tablet(r, T + H + ms, fresh), null, ms + ' ms');
  assert.strictEqual(tablet(r, T + H, { up: true }).playing, true);
  assert.strictEqual(tablet(Object.assign({}, r, { title: 'Silent Night', playing: true, at: T + H - 5000, length: 200000 }), T + H + 500, {}).title, 'Silent Night', 'Spotify says what it plays: at once');
});

test('the bar at the top ends before the temperature, and is never cut very short', () => {
  const { bar } = require('../public/playing');
  assert.strictEqual(bar(1204, 857), 815); // (it begins at 26 and leaves 16 free)
  assert.strictEqual(bar(1204, 1204), 1152, 'nothing on the right: the whole width');
  assert.strictEqual(bar(1204, 300), 680);
});
