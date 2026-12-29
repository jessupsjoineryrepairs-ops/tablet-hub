// Colour schemes for the lights: the sets of colours to choose from after tapping an effect (lights.js) and while making one (maker.js), each with a picture to know it by.
(function () {
  'use strict';
  // name, colours, what it's good for (c calm, n nature, l lively, s sparkle, x Christmas), the sign on its picture
  var LIST = [
    ['Christmas', ['#ff0000', '#00c81e', '#ff8c00', '#ffffff'], 'x', 'tree'], ['Snow and pine', ['#ffffff', '#0a7828', '#bee6ff', '#00c850'], 'x', 'tree'], ['Candy cane', ['#ff0000', '#ffffff'], 'x', 'candy'],
    ['Santa', ['#ff0000', '#ffffff', '#ffb400'], 'x', 'star'], ['Rainbow', ['#ff0000', '#ff9600', '#ffe600', '#00d23c', '#0078ff', '#9600ff'], 'l', 'spark'], ['Sunset', ['#ff3c00', '#ff9600', '#ff2878', '#8c28c8'], 'cn', 'sun'],
    ['Sunrise', ['#ff2850', '#ff7828', '#ffc83c', '#fff0c8'], 'c', 'sun'], ['Savannah', ['#ffb400', '#ff6400', '#b42800', '#7a1e3c'], 'n', 'sun'], ['Beach', ['#00c8dc', '#ffe6a0', '#ff965a', '#0082c8'], 'c', 'wave'],
    ['Ocean', ['#0028c8', '#0096ff', '#00dcc8', '#bef0ff'], 'cns', 'wave'], ['Tropical', ['#00dc96', '#ffdc00', '#ff3c78', '#00a0ff'], 'nl', 'flower'], ['Forest', ['#0a5a14', '#3cc828', '#c8dc28', '#00785a'], 'n', 'tree'],
    ['Northern lights', ['#00ff82', '#00c8b4', '#5028ff', '#b400c8'], 'cns', 'star'], ['Fire', ['#ff1e00', '#ff6e00', '#ffb428'], 'nl', 'flame'], ['Candlelight', ['#ff8c28', '#ffaa46', '#ff6e14'], 'c', 'flame'],
    ['Ice', ['#0a3cff', '#64beff', '#ffffff'], 'nsx', 'snow'], ['Galaxy', ['#1e00a0', '#7800ff', '#ff28b4', '#0050ff'], 'cls', 'star'], ['Lavender', ['#9664ff', '#c8a0ff', '#ff96dc'], 'c', 'flower'],
    ['Candy', ['#ff4696', '#ffffff', '#78dcff', '#c896ff'], 'l', 'candy'], ['Unicorn', ['#ff78c8', '#a078ff', '#5ad2ff', '#fff08c'], 's', 'spark'], ['Bubblegum', ['#ff50a0', '#ff96c8', '#6ee6ff'], 'l', 'candy'],
    ['Neon', ['#ff00c8', '#00ffdc', '#aaff00', '#7800ff'], 'l', 'bolt'], ['Party', ['#ff0078', '#00c8ff', '#ffc800', '#7800ff', '#00e664'], 'l', 'note'], ['Gaming', ['#ff0032', '#7800ff', '#0050ff'], 'l', 'bolt'],
    ['Kiwi', ['#78c800', '#c8f03c', '#5a3200', '#f0ffc8'], 'n', 'leaf'], ['Pōhutukawa', ['#ff0a28', '#c80014', '#0a7832', '#ffd200'], 'nx', 'flower'], ['Lemon and lime', ['#fff000', '#a0ff00', '#32d200'], 'l', 'leaf'],
    ['Romance', ['#ff0040', '#ff5a8c', '#b4003c'], 'c', 'heart'], ['Halloween', ['#ff6400', '#7800c8', '#32dc00'], 'l', 'moon'],
    ['Lagoon', ['#003cff', '#00a0dc', '#00f0be'], 'cn', 'wave'], ['Molten', ['#8c0000', '#ff2800', '#ff8c00', '#ffdc46'], 'nl', 'flame'], ['Velvet', ['#ff6400', '#ff0064', '#7800dc'], 'cl', 'heart'], ['Midnight', ['#0a1e96', '#3c14b4', '#0064c8'], 'cs', 'moon'],
    ['Emerald', ['#00c864', '#00a08c', '#64f050'], 'ns', 'gem'], ['Ruby', ['#ff0032', '#be0050', '#ff503c'], 'cl', 'gem'], ['Gold', ['#ffaa14', '#ff7800', '#ffcd50'], 'csx', 'spark'], ['Cyberpunk', ['#ff0096', '#00e6ff', '#ffe600'], 'l', 'bolt'],
    ['Retro', ['#ff5a3c', '#ffb428', '#00b4aa', '#c83c78'], 'l', 'note'], ['Peacock', ['#0050c8', '#00b4a0', '#7828d2', '#50dc3c'], 'nl', 'leaf'], ['Cherry blossom', ['#ff78aa', '#ffbed2', '#ff5082', '#c8ff96'], 'n', 'flower'],
    ['Aqua', ['#00ffc8', '#00c8ff', '#0082ff'], 'cns', 'drop'], ['Goodnight', ['#c84600', '#a01e00', '#6e143c'], 'c', 'moon'], ['All Blacks', ['#ffffff', '#101018', '#c8d2e6'], '', 'leaf'], ['Watermelon', ['#ff2850', '#ff6e82', '#1eb43c', '#8cf05a'], 'l', 'drop'],
    // 30 December 2026: "can you make some more colour schemes?"
    ['Aurora rose', ['#ff2d8c', '#8c3cff', '#00dcb4'], 'cn', 'star'], ['Peach sorbet', ['#ff7850', '#ffaa6e', '#ff5078'], 'c', 'sun'], ['Lilac dusk', ['#6432dc', '#b464ff', '#ff78b4'], 'c', 'moon'], ['Honey', ['#ff8200', '#ffb41e', '#ff5a00'], 'c', 'drop'],
    ['Blue hour', ['#0032dc', '#3c64ff', '#8c50ff'], 'c', 'moon'], ['Rose gold', ['#ff5a6e', '#ff9650', '#ffc896'], 'cs', 'gem'], ['Warm wine', ['#b40032', '#ff3c28', '#780050'], 'c', 'heart'], ['Mint tea', ['#00c882', '#64e6aa', '#00a0a0'], 'c', 'leaf'],
    ['Milford Sound', ['#006450', '#00a0c8', '#3cc878', '#0050b4'], 'n', 'wave'], ['Rainforest', ['#009632', '#8cdc00', '#00c8a0', '#ffc800'], 'n', 'leaf'], ['Autumn', ['#ff6400', '#ffaa00', '#c81e00', '#8c5000'], 'n', 'leaf'], ['Coral reef', ['#ff5046', '#ff9664', '#00d2d2', '#0078ff'], 'n', 'wave'],
    ['Volcano', ['#ff0000', '#ff5000', '#500a28', '#ffb400'], 'n', 'flame'], ['Glacier', ['#0064ff', '#00d2ff', '#b4f0ff'], 'n', 'snow'], ['Kōwhai', ['#ffd200', '#ffa000', '#28aa3c'], 'n', 'flower'], ['Thunderstorm', ['#1e28b4', '#6446ff', '#e6f0ff'], 'n', 'bolt'],
    ['Electric', ['#0050ff', '#00f0ff', '#a000ff'], 'l', 'bolt'], ['Miami', ['#ff1e96', '#ff8232', '#00d2e6', '#7832ff'], 'l', 'sun'], ['Disco fever', ['#ff00aa', '#ffd200', '#00e678', '#0096ff', '#aa00ff'], 'l', 'note'], ['Toxic', ['#b4ff00', '#00ff50', '#5000c8'], 'l', 'drop'],
    ['Fruit salad', ['#ff3250', '#ffa000', '#fff000', '#64dc00', '#c832ff'], 'l', 'candy'], ['Red and blue', ['#ff0014', '#0032ff'], 'l', 'bolt'], ['Pink and teal', ['#ff28a0', '#00dcc8'], 'l', 'heart'], ['Arcade', ['#ffe600', '#ff0050', '#00aaff', '#00f064'], 'l', 'star'],
    ['Champagne', ['#ffbe5a', '#ff9628', '#fff0d2'], 'sx', 'spark'], ['Fireworks', ['#ffb400', '#ff0050', '#00b4ff', '#aa32ff', '#ffffff'], 'ls', 'spark'], ['Gingerbread', ['#ff7814', '#c83200', '#ffdcb4', '#00a03c'], 'x', 'candy'], ['Frosted berries', ['#dc0032', '#ff6e96', '#c8ebff', '#5a1ec8'], 'x', 'snow']];
  var GROUPS = [['Calm', /c/], ['Nature', /n/], ['Bright', /[ls]/], ['Festive', /x/]];
  // [path in a square of 24, drawn as a line?]
  var SIGNS = {
    flame: ['M12 2c1 4 6 6.400 6 12a6 6 0 0 1-12 0c0-3 2-4 2.500-7 1.700 1 2.400 2 2.800 3.500C12.500 8 12.500 5 12 2z'], wave: ['M2 9c3-4 5-4 8 0s5 4 8 0c1.500-2 3-2.500 4-1.500M2 16c3-4 5-4 8 0s5 4 8 0c1.500-2 3-2.500 4-1.500', 1],
    leaf: ['M20.500 3C9 3 4 8 4 14c0 1.800.500 3.300 1.300 4.700L3.500 21l1.500 1.200 1.900-2.300C15 21.500 21 15 20.500 3z'], heart: ['M12 21C5 16 2.500 12.600 2.500 8.800A5 5 0 0 1 12 6.500a5 5 0 0 1 9.500 2.300C21.500 12.600 19 16 12 21z'],
    star: ['M12 2l2.900 6.600 7.100.700-5.400 4.700 1.600 7L12 17.300 5.800 21l1.600-7L2 9.300l7.100-.700z'], sun: ['M12 7a5 5 0 1 0 .01 0zM12 2v1.500M12 20.500V22M2 12h1.500M20.500 12H22M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1', 2], moon: ['M20.500 14.500A8.500 8.500 0 1 1 9.500 3.500a7 7 0 0 0 11 11z'],
    bolt: ['M13.500 2L4 14h6l-1.500 8L19 9.500h-6.500z'], tree: ['M12 2l5 7h-2.500l4 6h-5v6h-3v-6h-5l4-6H7z'], snow: ['M12 2.500v19M3.800 7.200l16.400 9.600M20.200 7.200L3.800 16.800M9.500 4l2.500 2 2.500-2M9.500 20l2.500-2 2.500 2', 1],
    flower: ['M12 9.200a4 4 0 1 0-3.400 4.300A4 4 0 1 0 12 17a4 4 0 1 0 3.400-3.500A4 4 0 1 0 12 9.200zM12 10.200a2 2 0 1 1-.01 0z'], drop: ['M12 2c4 5.500 6.500 8.500 6.500 12a6.500 6.500 0 0 1-13 0C5.500 10.500 8 7.500 12 2z'], gem: ['M6.500 4h11L22 10 12 21 2 10z'],
    note: ['M9 18.500a3 3 0 1 1-2-2.800V5l12-2.200v11.700a3 3 0 1 1-2-2.800V7.200L9 8.700z'], spark: ['M12 1.500c1 6.500 4 9.500 10.500 10.500-6.500 1-9.500 4-10.500 10.500C11 16 8 13 1.500 12 8 11 11 8 12 1.500z'], candy: ['M12 7.500a4.500 4.500 0 1 0 .01 0zM7.800 10.500L2 8v8l5.800-2.500zM16.200 10.500L22 8v8l-5.800-2.500z']
  };
  function rgb(h) { var n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
  function css(c, v, a) { return 'rgba(' + c.map(function (x) { return Math.max(0, Math.min(255, Math.round(v <= 1 ? x * v : x + (255 - x) * (v - 1)))); }).join() + ',' + (a == null ? 1 : a) + ')'; } // v: 0-1 darker, 1-2 lighter
  // Its picture: the colours as folds of shining silk, side by side, with glints and its sign. Drawn once: nothing on it moves, so it costs an old tablet nothing.
  function draw(c, colors, sign) {
    var k = Math.min(window.devicePixelRatio || 1, 1.5), w = c.width = Math.max(40, Math.round((c.clientWidth || 180) * k)), h = c.height = Math.max(24, Math.round((c.clientHeight || 100) * k)), g = c.getContext('2d'), n = colors.length, i, y, q;
    var lean = h * 0.55, wide = (w + lean) / n, edge = function (i, y) { return i * wide - lean * y / h + Math.sin(y / h * 4.2 + i * 1.7) * Math.min(wide * 0.16, h * 0.1); };
    for (i = 0; i < n; i++) {
      var col = rgb(colors[i]), x0 = i * wide - lean / 2, dark = Math.max(col[0], col[1], col[2]) < 60;
      g.beginPath(); g.moveTo(i ? edge(i, 0) : -w, 0); for (y = 0; y <= h + 3; y += 4) g.lineTo(i ? edge(i, y) : -w, y); for (y = h + 4; y >= 0; y -= 4) g.lineTo(i === n - 1 ? w * 2 : edge(i + 1, y) + 1, y); g.closePath();
      q = g.createLinearGradient(x0, 0, x0 + wide, h * 0.35); q.addColorStop(0, css(col, 0.6)); q.addColorStop(0.3, css(col, 1)); q.addColorStop(0.47, css(col, dark ? 1.18 : 1.5)); q.addColorStop(0.62, css(col, 1)); q.addColorStop(1, css(col, 0.68)); g.fillStyle = q; g.fill();
    }
    q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(255,255,255,.3)'); q.addColorStop(0.42, 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(0,0,12,.34)'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    [[0.12, 0.26, 0.1], [0.4, 0.68, 0.07], [0.62, 0.2, 0.085], [0.28, 0.46, 0.045]].forEach(function (s) { glint(g, s[0] * w, s[1] * h, s[2] * h * 1.5); });
    var S = SIGNS[sign]; if (!S) return;
    var z = Math.min(h * 0.5, w * 0.3) / 24; g.save(); g.translate(w - 24 * z - h * 0.13, h - 24 * z - h * 0.13); g.scale(z, z); g.shadowColor = 'rgba(0,0,20,.75)'; g.shadowBlur = 7 * k; g.shadowOffsetY = 1.5 * k; g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 2.3; g.lineCap = g.lineJoin = 'round';
    var p = new Path2D(S[0]); if (S[1] !== 1) g.fill(p, 'evenodd'); if (S[1]) g.stroke(p); g.restore();
  }
  function glint(g, x, y, r) {
    var q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,255,255,.55)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
    g.fillStyle = 'rgba(255,255,255,.95)'; g.beginPath(); for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4, d = i % 2 ? r * 0.13 : r; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * d, y + Math.sin(a) * d); } g.closePath(); g.fill();
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // attrs: what is on the button; s: [name, colours, …, sign]. paint() draws the pictures of those in the box, a few at a time.
  function signOf(s) { return typeof s[3] === 'string' ? s[3] : (find(s[1]) || [])[3] || ''; }
  function tile(attrs, s, cls) { return '<button ' + attrs + ' class="sch' + (cls ? ' ' + cls : '') + '"><span><canvas data-cs="' + esc(s[1].join()) + '" data-sign="' + esc(signOf(s)) + '"></canvas></span><b>' + esc(s[0]) + '</b></button>'; }
  function paint(box) {
    var l = [].slice.call(box.querySelectorAll('canvas[data-cs]')), next = function () { var t = performance.now(), c; while (l.length && performance.now() - t < 7) { c = l.shift(); if (!c.isConnected || !c.hasAttribute('data-cs')) continue; draw(c, c.getAttribute('data-cs').split(','), c.getAttribute('data-sign')); c.removeAttribute('data-cs'); } if (l.length) requestAnimationFrame(next); }; next();
  }
  function find(colors) { var k = colors.join(); return LIST.filter(function (s) { return s[1].join() === k; })[0] || null; }
  window.HubSchemes = { LIST: LIST, GROUPS: GROUPS, tile: tile, paint: paint, find: find };
})();
