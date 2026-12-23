'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/as-'); // before anything loads the store
const { refused } = require('../core/live');

process.env.HUB_ARLO_CODE_MS = '20';
test('Arlo: signed out, the hub signs itself back in, and keeps trying', { timeout: 20000 }, async (t) => {
  let good = 'token-1', logins = 0, down = false, trusted = false; const auths = [];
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
      if (p === '/api/startAuth') return trusted ? ok({ accessToken: { token: good, userId: 'U1' } }) : ok({ factorAuthCode: 'FAC' });
      if (p === '/api/finishAuth') return ok({ token: good, userId: 'U1', browserAuthCode: 'B' }, { 'Set-Cookie': ['trust=yes; Max-Age=99999; Path=/', 'old=1; Max-Age=0'] });
      if (p === '/hmsweb/v2/users/devices') return q.headers.authorization === good ? ok([{ deviceId: 'C1', deviceType: 'camera', deviceName: 'Garage' }]) : out(401, { success: false });
      if (p === '/hmsweb/users/library') return ok([]);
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
