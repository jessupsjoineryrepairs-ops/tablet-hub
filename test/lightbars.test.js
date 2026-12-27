'use strict';
// "It says that my Wi-Fi light bars are on, but they are actually off. And the effects on them, it just flashes from color to color. Can you make it like fade" (27 December 2026)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-'));
const net = require('../core/net'), store = require('../core/store'), tuya = require('../adapters/tuya'), { Registry } = require('../core/registry'), { Fx, LIST } = require('../core/fx');

// A pretend Tuya cloud with one light bar.
const SCENE = JSON.stringify({ scene_num: { min: 1, max: 8 }, scene_units: { unit_change_mode: { range: ['static', 'jump', 'gradient'] }, unit_switch_duration: { min: 0, max: 100 }, unit_gradient_duration: { min: 0, max: 100 }, h: { max: 360 }, s: { max: 1000 }, v: { max: 1000 }, bright: { max: 1000 }, temperature: { max: 1000 } } });
function home(id, o) {
  const bar = { online: true, reports: true, times: {}, scenes: true, sent: [], asked: 0, st: { switch_led: false, work_mode: 'white', bright_value_v2: 1000, colour_data_v2: '{"h":0,"s":1000,"v":1000}', scene_data_v2: '' } }; Object.assign(bar, o);
  const status = () => Object.keys(bar.st).map((code) => ({ code, value: bar.st[code] })), ok = (result) => ({ success: true, t: Date.now(), result });
  store.load().tuya = { id: 'c' + id, secret: 'd', host: 'http://tuya-' + id + '.test' };
  net.request = async (m, u, q) => {
    const p = u.replace(/^http:\/\/[^/]+/, '');
    const r = /token/.test(p) ? ok({ access_token: 't', expire_time: 7200 }) : /associated-users/.test(p) ? ok({ devices: [{ id, name: 'Light bar', category: 'dj', online: bar.online, status: status() }] })
      : /specification/.test(p) ? ok({ functions: bar.old ? [] : [{ code: 'scene_data_v2', values: SCENE }] })
      : /shadow/.test(p) ? (bar.asked++, bar.times ? ok({ properties: Object.keys(bar.times).map((code) => ({ code, value: bar.st[code], time: bar.times[code] })) }) : { success: false, code: 1106, msg: 'permission deny' })
      : m === 'POST' ? (() => { const c = JSON.parse(q.body).commands; bar.sent.push(c); if (!bar.scenes && c.some((x) => /scene/.test(x.code))) return { success: false, code: 2008, msg: 'command or value not support' }; if (bar.reports) c.forEach((x) => { bar.st[x.code] = x.value; }); return ok(true); })() : ok(status());
    return { status: 200, body: JSON.stringify(r) };
  };
  const reg = new Registry({ tuya }), acc = 'tuya-account'; reg.fx = new Fx(reg, null);
  reg.upsert({ id: acc, adapter: 'tuya', kind: 'bridge', name: 'Smart Life' });
  return { bar, reg, id: 'tuya-' + id, look: () => reg.refresh(reg.get(acc), true), state: () => reg.publicView(reg.get('tuya-' + id)).state };
}
const later = async (ms, f) => { const real = Date.now; Date.now = () => real() + ms; try { return await f(); } finally { Date.now = real; } };

