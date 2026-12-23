// The hub's own drawn icons (LED strips, Nanoleaf panels, lamps…) for widgets and devices, and the outlines a widget can have.
// An icon is a list of parts: [path, colour, line width (0 = filled)]. In colour on widgets, in one colour on device tiles.
(function () {
  'use strict';
  function r(n) { return Math.round(n * 100) / 100; }
  function poly(cx, cy, rad, n, turn) {
    var d = '';
    for (var i = 0; i < n; i++) { var a = (turn + i * 360 / n) * Math.PI / 180; d += (i ? 'L' : 'M') + r(cx + rad * Math.cos(a)) + ' ' + r(cy + rad * Math.sin(a)); }
    return d + 'Z';
  }
  function hex(cx, cy, rad) { return poly(cx, cy, rad, 6, 0); }
  function up(cx, cy, rad) { return poly(cx, cy, rad, 3, -90); }
  function down(cx, cy, rad) { return poly(cx, cy, rad, 3, 90); }
  function dot(cx, cy, rad) { return 'M' + r(cx - rad) + ' ' + cy + 'a' + rad + ' ' + rad + ' 0 1 0 ' + 2 * rad + ' 0a' + rad + ' ' + rad + ' 0 1 0 ' + -2 * rad + ' 0Z'; }
  function box(x, y, w, h) { return 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + -w + 'Z'; }
  var P = '#ff5fa8', V = '#a78bff', B = '#4db8ff', T = '#3ee0c0', G = '#6fe06a', Y = '#ffd34d', O = '#ff9a3d', R = '#ff5a5a', W = '#e8ecff', S = '#8f9ac4';
  var coil = 'M12 12a2 2 0 0 1 4 0a4 4 0 0 1-8 0a6 6 0 0 1 12 0a8 8 0 0 1-16 0a8.6 8.6 0 0 1 3-6.4';
  var ART = {
    strip: ['LED strip', [['M2.5 7.5H17a4.2 4.2 0 0 1 0 8.4H2.5', S, 5.4], [dot(4.5, 7.5, 1.35), P, 0], [dot(9, 7.5, 1.35), O, 0], [dot(13.5, 7.5, 1.35), Y, 0], [dot(19.4, 9.3, 1.35), G, 0], [dot(18.6, 15, 1.35), T, 0], [dot(13.5, 15.9, 1.35), B, 0], [dot(9, 15.9, 1.35), V, 0], [dot(4.5, 15.9, 1.35), P, 0]]],
    coil: ['Strip roll', [[coil, S, 2.4], [dot(16, 12, 1), P, 0], [dot(8, 12, 1), Y, 0], [dot(20, 12, 1), T, 0], [dot(12, 20, 1), B, 0], [dot(14, 6.1, 1), G, 0], [dot(4, 12, 1), V, 0]]],
    shelf: ['Under shelf', [[box(2, 4, 20, 3.2), W, 0], ['M4.5 10v4M12 10v6.5M19.500 10v4M8.200 10v8.500M15.800 10v8.500', Y, 1.9]]],
    tvglow: ['Behind the TV', [['M5 6h14v10H5Z', W, 2], ['M9 19.500h6', W, 2], ['M2 5v3M2 14v3', P, 2], ['M22 5v3M22 14v3', B, 2], ['M8 2.500h3', V, 2], ['M13.500 2.500h3', T, 2]]],
    bed: ['Under the bed', [['M4 5v11M4 12h16v4M20 12v-1a3 3 0 0 0-3-3h-7v4', W, 2], ['M3 20h3M8 20h3M13 20h3M18 20h3', V, 2.2]]],
    hex: ['Hexagon', [[hex(12, 12, 10), V, 0], [hex(12, 12, 6), P, 0]]],
    hexes: ['Hexagons', [[hex(7, 6.6, 5), P, 0], [hex(7, 16.2, 5), V, 0], [hex(15.700, 11.4, 5), B, 0]]],
    comb: ['Honeycomb', [[hex(12, 4.700, 3.7), Y, 0], [hex(5.700, 8.3, 3.7), O, 0], [hex(18.3, 8.3, 3.7), G, 0], [hex(12, 12, 3.7), P, 0], [hex(5.700, 15.7, 3.7), V, 0], [hex(18.3, 15.7, 3.7), T, 0], [hex(12, 19.3, 3.7), B, 0]]],
    tri: ['Triangle', [[up(12, 14.500, 12), B, 0], [up(12, 14.500, 6.5), T, 0]]],
    tris: ['Triangles', [[up(12, 7, 5.6), P, 0], [up(6.6, 16.5, 5.6), V, 0], [down(12, 13.6, 5.6), O, 0], [up(17.4, 16.5, 5.6), B, 0]]],
    tririse: ['Triangle row', [[up(5.4, 13.6, 5.5), T, 0], [down(12, 10.800, 5.5), B, 0], [up(18.6, 13.6, 5.5), V, 0]]],
    mix: ['Mixed panels', [[hex(8, 12, 6.2), V, 0], [up(17.8, 6.6, 4.6), P, 0], [down(17.8, 17.4, 4.6), T, 0]]],
    canvas: ['Squares', [[box(2.500, 6.500, 6, 6), O, 0], [box(9.200, 6.500, 6, 6), P, 0], [box(9.200, 13.200, 6, 6), V, 0], [box(15.900, 13.200, 6, 6), B, 0]]],
    lines: ['Light lines', [['M12 12L5 4M12 12l9-2.500', P, 2.3], ['M12 12l-9 3', V, 2.3], ['M12 12l4.500 8.500', T, 2.3], [dot(12, 12, 2.2), W, 0], [dot(5, 4, 1.7), W, 0], [dot(21, 9.500, 1.7), W, 0], [dot(3, 15, 1.7), W, 0], [dot(16.500, 20.500, 1.7), W, 0]]],
    bulb: ['Bulb', [['M12 2a7 7 0 0 0-4 12.740V17h8v-2.260A7 7 0 0 0 12 2Z', Y, 0], ['M9 18.500h6v1.500a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z', S, 0]]],
    spot: ['Downlight', [['M6 3h12v2.500a6 6 0 0 1-12 0Z', W, 0], ['M8 13l-3.500 7M12 13.500V21M16 13l3.500 7', Y, 2]]],
    pendant: ['Hanging light', [['M12 1.500V8', W, 1.8], ['M4 16a8 8 0 0 1 16 0Z', O, 0], ['M9 17.500a3 3 0 0 0 6 0Z', Y, 0]]],
    lamp: ['Lamp', [['M8 3h8l4 9H4Z', O, 0], ['M12 12v8M8 21h8', W, 2]]],
    bar: ['Light bar', [['M6.500 3v18', P, 4], ['M12 3v18', V, 4], ['M17.500 3v18', B, 4]]],
    fairy: ['Fairy lights', [['M1.500 5c3 6 7 6 10.500 1.500C15.500 11 19.500 11 22.500 5', S, 1.6], [dot(5, 11.500, 2.2), R, 0], [dot(10, 11.800, 2.2), Y, 0], [dot(14.700, 12, 2.2), G, 0], [dot(19.500, 11.500, 2.2), B, 0]]],
    tree: ['Christmas tree', [['M12 1.500l5 6.500h-2.500l4 5.500H16l4 5.500H4l4-5.500H5.500l4-5.500H7Z', G, 0], [box(10.500, 19, 3, 3.500), O, 0], [dot(12, 8, 1.1), Y, 0], [dot(9.500, 13, 1.1), R, 0], [dot(14.500, 15.500, 1.1), P, 0]]],
    towerfan: ['Tower fan', [['M9 2h6a1.500 1.500 0 0 1 1.500 1.500V18h-9V3.500A1.500 1.500 0 0 1 9 2Z', W, 0], ['M10 6h4M10 9h4M10 12h4', B, 1.5], ['M6 20.500h12', S, 2.6]]],
    heatpump: ['Heat pump', [['M3 4h18a1 1 0 0 1 1 1v7H2V5a1 1 0 0 1 1-1Z', W, 0], ['M5 9.500h14', S, 1.4], ['M7 15c-1.500 2 1.500 3 0 5.500M17 15c-1.500 2 1.500 3 0 5.500', O, 1.9], ['M12 15c-1.500 2 1.500 3 0 5.500', B, 1.9]]],
    pad: ['Game controller', [['M7.500 6h9a5 5 0 0 1 4.900 4l1.100 6a2.900 2.900 0 0 1-5.200 2L15.500 15.500h-7L6.700 18a2.900 2.900 0 0 1-5.200-2l1.100-6a5 5 0 0 1 4.900-4Z', V, 0], ['M8 9v4M6 11h4', W, 1.6], [dot(15.300, 12, 1.1), W, 0], [dot(17.500, 9.800, 1.1), W, 0]]],
    outlet: ['Smart plug', [['M7 8h10v4a5 5 0 0 1-10 0Z', T, 0], ['M9.500 3v5M14.500 3v5', W, 2.2], ['M12 17v5', S, 2.2]]],
  };
  // Panels touch each other in the drawings; a thin gap keeps them apart in one colour too.
  function draw(id, mono) {
    var a = ART[id]; if (!a) return '';
    return '<svg class="art" viewBox="0 0 24 24" aria-hidden="true">' + a[1].map(function (p, i) {
      var c = mono ? 'currentColor' : p[1];
      return '<path d="' + p[0] + '" style="' + (p[2] ? 'fill:none;stroke:' + c + ';stroke-width:' + p[2] + ';stroke-linecap:round;stroke-linejoin:round' : 'fill:' + c) + (mono && p[1] === S ? ';opacity:.4' : mono && i && /^(hex|tri)$/.test(id) ? ';opacity:.35;fill:#000' : '') + '"/>';
    }).join('') + '</svg>';
  }
  // The icon a device gets by itself, from what it says it is. null = the ordinary one for its kind.
  function guess(d) {
    var m = String((d.info && d.info.model) || '').toUpperCase(), t = (d.name || '') + ' ' + (d.defaultName || '');
    if (d.kind === 'light') {
      if (/christmas|xmas/i.test(t)) return 'tree';
      if (d.adapter === 'nanoleaf' || /nanoleaf/i.test(t)) {
        if (/hexagon/i.test(t)) return 'hexes';
        if (/triangle/i.test(t)) return 'tris';
        if (/lines/i.test(t) || /^NL59/.test(m)) return 'lines';
        if (/canvas|square/i.test(t) || /^NL29/.test(m)) return 'canvas';
        if (/^NL(22|47|48)/.test(m)) return 'tris';
        if (/^NL(42|52)/.test(m)) return 'hexes';
      }
      if (/strip|led tape/i.test(t) || /^L9\d\d/.test(m) || /^KL4\d\d/.test(m)) return 'strip';
      if (/light ?bar/i.test(t)) return 'bar';
      if (d.adapter === 'twinkly') return 'fairy';
    }
    return null;
  }
  // Outlines a widget can have. The first four are ordinary corners; the rest are drawn, and look right on a square.
  var SHAPES = [['md', 'Rounded'], ['sq', 'Square'], ['full', 'Very round'], ['leaf', 'Leaf'], ['circle', 'Circle'], ['hex', 'Hexagon'], ['tri', 'Triangle'], ['trid', 'Triangle, point down'], ['dia', 'Diamond'], ['heart', 'Heart']];
  var OUT = {
    circle: 'M50 2a48 48 0 1 0 0 96a48 48 0 1 0 0-96Z', hex: 'M26 5h48L98 50L74 95H26L2 50Z', tri: 'M50 6L96 92H4Z', trid: 'M4 8h92L50 94Z', dia: 'M50 3L97 50L50 97L3 50Z',
    heart: 'M50 94C20 70 3 52 3 30A24 24 0 0 1 50 20A24 24 0 0 1 97 30C97 52 80 70 50 94Z',
  };
  function outline(id, fill, edge, glow) {
    return OUT[id] ? '<svg class="wout" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"' + (glow ? ' style="filter:drop-shadow(0 0 7px ' + glow + ')"' : '') + '><path d="' + OUT[id] + '" vector-effect="non-scaling-stroke" style="fill:' + fill + ';stroke:' + edge + ';stroke-width:1.6;stroke-linejoin:round"/></svg>' : '';
  }
  window.HubArt = { list: Object.keys(ART), label: function (id) { return (ART[id] || [''])[0]; }, draw: draw, guess: guess, shapes: SHAPES, drawn: function (s) { return !!OUT[s]; }, outline: outline };
})();
