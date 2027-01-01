'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/as-'); // before anything loads the store
const { refused } = require('../core/live');

process.env.HUB_ARLO_CODE_MS = '20';
test('Arlo: signed out, the hub signs itself back in, and keeps trying', { timeout: 20000 }, async (t) => {
  let good = 'token-1', logins = 0, codes = 0, down = false, lib = [], trusted = false, odd = false, otpOk = null, noList = false; const auths = [], lists = [];
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
      const p = q.url.split('?')[0], out = (c, j, h) => { r.writeHead(c, Object.assign({ 'Content-Type': 'application/json' }, h)); r.end(JSON.stringify(j)); }, ok = (data, h) => out(200, { meta: { code: 200 }, success: true, data }, h);
      if (p === '/api/auth') {
        auths.push(q.headers.authorization || ''); logins++;
        if (down) return out(500, { meta: { code: 500, message: 'busy' } });
        return ok({ token: 'pending', userId: 'U1', authCompleted: false });
      }
      if (p === '/api/getFactorId') { trusted = /trust=yes/.test(q.headers.cookie || ''); return trusted ? ok({ factorId: 'F9' }) : out(200, { meta: { code: 400, message: 'not trusted' } }); }
      if (p === '/api/getFactors') return ok({ items: [{ factorId: 'F1', factorType: 'EMAIL' }] });
      if (p === '/api/startAuth') return trusted && !odd ? ok({ accessToken: { token: good, userId: 'U1' } }) : (codes++, ok({ factorAuthCode: 'FAC' }));
      if (p === '/api/finishAuth') return otpOk && JSON.parse(b).otp !== otpOk ? out(200, { meta: { code: 400, message: 'Invalid OTP' } }) : ok({ token: good, userId: 'U1', browserAuthCode: 'B' }, { 'Set-Cookie': ['trust=yes; Max-Age=99999; Path=/', 'old=1; Max-Age=0'] });
      if (p === '/hmsweb/v2/users/devices') return q.headers.authorization === good ? ok([{ deviceId: 'C1', deviceType: 'camera', deviceName: 'Garage' }]) : out(401, { success: false });
      if (p === '/hmsweb/users/library') { lists.push(JSON.parse(b)); return noList ? out(503, {}) : ok(lib); }
      if (p === '/hmsweb/users/devices/startStream') return q.headers.authorization === good ? ok({ url: 'rtsp://10.0.0.1/x' }) : out(401, { success: false });
      return ok({});
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); srv.closeAllConnections(); arlo.disconnect(); });
  const at = 'http://127.0.0.1:' + srv.address().port;
  process.env.HUB_ARLO_API = process.env.HUB_ARLO_AUTH = process.env.HUB_ARLO_WEB = at;
  process.env.HUB_ARLO_MQTT = 'ws://127.0.0.1:9';
  const tls = require('../core/tlsfetch'), net = require('../core/net');
  tls.available = () => true; tls.request = (m, u, o) => net.request(m, u, o);
  const store = require('../core/store'), arlo = require('../adapters/arlo'), { Registry } = require('../core/registry');
  arlo._test.reset();
  assert.strictEqual((await arlo.login({ email: 'me@example.com', password: 'pw' })).step, 'code');
  const dev0 = await arlo.verify('123456');
  assert.ok(store.load().arlo.cookies.trust && !store.load().arlo.cookies.old, 'cookies kept, run-out ones not');

  const reg = new Registry({ arlo }); reg.upsert(dev0);
  const dev = reg.get(dev0.id);
  await reg.refresh(dev, true);
  assert.ok(reg.get('arlo-c1'), String(dev.error));
  // A new recording: the lookout (core/lookout.js) has it at once, not with the next round.
  const rec = new Promise((r) => arlo.events.once('recordings', r)); lib = [{ deviceId: 'C1', utcCreatedDate: 1700000000000, presignedContentUrl: 'http://x/a.mp4', presignedThumbnailUrl: 'http://x/a.jpg', objCategory: 'Person', mediaDurationSecond: 14 }, { deviceId: 'C1', utcCreatedDate: 5 }];
  arlo._test.handleMessage({ resource: 'mediaUploadNotification', action: 'is' }); assert.deepStrictEqual(await rec, [{ id: 'C1:1700000000000', cam: 'arlo-c1', at: 1700000000000, url: 'http://x/a.mp4', thumb: 'http://x/a.jpg', kind: 'person', len: 14 }]);

  // "None of these are in the hub yet" (2 January 2027). The last two days first, the whole week after that; one who listens and stumbles doesn't keep them from the others; and when Arlo gives no list, the page says so.
  const heard = [], trip = () => { throw new Error('stumbled'); }, ear = (l) => heard.push(l.length); arlo.events.on('recordings', trip); arlo.events.on('recordings', ear); lists.length = 0; await reg.refresh(dev, true); assert.ok(heard.length >= 1, 'heard all the same'); assert.ok(reg.get('arlo-c1').state.lastMotion === 1700000000000);
  const day = (t) => Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6)) / 864e5, spans = lists.map((x) => day(x.dateTo) - day(x.dateFrom)); assert.ok(spans.includes(2) && !spans.some((n) => n > 5), 'never the whole week in one go: ' + spans);
  noList = true; await reg.refresh(dev, true); assert.strictEqual(dev.error || null, null, 'the cameras themselves go on'); assert.strictEqual(arlo.listNote(), null, 'not for a moment without an answer'); assert.match(arlo.debug().list.why, /failed|busy/i);
  const now = Date.now; Date.now = () => now() + 200000; try { assert.deepStrictEqual(Object.keys(arlo.listNote()), ['out', 'since']); } finally { Date.now = now; } noList = false; await reg.refresh(dev, true); assert.strictEqual(arlo.listNote(), null); arlo.events.off('recordings', trip); arlo.events.off('recordings', ear);

  good = 'token-2'; // Arlo signs the hub out
  await reg.refresh(dev, true);
  assert.strictEqual(store.load().arlo.token, 'token-2', 'back in on the very same check, with no code');
  assert.strictEqual(dev.online, true);
  assert.strictEqual(auths.pop(), '', 'the run-out sign-in is not shown');

  // Signed out while Arlo is having trouble, and marked "needs a login": it still gets its turn, but not every minute.
  down = true; store.load().arlo.token = null; dev.needs = 'account'; arlo._test.reset();
  const n = logins;
  await reg.refresh(dev, true); await reg.refresh(dev, true);
  assert.strictEqual(logins, n + 1);
  assert.strictEqual(dev.needs, 'account');
  down = false; arlo._test.reset();
  await reg.refresh(dev, true);
  assert.strictEqual(dev.needs, null);
  assert.strictEqual(dev.online, true);

  // Signed out in the middle of a live picture: the picture itself gets the hub back in. Two at once share one sign-in.
  arlo._test.reset(); good = 'token-3'; let before = logins, told = 0; arlo.events.on('account', () => { told++; });
  const cam = reg.get('arlo-c1');
  const two = await Promise.all([arlo.liveSource(cam), arlo.liveSource(cam)]);
  assert.deepStrictEqual(two.map((x) => x.url), ['rtsps://10.0.0.1/x', 'rtsps://10.0.0.1/x']);
  assert.strictEqual(logins, before + 1); assert.strictEqual(told, 1, 'the screens are told');

  // Arlo has forgotten this tablet and wants a code: read from the email.
  arlo._test.reset(); good = 'token-4'; store.load().arlo.cookies = {}; let reads = 0;
  arlo.fetchCode = async () => (++reads < 2 ? null : '123456');
  await reg.refresh(dev, true);
  assert.strictEqual(store.load().arlo.token, 'token-4'); assert.strictEqual(reads, 2);
  assert.ok(store.load().arlo.cookies.trust, 'and is remembered again');

  // While it waits for that email, someone signs in by hand: theirs is left alone.
  arlo._test.reset(); good = 'token-5'; store.load().arlo.cookies = {}; arlo.fetchCode = async () => null;
  const auto = reg.refresh(dev, true); await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual((await arlo.login({ email: 'me@example.com', password: 'pw' })).step, 'code');
  await auto; assert.ok(store.load().arlo.factorAuthCode, 'the code box still works');
  await arlo.verify('123456'); assert.strictEqual(store.load().arlo.token, 'token-5');

  // The test button: really signs in again; a failure keeps what works; not over and over.
  arlo._test.reset(); before = logins; await arlo.testSignIn(); assert.strictEqual(logins, before + 1);
  await assert.rejects(arlo.testSignIn(), /Wait a minute/);
  arlo._test.reset(); down = true; await assert.rejects(arlo.testSignIn()); down = false;
  assert.strictEqual(store.load().arlo.token, 'token-5');

  // Routine renewal of a sign-in that still works: if Arlo doesn't know the tablet, no code is asked for and the sign-in is kept.
  arlo._test.reset(); store.load().arlo.cookies = {}; const asked = codes;
  store.load().arlo.tokenAt = Date.now() - 6 * 3600e3; good = 'token-5';
  await reg.refresh(dev, true);
  assert.strictEqual(codes, asked, 'no email'); assert.strictEqual(store.load().arlo.token, 'token-5'); assert.strictEqual(dev.online, true);
  // Really signed out: one code. If that can't be read, the next one waits, not even a restart asks sooner.
  arlo._test.reset(); store.load().arlo.token = null; arlo.fetchCode = async () => null;
  await reg.refresh(dev, true); assert.strictEqual(codes, asked + 1);
  const when = store.load().arlo.codeAt; assert.strictEqual(store.load().arlo.codeBad, 1); arlo._test.reset(); Object.assign(store.load().arlo, { codeAt: when, codeBad: 1 });
  await reg.refresh(dev, true); await reg.refresh(dev, true); assert.strictEqual(codes, asked + 1, 'still one');
  assert.match(arlo.signInNote().fail, /tries again later/);
  // Signed out again an hour after a code that worked: straight back in, nobody has to do anything.
  arlo._test.reset(); Object.assign(store.load().arlo, { codeAt: Date.now() - 3600e3, cookies: {} }); arlo.fetchCode = async () => '123456';
  await reg.refresh(dev, true); assert.strictEqual(codes, asked + 2); assert.strictEqual(store.load().arlo.token, good); assert.strictEqual(store.load().arlo.codeBad, 0);
  // A tap on "Sign back in" may ask for another code, and reads it from the email; not twice in a minute.
  store.load().arlo.cookies = {};
  await arlo.signInAgain(); assert.strictEqual(codes, asked + 3); assert.strictEqual(store.load().arlo.token, good);
  await assert.rejects(arlo.signInAgain(), /Wait a minute/); store.load().arlo.cookies = {}; arlo.fetchCode = async () => null;
  // Typing it once by hand: Arlo knows the tablet again, and the old code isn't used twice.
  await arlo.login({ email: 'me@example.com', password: 'pw' }); await arlo.verify('123456');
  assert.strictEqual(arlo.signInNote().trusted, true); assert.strictEqual(store.load().arlo.browserAuthCode, null);

  // What Arlo really did: it "knows" the tablet, yet emails a code that doesn't fit, and an older code is lying in the inbox. No double requests; it tries on and gets in.
  arlo._test.reset(); store.load().arlo.token = null; good = 'token-5b'; odd = true; const c0 = codes, tries = []; otpOk = '222222';
  arlo.fetchCode = async (since, tried) => ['111111', codes > c0 + 1 ? '222222' : null].find((c) => c && !tried.has(c)) || null;
  const v0 = arlo.verify; arlo.verify = (c) => { tries.push(c); return v0.call(arlo, c); };
  await reg.refresh(dev, true); arlo.verify = v0;
  assert.deepStrictEqual(tries, ['111111', '222222']); assert.strictEqual(codes, c0 + 2, 'one email for each way, never two at once'); assert.strictEqual(store.load().arlo.token, 'token-5b');
  odd = false; otpOk = null;

  // The tablet restarts, and Arlo signed it out meanwhile: a fresh start gets back in with no code.
  good = 'token-6'; store.flush();
  const kid = await new Promise((ok) => require('child_process').execFile(process.execPath, ['-e', `
    const tls = require('./core/tlsfetch'), net = require('./core/net'); tls.available = () => true; tls.request = (m, u, o) => net.request(m, u, o);
    const arlo = require('./adapters/arlo'), { Registry } = require('./core/registry'), store = require('./core/store');
    (async () => { const reg = new Registry({ arlo }), d = reg.get('arlo-account') || reg.list().find((x) => x.kind === 'bridge'); await reg.refresh(d, true); console.log('NOW ' + store.load().arlo.token + ' ' + d.online); process.exit(0); })();`],
  { cwd: require('path').join(__dirname, '..'), env: process.env, timeout: 10000 }, (e, so, se) => ok(so + se)));
  assert.match(kid, /NOW token-6 true/);

  arlo.disconnect();
  assert.strictEqual(arlo.canSignIn(), false, 'disconnected on purpose stays disconnected');
});

