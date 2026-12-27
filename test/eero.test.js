'use strict';
// eero is read again every so often, and one read takes seconds. What is switched meanwhile, here or in the eero app, must win from what that read still says.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_EERO_GONE_MS = '1'; process.env.HUB_EERO_SLOW_MS = '20'; process.env.HUB_EERO_LEFT_MS = '0'; process.env.HUB_EERO_LAG_MS = '0'; process.env.HUB_EERO_OPEN_UNTIL = String(Date.now() + 3600000);
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-eero-')); process.env.HUB_EERO_SAME = [3, 8].map((n) => require('crypto').createHash('sha256').update('hub ' + (n > 3 ? '00' : 'aa') + ':00:00:00:00:0' + n).digest('hex').slice(0, 8)).join('-');
process.env.HUB_EERO_ME = '0'; process.env.HUB_EERO_OFF_AT = String(Date.now() + 86400000); process.env.HUB_EERO_ITS = ''; process.env.HUB_EERO_KID = require('crypto').createHash('sha256').update('hub mias').digest('hex').slice(0, 8); process.env.HUB_EERO_NINTENDO = String(Date.now() + 3600000);
const net = require('../core/net'), store = require('../core/store'), mdns = require('../discovery/mdns');
const N = '/2.2/networks/7', mac = (n) => (n > 3 ? '00' : 'aa') + ':00:00:00:00:0' + n, wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A small eero in memory. hold: a promise the answers to reads wait for, after the answer was made up (so it is old by then).
const cloud = { black: [], paused: {}, profile: { url: N + '/profiles/1', name: 'Kids', paused: false, devices: [1, 2].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })) }, hold: null, reads: 0 };
net.request = async (method, url, opts) => {
  const p = url.replace(/^https?:\/\/[^/]+/, ''), out = (data) => ({ status: 200, body: JSON.stringify({ meta: {}, data }) });
  const devs = [1, 2, 3].filter((n) => !cloud.black.includes(mac(n)) && !(cloud.away && n < 3) && !(cloud.left || []).includes(n)).map((n) => ({ url: N + '/devices/' + n, mac: mac(n), hostname: cloud.kid || 'Kid-' + n, last_active: (cloud.seen || {})[n], nickname: (cloud.nick || {})[n], connected: !(cloud.gone || []).includes(n), ip: '10.9.9.' + n, paused: !!cloud.paused[n], blacklisted: !!(cloud.mark || {})[n] }));
  if (cloud.ps5) devs.push(...[4, 5].filter((n) => !cloud.black.includes(mac(n))).map((n) => ({ url: N + '/devices/' + n, mac: mac(n), hostname: 'PS5-84C8A2', manufacturer: n === 4 ? 'Sony' : 'Hon Hai', connected: n === 4, paused: !!cloud.paused[n] })));
  for (const x of cloud.extra || []) devs.push(Object.assign({ url: N + '/devices/' + x.n, mac: mac(x.n), connected: true, paused: !!cloud.paused[x.n] }, x));
  if (method === 'PUT' && cloud.trip > 0 && opts.body.paused) { cloud.trip--; return { status: 500, body: '{"meta":{}}' }; }
  if (method === 'PUT' && cloud.refuse && 'paused' in opts.body) return cloud.refuse === 'says ok' ? out({}) : { status: 500, body: '{"meta":{}}' };
  if (method === 'GET' && cloud.extra && /\/devices\/00:/.test(p)) return out({ paused: !!cloud.paused[p.slice(-1)] });
  const url1 = /^\/2\.2\/networks\/7\/blacklist\/odd-(.+)$/.exec(p);
  let r = out({});
  if (p === '/2.2/account') r = out({ networks: { data: [{ url: N }] } });
  else if (p === N) r = out({ name: 'Home' });
  else if (p === N + '/devices') { cloud.reads++; r = out(devs); }
  else if (p === N + '/profiles') r = out([cloud.profile]);
  else if (p === N + '/blacklist' && method === 'GET') r = out(cloud.black.map((m) => ({ mac: m, url: cloud.odd ? N + '/blacklist/odd-' + m : undefined })));
  else if (p === N + '/blacklist') (cloud.late || cloud.black).push(new URLSearchParams(opts.body).get('mac'));
  else if (method === 'DELETE' && url1) cloud.black = cloud.black.filter((m) => m !== url1[1]);
  else if (method === 'DELETE' && cloud.odd) r = out({});
  else if (method === 'DELETE' && p.startsWith(N + '/blacklist/')) cloud.black = cloud.black.filter((m) => m !== p.split('/').pop());
  else if (method === 'PUT' && p === cloud.profile.url) { if ('paused' in opts.body) cloud.profile.paused = opts.body.paused; if (opts.body.devices) cloud.profile.devices = opts.body.devices.map((d) => ({ url: d.url, mac: mac(d.url.slice(-1)) })); }
  else if (method === 'PUT') { const n = p.slice(-1); if ('paused' in opts.body) cloud.paused[n] = opts.body.paused; if (opts.body.paused === false && cloud.let) cloud.let.push(n); if (opts.body.nickname && !cloud.busy) (cloud.nick = cloud.nick || {})[n] = opts.body.nickname; }
  else if (method === 'GET' && /\/devices\/aa:/.test(p)) r = out({ nickname: (cloud.nick || {})[p.slice(-1)] });
  if (method === 'GET' && p === N + '/blacklist' && cloud.hold) await cloud.hold; // the last thing it reads
  return r;
};
mdns.whoAt = async (ip) => { cloud.asked = (cloud.asked || 0) + 1; return ip in (cloud.says || {}) ? cloud.says[ip] : null; };
mdns.ownAt = async (ip) => (cloud.own || {})[ip] || null; // the address a phone made up for itself
mdns.stillAt = async (ip) => (ip in (cloud.at || {}) ? cloud.at[ip] : null); // true, 'asleep', false: nobody there, or null: can't tell
const eero = require('../adapters/eero'), { Registry } = require('../core/registry');
const e = store.load().eero = { token: 't', groups: [{ id: 'p1', name: 'Kids', macs: [mac(1), mac(2)], profileUrl: cloud.profile.url }], sync: true, sameOnce: true, nintendoOnce: true };
const reg = new Registry({ eero });
reg.upsert({ id: 'eero-account', adapter: 'eero', kind: 'bridge', name: 'eero', caps: [], config: {}, state: {} });
const bridge = () => reg.get('eero-account'), kids = () => reg.get('eerogroup-p1');
const look = () => reg.refresh(bridge(), true);
const shown = () => [kids().state.on, bridge().state.clients.filter((c) => c.paused || c.blockedOther).length, cloud.black.length, cloud.profile.paused];
// Starts a read whose answers are held up until let go.
function slowRead() { let go; const h = new Promise((r) => { go = r; }); cloud.hold = h; const done = look(); return { free: () => { cloud.hold = null; }, go: () => { go(); return done; } }; }

for (const sync of [true, false]) test('switched while eero is being read: the switch counts' + (sync ? '' : ' (groups of the hub alone)'), async () => {
  e.sync = sync; const g = e.groups[0]; if (sync) g.profileUrl = cloud.profile.url; else { delete g.profileUrl; delete g.paused; }
  await look(); assert.deepStrictEqual(shown(), [true, 0, 0, false]);
  // Blocking during a read that still says "not blocked".
  let r = slowRead(); await wait(30); r.free();
  let act = reg.action(kids().id, 'power', false); await wait(400); await r.go(); await act; await look();
  assert.deepStrictEqual(shown(), [false, 2, 2, sync]);
  // Unblocking during a read that still says "blocked": eero lets them go, and so does the hub.
  r = slowRead(); await wait(30); r.free();
  act = reg.action(kids().id, 'power', true); await wait(400); await r.go(); await act;
  assert.deepStrictEqual(shown(), [true, 0, 0, false], 'at once, not at the next look');
});

for (const sync of [true, false]) test('taken off the block list in the eero app: put back once, as eero may have lost it; taken off again within the hour, the hub follows and doesn\'t block again' + (sync ? '' : ' (groups of the hub alone)'), async () => {
  e.sync = sync; const g = e.groups[0]; if (sync) g.profileUrl = cloud.profile.url; else { delete g.profileUrl; delete g.paused; }
  await look(); await reg.action(kids().id, 'power', false); assert.deepStrictEqual(shown(), [false, 2, 2, sync]);
  // eero saying nothing is blocked, without having the devices back either, is no sign of that.
  const was = cloud.black; cloud.black = []; cloud.away = true; for (let i = 0; i < 3; i++) { await look(); await wait(5); } cloud.away = false;
  assert.strictEqual(kids().state.on, false, 'still blocked');
  cloud.black = was; await look();
  const off = async (...l) => { cloud.black = l; await look(); await wait(5); await look(); await look(); };
  await off(mac(2)); assert.deepStrictEqual([kids().state.on, cloud.black.slice().sort()], [false, [mac(1), mac(2)]], 'blocked is blocked: it may be eero that lost it');
  const now = Date.now; Date.now = () => now() + 2 * 3600000; try { await off(mac(2)); assert.deepStrictEqual(cloud.black.slice().sort(), [mac(1), mac(2)], 'hours later: lost again'); } finally { Date.now = now; } e.bl[mac(1)].twice = Date.now();
  await off(mac(2)); assert.deepStrictEqual([kids().state.on, cloud.black], [!sync, [mac(2)]], 'one let in, twice: it isn\'t blocked again (a Profile stays paused until everyone is)');
  await off(); assert.deepStrictEqual(cloud.black, [mac(2)]); await off();
  assert.deepStrictEqual([shown(), Object.values(cloud.paused).some(Boolean)], [[true, 0, 0, false], false], 'everyone let in: the group is unblocked');
  await reg.action(kids().id, 'power', false); assert.deepStrictEqual(shown(), [false, 2, 2, sync], 'and can be blocked again'); await reg.action(kids().id, 'power', true);
  assert.deepStrictEqual(shown(), [true, 0, 0, false]);
});

for (const sync of [true, false]) test('unblocking a group lets everyone in it back, whoever blocked them' + (sync ? '' : ' (groups of the hub alone)'), async () => {
  e.sync = sync; const g = e.groups[0]; if (sync) g.profileUrl = cloud.profile.url; else { delete g.profileUrl; delete g.paused; }
  // One was on eero's list already (or eero was late to say so, and the hub forgot it): it stayed blocked for good.
  cloud.black = [mac(1)]; cloud.paused[1] = true; await look(); await reg.action(kids().id, 'power', false); assert.strictEqual(cloud.black.length, 2);
  await reg.action(kids().id, 'power', true); await look();
  assert.deepStrictEqual([shown(), Object.values(cloud.paused).some(Boolean)], [[true, 0, 0, false], false], 'on the Wi-Fi and with internet');
});

for (const sync of [true, false]) test('once after this update every group starts unblocked; not again later' + (sync ? '' : ' (groups of the hub alone)'), async () => {
  e.sync = sync; const g = e.groups[0]; if (sync) g.profileUrl = cloud.profile.url; else { delete g.profileUrl; delete g.paused; }
  await look(); await reg.action(kids().id, 'power', false); cloud.black.push(mac(3)); await look(); assert.strictEqual(cloud.black.length, 3);
  delete e.openUp2; await look();
  assert.deepStrictEqual([kids().state.on, cloud.black, cloud.profile.paused, Object.values(cloud.paused).some(Boolean)], [true, [mac(3)], false, false], 'only those in a group');
  cloud.black = []; await reg.action(kids().id, 'power', false); await look(); await look(); assert.deepStrictEqual(shown(), [false, 2, 2, sync], 'blocked afterwards: that stays');
  await reg.action(kids().id, 'power', true);
});

test('a pause of its own that the hub doesn\'t know of is lifted with the group; one that is away gets it back when it returns', async () => {
  e.sync = true; const g = e.groups[0]; g.profileUrl = cloud.profile.url;
  await look(); await reg.action(kids().id, 'power', false);
  for (const c of bridge().state.clients) c.paused = false; cloud.paused[1] = cloud.paused[2] = true; // the hub's own list is wrong
  await reg.action(kids().id, 'power', true); assert.deepStrictEqual([cloud.paused[1], cloud.paused[2]], [false, false]);
  cloud.paused[1] = true; g.each = [mac(1)]; cloud.away = true; await look(); cloud.away = false; await look();
  assert.strictEqual(cloud.paused[1], false);
});

for (const sync of [true, false]) test('eero\'s own device list still says "blocked" after an unblock: its block list counts, and the pause is lifted' + (sync ? '' : ' (groups of the hub alone)'), async () => {
  e.sync = sync; const g = e.groups[0]; if (sync) g.profileUrl = cloud.profile.url; else { delete g.profileUrl; delete g.paused; }
  await look(); await reg.action(kids().id, 'power', false); cloud.mark = { 1: true, 2: true }; cloud.paused[1] = cloud.paused[2] = true;
  cloud.odd = true; // and it wants its own address for letting someone back
  await reg.action(kids().id, 'power', true); await look();
  assert.deepStrictEqual([shown(), Object.values(cloud.paused).some(Boolean)], [[true, 0, 0, false], false]);
  // One phone by itself, too.
  await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: true }); cloud.mark[3] = true; cloud.paused[3] = true;
  await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: false }); assert.deepStrictEqual([cloud.black, cloud.paused[3], shown()[1]], [[], false, 0]);
  cloud.mark = null; cloud.odd = false;
});

test('a step that eero refuses doesn\'t stop the rest: names changed in the eero app still arrive, and it says what went wrong', async () => {
  e.sync = true; e.groups[0].profileUrl = cloud.profile.url; await look();
  const real = net.request, quiet = console.error; console.error = () => {};
  net.request = async (method, url, opts) => { if (method !== 'GET') throw new Error('eero is down'); const r = await real(method, url, opts); return /\/devices$/.test(url) ? Object.assign({}, r, { body: r.body.replace('Kid-1', 'New name') }) : r; };
  cloud.profile.paused = true; await look(); // paused in the eero app: every device in it should be paused too, and that fails
  assert.ok(bridge().state.clients.some((c) => c.name === 'New name')); assert.strictEqual(bridge().online, true);
  net.request = real; console.error = quiet; cloud.profile.paused = false; await look(); await look(); assert.deepStrictEqual(shown(), [true, 0, 0, false]); assert.strictEqual(bridge().state.trouble, null);
});

