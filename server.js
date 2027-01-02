'use strict';
// Wall Tablet Hub: finds smart devices on the Wi-Fi, controls them locally,
// and serves the touch dashboard on http://localhost:8080

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFile } = require('child_process');

const adapters = require('./adapters');
const store = require('./core/store');
const net = require('./core/net');
const { Registry } = require('./core/registry');
const discovery = require('./discovery');
const { Automation } = require('./core/automation');
const { Assistant } = require('./core/assistant');
const { Weather } = require('./core/weather');
const { Photos } = require('./core/photos');
const icons = require('./core/icons');
const { Google } = require('./core/google');
const { Media } = require('./core/media');
const apps = require('./core/apps');
const { frameable } = require('./core/frameable');
const { Live } = require('./core/live');
const { Voice, modelPath } = require('./core/voice');
const { Timers } = require('./core/timers');
const { TabletCam, MAX_BYTES: CAM_BYTES } = require('./core/tabletcam');
const { UpdatePace } = require('./core/updatepace');
const security = require('./core/security');
const { Tree } = require('./core/tree');
const { forgetDevices, forgetTree } = require('./core/forget');
const { Fx } = require('./core/fx');
const lightplan = require('./core/lightplan'), myfx = require('./core/myfx'), designs = require('./core/designs');
const { Phone } = require('./core/phone');
const { Rules } = require('./core/rules');
const { Notes } = require('./core/notes');
const { Lists } = require('./core/lists');
const { Backup } = require('./core/backup');

// Never let one stray error take the hub down (this is a wall display). Registered first, so it also covers startup.
process.on('uncaughtException', (e) => console.error('[error]', e));
process.on('unhandledRejection', (e) => console.error('[error]', e));
// Boot check: the updater starts the new version like this (spare port, empty data folder, nothing touching devices) and only switches over if /health answers.
const BOOT_CHECK = process.env.HUB_BOOT_CHECK === '1';
// Run a startup step so that a failure in it is logged but can never stop the hub from starting.
const W1 = (req, fn) => { const w = require('./core/bywhom'); return w.by(w.screen(req), fn); }; // done by the one at this screen
function safely(name, fn) { try { return fn(); } catch (e) { console.warn('[startup] ' + name + ' skipped:', e && e.message); } }

const PORT = Number(process.env.HUB_PORT || 8080);
const HOST = process.env.HUB_HOST || '0.0.0.0';
// When the front door (tools/front.js) is in use, the hub listens on an inside port but is known to the outside by the public one.
const PUBLIC_PORT = Number(process.env.HUB_PUBLIC_PORT || PORT);
const POLL_MS = Number(process.env.HUB_POLL_MS || 20000), GLANCE_MS = Number(process.env.HUB_GLANCE_MS || 10000);
const PUBLIC = path.join(__dirname, 'public');
const VERSION = require('./package.json').version;
// Fingerprint of the dashboard files: when an update changes them, open screens reload themselves.
function computeBuild() {
  const h = require('crypto').createHash('sha1');
  for (const f of ['index.html', 'shell.html', 'app.js', 'pace.js', 'camworker.js', 'night.js', 'hush.js', 'camzoom.js', 'knows.js', 'lookout.js', 'nights.js', 'style.css', 'voice.js', 'media.js', 'lists.js', 'notes.js', 'noteshapes.js', 'photoshape.js', 'selfie.js', 'face/worker.js', 'face/net.bin', 'drawer.js', 'bike.js', 'nova-live.js', 'bedroom.html', 'bedroom.js', 'mic-worklet.js', 'phone.js', 'phone.css', 'looks.js', 'playing.js', 'effects.js', 'moves.js', 'glow.js', 'lights.js', 'all.js', 'fxlists.js', 'maker.js', 'globe.js', 'rainmap.js', 'nextrain.js', 'scene.js', 'live.js', 'art.js', 'card.js', 'schemes.js', 'plan.js', 'ear/worker.js', 'ear/nova.bin', 'hands.js', 'minimise.js', 'snap.js', 'hand/worker.js', 'hand/turn.js']) { try { h.update(fs.readFileSync(path.join(__dirname, 'public', f))); } catch (e) { /* missing file */ } }
  return h.digest('hex').slice(0, 12);
}
let BUILD = computeBuild();

const registry = new Registry(adapters);
registry.setOff(store.load().settings.offBrands);
// Once: take off the Settings PIN set before (it was locking the owner out). A new one can be set in Settings → More.
safely('pin migration', () => {
  const db = store.load();
  if (!db.settings.pinClearedV1) { delete db.security; db.settings.pinClearedV1 = true; store.save(); }
});
safely('off kinds', () => registry.setOffKinds(store.load().settings.offKinds));
// One-off: Twinkly was left off because logging in to every string glitched the light show. Now only the tree strings are used.
safely('tree migration', () => {
  const db = store.load();
  if (!db.settings.treeV1) { db.settings.offBrands = (db.settings.offBrands || []).filter((b) => b !== 'twinkly'); db.settings.treeV1 = true; store.save(); registry.setOff(db.settings.offBrands); }
});
// Once: the front lawn camera was set to play only when tapped (its battery ran flat). Its alerts are off in the Arlo app now, so it's live again.
safely('front lawn', () => {
  const db = store.load();
  if (db.settings.lawnV2) return;
  const lawn = registry.list().filter((d) => d.adapter === 'arlo' && d.kind === 'camera' && /front\s*(lawn|yard)/i.test(d.name)).map((d) => d.id);
  db.settings.tapLive = (db.settings.tapLive || []).filter((id) => !lawn.includes(id)); delete db.settings.lawnV1; db.settings.lawnV2 = true; store.save();
});
// Once: the Arlo camera called Front Lawn is the bedroom's, asked for by its owner: another camera looks at the front lawn now.
safely('bedroom camera', () => {
  const s = store.load().settings, cam = registry.list().find((d) => d.adapter === 'arlo' && d.kind === 'camera' && /^\s*front\s*lawn\s*$/i.test(d.name));
  if (s.lawnNameV1 || !cam) return;
  s.lawnNameV1 = true; store.save();
  registry.action(cam.id, 'rename', 'Bedroom').catch((e) => console.error('[hub] could not rename a camera: ' + e.message));
});
// Once: the camera that was just called by its model looks at the patio, asked for by its owner.
safely('patio camera', () => {
  const s = store.load().settings, cam = registry.list().find((d) => d.adapter === 'camera' && d.kind === 'camera' && /^\s*(tapo\s+)?(camera\s+)?c200\s*$/i.test(d.name));
  if (s.patioNameV1 || !cam) return;
  s.patioNameV1 = true; store.save();
  registry.action(cam.id, 'rename', 'Patio').catch((e) => console.error('[hub] could not rename a camera: ' + e.message));
});
// Once: the heat pump gets its small widget on the home screen, asked for by its owner. Deleted there, it stays away.
safely('heat pump widget', () => {
  const db = store.load(), pumps = registry.list().filter((d) => d.kind === 'climate' && !d.hidden).map((d) => d.id);
  if (db.settings.heatWidgetV1 || !pumps.length) return;
  const list = db.settings.widgets = db.settings.widgets || [];
  if (!list.some((w) => w.tap === 'heat')) list.push({ id: 'heatpump', name: 'Heat pump', icon: 'i:heatpump', size: 's', tap: 'heat', mode: 'toggle', devices: pumps, scene: '', app: '', page: '', style: { bg: '#2a1450', opacity: 1, text: 'm', label: true, icon: true, glow: true, round: 'md' } });
  db.settings.heatWidgetV1 = true; store.save();
});
// Once: the on/off button for the heat pump that was there before goes, asked for by its owner; the one with the dial takes its place.
safely('one heat pump widget', () => {
  const s = store.load().settings, list = s.widgets || [], heat = list.find((w) => w.tap === 'heat');
  if (s.heatWidgetV2 || !heat) return;
  const old = list.filter((w) => w.tap === 'devices' && (w.devices || []).length && w.devices.every((id) => (registry.get(id) || {}).kind === 'climate'));
  if (old.length && old[0].pos) heat.pos = old[0].pos;
  s.widgets = list.filter((w) => !old.includes(w)); s.heatWidgetV2 = true; store.save();
});
// Once: the widgets that are there go along with the theme of the day, asked for by their owner. A colour picked for one after this stays.
safely('widgets in the theme', () => {
  const s = store.load().settings;
  if (s.widgetsNeonV1) return;
  (s.widgets || []).forEach((w) => { if (w.style) w.style.bg = '#2a1450'; if (w.tap === 'internet') w.icon = 'i:wifi'; });
  s.widgetsNeonV1 = true; store.save();
});
// Once: the tablet's own camera one tap away on the phone's home page, asked for by its owner (30 December 2026). It never shows on the tablet. Deleted, it stays away.
safely('tablet camera widget', () => {
  const s = store.load().settings, list = s.widgets = s.widgets || [];
  if (s.tabletCamWidgetV1) return;
  if (!list.some((w) => w.tap === 'tabletcam')) list.unshift({ id: 'tabletcam', name: 'Tablet camera', icon: '📷', size: 's', tap: 'tabletcam', mode: 'toggle', devices: [], scene: '', app: '', page: '', style: { bg: '#2a1450', opacity: 1, text: 'm', label: true, icon: true, glow: true, round: 'md' } });
  s.tabletCamWidgetV1 = true; store.save();
});
// Twinkly lights other than the Christmas tree are no longer part of the hub at all: remove any added before.
safely('twinkly cleanup', () => { for (const d of registry.list()) if (d.adapter === 'twinkly' && d.id !== 'twinkly-tree') registry._drop(d.id); });
safely('old measurements', () => { const s = store.load().settings; if (s.smooth) { delete s.smooth; store.save(); } }); // (how smoothly the lights list ran: taken out again on 2 January 2027)
// Scenes and schedules must not mention any other Twinkly either (they would be refused, but they shouldn't be there).
safely('automation cleanup', () => { forgetDevices(store.load(), (id) => /^twinkly-/.test(String(id)) && id !== 'twinkly-tree'); store.save(); });
// Once: the Christmas tree is off the hub, asked for by its owner. The hub leaves it alone from here on (no scans, no signing in).
// To have it back: take 'twinkly' out of settings.offBrands and look for new devices.
safely('tree off', () => {
  const db = store.load();
  if (db.settings.treeOffV1) return;
  db.settings.treeOffV1 = true;
  if (process.env.HUB_OFF_BRANDS == null) {
    forgetTree(db);
    db.settings.offBrands = Array.from(new Set((db.settings.offBrands || []).concat('twinkly')));
    registry.setOff(db.settings.offBrands);
  }
  store.save();
});
registry.tree = new Tree(registry, adapters);
registry.fx = new Fx(registry, registry.tree);
registry.season = require('./core/season'); // Christmas looks don't come up by themselves outside December
const automation = new Automation(registry);
if (!BOOT_CHECK) safely('christmas scene', () => { const x = require('./core/christmas'); if (x.past()) { const go = () => x.over(store, registry, automation).then((done) => { setTimeout(go, done ? 6 * 3600000 : 600000).unref(); }, (e) => console.error('[christmas] ' + e.message)); go(); return; } x.setUp(store, registry, automation); x.morning(store, automation); setTimeout(() => x.leftOver(store, registry, automation).catch((e) => console.error('[christmas] ' + e.message)), 45000).unref(); }); // once (core/christmas.js)
const lightLists = new (require('./core/lightlists').LightLists)(store, registry, (l) => broadcast('lightLists', l)); // playlists of effects
automation.held = (s, ids) => lightLists.held(s, ids); lightLists.release = (m) => automation.release(m); lightLists.handBack = (ids, now) => automation.handBack(ids, now); // it goes before the schedules
if (!BOOT_CHECK) lightLists.start();
const rules = new Rules(store, registry, automation); // "when this happens, do that" (core/rules.js)
const notes = new Notes(store); // the family message board
if (!BOOT_CHECK) safely('note photos', () => notes.tidy());
const lists = new Lists(store); // named lists ("Camping")
const backup = new Backup(store); // a copy of the settings every night, the newest 7 kept (core/backup.js)
// Your own photo of a room: the file goes in data/roomphotos, what's marked on it in settings.roomViews.
function saveRoomPhoto(room, jpg, extra, glows) {
  const key = require('crypto').createHash('sha1').update(room).digest('hex').slice(0, 16), dir = path.join(path.dirname(store.FILE), 'roomphotos');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, key + '.jpg'), jpg);
  (glows || []).forEach((g, i) => fs.writeFileSync(path.join(dir, key + '-' + (i + 1) + '.jpg'), g));
  const url = (n) => (n ? '/roomphoto/' + key + '-' + n + '.jpg?v=' + Date.now() : undefined);
  if (glows && glows.length) extra = Object.assign({}, extra, { marks: extra.marks.map((m) => Object.assign({}, m, { glow: url(m.layer), glow2: url(m.layer2) })) });
  const db = store.load(), rv = db.settings.roomViews = db.settings.roomViews || {};
  rv[room] = Object.assign({ spots: {} }, rv[room], { ratio: undefined, marks: undefined }, extra, { photo: '/roomphoto/' + key + '.jpg?v=' + Date.now() });
  backup.mirror(); // a copy for Syncthing, if the HomeHub folder is set up
  store.save();
  return rv[room];
}
const drops = new (require('./core/roomdrop').RoomDrops)(store, saveRoomPhoto, () => { const db = store.load(); broadcast('settings', { settings: db.settings, rooms: db.rooms }); broadcast('drop', { waiting: drops.waiting().length }); });
// A room photo that glows in the tree's colours needs to know what the tree is playing.
let treeOn = false;
const watchTree = () => { if (!treeOn && registry.tree && registry.get('twinkly-tree') && Object.values(store.load().settings.roomViews || {}).some((v) => (v.marks || []).some((m) => m.glow))) { treeOn = true; registry.tree.need(true); } };
if (!BOOT_CHECK) setInterval(watchTree, 15000).unref();
let dropsSeen = -1;
const checkDrops = () => drops.open('').catch(() => []).then(() => { const n = drops.waiting().length; if (n !== dropsSeen) { dropsSeen = n; broadcast('drop', { waiting: n }); } });
if (!BOOT_CHECK) { setTimeout(checkDrops, 8000).unref(); setInterval(checkDrops, 60000).unref(); }
if (!BOOT_CHECK) backup.start();
const weather = new Weather();
const live = new Live(registry);
live.on('change', (v) => broadcast('live', v));

