'use strict';
// By whom something is being done just now ("Nova", "the hub tablet", "the timer ..."), all the way down to the device: so the hub can say who blocked a phone, and when.
const als = new (require('async_hooks').AsyncLocalStorage)();
const by = (who, fn) => als.run(who, fn), who = () => als.getStore() || '';
// Which screen: the tablet the hub runs on, a phone or a computer.
function screen(req) {
  const ua = String((req.headers || {})['user-agent'] || ''), here = /^(::ffff:)?127\.|^::1$/.test((req.socket || {}).remoteAddress || '');
  return here ? 'the hub tablet' : /ipad|tablet/i.test(ua) ? 'a tablet' : /mobile|iphone/i.test(ua) ? 'a phone with the hub open' : /android/i.test(ua) ? 'a tablet' : /macintosh|windows|cros|linux/i.test(ua) ? 'a computer with the hub open' : 'another screen';
}
module.exports = { by, who, screen };
