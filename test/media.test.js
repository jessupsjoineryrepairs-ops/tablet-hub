'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

const calls = [];
let devices = [{ id: 'dev1', name: 'Tablet', type: 'Tablet', is_active: false }];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    calls.push(req.method + ' ' + req.url + (body && req.method === 'PUT' ? ' ' + body : ''));
    const json = (o, st) => { res.writeHead(st || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/token') return json({ access_token: 'tok', refresh_token: 'ref', expires_in: 3600 });
    if (req.url.startsWith('/search')) {
      return json({ tracks: { items: [{ uri: 'spotify:track:1', name: 'Shake It Off', artists: [{ name: 'Taylor Swift' }] }] }, artists: { items: [{ uri: 'spotify:artist:9', name: 'Taylor Swift' }] }, playlists: { items: [] } });
    }
    if (req.url === '/me/player/devices') return json({ devices });
    if (req.url.startsWith('/me/player/play')) return json({}, 204);
    if (req.url === '/me/player') return json({ is_playing: true, progress_ms: 1000, device: { name: 'Tablet', volume_percent: 40 }, item: { name: 'Shake It Off', uri: 'u', duration_ms: 200000, artists: [{ name: 'Taylor Swift' }], album: { name: '1989', images: [{ url: 'http://x/a.jpg', width: 300 }] } } });
    json({ error: { message: 'nope' } }, 404);
  });
});

test('phrases', () => {
  const { match } = require('../core/media');
  const t = (s) => match(s);
  assert.deepStrictEqual(t('play shake it off by taylor swift'), { kind: 'play', query: 'shake it off by taylor swift', service: null, device: null });
  assert.deepStrictEqual(t('Please play Abba on Spotify'), { kind: 'play', query: 'abba', service: 'spotify', device: null });
  assert.deepStrictEqual(t('play cat videos on youtube'), { kind: 'play', query: 'cat videos', service: 'youtube', device: null });
  assert.deepStrictEqual(t('play youtube baby shark'), { kind: 'play', query: 'baby shark', service: 'youtube', device: null });
  assert.strictEqual(t('play some music by queen').query, 'queen');
  assert.deepStrictEqual(t('pause the music'), { kind: 'control', action: 'pause', bare: false });
  assert.strictEqual(t('skip').bare, true);
  for (const x of ['next one', 'skip this song', 'skip this', 'go to the next song', 'can you skip this song', 'Hey Nova, play the next song.', 'play next song please', 'change the song', 'put the next song on', 'play another song', 'play something else']) assert.deepStrictEqual([t(x).kind, t(x).action], ['control', 'next'], x);
  for (const x of ['last song', 'play the previous song', 'go back a song']) assert.deepStrictEqual([t(x).kind, t(x).action], ['control', 'previous'], x);
  for (const x of ['play last christmas', 'play next to me', 'play new shoes', 'play another one bites the dust', 'play a new song by lorde']) assert.strictEqual(t(x).kind, 'play', x);
  for (const x of ['what is the next song', 'next friday', 'skip the lights']) assert.strictEqual(t(x), null, x);
  assert.strictEqual(t('what song is this').action, 'whats-playing');
  assert.strictEqual(t('turn on the lights'), null);
  assert.strictEqual(t('open youtube').service, 'youtube');
  assert.deepStrictEqual(t('play abba on the living room speaker'), { kind: 'play', query: 'abba', service: null, device: 'living room speaker' });
  assert.deepStrictEqual(t('play abba on spotify on the kitchen tv'), { kind: 'play', query: 'abba', service: 'spotify', device: 'kitchen tv' });
  assert.deepStrictEqual(t('open netflix on the living room tv'), { kind: 'app', app: 'netflix', device: 'living room tv' });
  assert.deepStrictEqual(t('play christmas carols on spotify'), { kind: 'play', query: 'christmas carols', service: 'spotify', device: null });
  for (const heard of ['play christmas carols on spot a fire', 'play christmas carols on spot if i', 'no over play christmas carols on spotify', 'hey no va can you play christmas carols on spotify please']) assert.deepStrictEqual(t(heard), { kind: 'play', query: 'christmas carols', service: 'spotify', device: null }, heard);
  assert.strictEqual(t('how do i play music on spotify'), null);
  assert.strictEqual(t('don\'t play abba on spotify'), null);
  assert.deepStrictEqual(t('play some abba on the kitchen speaker').device, 'kitchen speaker');
  assert.deepStrictEqual(t('put on netflix'), { kind: 'app', app: 'netflix', device: null });
  assert.deepStrictEqual(t('play netflix on the tv'), { kind: 'app', app: 'netflix', device: 'tv' });
});