test('a numbered video piece is not a wrong password', () => {
  assert.ok(!refused("[hls @ 0x1] Opening '/data/live/arlo-db1/sub/seg401.ts' for writing"));
  assert.ok(refused('[rtsp @ 0x1] method DESCRIBE failed: 401 Unauthorized'));
  assert.ok(refused('Server returned 401 Unauthorized (authorization failed)'));
});

test('light bars without a white setting can still be dimmed', () => {
  const { toDevice, commandsFor, stateFrom } = require('../adapters/tuya')._test;
  const bar = { id: 'b1', name: 'Light bar', category: 'dd', status: [{ code: 'switch_led', value: true }, { code: 'work_mode', value: 'scene' }, { code: 'colour_data', value: '{"h":120,"s":1000,"v":400}' }] };
  const d = toDevice({ id: 'tuya-account' }, bar);
  assert.deepStrictEqual(d.caps, ['onoff', 'brightness', 'color']); assert.strictEqual(d.state.brightness, 40);
  const c = commandsFor(bar.status, 'brightness', 80, bar);
  assert.deepStrictEqual(c.map((x) => x.code), ['work_mode', 'colour_data']); assert.deepStrictEqual(JSON.parse(c[1].value), { h: 120, s: 1000, v: 800 });
  assert.strictEqual(stateFrom(Object.assign({}, bar, { status: [{ code: 'switch_led', value: false }] })).on, false);
});

