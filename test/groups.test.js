'use strict';
// One device in several internet groups: blocked as soon as one of them is, let back when none is any more. Also when the groups are the eero app's Profiles, where a device can be in one only.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_EERO_GONE_MS = '1'; process.env.HUB_EERO_SLOW_MS = '20'; process.env.HUB_EERO_LEFT_MS = '0'; process.env.HUB_EERO_LAG_MS = '0';
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-groups-')); process.env.HUB_EERO_ME = '0'; process.env.HUB_EERO_ITS = '';
const net = require('../core/net'), store = require('../core/store'), mdns = require('../discovery/mdns');
const N = '/2.2/networks/7', mac = (n) => (n === 1 || n === 5 ? 'aa' : '00') + ':00:00:00:00:0' + n, num = (s) => Number(String(s).slice(-1));
const NAMES = { 1: 'Mias phone', 2: 'Mias iPad', 3: 'Leos phone', 4: 'Lounge TV', 5: 'iphone' };

// A small eero: one it blocks is gone from its devices and from its Profile; one put into a Profile is taken out of the others.
const cloud = { black: [], paused: {}, profiles: [], next: 1 };
net.request = async (method, url, opts) => {
  const p = url.replace(/^https?:\/\/[^/]+/, ''), out = (data) => ({ status: 200, body: JSON.stringify({ meta: {}, data }) }), body = (opts || {}).body, prof = cloud.profiles.find((x) => x.url === p);
  const shown = (x) => ({ url: x.url, name: x.name, paused: x.paused, devices: x.has.map((n) => ({ url: N + '/devices/' + n, mac: mac(n) })) });
  if (p === '/2.2/account') return out({ networks: { data: [{ url: N }] } });
  if (p === N) return out({ name: 'Home' });
  if (p === N + '/devices') return out((cloud.here || [1, 2, 3, 4]).filter((n) => !cloud.black.includes(mac(n))).map((n) => ({ url: N + '/devices/' + n, mac: mac(n), hostname: NAMES[n], nickname: NAMES[n], connected: !(cloud.here && n === 1), paused: !!cloud.paused[n] || cloud.profiles.some((x) => x.paused && x.has.includes(n)) })));
  if (p === N + '/profiles' && method === 'GET') return out(cloud.profiles.map(shown));
  if (p === N + '/profiles') { cloud.profiles.push({ url: N + '/profiles/' + cloud.next++, name: body.name, paused: false, has: [] }); return out({}); }
  if (p === N + '/blacklist' && method === 'GET') return out(cloud.black.map((m) => ({ mac: m })));
  if (p === N + '/blacklist') { const m = new URLSearchParams(body).get('mac'); cloud.black.push(m); for (const x of cloud.profiles) x.has = x.has.filter((n) => mac(n) !== m); return out({}); }
  if (method === 'DELETE' && p.startsWith(N + '/blacklist/')) cloud.black = cloud.black.filter((m) => m !== p.split('/').pop());
  else if (method === 'DELETE' && prof) cloud.profiles = cloud.profiles.filter((x) => x !== prof);
  else if (method === 'PUT' && prof) {
    if (body.name) prof.name = body.name; if ('paused' in body) prof.paused = body.paused;
    if (body.devices) { const has = body.devices.map((d) => num(d.url)).filter((n) => !cloud.black.includes(mac(n))); for (const x of cloud.profiles) x.has = x === prof ? has : x.has.filter((n) => !has.includes(n)); }
  } else if (method === 'PUT' && 'paused' in body) cloud.paused[num(p)] = body.paused;
  else if (method === 'GET' && /\/devices\/(00|aa):/.test(p)) return out({ paused: !!cloud.paused[num(p)] });
  return out({});
};
mdns.whoAt = async () => null; mdns.ownAt = async () => null; mdns.stillAt = async () => null;
const eero = require('../adapters/eero'), { Registry } = require('../core/registry');
let e, reg;
const look = async (n) => { for (let i = 0; i < (n || 1); i++) await reg.refresh(reg.get('eero-account'), true); };
const group = (name) => e.groups.find((g) => g.name === name), tile = (name) => reg.get('eerogroup-' + group(name).id), inIt = (name) => group(name).macs.map(num).sort();
const act = (action, value) => reg.action('eero-account', action, value), flip = async (name, on) => { const r = await reg.action(tile(name).id, 'power', on); await look(); return r; };
// Who has no internet, however eero does it.
const shut = () => [1, 2, 3, 4, 5].filter((n) => cloud.black.includes(mac(n)) || cloud.paused[n] || cloud.profiles.some((x) => x.paused && x.has.includes(n)));
async function begin(sync) {
  Object.assign(cloud, { black: [], paused: {}, profiles: [], next: 1, here: null });
  e = store.load().eero = { token: 't', groups: [], sync: false, sameOnce: true, nintendoOnce: true, kidsOnce: true, afresh: true, openUp2: [] };
  reg = new Registry({ eero }); reg.upsert({ id: 'eero-account', adapter: 'eero', kind: 'bridge', name: 'eero', caps: [], config: {}, state: {} });
  await look();
  await act('saveGroup', { name: 'Kids', macs: [1, 2, 3].map(mac) });
  await act('saveGroup', { name: 'Mia', macs: [1, 2].map(mac) });
  if (sync) await act('syncGroups', true);
  await look(2);
}

