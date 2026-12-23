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
  assert.deepStrictEqual(now([mini]), [{ title: 'Jingle Bells', sub: 'Sinatra · Spotify', art: null, playing: true, pp: { id: 'mini' }, key: 'mini', tv: false, where: 'mini', vol: { id: 'mini', level: 35 } }]);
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
