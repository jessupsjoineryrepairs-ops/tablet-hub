'use strict';
// eero is read again every so often, and one read takes seconds. What is switched meanwhile, here or in the eero app, must win from what that read still says.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_EERO_GONE_MS = '1'; process.env.HUB_EERO_SLOW_MS = '20'; process.env.HUB_EERO_OPEN_UNTIL = String(Date.now() + 3600000);
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-eero-')); process.env.HUB_EERO_SAME = [3, 8].map((n) => require('crypto').createHash('sha256').update('hub ' + (n > 3 ? '00' : 'aa') + ':00:00:00:00:0' + n).digest('hex').slice(0, 8)).join('-');
const net = require('../core/net'), store = require('../core/store');
const N = '/2.2/networks/7', mac = (n) => (n > 3 ? '00' : 'aa') + ':00:00:00:00:0' + n, wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A small eero in memory. hold: a promise the answers to reads wait for, after the answer was made up (so it is old by then).
const cloud = { black: [], paused: {}, profile: { url: N + '/profiles/1', name: 'Kids', paused: false, devices: [1, 2].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })) }, hold: null, reads: 0 };
net.request = async (method, url, opts) => {
  const p = url.replace(/^https?:\/\/[^/]+/, ''), out = (data) => ({ status: 200, body: JSON.stringify({ meta: {}, data }) });
  const devs = [1, 2, 3].filter((n) => !cloud.black.includes(mac(n)) && !(cloud.away && n < 3) && !(cloud.left || []).includes(n)).map((n) => ({ url: N + '/devices/' + n, mac: mac(n), hostname: cloud.kid || 'Kid-' + n, last_active: (cloud.seen || {})[n], nickname: (cloud.nick || {})[n], connected: !(cloud.gone || []).includes(n), ip: '10.9.9.' + n, paused: !!cloud.paused[n], blacklisted: !!(cloud.mark || {})[n] }));
  if (cloud.ps5) devs.push(...[4, 5].filter((n) => !cloud.black.includes(mac(n))).map((n) => ({ url: N + '/devices/' + n, mac: mac(n), hostname: 'PS5-84C8A2', manufacturer: n === 4 ? 'Sony' : 'Hon Hai', connected: n === 4, paused: !!cloud.paused[n] })));
  for (const x of cloud.extra || []) devs.push(Object.assign({ url: N + '/devices/' + x.n, mac: mac(x.n), connected: true, paused: !!cloud.paused[x.n] }, x));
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
const eero = require('../adapters/eero'), { Registry } = require('../core/registry');
const e = store.load().eero = { token: 't', groups: [{ id: 'p1', name: 'Kids', macs: [mac(1), mac(2)], profileUrl: cloud.profile.url }], sync: true, sameOnce: true };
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

for (const sync of [true, false]) test('let in by hand in the eero app: the hub follows and doesn\'t block again' + (sync ? '' : ' (groups of the hub alone)'), async () => {
  e.sync = sync; const g = e.groups[0]; if (sync) g.profileUrl = cloud.profile.url; else { delete g.profileUrl; delete g.paused; }
  await look(); await reg.action(kids().id, 'power', false); assert.deepStrictEqual(shown(), [false, 2, 2, sync]);
  // eero saying nothing is blocked, without having the devices back either, is no sign of that.
  const was = cloud.black; cloud.black = []; cloud.away = true; for (let i = 0; i < 3; i++) { await look(); await wait(5); } cloud.away = false;
  assert.strictEqual(kids().state.on, false, 'still blocked');
  cloud.black = was; await look();
  cloud.black = [mac(2)]; await look(); await wait(5); await look(); await look();
  assert.deepStrictEqual([kids().state.on, cloud.black], [!sync, [mac(2)]], 'one let in: it isn\'t blocked again (a Profile stays paused until everyone is)');
  cloud.black = []; await look(); await wait(5); await look(); await look();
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

test('"Mission\'s phone just left": the phone that did gets the name, also when it is said before; two at once are asked about', async () => {
  const { Assistant } = require('../core/assistant'), a = Object.create(Assistant.prototype); a.registry = reg; a.automation = { list: () => ({ scenes: [], schedules: [] }) };
  const say = (name, happened, wifi_mac) => a._runTool('whose_phone', { name, happened, wifi_mac }), row = (n) => bridge().state.clients.find((c) => c.mac === mac(n));
  cloud.nick = {}; cloud.left = []; e.names = {}; e.namesWas = {}; e.types = { [mac(1)]: 'phone', [mac(2)]: 'phone', [mac(3)]: 'phone' }; await look(); await look(); e.log = [];
  cloud.left = [3]; await look(); await look();
  assert.match((await say('Missions Phone', 'left')).done, /was called "Kid-3" and is Missions Phone now/); assert.strictEqual(cloud.nick[3], 'Missions Phone'); assert.strictEqual(e.log[0].name, 'Missions Phone');
  assert.match((await say('Missions Phone', 'left')).done, /already/);
  assert.match((await say('Mums iPhone', 'leaving_soon')).done, /watching/); cloud.left = [2, 3]; await look(); assert.ok(e.whose); await look();
  assert.deepStrictEqual([cloud.nick[2], e.whose, bridge().state.whoseSaid.title], ['Mums iPhone', undefined, 'Mums iPhone']);
  cloud.nick = {}; e.names = {}; cloud.left = []; await look(); e.names = {}; await look();
  const r = await say('Zeals Phone', 'arrived'); assert.strictEqual(r.phones.length, 2); assert.strictEqual(cloud.nick[2], undefined);
  await say('Zeals Phone', 'arrived', mac(2)); assert.strictEqual(cloud.nick[2], 'Zeals Phone'); await look(); assert.strictEqual(row(2).name, 'Zeals Phone');
});

for (const sync of [false, true]) test('a phone with a new address: name, group and room come along, and an old address is known again by itself' + (sync ? ' (same groups as eero)' : ''), async () => {
  cloud.black = []; cloud.left = []; cloud.off = false; cloud.paused = {}; cloud.profile.paused = false; cloud.profile.devices = [1].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) }));
  Object.assign(e, { sync, names: {}, namesWas: {}, moved: {}, bl: {}, log: [], rooms: { [mac(1)]: 'Study' }, types: { [mac(1)]: 'phone', [mac(3)]: 'phone' }, always: {}, groups: [Object.assign({ id: 'p1', name: 'Kids', macs: [mac(1)] }, sync ? { profileUrl: cloud.profile.url } : {})] });
  if (e.guard) e.guard.held = {}; cloud.nick = { 1: 'Missions Phone' }; cloud.gone = [1]; await look();
  const row = (n) => bridge().state.clients.find((c) => c.mac === mac(n)), settle = async () => { for (let i = 0; i < 40 && !(cloud.nick[1] === 'Missions Phone'); i++) await wait(100); await look(); };
  assert.strictEqual(row(1).connected, false);
  if (sync) await reg.action('eero-account', 'samePhone', { mac: mac(3), was: mac(1) }); else await reg.action('eero-account', 'renameClient', { mac: mac(3), name: 'Mission\'s phone' }); // named the same: that is enough
  await look(); assert.deepStrictEqual([row(3).name, row(3).room, e.groups[0].macs.includes(mac(3)), row(1), cloud.nick], ['Missions Phone', 'Study', true, undefined, { 1: 'Missions Phone (old address)', 3: 'Missions Phone' }]);
  assert.strictEqual(cloud.profile.devices.length, sync ? 2 : 1); assert.deepStrictEqual(e.moved, { [mac(1)]: mac(3) });
  cloud.gone = []; await look(); await wait(100); assert.deepStrictEqual(e.moved, { [mac(1)]: mac(3) }, 'both here at once: left alone');
  cloud.gone = [3]; await look(); await settle(); assert.deepStrictEqual([e.moved, row(1).name, row(3), row(1).room], [{ [mac(3)]: mac(1) }, 'Missions Phone', undefined, 'Study']);
  cloud.gone = [];
});

