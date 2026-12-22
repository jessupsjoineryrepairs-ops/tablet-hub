'use strict';
// The 6-digit sign-in code in an email (Dyson, Arlo). Emails are full of other 6-digit numbers: colours (#333333), sizes in the
// styles, order numbers. So: styles and tags go first, colours never count, and a number right after the word "code" wins.
function findCode(raw) {
  const text = String(raw || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ').replace(/&#?\w+;/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ');
  const near = /\b(?:code|passcode|password|pin|otp)\b[^0-9#]{0,120}(?<![#\w-])(\d{6})(?![\w-])/i.exec(text), before = /(?<![#\w-])(\d{6})(?![\w-])[^0-9]{0,60}\bcode\b/i.exec(text);
  const any = /(?<![#\w-])(\d{6})(?![\w-])/.exec(text), m = near || before || any;
  return m ? m[1] : null;
}
module.exports = { findCode };