// Doorbell presses and motion from camera clouds (Arlo). The doorbell's stream is started straight
// away so the live view is ready by the time the screen has woken up.
// The screen chimes at once and says so; if it couldn't (a browser stays silent until it has been touched), the hub plays it.
// How loud each kind of sound is, 0 to 1, on top of the tablet's own volume (the speaker button at the top).
const loud = (k) => { const v = (store.load().settings.volumes || {})[k]; return v == null ? 1 : v; };
const hushed = (what) => require('./public/hush').silent(what, new Date()); // no sound from 10 PM to 8 AM for what the hub does by itself
const BELL = { chimedAt: 0, by: null, at: 0 };
function ring(id, test) {
  const dev = registry.get(id), at = Date.now(), vol = store.load().settings.chimeVolume, quiet = !test && hushed('bell');
  const quality = dev && live.canPlay(dev) ? live.bell(id) : 'main';
  Object.assign(BELL, { at, by: null });
  if (!test) { store.load().lastRing = { at, name: dev ? dev.name : 'Doorbell' }; store.save(); }
  broadcast('doorbell', { id, name: dev ? dev.name : 'Doorbell', at, quality, test: !!test, quiet });
  if (vol === 0 || quiet) { BELL.by = quiet ? 'quiet' : 'off'; return; }
  setTimeout(async () => {
    if (BELL.chimedAt >= at || BELL.at !== at) return;
    const ok = await hubSound.doorbell(vol).catch(() => false);
    if (BELL.at === at && !BELL.by) BELL.by = ok ? 'hub' : 'none';
    if (!ok) console.warn('[doorbell] no chime: the screen has not been touched since it loaded, and the hub has no sound player');
  }, 500);
}
for (const name of Object.keys(adapters)) {
  const ev = adapters[name].events;
  if (!ev) continue;
  ev.on('doorbell', (id) => { ring(id); rules.trigger('doorbell', id); });
  ev.on('motion', (id) => { // (not one that is set to play only when tapped, to save its battery)
    const d = registry.get(id), s = store.load().settings; if (d && (d.caps || []).includes('doorbell') && s.autoLive !== false && !(s.tapLive || []).includes(id)) live.warm(id);
    broadcast('motion', { id, at: Date.now() }); rules.trigger('motion', id); });
}
const photos = new Photos();
// A car or truck to look out for (core/lookout.js). "It needs to alert me on the hub up until like 9 o'clock, and then after 9 o'clock with the nanoleaf triangles flashing for 2 or 3 seconds."
const lookout = new (require('./core/lookout').Lookout)({ store, registry, live, ask: (parts) => assistant.look(parts, 'truck'), eye: new (require('./core/eye').Eye)() });
adapters.arlo.events.on('recordings', (l) => lookout.recordings(l.filter((r) => Date.now() - r.at < 2 * 86400000)));
let lookSaid = null; lookout.on('change', () => { if (!lookSaid) { lookSaid = setTimeout(() => { lookSaid = null; broadcast('lookoutChange', {}); }, 400); lookSaid.unref(); } });
async function truckAlarm(s, test) { // test: 'card' or 'light'
  const night = test ? test === 'light' : lookout.night(), name = lookout.d.name || 'truck', late = Date.now() - s.at > 20000, said = (s.sure === 'maybe' ? 'The ' + name + ' might ' + (late ? 'have gone' : 'be going') : 'The ' + name + (late ? ' went' : ' is going')) + ' past the ' + s.name + ' camera.', quiet = !test && hushed('card');
  console.log('[lookout] ' + (test ? 'test: ' : '') + said + (night ? ' (lights)' : ''));
  broadcast('lookout', Object.assign({}, s, { night, test: !!test }));
  const aloud = () => { if (!quiet && !wallSay(test ? 'This is a test. ' + said : said, true)) hubSound.doorbell(store.load().settings.chimeVolume).catch(() => {}); };
  if (Date.now() - s.at > 1800000) return; // (Google had no answer until now: the card says when it was, and nobody is woken for it)
  if (!night) return aloud();
  const l = lookout.light();
  try { if (!l) throw new Error('no Nanoleaf found'); await adapters.nanoleaf.flash(l, 3000); } catch (e) { lookout.note('The lights couldn\'t flash (' + e.message + '), ' + (quiet ? 'and the hub makes no sound from 10 PM to 8 AM, so only the card came up' : 'so the hub said it aloud')); broadcast('lookout', Object.assign({}, s, { night: false, test: !!test })); aloud(); if (test) throw e; }
}
lookout.on('seen', (s) => { truckAlarm(s).catch(() => {}); });
// What every camera saw, day and night, for seven days (core/nights.js). It shares the lookout's watching.
const nights = new (require('./core/nights').Nights)({ store, registry, lookout, ask: (parts) => assistant.look(parts, 'recordings'), note: () => adapters.arlo.listNote() });
adapters.arlo.events.on('recordings', (l) => nights.recordings(l));
let nightSaid = null; nights.on('change', () => { if (!nightSaid) { nightSaid = setTimeout(() => { nightSaid = null; broadcast('nightsChange', {}); }, 800); nightSaid.unref(); } });
if (!BOOT_CHECK) { nights.start(); process.on('exit', () => nights.flush()); setTimeout(() => lookout.start(), 9000).unref(); }
const google = new Google(PUBLIC_PORT);
// Arlo emails a sign-in code when the hub signs itself back in; read it from Gmail (if Gmail is allowed on the hub) so nobody has to.
// Same for Dyson's one-time sign-in code.
adapters.dyson.fetchCode = async (sinceMs) => {
  if (!google.view().mail.granted) return null;
  const list = await google.call('GET', '/gmail/v1/users/me/messages?q=' + encodeURIComponent('from:dyson newer_than:1d') + '&maxResults=5');
  for (const it of (list && list.messages) || []) {
    const m = await google.call('GET', '/gmail/v1/users/me/messages/' + encodeURIComponent(it.id) + '?format=full');
    if (Number(m.internalDate) < sinceMs - 60000) continue;
    let text = String(m.snippet || '');
    (function walk(x) { if (!x) return; if (x.body && x.body.data) text += ' ' + Buffer.from(x.body.data, 'base64url').toString('utf8'); (x.parts || []).forEach(walk); })(m.payload);
    const c = require('./core/emailcode').findCode(text);
    if (c) return c;
  }
  return null;
};
adapters.arlo.fetchCode = async (sinceMs, tried) => { // tried: codes Arlo has already refused
  const g = google.view(), said = (t) => { adapters.arlo.codeNote = t; return null; };
  if (!g.signedIn || !g.mail.granted) return said('The hub can\'t read your Gmail, so it can\'t pick up Arlo\'s code. Allow Gmail in Settings → More → Connections → Google.');
  // The search, and the inbox itself: a new email can be in one before the other.
  const list = async (q) => ((await google.call('GET', '/gmail/v1/users/me/messages?' + q)) || {}).messages || [];
  const ids = (await list('q=' + encodeURIComponent('from:arlo newer_than:1d') + '&maxResults=5')).concat(await list('labelIds=INBOX&maxResults=8').catch(() => []));
  let old = 0;
  for (const id of new Set(ids.map((x) => x.id))) {
    const m = await google.call('GET', '/gmail/v1/users/me/messages/' + encodeURIComponent(id) + '?format=full');
    const from = (((m.payload || {}).headers || []).find((h) => /^from$/i.test(h.name)) || {}).value || '';
    if (!/arlo/i.test(from)) continue;
    if (Number(m.internalDate) < sinceMs - 60000) { old++; continue; }
    let text = String(m.snippet || '');
    (function walk(x) { if (!x) return; if (x.body && x.body.data) text += ' ' + Buffer.from(x.body.data, 'base64url').toString('utf8'); (x.parts || []).forEach(walk); })(m.payload);
    const c = require('./core/emailcode').findCode(text);
    if (c && !(tried && tried.has(c))) { adapters.arlo.codeNote = null; return c; }
  }
  const to = adapters.arlo.codeGoesTo(), here = String(g.account || '').toLowerCase();
  return said(!old && to && here && to !== here ? 'Arlo emails its code to ' + to + ', but the hub reads ' + here + '. Connect ' + to + ' in Settings → More → Connections → Google.'
    : 'The code email hasn\'t shown up in ' + (here || 'the hub\'s Gmail') + '.');
};
const timers = new Timers();
timers.locked = (t) => security.touchesInternet(registry, t.action && t.action.steps);
const tabletCam = new TabletCam((m) => { for (const res of clients) if (res.wall) res.write('event: tabletCam\ndata: ' + JSON.stringify(m) + '\n\n'); }); // only to the tablet the hub runs on
const phone = new Phone(store); // messages and calls from the phone app
const assistant = new Assistant(registry, automation, google, weather, timers);
const voice = new Voice(registry, automation, google, weather, timers);
const media = new Media(PUBLIC_PORT);
assistant.media = media;
assistant.nights = nights;
assistant.lightLists = lightLists;
assistant.notes = notes;
assistant.lists = voice.lists = lists;
voice.media = media;
voice.assistant = assistant; assistant.home = () => voice.context(); // so the AI can be kept to the room that was said
const reminders = new (require('./core/reminders').Reminders)(store);
voice.reminders = assistant.reminders = reminders;
voice.phone = assistant.phone = phone;
assistant.hub = {
  announce: (text) => { broadcast('announce', { text }); return clients.size; }, hushed,
  volume: async (o) => { const level = await tabletVolume(o.level, o.change); if (level == null) throw new Error('I can\'t change my own volume until the newest Home app is on the tablet'); return level; },
};
// The tablet's own loudness, 0 to 100: read it, set it, or change it. null when the hub can't.
async function tabletVolume(want, change) {
  try {
    const run = (cmd, args) => new Promise((ok, no) => require('child_process').execFile(cmd, args, { timeout: 6000 }, (e, out) => (e ? no(e) : ok(String(out)))));
    const music = JSON.parse(await run('termux-volume', [])).find((x) => x.stream === 'music');
    let level = Math.round(music.volume / music.max_volume * 100);
    if (Number.isFinite(want) || Number.isFinite(change)) {
      level = Math.max(0, Math.min(100, Math.round(Number.isFinite(want) ? want : level + change)));
      await run('termux-volume', ['music', String(level ? Math.max(1, Math.round(level / 100 * music.max_volume)) : 0)]);
    }
    return level;
  } catch (e) { return null; }
}
media.registry = registry;
// Said out loud by the wall tablet only: a request for the Google speaker in the room, or how that went. False when its screen isn't open.
const wallSay = (text, must) => { let n = 0; for (const res of clients) if (res.wall) { n++; res.write('event: wallSay\ndata: ' + JSON.stringify({ text, must: !!must }) + '\n\n'); } return n > 0; };
media.askAloud = (text) => wallSay(text, true);
media.say = (text) => wallSay(text);
const clients = new Set(); // open Server-Sent Events connections
const liteClients = new Set(); // the same for light bedroom screens (core/lite.js)
const lite = require('./core/lite');
const scanState = { running: false, progress: 0, lastScan: 0, message: '', localIp: null, subnet: null };

// A phone that went to sleep or out of range stops reading: what it's owed would pile up in the hub's memory. It's let go; it connects again when it's back.
function stuck(res) { if (res.writableLength < 2e6) return false; clients.delete(res); liteClients.delete(res); res.destroy(); return true; }
function broadcast(event, data) {
  const msg = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const res of clients) { if (stuck(res)) continue; res.write(msg); }
  if (!liteClients.size) return;
  const cut = lite.event(event, data);
  if (!cut) return;
  const json = JSON.stringify(cut[1]);
  const small = 'event: ' + cut[0] + '\ndata: ' + json + '\n\n';
  const key = cut[0] + ':' + ((cut[1] && cut[1].id) || '');
  for (const res of liteClients) {
    if (stuck(res)) continue;
    // The hub re-reads every device all the time; the old tablet only hears about it when something it shows has changed.
    if (cut[0] !== 'hello' && res.liteSent.get(key) === json) continue;
    if (cut[0] === 'device') res.liteSent.delete('remove:' + cut[1].id);
    if (cut[0] === 'remove') res.liteSent.delete('device:' + cut[1].id);
    res.liteSent.set(key, json);
    res.write(small);
  }
}
registry.on('change', (dev) => {
  if (dev.id !== 'eero-account' || store.load().settings.bikeName) return;
  const db = store.load(), name = require('./core/bikes').find(dev.state && dev.state.clients); if (!name) return;
  db.settings.bikeName = name; store.save(); broadcast('settings', { settings: db.settings, rooms: db.rooms });
});
registry.on('lightOff', (id, by) => automation.wentOff(id, by));
registry.on('change', (dev) => { broadcast('device', registry.publicView(dev)); const tv = registry.get(registry.twinOf(dev)); if (tv) broadcast('device', registry.publicView(tv)); if (dev.adapter === 'chromecast') for (const d of registry.list()) if (d !== dev && d !== tv && d.adapter === 'chromecast') broadcast('device', registry.publicView(d)); rules.deviceChanged(dev); });
adapters.arlo.events.on('account', () => broadcast('accounts', accountsView()));
rules.on('change', (l) => broadcast('rules', l));
rules.on('ran', (r) => broadcast('ruleRan', r));
notes.on('change', (l) => broadcast('notes', l));
lists.on('change', (l) => broadcast('lists', l));
registry.on('tint', (t) => broadcast('tint', t)); // the next colour of an effect the hub plays on one light (public/live.js)
registry.on('remove', (id) => broadcast('remove', { id }));
automation.on('change', (a) => broadcast('automation', a));
weather.on('change', (w) => broadcast('weather', w));
// Rain on its way here, seen on the rain radar (core/radar.js).
const rainWatch = new (require('./core/radar').RainWatch)(() => { const d = weather.view().data, p = store.load().weatherPlace; return d && d.lat != null ? d : p || null; },
  () => weather.rainNow(),
  new (require('./core/gauges').Gauges)(() => { const w = store.load().weather || {}; return w.stationId && w.apiKey ? w.apiKey : ''; }), () => weather.rainStopped(), () => { const d = (weather.view() || {}).data; return d && d.humidity != null ? Number(d.humidity) : null; }, () => weather.rainCaught());
const rainbow = rainWatch.rainbow = new (require('./core/rainbow').Rainbow)(() => weather.rainCaught());
rainWatch.own = () => weather.mine(); weather.beside = (now) => rainWatch.gauges.beside(now); // the stations round home, and the one here
// Everything that knows about the rain put together: is it coming, when, and how sure is that (core/raincast.js).
const rainCast = new (require('./core/raincast').RainCast)({ place: () => rainWatch.place(), gauge: () => weather.rainNow(), caught: () => weather.rainCaught(), near: () => rainWatch.gauges.beside(Date.now()), radar: () => rainWatch.view(), bow: () => rainbow.last });
const castSafely = (f) => { try { return f(); } catch (e) { rainCast.error = e.message; return null; } }; // (whatever goes wrong in there, the rain cards and the home page go on without it)
rainWatch.sky = (now) => castSafely(() => rainCast.apart(now));
rainWatch.outlook = (now) => { const p = castSafely(() => rainCast.soon(now)); return p == null ? weather.wetSoon(now) : p; }; // what the forecasts have for the next hours
// The few words on the weather tile: what the radar and the gauge have to say, and when that's nothing, what it all comes to together.
const rainWords = (n) => { n = n || rainWatch.next(); return n.text ? n : { at: Date.now(), text: (castSafely(() => rainCast.view()) || {}).short || '' }; };
rainCast.on('change', () => broadcast('rainNext', rainWords()));
rainWatch.on('coming', (c) => broadcast('rainComing', c));
rainWatch.on('card', (c) => broadcast('rainCard', c));
rainWatch.on('next', (n) => broadcast('rainNext', rainWords(n)));
assistant.rain = voice.rain = () => rainWatch.next().text; assistant.rainAhead = voice.rainAhead = () => castSafely(() => rainCast.spoken()) || { text: '', sure: '' };
// Lightning on its way here, seen by a satellite (core/lightning.js).
const lightning = new (require('./core/lightning').Lightning)(() => rainWatch.place(), { move: () => rainWatch.goes(Date.now()), rain: (x, y) => rainWatch.hardest(x, y, Date.now()), storms: () => weather.stormSoon() });
lightning.on('coming', (c) => broadcast('lightningComing', c));
lightning.on('card', (c) => broadcast('lightningCard', c));
assistant.lightning = voice.lightning = () => lightning.next();
photos.on('change', (p) => broadcast('photos', p));
google.on('change', (g) => broadcast('google', g));
google.on('mail-new', (m) => broadcast('mail', m));
phone.on('notice', (n) => broadcast('phoneNotice', n));
phone.on('change', (v) => broadcast('phone', v));
voice.on('said', (v) => broadcast('voice', v));
media.on('change', (v) => broadcast('media', v));
media.on('key', (action) => broadcast('mediaKey', { action }));
media.on('show', (page, extra) => broadcast('mediaShow', Object.assign({ page }, extra)));
timers.on('change', (l) => broadcast('timers', l));
const hubSound = require('./core/hubsound'), planned = require('./core/planned');
hubSound.prepare();
// Something finished: the screens hear it at once. When the hub's own sound is known to work it makes the sound; otherwise the screens
// start theirs straight away and the hub tries too, taking over if it turns out it can.
async function ringOut(t, c, play) {
  const sure = hubSound.works();
  broadcast('timerDone', Object.assign({}, t, { hubSound: sure, chime: c.kind + c.i }));
  const ok = await play(!sure && clients.size > 0);
  if (ok !== sure) broadcast('timerSound', { id: t.id, hub: ok });
}
timers.on('done', (t) => { const c = hubSound.pick(); ringOut(t, c, (quiet) => hubSound.ring(c.kind, c.i, loud('timer'), quiet).catch((e) => { console.error('[timer sound] ' + e.message); return false; })); });
timers.on('done', (t) => { const plan = planned.meant(registry, t.label); if (plan) timers.emit('action', { id: t.id, label: t.label, action: plan }); });
timers.on('action', async (t) => {
  const failed = await planned.run(registry, t);
  broadcast('actionDone', { label: t.label, said: failed ? 'I couldn\'t finish: ' + t.label + '.' : (t.action.said || t.label + ' done.'), bad: !!failed, remind: t.action.remind });
});
// Alarms ring until someone stops them, for up to five minutes; reminders are said once.
let alarmTimer = null, ringEnd = null;
const hush = () => { clearInterval(alarmTimer); clearTimeout(ringEnd); alarmTimer = null; voice.ringing = false; hubSound.stop(); };
const rings = (ms) => { voice.ringing = true; clearTimeout(ringEnd); ringEnd = setTimeout(hush, ms); if (ringEnd.unref) ringEnd.unref(); };
timers.on('done', () => rings(35000));
voice.on('silence', () => { hush(); broadcast('timerStop', {}); });
reminders.on('change', (l) => broadcast('reminders', l));
reminders.on('due', async (r) => {
  console.log('[reminders] ' + (r.alarm ? 'alarm' : 'reminder') + ' ' + r.when);
  if (!r.alarm) return broadcast('actionDone', { label: 'Reminder', said: (r.late ? 'You missed a reminder: ' : 'Here\'s your reminder: ') + r.text + '.', remind: r.text, late: r.late });
  hush(); rings(5 * 60000);
  const c = hubSound.pick(), play = (quiet) => hubSound.ring(c.kind, c.i, loud('timer'), quiet).catch(() => false);
  alarmTimer = setInterval(() => play(!hubSound.works() && clients.size > 0), 33000);
  const now = new Date();
  ringOut({ id: r.id, alarm: true, label: r.text || '', said: 'It\'s ' + require('./core/reminders').clock(String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')) + (r.text ? ': ' + r.text : '') + '.' }, c, play);
});
voice.on('settings', (v) => broadcast('voiceSettings', v));

let scanSeq = 0;
// A Google speaker says which room it's in by its name ("Kitchen speaker"). The Google Home Mini goes in the Front lounge, once: asked for by name.
function placeCast() {
  const db = store.load(), rooms = db.rooms || [], cast = registry.list().filter((d) => d.adapter === 'chromecast' && d.kind === 'speaker');
  const put = (d, room, show) => { registry.action(d.id, 'room', room).catch(() => {}); if (show && d.hidden) registry.action(d.id, 'hide', false).catch(() => {}); };
  const front = rooms.find((r) => /front\s*(lounge|room)/i.test(r)), minis = cast.filter((d) => /\bmini\b/i.test(((d.info && d.info.model) || '') + ' ' + d.name));
  if (!db.settings.miniV1 && front && minis.length) {
    const inName = (d) => d.name.toLowerCase().includes(front.toLowerCase()) || d.room === front;
    const mini = minis.find(inName) || (minis.length === 1 ? minis[0] : null);
    if (mini) { put(mini, front, true); db.settings.miniV1 = 1; store.save(); }
  }
  for (const d of cast) if (!d.room) { const r = rooms.find((x) => d.name.toLowerCase().includes(x.toLowerCase())); if (r) put(d, r); }
}
async function runScan() {
  if (scanState.running) return;
  const mine = ++scanSeq;
  Object.assign(scanState, { running: true, progress: 0, message: 'Looking for devices…' });
  broadcast('scan', scanState);
  // A scan that hangs (one device that never answers) must not spin forever or block the regular refreshes: give up after 4 minutes.
  const guard = setTimeout(() => {
    if (scanState.running && scanSeq === mine) {
      console.warn('[scan] took too long, giving up on it');
      Object.assign(scanState, { running: false, progress: 100, lastScan: Date.now(), message: 'The scan took too long and was stopped.' });
      broadcast('scan', scanState);
    }
  }, 240000);
  try {
    const off = new Set(store.load().settings.offBrands || []);
    const using = Object.fromEntries(Object.entries(adapters).filter(([k, a]) => !off.has(a.name || k)));
    const found = await discovery.scan(using, store.load().settings, (e) => {
      if (e.phase === 'start') Object.assign(scanState, { localIp: e.localIp, subnet: e.subnet });
      if (e.phase === 'sweep') { scanState.progress = e.pct; scanState.message = 'Checking the network… ' + e.pct + '%'; broadcast('scan', scanState); }
      if (e.phase === 'identify') { scanState.message = 'Working out what everything is…'; broadcast('scan', scanState); }
      if (e.phase === 'warn') console.warn('[scan]', e.msg);
    });
    const realIps = new Set(found.filter((d) => d.adapter !== 'unknown').map((d) => d.ip));
    const unknownNow = new Set(found.filter((d) => d.adapter === 'unknown' && !realIps.has(d.ip)).map((d) => d.id));
    // Drop "other devices" that have gone, or that we now recognise.
    for (const dev of registry.list()) {
      if (dev.adapter === 'unknown' && !unknownNow.has(dev.id)) {
        registry.devices.delete(dev.id);
        broadcast('remove', { id: dev.id });
      }
    }
    for (const d of found) {
      if (d.adapter === 'unknown' && !unknownNow.has(d.id)) continue;
      registry.upsert(d);
    }
    registry.pruneStale(new Set(found.map((d) => d.id))); // leftover unpaired copies (e.g. a third Nanoleaf)
    placeCast();
    const known = found.filter((d) => d.adapter !== 'unknown').length;
    scanState.message = 'Found ' + known + ' device' + (known === 1 ? '' : 's') + ' I can control, and ' + unknownNow.size + ' other' + (unknownNow.size === 1 ? '' : 's') + '.';
    console.log('[scan] ' + scanState.message);
    await registry.refreshAll();
  } catch (e) {
    scanState.message = 'Scan failed: ' + e.message;
    console.error('[scan]', e);
  } finally {
    clearTimeout(guard);
    if (scanSeq === mine) { Object.assign(scanState, { running: false, progress: 100, lastScan: Date.now() }); broadcast('scan', scanState); }
  }
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg' };

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 1e6) { reject(new Error('Too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { let v; try { v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}; } catch (e) { return reject(new Error('Bad JSON')); } resolve(v && typeof v === 'object' ? v : {}); }); // ("null" or a bare word: the same as nothing)
    req.on('error', reject);
  });
}

// Pages go out compressed (about a quarter of the size), and not at all when the phone or tablet already has this version.
const packed = new Map();
const looks = require('./public/looks'), THEMED = new Set(['style.css', 'phone.css', 'bedroom.html']); // handed out in the chosen colour theme
function serveStatic(req, res, pathname) {
  let rel; try { rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, ''); } catch (e) { rel = '\0'; }
  if (rel.includes('\0')) { res.writeHead(404); res.end('Not found'); return; }
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (er, st) => {
    if (er || !st.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    const look = THEMED.has(rel) ? store.load().settings.look || 'purple' : '';
    const tag = 'W/"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + (look ? '-' + look : '') + '"';
    const head = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); res.end(); return; }
    const zip = st.size > 1000 && /\.(html|js|css|svg|json|webmanifest)$/.test(file) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const was = zip && packed.get(file);
    if (was && was.tag === tag) { res.writeHead(200, Object.assign(head, { 'Content-Encoding': 'gzip' })); res.end(was.data); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      if (look) data = Buffer.from(/css$/.test(rel) ? looks.sheet(data.toString(), look) : looks.tint(data.toString(), look));
      if (!zip) { res.writeHead(200, head); res.end(data); return; }
      zlib.gzip(data, (e2, gz) => {
        if (e2) { res.writeHead(200, head); res.end(data); return; }
        packed.set(file, { tag, data: gz });
        res.writeHead(200, Object.assign(head, { 'Content-Encoding': 'gzip' })); res.end(gz);
      });
    });
  });
}

