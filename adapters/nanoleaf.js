'use strict';
// Nanoleaf panels, Shapes, Lines, Canvas, Elements and Essentials: local "OpenAPI" on port 16021.
// Pairing: hold the power button on the controller for 5–7 seconds until the lights flash, then tap Pair.

const net = require('../core/net');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

const designs = require('../core/designs'), stream = require('../core/nanostream');

const PORT = 16021, SETTLE = Number(process.env.HUB_NANO_SETTLE_MS) || 600; // how long a Nanoleaf gets between being asked what it plays
function base(dev) { return 'http://' + dev.ip + ':' + (dev.port || PORT) + '/api/v1'; }

const { HEXES, MAP: SPOTS } = require('../core/panels');
const MAP = SPOTS.map((p, i) => ({ panelId: i + 1, x: p[0], y: p[1], shapeType: i < HEXES ? 7 : 9 })); // to draw on until the panels have said where they are
const turned = (info) => Number((((info.panelLayout || {}).globalOrientation) || {}).value) || 0;
const panels = (info) => (((info.panelLayout || {}).layout || {}).positionData || []).filter((p) => p.panelId > 0);

// The designs that suit how its panels hang (worked out again when they were moved).
function offered(dev, info) {
  const list = panels(info), key = list.map((p) => [p.panelId, p.x, p.y].join()).join(' ') + turned(info);
  if (dev._offeredFor !== key) { dev._offeredFor = key; dev._offered = designs.offered(list, turned(info)); dev._layout = designs.layout(list, turned(info)); }
  return dev._offered;
}

function fromInfo(dev, info) {
  const s = info.state || {};
  const st = {
    on: !!(s.on && s.on.value),
    brightness: s.brightness ? s.brightness.value : undefined,
    color: null,
  };
  if (s.colorMode === 'hs' && s.hue) {
    const c = hsvToRgb(s.hue.value, (s.sat ? s.sat.value : 100) / 100, 1);
    st.color = rgbToHex(c.r, c.g, c.b);
  }
  if (s.colorMode === 'ct' && s.ct) st.white = require('../core/palette').white(s.ct.value);
  if (info.effects) {
    // A design that is shown without being saved on it has no name there, only "*Dynamic*" or "*ExtControl*".
    const shown = dev.config.shown && dev.config.shown.as === info.effects.select ? dev.config.shown.name : null;
    if (shown) { st.color = null; delete st.white; }
    st.effect = shown || (info.effects.select && !/^\*.*\*$/.test(info.effects.select) ? info.effects.select : null);
    st.effects = (info.effects.effectsList || []).map((n) => ({ id: n, name: n }));
    // The hub's own designs, put on the Nanoleaf when they're picked (only panels know where they hang). Marked, so they're told apart from Nanoleaf's.
    if (dev._looks) for (const e of st.effects) Object.assign(e, dev._looks[e.id]);
    if (panels(info).length > 1) st.effects = offered(dev, info).map((d) => ({ id: d.id, name: d.name, by: 'hub', about: d.about, move: d.kind, colors: d.colours, pic: true })).concat(st.effects.filter((e) => !designs.byId(e.id)));
  }
  return st;
}

// Friendly names from the model number, e.g. NL42 → "Nanoleaf Shapes".
const MODELS = { NL22: 'Nanoleaf Triangles', NL29: 'Nanoleaf Canvas', NL42: 'Nanoleaf Shapes', NL45: 'Nanoleaf Essentials',
  NL47: 'Nanoleaf Triangles', NL48: 'Nanoleaf Mini Triangles', NL52: 'Nanoleaf Elements', NL59: 'Nanoleaf Lines', NL62: 'Nanoleaf 4D', NL69: 'Nanoleaf Skylight' };
function modelName(md) { return MODELS[String(md || '').toUpperCase().slice(0, 4)] || null; }
// SSDP search types say the model before pairing: nanoleaf_aurora:light = the original triangle panels.
function modelFromSt(sts) {
  for (const st of sts || []) {
    if (/^nanoleaf_aurora:/i.test(st)) return 'NL22';
    const m = /^nanoleaf:(nl\d+)/i.exec(st);
    if (m) return m[1].toUpperCase();
  }
  return null;
}