test('a phone that swaps its address at home: followed by itself only when nothing else fits, and it stays in its blocked group', async () => {
  const { surelyIs } = eero._test, at = Date.now(), min = (n) => new Date(at + n * 60000).toISOString(), gs = [{ id: 'k', macs: ['da:1'] }];
  const me = { mac: 'da:9', host: 'iPhone-4', isNew: true, connected: true, private: true, type: 'phone' }, zeal = { mac: 'da:1', name: 'Zeals Phone', nickname: 'Zeals Phone', host: 'iphone', type: 'phone', private: true, connected: false, lastSeen: min(-1) };
  assert.strictEqual(surelyIs([me, zeal], me, at, gs), zeal);
  for (const o of [{ connected: true }, { lastSeen: min(-8) }, { lastSeen: min(-90) }, { nickname: '' }, { host: 'galaxy' }]) assert.strictEqual(surelyIs([me, Object.assign({}, zeal, o)], me, at, gs), null, JSON.stringify(o));
  assert.strictEqual(surelyIs([me, zeal], me, at, []), null, 'in no group: asked first'); assert.strictEqual(surelyIs([me, zeal, Object.assign({}, zeal, { mac: 'da:2', lastSeen: min(-6) })], me, at, gs), null, 'two could be it: asked first');
  // The whole way: it swaps while it has internet.
  Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, types: { [mac(1)]: 'phone', [mac(2)]: 'computer', [mac(3)]: 'phone' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
  const row = () => { const c = bridge().state.clients.find((x) => x.mac === mac(3)); return [c.name, c.isNew, !!(c.paused || c.blockedOther || c.listed), e.groups[0].macs.includes(mac(3))]; };
  const fresh = () => { cloud.paused[3] = true; delete e.guard.known[mac(3)]; e.guard.held = { [mac(3)]: Date.now() }; };
  cloud.gone = []; cloud.black = []; cloud.nick = { 1: 'Zeals Phone' }; cloud.paused = {}; cloud.kid = 'iPhone'; await look();
  cloud.gone = [1]; cloud.seen = { 1: new Date().toISOString() }; fresh(); await look();
  for (let i = 0; i < 80 && !String((e.whoseSaid || {}).text).includes('Kids'); i++) await wait(100); await look(); assert.deepStrictEqual(row(), ['Zeals Phone', false, false, true]);
  await reg.action('eerogroup-p1', 'power', false); await look(); assert.strictEqual(row()[2], true, 'blocked with its group');
  // Said by hand while the group is blocked: never let on in between.
  Object.assign(e, { names: {}, moved: {}, bl: {}, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] }); cloud.black = []; cloud.nick = { 1: 'Zeals Phone' }; cloud.seen = {}; await look();
  await reg.action('eerogroup-p1', 'power', false); fresh(); await look(); cloud.let = []; await reg.action('eero-account', 'samePhone', { mac: mac(3), was: mac(1) }); await look();
  assert.deepStrictEqual([row(), cloud.let.includes('3')], [['Zeals Phone', false, true, true], false]);
  // One phone blocked on its own: still blocked at its new address.
  Object.assign(e, { names: {}, moved: {}, bl: {}, groups: [{ id: 'p1', name: 'Kids', macs: [] }] }); cloud.black = []; cloud.nick = { 1: 'Zeals Phone' }; cloud.gone = []; cloud.paused = {}; await look();
  await reg.action('eero-account', 'pauseClient', { mac: mac(1), paused: true }); cloud.gone = [1]; fresh(); await look(); cloud.let = [];
  await reg.action('eero-account', 'samePhone', { mac: mac(3), was: mac(1) }); await look(); assert.deepStrictEqual([row(), cloud.let.includes('3')], [['Zeals Phone', false, true, false], false]);
});

