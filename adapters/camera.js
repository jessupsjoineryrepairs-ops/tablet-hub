'use strict';
// IP cameras that offer RTSP or an HTTP snapshot (Tapo, Reolink, Eufy with RTSP on,
// Hikvision, Dahua/Amcrest, most ONVIF cameras). The dashboard shows a still image that refreshes.
// Ring, Nest, Arlo, Blink and most doorbells only work through their own cloud apps.

const { spawn } = require('child_process');
const net = require('../core/net');

const cache = new Map(); // id -> { at, jpeg }

function candidates(ip, user, pass) {
  const cred = user ? encodeURIComponent(user) + ':' + encodeURIComponent(pass || '') + '@' : '';
  const r = (path) => 'rtsp://' + cred + ip + ':554' + path;
  return [
    r('/stream2'), // Tapo (low-res stream: quicker)
    'http://' + ip + '/cgi-bin/api.cgi?cmd=Snap&channel=0&rs=hub&user=' + encodeURIComponent(user || '') + '&password=' + encodeURIComponent(pass || ''), // Reolink
    r('/h264Preview_01_sub'), // Reolink
    r('/live0'), // Eufy
    r('/Streaming/Channels/102'), // Hikvision
    r('/cam/realmonitor?channel=1&subtype=1'), // Dahua / Amcrest
    r('/onvif1'), r('/stream1'), r('/live'), r('/11'), r('/'),
  ];
}

function ffmpegFrame(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = spawn(process.env.HUB_FFMPEG || 'ffmpeg', ['-loglevel', 'error', '-rtsp_transport', 'tcp', '-i', url,
        '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '6', '-f', 'image2', '-vcodec', 'mjpeg', 'pipe:1']);
    } catch (e) { reject(e); return; }
    const out = [];
    let err = '';
    const t = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('Camera did not send a picture in time')); }, timeout);
    proc.stdout.on('data', (d) => out.push(d));
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('error', (e) => {
      clearTimeout(t);
      reject(e.code === 'ENOENT' ? new Error('ffmpeg is not installed. In Termux run: pkg install ffmpeg') : e);
    });
    proc.on('close', (code) => {
      clearTimeout(t);
      const buf = Buffer.concat(out);
      if (code === 0 && buf.length > 1000) resolve(buf);
      else reject(new Error(require('../core/live').refused(err) ? 'Wrong camera username or password' : 'No picture from this address'));
    });
  });
}

async function grab(url) {
  if (/^https?:/.test(url)) {
    const u = new URL(url);
    const opts = { raw: true, timeout: 6000 };
    if (u.username) { opts.auth = decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password); u.username = ''; u.password = ''; }
    const r = await net.request('GET', u.toString(), opts);
    if (r.status === 401) throw new Error('Wrong camera username or password');
    if (r.status !== 200 || !/image/.test(r.headers['content-type'] || '') || r.body.length < 1000) throw new Error('No picture from this address');
    return r.body;
  }
  return ffmpegFrame(url);
}

// The camera's small and full-size streams. Cameras usually offer both on different paths.
const STREAM_PAIRS = [
  ['/stream2', '/stream1'], // Tapo
  ['/h264Preview_01_sub', '/h264Preview_01_main'], // Reolink
  ['/Streaming/Channels/102', '/Streaming/Channels/101'], // Hikvision
  ['subtype=1', 'subtype=0'], // Dahua / Amcrest
];
function streamUrls(url) {
  for (const [sub, main] of STREAM_PAIRS) {
    if (url.includes(sub)) return { sub: url, main: url.replace(sub, main) };
    if (url.includes(main)) return { sub: url.replace(main, sub), main: url };
  }
  return { sub: url, main: url };
}
const canLive = (dev) => /^rtsps?:/i.test((dev.config && dev.config.url) || '');
function setCaps(dev) { dev.caps = canLive(dev) ? ['snapshot', 'live'] : ['snapshot']; }

function hide(url) { return url.replace(/\/\/[^@/]*@/, '//***@').replace(/password=[^&]*/, 'password=***'); }

module.exports = {
  _test: { streamUrls },
  name: 'camera',
  label: 'Camera',
  fields: [
    { key: 'username', label: 'Camera username' },
    { key: 'password', label: 'Camera password', type: 'password' },
    { key: 'url', label: 'Or the full stream address, if you know it (optional)', placeholder: 'rtsp://user:pass@192.168.4.50:554/stream1' },
  ],
  help: 'Enter the camera account username and password. Tapo: make one in the Tapo app (the camera → ⚙ → Advanced Settings → Camera Account). It is not your Tapo login. If it won\'t connect, turn on Third-Party Compatibility in the Tapo app (Me → Tapo Lab). Eufy: turn on RTSP in the Eufy app. Ring, Nest, Arlo and Blink cannot be shown here.',

  // Found by the RTSP port sweep or ONVIF discovery (see discovery/).
  probePorts: [554],
  async probe(ip, port, hints) {
    if (port !== 554) return null;
    return {
      id: 'camera-' + ip.replace(/\./g, '-'), adapter: 'camera', kind: 'camera', ip,
      name: (hints && hints.name) || 'Camera ' + ip.split('.').pop(), caps: ['snapshot'],
      needs: undefined, info: { model: (hints && hints.model) || 'RTSP camera' },
    };
  },

  async refresh(dev) {
    if (!dev.config.url) { dev.needs = 'credentials'; return; }
    dev.needs = null;
    setCaps(dev);
    dev.state = { hasPicture: true };
  },
  refreshWhileUnpaired: true,

  async action(dev, action, value) {
    if (action === 'credentials') {
      const v = value || {};
      const list = v.url ? [v.url] : candidates(dev.ip, v.username, v.password);
      let lastErr = null;
      let noFfmpeg = null;
      for (const url of list) {
        if (noFfmpeg && /^rtsp:/.test(url)) continue; // still try the HTTP snapshot addresses
        try {
          const jpeg = await grab(url);
          dev.config.url = url;
          dev.needs = null;
          dev.info = Object.assign({}, dev.info, { stream: hide(url) });
          setCaps(dev);
          cache.set(dev.id, { at: Date.now(), jpeg });
          return {};
        } catch (e) {
          if (/ffmpeg is not installed/.test(e.message)) { noFfmpeg = e; continue; }
          lastErr = e;
          if (/Wrong camera/.test(e.message)) break;
        }
      }
      throw noFfmpeg || lastErr || new Error('Could not get a picture from this camera');
    }
    throw new Error('Unknown action ' + action);
  },

  // Live video (see core/live.js): the small stream for the camera wall, the full one full screen.
  async liveSource(dev, quality) {
    if (!canLive(dev)) throw new Error('This camera only gives still pictures here');
    return { url: streamUrls(dev.config.url)[quality === 'main' ? 'main' : 'sub'] };
  },

  // Returns a JPEG Buffer. Cached for a few seconds so several screens don't hammer the camera.
  async snapshot(dev) {
    if (!dev.config.url) throw new Error('Camera not set up');
    const c = cache.get(dev.id);
    if (c && Date.now() - c.at < 4000) return c.jpeg;
    const jpeg = await grab(dev.config.url);
    cache.set(dev.id, { at: Date.now(), jpeg });
    return jpeg;
  },
};
