'use strict';
// eero Wi-Fi: log in with your eero account (a code is sent by email or text), then make
// groups of devices (e.g. "Kids: phone + Mac") and switch their internet on or off.
// "Internet off" uses eero's own pause: the devices stay on the Wi-Fi (so smart devices can
// still be controlled from this hub) but can't reach the internet.
// eero has no official API; this uses the same calls as the eero app (as Home Assistant does).

const crypto = require('crypto');
const net = require('../core/net');
const store = require('../core/store');

const API = process.env.HUB_EERO_API || 'https://api-user.e2ro.com';
const ACCOUNT_ID = 'eero-account';

function eeroData() {
  const db = store.load();
  db.eero = db.eero || { token: null, pendingToken: null, groups: [] };
  return db.eero;
}

async function call(method, path, body, tokenOverride) {
  const e = eeroData();
  const token = tokenOverride === 'none' ? null : (tokenOverride || e.token);
  const opts = { body, timeout: 10000, headers: { Accept: 'application/json', 'User-Agent': 'WallTabletHub/1.0' } };
  if (token) opts.headers.Cookie = 's=' + token;
  let r = await net.request(method, API + path, opts);
  let j = safeJson(r.body);
  // Session needs refreshing: get a new token and try again once.
  if (r.status === 401 && e.token && !tokenOverride && j && j.meta && /session/.test(j.meta.error || '')) {
    const rr = await net.request('POST', API + '/2.2/login/refresh', { body: {}, headers: { Cookie: 's=' + e.token } });
    const rj = safeJson(rr.body);
    if (rr.status === 200 && rj && rj.data && rj.data.user_token) {
      e.token = rj.data.user_token;
      store.save();
      opts.headers.Cookie = 's=' + e.token;
      r = await net.request(method, API + path, opts);
      j = safeJson(r.body);
    }
  }
  if (r.status === 401) {
    const err = new Error('eero login has expired. Connect eero again in Settings.');
    err.loggedOut = true;
    throw err;
  }
  if (r.status < 200 || r.status >= 300 || !j) {
    throw new Error('eero said: ' + ((j && j.meta && (j.meta.error || j.meta.code)) || r.status));
  }
  return j.data;
}
function safeJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }

function clientName(c) { return c.nickname || c.hostname || c.display_name || c.model_name || c.manufacturer || c.mac; }
function macKey(mac) { return String(mac || '').toLowerCase(); }

async function load(bridge) {
  const account = await call('GET', '/2.2/account');
  const nets = (account.networks && account.networks.data) || [];
  if (!nets.length) throw new Error('No eero network on this account');
  const netUrl = (nets.find((n) => n.url === bridge.config.networkUrl) || nets[0]).url;
  bridge.config.networkUrl = netUrl;
  bridge.config.networkId = netUrl.split('/').pop();
  const network = await call('GET', netUrl);
  const res = network.resources || {};
  const clients = await call('GET', res.devices || netUrl + '/devices');
  const profiles = res.profiles ? await call('GET', res.profiles).catch(() => []) : [];
  return { network, clients: clients || [], profiles: profiles || [] };
}

function groupDevice(bridge, g, clientsByMac) {
  const members = g.macs.map((m) => clientsByMac[m]).filter(Boolean);
  const paused = members.filter((c) => c.paused).length;
  return {
    id: 'eerogroup-' + g.id, adapter: 'eero', kind: 'internet', parentId: bridge.id, name: g.name,
    caps: ['onoff'], config: { groupId: g.id },
    info: { model: 'Wi-Fi group', members: members.map(clientName), missing: g.macs.length - members.length },
    state: { on: members.length ? paused < members.length : true, paused, total: members.length },
  };
}