test('a light switched off right after dimming stays off, and a slide reads the light back once', { timeout: 9000 }, async () => {
  const { Registry } = require('../core/registry');
  const lamp = { on: true, brightness: 10 }, got = []; let reads = 0;
  const ad = { name: 'x', async refresh(d) { reads++; d.state = Object.assign({}, lamp); }, async action(d, a, v) { got.push(a + v); if (a === 'power') lamp.on = v; else lamp.on = true; } }; // it never takes the brightness
  const reg = new Registry({ x: ad }); reg.upsert({ id: 'l', adapter: 'x', kind: 'light', name: 'L', caps: ['onoff', 'brightness'] });
  for (const v of [20, 40, 60, 80]) await reg.action('l', 'brightness', v);
  assert.strictEqual(reads, 0);
  await reg.action('l', 'power', false);
  await new Promise((r) => setTimeout(r, 3200));
  assert.strictEqual(lamp.on, false, got.join()); assert.ok(reads <= 2, 'reads ' + reads);
});

// Seen on the real account: Arlo signs out every two hours and emailed a code each time, while it "knew" the tablet by an older cookie.
test('Arlo: renewed before the two hours are up, with the newest trust cookie only, and no code emails', { timeout: 20000 }, async (t) => {
  let n = 0, codes = 0, valid = null, stuck = false; const sent = [], tokens = new Set();
  const names = (q) => (q.headers.cookie || '').split('; ').filter((c) => /^browser_trust/.test(c));
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
      const p = q.url.split('?')[0], out = (c, j, h) => { r.writeHead(c, Object.assign({ 'Content-Type': 'application/json' }, h)); r.end(JSON.stringify(j)); }, ok = (data, h) => out(200, { meta: { code: 200 }, success: true, data }, h);
      const tok = () => { const x = 'T' + (++n); tokens.add(x); return { token: x, userId: 'U1', expiresIn: Math.floor(Date.now() / 1000) + 7200 }; };
      if (p === '/api/auth') return ok({ token: 'pending', userId: 'U1', authCompleted: false });
      if (p === '/api/getFactorId') { sent.push(names(q)); return names(q).length ? ok({ factorId: names(q)[0] }) : out(200, { meta: { code: 400 } }); } // it takes the first it sees
      if (p === '/api/getFactors') return ok({ items: [{ factorId: 'F1', factorType: 'EMAIL' }] });
      if (p === '/api/startAuth') { if (!stuck && JSON.parse(b).factorId === valid) return ok({ accessToken: tok() }); codes++; return ok({ factorAuthCode: 'FAC' }); }
      if (p === '/api/finishAuth') return ok(Object.assign(tok(), { browserAuthCode: 'B' }));
      if (p === '/api/startPairingFactor') { valid = 'browser_trust_' + n + '=v' + n; return ok({}, { 'Set-Cookie': valid + '; Max-Age=99999; Path=/' }); }
      if (p === '/hmsweb/v2/users/devices') return tokens.has(q.headers.authorization) ? ok([{ deviceId: 'C1', deviceType: 'camera', deviceName: 'Garage' }]) : out(401, { success: false });
      return ok(p === '/hmsweb/users/library' ? [] : {});
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.HUB_ARLO_API = process.env.HUB_ARLO_AUTH = process.env.HUB_ARLO_WEB = 'http://127.0.0.1:' + srv.address().port;
  delete require.cache[require.resolve('../adapters/arlo')];
  const store = require('../core/store'), arlo = require('../adapters/arlo'), { Registry } = require('../core/registry');
  t.after(() => { srv.close(); srv.closeAllConnections(); arlo.disconnect(); });
  store.load().arlo = { cookies: { browser_trust_old: { v: 'x', until: 0 }, other: { v: 'y', until: 0 } } };
  arlo.fetchCode = async () => '123456';
  assert.strictEqual((await arlo.login({ email: 'me@example.com', password: 'pw' })).step, 'code'); assert.strictEqual(codes, 1);
  const dev0 = await arlo.verify('123456'), a = store.load().arlo, reg = new Registry({ arlo }); reg.upsert(dev0); const dev = reg.get(dev0.id);
  assert.deepStrictEqual(Object.keys(a.cookies).sort(), ['browser_trust_1', 'other']); a.trustDuds = 0;
  const later = async (min) => { arlo._test.reset(); a.tokenAt -= min * 60e3; a.tokenEnd -= min * 60e3; await reg.refresh(dev, true); };
  await later(60); assert.strictEqual(a.token, 'T1', 'still fresh');
  for (let i = 2; i < 6; i++) { await later(85); assert.strictEqual(a.token, 'T' + i, 'renewed'); }
  assert.strictEqual(codes, 1, 'not one more email'); assert.strictEqual(sent.pop().length, 1);
  // An older cookie got in front: one email, its code is used, and from then on none.
  a.cookies = Object.assign({ browser_trust_0: { v: 'x', until: 0 } }, a.cookies);
  await later(85); assert.strictEqual(codes, 2); assert.strictEqual(a.token, 'T6'); assert.strictEqual(Object.keys(a.cookies).filter((k) => /trust/.test(k)).length, 1);
  tokens.clear(); await later(125); assert.strictEqual(a.token, 'T7'); assert.strictEqual(codes, 2); assert.strictEqual(arlo.signInNote().duds, 0); assert.strictEqual(arlo.signInNote().how, 'free');
  // Should Arlo want a code every time after all, there is never more than one email for each two hours, and none for a mere renewal.
  stuck = true; tokens.clear(); await later(125); assert.strictEqual(codes, 3); await later(85); assert.strictEqual(codes, 3);
  for (let i = 4; i < 8; i++) { tokens.clear(); await later(40); assert.strictEqual(codes, i); assert.ok(tokens.has(a.token)); }
});
