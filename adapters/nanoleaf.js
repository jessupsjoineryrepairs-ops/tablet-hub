'use strict';
// Nanoleaf panels, Shapes, Lines, Canvas, Elements and Essentials: local "OpenAPI" on port 16021.
// Pairing: hold the power button on the controller for 5–7 seconds until the lights flash, then tap Pair.

const net = require('../core/net');
const { hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, clamp } = require('../core/color');

const wreaths = require('../core/wreaths');

const PORT = 16021;
function base(dev) { return 'http://' + dev.ip + ':' + (dev.port || PORT) + '/api/v1'; }

const panels = (info) => (((info.panelLayout || {}).layout || {}).positionData || []).filter((p) => p.panelId > 0);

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
    st.effect = info.effects.select && info.effects.select !== '*Solid*' && info.effects.select !== '*Static*' ? info.effects.select : null;
    st.effects = (info.effects.effectsList || []).map((n) => ({ id: n, name: n }));
    // The hub's own Christmas design, put on the Nanoleaf when it's picked (only panels know where they hang).
    if (panels(info).length > 1) st.effects = st.effects.filter((e) => e.id !== wreaths.NAME).concat({ id: wreaths.NAME, name: 'Christmas wreaths' });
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
      dev.state = Object.assign({}, dev.state, fromInfo(dev, info));
      // Which colours that effect uses (asked once per effect).
      const sel = info.effects && info.effects.select, fx = dev.state.effect || (sel === '*Static*' && !dev.state.color ? sel : null);
      if (!fx) { dev._palFor = null; dev.state.palette = null; } else if (dev._palFor !== fx) {
        dev._palFor = fx; dev.state.palette = null;
        try {
          const r = await net.request('PUT', base(dev) + '/' + dev.config.token + '/effects', { body: { write: { command: 'request', animName: fx } } });
          const j = r.status === 200 ? JSON.parse(r.body) : {}, P = require('../core/palette');
          dev.state.palette = P.ofNanoleaf(j.palette) || P.ofAnim(j.animData);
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
  hubEffect: (v) => (v === wreaths.NAME ? 'fx:noel' : null), // if it won't take the design, the hub plays the colours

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
    const put = (path, body) => net.request('PUT', base(dev) + '/' + dev.config.token + path, { body }).then((r) => {
      if (r.status >= 300) throw Object.assign(new Error('Nanoleaf said ' + r.status), { status: r.status });
    });
    if (action === 'power') {
      await put('/state', { on: { value: !!value } });
      const last = dev.config.lastEffect;
      if (value && last && !(dev.state && dev.state.effect)) {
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
      if (name === wreaths.NAME) {
        // Painted afresh each time, so it still fits after the panels are moved, and comes back if it was deleted in the Nanoleaf app.
        const anim = wreaths.animation(panels(await net.getJson(base(dev) + '/' + dev.config.token + '/')));
        const no = (e) => { throw e.status || !anim ? Object.assign(new Error('The Nanoleaf didn\'t take the Christmas design'), { refused: true }) : e; };
        if (!anim) no({});
        await put('/effects', { write: Object.assign({ command: 'add', version: '1.0' }, anim) })
          .catch((e) => { if (!e.status) throw e; return put('/effects', { write: Object.assign({ command: 'add', version: '2.0', colorType: 'HSB' }, anim) }); }).catch(no);
        dev._palFor = null;
      }
      if (!(dev.state && dev.state.on)) await put('/state', { on: { value: true } }); // picking an effect doesn't wake every model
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