function accountsView() {
  return Object.values(adapters).filter((a) => a.account).map((a) => ({
    name: a.name, label: a.label, connected: a.isConnected(), signIn: a.signInNote ? a.signInNote() : undefined, signingIn: !a.isConnected() && !!(a.canSignIn && a.canSignIn()), fields: a.loginFields, help: a.help || null,
  }));
}
function snapshotState() {
  const db = store.load();
  return {
    version: VERSION, build: BUILD, devices: registry.list().map((d) => registry.publicView(d)),
    rooms: db.rooms, settings: db.settings, scan: scanState, dropWaiting: drops.waiting().length,
    timers: timers.list(), reminders: reminders.list(), phone: phone.view(), rules: rules.list(), notes: notes.list(), lists: lists.list(), automation: automation.list(), assistant: assistant.publicSettings(), voice: voice.publicSettings(),
    live: live.view(), security: { pin: security.hasPin(), digits: security.digits() },
    weather: weather.view(), weatherSettings: weather.publicSettings(), rainbow: rainbow.view(), rainNext: rainWords(), lightLists: lightLists.view(), photos: photos.view(), google: google.view(), media: media.view(),
    treeStatus: registry.tree ? registry.tree.status : null,
    twinklyOthers: adapters.twinkly.others ? adapters.twinkly.others() : [],
    brands: Object.values(adapters).filter((a) => a.name && a.label && !a.account).map((a) => ({ name: a.name, label: a.label })),
    accounts: accountsView(),
  };
}

// Apps the drawer may open on the tablet (by the name the drawer sends).
const APP_PACKAGES = {
  family: 'com.google.android.apps.maps', // the full Maps app: Maps Go has no location sharing
  bikes: 'com.google.android.apps.adm', // Find Hub: the tags on the bikes
  maps: ['com.google.android.apps.mapslite', 'com.google.android.apps.maps'], metservice: 'com.metservice.kryten', netflix: 'com.netflix.mediaclient',
  google: 'com.google.android.googlequicksearchbox', youtube: 'com.google.android.youtube', spotify: 'com.spotify.music', gemini: 'com.google.android.apps.bard',
};

// Android finds most apps by their package, but not Find Hub: that one has to be started by the name of its first screen (it changed once).
const APP_SCREENS = { bikes: ['com.google.android.apps.adm/com.google.android.apps.adm.MainActivity', 'com.google.android.apps.adm/com.google.android.apps.adm.activities.MainActivity'] };

// The websites of those apps: shown inside the hub when the site allows it.
const APP_SITES = { maps: 'https://maps.google.com/maps?output=embed&q=New%20Zealand', metservice: 'https://www.metservice.com', google: 'https://www.google.com/webhp?igu=1', youtube: 'https://m.youtube.com', spotify: 'https://open.spotify.com', netflix: 'https://www.netflix.com' };