test('blocked with the group, but eero says so only later: still let back with the group', async () => {
  e.sync = true; const g = e.groups[0]; g.profileUrl = cloud.profile.url; await look();
  cloud.late = []; await reg.action(kids().id, 'power', false); cloud.black = cloud.late; cloud.late = null; cloud.profile.devices = []; // on the list after all, and out of the Profile
  await look(); assert.strictEqual(cloud.black.length, 2); assert.deepStrictEqual(g.macs.slice().sort(), [mac(1), mac(2)], 'still in the group here');
  await reg.action(kids().id, 'power', true); await look(); assert.deepStrictEqual([cloud.black, shown()[1]], [[], 0]);
});
test('the list of blocked devices: let back into a group, or all of them', async () => {
  e.sync = true; const g = e.groups[0]; g.profileUrl = cloud.profile.url; cloud.profile.devices = [{ url: N + '/devices/2', mac: mac(2) }];
  cloud.black = [mac(1), mac(3)]; cloud.paused[1] = true; e.bl = {}; await look(); assert.strictEqual(shown()[1], 2);
  await reg.action('eero-account', 'letIn', { items: [{ mac: mac(1), groupId: 'p1' }] }); await look();
  assert.deepStrictEqual([cloud.black, cloud.paused[1], g.macs.slice().sort()], [[mac(3)], false, [mac(1), mac(2)]]);
  await reg.action('eero-account', 'letIn', { items: [{ mac: mac(3), groupId: null }] }); await look(); assert.deepStrictEqual([cloud.black, shown()[1], g.macs.includes(mac(3))], [[], 0, false]);
});

test('names: the same here and in the eero app, whichever one changes it, also for a blocked device', async () => {
  const name = (n) => bridge().state.clients.find((c) => c.mac === mac(n)).name;
  await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'From the hub' }); await look(); assert.deepStrictEqual([cloud.nick[3], name(3)], ['From the hub', 'From the hub']);
  cloud.nick[3] = 'From the app'; await look(); assert.strictEqual(name(3), 'From the app');
  cloud.black = [mac(3)]; cloud.nick[3] = 'Changed, then blocked'; await look(); assert.strictEqual(name(3), 'Changed, then blocked');
  assert.deepStrictEqual([1, 3].map((n) => bridge().state.clients.find((c) => c.mac === mac(n)).listed), [false, true], 'on the block list, so not on the normal list');
  await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'Hub, while blocked' }); await look(); assert.deepStrictEqual([cloud.nick[3], name(3)], ['Hub, while blocked', 'Hub, while blocked']);
  cloud.black = []; await look();
  // eero was busy when it was renamed here: the name is offered again.
  cloud.busy = true; await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'Second try' }); await look(); assert.deepStrictEqual([cloud.nick[3], name(3)], ['Hub, while blocked', 'Second try']);
  cloud.busy = false; const now = Date.now; Date.now = () => now() + 11 * 60000; try { await look(); } finally { Date.now = now; } assert.strictEqual(cloud.nick[3], 'Second try');
});

for (const sync of [false, true]) test('one PS5 with a cable and a Wi-Fi address is one row, and blocked on both' + (sync ? ' (groups as in the eero app)' : ''), async () => {
  e.sync = sync; const g = e.groups[0]; if (sync) g.profileUrl = cloud.profile.url; else delete g.profileUrl;
  cloud.ps5 = true; const rows = () => bridge().state.clients.filter((c) => /^PS5/.test(c.name)); await look();
  if (e.guard) { e.guard.held = {}; await look(); }
  assert.deepStrictEqual(rows().map((c) => [c.mac, c.connected, c.others]), [[mac(4), true, [mac(5)]]]);
  // In the group with its Wi-Fi address only, from before: then with its cable too.
  if (!sync) { g.macs.push(mac(5)); await look(); await look(); assert.deepStrictEqual([rows().length, g.macs.includes(mac(4))], [1, true]); }
  await reg.action('eero-account', 'moveClient', { mac: mac(4), groupId: 'p1' }); await look(); assert.ok(g.macs.includes(mac(4)) && g.macs.includes(mac(5))); assert.strictEqual(rows().length, 1);
  await reg.action('eero-account', 'moveClient', { mac: mac(4), groupId: null }); await look(); assert.ok(!g.macs.includes(mac(4)) && !g.macs.includes(mac(5)));
  await reg.action('eero-account', 'pauseClient', { mac: mac(4), paused: true }); await look(); assert.deepStrictEqual([cloud.black.slice().sort(), rows().length, rows()[0].listed], [[mac(4), mac(5)], 1, true]);
  await reg.action('eero-account', 'letIn', { items: [{ mac: rows()[0].mac, groupId: null }] }); await look(); assert.deepStrictEqual([cloud.black, rows().length], [[], 1]);
  cloud.ps5 = false; await look();
});

test('a Samsung screen that eero only calls "samsung" says itself what it is; also shown when it is off', async () => {
  const real = net.request, json = net.getJson, asks = [];
  net.request = async (method, url, opts) => { const r = await real(method, url, opts); if (!/\/devices$/.test(url)) return r; const b = JSON.parse(r.body); b.data.push({ url: N + '/devices/6', mac: '64:1c:b0:00:00:06', hostname: cloud.off ? 'localhost' : 'samsung', manufacturer: 'Samsung', connected: !cloud.off, ip: '192.168.4.137' }); return Object.assign({}, r, { body: JSON.stringify(b) }); };
  net.getJson = async (url) => { asks.push(url); return { device: { name: '[Monitor] Odyssey OLED G8', modelName: 'G80SD' } }; };
  const row = () => bridge().state.clients.find((c) => c.mac === '64:1c:b0:00:00:06');
  try {
    await look(); await wait(20); await look(); assert.deepStrictEqual([row().name, row().inEero, row().model, asks], ['Odyssey OLED G8', 'samsung', 'G80SD', ['http://192.168.4.137:8001/api/v2/']]);
    cloud.off = true; await look(); assert.deepStrictEqual([row().name, row().inEero], ['Odyssey OLED G8', 'localhost']);
  } finally { net.request = real; net.getJson = json; delete cloud.off; }
});

test('blocked in the eero app and unblocked here while it is out: shows as offline, not gone, and has internet when it is back', async () => {
  e.bl = {}; cloud.nick = { 3: 'Sams phone' }; await look(); const row = () => bridge().state.clients.find((c) => c.mac === mac(3));
  cloud.black = [mac(3)]; cloud.left = [3]; cloud.paused[3] = true; await look(); assert.strictEqual(row().listed, true); const name = row().name;
  await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: false }).catch(() => {}); await look();
  assert.deepStrictEqual([cloud.black, row() && row().name, row() && row().away, row() && row().listed], [[], name, true, false]);
  cloud.left = []; await look(); await look(); assert.deepStrictEqual([row().away, row().connected, cloud.paused[3]], [false, true, false]);
});

test('who came and went: a phone that leaves and comes back is in the list, a short drop-out is not', async () => {
  cloud.left = []; e.bl = {}; cloud.black = []; await look(); await look(); e.log = []; const log = () => bridge().state.log.map((x) => [x.mac, x.on, !!x.first]);
  cloud.left = [3]; await look(); cloud.left = []; await look(); assert.deepStrictEqual(log(), []);
  cloud.left = [3]; await look(); await look(); assert.deepStrictEqual(log(), [[mac(3), false, false]]);
  cloud.left = []; await look(); assert.deepStrictEqual(log(), [[mac(3), true, false], [mac(3), false, false]]); assert.strictEqual(bridge().state.log[0].name, 'Sams phone');
});

test('"Leo\'s phone just left": the phone that did gets the name, also when it is said before; two at once are asked about', async () => {
  const { Assistant } = require('../core/assistant'), a = Object.create(Assistant.prototype); a.registry = reg; a.automation = { list: () => ({ scenes: [], schedules: [] }) };
  const say = (name, happened, wifi_mac) => a._runTool('whose_phone', { name, happened, wifi_mac }), row = (n) => bridge().state.clients.find((c) => c.mac === mac(n));
  cloud.nick = {}; cloud.left = []; e.names = {}; e.namesWas = {}; e.types = { [mac(1)]: 'phone', [mac(2)]: 'phone', [mac(3)]: 'phone' }; await look(); await look(); e.log = [];
  cloud.left = [3]; await look(); await look();
  assert.match((await say('Leos Phone', 'left')).done, /was called "Kid-3" and is Leos Phone now/); assert.strictEqual(cloud.nick[3], 'Leos Phone'); assert.strictEqual(e.log[0].name, 'Leos Phone');
  assert.match((await say('Leos Phone', 'left')).done, /already/);
  assert.match((await say('Mums iPhone', 'leaving_soon')).done, /watching/); cloud.left = [2, 3]; await look(); assert.ok(e.whose); await look();
  assert.deepStrictEqual([cloud.nick[2], e.whose, bridge().state.whoseSaid.title], ['Mums iPhone', undefined, 'Mums iPhone']);
  const said = e.whoseSaid; for (const old of [{ at: Date.now() - 2 * 86400000 }, { quiet: true }]) { e.whoseSaid = Object.assign({}, said, old); await look(); assert.strictEqual(bridge().state.whoseSaid, null, 'an old one is no news, also when the hub has just started'); } e.whoseSaid = said;
  cloud.nick = {}; e.names = {}; cloud.left = []; await look(); e.names = {}; await look();
  const r = await say('Mias Phone', 'arrived'); assert.strictEqual(r.phones.length, 2); assert.strictEqual(cloud.nick[2], undefined);
  await say('Mias Phone', 'arrived', mac(2)); assert.strictEqual(cloud.nick[2], 'Mias Phone'); await look(); assert.strictEqual(row(2).name, 'Mias Phone');
});

for (const sync of [false, true]) test('a phone with a new address: name, group and room come along, and an old address is known again by itself' + (sync ? ' (same groups as eero)' : ''), async () => {
  cloud.black = []; cloud.left = []; cloud.off = false; cloud.paused = {}; cloud.profile.paused = false; cloud.profile.devices = [1].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) }));
  Object.assign(e, { sync, names: {}, namesWas: {}, moved: {}, bl: {}, log: [], rooms: { [mac(1)]: 'Study' }, types: { [mac(1)]: 'phone', [mac(3)]: 'phone' }, always: {}, groups: [Object.assign({ id: 'p1', name: 'Kids', macs: [mac(1)] }, sync ? { profileUrl: cloud.profile.url } : {})] });
  if (e.guard) e.guard.held = {}; cloud.nick = { 1: 'Leos Phone' }; cloud.gone = [1]; await look();
  const row = (n) => bridge().state.clients.find((c) => c.mac === mac(n)), settle = async () => { for (let i = 0; i < 40 && !(cloud.nick[1] === 'Leos Phone'); i++) await wait(100); await look(); };
  assert.strictEqual(row(1).connected, false);
  if (sync) await reg.action('eero-account', 'samePhone', { mac: mac(3), was: mac(1) }); else await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'Leo\'s phone' }); // named the same: that is enough
  await look(); assert.deepStrictEqual([row(3).name, row(3).room, e.groups[0].macs.includes(mac(3)), row(1), cloud.nick], ['Leos Phone', 'Study', true, undefined, { 1: 'Leos Phone (old address)', 3: 'Leos Phone' }]);
  assert.strictEqual(cloud.profile.devices.length, sync ? 2 : 1); assert.deepStrictEqual(e.moved, { [mac(1)]: mac(3) });
  cloud.gone = []; await look(); await wait(100); assert.deepStrictEqual(e.moved, { [mac(1)]: mac(3) }, 'both here at once: left alone');
  cloud.gone = [3]; await look(); await settle(); assert.deepStrictEqual([e.moved, row(1).name, row(3), row(1).room], [{ [mac(3)]: mac(1) }, 'Leos Phone', undefined, 'Study']);
  cloud.gone = [];
});

test('a phone without a name of its own that swaps its address at home: nobody is asked, it goes along with the one that left just then, and it stays in its blocked group', async () => {
  Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, types: { [mac(1)]: 'phone', [mac(2)]: 'computer', [mac(3)]: 'phone' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
  const row = () => { const c = bridge().state.clients.find((x) => x.mac === mac(3)); return [c.name, c.isNew, !!(c.paused || c.blockedOther || c.listed), e.groups[0].macs.includes(mac(3))]; };
  const fresh = () => { cloud.paused[3] = true; delete e.guard.known[mac(3)]; e.guard.held = { [mac(3)]: Date.now() - 11 * 60000 }; e.guard.then = { [mac(3)]: [] }; };
  cloud.gone = []; cloud.black = []; cloud.nick = { 1: 'Mias Phone' }; cloud.paused = {}; cloud.kid = 'iPhone'; await look();
  cloud.gone = [1]; cloud.seen = { 1: new Date(Date.now() - 12 * 60000).toISOString() }; fresh(); await look(); await wait(200); await look();
  assert.deepStrictEqual([row(), bridge().state.clients.find((c) => c.mac === mac(3)).with], [['iPhone', false, false, false], ['Mias Phone']], 'a visitor can turn up just as somebody leaves: it isn\'t called that yet, but it is on and off together with that one');
  await reg.action('eerogroup-p1', 'power', false); await look(); assert.deepStrictEqual(row(), ['iPhone', false, true, false]); await reg.action('eerogroup-p1', 'power', true); await look(); assert.deepStrictEqual([row(), cloud.black], [['iPhone', false, false, false], []]);
  // Said by hand while the group is blocked: never let on in between.
  Object.assign(e, { names: {}, moved: {}, bl: {}, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] }); cloud.black = []; cloud.nick = { 1: 'Mias Phone' }; cloud.seen = {}; await look();
  await reg.action('eerogroup-p1', 'power', false); fresh(); await look(); cloud.let = []; await reg.action('eero-account', 'samePhone', { mac: mac(3), was: mac(1) }); await look();
  assert.deepStrictEqual([row(), cloud.let.includes('3')], [['Mias Phone', false, true, true], false]);
  // One phone blocked on its own: still blocked at its new address.
  Object.assign(e, { names: {}, moved: {}, bl: {}, groups: [{ id: 'p1', name: 'Kids', macs: [] }] }); cloud.black = []; cloud.nick = { 1: 'Mias Phone' }; cloud.gone = []; cloud.paused = {}; await look();
  await reg.action('eero-account', 'pauseClient', { mac: mac(1), paused: true }); cloud.gone = [1]; fresh(); await look(); cloud.let = [];
  await reg.action('eero-account', 'samePhone', { mac: mac(3), was: mac(1) }); await look(); assert.deepStrictEqual([row(), cloud.let.includes('3')], [['Mias Phone', false, true, false], false]);
});