for (const sync of [false, true]) {
  const how = sync ? ' (matched with the eero app)' : ' (groups of the hub alone)';
  test('in two groups: blocked with either, and let back once neither is blocked' + how, async () => {
    await begin(sync);
    assert.deepStrictEqual([inIt('Kids'), inIt('Mia')], [[1, 2, 3], [1, 2]]);
    if (sync) assert.deepStrictEqual(cloud.profiles.map((x) => [x.name, x.has]), [['Kids', [1, 2, 3]], ['Mia', []]], 'the eero app shows it in the first one');
    await flip('Mia', false); assert.deepStrictEqual([shut(), tile('Mia').state.on, tile('Kids').state.on], [[1, 2], false, true], 'only hers');
    await flip('Mia', true); await look(2); assert.deepStrictEqual([shut(), inIt('Kids'), inIt('Mia')], [[], [1, 2, 3], [1, 2]]);
    if (sync) assert.deepStrictEqual(cloud.profiles.map((x) => x.has.slice().sort()), [[1, 2, 3], []], 'back in the eero app\'s group too');
    // Both blocked; one of them let back: hers stay blocked, and the hub says why.
    await flip('Kids', false); await flip('Mia', false); assert.deepStrictEqual(shut(), [1, 2, 3]);
    const r = await flip('Kids', true); await look(2);
    assert.deepStrictEqual([shut(), tile('Kids').state.on, tile('Mia').state.on], [[1, 2], true, false]);
    assert.match(r.note, /Kids is unblocked\. Mias \w+ and Mias \w+ stay blocked, because Mia is still blocked\./);
    await flip('Mia', true); await look(2); assert.deepStrictEqual([shut(), e.bl], [[], {}]);
    // The other way round.
    await flip('Mia', false); await flip('Kids', false); await flip('Mia', true); await look(2); assert.deepStrictEqual([shut(), tile('Mia').state.on, tile('Kids').state.on], [[1, 2, 3], true, false]);
    await flip('Kids', true); await look(2); assert.deepStrictEqual([shut(), inIt('Kids'), inIt('Mia'), e.bl], [[], [1, 2, 3], [1, 2], {}]);
  });

  test('picked for one device: in exactly those groups, also while one of them is blocked' + how, async () => {
    await begin(sync);
    const id = (name) => group(name).id;
    await act('inGroups', { mac: mac(4), groupIds: [id('Mia'), id('Kids')], newName: 'Screens' }); await look(2);
    assert.deepStrictEqual([inIt('Kids'), inIt('Mia'), inIt('Screens')], [[1, 2, 3, 4], [1, 2, 4], [4]]);
    await flip('Screens', false); assert.deepStrictEqual(shut(), [4]); await flip('Kids', false); await flip('Screens', true); await look(1); assert.deepStrictEqual(shut(), [1, 2, 3, 4]);
    // Out of the blocked one: it has internet again, and is still in the other two.
    await act('inGroups', { mac: mac(4), groupIds: [id('Screens'), id('Mia')] }); await look(3);
    assert.deepStrictEqual([shut(), inIt('Kids'), inIt('Mia'), inIt('Screens')], [[1, 2, 3], [1, 2, 3], [1, 2, 4], [4]]);
    await flip('Kids', true); await look(2); assert.deepStrictEqual(shut(), []);
    // Into one that is blocked: blocked as well, whichever of its groups that is.
    await flip('Kids', false); await act('inGroups', { mac: mac(4), groupIds: ['Screens', 'Kids'].map(id) }); await look(2); assert.deepStrictEqual([shut(), inIt('Mia')], [[1, 2, 3, 4], [1, 2]]);
    await flip('Kids', true); await act('inGroups', { mac: mac(4), groupIds: [] }); await look(2); assert.deepStrictEqual([shut(), inIt('Kids'), inIt('Mia'), inIt('Screens')], [[], [1, 2, 3], [1, 2], []]);
    await assert.rejects(act('inGroups', { mac: mac(4), groupIds: ['nope'] }), /Group not found/);
  });

  test('ticked in a second group: it stays in the first; a group can lose one, or go, and the other keeps it' + how, async () => {
    await begin(sync);
    await act('saveGroup', { name: 'Phones', macs: [1, 3].map(mac) }); await look(2);
    assert.deepStrictEqual([inIt('Kids'), inIt('Mia'), inIt('Phones')], [[1, 2, 3], [1, 2], [1, 3]]);
    await act('saveGroup', { id: group('Kids').id, name: 'Kids', macs: [2, 3].map(mac) }); await look(3); assert.deepStrictEqual([inIt('Kids'), inIt('Mia'), inIt('Phones')], [[2, 3], [1, 2], [1, 3]]);
    await flip('Phones', false); assert.deepStrictEqual(shut(), [1, 3]);
    await act('deleteGroup', group('Kids').id); await look(3); assert.deepStrictEqual([inIt('Mia'), inIt('Phones'), shut()], [[1, 2], [1, 3], [1, 3]]);
    await flip('Phones', true); await look(2); assert.deepStrictEqual(shut(), []);
    await flip('Mia', false); assert.deepStrictEqual(shut(), [1, 2]); await flip('Mia', true); await look(2); assert.deepStrictEqual([shut(), e.bl], [[], {}]);
    // A device can't be let back by itself while one of its groups is blocked, and then only out of that one.
    if (!sync) return;
    await flip('Mia', false); await assert.rejects(act('pauseClient', { mac: mac(1), paused: false }), /whole group Mia is blocked/); await flip('Mia', true); await look(1);
    await act('syncGroups', false); await look(2); assert.deepStrictEqual([inIt('Mia'), inIt('Phones')], [[1, 2], [1, 3]], 'matching off: every group stays as it was'); assert.ok(!e.groups.some((g) => g.also));
  });

  test('a phone with a new Wi-Fi address comes back into every group it was in' + how, async () => {
    await begin(sync); cloud.here = [1, 2, 3, 4, 5]; await look();
    await act('samePhone', { mac: mac(5), was: mac(1) }); await look(3);
    for (const name of ['Kids', 'Mia']) assert.ok(inIt(name).includes(5), name);
    await flip('Mia', false); assert.ok(shut().includes(5) && !shut().includes(3)); await flip('Mia', true); await look(2);
    await flip('Kids', false); assert.ok(shut().includes(5)); await flip('Kids', true); await look(2); assert.deepStrictEqual(shut(), []);
  });
}

test('from the list of blocked devices: it keeps the groups it has, and one more can be picked', async () => {
  for (const sync of [false, true]) {
    await begin(sync); await act('saveGroup', { name: 'Screens', macs: [mac(4)] }); await look();
    await act('pauseClient', { mac: mac(1), paused: true }); await look(); assert.deepStrictEqual(shut(), [1]);
    await act('letIn', { items: [{ mac: mac(1), keep: true }] }); await look(3); assert.deepStrictEqual([shut(), inIt('Kids'), inIt('Mia'), inIt('Screens')], [[], [1, 2, 3], [1, 2], [4]]);
    await act('pauseClient', { mac: mac(1), paused: true }); await look();
    await act('letIn', { items: [{ mac: mac(1), groupId: group('Screens').id }] }); await look(3); assert.deepStrictEqual([shut(), inIt('Kids'), inIt('Mia'), inIt('Screens')], [[], [1, 2, 3], [1, 2], [1, 4]]);
    if (sync) assert.deepStrictEqual(cloud.profiles.map((x) => x.has.slice().sort()), [[1, 2, 3], [], [4]]);
    await flip('Mia', false); await assert.rejects(act('letIn', { items: [{ mac: mac(1), keep: true }] }), /Mia is blocked right now/);
  }
});
