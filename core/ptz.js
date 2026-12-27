'use strict';
// Turning a camera (left, right, up, down) the standard way, ONVIF, with the camera's own account. Tapo cameras that turn answer on port 2020.

const crypto = require('crypto');
const net = require('./net');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The password is never sent, only a one-time hash of it, stamped with the camera's own time (it refuses other times).
function header(who) {
  const nonce = crypto.randomBytes(16), created = new Date(Date.now() + (who.skew || 0)).toISOString().replace(/\.\d+Z/, 'Z');
  const digest = crypto.createHash('sha1').update(Buffer.concat([nonce, Buffer.from(created + who.pass)])).digest('base64');
  const ns = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-';
  return '<s:Header><Security s:mustUnderstand="1" xmlns="' + ns + 'wssecurity-secext-1.0.xsd"><UsernameToken><Username>' + esc(who.user) + '</Username>' +
    '<Password Type="' + ns + 'username-token-profile-1.0#PasswordDigest">' + digest + '</Password>' +
    '<Nonce EncodingType="' + ns + 'soap-message-security-1.0#Base64Binary">' + nonce.toString('base64') + '</Nonce>' +
    '<Created xmlns="' + ns + 'wssecurity-utility-1.0.xsd">' + created + '</Created></UsernameToken></Security></s:Header>';
}
async function ask(url, body, who) {
  const xml = '<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">' + (who ? header(who) : '') + '<s:Body>' + body + '</s:Body></s:Envelope>';
  const r = await net.request('POST', url, { body: xml, headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' }, timeout: 4000 });
  if (r.status === 200 && !/<[\w-]*:?Fault[\s>]/.test(r.body)) return r.body;
  const why = (/<[\w-]*:?Text[^>]*>([^<]+)</.exec(r.body) || [])[1] || 'answer ' + r.status;
  throw Object.assign(new Error(why.trim().slice(0, 120)), { said: true, refused: /NotAuthorized|not authorized|auth/i.test(r.body) || r.status === 401 });
}
const DEV = 'xmlns="http://www.onvif.org/ver10/device/wsdl"', MEDIA = 'xmlns="http://www.onvif.org/ver10/media/wsdl"', PTZ = 'xmlns="http://www.onvif.org/ver20/ptz/wsdl"';

const clocks = new Map(); // camera -> how far off its clock is: asked once an hour, so an arrow doesn't wait for it
async function login(base, user, pass) {
  const host = new URL(base).host, known = clocks.get(host);
  if (known && Date.now() - known.at < 3600000) return { user, pass, skew: known.skew };
  const xml = await ask(base, '<GetSystemDateAndTime ' + DEV + '/>').catch(() => '');
  const utc = (/<[\w-]*:?UTCDateTime>([\s\S]*?)<\/[\w-]*:?UTCDateTime>/.exec(xml) || [])[1] || '';
  const n = (k) => Number((new RegExp('<[\\w-]*:?' + k + '>(\\d+)<').exec(utc) || [])[1]);
  const at = Date.UTC(n('Year'), n('Month') - 1, n('Day'), n('Hour'), n('Minute'), n('Second'));
  const skew = at > 0 ? at - Date.now() : 0;
  if (at > 0) clocks.set(host, { skew, at: Date.now() });
  return { user, pass, skew };
}

// Can this camera turn? Returns { url, token } to steer it with, or null if it says it can't. Throws if it doesn't answer.
async function find(ip, user, pass, port) {
  const base = 'http://' + ip + ':' + (port || 2020) + '/onvif/device_service', who = await login(base, user, pass);
  const caps = await ask(base, '<GetCapabilities ' + DEV + '><Category>All</Category></GetCapabilities>', who);
  const addr = (k) => {
    const part = (new RegExp('<([\\w-]*:?)' + k + '>([\\s\\S]*?)</\\1' + k + '>').exec(caps) || [])[2] || '', m = /<[\w-]*:?XAddr>\s*https?:\/\/[^/<]+([^<\s]*)/.exec(part);
    return m ? 'http://' + ip + ':' + (port || 2020) + m[1].replace(/&amp;/g, '&') : null; // its own idea of its address can be out of date
  };
  const url = addr('PTZ');
  if (!url) return null;
  const list = await ask(addr('Media') || base, '<GetProfiles ' + MEDIA + '/>', who);
  for (const p of list.split(/<[\w-]*:?Profiles\s/).slice(1)) {
    const token = (/^[^>]*\btoken="([^"]+)"/.exec(p) || [])[1];
    if (token && /<[\w-]*:?PTZConfiguration[\s>]/.test(p)) return { url, token };
  }
  return null;
}

// Which camera is this? { model, serial }. Only one that knows this account answers, and the password itself isn't sent (see header).
async function whoIs(ip, user, pass, port) {
  const base = 'http://' + ip + ':' + (port || 2020) + '/onvif/device_service';
  const xml = await ask(base, '<GetDeviceInformation ' + DEV + '/>', await login(base, user, pass)).catch((e) => { clocks.delete(new URL(base).host); throw e; }), get = (k) => ((new RegExp('<[\\w-]*:?' + k + '>([^<]*)<').exec(xml) || [])[1] || '').trim();
  return { model: get('Model'), serial: get('SerialNumber') };
}

// x: -1 left … 1 right, y: -1 down … 1 up. Both 0: stop.
async function move(turn, user, pass, x, y) {
  try { return await moveOnce(turn, user, pass, x, y); }
  catch (e) { if (!e.refused || !clocks.delete(new URL(turn.url).host)) throw e; return moveOnce(turn, user, pass, x, y); } // its clock was changed: ask again
}
// One tap: always the same bit further (28 December 2026: "I click it once and sometimes it does a little and sometimes a lot"). Starting and stopping it turned as long
// as the stop took to get there; this tells the camera how far, and it stops by itself. About a sixth of what it sees.
const STEP = [0.06, 0.12], SPACE = ' space="http://www.onvif.org/ver10/tptz/PanTiltSpaces/TranslationGenericSpace"';
async function step(turn, user, pass, x, y) {
  try { return await stepOnce(turn, user, pass, x, y); }
  catch (e) { if (!e.refused || !clocks.delete(new URL(turn.url).host)) throw e; return stepOnce(turn, user, pass, x, y); }
}
async function stepOnce(turn, user, pass, x, y) {
  const one = async (space) => ask(turn.url, '<RelativeMove ' + PTZ + '><ProfileToken>' + esc(turn.token) + '</ProfileToken><Translation><PanTilt x="' + (x * STEP[0]).toFixed(2) + '" y="' + (y * STEP[1]).toFixed(2) + '"' + space +
    ' xmlns="http://www.onvif.org/ver10/schema"/></Translation></RelativeMove>', await login(turn.url, user, pass));
  if (!turn.noStep) {
    try { return await one(SPACE); } catch (e) { if (e.refused || !e.said) throw e; }
    try { return await one(''); } catch (e) { if (e.refused || !e.said) throw e; console.log('[camera] takes no steps: ' + e.message); turn.noStep = true; }
  }
  await moveOnce(turn, user, pass, x, y); // one that only knows go and stop: for the same time, counted from when it said yes
  await new Promise((ok) => setTimeout(ok, 350));
  return moveOnce(turn, user, pass, 0, 0);
}
async function moveOnce(turn, user, pass, x, y) {
  const who = await login(turn.url, user, pass), tok = '<ProfileToken>' + esc(turn.token) + '</ProfileToken>';
  const v = (k) => '<PanTilt x="' + (x * k).toFixed(2) + '" y="' + (y * k).toFixed(2) + '" xmlns="http://www.onvif.org/ver10/schema"/>';
  if (!x && !y) return ask(turn.url, '<Stop ' + PTZ + '>' + tok + '<PanTilt>true</PanTilt><Zoom>false</Zoom></Stop>', who);
  try { return await ask(turn.url, '<ContinuousMove ' + PTZ + '>' + tok + '<Velocity>' + v(1) + '</Velocity></ContinuousMove>', who); }
  catch (e) { if (e.refused) throw e; return ask(turn.url, '<RelativeMove ' + PTZ + '>' + tok + '<Translation>' + v(0.12) + '</Translation></RelativeMove>', who); } // some only know steps
}

module.exports = { whoIs, find, move, step };