test('a kind of music plays a playlist, a song plays the song', async () => {
  const { Media } = require('../core/media');
  const m = new Media(8099);
  m._api = async () => ({ tracks: { items: [{ uri: 'spotify:track:5', name: 'Silent Night', artists: [{ name: 'Choir' }] }] }, artists: { items: [] }, playlists: { items: [null, { uri: 'spotify:playlist:7', name: 'Christmas Carols' }] } });
  assert.deepStrictEqual(await m._find('christmas carols'), { context: 'spotify:playlist:7', said: 'Christmas Carols' });
  assert.deepStrictEqual((await m._find('silent night')).uris, ['spotify:track:5']);
});

test('plays a song through the Spotify API', async () => {
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + fake.address().port;
  process.env.HUB_SPOTIFY_ACCOUNTS = base; process.env.HUB_SPOTIFY_API = base; process.env.HUB_DATA_DIR = process.env.HUB_DATA_DIR || '/tmp/hub-media-test';
  const store = require('../core/store');
  store.load().spotify = { clientId: 'abc', refreshToken: 'ref' };
  const { Media } = require('../core/media');
  const m = new Media(8099);
  const seen = [];
  m.on('show', (p) => seen.push(p));
  const r = await m.handle('play shake it off');
  assert.match(r.reply, /Shake It Off by Taylor Swift on Spotify/);
  assert.strictEqual(r.show, 'music');
  assert.deepStrictEqual(seen, ['music']);
  assert.ok(calls.some((c) => c.startsWith('PUT /me/player/play?device_id=dev1') && c.includes('spotify:track:1')));
  await m.refresh();
  assert.strictEqual(m.now.title, 'Shake It Off');
  assert.strictEqual(m.now.playing, true);
  m.stop();
  fake.closeAllConnections(); fake.close();
});

