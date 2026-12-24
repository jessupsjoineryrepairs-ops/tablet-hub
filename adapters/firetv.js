'use strict';
// Amazon Fire TV / Fire TV Stick, controlled with Android's "adb" over the Wi-Fi (the hub runs `adb` from Termux).
// One-off on the Fire TV: Settings → My Fire TV → About → select the device name 7 times, then
// Settings → My Fire TV → Developer options → ADB debugging ON. The first command makes the TV ask
// "Allow USB debugging?": choose "Always allow" with the Fire TV remote.

const { execFile } = require('child_process');
const { APPS, appName } = require('../core/apps');

const KEYS = ['Power', 'VolumeUp', 'VolumeDown', 'Mute', 'Home', 'Back', 'Up', 'Down', 'Left', 'Right', 'Select', 'Play', 'Menu'];
const KEYCODE = { Home: 'KEYCODE_HOME', Back: 'KEYCODE_BACK', Up: 'KEYCODE_DPAD_UP', Down: 'KEYCODE_DPAD_DOWN', Left: 'KEYCODE_DPAD_LEFT', Right: 'KEYCODE_DPAD_RIGHT',
  Select: 'KEYCODE_DPAD_CENTER', Play: 'KEYCODE_MEDIA_PLAY_PAUSE', Menu: 'KEYCODE_MENU', VolumeUp: 'KEYCODE_VOLUME_UP', VolumeDown: 'KEYCODE_VOLUME_DOWN', Mute: 'KEYCODE_VOLUME_MUTE' };

const plain = (m) => { const e = new Error(m); e.plain = true; return e; };
let installing = null;

function run(args, timeout) {
  return new Promise((resolve, reject) => {
    execFile('adb', args, { timeout: timeout || 8000 }, (err, stdout, stderr) => {
      const out = String(stdout || '') + String(stderr || '');
      if (err && err.code === 'ENOENT') return reject(Object.assign(new Error('no adb'), { noAdb: true }));
      resolve({ out, code: err ? (err.code || 1) : 0 });
    });
  });
}

// The helper program isn't there yet: install it once in the background (Termux's "android-tools").
function installAdb() {
  if (!installing) {
    installing = new Promise((res) => execFile('pkg', ['install', '-y', 'android-tools'], { timeout: 300000 }, () => res())).then(() => { installing = null; });
  }
  return plain('Setting up the Fire TV helper now (about a minute). Try again shortly.');
}