test('one phone, one tile: doubles of the same name go, the group stays right, and unblocking it also frees its old address', async () => {
  Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, types: { [mac(1)]: 'phone', [mac(2)]: 'phone', [mac(3)]: 'phone' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
  e.guard.held = {}; for (const n of [1, 2, 3]) e.guard.known[mac(n)] = 1;
  cloud.black = []; cloud.paused = {}; cloud.let = null; cloud.kid = 'iPhone'; cloud.gone = [1, 2]; cloud.seen = {}; cloud.nick = { 1: 'Mias Phone', 2: 'Mia\'s phone', 3: 'Mias phone' };
  const tiles = () => bridge().state.clients.filter((c) => /^mia/i.test(c.name)).map((c) => c.mac);
  await look(); for (let i = 0; i < 60 && !(e.moved[mac(1)] && e.groups[0].macs.includes(mac(3))); i++) await wait(100); await look();
  assert.deepStrictEqual([tiles(), kids().state.total, e.moved], [[mac(3)], 1, { [mac(1)]: mac(3), [mac(2)]: mac(3) }]);
  await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: true }); await look(); assert.deepStrictEqual([cloud.black.slice().sort(), tiles().length], [[mac(1), mac(2), mac(3)], 1]);
  await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: false }); await look(); assert.deepStrictEqual([cloud.black, tiles()], [[], [mac(3)]]);
});

test('cleared phones are off the list for good, and one that comes back is new: blocked, and asked about', async () => {
  const sec = require('../core/security'), os0 = os.networkInterfaces, had = sec.hasPin; sec.hasPin = () => true; os.networkInterfaces = () => ({ wlan0: [{ address: '10.9.9.1' }] }); // the hub is number 1
  const rows = () => bridge().state.clients.map((c) => [c.mac, c.name, !!c.isNew]), clear = (...n) => reg.action('eero-account', 'clearClients', { macs: n.map(mac) });
  try {
    Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, log: [], cleared: {}, afresh: true, types: { [mac(1)]: 'phone', [mac(2)]: 'phone', [mac(3)]: 'phone' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
    e.guard.on = true; e.guard.held = {}; for (const n of [1, 2, 3]) e.guard.known[mac(n)] = 1;
    cloud.black = []; cloud.paused = {}; cloud.let = null; cloud.kid = null; cloud.seen = {}; cloud.nick = {}; cloud.gone = [2, 3]; await look(); assert.strictEqual(rows().length, 3);
    cloud.gone = [1, 2, 3]; await look(); await assert.rejects(clear(1), /Nothing was cleared/, 'in a group: stays'); cloud.gone = [2]; await look(); await assert.rejects(clear(3), /Nothing was cleared/, 'here: stays');
    cloud.gone = [2, 3]; await look(); await clear(1, 2, 3); assert.deepStrictEqual(rows(), [[mac(1), 'Kid-1', false]], 'at once'); await look(); await look(); assert.deepStrictEqual([rows().length, cloud.paused], [1, {}], 'and it stays that way, with nothing asked');
    // Number 3 is back.
    cloud.gone = [2]; await look(); assert.deepStrictEqual([rows().find((r) => r[0] === mac(3)), cloud.paused[3], (e.cleared || {})[mac(3)], !!e.cleared[mac(2)]], [[mac(3), 'Kid-3', true], true, undefined, true]);
    await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: false }); await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'Mums iPhone' }); await look();
    assert.deepStrictEqual([rows().find((r) => r[0] === mac(3)), cloud.paused[3]], [[mac(3), 'Mums iPhone', false], false]);
    cloud.gone = [2, 3]; await look(); cloud.gone = [2]; await look(); assert.deepStrictEqual(rows().find((r) => r[0] === mac(3)), [mac(3), 'Mums iPhone', false], 'the next visit: named and let in');
  } finally { sec.hasPin = had; os.networkInterfaces = os0; cloud.gone = []; }
});

test('really new, or a phone of the house at another address: worked out from what it calls itself and who is here', () => {
  const { clueFor, itIs, ownName } = eero._test, at = Date.now(), gs = [{ id: 'k', macs: ['da:1'] }];
  assert.deepStrictEqual(["Mia's iPhone", 'Mias-iPhone', 'Mias Phone', 'iPhone-4', 'iPhone', 'iPhone 13 Pro Max'].map(ownName), ['mia', 'mia', 'mia', '', '', '']);
  const p = (o) => Object.assign({ type: 'phone', private: true, connected: false, nickname: 'x' }, o), mia = p({ mac: 'da:1', name: 'Mias Phone', host: 'iphone' }), leo = p({ mac: 'da:2', name: 'Leos Phone', host: 'iPhone-4' });
  const oppo = p({ mac: 'da:3', name: 'Dads phone', host: 'OPPO-Find-N3' }), me = (host) => ({ mac: 'da:9', name: host, host, isNew: true, connected: true, private: true, type: 'phone' }), on = (c) => Object.assign({}, c, { connected: true });
  const who = (rows, host, apart, again, near) => (itIs(rows, me(host), apart || {}, again, near, gs) || {}).name;
  assert.strictEqual(who([mia, leo], 'iPhone-4'), undefined, 'a number says nothing: a visitor gets the one that is free because its owner is out'); assert.strictEqual(who([mia, leo], 'iPhone'), undefined, 'every visitor\'s iPhone is called that');
  assert.strictEqual(who([mia, leo], 'Leos-iPhone'), 'Leos Phone', 'days later, whoever else is away'); assert.strictEqual(who([oppo], 'OPPO-Find-N3'), undefined, 'a model: anyone can have one');
  assert.strictEqual(who([mia, leo], 'Sarahs-iPhone'), undefined); assert.strictEqual(who([mia], 'Mias-iPhone'), 'Mias Phone', 'by the name given here');
  assert.strictEqual(who([mia, leo], 'Leos-iPhone', { 'da:2': 1 }), undefined, 'both were here at once'); assert.strictEqual(who([mia, leo], 'Leos-iPhone', {}, 5), undefined, 'it was here before itself');
  assert.strictEqual(who([mia, leo, Object.assign({}, leo, { mac: 'da:4' })], 'Leos-iPhone'), undefined, 'two with that name');
  const clue = (rows, host, again, near, apart, set) => { const c = clueFor(rows, me(host), at, again, near, apart || {}, set); return [c.text, c.could]; }, one = { mac: 'da:2', name: 'Leos Phone', one: true };
  assert.deepStrictEqual(clue([on(mia), on(leo), oppo], 'iphone', 0, null, { 'da:1': 1, 'da:2': 1 }), ['Someone new: your own phones are all here as well', []]);
  assert.deepStrictEqual(clue([on(mia), leo], 'iphone', 0, null, { 'da:1': 1 }), ['Someone new, or one of your phones with a new address', []], 'nothing points at one: no button for one');
  assert.deepStrictEqual(clue([mia, leo], 'iphone', 0, ['Mias Phone']), ['Someone new, or Mias Phone with a new address: that one dropped off just as this one came', ['da:1']]);
  assert.deepStrictEqual(clue([mia, leo], 'iphone', 0, ['Mias Phone', 'Leos Phone']), ['Someone new, or Mias Phone or Leos Phone with a new address: those dropped off just as this one came', ['da:1', 'da:2']]);
  assert.deepStrictEqual(clue([mia, leo], 'iPhone-4'), ['Someone new, or one of your phones with a new address', []]); assert.deepStrictEqual(clue([mia, leo], 'Leos-iPhone'), ['Probably Leos Phone with a new address: it calls itself "Leos-iPhone"', ['da:2']]);
  assert.deepStrictEqual(clue([mia, oppo], 'OPPO-Find-N3'), ['Someone new, or Dads phone with a new address: both call themselves "OPPO-Find-N3"', ['da:3']]); assert.deepStrictEqual(clue([mia, leo], 'Sarahs-iPhone'), ['Someone new: it calls itself "Sarahs-iPhone"', []]);
  assert.deepStrictEqual(clue([mia, on(leo)], 'iphone', 0, null, {}, one), ['Probably Leos Phone: a new iPhone changes its Wi-Fi address once, after it\'s set up', ['da:2']]);
  assert.deepStrictEqual(clue([mia, on(leo)], 'iphone', 0, null, {}, Object.assign({}, one, { one: false }))[0], 'Someone new, or Leos Phone: a new iPhone changes its Wi-Fi address once, after it\'s set up', 'two came at once');
  assert.match(clue([on(mia)], 'iphone', at - 86400000, null, { 'da:1': 1 })[0], /^It was here before, last .+ at .+\. A visitor, or one of your phones$/);
});