test('opens streaming apps on a TV by name', async () => {
  process.env.HUB_DATA_DIR = process.env.HUB_DATA_DIR || '/tmp/hub-media-test';
  const { Media } = require('../core/media');
  const sent = [];
  const m = new Media(8099);
  m.registry = {
    list: () => [{ id: 'roku1', name: 'Living room TV', kind: 'tv', caps: ['remote', 'apps'] }, { id: 'old', name: 'Bedroom TV', kind: 'tv', caps: ['remote'] }],
    action: async (id, a, v) => { sent.push([id, a, v]); },
  };
  const r = await m.handle('open netflix on the living room tv');
  assert.match(r.reply, /Opening Netflix on the Living room TV/);
  assert.deepStrictEqual(sent, [['roku1', 'app', 'netflix']]);
  await assert.rejects(m.handle('open disney plus on the garage tv'), /can't find a TV called garage tv/);
  assert.strictEqual(require('../core/apps').appId('Prime Video'), 'prime');
});

test('"the TV" picks the real TV over a Fire Stick; names and rooms both work', async () => {
  process.env.HUB_DATA_DIR = process.env.HUB_DATA_DIR || '/tmp/hub-media-test';
  const { Media } = require('../core/media');
  const sent = [];
  const m = new Media(8099);
  m.registry = {
    list: () => [
      { id: 'lg', name: 'LG OLED', kind: 'tv', adapter: 'lgtv', room: 'Living room', caps: ['apps'] },
      { id: 'ft', name: 'Fire TV', kind: 'tv', adapter: 'firetv', room: 'Living room', caps: ['apps'] },
    ],
    action: async (id, a, v) => { sent.push([id, v]); },
  };
  await m.handle('open netflix on the tv');
  await m.handle('open netflix on the living room tv');
  await m.handle('open netflix on the fire stick');
  assert.deepStrictEqual(sent, [['lg', 'netflix'], ['lg', 'netflix'], ['ft', 'netflix']]);
});

test('Netflix opens the tablet app, or its Play Store page when missing', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-am-'));
  const log = path.join(dir, 'log');
  // A fake `am`: says the app can't be found unless the intent is the Play Store link.
  fs.writeFileSync(path.join(dir, 'am'), '#!/bin/sh\necho "$@" >> ' + log + '\ncase "$*" in *market://*) exit 0;; *) echo "Error: Activity not started, unable to resolve Intent"; exit 0;; esac\n', { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = dir + ':' + old;
  try {
    const apps = require('../core/apps');
    assert.strictEqual(await apps.launch('netflix'), 'store');
    const lines = fs.readFileSync(log, 'utf8').trim().split('\n');
    assert.match(lines[0], /-f 0x10000000 -p com\.netflix\.mediaclient/, 'comes back as it was left');
    assert.match(lines[1], /market:\/\/details\?id=com\.netflix\.mediaclient/);
  } finally { process.env.PATH = old; }
});

test('carols open Spotify: picked by the hub when signed in, otherwise by the Spotify app itself', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), store = require('../core/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-am-')), log = path.join(dir, 'log');
  const am = (says) => { fs.writeFileSync(log, ''); fs.writeFileSync(path.join(dir, 'am'), '#!/bin/sh\necho "$@" >> ' + log + '\necho "' + says + '"\n', { mode: 0o755 }); };
  const old = process.env.PATH, was = store.load().spotify; process.env.PATH = dir + ':' + old;
  try {
    const { Media } = require('../core/media');
    const m = new Media(8099), lines = () => fs.readFileSync(log, 'utf8');
    store.load().spotify = { clientId: '', refreshToken: null };
    am('Starting: Intent');
    assert.match((await m.handle('play christmas carols on spotify')).reply, /Opening Spotify for christmas carols/);
    assert.match(lines(), /MEDIA_PLAY_FROM_SEARCH .*-p com\.spotify\.music .*query christmas carols/);
    am('Starting: Intent');
    assert.strictEqual((await m.handle('open spotify')).reply, 'Opening Spotify.');
    assert.match(lines(), /MAIN .*-p com\.spotify\.music/);
    store.load().spotify = { clientId: 'x', refreshToken: 'r' };
    m.playSpotify = async () => ({ said: 'Carols from Kings', device: 'Tab' });
    am('Starting: Intent');
    const r = await m.handle('play christmas carols');
    assert.strictEqual(r.reply, 'Playing Carols from Kings on Spotify.');
    assert.ok(!r.show && /-f 0x10000000 -p com\.spotify\.music/.test(lines()), 'the app comes up without being started afresh');
    m.playSpotify = async () => { throw new Error('no'); };
    am('Error: Activity not started, unknown error code 101');
    await assert.rejects(m.handle('play christmas carols'), /pinned/);
  } finally { process.env.PATH = old; store.load().spotify = was; }
});

