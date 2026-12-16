'use strict';
// Only keys that really mean "this device is blocked" (not ad-blocking, threat blocking, schedules...).
const BLOCK_KEY = /^(blacklisted|blocked|is_blocked|device_blocked|blocked_by_\w+)$/i;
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

// Phones use a random "private" address per network, so the same iPhone can show up many times. Those addresses have bit 2 of the first byte set.
function isPrivate(mac) { const h = parseInt(String(mac || '').slice(1, 2), 16); return !isNaN(h) && (h & 2) === 2; }
function clientName(c) { return c.nickname || c.hostname || c.display_name || c.model_name || c.manufacturer || c.mac; }
function typeLabel(t) { t = String(t || '').replace(/_/g, ' '); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; }
// Offline private-address copies of the same name are old addresses of one device: show them as one row, blocking all of them together.
function dedupe(list) {
  const out = [], seen = {};
  for (const c of list) {
    if (c.private && !c.connected && !c.renamed) {
      const k = c.name + '|' + c.maker;
      if (seen[k]) { seen[k].others.push(c.mac); seen[k].copies++; continue; }
      c.others = []; c.copies = 1; seen[k] = c;
    }
    out.push(c);
  }
  return out;
}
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

function netInfo(n) {
  const sp = n.speed || {}, h = (n.health && n.health.internet) || {};
  const f = (x) => (x && x.value != null ? Math.round(x.value) + ' ' + (x.units || 'Mbps') : null);
  return { status: h.status || null, down: f(sp.down), up: f(sp.up), isp: (n.isp_info && n.isp_info.isp) || (n.isp && n.isp.name) || null,
    eeros: (n.eeros && (n.eeros.count != null ? n.eeros.count : (n.eeros.data || []).length)) || null };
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
  minRefreshMs: 60000, // each check is several eero requests through the helper program; every 15 s was too heavy for the 2 GB tablet (opening the Internet page still re-reads at once)
  // Children not returned by refresh (a deleted group, hidden eero profiles) are removed.
  pruneChildren: true,
  loginFields: [{ key: 'login', label: 'eero account email or phone number (with country code, e.g. +44…)', type: 'email' }],

  isConnected() { return !!eeroData().token; },

  // The hub restarts often on the small tablet: bring back the last device list straight away, so the Internet page is never empty.
  restoreState() {
    const e = eeroData();
    return e.cache ? Object.assign({}, e.cache, { groups: e.groups, stale: true }) : {};
  },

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
    // Blocked in the eero app in some other way than "pause" (e.g. a blocked device, or its profile paused): any true flag with block/paus/black in its name.
    const flagged = (o) => Object.keys(o || {}).filter((k) => BLOCK_KEY.test(k) && o[k] === true);
    const profPaused = {};
    for (const p of data.profiles) if (flagged(p).length) profPaused[p.name] = true;
    const byMac = {};
    for (const c of data.clients) byMac[macKey(c.mac)] = c;
    dev.state = {
      network: data.network.name,
      net: netInfo(data.network),
      clients: dedupe(data.clients.map((c) => {
        const mac = macKey(c.mac), custom = (eeroData().names || {})[mac], priv = isPrivate(mac);
        let name = custom || clientName(c);
        const generic = !custom && !c.nickname && !c.hostname && !c.display_name;
        if (generic && (priv || name === mac)) name = (c.manufacturer && c.manufacturer !== 'Apple' ? c.manufacturer + ' ' : '') + (typeLabel(c.device_type) || 'Device') + ' (' + mac.slice(-5) + ')';
        return {
          mac, name, renamed: !!custom, room: (eeroData().rooms || {})[mac] || '', ip: c.ip, connected: !!c.connected, paused: !!c.paused, private: priv,
          maker: c.manufacturer || '', model: c.model_name || '', type: c.device_type || '', profile: c.profile ? c.profile.name : null,
          lastSeen: c.last_active || null, nickname: c.nickname || '',
          blockKeys: flagged(c), blockedOther: !c.paused && (flagged(c).length ? 'eero' : (c.profile && profPaused[c.profile.name] ? c.profile.name : '')),
        };
      })).sort((a, b) => (b.connected - a.connected) || a.name.localeCompare(b.name)),
      groups: eeroData().groups,
      profiles: data.profiles.map((p) => p.name),
      showProfiles: !!eeroData().showProfiles,
    };
    eeroData().cache = { network: dev.state.network, net: dev.state.net, clients: dev.state.clients, profiles: dev.state.profiles, showProfiles: dev.state.showProfiles };
    store.save();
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
      for (const m of [value.mac].concat(value.others || [])) {
        const mac = macKey(m);
        if (value.paused) { await pause(mac, true); continue; }
        // Unblock: lift the hub's pause and any other block flag eero has set on this device, then read eero back
        // (after a short wait) and only report success if eero itself now says the device is not blocked.
        const BROAD = /block|paus|black|deny|denied|restrict|ban/i, BENIGN = /ad_?block|adblock|threat|malware|safe|filter|schedule/i;
        const bad = (o) => Object.keys(o || {}).filter((k) => (BLOCK_KEY.test(k) || k === 'paused' || (BROAD.test(k) && !BENIGN.test(k))) && o[k] === true);
        let dev2 = null;
        try { dev2 = await call('GET', netPath + '/devices/' + mac); } catch (e) { /* fall back to a plain unpause */ }
        await pause(mac, false);
        const failed = [];
        for (const k of bad(dev2)) {
          if (k === 'paused') continue;
          try { await call('PUT', netPath + '/devices/' + mac, { [k]: false }); } catch (e) { failed.push(k + ' (' + e.message + ')'); }
        }
        let left = [], after = null;
        for (let i = 0; i < 3; i++) {
          await new Promise((r) => setTimeout(r, 1200));
          try { after = await call('GET', netPath + '/devices/' + mac); } catch (e) { after = null; }
          left = bad(after);
          if (!left.length) break;
          if (left.includes('paused')) { try { await pause(mac, false); } catch (e) { /* retry next loop */ } }
        }
        if (left.length) throw new Error('eero still has this device blocked: ' + left.join(', ') + (failed.length ? '. Could not clear: ' + failed.join('; ') : '') + (after && after.profile ? '. Profile: ' + after.profile.name : ''));
      }
      return;
    }
    if (action === 'renameClient') {
      const mac = macKey(value.mac), name = String(value.name || '').trim().slice(0, 40);
      const e = eeroData(); e.names = e.names || {};
      if (name) e.names[mac] = name; else delete e.names[mac];
      store.save();
      if (name) { try { await call('PUT', netPath + '/devices/' + mac, { nickname: name }); } catch (er) { /* eero may refuse: the hub name still shows here */ } }
      return;
    }
    if (action === 'sync') return; // the hub then re-reads eero (block changes made in the eero app show straight away)
    if (action === 'setClientRoom') {
      const mac = macKey(value.mac), room = String(value.room || '').trim().slice(0, 40);
      const e = eeroData(); e.rooms = e.rooms || {};
      if (room) e.rooms[mac] = room; else delete e.rooms[mac];
      for (const list of [dev.state && dev.state.clients, e.cache && e.cache.clients]) for (const c of list || []) if (c.mac === mac) c.room = room;
      store.save();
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
