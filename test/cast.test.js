'use strict';
// A pretend Google speaker (the real Cast protocol, over TLS): however the music is stopped, its card has to go.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { Server } = require('castv2');
const cast = require('../adapters/chromecast');
const { now } = require('../public/playing');

test('music stopped on a Google speaker or display is seen as stopped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', dir + '/k', '-out', dir + '/c', '-days', '2', '-subj', '/CN=pretend'], { stdio: 'ignore' });
  const s = new Server({ key: fs.readFileSync(dir + '/k'), cert: fs.readFileSync(dir + '/c') });
  fs.rmSync(dir, { recursive: true });
  const NS = 'urn:x-cast:com.google.cast.', st = { app: true, state: 'PLAYING', silent: false };
  s.on('message', (client, from, to, ns, data) => {
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    const say = (o) => s.send(client, to, from, ns, JSON.stringify(Object.assign({ requestId: m.requestId }, o)));
    if (m.type === 'PING') say({ type: 'PONG' });
    if (ns === NS + 'receiver') {
      if (m.type === 'STOP') st.app = false;
      const music = { appId: 'CC32E753', displayName: 'Spotify', sessionId: 's1', transportId: 't1', isIdleScreen: false, namespaces: [{ name: NS + 'media' }] };
      const idle = { appId: 'E8C28D3C', displayName: 'Backdrop', sessionId: 's0', transportId: 't0', isIdleScreen: true, namespaces: [] };
      say({ type: 'RECEIVER_STATUS', status: { volume: { level: 0.4, muted: false }, applications: [st.app ? music : idle] } });
    }
    if (ns === NS + 'media' && !st.silent) {
      if (m.type === 'PAUSE') st.state = 'PAUSED'; if (m.type === 'PLAY') st.state = 'PLAYING';
      say({ type: 'MEDIA_STATUS', status: st.state === 'NONE' ? [] : [{ mediaSessionId: 1, playerState: st.state, supportedMediaCommands: 79, media: { metadata: { title: 'Silent Night', artist: 'Enya' } } }] });
    }
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const dev = { id: 'h', adapter: 'chromecast', kind: 'speaker', name: 'Front lounge hub', ip: '127.0.0.1', port: s.server.address().port, caps: ['playpause', 'stop', 'volume'], info: { model: 'Google Nest Hub' }, state: {}, online: true };
  // What the card would do: it goes when nothing plays, "paused" included (only the card's own Pause button keeps it).
  const card = async () => { await cast.refresh(dev); return now([dev]).map((o) => o.title + ' ' + o.playing).join(); };
  await new Promise((ok) => setTimeout(ok, 500)); // the Cast library reads its message format first
  try {
    assert.strictEqual(await card(), 'Silent Night true');
    await cast.action(dev, 'pause'); assert.strictEqual(await card(), 'Silent Night false');
    await cast.action(dev, 'play'); assert.strictEqual(await card(), 'Silent Night true');
    st.state = 'IDLE'; assert.strictEqual(await card(), '', '"Hey Google, stop": still open, nothing lined up');
    st.state = 'NONE'; assert.strictEqual(await card(), '', 'the song is over');
    st.state = 'PLAYING'; assert.strictEqual(await card(), 'Silent Night true');
    await cast.action(dev, 'stop'); assert.strictEqual(await card(), '', 'back to its clock and photos');
  } finally { s.close(); }
});