test('Leos phone comes home at a new address: it is Leos phone by itself, one tile, and put right if there are two after all', async () => {
  Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, log: [], cleared: {}, auto: {}, whoseSaid: null, types: { [mac(1)]: 'phone', [mac(2)]: 'computer', [mac(3)]: 'phone' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
  const rows = () => bridge().state.clients.filter((c) => c.mac !== mac(2)).map((c) => [c.mac, c.name, !!c.isNew, !!c.paused]), until = async (f) => { for (let i = 0; i < 80 && !f(); i++) await wait(100); await look(); };
  cloud.black = []; cloud.let = null; cloud.kid = 'Leos-iPhone'; cloud.nick = { 1: 'Leos Phone' }; cloud.paused = { 3: true }; cloud.gone = [1]; cloud.seen = { 1: new Date(Date.now() - 9 * 3600000).toISOString() };
  e.guard.known = { [mac(1)]: 1, [mac(2)]: 1 }; e.guard.held = { [mac(3)]: Date.now() - 3600000 }; e.guard.again = {}; e.guard.apart = {}; await look();
  await until(() => (e.auto || {})[mac(3)]); assert.deepStrictEqual([rows(), e.groups[0].macs.includes(mac(3)), e.whoseSaid, bridge().state.clients.find((c) => c.mac === mac(3)).auto], [[[mac(3), 'Leos Phone', false, false]], true, null, true], 'by its own name: without a word');
  // The real one turns up: for a moment nothing, and after some minutes together they are two.
  cloud.gone = []; await look(); assert.ok(e.auto[mac(3)].both); await wait(100); await look(); assert.ok(e.auto[mac(3)]);
  e.auto[mac(3)].both -= 13 * 60000; await look(); await until(() => !e.auto[mac(3)] && /two phones/.test(e.whoseSaid.text));
  assert.deepStrictEqual([rows().sort(), e.groups[0].macs, e.moved], [[[mac(1), 'Leos Phone', false, false], [mac(3), 'Leos-iPhone', true, true]], [mac(1)], {}]);
  await wait(100); await look(); assert.deepStrictEqual([e.auto, rows().length], [{}, 2], 'and not taken for it again');
});

// A house for the phone tests: 1 is a phone in the group Kids, 2 a computer, 3 a private address, 8 a real one of Apple's. The hub itself is number 1.
async function house(more, cloudy, run) {
  const os0 = os.networkInterfaces, sec = require('../core/security'), had = sec.hasPin; sec.hasPin = () => true; os.networkInterfaces = () => ({ wlan0: [{ address: '10.9.9.1' }] });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString(), apple = (o) => Object.assign({ n: 8, hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.8', connected: false, last_active: ago(1) }, o);
  const clean = () => { eero._test.forget(); Object.assign(e, { own: {}, sync: false, names: {}, namesWas: {}, moved: {}, movedAt: {}, bl: {}, log: [], cleared: {}, auto: {}, called: {}, lost: {}, said: {}, everOn: {}, onWifi: {}, borne: {}, whoseSaid: null, lastAs: {}, sameOnce: true, afresh: true, types: { [mac(1)]: 'phone', [mac(2)]: 'computer' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
    e.guard = { on: true, net: '7', cards: 2, apart2: true, known: { [mac(1)]: 1, [mac(2)]: 1, [mac(8)]: 1 }, held: {}, quiet: {}, again: {}, apart: {} };
    Object.assign(cloud, { black: [], let: null, kid: 'iphone', gone: [], left: [], paused: {}, nick: { 1: 'Mias Phone' }, seen: { 1: ago(0), 2: ago(0), 3: ago(0) }, extra: null, says: {}, at: {}, own: {} }); };
  const h = { ago, apple, row: (n) => bridge().state.clients.find((c) => c.mac === mac(n)), until: async (f) => { for (let i = 0; i < 30 && !f(); i++) { await wait(60); await look(); } await look(); },
    start: async (m, c) => { clean(); if (m) m(e.guard); if (c) c(cloud); await look(); }, kids: () => e.groups[0].macs.slice().sort() };
  try { await h.start(more, cloudy); await run(h); } finally { process.env.HUB_EERO_LAG_MS = '0'; clean(); sec.hasPin = had; os.networkInterfaces = os0; Object.assign(cloud, { nick: {}, kid: null, seen: {}, extra: null, says: {}, at: {}, own: {} }); e.guard.held = {}; }
}

test('a new iPhone has its real address while it is set up and a private one from then on: the same phone, and nothing is asked twice', async () => {
  const setUp = (o) => (c) => { c.left = [3]; c.says = { '10.9.9.1': 'Mias-iPhone' }; /* the one in the group is here itself */ c.extra = [{ n: 8, hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.8', connected: true, last_active: new Date().toISOString(), nickname: (o || {}).nickname }]; }, first = () => { e.everOn = { [mac(8)]: Date.now() - 20 * 60000 }; };
  const swap = async (h, still) => { cloud.left = []; if (!still) cloud.extra = [h.apple({ nickname: cloud.extra[0].nickname })]; await look(); const c = Object.assign({}, h.row(3)); await h.until(() => !(h.row(3) || {}).isNew || !h.row(8)); return c; };
  process.env.HUB_EERO_LAG_MS = '720000';
  await house((g) => { first(); e.groups[0].macs.push(mac(8)); }, setUp({ nickname: 'Berts Phone' }), async (h) => {
    const at = await swap(h); assert.deepStrictEqual([at.isNew, at.soon, h.row(3).name, h.row(3).isNew, h.row(8), h.kids().includes(mac(3)), kids().state.total, cloud.paused[3], e.whoseSaid], [true, true, 'Berts Phone', false, undefined, true, 2, false, null], 'named, and in a group');
    await look(); assert.deepStrictEqual([h.row(3).name, h.row(3).isNew], ['Berts Phone', false]);
    await h.start(first, setUp()); assert.deepStrictEqual([(await swap(h)).soon, h.row(3).isNew, h.row(3).name, h.row(8)], [true, false, 'iphone', undefined], 'allowed, but without a name');
    for (const quiet of [false, true]) {
      await h.start((g) => { first(); delete g.known[mac(8)]; g.held[mac(8)] = Date.now() - 20 * 60000; if (quiet) g.quiet[mac(8)] = 1; }, (c) => { setUp()(c); c.paused = { 8: true }; }); await swap(h);
      assert.deepStrictEqual([h.row(3).isNew, h.row(3).quiet, !!cloud.paused[3], !!h.row(8), bridge().state.clients.filter((c) => c.isNew && !c.quiet).length], [true, false, true, quiet, 1], quiet ? 'dismissed as it was set up: asked once more, or it would be without internet and without a card' : 'still waiting: one card');
    }
    // eero still shows it at the address from before, as it does for some minutes: no card yet, and no button for somebody else.
    await h.start(first, setUp({ nickname: 'Berts Phone' })); cloud.left = []; await look();
    assert.deepStrictEqual([h.row(3).isNew, h.row(3).soon, h.row(3).clue.could, !!cloud.paused[3]], [true, true, [mac(8)], true]);
    // Both answer, long after the new one came: two phones.
    e.guard.held[mac(3)] = Date.now() - 60000; cloud.says = { '10.9.9.3': 'iPhone', '10.9.9.8': 'Berts-iPhone' }; await wait(10); const now = Date.now; Date.now = () => now() + 26000; try { await look(); } finally { Date.now = now; }
    assert.deepStrictEqual([h.row(3).isNew, h.row(3).soon, h.row(3).clue.could], [true, false, []], 'two phones: asked');
  });
  const { wasSetUp } = eero._test, t = Date.now(), min = (n) => t + n * 60000, me = { mac: 'da:9', host: 'iphone', type: 'phone', private: true, connected: true }, was = { mac: '00:1', name: 'Berts Phone', type: 'phone', maker: 'Apple, Inc.', connected: false, lastSeen: new Date(min(-2)).toISOString() }, is = (c, first, m, apart) => (wasSetUp([m || me].concat(c), m || me, t, () => first, apart) || {}).mac;
  assert.deepStrictEqual([is([was], min(-60)), is([was], min(-60 * 24 * 4)), is([was], 0), is([was], min(1))], ['00:1', undefined, undefined, undefined], 'only one that is new itself');
  for (const o of [{ private: true }, { maker: 'Samsung' }, { type: 'computer' }, { lastSeen: new Date(min(-61)).toISOString() }, { lastSeen: new Date(min(16)).toISOString() }, { quiet: true }, { always: true }, { listed: true }]) assert.strictEqual(is([Object.assign({}, was, o)], min(-60)), undefined, JSON.stringify(o));
  const sure = (c, m) => (wasSetUp([m || me, Object.assign({}, was, c)], m || me, t, () => min(-90), {}) || {}).sure, gone = (n) => ({ lastSeen: new Date(min(n)).toISOString() });
  assert.deepStrictEqual([sure({}), sure(gone(-40)), sure(Object.assign({ host: 'iPhone-5' }, gone(-40)), Object.assign({}, me, { host: 'iphone-5' })), sure(Object.assign({ host: 'iPhone-5' }, gone(-2)), Object.assign({}, me, { host: 'iPhone-3' }))], [true, false, true, undefined], 'a good while in between: asked, unless it calls itself the same');
  assert.deepStrictEqual([is([was, Object.assign({}, was, { mac: '00:2' })], min(-60)), is([was], min(-60), Object.assign({}, me, { private: false })), is([was], min(-60), Object.assign({}, me, { host: 'Galaxy-S21' })), is([was], min(-60), me, { '00:1': 1 })], [undefined, undefined, undefined, undefined]);
});

test('a phone that only says "iphone" is asked what it is called: known again by that, and a visitor is not taken for a child of the house', async () => {
  process.env.HUB_EERO_LAG_MS = '720000';
  await house((g) => { e.groups[0].macs = [mac(1), mac(8)]; }, (c) => { c.left = [3]; c.extra = [{ n: 8, hostname: 'iPhone', device_type: 'phone', connected: false, nickname: 'Mias Phone', last_active: new Date(Date.now() - 9 * 3600000).toISOString() }]; c.nick = { 1: 'Dads phone' }; }, async (h) => {
    cloud.left = []; await look(); for (let i = 0; i < 6; i++) await wait(20); await look(); assert.deepStrictEqual([h.row(3).isNew, h.row(3).name, !!cloud.paused[3], h.row(3).clue.could], [true, 'iphone', true, []], 'a visitor: asked, and nobody\'s name on the button');
    await h.start(() => { e.groups[0].macs = [mac(1), mac(8)]; }, (c) => { c.left = [3]; c.nick = { 1: 'Dads phone' }; c.extra = [{ n: 8, hostname: 'iPhone', device_type: 'phone', connected: false, nickname: 'Mias Phone', last_active: new Date(Date.now() - 9 * 3600000).toISOString() }]; c.says = { '10.9.9.3': 'Mias-iPhone' }; });
    const now = Date.now; Date.now = () => now() + 60000; // asked again after a while
    try { cloud.left = []; await look(); assert.strictEqual(h.row(3).soon, true); await h.until(() => !(h.row(3) || {}).isNew); assert.deepStrictEqual([h.row(3).name, h.row(3).says, h.row(8), h.kids().includes(mac(3)), e.whoseSaid], ['Mias Phone', 'Mias-iPhone', undefined, true, null], 'it says so itself'); } finally { Date.now = now; }
    await h.start((g) => { g.known[mac(3)] = 1; e.said = { [mac(3)]: 'Annas-iPhone' }; }); assert.strictEqual(h.row(3).name, 'Annas iPhone', 'and that is what it is called here, until it gets a name');
  });
});

test('a phone makes up an address for itself, and is known by it at any Wi-Fi address: one tile, a block stays on it, and nothing is asked', async () => {
  process.env.HUB_EERO_LAG_MS = '720000'; const A = ['fe80::1c2b:3a4d:5e6f:7a8b'], B = ['fe80::9c2b:3a4d:5e6f:7a8b'], list = () => bridge().state.clients.filter((c) => c.mac !== mac(2)).map((c) => [c.mac, c.name, !!c.isNew, !!(c.paused || c.listed)]).sort();
  const away = (own) => (c) => { c.left = [3]; c.gone = [1]; c.seen[1] = new Date(Date.now() - 3 * 86400000).toISOString(); c.says = { '10.9.9.3': 'iPhone' }; c.own = { '10.9.9.3': own }; }; // 1 was here days ago, 3 is about to come, and both only say "iPhone"
  await house(() => { e.own = { [mac(1)]: A }; }, away(A), async (h) => {
    cloud.left = []; await look(); assert.strictEqual(h.row(3).soon, true, 'no card for it'); await h.until(() => !(h.row(3) || {}).isNew);
    assert.deepStrictEqual([list(), h.kids().includes(mac(3)), e.whoseSaid], [[[mac(3), 'Mias Phone', false, false]], true, null]);
    // Its group is blocked, or it alone is: blocked at its new address too.
    for (const one of [false, true]) {
      await h.start(() => { e.own = { [mac(1)]: A }; if (one) e.groups[0].macs = []; }, (c) => { c.left = [3]; }); if (one) await reg.action('eero-account', 'pauseClient', { mac: mac(1), paused: true }); else await reg.action(kids().id, 'power', false);
      away(A)(cloud); cloud.left = []; await h.until(() => h.row(3) && !h.row(3).isNew); await look(); assert.deepStrictEqual(list().filter((r) => r[0] === mac(3)), [[mac(3), 'Mias Phone', false, true]], one ? 'blocked by itself' : 'its group is blocked'); assert.ok(cloud.black.includes(mac(3)) || cloud.paused[3]);
    }
    // Another one: asked.
    await h.start(() => { e.own = { [mac(1)]: A }; }, away(B)); cloud.left = []; await look(); await h.until(() => false); assert.deepStrictEqual(list(), [[mac(1), 'Mias Phone', false, false], [mac(3), 'iphone', true, true]]);
    // It was waiting, or dismissed, at its last address: this one takes its place, and there is one card, or none.
    for (const quiet of [false, true]) {
      await h.start((g) => { e.own = { [mac(8)]: A }; delete g.known[mac(8)]; g.held[mac(8)] = Date.now() - 3600000; g.then = { [mac(8)]: [] }; if (quiet) g.quiet[mac(8)] = 1; }, (c) => { away(A)(c); c.extra = [h.apple({ last_active: h.ago(50) })]; c.paused = { 8: true }; });
      cloud.left = []; await look(); await h.until(() => !h.row(8)); assert.deepStrictEqual([h.row(8), h.row(3).isNew, !!h.row(3).quiet, !!cloud.paused[3]], [undefined, true, quiet, true]);
    }
    // Allowed at two addresses, and nameless at the one it has now: one phone, with its name.
    await h.start((g) => { g.known[mac(3)] = 1; }, (c) => { away(A)(c); c.left = []; }); assert.strictEqual(list().length, 2); e.own[mac(1)] = A; await look(); await h.until(() => !h.row(1)); assert.deepStrictEqual(list(), [[mac(3), 'Mias Phone', false, false]]);
  });
});

test('a new phone that calls itself after somebody of the house can also be one that is blocked, under that name: asked, as long as that one is blocked', async () => {
  process.env.HUB_EERO_LAG_MS = '720000'; const now = Date.now; let on = 1200000; Date.now = () => now() + on; // (past what the tests before this one did with the clock)
  const come = (out) => (c) => { c.left = [3]; c.gone = [1]; c.nick = { 1: 'Leos Phone' }; c.seen = { 1: new Date(Date.now() - 3600000).toISOString() }; c.says = { '10.9.9.3': 'Ninas-iPhone' }; c.extra = [{ n: 8, hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.8', connected: false, nickname: 'Ninas Phone', last_active: new Date(Date.now() - 7200000).toISOString() }]; };
  try {
    await house(null, come(), async (h) => {
      const looks = async (n) => { for (let i = 0; i < n; i++) { on += 26000; await look(); await wait(10); } }, card = () => [h.row(3).isNew, !!cloud.paused[3], h.row(3).clue.text, h.row(3).clue.could];
      await reg.action(kids().id, 'power', false); cloud.left = []; await looks(3); const shut = 'Probably Ninas Phone with a new address: it calls itself "Ninas-iPhone". Or Leos Phone under that name: that one is blocked right now'; assert.deepStrictEqual(card(), [true, true, shut, [mac(8), mac(1)]]);
      cloud.left = [1]; await looks(3); assert.deepStrictEqual(card(), [true, true, shut, [mac(8), mac(1)]], 'eero leaves the blocked one out of its list: no way in'); cloud.left = [];
      await reg.action(kids().id, 'power', true); await looks(1); await h.until(() => !(h.row(3) || {}).isNew); assert.deepStrictEqual([h.row(3).name, h.row(3).isNew, h.row(8), h.row(1).name], ['Ninas Phone', false, undefined, 'Leos Phone'], 'nobody is blocked: it is that one');
      // Hers dropped off just as this one came: hers, also while somebody is blocked. And one that says it is hers, with hers still here, isn't.
      for (const here of [false, true]) {
        await h.start(null, (c) => { come()(c); c.extra[0].last_active = here ? h.ago(0) : new Date(Date.now()).toISOString(); c.extra[0].connected = here; if (here) c.says['10.9.9.8'] = 'Ninas-iPhone'; }); await reg.action(kids().id, 'power', false); cloud.left = []; on += 20000; await looks(3); if (!here) await h.until(() => !(h.row(3) || {}).isNew);
        assert.deepStrictEqual([h.row(3).name === 'Ninas Phone', h.row(3).isNew, !!cloud.paused[3]], here ? [false, true, true] : [true, false, false], here ? 'hers is here as well' : 'hers left just then');
      }
      await h.start(() => { e.groups[0].macs = [mac(1), mac(8)]; }, come()); cloud.left = []; await h.until(() => h.row(3) && !h.row(3).isNew); assert.deepStrictEqual([h.row(3).name, h.kids().includes(mac(3))], ['Ninas Phone', true], 'in the same group as the other one: nothing gets out, so nothing is asked');
    });
  } finally { Date.now = now; }
});

test('an address that was allowed once, without a name, is no way round a block: it goes along with it, unless they are two phones', async () => {
  const now = Date.now; let on = 2400000; Date.now = () => now() + on; const min = 60000;
  const start = (o) => [(g) => { g.known[mac(3)] = 1; const t = Date.now(); e.log = (o.log || []).map(([n, from, till]) => [{ mac: mac(n), on: false, at: t - till * min, last: t - till * min }, { mac: mac(n), on: true, at: t - from * min }]).flat().concat(o.young ? [] : [{ mac: mac(2), on: true, at: t - 300 * min }]).sort((a, b) => b.at - a.at); e.onWifi = {}; if (o.more) o.more(g); }, (c) => { c.gone = [1]; c.seen = { 1: new Date(Date.now() - 1800000).toISOString(), 3: new Date(Date.now()).toISOString() }; c.nick = { 1: 'Leos Phone', 3: o.nick }; }];
  const state = (h) => [!!h.row(3).with, h.row(3).listed && cloud.black.includes(mac(3))], block = async () => { await reg.action(kids().id, 'power', false); await look(); await look(); };
  try {
    await house(...start({}), async (h) => {
      assert.deepStrictEqual(state(h), [false, false], 'nobody is blocked'); await block();
      assert.deepStrictEqual([state(h), !!h.row(3).isNew, h.row(3).with], [[true, true], false, ['Leos Phone']], 'blocked with it, and nobody is asked');
      await reg.action(kids().id, 'power', true); await look(); assert.deepStrictEqual([state(h), !!cloud.paused[3], cloud.black], [[true, false], false, []], 'and let back with it'); await block(); assert.deepStrictEqual(state(h), [true, true]);
      await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'Sams phone' }); await look(); assert.deepStrictEqual(state(h), [true, true], 'a name (no PIN for that) doesn\'t let it out');
      await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: false }); for (let i = 0; i < 4; i++) { on += 60000; await look(); } assert.deepStrictEqual(state(h), [false, false], 'allowed: not asked again');
      await reg.action(kids().id, 'power', true); await block(); assert.deepStrictEqual(state(h), [false, false], 'nor the next time');
      for (const [why, o] of Object.entries({ 'the hub has only just begun to keep who is here': { young: true }, 'it has a name, and it lives here': { nick: 'Sams phone', more: () => { const d = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000); e.days = { [mac(3)]: [d, d - 1, d - 2, d - 3] }; } }, 'both were here at the same time': { log: [[1, 200, 100], [3, 180, 90]] }, 'it is a device of the hub': { more: () => { e.hubNames = { [mac(3)]: 'Lamp' }; } }, 'it is a console': { more: () => { e.types[mac(3)] = 'game_console'; } } })) { await h.start(...start(o)); await block(); assert.deepStrictEqual(state(h), [false, false], why); e.hubNames = {}; }
      await h.start(...start({ log: [[1, 200, 100], [3, 105, 50]] })); await block(); assert.deepStrictEqual(state(h), [true, true], 'a few minutes at the same time say nothing: eero is slow to notice who left');
    });
  } finally { Date.now = now; }
});

test('a block that eero trips over is tried again at once, and somebody who is blocked and online all the same is noticed between the looks', async () => {
  const now = Date.now; let on = 3600000; Date.now = () => now() + on; const glance = () => eero.glance(bridge());
  try {
    await house(null, (c) => { c.left = [3]; }, async (h) => {
      e.types[mac(3)] = 'game_console'; cloud.left = []; cloud.trip = 1; await look(); assert.deepStrictEqual([h.row(3).isNew, !!cloud.paused[3], cloud.trip], [true, true, 0], 'a new one');
      e.guard.shut = {}; cloud.paused[3] = false; const seen = []; for (let i = 0; i < 8; i++) { on += 10000; seen.push(await glance()); } assert.deepStrictEqual(seen, [true, true, true, true, false, false, false, false], 'a few times soon after each other, then once a minute');
      await h.start(null, (c) => { c.left = [3]; }); await reg.action(kids().id, 'power', false); cloud.black = []; cloud.paused = {}; on += 61000; assert.deepStrictEqual([await glance(), !!cloud.paused[1], !!cloud.paused[2]], [true, false, false], 'in a group that is blocked (never the tablet itself: number 1 is it)');
      await h.start((g) => { g.known[mac(3)] = 1; }, (c) => { c.gone = [3]; }); assert.strictEqual(await glance(), false); cloud.gone = []; assert.strictEqual(await glance(), false, 'an address that was allowed once: nobody is blocked');
      await h.start((g) => { g.known[mac(3)] = 1; }, (c) => { c.gone = [3]; }); await reg.action(kids().id, 'power', false); await look(); cloud.gone = []; assert.deepStrictEqual([await glance(), await glance()], [true, false], 'somebody is: looked at right away');
    });
  } finally { Date.now = now; cloud.trip = 0; }
});

test('eero goes on showing a phone at the address it left: nobody answers there, so it is followed at once, and not taken for a second phone', async () => {
  process.env.HUB_EERO_LAG_MS = '720000'; const now = Date.now; let on = 600000; Date.now = () => now() + on; // (past what the tests before this one did with the clock)
  const looks = async (n) => { for (let i = 0; i < n; i++) { on += 26000; cloud.seen = { 1: h1.ago(0), 3: h1.ago(0) }; await look(); await wait(10); } }; let h1;
  try {
    await house((g) => { e.groups[0].macs = [mac(1)]; }, (c) => { c.left = [3]; c.says = { '10.9.9.3': 'Mias-iPhone' }; }, async (h) => {
      h1 = h; cloud.left = []; cloud.at = { '10.9.9.1': 'asleep' }; await looks(3); assert.deepStrictEqual([h.row(3).isNew, h.row(1).connected], [true, true], 'somebody is still at that address: two phones, or it is too soon to say');
      await h.start((g) => { e.groups[0].macs = [mac(1)]; }, (c) => { c.left = [3]; c.says = { '10.9.9.3': 'Mias-iPhone' }; }); cloud.left = []; cloud.at = { '10.9.9.1': false }; await looks(3); await h.until(() => !(h.row(3) || {}).isNew);
      assert.deepStrictEqual([h.row(3).name, h.row(3).isNew, h.row(1), h.kids().includes(mac(3))], ['Mias Phone', false, undefined, true]);
      await looks(30); assert.deepStrictEqual([h.row(3).name, h.row(3).isNew, !!(e.auto || {})[mac(3)]], ['Mias Phone', false, true], 'eero shows the old address for another ten minutes: still one phone');
      cloud.at = { '10.9.9.1': 'asleep' }; await looks(8); await h.until(() => !(e.auto || {})[mac(3)]); assert.ok(h.row(1) && h.row(3).isNew, 'both really are here: two phones after all');
    });
    // Two changes in a short time, and the card of the address in between answered last: what is really here is in the list within minutes, not only when eero's delay is over.
    const both = (c) => { c.gone = [1, 3]; c.seen = { 3: new Date().toISOString() }; c.nick = { 1: 'Dads phone', 3: 'Mias Phone' }; c.extra = [{ n: 8, hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.8', connected: true, nickname: 'Mias Phone (old address)', last_active: new Date().toISOString() }]; };
    process.env.HUB_EERO_LAG_MS = '720000';
    await house((g) => { g.known[mac(3)] = 1; e.moved = { [mac(8)]: mac(3) }; e.movedAt = { [mac(8)]: Date.now() }; }, both, async (h) => {
      const some = async () => { for (let i = 0; i < 4; i++) { on += 26000; await look(); await wait(20); } }; assert.deepStrictEqual([h.row(3).name, h.row(8)], ['Mias Phone', undefined]);
      cloud.at = { '10.9.9.8': false }; await some(); assert.deepStrictEqual([h.row(3).name, h.row(8)], ['Mias Phone', undefined], 'nobody there: eero is only late');
      cloud.at = { '10.9.9.8': 'asleep' }; await some(); await h.until(() => { if (cloud.nick[8]) cloud.extra[0].nickname = cloud.nick[8]; return (h.row(8) || {}).name === 'Mias Phone'; }); assert.deepStrictEqual([(h.row(8) || {}).name, h.row(3), !!cloud.paused[8]], ['Mias Phone', undefined, false]);
    });
  } finally { Date.now = now; }
});

test('a scene or schedule can block and unblock, and nothing else of the internet: also one that was saved with another step before', async () => {
  const { Automation } = require('../core/automation'), a = new Automation(reg), sec = require('../core/security'), acc = 'eero-account';
  for (const [action, value] of [['keepOnline', { mac: mac(1), on: true }], ['moveClient', { mac: mac(1), groupId: null }], ['saveGroup', { id: 'p1', name: 'Kids', macs: [] }], ['deleteGroup', { id: 'p1' }], ['guardNew', false], ['syncGroups', true], ['samePhone', { mac: mac(1), was: mac(2) }]]) {
    const step = { deviceId: acc, action, value }, was = JSON.stringify([e.groups, e.guard, e.sync, e.keep]);
    assert.throws(() => a.saveScene({ name: 'x', actions: [step] }), /can be part of a scene/); assert.throws(() => a.saveSchedule({ name: 'x', time: '20:00', days: [1], step }), /can be part of a scene/);
    const r = await a._do([step]); assert.match(r.failed[0].error, /can be part of a scene/, action); assert.strictEqual(JSON.stringify([e.groups, e.guard, e.sync, e.keep]), was);
  }
  const sc = a.saveScene({ name: 'Kids off', actions: [{ deviceId: 'eerogroup-p1', action: 'power', value: false }] }); assert.ok(sc.id); a.deleteScene(sc.id);
  assert.strictEqual(sec.stepOk(bridge(), 'pauseClient') && sec.stepOk(bridge(), 'letIn') && sec.stepOk({ adapter: 'hue' }, 'rename'), true);
});

test('blocked by itself while its group is an eero Profile, which eero then drops it from: back in the group once it is let go, so the next block has it too', async () => {
  const keep = JSON.stringify(e); e.sync = true; e.groups[0].profileUrl = cloud.profile.url; cloud.profile.devices = [1, 2].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })); await look();
  try {
    await reg.action('eero-account', 'pauseClient', { mac: mac(1), paused: true }); cloud.profile.devices = cloud.profile.devices.filter((d) => d.mac !== mac(1)); await look();
    assert.deepStrictEqual([cloud.black, e.groups[0].macs.slice().sort()], [[mac(1)], [mac(1), mac(2)]], 'still in the group here');
    await reg.action('eero-account', 'pauseClient', { mac: mac(1), paused: false }); await look(); await look();
    assert.deepStrictEqual([cloud.black, cloud.profile.devices.map((d) => d.mac).sort(), Object.keys(e.bl || {})], [[], [mac(1), mac(2)], []], 'and in eero\'s again');
  } finally { const k = JSON.parse(keep); for (const x of Object.keys(e)) delete e[x]; Object.assign(e, k); cloud.black = []; cloud.paused = {}; cloud.profile.paused = false; cloud.profile.devices = [1, 2].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })); }
});

test('not in eero\'s list at one look: a new device that was dismissed stays dismissed, and is blocked when it is back', async () => {
  await house((g) => { g.held[mac(3)] = Date.now() - 600000; g.quiet[mac(3)] = 1; }, (c) => { c.paused = { 3: true }; }, async (h) => {
    assert.deepStrictEqual([h.row(3).isNew, h.row(3).quiet], [true, true]); cloud.left = [3]; await look(); await look(); assert.strictEqual(h.row(3), undefined);
    cloud.left = []; cloud.paused = {}; await look(); assert.deepStrictEqual([h.row(3).isNew, h.row(3).quiet, cloud.paused[3]], [true, true, true]);
    cloud.left = [3]; await look(); e.guard.miss[mac(3)] -= 8 * 86400000; await look(); cloud.left = []; await look(); assert.deepStrictEqual([h.row(3).isNew, h.row(3).quiet], [true, false], 'away for more than a week: a new one');
  });
});

test('one tile for one person, also with a real address; and the phone somebody had before is called their old phone', async () => {
  await house((g) => { g.known[mac(3)] = 1; e.types[mac(3)] = 'phone'; }, (c) => { c.nick[3] = 'Berts Phone'; c.extra = [7, 8].map((n) => ({ n, hostname: 'iPhone', device_type: 'phone', ip: '10.9.9.' + n, connected: false, nickname: n === 7 ? 'Annas Phone' : 'Bert\'s iPhone' })); }, async (h) => {
    assert.deepStrictEqual([h.row(3).name, h.row(8), e.moved], ['Berts Phone', undefined, { [mac(8)]: mac(3) }]);
    cloud.extra = [7, 8].map((n) => ({ n, hostname: 'iPhone', device_type: 'phone', connected: false, nickname: 'Annas Phone' })); cloud.nick[3] = undefined; e.moved = {}; await look(); assert.ok(h.row(7) && h.row(8), 'two real addresses: two phones');
    // Its name went to a new phone, and the one before is still used.
    await h.start((g) => { g.known[mac(3)] = 1; e.moved = { [mac(8)]: mac(3) }; e.movedAt = { [mac(8)]: Date.now() - 86400000 }; }, (c) => { c.nick[3] = 'Berts Phone'; c.extra = [{ n: 8, hostname: 'iPhone', device_type: 'phone', ip: '10.9.9.8', connected: true, last_active: new Date().toISOString() }]; });
    await h.until(() => (h.row(8) || {}).name === 'Berts Old Phone'); assert.deepStrictEqual([h.row(3).name, h.row(8).name, e.moved], ['Berts Phone', 'Berts Old Phone', {}]);
  });
  assert.deepStrictEqual(['Ninas Phone', 'Mums iPhone', 'dads phone', 'Bert'].map(eero._test.oldName), ['Ninas Old Phone', 'Mums old iPhone', 'dads old phone', 'Bert (old phone)']);
});

test('a blocked phone says who blocked it, and when: by itself, with its group, or not from the hub', async () => {
  const { by } = require('../core/bywhom');
  await house(null, null, async (h) => {
    await by('Nova', () => reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: true })); await look();
    const s = h.row(3).shut; assert.deepStrictEqual([s.by, s.group, Date.now() - s.at < 60000, h.row(1).shut], ['Nova', '', true, null]);
    await by('a phone', () => reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: false })); await look(); assert.strictEqual(h.row(3).shut, null);
    const g = kids(); await by('the hub tablet', () => reg.action(g.id, 'power', false)); await look(); const k = h.row(1).shut; assert.deepStrictEqual([k.by, k.group], ['the hub tablet', g.name]);
  });
});

