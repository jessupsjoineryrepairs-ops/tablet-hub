'use strict';
// eero is read again every so often, and one read takes seconds. What is switched meanwhile, here or in the eero app, must win from what that read still says.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_EERO_GONE_MS = '1'; process.env.HUB_EERO_SLOW_MS = '20'; process.env.HUB_EERO_OPEN_UNTIL = String(Date.now() + 3600000);
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-eero-'));
const net = require('../core/net'), store = require('../core/store');
const N = '/2.2/networks/7', mac = (n) => 'aa:00:00:00:00:0' + n, wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A small eero in memory. hold: a promise the answers to reads wait for, after the answer was made up (so it is old by then).
const cloud = { black: [], paused: {}, profile: { url: N + '/profiles/1', name: 'Kids', paused: false, devices: [1, 2].map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })) }, hold: null, reads: 0 };
net.request = async (method, url, opts) => {
  const p = url.replace(/^https?:\/\/[^/]+/, ''), out = (data) => ({ status: 200, body: JSON.stringify({ meta: {}, data }) });
  const devs = [1, 2, 3].filter((n) => !cloud.black.includes(mac(n)) && !(cloud.away && n < 3)).map((n) => ({ url: N + '/devices/' + n, mac: mac(n), hostname: 'Kid-' + n, nickname: (cloud.nick || {})[n], connected: true, ip: '10.9.9.' + n, paused: !!cloud.paused[n], blacklisted: !!(cloud.mark || {})[n] }));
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
  else if (method === 'PUT') { const n = p.slice(-1); if ('paused' in opts.body) cloud.paused[n] = opts.body.paused; if (opts.body.nickname && !cloud.busy) (cloud.nick = cloud.nick || {})[n] = opts.body.nickname; }
  else if (method === 'GET' && /\/devices\/aa:/.test(p)) r = out({ nickname: (cloud.nick || {})[p.slice(-1)] });
  if (method === 'GET' && p === N + '/blacklist' && cloud.hold) await cloud.hold; // the last thing it reads
  return r;
};
const eero = require('../adapters/eero'), { Registry } = require('../core/registry');
const e = store.load().eero = { token: 't', groups: [{ id: 'p1', name: 'Kids', macs: [mac(1), mac(2)], profileUrl: cloud.profile.url }], sync: true };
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
