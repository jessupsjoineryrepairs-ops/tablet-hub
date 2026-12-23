'use strict';
// Starting Android apps and Android's own settings screens from the hub (it runs in Termux on the tablet),
// and the streaming apps a TV can be told to open. A web page can't pair Bluetooth or start other apps by itself.
//
// Termux can only start screens while another app is in front if it has "Display over other apps":
// Android Settings → Apps → Termux → Display over other apps → allow (see README).

const { execFile } = require('child_process');

// Streaming apps: tablet package, and the ids the TV's own app store uses.
const APPS = {
  netflix: { name: 'Netflix', pkg: 'com.netflix.mediaclient', roku: '12', samsung: ['11101200001', '3201907018807'], lg: 'netflix', firetv: 'com.netflix.ninja' },
  youtube: { name: 'YouTube', pkg: 'com.google.android.youtube', roku: '837', samsung: ['111299001912'], lg: 'youtube.leanback.v4', firetv: 'com.amazon.firetv.youtube' },
  prime: { name: 'Prime Video', pkg: 'com.amazon.avod.thirdpartyclient', roku: '13', samsung: ['3201512006785'], lg: 'amazon', firetv: 'com.amazon.avod' },
  disney: { name: 'Disney+', pkg: 'com.disney.disneyplus', roku: '291097', samsung: ['3201901017640'], lg: 'com.disney.disneyplus-prod', firetv: 'com.disney.disneyplus' },
  spotify: { name: 'Spotify', pkg: 'com.spotify.music', roku: '22297', samsung: ['3201606009684'], lg: 'spotify-beehive', firetv: 'com.spotify.tv.android' },
};
const PANELS = { bluetooth: 'android.settings.BLUETOOTH_SETTINGS', sound: 'android.settings.SOUND_SETTINGS', wifi: 'android.settings.WIFI_SETTINGS' };
const ALIASES = { 'disney plus': 'disney', 'disney+': 'disney', disneyplus: 'disney', 'prime video': 'prime', 'amazon prime': 'prime', 'amazon prime video': 'prime', amazon: 'prime' };

function appId(name) {
  const k = String(name || '').toLowerCase().trim();
  return APPS[k] ? k : ALIASES[k] || null;
}

const PINNED = /error code 101\b|lock task/i; // what Android says when screen pinning blocks an app

function am(args) {
  return new Promise((resolve, reject) => {
    execFile('am', ['start'].concat(args), { timeout: 8000 }, (err, stdout, stderr) => {
      const out = String(stdout || '') + String(stderr || '');
      if (!err && /brought to the front|has been delivered to currently running/i.test(out) && !/^Error/m.test(out)) return resolve(); // already open: fine
      if (err) return reject(new Error(err.code === 'ENOENT' ? 'The hub can only do this when it runs in Termux on the tablet.' : 'Android refused: ' + out.trim().slice(0, 120)));
      if (PINNED.test(out)) { const e = new Error('The hub is pinned to the screen, so Android won\'t let another app open. Unpin it first, then try again.'); e.pinned = true; return reject(e); }
      if (/Error|does not exist|unable to resolve/i.test(out)) return reject(new Error(/unable to resolve|does not exist/i.test(out) ? 'That app isn\'t installed on the tablet.' : out.trim().slice(0, 120)));
      resolve();
    });
  });
}

// Opens the app on the tablet; if it isn't installed, opens its Play Store page instead. Resolves 'app' or 'store'.
const launch = async (id) => { // comes back to the app as it was left (music playing, half-way through signing in), never afresh
  const a = APPS[appId(id)];
  if (!a) throw new Error('Unknown app');
  try {
    const start = () => am(['-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-f', '0x10000000', '-p', a.pkg]);
    // The first start can fail while Android wakes the app; try once more before giving up.
    try { await start(); } catch (e) { if (e.pinned || /isn't installed|only do this when/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 600)); await start(); }
    return 'app';
  } catch (e) {
    if (!/isn't installed/.test(e.message)) throw e;
    await am(['-a', 'android.intent.action.VIEW', '-d', 'market://details?id=' + a.pkg]);
    return 'store';
  }
};
// Opens Spotify and has it find and play something by itself: Android's own "play this" request, which needs no sign-in on the hub.
const playSearch = (query) => am(['-a', 'android.media.action.MEDIA_PLAY_FROM_SEARCH', '-f', '0x10000000', '-p', APPS.spotify.pkg, '--es', 'android.intent.extra.focus', 'vnd.android.cursor.item/*', '--es', 'query', String(query)]);
const openSettings = (panel) => (PANELS[panel] ? am(['-a', PANELS[panel]]) : Promise.reject(new Error('Unknown settings screen')));

// Routes: POST /api/android/launch {app}  and  POST /api/android/settings {panel}. Returns true when handled.
async function http(req, res, p, readBody, send) {
  if (req.method !== 'POST' || (p !== '/api/android/launch' && p !== '/api/android/settings')) return false;
  const body = await readBody(req);
  try {
    let how = null;
    if (p === '/api/android/launch') how = await launch(body.app); else await openSettings(String(body.panel || ''));
    send(res, 200, { ok: true, opened: how });
  } catch (e) { send(res, 400, { ok: false, error: e.message }); }
  return true;
}

// Other apps by what's in their id (TVs and sticks each have their own ids for the same app).
const OTHER_APPS = [[/tvnz/, 'TVNZ+'], [/threenow|3now|mediaworks/, 'ThreeNow'], [/neon/, 'Neon'], [/skysport/, 'Sky Sport Now'], [/skygo/, 'Sky Go'], [/plex/, 'Plex'], [/twitch/, 'Twitch'], [/apple\.?tv|apple\.atve/, 'Apple TV'], [/youtube|smarttube/, 'YouTube'], [/netflix/, 'Netflix'], [/disney/, 'Disney+'], [/spotify/, 'Spotify'], [/kodi|xbmc/, 'Kodi'], [/\bvlc\b|videolan/, 'VLC']];
function appName(id) { const s = String(id || '').toLowerCase(), k = OTHER_APPS.find((x) => x[0].test(s)); return k ? k[1] : null; }

module.exports = { appName, APPS, PINNED, appId, launch, playSearch, openSettings, http };