test('the family goes out and comes home, two phones at a new Wi-Fi address: they have internet and nobody is asked; a visitor is asked about', async () => {
  const M = 60000, t = Date.now(), days = [1, 2, 3, 4, 5].map((n) => Math.floor(t / 86400000) - n);
  const phone = (n, o) => Object.assign({ n, hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.' + n, connected: true, last_active: new Date().toISOString() }, o), away = (n, name, min) => phone(n, { nickname: name, connected: false, last_active: new Date(t - min * M).toISOString() });
  // 4 and 5 went out 90 minutes ago with 1, which is just back. 6 and 7: new addresses.
  const start = (min5, mine) => [(g) => { g.known[mac(3)] = g.known[mac(4)] = g.known[mac(5)] = 1; e.days = { [mac(1)]: days, [mac(4)]: days, [mac(5)]: days }; e.log = mine === false ? [] : [{ mac: mac(1), name: 'Mias Phone', on: true, at: t - 2000, type: 'phone' }, { mac: mac(1), name: 'Mias Phone', on: false, at: t - 86 * M, last: t - 90 * M, type: 'phone' }]; e.onWifi = { [mac(1)]: 1, [mac(2)]: 1, [mac(3)]: 1 }; }, (c) => { c.extra = [away(4, 'Berts Phone', 91), away(5, 'Toms Phone', min5)]; }];
  const on = (h, n) => { const c = h.row(n); return !!c && !c.paused && !c.listed && !c.isNew; }, come = (...l) => { cloud.extra = cloud.extra.filter((x) => !x.connected).concat(l.map((n) => phone(n))); };
  await house(...start(92), async (h) => {
    come(6, 7); await h.until(() => on(h, 6) && on(h, 7)); assert.deepStrictEqual([on(h, 6), on(h, 7), cloud.paused[6], cloud.paused[7], h.row(6).with.slice().sort()], [true, true, false, false, ['Berts Phone', 'Toms Phone']], 'which one is which comes later; internet at once');
    await h.start(...start(600)); come(6); await h.until(() => (h.row(6) || {}).name === 'Berts Phone'); assert.deepStrictEqual([h.row(6).name, on(h, 6)], ['Berts Phone', true], 'only one went out with them: that one');
    await h.start(...start(93, false)); come(6, 7); await h.until(() => on(h, 6) && on(h, 7)); assert.ok(on(h, 6) && on(h, 7), 'two that went out together, two that come together');
    await h.start(...start(600, false)); come(6); await h.until(() => on(h, 6)); assert.deepStrictEqual([h.row(6).isNew, cloud.paused[6]], [true, true], 'nobody of the family came home just then: asked, and blocked until then');
    // Blocked is blocked: with one of them blocked it gets no internet this way.
    await h.start(...start(92)); await reg.action('eero-account', 'pauseClient', { mac: mac(4), paused: true }); come(6, 7); await h.until(() => false); assert.ok(!on(h, 6) && !on(h, 7));
  });
});

test('a block that is left over, and nobody asks for, is lifted by itself; one put on in the eero app, or by hand, stays', async () => {
  await house((g) => { g.known[mac(3)] = 1; }, null, async (h) => {
    e.mine = { [mac(3)]: Date.now() }; cloud.paused = { 2: true, 3: true }; await look(); await look();
    assert.deepStrictEqual([h.row(3).paused, cloud.paused[3], h.row(2).paused], [false, false, true]);
    await reg.action(kids().id, 'power', false); await look(); await look(); assert.ok(h.row(1).listed || h.row(1).paused, 'its group is blocked');
    await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: true }); await look(); await look(); assert.ok(h.row(3).listed || h.row(3).paused, 'by hand');
  });
});

