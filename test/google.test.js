'use strict';
// The Google sign-in lasts: one refusal isn't the end of it, and one that will run out is told beforehand (core/google.js).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.HUB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-google-')); process.env.HUB_GOOGLE_TRY_MS = '60';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), DAY = 86400000;

test('refused once: still signed in; refused for good: signed out, and back by itself should Google take it again; an end is told beforehand', async () => {
  let no = false, more = {}, asked = 0;
  const web = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { const bad = no && /refresh_token/.test(b); asked++; r.writeHead(bad ? 400 : 200); r.end(JSON.stringify(bad ? { error: 'invalid_grant' } : Object.assign({ access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: 's' }, more))); }); });
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); process.env.HUB_GOOGLE_OAUTH = 'http://127.0.0.1:' + web.address().port;
  try {
    const { Google } = require('../core/google'), store = require('../core/store'), g = new Google(1); g.refreshAll = async () => {};
    const signIn = async () => { g.configure({ clientId: 'c', clientSecret: 'x' }); await g.finishSignIn('code', new URL(g.authUrl()).searchParams.get('state')); }, s = () => store.load().google, look = () => { g.access = null; return g._accessToken(); };
    await signIn(); assert.deepStrictEqual([g.view().signedIn, g.view().testing, g.view().endsAt], [true, undefined, undefined]);
    // A hiccup.
    no = true; await assert.rejects(look(), /trying again/); assert.ok(g.view().signedIn); const n = asked; await assert.rejects(look(), /trying again/); assert.strictEqual(asked, n, 'not asked over and over');
    no = false; await sleep(70); assert.strictEqual(await look(), 'a'); assert.ok(g.view().signedIn && !s().refused);
    // It stays no.
    no = true; await assert.rejects(look()); await sleep(200); await assert.rejects(look(), /expired/); assert.deepStrictEqual([g.view().signedIn, s().refreshToken, g.view().testing], [false, 'r', undefined]);
    s().signedAt = s().ended - 7 * DAY; assert.strictEqual(g.view().testing, true, 'after seven days: it is that project in Testing');
    no = false; await sleep(750); assert.strictEqual(await look(), 'a'); assert.strictEqual(g.view().signedIn, true);
    // Google says that this one ends.
    more = { refresh_token_expires_in: 604799 }; await signIn(); assert.strictEqual(g.view().testing, true); assert.ok(Math.abs(g.view().endsAt - Date.now() - 7 * DAY) < 10000);
    more = {}; await signIn(); assert.deepStrictEqual([g.view().testing, g.view().endsAt], [undefined, undefined], 'published, and signed in once more');
    g.signOut(); assert.strictEqual(g.view().signedIn, false);
  } finally { web.close(); web.closeAllConnections(); }
});
