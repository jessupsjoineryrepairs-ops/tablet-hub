// Colour schemes for the lights: the sets of colours to choose from after tapping an effect (lights.js) and while making one (maker.js), each with a picture to know it by.
(function () {
  'use strict';
  // name, colours, what it's good for (c calm, n nature, l lively, s sparkle, x Christmas)
  var LIST = [
    ['Christmas', ['#ff0000', '#00c81e', '#ff8c00', '#ffffff'], 'x'], ['Snow and pine', ['#ffffff', '#0a7828', '#bee6ff', '#00c850'], 'x'], ['Candy cane', ['#ff0000', '#ffffff'], 'x'],
    ['Santa', ['#ff0000', '#ffffff', '#ffb400'], 'x'], ['Rainbow', ['#ff0000', '#ff9600', '#ffe600', '#00d23c', '#0078ff', '#9600ff'], 'l'], ['Sunset', ['#ff3c00', '#ff9600', '#ff2878', '#8c28c8'], 'cn'],
    ['Sunrise', ['#ff2850', '#ff7828', '#ffc83c', '#fff0c8'], 'c'], ['Savannah', ['#ffb400', '#ff6400', '#b42800', '#7a1e3c'], 'n'], ['Beach', ['#00c8dc', '#ffe6a0', '#ff965a', '#0082c8'], 'c'],
    ['Ocean', ['#0028c8', '#0096ff', '#00dcc8', '#bef0ff'], 'cns'], ['Tropical', ['#00dc96', '#ffdc00', '#ff3c78', '#00a0ff'], 'nl'], ['Forest', ['#0a5a14', '#3cc828', '#c8dc28', '#00785a'], 'n'],
    ['Northern lights', ['#00ff82', '#00c8b4', '#5028ff', '#b400c8'], 'cns'], ['Fire', ['#ff1e00', '#ff6e00', '#ffb428'], 'nl'], ['Candlelight', ['#ff8c28', '#ffaa46', '#ff6e14'], 'c'],
    ['Ice', ['#0a3cff', '#64beff', '#ffffff'], 'nsx'], ['Galaxy', ['#1e00a0', '#7800ff', '#ff28b4', '#0050ff'], 'cls'], ['Lavender', ['#9664ff', '#c8a0ff', '#ff96dc'], 'c'],
    ['Candy', ['#ff4696', '#ffffff', '#78dcff', '#c896ff'], 'l'], ['Unicorn', ['#ff78c8', '#a078ff', '#5ad2ff', '#fff08c'], 's'], ['Bubblegum', ['#ff50a0', '#ff96c8', '#6ee6ff'], 'l'],
    ['Neon', ['#ff00c8', '#00ffdc', '#aaff00', '#7800ff'], 'l'], ['Party', ['#ff0078', '#00c8ff', '#ffc800', '#7800ff', '#00e664'], 'l'], ['Gaming', ['#ff0032', '#7800ff', '#0050ff'], 'l'],
    ['Kiwi', ['#78c800', '#c8f03c', '#5a3200', '#f0ffc8'], 'n'], ['Pōhutukawa', ['#ff0a28', '#c80014', '#0a7832', '#ffd200'], 'nx'], ['Lemon and lime', ['#fff000', '#a0ff00', '#32d200'], 'l'],
    ['Romance', ['#ff0040', '#ff5a8c', '#b4003c'], 'c'], ['Halloween', ['#ff6400', '#7800c8', '#32dc00'], 'l'],
    ['Lagoon', ['#003cff', '#00a0dc', '#00f0be'], 'cn'], ['Molten', ['#8c0000', '#ff2800', '#ff8c00', '#ffdc46'], 'nl'], ['Velvet', ['#ff6400', '#ff0064', '#7800dc'], 'cl'], ['Midnight', ['#0a1e96', '#3c14b4', '#0064c8'], 'cs'],
    ['Emerald', ['#00c864', '#00a08c', '#64f050'], 'ns'], ['Ruby', ['#ff0032', '#be0050', '#ff503c'], 'cl'], ['Gold', ['#ffaa14', '#ff7800', '#ffcd50'], 'csx'], ['Cyberpunk', ['#ff0096', '#00e6ff', '#ffe600'], 'l'],
    ['Retro', ['#ff5a3c', '#ffb428', '#00b4aa', '#c83c78'], 'l'], ['Peacock', ['#0050c8', '#00b4a0', '#7828d2', '#50dc3c'], 'nl'], ['Cherry blossom', ['#ff78aa', '#ffbed2', '#ff5082', '#c8ff96'], 'n'],
    ['Aqua', ['#00ffc8', '#00c8ff', '#0082ff'], 'cns'], ['Goodnight', ['#c84600', '#a01e00', '#6e143c'], 'c'], ['All Blacks', ['#ffffff', '#101018', '#c8d2e6'], ''], ['Watermelon', ['#ff2850', '#ff6e82', '#1eb43c', '#8cf05a'], 'l'],
    // 30 December 2026: "can you make some more colour schemes?"
    ['Aurora rose', ['#ff2d8c', '#8c3cff', '#00dcb4'], 'cn'], ['Peach sorbet', ['#ff7850', '#ffaa6e', '#ff5078'], 'c'], ['Lilac dusk', ['#6432dc', '#b464ff', '#ff78b4'], 'c'], ['Honey', ['#ff8200', '#ffb41e', '#ff5a00'], 'c'],
    ['Blue hour', ['#0032dc', '#3c64ff', '#8c50ff'], 'c'], ['Rose gold', ['#ff5a6e', '#ff9650', '#ffc896'], 'cs'], ['Warm wine', ['#b40032', '#ff3c28', '#780050'], 'c'], ['Mint tea', ['#00c882', '#64e6aa', '#00a0a0'], 'c'],
    ['Milford Sound', ['#006450', '#00a0c8', '#3cc878', '#0050b4'], 'n'], ['Rainforest', ['#009632', '#8cdc00', '#00c8a0', '#ffc800'], 'n'], ['Autumn', ['#ff6400', '#ffaa00', '#c81e00', '#8c5000'], 'n'], ['Coral reef', ['#ff5046', '#ff9664', '#00d2d2', '#0078ff'], 'n'],
    ['Volcano', ['#ff0000', '#ff5000', '#500a28', '#ffb400'], 'n'], ['Glacier', ['#0064ff', '#00d2ff', '#b4f0ff'], 'n'], ['Kōwhai', ['#ffd200', '#ffa000', '#28aa3c'], 'n'], ['Thunderstorm', ['#1e28b4', '#6446ff', '#e6f0ff'], 'n'],
    ['Electric', ['#0050ff', '#00f0ff', '#a000ff'], 'l'], ['Miami', ['#ff1e96', '#ff8232', '#00d2e6', '#7832ff'], 'l'], ['Disco fever', ['#ff00aa', '#ffd200', '#00e678', '#0096ff', '#aa00ff'], 'l'], ['Toxic', ['#b4ff00', '#00ff50', '#5000c8'], 'l'],
    ['Fruit salad', ['#ff3250', '#ffa000', '#fff000', '#64dc00', '#c832ff'], 'l'], ['Red and blue', ['#ff0014', '#0032ff'], 'l'], ['Pink and teal', ['#ff28a0', '#00dcc8'], 'l'], ['Arcade', ['#ffe600', '#ff0050', '#00aaff', '#00f064'], 'l'],
    ['Champagne', ['#ffbe5a', '#ff9628', '#fff0d2'], 'sx'], ['Fireworks', ['#ffb400', '#ff0050', '#00b4ff', '#aa32ff', '#ffffff'], 'ls'], ['Gingerbread', ['#ff7814', '#c83200', '#ffdcb4', '#00a03c'], 'x'], ['Frosted berries', ['#dc0032', '#ff6e96', '#c8ebff', '#5a1ec8'], 'x']];
  var GROUPS = [['Calm', /c/], ['Nature', /n/], ['Bright', /[ls]/], ['Festive', /x/]];
  function rgb(h) { var n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
  function css(c, v, a) { return 'rgba(' + c.map(function (x) { return Math.max(0, Math.min(255, Math.round(v <= 1 ? x * v : x + (255 - x) * (v - 1)))); }).join() + ',' + (a == null ? 1 : a) + ')'; } // v: 0-1 darker, 1-2 lighter
  // Its picture: the colours as folds of shining silk, side by side, and nothing else ("I want to remove the icons and the stars", 30 December 2026). Drawn once: nothing on it
  // moves, so it costs an old tablet nothing.
  function draw(c, colors) {
    var k = Math.min(window.devicePixelRatio || 1, 1.5), w = c.width = Math.max(40, Math.round((c.clientWidth || 180) * k)), h = c.height = Math.max(24, Math.round((c.clientHeight || 100) * k)), g = c.getContext('2d'), n = colors.length, i, y, q;
    var lean = h * 0.55, wide = (w + lean) / n, edge = function (i, y) { return i * wide - lean * y / h + Math.sin(y / h * 4.2 + i * 1.7) * Math.min(wide * 0.16, h * 0.1); };
    for (i = 0; i < n; i++) {
      var col = rgb(colors[i]), x0 = i * wide - lean / 2, dark = Math.max(col[0], col[1], col[2]) < 60;
      g.beginPath(); g.moveTo(i ? edge(i, 0) : -w, 0); for (y = 0; y <= h + 3; y += 4) g.lineTo(i ? edge(i, y) : -w, y); for (y = h + 4; y >= 0; y -= 4) g.lineTo(i === n - 1 ? w * 2 : edge(i + 1, y) + 1, y); g.closePath();
      q = g.createLinearGradient(x0, 0, x0 + wide, h * 0.35); q.addColorStop(0, css(col, 0.6)); q.addColorStop(0.3, css(col, 1)); q.addColorStop(0.47, css(col, dark ? 1.18 : 1.5)); q.addColorStop(0.62, css(col, 1)); q.addColorStop(1, css(col, 0.68)); g.fillStyle = q; g.fill();
    }
    q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(255,255,255,.3)'); q.addColorStop(0.42, 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(0,0,12,.22)'); g.fillStyle = q; g.fillRect(0, 0, w, h);
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // attrs: what is on the button; s: [name, colours, …]. paint() draws the pictures of those in the box, a few at a time.
  function tile(attrs, s, cls, img) { return '<button ' + attrs + ' class="sch' + (cls ? ' ' + cls : '') + '"><span>' + (img ? '<img alt="" data-cs="' + esc(s[1].join()) + '">' : '<canvas data-cs="' + esc(s[1].join()) + '"></canvas>') + '</span><b>' + esc(s[0]) + '</b></button>'; }
  // img: a small picture that is made once and kept, for a row that is put on the page again and again (app.js, fxcPut).
  var PICS = {}; function picture(k) { if (!PICS[k]) { var c = document.createElement('canvas'); draw(c, k.split(',')); PICS[k] = c.toDataURL('image/jpeg', 0.85); } return PICS[k]; }
  // row: a box that scrolls; then only those in sight, or nearly, get their picture.
  function paint(box, row) {
    if (row && window.IntersectionObserver) { var eye = new IntersectionObserver(function (e) { e.forEach(function (x) { var c = x.target; if (!x.isIntersecting) return; eye.unobserve(c); c.src = picture(c.getAttribute('data-cs')); c.removeAttribute('data-cs'); }); }, { root: row, rootMargin: '160px 0px' }); return [].forEach.call(row.querySelectorAll('img[data-cs]'), function (c) { eye.observe(c); }); }
    var l = [].slice.call(box.querySelectorAll('[data-cs]')), next = function () { var t = performance.now(), c; while (l.length && performance.now() - t < 7) { c = l.shift(); if (!c.isConnected || !c.hasAttribute('data-cs')) continue; if (c.tagName === 'IMG') c.src = picture(c.getAttribute('data-cs')); else draw(c, c.getAttribute('data-cs').split(',')); c.removeAttribute('data-cs'); } if (l.length) requestAnimationFrame(next); }; next();
  }
  function find(colors) { var k = colors.join(); return LIST.filter(function (s) { return s[1].join() === k; })[0] || null; }
  window.HubSchemes = { LIST: LIST, GROUPS: GROUPS, tile: tile, paint: paint, find: find };
})();