function device(ip, port, txt, name) {
  const idPart = String((txt && txt.id) || ip).toLowerCase().replace(/[^0-9a-z]/g, '');
  return {
    id: 'nanoleaf-' + idPart, adapter: 'nanoleaf', kind: 'light', ip, port: port || PORT,
    name: modelName(txt && txt.md) || name || 'Nanoleaf', caps: ['onoff', 'brightness', 'color', 'effects', 'pair'],
    info: { model: (txt && txt.md) || 'Nanoleaf', firmware: txt && txt.srcvers },
  };
}

// The colours and the movement of the effects that are on it: asked once, and again when the list changes.
async function looks(dev, info) {
  const names = ((info.effects || {}).effectsList || []).join('|');
  if (!names || dev._looksFor === names) return;
  dev._looksFor = names;
  try {
    const r = await net.request('PUT', base(dev) + '/' + dev.config.token + '/effects', { body: { write: { command: 'requestAll' } }, timeout: 8000 });
    const P = require('../core/palette'), out = {};
    for (const a of (r.status === 200 && JSON.parse(r.body).animations) || []) {
      const colors = P.ofNanoleaf(a.palette) || P.ofAnim(a.animData);
      out[a.animName] = { colors: colors || undefined, move: /rhythm/i.test(a.pluginType || '') ? 'Moves to music' : designs.moveName(a.pluginUuid) || undefined };
    }
    dev._looks = out;
  } catch (e) { /* the list shows names only */ }
}