test('an effect is sent once, and the bar fades through its colours by itself', async () => {
  const h = home('bar1'); await h.look();
  await h.reg.action(h.id, 'effect', 'fx:party');
  assert.strictEqual(h.bar.sent.length, 1); assert.deepStrictEqual(h.bar.sent[0].map((x) => x.code), ['switch_led', 'work_mode', 'scene_data_v2']);
  const units = (n) => JSON.parse(h.bar.sent[n].find((x) => x.code === 'scene_data_v2').value).scene_units;
  assert.ok(units(0).length >= 4 && units(0).every((x) => x.unit_change_mode === 'gradient' && x.unit_gradient_duration <= 55 && x.v === 1000));
  assert.strictEqual(h.reg.fx.current(h.id), null, 'the hub sends no colours'); assert.strictEqual(h.state().effect, 'fx:party'); assert.ok(h.state().on && h.state().palette.length);
  await h.reg.action(h.id, 'brightness', 40); assert.ok(units(1).every((x) => x.v === 400)); assert.strictEqual(h.state().effect, 'fx:party', 'dimmed, and it goes on'); assert.strictEqual(h.state().brightness, 40);
  await h.look(); assert.deepStrictEqual([h.state().effect, h.state().brightness], ['fx:party', 40]);
  await h.reg.action(h.id, 'color', '#00ff00'); assert.strictEqual(h.state().effect || null, null); assert.strictEqual(h.state().color, '#00ff00');
  for (const x of LIST) if (x.id !== 'fx:tree') { const l = tuya._test.lookOf(x.id), sc = l && tuya._test.sceneFor(l, 100, { num: 8, s: 1000, v: 1000, quick: 100 }); assert.ok(sc && sc.scene_units.length >= 2 && sc.scene_units.length <= 8, x.id); }
  await h.reg.action(h.id, 'power', false); clearTimeout(h.reg.get(h.id)._wantT);
});

test('a bar that has no fading of its own: the hub goes on in small steps, never a hop', async () => {
  const h = home('bar2', { scenes: false }); await h.look();
  const r = await h.reg.action(h.id, 'effect', 'fx:party'); assert.ok(r.ok);
  const x = h.reg.fx.running.get(h.id); assert.ok(x && x.every >= 5000);
  const { hexToRgb, rgbToHsv } = require('../core/color'), hue = (t) => { const c = hexToRgb(x.fn(t)); return rgbToHsv(c.r, c.g, c.b).h; };
  for (let t = 0; t < 200; t += 6) assert.ok(Math.abs((hue(t + 6) - hue(t) + 540) % 360 - 180) < 30, 'at ' + t);
  assert.strictEqual(h.reg.get(h.id).config.fades, false); await h.look(); assert.strictEqual(h.reg.get(h.id).config.fades, false, 'not tried again');
  await h.reg.action(h.id, 'power', false); clearTimeout(h.reg.get(h.id)._wantT);
});

test('off is off: no power, or switched off elsewhere before the hub looked', async () => {
  const h = home('bar3'); await h.look();
  await h.reg.action(h.id, 'power', true); assert.strictEqual(h.state().on, true); clearTimeout(h.reg.get(h.id)._wantT);
  h.bar.st.switch_led = false; h.bar.times = { switch_led: Date.now() + 9000 }; // its own remote, before the next look
  await later(60000, h.look); assert.strictEqual(h.state().on, false, 'the light said so after we switched it on'); assert.strictEqual(h.bar.asked, 1);
  await h.reg.action(h.id, 'power', true); clearTimeout(h.reg.get(h.id)._wantT); await later(60000, h.look); assert.strictEqual(h.state().on, true);
  h.bar.online = false; await later(120000, h.look); assert.strictEqual(h.state().on, false, 'switched off at the wall');

  const g = home('bar4', { reports: false, times: { switch_led: Date.now() - 9e6 } }); await g.look(); // never says anything back
  await g.reg.action(g.id, 'power', true); clearTimeout(g.reg.get(g.id)._wantT);
  await later(3600000, g.look); assert.strictEqual(g.state().on, true, 'what was sent counts');
  for (let i = 2; i < 12; i++) await later(i * 3600000, g.look); assert.ok(g.bar.asked <= 5, 'not asked for ever');

  const k = home('bar5', { times: null }); await k.look(); // Tuya won't say when
  await k.reg.action(k.id, 'power', true); clearTimeout(k.reg.get(k.id)._wantT); await k.look(); // seen to report
  await k.reg.action(k.id, 'power', false); k.bar.st.switch_led = false; await k.look(); await k.reg.action(k.id, 'power', true); clearTimeout(k.reg.get(k.id)._wantT); k.bar.st.switch_led = false;
  await later(180000, k.look); assert.strictEqual(k.state().on, false);
});