module.exports = {
  name: 'eero',
  label: 'eero',
  account: true,
  minRefreshMs: 60000,
  // Children not returned by refresh (a deleted group, hidden eero profiles) are removed.
  pruneChildren: true,
  loginFields: [{ key: 'login', label: 'eero account email or phone number (with country code, e.g. +44…)', type: 'email' }],

  isConnected() { return !!eeroData().token; },

  // Step 1: eero sends a code by email or text.
  async login(fields) {
    const login = String((fields && fields.login) || '').trim();
    if (!login) throw new Error('Enter your eero email or phone number');
    const d = await call('POST', '/2.2/login', { login }, 'none');
    eeroData().pendingToken = d.user_token;
    store.save();
    return { step: 'code', message: 'eero has sent a code to ' + login + '. Enter it here.' };
  },

  // Step 2: the code. Returns the account "bridge" device to add.
  async verify(code) {
    const e = eeroData();
    if (!e.pendingToken) throw new Error('Start again: enter your email or phone first');
    await call('POST', '/2.2/login/verify', { code: String(code || '').trim() }, e.pendingToken);
    e.token = e.pendingToken;
    e.pendingToken = null;
    store.save();
    return {
      id: ACCOUNT_ID, adapter: 'eero', kind: 'bridge', name: 'eero Wi-Fi', caps: [],
      info: { model: 'eero account' }, needs: null,
    };
  },

  disconnect() {
    const e = eeroData();
    e.token = null; e.pendingToken = null;
    store.save();
  },

  async refresh(dev) {
    if (dev.parentId) return; // groups are refreshed by the account
    if (!eeroData().token) { dev.needs = 'account'; return; }
    let data;
    try { data = await load(dev); } catch (e) { if (e.loggedOut) dev.needs = 'account'; throw e; }
    dev.needs = null;
    const byMac = {};
    for (const c of data.clients) byMac[macKey(c.mac)] = c;
    dev.state = {
      network: data.network.name,
      clients: data.clients.map((c) => ({
        mac: macKey(c.mac), name: clientName(c), ip: c.ip, connected: !!c.connected, paused: !!c.paused,
        maker: c.manufacturer || '', type: c.device_type || '', profile: c.profile ? c.profile.name : null,
      })).sort((a, b) => (b.connected - a.connected) || a.name.localeCompare(b.name)),
      groups: eeroData().groups,
      profiles: data.profiles.map((p) => p.name),
      showProfiles: !!eeroData().showProfiles,
    };
    const children = eeroData().groups.map((g) => groupDevice(dev, g, byMac));
    // The Profiles made in the eero app are left out unless asked for: the hub's own groups replace them.
    if (eeroData().showProfiles) for (const p of data.profiles) {
      children.push({
        id: 'eeroprofile-' + String(p.url).split('/').pop(), adapter: 'eero', kind: 'internet', parentId: dev.id,
        name: p.name, caps: ['onoff'], config: { profileUrl: p.url },
        info: { model: 'eero profile', members: (p.devices || []).map(clientName) }, state: { on: !p.paused },
      });
    }
    return children;
  },

  async action(dev, action, value, ctx) {
    const bridge = dev.parentId ? ctx.parent : dev;
    if (!bridge) throw new Error('Connect eero in Settings first');
    const netPath = '/2.3/networks/' + bridge.config.networkId;
    const pause = (mac, paused) => call('PUT', netPath + '/devices/' + mac, { paused });

    if (action === 'power' && dev.config.groupId) {
      const g = eeroData().groups.find((x) => x.id === dev.config.groupId);
      if (!g) throw new Error('Group not found');
      for (const mac of g.macs) await pause(mac, !value);
      return;
    }
    if (action === 'power' && dev.config.profileUrl) {
      await call('PUT', dev.config.profileUrl, { paused: !value });
      return;
    }
    if (action === 'pauseClient') {
      await pause(macKey(value.mac), !!value.paused);
      return;
    }
    if (action === 'saveGroup') {
      const v = value || {};
      const name = String(v.name || '').trim().slice(0, 40);
      if (!name) throw new Error('Give the group a name');
      const groups = eeroData().groups;
      let g = v.id && groups.find((x) => x.id === v.id);
      if (!g) { g = { id: crypto.randomBytes(4).toString('hex') }; groups.push(g); }
      g.name = name;
      g.macs = (v.macs || []).map(macKey);
      store.save();
      return;
    }
    if (action === 'showProfiles') {
      eeroData().showProfiles = !!value;
      store.save();
      return;
    }
    if (action === 'deleteGroup') {
      const e = eeroData();
      e.groups = e.groups.filter((x) => x.id !== value);
      store.save();
      return { removeChild: 'eerogroup-' + value };
    }
    throw new Error('Unknown action ' + action);
  },
};