test('Spotify inside the hub: plays on the page\'s own player, no app and no device hunt', async () => {
  const { Media } = require('../core/media'), store = require('../core/store'), was = store.load().spotify;
  try {
    const m = new Media(8099), calls = [];
    store.load().spotify = { clientId: 'x', refreshToken: 'r' };
    assert.ok(!m.view().spotify.canPlay, 'a sign-in from before needs doing again');
    store.load().spotify = { clientId: 'x', refreshToken: 'r', scope: 'streaming user-read-private', deviceId: 'old' };
    assert.ok(m.view().spotify.canPlay);
    m._api = async (how, path, body) => { calls.push(how + ' ' + path + ' ' + JSON.stringify(body || null)); return /search/.test(path) ? { tracks: { items: [{ uri: 'spotify:track:1', name: 'Joy', artists: [{ name: 'Choir' }], album: { images: [{ url: 'a' }] } }] } } : /devices/.test(path) ? { devices: [{ id: 'tv', name: 'TV' }] } : {}; };
    m._schedule = () => {};
    m.setPlayer('abcdef1234567890');
    assert.deepStrictEqual(await m.handle('play joy on spotify'), { reply: 'Playing Joy by Choir on Spotify.', show: 'music' });
    assert.ok(calls.some((c) => c.startsWith('PUT /me/player/play?device_id=abcdef1234567890')) && !calls.some((c) => /devices/.test(c)));
    assert.deepStrictEqual(await m.handle('open spotify'), { reply: 'Here\'s Spotify.', show: 'music' });
    await m.setDevice('tv'); await m.playUri('spotify:playlist:9');
    assert.match(calls[calls.length - 1], /device_id=tv .*spotify:playlist:9/, 'a speaker picked by hand comes first');
    assert.throws(() => m.playUri('http://x'), /played/);
    m.setPlayer('');
    assert.strictEqual(m.view().spotify.here, false);
  } finally { store.load().spotify = was; }
});