const linked = new Map(); // address -> when it last answered: then there is no need to connect again before every button
async function shell(dev, cmd) {
  const target = dev.ip + ':' + (dev.port || 5555);
  try {
    let r = null;
    if (Date.now() - (linked.get(target) || 0) < 60000) { r = await run(['-s', target, 'shell', cmd], 10000); if (/unauthorized|device offline|not found|no devices/i.test(r.out)) r = null; }
    linked.delete(target);
    if (!r) {
      const c = await run(['connect', target], 6000);
      if (/unauthorized/i.test(c.out)) throw plain('Look at the Fire TV: choose "Always allow" on the USB debugging message, then try again.');
      if (/refused|failed|unable|timed out|no route/i.test(c.out) && !/connected to|already connected/i.test(c.out)) {
        throw plain('Can\'t reach the Fire TV. Check it is on, and that Settings → My Fire TV → Developer options → ADB debugging is ON.');
      }
      r = await run(['-s', target, 'shell', cmd], 10000);
    }
    if (/unauthorized/i.test(r.out)) throw plain('Look at the Fire TV: choose "Always allow" on the USB debugging message, then try again.');
    if (/device offline|not found|no devices/i.test(r.out)) throw plain('The Fire TV isn\'t answering. Turn it on and try again.');
    if (!r.code) linked.set(target, Date.now());
    return r.out;
  } catch (e) {
    if (e.noAdb) throw installAdb();
    throw e;
  }
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// What's on, from Android's own lists: the title if the app gives one, with the app's name; else just the app. Null on the home screen.
function showing(out, pausedToo) {
  const focus = (/mCurrentFocus=.*?\s([\w.]+)\//.exec(out) || [])[1] || '';
  const key = Object.keys(APPS).find((k) => APPS[k].firetv && APPS[k].firetv === focus);
  const app = key ? APPS[key].name : appName(focus);
  let title = null, pkg = '', playing = false;
  for (const line of out.split('\n')) {
    const p = /package=([\w.]+)/.exec(line), s = /state=PlaybackState\s*\{state=(?:\w+\()?(\d+)/.exec(line), d = /metadata:.*description=(.*)$/.exec(line);
    if (p) { pkg = p[1]; playing = false; }
    if (s) playing = s[1] === '3' || s[1] === '6' || (!!pausedToo && s[1] === '2' && pkg === focus);
    if (d && playing && !title && (!focus || pkg === focus)) title = d[1].split(', ').filter((x) => x && x.trim() !== 'null')[0] || null;
  }
  return [app, title && title.trim()].filter(Boolean).join(' – ') || null;
}

// Playing or paused, from the app on the screen. Neither when it doesn't say.
function playback(out) {
  const focus = (/mCurrentFocus=.*?\s([\w.]+)\//.exec(out) || [])[1] || '';
  let pkg = '', st = '';
  for (const line of out.split('\n')) {
    const p = /package=([\w.]+)/.exec(line), s = /state=PlaybackState\s*\{state=(?:\w+\()?(\d+)/.exec(line);
    if (p) pkg = p[1];
    if (s && focus && pkg === focus && /^[236]$/.test(s[1])) st = st === '3' ? st : s[1];
  }
  return { playing: st === '3' || st === '6', paused: st === '2' };
}

module.exports = {
  showing, playback,
  name: 'firetv',
  label: 'Fire TV',
  mdnsServices: ['_amzn-wplay._tcp.local'],
  help: 'One-off on the Fire TV: Settings → My Fire TV → About → select the device name 7 times. Then Settings → My Fire TV → Developer options → ADB debugging ON. The first time the hub talks to it, the TV asks "Allow USB debugging?": choose Always allow with the Fire TV remote.',

  probePorts: [5555],
  // ADB debugging switched on: port 5555 answers. Nothing else on a home network normally does.
  async probe(ip, port, hint) {
    const name = (hint && hint.name) || 'Fire Stick';
    return module.exports.fromIp(ip, /fire|amazon|aft/i.test(name) ? name : 'Fire Stick');
  },

  fromIp(ip, name) {
    return {
      id: 'firetv-' + ip.replace(/\./g, '-'), adapter: 'firetv', kind: 'tv', ip, port: 5555, name: name || 'Fire Stick',
      caps: ['onoff', 'remote', 'apps'], info: { keys: KEYS, apps: Object.keys(APPS).filter((k) => APPS[k].firetv) }, state: { on: true }, guess: true,
    };
  },

  fromMdns(svc) {
    const t = svc.txt || {};
    const name = t.n || t.fn || svc.name || 'Fire TV';
    return {
      id: 'firetv-' + (slug(name) || svc.ip.replace(/\./g, '-')), adapter: 'firetv', kind: 'tv', ip: svc.ip, port: 5555, name: String(name).replace(/\._amzn-wplay.*$/, ''),
      caps: ['onoff', 'remote', 'apps'], info: { keys: KEYS, apps: Object.keys(APPS).filter((k) => APPS[k].firetv) }, state: { on: true }, guess: true,
    };
  },

  async refresh(dev) {
    try {
      const out = await shell(dev, 'dumpsys power | grep -m1 mWakefulness; dumpsys window | grep mCurrentFocus; dumpsys media_session | grep -E "package=|state=PlaybackState|metadata:"');
      const on = /Awake/i.test(out);
      dev.state = Object.assign({}, dev.state, { on, nowPlaying: on ? showing(out) : null }, on ? playback(out) : { playing: false, paused: false }, { title: (on && (showing(out, true) || '').split(' – ')[1]) || null });
    } catch (e) {
      if (e.plain && /Always allow|Setting up/.test(e.message)) throw e; // needs the person: show it
      dev.state = Object.assign({}, dev.state, { on: false, nowPlaying: null, playing: false, paused: false, title: null });
    }
  },

  async action(dev, action, value) {
    // "Connect": the first command makes the TV ask "Allow USB debugging?". Choose Always allow with the Fire TV remote.
    if (action === 'connect') {
      const out = await shell(dev, 'echo connected');
      if (!/connected/.test(out)) throw plain('Look at the Fire TV: choose "Always allow" on the message, then tap Connect again.');
      dev.state = Object.assign({}, dev.state, { on: true });
      return;
    }
    if (action === 'power') { await shell(dev, 'input keyevent ' + (value ? 'KEYCODE_WAKEUP' : 'KEYCODE_SLEEP')); return; }
    if (action === 'app') {
      const a = APPS[value];
      if (!a || !a.firetv) throw plain('That app isn\'t available on this Fire TV');
      if (dev.state && dev.state.on === false) { await shell(dev, 'input keyevent KEYCODE_WAKEUP'); await new Promise((r) => setTimeout(r, 2500)); }
      const out = await shell(dev, 'monkey -p ' + a.firetv + ' -c android.intent.category.LAUNCHER 1');
      if (/No activities found|monkey aborted/i.test(out)) throw plain(a.name + ' isn\'t installed on that Fire TV.');
      return;
    }
    if (action === 'key' && value === 'Pause') action = 'pause'; // (its remote has one button for both)
    if (action === 'key') {
      if (KEYS.indexOf(value) < 0) throw plain('Unknown button');
      if (value === 'Power') return module.exports.action(dev, 'power', dev.state.on === false);
      await shell(dev, 'input keyevent ' + KEYCODE[value]);
      return { skipRefresh: true };
    }
    if (action === 'play' || action === 'pause') {
      // The remote's button is play and pause in one: pressed for "pause" on something that's paused already, it would start it again. So that one only
      // when the Fire TV says it's the other way round; otherwise the key that can do just the one thing.
      const at = playback(await shell(dev, 'dumpsys window | grep mCurrentFocus; dumpsys media_session | grep -E "package=|state=PlaybackState"').catch((e) => { if (e.plain) throw e; return ''; }));
      await shell(dev, 'input keyevent ' + ((action === 'pause' ? at.playing : at.paused) ? 'KEYCODE_MEDIA_PLAY_PAUSE' : action === 'pause' ? 'KEYCODE_MEDIA_PAUSE' : 'KEYCODE_MEDIA_PLAY'));
      return;
    }
    throw new Error('Unknown action ' + action);
  },
};
