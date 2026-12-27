'use strict';
// Turning a camera, against a pretend ONVIF camera that checks the login like a real one.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), crypto = require('crypto');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'hub-ptz-'));
const camera = require('../adapters/camera');

function pretend(turns) {
  const got = [], skew = 3600000 * 5; // its clock is wrong, as cameras' clocks are
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
      const say = (code, x) => { r.writeHead(code); r.end('<SOAP-ENV:Envelope><SOAP-ENV:Body>' + x + '</SOAP-ENV:Body></SOAP-ENV:Envelope>'); };
      if (/GetSystemDateAndTime/.test(b)) { const d = new Date(Date.now() + skew), t = (k, v) => '<tt:' + k + '>' + v + '</tt:' + k + '>'; return say(200, '<tt:UTCDateTime><tt:Time>' + t('Hour', d.getUTCHours()) + t('Minute', d.getUTCMinutes()) + t('Second', d.getUTCSeconds()) + '</tt:Time><tt:Date>' + t('Year', d.getUTCFullYear()) + t('Month', d.getUTCMonth() + 1) + t('Day', d.getUTCDate()) + '</tt:Date></tt:UTCDateTime>'); }
      const f = (re) => (re.exec(b) || [])[1] || '', made = f(/<Created[^>]*>([^<]+)</);
      const ok = f(/<Password [^>]*>([^<]+)</) === crypto.createHash('sha1').update(Buffer.concat([Buffer.from(f(/<Nonce[^>]*>([^<]+)</), 'base64'), Buffer.from(made + 'p@ss')])).digest('base64') && f(/<Username>([^<]+)</) === 'cam' && Math.abs(Date.parse(made) - Date.now() - skew) < 5000;
      if (!ok) return say(400, '<SOAP-ENV:Fault><SOAP-ENV:Subcode>ter:NotAuthorized</SOAP-ENV:Subcode><SOAP-ENV:Text xml:lang="en">Authority failure</SOAP-ENV:Text></SOAP-ENV:Fault>');
      const x = '<tt:XAddr>http://10.9.9.9:2020/onvif/service</tt:XAddr>';
      if (/GetDeviceInformation/.test(b)) return say(200, '<tds:Model>C500</tds:Model><tds:SerialNumber>n1</tds:SerialNumber>');
      if (/GetCapabilities/.test(b)) return say(200, '<tt:Media>' + x + '</tt:Media>' + (turns ? '<tt:PTZ>' + x + '</tt:PTZ>' : ''));
      if (/GetProfiles/.test(b)) return say(200, '<trt:Profiles token="profile_0" fixed="true"><tt:Name>a</tt:Name></trt:Profiles><trt:Profiles fixed="true" token="profile_1"><tt:PTZConfiguration token="PTZToken"/></trt:Profiles>');
      if (/<RelativeMove/.test(b) && turns === 'old') return say(500, '<SOAP-ENV:Fault><SOAP-ENV:Text xml:lang="en">Optional Action Not Implemented</SOAP-ENV:Text></SOAP-ENV:Fault>');
      const m = /<PanTilt x="([-\d.]+)" y="([-\d.]+)"/.exec(b); got.push(/<Stop/.test(b) ? 'stop' : /ContinuousMove/.test(b) && /profile_1/.test(b) ? m[1] + ',' + m[2] : /<RelativeMove/.test(b) && /TranslationGenericSpace/.test(b) ? 'step ' + m[1] + ',' + m[2] : '?'); say(200, '<ok/>');
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, got, port: srv.address().port })));
}
const dev = (port, pw) => ({ id: 'camera-t', ip: '127.0.0.1', caps: [], info: {}, state: {}, config: { onvifPort: port, url: 'rtsp://cam:' + encodeURIComponent(pw || 'p@ss') + '@127.0.0.1:' + port + '/stream2' } });

test('a camera that turns gets arrows, moves while held and stops', async () => {
  const c = await pretend(true), d = dev(c.port);
  await camera.refresh(d);
  assert.deepStrictEqual(d.caps, ['snapshot', 'live', 'turn'], d.info.turnNote);
  assert.deepStrictEqual(d.config.self, { serial: 'n1', model: 'C500' }, 'known again at another address');
  const t = Date.now();
  await Promise.all([camera.look(d, -1, 0), camera.look(d, 0, 0)]);
  assert.deepStrictEqual(c.got, ['-1.00,0.00', 'stop']);
  assert.ok(Date.now() - t >= 290, 'a quick tap still moves it a step');
  c.srv.close();
});
test('one that can\'t turn, or refuses the login, says so', async () => {
  const c = await pretend(false), d = dev(c.port);
  await camera.refresh(d);
  assert.deepStrictEqual(d.caps, ['snapshot', 'live']); assert.match(d.info.turnNote, /says it can't turn/);
  await assert.rejects(camera.look(d, 1, 0), /can't be turned/);
  const w = dev(c.port, 'wrong'); await camera.refresh(w);
  assert.match(w.info.turnNote, /refused the camera account/);
  c.srv.close();
});
test('a tap is one step, always as big; quick taps wait for each other', async () => {
  const c = await pretend(true), d = dev(c.port); await camera.refresh(d); const t = Date.now();
  await Promise.all([camera.step(d, 1, 0), camera.step(d, 1, 0), camera.step(d, 0, -1), camera.step(d, 1, 0)]);
  assert.deepStrictEqual(c.got, ['step 0.06,0.00', 'step 0.06,0.00', 'step 0.00,-0.12'], 'no more than three waiting'); assert.ok(Date.now() - t >= 1150);
  c.srv.close();
  const o = await pretend('old'), e = dev(o.port); await camera.refresh(e); await camera.step(e, -1, 0); await camera.step(e, -1, 0);
  assert.deepStrictEqual(o.got, ['-1.00,0.00', 'stop', '-1.00,0.00', 'stop'], 'one that only knows go and stop'); o.srv.close();
});