test('eero forgets a device, and its name with it: the hub gives it back; a name taken off in the eero app stays off', async () => {
  await house((g) => { g.known[mac(3)] = 1; }, (c) => { c.nick[3] = 'Sams phone'; }, async (h) => {
    cloud.left = [3]; await look(); cloud.nick = { 1: 'Mias Phone' }; cloud.left = []; await look(); assert.strictEqual(h.row(3).name, 'Sams phone');
    const now = Date.now; Date.now = () => now() + 90 * 60000; try { await look(); } finally { Date.now = now; } assert.strictEqual(cloud.nick[3], 'Sams phone', 'eero knows it again as well');
    await h.start((g) => { g.known[mac(3)] = 1; }, (c) => { c.nick[3] = 'Sams phone'; }); cloud.nick = { 1: 'Mias Phone' }; await look(); await look(); assert.strictEqual(h.row(3).name, 'iphone');
  });
});

test('once: a phone of the house that got a private address in place of its real one has its name back, whatever was tapped meanwhile', async () => {
  const os0 = os.networkInterfaces, sec = require('../core/security'), had = store.load().security; sec.setPin('4321'); os.networkInterfaces = () => ({ wlan0: [{ address: '10.9.9.1' }] });
  const phones = () => bridge().state.clients.filter((c) => c.mac !== mac(2)).map((c) => [c.mac, c.name, !!c.isNew, !!c.paused]).sort();
  const start = async (more, nick) => { // 8: the real address, named here and not on the Wi-Fi any more. 3: the private one. 1: another phone with a name, away
    Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, log: [], cleared: {}, auto: {}, whoseSaid: null, lastAs: {}, types: { [mac(1)]: 'phone', [mac(2)]: 'computer', [mac(3)]: 'phone' }, groups: [] }, { sameOnce: true });
    cloud.black = []; cloud.kid = 'iphone'; cloud.gone = [1]; cloud.seen = {}; cloud.let = null; cloud.paused = {}; cloud.nick = Object.assign({ 1: 'Annas Phone' }, nick); cloud.extra = [{ n: 8, hostname: 'iPhone', nickname: 'Berts Phone', manufacturer: 'Apple, Inc.', device_type: 'phone', connected: false, last_active: new Date(Date.now() - 1200000).toISOString() }];
    e.guard = { on: true, net: '7', cards: 2, known: { [mac(1)]: 1, [mac(2)]: 1, [mac(3)]: 1, [mac(8)]: 1 }, held: {}, quiet: {}, again: {}, apart: {} }; more(); await look(); delete e.sameOnce; await look();
    for (let i = 0; i < 80 && e.sameOnce !== true; i++) await wait(100); cloud.extra[0].nickname = 'Berts Phone (old address)'; await look();
  };
  try {
    for (const quiet of [false, true]) { // its card is still waiting, or was dismissed
      await start(() => { delete e.guard.known[mac(3)]; e.guard.held[mac(3)] = Date.now() - 1200000; cloud.paused[3] = true; if (quiet) e.guard.quiet[mac(3)] = 1; });
      assert.deepStrictEqual([phones(), e.whoseSaid.title, cloud.paused[3]], [[[mac(1), 'Annas Phone', false, false], [mac(3), 'Berts Phone', false, false]], 'Berts Phone', false]);
    }
    await start(() => {}); assert.deepStrictEqual(phones(), [[mac(1), 'Annas Phone', false, false], [mac(3), 'Berts Phone', false, false]], 'allowed, but no name yet');
    await start(() => {}, { 3: 'Berts new phone' }); assert.deepStrictEqual(phones(), [[mac(1), 'Annas Phone', false, false], [mac(3), 'Berts new phone', false, false]], 'a name typed since then stays');
    await start(() => { e.moved = { [mac(1)]: mac(3) }; }, { 1: 'Annas Phone (old address)', 3: 'Annas Phone' }); cloud.nick[1] = 'Annas Phone'; await look();
    assert.deepStrictEqual([phones(), e.moved], [[[mac(1), 'Annas Phone', false, false], [mac(3), 'Berts Phone', false, false]], { [mac(8)]: mac(3) }], 'taken for somebody else\'s with the button on the card');
    await look(); assert.strictEqual(e.sameOnce, true);
  } finally { store.load().security = had; os.networkInterfaces = os0; cloud.gone = []; cloud.extra = null; cloud.nick = {}; cloud.kid = null; cloud.paused = {}; cloud.let = null; e.moved = {}; e.names = {}; e.namesWas = {}; e.auto = {}; e.guard.held = {}; e.sameOnce = true; }
});

test('started afresh once: what was blocked and is not here goes off the list and off eero\'s block list, stays without internet, and is new when it comes back', async () => {
  const sec = require('../core/security'), os0 = os.networkInterfaces, had = store.load().security; sec.setPin('4321'); os.networkInterfaces = () => ({ wlan0: [{ address: '10.9.9.1' }] });
  try {
    assert.strictEqual(sec.internetLocked(bridge(), 'clearClients', { blocked: true, macs: [] }), true); assert.strictEqual(sec.internetLocked(bridge(), 'clearClients', { macs: [] }), false);
    Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, log: [], cleared: {}, auto: {}, bl: {}, types: {}, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] }); e.guard.held = {}; e.guard.again = {}; for (const n of [1, 2, 3]) e.guard.known[mac(n)] = 1;
    cloud.kid = null; cloud.nick = {}; cloud.gone = []; cloud.seen = {}; cloud.paused = {}; cloud.black = []; e.afresh = true; await look();
    await reg.action('eero-account', 'pauseClient', { mac: mac(2), paused: true }); await look(); assert.deepStrictEqual(cloud.black, [mac(2)]);
    await assert.rejects(reg.action('eero-account', 'clearClients', { macs: [mac(2)] }), /Nothing was cleared/, 'not without saying so');
    cloud.let = []; cloud.gone = [2]; delete e.afresh; await look(); for (let i = 0; i < 80 && !(e.cleared || {})[mac(2)]; i++) await wait(100); await look();
    assert.deepStrictEqual([cloud.black, bridge().state.clients.map((c) => c.mac), cloud.paused[2], cloud.let, e.afresh], [[], [mac(1), mac(3)], true, [], true]);
    cloud.gone = []; await look(); const c = bridge().state.clients.find((x) => x.mac === mac(2)); assert.deepStrictEqual([c.isNew, c.paused, cloud.paused[2], cloud.let], [true, true, true, []]);
  } finally { store.load().security = had; os.networkInterfaces = os0; cloud.gone = []; cloud.let = null; }
});

test('a new device always gets its card, also when eero doesn\'t block it (yet), and stays new until it\'s allowed', async () => {
  const security = require('../core/security'), has = security.hasPin, ip = process.env.HUB_LOCAL_IP, now = Date.now; let t = 0;
  security.hasPin = () => true; process.env.HUB_LOCAL_IP = '192.168.4.9'; Date.now = () => now() + t;
  const row = () => bridge().state.clients.find((c) => c.mac === mac(8)) || {}, says = () => [!!row().isNew, !!row().paused], later = async () => { t += 4 * 60000; await look(); return says(); };
  const start = async (tablet, mb) => { // the tablet, and then a MacBook
    cloud.refuse = null; cloud.paused[8] = false; cloud.extra = [Object.assign({ n: 7, hostname: 'Tablet', ip: '192.168.4.9' }, tablet)];
    e.guard = { on: true, net: '7', known: {}, held: {} }; e.cleared = {}; for (const n of [1, 2, 3, 7]) e.guard.known[mac(n)] = 1; await look();
    cloud.extra.push(Object.assign({ n: 8, hostname: 'MacBook-Air', ip: '192.168.4.31' }, mb));
  };
  try {
    e.sync = false; e.auto = {};
    await start(); await look(); assert.deepStrictEqual(says(), [true, true], 'as always: blocked, with a card');
    cloud.paused[8] = false; await look(); assert.deepStrictEqual(await later(), [false, false], 'let through in the eero app: allowed');
    await start({ ip: null }); await look(); assert.deepStrictEqual(says(), [true, true], 'eero doesn\'t say which one is the tablet: this one has another address, so it isn\'t');
    await start({}, { ip: null }); await look(); assert.deepStrictEqual([says(), await later()], [[true, false], [true, true]], 'no address yet: it could be the tablet, so only the card. Still none after a while: typed in by hand, and the tablet is another one');
    cloud.extra[1].ip = '192.168.4.31'; await look(); assert.deepStrictEqual(says(), [true, true]);
    await start({}, { ip: null }); await look(); cloud.extra[1].ip = '192.168.4.9'; await look(); assert.deepStrictEqual([says(), !!cloud.paused[8]], [[false, false], false], 'it was the tablet');
    process.env.HUB_LOCAL_IP = '100.64.0.1'; await start(); await look(); assert.deepStrictEqual([says(), bridge().state.blind], [[true, false], true], 'the tablet can\'t be told apart: never blocked'); process.env.HUB_LOCAL_IP = '192.168.4.9';
    for (const how of ['error', 'says ok']) {
      await start(); cloud.refuse = how; await look(); await later(); assert.deepStrictEqual(await later(), [true, false], how + ': it keeps its card');
      cloud.refuse = null; await look(); await look(); assert.deepStrictEqual(says(), [true, true], how + ': tried again');
    }
    await start(); e.guard.cards = undefined; e.everOn[mac(8)] = 1; await look(); assert.deepStrictEqual(says(), [false, false], 'here since before the update: left alone');
    // Blocked at last, long after it came and got its name: once, that name counts as an OK. One that was blocked as it came keeps its card.
    for (const [late, says2, inEero, asked] of [[true, [false, false]], [true, [false, false], 'Our Mac'], [false, [true, true]], [true, [true, true], false, 'again'], [true, [true, true], 'iPhone'], [true, [true, true], 'MacBook-Air']]) {
      await start({}, inEero ? { nickname: inEero } : {}); await look(); e.names = inEero ? {} : { [mac(8)]: 'Our Mac' }; e.guard.cards = 1; if (asked) e.guard[asked] = { [mac(8)]: 1 }; const h = e.guard.held[mac(8)]; e.log = [{ at: late ? h - 600000 : h, mac: mac(8), on: true, name: 'x' }];
      await look(); assert.deepStrictEqual([says(), !!cloud.paused[8]], [says2, says2[1]], 'late: ' + late + ' ' + (asked || inEero || '')); await look(); assert.deepStrictEqual(says(), says2);
    }
    e.names = {}; e.log = [];
  } finally { security.hasPin = has; Date.now = now; cloud.extra = null; cloud.refuse = null; if (ip === undefined) delete process.env.HUB_LOCAL_IP; else process.env.HUB_LOCAL_IP = ip; }
});

test('a quick look between the full ones spots a new device, and asks for a full look at most once a minute', async () => {
  const eero = require('../adapters/eero'), security = require('../core/security'), has = security.hasPin, ip = process.env.HUB_LOCAL_IP, now = Date.now; let t = 0;
  security.hasPin = () => true; process.env.HUB_LOCAL_IP = '192.168.4.9'; Date.now = () => now() + t; const glance = () => eero.glance(bridge()), row = () => bridge().state.clients.find((c) => c.mac === mac(9)) || {};
  try {
    e.sync = false; e.auto = {}; e.cleared = {}; cloud.extra = [{ n: 7, hostname: 'Tablet', ip: '192.168.4.9' }]; e.guard = { on: true, net: '7', known: {}, held: {} }; for (const n of [1, 2, 3, 7]) e.guard.known[mac(n)] = 1;
    await look(); t += 61000; assert.strictEqual(await glance(), false, 'nobody new');
    const x = { n: 9, ip: null }; cloud.extra.push(x);
    assert.deepStrictEqual([await glance(), await glance()], [true, false], 'new: once');
    await look(); assert.deepStrictEqual([!!row().isNew, !!row().paused, await glance()], [true, false, false], 'it has its card, and no address yet');
    x.ip = '192.168.4.40'; assert.deepStrictEqual([await glance(), await glance()], [true, false], 'its address is known: now it can be blocked');
    await look(); t += 61000; assert.deepStrictEqual([!!row().paused, await glance(), row().name], [true, false, 'Unknown device (00:09)'], 'blocked, so nothing left to do');
    x.hostname = 'iphone'; assert.deepStrictEqual([await glance(), await glance()], [true, false], 'eero knows its name now'); await look(); t += 61000; assert.deepStrictEqual([row().name, await glance()], ['iphone', false]);
    x.connected = false; delete e.guard.held[mac(9)]; assert.strictEqual(await glance(), false, 'not here');
    x.connected = true; e.guard.known[mac(9)] = 1; assert.strictEqual(await glance(), false, 'allowed');
    delete e.guard.known[mac(9)]; e.guard.on = false; assert.strictEqual(await glance(), false, 'switched off');
    e.guard.on = true; security.hasPin = () => false; assert.strictEqual(await glance(), false, 'no PIN');
  } finally { security.hasPin = has; Date.now = now; cloud.extra = null; if (ip === undefined) delete process.env.HUB_LOCAL_IP; else process.env.HUB_LOCAL_IP = ip; }
});