test('one phone, one tile: doubles of the same name go, the group stays right, and unblocking it also frees its old address', async () => {
  Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, types: { [mac(1)]: 'phone', [mac(2)]: 'phone', [mac(3)]: 'phone' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
  e.guard.held = {}; for (const n of [1, 2, 3]) e.guard.known[mac(n)] = 1;
  cloud.black = []; cloud.paused = {}; cloud.let = null; cloud.kid = 'iPhone'; cloud.gone = [1, 2]; cloud.seen = {}; cloud.nick = { 1: 'Zeals Phone', 2: 'Zeal\'s phone', 3: 'Zeals phone' };
  const tiles = () => bridge().state.clients.filter((c) => /^zeal/i.test(c.name)).map((c) => c.mac);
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
  assert.deepStrictEqual(["Zeal's iPhone", 'Zeals-iPhone', 'Zeals Phone', 'iPhone-4', 'iPhone', 'iPhone 13 Pro Max'].map(ownName), ['zeal', 'zeal', 'zeal', '', '', '']);
  const p = (o) => Object.assign({ type: 'phone', private: true, connected: false, nickname: 'x' }, o), zeal = p({ mac: 'da:1', name: 'Zeals Phone', host: 'iphone' }), mission = p({ mac: 'da:2', name: 'Missions Phone', host: 'iPhone-4' });
  const oppo = p({ mac: 'da:3', name: 'Dads phone', host: 'OPPO-Find-N3' }), me = (host) => ({ mac: 'da:9', name: host, host, isNew: true, connected: true, private: true, type: 'phone' }), on = (c) => Object.assign({}, c, { connected: true });
  const who = (rows, host, apart, again, near) => (itIs(rows, me(host), apart || {}, again, near, gs) || {}).name;
  assert.strictEqual(who([zeal, mission], 'iPhone-4'), 'Missions Phone', 'days later, whoever else is away'); assert.strictEqual(who([zeal, mission], 'iPhone'), 'Zeals Phone');
  assert.strictEqual(who([zeal, mission], 'Sarahs-iPhone'), undefined); assert.strictEqual(who([zeal], 'Zeals-iPhone'), 'Zeals Phone', 'by the name given here');
  assert.strictEqual(who([on(zeal), mission], 'iPhone'), undefined, 'that one is still here: wait'); assert.strictEqual(who([zeal, mission], 'iPhone', { 'da:1': 1 }), undefined, 'both were here at once');
  assert.strictEqual(who([zeal], 'iPhone', {}, 5), undefined, 'it was here before itself'); assert.strictEqual(who([zeal, mission], 'iPhone', {}, 0, ['Missions Phone']), undefined, 'the other one dropped off just now');
  const mum = p({ mac: 'da:4', name: 'Mums iPhone', host: 'iPhone' }); assert.strictEqual(who([on(zeal), mum], 'iPhone', { 'da:1': 1 }), undefined, 'in no group and only called iPhone: asked');
  const clue = (rows, host, again, near, apart) => { const c = clueFor(rows, me(host), at, again, near, apart || {}); return [c.text, c.could]; };
  assert.deepStrictEqual(clue([on(zeal), on(mission), oppo], 'iPhone', 0, null, { 'da:1': 1, 'da:2': 1 }), ['Someone new: Zeals Phone and Missions Phone are both here as well', []]);
  assert.deepStrictEqual(clue([on(zeal), mission], 'iPhone', 0, null, { 'da:1': 1 }), ['Someone new, or Missions Phone with a new address, as that one isn\'t here now', ['da:2']]);
  assert.match(clue([on(zeal), on(mission)], 'iPhone')[0], /^Checking/); assert.match(clue([zeal, mission], 'iPhone', 0, ['Zeals Phone'])[0], /^Probably Zeals Phone .* dropped off just as/);
  assert.match(clue([on(zeal)], 'iPhone', at - 86400000, null, { 'da:1': 1 })[0], /^It was here before, last .+ at .+\. A visitor: Zeals Phone is here as well$/);
});

test('Missions phone comes home at a new address: it is Missions phone by itself, one tile, and put right if there are two after all', async () => {
  Object.assign(e, { sync: false, names: {}, namesWas: {}, moved: {}, bl: {}, log: [], cleared: {}, auto: {}, whoseSaid: null, types: { [mac(1)]: 'phone', [mac(2)]: 'computer', [mac(3)]: 'phone' }, groups: [{ id: 'p1', name: 'Kids', macs: [mac(1)] }] });
  const rows = () => bridge().state.clients.filter((c) => c.mac !== mac(2)).map((c) => [c.mac, c.name, !!c.isNew, !!c.paused]), until = async (f) => { for (let i = 0; i < 80 && !f(); i++) await wait(100); await look(); };
  cloud.black = []; cloud.let = null; cloud.kid = 'iPhone-4'; cloud.nick = { 1: 'Missions Phone' }; cloud.paused = { 3: true }; cloud.gone = [1]; cloud.seen = { 1: new Date(Date.now() - 9 * 3600000).toISOString() };
  e.guard.known = { [mac(1)]: 1, [mac(2)]: 1 }; e.guard.held = { [mac(3)]: Date.now() - 3600000 }; e.guard.again = {}; e.guard.apart = {}; await look();
  await until(() => (e.auto || {})[mac(3)]); assert.deepStrictEqual([rows(), e.groups[0].macs.includes(mac(3)), e.whoseSaid.title, bridge().state.clients.find((c) => c.mac === mac(3)).auto], [[[mac(3), 'Missions Phone', false, false]], true, 'Missions Phone', true]);
  // The real one turns up: for a moment nothing, and after some minutes together they are two.
  cloud.gone = []; await look(); assert.ok(e.auto[mac(3)].both); await wait(100); await look(); assert.ok(e.auto[mac(3)]);
  e.auto[mac(3)].both -= 13 * 60000; await look(); await until(() => !e.auto[mac(3)] && /two phones/.test(e.whoseSaid.text));
  assert.deepStrictEqual([rows().sort(), e.groups[0].macs, e.moved], [[[mac(1), 'Missions Phone', false, false], [mac(3), 'iPhone-4', true, true]], [mac(1)], {}]);
  await wait(100); await look(); assert.deepStrictEqual([e.auto, rows().length], [{}, 2], 'and not taken for it again');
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
    await start({}, { ip: null }); await look(); assert.deepStrictEqual([says(), await later()], [[true, false], [true, false]], 'no address yet: it could be the tablet, so only the card');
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
    cloud.extra = [{ n: 7, device_type: 'generic' }, { n: 8, device_type: 'generic', manufacturer: 'Samsung' }, { n: 9, device_type: 'phone' }]; await look();
    assert.deepStrictEqual([7, 8, 9].map((n) => bridge().state.clients.find((c) => c.mac === mac(n)).name), ['Unknown device (00:07)', 'Samsung', 'Phone (00:09)']);
  } finally { cloud.extra = null; }
});
