'use strict';
// What the button that opens Find Hub is called: the name given to it, or after the child whose bike has the tag. Asked for on 26 December 2026. Whose it is: a print of
// the first word of the names on the Wi-Fi ("Mias Phone" -> "Mia's bike"), so no name is written here.
const WHO = () => process.env.HUB_BIKE_WHO || 'ce5ecf21';
const print = (w) => require('crypto').createHash('sha256').update('hub ' + w).digest('hex').slice(0, 8);
function find(clients) {
  for (const c of clients || []) { const w = (/^[a-z]+/i.exec(String((c && c.name) || '').trim().replace(/['\u2019]/g, '')) || [''])[0].replace(/s$/i, ''); if (w.length > 2 && print(w.toLowerCase()) === WHO()) return w[0].toUpperCase() + w.slice(1) + '\'s bike'; }
  return '';
}
const clean = (t) => String(t || '').replace(/[<>\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
module.exports = { find, clean };
