// The hub's colour themes. The style sheets are written in the hub's own purple and blue; for another theme every such colour is turned to
// the theme's, as light or dark as it was (OKLCH), so words stay readable. Reds, greens and ambers that mean something are left alone.
// Used by the hub (server.js hands out recoloured style sheets) and by the page (drawings made in script, the theme buttons).
(function (root) {
  'use strict';
  // hue: buttons and highlights; back: the dark behind them; c, bc: how colourful each is; up: a little lighter, for colours that turn muddy;
  // to: light colours lean to this hue, so buttons and highlights run from one colour into another
  var LOOKS = [
    { id: 'purple', name: 'Purple and blue' },
    { id: 'ocean', name: 'Ocean', hue: 245, back: 250, c: 0.8, bc: 0.8, up: 0.03 },
    { id: 'lagoon', name: 'Lagoon', hue: 195, back: 215, c: 0.6, bc: 0.7, up: 0.03 },
    { id: 'forest', name: 'Forest', hue: 150, back: 160, c: 0.75, bc: 0.55, up: 0.02 },
    { id: 'gold', name: 'Gold', hue: 78, back: 65, c: 0.7, bc: 0.4, up: 0.07 },
    { id: 'sunset', name: 'Sunset', hue: 45, back: 15, c: 0.85, bc: 0.7, up: 0.06 },
    { id: 'ruby', name: 'Ruby', hue: 20, back: 12, c: 0.95, bc: 0.7, up: 0 },
    { id: 'rose', name: 'Rose', hue: 350, back: 335, c: 0.9, bc: 0.75, up: 0.04 },
    { id: 'graphite', name: 'Graphite', hue: 260, back: 260, c: 0.12, bc: 0.12, up: 0 },
    { id: 'christmas', name: 'Christmas', hue: 25, back: 155, c: 1, bc: 0.6, up: 0, only: 12 },
    { id: 'aurora', name: 'Northern Lights', hue: 165, to: 130, back: 295, c: 0.8, bc: 0.85, up: 0.03 },
    { id: 'miami', name: 'Miami Nights', hue: 350, to: 320, back: 265, c: 1.05, bc: 1, up: 0.04 },
    { id: 'midnightgold', name: 'Midnight Gold', hue: 75, to: 92, back: 262, c: 0.75, bc: 0.75, up: 0.06 },
    { id: 'volcano', name: 'Volcano', hue: 32, to: 75, back: 20, c: 1, bc: 0.35, up: 0.03 },
    { id: 'peacock', name: 'Peacock', hue: 200, to: 165, back: 305, c: 0.7, bc: 0.8, up: 0.03 },
    { id: 'tropical', name: 'Tropical', hue: 30, to: 60, back: 195, c: 0.95, bc: 0.6, up: 0.04 },
    { id: 'blossom', name: 'Cherry Blossom', hue: 355, to: 5, back: 345, c: 0.7, bc: 0.45, up: 0.05 },
    { id: 'galaxy', name: 'Galaxy', hue: 318, to: 270, back: 278, c: 1.05, bc: 1.1, up: 0.01 },
    { id: 'rainforest', name: 'Rainforest', hue: 138, to: 118, back: 170, c: 0.9, bc: 0.7, up: 0.03 },
    { id: 'copper', name: 'Copper', hue: 52, to: 65, back: 240, c: 0.6, bc: 0.35, up: 0.03 },
    { id: 'ice', name: 'Glacier', hue: 225, to: 205, back: 235, c: 0.6, bc: 0.55, up: 0.05 },
    { id: 'berry', name: 'Berry', hue: 5, to: 340, back: 325, c: 0.95, bc: 0.85, up: 0.01 },
    { id: 'mint', name: 'Mint Chocolate', hue: 170, to: 160, back: 45, c: 0.6, bc: 0.4, up: 0.04 },
    { id: 'reef', name: 'Coral Reef', hue: 20, to: 45, back: 230, c: 0.85, bc: 0.85, up: 0.05 },
    { id: 'electric', name: 'Electric Blue', hue: 260, to: 215, back: 268, c: 1.1, bc: 0.9, up: 0.02 },
    { id: 'emerald', name: 'Emerald Gold', hue: 85, to: 95, back: 158, c: 0.75, bc: 0.65, up: 0.06 }
  ];
  function look(id) { for (var i = 1; i < LOOKS.length; i++) if (LOOKS[i].id === id) return LOOKS[i]; return null; }

  function lin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function gam(v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }
  function toLch(r, g, b) {
    r = lin(r); g = lin(g); b = lin(b);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    var A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.sqrt(A * A + B * B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
  }
  function fromLch(L, C, H) {
    for (;; C -= 0.004) { // less colourful until a screen can show it
      if (C < 0) C = 0;
      var a = C * Math.cos(H * Math.PI / 180), b = C * Math.sin(H * Math.PI / 180), l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3), m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3), s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
      var o = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
      if (!C || o.every(function (v) { return v > -0.001 && v < 1.001; })) return o.map(function (v) { return Math.round(Math.max(0, Math.min(1, gam(Math.max(0, v)))) * 255); });
    }
  }
  var KEEP = '66,133,244'; // Google's blue
  function turn(t, r, g, b) {
    if (r + ',' + g + ',' + b === KEEP) return null;
    var c = toLch(r, g, b), own = c[2] >= 262 && c[2] <= 315 && c[1] > 0.008, greyBlue = c[2] >= 235 && c[2] < 262 && c[1] > 0.008 && (c[1] < 0.06 || r === 42 && g === 127);
    if (!own && !greyBlue) return null;
    var dark = c[0] < 0.42, off = own ? (c[2] - 283) * 0.5 : 0;
    return fromLch(Math.min(0.98, c[0] + (dark || c[0] > 0.75 ? 0 : t.up)), c[1] * (dark ? t.bc : t.c), ((dark ? t.back : lean(t, c[0])) + off + 360) % 360);
  }
  function lean(t, l) { if (t.to == null) return t.hue; var d = (t.to - t.hue + 540) % 360 - 180; return t.hue + d * Math.max(0, Math.min(1, (l - 0.5) / 0.28)); }
  function hex(o) { return '#' + o.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join(''); }
  // Any text with colours in it (a style sheet, or just '#6d5ef0').
  function tint(text, id) {
    var t = look(id); if (!t) return text;
    var seen = {};
    return String(text).replace(/#([0-9a-f]{6})\b|(rgba?\()(\d+),(\s*)(\d+),(\s*)(\d+)/gi, function (all, h, fn, r, s1, g, s2, b) {
      if (seen[all]) return seen[all];
      var o = h ? turn(t, parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4), 16)) : turn(t, +r, +g, +b);
      return (seen[all] = !o ? all : h ? hex(o) : fn + o[0] + ',' + s1 + o[1] + ',' + s2 + o[2]);
    });
  }
  var api = { list: LOOKS, has: function (id) { return id === 'purple' || !!look(id); }, tint: tint, sheet: function (css, id) { return tint(css, id) + '\n:root { --look: ' + (look(id) ? id : 'purple') + '; }\n'; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HubLooks = api;
})(this);
