'use strict';
// Chromecast, Google/Nest speakers and displays, and TVs with Chromecast built in.
// Uses the Cast protocol (port 8009) for volume and play/pause of whatever is playing.

const { Client, DefaultMediaReceiver } = require('castv2-client');
const net = require('../core/net');
const { clamp } = require('../core/color');

function withClient(dev, fn) {
  return new Promise((resolve, reject) => {
    const client = new Client();
    let done = false;
    const finish = (err, val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { client.close(); } catch (e) {}
      if (err) reject(err); else resolve(val);
    };
    const timer = setTimeout(() => finish(new Error('timeout')), 6000);
    client.on('error', (e) => finish(e));
    client.connect({ host: dev.ip, port: dev.port || 8009 }, () => {
      fn(client).then((v) => finish(null, v), (e) => finish(e));
    });
  });
}

const p = (fn) => new Promise((res, rej) => fn((err, v) => (err ? rej(err) : res(v))));

async function mediaSession(client) {
  const sessions = await p((cb) => client.getSessions(cb));
  const s = (sessions || []).find((x) => !x.isIdleScreen && (x.namespaces || []).some((n) => n.name === 'urn:x-cast:com.google.cast.media'));
  if (!s) return { session: null, other: (sessions || []).find((x) => !x.isIdleScreen && x.displayName && !/^(backdrop|ambient)/i.test(x.displayName)) || null };
  const app = await p((cb) => client.join(s, DefaultMediaReceiver, cb));
  const status = await p((cb) => app.getStatus(cb)).catch(() => null);
  return { session: s, app, status };
}

// What is playing, from the speaker's media status: { playing, paused, title, artist, art }.
function track(ms) {
  const st = ms && ms.playerState, md = (ms && ms.media && ms.media.metadata) || {};
  const live = st === 'PLAYING' || st === 'BUFFERING' || st === 'PAUSED', art = (md.images || []).map((x) => x && x.url).filter((x) => /^https?:/.test(x || ''))[0];
  return { playing: st === 'PLAYING' || st === 'BUFFERING', paused: st === 'PAUSED', skip: live && !!((ms.supportedMediaCommands || 0) & 64), title: (live && (md.title || md.songName)) || null,
    artist: (live && (md.artist || md.albumArtist || md.subtitle)) || null, art: (live && art) || null };
}
const CAPS = ['playpause', 'stop', 'volume'];

// Plugged into a TV, or a TV itself. "Chromecast Audio" is the one Chromecast that is a speaker.
const isTv = (model) => /tv|^chromecast(?! audio)|bravia|shield/i.test(model || '');

function fromTxt(ip, port, txt) {
  return {
    id: 'cast-' + String(txt.id || ip).toLowerCase(), adapter: 'chromecast',
    kind: isTv(txt.md) ? 'tv' : 'speaker',
    ip, port: port || 8009, name: txt.fn || 'Chromecast', caps: CAPS.slice(), info: { model: txt.md },
  };
}

module.exports = {
  name: 'chromecast',
  label: 'Google Cast',
  mdnsServices: ['_googlecast._tcp.local'],
  fromMdns(svc) { return fromTxt(svc.ip, svc.port, svc.txt || {}); },

  probePorts: [8008],
  async probe(ip) {
    const r = await net.getJson('http://' + ip + ':8008/setup/eureka_info?params=name,device_info', { timeout: 1500 });
    if (!r || !r.name) return null;
    const di = r.device_info || {};
    return fromTxt(ip, 8009, { id: (di.ssdp_udn || di.mac_address || ip).replace(/[-:]/g, ''), fn: r.name, md: di.model_name });
  },

  async refresh(dev) {
    const st = await withClient(dev, async (client) => {
      const vol = await p((cb) => client.getVolume(cb));
      const m = await mediaSession(client);
      const t = track(m.status);
      const on = m.session || (dev.kind === 'tv' && m.other) || null; // an app is open on the TV, even if it doesn't say what it plays
      return Object.assign(t, {
        app: on ? on.displayName || '' : null,
        volume: Math.round((vol.level || 0) * 100), muted: !!vol.muted,
        nowPlaying: on ? [on.displayName, t.title].filter(Boolean).join(' – ') : null,
      });
    });
    st.on = st.playing;
    if (!dev.caps.includes('stop')) dev.caps = CAPS.slice(); // found before the hub could stop it
    dev.state = Object.assign({}, dev.state, st);
  },

  async action(dev, action, value) {
    await withClient(dev, async (client) => {
      if (action === 'volume') return p((cb) => client.setVolume({ level: clamp(value, 0, 100) / 100 }, cb));
      if (action === 'play' || action === 'pause' || action === 'power') {
        const m = await mediaSession(client);
        if (!m.app) throw new Error('Nothing is playing on this device');
        const play = action === 'play' || (action === 'power' && value);
        return p((cb) => (play ? m.app.play(cb) : m.app.pause(cb)));
      }
      if (action === 'next' || action === 'previous') { // its own queue
        const m = await mediaSession(client);
        if (!m.app) throw new Error('Nothing is playing on this device');
        return p((cb) => m.app.media.sessionRequest({ type: 'QUEUE_UPDATE', jump: action === 'next' ? 1 : -1 }, cb));
      }
      if (action === 'stop') {
        const m = await mediaSession(client);
        if (m.app) await p((cb) => client.stop(m.app, cb));
        return;
      }
      throw new Error('Unknown action ' + action);
    });
  },
};
module.exports._test = { track, isTv };