const server = http.createServer(async (req, res) => {
  let u; try { u = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(404); res.end('Not found'); return; }
  const p = u.pathname;
  try {
    if (p === '/api/icon' && req.method === 'GET') {
      const r = await icons.icon(String(u.searchParams.get('site') || '')).catch(() => null);
      if (!r) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': r.type, 'Cache-Control': 'max-age=604800' });
      return res.end(r.buf);
    }
    if (p === '/api/lights/look' && req.method === 'POST') { // a room photo is on screen: read its lights now, not at the next round
      const ids = ([].concat((await readBody(req)).ids || [])).slice(0, 30).map(String);
      ids.forEach((id) => { const d = registry.get(id); if (!d || d.kind !== 'light') return; const t = d.parentId ? registry.get(d.parentId) || d : d, ms = (registry.adapters[t.adapter] || {}).lookMs; registry.refresh(t, !!ms && Date.now() - (t._refreshedAt || 0) > ms).catch(() => {}); }); // (lookMs: counted by the month, see adapters/tuya.js)
      if (ids.includes('twinkly-tree') && registry.tree) registry.tree.update().catch(() => {});
      return send(res, 200, { ok: true });
    }
    if (p === '/api/app/frameable' && req.method === 'GET') {
      const url = APP_SITES[String(u.searchParams.get('id') || '')];
      if (!url) return send(res, 400, { ok: false, error: 'Unknown app' });
      return send(res, 200, { ok: true, frame: await frameable(url), url });
    }
    if (p === '/api/app/launch' && req.method === 'POST') {
      const body = await readBody(req);
      const pkgs = [].concat(APP_PACKAGES[String(body.id || '')] || []);
      if (!pkgs.length) return send(res, 400, { ok: false, error: 'Unknown app' });
      if (body.store) return require('child_process').execFile('am', ['start', '-a', 'android.intent.action.VIEW', '-f', '0x10000000', '-d', 'market://details?id=' + pkgs[0]], { timeout: 8000 }, (err, out, errout) => {
        send(res, 200, { ok: !err && !/Error|Exception|unable to resolve|not started/i.test(String(out || '') + String(errout || '')) });
      });
      // Open the installed Android app (from Termux, one short "am start" on the tap). Lighter apps are listed first.
      // It comes back as it was left, never afresh: someone fetching a sign-in code from their email would be back at the login page.
      // A first start can fail while Android is still waking the app or the "show over other apps" permission settles, so a
      // failure is tried once more after a moment before the tap is reported as failed.
      const tryOne = (i, again) => require('child_process').execFile('am', ['start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-f', '0x10000000', '-p', pkgs[i]], { timeout: 8000 }, (err, out, errout) => {
        const text = String(out || '') + String(errout || '');
        if (err && err.code === 'ENOENT') return send(res, 200, { ok: false, reason: 'unavailable' });
        // "Activity not started ... brought to the front / delivered to the running instance" means the app is already open: success.
        if (/brought to the front|has been delivered to currently running/i.test(text) && !/^Error/m.test(text)) return send(res, 200, { ok: true });
        if (apps.PINNED.test(text)) return send(res, 200, { ok: false, reason: 'pinned' });
        const missing = /unable to resolve|Activity not started|does not exist|No activities found|not found/i.test(text);
        if (missing && i + 1 < pkgs.length) return tryOne(i + 1, again);
        if (missing && again) return setTimeout(() => tryOne(0, false), 600);
        if (missing) return send(res, 200, { ok: false, reason: 'notinstalled' });
        if (err || /^Error/m.test(text) || /Exception/.test(text)) return again ? setTimeout(() => tryOne(0, false), 600) : send(res, 200, { ok: false, reason: 'failed' });
        return send(res, 200, { ok: true });
      });
      const screens = (Object.prototype.hasOwnProperty.call(APP_SCREENS, String(body.id)) ? APP_SCREENS[String(body.id)] : []).slice(), direct = () => { // by its first screen, or else the usual way
        const one = screens.shift(); if (!one) return tryOne(0, true);
        require('child_process').execFile('am', ['start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-f', '0x10000000', '-n', one], { timeout: 8000 }, (err, out, errout) => {
          const text = String(out || '') + String(errout || ''); if (err && err.code === 'ENOENT') return send(res, 200, { ok: false, reason: 'unavailable' });
          if (apps.PINNED.test(text)) return send(res, 200, { ok: false, reason: 'pinned' });
          return err || /Error|Exception|does not exist/.test(text) ? direct() : send(res, 200, { ok: true });
        });
      };
      return direct();
    }
    if (p === '/api/bike/trail' && req.method === 'GET') return send(res, 200, Object.assign({ ok: true }, require('./core/trail').day(Number(u.searchParams.get('from')) || 0, Number(u.searchParams.get('to')) || 0)));
    if (p === '/api/logtail' && req.method === 'GET') {
      // The last lines of the hub's log (for working out why it stopped).
      try { const t = fs.readFileSync(path.join(__dirname, 'hub.log'), 'utf8').split('\n').slice(-120).join('\n'); return send(res, 200, { log: t }); } catch (e) { return send(res, 200, { log: '' }); }
    }
    if (p === '/api/keeper/open' && req.method === 'POST') {
      // Opens the Hub Keeper app on the tablet (also starts its watcher). Says if it isn't installed.
      return require('child_process').execFile('am', ['start', '-n', 'nz.jessups.keeper/.MainActivity', '-f', '0x10000000'], { timeout: 8000 }, (err, out, errout) => {
        const text = String(out || '') + String(errout || '');
        if (err || /Error|does not exist|Exception/i.test(text)) return send(res, 200, { ok: false, reason: 'notinstalled' });
        return send(res, 200, { ok: true });
      });
    }
    if (p === '/api/keeper/install' && req.method === 'GET') return send(res, 200, KEEPER);
    if (p === '/api/keeper/install' && req.method === 'POST') {
      // Downloads the Hub Keeper app and opens Android's installer on the tablet (Termux can do both). Runs in the background
      // so the answer is instant even when the tablet is slow; the screen then asks how it went.
      if (KEEPER.state === 'working') return send(res, 200, KEEPER);
      Object.assign(KEEPER, { state: 'working', message: 'Downloading Hub Keeper…' });
      const apk = path.join(require('os').homedir(), 'keeper.apk');
      (async () => {
        try {
          await run('curl', ['-L', '-f', '-s', '-o', apk, 'https://github.com/jessupsjoineryrepairs-ops/tablet-hub/releases/download/phone-app/keeper.apk'], { timeout: 180000 });
        } catch (e) { return Object.assign(KEEPER, { state: 'failed', message: 'The download failed: ' + String(e.message).slice(0, 100) }); }
        try {
          await run('termux-open', ['--view', '--content-type', 'application/vnd.android.package-archive', apk], { timeout: 30000 });
          Object.assign(KEEPER, { state: 'done', message: 'Tap Install on the Android screen that opened. If nothing opened, Android blocked it: allow installs from Termux in the tablet settings (Apps, Termux, Install unknown apps).' });
        } catch (e) { Object.assign(KEEPER, { state: 'failed', message: 'Could not open the installer: ' + String(e.message).slice(0, 100) + ' (needs the Termux:API app and package)' }); }
      })();
      return send(res, 200, KEEPER);
    }
    // This screen's own choices (microphone setting, notes…) live in the browser. Kept here too, so the Home app starts with what Chrome had.
    if (p === '/api/screen-choices' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) {
      const db = store.load();
      if (req.method === 'GET') return send(res, 200, { ok: true, choices: db.screenChoices || {} });
      if (req.method === 'POST') {
        const c = (await readBody(req)).choices || {}, out = {};
        Object.keys(c).slice(0, 40).forEach((k) => { if (/^hub\w{1,30}$/.test(k) && String(c[k]).length < 20000) out[k] = String(c[k]); });
        if (JSON.stringify(out) !== JSON.stringify(db.screenChoices)) { db.screenChoices = out; store.save(); }
        return send(res, 200, { ok: true });
      }
    }
    // The wall tablet's own volume, 0-100, through Termux:API (the Home app does it itself, faster).
    if (p === '/api/tablet/volume' && (req.method === 'GET' || req.method === 'POST')) {
      const no = { ok: false, error: 'The hub can\'t change the volume from here yet. Install the newest Home app on the tablet: Settings → More.' };
      try {
        const want = req.method === 'POST' ? Number((await readBody(req)).level) : undefined;
        if (req.method === 'POST' && !Number.isFinite(want)) return send(res, 400, { ok: false, error: 'Pick a volume from 0 to 100.' });
        const level = await tabletVolume(want);
        if (level == null) return send(res, 501, no);
        return send(res, 200, { ok: true, level });
      } catch (e) { return send(res, 501, no); }
    }
    if (p === '/api/hubapp/install' && (req.method === 'GET' || req.method === 'POST')) {
      // The Home app for this tablet (android/app): the hub full screen, with the real YouTube, Spotify… in a window on top.
      if (req.method === 'GET' || HUBAPP.state === 'working') return send(res, 200, HUBAPP);
      Object.assign(HUBAPP, { state: 'working', message: 'Downloading the Home app…' });
      const apk = path.join(require('os').homedir(), 'hub-tablet.apk');
      (async () => {
        try { await run('curl', ['-L', '-f', '-s', '-o', apk, 'https://github.com/jessupsjoineryrepairs-ops/tablet-hub/releases/download/phone-app/hub-tablet.apk'], { timeout: 180000 }); } catch (e) { return Object.assign(HUBAPP, { state: 'failed', message: 'The download failed. Check the Wi-Fi and try again.' }); }
        try {
          await run('termux-open', ['--view', '--content-type', 'application/vnd.android.package-archive', apk], { timeout: 30000 });
          Object.assign(HUBAPP, { state: 'done', message: 'Tap Install (or Update) on the Android screen that opened.' });
        } catch (e) { Object.assign(HUBAPP, { state: 'failed', message: 'Could not open the installer. Unpin the hub and try again.' }); }
      })();
      return send(res, 200, HUBAPP);
    }
    // Settings backups. Listing and making a copy are open; downloading or restoring one needs the Settings PIN (if set),
    // because a copy holds the hub's keys and sign-ins.
    if (p === '/api/backups' && req.method === 'GET') return send(res, 200, { ok: true, backups: backup.list() });
    if (p === '/api/backups/now' && req.method === 'POST') { try { backup.make(); return send(res, 200, { ok: true, backups: backup.list() }); } catch (e) { return send(res, 500, { ok: false, error: e.message }); } }
    if ((p === '/api/backups/download' || p === '/api/backups/restore') && req.method === 'POST') {
      const body = await readBody(req);
      if (!security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true });
      try {
        // Without a PIN anyone on the Wi-Fi could fetch every key and sign-in, so a download needs one to be set.
        if (p === '/api/backups/download' && !security.hasPin()) return send(res, 400, { ok: false, error: 'Set a PIN first (Settings → Kids\' internet): the copy holds your keys and sign-ins.' });
        if (p === '/api/backups/download') return send(res, 200, { ok: true, name: String(body.name), content: backup.read(String(body.name || '')) });
        backup.restore(String(body.name || ''));
        store.reload();
        console.log('[backup] restored ' + body.name + ', restarting');
        send(res, 200, { ok: true });
        setTimeout(() => process.exit(0), 300); // the start script brings it straight back with the restored settings
        return;
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    // Automations ("when this happens, do that") and the family message board.
    // One that switches someone's internet needs the PIN, like the internet tile itself.
    const ruleLocked = (r) => !security.allowed(req) && (Array.isArray(r && r.do) ? r.do : []).some((st) => {
      if (!st) return false;
      const steps = st.type === 'scene' ? ((automation.scene(st.id) || {}).actions || []) : [{ deviceId: st.id, action: 'power', value: st.type === 'on' }];
      return steps.some((x) => { const d = registry.get(x.deviceId); return !!d && (d.kind === 'internet' || d.adapter === 'eero'); });
    });
    const lockedAnswer = { ok: false, error: 'locked', locked: true, why: 'internet' };
    if (p === '/api/rules' && req.method === 'POST') { const body = await readBody(req); if (ruleLocked(body) || ruleLocked(rules.list().find((x) => x.id === body.id))) return send(res, 403, lockedAnswer); try { return send(res, 200, { ok: true, rule: rules.save(body), rules: rules.list() }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    if (p === '/api/rules/remove' && req.method === 'POST') { const body = await readBody(req); if (ruleLocked(rules.list().find((x) => x.id === String(body.id || '')))) return send(res, 403, lockedAnswer); rules.remove(String(body.id || '')); return send(res, 200, { ok: true, rules: rules.list() }); }
    if (p === '/api/rules/test' && req.method === 'POST') {
      const body = await readBody(req); const r = rules.list().find((x) => x.id === String(body.id || ''));
      if (!r) return send(res, 404, { ok: false, error: 'No such automation' });
      if (ruleLocked(r)) return send(res, 403, lockedAnswer);
      return send(res, 200, { ok: true, failed: await rules.run(r) });
    }
    if (p === '/api/notes' && req.method === 'POST') { const body = await readBody(req); try { notes.add(body); return send(res, 200, { ok: true, notes: notes.list() }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    if (p === '/api/notes/change' && req.method === 'POST') { const body = await readBody(req); try { notes.change(body); return send(res, 200, { ok: true, notes: notes.list() }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    if (p === '/api/lists' && req.method === 'POST') {
      const b = await readBody(req), ref = String(b.list || ''), item = String(b.item || '');
      const ops = {
        create: () => lists.create(b.name, b.items).list, add: () => { lists.add(ref, b.items); }, tick: () => { lists.tick(ref, item, b.done !== false); }, take: () => { lists.take(ref, item); },
        clear: () => { lists.clearTicked(ref); }, rename: () => lists.rename(ref, b.name), delete: () => lists.remove(ref), restore: () => lists.restore(ref),
      };
      try { if (!Object.prototype.hasOwnProperty.call(ops, b.op)) throw new Error('Unknown list action'); const l = ops[b.op](); return send(res, 200, { ok: true, id: l && l.id, lists: lists.list() }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    // The car or truck to look out for: the photo itself is the body.
    if (p === '/api/nights' && req.method === 'GET') return send(res, 200, nights.view(u.searchParams.get('night')));
    if (p === '/api/nights/picture' && req.method === 'GET') { try { const b = await nights.picture(u.searchParams.get('id'), u.searchParams.get('t')); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); return res.end(b); } catch (e) { return send(res, 404, { ok: false, error: e.message }); } }
    if (p === '/api/nights/strip' && req.method === 'GET') { try { const b = await nights.strip(u.searchParams.get('id')); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': b.length, 'Cache-Control': 'private, max-age=600' }); return res.end(b); } catch (e) { return send(res, 404, { ok: false, error: e.message }); } }
    if (p === '/api/nights/mend' && req.method === 'POST') { try { await nights.mend(String((await readBody(req)).id || '')); return send(res, 200, { ok: true }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    if (p === '/api/nights/teach' && req.method === 'POST') { const b = await readBody(req), x = nights.book.clips.find((c) => c.id === b.id); try { if (x) await nights.teach(x, !!b.it); return send(res, 200, nights.view(b.night)); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    if (p === '/api/nights/playing' && req.method === 'POST') { nights.plays(await readBody(req)); return send(res, 200, { ok: true }); }
    if (p === '/api/nights' && req.method === 'POST') { const b = await readBody(req); nights.change(b); return send(res, 200, b.quiet ? { ok: true } : nights.view(b.night)); }
    if (p === '/api/lookout' && req.method === 'GET') return send(res, 200, lookout.view());
    if (p === '/api/lookout' && req.method === 'POST') { lookout.change(await readBody(req)); return send(res, 200, lookout.view()); }
    if (p === '/api/lookout/photo' && req.method === 'POST') {
      const chunks = []; let size = 0; await new Promise((ok, bad) => { req.on('data', (c) => { size += c.length; if (size > 6e6) { bad(new Error('That photo is too big')); req.destroy(); } else chunks.push(c); }); req.on('end', ok); req.on('error', bad); });
      try { await lookout.addPhoto(Buffer.concat(chunks)); lookout.lookBack(); return send(res, 200, Object.assign({ ok: true }, lookout.view())); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/lookout/back' && req.method === 'POST') { await lookout.lookBack(); return send(res, 200, lookout.view()); }
    if (p === '/api/lookout/test' && req.method === 'POST') { // each part for real, then the alarm itself, the one for now and the one for the night
      const b = await readBody(req), fake = () => { const c = lookout.cams()[0]; return { id: 'test', at: Date.now(), cam: c && c.id, name: c ? c.name : 'camera', sure: 'yes', pic: lookout.d.photos[0] || null }; };
      if (b.what === 'card' || b.what === 'light') { try { await truckAlarm(fake(), b.what); return send(res, 200, { ok: true }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
      const list = await lookout.test((out) => broadcast('lookoutTest', { list: out })), done = async (what, t) => { try { await truckAlarm(fake(), what); list.push({ ok: true, t }); } catch (e) { list.push({ ok: false, t: t + ': ' + e.message }); } broadcast('lookoutTest', { list }); };
      if (lookout.d.photos.length) { await done('card', 'Card and voice on the hub'); await new Promise((ok) => setTimeout(ok, 6000)); await done('light', ((lookout.light() || {}).name || 'Nanoleaf') + ' flashed'); }
      return send(res, 200, { ok: true, list }); // (the list itself says which part didn't work)
    }
    const look = /^\/(?:lookout|nights)\/([a-z0-9-]+\.(jpg|mp4))$/.exec(p), kept = p.startsWith('/nights/') ? nights : lookout;
    if (look && req.method === 'GET') {
      return fs.stat(kept.file(look[1]), (err, st) => {
        if (err) { res.writeHead(404); return res.end(); } const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), a = r ? Math.min(Number(r[1]), st.size - 1) : 0, z = r && r[2] ? Math.min(Number(r[2]), st.size - 1) : st.size - 1;
        res.writeHead(r ? 206 : 200, Object.assign({ 'Content-Type': look[2] === 'jpg' ? 'image/jpeg' : 'video/mp4', 'Cache-Control': kept === nights ? 'private, max-age=600' : 'no-store', 'Accept-Ranges': 'bytes', 'Content-Length': z - a + 1 }, r ? { 'Content-Range': 'bytes ' + a + '-' + z + '/' + st.size } : {})); fs.createReadStream(kept.file(look[1]), { start: a, end: z }).on('error', () => res.destroy()).pipe(res);
      });
    }
    // A photo with a note: the picture itself is the body, the words come in a header. With an id it goes on the note there already.
    if (p === '/api/notes/photo' && req.method === 'POST') {
      try {
        const body = JSON.parse(decodeURIComponent(String(req.headers['x-note'] || '%7B%7D'))) || {}, chunks = []; let size = 0;
        await new Promise((ok, bad) => { req.on('data', (c) => { size += c.length; if (size > 4e6) { bad(new Error('That photo is too big')); req.destroy(); } else chunks.push(c); }); req.on('end', ok); req.on('error', bad); });
        const jpg = Buffer.concat(chunks);
        if (body.id != null) notes.change(Object.assign({}, body, { text: String(body.text || '') }), null, jpg); else notes.add(body, null, jpg);
        return send(res, 200, { ok: true, notes: notes.list() });
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    const pic = /^\/notephoto\/([a-f0-9]{16}\.jpg)$/.exec(p);
    if (pic && req.method === 'GET') {
      return fs.readFile(notes.photoFile(pic[1]), (err, data) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }); // no screen keeps a copy: closing the note is the end of it
        res.end(data);
      });
    }
    if (p === '/api/notes/remove' && req.method === 'POST') { const body = await readBody(req); notes.remove(String(body.id || '')); return send(res, 200, { ok: true, notes: notes.list() }); }
    // Messages and calls from the phone app (see core/phone.js). The wall shows the sender, or nothing, unless chosen otherwise.
    if (p === '/api/phone/notice' && req.method === 'POST') { const body = await readBody(req); return send(res, 200, { ok: true, result: phone.accept(body) }); }
    if (p === '/api/phone' && req.method === 'GET') return send(res, 200, phone.view());
    if (p === '/api/phone/settings' && req.method === 'POST') { const body = await readBody(req); return send(res, 200, phone.setSettings(body)); }
    if (p === '/api/phone/widget' && req.method === 'GET') return send(res, 200, { scenes: phone.widgetScenes(automation.list().scenes) }); // the phone's home-screen widget
    if (p === '/api/phone/read' && req.method === 'POST') { const body = await readBody(req), m = phone.read(body.id); return send(res, m ? 200 : 404, m || { error: 'That message has gone.' }); }
    if (p === '/api/phone/clear' && req.method === 'POST') { phone.clear(); return send(res, 200, phone.view()); }
    if (p === '/api/timers/cancel' && req.method === 'POST') {
      const body = await readBody(req);
      const which = String(body.id || 'all'), pinOk = security.allowed(req);
      if (!pinOk && (store.load().timers || []).some((t) => t.id === which && timers.locked(t))) return send(res, 403, lockedAnswer);
      timers.cancel(which, pinOk);
      return send(res, 200, { ok: true });
    }
    if (p === '/health' && req.method === 'GET') return send(res, 200, { ok: true, version: VERSION, build: BUILD, uptime: Math.round(process.uptime()), boot: BOOT_CHECK });
    const cm = req.method === 'GET' ? /^\/api\/chime\/(t)(\d)\.wav$/.exec(p) : null;
    if (cm) {
      let w = require('./core/chimes').wav(cm[1], Number(cm[2]));
      if (w && u.searchParams.get('v')) w = require('./core/chimes').softer(w, Math.max(0, Math.min(1, Number(u.searchParams.get('v')) || 0)));
      if (!w) return send(res, 404, { error: 'No such chime' });
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': w.length, 'Cache-Control': 'max-age=86400' });
      return res.end(w);
    }
    if (p === '/api/timers/sound-status' && req.method === 'GET') return send(res, 200, hubSound.status());
    if (p === '/api/timers/test-chime' && req.method === 'POST') { const c = hubSound.pick(); const ok = await hubSound.ring(c.kind, c.i); setTimeout(() => hubSound.stop(), 7000); return send(res, 200, Object.assign({ ok }, hubSound.status())); }
    if (p === '/api/timers/ring' && req.method === 'POST') { const c = hubSound.last(); const ok = await hubSound.ring(c.kind, c.i, loud('timer')); return send(res, 200, { ok }); }
    if (p === '/api/timers/silence' && req.method === 'POST') { hush(); broadcast('timerStop', {}); return send(res, 200, { ok: true }); }
    if (p === '/api/reminders/remove' && req.method === 'POST') { const b = await readBody(req); return send(res, 200, { ok: true, removed: reminders.remove({ id: String(b.id || 'none') }).length }); }
    if (p === '/api/build' && req.method === 'GET') return send(res, 200, { build: BUILD });
    if (p === '/api/update/status' && req.method === 'GET') return send(res, 200, updateStatus());
    if (p === '/api/state' && req.method === 'GET') return send(res, 200, snapshotState());
    if (p === '/api/lite' && req.method === 'GET') {
      const db = store.load();
      return send(res, 200, { build: BUILD, rooms: db.rooms, settings: lite.settings(db.settings), devices: registry.list().map((d) => lite.device(registry.publicView(d))).filter(Boolean), scenes: lite.scenes(automation.list()), weather: lite.weather(weather.view()) });
    }
    if (p === '/api/system' && req.method === 'GET') return send(res, 200, { rss: Math.round(process.memoryUsage().rss / 1048576), freeMB: freeMemMB(), uptime: Math.round(process.uptime()) });
    if (p === '/api/restart' && req.method === 'POST') { send(res, 200, { ok: true }); store.flush(); setTimeout(() => process.exit(0), 600); return; } // the start script brings it straight back

    // ---- Settings PIN ----
    // The wall tablet's own camera (core/tabletcam.js): never without a PIN.
    if (p === '/api/tabletcam/start' && req.method === 'POST') {
      if (!security.hasPin()) return send(res, 400, { ok: false, error: 'Set a PIN first (Settings → Kids\' internet), so only you can look through the camera.' });
      if (!security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true, why: 'camera' });
      try { const id = await tabletCam.start(), f = tabletCam.now; return send(res, 200, { ok: true, id, seq: f ? f.seq : 0, jpg: f && f.frame ? f.frame.toString('base64') : undefined }); } catch (e) { return send(res, 409, { ok: false, error: e.message }); }
    }
    if (p === '/api/tabletcam/next' && req.method === 'POST') {
      const body = await readBody(req), f = await tabletCam.next(String(body.id || ''), Number(body.after) || 0);
      if (!f) return send(res, 410, { ok: false, error: tabletCam.why });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Seq': String(f.seq) });
      return res.end(f.jpg);
    }
    if (p === '/api/tabletcam/talk' && req.method === 'POST') { const body = await readBody(req), no = tabletCam.talk(String(body.id || ''), body.on); return send(res, no ? 409 : 200, { ok: !no, error: no || undefined }); }
    if (p === '/api/tabletcam/hear' && req.method === 'POST') {
      const body = await readBody(req), s = await tabletCam.hear(String(body.who || ''), Number(body.after) || 0);
      if (!s) return send(res, 410, { ok: false });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Seq': String(s.seq) });
      return res.end(s.pcm);
    }
    if (p === '/api/tabletcam/leave' && req.method === 'POST') { const body = await readBody(req); tabletCam.leave(String(body.id || '')); return send(res, 200, { ok: true }); }
    if (p === '/api/tabletcam/refuse' && req.method === 'POST') { const body = await readBody(req); tabletCam.refuse(String(body.key || ''), body.why); return send(res, 200, { ok: true }); }
    if ((p === '/api/tabletcam/frame' || p === '/api/tabletcam/sound') && req.method === 'POST') {
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > CAM_BYTES) return send(res, 413, { ok: false }); chunks.push(c); }
      const who = String(req.headers['x-cam-key'] || ''), data = Buffer.concat(chunks);
      return send(res, (p === '/api/tabletcam/frame' ? tabletCam.push(who, data) : tabletCam.sound(who, data)) ? 200 : 410, { ok: true });
    }
    if (p === '/api/pin/unlock' && req.method === 'POST') {
      const body = await readBody(req);
      const knew = security.digits(), r = security.unlock(typeof body.pin === 'string' ? body.pin : '');
      if (r.ok && security.digits() !== knew) broadcast('security', { pin: security.hasPin(), digits: security.digits() });
      return send(res, r.ok ? 200 : (r.wait ? 429 : 403), r);
    }
    if (p === '/api/pin/lock' && req.method === 'POST') { security.lock(req.headers['x-hub-unlock']); return send(res, 200, { ok: true }); }
    if (p === '/api/pin/set' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const r = security.setPin(body.pin == null ? '' : String(body.pin), req.headers['x-hub-unlock']);
        broadcast('security', { pin: r.pin, digits: security.digits() });
        return send(res, 200, Object.assign({ ok: true }, r));
      } catch (e) { return send(res, e.locked ? 403 : 400, { ok: false, error: e.message, locked: !!e.locked }); }
    }
    if (security.isLockedRoute(p, req.method) && !security.allowed(req)) {
      return send(res, 403, { ok: false, error: 'locked', locked: true });
    }

    if (p === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 3000\n\n');
      res.write('event: hello\ndata: ' + JSON.stringify({ build: BUILD, now: Date.now() }) + '\n\n');
      const set = u.searchParams.get('lite') ? liteClients : clients;
      res.liteSent = new Map();
      res.wall = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') && /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress || '');
      set.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); set.delete(res); });
      return;
    }

    if (p === '/api/tree/add' && req.method === 'POST') {
      const body = await readBody(req);
      const db = store.load();
      db.settings.treeStrings = Array.from(new Set((db.settings.treeStrings || []).concat(String(body.id || '')))).filter(Boolean).slice(0, 12);
      store.save();
      runScan();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/firetv/add' && req.method === 'POST') {
      const body = await readBody(req);
      const ip = String(body.ip || '').trim();
      if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) return send(res, 400, { ok: false, error: 'Type the Fire Stick address like 192.168.4.60' });
      const d = registry.upsert(adapters.firetv.fromIp(ip, 'Fire Stick'));
      if (d && !d.room) { const t = registry.list().find((x) => x.kind === 'tv' && x.room); if (t) d.room = t.room; }
      registry.refresh(d).catch(() => {});
      return send(res, 200, { ok: true, id: d && d.id });
    }
    if (p === '/api/scan' && req.method === 'POST') { runScan(); return send(res, 202, { ok: true }); }

    let m = /^\/api\/devices\/([^/]+)\/action$/.exec(p);
    if (m && req.method === 'POST') {
      const body = await readBody(req);
      const target = registry.get(decodeURIComponent(m[1]));
      const needsPin = security.ADMIN_ACTIONS.indexOf(String(body.action)) >= 0 || security.internetLocked(target, String(body.action), body.value);
      if (needsPin && !security.allowed(req)) {
        return send(res, 403, { ok: false, error: 'locked', locked: true, why: security.internetLocked(target, String(body.action), body.value) ? 'internet' : null });
      }
      try {
        const W = require('./core/bywhom'), r = await W.by(W.screen(req), () => registry.action(decodeURIComponent(m[1]), String(body.action || ''), body.value));
        return send(res, 200, r);
      } catch (e) {
        return send(res, 400, { ok: false, error: e.message });
      }
    }

    // A camera the search didn't find: added by the address the Tapo app shows.
    if (p === '/api/cameras/add' && req.method === 'POST') {
      if (security.ADMIN_ACTIONS.indexOf('credentials') >= 0 && !security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true });
      const body = await readBody(req), ip = String(body.ip || '').trim();
      if (!/^(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/.test(ip) && !(process.env.HUB_DISCOVERY_TARGET && ip === '127.0.0.1')) return send(res, 400, { ok: false, error: 'That isn\'t an address on your Wi-Fi. It looks like 192.168.4.50.' });
      const had = registry.list().find((d) => d.adapter === 'camera' && d.ip === ip);
      const own = 'camera-' + ip.replace(/\./g, '-'); // (that one can be another camera, which has moved to a new address since)
      const dev = had || registry.upsert({ id: registry.get(own) ? own + '-' + Date.now().toString(36) : own, adapter: 'camera', kind: 'camera', ip, name: 'Tapo camera', caps: ['snapshot'], info: { model: 'Tapo camera' } });
      try {
        await registry.action(dev.id, 'credentials', { username: body.username, password: body.password });
        await registry.action(dev.id, 'hide', false);
        return send(res, 200, { ok: true, id: dev.id });
      } catch (e) {
        if (!had) await registry.action(dev.id, 'forget').catch(() => {});
        return send(res, 400, { ok: false, error: e.message });
      }
    }

    // A Tapo camera that was found, with the camera account of one that is here already: most homes use the same for all of them. One try for each.
    if (p === '/api/cameras/same' && req.method === 'POST') {
      if (security.ADMIN_ACTIONS.indexOf('credentials') >= 0 && !security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true });
      const dev = registry.get(String((await readBody(req)).id || ''));
      if (!dev || dev.adapter !== 'camera' || dev.config.url) return send(res, 404, { ok: false, error: 'No such new camera' });
      const urls = adapters.camera.sameAccount(dev, registry.list()); let why = '';
      for (const url of urls) { try { await registry.action(dev.id, 'credentials', { url }); return send(res, 200, { ok: true, added: true }); } catch (e) { why = e.message; } }
      return send(res, 200, { ok: true, added: false, why });
    }

    if (p === '/api/cameras/look' && req.method === 'POST') { // turn a camera
      const b = await readBody(req), dev = registry.get(String(b.id || '')), a = dev && adapters[dev.adapter];
      if (!a || !a.look) return send(res, 404, { error: 'This camera can\'t be turned from here' });
      try { await (b.step && a.step ? a.step(dev, b.x, b.y) : a.look(dev, b.x, b.y)); return send(res, 200, { ok: true }); } catch (e) { return send(res, 502, { error: 'The camera didn\'t turn: ' + e.message }); }
    }
    // What a light is playing, for its tile in the lights panel.
    m = /^\/api\/devices\/([^/]+)\/film$/.exec(p);
    if (m) { const dev = registry.get(decodeURIComponent(m[1])); return dev ? send(res, 200, { film: require('./core/film').now(dev, registry.publicView(dev).state, registry) }) : send(res, 404, { error: 'Not found' }); }
    // What an effect made by the hub looks like on that light's own panels.
    m = /^\/api\/devices\/([^/]+)\/effect\.svg$/.exec(p);
    if (m) {
      const dev = registry.get(decodeURIComponent(m[1])), a = dev && registry.adapters[dev.adapter];
      const svg = a && a.effectPicture && a.effectPicture(dev, u.searchParams.get('id') || '');
      if (!svg) return send(res, 404, { error: 'No picture' });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600' });
      return res.end(svg);
    }
    m = /^\/api\/devices\/([^/]+)\/snapshot$/.exec(p);
    if (m && req.method === 'GET') {
      const dev = registry.get(decodeURIComponent(m[1]));
      const a = dev && adapters[dev.adapter];
      if (!a || !a.snapshot) return send(res, 404, { error: 'No camera' });
      try {
        const jpeg = await a.snapshot(dev, live.still(dev.id) || (lookout.watches.has(dev.id) ? lookout.watches.get(dev.id).still() : null));
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
        return res.end(jpeg);
      } catch (e) {
        return send(res, 502, { error: e.message });
      }
    }

    // Arlo blocks the hub's own login but lets a real browser in. /arlo-link gives a one-tap script to run on
    // my.arlo.com (signed in there); it sends that session here.
    if (p === '/api/arlo/debug' && req.method === 'GET') return send(res, 200, adapters.arlo.debug());
    if (p === '/api/arlo/handoff') {
      const origin = String(req.headers.origin || '');
      const sameHub = origin !== '' && origin === 'http://' + String(req.headers.host || '');
      const okOrigin = sameHub || /^https:\/\/my\.arlo\.com$/.test(origin);
      const cors = okOrigin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Private-Network': 'true', 'Vary': 'Origin' } : {};
      if (req.method === 'OPTIONS') { res.writeHead(okOrigin ? 204 : 403, cors); return res.end(); }
      if (req.method !== 'POST' || !okOrigin) return send(res, 403, { ok: false, error: 'Use the link page on the hub' });
      const body = await readBody(req);
      try {
        const device = await adapters.arlo.importSession(body.token, body.userId);
        const dev = registry.upsert(device);
        await registry.refresh(dev, true);
        broadcast('accounts', snapshotState().accounts);
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors));
        return res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, Object.assign({ 'Content-Type': 'application/json' }, cors));
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    m = /^\/api\/accounts\/([a-z]+)\/(login|verify|disconnect|test|again)$/.exec(p);
    if (m && req.method === 'POST') {
      const a = adapters[m[1]];
      if (!a || !a.account) return send(res, 404, { ok: false, error: 'Unknown account' });
      const body = await readBody(req);
      try {
        let device = null, out = { ok: true, step: 'done' };
        if (m[2] === 'test') {
          if (!a.testSignIn) throw new Error('Nothing to test');
          await a.testSignIn();
        } else if (m[2] === 'again') {
          if (!a.signInAgain) throw new Error('Not for this account');
          await a.signInAgain();
          for (const d of registry.list()) if (d.adapter === a.name && d.kind === 'bridge') await registry.refresh(d, true);
        } else if (m[2] === 'login') {
          const asked = Date.now();
          const r = await a.login(body.fields || {});
          if (r.step === 'done') device = r.device; else out = { ok: true, step: r.step, message: r.message };
          // Dyson and Arlo: the code arrives by email within seconds. If Gmail is connected on the hub, fetch it so nobody has to type it.
          if (r.step === 'code' && a.autoCode && a.fetchCode) {
            const since = asked + 50000; // only this try's email (the reader allows a minute): the code from a try just before no longer works
            const tried = new Set();
            for (let i = 0; i < 12 && !device; i++) {
              await new Promise((ok) => setTimeout(ok, 3500));
              const code = await a.fetchCode(since, tried).catch(() => null);
              if (code) {
                try { device = await a.verify(code); out = { ok: true, step: 'done' }; } catch (e) {
                  if (!e.badCode && a.name !== 'arlo') throw e;
                  tried.add(code); if (a.name === 'arlo' && !e.blocked && tried.size < 4) continue; // an older email: the right one may still come
                  out.message = 'The hub read a code from your email, but ' + a.label + ' didn\'t take it. Type the code from the newest ' + a.label + ' email here.'; break;
                }
              }
              else if (i === 0 && !google.view().mail.granted) break; // Gmail isn't connected: the person types it
            }
          }
        } else if (m[2] === 'verify') {
          device = await a.verify(body.code);
        } else {
          a.disconnect();
          // Dyson fans are found on the network, not through the account: keep their tiles (they ask to sign in again).
          for (const d of registry.list()) if (d.adapter === a.name && (!a.keepDevicesOnDisconnect || d.kind === 'bridge')) registry.remove(d.id);
        }
        if (device) {
          const dev = registry.upsert(device);
          await registry.refresh(dev, true);
          if (dev.error) out.warning = dev.error;
        }
        broadcast('accounts', snapshotState().accounts);
        if (device && a.scanAfterLogin) runScan().catch(() => {}); // e.g. Dyson: now the fan can be found and unlocked
        return send(res, 200, out);
      } catch (e) {
        return send(res, 400, { ok: false, error: e.message });
      }
    }

    // ---- Effects built here (core/myfx.js) ----
    if (p === '/api/effects' && req.method === 'GET') {
      // The panels to draw them on: the Nanoleaf's own, as they hang.
      const want = u.searchParams.get('device'), nano = registry.list().filter((d) => d.adapter === 'nanoleaf' && d._panels && d._panels.list.length > 1).find((d) => !want || d.id === want);
      const places = nano ? designs.places(nano._panels.list, nano._panels.turn) : [];
      return send(res, 200, { ok: true, effects: myfx.all(), layout: nano ? designs.layout(nano._panels.list, nano._panels.turn) : null, svg: designs.canvas(places), places: places.map(designs.placed) });
    }
    // The Effect Lab: all a light can play, how each looks, and which ones we love.
    if (p === '/api/effects/lab' && req.method === 'GET') {
      const dev = registry.get(u.searchParams.get('device') || '');
      return dev && dev.kind === 'light' ? send(res, 200, Object.assign({ ok: true }, require('./core/lab').of(dev, registry.publicView(dev).state || {}, registry.tree))) : send(res, 404, { ok: false, error: 'Not found' });
    }
    if (p === '/api/effects/themes' && req.method === 'GET') return send(res, 200, Object.assign({ ok: true }, require('./core/themes').of(registry)));
    if (p === '/api/effects/film' && req.method === 'GET') {
      const dev = registry.get(u.searchParams.get('device') || ''), f = dev && dev.kind === 'light' && require('./core/film').of(dev, { effect: u.searchParams.get('id') || '' }, registry.tree);
      return f && f.films ? send(res, 200, { ok: true, films: f.films }) : send(res, 404, { ok: false, error: 'Not found' });
    }
    // One effect on some lights, in the colours and at the speed that were chosen for it (core/choices.js). items: [{ device, id }]
    if (p === '/api/effects/play' && req.method === 'POST') {
      const b = await readBody(req), out = [], failed = [], choices = require('./core/choices');
      await Promise.all((Array.isArray(b.items) ? b.items : []).slice(0, 60).map(async (x) => {
        const dev = registry.get(String((x || {}).device || '')); if (!dev || dev.kind !== 'light') return;
        if (security.internetLocked(dev, 'effect', x.id) && !security.allowed(req)) return failed.push((dev.name || dev.id) + ': this one needs the PIN');
        try { const id = choices.value(dev, String(x.id || ''), b); await W1(req, () => registry.action(dev.id, 'effect', id)); out.push({ device: dev.id, id }); } catch (e) { failed.push((dev.name || dev.id) + ': ' + require('./core/registry').friendlyError(e)); }
      }));
      return send(res, out.length ? 200 : 400, { ok: !!out.length, playing: out, failed, error: out.length ? undefined : failed.join('. ') || 'Pick a light first' });
    }
    // "Same for all" on a light schedule: what each of the other lights plays for it (core/match.js). Nothing is played yet.
    if (p === '/api/effects/same' && req.method === 'POST') { try { return send(res, 200, Object.assign({ ok: true }, require('./core/match').same(registry, await readBody(req)))); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    if (p === '/api/effects/love' && req.method === 'POST') { const b = await readBody(req); return send(res, 200, { ok: true, loved: require('./core/lab').love(b.id || '', !!b.on) }); }
    if (p === '/api/effects' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const e = myfx.save(body);
        await W1(req, () => myfx.tryEnd(registry, body.putBack ? null : e.id));
        myfx.changed(registry, e.id).catch(() => {});
        return send(res, 200, { ok: true, effect: e });
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/effects/try' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        if (body.keep) { myfx.tryKeep(registry); return send(res, 200, { ok: true }); }
        if (!body.effect) { await myfx.tryEnd(registry); return send(res, 200, { ok: true }); }
        return send(res, 200, await W1(req, () => myfx.tryOn(registry, body.effect, body.deviceIds)));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/effects/delete' && req.method === 'POST') {
      try { await myfx.tryEnd(registry); await myfx.gone(registry, automation, myfx.remove((await readBody(req)).id)); return send(res, 200, { ok: true }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }

    // Playlists of effects (core/lightlists.js).
    if (p === '/api/lightlists' && req.method === 'POST') {
      try { const b = await readBody(req), one = lightLists.save(b); let failed = []; if (b.play) try { failed = (await W1(req, () => lightLists.play(one.id))).failed; } catch (e) { failed = [e.message]; } return send(res, 200, { ok: true, id: one.id, failed, lists: lightLists.view() }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    m = /^\/api\/lightlists\/([^/]+)\/(play|stop|next|delete)$/.exec(p);
    if (m && req.method === 'POST') {
      try { const id = decodeURIComponent(m[1]), r = await lightLists[m[2] === 'delete' ? 'remove' : m[2]](id); return send(res, 200, { ok: true, failed: (r && r.failed) || [], lists: lightLists.view() }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }

    // ---- Scenes and schedules ----
    if (p === '/api/scenes' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const actions = Array.isArray(body.deviceIds) ? automation.capture(body.deviceIds) : body.actions;
        // One that is there already may be the one a bedtime schedule runs, found by its id or by its name.
        const olds = automation.list().scenes.filter((x) => x.id === body.id || x.name.toLowerCase() === String(body.name || '').trim().toLowerCase());
        if (!security.allowed(req) && security.touchesInternet(registry, [].concat(actions || [], ...olds.map((x) => x.actions)))) return send(res, 403, lockedAnswer);
        const scene = automation.saveScene({ id: body.id, name: body.name, actions });
        return send(res, 200, { ok: true, scene });
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    // A light schedule: everything about it at once (core/lightplan.js).
    if (p === '/api/lightplan/try' && req.method === 'POST') {
      try { const body = await readBody(req); return send(res, 200, Array.isArray(body.lights) ? await W1(req, () => lightplan.tryOn(registry, automation, body.lights)) : (await lightplan.end(registry), { ok: true })); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/lightplan' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const one = body.id && automation.list().scenes.find((x) => x.id === body.id), pair = one && automation.offScene(one), sch = body.schedule && automation.list().schedules.find((x) => x.id === body.schedule);
        if (!security.allowed(req) && security.touchesInternet(registry, [].concat(one ? one.actions : [], pair ? pair.actions : [], security.scheduleSteps(automation, sch)))) return send(res, 403, lockedAnswer);
        return send(res, 200, Object.assign({ ok: true }, await W1(req, () => lightplan.save(registry, automation, body))));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    m = /^\/api\/scenes\/([^/]+)\/(run|off|times|delete)$/.exec(p);
    if (m && req.method === 'POST') {
      try {
        if (m[2] === 'times') { // not one that switches someone's internet, without the PIN: that's a bedtime
          const body = await readBody(req), one = automation.scene(decodeURIComponent(m[1])), pair = one && automation.offScene(one);
          if (!security.allowed(req) && security.touchesInternet(registry, [].concat(one ? one.actions : [], pair ? pair.actions : []))) return send(res, 403, lockedAnswer);
          automation.saveSceneTimes(decodeURIComponent(m[1]), body);
          return send(res, 200, { ok: true });
        }
        if (m[2] === 'delete' && !security.allowed(req) && security.touchesInternet(registry, security.sceneSteps(automation, decodeURIComponent(m[1])))) return send(res, 403, lockedAnswer);
        if (m[2] === 'delete') { automation.deleteScene(decodeURIComponent(m[1])); return send(res, 200, { ok: true }); }
        // A scene that switches someone's internet needs the PIN, like the internet tile itself.
        let sc = automation.list().scenes.find((x) => x.id === decodeURIComponent(m[1]));
        const off = m[2] === 'off' && sc ? automation.offScene(sc) : null;
        if (off) sc = off;
        const by = require('./core/bywhom'), netStep = sc && sc.actions.some((st) => security.stepLocked(registry.get(st.deviceId), st.action, st.value));
        if (netStep && !security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true, why: 'internet' });
        return send(res, 200, Object.assign(await by.by(by.screen(req), () => (m[2] === 'off' ? automation.sceneOff(decodeURIComponent(m[1]), 'dashboard') : automation.runScene(decodeURIComponent(m[1]), 'dashboard'))), { ok: true }));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    // A schedule that switches someone's internet is part of the kids' internet setup: it needs the PIN to add,
    // change, switch off or delete.
    if (p === '/api/schedules' && req.method === 'POST') {
      const body = await readBody(req);
      const was = automation.list().schedules.find((x) => x.id === body.id); // an internet one can't be swapped for a harmless one either
      if (!security.allowed(req) && security.touchesInternet(registry, security.scheduleSteps(automation, body).concat(security.scheduleSteps(automation, was)))) return send(res, 403, { ok: false, error: 'locked', locked: true, why: 'internet' });
      try { return send(res, 200, { ok: true, schedule: automation.saveSchedule(body) }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    m = /^\/api\/schedules\/([^/]+)\/(delete|enabled)$/.exec(p);
    if (m && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const id = decodeURIComponent(m[1]);
        const old = automation.list().schedules.find((x) => x.id === id);
        if (!security.allowed(req) && security.touchesInternet(registry, security.scheduleSteps(automation, old))) return send(res, 403, { ok: false, error: 'locked', locked: true, why: 'internet' });
        if (m[2] === 'delete') automation.deleteSchedule(id); else automation.setScheduleEnabled(id, body.enabled);
        return send(res, 200, { ok: true });
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }

    // ---- Live video (HLS made by core/live.js), or straight through ----
    m = /^\/live\/([^/]+)\/(sub|main|best)\/direct$/.exec(p);
    if (m && req.method === 'GET') {
      try { return await live.serveDirect(decodeURIComponent(m[1]), m[2], req, res); } catch (e) { return res.headersSent ? res.end() : send(res, 503, { error: e.message }); }
    }
    m = /^\/live\/([^/]+)\/(sub|main|best)\/(index\.m3u8|seg\d+\.ts)$/.exec(p);
    if (m && req.method === 'GET') {
      const id = decodeURIComponent(m[1]);
      if (m[2] === 'best') { if (live.best(id) === 'main') return send(res, 200, { ok: true }); m[2] = 'sub'; } // (only asked to have it ready: the sharp one comes straight through, and runs already)
      if (m[3] === 'index.m3u8') {
        let list;
        try {
          if (u.searchParams.has('now')) { if (!await live.peek(id, m[2])) return send(res, 503, { error: 'Starting…', starting: true }); } else await live.ensure(id, m[2]);
          list = live.playlist(id, m[2]);
        } catch (e) { return send(res, 503, { error: e.code === 'ENOENT' ? 'Starting…' : e.message }); }
        if (!list) return send(res, 404, { error: 'Not playing' });
        res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
        return res.end(list);
      }
      const file = live.file(id, m[2], m[3]);
      if (!file) return send(res, 404, { error: 'Not playing' });
      return fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
        res.end(data);
      });
    }
    if (p === '/api/live/status' && req.method === 'GET') return send(res, 200, live.status(u.searchParams.get('id') || '', u.searchParams.get('q')));
    if (p === '/api/live/done' && req.method === 'POST') { const b = await readBody(req); live.done(String(b.id || ''), b.q); return send(res, 200, { ok: true }); }
    if (p === '/api/live/stop' && req.method === 'POST') {
      const body = await readBody(req);
      live.stop(body.id ? String(body.id) : null);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/doorbell/chimed' && req.method === 'POST') { BELL.chimedAt = Date.now(); BELL.by = 'screen'; return send(res, 200, { ok: true }); }
    if (p === '/api/doorbell/stop' && req.method === 'POST') { hubSound.stop(); return send(res, 200, { ok: true }); }
    // The volume panel. No PIN: it only makes sounds louder or softer.
    if (p === '/api/volumes' && req.method === 'POST') {
      const body = await readBody(req), db = store.load(), v = (k) => (typeof body[k] === 'number' && isFinite(body[k]) ? Math.max(0, Math.min(1, body[k])) : null);
      if (v('bell') != null) db.settings.chimeVolume = v('bell');
      for (const k of ['timer', 'message']) if (v(k) != null) (db.settings.volumes = db.settings.volumes || {})[k] = v(k);
      if (v('nova') != null) await voice.configure({ volume: v('nova') });
      store.save();
      broadcast('settings', { settings: db.settings, rooms: db.rooms });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/doorbell/status' && req.method === 'GET') return send(res, 200, { at: BELL.at || null, chime: BELL.by, last: store.load().lastRing || null });
    if (p === '/api/doorbell/test' && req.method === 'POST') {
      const body = await readBody(req);
      const bell = registry.list().find((d) => d.id === body.id) || registry.list().find((d) => (d.caps || []).indexOf('doorbell') >= 0);
      ring(bell ? bell.id : 'test-doorbell', true);
      return send(res, 200, { ok: true });
    }

    // ---- The weather console pushing its readings straight to the hub (Ecowitt / Wunderground custom upload) ----
    if (p.indexOf('/data/report') === 0 || p.indexOf('/weatherstation/') === 0) {
      let qs = u.searchParams;
      if (req.method === 'POST') {
        const raw = await new Promise((ok) => { let b = ''; req.on('data', (c) => { if (b.length < 20000) b += c; }); req.on('end', () => ok(b)); req.on('error', () => ok(b)); });
        qs = new URLSearchParams(raw);
      }
      const ok = weather.ingestLocal(qs);
      if (ok && req.method === 'GET' && p.indexOf('/weatherstation/') === 0) weather.pushed(req.url, qs);
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(ok ? 'success' : 'ignored');
    }

    // ---- Home screen: weather, photos ----
    if (p === '/api/weather/settings' && req.method === 'POST') {
      const body = await readBody(req);
      await weather.configure(body);
      return send(res, 200, Object.assign({ ok: true, settings: weather.publicSettings() }, weather.view()));
    }
    if (p === '/api/weather/rainbow') {
      if (req.method !== 'POST') return send(res, 200, rainbow.view());
      try { const b = await readBody(req), home = rainWatch.place(); return send(res, 200, await rainbow.configure(b.remove ? '' : b.key || rainbow.mem().key, home && home.lat != null ? home : null)); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/photos/upload' && req.method === 'POST') {
      try {
        const chunks = []; let size = 0;
        await new Promise((ok, bad) => { req.on('data', (c) => { size += c.length; if (size > 6e6) { bad(new Error('That photo is too big')); req.destroy(); } else chunks.push(c); }); req.on('end', ok); req.on('error', bad); });
        return send(res, 200, Object.assign({ ok: true }, photos.addLocal(Buffer.concat(chunks))));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    // Room photos: your own photo of a room, with the lights marked on it; each light glows on the photo when it's on.
    // Kept in settings.roomViews[room] = { photo, spots: { deviceId: [x%, y%] } }; the photo file goes in data/roomphotos.
    if (p === '/api/rooms/photo' && req.method === 'POST') {
      try {
        const room = String(u.searchParams.get('room') || '').slice(0, 40);
        if (!room) throw new Error('Which room?');
        const chunks = []; let size = 0;
        await new Promise((ok, bad) => { req.on('data', (c) => { size += c.length; if (size > 6e6) { bad(new Error('That photo is too big')); req.destroy(); } else chunks.push(c); }); req.on('end', ok); req.on('error', bad); });
        const buf = Buffer.concat(chunks);
        if (!(buf[0] === 0xff && buf[1] === 0xd8)) throw new Error('That isn\'t a JPEG photo');
        const view = saveRoomPhoto(room, buf, {});
        const db = store.load();
        broadcast('settings', { settings: db.settings, rooms: db.rooms });
        return send(res, 200, { ok: true, view });
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    // A photo that came with an update, locked: opened with the code it was sent with (core/roomdrop.js).
    if (p === '/api/rooms/drop' && req.method === 'POST') {
      const body = await readBody(req);
      try { return send(res, 200, { ok: true, rooms: await drops.open(String(body.code || '')) }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if ((p === '/api/rooms/spot' || p === '/api/rooms/photo/remove') && req.method === 'POST') {
      const body = await readBody(req);
      const room = String(body.room || '').slice(0, 40), db = store.load(), rv = db.settings.roomViews = db.settings.roomViews || {};
      if (!rv[room]) return send(res, 400, { ok: false, error: 'Add a photo of this room first' });
      if (p === '/api/rooms/photo/remove') {
        try { fs.unlinkSync(path.join(path.dirname(store.FILE), 'roomphotos', require('crypto').createHash('sha1').update(room).digest('hex').slice(0, 16) + '.jpg')); } catch (e) { /* already gone */ }
        delete rv[room];
      } else {
        const id = String(body.deviceId || '').slice(0, 120), x = Number(body.x), y = Number(body.y);
        rv[room].spots = rv[room].spots || {};
        if (body.x == null || isNaN(x) || isNaN(y)) delete rv[room].spots[id];
        else rv[room].spots[id] = [Math.max(0, Math.min(100, Math.round(x * 10) / 10)), Math.max(0, Math.min(100, Math.round(y * 10) / 10))];
      }
      store.save(); broadcast('settings', { settings: db.settings, rooms: db.rooms });
      return send(res, 200, { ok: true, view: rv[room] || null });
    }
    m = /^\/roomphoto\/([a-f0-9]{16}(?:-\d{1,2})?)\.jpg$/.exec(p);
    if (m && req.method === 'GET') {
      return fs.readFile(path.join(path.dirname(store.FILE), 'roomphotos', m[1] + '.jpg'), (err, data) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000' });
        res.end(data);
      });
    }
    if (p === '/api/weather/days') return send(res, 200, { days: await weather.pastDays() });
    m = /^\/api\/weather\/history\/(\d{8})$/.exec(p);
    if (m) { try { return send(res, 200, { day: m[1], points: await weather.pastDay(m[1]) }); } catch (e) { return send(res, 502, { error: e.message }); } }
    if (p === '/api/weather/wind/map') { try { return send(res, 200, await require('./core/windmap').get()); } catch (e) { return send(res, 200, { error: e.message }); } }
    if (p === '/api/weather/radar/map') { try { return send(res, 200, await rainWatch.map(0, u.searchParams.get('idle') === '1')); } catch (e) { return send(res, 200, { error: e.message }); } }
    m = /^\/api\/weather\/radar\/tile\/(\d{13})\/(\d\d)\/(\d\d)\.png$/.exec(p);
    if (m) { let pic = null; try { pic = await rainWatch.tile(+m[1], +m[2], +m[3]); } catch (e) { /* asked again in a while */ } if (!pic) { res.writeHead(502); return res.end(); } res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=10800' }); return res.end(pic); }
    m = /^\/api\/weather\/rainbow\/tile\/(\d{13})\/([57])\/(\d{2,3})\/(\d{2,3})\.png$/.exec(p);
    if (m) { let pic = null; try { pic = await rainbow.tile(+m[1], +m[2], +m[3], +m[4]); } catch (e) { /* gone */ } if (!pic) { res.writeHead(502); return res.end(); } res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=600' }); return res.end(pic); }
    if (p === '/api/weather/next') return send(res, 200, rainCast.view());
    if (p === '/api/weather/lightning') return send(res, 200, Object.assign({ on: lightning.on_(), card: lightning.card(), error: lightning.error || null }, lightning.view()));
    if (p === '/api/weather/radar') return send(res, 200, { on: rainWatch.on_(), last: rainWatch.view(), card: rainWatch.card(), log: (store.load().rainLog || []).slice(-24), round: rainWatch.gauges.beside(Date.now()), mine: weather.mine(), error: rainWatch.error || null });
    if (p === '/api/weather/history') return send(res, 200, weather.historyView());
    m = /^\/api\/photos\/(add|remove|settings|sync)$/.exec(p);
    if (m && req.method === 'POST') {
      const body = await readBody(req);
      try {
        if (m[1] === 'add') photos.addAlbum(body.url);
        else if (m[1] === 'remove') photos.removeAlbum(String(body.id || ''));
        else if (m[1] === 'sync') photos.sync();
        else photos.configure(body);
        return send(res, 200, Object.assign({ ok: true }, photos.view()));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    m = /^\/photos\/([a-f0-9]{16})\/([a-f0-9]{16}\.jpg)$/.exec(p);
    if (m && req.method === 'GET') {
      const file = photos.filePath(m[1], m[2]);
      return fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' });
        res.end(data);
      });
    }

    if (p.indexOf('/api/android/') === 0 && await apps.http(req, res, p, readBody, send)) return;

    // ---- Music (Spotify) and YouTube ----
    if (p === '/oauth/spotify' || p.indexOf('/api/media/') === 0) { if (await media.http(req, res, u, p, readBody, send)) return; }

    // ---- Google: calendar and shopping list ----
    if (p === '/oauth/google' && req.method === 'GET') {
      let msg;
      try {
        if (u.searchParams.get('error')) throw new Error('Google sign-in was cancelled (' + u.searchParams.get('error') + ')');
        await google.finishSignIn(u.searchParams.get('code'), u.searchParams.get('state'));
        msg = '<h1>Signed in ✓</h1><p>Your calendar and shopping list are connected. You can close this tab and go back to the hub.</p>' + (google.view().testing ? '<p><b>But Google will sign the hub out again in 7 days.</b> To stop that: on a computer, console.cloud.google.com → APIs &amp; Services → OAuth consent screen → Audience → <b>Publish app</b> → Confirm. Then sign in here once more.</p>' : '');
      } catch (e) { msg = '<h1>Sign-in didn\'t work</h1><p>' + String(e.message).replace(/</g, '&lt;') + '</p>'; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><meta name=viewport content="width=device-width"><body style="font:18px sans-serif;padding:30px;color:#18212b">' + msg + '</body>');
    }
    m = /^\/api\/google\/(settings|signin|signout|refresh|event|event-delete|shop-add|shop-done|shop-remove|shop-clear|mail-refresh)$/.exec(p);
    if (p === '/api/google/mail' && req.method === 'GET') {
      try { return send(res, 200, { ok: true, message: await google.getMessage(u.searchParams.get('id')) }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (m && req.method === 'POST') {
      const body = await readBody(req);
      try {
        let out = {};
        switch (m[1]) {
          case 'settings': google.configure(body); break;
          case 'signin': out.url = google.authUrl(); break;
          case 'signout': google.signOut(); break;
          case 'refresh': await google.refreshAll(); break;
          case 'mail-refresh': await google.refreshMail(); break;
          case 'event': out.event = await google.addEvent(body); break;
          case 'event-delete': await google.deleteEvent(String(body.calendarId), String(body.id)); break;
          case 'shop-add': out.added = await google.addItems(Array.isArray(body.items) ? body.items : [body.title]); break;
          case 'shop-done': await google.setDone(String(body.id), !!body.done); break;
          case 'shop-remove': await google.removeItem(String(body.id)); break;
          case 'shop-clear': await google.clearDone(); break;
        }
        return send(res, 200, Object.assign({ ok: true }, out));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }

    // ---- Built-in voice assistant ("Hey <name>") ----
    if (p === '/api/voice/transcribe' && req.method === 'POST') {
      try {
        const chunks = []; let size = 0;
        await new Promise((ok, bad) => { req.on('data', (c) => { size += c.length; if (size > 2e6) { bad(new Error('Too big')); req.destroy(); } else chunks.push(c); }); req.on('end', ok); req.on('error', bad); });
        const q = new URL(req.url, 'http://x').searchParams, pcm = Buffer.concat(chunks), tried = [];
        let text = '', err = null;
        try { text = await voice.transcribe(pcm, q.get('rate'), !!q.get('plain')); tried.push('Deepgram ' + (text ? 'ok' : 'heard nothing')); } catch (e) { err = e; tried.push(e.message); }
        // A request someone is waiting on: if Deepgram has nothing, Gemini listens to the same recording.
        if (!text && q.get('cmd')) { try { text = await assistant.writeDown(pcm, Math.round(Number(q.get('rate'))) || 16000); err = null; tried.push('Gemini ' + (text ? 'ok' : 'heard nothing')); } catch (e) { tried.push('Gemini: ' + e.message.slice(0, 80)); } }
        if (err) return send(res, 502, { ok: false, error: err.message, tried });
        return send(res, 200, { ok: true, text, tried });
      } catch (e) { return send(res, 502, { ok: false, error: e.message }); }
    }
    if (p === '/api/voice/warm' && req.method === 'POST') { voice.warm().catch(() => {}); return send(res, 200, { ok: true }); }
    if (p === '/api/voice/speak' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const out = await voice.speak(body.text, body.voice);
        res.writeHead(200, { 'Content-Type': out.type, 'X-Voice': out.by || '', 'Content-Length': out.buf.length, 'Cache-Control': 'no-store' });
        return res.end(out.buf);
      } catch (e) { return send(res, 502, { ok: false, error: e.message }); }
    }
    m = /^\/api\/voice\/(command|confirm|settings|model)$/.exec(p);
    if (m && req.method === 'POST') {
      const body = await readBody(req);
      try {
        if (m[1] === 'command') return send(res, 200, Object.assign({ ok: true }, await voice.command(body.text, body.source, !!body.onlyKnown, !!body.noGuess, body.why)));
        if (m[1] === 'confirm') return send(res, 200, await voice.confirm(String(body.id || ''), !!body.yes));
        if (m[1] === 'model') return send(res, 200, { ok: true, download: voice.downloadModel() });
        return send(res, 200, Object.assign({ ok: true }, voice.configure(body)));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    // Asked for out loud, and the PIN pad has been answered (core/security.js, hold).
    if (p === '/api/voice/pin' && req.method === 'POST') {
      const body = await readBody(req);
      if (!security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true });
      try { const r = (await security.runHeld(body.id)) || {}; return send(res, 200, { ok: r.ok !== false, reply: r.reply || (r.done ? r.done + '.' : 'Done.') }); } catch (e) { return send(res, 200, { ok: false, reply: 'Sorry, that didn\'t work: ' + e.message }); }
    }
    if (p === '/api/voice/diag' && req.method === 'POST') { try { const d = await readBody(req); global.__voiceDiag = Object.assign({ receivedAt: Date.now() }, d); } catch (e) {} return send(res, 200, { ok: true }); }
    if (p === '/api/voice/diag' && req.method === 'GET') return send(res, 200, global.__voiceDiag ? Object.assign({ ageSeconds: Math.round((Date.now() - global.__voiceDiag.receivedAt) / 1000) }, global.__voiceDiag) : { none: true, note: 'No wall screen has reported yet.' });
    if (p === '/api/voice/vocab' && req.method === 'GET') return send(res, 200, Object.assign(voice.vocabulary(), { claude: assistant.isConfigured() }));
    if (p === '/models/en-us.tar.gz' && req.method === 'GET') {
      const file = modelPath();
      return fs.stat(file, (err, st) => {
        if (err) return send(res, 404, { error: 'The speech model hasn\'t been downloaded yet' });
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'max-age=604800' });
        fs.createReadStream(file).pipe(res);
      });
    }

    // ---- Assistant ----
    if (p === '/api/assistant/knows') { // what Nova knows about the family: behind the PIN, like the rest of Settings
      if (!security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true });
      const M = require('./core/memory'), clients = () => ((registry.get('eero-account') || {}).state || {}).clients;
      if (req.method === 'POST') { const ok = M.change(await readBody(req)); return send(res, ok ? 200 : 400, Object.assign({ ok, error: ok ? undefined : 'That couldn\'t be saved.' }, M.view(clients()))); }
      return send(res, 200, Object.assign({ ok: true }, M.view(clients())));
    }
    m = /^\/api\/assistant\/(settings|chat|confirm|reset|test)$/.exec(p);
    if (m && req.method === 'POST') {
      const body = await readBody(req);
      try {
        if (m[1] === 'settings') {
          assistant.configure(body);
          broadcast('assistant', assistant.publicSettings());
          return send(res, 200, Object.assign({ ok: true }, assistant.publicSettings()));
        }
        if (m[1] === 'test') { const r = await assistant.test(); broadcast('assistant', r); return send(res, 200, Object.assign({ ok: true }, r)); }
        if (m[1] === 'reset') { assistant.reset(String(body.conv || 'tablet')); return send(res, 200, { ok: true }); }
        const conv = String(body.conv || 'tablet').slice(0, 64);
        const was = assistant.status;
        let out;
        try { out = m[1] === 'chat' ? await assistant.chat(conv, body.text, !!body.fast) : await assistant.confirm(conv, body.yes); }
        finally { const now = assistant.status; if (now && (!was || was.ok !== now.ok || was.error !== now.error || was.model !== now.model)) broadcast('assistant', assistant.publicSettings()); } // Settings shows how it really went
        return send(res, 200, Object.assign({ ok: true }, out));
      } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }

    if (p === '/api/settings' && req.method === 'POST') {
      const body = await readBody(req);
      const db = store.load();
      const allowed = ['dimStart', 'dimEnd', 'dimLevel', 'subnet', 'scanEveryMinutes'];
      for (const k of allowed) if (k in body) db.settings[k] = body[k];
      if (typeof body.bikeName === 'string' && require('./core/bikes').clean(body.bikeName)) db.settings.bikeName = require('./core/bikes').clean(body.bikeName); // the button that opens Find Hub
      if (typeof body.padNote === 'string') db.settings.padNote = body.padNote.slice(0, 20000); // the Notes page in the app drawer
      if (looks.has(body.look)) { db.settings.look = body.look; db.settings.lookDay = require('./core/lookday').day(new Date()); } // the colour theme; it stays until tomorrow
      if (typeof body.lookDaily === 'boolean') { db.settings.lookDaily = body.lookDaily; if (body.lookDaily) db.settings.lookDay = require('./core/lookday').day(new Date()); }
      if (['auto', 'light', 'dark'].indexOf(body.theme) >= 0) db.settings.theme = body.theme;
      if (body.boxOpacity != null && !isNaN(body.boxOpacity)) db.settings.boxOpacity = Math.max(20, Math.min(100, Math.round(Number(body.boxOpacity))));
      if (body.chimeVolume != null && !isNaN(body.chimeVolume)) db.settings.chimeVolume = Math.max(0, Math.min(1, Number(body.chimeVolume)));
      if (Array.isArray(body.offBrands)) {
        const names = new Set(Object.values(adapters).map((a) => a.name)), off = body.offBrands.map(String).filter((n) => names.has(n));
        if (off.includes('eero') && !security.allowed(req)) return send(res, 403, { ok: false, error: 'locked', locked: true, why: 'internet' }); // no eero, no blocking
        db.settings.offBrands = off;
        registry.setOff(db.settings.offBrands);
      }
      if (Array.isArray(body.offKinds)) {
        db.settings.offKinds = body.offKinds.map(String).filter((k) => ['plug', 'tv', 'speaker'].includes(k));
        registry.setOffKinds(db.settings.offKinds);
        setTimeout(runScan, 1000); // brings back anything switched on again
      }
      if (typeof body.autoUpdate === 'boolean') db.settings.autoUpdate = body.autoUpdate;
      if (typeof body.rainWatch === 'boolean') { db.settings.rainWatch = body.rainWatch; rainWatch.stale(); }
      if (typeof body.lightningWatch === 'boolean') { db.settings.lightningWatch = body.lightningWatch; lightning.stale(); }
      if (typeof body.nightRestart === 'boolean') db.settings.nightRestart = body.nightRestart;
      if (body.arloDirect === null || typeof body.arloDirect === 'boolean') db.settings.arloDirect = body.arloDirect;
      if (body.arloOpen === 'web' || body.arloOpen === 'app') db.settings.arloOpen = body.arloOpen;
      if (typeof body.arloOff === 'boolean') db.settings.arloOff = body.arloOff;
      if (typeof body.autoLive === 'boolean') db.settings.autoLive = body.autoLive;
      if (typeof body.showEmptyCameras === 'boolean') db.settings.showEmptyCameras = body.showEmptyCameras;
      if (Array.isArray(body.tapLive)) db.settings.tapLive = body.tapLive.map(String).slice(0, 30);
      if (Array.isArray(body.wallOff)) db.settings.wallOff = body.wallOff.map(String).slice(0, 30);
      if (body.wallCameras === null || Array.isArray(body.wallCameras)) db.settings.wallCameras = body.wallCameras ? body.wallCameras.map(String).slice(0, 30) : null;
      if (body.roomPhotos && typeof body.roomPhotos === 'object' && !Array.isArray(body.roomPhotos)) {
        const rp = {};
        Object.keys(body.roomPhotos).slice(0, 40).forEach((k) => { const v = String(body.roomPhotos[k] || ''); if (v) rp[String(k).slice(0, 40)] = v.slice(0, 600); });
        db.settings.roomPhotos = rp;
      }
      if (Array.isArray(body.widgets)) {
        const cl = (v, n) => String(v == null ? '' : v).slice(0, n);
        db.settings.widgets = body.widgets.slice(0, 40).map((w) => w && typeof w === 'object' ? {
          id: cl(w.id, 20) || Math.random().toString(36).slice(2, 10), name: cl(w.name, 30).trim() || 'Widget', icon: cl(w.icon, 14) || '💡',
          size: ['s', 'm', 'w', 't', 'l'].includes(w.size) ? w.size : 'm',
          tap: ['devices', 'heat', 'internet', 'scene', 'app', 'page', 'calendar', 'weather', 'clock', 'shopping', 'mail', 'tabletcam'].includes(w.tap) ? w.tap : 'devices',
          style: (() => { const st = w.style && typeof w.style === 'object' ? w.style : {}; const num = (v, lo, hi, d) => isNaN(v) || v === '' || v == null ? d : Math.max(lo, Math.min(hi, Number(v)));
            return { bg: /^#[0-9a-f]{6}$/i.test(st.bg) ? st.bg : '#2a1450', opacity: num(st.opacity, 0.1, 1, 1), text: ['s', 'm', 'l'].includes(st.text) ? st.text : 'm', label: st.label !== false, icon: st.icon !== false, glow: st.glow !== false, round: ['sq', 'md', 'full', 'leaf', 'circle', 'hex', 'tri', 'trid', 'dia', 'heart'].includes(st.round) ? st.round : 'md' }; })(),
          mode: ['toggle', 'on', 'off'].includes(w.mode) ? w.mode : 'toggle',
          devices: (Array.isArray(w.devices) ? w.devices : []).slice(0, 40).map((x) => cl(x, 80)),
          scene: cl(w.scene, 40), app: cl(w.app, 20), page: cl(w.page, 20),
          pos: w.pos && Number.isFinite(w.pos.x) && Number.isFinite(w.pos.y) ? { x: Math.max(0, Math.min(100, w.pos.x)), y: Math.max(0, Math.min(100, w.pos.y)) } : undefined, // where it was dropped on the home screen
        } : null).filter(Boolean);
      }
      if (Array.isArray(body.rooms)) db.rooms = body.rooms.map((r) => String(r).trim().slice(0, 40)).filter(Boolean).slice(0, 30);
      store.save();
      scheduleScans();
      broadcast('settings', { settings: db.settings, rooms: db.rooms });
      return send(res, 200, { ok: true });
    }

    if (p === '/api/update' && req.method === 'POST') {
      pace.saw(); // someone is working on the hub: look often for a while
      return selfUpdate((r) => send(res, r.ok ? 200 : r.status || 500, r));
    }

    if (p.startsWith('/api/')) return send(res, 404, { error: 'Unknown API' });
    return serveStatic(req, res, /^\/bedroom\/?$/.test(p) ? '/bedroom.html' : p);
  } catch (e) {
    // A bad or oversized request body is the caller's mistake, not a hub fault: answer it quietly.
    if (e && (e.message === 'Bad JSON' || e.message === 'Too big')) return send(res, e.message === 'Too big' ? 413 : 400, { ok: false, error: e.message === 'Too big' ? 'That request is too big' : 'Bad JSON' });
    console.error(e);
    if (res.headersSent) return res.end();
    return send(res, 500, { error: e.message });
  }
});

// Updates from GitHub: on request, and by itself shortly after something new is merged (the setting autoUpdate; Settings → More offers to turn it back on when it's off).
// What the hub can tell you about updating (Settings → More says so when something is wrong): the version it runs, when it last looked and what went wrong.
const UPD = { checkedAt: null, checkOk: null, pulledAt: null, error: null, behindSince: null, startedAt: Date.now() };
function updateStatus() {
  const l = localCommit();
  return { commit: l.sha ? l.sha.slice(0, 7) : null, branch: l.branch, startedAt: UPD.startedAt, checkedAt: UPD.checkedAt, checkOk: UPD.checkOk, updatedAt: UPD.pulledAt, error: UPD.error, rejected: UPD.rejected || null, failures: updFailures, everyMin: pace.wait() / 60000, auto: store.load().settings.autoUpdate !== false };
}
// ---- Safe updates -------------------------------------------------------------------------------------------------
// 1. Download the new version (git fetch) without touching the running copy.
// 2. Unpack it into a staging folder and start it there, on a spare port, with an empty data folder and nothing allowed to
//    touch real devices. It must answer /health.
// 3. Only then switch the real copy over and restart. The old copy keeps serving the whole time, so a broken version
//    never takes the wall screen down. A version that fails is remembered (.bad-sha) and skipped until the next one.
const STAGE_DIR = path.join(__dirname, '..', '.tablet-hub-stage');
const HUBAPP = { state: 'idle', message: '' };
const KEEPER = { state: 'idle', message: '' };
function run(cmd, args, opts) {
  return new Promise((ok, no) => execFile(cmd, args, Object.assign({ timeout: 60000, maxBuffer: 8 * 1024 * 1024 }, opts || {}), (err, out, se) => err ? no(new Error(String(se || err.message).trim() || err.message)) : ok(String(out))));
}
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
function writeSha(name, sha) { try { fs.writeFileSync(path.join(__dirname, name), sha + '\n'); } catch (e) { /* not fatal */ } }

async function fetchLatest() {
  const branch = localCommit().branch || 'main';
  await run('git', ['fetch', 'origin', branch], { cwd: __dirname });
  return (await run('git', ['rev-parse', 'FETCH_HEAD'], { cwd: __dirname })).trim();
}
// Start the downloaded version in a scratch folder and wait for /health. Rejects with the reason if it can't.
function freeMemMB() {
  try { const m = /MemAvailable:\s+(\d+) kB/.exec(fs.readFileSync('/proc/meminfo', 'utf8')); return m ? Math.round(Number(m[1]) / 1024) : null; } catch (e) { return null; }
}
const LOW_MEM_MB = Number(process.env.HUB_LOW_MEM_MB || 600);
// Light check for when the tablet is short of memory: only look for syntax errors, one small program at a time.
async function syntaxCheck(stage) {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    if (f.name === 'node_modules' || f.name === '.git') continue;
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (!/^(public|test|data|simulator)$/.test(f.name)) walk(p); } else if (/\.js$/.test(f.name)) files.push(p);
  } };
  walk(stage);
  for (const f of files) await run(process.execPath, ['--check', f], { cwd: stage, timeout: 30000 });
}
async function bootCheck(sha, packagesChanged) {
  const stage = STAGE_DIR, data = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hub-bootcheck-'));
  const cleanup = () => { try { fs.rmSync(stage, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true }); } catch (e) { /* ignore */ } };
  cleanup(); fs.mkdirSync(stage, { recursive: true }); fs.mkdirSync(data, { recursive: true });
  let child = null;
  try {
    await run('sh', ['-c', 'git archive "$1" | tar -x -C "$2"', 'sh', sha, stage], { cwd: __dirname, timeout: 120000 });
    if (packagesChanged) await run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: stage, timeout: 300000 });
    else fs.symlinkSync(path.join(__dirname, 'node_modules'), path.join(stage, 'node_modules'), 'dir');
    const mem = freeMemMB();
    console.log('[update] checking ' + sha.slice(0, 7) + ', free memory ' + (mem == null ? 'unknown' : mem + ' MB'));
    if (mem != null && mem < LOW_MEM_MB) {
      // Starting a second copy of the hub now could make Android kill Termux (and the hub with it): check the code lightly instead.
      console.warn('[update] low memory, using the light check');
      await syntaxCheck(stage);
      return true;
    }
    const port = 20000 + Math.floor(Math.random() * 20000);
    let log = '', exited = null;
    child = require('child_process').spawn(process.execPath, ['server.js'], { cwd: stage, stdio: ['ignore', 'pipe', 'pipe'],
      env: Object.assign({}, process.env, { NODE_OPTIONS: '--max-old-space-size=160', HUB_BOOT_CHECK: '1', HUB_PORT: String(port), HUB_HOST: '127.0.0.1', HUB_DATA_DIR: data, HUB_AUTO_UPDATE_MS: '0' }) });
    const keep = (d) => { log = (log + d).slice(-4000); };
    const why = () => { const l = log.split('\n').map((x) => x.trim()).filter(Boolean); const e = l.filter((x) => /error/i.test(x)).slice(0, 2); return (e.length ? e : l.slice(-3)).join(' | '); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    child.on('exit', (code) => { exited = code; });
    const until = Date.now() + 60000;
    while (Date.now() < until) {
      await sleepMs(1000);
      if (exited !== null) throw new Error('the new version crashed on start (exit ' + exited + '): ' + why());
      try {
        const r = await net.request('GET', 'http://127.0.0.1:' + port + '/health', { timeout: 3000 });
        if (r.status === 200 && JSON.parse(r.body).ok) return true;
      } catch (e) { /* not up yet */ }
    }
    throw new Error('the new version did not answer /health within a minute: ' + why());
  } finally {
    if (child && child.exitCode === null) { try { child.kill('SIGKILL'); } catch (e) { /* gone */ } }
    cleanup();
  }
}
let updating = false;
function selfUpdate(done) {
  if (!fs.existsSync(path.join(__dirname, '.git'))) return done({ ok: false, status: 400, error: 'Not installed from git, so it can\'t update itself.' });
  if (updating) return done({ ok: false, error: 'An update is already in progress.' });
  updating = true;
  (async () => {
    const before = localCommit().sha;
    const sha = await fetchLatest();
    UPD.checkedAt = Date.now(); UPD.checkOk = true; UPD.error = null;
    if (sha === before) return { ok: true, changed: false, output: 'Already up to date.' };
    const files = (await run('git', ['diff', '--name-only', before, sha], { cwd: __dirname }).catch(() => null));
    const list = files == null ? null : files.split('\n').filter(Boolean);
    const screensOnly = !!(list && list.length && list.every((f) => /^(public\/|test\/|README|.*\.md$)/.test(f)));
    const packagesChanged = !list || list.some((f) => /^package(-lock)?\.json$/.test(f));
    if (!screensOnly) {
      try { await bootCheck(sha, packagesChanged); }
      catch (e) {
        writeSha('.bad-sha', sha);
        UPD.rejected = { sha: sha.slice(0, 7), at: Date.now(), why: e.message };
        UPD.error = 'The newest version failed its start-up check and was NOT installed (' + sha.slice(0, 7) + '): ' + e.message;
        console.warn('[update] ' + UPD.error);
        return { ok: false, error: UPD.error };
      }
    }
    // Healthy. The version running now has been serving, so it is a good one to fall back to.
    if (before && (process.uptime() > 30 || !fs.existsSync(path.join(__dirname, '.good-sha')))) writeSha('.good-sha', before);
    await run('git', ['reset', '--hard', sha], { cwd: __dirname, timeout: 60000 });
    UPD.pulledAt = Date.now(); UPD.behindSince = null;
    return { ok: true, changed: true, output: 'Updated to ' + sha.slice(0, 7), screensOnly, packagesChanged };
  })().then((r) => {
    updating = false;
    done(r.ok ? { ok: true, changed: r.changed, output: r.output, screensOnly: !!r.screensOnly } : r);
    if (!r.ok || !r.changed) return;
    if (r.screensOnly) {
      // Screens only: no restart. The files are read from disk on every request, so open screens just refresh.
      BUILD = computeBuild();
      console.log('[update] screens updated without a restart');
      return broadcast('hello', { build: BUILD });
    }
    // Give the answer a moment to reach the screen before going down, or the screen sees a dropped connection.
    const restart = () => { console.log('[update] new version checked and installed, restarting'); store.flush(); ensureSupervisor(); setTimeout(() => process.exit(0), 1500); }; // the start script brings it straight back
    if (!r.packagesChanged) return restart();
    execFile('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: __dirname, timeout: 300000 }, restart);
  }).catch((e) => {
    updating = false; UPD.checkedAt = Date.now(); UPD.checkOk = false; UPD.error = e.message;
    done({ ok: false, error: e.message });
  });
}
const AUTO_UPDATE_MS = Number(process.env.HUB_AUTO_UPDATE_MS || 30000); // how often it considers looking; core/updatepace.js decides whether it does

// Checking for updates must not start programs: on Android, many short-lived processes get Termux (and the hub)
// killed. So this reads the local commit from the .git folder and asks GitHub for the branch's latest commit
// with one web request (a 304 "unchanged" answer costs nothing). Only when they differ does it run `git pull`.
const GIT_DIR = path.join(__dirname, '.git');
// Every update leaves .git/ORIG_HEAD behind, so its date is when the last one was: a restart carries on at the same pace.
const pace = new UpdatePace((() => { try { return fs.statSync(path.join(GIT_DIR, 'ORIG_HEAD')).mtimeMs; } catch (e) { return 0; } })());
function localCommit() {
  try {
    const head = fs.readFileSync(path.join(GIT_DIR, 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref: ')) return { branch: null, sha: head };
    const ref = head.slice(5);
    const branch = ref.replace(/^refs\/heads\//, '');
    try { return { branch, sha: fs.readFileSync(path.join(GIT_DIR, ref), 'utf8').trim() }; } catch (e) { /* packed */ }
    const packed = fs.readFileSync(path.join(GIT_DIR, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(' ' + ref));
    return { branch, sha: packed ? packed.split(' ')[0] : null };
  } catch (e) { return { branch: null, sha: null }; }
}
let updFailures = 0, updNextAt = 0;
// One small web request asks GitHub for the branch's latest commit, the same way `git ls-remote` does but without starting a program
// (many short-lived processes get Termux killed on Android). This is git's own address, not the web API, so it has no 60-an-hour limit.
// Only when the commit differs does it run `git pull`.
function originUrl() {
  try {
    const m = /url\s*=\s*(https?:\/\/[^\s]+?)(?:\.git)?\s*$/m.exec(fs.readFileSync(path.join(GIT_DIR, 'config'), 'utf8'));
    return m ? new URL(m[1]) : null;
  } catch (e) { return null; }
}
async function remoteCommit(branch) {
  const u = originUrl();
  if (!u) throw new Error('This copy has no web address to update from');
  const auth = u.username ? decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password || '') : null;
  const url = u.protocol + '//' + u.host + u.pathname.replace(/\.git$/, '') + '.git/info/refs?service=git-upload-pack';
  const ask = (u) => net.request('GET', u, { timeout: 12000, auth, headers: { 'User-Agent': 'git/2.43.0', Accept: '*/*', 'Cache-Control': 'no-cache' } });
  let r = await ask(url.replace(/^http:\/\//, 'https://')); // GitHub only answers on https (plain http gets a 301)
  for (let hop = 0; hop < 3 && [301, 302, 307, 308].includes(r.status) && r.headers && r.headers.location; hop++) {
    r = await ask(new URL(r.headers.location, url).toString());
  }
  if (r.status === 401 || r.status === 403 || r.status === 404) throw new Error('GitHub said ' + r.status + ' (is the repository private? it needs a token in its address)');
  if (r.status !== 200) throw new Error('GitHub said ' + r.status);
  const esc = branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('([0-9a-f]{40}) refs/heads/' + esc + '(?:\\0|\\n|$)').exec(String(r.body));
  if (!m) throw new Error('GitHub did not list branch ' + branch);
  return m[1];
}
let seenRemote = null, seenRemoteSince = 0;
const UPDATE_QUIET_MS = Number(process.env.HUB_UPDATE_QUIET_MS != null ? process.env.HUB_UPDATE_QUIET_MS : 30000);
function quietEnough() { return Date.now() - seenRemoteSince >= UPDATE_QUIET_MS; }
async function updateAvailable() {
  const local = localCommit();
  if (!local.sha || !local.branch) return null; // can't tell: let the slow fallback handle it
  const remote = await remoteCommit(local.branch);
  if (remote !== seenRemote) { seenRemote = remote; seenRemoteSince = Date.now(); }
  try { if (remote === fs.readFileSync(path.join(__dirname, '.bad-sha'), 'utf8').trim()) return false; } catch (e) { /* none */ } // a version that crashed on this tablet: wait for the next one
  return remote !== local.sha;
}
// Not while a camera is on screen, so the picture doesn't drop, or while somebody talks with Nova. But never for more than half an hour behind.
function busyForUpdate() {
  if (store.load().settings.autoUpdate === false) return true;
  if (!Object.keys(live.view() || {}).length && !require('./core/novalive').busy()) return false;
  return !(UPD.behindSince && Date.now() - UPD.behindSince > 30 * 60000);
}
if (AUTO_UPDATE_MS > 0 && !BOOT_CHECK) {
  setInterval(async () => {
    // Not while someone is watching a camera or the doorbell is showing.
    if (Date.now() < updNextAt || !fs.existsSync(GIT_DIR)) return;
    if (busyForUpdate()) { if (UPD.behindSince == null) UPD.behindSince = Date.now(); return; }
    try {
      const yes = await updateAvailable();
      updFailures = 0; UPD.checkedAt = Date.now(); UPD.checkOk = true; UPD.error = null;
      if (!yes) UPD.behindSince = null;
      if (yes) pace.saw();
      if (yes && UPD.behindSince == null) UPD.behindSince = Date.now();
      updNextAt = Date.now() + pace.wait() - 1000; // a second early, so a 30-second wait lands on the next tick
      // A burst of merges should cause one restart: wait until main has stayed the same for half a minute.
      if (yes && quietEnough()) selfUpdate((r) => { if (!r.ok) console.warn('[update] ' + r.error); });
    } catch (e) { updFailures++; UPD.checkedAt = Date.now(); UPD.checkOk = false; UPD.error = e.message; updNextAt = Date.now() + Math.min(600000, 30000 * Math.pow(2, updFailures)); } // back off: 1 min, 2, 4 … up to 10
  }, AUTO_UPDATE_MS);
  // If the quick check keeps failing (no internet, GitHub limits), fall back to a plain pull every 10 minutes.
  setInterval(() => {
    if (updFailures < 3 || busyForUpdate() || !fs.existsSync(GIT_DIR)) return;
    selfUpdate((r) => { if (!r.ok) console.warn('[update] ' + r.error); });
  }, 600000);
}

let scanTimer = null;
function scheduleScans() {
  clearInterval(scanTimer);
  const mins = Number(store.load().settings.scanEveryMinutes) || 0;
  if (mins <= 0) return; // never by itself: only the scan button (or a first start with no devices)
  scanTimer = setInterval(runScan, mins * 60000);
}

// The start script is what brings the hub back after any restart. If it is not running (for example Termux was closed
// or the screen it ran in was swiped away), nothing would restart the hub: so the hub checks for it, and starts one itself.
const START_SH = path.join(__dirname, 'start.sh'), PID_FILE = path.join(__dirname, '.hub.pid');
function supervisorAlive() {
  try {
    const pid = fs.readFileSync(PID_FILE, 'utf8').trim();
    return /^\d+$/.test(pid) && fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').indexOf('start.sh') >= 0;
  } catch (e) { return false; }
}
function ensureSupervisor() {
  if (BOOT_CHECK || !fs.existsSync(START_SH) || !fs.existsSync('/proc/self/cmdline')) return false; // only on the tablet
  if (supervisorAlive()) return false;
  console.warn('[supervisor] the start script was not running: starting it again');
  try {
    // a detached copy that outlives this process; it adopts this hub or replaces it
    require('child_process').spawn('bash', [START_SH, 'takeover'], { detached: true, stdio: 'ignore', cwd: __dirname }).unref();
    return true;
  } catch (e) { console.warn('[supervisor] could not start it:', e.message); return false; }
}
if (!BOOT_CHECK) setInterval(ensureSupervisor, 60000).unref();

// Keep the tablet's start script current (it is what restarts the hub). When it changed, the old copy is still the one
// running, so once: stop the old one and start the new one, with the hub restarting in between.
if (!BOOT_CHECK) try {
  const src = path.join(__dirname, 'tools', 'start.sh'), dst = path.join(__dirname, 'start.sh'), pidf = path.join(__dirname, '.hub.pid');
  if (fs.existsSync(dst) && fs.readFileSync(src, 'utf8') !== fs.readFileSync(dst, 'utf8')) {
    fs.copyFileSync(src, dst + '.new'); fs.chmodSync(dst + '.new', 0o755); fs.renameSync(dst + '.new', dst);
    const pid = fs.existsSync(pidf) ? fs.readFileSync(pidf, 'utf8').trim() : '';
    let mine = false;
    try { mine = /^\d+$/.test(pid) && fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').indexOf('start.sh') >= 0; } catch (e) { /* not on the tablet */ }
    if (mine) {
      console.log('[update] switching to the new start script');
      require('child_process').spawn('bash', [dst, 'takeover'], { detached: true, stdio: 'ignore', cwd: __dirname }).unref(); // the new script stops the old one itself, then runs the hub
      setTimeout(() => process.exit(0), 300);
    }
  }
} catch (e) { /* not on the tablet */ }

// Another colour theme every day (core/lookday.js).
if (!BOOT_CHECK) {
  const lookDay = () => { try { const db = store.load(), l = require('./core/lookday').next(db.settings, new Date()); if (l) { store.save(); console.log('[look] today: ' + l); broadcast('settings', { settings: db.settings, rooms: db.rooms }); } } catch (e) { console.error('[look] ' + e.message); } };
  lookDay(); setInterval(lookDay, 60000).unref();
}
// Optional fresh start at 3:30 am (Settings → More): the tablet has little memory, so this keeps the hub quick.
if (!BOOT_CHECK) setInterval(() => {
  try {
    const d = new Date();
    if (store.load().settings.nightRestart && d.getHours() === 3 && d.getMinutes() >= 30 && process.uptime() > 7200) { console.log('[restart] nightly fresh start'); store.flush(); process.exit(0); }
  } catch (e) { /* ignore */ }
}, 60000).unref();
// Every minute, say so in the log if the hub itself is working hard or using a lot of memory, so slowness can be traced.
if (!BOOT_CHECK) {
  let lastCpu = process.cpuUsage(), lastAt = Date.now();
  setInterval(() => {
    const now = Date.now(), cpu = process.cpuUsage(lastCpu), pct = Math.round(((cpu.user + cpu.system) / 1000) / (now - lastAt) * 100);
    lastCpu = process.cpuUsage(); lastAt = now;
    const rss = Math.round(process.memoryUsage().rss / 1048576), mem = freeMemMB();
    if (pct > 60 || rss > 350 || (mem != null && mem < 300)) console.warn('[perf] hub cpu ' + pct + '%, memory ' + rss + ' MB, tablet free memory ' + (mem == null ? '?' : mem + ' MB') + ', live streams ' + Object.keys(live.view() || {}).length);
  }, 60000).unref();
}
// Short of memory: ask the wall screen to refresh itself (a fresh page gives its memory back), at most every 15 minutes.
if (!BOOT_CHECK) {
  let lastRelief = 0;
  setInterval(() => {
    const mem = freeMemMB();
    if (mem != null && mem < 130 && Date.now() - lastRelief > 15 * 60000) { lastRelief = Date.now(); console.warn('[relief] tablet free memory ' + mem + ' MB: asking the screens to refresh'); broadcast('relief', { mem }); }
  }, 30000).unref();
}
// If the hub's own loop is blocked for over 2 seconds (everything, photos included, stops answering), say so in the log.
if (!BOOT_CHECK) {
  let due = Date.now() + 1000;
  setInterval(() => { const late = Date.now() - due; due = Date.now() + 1000; if (late > 2000) console.warn('[lag] the hub was stuck for ' + Math.round(late / 1000) + ' s (tablet free memory ' + freeMemMB() + ' MB)'); }, 1000).unref();
}
server.on('error', (e) => { console.error('[fatal] cannot listen on ' + HOST + ':' + PORT + ': ' + e.message); process.exit(1); }); // let the start script retry rather than sit there deaf
// Cameras straight through, over a WebSocket (core/direct.js): {"codec"} and then the video, or {"error"}. Only for the hub's own pages.
const liveSockets = new (require('ws').Server)({ noServer: true, perMessageDeflate: false, maxPayload: 1024 });
server.on('upgrade', (req, socket, head) => {
  const m = /^\/live\/([^/?]+)\/(sub|main|best)\/direct(\?late)?$/.exec(req.url); if (!m) return;
  let from = ''; try { from = new URL(req.headers.origin).host; } catch (e) { /* none */ }
  if (from !== req.headers.host) return socket.destroy();
  let id; try { id = decodeURIComponent(m[1]); } catch (e) { return socket.destroy(); }
  liveSockets.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', () => {});
    live.serveDirect(id, m[2], req, require('./core/direct').socketOut(ws, !!m[3])).catch((e) => { try { ws.send(JSON.stringify({ error: e.message })); ws.close(); } catch (x) { /* gone */ } });
  });
});
try { require('./core/novalive').attach(server, assistant, voice, () => broadcast('assistant', assistant.publicSettings())); } catch (e) { console.error('Live voice not available:', e.message); }

server.listen(PORT, HOST, async () => {
  const ip = await net.localIp().catch(() => null);
  console.log('Wall Tablet Hub ' + VERSION + ' running.');
  console.log('  On this tablet:   http://localhost:' + PUBLIC_PORT);
  if (ip) console.log('  From your phone:  http://' + ip + ':' + PUBLIC_PORT);
  if (BOOT_CHECK) return; // update check: only prove that it starts and answers; never touch devices, accounts or the network
  if (!Object.keys(store.load().devices || {}).length) setTimeout(runScan, 1500); // only the very first start needs a look around; later starts keep the devices already found
  // Once: look for the Google speaker, which nothing has found yet (the hub doesn't look around by itself).
  else if (!store.load().settings.castLookV1) setTimeout(() => { store.load().settings.castLookV1 = 1; store.save(); runScan(); }, 90000);
  media.start();
  // "Hey Nova" needs its speech model on the tablet: fetch it by itself if it isn't there yet.
  try { if (!voice.modelInfo().ready) setTimeout(() => voice.downloadModel(), 5000); } catch (e) { /* not fatal */ }
  scheduleScans();
  automation.start();
  reminders.start();
  timers.start(); // checks every second for finished timers (this line was lost once, so no timer ever rang)
  setTimeout(() => registry.fx.restore(), 8000);
  weather.start();
  rainWatch.start();
  rainCast.start();
  lightning.start();
  photos.start();
  setTimeout(() => { for (const id of Object.keys(icons.SITES)) icons.icon(id).catch(() => {}); }, 20000); // fetch the drawer icons once, ready for when they're needed
  google.start();
  setInterval(() => { if (!scanState.running) registry.refreshAll(); }, POLL_MS);
  // A Nanoleaf that starts to play something by itself says so at once.
  setInterval(() => { for (const d of registry.list()) { const x = registry.adapters[d.adapter]; if (x && x.listen && !d.hidden) x.listen(d, () => registry.refresh(d, true).catch(() => {})); } }, 10000).unref();
  // Someone new on the Wi-Fi has a card within seconds, not at the next full look (adapters/eero.js, glance). After an error a short rest, and a longer one when it keeps failing.
  let glanceAt = 0, glanceBad = 0;
  if (GLANCE_MS) setInterval(async () => {
    const d = registry.get('eero-account'); if (!d || Date.now() < glanceAt || (registry.offBrands && registry.offBrands.has('eero'))) return;
    glanceAt = Infinity;
    try { if (await registry.adapters.eero.glance(d)) await registry.refresh(d, true); glanceAt = glanceBad = 0; } catch (e) { glanceAt = Date.now() + Math.min(60000, 15000 * ++glanceBad); }
  }, GLANCE_MS).unref();
  // Music starting or being paused at the speaker itself shows on the home page within seconds, while a screen is looking.
  let looking = false;
  setInterval(async () => {
    if (looking || scanState.running || !clients.size) return;
    looking = true;
    try {
      const list = registry.list().filter((d) => { const s = d.state || {}; return /^(chromecast|sonos|lgtv)$/.test(d.adapter) && d.online !== false && !d.needs && (d.kind !== 'tv' || s.on || s.playing || s.paused); });
      await Promise.all([0, 1, 2].map(async () => { while (list.length) await registry.refresh(list.shift()).catch(() => {}); })); // one that doesn't answer mustn't hold up the rest
    } finally { looking = false; }
  }, 8000).unref();
  // A speaker that plays is asked more often, so its card goes right after the music stops.
  setInterval(() => {
    if (scanState.running || !clients.size) return;
    for (const d of registry.list()) if (/^(chromecast|sonos)$/.test(d.adapter) && d.kind === 'speaker' && d.online !== false && !d.needs && (d.state || {}).playing) registry.refresh(d).catch(() => {});
  }, 3000).unref();
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { try { live.close(); store.flush(); } catch (e) {} process.exit(0); });
}

module.exports = { server, registry, runScan, automation, assistant, voice, weather, photos, google, live };
