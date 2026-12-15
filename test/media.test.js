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
  assert.deepStrictEqual(t('play shake it off by taylor swift'), { kind: 'play', query: 'shake it off by taylor swift', service: null });
  assert.deepStrictEqual(t('Please play Abba on Spotify'), { kind: 'play', query: 'abba', service: 'spotify' });
  assert.deepStrictEqual(t('play cat videos on youtube'), { kind: 'play', query: 'cat videos', service: 'youtube' });
  assert.deepStrictEqual(t('play youtube baby shark'), { kind: 'play', query: 'baby shark', service: 'youtube' });
  assert.strictEqual(t('play some music by queen').query, 'queen');
  assert.deepStrictEqual(t('pause the music'), { kind: 'control', action: 'pause', bare: false });
  assert.strictEqual(t('skip').bare, true);
  assert.strictEqual(t('what song is this').action, 'whats-playing');
  assert.strictEqual(t('turn on the lights'), null);
  assert.strictEqual(t('open youtube').service, 'youtube');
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
