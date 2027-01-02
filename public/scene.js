// The living scene inside the cards that come up at the top (app.js cardFx, noticeCard): rain, email, messages, calls, announcements, reminders and new
// devices. One small canvas a card, thirty pictures a second, and only while it can be seen. "Top quality, like 2030 professional UI" (29 December 2026).
// The music and TV cards have their own (style.css .fx-music, .fx-tv).
(function () {
  'use strict';
  var run = [], going = 0, last = 0, TAU = Math.PI * 2;
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function many(n, f) { var l = [], i; for (i = 0; i < n; i++) l.push(f(i)); return l; }
  function rgba(c, a) { return 'rgba(' + c + ',' + Math.max(0, a).toFixed(3) + ')'; }
  function soft(size, c) { // a round glow, drawn once
    var k = document.createElement('canvas'), x = k.getContext('2d'), g = x.createRadialGradient(size, size, 0, size, size, size);
    k.width = k.height = size * 2; g.addColorStop(0, rgba(c, 1)); g.addColorStop(0.35, rgba(c, 0.42)); g.addColorStop(1, rgba(c, 0)); x.fillStyle = g; x.fillRect(0, 0, size * 2, size * 2); return k;
  }
  function glow(x, img, px, py, r, a) { if (a <= 0) return; x.globalAlpha = Math.min(1, a); x.drawImage(img, px - r, py - r, r * 2, r * 2); x.globalAlpha = 1; }
  // Ribbons of light, one over the other: what the quiet cards have in the back.
  function silk(x, w, h, t, a, b, strong) {
    x.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 5; i++) {
      var g = x.createLinearGradient(w * 0.2, 0, w, 0), px, s = 0.5 + i * 0.13; g.addColorStop(0, rgba(a, 0)); g.addColorStop(0.45, rgba(i % 2 ? a : b, 0.12 * strong)); g.addColorStop(0.8, rgba(i % 2 ? b : a, 0.34 * strong)); g.addColorStop(1, rgba(b, 0.05));
      x.beginPath();
      for (px = w * 0.2; px <= w + 12; px += 12) x.lineTo(px, h * (0.5 + 0.34 * Math.sin(px / w * 5 * s + t * (0.5 + i * 0.12) + i * 1.3) * Math.sin(px / w * 2.2 + i)));
      for (px = w + 12; px >= w * 0.2; px -= 12) x.lineTo(px, h * (0.5 + 0.3 * Math.sin(px / w * 5 * s + t * (0.5 + i * 0.12) + i * 1.3 + 0.55) * Math.sin(px / w * 2.2 + i + 0.35)) + 2);
      x.closePath(); x.fillStyle = g; x.fill();
    }
    x.globalCompositeOperation = 'source-over';
  }
  var A = {
    // Real rain: near and far, on the wind, with rings where it lands on wet ground, under a dark bank of cloud. While it is on its way the rain comes in
    // from the left, as far as it has got ("near", 0 to 1); when it's here it is everywhere; when it has passed the light breaks through.
    rain: function (o) {
      var drops = many(150, function () { return { x: Math.random(), y: Math.random(), z: Math.pow(Math.random(), 1.6) }; }), rings = [], cloud = soft(64, '120,142,176'), dark = soft(64, '22,30,48'), sun = soft(64, '255,214,140'), puffs = many(16, function (i) { return { x: i / 15, y: rnd(-0.28, 0.1), r: rnd(0.8, 1.5), v: rnd(0.6, 1.4) }; }), front = null, flash = 0;
      return function (x, w, h, t, dt) {
        var over = o.mood === 'over', want = over ? 0.12 : o.mood === 'here' ? 1.15 : 0.35 + 0.55 * (o.near || 0), g, i, d, n = w < 500 ? 70 : 150;
        front = front === null ? Math.max(0, want - 0.35) : front + (want - front) * Math.min(1, dt * 0.9);
        g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, over ? '#142a45' : '#0f1d33'); g.addColorStop(1, over ? '#3a3550' : '#0b1220'); x.fillStyle = g; x.fillRect(0, 0, w, h);
        if (over) { glow(x, sun, w * 0.82, h * 0.3, h * (1.9 + 0.1 * Math.sin(t)), 0.75); glow(x, sun, w * 0.82, h * 0.3, h * 0.42, 1); }
        for (i = 0; i < puffs.length; i++) {
          d = puffs[i]; var cx = ((d.x + t * 0.006 * d.v) % 1.1 - 0.05), cover = Math.max(0, Math.min(1, (front + 0.12 - cx) * 4));
          glow(x, dark, cx * w, (d.y + 0.12) * h, h * d.r * 1.2, cover * 0.8); glow(x, cloud, cx * w + 6, d.y * h, h * d.r * 0.85, over ? 0.3 : 0.12 + cover * 0.62);
        }
        flash = o.heavy && Math.random() < dt * 0.12 ? 1 : flash * Math.pow(0.02, dt); if (flash > 0.03) { x.fillStyle = rgba('200,220,255', flash * 0.35); x.fillRect(0, 0, w, h); }
        for (i = 0; i < 9; i++) glow(x, cloud, w * i / 8, h * 1.12, h * 0.75, Math.max(0, Math.min(1, (front + 0.05 - i / 8) * 5)) * 0.42); // wet ground
        x.lineCap = 'round';
        for (i = 0; i < n; i++) {
          d = drops[i]; var sp = (0.9 + d.z * 1.9) * (o.heavy ? 1.35 : 1), len = (8 + d.z * 20) * (o.heavy ? 1.3 : o.light ? 0.6 : 1), lean = 0.22, ground = h * (0.8 + d.z * 0.17), a;
          d.y += dt * sp; if (d.y > 1) { if (d.x < front && d.z > 0.12 && rings.length < (o.light ? 9 : 34)) rings.push({ x: (d.x * w) + ground * lean, y: ground, r: 0, z: 0.35 + d.z }); d.y = -0.3 * Math.random(); d.x = Math.random() * 1.04 - 0.04; }
          if ((over && i % 9) || (o.light && i % 3)) continue; // spitting: fewer and finer
          a = Math.max(0, Math.min(1, (front - d.x) * 7)) * (0.28 + d.z * 0.72); if (a < 0.02) continue;
          var py = d.y * ground, px = d.x * w + py * lean; g = x.createLinearGradient(px - len * lean, py - len, px, py); g.addColorStop(0, 'rgba(150,205,255,0)'); g.addColorStop(1, rgba('205,232,255', a));
          x.strokeStyle = g; x.lineWidth = 0.8 + d.z * 1.5; x.beginPath(); x.moveTo(px - len * lean, py - len); x.lineTo(px, py); x.stroke();
        }
        for (i = rings.length - 1; i >= 0; i--) {
          d = rings[i]; d.r += dt * 2.4; if (d.r > 1) { rings.splice(i, 1); continue; }
          x.strokeStyle = rgba('190,225,255', (1 - d.r) * 0.6 * d.z); x.lineWidth = 1; x.beginPath(); x.ellipse(d.x, d.y, 2 + d.r * 11 * d.z, 0.7 + d.r * 3.1 * d.z, 0, 0, TAU); x.stroke();
          if (d.r < 0.35) { x.fillStyle = rgba('225,240,255', 0.8 * d.z); x.fillRect(d.x - 3 * d.r * 6, d.y - 7 * d.r * d.z - 1, 1.3, 1.3); x.fillRect(d.x + 3 * d.r * 6, d.y - 9 * d.r * d.z - 1, 1.3, 1.3); }
        }
      };
    },
    // A storm: a bank of cloud lit up from inside, and bolts that branch down to the ground. The nearer it is, the bigger and the more often; when it has passed the light breaks through.
    storm: function (o) {
      var cloud = soft(64, '92,98,150'), dark = soft(64, '18,18,40'), lit = soft(64, '205,196,255'), sun = soft(64, '255,214,140'), puffs = many(18, function (i) { return { x: i / 17, y: rnd(-0.3, 0.12), r: rnd(0.9, 1.6), v: rnd(0.5, 1.3) }; }), drops = many(70, function () { return { x: Math.random(), y: Math.random(), z: Math.random() }; }), bolts = [], next = 0.4;
      function line(x0, y0, x1, y1, wild) { var l = [[x0, y0]], n = 9, i; for (i = 1; i < n; i++) l.push([x0 + (x1 - x0) * i / n + rnd(-wild, wild), y0 + (y1 - y0) * i / n]); l.push([x1, y1]); return l; }
      return function (x, w, h, t, dt) {
        var over = o.mood === 'over', near = o.near == null ? 0.5 : o.near, g, i, d, k, a;
        g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, over ? '#1b2548' : '#14132b'); g.addColorStop(1, over ? '#3d3450' : '#0c0b1c'); x.fillStyle = g; x.fillRect(0, 0, w, h);
        if (over) { glow(x, sun, w * 0.82, h * 0.3, h * (1.9 + 0.1 * Math.sin(t)), 0.75); glow(x, sun, w * 0.82, h * 0.3, h * 0.42, 1); }
        for (i = 0; i < puffs.length; i++) { d = puffs[i]; var cx = (d.x + t * 0.008 * d.v) % 1.1 - 0.05; glow(x, dark, cx * w, (d.y + 0.14) * h, h * d.r * 1.25, over ? 0.15 : 0.85); glow(x, cloud, cx * w + 6, d.y * h, h * d.r * 0.85, over ? 0.3 : 0.5); }
        next -= dt; if (!over && next < 0) { next = rnd(0.9, 2.6) * (1.5 - near); var bx = rnd(w < 500 ? 0.3 : 0.42, 0.97) * w, end = h * (0.72 + near * 0.32), b = line(bx, h * 0.02, bx + rnd(-0.5, 0.5) * h, end, h * 0.13), f = b[3 + (Math.random() * 4 | 0)]; bolts.push({ a: 1, x: bx, l: [b, line(f[0], f[1], f[0] + rnd(-1, 1) * h * 0.8, end * rnd(0.75, 1), h * 0.08)], again: Math.random() < 0.6 }); }
        for (i = bolts.length - 1; i >= 0; i--) {
          d = bolts[i]; d.a -= dt * 2.6; if (d.a <= 0) { if (d.again) { d.again = false; d.a = 0.8; } else { bolts.splice(i, 1); continue; } } a = d.a * d.a;
          x.fillStyle = rgba('190,180,255', a * 0.16 * (0.5 + near)); x.fillRect(0, 0, w, h); glow(x, lit, d.x, h * 0.05, h * (1.1 + near * 0.8), a * 0.8);
          x.lineJoin = x.lineCap = 'round'; for (k = 0; k < d.l.length; k++) { x.beginPath(); d.l[k].forEach(function (p) { x.lineTo(p[0], p[1]); }); x.strokeStyle = rgba('150,130,255', a * 0.5); x.lineWidth = (k ? 4 : 7) * (0.5 + near * 0.6); x.stroke(); x.strokeStyle = rgba('255,250,225', a); x.lineWidth = (k ? 1 : 2) * (0.6 + near * 0.6); x.stroke(); }
        }
        x.strokeStyle = 'rgba(170,185,255,.3)'; x.lineWidth = 1; x.beginPath(); if (!over) for (i = 0; i < 70 * near; i++) { d = drops[i]; d.y += dt * (1.3 + d.z); if (d.y > 1.1) { d.y = -0.2; d.x = Math.random(); } x.moveTo(d.x * w, d.y * h); x.lineTo(d.x * w + 3, d.y * h + 9 + d.z * 8); } x.stroke();
      };
    },
    // Letters of light gliding in to the icon, each with its trail.
    mail: function () {
      var l = many(5, function (i) { return { p: i / 5, y: rnd(0.2, 0.8), z: rnd(0.55, 1), s: rnd(0, 6) }; }), dot = soft(24, '150,200,255');
      return function (x, w, h, t, dt) {
        silk(x, w, h, t, '79,157,255', '122,215,255', 1);
        l.forEach(function (d) {
          d.p += dt * (0.055 + d.z * 0.05); if (d.p > 1) { d.p = 0; d.y = rnd(0.2, 0.8); }
          var e = 1 - Math.pow(1 - d.p, 1.5), px = w * (1.04 - e * 0.72), py = h * (d.y + 0.16 * Math.sin(t * 1.4 + d.s)), a = Math.sin(Math.PI * d.p) * d.z, s = 13 + d.z * 11, g = x.createLinearGradient(px, 0, px + 110 * d.z, 0);
          g.addColorStop(0, rgba('140,200,255', a * 0.45)); g.addColorStop(1, 'rgba(140,200,255,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(px, py - s * 0.3); x.lineTo(px + 110 * d.z, py - 1 + 6 * Math.sin(d.s)); x.lineTo(px, py + s * 0.3); x.fill();
          glow(x, dot, px, py, s * 1.7, a * 0.35);
          x.save(); x.translate(px, py); x.rotate(0.2 * Math.sin(t * 1.4 + d.s + 1)); x.transform(1, -0.08, 0, 1, 0, 0);
          x.globalAlpha = a; g = x.createLinearGradient(-s, -s * 0.7, s, s * 0.7); g.addColorStop(0, 'rgba(235,245,255,.95)'); g.addColorStop(1, 'rgba(120,175,255,.75)'); x.fillStyle = g;
          if (x.roundRect) { x.beginPath(); x.roundRect(-s, -s * 0.68, s * 2, s * 1.36, s * 0.2); x.fill(); } else x.fillRect(-s, -s * 0.68, s * 2, s * 1.36);
          x.strokeStyle = 'rgba(28,60,130,.6)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(-s * 0.88, -s * 0.5); x.lineTo(0, s * 0.12); x.lineTo(s * 0.88, -s * 0.5); x.stroke(); x.restore(); x.globalAlpha = 1;
        });
      };
    },
    // Glass speech bubbles that float up, with somebody typing in them.
    msg: function () {
      var l = many(6, function (i) { return { x: 0.62 + i * 0.07, p: (i * 0.37) % 1, z: 0.55 + (i * 0.29) % 0.45 }; });
      return function (x, w, h, t, dt) {
        silk(x, w, h, t, '46,230,197', '58,168,255', 0.9);
        l.forEach(function (d, i) {
          d.p += dt * (0.1 + d.z * 0.06); if (d.p > 1) d.p = 0;
          var a = Math.sin(Math.PI * d.p) * d.z, s = 15 + d.z * 14, px = w * d.x + 9 * Math.sin(t + i * 2), py = h * (1.25 - d.p * 1.5), r = s * 0.55, g = x.createLinearGradient(0, -s, 0, s), k; if (a < 0.02) return;
          x.save(); x.globalAlpha = a; x.translate(px, py); x.rotate(0.07 * Math.sin(t * 1.2 + i)); g.addColorStop(0, 'rgba(150,255,236,.55)'); g.addColorStop(1, 'rgba(60,170,255,.14)'); x.fillStyle = g; x.strokeStyle = 'rgba(210,255,248,.75)'; x.lineWidth = 1.1;
          x.beginPath(); x.moveTo(-s + r, -s * 0.68); x.arcTo(s, -s * 0.68, s, s * 0.5, r); x.arcTo(s, s * 0.5, -s, s * 0.5, r); x.lineTo(-s * 0.35, s * 0.5); x.lineTo(-s * 0.72, s * 0.86); x.lineTo(-s * 0.7, s * 0.47); x.arcTo(-s, s * 0.4, -s, -s * 0.68, r * 0.7); x.arcTo(-s, -s * 0.68, s, -s * 0.68, r); x.closePath(); x.fill(); x.stroke();
          for (k = -1; k < 2; k++) { x.fillStyle = 'rgba(240,255,252,.95)'; x.beginPath(); x.arc(k * s * 0.42, -s * 0.09 - Math.max(0, Math.sin(t * 5 - k * 0.8 - 1)) * s * 0.2, s * 0.13, 0, TAU); x.fill(); }
          x.restore();
        });
      };
    },
    // A voice, as a line that moves with it; a call has rings going out from the phone as well.
    voice: function (o) {
      var a = o.call ? '52,224,138' : '255,180,84', b = o.call ? '184,255,122' : '255,111,145', beads = many(26, function () { return { p: Math.random(), y: rnd(-1, 1), v: rnd(0.05, 0.16) }; }), dot = soft(16, b);
      return function (x, w, h, t, dt) {
        var i, px, g, from = o.call ? 33 : 33, loud = 0.45 + 0.55 * Math.abs(Math.sin(t * 2.1) * Math.sin(t * 0.83 + 1));
        for (i = 0; i < 4; i++) { var p = (t * 0.42 + i / 4) % 1; g = x.createRadialGradient(from, h / 2, 0, from, h / 2, 24 + p * w * 0.5); g.addColorStop(0.84, rgba(a, 0)); g.addColorStop(0.97, rgba(a, (1 - p) * (o.call ? 0.42 : 0.24))); g.addColorStop(1, rgba(a, 0)); x.fillStyle = g; x.fillRect(0, 0, w, h); }
        x.globalCompositeOperation = 'lighter';
        for (i = 0; i < 6; i++) {
          g = x.createLinearGradient(w * 0.36, 0, w, 0); g.addColorStop(0, rgba(a, 0)); g.addColorStop(0.5, rgba(i % 2 ? a : b, 0.75 - i * 0.1)); g.addColorStop(1, rgba(b, 0)); x.strokeStyle = g; x.lineWidth = i ? 1.1 : 2.2; x.beginPath();
          for (px = w * 0.36; px <= w; px += 5) { var u = (px - w * 0.36) / (w * 0.64), env = Math.pow(Math.sin(Math.PI * u), 1.6); x.lineTo(px, h / 2 + env * loud * h * (0.4 - i * 0.055) * Math.sin(u * (19 + i * 3) - t * (6 + i) + i) * (0.6 + 0.4 * Math.sin(u * 41 + t * 3))); }
          x.stroke();
        }
        beads.forEach(function (d) { d.p = (d.p + dt * d.v) % 1; glow(x, dot, w * (0.36 + 0.64 * d.p), h / 2 + d.y * h * 0.4 * loud, 5, 0.6 * Math.sin(Math.PI * d.p)); });
        x.globalCompositeOperation = 'source-over';
      };
    },
    // Time: a fine dial turning at the right, with a hand of light going round, and gold dust.
    clock: function () {
      var dust = many(30, function () { return { x: rnd(0.3, 1), y: Math.random(), v: rnd(0.02, 0.09), s: rnd(0, 6) }; }), dot = soft(16, '255,214,130');
      return function (x, w, h, t, dt) {
        silk(x, w, h, t, '255,190,90', '255,140,60', 0.65);
        var cx = w - h * 1.5, cy = h / 2, r = h * 1.15, i, a, hand = t * 0.9;
        x.lineCap = 'butt';
        for (i = 0; i < 60; i++) { a = i / 60 * TAU - t * 0.04; var near = (hand - a) % TAU; near = near < 0 ? near + TAU : near; var lit = Math.max(0, 1 - near / 2.2), k = i % 5 ? 0.9 : 0.8; x.strokeStyle = rgba('255,220,150', 0.2 + lit * 0.75); x.lineWidth = i % 5 ? 1 : 2.2; x.beginPath(); x.moveTo(cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k); x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); x.stroke(); }
        for (i = 0; i < 14; i++) { x.fillStyle = rgba('255,190,90', 0.05 * (1 - i / 14)); x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, r * 0.76, hand - (i + 1) * 0.1, hand); x.fill(); }
        x.strokeStyle = 'rgba(255,240,205,.95)'; x.lineWidth = 1.8; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(hand) * r * 0.76, cy + Math.sin(hand) * r * 0.76); x.stroke(); glow(x, dot, cx, cy, 11, 1);
        dust.forEach(function (d) { d.y -= dt * d.v; if (d.y < -0.1) d.y = 1.1; glow(x, dot, w * d.x + 5 * Math.sin(t + d.s), h * d.y, 4, 0.3 + 0.4 * Math.sin(t * 2 + d.s)); });
      };
    },
    // The Wi-Fi of the house as a net of lights with traffic on it, and one light that isn't joined up: the new one.
    net: function () {
      var P = many(22, function (i) { return { x: 0.32 + (i * 0.618) % 0.68, y: 0.12 + (i * 0.381) % 0.76, s: i * 1.7 }; }), dot = soft(20, '170,150,255'), pink = soft(28, '255,95,184');
      return function (x, w, h, t) {
        silk(x, w, h, t, '139,124,255', '90,120,255', 0.6);
        var q = P.map(function (d) { return { x: w * d.x + 10 * Math.sin(t * 0.5 + d.s), y: h * d.y + 5 * Math.cos(t * 0.7 + d.s) }; }), i, j, reach = Math.max(80, w * 0.13);
        x.lineWidth = 1;
        for (i = 1; i < q.length; i++) for (j = i + 1; j < q.length; j++) {
          var dx = q[i].x - q[j].x, dy = q[i].y - q[j].y, far = Math.sqrt(dx * dx + dy * dy); if (far > reach) continue;
          x.strokeStyle = rgba('170,160,255', (1 - far / reach) * 0.6); x.beginPath(); x.moveTo(q[i].x, q[i].y); x.lineTo(q[j].x, q[j].y); x.stroke();
          if ((i + j) % 3 === 0) { var p = (t * 0.5 + i * 0.31) % 1; glow(x, dot, q[i].x - dx * p, q[i].y - dy * p, 5, 0.9 * Math.sin(Math.PI * p)); }
        }
        for (i = 1; i < q.length; i++) { glow(x, dot, q[i].x, q[i].y, 8, 0.7); x.fillStyle = 'rgba(235,230,255,.9)'; x.beginPath(); x.arc(q[i].x, q[i].y, 1.7, 0, TAU); x.fill(); }
        var nx = w * 0.56, ny = h * 0.5, b = (t * 0.8) % 1; glow(x, pink, nx, ny, 22, 0.75 + 0.25 * Math.sin(t * 4)); x.strokeStyle = rgba('255,120,200', 1 - b); x.lineWidth = 1.5; x.beginPath(); x.arc(nx, ny, 4 + b * 24, 0, TAU); x.stroke(); x.fillStyle = '#fff'; x.beginPath(); x.arc(nx, ny, 3, 0, TAU); x.fill();
      };
    }
  };
  A.call = function () { return A.voice({ call: true }); }; A.say = function () { return A.voice({}); };

  function fit(s) { // its size, looked at now and then: a card opens up for a long message
    if (document.body.classList.contains('nv-open') && s.el.closest('.pages')) { s.w = 0; return; } // (behind the recordings)
    var w = s.el.clientWidth, h = s.el.clientHeight, d = Math.min(1.5, window.devicePixelRatio || 1); s.w = w; s.h = h; s.d = d;
    if (w && (s.el.width !== Math.round(w * d) || s.el.height !== Math.round(h * d))) { s.el.width = Math.round(w * d); s.el.height = Math.round(h * d); }
  }
  function frame(now) {
    going = 0; run = run.filter(function (s) { return s.el.isConnected; }); if (!run.length) return;
    going = requestAnimationFrame(frame); if (now - last < 30) return;
    var dt = Math.min(0.06, (now - last) / 1000); last = now;
    run.forEach(function (s) {
      if (s.n++ % 15 === 0) fit(s); if (!s.w || !s.h || (calm.matches && s.n > 40)) return;
      s.t += dt; var x = s.x, g; x.setTransform(s.d, 0, 0, s.d, 0, 0); x.clearRect(0, 0, s.w, s.h); x.save(); s.draw(x, s.w, Math.min(s.h, 120), s.t, dt); x.restore();
      g = x.createLinearGradient(0, 0, s.w * 0.62, 0); g.addColorStop(0, 'rgba(8,10,20,.62)'); g.addColorStop(0.6, 'rgba(8,10,20,.5)'); g.addColorStop(1, 'rgba(8,10,20,0)'); x.fillStyle = g; x.fillRect(0, 0, s.w, s.h); // the words stay easy to read
    });
  }
  var calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  // Starts the scenes in a card that was just put on the page. o: what a scene can be told (rain: mood, near, heavy); gives it back, to change it later.
  function start(box, o) {
    o = o || {};
    [].forEach.call(box.querySelectorAll('canvas[data-scene]'), function (el) {
      var x = el.getContext && el.getContext('2d'), k = A[el.getAttribute('data-scene')]; if (!x || !k) return;
      run.push({ el: el, x: x, draw: k(o), t: rnd(0, 20), n: 0, w: 0, h: 0, d: 1 });
    });
    if (!going && run.length) { last = performance.now(); going = requestAnimationFrame(frame); }
    return o;
  }
  // The icons, each doing what it is about (style.css .li-)
  var ICONS = {
    rain: '<svg viewBox="0 0 48 48" class="li li-rain"><path d="M14 27a8 8 0 0 1 .7-16A11.500 11.500 0 0 1 36.600 14 6.700 6.700 0 0 1 36 27z"/><g><path d="M16 32l-2 6"/><path d="M25 32l-2 6"/><path d="M34 32l-2 6"/></g></svg>',
    storm: '<svg viewBox="0 0 48 48" class="li li-zap"><path d="M27 4 10 27h11l-3 17 20-25H26z"/></svg>',
    sun: '<svg viewBox="0 0 48 48" class="li li-sun"><circle cx="24" cy="24" r="8.500"/><g><path d="M24 5v5M24 38v5M5 24h5M38 24h5M10.600 10.600l3.500 3.500M33.900 33.900l3.500 3.500M10.600 37.400l3.500-3.500M33.900 14.100l3.500-3.500"/></g></svg>',
    mail: '<svg viewBox="0 0 48 48" class="li li-mail"><path class="bk" d="M7 19h34v20H7z"/><path class="lt" d="M12 14h24v18H12z"/><path class="ln" d="M17 19h14M17 24h9"/><path class="fr" d="M7 19l17 12 17-12v18a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z"/></svg>',
    msg: '<svg viewBox="0 0 48 48" class="li li-msg"><path d="M12 8h24a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H22l-9 8v-8h-1a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z"/><circle cx="16" cy="21" r="2.700"/><circle cx="24" cy="21" r="2.700"/><circle cx="32" cy="21" r="2.700"/></svg>',
    announce: '<svg viewBox="0 0 48 48" class="li li-say"><path d="M6 19v10h7l11 9V10l-11 9z"/><g><path d="M30 18a9 9 0 0 1 0 12"/><path d="M34.500 13a16 16 0 0 1 0 22"/></g></svg>',
    remind: '<svg viewBox="0 0 48 48" class="li li-clock"><circle cx="24" cy="24" r="16.500"/><path class="hh" d="M24 24v-7.500"/><path class="mm" d="M24 24V12"/><circle class="c" cx="24" cy="24" r="2"/></svg>',
    newdev: '<svg viewBox="0 0 48 48" class="li li-net"><circle cx="24" cy="36" r="3.600"/><g><path d="M16.500 28.500a10.600 10.600 0 0 1 15 0"/><path d="M11 22.500a18.400 18.400 0 0 1 26 0"/><path d="M5.800 16.500a25.700 25.700 0 0 1 36.400 0"/></g></svg>'
  };
  window.HubScene = { start: start, icons: ICONS, scenes: Object.keys(A) };
})();