test('a device eero knows nothing about is called an unknown device, not "Generic"', async () => {
  try {
    cloud.extra = [{ n: 7, device_type: 'generic' }, { n: 8, device_type: 'generic', manufacturer: 'Samsung' }, { n: 9, device_type: 'phone' }]; e.called = {}; await look();
    assert.deepStrictEqual([7, 8, 9].map((n) => bridge().state.clients.find((c) => c.mac === mac(n)).name), ['Unknown device (00:07)', 'Samsung', 'Phone (00:09)']);
    // Of a Nintendo eero only knows the maker: it's a Switch, with the consoles. One that says what it is, or was named, keeps that.
    cloud.extra = [{ n: 7, manufacturer: 'Nintendo Co., Ltd.', device_type: 'generic' }, { n: 8, manufacturer: 'Nintendo Co., Ltd.', hostname: 'Nintendo 3DS', device_type: 'phone' }, { n: 9, manufacturer: 'Nintendo Co., Ltd.', nickname: 'Mias Switch' }]; await look();
    assert.deepStrictEqual([7, 8, 9].map((n) => bridge().state.clients.find((c) => c.mac === mac(n))).map((c) => [c.name, c.type]), [['Nintendo Switch', 'game_console'], ['Nintendo 3DS', 'game_console'], ['Mias Switch', 'game_console']]);
    // Once, asked for: the newest one gets the name of the kid whose phone is here. Not one that was named meanwhile, and not one that comes later.
    const names = async (first, extra) => { cloud.extra = extra.map((x) => Object.assign({ manufacturer: 'Nintendo Co., Ltd.', device_type: 'generic' }, x)); for (const [n, at] of Object.entries(first)) e.everOn[mac(+n)] = at; delete e.nintendoOnce; await look(); await look(); const l = extra.map((x) => bridge().state.clients.find((c) => c.mac === mac(x.n)).name); cloud.extra = cloud.extra.map((x) => Object.assign(x, { nickname: '' })); for (const x of extra) for (const k of ['names', 'namesWas']) delete e[k][mac(x.n)]; return l; };
    const t = Date.now(); cloud.nick = { 1: 'Mias Phone' };
    assert.deepStrictEqual(await names({ 7: t - 7200000, 8: t - 60000 }, [{ n: 7 }, { n: 8 }]), ['Nintendo Switch', 'Mias Nintendo Switch']); assert.strictEqual(e.nintendoOnce, true);
    assert.deepStrictEqual(await names({ 7: t - 60000, 8: t + 7200000 }, [{ n: 7 }, { n: 8 }]), ['Mias Nintendo Switch', 'Nintendo Switch']);
    assert.deepStrictEqual(await names({ 7: t - 7200000, 8: t - 60000 }, [{ n: 7 }, { n: 8, nickname: 'Leos Switch' }]), ['Nintendo Switch', 'Leos Switch']);
    cloud.nick = { 1: 'Annas Phone' }; e.lastAs = {}; assert.deepStrictEqual(await names({ 7: t - 7200000, 8: t - 60000 }, [{ n: 7 }, { n: 8 }]), ['Nintendo Switch', 'Nintendo Switch'], 'no such kid here: nothing');
  } finally { cloud.extra = null; cloud.nick = {}; e.nintendoOnce = true; }
});

// Blocked is blocked: whatever address a phone of the group turns up at, it goes along with the block, and nobody is asked. Here 8 is Leo's phone and 9 Mia's, both in the
// group Kids; 1 is Dad's (and the hub), and 3 an address that comes and goes.
async function kidsHome(more, run) {
  process.env.HUB_EERO_LAG_MS = '720000'; const now = Date.now; let on = 6000000; Date.now = () => now() + on;
  const phone = (n, name) => ({ n, hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.' + n, connected: true, nickname: name, last_active: new Date(Date.now()).toISOString() });
  const begin = (o) => [(g) => { e.groups[0].macs = [mac(8), mac(9)]; e.types = { [mac(1)]: 'phone', [mac(2)]: 'computer', [mac(3)]: 'phone' }; g.known[mac(9)] = 1; delete e.kidsOnce; delete e.days; if (o && o.guard) o.guard(g); }, (c) => { c.left = [3]; c.nick = { 1: 'Dads phone' }; c.extra = [phone(8, 'Leos Phone'), phone(9, 'Mias Phone')]; if (o && o.cloud) o.cloud(c); }];
  const tick = async (n, ms) => { for (let i = 0; i < n; i++) { on += ms || 26000; const t = new Date(Date.now()).toISOString(); cloud.seen = { 1: t, 2: t, 3: t }; for (const x of cloud.extra) if (x.connected) x.last_active = t; await look(); await wait(10); } };
  try { await house(...begin(more), (h) => run(Object.assign(h, { tick, begin, phone, skip: (ms) => { on += ms; }, power: async (to) => { await reg.action(kids().id, 'power', to); await tick(1); }, got: (n) => [!!(h.row(n) || {}).isNew, cloud.black.includes(mac(n)), !!cloud.paused[n]] }))); } finally { Date.now = now; delete store.load().lastRing; delete e.days; e.kidsOnce = true; }
}

test('somebody is blocked and a phone that says nothing turns up: blocked with them without a card, let back with them, and in the end it has its name', async () => {
  await kidsHome(null, async (h) => {
    await h.power(false); cloud.left = []; await h.tick(1); assert.deepStrictEqual([h.got(3).slice(0, 2), h.row(3).with.slice().sort()], [[false, true], ['Leos Phone', 'Mias Phone']], 'one of these: blocked at once, and no card');
    await h.tick(3); assert.deepStrictEqual(h.got(3).slice(0, 2), [false, true]); assert.deepStrictEqual((bridge().state.clients || []).filter((c) => c.isNew), []);
    await h.power(true); await h.tick(1); assert.deepStrictEqual([cloud.black, h.got(3), kids().state.on], [[], [false, false, false], true], 'on again together with them');
    // Leo's turns up at its own address, and both answer: so it is Mia's.
    cloud.extra[1].connected = false; cloud.extra[1].last_active = new Date(Date.now() - 30 * 60000).toISOString(); cloud.says = { '10.9.9.3': 'iPhone', '10.9.9.8': 'iPhone' }; await h.tick(6); await h.until(() => h.row(3).name === 'Mias Phone');
    assert.deepStrictEqual([h.row(3).name, h.kids().includes(mac(3)), h.row(9), h.row(8).name], ['Mias Phone', true, undefined, 'Leos Phone']);
    // Somebody has just rung the doorbell: that can be a visitor, so it is asked about.
    await h.start(...h.begin()); await h.power(false); store.load().lastRing = { at: Date.now() - 5 * 60000, name: 'Front door' }; cloud.left = []; await h.tick(2); assert.deepStrictEqual([h.row(3).isNew, h.row(3).with, !!(cloud.paused[3] || cloud.black.includes(mac(3))), h.row(3).clue.text], [true, undefined, true, 'Someone new, or Leos Phone or Mias Phone with a new address: those are blocked right now']);
    delete store.load().lastRing;
    // Nobody is blocked, and all of ours are here: somebody new.
    await h.start(...h.begin()); cloud.says = { '10.9.9.8': 'iPhone', '10.9.9.9': 'iPhone', '10.9.9.1': 'iPhone', '10.9.9.3': 'iPhone' }; await h.tick(1); cloud.left = []; await h.tick(4); assert.deepStrictEqual([h.row(3).isNew, h.row(3).soon, h.row(3).with, !!cloud.paused[3]], [true, false, undefined, true]);
  });
});

test('every address a phone had before is blocked along with it, and so is the same person\'s phone at an address outside the group; a new name doesn\'t free it', async () => {
  await kidsHome({ guard: (g) => { g.known[mac(3)] = 1; e.moved = { [mac(3)]: mac(8) }; e.movedAt = { [mac(3)]: 1 }; } }, async (h) => {
    await h.power(false); assert.strictEqual(cloud.black.includes(mac(3)), false, 'not here for ages: left alone until it turns up'); cloud.left = []; assert.deepStrictEqual([await eero.glance(bridge()), !!cloud.paused[3]], [true, true], 'no internet from the first quick look on');
    await h.tick(2); assert.ok(cloud.black.includes(mac(3))); await h.power(true); await h.tick(2); assert.deepStrictEqual([cloud.black, !!cloud.paused[3]], [[], false]);
    await h.start(...h.begin({ guard: (g) => { g.known[mac(3)] = 1; }, cloud: (c) => { c.left = []; c.nick[3] = 'Leo\'s iPhone'; } })); assert.strictEqual(h.kids().includes(mac(3)), false);
    await h.power(false); assert.ok(cloud.black.includes(mac(3)), 'called after him, too'); assert.ok(!cloud.black.includes(mac(1)), 'Dad\'s isn\'t');
    await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'Sams phone' }); await h.tick(3); assert.ok(cloud.black.includes(mac(3)), 'giving a name needs no PIN, so it lets nobody out');
    await reg.action('eero-account', 'pauseClient', { mac: mac(3), paused: false }); await h.tick(3); assert.deepStrictEqual(h.got(3), [false, false, false], 'let in with the PIN'); await h.power(true); assert.deepStrictEqual(cloud.black, []);
  });
});

test('eero loses a phone from its Profile: put back in the group however often, also while it is blocked; taken out twice within the hour, somebody means it', async () => {
  const own = (g) => { e.sync = true; e.groups[0].profileUrl = cloud.profile.url; cloud.profile.paused = false; cloud.profile.devices = [8, 9].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })); return g; }, inIt = () => cloud.profile.devices.map((d) => +d.url.slice(-1)).sort(), lose = () => { cloud.profile.devices = cloud.profile.devices.filter((d) => d.mac !== mac(9)); };
  try {
    await kidsHome({ guard: own }, async (h) => {
      for (let i = 0; i < 3; i++) { lose(); await h.tick(1); assert.deepStrictEqual([inIt(), h.kids()], [[8, 9], [mac(8), mac(9)]]); await h.tick(1); h.skip(2 * 3600000); }
      lose(); await h.power(false); assert.deepStrictEqual(cloud.black.slice().sort(), [mac(8), mac(9)], 'just then: blocked all the same'); await h.power(true); await h.tick(2); assert.deepStrictEqual([inIt(), cloud.black], [[8, 9], []]);
      h.skip(2 * 3600000); await h.tick(1); lose(); await h.tick(2); assert.deepStrictEqual(inIt(), [8, 9]); lose(); await h.tick(1); assert.deepStrictEqual(h.kids(), [mac(8), mac(9)]); await h.tick(1); assert.deepStrictEqual([inIt(), h.kids()], [[8], [mac(8)]], 'taken out by hand in the eero app');
      // Out of the group here: stays out.
      await reg.action('eero-account', 'moveClient', { mac: mac(9), groupId: 'p1' }); await h.tick(1); await reg.action('eero-account', 'moveClient', { mac: mac(9), groupId: null }); await h.tick(3); assert.deepStrictEqual([inIt(), h.kids()], [[8], [mac(8)]]);
      // Once: a phone in no group, of somebody whose computer is in the children's group, goes in there as well.
      await h.start(...h.begin({ guard: (g) => { own(g); e.groups[0].macs = [mac(8)]; cloud.profile.devices = cloud.profile.devices.slice(0, 1); }, cloud: (c) => { c.extra[0].nickname = 'Mias Mac'; c.extra[0].device_type = 'computer'; } })); await h.until(() => inIt().length > 1);
      assert.deepStrictEqual([inIt(), h.kids(), h.row(1).name], [[8, 9], [mac(8), mac(9)], 'Dads phone']);
    });
  } finally { e.sync = false; for (const g of e.groups) { delete g.profileUrl; delete g.paused; } cloud.profile.paused = false; }
});

test('a visitor\'s name on an address that is never here together with a blocked phone: asked once, and let on again when nobody is blocked', async () => {
  const log = (l) => { const t = Date.now(), min = 60000; e.onWifi = {}; e.log = l.map(([n, from, till]) => [{ mac: mac(n), on: false, at: t - till * min, last: t - till * min }, { mac: mac(n), on: true, at: t - from * min }]).flat().concat({ mac: mac(2), on: true, at: t - 600 * min }).sort((a, b) => b.at - a.at); };
  const named = (l) => ({ guard: (g) => { g.known[mac(3)] = 1; log(l); }, cloud: (c) => { c.left = []; c.nick[3] = 'Sams phone'; for (const x of c.extra) { x.connected = false; x.last_active = new Date(Date.now() - 90 * 60000).toISOString(); } } });
  await kidsHome(named([[8, 500, 300], [9, 500, 300]]), async (h) => {
    await h.power(false); await h.tick(1); assert.deepStrictEqual([h.row(3).isNew, h.row(3).doubt, !!cloud.paused[3], h.row(3).clue.text], [true, true, true, 'Is that really Sams phone? It could be Leos Phone or Mias Phone at another address: blocked right now']);
    await h.power(true); await h.tick(1); assert.deepStrictEqual([h.row(3).name, ...h.got(3)], ['Sams phone', false, false, false]);
    // It takes over from Leo's each time that one leaves: that is no visitor. It goes along with it, and keeps its name should they turn out to be two.
    await h.start(...h.begin(named([[8, 500, 400], [3, 398, 300], [8, 297, 200], [9, 500, 200], [3, 198, 100]]))); await h.power(false); await h.tick(1); assert.deepStrictEqual([h.row(3).isNew, h.row(3).with, cloud.black.includes(mac(3))], [false, ['Leos Phone'], true]);
    h.skip(3 * 3600000); await h.tick(1); await h.until(() => h.row(3).name === 'Leos Phone'); assert.deepStrictEqual([h.row(3).name, h.kids().includes(mac(3)), (e.auto[mac(3)] || {}).before], ['Leos Phone', true, 'Sams phone']);
    await h.power(true); await reg.action('eero-account', 'notSame', { mac: mac(3) }); await h.tick(2); assert.deepStrictEqual([h.row(3).name, ...h.got(3), h.kids().includes(mac(3)), h.row(8).name], ['Sams phone', false, false, false, false, 'Leos Phone']);
  });
});