module.exports = {
  name: 'nanoleaf',
  _modelFromSt: modelFromSt,
  label: 'Nanoleaf',
  help: 'Hold the power button on the Nanoleaf controller for 5–7 seconds until the lights start flashing, then tap Pair within 30 seconds.',

  mdnsServices: ['_nanoleafapi._tcp.local'],
  fromMdns(svc) { return device(svc.ip, svc.port, svc.txt, svc.name); },

  probePorts: [PORT],
  async probe(ip, port, hints) {
    // The API answers 401/403/404 without a token, which is enough to recognise it.
    const r = await net.request('GET', 'http://' + ip + ':' + (port || PORT) + '/api/v1/', { timeout: 1500 });
    if (![401, 403, 404].includes(r.status)) return null;
    const md = hints && modelFromSt(hints.st);
    const txt = (md || (hints && hints.nlId)) ? { md: md || undefined, id: hints && hints.nlId } : null;
    return device(ip, port, txt, (hints && hints.name) || 'Nanoleaf');
  },

  async refresh(dev) {
    if (!dev.config.token) { dev.needs = 'pair'; return; }
    try {
      const info = await net.getJson(base(dev) + '/' + dev.config.token + '/');
      dev.needs = null;
      // Follow the model's name unless it has been renamed here.
      const friendly = modelName(info.model) || info.name;
      if (friendly && friendly !== dev.defaultName) {
        if (dev.name === dev.defaultName || /^nanoleaf( panels)?$/i.test(dev.name)) dev.name = friendly;
        dev.defaultName = friendly;
      }
      dev.info = Object.assign({}, dev.info, { model: info.model, firmware: info.firmwareVersion, serial: info.serialNo });
      if (panels(info).length) dev._panels = { list: panels(info), turn: turned(info) };
      await looks(dev, info);
      dev.state = Object.assign({}, dev.state, fromInfo(dev, info));
      const sel0 = info.effects && info.effects.select, shown = dev.config.shown;
      if (shown && shown.as !== sel0) { dev.config.shown = null; stream.stop(dev); } // something else was picked, here or in the Nanoleaf app
      else if (shown && shown.live) { // carry on after a restart; nothing to paint while it's off
        if (!dev.state.on) stream.stop(dev);
        else if (stream.playing(dev) !== shown.name) { const film = designs.live(shown.name, panels(info), turned(info)); if (film) stream.start(dev, shown.name, film, shown.first); }
      }
      // Which colours that effect uses (asked once per effect).
      const sel = info.effects && info.effects.select, fx = dev.state.effect || (sel === '*Static*' && !dev.state.color ? sel : null);
      if (!fx) { dev._palFor = null; dev.state.palette = null; } else if (dev._palFor !== fx) {
        dev._palFor = fx; dev.state.palette = null;
        try {
          const r = await net.request('PUT', base(dev) + '/' + dev.config.token + '/effects', { body: { write: { command: 'request', animName: fx } } });
          const j = r.status === 200 ? JSON.parse(r.body) : {}, P = require('../core/palette');
          dev._anim = { of: fx, data: j.animData || null, plugin: j.pluginUuid || null }; // for its tile (core/film.js)
          dev.state.palette = P.ofNanoleaf(j.palette) || P.ofAnim(j.animData) || (designs.byId(fx) || {}).colours || null;
        } catch (e) { /* the photo uses its own colours */ }
      }
      // Remember the last real effect so switching on from the hub brings it back.
      // A plain colour or white was chosen since: then that is its last state, and no effect is started over it.
      if (dev.state.effect) dev.config.lastEffect = dev.state.effect;
      else if (dev.state.on && (dev.state.color || dev.state.white)) dev.config.lastEffect = null;
    } catch (e) {
      if (e.status === 401) { dev.config.token = null; dev.needs = 'pair'; throw new Error('Nanoleaf needs pairing again'); }
      throw e;
    }
  },
  refreshWhileUnpaired: false,
  panels: (dev) => !!(dev._panels && dev._panels.list.length > 1), // takes a design for each panel
  hubEffect: (v) => (/^my:/.test(v) ? v : { wreaths: 'fx:noel', bulbs: 'fx:bulbs', xplanets: 'fx:planets', candy: 'fx:candy', snowfall: 'fx:snow' }[(designs.byId(v) || {}).key] || null), // if it won't take the design at all, the hub plays the colours
  effectPicture: (dev, id) => { const p = dev._panels || {}; return designs.picture(id, p.list, p.turn) || designs.picture(id, MAP, 0); },

  async action(dev, action, value) {
    if (action === 'pair') {
      const r = await net.request('POST', base(dev) + '/new', { body: '' });
      if (r.status === 200) {
        dev.config.token = JSON.parse(r.body).auth_token;
        dev.needs = null;
        return;
      }
      throw new Error('Hold the power button on the Nanoleaf for 5–7 seconds until the lights flash, then tap Pair again.');
    }
    if (!dev.config.token) throw new Error('Pair the Nanoleaf first');
    const put = (path, body, timeout) => net.request('PUT', base(dev) + '/' + dev.config.token + path, { body, timeout }).then((r) => {
      if (r.status >= 300) throw Object.assign(new Error('Nanoleaf said ' + r.status), { status: r.status });
    });
    // The one that is being painted already, changed a little while it is built: just other colours from now on.
    if (action === 'effect' && /^my:/.test(value) && dev.state && dev.state.on && stream.playing(dev) === value && dev._panels) {
      const film = designs.live(value, dev._panels.list, dev._panels.turn);
      if (film) { stream.start(dev, value, film, (dev.config.shown || {}).first); return { skipRefresh: true }; }
    }
    if (action === 'color' || action === 'effect' || (action === 'power' && !value)) stream.stop(dev);
    if (action === 'power') {
      await put('/state', { on: { value: !!value } });
      const last = dev.config.lastEffect;
      if (value && dev.config.shown) { // it has no name for that one: put on again
        const name = dev.config.shown.name;
        if (!(dev.config.shown.live && stream.playing(dev) === name)) try { await this.action(dev, 'effect', name); } catch (e) { /* it's on, at least */ }
      } else if (value && last && !(dev.state && dev.state.effect)) {
        try { await put('/effects', { select: last }); dev.state = Object.assign({}, dev.state, { effect: last }); } catch (e) { /* effect may have been deleted */ }
      }
      return { skipRefresh: false };
    }
    if (action === 'brightness') return put('/state', { on: { value: true }, brightness: { value: clamp(value, 1, 100) | 0, duration: 1 } });
    if (action === 'color') {
      const c = hexToRgb(value), hsv = rgbToHsv(c.r, c.g, c.b);
      return put('/state', { on: { value: true }, hue: { value: Math.round(hsv.h) }, sat: { value: Math.round(hsv.s * 100) } });
    }
    if (action === 'effect') {
      const name = String(value);
      const playing = async () => { const i = await net.getJson(base(dev) + '/' + dev.config.token + '/'); return i.effects && i.effects.select === name && !!(i.state && i.state.on && i.state.on.value); };
      if (!(dev.state && dev.state.on)) await put('/state', { on: { value: true } }); // picking an effect doesn't wake every model
      if (designs.byId(name)) {
        // Painted afresh each time, so it still fits after the panels are moved, and comes back if it was deleted in the Nanoleaf app.
        const info = await net.getJson(base(dev) + '/' + dev.config.token + '/');
        const said = [], before = info.effects && info.effects.select, ways = designs.writes(name, panels(info), turned(info));
        // The way it took last time first (for a painted design never its simpler movement: that stays the last resort).
        const painted = ways.some((w) => w[0] === 'live'), best = ways.findIndex((w) => w[0] === (painted ? dev.config.takes : dev.config.takesMove));
        if (best > 0) ways.unshift(ways.splice(best, 1)[0]);
        const live = ways.findIndex((w) => w[0] === 'live');
        if (live >= 0 && /^NL22/i.test(info.model || (dev.info || {}).model || '')) { ways[live].push(true); ways.splice(live + 1, 0, ['live 1', { command: 'display', animType: 'extControl' }]); } // the first ones, with old software
        // One that is still being built changes all the time. Painted live it just carries on; as an effect it would start over with every change.
        if (name === 'my:try' && live >= 0 && !dev._notLive) ways.unshift(['live', ways[live][1], true]);
        let how = null;
        dev._palFor = null; dev.config.shown = null;
        await put('/state', { on: { value: true } });
        for (const [way, w, sure] of ways) { // sure: only when it says so itself
          const kept = w.command === 'add', painting = /^live/.test(way);
          try {
            // A painted design is a lot to store: it gets time for that. An answer that's late isn't a no: what counts is whether it plays.
            await put('/effects', { write: w }, 10000).catch((e) => { if (e.status) throw e; });
            for (let n = 0; n < 6 && !how; n++) {
              if (kept && n % 2 === 0) await put('/effects', { select: name }).catch((e) => { if (n > 3) throw e; });
              await new Promise((r) => setTimeout(r, SETTLE));
              if (kept) { if (await playing().catch(() => false)) how = way; continue; }
              const as = await net.getJson(base(dev) + '/' + dev.config.token + '/').then((i) => i.effects && i.effects.select, () => null);
              if (as && (painting ? !sure || /ExtControl/i.test(as) : as !== '*Solid*' && (as !== before || /^\*/.test(as)))) { how = way; dev.config.shown = { name, as, live: painting, first: way === 'live 1' }; }
            }
            if (!how) throw new Error('nothing happened');
          } catch (e) { if (sure) dev._notLive = true; said.push(way + ' ' + (e.status || e.message)); console.warn('[nanoleaf] ' + dev.name + ' would not take ' + name + ' (' + way + '): ' + e.message); }
          if (how) break;
        }
        const about = said.join(', ') + '; firmware ' + (info.firmwareVersion || '?') + ', ' + ((info.effects || {}).effectsList || []).length + ' effects saved';
        if (!how) throw Object.assign(new Error('The Nanoleaf didn\'t take "' + designs.byId(name).name + '" (' + about + ')'), { refused: true });
        if (/^live/.test(how)) stream.start(dev, name, designs.live(name, panels(info), turned(info)), how === 'live 1');
        if (/^my:/.test(name)) { /* one built here is never saved on it: says nothing about the others */ } else if (!painted) dev.config.takesMove = how; else if (!/movement/.test(how)) dev.config.takes = how;
        console.log('[nanoleaf] ' + dev.name + ' plays ' + name + ' (' + how + (said.length ? '; not: ' + about : '') + ')');
        dev.config.lastEffect = name;
        dev.state = Object.assign({}, dev.state, { on: true, effect: name });
        return { refreshLater: true, note: painted && /movement/.test(how) ? 'Playing a simpler version (' + about + ')' : undefined };
      }
      dev.config.shown = null;
      const pick = () => put('/effects', { select: name }).catch((e) => { throw e.status === 404 || e.status === 422 ? new Error('"' + name + '" isn\'t on the Nanoleaf any more. Save it again in the Nanoleaf app.') : e; });
      await pick();
      // Only call it done when the Nanoleaf itself says that effect is playing.
      await new Promise((r) => setTimeout(r, 250));
      if (!(await playing())) {
        await put('/state', { on: { value: true } }); await pick();
        await new Promise((r) => setTimeout(r, 800));
        if (!(await playing())) throw new Error('The Nanoleaf didn\'t start "' + name + '". Try again, or try it in the Nanoleaf app.');
      }
      dev.config.lastEffect = String(value);
      dev.state = Object.assign({}, dev.state, { on: true, effect: String(value) });
      return { refreshLater: true };
    }
    throw new Error('Unknown action ' + action);
  },
};