test('YouTube search reads the page a computer gets', async () => {
  const http = require('http'), { Media } = require('../core/media'), old = process.env.HUB_YOUTUBE_SEARCH;
  const srv = http.createServer((q, r) => {
    if (/Android|Mobile/.test(q.headers['user-agent'])) { r.writeHead(302, { Location: 'https://m.youtube.com/' }); return r.end(); }
    r.end('<script>var ytInitialData = {"a":[{"videoRenderer":{"videoId":"abcdefghijk","title":{"runs":[{"text":"Carols"}]},"ownerText":{"runs":[{"text":"Choir"}]},"lengthText":{"simpleText":"3:00"}}}]};</script>');
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.HUB_YOUTUBE_SEARCH = 'http://127.0.0.1:' + srv.address().port + '/results';
  try {
    const l = await new Media(8099).searchYoutube('carols');
    assert.strictEqual(l.length, 1); assert.strictEqual(l[0].title, 'Carols'); assert.strictEqual(l[0].id, 'abcdefghijk');
  } finally { srv.close(); if (old === undefined) delete process.env.HUB_YOUTUBE_SEARCH; else process.env.HUB_YOUTUBE_SEARCH = old; }
});

test('in the Home app, the real sites open in a window', async () => {
  const { Media, match } = require('../core/media'), store = require('../core/store'), was = store.load().spotify;
  try {
    store.load().spotify = { clientId: '', refreshToken: null };
    const m = new Media(8099), shown = []; m.on('show', (p, x) => shown.push([p, x && x.url]));
    assert.strictEqual(await m.handle('close youtube'), null, 'nothing to close in a browser');
    m.windows = true;
    m.searchYoutube = async () => [{ id: 'abcdefghijk', title: 'Carols' }];
    assert.strictEqual((await m.handle('open spotify')).reply, 'Here\'s Spotify.');
    await m.handle('open netflix'); await m.handle('play christmas carols on spotify'); await m.handle('play carols on youtube'); await m.handle('close youtube');
    assert.deepStrictEqual(shown, [['music', undefined], ['netflix', undefined], ['spotify', 'https://open.spotify.com/search/christmas%20carols'], ['youtube', 'https://m.youtube.com/watch?v=abcdefghijk'], ['close', undefined]]);
    assert.strictEqual(m.youtube.current, null, 'not also in the hub\'s own player');
    assert.strictEqual(match('close the blinds'), null);
  } finally { store.load().spotify = was; }
});

// Seen on the real tablet: carols turned the Christmas tree on, and then Spotify was searched for "Christmas Fi".
test('Christmas carols are music, however "play" and "Spotify" were heard', async () => {
  const { match, Media } = require('../core/media');
  for (const t of ['christmas carols on spotify', 'lay some christmas carols on spotify', 'play christmas carols spoti fi', 'Play Christmas carols on Spotify for me.', 'some christmas carols', 'play christmas carols sun sporty fi', 'play christmas carols fi']) {
    const m = match(t); assert.ok(m && m.kind === 'play', t); assert.strictEqual(m.query, 'christmas carols', t);
  }
  assert.strictEqual(match('play christmas on spotify').query, 'christmas songs');
  for (const [t, q] of [['play lo fi', 'lo fi'], ['play hi fi', 'hi fi'], ['play christmas', 'christmas'], ['play the best of abba', 'best of abba']]) assert.strictEqual(match(t).query, q);
  for (const t of ['turn on the christmas tree', 'christmas tree on', 'christmas tree', 'turn on the christmas lights', 'christmas lights off', 'set the christmas tree to carols', 'what is on spotify', 'add christmas carols to the list', 'remind me to put christmas songs on spotify']) assert.strictEqual(match(t), null, t);
  assert.strictEqual(match('open spotify').kind, 'open'); assert.strictEqual(match('close spotify').kind, 'close');
  const seen = [], tool = (q, service) => Media.prototype.runTool.call({ handle: async (m) => { seen.push(m.query); return { reply: '' }; } }, 'play_media', { query: q, service });
  await tool('Christmas Fi', 'spotify'); await tool('Lo Fi', 'spotify'); await tool('Christmas Carols Spoti Fi'); await tool('Fix You', 'spotify'); await tool('how to fi', 'youtube');
  assert.deepStrictEqual(seen, ['Christmas songs', 'Lo Fi', 'Christmas Carols', 'Fix You', 'how to fi']);
});

test('no word of a song\'s name goes missing', () => {
  const { match, fullQuery } = require('../core/media');
  for (const t of ['play jingle bells on spotify', 'play bells on spotify', 'play single bells on spotify', 'play jungle bells', 'hey nova play the bells on spotify']) assert.strictEqual(match(t).query, 'jingle bells', t);
  for (const [t, q] of [['play silver bells on spotify', 'silver bells'], ['play jingle bell rock on spotify', 'jingle bell rock'], ['play hells bells on spotify', 'hells bells']]) assert.strictEqual(match(t).query, q);
  assert.strictEqual(fullQuery('Bells', 'play jingle bells on spotify'), 'jingle bells');
  assert.strictEqual(fullQuery('Shake It', 'can you play shake it off by taylor swift on spotify'), 'shake it off by taylor swift');
  assert.strictEqual(fullQuery('Taylor Swift', 'who sings shake it off'), 'Taylor Swift', 'not a request in so many words: hers');
  assert.strictEqual(fullQuery('Mariah Carey', 'play that christmas song everyone hates'), 'Mariah Carey', 'she worked it out: hers');
  assert.strictEqual(fullQuery('carols', 'play carols and then turn on the tree'), 'carols');
});

test('a show on Netflix is for the TV, never for Spotify', async () => {
  const { Media, match } = require('../core/media');
  const st = { kind: 'app', app: 'netflix', title: 'stranger things', device: null };
  for (const s of ['play stranger things on netflix', 'Hey Nova, can you play Stranger Things on Netflix please', 'watch stranger things on net flix', 'let\'s watch stranger things on netflix']) assert.deepStrictEqual(match(s), st, s);
  for (const s of ['play stranger things on netflix on the living room tv', 'play stranger things on the living room tv on netflix']) assert.deepStrictEqual(match(s), Object.assign({}, st, { device: 'living room tv' }), s);
  assert.strictEqual(match('play the lion king on disney plus').app, 'disney');
  assert.strictEqual(match('play the lion king on disney plus').title, 'the lion king');
  assert.deepStrictEqual(match('play something on netflix'), { kind: 'app', app: 'netflix', title: null, device: 'tv' });
  for (const s of ['remind me to watch stranger things on netflix', 'what should i watch on netflix', 'is stranger things on netflix']) assert.strictEqual(match(s), null, s);
  assert.strictEqual(match('play abba on spotify').kind, 'play');

  const tv = { id: 'tv', adapter: 'samsungtv', kind: 'tv', name: '[TV] Living Room', caps: ['onoff', 'apps'], state: { on: false } }, cc = { id: 'cc', adapter: 'chromecast', kind: 'tv', name: 'Living Room TV', caps: [], info: { model: 'Chromecast' }, state: {} };
  const hub = { id: 'h', adapter: 'chromecast', kind: 'speaker', name: 'Kitchen display', caps: [], info: { model: 'Google Home Hub' } }, mon = { id: 'm', adapter: 'samsungtv', kind: 'tv', name: 'Odyssey OLED G8', caps: ['apps'], state: { on: true } };
  const m = new Media(8099), did = [], loud = [], said = []; let list = [tv, cc, hub, mon], fail = null;
  m.registry = { list: () => list, refresh: async () => {}, action: async (id, a, v) => { did.push([id, a, v]); if (fail) throw new Error(fail); } };
  m.askAloud = (t) => loud.push(t) > 0; m.say = (t) => said.push(t);
  process.env.HUB_ASK_CHECK_MS = '5';
  require('../core/store').load().voice = {}; // whatever was saved here before
  assert.match((await m.handle(match('play stranger things on netflix'))).reply, /^Turning on/, 'the Google speaker is only asked when it can hear'); did.length = 0;
  require('../core/store').load().voice = { askGoogle: true };
  assert.strictEqual((await m.handle(match('play stranger things on netflix'))).aloud, true);
  assert.deepStrictEqual(loud, ['Hey Google, play Stranger Things on Netflix on Living Room TV.']); assert.deepStrictEqual(did, []);
  await new Promise((r) => setTimeout(r, 150)); assert.match(said.pop(), /doesn't look like Google started it/);
  cc.state = { app: 'Netflix' }; await m.runTool('play_media', { service: 'netflix', query: 'Stranger Things' }); await new Promise((r) => setTimeout(r, 100)); assert.deepStrictEqual(said, [], 'it is playing: nothing more to say');
  // No Google speaker, or no tablet to ask it: the TV itself.
  list = [tv, cc, mon];
  assert.strictEqual((await m.handle(match('play stranger things on netflix'))).reply, 'Turning on the Living Room TV and opening Netflix. Then pick Stranger Things with your remote.');
  assert.deepStrictEqual(did.pop(), ['tv', 'app', 'netflix']);
  fail = 'It didn\'t switch on.'; await m.handle(match('open netflix on the living room tv')); await new Promise((r) => setTimeout(r, 10)); assert.match(said.pop(), /couldn't open Netflix.*didn't switch on/); fail = null;
  tv.state.on = true; assert.strictEqual((await m.handle(match('open netflix on the living room tv'))).reply, 'Opening Netflix on the Living Room TV.');
});

test('music in the Spotify app on the tablet: stopped, skipped and named by voice, without signing in to Spotify', async () => {
  const { Media } = require('../core/media');
  const m = new Media(8099), keys = []; m.signedIn = () => false; m.now = null; m.on('key', (k) => keys.push(k));
  assert.strictEqual(await m.handle('stop the music'), null); await assert.rejects(m.runTool('play_media', { control: 'pause' }), /control_device/);
  m.tablet = { playing: true, title: 'Jingle Bells', artist: 'Sinatra', at: Date.now() };
  assert.deepStrictEqual(await m.handle('stop the music'), { reply: 'Paused.' }); assert.strictEqual(m.tablet.playing, false);
  assert.deepStrictEqual(await m.runTool('play_media', { control: 'resume' }), { done: 'Playing.', show: undefined });
  for (const q of ['next song', 'the next song']) assert.strictEqual((await m.runTool('play_media', { query: q, service: 'spotify' })).done, 'Skipping.', 'the next song is not a song called that');
  assert.strictEqual((await m.handle('what song is this')).reply, 'This is Jingle Bells by Sinatra.');
  assert.strictEqual((await m.handle('next')).reply, 'Skipping.'); assert.deepStrictEqual(keys, ['pause', 'resume', 'next', 'next', 'next']);
  m.tablet.at = Date.now() - 4 * 60000; assert.strictEqual(await m.handle('stop the music'), null, 'not heard from it for a while');
});

test('"Christmas Carol Pop" heard as "Christmas Air Pop" is still a carol', async () => {
  const { Media, match } = require('../core/media'), seen = [], tool = (query) => Media.prototype.runTool.call({ handle: async (m) => { seen.push(m.query); return { reply: '' }; } }, 'play_media', { query });
  for (const q of ['Christmas Air Pop', 'christmas carol pop', 'Christmas Carols', 'Christmas Karl pop', 'Christmas Chair', 'On Air', 'Hair Christmas']) await tool(q);
  assert.deepStrictEqual(seen, ['Christmas Carol Pop', 'christmas carol pop', 'Christmas Carols', 'Christmas Carol pop', 'Christmas Chair', 'On Air', 'Hair Christmas']);
  assert.strictEqual(match('play christmas air pop on spotify').query, 'christmas carol pop'); assert.strictEqual(match('turn off the christmas air purifier'), null);
});

test('Spotify too busy to say what plays: the card stays, and its key is renewed once, not twice', async () => {
  let busy = false, renewals = 0;
  const srv = http.createServer((req, res) => {
    req.resume();
    const json = (o, st, h) => { res.writeHead(st || 200, Object.assign({ 'Content-Type': 'application/json' }, h)); res.end(JSON.stringify(o)); };
    if (req.url === '/api/token') { renewals++; return setTimeout(() => json({ access_token: 'tok', refresh_token: 'ref' + renewals, expires_in: 3600 }), 60); }
    if (busy) return json({ error: { message: 'API rate limit exceeded' } }, 429, { 'Retry-After': '20' });
    json({ is_playing: true, progress_ms: 1000, device: { name: 'Tablet', volume_percent: 40 }, item: { name: 'O Holy Night', uri: 'u', duration_ms: 200000, artists: [{ name: 'Choir' }], album: { images: [] } } });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const was = [process.env.HUB_SPOTIFY_ACCOUNTS, process.env.HUB_SPOTIFY_API];
  process.env.HUB_SPOTIFY_ACCOUNTS = process.env.HUB_SPOTIFY_API = 'http://127.0.0.1:' + srv.address().port;
  process.env.HUB_DATA_DIR = process.env.HUB_DATA_DIR || '/tmp/hub-media-test';
  const store = require('../core/store'); store.load().spotify = { clientId: 'abc', refreshToken: 'ref' };
  const { Media } = require('../core/media'), m = new Media(8099), waits = [];
  m._schedule = (ms) => { waits.push(ms); };
  try {
    assert.deepStrictEqual(await Promise.all([m._bearer(), m._bearer(), m._bearer()]), ['tok', 'tok', 'tok']);
    assert.strictEqual(renewals, 1);
    assert.strictEqual(store.load().spotify.refreshToken, 'ref1');
    await m.refresh();
    assert.strictEqual(m.now.title, 'O Holy Night');
    busy = true;
    await m.refresh();
    assert.strictEqual(m.now && m.now.title, 'O Holy Night');
    assert.strictEqual(waits.pop(), 20000);
  } finally { [process.env.HUB_SPOTIFY_ACCOUNTS, process.env.HUB_SPOTIFY_API] = was; m.stop(); srv.closeAllConnections(); srv.close(); }
});