test('two of a group are blocked and one of them comes back at a new address: the one that left just then, and otherwise it can be told which', async () => {
  process.env.HUB_EERO_LAG_MS = '720000'; const now = Date.now; let on = 7200000; Date.now = () => now() + on;
  const come = (first, second) => (c) => { const ago = (min) => new Date(Date.now() - min * 60000).toISOString(); c.left = [3]; c.gone = [1]; c.nick = { 1: 'Leos Phone' }; c.seen = { 1: ago(first) }; c.says = { '10.9.9.3': 'iPhone' }; c.extra = [{ n: 8, hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.8', connected: false, nickname: 'Mias Phone', last_active: ago(second) }]; };
  try {
    await house(() => { e.groups[0].macs = [mac(1), mac(8)]; }, come(1, 1500), async (h) => {
      const looks = async (n) => { for (let i = 0; i < n; i++) { on += 26000; await look(); await wait(10); } }, both = () => { e.groups[0].macs = [mac(1), mac(8)]; };
      await reg.action(kids().id, 'power', false); cloud.left = []; await looks(4); await h.until(() => !(h.row(3) || {}).with); await looks(1);
      assert.deepStrictEqual([h.row(3).name, h.row(3).isNew, h.row(1), h.row(8).name, h.kids().includes(mac(3)), !!(h.row(3).listed || h.row(3).paused)], ['Leos Phone', false, undefined, 'Mias Phone', true, true], 'the other one has been away since yesterday; still blocked');
      for (const [why, a, b] of [['both left just then', 1, 2], ['neither did', 300, 1500], ['the other one an hour before', 1, 61]]) {
        await h.start(both, come(a, b)); await reg.action(kids().id, 'power', false); cloud.left = []; await looks(5);
        assert.deepStrictEqual([(h.row(3).with || []).slice().sort(), (h.row(3).withMacs || []).slice().sort(), h.row(3).listed], [['Leos Phone', 'Mias Phone'], [mac(1), mac(8)].sort(), true], why);
      }
      // One of them was turned off on purpose, once: did this one go off, it is that one (away longest at its own address), and else the other.
      for (const off of [true, false]) {
        const at = Number(process.env.HUB_EERO_OFF_AT);
        on = at - 60000 - now(); await h.start((g) => { both(); g.known[mac(3)] = 1; g.with = { [mac(3)]: { of: [mac(1), mac(8)], n: 2, at: at - 3600000, old: 1 } }; }, (c) => { come(300, 1500)(c); c.left = []; }); await looks(2); assert.strictEqual((h.row(3).with || []).length, 2, 'too soon');
        if (off) cloud.gone = [1, 3]; await looks(12); if (off) await h.until(() => !(h.row(3) || {}).with); else { assert.strictEqual((h.row(3).with || []).length, 2, 'still too soon'); on += 20 * 60000; await looks(2); await h.until(() => !(h.row(3) || {}).with); }
        await looks(1); assert.deepStrictEqual([h.row(3).name, h.row(3).with, !!h.row(off ? 8 : 1), h.row(off ? 1 : 8).name, h.kids().includes(mac(3))], off ? ['Mias Phone', undefined, false, 'Leos Phone', true] : ['Leos Phone', undefined, false, 'Mias Phone', true]);
      }
      await h.start(both, come(1, 2)); await reg.action(kids().id, 'power', false); cloud.left = []; await looks(5);
      await reg.action(kids().id, 'power', true); await look(); await reg.action('eero-account', 'samePhone', { mac: mac(3), was: mac(8) }); await look();
      assert.deepStrictEqual([h.row(3).name, h.row(3).with, h.row(8), h.row(1).name, h.kids().includes(mac(3))], ['Mias Phone', undefined, undefined, 'Leos Phone', true], 'told which one');
    });
  } finally { Date.now = now; }
});

test('the address was read off the phone itself: it is the one with that name, at once', async () => {
  const now = Date.now; let on = 10800000; Date.now = () => now() + on; const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  process.env.HUB_EERO_ITS = require('crypto').createHash('sha256').update('hub ' + mac(7)).digest('hex').slice(0, 8);
  const more = (c) => { c.left = [3]; c.gone = [1]; c.nick = { 1: 'Leos Phone' }; c.seen = { 1: ago(1500) }; c.extra = [{ n: 8, hostname: 'iPhone', device_type: 'phone', connected: false, nickname: 'Mias Phone', last_active: ago(300) }, { n: 7, hostname: 'iPhone', device_type: 'phone', ip: '10.9.9.7', connected: true, last_active: ago(0) }]; };
  try {
    await house((g) => { e.groups[0].macs = [mac(1), mac(8)]; }, more, async (h) => {
      const it = () => bridge().state.clients.find((c) => c.mac === mac(7));
      for (let i = 0; i < 3; i++) { on += 26000; await look(); await wait(30); }
      assert.deepStrictEqual([it().name, it().with, h.row(8), h.row(1).name, h.kids().includes(it().mac), !!(it().paused || it().listed)], ['Mias Phone', undefined, undefined, 'Leos Phone', true, false]); assert.strictEqual(e.itsOnce, true);
    });
  } finally { Date.now = now; process.env.HUB_EERO_ITS = ''; }
});

test('eero won\'t let the hub take its own tablet out of an eero group (27 December 2026): said in words, not asked at every look, and nothing else stops', async () => {
  process.env.HUB_EERO_ME = ''; const os0 = os.networkInterfaces, real = net.request; let asked = 0, named = 0, refuse = true;
  net.request = async (method, url, opts) => { if (method === 'PUT' && url.endsWith(cloud.profile.url) && opts.body.devices) { asked++; if (opts.body.name) named++; if (refuse) return { status: 400, body: '{"meta":{"code":400,"error":"error.form.errors"},"data":{"devices":["x"]}}' }; } return real(method, url, opts); };
  try { await house((g) => { e.groups[0].macs = [mac(1), mac(7)]; cloud.profile.devices.push({ url: N + '/devices/7', mac: mac(7) }); }, (c) => { c.extra = [{ n: 7, hostname: 'Tablet', device_type: 'tablet', ip: '10.9.9.7', connected: true }]; }, async () => {
    os.networkInterfaces = () => ({ wlan0: [{ address: '10.9.9.7' }] });
    await look(); await look(); const st = bridge().state; assert.strictEqual(st.trouble, null); assert.match(st.hubIn, /in the eero group "Kids".*take the tablet out/); assert.ok(st.clients.length && !/form\.errors/.test(JSON.stringify(st))); assert.ok(e.always[mac(7)], 'and never blocked by the hub');
    const n = asked; assert.ok(named, 'tried in another way as well'); await look(); await look(); assert.strictEqual(asked, n, 'not again and again');
    cloud.profile.devices = cloud.profile.devices.filter((d) => d.mac !== mac(7)); await look(); assert.strictEqual(bridge().state.hubIn, null, 'taken out in the eero app');
  }); } finally { net.request = real; process.env.HUB_EERO_ME = '0'; os.networkInterfaces = os0; cloud.profile.devices = cloud.profile.devices.filter((d) => d.mac !== mac(7)); delete e.always; }
});

test('eero\'s "Unassigned" is everything that is in no group: never a group here, and a device goes from it into a real one', async () => {
  process.env.HUB_EERO_ME = ''; const os0 = os.networkInterfaces, real = net.request, U = N + '/profiles/9', bad = []; let un = [1, 7, 8];
  net.request = async (method, url, opts) => {
    if (method === 'PUT' && url.endsWith(U)) { bad.push(opts.body); return { status: 400, body: '{"meta":{"code":400,"error":"error.form.errors"}}' }; }
    const r = await real(method, url, opts); if (method !== 'GET' || !url.endsWith(N + '/profiles')) return r;
    const j = JSON.parse(r.body), inK = cloud.profile.devices.map((d) => d.mac); j.data = [{ url: U, name: 'Unassigned', paused: false, devices: un.filter((n) => !inK.includes(mac(n))).map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })) }].concat(j.data); return Object.assign({}, r, { body: JSON.stringify(j) });
  };
  try { await house(() => { cloud.profile.devices = cloud.profile.devices.filter((d) => d.mac !== mac(7)); }, (c) => { c.extra = [{ n: 7, hostname: 'Tablet', device_type: 'tablet', ip: '10.9.9.7', connected: true, profile: { url: U, name: 'Unassigned' } }]; }, async () => {
    os.networkInterfaces = () => ({ wlan0: [{ address: '10.9.9.7' }] }); await look(); await look(); await look();
    const st = bridge().state; assert.deepStrictEqual([st.hubIn, st.trouble, st.profiles, bad], [null, null, ['Kids'], []]); assert.ok(!e.groups.some((g) => /unassigned/i.test(g.name)));
    assert.strictEqual(st.clients.find((c) => c.mac === mac(7)).profile, null); assert.ok(e.always[mac(7)], 'the hub\'s own tablet always stays online');
    await reg.action(kids().id, 'power', false); await look(); assert.ok(!cloud.black.includes(mac(7)) && !cloud.paused[7], 'also while the kids are blocked'); assert.deepStrictEqual(bad, []); await reg.action(kids().id, 'power', true);
  }); } finally { net.request = real; process.env.HUB_EERO_ME = '0'; os.networkInterfaces = os0; delete e.always; }
});

test('the tablet the hub runs on is never blocked: not by itself, and not with the group it was put in', async () => {
  process.env.HUB_EERO_ME = ''; const os0 = os.networkInterfaces;
  try { await house((g) => { e.groups[0].macs = [mac(1), mac(7)]; cloud.profile.devices.push({ url: N + '/devices/7', mac: mac(7) }); }, (c) => { c.extra = [{ n: 7, hostname: 'Tablet', device_type: 'tablet', ip: '10.9.9.7', connected: true }]; }, async () => {
    os.networkInterfaces = () => ({ wlan0: [{ address: '10.9.9.7' }] });
    const ok = (why) => assert.deepStrictEqual([!!cloud.paused[7], cloud.black.includes(mac(7)), e.groups.some((g) => g.macs.includes(mac(7))), !!e.always[mac(7)]], [false, false, false, true], why);
    await assert.rejects(reg.action('eero-account', 'pauseClient', { mac: mac(7), paused: true }), /never blocked|always stay online/);
    await look(); await look(); await look(); ok('out of the group'); assert.ok(!cloud.profile.devices.some((d) => d.mac === mac(7)), 'also at eero');
    // "Block the kids in 20 minutes", when the 20 minutes are over.
    const T = new (require('../core/timers').Timers)(), due = new Promise((r) => T.on('action', async (t) => r(await require('../core/planned').run(reg, t, [1])))); T.addAction(1, 'Block kids', { steps: [{ deviceId: kids().id, action: 'power', value: false }] }); await wait(1100); T._check();
    assert.strictEqual(await due, 0); await look(); ok('while the kids are blocked'); assert.strictEqual(kids().state.on, false); assert.ok(cloud.black.includes(mac(1)), 'and they are'); await reg.action(kids().id, 'power', true);
  }); } finally { process.env.HUB_EERO_ME = '0'; os.networkInterfaces = os0; cloud.profile.devices = cloud.profile.devices.filter((d) => d.mac !== mac(7)); delete e.always; }
});

test('a phone that takes a new Wi-Fi address several times a day gets no card; one that is known to be on "Fixed" is never taken for a new one; a visitor is asked about', async () => {
  const t = Date.now(), M = 60000, days = [1, 2, 3, 4, 5].map((n) => Math.floor(t / 86400000) - n), at = (n) => (n > 5 ? '02' + mac(n).slice(2) : mac(n)), row = (n) => bridge().state.clients.find((c) => c.mac === at(n));
  const phone = (n, o) => Object.assign({ n, mac: at(n), hostname: 'iPhone', manufacturer: 'Apple, Inc.', device_type: 'phone', ip: '10.9.9.' + n, connected: true, last_active: new Date().toISOString() }, o);
  const start = (min, on, often) => [(g) => { g.known[mac(3)] = g.known[mac(4)] = 1; e.days = { [mac(1)]: days, [mac(4)]: days }; e.onWifi = { [mac(1)]: 1, [mac(2)]: 1, [mac(3)]: 1 }; if (often) { e.moved = { a: mac(4), b: mac(4), c: mac(4) }; e.movedAt = { a: t - 3600000, b: t - 7200000, c: t - 9000000 }; } },
    (c) => { c.extra = [phone(4, { nickname: 'Berts Phone', connected: !!on, last_active: new Date(t - min * M).toISOString() })]; }];
  const run = async (h, n) => { let card = false; cloud.extra.push(phone(n)); for (let i = 0; i < 14; i++) { if (i === 6 && e.guard.held[at(n)]) e.guard.held[at(n)] -= 70000; /* a minute on */ await look(); const c = row(n); if (c && c.isNew && !c.soon) card = true; await wait(40); } const c = row(n) || {}; return [!!c.isNew, !!(c.paused || c.listed), card]; };
  try {
    await house(...start(300, false, true), async (h) => {
      process.env.HUB_EERO_LAG_MS = '720000'; // as it is at home
      assert.deepStrictEqual(await run(h, 6), [false, false, false], 'away for hours, back at a new address');
      cloud.extra = cloud.extra.map((x) => (x.n === 6 ? Object.assign(x, { last_active: new Date(t - 5 * M).toISOString() }) : x)); assert.deepStrictEqual(await run(h, 7), [false, false, false], 'and at another one, with the last one still in eero\'s list');
      await h.start(...start(9, true, true)); assert.deepStrictEqual(await run(h, 6), [false, false, false], 'eero still shows it at its own address');
      await h.start(...start(300, false, true)); await reg.action('eero-account', 'pauseClient', { mac: mac(4), paused: true }); let r = await run(h, 6); assert.deepStrictEqual([r[1], r[2]], [true, false], 'blocked is blocked, at any address');
      await h.start(...start(300)); assert.deepStrictEqual(await run(h, 6), [true, true, true], 'any other phone that is out: this may be a visitor');
      // On "Fixed": another phone that turns up while it's out, or just as it leaves, isn't that one, and the hub doesn't say so either.
      process.env.HUB_EERO_ITS = require('crypto').createHash('sha256').update('hub ' + mac(4)).digest('hex').slice(0, 8);
      for (const min of [300, 0]) { await h.start(...start(min)); assert.deepStrictEqual(await run(h, 6), [true, true, true]); assert.ok(!/Bert/.test(JSON.stringify(row(6).clue || '')) && row(4).fixed && row(4).name === 'Berts Phone'); }
      await assert.rejects(reg.action('eero-account', 'samePhone', { mac: at(6), was: mac(4) }), /fixed Wi-Fi address/);
      // Blocked, and then somebody changes that setting: the new address is blocked as well.
      await h.start(...start(300)); await reg.action('eero-account', 'pauseClient', { mac: mac(4), paused: true }); r = await run(h, 6); assert.deepStrictEqual([r[1], r[2]], [true, false]);
      // No card says it may be that one, blocked or not: a new phone with a name of its own, and one of the house with a name that is in no group.
      await h.start((g) => { start(300)[0](g); g.known[at(9)] = 1; e.log = [{ at: t - 3600000, mac: at(9), on: true, name: 'Toms Phone' }, { at: t - 5 * 3600000, mac: mac(4), on: false, name: 'Berts Phone' }]; }, (c) => { start(300)[1](c); c.extra.push(phone(9, { nickname: 'Toms Phone' })); });
      await reg.action('eero-account', 'pauseClient', { mac: mac(4), paused: true }); cloud.extra.push(phone(8, { hostname: 'Zoes-iPhone' })); for (let i = 0; i < 8; i++) { await look(); await wait(30); }
      assert.deepStrictEqual([row(9).isNew, row(8).isNew, /Bert/.test(JSON.stringify([row(8).clue, row(8).maybe]))], [false, true, false]);
      // Its name had gone to another phone, and both are here: it gets it back.
      await h.start((g) => { start(0)[0](g); g.known[at(6)] = 1; e.moved = { [mac(4)]: at(6) }; e.movedAt = { [mac(4)]: t - 3600000 }; e.names = { [at(6)]: 'Berts Phone' }; }, (c) => { c.extra = [phone(4), phone(6, { nickname: 'Berts Phone' })]; });
      process.env.HUB_EERO_LAG_MS = '0'; for (let i = 0; i < 12 && (row(4) || {}).name !== 'Berts Phone'; i++) { for (const x of cloud.extra) x.last_active = new Date(Date.now() + 1000).toISOString(); await wait(50); await look(); }
      assert.deepStrictEqual([row(4).name, row(6).name, row(6).isNew, e.moved], ['Berts Phone', 'iPhone', false, {}]);
    });
  } finally { process.env.HUB_EERO_ITS = ''; }
});
